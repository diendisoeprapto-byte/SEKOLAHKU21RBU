import {
  collection,
  doc,
  onSnapshot,
  getDocs,
  deleteField,
  setDoc,
  query,
  limit,
  serverTimestamp,
} from 'firebase/firestore';
import {
  db,
  guardReadOnlyFirestore,
  tenantCollection,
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
  safeWriteBundledDoc,
  sanitizeBundleSegment,
  stripUndefinedDeep,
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
  const res = await safeWriteBundledDoc({
    bundleId: IMMUTABLE_BUNDLE_IDS.STUDENTS,
    npsn,
    guardNonEmptyTarget: targetList,
    payload: {
      count: targetList.length,
      itemsById: buildStudentsBundleItemsMap(targetList),
      updatedAt: Date.now(),
    },
    merge: false,
  });
  return res.ok;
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
  const seg = sanitizeBundleSegment(studentId);
  const nowTs = Date.now();
  const payload = stripUndefinedDeep({
    ...student,
    id: studentId,
    updatedAt: new Date(nowTs).toISOString(),
  });

  if (remainingStudents) {
    const sorted = sortStudentsAlphabetically(remainingStudents);
    saveStoredStudents(sorted);
  }

  const outboxBundlePayload: Record<string, any> = {
    bundleId: IMMUTABLE_BUNDLE_IDS.STUDENTS,
    npsn,
    itemsById: { [seg]: payload },
    ...(remainingStudents ? { count: remainingStudents.length } : {}),
    updatedAt: nowTs,
  };

  if (isFirestoreQuotaPaused()) {
    enqueueOutboxWrite(
      ['schools', npsn, 'bundled', IMMUTABLE_BUNDLE_IDS.STUDENTS],
      'set',
      outboxBundlePayload,
      true
    );
    notifyCloudSyncState('offline');
    return false;
  }

  notifyCloudSyncState('syncing');
  try {
    await setDoc(
      doc(db, 'schools', npsn, 'bundled', IMMUTABLE_BUNDLE_IDS.STUDENTS),
      stripUndefinedDeep({
        ...outboxBundlePayload,
        deletedIds: { [seg]: deleteField() },
        list: deleteField(),
        serverTime: serverTimestamp(),
      }),
      { merge: true }
    );
    notifyCloudSyncState('connected');
    return true;
  } catch (error) {
    if (isQuotaExhaustedError(error)) {
      markFirestoreQuotaPaused(error);
    } else {
      notifyCloudSyncState('offline');
    }
    enqueueOutboxWrite(
      ['schools', npsn, 'bundled', IMMUTABLE_BUNDLE_IDS.STUDENTS],
      'set',
      outboxBundlePayload,
      true
    );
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
  const seg = sanitizeBundleSegment(studentId);
  const nowTs = Date.now();

  isDeletingRef.current = true;
  localStorage.setItem('sekolahku_students_seeded', 'true');
  if (remainingStudents) {
    const sorted = sortStudentsAlphabetically(remainingStudents);
    saveStoredStudents(sorted);
  }

  if (isFirestoreQuotaPaused()) {
    if (remainingStudents) {
      const sorted = sortStudentsAlphabetically(remainingStudents);
      await safeWriteBundledDoc({
        bundleId: IMMUTABLE_BUNDLE_IDS.STUDENTS,
        npsn,
        guardNonEmptyTarget: sorted,
        allowEmptyWrite: true,
        payload: {
          itemsById: buildStudentsBundleItemsMap(sorted),
          deletedIds: { [seg]: nowTs },
          count: sorted.length,
          updatedAt: nowTs,
        },
        merge: false,
      });
    } else {
      enqueueOutboxWrite(
        ['schools', npsn, 'bundled', IMMUTABLE_BUNDLE_IDS.STUDENTS],
        'set',
        {
          bundleId: IMMUTABLE_BUNDLE_IDS.STUDENTS,
          npsn,
          deletedIds: { [seg]: nowTs },
          updatedAt: nowTs,
        },
        true
      );
    }
    isDeletingRef.current = false;
    notifyCloudSyncState('offline');
    return false;
  }

  notifyCloudSyncState('syncing');
  try {
    if (remainingStudents) {
      const sorted = sortStudentsAlphabetically(remainingStudents);
      const studentMap = buildStudentsBundleItemsMap(sorted);
      await safeWriteBundledDoc({
        bundleId: IMMUTABLE_BUNDLE_IDS.STUDENTS,
        npsn,
        guardNonEmptyTarget: sorted,
        allowEmptyWrite: true,
        payload: {
          itemsById: studentMap,
          deletedIds: { [seg]: nowTs },
          count: sorted.length,
          updatedAt: nowTs,
        },
        merge: false,
      });
    } else {
      await setDoc(
        doc(db, 'schools', npsn, 'bundled', IMMUTABLE_BUNDLE_IDS.STUDENTS),
        {
          bundleId: IMMUTABLE_BUNDLE_IDS.STUDENTS,
          npsn,
          itemsById: { [seg]: deleteField() },
          deletedIds: { [seg]: nowTs },
          list: deleteField(),
          updatedAt: nowTs,
          serverTime: serverTimestamp(),
        },
        { merge: true }
      );
    }

    // Clean up student account from users bundle only if matched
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
              updatedAt: nowTs,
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
    if (remainingStudents) {
      const sorted = sortStudentsAlphabetically(remainingStudents);
      enqueueOutboxWrite(
        ['schools', npsn, 'bundled', IMMUTABLE_BUNDLE_IDS.STUDENTS],
        'set',
        {
          bundleId: IMMUTABLE_BUNDLE_IDS.STUDENTS,
          npsn,
          itemsById: buildStudentsBundleItemsMap(sorted),
          deletedIds: { [seg]: nowTs },
          count: sorted.length,
          updatedAt: nowTs,
        },
        false
      );
    }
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

  const nowTs = Date.now();
  const deletedIdsMap: Record<string, number> = {};
  studentIds.forEach((id) => {
    if (id) deletedIdsMap[sanitizeBundleSegment(id)] = nowTs;
  });

  try {
    const res = await safeWriteBundledDoc({
      bundleId: IMMUTABLE_BUNDLE_IDS.STUDENTS,
      npsn,
      allowEmptyWrite: true,
      payload: {
        itemsById: buildStudentsBundleItemsMap(sorted),
        deletedIds: deletedIdsMap,
        count: sorted.length,
        updatedAt: nowTs,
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
