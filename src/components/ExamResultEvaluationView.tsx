import React, { useState } from 'react';
import {
  ArrowLeft,
  Award,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Eye,
  HeartHandshake,
  Lock,
  Sparkles,
  Target,
  XCircle,
} from 'lucide-react';
import {
  ExamAnswerReviewItem,
  ExamEvalSettings,
  buildExamCharacterFeedback,
} from '../utils/examResultEvaluation';

export interface ExamResultSubjectBreakdownItem {
  key: string;
  label: string;
  score: number;
}

export interface ExamResultEvaluationViewProps {
  studentName: string;
  studentClass?: string;
  examTitle: string;
  paketLabel?: string;
  mapelLabel?: string;
  score: number;
  kkm: number;
  evalSettings?: ExamEvalSettings;
  correctCount?: number;
  wrongCount?: number;
  totalQuestions?: number;
  durasiLabel?: string;
  benarHots?: number;
  totalHots?: number;
  lockedPracticeOnly?: boolean;
  lockedScore?: number;
  subjectBreakdown?: ExamResultSubjectBreakdownItem[];
  reviewItems?: ExamAnswerReviewItem[];
  allowAnswerReview?: boolean;
  statusBannerSlot?: React.ReactNode;
  primaryBackLabel?: string;
  onBackToList: () => void;
  onOpenSarah?: () => void;
  onOpenReport?: () => void;
  reportButtonLabel?: string;
}

function getPredicateStyle(predikat: string): {
  cardTone: string;
  badgeTone: string;
  accentText: string;
} {
  switch (predikat) {
    case 'Sangat Baik':
      return {
        cardTone: 'bg-emerald-50/70 border-emerald-200',
        badgeTone: 'bg-emerald-700 text-white',
        accentText: 'text-emerald-800',
      };
    case 'Baik':
      return {
        cardTone: 'bg-sky-50/70 border-sky-200',
        badgeTone: 'bg-sky-700 text-white',
        accentText: 'text-sky-800',
      };
    case 'Cukup':
      return {
        cardTone: 'bg-amber-50/70 border-amber-200',
        badgeTone: 'bg-amber-600 text-white',
        accentText: 'text-amber-900',
      };
    default:
      return {
        cardTone: 'bg-rose-50/70 border-rose-200',
        badgeTone: 'bg-rose-700 text-white',
        accentText: 'text-rose-900',
      };
  }
}

export const ExamResultEvaluationView: React.FC<ExamResultEvaluationViewProps> = ({
  studentName,
  studentClass,
  examTitle,
  paketLabel,
  mapelLabel,
  score,
  kkm,
  evalSettings,
  correctCount,
  wrongCount,
  totalQuestions,
  durasiLabel,
  benarHots,
  totalHots,
  lockedPracticeOnly,
  lockedScore,
  subjectBreakdown,
  reviewItems,
  allowAnswerReview = true,
  statusBannerSlot,
  primaryBackLabel = 'Kembali ke Beranda / Daftar Soal',
  onBackToList,
  onOpenSarah,
  onOpenReport,
  reportButtonLabel = 'Lihat Hasil di e-Rapor',
}) => {
  const [showReviewPanel, setShowReviewPanel] = useState(false);

  const safeScore = Number.isFinite(score) ? Math.round(score) : 0;
  const evaluation = buildExamCharacterFeedback({
    studentName,
    score: safeScore,
    kkm,
    mapel: mapelLabel,
    settings: evalSettings,
  });

  const predStyle = getPredicateStyle(evaluation.predikatKktp);
  const canReviewAnswers =
    allowAnswerReview && Array.isArray(reviewItems) && reviewItems.length > 0;

  const hasQuestionStats =
    typeof totalQuestions === 'number' &&
    totalQuestions > 0 &&
    typeof correctCount === 'number' &&
    typeof wrongCount === 'number';

  const metadataItems = [
    studentName,
    studentClass,
    paketLabel,
    mapelLabel,
    durasiLabel ? `Waktu ${durasiLabel}` : undefined,
  ].filter((v): v is string => Boolean(v && v.trim()));

  return (
    <div className="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden text-left">
      {/* Header & Student Identity */}
      <div className="px-6 py-6 sm:px-8 sm:py-7 border-b border-slate-200 bg-slate-50/60">
        <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
          <div className="space-y-2">
            <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-slate-600">
              {evaluation.isPassed ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
              ) : (
                <BookOpen className="w-4 h-4 text-rose-700 shrink-0" />
              )}
              <span>
                {lockedPracticeOnly
                  ? 'Hasil Latihan Mandiri (Nilai Resmi Terkunci)'
                  : 'Hasil Pengerjaan Soal'}
              </span>
            </div>

            <h2 className="font-display font-black text-xl sm:text-2xl text-slate-900 leading-snug">
              {examTitle}
            </h2>

            <p className="text-xs sm:text-sm font-medium text-slate-600 leading-relaxed">
              {metadataItems.join(' · ')}
            </p>
          </div>

          <div
            className={`shrink-0 px-4 py-2.5 rounded-2xl border flex items-center gap-2.5 ${predStyle.cardTone}`}
          >
            <Award className={`w-5 h-5 shrink-0 ${predStyle.accentText}`} />
            <div>
              <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Predikat KKTP
              </span>
              <span className={`font-display font-black text-sm ${predStyle.accentText}`}>
                {evaluation.predikatKktp}
              </span>
            </div>
          </div>
        </div>
      </div>

      <div className="p-6 sm:p-8 space-y-6">
        {/* Locked Official Score Notice for Repeat TKA Practice */}
        {lockedPracticeOnly && (
          <div className="p-4 rounded-2xl bg-amber-50 border border-amber-300 text-amber-950 text-xs flex items-start gap-3">
            <Lock className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <div className="space-y-1 leading-relaxed">
              <p className="font-display font-black text-amber-900">
                Mode Latihan — Nilai Resmi Pertama Tetap Terkunci ({lockedScore ?? safeScore})
              </p>
              <p className="text-amber-900/90">
                Skor percobaan latihan kali ini adalah{' '}
                <strong className="tabular-nums">{safeScore}</strong>. Nilai resmi TKA dari pengerjaan pertama Anda sudah tercatat di sistem Guru dan tidak berubah.
              </p>
            </div>
          </div>
        )}

        {/* Primary Focal Score + KKM / KKTP Comparison */}
        <div className={`p-5 sm:p-6 rounded-2xl border ${predStyle.cardTone}`}>
          <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-center">
            <div className="md:col-span-5 flex items-baseline gap-3">
              <div>
                <span className="block text-[11px] font-extrabold uppercase tracking-wider text-slate-600 mb-1">
                  {lockedPracticeOnly ? 'Skor Latihan' : 'Nilai Akhir'}
                </span>
                <div className="flex items-baseline gap-1.5">
                  <span className="font-display font-black text-5xl sm:text-6xl tracking-tight text-slate-900 tabular-nums">
                    {safeScore}
                  </span>
                  <span className="text-base font-bold text-slate-500 tabular-nums">/ 100</span>
                </div>
              </div>
            </div>

            <div className="md:col-span-7 space-y-2.5 md:border-l md:border-slate-300/70 md:pl-6">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-xl text-xs font-display font-black ${predStyle.badgeTone}`}
                >
                  {evaluation.isPassed ? (
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  ) : (
                    <Target className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span>{evaluation.statusLabel}</span>
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 pt-1 text-xs">
                <div>
                  <span className="block text-[11px] font-semibold text-slate-500">
                    Batas KKM / KKTP
                  </span>
                  <span className="font-display font-black text-slate-900 text-sm tabular-nums">
                    {evaluation.kkm}
                  </span>
                </div>
                <div>
                  <span className="block text-[11px] font-semibold text-slate-500">
                    Selisih Target
                  </span>
                  <span
                    className={`font-display font-black text-sm tabular-nums ${
                      safeScore >= evaluation.kkm ? 'text-emerald-800' : 'text-rose-800'
                    }`}
                  >
                    {safeScore >= evaluation.kkm
                      ? `+${safeScore - evaluation.kkm} Poin`
                      : `${safeScore - evaluation.kkm} Poin`}
                  </span>
                </div>
                <div>
                  <span className="block text-[11px] font-semibold text-slate-500">
                    Rentang Predikat
                  </span>
                  <span className="font-bold text-slate-700 text-[11px] tabular-nums">
                    SB ≥{evaluation.thresholds.sangatBaikMin} · B ≥{evaluation.thresholds.baikMin} · C ≥{evaluation.thresholds.kkm}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Summary Metrics: Benar / Salah / Total Soal (+ HOTS / Durasi) */}
        {(hasQuestionStats || (typeof totalHots === 'number' && totalHots > 0) || durasiLabel) && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {hasQuestionStats && (
              <>
                <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200">
                  <span className="block text-[11px] font-bold text-slate-500">Jawaban Benar</span>
                  <span className="font-display font-black text-2xl text-emerald-700 tabular-nums mt-0.5 block">
                    {correctCount}
                  </span>
                </div>
                <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200">
                  <span className="block text-[11px] font-bold text-slate-500">Jawaban Salah</span>
                  <span className="font-display font-black text-2xl text-rose-700 tabular-nums mt-0.5 block">
                    {wrongCount}
                  </span>
                </div>
                <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200">
                  <span className="block text-[11px] font-bold text-slate-500">Total Soal</span>
                  <span className="font-display font-black text-2xl text-slate-900 tabular-nums mt-0.5 block">
                    {totalQuestions}
                  </span>
                </div>
              </>
            )}

            {typeof totalHots === 'number' && totalHots > 0 ? (
              <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200">
                <span className="block text-[11px] font-bold text-slate-500">Benar Soal HOTS</span>
                <span className="font-display font-black text-2xl text-indigo-800 tabular-nums mt-0.5 block">
                  {benarHots ?? 0}/{totalHots}
                </span>
              </div>
            ) : durasiLabel ? (
              <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200">
                <span className="block text-[11px] font-bold text-slate-500 flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5 text-slate-500" />
                  Durasi Pengerjaan
                </span>
                <span className="font-display font-black text-lg text-slate-900 tabular-nums mt-1 block">
                  {durasiLabel}
                </span>
              </div>
            ) : null}
          </div>
        )}

        {/* TKA Subject Breakdown (if multi-mapel TKA package) */}
        {Array.isArray(subjectBreakdown) && subjectBreakdown.length > 0 && (
          <div className="space-y-2">
            <h3 className="text-xs font-display font-black uppercase tracking-wider text-slate-600">
              Rincian Skor per Mata Pelajaran
            </h3>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
              {subjectBreakdown.map((item) => (
                <div
                  key={item.key}
                  className="p-3 rounded-2xl bg-slate-50 border border-slate-200 flex flex-col justify-between"
                >
                  <span className="text-[11px] font-bold text-slate-600 leading-tight">
                    {item.label}
                  </span>
                  <span className="font-display font-black text-xl text-slate-900 tabular-nums mt-1">
                    {item.score}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Pesan Apresiasi & Pendidikan Karakter */}
        <div
          className={`p-5 sm:p-6 rounded-2xl border ${
            evaluation.isPassed
              ? 'bg-emerald-50/50 border-emerald-200'
              : 'bg-amber-50/60 border-amber-200'
          } space-y-3`}
        >
          <div className="flex items-start gap-3">
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                evaluation.isPassed
                  ? 'bg-emerald-700 text-white'
                  : 'bg-amber-600 text-white'
              }`}
            >
              <HeartHandshake className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <p className="text-[11px] font-extrabold uppercase tracking-wider text-slate-600">
                Pesan Apresiasi &amp; Pendidikan Karakter
              </p>
              <h3 className="font-display font-black text-base text-slate-900">
                {evaluation.characterTitle}
              </h3>
            </div>
          </div>

          <p className="text-xs sm:text-sm text-slate-700 leading-relaxed">
            {evaluation.characterMessage}
          </p>

          <p className="text-[11px] font-bold text-slate-600 pt-0.5">
            Nilai Karakter yang Dikuatkan: {evaluation.characterValues.join(' · ')}
          </p>
        </div>

        {/* Optional Cloud / Sync Status Slot from Parent */}
        {statusBannerSlot}

        {/* Action Buttons */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200">
          <div className="flex flex-wrap items-center gap-2.5">
            {canReviewAnswers && (
              <button
                type="button"
                onClick={() => setShowReviewPanel((prev) => !prev)}
                className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-900 font-display font-black text-xs inline-flex items-center gap-2 cursor-pointer transition"
              >
                <Eye className="w-4 h-4 text-slate-700" />
                <span>Tinjau Ringkasan Jawaban</span>
                {showReviewPanel ? (
                  <ChevronUp className="w-4 h-4 text-slate-600" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-slate-600" />
                )}
              </button>
            )}

            {onOpenSarah && (
              <button
                type="button"
                onClick={onOpenSarah}
                className="px-4 py-2.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-900 border border-indigo-200 font-display font-black text-xs inline-flex items-center gap-2 cursor-pointer transition"
              >
                <Sparkles className="w-4 h-4 text-indigo-700" />
                <span>Tanya SARAH Soal yang Masih Salah</span>
              </button>
            )}

            {onOpenReport && (
              <button
                type="button"
                onClick={onOpenReport}
                className="px-4 py-2.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-900 border border-emerald-200 font-display font-black text-xs inline-flex items-center gap-2 cursor-pointer transition"
              >
                <BookOpen className="w-4 h-4 text-emerald-700" />
                <span>{reportButtonLabel}</span>
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={onBackToList}
            className="px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-display font-black text-xs inline-flex items-center gap-2 cursor-pointer transition shadow-xs"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>{primaryBackLabel}</span>
          </button>
        </div>

        {/* Collapsible Answer Summary Review */}
        {canReviewAnswers && showReviewPanel && reviewItems && (
          <div className="pt-2 space-y-3 border-t border-slate-200">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="font-display font-black text-sm text-slate-900">
                Ringkasan Jawaban per Nomor ({reviewItems.length} Soal)
              </h4>
              <span className="text-[11px] font-semibold text-slate-500 tabular-nums">
                {correctCount ?? reviewItems.filter((i) => i.isCorrect).length} Benar ·{' '}
                {wrongCount ?? reviewItems.filter((i) => !i.isCorrect).length} Perlu Diperbaiki
              </span>
            </div>

            <div className="divide-y divide-slate-200 rounded-2xl border border-slate-200 overflow-hidden bg-white max-h-[420px] overflow-y-auto">
              {reviewItems.map((item) => (
                <div
                  key={`${item.questionId}_${item.number}`}
                  className="p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3"
                >
                  <div className="space-y-1 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold text-slate-500">
                      <span className="font-display font-black text-slate-900 tabular-nums">
                        Soal {item.number}
                      </span>
                      {item.mapel && <span>· {item.mapel}</span>}
                      <span className="uppercase">· {item.tipe.replace('_', ' ')}</span>
                    </div>
                    <p className="text-xs text-slate-800 leading-relaxed">
                      {item.questionText || '(Soal bergambar / tanpa teks)'}
                    </p>
                    <p className="text-xs text-slate-600">
                      <span className="font-bold text-slate-700">Jawabanmu: </span>
                      <span className={item.isAnswered ? 'font-semibold text-slate-900' : 'italic text-slate-400'}>
                        {item.studentAnswerText}
                      </span>
                    </p>
                  </div>

                  <div className="shrink-0 flex items-center gap-1.5 text-xs font-display font-black">
                    {item.isCorrect ? (
                      <span className="inline-flex items-center gap-1 text-emerald-700">
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                        <span>Benar</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-rose-700">
                        <XCircle className="w-4 h-4 shrink-0" />
                        <span>{item.isAnswered ? 'Kurang Tepat' : 'Tidak Dijawab'}</span>
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
