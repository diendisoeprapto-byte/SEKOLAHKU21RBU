import {
  collection,
  doc,
  writeBatch,
  onSnapshot,
  getDocs,
  getDoc,
  deleteDoc,
  setDoc,
  serverTimestamp,
  QuerySnapshot,
  DocumentData,
} from 'firebase/firestore';
import {
  db,
  guardReadOnlyFirestore,
  isFirestoreQuotaPaused,
  isQuotaExhaustedError,
  markFirestoreQuotaPaused,
} from './firebase';
import { CBTExam, CBTQuestion } from '../types';
import { runWithoutStorageSync, saveStoredCBTExams, safeSetLocalStorage } from './storage';
import {
  saveSeparatedCbtExamToTenant,
  deleteSeparatedExamFromTenant,
} from './examAnswerKeyFirestore';

export const CBT_EXAMS_COLLECTION = 'cbt_exams';
const SOAL_CHUNK_MARKER = '__soalchunk_';
const SAFE_EXAM_DOC_BYTES = 450_000;
const SAFE_CHUNK_BYTES = 350_000;

function sanitizeExamId(rawId?: string, fallbackIdx: number = 0): string {
  const base = (rawId || `cbt_exam_${Date.now()}_${fallbackIdx}`).trim();
  return base.replace(/\//g, '_') || `cbt_exam_${Date.now()}_${fallbackIdx}`;
}

function stripUndefinedDeep<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, any> = {};
    Object.entries(value as Record<string, any>).forEach(([k, v]) => {
      if (v !== undefined) {
        out[k] = stripUndefinedDeep(v);
      }
    });
    return out as T;
  }
  return value;
}

function getUtf8ByteLength(obj: unknown): number {
  const str = JSON.stringify(obj);
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(str).length;
  }
  return str.length * 2;
}

function partitionQuestionsIntoSafeChunks(questions: CBTQuestion[]): CBTQuestion[][] {
  if (!Array.isArray(questions) || questions.length === 0) return [];
  const chunks: CBTQuestion[][] = [];
  let current: CBTQuestion[] = [];
  let currentBytes = 2;

  for (const q of questions) {
    const qBytes = getUtf8ByteLength(q) + 2;
    if (current.length > 0 && currentBytes + qBytes > SAFE_CHUNK_BYTES) {
      chunks.push(current);
      current = [q];
      currentBytes = 2 + qBytes;
    } else {
      current.push(q);
      currentBytes += qBytes;
    }
  }
  if (current.length > 0) {
    chunks.push(current);
  }
  return chunks;
}

async function deleteChunkDocsRange(examId: string, fromIdx: number, toExclusive: number): Promise<void> {
  if (toExclusive <= fromIdx) return;
  const deletes: Promise<void>[] = [];
  for (let i = fromIdx; i < toExclusive; i++) {
    deletes.push(deleteDoc(doc(db, CBT_EXAMS_COLLECTION, `${examId}${SOAL_CHUNK_MARKER}${i}`)).catch(() => {}));
  }
  await Promise.all(deletes);
}

export function sortCbtExamsOrder(
  list: Array<CBTExam & { orderIndex?: number; updatedAt?: string }>
): CBTExam[] {
  return [...list]
    .sort((a, b) => {
      const hasOrdA = typeof a.orderIndex === 'number';
      const hasOrdB = typeof b.orderIndex === 'number';
      if (hasOrdA && hasOrdB && a.orderIndex !== b.orderIndex) {
        return (a.orderIndex as number) - (b.orderIndex as number);
      }
      if (hasOrdA !== hasOrdB) return hasOrdA ? -1 : 1;
      return String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''));
    })
    .map(
      ({
        orderIndex: _oi,
        updatedAt: _ua,
        serverTime: _st,
        isSoalChunk: _isc,
        soalChunkCount: _scc,
        parentExamId: _pid,
        chunkIndex: _ci,
        ...ex
      }: any) => ex as CBTExam
    );
}

function assembleCbtExamsFromSnapshot(snapshot: QuerySnapshot<DocumentData>): CBTExam[] {
  const parents: Array<CBTExam & { orderIndex?: number; updatedAt?: string; soalChunkCount?: number }> = [];
  const chunksByParent = new Map<string, Array<{ chunkIndex: number; soalList: CBTQuestion[] }>>();

  snapshot.forEach((docSnap) => {
    const raw = docSnap.data() as any;
    const isChunk = raw?.isSoalChunk === true || docSnap.id.includes(SOAL_CHUNK_MARKER);
    if (isChunk) {
      const parentId = String(raw?.parentExamId || docSnap.id.split(SOAL_CHUNK_MARKER)[0] || '');
      const chunkIdx =
        typeof raw?.chunkIndex === 'number'
          ? raw.chunkIndex
          : Number(docSnap.id.split(SOAL_CHUNK_MARKER)[1] || 0);
      if (parentId) {
        const list = chunksByParent.get(parentId) || [];
        list.push({
          chunkIndex: Number.isFinite(chunkIdx) ? chunkIdx : 0,
          soalList: Array.isArray(raw?.soalList) ? (raw.soalList as CBTQuestion[]) : [],
        });
        chunksByParent.set(parentId, list);
      }
      return;
    }

    parents.push({ ...(raw as CBTExam), id: docSnap.id });
  });

  const assembled = parents.map((parent) => {
    const chunkEntries = chunksByParent.get(parent.id);
    if (
      chunkEntries &&
      chunkEntries.length > 0 &&
      ((parent.soalChunkCount && parent.soalChunkCount > 0) ||
        !Array.isArray(parent.soalList) ||
        parent.soalList.length === 0)
    ) {
      const mergedSoal = [...chunkEntries]
        .sort((a, b) => a.chunkIndex - b.chunkIndex)
        .flatMap((entry) => entry.soalList);
      return {
        ...parent,
        soalList: mergedSoal,
      };
    }
    return {
      ...parent,
      soalList: Array.isArray(parent.soalList) ? parent.soalList : [],
    };
  });

  return sortCbtExamsOrder(assembled);
}

/**
 * Menyimpan satu paket ujian CBT secara langsung dan real-time ke koleksi 'cbt_exams' di Firestore.
 * Secara otomatis memecah soalList ke dokumen chunk jika ukuran mendekati batas 1 MiB Firestore
 * agar mampu menampung 50+ butir soal per paket beserta gambar.
 */
const withCbtExamTimeout = async <T,>(
  promise: Promise<T>,
  ms: number,
  fallback: T
): Promise<T> => {
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((resolve) => {
        timer = setTimeout(() => resolve(fallback), ms);
      }),
    ]);
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
};

/**
 * Menyimpan satu paket ujian CBT secara langsung ke koleksi 'cbt_exams' di Firestore.
 * Secara otomatis memecah soalList ke dokumen chunk jika ukuran mendekati batas 1 MiB Firestore
 * agar mampu menampung 50+ butir soal per paket beserta gambar.
 */
export async function saveCbtExamToFirestore(
  exam: CBTExam,
  orderIndex?: number
): Promise<boolean> {
  guardReadOnlyFirestore('Simpan Paket Ujian CBT');
  if (isFirestoreQuotaPaused()) return false;
  try {
    const examId = sanitizeExamId(exam.id);
    const docRef = doc(db, CBT_EXAMS_COLLECTION, examId);
    const nowIso = new Date().toISOString();

    let prevChunkCount = 0;
    const prevSnap = await withCbtExamTimeout(getDoc(docRef).catch(() => null), 2500, null);
    if (prevSnap && prevSnap.exists()) {
      prevChunkCount = Number(prevSnap.data()?.soalChunkCount || 0);
    }

    const cleanExam = stripUndefinedDeep({
      ...exam,
      id: examId,
      ...(typeof orderIndex === 'number' ? { orderIndex } : {}),
      isSoalChunk: false,
      updatedAt: nowIso,
    });

    const byteSize = getUtf8ByteLength(cleanExam);
    let primaryWriteOk = false;

    if (byteSize <= SAFE_EXAM_DOC_BYTES) {
      await Promise.all([
        withCbtExamTimeout(
          setDoc(
            docRef,
            {
              ...cleanExam,
              soalChunkCount: 0,
              serverTime: serverTimestamp(),
            },
            { merge: true }
          ).then(() => {
            primaryWriteOk = true;
          }),
          6000,
          undefined
        ),
        prevChunkCount > 0
          ? withCbtExamTimeout(deleteChunkDocsRange(examId, 0, prevChunkCount), 4000, undefined)
          : Promise.resolve(),
        withCbtExamTimeout(
          saveSeparatedCbtExamToTenant({
            ...exam,
            id: examId,
          }),
          6000,
          false
        ),
      ]);
    } else {
      const chunks = partitionQuestionsIntoSafeChunks(cleanExam.soalList || []);
      const CHUNK_CONCURRENCY = 4;
      for (let i = 0; i < chunks.length; i += CHUNK_CONCURRENCY) {
        await Promise.all(
          chunks.slice(i, i + CHUNK_CONCURRENCY).map((chunkList, offset) => {
            const idx = i + offset;
            const chunkId = `${examId}${SOAL_CHUNK_MARKER}${idx}`;
            const chunkDoc = stripUndefinedDeep({
              id: chunkId,
              isSoalChunk: true,
              parentExamId: examId,
              chunkIndex: idx,
              soalList: chunkList,
              updatedAt: nowIso,
            });
            return withCbtExamTimeout(
              setDoc(doc(db, CBT_EXAMS_COLLECTION, chunkId), {
                ...chunkDoc,
                serverTime: serverTimestamp(),
              }),
              6000,
              undefined
            );
          })
        );
      }

      const { soalList: _omitted, ...headerWithoutSoal } = cleanExam;
      await Promise.all([
        withCbtExamTimeout(
          setDoc(
            docRef,
            {
              ...headerWithoutSoal,
              soalList: [],
              soalChunkCount: chunks.length,
              serverTime: serverTimestamp(),
            },
            { merge: true }
          ).then(() => {
            primaryWriteOk = true;
          }),
          6000,
          undefined
        ),
        prevChunkCount > chunks.length
          ? withCbtExamTimeout(deleteChunkDocsRange(examId, chunks.length, prevChunkCount), 4000, undefined)
          : Promise.resolve(),
        withCbtExamTimeout(
          saveSeparatedCbtExamToTenant({
            ...exam,
            id: examId,
          }),
          6000,
          false
        ),
      ]);
    }

    safeSetLocalStorage('sekolahku_cbt_exams_seeded', 'true');
    return primaryWriteOk;
  } catch (error) {
    if (isQuotaExhaustedError(error)) markFirestoreQuotaPaused(error);
    console.error(`Gagal menyimpan paket CBT ${exam.id} ke Firestore:`, error);
    return false;
  }
}

/**
 * Menghapus satu paket ujian CBT (beserta dokumen chunk soal jika ada) dari koleksi 'cbt_exams' di Firestore.
 */
export async function deleteCbtExamFromFirestore(examId: string): Promise<boolean> {
  guardReadOnlyFirestore('Hapus Paket Ujian CBT');
  if (isFirestoreQuotaPaused()) return false;
  try {
    const safeId = sanitizeExamId(examId);
    let prevChunkCount = 0;
    try {
      const prevSnap = await getDoc(doc(db, CBT_EXAMS_COLLECTION, safeId));
      if (prevSnap.exists()) {
        prevChunkCount = Number(prevSnap.data()?.soalChunkCount || 0);
      }
    } catch {
      prevChunkCount = 0;
    }

    await deleteDoc(doc(db, CBT_EXAMS_COLLECTION, safeId));
    if (prevChunkCount > 0 && !isFirestoreQuotaPaused()) {
      await deleteChunkDocsRange(safeId, 0, prevChunkCount);
    }
    if (!isFirestoreQuotaPaused()) {
      await deleteSeparatedExamFromTenant(safeId);
    }
    safeSetLocalStorage('sekolahku_cbt_exams_seeded', 'true');
    return true;
  } catch (error) {
    if (isQuotaExhaustedError(error)) markFirestoreQuotaPaused(error);
    console.error(`Gagal menghapus paket CBT ${examId} dari Firestore:`, error);
    return false;
  }
}

/**
 * Menyimpan daftar paket ujian CBT ke koleksi 'cbt_exams' di Firestore dengan proteksi chunking otomatis.
 */
export async function saveCbtExamsBatchToFirestore(exams: CBTExam[]): Promise<boolean> {
  guardReadOnlyFirestore('Simpan Batch Paket Ujian CBT');
  if (isFirestoreQuotaPaused()) return false;
  try {
    let allOk = true;
    if (exams && exams.length > 0) {
      const CONCURRENCY = 4;
      for (let i = 0; i < exams.length; i += CONCURRENCY) {
        if (isFirestoreQuotaPaused()) return false;
        const results = await Promise.all(
          exams.slice(i, i + CONCURRENCY).map((exam, offset) => saveCbtExamToFirestore(exam, i + offset))
        );
        if (results.some((ok) => !ok)) {
          allOk = false;
        }
      }
    }
    safeSetLocalStorage('sekolahku_cbt_exams_seeded', 'true');
    return allOk;
  } catch (error) {
    if (isQuotaExhaustedError(error)) markFirestoreQuotaPaused(error);
    console.error('Gagal menyimpan batch paket CBT ke Firestore:', error);
    return false;
  }
}

/**
 * Mengganti penuh isi koleksi 'cbt_exams' di Firestore (dipakai saat Restore Backup).
 */
export async function replaceCbtExamsInFirestore(exams: CBTExam[]): Promise<boolean> {
  guardReadOnlyFirestore('Sinkronisasi Koleksi Ujian CBT');
  const normalized = (exams || []).map((ex, idx) => ({
    ...ex,
    id: sanitizeExamId(ex.id, idx),
  }));
  safeSetLocalStorage('sekolahku_cbt_exams_seeded', 'true');
  runWithoutStorageSync(() => {
    saveStoredCBTExams(normalized);
  });
  if (isFirestoreQuotaPaused()) return false;
  try {
    const targetIds = new Set(normalized.map((ex) => ex.id));

    const existingSnap = await getDocs(collection(db, CBT_EXAMS_COLLECTION));
    const staleIds: string[] = [];
    existingSnap.forEach((docSnap) => {
      const raw = docSnap.data() as any;
      const parentId = raw?.isSoalChunk ? String(raw?.parentExamId || '') : docSnap.id;
      if (!targetIds.has(docSnap.id) && !(parentId && targetIds.has(parentId))) {
        staleIds.push(docSnap.id);
      }
    });

    if (staleIds.length > 0) {
      const CHUNK_SIZE = 350;
      for (let i = 0; i < staleIds.length; i += CHUNK_SIZE) {
        if (isFirestoreQuotaPaused()) return false;
        const chunk = staleIds.slice(i, i + CHUNK_SIZE);
        const batch = writeBatch(db);
        chunk.forEach((id) => batch.delete(doc(db, CBT_EXAMS_COLLECTION, id)));
        await batch.commit();
        for (const staleId of chunk) {
          if (!staleId.includes(SOAL_CHUNK_MARKER) && !isFirestoreQuotaPaused()) {
            await deleteSeparatedExamFromTenant(staleId);
          }
        }
      }
    }

    if (normalized.length > 0 && !isFirestoreQuotaPaused()) {
      await saveCbtExamsBatchToFirestore(normalized);
    }

    return true;
  } catch (error) {
    if (isQuotaExhaustedError(error)) {
      markFirestoreQuotaPaused(error);
      return false;
    }
    console.error('Gagal mengganti koleksi CBT di Firestore:', error);
    throw error;
  }
}

/**
 * Mengambil seluruh paket ujian CBT dari koleksi 'cbt_exams' di Firestore.
 */
export async function fetchCbtExamsFromFirestore(): Promise<CBTExam[]> {
  try {
    const snapshot = await getDocs(collection(db, CBT_EXAMS_COLLECTION));
    return assembleCbtExamsFromSnapshot(snapshot);
  } catch (error) {
    console.error('Gagal mengambil paket CBT dari Firestore:', error);
    return [];
  }
}

/**
 * Memasang real-time onSnapshot listener untuk koleksi 'cbt_exams' di Firestore.
 */
export function subscribeToCbtExamsCollection(
  onUpdate: (exams: CBTExam[]) => void,
  onError?: (err: any) => void
): () => void {
  try {
    const colRef = collection(db, CBT_EXAMS_COLLECTION);
    return onSnapshot(
      colRef,
      (snapshot) => {
        onUpdate(assembleCbtExamsFromSnapshot(snapshot));
      },
      (error) => {
        console.warn('CBT exams onSnapshot listener info:', error?.message);
        if (onError) onError(error);
      }
    );
  } catch (error) {
    console.warn('Gagal memasang listener cbt_exams:', error);
    return () => {};
  }
}
