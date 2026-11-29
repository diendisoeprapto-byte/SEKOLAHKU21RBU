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
  UserCheck,
} from 'lucide-react';
import {
  AttendanceRankedStudent,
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

interface BestSevenHabitsProps {
  habitsRanked: SevenHabitsRankedStudent[];
  effectiveDays: number;
  thresholds: SevenHabitsThresholdsConfig;
  onChangeThresholds: (next: SevenHabitsThresholdsConfig) => void;
  scopeLabel?: string;
}

export const BestSevenHabitsHighlightPanel: React.FC<BestSevenHabitsProps> = ({
  habitsRanked,
  effectiveDays,
  thresholds,
  onChangeThresholds,
  scopeLabel,
}) => {
  const [showThresholdControls, setShowThresholdControls] = useState(false);

  const qualifiedHabits = habitsRanked.filter((s) => s.isBestSevenHabits);
  const habitsWithReports = habitsRanked.filter((s) => (s.totalReports || 0) > 0);
  const displayedHabits =
    qualifiedHabits.length > 0
      ? qualifiedHabits.slice(0, 5)
      : habitsWithReports.slice(0, 5);
  const hasStrictHabitsWinners = qualifiedHabits.length > 0;

  return (
    <div className="space-y-3 print-avoid-break">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="font-display font-black text-sm sm:text-base text-slate-900 flex items-center gap-2">
            <Crown className="w-4 h-4 text-amber-500 shrink-0" />
            <span>Panel Rekapitulasi Siswa 7 Kebiasaan Terbaik</span>
          </h3>
          {scopeLabel && (
            <span className="px-2.5 py-0.5 rounded-lg bg-indigo-50 border border-indigo-200 text-[10px] font-bold text-indigo-800">
              {scopeLabel} • {effectiveDays} Hari Efektif
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={() => setShowThresholdControls((prev) => !prev)}
          className="no-print inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 border border-slate-200 text-slate-700 text-xs font-display font-bold transition cursor-pointer"
        >
          <SlidersHorizontal className="w-3.5 h-3.5 text-indigo-600" />
          <span>{showThresholdControls ? 'Tutup Ambang Batas' : 'Atur Ambang Batas'}</span>
        </button>
      </div>

      {showThresholdControls && (
        <div className="no-print p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2">
            <span className="font-display font-black text-slate-800">
              Pengaturan Ambang Batas Siswa 7 Kebiasaan Terbaik (Real-Time)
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
        </div>
      )}

      <div className="rounded-3xl border-2 border-indigo-200 bg-indigo-50/60 p-4 sm:p-5 flex flex-col gap-3 print-break-inside-avoid">
        <div className="flex flex-wrap items-start justify-between gap-2 border-b border-indigo-200/80 pb-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-2xl bg-indigo-600 text-white flex items-center justify-center shrink-0 shadow-xs">
              <Award className="w-5 h-5" />
            </div>
            <div>
              <h4 className="font-display font-black text-sm text-indigo-950 leading-tight">
                Siswa dengan 7 Kebiasaan Terbaik
              </h4>
              <p className="text-[11px] text-indigo-800">
                Syarat: Rerata ≥ {thresholds.minHabitAvg}% • ≥ {thresholds.minVeryGoodHabits}/7 Kebiasaan (≥80%) • Terendah ≥ {thresholds.minLowestHabitScore}%
              </p>
            </div>
          </div>

          <span
            className={`px-2.5 py-1 rounded-xl text-[10px] font-black border shrink-0 ${
              hasStrictHabitsWinners
                ? 'bg-indigo-600 text-white border-indigo-700'
                : 'bg-amber-100 text-amber-900 border-amber-300'
            }`}
          >
            {hasStrictHabitsWinners
              ? `${qualifiedHabits.length} Memenuhi Kriteria`
              : 'Top Peringkat (Belum Memenuhi Ketat)'}
          </span>
        </div>

        {displayedHabits.length > 0 ? (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
            {displayedHabits.map((s, idx) => (
              <div
                key={s.id}
                className="p-3 rounded-2xl bg-white border border-indigo-200/90 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2.5 shadow-2xs"
              >
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  <span
                    className={`w-6 h-6 rounded-lg font-mono font-black text-xs flex items-center justify-center shrink-0 ${
                      idx === 0
                        ? 'bg-amber-400 text-slate-950'
                        : 'bg-indigo-100 text-indigo-800'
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
                          s.isBestSevenHabits
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                            : 'bg-amber-50 text-amber-800 border-amber-200'
                        }`}
                      >
                        {s.isBestSevenHabits ? (
                          <Sparkles className="w-3 h-3 text-emerald-600 shrink-0" />
                        ) : (
                          <AlertCircle className="w-3 h-3 text-amber-600 shrink-0" />
                        )}
                        <span>{s.statusLabel}</span>
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 shrink-0 text-[11px] font-mono">
                  <div className="px-2 py-1 rounded-lg bg-indigo-600 text-white font-black text-center">
                    {s.averageScore}%
                  </div>
                  <div className="px-2 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 font-bold text-center">
                    {s.veryGoodCount}/7 ≥80%
                  </div>
                  <div
                    className="px-2 py-1 rounded-lg bg-slate-100 border border-slate-200 text-slate-700 font-bold text-center"
                    title={`Kebiasaan terendah: ${s.lowestHabitLabel} (${s.lowestHabitScore}%)`}
                  >
                    Min: {s.lowestHabitLabel.split(' ')[0]} {s.lowestHabitScore}%
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="p-5 rounded-2xl bg-white/80 border border-dashed border-indigo-300 text-center text-xs text-indigo-800">
            Belum ada laporan 7 Kebiasaan yang masuk pada filter kelas/periode saat ini.
          </div>
        )}
      </div>
    </div>
  );
};
