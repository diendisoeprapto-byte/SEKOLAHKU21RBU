import {
  collection,
  writeBatch,
  onSnapshot,
  getDocs,
  deleteDoc,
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
  OperationType,
} from './firebase';
import { Student } from '../types';
import { saveStoredStudents } from './storage';

export const STUDENTS_COLLECTION = 'students';

export function sortStudentsAlphabetically(list: Student[]): Student[] {
  return [...list].sort((a, b) =>
    (a.nama || '').localeCompare(b.nama || '', 'id', { sensitivity: 'base' })
  );
}

export async function saveStudentsToFirestoreBatch(
  students: Student[],
  _updatedBy: string = 'admin'
): Promise<boolean> {
  guardReadOnlyFirestore('Simpan Batch Data Siswa');
  const npsn = resolveTenantNpsn();
  try {
    if (students && students.length > 0) {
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
            {
              ...student,
              id: studentId,
              updatedAt: new Date().toISOString(),
              serverTime: serverTimestamp(),
            },
            { merge: true }
          );
        });

        await batch.commit();
      }
    }

    const sorted = sortStudentsAlphabetically(students || []);
    localStorage.setItem('sekolahku_students_seeded', 'true');
    saveStoredStudents(sorted);

    return true;
  } catch (error) {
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
  const npsn = resolveTenantNpsn();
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
              {
                ...student,
                id: studentId,
                updatedAt: nowIso,
                serverTime: serverTimestamp(),
              },
              { merge: true }
            );
          })
        );
      }
    }

    const sorted = sortStudentsAlphabetically(mergedAllStudents || []);
    localStorage.setItem('sekolahku_students_seeded', 'true');
    saveStoredStudents(sorted);
    return true;
  } catch (error) {
    console.error('Gagal melakukan upsert siswa ke Firestore:', error);
    throw error;
  }
}

export async function replaceStudentsInFirestore(
  students: Student[],
  _updatedBy: string = 'admin'
): Promise<boolean> {
  guardReadOnlyFirestore('Sinkronisasi Koleksi Siswa');
  const npsn = resolveTenantNpsn();
  try {
    const colRef = tenantCollection(STUDENTS_COLLECTION, npsn);
    const normalizedStudents = (students || []).map((student, idx) => {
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

    if (normalizedStudents.length > 0) {
      const CHUNK_SIZE = 400;
      for (let i = 0; i < normalizedStudents.length; i += CHUNK_SIZE) {
        const chunk = normalizedStudents.slice(i, i + CHUNK_SIZE);
        const batch = writeBatch(db);
        chunk.forEach((student) => {
          const docRef = tenantDoc(STUDENTS_COLLECTION, student.id, npsn);
          batch.set(docRef, {
            ...student,
            updatedAt: new Date().toISOString(),
            serverTime: serverTimestamp(),
          });
        });
        await batch.commit();
      }
    }

    const sorted = sortStudentsAlphabetically(normalizedStudents);
    localStorage.setItem('sekolahku_students_seeded', 'true');
    saveStoredStudents(sorted);
    return true;
  } catch (error) {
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
  const payload = {
    ...student,
    id: studentId,
    updatedAt: new Date().toISOString(),
  };

  if (remainingStudents) {
    const sorted = sortStudentsAlphabetically(remainingStudents);
    saveStoredStudents(sorted);
  }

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
    return true;
  } catch (error) {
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
  const npsn = resolveTenantNpsn();

  localStorage.setItem('sekolahku_students_seeded', 'true');
  if (remainingStudents) {
    const sorted = sortStudentsAlphabetically(remainingStudents);
    saveStoredStudents(sorted);
  }

  try {
    const docRef = tenantDoc(STUDENTS_COLLECTION, studentId, npsn);
    await deleteDoc(docRef);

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

    return true;
  } catch (error) {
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
    }

    const sorted = sortStudentsAlphabetically(remainingStudents);
    localStorage.setItem('sekolahku_students_seeded', 'true');
    saveStoredStudents(sorted);

    return true;
  } catch (error) {
    console.error('Gagal menghapus batch siswa dari Firestore:', error);
    throw error;
  }
}

export async function fetchStudentsFromFirestore(): Promise<Student[]> {
  const npsn = resolveTenantNpsn();
  const tenantPath = `schools/${npsn}/${STUDENTS_COLLECTION}`;
  try {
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

  try {
    const colRef = tenantCollection(STUDENTS_COLLECTION, npsn);
    const boundedQuery = query(colRef, limit(1000));
    const unsubscribe = onSnapshot(
      boundedQuery,
      (snapshot) => {
        const students: Student[] = [];
        snapshot.forEach((docSnap) => {
          students.push({ ...(docSnap.data() as Student), id: docSnap.id });
        });

        if (students.length === 0 && !migratedLegacy && !snapshot.metadata?.fromCache) {
          migratedLegacy = true;
          void getDocs(query(collection(db, STUDENTS_COLLECTION), limit(1000)))
            .then((legacySnap) => {
              const legacyList: Student[] = [];
              legacySnap.forEach((d) => {
                legacyList.push({ ...(d.data() as Student), id: d.id });
              });
              if (legacyList.length > 0) {
                const sorted = sortStudentsAlphabetically(legacyList);
                onUpdate(sorted);
              } else {
                onUpdate([]);
              }
            })
            .catch(() => onUpdate([]));
          return;
        }

        onUpdate(sortStudentsAlphabetically(students));
      },
      (error) => {
        logFirestoreError(error, OperationType.LIST, tenantPath);
        if (onError) onError(error);
      }
    );
    return unsubscribe;
  } catch (e) {
    logFirestoreError(e, OperationType.LIST, tenantPath);
    return () => {};
  }
}
