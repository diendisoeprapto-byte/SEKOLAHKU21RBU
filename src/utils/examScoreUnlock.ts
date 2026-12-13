import { collection, doc, getDocs, query, serverTimestamp, where, writeBatch } from 'firebase/firestore';
import {
  ActiveUser,
  CBTExam,
  CBTExamResult,
  CBTQuestion,
  TKAQuestion,
} from '../types';
import {
  db,
  guardReadOnlyFirestore,
  isCurrentSessionReadOnly,
  isFirestoreQuotaPaused,
  isQuotaExhaustedError,
  markFirestoreQuotaPaused,
} from './firebase';
import { isEndiSoepraptoUser } from './sarahAttachments';
import { calculateTotalExamScore, evaluateStudentAnswer } from './scoreEvaluator';
import { computeExamHotsStats } from './examRanking';
import { areSubjectsEquivalent } from './subjectNormalization';
import {
  buildCbtResultDocId,
  CBT_RESULTS_COLLECTION,
  removePendingCbtResult,
} from './cbtResultFirestore';
import {
  buildTkaExamDocId,
  fetchAllExamAnswerKeysForTenant,
  fetchExamAnswerKeysFromFirestore,
  mergeQuestionsWithAnswerKeys,
  resolveBuiltInSampleExamKeys,
  SeparatedAnswerKeyEntry,
} from './examAnswerKeyFirestore';

export const ALL_TKA_MAPEL_KEYS: TKAMapelScoreKey[] = [
  'Bahasa Indonesia',
  'Matematika',
  'IPAS',
  'Bahasa Inggris',
  'Koding dan Kecerdasan Artifisial (KKA)',
];
import {
  makeSubmissionDocId,
  removePendingTkaSubmission,
  TKA_SUBMISSIONS_COLLECTION,
} from './tkaFirestore';
import {
  deleteBatchCbtResultsFromStorage,
  deleteBatchTkaSubmissionsFromStorage,
  extractBaseTkaPaket,
  getActiveFilters,
  getStoredAssessments,
  getStoredCBTExams,
  getStoredCBTResults,
  getStoredExamResultsResetMeta,
  getStoredSubjectsForClass,
  getStoredTKAQuestions,
  getStoredTKAResults,
  getStoredTKASubmissions,
  isTkaResultEntry,
  markExamResultsResetMeta,
  normalizeTkaMapelKey,
  notifyStorageMutation,
  runWithoutStorageSync,
  saveStoredAssessments,
  saveStoredCBTResults,
  saveStoredTKAResults,
  saveStoredTKASubmissions,
  TKAMapelScoreKey,
  TKASubmissionItem,
} from './storage';
import { clearBatchStudentExamDrafts } from './examDraft';
import {
  buildHasilUjianDocId,
  HasilUjianRecord,
  removeLocalHasilUjianCacheEntries,
} from './sarahExamAccess';
import { pushAllDataToCloud } from './cloudSync';

/**
 * Validasi hak akses ketat untuk Buka Kunci Nilai, Koreksi Ulang, & Hapus Nilai Terkunci.
 * Bernilai TRUE hanya untuk:
 * 1) Akun Admin / Super Admin (`role === 'admin'`), ATAU
 * 2) Akun guru yang nama lengkap / username-nya mengandung "Endi Soeprapto".
 */
export function canManageLockedScores(
  user?: Pick<ActiveUser, 'role' | 'username' | 'name'> | null
): boolean {
  if (!user) return false;
  if (user.role === 'admin') return true;
  if (user.role !== 'siswa' && isEndiSoepraptoUser(user)) return true;
  return false;
}

export const canUnlockScores = canManageLockedScores;

const chunkArray = <T,>(items: T[], size: number): T[][] => {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
};

const yieldToMain = (): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, 0));

async function withTimeout<T>(
  promise: Promise<T>,
  ms: number,
  fallback: T,
  label?: string
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((resolve) => {
        timer = setTimeout(() => {
          if (label) console.warn(`[examScoreUnlock] Timeout (${ms}ms): ${label}`);
          resolve(fallback);
        }, ms);
      }),
    ]);
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}

async function commitBatchesParallel(
  tasks: Array<() => Promise<void>>,
  timeoutMs: number = 4500,
  label?: string
): Promise<void> {
  if (tasks.length === 0 || isFirestoreQuotaPaused()) return;
  for (const group of chunkArray(tasks, 3)) {
    if (isFirestoreQuotaPaused()) return;
    await Promise.all(
      group.map((fn) =>
        withTimeout(
          fn().catch((err) => {
            if (isQuotaExhaustedError(err) || isFirestoreQuotaPaused()) {
              markFirestoreQuotaPaused(err);
            }
            console.warn(`[examScoreUnlock] ${label || 'Batch'} warning:`, err);
          }),
          timeoutMs,
          undefined,
          label
        )
      )
    );
    if (isFirestoreQuotaPaused()) return;
  }
}

const dedupeDocRefs = (
  refs: Array<{ col: string; id: string }>
): Array<{ col: string; id: string }> => {
  const seen = new Set<string>();
  const out: Array<{ col: string; id: string }> = [];
  for (const ref of refs) {
    if (!ref.col || !ref.id) continue;
    const key = `${ref.col}::${ref.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(ref);
  }
  return out;
};

const stripUndefined = (obj: Record<string, any>): Record<string, any> =>
  Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined));

const slugifyExamPart = (v: string): string =>
  String(v || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');

const extractSubPaketFromJudul = (judul?: string): string => {
  const m = String(judul || '').match(/\(([^)]+)\)\s*$/);
  return m ? m[1].trim().toLowerCase() : '';
};

const extractGradeNumber = (cls?: string): string => {
  const m = String(cls || '').match(/([1-6])/);
  return m ? m[1] : '';
};

const matchCbtExamForResult = (
  res: CBTExamResult,
  exams: CBTExam[]
): CBTExam | undefined => {
  const byId = exams.find(
    (ex) => ex.id === res.examId && Array.isArray(ex.soalList) && ex.soalList.length > 0
  );
  if (byId) return byId;

  const mapelLower = String(res.mapel || '').trim().toLowerCase();
  const paketLower = String(res.paketName || '').trim().toLowerCase();
  const judulLower = String(res.judul || '').trim().toLowerCase();
  const subPaketLower = extractSubPaketFromJudul(res.judul);
  const kelasLower = String(res.kelas || '').trim().toLowerCase();
  const gradeNum = extractGradeNumber(res.kelas);

  let bestExam: CBTExam | undefined;
  let bestScore = -1;

  exams.forEach((ex) => {
    if (!Array.isArray(ex.soalList) || ex.soalList.length === 0) return;
    const exMapel = String(ex.mapel || '').trim().toLowerCase();
    const mapelOk =
      !mapelLower ||
      exMapel === mapelLower ||
      exMapel.includes(mapelLower) ||
      mapelLower.includes(exMapel);
    if (!mapelOk) return;

    const exPaket = String(ex.paketName || '').trim().toLowerCase();
    const exSubPaket = String(ex.subPaket || '').trim().toLowerCase();
    const exJudul = String(ex.judul || '').trim().toLowerCase();

    if (paketLower) {
      const paketMatch =
        exPaket === paketLower ||
        exJudul.includes(paketLower) ||
        paketLower.includes(exPaket) ||
        (exSubPaket && paketLower.includes(exSubPaket));
      if (!paketMatch) return;
    }

    let score = 0;
    if (ex.id === res.examId) score += 100;
    if (exMapel === mapelLower) score += 35;
    if (paketLower && exPaket === paketLower) score += 30;
    if (judulLower && exJudul === judulLower) score += 45;
    if (subPaketLower && exSubPaket && subPaketLower === exSubPaket) score += 40;
    if (subPaketLower && exSubPaket && subPaketLower !== exSubPaket) score -= 25;

    const exKelas = String(ex.kelas || '').trim().toLowerCase();
    if (kelasLower && exKelas === kelasLower) {
      score += 25;
    } else if (gradeNum && extractGradeNumber(ex.kelas) === gradeNum) {
      score += 12;
    }

    if (score > bestScore) {
      bestScore = score;
      bestExam = ex;
    }
  });

  return bestExam;
};

function mergeQuestionsPreferInlineKeys<T extends CBTQuestion>(
  questions: T[],
  keyMap?: Record<string, SeparatedAnswerKeyEntry> | null
): T[] {
  const fromSep = mergeQuestionsWithAnswerKeys(questions, keyMap);
  return questions.map((q, idx) => {
    const mergedSep = fromSep[idx] || q;
    const hasInlineKey =
      (Array.isArray(q.kunciJawaban) && q.kunciJawaban.length > 0) ||
      (typeof q.kunciJawaban === 'string' && q.kunciJawaban.trim() !== '');
    const hasInlineBs =
      q.tipe === 'benar_salah' &&
      Array.isArray(q.benarSalahItems) &&
      q.benarSalahItems.some((it) => String(it?.kunci || '').trim() !== '');
    const hasInlineMatch =
      q.tipe === 'menjodohkan' &&
      Boolean(q.menjodohkanData?.pasangan && Object.keys(q.menjodohkanData.pasangan).length > 0);
    const isLikelyStripped = Number(q.bobot) === 0 && !hasInlineKey && !hasInlineBs && !hasInlineMatch;

    if (isLikelyStripped) {
      return mergedSep;
    }

    return {
      ...mergedSep,
      ...q,
      kunciJawaban: hasInlineKey ? q.kunciJawaban : mergedSep.kunciJawaban,
      bobot: Number(q.bobot) > 0 ? Number(q.bobot) : mergedSep.bobot,
      ...(q.tipe === 'benar_salah' && hasInlineBs
        ? { benarSalahItems: q.benarSalahItems }
        : {}),
      ...(q.tipe === 'menjodohkan' && hasInlineMatch
        ? { menjodohkanData: q.menjodohkanData }
        : {}),
    };
  });
}

function buildHasilUjianSummaryForQuestions(
  questions: CBTQuestion[],
  answers: Record<string, any>
): { noBetul: number[]; noSalah: number[] } {
  const noBetul: number[] = [];
  const noSalah: number[] = [];
  questions.forEach((q, idx) => {
    const res = evaluateStudentAnswer(q, answers?.[q.id]);
    if (res.isCorrect) {
      noBetul.push(idx + 1);
    } else {
      noSalah.push(idx + 1);
    }
  });
  return { noBetul, noSalah };
}

function syncRecalculatedTkaResultsCache(params: {
  updatedSubs: TKASubmissionItem[];
  recalculatedMapelsBySubId: Map<string, Set<TKAMapelScoreKey>>;
}): void {
  const { updatedSubs, recalculatedMapelsBySubId } = params;
  if (updatedSubs.length === 0) return;

  const findMatchedSub = (r: CBTExamResult): TKASubmissionItem | undefined => {
    const rPaket = extractBaseTkaPaket(r.paketName || r.judul || '').toLowerCase();
    return updatedSubs.find((s) => {
      const sPaket = (s.paketDasar || extractBaseTkaPaket(s.paket)).toLowerCase();
      const studentMatch =
        (r.studentId && s.studentId === r.studentId) ||
        (r.nisn && s.nisn && r.nisn === s.nisn);
      return studentMatch && (!rPaket || sPaket === rPaket);
    });
  };

  try {
    const tkaRes = getStoredTKAResults();
    let tkaResChanged = false;
    const nextTkaRes = tkaRes.map((r) => {
      const sub = findMatchedSub(r);
      if (!sub) return r;
      const mKey = normalizeTkaMapelKey(r.mapel || '');
      const allowed = recalculatedMapelsBySubId.get(sub.id);
      if (allowed && !allowed.has(mKey)) return r;
      const newNilai = Number(sub.scoresPerMapel?.[mKey] ?? r.nilai);
      const hots = (sub as any).hotsByMapel?.[mKey];
      tkaResChanged = true;
      return {
        ...r,
        nilai: newNilai,
        skor: newNilai,
        ...(hots ? { benarHots: hots.benar, totalHots: hots.total } : {}),
        updatedAt: sub.updatedAt || new Date().toISOString(),
      };
    });
    if (tkaResChanged) {
      saveStoredTKAResults(nextTkaRes);
    }
  } catch {
    // Non-critical cache sync
  }

  try {
    const cbtRes = getStoredCBTResults();
    let cbtChanged = false;
    const nextCbtRes = cbtRes.map((r) => {
      if (!isTkaResultEntry(r)) return r;
      const sub = findMatchedSub(r);
      if (!sub) return r;
      const mKey = normalizeTkaMapelKey(r.mapel || '');
      const allowed = recalculatedMapelsBySubId.get(sub.id);
      if (allowed && !allowed.has(mKey)) return r;
      const newNilai = Number(sub.scoresPerMapel?.[mKey] ?? r.nilai);
      const hots = (sub as any).hotsByMapel?.[mKey];
      cbtChanged = true;
      return {
        ...r,
        nilai: newNilai,
        skor: newNilai,
        ...(hots ? { benarHots: hots.benar, totalHots: hots.total } : {}),
        updatedAt: sub.updatedAt || new Date().toISOString(),
      };
    });
    if (cbtChanged) {
      saveStoredCBTResults(nextCbtRes);
    }
  } catch {
    // Non-critical cache sync
  }
}

const syncCbtScoresToAssessments = (entries: CBTExamResult[]): void => {
  if (entries.length === 0) return;
  try {
    const filters = getActiveFilters();
    const subjectMap: Record<string, string> = {
      'Pendidikan Agama Islam': 's_pabp_islam',
      'Pendidikan Pancasila': 's_pancasila',
      'Bahasa Indonesia': 's_bindonesia',
      'Matematika': 's_matematika',
      'Ilmu Pengetahuan Alam dan Sosial (IPAS)': 's_ipas',
      'Seni Rupa': 's_senirupa',
      'Pendidikan Jasmani, Olahraga, dan Kesehatan (PJOK)': 's_pjok',
      'Bahasa Inggris': 's_binggris',
      'Muatan Lokal (PLBJ)': 's_plbj',
      'Koding dan Kecerdasan Artifisial (KKA)': 's_k6_kka',
    };

    const grouped = new Map<string, CBTExamResult[]>();
    entries.forEach((entry) => {
      const cls = entry.kelas || 'Kelas 6A';
      const mapel = entry.mapel || '';
      const paket = entry.paketName || entry.judul || '';
      if (!mapel || !paket) return;
      const gKey = `${cls}::${mapel}::${paket}`;
      const arr = grouped.get(gKey) || [];
      arr.push(entry);
      grouped.set(gKey, arr);
    });

    grouped.forEach((groupEntries, gKey) => {
      const [cls, mapel, paket] = gKey.split('::');
      const normMapel = mapel.toLowerCase();
      const targetSubjects = getStoredSubjectsForClass(cls);
      const matchedSubject = targetSubjects.find((s) => {
        if (areSubjectsEquivalent({ name: mapel }, s)) return true;
        const sn = (s.name || '').toLowerCase();
        const sc = (s.code || '').toUpperCase();
        return (
          sn === normMapel ||
          sn.includes(normMapel) ||
          normMapel.includes(sn) ||
          ((normMapel.includes('koding') || normMapel.includes('kka')) &&
            (sc.startsWith('KKA') || sn.includes('koding') || sn.includes('kka')))
        );
      });
      const subId = matchedSubject?.id || subjectMap[mapel] || 's_bindonesia';
      const assessKey = `${filters.year}_${filters.semester}_${cls}_${subId}`;
      const existing = getStoredAssessments(assessKey);

      groupEntries.forEach((entry) => {
        if (!existing[entry.studentId]) {
          existing[entry.studentId] = { sumatif: {}, remedial: {}, asts: 0, asas: 0 };
        }
        const isRemedial = paket.toLowerCase().includes('remedial');
        if (paket.toUpperCase().includes('ASTS')) {
          existing[entry.studentId].asts = entry.nilai;
        } else if (paket.toUpperCase().includes('ASAS')) {
          existing[entry.studentId].asas = entry.nilai;
        } else {
          const asMatch = paket.match(/(?:Sumatif|Remedial|AS|UH)\s*(?:Inklusi\s*)?(\d+)/i);
          if (asMatch) {
            const idx = parseInt(asMatch[1], 10);
            if (isRemedial) {
              existing[entry.studentId].remedial[idx] = entry.nilai;
            } else {
              existing[entry.studentId].sumatif[idx] = entry.nilai;
            }
          }
        }
      });

      saveStoredAssessments(assessKey, existing);
    });
  } catch {
    // Non-critical assessment sync
  }
};

/**
 * OPSI A (CBT): Buka kunci sementara -> hitung ulang seluruh jawaban siswa menggunakan
 * kunci jawaban terbaru -> perbarui skor, nilai akhir, HOTS, & matriks -> kunci kembali.
 */
export async function unlockAndRecalculateCbtResults(params: {
  targets: CBTExamResult[];
  exams: CBTExam[];
  unlockedBy: string;
}): Promise<{
  updatedAllNonTkaResults: CBTExamResult[];
  recalculatedCount: number;
  skippedNoAnswersCount: number;
}> {
  guardReadOnlyFirestore('Hitung Ulang Nilai CBT');
  const { targets, exams, unlockedBy } = params;
  const nowIso = new Date().toISOString();
  let recalculatedCount = 0;
  let skippedNoAnswersCount = 0;

  const { byExamId, flatByQuestionId } = await fetchAllExamAnswerKeysForTenant();
  const missingExamKeyCache = new Map<string, Record<string, SeparatedAnswerKeyEntry> | null>();
  const updatedByKey = new Map<string, CBTExamResult>();
  const hasilUpdates: Array<{ docId: string; payload: HasilUjianRecord }> = [];

  for (let i = 0; i < targets.length; i++) {
    if (i > 0 && i % 20 === 0) await yieldToMain();
    const res = targets[i];
    const docId = buildCbtResultDocId(res.examId, res.nisn || res.studentId);
    const linkedExam = matchCbtExamForResult(res, exams);
    const hasAnswers =
      res.jawabanSiswa &&
      typeof res.jawabanSiswa === 'object' &&
      Object.keys(res.jawabanSiswa).length > 0;

    let nextResult: CBTExamResult = {
      ...res,
      isLocked: true,
      isScoreLocked: true,
      isCompleted: true,
      hasAttempted: true,
      unlockedAndRecalculatedBy: unlockedBy,
      recalculatedAt: nowIso,
      updatedAt: nowIso,
    };

    if (linkedExam && linkedExam.soalList.length > 0 && hasAnswers) {
      let keyMap = byExamId[linkedExam.id];
      if (!keyMap) {
        if (!missingExamKeyCache.has(linkedExam.id)) {
          missingExamKeyCache.set(
            linkedExam.id,
            await fetchExamAnswerKeysFromFirestore(linkedExam.id)
          );
        }
        keyMap =
          missingExamKeyCache.get(linkedExam.id) ||
          resolveBuiltInSampleExamKeys(linkedExam.id) ||
          flatByQuestionId;
      }
      const mergedSoalList = mergeQuestionsPreferInlineKeys(linkedExam.soalList, keyMap);
      const calc = calculateTotalExamScore(mergedSoalList, res.jawabanSiswa);
      const { benarHots, totalHots } = computeExamHotsStats(
        mergedSoalList,
        res.jawabanSiswa,
        (q, ans) => evaluateStudentAnswer(q, ans).isCorrect
      );
      nextResult = {
        ...nextResult,
        skor: calc.rawScore,
        nilai: calc.finalScore,
        benarHots,
        totalHots,
      };

      const { noBetul, noSalah } = buildHasilUjianSummaryForQuestions(
        mergedSoalList,
        res.jawabanSiswa
      );
      const hasilId = buildHasilUjianDocId(res.nisn || res.studentId, res.examId || linkedExam.id);
      hasilUpdates.push({
        docId: hasilId,
        payload: {
          id: hasilId,
          nisn: String(res.nisn || res.studentId || '').trim(),
          id_ujian: String(res.examId || linkedExam.id),
          studentId: String(res.studentId || ''),
          nama_siswa: String(res.studentName || 'Siswa'),
          kelas: String(res.kelas || linkedExam.kelas || ''),
          category: 'cbt',
          mapel: String(res.mapel || linkedExam.mapel || ''),
          paketName: String(res.paketName || linkedExam.paketName || ''),
          judul: String(res.judul || linkedExam.judul || ''),
          status: 'selesai',
          skor: calc.finalScore,
          total_soal: mergedSoalList.length,
          no_soal_betul: noBetul,
          no_soal_salah: noSalah,
          jawaban_siswa: res.jawabanSiswa,
          waktu_selesai: String(res.waktuSelesai || new Date().toLocaleTimeString('id-ID')),
          updatedAt: nowIso,
        },
      });
      recalculatedCount++;
    } else {
      skippedNoAnswersCount++;
    }

    updatedByKey.set(docId, nextResult);
  }

  // Sync local storage & state first so UI updates cleanly
  const currentAll = getStoredCBTResults();
  const mergedAll = currentAll.map((item) => {
    if (isTkaResultEntry(item)) return item;
    const docId = buildCbtResultDocId(item.examId, item.nisn || item.studentId);
    return updatedByKey.get(docId) || item;
  });

  markCurrentRecalcSignature({ cbtResults: mergedAll });
  runWithoutStorageSync(() => {
    saveStoredCBTResults(mergedAll);
    syncCbtScoresToAssessments(Array.from(updatedByKey.values()));
  });

  // Update Firestore concurrently with bounded batch size & timeout
  const entriesToWrite = Array.from(updatedByKey.entries());
  const cbtBatchTasks = chunkArray(entriesToWrite, 100).map((chunk) => async () => {
    const batch = writeBatch(db);
    chunk.forEach(([docId, item]) => {
      const payload = stripUndefined({
        ...item,
        docId,
        statusPengerjaan: 'selesai',
        serverTime: serverTimestamp(),
      });
      batch.set(doc(db, CBT_RESULTS_COLLECTION, docId), payload, { merge: true });
    });
    await batch.commit();
  });

  const hasilBatchTasks = chunkArray(hasilUpdates, 150).map((chunk) => async () => {
    const batch = writeBatch(db);
    chunk.forEach(({ docId, payload }) => {
      batch.set(
        doc(db, 'hasil_ujian', docId),
        stripUndefined({ ...payload, serverTime: serverTimestamp() }),
        { merge: true }
      );
    });
    await batch.commit();
  });

  await Promise.all([
    commitBatchesParallel(cbtBatchTasks, 5000, 'recalculate CBT'),
    commitBatchesParallel(hasilBatchTasks, 4000, 'update hasil_ujian CBT'),
  ]);

  return {
    updatedAllNonTkaResults: mergedAll.filter((r) => !isTkaResultEntry(r)),
    recalculatedCount,
    skippedNoAnswersCount,
  };
}

/**
 * OPSI C (CBT): Buka kunci nilai agar Admin/Endi dapat mengubah nilai secara manual.
 */
export async function unlockCbtForManualEdit(params: {
  targets: CBTExamResult[];
  unlockedBy: string;
}): Promise<CBTExamResult[]> {
  guardReadOnlyFirestore('Buka Kunci Edit Manual CBT');
  const { targets, unlockedBy } = params;
  const nowIso = new Date().toISOString();
  const updatedByKey = new Map<string, CBTExamResult>();

  targets.forEach((res) => {
    const docId = buildCbtResultDocId(res.examId, res.nisn || res.studentId);
    updatedByKey.set(docId, {
      ...res,
      isLocked: false,
      isScoreLocked: false,
      unlockedAt: nowIso,
      unlockedAndRecalculatedBy: unlockedBy,
      updatedAt: nowIso,
    });
  });

  const currentAll = getStoredCBTResults();
  const mergedAll = currentAll.map((item) => {
    if (isTkaResultEntry(item)) return item;
    const docId = buildCbtResultDocId(item.examId, item.nisn || item.studentId);
    return updatedByKey.get(docId) || item;
  });
  markCurrentRecalcSignature({ cbtResults: mergedAll });
  runWithoutStorageSync(() => {
    saveStoredCBTResults(mergedAll);
  });

  const tasks = chunkArray(Array.from(updatedByKey.entries()), 120).map((chunk) => async () => {
    const batch = writeBatch(db);
    chunk.forEach(([docId, item]) => {
      batch.set(
        doc(db, CBT_RESULTS_COLLECTION, docId),
        stripUndefined({
          ...item,
          docId,
          serverTime: serverTimestamp(),
        }),
        { merge: true }
      );
    });
    await batch.commit();
  });
  await commitBatchesParallel(tasks, 4500, 'unlock manual CBT');

  return mergedAll.filter((r) => !isTkaResultEntry(r));
}

/**
 * OPSI B (CBT): Buka kunci & hapus nilai dari Firestore (`cbt_results` & `hasil_ujian`)
 * serta penyimpanan lokal agar siswa dapat langsung mengerjakan ujian ulang.
 */
export async function unlockAndDeleteCbtForReexam(params: {
  targets: CBTExamResult[];
  unlockedBy: string;
}): Promise<CBTExamResult[]> {
  guardReadOnlyFirestore('Hapus Nilai CBT untuk Ujian Ulang');
  const { targets, unlockedBy } = params;
  const hasilDocIdsToClear: string[] = [];
  const docRefsToDelete: Array<{ col: string; id: string }> = [];
  const draftsToClear: Array<{ studentId: string; examId: string }> = [];

  targets.forEach((res) => {
    const docIdByNisn = res.nisn ? buildCbtResultDocId(res.examId, res.nisn) : '';
    const docIdByStudentId = res.studentId ? buildCbtResultDocId(res.examId, res.studentId) : '';
    if (docIdByNisn) {
      docRefsToDelete.push({ col: CBT_RESULTS_COLLECTION, id: docIdByNisn });
      removePendingCbtResult(docIdByNisn);
    }
    if (docIdByStudentId && docIdByStudentId !== docIdByNisn) {
      docRefsToDelete.push({ col: CBT_RESULTS_COLLECTION, id: docIdByStudentId });
      removePendingCbtResult(docIdByStudentId);
    }

    const h1 = res.nisn ? buildHasilUjianDocId(res.nisn, res.examId) : '';
    const h2 = res.studentId ? buildHasilUjianDocId(res.studentId, res.examId) : '';
    if (h1) {
      docRefsToDelete.push({ col: 'hasil_ujian', id: h1 });
      hasilDocIdsToClear.push(h1);
    }
    if (h2 && h2 !== h1) {
      docRefsToDelete.push({ col: 'hasil_ujian', id: h2 });
      hasilDocIdsToClear.push(h2);
    }

    if (res.studentId && res.examId) {
      draftsToClear.push({ studentId: res.studentId, examId: res.examId });
    }
  });

  runWithoutStorageSync(() => {
    clearBatchStudentExamDrafts(draftsToClear);
    removeLocalHasilUjianCacheEntries(hasilDocIdsToClear);
  });

  // Single-pass local batch delete (menghindari O(N^2) JSON parse & event storm)
  const remainingAll = deleteBatchCbtResultsFromStorage(targets);
  markCurrentRecalcSignature({ cbtResults: remainingAll });

  // Deduplicated parallel batch delete in Firestore with timeout
  const uniqueDeleteRefs = dedupeDocRefs(docRefsToDelete);
  const deleteTasks = chunkArray(uniqueDeleteRefs, 250).map((chunk) => async () => {
    const batch = writeBatch(db);
    chunk.forEach(({ col, id }) => {
      batch.delete(doc(db, col, id));
    });
    await batch.commit();
  });
  await commitBatchesParallel(deleteTasks, 4500, 'delete CBT re-exam');

  void pushAllDataToCloud({ examResultsResetMeta: getStoredExamResultsResetMeta() }, unlockedBy).catch(() => false);

  return remainingAll.filter((r) => !isTkaResultEntry(r));
}

const resolveTargetTkaMapelSet = (
  targetMapels?: string[],
  targetMapel?: string
): Set<TKAMapelScoreKey> | null => {
  if (Array.isArray(targetMapels) && targetMapels.length > 0) {
    const cleaned = targetMapels
      .map((m) => String(m || '').trim())
      .filter((m) => m !== '' && m !== 'all')
      .map((m) => normalizeTkaMapelKey(m));
    if (cleaned.length > 0) {
      return new Set(cleaned);
    }
  }
  if (targetMapel && targetMapel !== 'all') {
    return new Set([normalizeTkaMapelKey(targetMapel)]);
  }
  return null;
};

export const getEffectiveCompletedTkaMapels = (
  sub: TKASubmissionItem
): TKAMapelScoreKey[] => {
  const seen = new Set<TKAMapelScoreKey>();
  if (Array.isArray(sub.completedMapels)) {
    sub.completedMapels.forEach((m) => {
      if (String(m || '').trim()) seen.add(normalizeTkaMapelKey(m));
    });
  }
  if (sub.lockedMapels && typeof sub.lockedMapels === 'object') {
    Object.keys(sub.lockedMapels).forEach((m) => {
      if (String(m || '').trim()) seen.add(normalizeTkaMapelKey(m));
    });
  }
  if (sub.scoresPerMapel && typeof sub.scoresPerMapel === 'object') {
    ALL_TKA_MAPEL_KEYS.forEach((k) => {
      if (Number(sub.scoresPerMapel?.[k] || 0) > 0) {
        seen.add(k);
      }
    });
  }
  return ALL_TKA_MAPEL_KEYS.filter((k) => seen.has(k));
};

const getTkaQuestionsForPaketAndMapel = (
  allQuestions: TKAQuestion[],
  basePaket: string,
  mapelKey: TKAMapelScoreKey
): TKAQuestion[] => {
  const cleanPaket = basePaket.trim().toLowerCase();
  const exact = allQuestions.filter(
    (q) =>
      String(q.jenisTka || '').trim().toLowerCase() === cleanPaket &&
      normalizeTkaMapelKey(q.mapel) === mapelKey
  );
  if (exact.length > 0) return exact;
  return allQuestions.filter((q) => normalizeTkaMapelKey(q.mapel) === mapelKey);
};

/**
 * OPSI A (TKA): Buka kunci sementara -> evaluasi ulang seluruh jawaban tersimpan siswa
 * terhadap kunci jawaban soal TKA terbaru -> perbarui nilai per mapel, skor total, HOTS,
 * dan matriks -> kunci kembali via writeBatch Firestore.
 */
export async function unlockAndRecalculateTkaSubmissions(params: {
  targets: TKASubmissionItem[];
  tkaQuestions: TKAQuestion[];
  unlockedBy: string;
  targetMapel?: string;
  targetMapels?: string[];
}): Promise<{
  updatedAllSubmissions: TKASubmissionItem[];
  recalculatedCount: number;
  skippedNoAnswersCount: number;
}> {
  guardReadOnlyFirestore('Hitung Ulang Nilai TKA');
  const { targets, tkaQuestions, unlockedBy, targetMapel, targetMapels } = params;
  const nowIso = new Date().toISOString();
  const filterMapelSet = resolveTargetTkaMapelSet(targetMapels, targetMapel);

  const { byExamId: tkaKeysByExamId, flatByQuestionId: flatTkaKeys } =
    await fetchAllExamAnswerKeysForTenant();

  let recalculatedCount = 0;
  let skippedNoAnswersCount = 0;
  const updatedMap = new Map<string, TKASubmissionItem>();
  const recalculatedMapelsBySubId = new Map<string, Set<TKAMapelScoreKey>>();
  const hasilUpdates: Array<{ docId: string; payload: HasilUjianRecord }> = [];

  for (let idx = 0; idx < targets.length; idx++) {
    if (idx > 0 && idx % 20 === 0) await yieldToMain();
    const sub = targets[idx];
    const basePaket = sub.paketDasar || extractBaseTkaPaket(sub.paket);
    const answers = sub.answers || {};
    const nextScores = {
      'Bahasa Indonesia': Number(sub.scoresPerMapel?.['Bahasa Indonesia'] ?? 0),
      'Matematika': Number(sub.scoresPerMapel?.['Matematika'] ?? 0),
      'IPAS': Number(sub.scoresPerMapel?.['IPAS'] ?? 0),
      'Bahasa Inggris': Number(sub.scoresPerMapel?.['Bahasa Inggris'] ?? 0),
      'Koding dan Kecerdasan Artifisial (KKA)': Number(
        sub.scoresPerMapel?.['Koding dan Kecerdasan Artifisial (KKA)'] ?? 0
      ),
    };
    const nextLockedMapels: NonNullable<TKASubmissionItem['lockedMapels']> = {
      ...(sub.lockedMapels || {}),
    };
    const nextCompletedSet = new Set<string>(
      Array.isArray(sub.completedMapels) ? sub.completedMapels : []
    );
    const nextHotsByMapel: Record<string, { benar: number; total: number }> = {
      ...((sub as any).hotsByMapel || {}),
    };

    let subHadRecalculation = false;
    const docId = makeSubmissionDocId(sub.studentId, basePaket, sub.id);
    const subRecalcMapels = new Set<TKAMapelScoreKey>();

    ALL_TKA_MAPEL_KEYS.forEach((mKey) => {
      if (filterMapelSet && !filterMapelSet.has(mKey)) return;
      const mapelQs = getTkaQuestionsForPaketAndMapel(tkaQuestions, basePaket, mKey);
      if (mapelQs.length === 0) return;

      const hasMapelAnswers = mapelQs.some((q) => {
        const val = answers[q.id];
        if (val === undefined || val === null) return false;
        if (typeof val === 'string') return val.trim() !== '';
        if (Array.isArray(val)) return val.length > 0;
        if (typeof val === 'object') return Object.keys(val).length > 0;
        return true;
      });

      if (!hasMapelAnswers) return;

      const tkaExamId = buildTkaExamDocId(basePaket, mapelQs[0]?.mapel || mKey);
      const tkaExamIdNorm = buildTkaExamDocId(basePaket, mKey);
      const keyMap =
        tkaKeysByExamId[tkaExamId] || tkaKeysByExamId[tkaExamIdNorm] || flatTkaKeys;
      const mergedMapelQs = mergeQuestionsPreferInlineKeys(mapelQs, keyMap);

      const calc = calculateTotalExamScore(mergedMapelQs, answers);
      const hots = computeExamHotsStats(
        mergedMapelQs,
        answers,
        (q, ans) => evaluateStudentAnswer(q, ans).isCorrect
      );

      nextScores[mKey] = calc.finalScore;
      nextCompletedSet.add(mKey);
      nextHotsByMapel[mKey] = { benar: hots.benarHots, total: hots.totalHots };
      nextLockedMapels[mKey] = {
        score: calc.finalScore,
        waktuTerkunci: sub.lockedMapels?.[mKey]?.waktuTerkunci || sub.waktuTerkunci || nowIso,
        sumberNilai: 'UJIAN_TKA',
      };
      subHadRecalculation = true;
      subRecalcMapels.add(mKey);

      const { noBetul, noSalah } = buildHasilUjianSummaryForQuestions(mergedMapelQs, answers);
      const idUjian = `tka_live_${slugifyExamPart(basePaket)}_${slugifyExamPart(mKey)}`;
      const hasilId = buildHasilUjianDocId(sub.nisn || sub.studentId, idUjian);
      hasilUpdates.push({
        docId: hasilId,
        payload: {
          id: hasilId,
          nisn: String(sub.nisn || sub.studentId || '').trim(),
          id_ujian: idUjian,
          studentId: String(sub.studentId || ''),
          nama_siswa: String(sub.studentName || 'Siswa'),
          kelas: String(sub.kelas || ''),
          category: 'tka',
          mapel: mKey,
          paketName: basePaket,
          judul: `${basePaket} - ${mKey}`,
          status: 'selesai',
          skor: calc.finalScore,
          total_soal: mergedMapelQs.length,
          no_soal_betul: noBetul,
          no_soal_salah: noSalah,
          jawaban_siswa: answers,
          waktu_selesai: new Date().toLocaleTimeString('id-ID'),
          updatedAt: nowIso,
        },
      });
    });

    if (subHadRecalculation) {
      recalculatedCount++;
      recalculatedMapelsBySubId.set(docId, subRecalcMapels);
    } else {
      skippedNoAnswersCount++;
    }

    const completedList = Array.from(nextCompletedSet);
    const keysForAvg: TKAMapelScoreKey[] =
      completedList.length > 0
        ? (completedList.map((m) => normalizeTkaMapelKey(m)) as TKAMapelScoreKey[])
        : ALL_TKA_MAPEL_KEYS.filter((k) => Number(nextScores[k] || 0) > 0);
    const uniqueAvgKeys = Array.from(new Set(keysForAvg));
    const skorTotal =
      uniqueAvgKeys.length > 0
        ? Math.round(
            uniqueAvgKeys.reduce((acc, k) => acc + Number(nextScores[k] || 0), 0) /
              uniqueAvgKeys.length
          )
        : Number(sub.skorTotal || 0);
    const predikat: 'A' | 'B' | 'C' | 'D' =
      skorTotal >= 88 ? 'A' : skorTotal >= 78 ? 'B' : skorTotal >= 68 ? 'C' : 'D';
    const status: 'Tuntas' | 'Remedial' = skorTotal >= 75 ? 'Tuntas' : 'Remedial';

    const hasHotsMap = Object.keys(nextHotsByMapel).length > 0;
    const benarHots = hasHotsMap
      ? Object.values(nextHotsByMapel).reduce((acc, v) => acc + (Number(v?.benar) || 0), 0)
      : Number(sub.benarHots || 0);
    const totalHots = hasHotsMap
      ? Object.values(nextHotsByMapel).reduce((acc, v) => acc + (Number(v?.total) || 0), 0)
      : Number(sub.totalHots || 0);

    const updatedSub: TKASubmissionItem = {
      ...sub,
      id: docId,
      completedMapels: completedList,
      scoresPerMapel: nextScores,
      skorTotal,
      predikat,
      status,
      benarHots,
      totalHots,
      ...(hasHotsMap ? { hotsByMapel: nextHotsByMapel } : {}),
      lockedMapels: nextLockedMapels,
      isLocked: Object.keys(nextLockedMapels).length > 0 || sub.isLocked,
      isScoreLocked: Object.keys(nextLockedMapels).length > 0 || sub.isLocked,
      isCompleted: true,
      hasAttempted: true,
      unlockedAndRecalculatedBy: unlockedBy,
      recalculatedAt: nowIso,
      updatedAt: nowIso,
    } as TKASubmissionItem;

    updatedMap.set(docId, updatedSub);
  }

  const currentSubs = getStoredTKASubmissions();
  const mergedSubs = currentSubs.map((s) => {
    const basePaket = s.paketDasar || extractBaseTkaPaket(s.paket);
    const docId = makeSubmissionDocId(s.studentId, basePaket, s.id);
    return updatedMap.get(s.id) || updatedMap.get(docId) || s;
  });
  markCurrentRecalcSignature({ tkaSubmissions: mergedSubs });
  runWithoutStorageSync(() => {
    saveStoredTKASubmissions(mergedSubs);
    syncRecalculatedTkaResultsCache({
      updatedSubs: Array.from(updatedMap.values()),
      recalculatedMapelsBySubId,
    });
  });

  // Persist to Firestore concurrently with bounded batch size & timeout
  const subBatchTasks = chunkArray(Array.from(updatedMap.entries()), 80).map((chunk) => async () => {
    const batch = writeBatch(db);
    chunk.forEach(([docId, item]) => {
      batch.set(
        doc(db, TKA_SUBMISSIONS_COLLECTION, docId),
        stripUndefined({
          ...item,
          serverTime: serverTimestamp(),
        })
      );
    });
    await batch.commit();
  });

  const hasilBatchTasks = chunkArray(hasilUpdates, 150).map((chunk) => async () => {
    const batch = writeBatch(db);
    chunk.forEach(({ docId, payload }) => {
      batch.set(
        doc(db, 'hasil_ujian', docId),
        stripUndefined({ ...payload, serverTime: serverTimestamp() }),
        { merge: true }
      );
    });
    await batch.commit();
  });

  await Promise.all([
    commitBatchesParallel(subBatchTasks, 5000, 'recalculate TKA'),
    commitBatchesParallel(hasilBatchTasks, 4000, 'update hasil_ujian TKA'),
  ]);

  return {
    updatedAllSubmissions: mergedSubs,
    recalculatedCount,
    skippedNoAnswersCount,
  };
}

/**
 * OPSI C (TKA): Membuka kunci pengeditan manual (`lockedMapels` / `isLocked`) pada TKA
 * agar Admin/Endi dapat mengubah nilai langsung melalui Edit Manual.
 */
export async function unlockTkaForManualEdit(params: {
  targets: TKASubmissionItem[];
  unlockedBy: string;
  targetMapel?: string;
  targetMapels?: string[];
}): Promise<TKASubmissionItem[]> {
  guardReadOnlyFirestore('Buka Kunci Edit Manual TKA');
  const { targets, unlockedBy, targetMapel, targetMapels } = params;
  const nowIso = new Date().toISOString();
  const filterMapelSet = resolveTargetTkaMapelSet(targetMapels, targetMapel);

  const updatedMap = new Map<string, TKASubmissionItem>();

  targets.forEach((sub) => {
    const basePaket = sub.paketDasar || extractBaseTkaPaket(sub.paket);
    const docId = makeSubmissionDocId(sub.studentId, basePaket, sub.id);
    const nextLockedMapels: NonNullable<TKASubmissionItem['lockedMapels']> = {
      ...(sub.lockedMapels || {}),
    };

    if (filterMapelSet) {
      filterMapelSet.forEach((mKey) => {
        delete nextLockedMapels[mKey];
      });
    } else {
      Object.keys(nextLockedMapels).forEach((k) => delete nextLockedMapels[k]);
    }

    const stillLockedAny = Object.values(nextLockedMapels).some(
      (v) => v?.sumberNilai === 'UJIAN_TKA'
    );

    const updatedSub: TKASubmissionItem = {
      ...sub,
      id: docId,
      lockedMapels: nextLockedMapels,
      isLocked: stillLockedAny,
      isScoreLocked: stillLockedAny,
      sumberNilai: stillLockedAny ? 'UJIAN_TKA' : 'INPUT_MANUAL',
      unlockedAt: nowIso,
      unlockedAndRecalculatedBy: unlockedBy,
      updatedAt: nowIso,
    };
    updatedMap.set(docId, updatedSub);
  });

  const currentSubs = getStoredTKASubmissions();
  const mergedSubs = currentSubs.map((s) => {
    const basePaket = s.paketDasar || extractBaseTkaPaket(s.paket);
    const docId = makeSubmissionDocId(s.studentId, basePaket, s.id);
    return updatedMap.get(s.id) || updatedMap.get(docId) || s;
  });
  markCurrentRecalcSignature({ tkaSubmissions: mergedSubs });
  runWithoutStorageSync(() => {
    saveStoredTKASubmissions(mergedSubs);
  });

  const tasks = chunkArray(Array.from(updatedMap.entries()), 100).map((chunk) => async () => {
    const batch = writeBatch(db);
    chunk.forEach(([docId, item]) => {
      batch.set(
        doc(db, TKA_SUBMISSIONS_COLLECTION, docId),
        stripUndefined({
          ...item,
          serverTime: serverTimestamp(),
        })
      );
    });
    await batch.commit();
  });
  await commitBatchesParallel(tasks, 4500, 'unlock manual TKA');

  return mergedSubs;
}

/**
 * OPSI B (TKA): Buka kunci & hapus nilai TKA siswa dari Firestore & localStorage
 * agar siswa dapat kembali mengerjakan ujian TKA pada paket/mapel tersebut (ujian ulang).
 */
export async function unlockAndDeleteTkaForReexam(params: {
  targets: TKASubmissionItem[];
  tkaQuestions: TKAQuestion[];
  unlockedBy: string;
  targetMapel?: string;
  targetMapels?: string[];
}): Promise<TKASubmissionItem[]> {
  guardReadOnlyFirestore('Hapus Nilai TKA untuk Ujian Ulang');
  const { targets, tkaQuestions, unlockedBy, targetMapel, targetMapels } = params;
  const nowIso = new Date().toISOString();
  const filterMapelSet = resolveTargetTkaMapelSet(targetMapels, targetMapel);

  const docsToDelete: Array<{ col: string; id: string }> = [];
  const docsToOverwrite: Array<{ id: string; item: TKASubmissionItem }> = [];
  const fullDeleteSubs: TKASubmissionItem[] = [];
  const partialDeleteSubs: TKASubmissionItem[] = [];
  const hasilDocIdsToClear: string[] = [];
  const draftsToClear: Array<{ studentId: string; examId: string }> = [];

  targets.forEach((sub) => {
    const basePaket = sub.paketDasar || extractBaseTkaPaket(sub.paket);
    const docId = makeSubmissionDocId(sub.studentId, basePaket, sub.id);
    const effectiveCompleted = getEffectiveCompletedTkaMapels(sub);

    const mapelsToReset: TKAMapelScoreKey[] = filterMapelSet
      ? Array.from(filterMapelSet)
      : effectiveCompleted.length > 0
      ? effectiveCompleted
      : ALL_TKA_MAPEL_KEYS;

    mapelsToReset.forEach((mKey) => {
      const idUjian = `tka_live_${slugifyExamPart(basePaket)}_${slugifyExamPart(mKey)}`;
      const h1 = sub.nisn ? buildHasilUjianDocId(sub.nisn, idUjian) : '';
      const h2 = sub.studentId ? buildHasilUjianDocId(sub.studentId, idUjian) : '';
      if (h1) {
        docsToDelete.push({ col: 'hasil_ujian', id: h1 });
        hasilDocIdsToClear.push(h1);
      }
      if (h2 && h2 !== h1) {
        docsToDelete.push({ col: 'hasil_ujian', id: h2 });
        hasilDocIdsToClear.push(h2);
      }
      if (sub.studentId) {
        draftsToClear.push({ studentId: sub.studentId, examId: `tka_${basePaket}_${mKey}` });
      }
    });

    const remainingCompleted = filterMapelSet
      ? effectiveCompleted.filter((m) => !filterMapelSet.has(m))
      : [];

    if (!filterMapelSet || remainingCompleted.length === 0) {
      fullDeleteSubs.push(sub);
      docsToDelete.push({ col: TKA_SUBMISSIONS_COLLECTION, id: docId });
      if (sub.id && sub.id !== docId) {
        docsToDelete.push({ col: TKA_SUBMISSIONS_COLLECTION, id: sub.id });
      }
      removePendingTkaSubmission(docId);
      if (sub.id) removePendingTkaSubmission(sub.id);
    } else {
      partialDeleteSubs.push(sub);
      const nextScores = { ...sub.scoresPerMapel };
      const nextLockedMapels = { ...(sub.lockedMapels || {}) };
      const nextHotsByMapel: Record<string, { benar: number; total: number }> = {
        ...((sub as any).hotsByMapel || {}),
      };
      const nextAnswers = { ...(sub.answers || {}) };

      filterMapelSet.forEach((mKey) => {
        nextScores[mKey] = 0;
        delete nextLockedMapels[mKey];
        delete nextHotsByMapel[mKey];
        const mapelQuestionIds = new Set(
          getTkaQuestionsForPaketAndMapel(tkaQuestions, basePaket, mKey).map((q) => q.id)
        );
        mapelQuestionIds.forEach((qid) => {
          delete nextAnswers[qid];
        });
      });

      const skorTotal =
        remainingCompleted.length > 0
          ? Math.round(
              remainingCompleted.reduce((acc, k) => acc + Number(nextScores[k] || 0), 0) /
                remainingCompleted.length
            )
          : 0;
      const predikat: 'A' | 'B' | 'C' | 'D' =
        skorTotal >= 88 ? 'A' : skorTotal >= 78 ? 'B' : skorTotal >= 68 ? 'C' : 'D';
      const status: 'Tuntas' | 'Remedial' = skorTotal >= 75 ? 'Tuntas' : 'Remedial';
      const stillLocked = Object.values(nextLockedMapels).some(
        (v) => v?.sumberNilai === 'UJIAN_TKA'
      );

      const remainingHotsEntries = Object.values(nextHotsByMapel);
      const benarHots =
        remainingHotsEntries.length > 0
          ? remainingHotsEntries.reduce((acc, v) => acc + (Number(v?.benar) || 0), 0)
          : 0;
      const totalHots =
        remainingHotsEntries.length > 0
          ? remainingHotsEntries.reduce((acc, v) => acc + (Number(v?.total) || 0), 0)
          : 0;

      const updatedSub: TKASubmissionItem = {
        ...sub,
        id: docId,
        completedMapels: remainingCompleted,
        answers: nextAnswers,
        scoresPerMapel: nextScores,
        skorTotal,
        predikat,
        status,
        benarHots,
        totalHots,
        hotsByMapel: nextHotsByMapel,
        lockedMapels: nextLockedMapels,
        isLocked: stillLocked,
        isScoreLocked: stillLocked,
        unlockedAt: nowIso,
        unlockedAndRecalculatedBy: unlockedBy,
        updatedAt: nowIso,
      } as TKASubmissionItem;
      docsToOverwrite.push({ id: docId, item: updatedSub });
    }
  });

  // 1. Update cache lokal dalam 1 pass cepat (menghindari loop O(N^2) & re-render berulang)
  runWithoutStorageSync(() => {
    clearBatchStudentExamDrafts(draftsToClear);
    removeLocalHasilUjianCacheEntries(hasilDocIdsToClear);
  });

  let remainingSubs =
    fullDeleteSubs.length > 0
      ? deleteBatchTkaSubmissionsFromStorage(
          fullDeleteSubs.map((sub) => ({
            id: sub.id,
            studentId: sub.studentId,
            nisn: sub.nisn,
            studentName: sub.studentName,
            paket: sub.paketDasar || extractBaseTkaPaket(sub.paket),
          }))
        )
      : getStoredTKASubmissions();

  if (docsToOverwrite.length > 0) {
    const overwriteMap = new Map(docsToOverwrite.map((o) => [o.id, o.item]));
    remainingSubs = remainingSubs.map((s) => {
      const basePaket = s.paketDasar || extractBaseTkaPaket(s.paket);
      const docId = makeSubmissionDocId(s.studentId, basePaket, s.id);
      return overwriteMap.get(s.id) || overwriteMap.get(docId) || s;
    });
    runWithoutStorageSync(() => {
      saveStoredTKASubmissions(remainingSubs);
    });
  }

  let nextCbtMirrors: CBTExamResult[] | undefined;
  if (filterMapelSet && docsToOverwrite.length > 0) {
    const targetIds = new Set(partialDeleteSubs.map((t) => t.studentId));
    const targetPakets = new Set(
      partialDeleteSubs.map((t) => (t.paketDasar || extractBaseTkaPaket(t.paket)).toLowerCase())
    );
    const cleanedTkaRes = getStoredTKAResults().filter((r) => {
      if (!targetIds.has(r.studentId)) return true;
      const rPaket = extractBaseTkaPaket(r.paketName || r.judul || '').toLowerCase();
      if (rPaket && !targetPakets.has(rPaket)) return true;
      return !filterMapelSet.has(normalizeTkaMapelKey(r.mapel || ''));
    });
    const cleanedCbtRes = getStoredCBTResults().filter((r) => {
      if (!isTkaResultEntry(r) || !targetIds.has(r.studentId)) return true;
      const rPaket = extractBaseTkaPaket(r.paketName || r.judul || '').toLowerCase();
      if (rPaket && !targetPakets.has(rPaket)) return true;
      return !filterMapelSet.has(normalizeTkaMapelKey(r.mapel || ''));
    });
    nextCbtMirrors = cleanedCbtRes;
    runWithoutStorageSync(() => {
      saveStoredTKAResults(cleanedTkaRes);
      saveStoredCBTResults(cleanedCbtRes);
    });
  }

  markCurrentRecalcSignature({
    tkaSubmissions: remainingSubs,
    ...(nextCbtMirrors ? { cbtResults: nextCbtMirrors } : {}),
  });

  // 2. Hapus/perbarui dokumen utama di Firestore secara paralel dengan batas timeout aman
  const uniqueDeletes = dedupeDocRefs(docsToDelete);
  const deleteTasks = chunkArray(uniqueDeletes, 250).map((chunk) => async () => {
    const batch = writeBatch(db);
    chunk.forEach(({ col, id }) => batch.delete(doc(db, col, id)));
    await batch.commit();
  });

  const overwriteTasks = chunkArray(docsToOverwrite, 100).map((chunk) => async () => {
    const batch = writeBatch(db);
    chunk.forEach(({ id, item }) => {
      batch.set(
        doc(db, TKA_SUBMISSIONS_COLLECTION, id),
        stripUndefined({
          ...item,
          serverTime: serverTimestamp(),
        })
      );
    });
    await batch.commit();
  });

  await Promise.all([
    commitBatchesParallel(deleteTasks, 4500, 'delete TKA submissions'),
    commitBatchesParallel(overwriteTasks, 4500, 'overwrite partial TKA'),
  ]);

  // 3. Bersihkan mirror lama di `cbt_results` (hanya query category=='tka') & sync meta di background
  if (fullDeleteSubs.length > 0 || (filterMapelSet && partialDeleteSubs.length > 0)) {
    void (async () => {
      try {
        const tkaMirrorSnap = await withTimeout(
          getDocs(query(collection(db, CBT_RESULTS_COLLECTION), where('category', '==', 'tka'))),
          3500,
          null,
          'legacy TKA mirror lookup'
        );
        if (!tkaMirrorSnap || tkaMirrorSnap.empty) return;

        const fullStudentIds = new Set(fullDeleteSubs.map((s) => s.studentId));
        const fullNisns = new Set(fullDeleteSubs.map((s) => s.nisn).filter(Boolean));
        const fullPakets = new Set(
          fullDeleteSubs.map((s) => (s.paketDasar || extractBaseTkaPaket(s.paket)).toLowerCase())
        );

        const partialStudentIds = new Set(partialDeleteSubs.map((s) => s.studentId));
        const partialNisns = new Set(partialDeleteSubs.map((s) => s.nisn).filter(Boolean));
        const partialPakets = new Set(
          partialDeleteSubs.map((s) => (s.paketDasar || extractBaseTkaPaket(s.paket)).toLowerCase())
        );

        const legacyIds: string[] = [];
        tkaMirrorSnap.forEach((d) => {
          const data = d.data() as any;
          const paketBase = extractBaseTkaPaket(data.paketName || data.judul || '').toLowerCase();
          const isFullMatch =
            fullDeleteSubs.length > 0 &&
            (fullStudentIds.has(data.studentId) || (data.nisn && fullNisns.has(data.nisn))) &&
            fullPakets.has(paketBase);
          const isPartialMatch =
            Boolean(filterMapelSet) &&
            partialDeleteSubs.length > 0 &&
            (partialStudentIds.has(data.studentId) || (data.nisn && partialNisns.has(data.nisn))) &&
            partialPakets.has(paketBase) &&
            filterMapelSet!.has(normalizeTkaMapelKey(data.mapel || ''));
          if (isFullMatch || isPartialMatch) {
            legacyIds.push(d.id);
          }
        });

        const legacyTasks = chunkArray(legacyIds, 250).map((chunk) => async () => {
          const batch = writeBatch(db);
          chunk.forEach((id) => batch.delete(doc(db, CBT_RESULTS_COLLECTION, id)));
          await batch.commit();
        });
        await commitBatchesParallel(legacyTasks, 4000, 'legacy TKA mirror delete');
      } catch {
        // Non-critical background cleanup
      }
    })();
  }

  void pushAllDataToCloud({ examResultsResetMeta: getStoredExamResultsResetMeta() }, unlockedBy).catch(() => false);
  return remainingSubs;
}

const SCORING_ENGINE_RECALC_VERSION = 'v6.0_eval_fix_20261205';
const AUTO_RECALC_SIGNATURE_KEY = 'serbu21_auto_recalc_sig_v1';

let autoRecalcInFlightPromise: Promise<{
  recalculatedCbtCount: number;
  recalculatedTkaCount: number;
  skipped: boolean;
}> | null = null;
let autoRecalcPendingForce = false;

const hashStringDjb2 = (input: string): string => {
  let h = 5381;
  for (let i = 0; i < input.length; i++) {
    h = ((h << 5) + h + input.charCodeAt(i)) >>> 0;
  }
  return h.toString(36);
};

const computeQuestionBankDigest = (questions: Partial<CBTQuestion>[]): string => {
  const parts = (questions || []).map((q) => {
    const bs = Array.isArray(q.benarSalahItems)
      ? q.benarSalahItems.map((it) => `${it?.id || ''}:${it?.kunci || ''}`).join(',')
      : '';
    const mj = q.menjodohkanData?.pasangan
      ? Object.entries(q.menjodohkanData.pasangan)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([k, v]) => `${k}=${v}`)
          .join(',')
      : '';
    const kj = Array.isArray(q.kunciJawaban) ? q.kunciJawaban.join('|') : String(q.kunciJawaban || '');
    const opsiStr = Array.isArray(q.opsi) ? q.opsi.join('~') : '';
    return `${q.id || ''}|${q.tipe || ''}|${q.tingkatKesulitan || ''}|${q.bobot || 0}|${kj}|${bs}|${mj}|${opsiStr}`;
  });
  return `${parts.length}_${hashStringDjb2(parts.join('||'))}`;
};

const computeAutoRecalcSignature = (params: {
  exams: CBTExam[];
  tkaQuestions: TKAQuestion[];
  cbtResults: CBTExamResult[];
  tkaSubmissions: TKASubmissionItem[];
}): string => {
  const cbtExamsDigest = params.exams
    .map((ex) => `${ex.id}:${ex.mapel}:${ex.paketName}:${ex.subPaket || ''}:${computeQuestionBankDigest(ex.soalList || [])}`)
    .join(';');
  const tkaQsDigest = computeQuestionBankDigest(params.tkaQuestions);
  const nonTkaCbt = params.cbtResults.filter((r) => !isTkaResultEntry(r));
  const cbtResDigest = nonTkaCbt
    .map((r) => {
      const ansLen = r.jawabanSiswa && typeof r.jawabanSiswa === 'object' ? Object.keys(r.jawabanSiswa).length : 0;
      return `${r.examId}:${r.studentId}:${ansLen}:${r.nilai}:${r.skor}:${r.benarHots ?? ''}:${r.totalHots ?? ''}:${(r as any).sumberNilai || ''}`;
    })
    .join(';');
  const tkaSubDigest = params.tkaSubmissions
    .map((s) => {
      const ansLen = s.answers && typeof s.answers === 'object' ? Object.keys(s.answers).length : 0;
      return `${s.id}:${ansLen}:${s.skorTotal}:${s.benarHots ?? ''}:${s.totalHots ?? ''}:${s.sumberNilai || ''}:${Object.keys(s.lockedMapels || {}).length}`;
    })
    .join(';');

  return `${SCORING_ENGINE_RECALC_VERSION}__${hashStringDjb2(cbtExamsDigest)}__${tkaQsDigest}__${nonTkaCbt.length}_${hashStringDjb2(cbtResDigest)}__${params.tkaSubmissions.length}_${hashStringDjb2(tkaSubDigest)}`;
};

const markCurrentRecalcSignature = (override?: {
  exams?: CBTExam[];
  tkaQuestions?: TKAQuestion[];
  cbtResults?: CBTExamResult[];
  tkaSubmissions?: TKASubmissionItem[];
}): void => {
  if (typeof window === 'undefined') return;
  try {
    const sig = computeAutoRecalcSignature({
      exams: override?.exams ?? getStoredCBTExams(),
      tkaQuestions: override?.tkaQuestions ?? getStoredTKAQuestions(),
      cbtResults: override?.cbtResults ?? getStoredCBTResults(),
      tkaSubmissions: override?.tkaSubmissions ?? getStoredTKASubmissions(),
    });
    window.localStorage.setItem(AUTO_RECALC_SIGNATURE_KEY, sig);
  } catch {
    // ignore storage errors
  }
};

export function invalidateAutoRecalculateCache(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(AUTO_RECALC_SIGNATURE_KEY);
  } catch {
    // ignore
  }
}

/**
 * Proses hitung ulang otomatis untuk seluruh tes CBT & TKA yang sudah masuk
 * setiap kali logika penilaian diperbarui, soal/kunci diedit, atau data baru masuk.
 * - Hanya dijalankan pada sesi staf (Admin/Guru/Kepsek) agar akun siswa/read-only aman.
 * - Tidak pernah menimpa nilai input manual (`INPUT_MANUAL` / tanpa jawaban tersimpan).
 * - Hanya menyimpan & menulis ke Firestore apabila ada skor/HOTS yang benar-benar berubah.
 */
export async function autoRecalculateAllSubmittedTests(params?: {
  activeUser?: Pick<ActiveUser, 'role' | 'username' | 'name'> | null;
  exams?: CBTExam[];
  tkaQuestions?: TKAQuestion[];
  force?: boolean;
}): Promise<{
  recalculatedCbtCount: number;
  recalculatedTkaCount: number;
  skipped: boolean;
}> {
  const role = params?.activeUser?.role;
  if (!params?.activeUser || role === 'siswa' || isCurrentSessionReadOnly() || isFirestoreQuotaPaused()) {
    return { recalculatedCbtCount: 0, recalculatedTkaCount: 0, skipped: true };
  }

  if (autoRecalcInFlightPromise) {
    if (params?.force) autoRecalcPendingForce = true;
    return autoRecalcInFlightPromise;
  }

  const run = async (): Promise<{
    recalculatedCbtCount: number;
    recalculatedTkaCount: number;
    skipped: boolean;
  }> => {
    const exams = params?.exams ?? getStoredCBTExams();
    const tkaQuestions = params?.tkaQuestions ?? getStoredTKAQuestions();
    const allCbtStored = getStoredCBTResults();
    const allTkaSubs = getStoredTKASubmissions();

    const sig = computeAutoRecalcSignature({
      exams,
      tkaQuestions,
      cbtResults: allCbtStored,
      tkaSubmissions: allTkaSubs,
    });

    if (!params?.force && typeof window !== 'undefined') {
      try {
        if (window.localStorage.getItem(AUTO_RECALC_SIGNATURE_KEY) === sig) {
          return { recalculatedCbtCount: 0, recalculatedTkaCount: 0, skipped: true };
        }
      } catch {
        // ignore
      }
    }

    const nonTkaCbtWithAnswers = allCbtStored.filter(
      (r) =>
        !isTkaResultEntry(r) &&
        (r as any).sumberNilai !== 'INPUT_MANUAL' &&
        r.jawabanSiswa &&
        typeof r.jawabanSiswa === 'object' &&
        Object.keys(r.jawabanSiswa).length > 0
    );
    const tkaSubsWithAnswers = allTkaSubs.filter(
      (s) => s.answers && typeof s.answers === 'object' && Object.keys(s.answers).length > 0
    );

    if (nonTkaCbtWithAnswers.length === 0 && tkaSubsWithAnswers.length === 0) {
      markCurrentRecalcSignature({ exams, tkaQuestions, cbtResults: allCbtStored, tkaSubmissions: allTkaSubs });
      return { recalculatedCbtCount: 0, recalculatedTkaCount: 0, skipped: true };
    }

    let byExamId: Record<string, Record<string, SeparatedAnswerKeyEntry>> = {};
    let flatByQuestionId: Record<string, SeparatedAnswerKeyEntry> = {};
    try {
      const fetched = await fetchAllExamAnswerKeysForTenant();
      byExamId = fetched.byExamId;
      flatByQuestionId = fetched.flatByQuestionId;
    } catch {
      // Fallback to inline & built-in keys
    }

    const nowIso = new Date().toISOString();
    const recalculatedBy = params.activeUser?.name || params.activeUser?.username || 'Auto-Hitung Ulang v6.0';
    const changedCbtMap = new Map<string, CBTExamResult>();
    const hasilUpdates: Array<{ docId: string; payload: HasilUjianRecord }> = [];

    // 1. Evaluasi Ulang CBT
    for (let i = 0; i < nonTkaCbtWithAnswers.length; i++) {
      if (i > 0 && i % 20 === 0) await yieldToMain();
      const res = nonTkaCbtWithAnswers[i];
      const linkedExam = matchCbtExamForResult(res, exams);
      if (!linkedExam || !Array.isArray(linkedExam.soalList) || linkedExam.soalList.length === 0) {
        continue;
      }
      const keyMap =
        byExamId[linkedExam.id] ||
        resolveBuiltInSampleExamKeys(linkedExam.id) ||
        flatByQuestionId;
      const mergedSoalList = mergeQuestionsPreferInlineKeys(linkedExam.soalList, keyMap);
      const calc = calculateTotalExamScore(mergedSoalList, res.jawabanSiswa);
      const { benarHots, totalHots } = computeExamHotsStats(
        mergedSoalList,
        res.jawabanSiswa,
        (q, ans) => evaluateStudentAnswer(q, ans).isCorrect
      );

      const oldNilai = Number(res.nilai ?? 0);
      const oldSkor = Number(res.skor ?? 0);
      const oldBenarHots = typeof res.benarHots === 'number' ? res.benarHots : -1;
      const oldTotalHots = typeof res.totalHots === 'number' ? res.totalHots : -1;

      const changed =
        Math.abs(calc.finalScore - oldNilai) >= 0.5 ||
        Math.abs(calc.rawScore - oldSkor) > 0.05 ||
        benarHots !== oldBenarHots ||
        totalHots !== oldTotalHots;

      if (!changed) continue;

      const docId = buildCbtResultDocId(res.examId, res.nisn || res.studentId);
      const nextRes: CBTExamResult = {
        ...res,
        skor: calc.rawScore,
        nilai: calc.finalScore,
        benarHots,
        totalHots,
        recalculatedAt: nowIso,
        unlockedAndRecalculatedBy: recalculatedBy,
        updatedAt: nowIso,
      };
      changedCbtMap.set(docId, nextRes);

      const { noBetul, noSalah } = buildHasilUjianSummaryForQuestions(
        mergedSoalList,
        res.jawabanSiswa
      );
      const hasilId = buildHasilUjianDocId(res.nisn || res.studentId, res.examId || linkedExam.id);
      hasilUpdates.push({
        docId: hasilId,
        payload: {
          id: hasilId,
          nisn: String(res.nisn || res.studentId || '').trim(),
          id_ujian: String(res.examId || linkedExam.id),
          studentId: String(res.studentId || ''),
          nama_siswa: String(res.studentName || 'Siswa'),
          kelas: String(res.kelas || linkedExam.kelas || ''),
          category: 'cbt',
          mapel: String(res.mapel || linkedExam.mapel || ''),
          paketName: String(res.paketName || linkedExam.paketName || ''),
          judul: String(res.judul || linkedExam.judul || ''),
          status: 'selesai',
          skor: calc.finalScore,
          total_soal: mergedSoalList.length,
          no_soal_betul: noBetul,
          no_soal_salah: noSalah,
          jawaban_siswa: res.jawabanSiswa,
          waktu_selesai: String(res.waktuSelesai || new Date().toLocaleTimeString('id-ID')),
          updatedAt: nowIso,
        },
      });
    }

    // 2. Evaluasi Ulang TKA
    const changedTkaMap = new Map<string, TKASubmissionItem>();
    const recalculatedMapelsBySubId = new Map<string, Set<TKAMapelScoreKey>>();

    for (let i = 0; i < tkaSubsWithAnswers.length; i++) {
      if (i > 0 && i % 20 === 0) await yieldToMain();
      const sub = tkaSubsWithAnswers[i];
      const basePaket = sub.paketDasar || extractBaseTkaPaket(sub.paket);
      const answers = sub.answers || {};
      const nextScores = {
        'Bahasa Indonesia': Number(sub.scoresPerMapel?.['Bahasa Indonesia'] ?? 0),
        'Matematika': Number(sub.scoresPerMapel?.['Matematika'] ?? 0),
        'IPAS': Number(sub.scoresPerMapel?.['IPAS'] ?? 0),
        'Bahasa Inggris': Number(sub.scoresPerMapel?.['Bahasa Inggris'] ?? 0),
        'Koding dan Kecerdasan Artifisial (KKA)': Number(
          sub.scoresPerMapel?.['Koding dan Kecerdasan Artifisial (KKA)'] ?? 0
        ),
      };
      const nextLockedMapels: NonNullable<TKASubmissionItem['lockedMapels']> = {
        ...(sub.lockedMapels || {}),
      };
      const nextCompletedSet = new Set<string>(
        Array.isArray(sub.completedMapels) ? sub.completedMapels : []
      );
      const nextHotsByMapel: Record<string, { benar: number; total: number }> = {
        ...((sub as any).hotsByMapel || {}),
      };

      const docId = makeSubmissionDocId(sub.studentId, basePaket, sub.id);
      const subRecalcMapels = new Set<TKAMapelScoreKey>();
      let mapelValueChanged = false;
      const pendingHasilForSub: Array<{ docId: string; payload: HasilUjianRecord }> = [];

      ALL_TKA_MAPEL_KEYS.forEach((mKey) => {
        const mapelQs = getTkaQuestionsForPaketAndMapel(tkaQuestions, basePaket, mKey);
        if (mapelQs.length === 0) return;

        const hasMapelAnswers = mapelQs.some((q) => {
          const val = answers[q.id];
          if (val === undefined || val === null) return false;
          if (typeof val === 'string') return val.trim() !== '';
          if (Array.isArray(val)) return val.length > 0;
          if (typeof val === 'object') return Object.keys(val).length > 0;
          return true;
        });
        if (!hasMapelAnswers) return;

        // Hormati nilai manual guru atau mapel yang sengaja dibuka untuk edit manual
        const isExplicitLockedTka = sub.lockedMapels?.[mKey]?.sumberNilai === 'UJIAN_TKA';
        const isUnlockedForManual = Boolean(sub.unlockedAt) && !sub.lockedMapels?.[mKey];
        const isPureManual = sub.sumberNilai === 'INPUT_MANUAL' && !isExplicitLockedTka;
        if (isUnlockedForManual || isPureManual) return;

        const tkaExamId = buildTkaExamDocId(basePaket, mapelQs[0]?.mapel || mKey);
        const tkaExamIdNorm = buildTkaExamDocId(basePaket, mKey);
        const keyMap =
          byExamId[tkaExamId] ||
          byExamId[tkaExamIdNorm] ||
          tkaKeysByExamIdFallback(byExamId, basePaket, mKey) ||
          flatByQuestionId;
        const mergedMapelQs = mergeQuestionsPreferInlineKeys(mapelQs, keyMap);

        const calc = calculateTotalExamScore(mergedMapelQs, answers);
        const hots = computeExamHotsStats(
          mergedMapelQs,
          answers,
          (q, ans) => evaluateStudentAnswer(q, ans).isCorrect
        );

        const prevScore = Number(sub.scoresPerMapel?.[mKey] ?? -1);
        const prevLockedScore = Number(sub.lockedMapels?.[mKey]?.score ?? -1);
        const prevHots = (sub as any).hotsByMapel?.[mKey];
        const mapelChanged =
          Math.abs(calc.finalScore - prevScore) >= 0.5 ||
          (isExplicitLockedTka && Math.abs(calc.finalScore - prevLockedScore) >= 0.5) ||
          !prevHots ||
          prevHots.benar !== hots.benarHots ||
          prevHots.total !== hots.totalHots;

        nextScores[mKey] = calc.finalScore;
        nextCompletedSet.add(mKey);
        nextHotsByMapel[mKey] = { benar: hots.benarHots, total: hots.totalHots };
        nextLockedMapels[mKey] = {
          score: calc.finalScore,
          waktuTerkunci: sub.lockedMapels?.[mKey]?.waktuTerkunci || sub.waktuTerkunci || nowIso,
          sumberNilai: 'UJIAN_TKA',
        };
        subRecalcMapels.add(mKey);

        if (mapelChanged) {
          mapelValueChanged = true;
          const { noBetul, noSalah } = buildHasilUjianSummaryForQuestions(mergedMapelQs, answers);
          const idUjian = `tka_live_${slugifyExamPart(basePaket)}_${slugifyExamPart(mKey)}`;
          const hasilId = buildHasilUjianDocId(sub.nisn || sub.studentId, idUjian);
          pendingHasilForSub.push({
            docId: hasilId,
            payload: {
              id: hasilId,
              nisn: String(sub.nisn || sub.studentId || '').trim(),
              id_ujian: idUjian,
              studentId: String(sub.studentId || ''),
              nama_siswa: String(sub.studentName || 'Siswa'),
              kelas: String(sub.kelas || ''),
              category: 'tka',
              mapel: mKey,
              paketName: basePaket,
              judul: `${basePaket} - ${mKey}`,
              status: 'selesai',
              skor: calc.finalScore,
              total_soal: mergedMapelQs.length,
              no_soal_betul: noBetul,
              no_soal_salah: noSalah,
              jawaban_siswa: answers,
              waktu_selesai: new Date().toLocaleTimeString('id-ID'),
              updatedAt: nowIso,
            },
          });
        }
      });

      if (subRecalcMapels.size === 0) continue;

      const completedList = Array.from(nextCompletedSet);
      const keysForAvg: TKAMapelScoreKey[] =
        completedList.length > 0
          ? (completedList.map((m) => normalizeTkaMapelKey(m)) as TKAMapelScoreKey[])
          : ALL_TKA_MAPEL_KEYS.filter((k) => Number(nextScores[k] || 0) > 0);
      const uniqueAvgKeys = Array.from(new Set(keysForAvg));
      const skorTotal =
        uniqueAvgKeys.length > 0
          ? Math.round(
              uniqueAvgKeys.reduce((acc, k) => acc + Number(nextScores[k] || 0), 0) /
                uniqueAvgKeys.length
            )
          : Number(sub.skorTotal || 0);
      const predikat: 'A' | 'B' | 'C' | 'D' =
        skorTotal >= 88 ? 'A' : skorTotal >= 78 ? 'B' : skorTotal >= 68 ? 'C' : 'D';
      const status: 'Tuntas' | 'Remedial' = skorTotal >= 75 ? 'Tuntas' : 'Remedial';

      const hasHotsMap = Object.keys(nextHotsByMapel).length > 0;
      const benarHots = hasHotsMap
        ? Object.values(nextHotsByMapel).reduce((acc, v) => acc + (Number(v?.benar) || 0), 0)
        : Number(sub.benarHots || 0);
      const totalHots = hasHotsMap
        ? Object.values(nextHotsByMapel).reduce((acc, v) => acc + (Number(v?.total) || 0), 0)
        : Number(sub.totalHots || 0);

      const totalsChanged =
        skorTotal !== Number(sub.skorTotal ?? 0) ||
        predikat !== sub.predikat ||
        status !== sub.status ||
        benarHots !== Number(sub.benarHots ?? -1) ||
        totalHots !== Number(sub.totalHots ?? -1);

      if (!mapelValueChanged && !totalsChanged) continue;

      const updatedSub: TKASubmissionItem = {
        ...sub,
        id: docId,
        completedMapels: completedList,
        scoresPerMapel: nextScores,
        skorTotal,
        predikat,
        status,
        benarHots,
        totalHots,
        ...(hasHotsMap ? { hotsByMapel: nextHotsByMapel } : {}),
        lockedMapels: nextLockedMapels,
        isLocked: Object.keys(nextLockedMapels).length > 0 || sub.isLocked,
        isScoreLocked: Object.keys(nextLockedMapels).length > 0 || sub.isLocked,
        isCompleted: true,
        hasAttempted: true,
        recalculatedAt: nowIso,
        unlockedAndRecalculatedBy: recalculatedBy,
        updatedAt: nowIso,
      } as TKASubmissionItem;

      changedTkaMap.set(docId, updatedSub);
      recalculatedMapelsBySubId.set(docId, subRecalcMapels);
      hasilUpdates.push(...pendingHasilForSub);
    }

    // 3. Terapkan pembaruan hanya jika ada yang berubah
    let mergedAllCbt = allCbtStored;
    if (changedCbtMap.size > 0) {
      mergedAllCbt = allCbtStored.map((item) => {
        if (isTkaResultEntry(item)) return item;
        const docId = buildCbtResultDocId(item.examId, item.nisn || item.studentId);
        return changedCbtMap.get(docId) || item;
      });
    }

    let mergedAllTka = allTkaSubs;
    if (changedTkaMap.size > 0) {
      mergedAllTka = allTkaSubs.map((s) => {
        const basePaket = s.paketDasar || extractBaseTkaPaket(s.paket);
        const docId = makeSubmissionDocId(s.studentId, basePaket, s.id);
        return changedTkaMap.get(s.id) || changedTkaMap.get(docId) || s;
      });
    }

    // Simpan signature terbaru SEBELUM memancarkan event agar tidak terjadi loop re-entransi
    markCurrentRecalcSignature({
      exams,
      tkaQuestions,
      cbtResults: mergedAllCbt,
      tkaSubmissions: mergedAllTka,
    });

    const bgTasks: Promise<void>[] = [];

    if (changedCbtMap.size > 0) {
      saveStoredCBTResults(mergedAllCbt);
      syncCbtScoresToAssessments(Array.from(changedCbtMap.values()));

      if (!isFirestoreQuotaPaused()) {
        const cbtTasks = chunkArray(Array.from(changedCbtMap.entries()), 100).map((chunk) => async () => {
          const batch = writeBatch(db);
          chunk.forEach(([docId, item]) => {
            batch.set(
              doc(db, CBT_RESULTS_COLLECTION, docId),
              stripUndefined({ ...item, docId, statusPengerjaan: 'selesai', serverTime: serverTimestamp() }),
              { merge: true }
            );
          });
          await batch.commit();
        });
        bgTasks.push(commitBatchesParallel(cbtTasks, 5000, 'autoRecalculate CBT'));
      }
    }

    if (changedTkaMap.size > 0) {
      saveStoredTKASubmissions(mergedAllTka);
      syncRecalculatedTkaResultsCache({
        updatedSubs: Array.from(changedTkaMap.values()),
        recalculatedMapelsBySubId,
      });

      if (!isFirestoreQuotaPaused()) {
        const tkaTasks = chunkArray(Array.from(changedTkaMap.entries()), 80).map((chunk) => async () => {
          const batch = writeBatch(db);
          chunk.forEach(([docId, item]) => {
            batch.set(
              doc(db, TKA_SUBMISSIONS_COLLECTION, docId),
              stripUndefined({ ...item, serverTime: serverTimestamp() })
            );
          });
          await batch.commit();
        });
        bgTasks.push(commitBatchesParallel(tkaTasks, 5000, 'autoRecalculate TKA'));

        // Sinkronkan juga dokumen mirror `cbt_results` kategori TKA bila ada
        bgTasks.push(
          (async () => {
            if (isFirestoreQuotaPaused()) return;
            try {
            const changedSubs = Array.from(changedTkaMap.values());
            const tkaMirrorSnap = await withTimeout(
              getDocs(query(collection(db, CBT_RESULTS_COLLECTION), where('category', '==', 'tka'))),
              4000,
              null,
              'autoRecalculate TKA mirror'
            );
            if (!tkaMirrorSnap || tkaMirrorSnap.empty) return;
            const mirrorUpdates: Array<{ docId: string; payload: Record<string, any> }> = [];
            tkaMirrorSnap.forEach((docSnap) => {
              const d = docSnap.data() as any;
              const dPaket = extractBaseTkaPaket(d.paketName || d.judul || '').toLowerCase();
              const matchedSub = changedSubs.find((s) => {
                const sPaket = (s.paketDasar || extractBaseTkaPaket(s.paket)).toLowerCase();
                const studentOk =
                  (d.studentId && s.studentId === d.studentId) ||
                  (d.nisn && s.nisn && d.nisn === s.nisn);
                return studentOk && (!dPaket || sPaket === dPaket);
              });
              if (!matchedSub) return;
              const mKey = normalizeTkaMapelKey(d.mapel || '');
              const allowed = recalculatedMapelsBySubId.get(matchedSub.id);
              if (allowed && !allowed.has(mKey)) return;
              const newNilai = Number(matchedSub.scoresPerMapel?.[mKey] ?? d.nilai);
              const hots = (matchedSub as any).hotsByMapel?.[mKey];
              if (
                Math.abs(newNilai - Number(d.nilai ?? 0)) >= 0.5 ||
                (hots && (hots.benar !== d.benarHots || hots.total !== d.totalHots))
              ) {
                mirrorUpdates.push({
                  docId: docSnap.id,
                  payload: stripUndefined({
                    nilai: newNilai,
                    skor: newNilai,
                    ...(hots ? { benarHots: hots.benar, totalHots: hots.total } : {}),
                    updatedAt: nowIso,
                    serverTime: serverTimestamp(),
                  }),
                });
              }
            });
            const mirrorTasks = chunkArray(mirrorUpdates, 150).map((chunk) => async () => {
              const batch = writeBatch(db);
              chunk.forEach(({ docId, payload }) => {
                batch.set(doc(db, CBT_RESULTS_COLLECTION, docId), payload, { merge: true });
              });
              await batch.commit();
            });
            await commitBatchesParallel(mirrorTasks, 4500, 'autoRecalculate TKA mirror write');
          } catch {
            // Non-critical TKA mirror sync
          }
          })()
        );
      }
    }

    if (hasilUpdates.length > 0 && !isFirestoreQuotaPaused()) {
      const hasilTasks = chunkArray(hasilUpdates, 150).map((chunk) => async () => {
        const batch = writeBatch(db);
        chunk.forEach(({ docId, payload }) => {
          batch.set(
            doc(db, 'hasil_ujian', docId),
            stripUndefined({ ...payload, serverTime: serverTimestamp() }),
            { merge: true }
          );
        });
        await batch.commit();
      });
      bgTasks.push(commitBatchesParallel(hasilTasks, 4500, 'autoRecalculate hasil_ujian'));
    }

    if (bgTasks.length > 0) {
      await Promise.all(bgTasks);
    }

    return {
      recalculatedCbtCount: changedCbtMap.size,
      recalculatedTkaCount: changedTkaMap.size,
      skipped: false,
    };
  };

  autoRecalcInFlightPromise = run().finally(() => {
    autoRecalcInFlightPromise = null;
    if (autoRecalcPendingForce) {
      autoRecalcPendingForce = false;
      void autoRecalculateAllSubmittedTests({
        activeUser: params?.activeUser,
        force: true,
      });
    }
  });

  return autoRecalcInFlightPromise;
}

function tkaKeysByExamIdFallback(
  byExamId: Record<string, Record<string, SeparatedAnswerKeyEntry>>,
  basePaket: string,
  mKey: TKAMapelScoreKey
): Record<string, SeparatedAnswerKeyEntry> | undefined {
  const id1 = buildTkaExamDocId(basePaket, mKey);
  if (byExamId[id1]) return byExamId[id1];
  const prefix = `tka_live_${slugifyExamPart(basePaket)}_`;
  const mSlug = slugifyExamPart(mKey);
  const foundKey = Object.keys(byExamId).find((k) => k.startsWith(prefix) && k.includes(mSlug));
  return foundKey ? byExamId[foundKey] : undefined;
}

// Re-export convenience helper
export { markExamResultsResetMeta };
