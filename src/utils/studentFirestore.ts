import {
  collection,
  doc,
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
  isFirestoreQuotaPaused,
  isQuotaExhaustedError,
  markFirestoreQuotaPaused,
  logFirestoreError,
  notifyCloudSyncState,
  OperationType,
} from './firebase';
import { Student } from '../types';
import { saveStoredStudents } from './storage';
import {
  IMMUTABLE_BUNDLE_IDS,
  IMMUTABLE_LOCAL_KEYS,
  isDeletingRef,
  isEmptyCorePayload,
  readBundledDocOnce,
  readLocalJsonWithMigration,
  safeDeleteBundledField,
  safeMergeBundledField,
  safeWriteBundledDoc,
  sanitizeBundleSegment,
  stripUndefinedDeep,
  subscribeToBundledDoc,
  writeImmutableLocalJson,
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
  const deletedIds =
    bundleData.deletedIds && typeof bundleData.deletedIds === 'object'
      ? (bundleData.deletedIds as Record<string, number | string>)
      : {};
  const map = new Map<string, Student>();

  const applyRecord = (raw: any) => {
    if (!raw || typeof raw !== 'object' || (!raw.nama && !raw.id)) return;
    const id = String(raw.id || '').trim();
    if (!id) return;
    const delVal = deletedIds[sanitizeBundleSegment(id)] ?? deletedIds[id];
    const delTs = typeof delVal === 'number' ? delVal : delVal ? Date.parse(String(delVal)) : 0;
    const itemTs = raw.updatedAt
      ? typeof raw.updatedAt === 'number'
        ? raw.updatedAt
        : Date.parse(String(raw.updatedAt)) || 0
      : 0;
    if (delTs > 0 && itemTs <= delTs) {
      map.delete(id);
      return;
    }
    const prev = map.get(id);
    if (!prev) {
      map.set(id, raw as Student);
      return;
    }
    const prevTs = (prev as any).updatedAt
      ? typeof (prev as any).updatedAt === 'number'
        ? (prev as any).updatedAt
        : Date.parse(String((prev as any).updatedAt)) || 0
      : 0;
    if (itemTs >= prevTs) {
      map.set(id, {
        ...prev,
        ...(raw as Student),
        fotoUrl: (raw as Student).fotoUrl || prev.fotoUrl || '',
      });
    }
  };

  if (Array.isArray(bundleData.list)) {
    bundleData.list.forEach(applyRecord);
  }
  const bucket = bundleData.itemsById;
  if (bucket && typeof bucket === 'object' && !Array.isArray(bucket)) {
    Object.values(bucket).forEach(applyRecord);
  }
  return Array.from(map.values());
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
  const sorted = sortStudentsAlphabetically(students);
  localStorage.setItem('sekolahku_students_seeded', 'true');
  saveStoredStudents(sorted);

  try {
    const res = await safeWriteBundledDoc({
      bundleId: IMMUTABLE_BUNDLE_IDS.STUDENTS,
      npsn,
      guardNonEmptyTarget: sorted,
      payload: {
        list: sorted,
        count: sorted.length,
        itemsById: buildStudentsBundleItemsMap(sorted),
        updatedAt: Date.now(),
      },
      merge: false,
    });
    return res.ok;
  } catch (error) {
    if (isQuotaExhaustedError(error)) {
      markFirestoreQuotaPaused(error);
      return false;
    }
    notifyCloudSyncState('offline');
    console.error('Gagal menyimpan batch siswa ke Firestore:', error);
    return false;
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
  const sorted = sortStudentsAlphabetically(mergedAllStudents || []);
  localStorage.setItem('sekolahku_students_seeded', 'true');
  if (sorted.length > 0) {
    saveStoredStudents(sorted);
  }

  const targetList = sorted.length > 0 ? sorted : sortStudentsAlphabetically(affectedStudents || []);
  if (isFirestoreQuotaPaused()) {
    await safeWriteBundledDoc({
      bundleId: IMMUTABLE_BUNDLE_IDS.STUDENTS,
      npsn,
      guardNonEmptyTarget: targetList,
      payload: {
        list: targetList,
        count: targetList.length,
        itemsById: buildStudentsBundleItemsMap(targetList),
        updatedAt: Date.now(),
      },
      merge: false,
    });
    return false;
  }

  notifyCloudSyncState('syncing');
  try {
    if (affectedStudents && affectedStudents.length > 0) {
      const CHUNK_SIZE = 25;
      const nowIso = new Date().toISOString();
      for (let i = 0; i < affectedStudents.length; i += CHUNK_SIZE) {
        if (isFirestoreQuotaPaused()) break;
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
        guardNonEmptyTarget: targetList,
        payload: {
          list: targetList,
          count: targetList.length,
          itemsById: buildStudentsBundleItemsMap(targetList),
          updatedAt: Date.now(),
        },
        merge: false,
      });
    }

    notifyCloudSyncState('connected');
    return true;
  } catch (error) {
    if (isQuotaExhaustedError(error)) {
      markFirestoreQuotaPaused(error);
      await safeWriteBundledDoc({
        bundleId: IMMUTABLE_BUNDLE_IDS.STUDENTS,
        npsn,
        guardNonEmptyTarget: targetList,
        payload: {
          list: targetList,
          count: targetList.length,
          itemsById: buildStudentsBundleItemsMap(targetList),
          updatedAt: Date.now(),
        },
        merge: false,
      }).catch(() => {});
      return false;
    }
    notifyCloudSyncState('offline');
    console.error('Gagal melakukan upsert siswa ke Firestore:', error);
    return false;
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
  const normalizedStudents = students.map((student, idx) => {
    const studentId =
      student.id ||
      (student.nisn ? `std_${student.nisn.trim()}` : `std_${Date.now()}_${idx}`);
    return { ...student, id: studentId };
  });
  const sorted = sortStudentsAlphabetically(normalizedStudents);
  localStorage.setItem('sekolahku_students_seeded', 'true');
  saveStoredStudents(sorted);

  try {
    const res = await safeWriteBundledDoc({
      bundleId: IMMUTABLE_BUNDLE_IDS.STUDENTS,
      npsn,
      guardNonEmptyTarget: sorted,
      payload: {
        list: sorted,
        count: sorted.length,
        itemsById: buildStudentsBundleItemsMap(sorted),
        updatedAt: Date.now(),
      },
      merge: false,
    });
    return res.ok;
  } catch (error) {
    if (isQuotaExhaustedError(error)) {
      markFirestoreQuotaPaused(error);
      return false;
    }
    notifyCloudSyncState('offline');
    console.error('Gagal mengganti koleksi siswa di Firestore:', error);
    return false;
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

  if (isFirestoreQuotaPaused()) {
    enqueueOutboxWrite(['schools', npsn, STUDENTS_COLLECTION, studentId], 'set', payload, true);
    await safeMergeBundledField({
      bundleId: IMMUTABLE_BUNDLE_IDS.STUDENTS,
      npsn,
      rootField: 'itemsById',
      entryKey: studentId,
      entryValue: payload,
    });
    notifyCloudSyncState('offline');
    return false;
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
      extraFields: remainingStudents
        ? {
            list: sortStudentsAlphabetically(remainingStudents),
            count: remainingStudents.length,
          }
        : undefined,
    });
    notifyCloudSyncState('connected');
    return true;
  } catch (error) {
    if (isQuotaExhaustedError(error)) {
      markFirestoreQuotaPaused(error);
    } else {
      notifyCloudSyncState('offline');
    }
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

  isDeletingRef.current = true;
  localStorage.setItem('sekolahku_students_seeded', 'true');
  if (remainingStudents) {
    const sorted = sortStudentsAlphabetically(remainingStudents);
    saveStoredStudents(sorted);
  }

  if (isFirestoreQuotaPaused()) {
    enqueueOutboxWrite(['schools', npsn, STUDENTS_COLLECTION, studentId], 'delete');
    if (remainingStudents) {
      const sorted = sortStudentsAlphabetically(remainingStudents);
      await safeWriteBundledDoc({
        bundleId: IMMUTABLE_BUNDLE_IDS.STUDENTS,
        npsn,
        guardNonEmptyTarget: sorted,
        allowEmptyWrite: true,
        payload: {
          list: sorted,
          itemsById: buildStudentsBundleItemsMap(sorted),
          count: sorted.length,
          updatedAt: Date.now(),
        },
        merge: false,
      });
    }
    isDeletingRef.current = false;
    notifyCloudSyncState('offline');
    return false;
  }

  notifyCloudSyncState('syncing');
  try {
    const docRef = tenantDoc(STUDENTS_COLLECTION, studentId, npsn);
    await deleteDoc(docRef);

    if (remainingStudents) {
      const sorted = sortStudentsAlphabetically(remainingStudents);
      const studentMap = buildStudentsBundleItemsMap(sorted);
      await safeWriteBundledDoc({
        bundleId: IMMUTABLE_BUNDLE_IDS.STUDENTS,
        npsn,
        guardNonEmptyTarget: sorted,
        allowEmptyWrite: true,
        payload: {
          list: sorted,
          itemsById: studentMap,
          count: sorted.length,
          updatedAt: Date.now(),
        },
        merge: false,
      });
    } else {
      await safeDeleteBundledField({
        bundleId: IMMUTABLE_BUNDLE_IDS.STUDENTS,
        npsn,
        rootField: 'itemsById',
        entryKey: studentId,
      });
      await safeMergeBundledField({
        bundleId: IMMUTABLE_BUNDLE_IDS.STUDENTS,
        npsn,
        rootField: 'deletedIds',
        entryKey: studentId,
        entryValue: Date.now(),
      });
    }

    if (!isFirestoreQuotaPaused()) {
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
        if (isQuotaExhaustedError(cleanupErr)) markFirestoreQuotaPaused(cleanupErr);
        console.warn('Secondary cleanup query warning:', cleanupErr);
      }
    }

    // Clean up student account from users bundle
    try {
      const rawUsers = readLocalJsonWithMigration<any>(
        IMMUTABLE_LOCAL_KEYS.USERS,
        ['sekolahku_users'],
        {}
      );
      if (rawUsers && typeof rawUsers === 'object') {
        const usersMap = { ...rawUsers };
        let userDeleted = false;
        Object.entries(usersMap).forEach(([k, u]: [string, any]) => {
          if (u && (u.id === studentId || u.studentId === studentId || u.nisn === studentId)) {
            delete usersMap[k];
            userDeleted = true;
          }
        });
        if (userDeleted) {
          writeImmutableLocalJson(IMMUTABLE_LOCAL_KEYS.USERS, usersMap);
          const usersList = Object.values(usersMap);
          await safeWriteBundledDoc({
            bundleId: IMMUTABLE_BUNDLE_IDS.USERS,
            npsn,
            allowEmptyWrite: true,
            payload: {
              list: usersList,
              usersById: usersMap,
              count: usersList.length,
              updatedAt: Date.now(),
            },
            merge: false,
          });
        }
      }
    } catch (uErr) {
      if (isQuotaExhaustedError(uErr)) markFirestoreQuotaPaused(uErr);
      console.warn('Sync student account deletion warning:', uErr);
    }

    notifyCloudSyncState('connected');
    return true;
  } catch (error) {
    if (isQuotaExhaustedError(error)) {
      markFirestoreQuotaPaused(error);
    } else {
      notifyCloudSyncState('offline');
    }
    enqueueOutboxWrite(['schools', npsn, STUDENTS_COLLECTION, studentId], 'delete');
    console.warn(`Hapus siswa ${studentId} masuk antrean offline:`, error);
    return false;
  } finally {
    isDeletingRef.current = false;
  }
}

export async function deleteMultipleStudentsFromFirestore(
  studentIds: string[],
  remainingStudents: Student[],
  _updatedBy: string = 'admin'
): Promise<boolean> {
  guardReadOnlyFirestore('Hapus Banyak Data Siswa');
  const npsn = resolveTenantNpsn();
  const sorted = sortStudentsAlphabetically(remainingStudents);
  localStorage.setItem('sekolahku_students_seeded', 'true');
  saveStoredStudents(sorted);

  if (isFirestoreQuotaPaused()) {
    await safeWriteBundledDoc({
      bundleId: IMMUTABLE_BUNDLE_IDS.STUDENTS,
      npsn,
      allowEmptyWrite: true,
      payload: {
        list: sorted,
        itemsById: buildStudentsBundleItemsMap(sorted),
        count: sorted.length,
        updatedAt: Date.now(),
      },
      merge: false,
    });
    return false;
  }

  notifyCloudSyncState('syncing');
  try {
    if (studentIds.length > 0) {
      const CHUNK_SIZE = 400;
      const totalChunks = Math.ceil(studentIds.length / CHUNK_SIZE);

      for (let i = 0; i < totalChunks; i++) {
        if (isFirestoreQuotaPaused()) break;
        const chunk = studentIds.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE);
        const batch = writeBatch(db);
        chunk.forEach((id) => {
          const docRef = tenantDoc(STUDENTS_COLLECTION, id, npsn);
          batch.delete(docRef);
        });
        await batch.commit();
      }
    }

    await safeWriteBundledDoc({
      bundleId: IMMUTABLE_BUNDLE_IDS.STUDENTS,
      npsn,
      allowEmptyWrite: true,
      payload: {
        list: sorted,
        itemsById: buildStudentsBundleItemsMap(sorted),
        count: sorted.length,
        updatedAt: Date.now(),
      },
      merge: false,
    });

    notifyCloudSyncState('connected');
    return true;
  } catch (error) {
    if (isQuotaExhaustedError(error)) {
      markFirestoreQuotaPaused(error);
      await safeWriteBundledDoc({
        bundleId: IMMUTABLE_BUNDLE_IDS.STUDENTS,
        npsn,
        allowEmptyWrite: true,
        payload: {
          list: sorted,
          itemsById: buildStudentsBundleItemsMap(sorted),
          count: sorted.length,
          updatedAt: Date.now(),
        },
        merge: false,
      }).catch(() => {});
      return false;
    }
    notifyCloudSyncState('offline');
    console.error('Gagal menghapus batch siswa dari Firestore:', error);
    return false;
  }
}

export async function fetchStudentsFromFirestore(): Promise<Student[]> {
  const npsn = resolveTenantNpsn();
  const tenantPath = `schools/${npsn}/${STUDENTS_COLLECTION}`;
  try {
    const bundledData = await readBundledDocOnce<Record<string, any>>(IMMUTABLE_BUNDLE_IDS.STUDENTS, npsn);
    const bundledList = extractStudentsFromBundledDoc(bundledData);
    if (bundledList.length > 0 || (bundledData && (Array.isArray(bundledData.list) || bundledData.itemsById))) {
      return sortStudentsAlphabetically(bundledList);
    }

    const colRef = tenantCollection(STUDENTS_COLLECTION, npsn);
    const snapshot = await getDocs(query(colRef, limit(1000)));
    const students: Student[] = [];
    snapshot.forEach((docSnap) => {
      students.push({ ...(docSnap.data() as Student), id: docSnap.id });
    });
    if (students.length > 0) {
      return sortStudentsAlphabetically(students);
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
  let bundledReady = false;
  let unsubFallbackCollection: (() => void) | null = null;

  const startFallbackCollectionMigration = () => {
    if (unsubFallbackCollection || migratedLegacy) return;
    migratedLegacy = true;
    const colRef = tenantCollection(STUDENTS_COLLECTION, npsn);
    const boundedQuery = query(colRef, limit(1000));
    unsubFallbackCollection = onSnapshot(
      boundedQuery,
      (snapshot) => {
        if (isDeletingRef.current || bundledReady) return;
        const list: Student[] = [];
        snapshot.forEach((docSnap) => {
          list.push({ ...(docSnap.data() as Student), id: docSnap.id });
        });
        if (list.length > 0) {
          onUpdate(sortStudentsAlphabetically(list));
          return;
        }
        if (!snapshot.metadata?.fromCache) {
          void getDocs(query(collection(db, STUDENTS_COLLECTION), limit(1000)))
            .then((legacySnap) => {
              const legacyList: Student[] = [];
              legacySnap.forEach((d) => {
                legacyList.push({ ...(d.data() as Student), id: d.id });
              });
              onUpdate(sortStudentsAlphabetically(legacyList));
            })
            .catch(() => onUpdate([]));
        }
      },
      (error) => {
        logFirestoreError(error, OperationType.LIST, tenantPath);
        if (onError) onError(error);
      }
    );
  };

  try {
    const unsubBundled = onSnapshot(
      doc(db, 'schools', npsn, 'bundled', IMMUTABLE_BUNDLE_IDS.STUDENTS),
      (snap) => {
        if (isDeletingRef.current) return;
        if (!snap.exists()) {
          if (!snap.metadata?.fromCache && !bundledReady) {
            startFallbackCollectionMigration();
          }
          return;
        }

        const bundleData = snap.data() as Record<string, any>;
        const extracted = extractStudentsFromBundledDoc(bundleData);
        const hasExplicitContainer = Boolean(
          bundleData && (Array.isArray(bundleData.list) || bundleData.itemsById)
        );

        if (extracted.length > 0 || hasExplicitContainer) {
          bundledReady = true;
          if (unsubFallbackCollection) {
            unsubFallbackCollection();
            unsubFallbackCollection = null;
          }
          const sorted = sortStudentsAlphabetically(extracted);
          saveStoredStudents(sorted);
          if (sorted.length > 0) {
            localStorage.setItem('sekolahku_students_seeded', 'true');
          }
          onUpdate(sorted);
        } else if (!snap.metadata?.fromCache) {
          startFallbackCollectionMigration();
        }
      },
      (error) => {
        logFirestoreError(error, OperationType.LIST, `schools/${npsn}/bundled/students`);
        if (onError) onError(error);
      }
    );

    return () => {
      unsubBundled();
      if (unsubFallbackCollection) {
        unsubFallbackCollection();
        unsubFallbackCollection = null;
      }
    };
  } catch (e) {
    logFirestoreError(e, OperationType.LIST, tenantPath);
    return () => {};
  }
}
