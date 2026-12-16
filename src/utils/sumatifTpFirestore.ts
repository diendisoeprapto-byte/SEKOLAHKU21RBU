import {
  doc,
  getDoc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  deleteDoc,
} from 'firebase/firestore';
import {
  db,
  formatFirebaseTechnicalError,
  guardReadOnlyFirestore,
  isFirestoreQuotaPaused,
  isQuotaExhaustedError,
  markFirestoreQuotaPaused,
  sanitizeForFirestore,
} from './firebase';
import { getActiveSchoolNpsn } from './examAnswerKeyFirestore';
import { getStudentNickname, stripTpPrefix } from './finalGradeImportExport';
import { Student } from '../types';

export const SUMATIF_TP_COLLECTION = 'penilaian_sumatif_tp';

export interface SumatifTpStudentRecord {
  studentId: string;
  studentName: string;
  nisn: string;
  tpScores: Record<string, number | ''>; // e.g. { TP_1: 85, TP_2: 78 }
  nilaiAkhir: number | '';
  tpTerbaik: number[];
  tpKurang: number[];
  deskripsiRapor: string;
  isInklusi: boolean;
  ambangKktp: number;
  sourceExamIds: string[];
  updatedAt: string;
}

export interface SumatifTpDocPayload {
  id: string;
  npsn: string;
  academicYear: string;
  semester: string;
  className: string;
  subjectId: string;
  subjectCode: string;
  subjectName: string;
  activeTpLabels: Array<{ kode: string; deskripsi: string }>;
  itemsByStudentId: Record<string, SumatifTpStudentRecord>;
  updatedAt: string;
  updatedBy: string;
}

function makeSafeDocKey(raw: string, maxLen: number = 180): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return (cleaned || 'doc').slice(0, maxLen);
}

export function buildSumatifTpDocId(
  academicYear: string,
  semester: string,
  className: string,
  subjectCodeOrId: string
): string {
  return makeSafeDocKey(
    `${academicYear}_${semester}_${className}_${subjectCodeOrId}`,
    180
  );
}

/**
 * Menyusun deskripsi Rapor Merdeka otomatis dari nilai masing-masing TP:
 * - TP tertinggi -> "Menunjukkan penguasaan yang baik dalam..."
 * - TP terendah -> "Perlu pendampingan lebih lanjut dalam..."
 */
export function formatSumatifTpAutoDescription(params: {
  student?: Pick<Student, 'nama'> & { namaPanggilan?: string } | null;
  tpScores: Record<string, number | ''>;
  tpDescriptions: string[];
  ambangKktp?: number;
}): {
  deskripsi: string;
  tpTerbaik: number[];
  tpKurang: number[];
} {
  const { student, tpScores, tpDescriptions, ambangKktp = 75 } = params;
  const nickname = getStudentNickname(student);
  const subjectPrefix = nickname ? `Ananda ${nickname}` : 'Ananda';

  const scoredEntries: Array<{ idx: number; score: number; text: string }> = [];
  tpDescriptions.forEach((rawTp, i) => {
    const idx = i + 1;
    const key = `TP_${idx}`;
    const rawVal = tpScores[key];
    if (rawVal === '' || rawVal === undefined || rawVal === null) return;
    const num = Number(rawVal);
    if (!Number.isFinite(num)) return;
    const clean = stripTpPrefix(rawTp);
    if (clean) {
      scoredEntries.push({ idx, score: num, text: clean });
    }
  });

  if (scoredEntries.length === 0) {
    return {
      deskripsi: `${subjectPrefix} menunjukkan keaktifan dan pemahaman yang baik dalam pencapaian kompetensi semester ini.`,
      tpTerbaik: [],
      tpKurang: [],
    };
  }

  const maxScore = Math.max(...scoredEntries.map((e) => e.score));
  const minScore = Math.min(...scoredEntries.map((e) => e.score));

  const bestEntries = scoredEntries.filter((e) => e.score === maxScore);
  const bestIdxList = bestEntries.map((e) => e.idx);

  // TP terendah dipilih jika berbeda dari TP tertinggi, atau di bawah KKTP
  const worstEntries = scoredEntries.filter((e) =>
    scoredEntries.length === 1
      ? e.score < ambangKktp
      : e.score === minScore && (e.score < maxScore || e.score < ambangKktp)
  );
  const worstIdxList = worstEntries.map((e) => e.idx);

  const lowerFirstChar = (text: string) =>
    text.length > 1 ? text.charAt(0).toLowerCase() + text.slice(1) : text.toLowerCase();

  const parts: string[] = [];
  if (bestEntries.length > 0 && maxScore >= ambangKktp) {
    const bestTexts = bestEntries.map((e) => lowerFirstChar(e.text));
    parts.push(
      `${subjectPrefix} menunjukkan penguasaan yang baik dalam ${bestTexts.join(', ')}.`
    );
  } else if (bestEntries.length > 0) {
    const bestTexts = bestEntries.map((e) => lowerFirstChar(e.text));
    parts.push(
      `${subjectPrefix} menunjukkan usaha dalam ${bestTexts.join(', ')}.`
    );
  }

  if (worstEntries.length > 0) {
    const worstTexts = worstEntries.map((e) => lowerFirstChar(e.text));
    parts.push(
      `Perlu pendampingan lebih lanjut dalam ${worstTexts.join(', ')}.`
    );
  }

  return {
    deskripsi: parts.join(' '),
    tpTerbaik: bestIdxList,
    tpKurang: worstIdxList,
  };
}

export function computeAverageOfTpScores(
  tpScores: Record<string, number | ''>,
  tpCount: number
): number | '' {
  const nums: number[] = [];
  for (let i = 1; i <= tpCount; i++) {
    const val = tpScores[`TP_${i}`];
    if (val === '' || val === undefined || val === null) continue;
    const n = Number(val);
    if (Number.isFinite(n)) {
      nums.push(Math.max(0, Math.min(100, n)));
    }
  }
  if (nums.length === 0) return '';
  return Math.round(nums.reduce((a, b) => a + b, 0) / nums.length);
}

const SUMATIF_LOCAL_PREFIX = 'sekolahku_sumatif_tp_v1::';

function readLocalSumatifTp(docId: string): SumatifTpDocPayload | null {
  try {
    const raw = localStorage.getItem(`${SUMATIF_LOCAL_PREFIX}${docId}`);
    if (!raw) return null;
    return JSON.parse(raw) as SumatifTpDocPayload;
  } catch {
    return null;
  }
}

function writeLocalSumatifTp(docId: string, data: SumatifTpDocPayload): void {
  try {
    localStorage.setItem(`${SUMATIF_LOCAL_PREFIX}${docId}`, JSON.stringify(data));
  } catch {
    // Abaikan kuota localStorage penuh
  }
}

export async function loadSumatifTpFromCloud(
  academicYear: string,
  semester: string,
  className: string,
  subjectCodeOrId: string,
  overrideNpsn?: string
): Promise<SumatifTpDocPayload | null> {
  const docId = buildSumatifTpDocId(
    academicYear,
    semester,
    className,
    subjectCodeOrId
  );
  const localCached = readLocalSumatifTp(docId);
  if (isFirestoreQuotaPaused()) return localCached;

  try {
    const npsn = getActiveSchoolNpsn(overrideNpsn);
    const ref = doc(db, 'schools', npsn, SUMATIF_TP_COLLECTION, docId);
    const snap = await Promise.race([
      getDoc(ref),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 6000)),
    ]);
    if (snap && snap.exists()) {
      const data = snap.data() as SumatifTpDocPayload;
      writeLocalSumatifTp(docId, data);
      return data;
    }
    return localCached;
  } catch (err) {
    if (isQuotaExhaustedError(err)) markFirestoreQuotaPaused(err);
    return localCached;
  }
}

export function subscribeToSumatifTpDoc(params: {
  academicYear: string;
  semester: string;
  className: string;
  subjectCodeOrId: string;
  npsn?: string;
  onUpdate: (data: SumatifTpDocPayload | null) => void;
}): () => void {
  const {
    academicYear,
    semester,
    className,
    subjectCodeOrId,
    npsn: overrideNpsn,
    onUpdate,
  } = params;
  const docId = buildSumatifTpDocId(
    academicYear,
    semester,
    className,
    subjectCodeOrId
  );

  try {
    const npsn = getActiveSchoolNpsn(overrideNpsn);
    const ref = doc(db, 'schools', npsn, SUMATIF_TP_COLLECTION, docId);
    return onSnapshot(
      ref,
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as SumatifTpDocPayload;
          writeLocalSumatifTp(docId, data);
          onUpdate(data);
        }
      },
      (err) => {
        if (isQuotaExhaustedError(err)) markFirestoreQuotaPaused(err);
      }
    );
  } catch {
    return () => {};
  }
}

export async function saveSumatifTpToCloud(
  payload: Omit<SumatifTpDocPayload, 'id' | 'npsn' | 'updatedAt'>,
  overrideNpsn?: string
): Promise<SumatifTpDocPayload> {
  guardReadOnlyFirestore('Simpan Penilaian Sumatif per TP');
  const npsn = getActiveSchoolNpsn(overrideNpsn);
  const subjectKey = payload.subjectCode || payload.subjectId;
  const docId = buildSumatifTpDocId(
    payload.academicYear,
    payload.semester,
    payload.className,
    subjectKey
  );

  const cleanDoc: SumatifTpDocPayload = sanitizeForFirestore({
    ...payload,
    id: docId,
    npsn,
    updatedAt: new Date().toISOString(),
  });

  writeLocalSumatifTp(docId, cleanDoc);

  try {
    const ref = doc(db, 'schools', npsn, SUMATIF_TP_COLLECTION, docId);
    await setDoc(
      ref,
      {
        ...cleanDoc,
        serverTime: serverTimestamp(),
      },
      { merge: true }
    );
    return cleanDoc;
  } catch (err) {
    if (isQuotaExhaustedError(err)) markFirestoreQuotaPaused(err);
    const info = formatFirebaseTechnicalError(err);
    throw new Error(`[${info.code}] ${info.message}`);
  }
}

export async function clearSumatifTpFromCloud(
  academicYear: string,
  semester: string,
  className: string,
  subjectCodeOrId: string,
  overrideNpsn?: string
): Promise<void> {
  guardReadOnlyFirestore('Kosongkan Penilaian Sumatif per TP');
  const npsn = getActiveSchoolNpsn(overrideNpsn);
  const docId = buildSumatifTpDocId(
    academicYear,
    semester,
    className,
    subjectCodeOrId
  );
  try {
    localStorage.removeItem(`${SUMATIF_LOCAL_PREFIX}${docId}`);
  } catch {
    // ignore
  }
  try {
    const ref = doc(db, 'schools', npsn, SUMATIF_TP_COLLECTION, docId);
    await deleteDoc(ref);
  } catch (err) {
    if (isQuotaExhaustedError(err)) markFirestoreQuotaPaused(err);
    const info = formatFirebaseTechnicalError(err);
    throw new Error(`[${info.code}] ${info.message}`);
  }
}
