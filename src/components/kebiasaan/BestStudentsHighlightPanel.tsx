import React, { useState } from 'react';
import {
  AlertCircle,
  Award,
  CheckCircle2,
  Clock,
  Crown,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  TrendingDown,
  TrendingUp,
  UserCheck,
} from 'lucide-react';
import {
  AttendanceRankedStudent,
  HabitCategoryKey,
  SevenHabitsRankedStudent,
} from '../../utils/studentBestRanking';

export interface AttendanceThresholdsConfig {
  minAttendanceRate: number; // default 98
  maxLate: number; // default 1
  evaluateByTime: boolean; // default false (mode percobaan: waktu masuk tidak dinilai)
  customEffectiveDays: string; // '' = otomatis kaldik
}

export const DEFAULT_ATTENDANCE_THRESHOLDS: AttendanceThresholdsConfig = {
  minAttendanceRate: 98,
  maxLate: 1,
  evaluateByTime: false,
  customEffectiveDays: '',
};

export interface SevenHabitsThresholdsConfig {
  minHabitAvg: number; // default 85
  minVeryGoodHabits: number; // default 5
  minLowestHabitScore: number; // default 60
  customEffectiveDays: string; // '' = otomatis kaldik
}

export const DEFAULT_SEVEN_HABITS_THRESHOLDS: SevenHabitsThresholdsConfig = {
  minHabitAvg: 85,
  minVeryGoodHabits: 5,
  minLowestHabitScore: 60,
  customEffectiveDays: '',
};

interface BestAttendanceProps {
  attendanceRanked: AttendanceRankedStudent[];
  effectiveDays: number;
  thresholds: AttendanceThresholdsConfig;
  onChangeThresholds: (next: AttendanceThresholdsConfig) => void;
  scopeLabel?: string;
  headerControls?: React.ReactNode;
}

export const BestAttendanceHighlightPanel: React.FC<BestAttendanceProps> = ({
  attendanceRanked,
  effectiveDays,
  thresholds,
  onChangeThresholds,
  scopeLabel,
  headerControls,
}) => {
  const [showThresholdControls, setShowThresholdControls] = useState(false);

  const qualifiedAttendance = attendanceRanked.filter((s) => s.isBestAttendance);
  const attendanceWithRecords = attendanceRanked.filter(
    (s) => s.hadir + s.sakit + s.izin + s.alpa > 0
  );
  const displayedAttendance =
    qualifiedAttendance.length > 0
      ? qualifiedAttendance.slice(0, 5)
      : attendanceWithRecords.slice(0, 5);
  const hasStrictAttendanceWinners = qualifiedAttendance.length > 0;

  return (
    <div className="space-y-3 print-avoid-break">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="font-display font-black text-sm sm:text-base text-slate-900 flex items-center gap-2">
            <UserCheck className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>Rekapitulasi Siswa Absensi Terbaik</span>
          </h3>
          {scopeLabel && (
            <span className="px-2.5 py-0.5 rounded-lg bg-emerald-50 border border-emerald-200 text-[10px] font-bold text-emerald-800">
              {scopeLabel} • {effectiveDays} Hari Efektif
            </span>
          )}
        </div>

        <div className="no-print flex flex-wrap items-center gap-2">
          {headerControls}
          <button
            type="button"
            onClick={() => setShowThresholdControls((prev) => !prev)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 border border-slate-200 text-slate-700 text-xs font-display font-bold transition cursor-pointer"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-emerald-600" />
            <span>{showThresholdControls ? 'Tutup Ambang Batas' : 'Atur Ambang Batas'}</span>
          </button>
        </div>
      </div>

      {showThresholdControls && (
        <div className="no-print p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2">
            <span className="font-display font-black text-slate-800">
              Pengaturan Ambang Batas Siswa Absensi Terbaik (Real-Time)
            </span>
            <button
              type="button"
              onClick={() => onChangeThresholds(DEFAULT_ATTENDANCE_THRESHOLDS)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-[11px] font-bold text-slate-700 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset Bawaan</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <label className="space-y-1">
              <span className="block text-[10px] font-bold text-slate-600">
                Min. Kehadiran (%)
              </span>
              <input
                type="number"
                min={50}
                max={100}
                value={thresholds.minAttendanceRate}
                onChange={(e) =>
                  onChangeThresholds({
                    ...thresholds,
                    minAttendanceRate: Math.max(0, Math.min(100, Number(e.target.value) || 0)),
                  })
                }
                className="w-full px-2.5 py-1.5 rounded-xl border border-slate-300 bg-white font-mono font-bold text-slate-900 text-xs"
              />
            </label>

            <label className="space-y-1">
              <span className="block text-[10px] font-bold text-slate-600">
                Maks. Terlambat (x)
              </span>
              <input
                type="number"
                min={0}
                max={30}
                value={thresholds.maxLate}
                onChange={(e) =>
                  onChangeThresholds({
                    ...thresholds,
                    maxLate: Math.max(0, Number(e.target.value) || 0),
                  })
                }
                className="w-full px-2.5 py-1.5 rounded-xl border border-slate-300 bg-white font-mono font-bold text-slate-900 text-xs"
              />
            </label>

            <label className="space-y-1">
              <span className="block text-[10px] font-bold text-slate-600">
                Hari Efektif (Opsional)
              </span>
              <input
                type="number"
                min={1}
                max={250}
                placeholder={`Auto (${effectiveDays})`}
                value={thresholds.customEffectiveDays}
                onChange={(e) =>
                  onChangeThresholds({
                    ...thresholds,
                    customEffectiveDays: e.target.value,
                  })
                }
                className="w-full px-2.5 py-1.5 rounded-xl border border-slate-300 bg-white font-mono font-bold text-slate-900 text-xs"
              />
            </label>
          </div>

          <p className="text-[10px] text-slate-500">
            Syarat Alpa tetap <strong>0</strong> untuk predikat Absensi Terbaik. Semua peringkat &amp; status langsung dihitung ulang otomatis.
          </p>
        </div>
      )}

      <div className="rounded-3xl border-2 border-emerald-200 bg-emerald-50/60 p-4 sm:p-5 flex flex-col gap-3 print-break-inside-avoid">
        <div className="flex flex-wrap items-start justify-between gap-2 border-b border-emerald-200/80 pb-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-2xl bg-emerald-600 text-white flex items-center justify-center shrink-0 shadow-xs">
              <UserCheck className="w-5 h-5" />
            </div>
            <div>
              <h4 className="font-display font-black text-sm text-emerald-950 leading-tight">
                Siswa Absensi Terbaik
              </h4>
              <p className="text-[11px] text-emerald-800">
                Syarat: Hadir ≥ {thresholds.minAttendanceRate}% • Terlambat ≤ {thresholds.maxLate}x • Alpa 0
              </p>
            </div>
          </div>

          <span
            className={`px-2.5 py-1 rounded-xl text-[10px] font-black border shrink-0 ${
              hasStrictAttendanceWinners
                ? 'bg-emerald-600 text-white border-emerald-700'
                : 'bg-amber-100 text-amber-900 border-amber-300'
            }`}
          >
            {hasStrictAttendanceWinners
              ? `${qualifiedAttendance.length} Memenuhi Kriteria`
              : 'Top Peringkat (Belum Memenuhi Ketat)'}
          </span>
        </div>

        {displayedAttendance.length > 0 ? (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
            {displayedAttendance.map((s, idx) => (
              <div
                key={s.id}
                className="p-3 rounded-2xl bg-white border border-emerald-200/90 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2.5 shadow-2xs"
              >
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  <span
                    className={`w-6 h-6 rounded-lg font-mono font-black text-xs flex items-center justify-center shrink-0 ${
                      idx === 0
                        ? 'bg-amber-400 text-slate-950'
                        : 'bg-emerald-100 text-emerald-800'
                    }`}
                  >
                    #{idx + 1}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-display font-black text-xs text-slate-900 truncate">
                        {s.nama}
                      </span>
                      <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 font-bold text-[10px]">
                        {s.kelas}
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px]">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-bold border ${
                          s.isBestAttendance
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                            : 'bg-amber-50 text-amber-800 border-amber-200'
                        }`}
                      >
                        {s.isBestAttendance ? (
                          <CheckCircle2 className="w-3 h-3 text-emerald-600 shrink-0" />
                        ) : (
                          <AlertCircle className="w-3 h-3 text-amber-600 shrink-0" />
                        )}
                        <span>{s.statusLabel}</span>
                      </span>
                      {typeof s.avgEarlyMinutes === 'number' && (
                        <span className="inline-flex items-center gap-0.5 text-slate-500 font-mono">
                          <Clock className="w-3 h-3" />
                          {s.avgEarlyMinutes >= 0
                            ? `±${s.avgEarlyMinutes}m lebih awal`
                            : `±${Math.abs(s.avgEarlyMinutes)}m lewat`}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0 text-[11px] font-mono">
                  <div className="px-2 py-1 rounded-lg bg-emerald-600 text-white font-black text-center">
                    {s.attendanceRate}%
                  </div>
                  <div className="px-2 py-1 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 font-bold text-center">
                    Telat: {s.terlambat}x
                  </div>
                  <div className="px-2 py-1 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 font-bold text-center">
                    Alpa: {s.alpa}
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="p-5 rounded-2xl bg-white/80 border border-dashed border-emerald-300 text-center text-xs text-emerald-800">
            Belum ada catatan absensi siswa pada kelas dan periode yang dipilih.
          </div>
        )}
      </div>
    </div>
  );
};

export const HabitCategoryBadge: React.FC<{
  category: HabitCategoryKey;
  label?: string;
}> = ({ category, label }) => {
  if (category === 'sangat_baik') {
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-emerald-100 text-emerald-800 border border-emerald-300 text-[10px] font-black">
        <CheckCircle2 className="w-3 h-3 text-emerald-600 shrink-0" />
        <span>{label || 'Sangat Baik'}</span>
      </span>
    );
  }
  if (category === 'baik') {
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-sky-100 text-sky-800 border border-sky-300 text-[10px] font-black">
        <TrendingUp className="w-3 h-3 text-sky-600 shrink-0" />
        <span>{label || 'Baik'}</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-rose-100 text-rose-800 border border-rose-300 text-[10px] font-black">
      <AlertCircle className="w-3 h-3 text-rose-600 shrink-0" />
      <span>{label || 'Perlu Peningkatan'}</span>
    </span>
  );
};

interface BestSevenHabitsProps {
  habitsRanked: SevenHabitsRankedStudent[];
  effectiveDays: number;
  thresholds: SevenHabitsThresholdsConfig;
  onChangeThresholds: (next: SevenHabitsThresholdsConfig) => void;
  scopeLabel?: string;
  activeCategoryFilter?: 'semua' | HabitCategoryKey;
  onChangeCategoryFilter?: (next: 'semua' | HabitCategoryKey) => void;
  extraControls?: React.ReactNode;
}

export const BestSevenHabitsHighlightPanel: React.FC<BestSevenHabitsProps> = ({
  habitsRanked,
  effectiveDays,
  thresholds,
  onChangeThresholds,
  scopeLabel,
  activeCategoryFilter = 'semua',
  onChangeCategoryFilter,
  extraControls,
}) => {
  const [showThresholdControls, setShowThresholdControls] = useState(false);

  const sangatBaikStudents = habitsRanked.filter((s) => s.habitCategory === 'sangat_baik');
  const baikStudents = habitsRanked.filter((s) => s.habitCategory === 'baik');
  const perluPeningkatanStudents = habitsRanked.filter((s) => s.habitCategory === 'perlu_peningkatan');

  const qualifiedHabits = habitsRanked.filter((s) => s.isBestSevenHabits);
  const habitsWithReports = habitsRanked.filter((s) => (s.totalReports || 0) > 0);
  const displayedHighest =
    qualifiedHabits.length > 0
      ? qualifiedHabits.slice(0, 5)
      : habitsWithReports.slice(0, 5);
  const hasStrictHabitsWinners = qualifiedHabits.length > 0;

  // Siswa dengan persentase terendah (prioritaskan yang punya catatan atau seluruh siswa kelas yang terendah)
  const lowestOrdered = (habitsWithReports.length > 0 ? habitsWithReports : habitsRanked)
    .slice()
    .sort((a, b) => {
      if (a.averageScore !== b.averageScore) return a.averageScore - b.averageScore;
      if (a.veryGoodCount !== b.veryGoodCount) return a.veryGoodCount - b.veryGoodCount;
      return (a.nama || '').localeCompare(b.nama || '', 'id');
    })
    .slice(0, 5);

  return (
    <div className="space-y-4 print-avoid-break">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="font-display font-black text-sm sm:text-base text-slate-900 flex items-center gap-2">
            <Crown className="w-4 h-4 text-amber-500 shrink-0" />
            <span>Pemeringkatan Otomatis 7 Kebiasaan Siswa</span>
          </h3>
          {scopeLabel && (
            <span className="px-2.5 py-0.5 rounded-lg bg-indigo-50 border border-indigo-200 text-[10px] font-bold text-indigo-800">
              {scopeLabel} • Basis {effectiveDays} Hari
            </span>
          )}
        </div>

        <div className="no-print flex flex-wrap items-center gap-2">
          {extraControls}
          <button
            type="button"
            onClick={() => setShowThresholdControls((prev) => !prev)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 border border-slate-200 text-slate-700 text-xs font-display font-bold transition cursor-pointer"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-indigo-600" />
            <span>{showThresholdControls ? 'Tutup Ambang Batas' : 'Atur Ambang Batas'}</span>
          </button>
        </div>
      </div>

      {showThresholdControls && (
        <div className="no-print p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2">
            <span className="font-display font-black text-slate-800">
              Pengaturan Ambang Batas Predikat 7 Kebiasaan Terbaik (Real-Time)
            </span>
            <button
              type="button"
              onClick={() => onChangeThresholds(DEFAULT_SEVEN_HABITS_THRESHOLDS)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-[11px] font-bold text-slate-700 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset Bawaan</span>
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <label className="space-y-1">
              <span className="block text-[10px] font-bold text-slate-600">
                Min. Rerata 7 Kebiasaan (%)
              </span>
              <input
                type="number"
                min={0}
                max={100}
                value={thresholds.minHabitAvg}
                onChange={(e) =>
                  onChangeThresholds({
                    ...thresholds,
                    minHabitAvg: Math.max(0, Math.min(100, Number(e.target.value) || 0)),
                  })
                }
                className="w-full px-2.5 py-1.5 rounded-xl border border-slate-300 bg-white font-mono font-bold text-slate-900 text-xs"
              />
            </label>

            <label className="space-y-1">
              <span className="block text-[10px] font-bold text-slate-600">
                Min. Kebiasaan ≥ 80%
              </span>
              <input
                type="number"
                min={0}
                max={7}
                value={thresholds.minVeryGoodHabits}
                onChange={(e) =>
                  onChangeThresholds({
                    ...thresholds,
                    minVeryGoodHabits: Math.max(0, Math.min(7, Number(e.target.value) || 0)),
                  })
                }
                className="w-full px-2.5 py-1.5 rounded-xl border border-slate-300 bg-white font-mono font-bold text-slate-900 text-xs"
              />
            </label>

            <label className="space-y-1">
              <span className="block text-[10px] font-bold text-slate-600">
                Min. Skor Terendah (%)
              </span>
              <input
                type="number"
                min={0}
                max={100}
                value={thresholds.minLowestHabitScore}
                onChange={(e) =>
                  onChangeThresholds({
                    ...thresholds,
                    minLowestHabitScore: Math.max(0, Math.min(100, Number(e.target.value) || 0)),
                  })
                }
                className="w-full px-2.5 py-1.5 rounded-xl border border-slate-300 bg-white font-mono font-bold text-slate-900 text-xs"
              />
            </label>

            <label className="space-y-1">
              <span className="block text-[10px] font-bold text-slate-600">
                Basis Hari (Opsional)
              </span>
              <input
                type="number"
                min={1}
                max={250}
                placeholder={`Auto (${effectiveDays})`}
                value={thresholds.customEffectiveDays}
                onChange={(e) =>
                  onChangeThresholds({
                    ...thresholds,
                    customEffectiveDays: e.target.value,
                  })
                }
                className="w-full px-2.5 py-1.5 rounded-xl border border-slate-300 bg-white font-mono font-bold text-slate-900 text-xs"
              />
            </label>
          </div>
        </div>
      )}

      {/* 3 Kartu Ringkasan Kategori Warna (Sangat Baik, Baik, Perlu Peningkatan) */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <button
          type="button"
          onClick={() =>
            onChangeCategoryFilter?.(
              activeCategoryFilter === 'sangat_baik' ? 'semua' : 'sangat_baik'
            )
          }
          className={`text-left p-4 rounded-2xl border-2 transition cursor-pointer flex items-center justify-between gap-3 ${
            activeCategoryFilter === 'sangat_baik'
              ? 'border-emerald-500 bg-emerald-100/80 shadow-sm ring-2 ring-emerald-300/60'
              : 'border-emerald-200 bg-emerald-50/70 hover:border-emerald-400'
          }`}
        >
          <div>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-600 text-white text-[10px] font-black uppercase">
              Sangat Baik (≥ 80%)
            </span>
            <p className="text-[11px] text-emerald-900 mt-1.5 font-semibold">
              Pembiasaan sudah konsisten &amp; membudaya
            </p>
          </div>
          <div className="text-right shrink-0">
            <span className="text-2xl font-display font-black text-emerald-900 block leading-none">
              {sangatBaikStudents.length}
            </span>
            <span className="text-[10px] font-bold text-emerald-700">siswa</span>
          </div>
        </button>

        <button
          type="button"
          onClick={() =>
            onChangeCategoryFilter?.(activeCategoryFilter === 'baik' ? 'semua' : 'baik')
          }
          className={`text-left p-4 rounded-2xl border-2 transition cursor-pointer flex items-center justify-between gap-3 ${
            activeCategoryFilter === 'baik'
              ? 'border-sky-500 bg-sky-100/80 shadow-sm ring-2 ring-sky-300/60'
              : 'border-sky-200 bg-sky-50/70 hover:border-sky-400'
          }`}
        >
          <div>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-sky-600 text-white text-[10px] font-black uppercase">
              Baik (60% – 79%)
            </span>
            <p className="text-[11px] text-sky-900 mt-1.5 font-semibold">
              Berjalan baik, perlu penguatan rutin
            </p>
          </div>
          <div className="text-right shrink-0">
            <span className="text-2xl font-display font-black text-sky-900 block leading-none">
              {baikStudents.length}
            </span>
            <span className="text-[10px] font-bold text-sky-700">siswa</span>
          </div>
        </button>

        <button
          type="button"
          onClick={() =>
            onChangeCategoryFilter?.(
              activeCategoryFilter === 'perlu_peningkatan' ? 'semua' : 'perlu_peningkatan'
            )
          }
          className={`text-left p-4 rounded-2xl border-2 transition cursor-pointer flex items-center justify-between gap-3 ${
            activeCategoryFilter === 'perlu_peningkatan'
              ? 'border-rose-500 bg-rose-100/80 shadow-sm ring-2 ring-rose-300/60'
              : 'border-rose-200 bg-rose-50/70 hover:border-rose-400'
          }`}
        >
          <div>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-600 text-white text-[10px] font-black uppercase">
              Perlu Peningkatan (&lt; 60%)
            </span>
            <p className="text-[11px] text-rose-900 mt-1.5 font-semibold">
              Prioritas pendampingan guru &amp; orang tua
            </p>
          </div>
          <div className="text-right shrink-0">
            <span className="text-2xl font-display font-black text-rose-900 block leading-none">
              {perluPeningkatanStudents.length}
            </span>
            <span className="text-[10px] font-bold text-rose-700">siswa</span>
          </div>
        </button>
      </div>

      {/* 2 Blok Sorotan Berdampingan: Persentase Tertinggi vs Persentase Terendah */}
      <div className="grid grid-cols-1 xl:grid-cols-2 print:grid-cols-2 gap-4">
        {/* BLOK KIRI: PERSENTASE TERTINGGI (7 KEBIASAAN TERBAIK) */}
        <div className="rounded-3xl border-2 border-emerald-200 bg-emerald-50/50 p-4 sm:p-5 flex flex-col gap-3 print-break-inside-avoid">
          <div className="flex flex-wrap items-start justify-between gap-2 border-b border-emerald-200/80 pb-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-2xl bg-emerald-600 text-white flex items-center justify-center shrink-0 shadow-xs">
                <Award className="w-5 h-5" />
              </div>
              <div>
                <h4 className="font-display font-black text-sm text-emerald-950 leading-tight">
                  Persentase Tertinggi (7 Kebiasaan Terbaik)
                </h4>
                <p className="text-[11px] text-emerald-800">
                  Urutan teratas berdasarkan rerata capaian 7 kebiasaan
                </p>
              </div>
            </div>

            <span
              className={`px-2.5 py-1 rounded-xl text-[10px] font-black border shrink-0 ${
                hasStrictHabitsWinners
                  ? 'bg-emerald-600 text-white border-emerald-700'
                  : 'bg-amber-100 text-amber-900 border-amber-300'
              }`}
            >
              {hasStrictHabitsWinners
                ? `${qualifiedHabits.length} Memenuhi Kriteria Terbaik`
                : 'Top 5 Persentase Tertinggi'}
            </span>
          </div>

          {displayedHighest.length > 0 ? (
            <div className="space-y-2">
              {displayedHighest.map((s, idx) => (
                <div
                  key={s.id}
                  className="p-2.5 rounded-2xl bg-white border border-emerald-200/90 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2.5 shadow-2xs"
                >
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    <span
                      className={`w-6 h-6 rounded-lg font-mono font-black text-xs flex items-center justify-center shrink-0 ${
                        idx === 0
                          ? 'bg-amber-400 text-slate-950'
                          : 'bg-emerald-100 text-emerald-800'
                      }`}
                    >
                      #{idx + 1}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-display font-black text-xs text-slate-900 truncate">
                          {s.nama}
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 font-bold text-[10px]">
                          {s.kelas}
                        </span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                        <HabitCategoryBadge category={s.habitCategory} label={s.habitCategoryLabel} />
                        {s.isBestSevenHabits && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-indigo-100 text-indigo-800 border border-indigo-200 text-[10px] font-black">
                            <Sparkles className="w-3 h-3 shrink-0" />
                            <span>Terbaik</span>
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0 text-[11px] font-mono">
                    <div className="px-2 py-1 rounded-lg bg-emerald-600 text-white font-black text-center">
                      {s.averageScore}%
                    </div>
                    <div className="px-2 py-1 rounded-lg bg-slate-100 border border-slate-200 text-slate-700 font-bold text-center">
                      {s.veryGoodCount}/7 ≥80%
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="p-5 rounded-2xl bg-white/80 border border-dashed border-emerald-300 text-center text-xs text-emerald-800">
              Belum ada laporan 7 Kebiasaan yang masuk pada filter saat ini.
            </div>
          )}
        </div>

        {/* BLOK KANAN: PERSENTASE TERENDAH (PERLU PENDAMPINGAN) */}
        <div className="rounded-3xl border-2 border-rose-200 bg-rose-50/50 p-4 sm:p-5 flex flex-col gap-3 print-break-inside-avoid">
          <div className="flex flex-wrap items-start justify-between gap-2 border-b border-rose-200/80 pb-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-2xl bg-rose-600 text-white flex items-center justify-center shrink-0 shadow-xs">
                <TrendingDown className="w-5 h-5" />
              </div>
              <div>
                <h4 className="font-display font-black text-sm text-rose-950 leading-tight">
                  Persentase Terendah (Perlu Perhatian)
                </h4>
                <p className="text-[11px] text-rose-800">
                  Urutan terbawah untuk tindak lanjut bimbingan siswa
                </p>
              </div>
            </div>

            <span className="px-2.5 py-1 rounded-xl text-[10px] font-black border bg-rose-100 text-rose-900 border-rose-300 shrink-0">
              {perluPeningkatanStudents.length} Perlu Peningkatan
            </span>
          </div>

          {lowestOrdered.length > 0 ? (
            <div className="space-y-2">
              {lowestOrdered.map((s, idx) => (
                <div
                  key={s.id}
                  className="p-2.5 rounded-2xl bg-white border border-rose-200/90 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2.5 shadow-2xs"
                >
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    <span className="w-6 h-6 rounded-lg font-mono font-black text-xs flex items-center justify-center shrink-0 bg-rose-100 text-rose-800">
                      #{idx + 1}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-display font-black text-xs text-slate-900 truncate">
                          {s.nama}
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 font-bold text-[10px]">
                          {s.kelas}
                        </span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                        <HabitCategoryBadge category={s.habitCategory} label={s.habitCategoryLabel} />
                        <span className="text-[10px] text-slate-500 font-semibold">
                          Terendah: {s.lowestHabitLabel} ({s.lowestHabitScore}%)
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0 text-[11px] font-mono">
                    <div
                      className={`px-2 py-1 rounded-lg font-black text-center ${
                        s.habitCategory === 'sangat_baik'
                          ? 'bg-emerald-600 text-white'
                          : s.habitCategory === 'baik'
                          ? 'bg-sky-600 text-white'
                          : 'bg-rose-600 text-white'
                      }`}
                    >
                      {s.averageScore}%
                    </div>
                    <div className="px-2 py-1 rounded-lg bg-slate-100 border border-slate-200 text-slate-700 font-bold text-center">
                      {s.totalReports || 0} hr
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="p-5 rounded-2xl bg-white/80 border border-dashed border-rose-300 text-center text-xs text-rose-800">
              Belum ada data siswa pada filter saat ini.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
