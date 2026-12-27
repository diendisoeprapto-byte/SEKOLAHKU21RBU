import {
  doc,
  getDoc,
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
import { KktpCategoryCode, classifyKktpScore, computeKktpIntervals } from './kktpInterval';

export const SUMATIF_TP_COLLECTION = 'penilaian_sumatif_tp';

export interface SumatifTpStudentRecord {
  studentId: string;
  studentName: string;
  nisn: string;
  tpScores: Record<string, number | ''>; // e.g. { TP_1: 85, TP_2: 78 }
  nilaiAkhir: number | '';
  tpTerbaik: number[];
  tpKurang: number[];
  tpKktpCategories?: Record<string, KktpCategoryCode>;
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

export function sanitizeDisjointTpPair(
  best: number[],
  worst: number[],
  priority: 'best' | 'worst' = 'best'
): { tpTerbaik: number[]; tpKurang: number[] } {
  const cleanList = (arr: number[]) =>
    Array.from(
      new Set(
        (Array.isArray(arr) ? arr : [])
          .map((n) => Number(n))
          .filter((n) => Number.isInteger(n) && n >= 1)
      )
    ).sort((a, b) => a - b);

  const uniqueBest = cleanList(best);
  const uniqueWorst = cleanList(worst);

  if (priority === 'worst') {
    const worstSet = new Set(uniqueWorst);
    return {
      tpTerbaik: uniqueBest.filter((n) => !worstSet.has(n)),
      tpKurang: uniqueWorst,
    };
  }

  const bestSet = new Set(uniqueBest);
  return {
    tpTerbaik: uniqueBest,
    tpKurang: uniqueWorst.filter((n) => !bestSet.has(n)),
  };
}

export function sanitizeKktpCategoryMap(
  rawMap?: Record<string, KktpCategoryCode | string> | null
): Record<string, KktpCategoryCode> {
  const clean: Record<string, KktpCategoryCode> = {};
  if (!rawMap || typeof rawMap !== 'object') return clean;
  Object.entries(rawMap).forEach(([k, v]) => {
    const m = /^(?:TP_)?(\d+)$/i.exec(String(k).trim());
    if (!m) return;
    const tpNum = Number(m[1]);
    if (!Number.isInteger(tpNum) || tpNum < 1) return;
    if (v === 'PI' || v === 'C' || v === 'B' || v === 'SB') {
      clean[`TP_${tpNum}`] = v;
    }
  });
  return clean;
}

export function deriveLegacyTpListsFromCategories(
  categories: Record<string, KktpCategoryCode>
): { tpTerbaik: number[]; tpKurang: number[] } {
  const best: number[] = [];
  const worst: number[] = [];
  Object.entries(sanitizeKktpCategoryMap(categories)).forEach(([k, code]) => {
    const tpNum = Number(k.replace(/^TP_/, ''));
    if (!Number.isInteger(tpNum) || tpNum < 1) return;
    if (code === 'SB' || code === 'B') {
      best.push(tpNum);
    } else if (code === 'PI') {
      worst.push(tpNum);
    }
  });
  return sanitizeDisjointTpPair(best, worst, 'best');
}

export function deriveCategoriesFromLegacyTpLists(params: {
  tpTerbaik?: number[];
  tpKurang?: number[];
  tpScores?: Record<string, number | ''>;
  ambangKktp?: number;
  nilaiAkhir?: number | '';
}): Record<string, KktpCategoryCode> {
  const { tpTerbaik = [], tpKurang = [], tpScores = {}, ambangKktp = 75, nilaiAkhir = '' } = params;
  const result: Record<string, KktpCategoryCode> = {};
  const intervals = computeKktpIntervals(ambangKktp);
  const sbMin = intervals.brackets[3].min;
  const sanitized = sanitizeDisjointTpPair(tpTerbaik, tpKurang, 'best');

  sanitized.tpKurang.forEach((n) => {
    result[`TP_${n}`] = 'PI';
  });
  sanitized.tpTerbaik.forEach((n) => {
    const numNilai = nilaiAkhir !== '' && Number.isFinite(Number(nilaiAkhir)) ? Number(nilaiAkhir) : null;
    result[`TP_${n}`] = numNilai !== null && numNilai >= sbMin ? 'SB' : 'B';
  });

  // Nilai TP numerik selalu menentukan kategori KKTP yang presisi
  Object.entries(tpScores || {}).forEach(([k, rawVal]) => {
    const m = /^TP_(\d+)$/i.exec(k);
    if (!m) return;
    if (rawVal === '' || rawVal === undefined || rawVal === null) return;
    const num = Number(rawVal);
    if (!Number.isFinite(num)) return;
    result[`TP_${Number(m[1])}`] = classifyKktpScore(num, ambangKktp).bracket.code;
  });

  return result;
}

/**
 * Menyusun deskripsi Rapor Merdeka otomatis dari 4 kategori KKTP masing-masing TP:
 * - SB (Sangat Baik / Hijau)
 * - B (Baik / Biru)
 * - C (Cukup / Kuning)
 * - PI (Kurang / Merah)
 * Setiap nomor TP hanya dapat masuk tepat 1 kategori (disjoint mutlak).
 */
export function formatSumatifTpAutoDescription(params: {
  student?: Pick<Student, 'nama'> & { namaPanggilan?: string } | null;
  tpScores: Record<string, number | ''>;
  tpDescriptions: string[];
  ambangKktp?: number;
  overrideTpTerbaik?: number[];
  overrideTpKurang?: number[];
  overrideKktpCategories?: Record<string, KktpCategoryCode>;
}): {
  deskripsi: string;
  tpTerbaik: number[];
  tpKurang: number[];
  tpKktpCategories: Record<string, KktpCategoryCode>;
} {
  const {
    student,
    tpScores,
    tpDescriptions,
    ambangKktp = 75,
    overrideTpTerbaik,
    overrideTpKurang,
    overrideKktpCategories,
  } = params;
  const nickname = getStudentNickname(student);
  const subjectPrefix = nickname ? `Ananda ${nickname}` : 'Ananda';

  const allEntriesByIdx = new Map<number, { idx: number; score: number | null; text: string }>();
  const totalSlots = Math.max(
    tpDescriptions.length,
    ...Object.keys(tpScores || {}).map((k) => {
      const m = /^TP_(\d+)$/i.exec(k);
      return m ? Number(m[1]) : 0;
    }),
    ...Object.keys(overrideKktpCategories || {}).map((k) => {
      const m = /^(?:TP_)?(\d+)$/i.exec(k);
      return m ? Number(m[1]) : 0;
    }),
    0
  );

  for (let i = 0; i < totalSlots; i++) {
    const idx = i + 1;
    const key = `TP_${idx}`;
    const rawTp = tpDescriptions[i] || `Tujuan Pembelajaran ${idx}`;
    const clean = stripTpPrefix(rawTp) || `Tujuan Pembelajaran ${idx}`;
    const rawVal = tpScores?.[key];
    const hasNum =
      rawVal !== '' &&
      rawVal !== undefined &&
      rawVal !== null &&
      Number.isFinite(Number(rawVal));
    const num = hasNum ? Number(rawVal) : null;
    allEntriesByIdx.set(idx, { idx, score: num, text: clean });
  }

  let effectiveCategories: Record<string, KktpCategoryCode> = {};

  if (overrideKktpCategories !== undefined) {
    effectiveCategories = sanitizeKktpCategoryMap(overrideKktpCategories);
  } else if (overrideTpTerbaik !== undefined || overrideTpKurang !== undefined) {
    effectiveCategories = deriveCategoriesFromLegacyTpLists({
      tpTerbaik: overrideTpTerbaik,
      tpKurang: overrideTpKurang,
      tpScores: {},
      ambangKktp,
    });
  } else {
    allEntriesByIdx.forEach((entry) => {
      if (entry.score !== null) {
        effectiveCategories[`TP_${entry.idx}`] = classifyKktpScore(
          entry.score,
          ambangKktp
        ).bracket.code;
      }
    });
  }

  const lowerFirstChar = (text: string) =>
    text.length > 1 ? text.charAt(0).toLowerCase() + text.slice(1) : text.toLowerCase();

  const sbTexts: string[] = [];
  const bTexts: string[] = [];
  const cTexts: string[] = [];
  const piTexts: string[] = [];

  for (let idx = 1; idx <= totalSlots; idx++) {
    const code = effectiveCategories[`TP_${idx}`];
    if (!code) continue;
    const entry = allEntriesByIdx.get(idx);
    const txt = lowerFirstChar(entry?.text || `tujuan pembelajaran ${idx}`);
    if (code === 'SB') sbTexts.push(txt);
    else if (code === 'B') bTexts.push(txt);
    else if (code === 'C') cTexts.push(txt);
    else if (code === 'PI') piTexts.push(txt);
  }

  const parts: string[] = [];
  if (sbTexts.length > 0) {
    parts.push(`${subjectPrefix} menunjukkan penguasaan yang sangat baik dalam ${sbTexts.join(', ')}.`);
  }
  if (bTexts.length > 0) {
    parts.push(
      parts.length > 0
        ? `Menunjukkan penguasaan yang baik dalam ${bTexts.join(', ')}.`
        : `${subjectPrefix} menunjukkan penguasaan yang baik dalam ${bTexts.join(', ')}.`
    );
  }
  if (cTexts.length > 0) {
    parts.push(
      parts.length > 0
        ? `Menunjukkan pemahaman yang cukup dalam ${cTexts.join(', ')}.`
        : `${subjectPrefix} menunjukkan pemahaman yang cukup dalam ${cTexts.join(', ')}.`
    );
  }
  if (piTexts.length > 0) {
    parts.push(
      parts.length > 0
        ? `Perlu pendampingan lebih lanjut dalam ${piTexts.join(', ')}.`
        : `${subjectPrefix} perlu pendampingan lebih lanjut dalam ${piTexts.join(', ')}.`
    );
  }
  if (parts.length === 0) {
    parts.push(
      `${subjectPrefix} menunjukkan keaktifan dan pemahaman yang baik dalam pencapaian kompetensi semester ini.`
    );
  }

  const legacy = deriveLegacyTpListsFromCategories(effectiveCategories);

  return {
    deskripsi: parts.join(' '),
    tpTerbaik: legacy.tpTerbaik,
    tpKurang: legacy.tpKurang,
    tpKktpCategories: effectiveCategories,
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

  let cancelled = false;
  if (!isFirestoreQuotaPaused()) {
    try {
      const npsn = getActiveSchoolNpsn(overrideNpsn);
      const ref = doc(db, 'schools', npsn, SUMATIF_TP_COLLECTION, docId);
      void getDoc(ref)
        .then((snap) => {
          if (cancelled || !snap.exists()) return;
          const data = snap.data() as SumatifTpDocPayload;
          writeLocalSumatifTp(docId, data);
          onUpdate(data);
        })
        .catch((err) => {
          if (isQuotaExhaustedError(err)) markFirestoreQuotaPaused(err);
        });
    } catch {
      return () => {};
    }
  }
  return () => {
    cancelled = true;
  };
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
