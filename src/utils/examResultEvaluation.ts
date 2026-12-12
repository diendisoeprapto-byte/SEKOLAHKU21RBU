import { doc, onSnapshot, serverTimestamp, setDoc } from 'firebase/firestore';
import { CBTQuestion, Subject } from '../types';
import {
  db,
  enqueueOutboxWrite,
  guardReadOnlyFirestore,
  isFirestoreQuotaPaused,
  isQuotaExhaustedError,
  markFirestoreQuotaPaused,
} from './firebase';
import { safeSetLocalStorage } from './storage';
import { evaluateQuestionScore } from './answerChecker';
import { isQuestionAnswerFilled } from './examDraft';
import {
  resolveBenarSalahItems,
  stripQuestionTags,
} from './questionFormat';

export const DEFAULT_SCHOOL_NPSN = '20100673';
export const DEFAULT_EXAM_KKM = 75;
export const DEFAULT_SANGAT_BAIK_MIN = 90;
export const DEFAULT_BAIK_MIN = 80;

export const EXAM_EVAL_SETTINGS_STORAGE_KEY = 'serbu21_exam_eval_settings_v1';
export const EXAM_EVAL_SETTINGS_EVENT = 'serbu21-exam-eval-settings-updated';

export type KktpPredicateLabel =
  | 'Sangat Baik'
  | 'Baik'
  | 'Cukup'
  | 'Perlu Bimbingan';

export interface ExamEvalSettings {
  defaultKkm: number;
  sangatBaikMin: number;
  baikMin: number;
  allowAnswerReview: boolean;
  customPassMessage?: string;
  customSupportMessage?: string;
  updatedAt?: string;
  updatedBy?: string;
}

export interface ExamAnswerReviewItem {
  number: number;
  questionId: string;
  mapel?: string;
  tipe: string;
  questionText: string;
  studentAnswerText: string;
  isAnswered: boolean;
  isCorrect: boolean;
  earnedScore: number;
  maxScore: number;
  pembahasan?: string;
}

export interface ExamPostSubmitEvaluation {
  kkm: number;
  isPassed: boolean;
  predikatKktp: KktpPredicateLabel;
  statusLabel: string;
  headline: string;
  characterTitle: string;
  characterMessage: string;
  characterValues: string[];
  thresholds: {
    kkm: number;
    baikMin: number;
    sangatBaikMin: number;
  };
}

function clampInt(val: unknown, min: number, max: number, fallback: number): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

export function getDefaultExamEvalSettings(): ExamEvalSettings {
  return {
    defaultKkm: DEFAULT_EXAM_KKM,
    sangatBaikMin: DEFAULT_SANGAT_BAIK_MIN,
    baikMin: DEFAULT_BAIK_MIN,
    allowAnswerReview: true,
    customPassMessage: '',
    customSupportMessage: '',
  };
}

export function normalizeExamEvalSettings(
  raw?: Partial<ExamEvalSettings> | null
): ExamEvalSettings {
  const defaultKkm = clampInt(raw?.defaultKkm, 40, 96, DEFAULT_EXAM_KKM);
  const rawBaik = clampInt(
    raw?.baikMin,
    defaultKkm + 1,
    98,
    Math.max(defaultKkm + 5, DEFAULT_BAIK_MIN)
  );
  const baikMin = Math.max(defaultKkm + 1, Math.min(98, rawBaik));
  const rawSangatBaik = clampInt(
    raw?.sangatBaikMin,
    baikMin + 1,
    100,
    Math.max(baikMin + 5, DEFAULT_SANGAT_BAIK_MIN)
  );
  const sangatBaikMin = Math.max(baikMin + 1, Math.min(100, rawSangatBaik));

  return {
    defaultKkm,
    baikMin,
    sangatBaikMin,
    allowAnswerReview:
      typeof raw?.allowAnswerReview === 'boolean' ? raw.allowAnswerReview : true,
    customPassMessage:
      typeof raw?.customPassMessage === 'string'
        ? raw.customPassMessage.trim().slice(0, 450)
        : '',
    customSupportMessage:
      typeof raw?.customSupportMessage === 'string'
        ? raw.customSupportMessage.trim().slice(0, 450)
        : '',
    updatedAt: typeof raw?.updatedAt === 'string' ? raw.updatedAt : undefined,
    updatedBy: typeof raw?.updatedBy === 'string' ? raw.updatedBy : undefined,
  };
}

export function getCachedExamEvalSettings(): ExamEvalSettings {
  try {
    const raw = localStorage.getItem(EXAM_EVAL_SETTINGS_STORAGE_KEY);
    if (!raw) return getDefaultExamEvalSettings();
    const parsed = JSON.parse(raw) as Partial<ExamEvalSettings>;
    return normalizeExamEvalSettings(parsed);
  } catch {
    return getDefaultExamEvalSettings();
  }
}

export function saveLocalExamEvalSettings(
  settings: Partial<ExamEvalSettings>
): ExamEvalSettings {
  const normalized = normalizeExamEvalSettings({
    ...settings,
    updatedAt: settings.updatedAt || new Date().toISOString(),
  });
  try {
    safeSetLocalStorage(EXAM_EVAL_SETTINGS_STORAGE_KEY, JSON.stringify(normalized));
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent(EXAM_EVAL_SETTINGS_EVENT, { detail: normalized })
      );
    }
  } catch {
    // ignore storage errors
  }
  return normalized;
}

export async function saveExamEvalSettingsToFirestore(
  settings: Partial<ExamEvalSettings>,
  npsn?: string
): Promise<ExamEvalSettings> {
  guardReadOnlyFirestore('Simpan Pengaturan KKM & Predikat KKTP');
  const safeNpsn = String(npsn || DEFAULT_SCHOOL_NPSN).trim() || DEFAULT_SCHOOL_NPSN;
  const normalized = saveLocalExamEvalSettings({
    ...settings,
    updatedAt: new Date().toISOString(),
  });

  const payload = {
    defaultKkm: normalized.defaultKkm,
    baikMin: normalized.baikMin,
    sangatBaikMin: normalized.sangatBaikMin,
    allowAnswerReview: normalized.allowAnswerReview,
    customPassMessage: normalized.customPassMessage || '',
    customSupportMessage: normalized.customSupportMessage || '',
    updatedAt: normalized.updatedAt,
    updatedBy: normalized.updatedBy || 'guru',
  };

  if (isFirestoreQuotaPaused()) {
    enqueueOutboxWrite(['schools', safeNpsn, 'settings', 'exam_result_eval'], 'set', payload, true);
    return normalized;
  }

  try {
    await setDoc(
      doc(db, 'schools', safeNpsn, 'settings', 'exam_result_eval'),
      {
        ...payload,
        serverUpdatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch (err) {
    if (isQuotaExhaustedError(err)) {
      markFirestoreQuotaPaused(err);
      enqueueOutboxWrite(['schools', safeNpsn, 'settings', 'exam_result_eval'], 'set', payload, true);
      return normalized;
    }
    throw err;
  }

  return normalized;
}

export function subscribeToExamEvalSettings(
  npsn: string | undefined,
  onSync: (settings: ExamEvalSettings) => void
): () => void {
  const safeNpsn = String(npsn || DEFAULT_SCHOOL_NPSN).trim() || DEFAULT_SCHOOL_NPSN;

  const handleLocal = (e: Event) => {
    const custom = e as CustomEvent<ExamEvalSettings>;
    if (custom?.detail) {
      onSync(normalizeExamEvalSettings(custom.detail));
    } else {
      onSync(getCachedExamEvalSettings());
    }
  };

  if (typeof window !== 'undefined') {
    window.addEventListener(EXAM_EVAL_SETTINGS_EVENT, handleLocal);
  }

  let unsubFirestore = () => {};
  try {
    unsubFirestore = onSnapshot(
      doc(db, 'schools', safeNpsn, 'settings', 'exam_result_eval'),
      (snap) => {
        if (!snap.exists()) return;
        const data = snap.data() as Partial<ExamEvalSettings> | undefined;
        if (!data) return;
        const normalized = normalizeExamEvalSettings(data);
        try {
          safeSetLocalStorage(EXAM_EVAL_SETTINGS_STORAGE_KEY, JSON.stringify(normalized));
        } catch {
          // ignore
        }
        onSync(normalized);
      },
      (err) => {
        console.warn('Exam evaluation settings listener warning:', err);
      }
    );
  } catch {
    // ignore listener error
  }

  return () => {
    if (typeof window !== 'undefined') {
      window.removeEventListener(EXAM_EVAL_SETTINGS_EVENT, handleLocal);
    }
    unsubFirestore();
  };
}

export function resolveExamKkm(params: {
  explicitKkm?: number | null;
  mapel?: string;
  subjects?: Subject[];
  settings?: ExamEvalSettings;
}): number {
  const { explicitKkm, mapel, subjects, settings } = params;
  if (typeof explicitKkm === 'number' && Number.isFinite(explicitKkm) && explicitKkm > 0 && explicitKkm <= 100) {
    return Math.round(explicitKkm);
  }

  const evalSettings = settings ? normalizeExamEvalSettings(settings) : getCachedExamEvalSettings();
  if (evalSettings.updatedAt && evalSettings.defaultKkm) {
    return evalSettings.defaultKkm;
  }

  if (mapel && Array.isArray(subjects) && subjects.length > 0) {
    const normMapel = mapel.trim().toLowerCase();
    const matched = subjects.find((s) => {
      const sn = (s.name || '').trim().toLowerCase();
      const sc = (s.code || '').trim().toLowerCase();
      if (!sn && !sc) return false;
      return (
        sn === normMapel ||
        sn.includes(normMapel) ||
        normMapel.includes(sn) ||
        ((normMapel.includes('ipas') || normMapel.includes('ilmu pengetahuan')) && sn.includes('ipas')) ||
        ((normMapel.includes('koding') || normMapel.includes('kka')) && (sc.includes('kka') || sn.includes('koding')))
      );
    });
    if (matched && typeof matched.kktp === 'number' && Number.isFinite(matched.kktp) && matched.kktp > 0 && matched.kktp <= 100) {
      return Math.round(matched.kktp);
    }
  }

  return evalSettings.defaultKkm || DEFAULT_EXAM_KKM;
}

export function resolveEffectiveExamEvalThresholds(
  kkmInput: number,
  settings?: ExamEvalSettings
): { kkm: number; baikMin: number; sangatBaikMin: number } {
  const s = settings ? normalizeExamEvalSettings(settings) : getCachedExamEvalSettings();
  const kkm = clampInt(kkmInput, 40, 98, s.defaultKkm);
  const baikMin =
    kkm >= s.baikMin
      ? Math.min(99, kkm + 5)
      : Math.max(kkm + 1, s.baikMin);
  const sangatBaikMin =
    baikMin >= s.sangatBaikMin
      ? Math.min(100, baikMin + 5)
      : Math.max(baikMin + 1, s.sangatBaikMin);
  return { kkm, baikMin, sangatBaikMin };
}

export function evaluateKktpPredicate(
  score: number,
  kkmInput: number,
  settings?: ExamEvalSettings
): KktpPredicateLabel {
  const safeScore = Number.isFinite(score) ? score : 0;
  const { kkm, baikMin, sangatBaikMin } = resolveEffectiveExamEvalThresholds(kkmInput, settings);
  if (safeScore < kkm) return 'Perlu Bimbingan';
  if (safeScore >= sangatBaikMin) return 'Sangat Baik';
  if (safeScore >= baikMin) return 'Baik';
  return 'Cukup';
}

export function buildExamCharacterFeedback(params: {
  studentName?: string;
  score: number;
  kkm: number;
  mapel?: string;
  settings?: ExamEvalSettings;
}): ExamPostSubmitEvaluation {
  const s = params.settings ? normalizeExamEvalSettings(params.settings) : getCachedExamEvalSettings();
  const thresholds = resolveEffectiveExamEvalThresholds(params.kkm, s);
  const safeScore = Number.isFinite(params.score) ? Math.round(params.score) : 0;
  const isPassed = safeScore >= thresholds.kkm;
  const predikatKktp = evaluateKktpPredicate(safeScore, thresholds.kkm, s);
  const firstName = (params.studentName || 'Ananda').trim().split(/\s+/)[0] || 'Ananda';
  const subjectLabel = params.mapel ? ` pada mata pelajaran ${params.mapel}` : '';

  if (isPassed) {
    const characterTitle =
      predikatKktp === 'Sangat Baik'
        ? 'Prestasi Gemilang dengan Karakter Jujur & Tekun'
        : predikatKktp === 'Baik'
        ? 'Target Terlampaui — Pertahankan Ketekunanmu!'
        : 'Berhasil Melampaui Target KKM/KKTP';

    const defaultPassMsg =
      predikatKktp === 'Sangat Baik'
        ? `Selamat ${firstName}! Kamu telah berhasil melewati target KKM/KKTP (${thresholds.kkm})${subjectLabel} dengan nilai ${safeScore} dan predikat Sangat Baik. Capaian ini mencerminkan kejujuran, ketelitian saat membaca soal, ketekunan dalam berlatih, tanggung jawab menyelesaikan tugas tepat waktu, serta rasa ingin tahu yang tinggi.`
        : predikatKktp === 'Baik'
        ? `Hebat ${firstName}! Kamu telah berhasil melewati target KKM/KKTP (${thresholds.kkm})${subjectLabel} dengan nilai ${safeScore}. Terus jaga sikap jujur, teliti, tekun berlatih, dan bertanggung jawab agar rasa ingin tahumu terus membawa prestasi yang lebih tinggi lagi.`
        : `Selamat ${firstName}! Kamu berhasil melewati batas target KKM/KKTP (${thresholds.kkm})${subjectLabel} dengan nilai ${safeScore}. Keberhasilanmu menyelesaikan ujian dengan jujur dan penuh tanggung jawab adalah modal berharga; terus asah ketelitian dan ketekunan agar hasil berikutnya semakin gemilang.`;

    return {
      kkm: thresholds.kkm,
      isPassed: true,
      predikatKktp,
      statusLabel: `Berhasil Melewati Target KKM/KKTP (${thresholds.kkm})`,
      headline: `Selamat! Kamu Berhasil Melewati Target KKM/KKTP (${thresholds.kkm})`,
      characterTitle,
      characterMessage: s.customPassMessage ? s.customPassMessage : defaultPassMsg,
      characterValues: [
        'Kejujuran',
        'Ketekunan',
        'Ketelitian',
        'Tanggung Jawab',
        'Rasa Ingin Tahu',
      ],
      thresholds,
    };
  }

  const defaultSupportMsg = `Terima kasih ${firstName} sudah mengerjakan soal${subjectLabel} dengan jujur dan berani menyelesaikan sampai akhir. Nilai ${safeScore} saat ini masih di bawah target KKM/KKTP (${thresholds.kkm}), dan itu bukan akhir dari perjalanan belajarmu. Terus tanamkan sikap pantang menyerah, kesabaran dalam memahami materi, serta semangat untuk bertanya dan berlatih kembali bersama Bapak/Ibu Guru.`;

  return {
    kkm: thresholds.kkm,
    isPassed: false,
    predikatKktp,
    statusLabel: `Belum Mencapai Target KKM/KKTP (${thresholds.kkm})`,
    headline: `Tetap Semangat! Mari Perkuat Pemahaman Menuju Target ${thresholds.kkm}`,
    characterTitle: 'Sikap Pantang Menyerah, Sabar & Semangat Belajar Kembali',
    characterMessage: s.customSupportMessage ? s.customSupportMessage : defaultSupportMsg,
    characterValues: [
      'Pantang Menyerah',
      'Kejujuran',
      'Kesabaran',
      'Semangat Belajar Kembali',
    ],
    thresholds,
  };
}

export function formatStudentAnswerForReview(
  ans: unknown,
  q: Partial<CBTQuestion>
): string {
  if (!isQuestionAnswerFilled(ans)) return 'Tidak dijawab';

  if (q.tipe === 'benar_salah') {
    const items = resolveBenarSalahItems({
      benarSalahItems: q.benarSalahItems,
      opsi: q.opsi,
      kunciJawaban: q.kunciJawaban,
    });
    if (items.length > 0 && ans && typeof ans === 'object' && !Array.isArray(ans)) {
      const record = ans as Record<string, unknown>;
      return items
        .map((it, idx) => {
          const val = record[it.id] ?? record[String(idx)] ?? record[String(idx + 1)] ?? '-';
          return `Pernyataan ${idx + 1}: ${String(val)}`;
        })
        .join(' · ');
    }
  }

  if (q.tipe === 'menjodohkan' && ans && typeof ans === 'object' && !Array.isArray(ans)) {
    const entries = Object.entries(ans as Record<string, unknown>);
    if (entries.length === 0) return 'Tidak dijawab';
    return entries.map(([k, v]) => `${k} → ${String(v)}`).join(' · ');
  }

  if (Array.isArray(ans)) {
    const formatted = ans
      .map((item) => {
        if (item && typeof item === 'object') {
          const obj = item as { key?: unknown; text?: unknown };
          return String(obj.text || obj.key || '');
        }
        return String(item || '');
      })
      .filter(Boolean)
      .join(', ');
    return formatted || 'Tidak dijawab';
  }

  if (ans && typeof ans === 'object') {
    const obj = ans as { key?: unknown; text?: unknown };
    if (obj.key && obj.text) {
      const textStr = stripQuestionTags(String(obj.text));
      const keyStr = String(obj.key);
      return textStr.startsWith(keyStr) ? textStr : `${keyStr}. ${textStr}`;
    }
    return stripQuestionTags(String(obj.text || obj.key || JSON.stringify(ans)));
  }

  return stripQuestionTags(String(ans));
}

export function buildExamAnswerReviewItems(
  questions: Array<Partial<CBTQuestion> & { id: string; tipe: string; pertanyaan: string; kunciJawaban: string | string[]; bobot?: number }>,
  studentAnswers: Record<string, any> | undefined
): {
  items: ExamAnswerReviewItem[];
  correctCount: number;
  wrongCount: number;
  unansweredCount: number;
  totalQuestions: number;
} {
  const ansMap = studentAnswers && typeof studentAnswers === 'object' ? studentAnswers : {};
  let correctCount = 0;
  let wrongCount = 0;
  let unansweredCount = 0;

  const items: ExamAnswerReviewItem[] = questions.map((q, idx) => {
    const rawAns = ansMap[q.id];
    const isAnswered = isQuestionAnswerFilled(rawAns);
    const weight = Number(q.bobot) > 0 ? Number(q.bobot) : 10;
    const evalRes = evaluateQuestionScore(
      q.tipe,
      rawAns,
      q.kunciJawaban,
      weight,
      q.opsi,
      q
    );

    if (evalRes.isCorrect) {
      correctCount++;
    } else {
      wrongCount++;
      if (!isAnswered) unansweredCount++;
    }

    const cleanQuestion = stripQuestionTags(q.pertanyaan || '')
      .replace(/\s+/g, ' ')
      .trim();

    return {
      number: idx + 1,
      questionId: q.id,
      mapel: (q as { mapel?: string }).mapel,
      tipe: q.tipe,
      questionText: cleanQuestion.length > 200 ? `${cleanQuestion.slice(0, 197)}...` : cleanQuestion,
      studentAnswerText: formatStudentAnswerForReview(rawAns, q),
      isAnswered,
      isCorrect: evalRes.isCorrect,
      earnedScore: evalRes.earnedScore,
      maxScore: weight,
      pembahasan: q.pembahasan ? stripQuestionTags(q.pembahasan).slice(0, 240) : undefined,
    };
  });

  return {
    items,
    correctCount,
    wrongCount,
    unansweredCount,
    totalQuestions: items.length,
  };
}
