import {
  collection,
  doc,
  writeBatch,
  onSnapshot,
  getDocs,
  deleteDoc,
  deleteField,
  setDoc,
  serverTimestamp,
  query,
  limit,
} from 'firebase/firestore';
import {
  db,
  guardReadOnlyFirestore,
  tenantCollection,
  tenantDoc,
  resolveTenantNpsn,
  enqueueOutboxWrite,
  notifyCloudSyncState,
  isFirestoreQuotaPaused,
  isQuotaExhaustedError,
  markFirestoreQuotaPaused,
} from './firebase';
import { Teacher } from '../types';
import { getStoredTeachers, saveStoredTeachers } from './storage';
import { sortTeachersByHierarchy } from './teacherSync';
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

export const TEACHERS_COLLECTION = 'teachers';
export const MAX_TEACHERS = 60;

export { sortTeachersByHierarchy };

export function sortTeachersAlphabetically(list: Teacher[]): Teacher[] {
  return sortTeachersByHierarchy(list);
}

function buildTeachersBundleItemsMap(teachers: Teacher[]): Record<string, Teacher> {
  const map: Record<string, Teacher> = {};
  teachers.forEach((teacher, idx) => {
    const teacherId = teacher.id || `t_${Date.now()}_${idx}`;
    map[sanitizeBundleSegment(teacherId)] = stripUndefinedDeep({
      ...teacher,
      id: teacherId,
    });
  });
  return map;
}

function extractTeachersFromBundledDoc(bundleData: Record<string, any> | null | undefined): Teacher[] {
  if (!bundleData || typeof bundleData !== 'object') return [];
  const deletedIdsRaw = bundleData.deletedIds;
  const deletedSet = new Set<string>(
    deletedIdsRaw && typeof deletedIdsRaw === 'object' ? Object.keys(deletedIdsRaw) : []
  );

  const byId = new Map<string, Teacher>();
  const register = (raw: any) => {
    if (!raw || typeof raw !== 'object' || !raw.nama) return;
    const id = String(raw.id || '');
    if (!id || deletedSet.has(id) || deletedSet.has(sanitizeBundleSegment(id))) return;
    const prev = byId.get(id);
    if (!prev) {
      byId.set(id, { ...(raw as Teacher), id });
      return;
    }
    const prevTs = String((prev as any).updatedAt || '');
    const curTs = String(raw.updatedAt || '');
    const winner = curTs >= prevTs ? (raw as Teacher) : prev;
    const loser = winner === prev ? (raw as Teacher) : prev;
    byId.set(id, {
      ...loser,
      ...winner,
      id,
      fotoUrl: winner.fotoUrl || loser.fotoUrl || '',
    });
  };

  if (Array.isArray(bundleData.list)) {
    bundleData.list.forEach(register);
  }
  const bucket = bundleData.itemsById;
  if (bucket && typeof bucket === 'object' && !Array.isArray(bucket)) {
    Object.values(bucket).forEach(register);
  }
  return sortTeachersAlphabetically(Array.from(byId.values()));
}

function mergeTeacherCollections(primaryList: Teacher[], bundledList: Teacher[]): Teacher[] {
  if (primaryList.length === 0) return sortTeachersAlphabetically(bundledList);
  if (bundledList.length === 0) return sortTeachersAlphabetically(primaryList);
  const byId = new Map<string, Teacher>();
  bundledList.forEach((t) => {
    if (t?.id) byId.set(t.id, t);
  });
  primaryList.forEach((t) => {
    if (!t?.id) return;
    const prev = byId.get(t.id);
    if (!prev) {
      byId.set(t.id, t);
      return;
    }
    const prevTs = String((prev as any).updatedAt || '');
    const curTs = String((t as any).updatedAt || '');
    const winner = curTs >= prevTs ? t : prev;
    const loser = winner === t ? prev : t;
    byId.set(t.id, {
      ...loser,
      ...winner,
      fotoUrl: winner.fotoUrl || loser.fotoUrl || '',
    });
  });
  return sortTeachersAlphabetically(Array.from(byId.values()));
}

export async function saveSingleTeacherToFirestore(
  teacher: Teacher,
  updatedAllTeachers?: Teacher[]
): Promise<void> {
  guardReadOnlyFirestore('Simpan Data Guru');
  const teacherId = teacher.id || `t_${Date.now()}`;
  const seg = sanitizeBundleSegment(teacherId);
  const npsn = resolveTenantNpsn();
  const payload = stripUndefinedDeep({
    ...teacher,
    id: teacherId,
    updatedAt: new Date().toISOString(),
  });

  const baseList = updatedAllTeachers
    ? updatedAllTeachers.map((t) => (t.id === teacherId ? payload : t))
    : (() => {
        const current = getStoredTeachers();
        const exists = current.some((t) => t.id === teacherId);
        return exists
          ? current.map((t) => (t.id === teacherId ? payload : t))
          : [...current, payload];
      })();

  localStorage.setItem('sekolahku_teachers_seeded', 'true');
  saveStoredTeachers(sortTeachersAlphabetically(baseList));

  const bundleUpdate: Record<string, any> = {
    bundleId: IMMUTABLE_BUNDLE_IDS.TEACHERS,
    npsn,
    itemsById: {
      [seg]: payload,
    },
    deletedIds: {
      [seg]: deleteField(),
    },
    list: sortTeachersAlphabetically(baseList).slice(0, MAX_TEACHERS),
    count: Math.min(baseList.length, MAX_TEACHERS),
    updatedAt: Date.now(),
    serverTime: serverTimestamp(),
  };

  if (isFirestoreQuotaPaused()) {
    notifyCloudSyncState('offline');
    enqueueOutboxWrite(
      ['schools', npsn, 'bundled', IMMUTABLE_BUNDLE_IDS.TEACHERS],
      'set',
      {
        bundleId: IMMUTABLE_BUNDLE_IDS.TEACHERS,
        npsn,
        itemsById: { [seg]: payload },
        list: sortTeachersAlphabetically(baseList).slice(0, MAX_TEACHERS),
        count: Math.min(baseList.length, MAX_TEACHERS),
        updatedAt: Date.now(),
      },
      true
    );
    return;
  }

  notifyCloudSyncState('syncing');
  try {
    await setDoc(
      doc(db, 'schools', npsn, 'bundled', IMMUTABLE_BUNDLE_IDS.TEACHERS),
      stripUndefinedDeep(bundleUpdate),
      { merge: true }
    );
    notifyCloudSyncState('connected');
  } catch (err) {
    if (isQuotaExhaustedError(err)) {
      markFirestoreQuotaPaused(err);
    } else {
      notifyCloudSyncState('offline');
    }
    enqueueOutboxWrite(
      ['schools', npsn, 'bundled', IMMUTABLE_BUNDLE_IDS.TEACHERS],
      'set',
      {
        bundleId: IMMUTABLE_BUNDLE_IDS.TEACHERS,
        npsn,
        itemsById: { [seg]: payload },
        list: sortTeachersAlphabetically(baseList).slice(0, MAX_TEACHERS),
        count: Math.min(baseList.length, MAX_TEACHERS),
        updatedAt: Date.now(),
      },
      true
    );
    console.warn('Simpan guru tertunda di antrean offline:', err);
  }
}

export async function deleteTeacherPermanently(
  teacherId: string,
  teachers: Teacher[],
  npsnInput?: string | null
): Promise<{ success: boolean; updatedTeachers: Teacher[]; targetTeacher?: Teacher }> {
  guardReadOnlyFirestore('Hapus Data Guru & Akun');
  if (!teacherId) {
    return { success: false, updatedTeachers: teachers };
  }

  const targetTeacher = teachers.find((t) => t.id === teacherId);
  const updatedTeachers = teachers.filter((t) => t.id !== teacherId);
  const tenant = resolveTenantNpsn(npsnInput);
  const seg = sanitizeBundleSegment(teacherId);

  isDeletingRef.current = true;
  notifyCloudSyncState('syncing');

  try {
    // 1. Update lokal state & localStorage untuk guru
    localStorage.setItem('sekolahku_teachers_seeded', 'true');
    saveStoredTeachers(updatedTeachers);

    // 2. Baca & update akun login guru di localStorage
    const rawUsers = readLocalJsonWithMigration<any>(
      IMMUTABLE_LOCAL_KEYS.USERS,
      ['sekolahku_users'],
      {}
    );

    let usersArray: any[] = [];
    let usersMap: Record<string, any> = {};

    if (Array.isArray(rawUsers)) {
      usersArray = rawUsers;
      rawUsers.forEach((u: any, idx: number) => {
        const k = sanitizeBundleSegment(u.id || u.username || u.nip || `user_${idx}`);
        usersMap[k] = u;
      });
    } else if (rawUsers && typeof rawUsers === 'object') {
      usersMap = { ...rawUsers };
      usersArray = Object.values(usersMap);
    }

    const targetNip = (targetTeacher?.nip || '').trim();
    const targetUsername = (targetTeacher?.username || '').trim().toLowerCase();

    const isUserMatchingTarget = (u: any) => {
      if (!u) return false;
      if (u.teacherId && u.teacherId === teacherId) return true;
      if (u.id && u.id === teacherId) return true;
      if (targetNip && (u.nip === targetNip || String(u.username || '').trim() === targetNip)) return true;
      if (targetUsername && (String(u.username || '').trim().toLowerCase() === targetUsername || u.id === targetUsername)) return true;
      return false;
    };

    const updatedUsersList = usersArray.filter((u) => !isUserMatchingTarget(u));
    const updatedUsersMap: Record<string, any> = {};
    Object.entries(usersMap).forEach(([k, u]) => {
      if (!isUserMatchingTarget(u)) {
        updatedUsersMap[k] = u;
      }
    });

    writeImmutableLocalJson(IMMUTABLE_LOCAL_KEYS.USERS, updatedUsersMap);

    const nowTs = Date.now();
    const teachersPayload = {
      bundleId: IMMUTABLE_BUNDLE_IDS.TEACHERS,
      npsn: tenant,
      list: updatedTeachers,
      itemsById: buildTeachersBundleItemsMap(updatedTeachers),
      deletedIds: { [seg]: nowTs },
      count: updatedTeachers.length,
      updatedAt: nowTs,
      serverTime: serverTimestamp(),
    };

    const usersPayload = {
      bundleId: IMMUTABLE_BUNDLE_IDS.USERS,
      npsn: tenant,
      list: updatedUsersList,
      usersById: updatedUsersMap,
      count: updatedUsersList.length,
      updatedAt: nowTs,
      serverTime: serverTimestamp(),
    };

    if (isFirestoreQuotaPaused()) {
      enqueueOutboxWrite(
        ['schools', tenant, 'bundled', IMMUTABLE_BUNDLE_IDS.TEACHERS],
        'set',
        teachersPayload,
        false
      );
      enqueueOutboxWrite(
        ['schools', tenant, 'bundled', IMMUTABLE_BUNDLE_IDS.USERS],
        'set',
        usersPayload,
        false
      );
      enqueueOutboxWrite(['schools', tenant, TEACHERS_COLLECTION, teacherId], 'delete');
      notifyCloudSyncState('offline');
      return {
        success: false,
        updatedTeachers,
        targetTeacher,
      };
    }

    // 3. Tulis langsung ke kedua dokumen bundled Firestore dengan merge: false (Clean replacement tanpa resurrect)
    const teachersDocRef = doc(db, 'schools', tenant, 'bundled', IMMUTABLE_BUNDLE_IDS.TEACHERS);
    const usersDocRef = doc(db, 'schools', tenant, 'bundled', IMMUTABLE_BUNDLE_IDS.USERS);

    await Promise.all([
      setDoc(teachersDocRef, teachersPayload, { merge: false }),
      setDoc(usersDocRef, usersPayload, { merge: false }),
    ]);

    // 4. Hapus dokumen individual legacy jika ada
    const individualDeletePromises: Promise<any>[] = [
      deleteDoc(tenantDoc(TEACHERS_COLLECTION, teacherId, tenant)).catch(() => {}),
      deleteDoc(tenantDoc('users', teacherId, tenant)).catch(() => {}),
    ];
    if (targetUsername) {
      individualDeletePromises.push(
        deleteDoc(tenantDoc('users', targetUsername, tenant)).catch(() => {})
      );
    }
    if (targetNip && targetNip !== targetUsername) {
      individualDeletePromises.push(
        deleteDoc(tenantDoc('users', targetNip, tenant)).catch(() => {})
      );
    }
    await Promise.allSettled(individualDeletePromises);

    notifyCloudSyncState('connected');
    return {
      success: true,
      updatedTeachers,
      targetTeacher,
    };
  } catch (err) {
    if (isQuotaExhaustedError(err)) {
      markFirestoreQuotaPaused(err);
    } else {
      notifyCloudSyncState('offline');
    }
    console.warn('Error saat menghapus data guru dari Firestore (tersimpan lokal):', err);
    return {
      success: false,
      updatedTeachers,
      targetTeacher,
    };
  } finally {
    isDeletingRef.current = false;
  }
}

export async function deleteTeacherFromFirestore(
  teacherId: string,
  remainingTeachers?: Teacher[]
): Promise<void> {
  guardReadOnlyFirestore('Hapus Data Guru');
  if (!teacherId) return;
  if (remainingTeachers) {
    const dummyOriginal: Teacher[] = [{ id: teacherId, nama: 'Guru' } as Teacher, ...remainingTeachers];
    await deleteTeacherPermanently(teacherId, dummyOriginal);
    return;
  }
  const npsn = resolveTenantNpsn();
  const seg = sanitizeBundleSegment(teacherId);
  const localRemaining = getStoredTeachers().filter((t) => t.id !== teacherId);
  saveStoredTeachers(localRemaining);

  const tombstonePayload = {
    bundleId: IMMUTABLE_BUNDLE_IDS.TEACHERS,
    npsn,
    list: localRemaining,
    itemsById: {
      [seg]: deleteField(),
    },
    deletedIds: {
      [seg]: Date.now(),
    },
    count: localRemaining.length,
    updatedAt: Date.now(),
    serverTime: serverTimestamp(),
  };

  if (isFirestoreQuotaPaused()) {
    enqueueOutboxWrite(
      ['schools', npsn, 'bundled', IMMUTABLE_BUNDLE_IDS.TEACHERS],
      'set',
      {
        bundleId: IMMUTABLE_BUNDLE_IDS.TEACHERS,
        npsn,
        list: localRemaining,
        deletedIds: { [seg]: Date.now() },
        count: localRemaining.length,
        updatedAt: Date.now(),
      },
      true
    );
    notifyCloudSyncState('offline');
    return;
  }

  notifyCloudSyncState('syncing');
  try {
    await setDoc(
      doc(db, 'schools', npsn, 'bundled', IMMUTABLE_BUNDLE_IDS.TEACHERS),
      tombstonePayload,
      { merge: true }
    );
    await deleteDoc(tenantDoc(TEACHERS_COLLECTION, teacherId, npsn)).catch(() => {});
    notifyCloudSyncState('connected');
  } catch (err) {
    if (isQuotaExhaustedError(err)) {
      markFirestoreQuotaPaused(err);
    } else {
      notifyCloudSyncState('offline');
    }
    enqueueOutboxWrite(
      ['schools', npsn, 'bundled', IMMUTABLE_BUNDLE_IDS.TEACHERS],
      'set',
      {
        bundleId: IMMUTABLE_BUNDLE_IDS.TEACHERS,
        npsn,
        list: localRemaining,
        deletedIds: { [seg]: Date.now() },
        count: localRemaining.length,
        updatedAt: Date.now(),
      },
      true
    );
    console.warn('Hapus guru tertunda di antrean offline:', err);
  }
}

export async function saveTeachersToFirestoreBatch(teachers: Teacher[]): Promise<boolean> {
  guardReadOnlyFirestore('Simpan Batch Data Guru');
  if (isEmptyCorePayload(teachers)) {
    console.warn('[Write-Guard] saveTeachersToFirestoreBatch diblokir karena daftar guru kosong.');
    return false;
  }
  const npsn = resolveTenantNpsn();
  const capped = sortTeachersAlphabetically(teachers).slice(0, MAX_TEACHERS);
  localStorage.setItem('sekolahku_teachers_seeded', 'true');
  saveStoredTeachers(capped);

  if (isFirestoreQuotaPaused()) {
    notifyCloudSyncState('offline');
    return false;
  }

  notifyCloudSyncState('syncing');
  try {
    await safeWriteBundledDoc({
      bundleId: IMMUTABLE_BUNDLE_IDS.TEACHERS,
      npsn,
      guardNonEmptyTarget: capped,
      payload: {
        list: capped,
        count: capped.length,
        itemsById: buildTeachersBundleItemsMap(capped),
      },
      merge: true,
    });

    notifyCloudSyncState('connected');
    return true;
  } catch (error) {
    if (isQuotaExhaustedError(error)) {
      markFirestoreQuotaPaused(error);
      return false;
    }
    notifyCloudSyncState('offline');
    console.error('Gagal menyimpan batch guru/pegawai ke Firestore:', error);
    throw error;
  }
}

export async function replaceTeachersInFirestore(teachers: Teacher[]): Promise<boolean> {
  guardReadOnlyFirestore('Sinkronisasi Koleksi Guru');
  if (isEmptyCorePayload(teachers)) {
    console.warn('[Write-Guard] replaceTeachersInFirestore diblokir agar tidak menghapus seluruh guru di Cloud.');
    return false;
  }
  const npsn = resolveTenantNpsn();
  const normalized = sortTeachersAlphabetically(
    teachers.slice(0, MAX_TEACHERS).map((t, idx) => ({
      ...t,
      id: t.id || `t_${Date.now()}_${idx}`,
      updatedAt: (t as any).updatedAt || new Date().toISOString(),
    }))
  );
  localStorage.setItem('sekolahku_teachers_seeded', 'true');
  saveStoredTeachers(normalized);

  if (isFirestoreQuotaPaused()) {
    enqueueOutboxWrite(
      ['schools', npsn, 'bundled', IMMUTABLE_BUNDLE_IDS.TEACHERS],
      'set',
      {
        bundleId: IMMUTABLE_BUNDLE_IDS.TEACHERS,
        npsn,
        list: normalized,
        count: normalized.length,
        itemsById: buildTeachersBundleItemsMap(normalized),
        updatedAt: Date.now(),
      },
      false
    );
    notifyCloudSyncState('offline');
    return false;
  }

  notifyCloudSyncState('syncing');
  try {
    await safeWriteBundledDoc({
      bundleId: IMMUTABLE_BUNDLE_IDS.TEACHERS,
      npsn,
      guardNonEmptyTarget: normalized,
      payload: {
        list: normalized,
        count: normalized.length,
        itemsById: buildTeachersBundleItemsMap(normalized),
        deletedIds: {},
      },
      merge: false,
    });

    notifyCloudSyncState('connected');
    return true;
  } catch (error) {
    if (isQuotaExhaustedError(error)) {
      markFirestoreQuotaPaused(error);
      return false;
    }
    notifyCloudSyncState('offline');
    console.error('Gagal mengganti koleksi guru/pegawai di Firestore:', error);
    throw error;
  }
}

export async function fetchTeachersFromFirestore(): Promise<Teacher[]> {
  const npsn = resolveTenantNpsn();
  try {
    // 1. Hemat kuota: baca 1 dokumen bundled/teachers terlebih dahulu
    const bundledData = await readBundledDocOnce<Record<string, any>>(
      IMMUTABLE_BUNDLE_IDS.TEACHERS,
      npsn
    );
    const bundledList = extractTeachersFromBundledDoc(bundledData);
    if (bundledList.length > 0 || (bundledData && Array.isArray(bundledData.list))) {
      return bundledList;
    }

    // 2. Migrasi sekali pakai hanya jika bundled/teachers belum pernah dibuat
    const snap = await getDocs(query(tenantCollection(TEACHERS_COLLECTION, npsn), limit(100)));
    const list: Teacher[] = [];
    snap.forEach((docSnap) => {
      const data = docSnap.data() as Teacher;
      if (data && data.nama) {
        list.push({ ...data, id: docSnap.id });
      }
    });
    if (list.length > 0) {
      const sorted = sortTeachersAlphabetically(list);
      void safeWriteBundledDoc({
        bundleId: IMMUTABLE_BUNDLE_IDS.TEACHERS,
        npsn,
        guardNonEmptyTarget: sorted,
        payload: {
          list: sorted,
          count: sorted.length,
          itemsById: buildTeachersBundleItemsMap(sorted),
        },
        merge: true,
      });
      return sorted;
    }

    // 3. Fallback root collection jika masih kosong
    const legacySnap = await getDocs(query(collection(db, TEACHERS_COLLECTION), limit(100)));
    legacySnap.forEach((docSnap) => {
      const data = docSnap.data() as Teacher;
      if (data && data.nama) {
        list.push({ ...data, id: docSnap.id });
      }
    });
    return sortTeachersAlphabetically(list);
  } catch (error) {
    console.warn('Gagal mengambil data guru/pegawai dari Firestore:', error);
    return [];
  }
}

export function subscribeToTeachersCollection(
  onUpdate: (teachers: Teacher[]) => void,
  onError?: (err: any) => void
): () => void {
  const npsn = resolveTenantNpsn();
  let checkedLegacy = false;

  try {
    const unsubBundled = onSnapshot(
      doc(db, 'schools', npsn, 'bundled', IMMUTABLE_BUNDLE_IDS.TEACHERS),
      (snap) => {
        if (isDeletingRef.current) return;

        if (!snap.exists()) {
          if (!snap.metadata?.fromCache && !checkedLegacy) {
            checkedLegacy = true;
            void getDocs(query(tenantCollection(TEACHERS_COLLECTION, npsn), limit(100)))
              .then((legacySnap) => {
                const list: Teacher[] = [];
                legacySnap.forEach((docSnap) => {
                  const data = docSnap.data() as Teacher;
                  if (data && data.nama) {
                    list.push({ ...data, id: docSnap.id });
                  }
                });
                if (list.length > 0) {
                  const sorted = sortTeachersAlphabetically(list);
                  saveStoredTeachers(sorted);
                  localStorage.setItem('sekolahku_teachers_seeded', 'true');
                  onUpdate(sorted);
                  void safeWriteBundledDoc({
                    bundleId: IMMUTABLE_BUNDLE_IDS.TEACHERS,
                    npsn,
                    guardNonEmptyTarget: sorted,
                    payload: {
                      list: sorted,
                      count: sorted.length,
                      itemsById: buildTeachersBundleItemsMap(sorted),
                    },
                    merge: true,
                  });
                }
              })
              .catch(() => {});
          }
          return;
        }

        const data = snap.data() as Record<string, any>;
        const sorted = extractTeachersFromBundledDoc(data);
        const hasExplicitEmpty =
          Array.isArray(data.list) && data.list.length === 0 && !snap.metadata?.fromCache;

        if (sorted.length > 0 || hasExplicitEmpty) {
          saveStoredTeachers(sorted);
          localStorage.setItem('sekolahku_teachers_seeded', 'true');
          onUpdate(sorted);
        }
      },
      (error) => {
        console.warn('Realtime bundled teachers listener warning:', error?.message || error);
        onError?.(error);
      }
    );

    return () => {
      unsubBundled();
    };
  } catch (e) {
    if (onError) onError(e);
    return () => {};
  }
}

export function subscribeToUsersCollection(
  onUpdate?: (usersMap: Record<string, any>, usersList: any[]) => void,
  onError?: (err: any) => void
): () => void {
  const npsn = resolveTenantNpsn();
  try {
    return onSnapshot(
      doc(db, 'schools', npsn, 'bundled', IMMUTABLE_BUNDLE_IDS.USERS),
      (snap) => {
        if (isDeletingRef.current) return;
        if (!snap.exists()) return;

        const data = snap.data();
        let usersMap: Record<string, any> = {};
        let usersList: any[] = [];

        if (data.usersById && typeof data.usersById === 'object') {
          usersMap = { ...data.usersById };
          usersList = Object.values(usersMap);
        }
        if (Array.isArray(data.list)) {
          usersList = data.list;
          if (Object.keys(usersMap).length === 0) {
            data.list.forEach((u: any, idx: number) => {
              const k = sanitizeBundleSegment(u.id || u.username || u.nip || `u_${idx}`);
              usersMap[k] = u;
            });
          }
        }

        writeImmutableLocalJson(IMMUTABLE_LOCAL_KEYS.USERS, usersMap);
        onUpdate?.(usersMap, usersList);
      },
      (err) => {
        console.warn('Realtime bundled users listener warning:', err);
        onError?.(err);
      }
    );
  } catch (err) {
    onError?.(err);
    return () => {};
  }
}
