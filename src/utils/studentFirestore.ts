import {
  collection,
  doc,
  writeBatch,
  onSnapshot,
  getDocs,
  deleteDoc,
  setDoc,
  query,
  where,
  serverTimestamp,
} from 'firebase/firestore';
import { db, guardReadOnlyFirestore } from './firebase';
import { Student } from '../types';
import { saveStoredStudents } from './storage';

export const STUDENTS_COLLECTION = 'students';

/**
 * Mengurutkan array siswa berdasarkan Nama secara alfabetis (A -> Z)
 */
export function sortStudentsAlphabetically(list: Student[]): Student[] {
  return [...list].sort((a, b) =>
    (a.nama || '').localeCompare(b.nama || '', 'id', { sensitivity: 'base' })
  );
}

/**
 * Menyimpan array siswa dalam batch ke koleksi 'students' di Firebase Firestore.
 * Menggunakan writeBatch(db) dan await batch.commit() dengan pembagian chunk
 * untuk menghindari batas maksimal 500 operasi Firestore per batch.
 */
export async function saveStudentsToFirestoreBatch(
  students: Student[],
  updatedBy: string = 'admin'
): Promise<boolean> {
  guardReadOnlyFirestore('Simpan Batch Data Siswa');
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
          const docRef = doc(db, STUDENTS_COLLECTION, studentId);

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

/**
 * Mengganti seluruh koleksi 'students' di Firestore agar persis sama dengan daftar siswa cadangan
 * (menghapus siswa usang yang tidak ada di cadangan dan menyimpan seluruh siswa cadangan).
 */
export async function replaceStudentsInFirestore(
  students: Student[],
  _updatedBy: string = 'admin'
): Promise<boolean> {
  guardReadOnlyFirestore('Sinkronisasi Koleksi Siswa');
  try {
    const colRef = collection(db, STUDENTS_COLLECTION);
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
        chunk.forEach((id) => batch.delete(doc(db, STUDENTS_COLLECTION, id)));
        await batch.commit();
      }
    }

    if (normalizedStudents.length > 0) {
      const CHUNK_SIZE = 400;
      for (let i = 0; i < normalizedStudents.length; i += CHUNK_SIZE) {
        const chunk = normalizedStudents.slice(i, i + CHUNK_SIZE);
        const batch = writeBatch(db);
        chunk.forEach((student) => {
          const docRef = doc(db, STUDENTS_COLLECTION, student.id);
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

/**
 * Menyimpan atau memperbarui data satu siswa secara permanen di Firestore
 */
export async function saveSingleStudentToFirestore(
  student: Student,
  remainingStudents?: Student[],
  updatedBy: string = 'admin'
): Promise<boolean> {
  guardReadOnlyFirestore('Simpan Data Siswa');
  try {
    const studentId =
      student.id || (student.nisn ? `std_${student.nisn.trim()}` : `std_${Date.now()}`);
    const docRef = doc(db, STUDENTS_COLLECTION, studentId);
    await setDoc(
      docRef,
      {
        ...student,
        id: studentId,
        updatedAt: new Date().toISOString(),
        serverTime: serverTimestamp(),
      },
      { merge: true }
    );

    if (remainingStudents) {
      const sorted = sortStudentsAlphabetically(remainingStudents);
      saveStoredStudents(sorted);
    }
    return true;
  } catch (error) {
    console.error(`Gagal menyimpan siswa ${student.nama} ke Firestore:`, error);
    throw error;
  }
}

/**
 * Menghapus data satu siswa secara permanen dari Firestore (termasuk membersihkan doc legacy jika ada)
 */
export async function deleteStudentFromFirestore(
  studentId: string,
  remainingStudents?: Student[],
  updatedBy: string = 'admin'
): Promise<boolean> {
  guardReadOnlyFirestore('Hapus Data Siswa');
  try {
    // 1. Hapus dokumen berdasarkan document ID langsung
    const docRef = doc(db, STUDENTS_COLLECTION, studentId);
    await deleteDoc(docRef);

    // 2. Pastikan tidak ada dokumen legacy dengan field id == studentId tetapi docId berbeda
    try {
      const colRef = collection(db, STUDENTS_COLLECTION);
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

    // 3. Sinkronkan ke localStorage
    localStorage.setItem('sekolahku_students_seeded', 'true');
    if (remainingStudents) {
      const sorted = sortStudentsAlphabetically(remainingStudents);
      saveStoredStudents(sorted);
    }

    return true;
  } catch (error) {
    console.error(`Gagal menghapus siswa ${studentId} dari Firestore:`, error);
    throw error;
  }
}

/**
 * Menghapus beberapa siswa sekaligus menggunakan writeBatch di Firestore
 */
export async function deleteMultipleStudentsFromFirestore(
  studentIds: string[],
  remainingStudents: Student[],
  updatedBy: string = 'admin'
): Promise<boolean> {
  guardReadOnlyFirestore('Hapus Banyak Data Siswa');
  try {
    if (studentIds.length > 0) {
      const CHUNK_SIZE = 400;
      const totalChunks = Math.ceil(studentIds.length / CHUNK_SIZE);

      for (let i = 0; i < totalChunks; i++) {
        const chunk = studentIds.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE);
        const batch = writeBatch(db);
        chunk.forEach((id) => {
          const docRef = doc(db, STUDENTS_COLLECTION, id);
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

/**
 * Mendapatkan seluruh data siswa dari koleksi Firestore secara langsung (terurut A-Z)
 */
export async function fetchStudentsFromFirestore(): Promise<Student[]> {
  try {
    const colRef = collection(db, STUDENTS_COLLECTION);
    const snapshot = await getDocs(colRef);
    const students: Student[] = [];
    snapshot.forEach((docSnap) => {
      students.push({ ...(docSnap.data() as Student), id: docSnap.id });
    });
    return sortStudentsAlphabetically(students);
  } catch (error) {
    console.error('Gagal mengambil data siswa dari Firestore:', error);
    return [];
  }
}

/**
 * Memasang realtime listener onSnapshot pada koleksi 'students' (selalu terurut A-Z)
 */
export function subscribeToStudentsCollection(
  onUpdate: (students: Student[]) => void,
  onError?: (err: any) => void
): () => void {
  try {
    const colRef = collection(db, STUDENTS_COLLECTION);
    const unsubscribe = onSnapshot(
      colRef,
      (snapshot) => {
        const students: Student[] = [];
        snapshot.forEach((docSnap) => {
          students.push({ ...(docSnap.data() as Student), id: docSnap.id });
        });
        onUpdate(sortStudentsAlphabetically(students));
      },
      (error) => {
        console.error('Error pada listener onSnapshot students:', error);
        if (onError) onError(error);
      }
    );
    return unsubscribe;
  } catch (e) {
    console.error('Gagal mendaftarkan realtime listener students:', e);
    return () => {};
  }
}
