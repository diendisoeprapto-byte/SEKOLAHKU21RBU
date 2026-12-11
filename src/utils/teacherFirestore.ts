import {
  collection,
  writeBatch,
  onSnapshot,
  getDocs,
  deleteDoc,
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
} from './firebase';
import { Teacher } from '../types';
import { saveStoredTeachers } from './storage';
import { sortTeachersByHierarchy } from './teacherSync';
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
  const bucket = bundleData.itemsById;
  if (!bucket || typeof bucket !== 'object' || Array.isArray(bucket)) return [];
  const list: Teacher[] = [];
  Object.values(bucket).forEach((raw: any) => {
    if (raw && typeof raw === 'object' && raw.nama) {
      list.push(raw as Teacher);
    }
  });
  return list;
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
  const npsn = resolveTenantNpsn();
  const payload = stripUndefinedDeep({
    ...teacher,
    id: teacherId,
    updatedAt: new Date().toISOString(),
  });

  if (updatedAllTeachers) {
    localStorage.setItem('sekolahku_teachers_seeded', 'true');
    saveStoredTeachers(updatedAllTeachers);
  }

  notifyCloudSyncState('syncing');
  try {
    await setDoc(
      tenantDoc(TEACHERS_COLLECTION, teacherId, npsn),
      {
        ...payload,
        serverTime: serverTimestamp(),
      },
      { merge: true }
    );
    await safeMergeBundledField({
      bundleId: IMMUTABLE_BUNDLE_IDS.TEACHERS,
      npsn,
      rootField: 'itemsById',
      entryKey: teacherId,
      entryValue: payload,
    });
    notifyCloudSyncState('connected');
  } catch (err) {
    notifyCloudSyncState('offline');
    enqueueOutboxWrite(['schools', npsn, TEACHERS_COLLECTION, teacherId], 'set', payload, true);
    console.warn('Simpan guru tertunda di antrean offline:', err);
  }
}

export async function deleteTeacherFromFirestore(
  teacherId: string,
  remainingTeachers?: Teacher[]
): Promise<void> {
  guardReadOnlyFirestore('Hapus Data Guru');
  if (!teacherId) return;
  const npsn = resolveTenantNpsn();

  if (remainingTeachers) {
    localStorage.setItem('sekolahku_teachers_seeded', 'true');
    saveStoredTeachers(remainingTeachers);
  }

  notifyCloudSyncState('syncing');
  try {
    await deleteDoc(tenantDoc(TEACHERS_COLLECTION, teacherId, npsn));
    await safeDeleteBundledField({
      bundleId: IMMUTABLE_BUNDLE_IDS.TEACHERS,
      npsn,
      rootField: 'itemsById',
      entryKey: teacherId,
    });
    notifyCloudSyncState('connected');
  } catch (err) {
    notifyCloudSyncState('offline');
    enqueueOutboxWrite(['schools', npsn, TEACHERS_COLLECTION, teacherId], 'delete');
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
  notifyCloudSyncState('syncing');
  try {
    const capped = teachers.slice(0, MAX_TEACHERS);
    const batch = writeBatch(db);
    capped.forEach((teacher, idx) => {
      const teacherId = teacher.id || `t_${Date.now()}_${idx}`;
      batch.set(
        tenantDoc(TEACHERS_COLLECTION, teacherId, npsn),
        stripUndefinedDeep({
          ...teacher,
          id: teacherId,
          updatedAt: new Date().toISOString(),
          serverTime: serverTimestamp(),
        }),
        { merge: true }
      );
    });
    await batch.commit();

    await safeWriteBundledDoc({
      bundleId: IMMUTABLE_BUNDLE_IDS.TEACHERS,
      npsn,
      guardNonEmptyTarget: capped,
      payload: {
        count: capped.length,
        itemsById: buildTeachersBundleItemsMap(capped),
      },
      merge: true,
    });

    localStorage.setItem('sekolahku_teachers_seeded', 'true');
    saveStoredTeachers(capped);
    notifyCloudSyncState('connected');
    return true;
  } catch (error) {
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
  notifyCloudSyncState('syncing');
  try {
    const colRef = tenantCollection(TEACHERS_COLLECTION, npsn);
    const normalized = teachers.slice(0, MAX_TEACHERS).map((t, idx) => ({
      ...t,
      id: t.id || `t_${Date.now()}_${idx}`,
    }));

    const targetIds = new Set(normalized.map((t) => t.id));
    const existingSnap = await getDocs(colRef);
    const staleIds: string[] = [];
    existingSnap.forEach((docSnap) => {
      if (!targetIds.has(docSnap.id)) {
        staleIds.push(docSnap.id);
      }
    });

    if (staleIds.length > 0) {
      const batch = writeBatch(db);
      staleIds.forEach((id) => batch.delete(tenantDoc(TEACHERS_COLLECTION, id, npsn)));
      await batch.commit();
    }

    const batch = writeBatch(db);
    normalized.forEach((teacher) => {
      batch.set(
        tenantDoc(TEACHERS_COLLECTION, teacher.id, npsn),
        stripUndefinedDeep({
          ...teacher,
          updatedAt: new Date().toISOString(),
          serverTime: serverTimestamp(),
        }),
        { merge: true }
      );
    });
    await batch.commit();

    await safeWriteBundledDoc({
      bundleId: IMMUTABLE_BUNDLE_IDS.TEACHERS,
      npsn,
      guardNonEmptyTarget: normalized,
      payload: {
        count: normalized.length,
        itemsById: buildTeachersBundleItemsMap(normalized),
      },
      merge: false,
    });

    localStorage.setItem('sekolahku_teachers_seeded', 'true');
    saveStoredTeachers(normalized);
    notifyCloudSyncState('connected');
    return true;
  } catch (error) {
    notifyCloudSyncState('offline');
    console.error('Gagal mengganti koleksi guru/pegawai di Firestore:', error);
    throw error;
  }
}

export async function fetchTeachersFromFirestore(): Promise<Teacher[]> {
  const npsn = resolveTenantNpsn();
  try {
    const [snap, bundledData] = await Promise.all([
      getDocs(query(tenantCollection(TEACHERS_COLLECTION, npsn), limit(100))),
      readBundledDocOnce<Record<string, any>>(IMMUTABLE_BUNDLE_IDS.TEACHERS, npsn),
    ]);
    const list: Teacher[] = [];
    snap.forEach((docSnap) => {
      const data = docSnap.data() as Teacher;
      if (data && data.nama) {
        list.push({ ...data, id: docSnap.id });
      }
    });
    const bundledList = extractTeachersFromBundledDoc(bundledData);
    if (list.length > 0 || bundledList.length > 0) {
      return mergeTeacherCollections(list, bundledList);
    }

    // Fallback read from legacy root collection once if tenant collection is still empty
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
  let migratedLegacy = false;
  let primaryList: Teacher[] = [];
  let bundledList: Teacher[] = [];
  let primaryReady = false;
  let bundledReady = false;

  const emitMerged = (fromCache: boolean) => {
    const merged = mergeTeacherCollections(primaryList, bundledList);
    if (merged.length > 0) {
      onUpdate(merged);
      return;
    }
    if (!fromCache && primaryReady) {
      onUpdate([]);
    }
  };

  try {
    const unsubCollection = onSnapshot(
      query(tenantCollection(TEACHERS_COLLECTION, npsn), limit(100)),
      (snapshot) => {
        const list: Teacher[] = [];
        snapshot.forEach((docSnap) => {
          const data = docSnap.data() as Teacher;
          if (data && data.nama) {
            list.push({ ...data, id: docSnap.id });
          }
        });
        primaryList = list;
        primaryReady = true;

        if (
          list.length === 0 &&
          bundledList.length === 0 &&
          !migratedLegacy &&
          !snapshot.metadata?.fromCache
        ) {
          migratedLegacy = true;
          void getDocs(query(collection(db, TEACHERS_COLLECTION), limit(100)))
            .then((legacySnap) => {
              const legacyList: Teacher[] = [];
              legacySnap.forEach((d) => {
                const data = d.data() as Teacher;
                if (data && data.nama) legacyList.push({ ...data, id: d.id });
              });
              if (legacyList.length > 0) {
                primaryList = legacyList;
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
        console.warn('Realtime teachers listener warning:', error?.message || error);
        if (onError) onError(error);
      }
    );

    const unsubBundled = subscribeToBundledDoc<Record<string, any>>({
      bundleId: IMMUTABLE_BUNDLE_IDS.TEACHERS,
      npsn,
      onData: (bundleData, meta) => {
        bundledList = extractTeachersFromBundledDoc(bundleData);
        bundledReady = true;
        if (bundledList.length > 0 || primaryReady) {
          emitMerged(meta.fromCache && !primaryReady);
        }
      },
    });

    return () => {
      unsubCollection();
      unsubBundled();
    };
  } catch (e) {
    if (onError) onError(e);
    return () => {};
  }
}
