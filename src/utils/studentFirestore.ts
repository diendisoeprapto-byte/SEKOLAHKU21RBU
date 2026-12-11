import {
  collection,
  writeBatch,
  onSnapshot,
  getDocs,
  deleteDoc,
  deleteField,
  setDoc,
  query,
  where,
  limit,
  serverTimestamp,
} from 'firebase/firestore';
import {
  db,
  guardReadOnlyFirestore,
  tenantCollection,
  tenantDoc,
  resolveTenantNpsn,
  enqueueOutboxWrite,
  logFirestoreError,
  notifyCloudSyncState,
  OperationType,
} from './firebase';
import { Student } from '../types';
import { saveStoredStudents } from './storage';
import {
  IMMUTABLE_BUNDLE_IDS,
  isEmptyCorePayload,
  readBundledDocOnce,
  safeDeleteBundledField,
  safeMergeBundledField,
  safeWriteBundledDoc,
  sanitizeBundleSegment,
  stripUndefinedDeep,
  subscribeToBundledDoc,
} from './immutableStorage';

export const STUDENTS_COLLECTION = 'students';

export function sortStudentsAlphabetically(list: Student[]): Student[] {
  return [...list].sort((a, b) =>
    (a.nama || '').localeCompare(b.nama || '', 'id', { sensitivity: 'base' })
  );
}

function buildStudentsBundleItemsMap(students: Student[]): Record<string, Student> {
  const map: Record<string, Student> = {};
  students.forEach((student, idx) => {
    const studentId =
      student.id ||
      (student.nisn ? `std_${student.nisn.trim()}` : `std_${Date.now()}_${idx}`);
    map[sanitizeBundleSegment(studentId)] = stripUndefinedDeep({
      ...student,
      id: studentId,
    });
  });
  return map;
}

function extractStudentsFromBundledDoc(bundleData: Record<string, any> | null | undefined): Student[] {
  if (!bundleData || typeof bundleData !== 'object') return [];
  const bucket = bundleData.itemsById;
  if (!bucket || typeof bucket !== 'object' || Array.isArray(bucket)) return [];
  const list: Student[] = [];
  Object.values(bucket).forEach((raw: any) => {
    if (raw && typeof raw === 'object' && (raw.nama || raw.id)) {
      list.push(raw as Student);
    }
  });
  return list;
}

function mergeStudentCollections(primaryList: Student[], bundledList: Student[]): Student[] {
  if (primaryList.length === 0) return sortStudentsAlphabetically(bundledList);
  if (bundledList.length === 0) return sortStudentsAlphabetically(primaryList);
  const byId = new Map<string, Student>();
  bundledList.forEach((s) => {
    if (s?.id) byId.set(s.id, s);
  });
  primaryList.forEach((s) => {
    if (!s?.id) return;
    const prev = byId.get(s.id);
    if (!prev) {
      byId.set(s.id, s);
      return;
    }
    const prevTs = String((prev as any).updatedAt || '');
    const curTs = String((s as any).updatedAt || '');
    const winner = curTs >= prevTs ? s : prev;
    const loser = winner === s ? prev : s;
    byId.set(s.id, {
      ...loser,
      ...winner,
      fotoUrl: winner.fotoUrl || loser.fotoUrl || '',
    });
  });
  return sortStudentsAlphabetically(Array.from(byId.values()));
}

export async function saveStudentsToFirestoreBatch(
  students: Student[],
  _updatedBy: string = 'admin'
): Promise<boolean> {
  guardReadOnlyFirestore('Simpan Batch Data Siswa');
  if (isEmptyCorePayload(students)) {
    console.warn('[Write-Guard] saveStudentsToFirestoreBatch diblokir karena daftar siswa kosong.');
    return false;
  }

  const npsn = resolveTenantNpsn();
  notifyCloudSyncState('syncing');
  try {
    const CHUNK_SIZE = 400;
    const totalChunks = Math.ceil(students.length / CHUNK_SIZE);

    for (let i = 0; i < totalChunks; i++) {
      const chunk = students.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE);
      const batch = writeBatch(db);

      chunk.forEach((student, idx) => {
        const studentId =
          student.id ||
          (student.nisn ? `std_${student.nisn.trim()}` : `std_${Date.now()}_${i}_${idx}`);
        const docRef = tenantDoc(STUDENTS_COLLECTION, studentId, npsn);

        batch.set(
          docRef,
          stripUndefinedDeep({
            ...student,
            id: studentId,
            updatedAt: new Date().toISOString(),
            serverTime: serverTimestamp(),
          }),
          { merge: true }
        );
      });

      await batch.commit();
    }

    const sorted = sortStudentsAlphabetically(students);
    await safeWriteBundledDoc({
      bundleId: IMMUTABLE_BUNDLE_IDS.STUDENTS,
      npsn,
      guardNonEmptyTarget: sorted,
      payload: {
        count: sorted.length,
        itemsById: buildStudentsBundleItemsMap(sorted),
      },
      merge: true,
    });

    localStorage.setItem('sekolahku_students_seeded', 'true');
    saveStoredStudents(sorted);
    notifyCloudSyncState('connected');
    return true;
  } catch (error) {
    notifyCloudSyncState('offline');
    console.error('Gagal menyimpan batch siswa ke Firestore:', error);
    throw error;
  }
}

export async function upsertStudentsToFirestore(
  affectedStudents: Student[],
  mergedAllStudents: Student[],
  _updatedBy: string = 'admin'
): Promise<boolean> {
  guardReadOnlyFirestore('Sinkronisasi Impor Data Siswa');
  if (isEmptyCorePayload(affectedStudents) && isEmptyCorePayload(mergedAllStudents)) {
    console.warn('[Write-Guard] upsertStudentsToFirestore diblokir karena payload kosong.');
    return false;
  }

  const npsn = resolveTenantNpsn();
  notifyCloudSyncState('syncing');
  try {
    if (affectedStudents && affectedStudents.length > 0) {
      const CHUNK_SIZE = 25;
      const nowIso = new Date().toISOString();
      for (let i = 0; i < affectedStudents.length; i += CHUNK_SIZE) {
        const chunk = affectedStudents.slice(i, i + CHUNK_SIZE);
        await Promise.all(
          chunk.map((student, idx) => {
            const studentId =
              student.id ||
              (student.nisn ? `std_${student.nisn.trim()}` : `std_${Date.now()}_${i}_${idx}`);
            const docRef = tenantDoc(STUDENTS_COLLECTION, studentId, npsn);
            return setDoc(
              docRef,
              stripUndefinedDeep({
                ...student,
                id: studentId,
                updatedAt: nowIso,
                serverTime: serverTimestamp(),
              }),
              { merge: true }
            );
          })
        );
      }

      await safeWriteBundledDoc({
        bundleId: IMMUTABLE_BUNDLE_IDS.STUDENTS,
        npsn,
        guardNonEmptyTarget: affectedStudents,
        payload: {
          count: (mergedAllStudents || affectedStudents).length,
          itemsById: buildStudentsBundleItemsMap(affectedStudents),
        },
        merge: true,
      });
    }

    const sorted = sortStudentsAlphabetically(mergedAllStudents || []);
    localStorage.setItem('sekolahku_students_seeded', 'true');
    if (sorted.length > 0) {
      saveStoredStudents(sorted);
    }
    notifyCloudSyncState('connected');
    return true;
  } catch (error) {
    notifyCloudSyncState('offline');
    console.error('Gagal melakukan upsert siswa ke Firestore:', error);
    throw error;
  }
}

export async function replaceStudentsInFirestore(
  students: Student[],
  _updatedBy: string = 'admin'
): Promise<boolean> {
  guardReadOnlyFirestore('Sinkronisasi Koleksi Siswa');
  if (isEmptyCorePayload(students)) {
    console.warn('[Write-Guard] replaceStudentsInFirestore diblokir agar tidak menghapus seluruh siswa di Cloud.');
    return false;
  }

  const npsn = resolveTenantNpsn();
  notifyCloudSyncState('syncing');
  try {
    const colRef = tenantCollection(STUDENTS_COLLECTION, npsn);
    const normalizedStudents = students.map((student, idx) => {
      const studentId =
        student.id ||
        (student.nisn ? `std_${student.nisn.trim()}` : `std_${Date.now()}_${idx}`);
      return { ...student, id: studentId };
    });

    const targetIds = new Set(normalizedStudents.map((s) => s.id));
    const existingSnap = await getDocs(colRef);
    const staleIds: string[] = [];
    existingSnap.forEach((docSnap) => {
      if (!targetIds.has(docSnap.id)) {
        staleIds.push(docSnap.id);
      }
    });

    if (staleIds.length > 0) {
      const CHUNK_SIZE = 400;
      for (let i = 0; i < staleIds.length; i += CHUNK_SIZE) {
        const chunk = staleIds.slice(i, i + CHUNK_SIZE);
        const batch = writeBatch(db);
        chunk.forEach((id) => batch.delete(tenantDoc(STUDENTS_COLLECTION, id, npsn)));
        await batch.commit();
      }
    }

    const CHUNK_SIZE = 400;
    for (let i = 0; i < normalizedStudents.length; i += CHUNK_SIZE) {
      const chunk = normalizedStudents.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);
      chunk.forEach((student) => {
        const docRef = tenantDoc(STUDENTS_COLLECTION, student.id, npsn);
        batch.set(
          docRef,
          stripUndefinedDeep({
            ...student,
            updatedAt: new Date().toISOString(),
            serverTime: serverTimestamp(),
          })
        );
      });
      await batch.commit();
    }

    const sorted = sortStudentsAlphabetically(normalizedStudents);
    await safeWriteBundledDoc({
      bundleId: IMMUTABLE_BUNDLE_IDS.STUDENTS,
      npsn,
      guardNonEmptyTarget: sorted,
      payload: {
        count: sorted.length,
        itemsById: buildStudentsBundleItemsMap(sorted),
      },
      merge: false,
    });

    localStorage.setItem('sekolahku_students_seeded', 'true');
    saveStoredStudents(sorted);
    notifyCloudSyncState('connected');
    return true;
  } catch (error) {
    notifyCloudSyncState('offline');
    console.error('Gagal mengganti koleksi siswa di Firestore:', error);
    throw error;
  }
}

export async function saveSingleStudentToFirestore(
  student: Student,
  remainingStudents?: Student[],
  _updatedBy: string = 'admin'
): Promise<boolean> {
  guardReadOnlyFirestore('Simpan Data Siswa');
  const npsn = resolveTenantNpsn();
  const studentId =
    student.id || (student.nisn ? `std_${student.nisn.trim()}` : `std_${Date.now()}`);
  const payload = stripUndefinedDeep({
    ...student,
    id: studentId,
    updatedAt: new Date().toISOString(),
  });

  if (remainingStudents) {
    const sorted = sortStudentsAlphabetically(remainingStudents);
    saveStoredStudents(sorted);
  }

  notifyCloudSyncState('syncing');
  try {
    const docRef = tenantDoc(STUDENTS_COLLECTION, studentId, npsn);
    await setDoc(
      docRef,
      {
        ...payload,
        serverTime: serverTimestamp(),
      },
      { merge: true }
    );
    await safeMergeBundledField({
      bundleId: IMMUTABLE_BUNDLE_IDS.STUDENTS,
      npsn,
      rootField: 'itemsById',
      entryKey: studentId,
      entryValue: payload,
    });
    notifyCloudSyncState('connected');
    return true;
  } catch (error) {
    notifyCloudSyncState('offline');
    enqueueOutboxWrite(['schools', npsn, STUDENTS_COLLECTION, studentId], 'set', payload, true);
    console.warn(`Simpan siswa ${student.nama} masuk antrean offline:`, error);
    return false;
  }
}

export async function deleteStudentFromFirestore(
  studentId: string,
  remainingStudents?: Student[],
  _updatedBy: string = 'admin'
): Promise<boolean> {
  guardReadOnlyFirestore('Hapus Data Siswa');
  if (!studentId) return false;
  const npsn = resolveTenantNpsn();

  localStorage.setItem('sekolahku_students_seeded', 'true');
  if (remainingStudents) {
    const sorted = sortStudentsAlphabetically(remainingStudents);
    saveStoredStudents(sorted);
  }

  notifyCloudSyncState('syncing');
  try {
    const docRef = tenantDoc(STUDENTS_COLLECTION, studentId, npsn);
    await deleteDoc(docRef);
    await safeDeleteBundledField({
      bundleId: IMMUTABLE_BUNDLE_IDS.STUDENTS,
      npsn,
      rootField: 'itemsById',
      entryKey: studentId,
    });

    try {
      const colRef = tenantCollection(STUDENTS_COLLECTION, npsn);
      const q = query(colRef, where('id', '==', studentId));
      const snap = await getDocs(q);
      if (!snap.empty) {
        const batch = writeBatch(db);
        snap.forEach((d) => batch.delete(d.ref));
        await batch.commit();
      }
    } catch (cleanupErr) {
      console.warn('Secondary cleanup query warning:', cleanupErr);
    }

    notifyCloudSyncState('connected');
    return true;
  } catch (error) {
    notifyCloudSyncState('offline');
    enqueueOutboxWrite(['schools', npsn, STUDENTS_COLLECTION, studentId], 'delete');
    console.warn(`Hapus siswa ${studentId} masuk antrean offline:`, error);
    return false;
  }
}

export async function deleteMultipleStudentsFromFirestore(
  studentIds: string[],
  remainingStudents: Student[],
  _updatedBy: string = 'admin'
): Promise<boolean> {
  guardReadOnlyFirestore('Hapus Banyak Data Siswa');
  const npsn = resolveTenantNpsn();
  notifyCloudSyncState('syncing');
  try {
    if (studentIds.length > 0) {
      const CHUNK_SIZE = 400;
      const totalChunks = Math.ceil(studentIds.length / CHUNK_SIZE);

      for (let i = 0; i < totalChunks; i++) {
        const chunk = studentIds.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE);
        const batch = writeBatch(db);
        chunk.forEach((id) => {
          const docRef = tenantDoc(STUDENTS_COLLECTION, id, npsn);
          batch.delete(docRef);
        });
        await batch.commit();
      }

      const deleteMap: Record<string, any> = {};
      studentIds.forEach((id) => {
        deleteMap[sanitizeBundleSegment(id)] = deleteField();
      });
      await setDoc(
        tenantDoc('bundled', IMMUTABLE_BUNDLE_IDS.STUDENTS, npsn),
        {
          itemsById: deleteMap,
          updatedAt: new Date().toISOString(),
          serverTime: serverTimestamp(),
        },
        { merge: true }
      ).catch(() => {});
    }

    const sorted = sortStudentsAlphabetically(remainingStudents);
    localStorage.setItem('sekolahku_students_seeded', 'true');
    saveStoredStudents(sorted);
    notifyCloudSyncState('connected');
    return true;
  } catch (error) {
    notifyCloudSyncState('offline');
    console.error('Gagal menghapus batch siswa dari Firestore:', error);
    throw error;
  }
}

export async function fetchStudentsFromFirestore(): Promise<Student[]> {
  const npsn = resolveTenantNpsn();
  const tenantPath = `schools/${npsn}/${STUDENTS_COLLECTION}`;
  try {
    const colRef = tenantCollection(STUDENTS_COLLECTION, npsn);
    const [snapshot, bundledData] = await Promise.all([
      getDocs(query(colRef, limit(1000))),
      readBundledDocOnce<Record<string, any>>(IMMUTABLE_BUNDLE_IDS.STUDENTS, npsn),
    ]);
    const students: Student[] = [];
    snapshot.forEach((docSnap) => {
      students.push({ ...(docSnap.data() as Student), id: docSnap.id });
    });
    const bundledList = extractStudentsFromBundledDoc(bundledData);

    if (students.length > 0 || bundledList.length > 0) {
      return mergeStudentCollections(students, bundledList);
    }

    // Fallback read from legacy root collection once if tenant collection is empty
    const legacySnap = await getDocs(query(collection(db, STUDENTS_COLLECTION), limit(1000)));
    legacySnap.forEach((docSnap) => {
      students.push({ ...(docSnap.data() as Student), id: docSnap.id });
    });
    return sortStudentsAlphabetically(students);
  } catch (error) {
    logFirestoreError(error, OperationType.LIST, tenantPath);
    return [];
  }
}

export function subscribeToStudentsCollection(
  onUpdate: (students: Student[]) => void,
  onError?: (err: any) => void
): () => void {
  const npsn = resolveTenantNpsn();
  const tenantPath = `schools/${npsn}/${STUDENTS_COLLECTION}`;
  let migratedLegacy = false;
  let primaryStudents: Student[] = [];
  let bundledStudents: Student[] = [];
  let primaryReady = false;
  let bundledReady = false;

  const emitMerged = (fromCache: boolean) => {
    const merged = mergeStudentCollections(primaryStudents, bundledStudents);
    if (merged.length > 0) {
      onUpdate(merged);
      return;
    }
    if (!fromCache && primaryReady) {
      onUpdate([]);
    }
  };

  try {
    const colRef = tenantCollection(STUDENTS_COLLECTION, npsn);
    const boundedQuery = query(colRef, limit(1000));
    const unsubCollection = onSnapshot(
      boundedQuery,
      (snapshot) => {
        const list: Student[] = [];
        snapshot.forEach((docSnap) => {
          list.push({ ...(docSnap.data() as Student), id: docSnap.id });
        });
        primaryStudents = list;
        primaryReady = true;

        if (
          list.length === 0 &&
          bundledStudents.length === 0 &&
          !migratedLegacy &&
          !snapshot.metadata?.fromCache
        ) {
          migratedLegacy = true;
          void getDocs(query(collection(db, STUDENTS_COLLECTION), limit(1000)))
            .then((legacySnap) => {
              const legacyList: Student[] = [];
              legacySnap.forEach((d) => {
                legacyList.push({ ...(d.data() as Student), id: d.id });
              });
              if (legacyList.length > 0) {
                primaryStudents = legacyList;
                emitMerged(false);
              } else {
                emitMerged(false);
              }
            })
            .catch(() => emitMerged(false));
          return;
        }

        emitMerged(Boolean(snapshot.metadata?.fromCache) && !bundledReady);
      },
      (error) => {
        logFirestoreError(error, OperationType.LIST, tenantPath);
        if (onError) onError(error);
      }
    );

    const unsubBundled = subscribeToBundledDoc<Record<string, any>>({
      bundleId: IMMUTABLE_BUNDLE_IDS.STUDENTS,
      npsn,
      onData: (bundleData, meta) => {
        bundledStudents = extractStudentsFromBundledDoc(bundleData);
        bundledReady = true;
        if (bundledStudents.length > 0 || primaryReady) {
          emitMerged(meta.fromCache && !primaryReady);
        }
      },
    });

    return () => {
      unsubCollection();
      unsubBundled();
    };
  } catch (e) {
    logFirestoreError(e, OperationType.LIST, tenantPath);
    return () => {};
  }
}
