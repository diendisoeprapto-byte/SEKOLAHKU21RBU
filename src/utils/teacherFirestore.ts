import {
  collection,
  doc,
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
  isCurrentSessionReadOnly,
} from './firebase';
import { Teacher } from '../types';
import { saveStoredTeachers } from './storage';

export const TEACHERS_COLLECTION = 'teachers';
export const MAX_TEACHERS = 60;

export function sortTeachersAlphabetically(list: Teacher[]): Teacher[] {
  return [...list].sort((a, b) =>
    (a.nama || '').localeCompare(b.nama || '', 'id', { sensitivity: 'base' })
  );
}

export async function saveSingleTeacherToFirestore(
  teacher: Teacher,
  updatedAllTeachers?: Teacher[]
): Promise<void> {
  guardReadOnlyFirestore('Simpan Data Guru');
  const teacherId = teacher.id || `t_${Date.now()}`;
  const npsn = resolveTenantNpsn();
  const payload = {
    ...teacher,
    id: teacherId,
    updatedAt: new Date().toISOString(),
  };

  if (updatedAllTeachers) {
    localStorage.setItem('sekolahku_teachers_seeded', 'true');
    saveStoredTeachers(updatedAllTeachers);
  }

  try {
    await setDoc(
      tenantDoc(TEACHERS_COLLECTION, teacherId, npsn),
      {
        ...payload,
        serverTime: serverTimestamp(),
      },
      { merge: true }
    );
  } catch (err) {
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

  try {
    await deleteDoc(tenantDoc(TEACHERS_COLLECTION, teacherId, npsn));
  } catch (err) {
    enqueueOutboxWrite(['schools', npsn, TEACHERS_COLLECTION, teacherId], 'delete');
    console.warn('Hapus guru tertunda di antrean offline:', err);
  }
}

export async function saveTeachersToFirestoreBatch(teachers: Teacher[]): Promise<boolean> {
  guardReadOnlyFirestore('Simpan Batch Data Guru');
  const npsn = resolveTenantNpsn();
  try {
    const capped = (teachers || []).slice(0, MAX_TEACHERS);
    if (capped.length > 0) {
      const batch = writeBatch(db);
      capped.forEach((teacher, idx) => {
        const teacherId = teacher.id || `t_${Date.now()}_${idx}`;
        batch.set(
          tenantDoc(TEACHERS_COLLECTION, teacherId, npsn),
          {
            ...teacher,
            id: teacherId,
            updatedAt: new Date().toISOString(),
            serverTime: serverTimestamp(),
          },
          { merge: true }
        );
      });
      await batch.commit();
    }

    localStorage.setItem('sekolahku_teachers_seeded', 'true');
    saveStoredTeachers(capped);
    return true;
  } catch (error) {
    console.error('Gagal menyimpan batch guru/pegawai ke Firestore:', error);
    throw error;
  }
}

export async function replaceTeachersInFirestore(teachers: Teacher[]): Promise<boolean> {
  guardReadOnlyFirestore('Sinkronisasi Koleksi Guru');
  const npsn = resolveTenantNpsn();
  try {
    const colRef = tenantCollection(TEACHERS_COLLECTION, npsn);
    const normalized = (teachers || []).slice(0, MAX_TEACHERS).map((t, idx) => ({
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

    if (normalized.length > 0) {
      const batch = writeBatch(db);
      normalized.forEach((teacher) => {
        batch.set(
          tenantDoc(TEACHERS_COLLECTION, teacher.id, npsn),
          {
            ...teacher,
            updatedAt: new Date().toISOString(),
            serverTime: serverTimestamp(),
          },
          { merge: true }
        );
      });
      await batch.commit();
    }

    localStorage.setItem('sekolahku_teachers_seeded', 'true');
    saveStoredTeachers(normalized);
    return true;
  } catch (error) {
    console.error('Gagal mengganti koleksi guru/pegawai di Firestore:', error);
    throw error;
  }
}

export async function fetchTeachersFromFirestore(): Promise<Teacher[]> {
  const npsn = resolveTenantNpsn();
  try {
    const snap = await getDocs(query(tenantCollection(TEACHERS_COLLECTION, npsn), limit(100)));
    const list: Teacher[] = [];
    snap.forEach((docSnap) => {
      const data = docSnap.data() as Teacher;
      if (data && data.nama) {
        list.push({ ...data, id: docSnap.id });
      }
    });
    if (list.length > 0) {
      return sortTeachersAlphabetically(list);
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

  try {
    return onSnapshot(
      query(tenantCollection(TEACHERS_COLLECTION, npsn), limit(100)),
      (snapshot) => {
        const list: Teacher[] = [];
        snapshot.forEach((docSnap) => {
          const data = docSnap.data() as Teacher;
          if (data && data.nama) {
            list.push({ ...data, id: docSnap.id });
          }
        });

        if (list.length === 0 && !migratedLegacy && !snapshot.metadata?.fromCache) {
          migratedLegacy = true;
          void getDocs(query(collection(db, TEACHERS_COLLECTION), limit(100)))
            .then((legacySnap) => {
              const legacyList: Teacher[] = [];
              legacySnap.forEach((d) => {
                const data = d.data() as Teacher;
                if (data && data.nama) legacyList.push({ ...data, id: d.id });
              });
              if (legacyList.length > 0) {
                onUpdate(sortTeachersAlphabetically(legacyList));
                if (!isCurrentSessionReadOnly()) {
                  void saveTeachersToFirestoreBatch(legacyList).catch(() => {});
                }
              } else {
                onUpdate([]);
              }
            })
            .catch(() => onUpdate([]));
          return;
        }

        onUpdate(sortTeachersAlphabetically(list));
      },
      (error) => {
        console.warn('Realtime teachers listener warning:', error?.message || error);
        if (onError) onError(error);
      }
    );
  } catch (e) {
    if (onError) onError(e);
    return () => {};
  }
}
