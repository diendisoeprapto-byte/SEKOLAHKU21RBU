import React, { useEffect, useState } from 'react';
import {
  Clock,
  Sun,
  Sunrise,
  RotateCcw,
  Save,
  CheckCircle2,
  Sparkles,
  SlidersHorizontal,
  CalendarCheck,
  AlertCircle,
} from 'lucide-react';
import { CLASSES_LIST } from '../utils/storage';
import {
  ClassScheduleMap,
  SchedulePreset,
  CUTOFF_TIME_PAGI,
  CUTOFF_TIME_SIANG,
  DEFAULT_CLASS_SCHEDULE,
  DEFAULT_NPSN,
  generatePresetSchedule,
  getStoredScheduleConfig,
  saveClassScheduleToLocalAndCloud,
  subscribeClassSchedule,
  ShiftType,
} from '../utils/attendanceSchedule';

interface Props {
  npsn?: string;
  adminName?: string;
  showToast: (msg: string, type?: 'success' | 'error') => void;
  compact?: boolean;
  onClose?: () => void;
}

export const AttendanceSchedulePanel: React.FC<Props> = ({
  npsn,
  adminName = 'admin',
  showToast,
  compact = false,
  onClose,
}) => {
  const safeNpsn = String(npsn || DEFAULT_NPSN).trim() || DEFAULT_NPSN;

  const [schedule, setSchedule] = useState<ClassScheduleMap>(() =>
    getStoredScheduleConfig(safeNpsn).schedule
  );
  const [activePreset, setActivePreset] = useState<SchedulePreset>(() =>
    getStoredScheduleConfig(safeNpsn).preset
  );
  const [isSaving, setIsSaving] = useState(false);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);

  useEffect(() => {
    const unsub = subscribeClassSchedule(safeNpsn, (config) => {
      setSchedule(config.schedule);
      setActivePreset(config.preset);
      setHasUnsavedChanges(false);
    });
    return () => unsub();
  }, [safeNpsn]);

  const handleApplyPreset = (preset: SchedulePreset) => {
    if (preset === 'custom') {
      setActivePreset('custom');
      setHasUnsavedChanges(true);
      return;
    }
    const newSchedule = generatePresetSchedule(preset);
    setSchedule(newSchedule);
    setActivePreset(preset);
    setHasUnsavedChanges(true);
  };

  const handleToggleClassShift = (cls: string) => {
    setSchedule((prev) => {
      const current = prev[cls] || 'pagi';
      const nextShift: ShiftType = current === 'pagi' ? 'siang' : 'pagi';
      const updated = { ...prev, [cls]: nextShift };
      return updated;
    });
    setActivePreset('custom');
    setHasUnsavedChanges(true);
  };

  const handleSave = async () => {
    setIsSaving(true);
    try {
      await saveClassScheduleToLocalAndCloud(
        schedule,
        activePreset,
        safeNpsn,
        adminName
      );
      setHasUnsavedChanges(false);
      showToast(
        'Pengaturan jadwal masuk & batas keterlambatan per rombel berhasil disimpan!',
        'success'
      );
    } catch (err) {
      console.error('Gagal menyimpan jadwal masuk kelas:', err);
      showToast('Gagal menyimpan ke Cloud, data tersimpan di perangkat.', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const handleReset = () => {
    const def = generatePresetSchedule('all_pagi');
    setSchedule(def);
    setActivePreset('all_pagi');
    setHasUnsavedChanges(true);
  };

  const pagiCount = Object.values(schedule).filter((s) => s === 'pagi').length;
  const siangCount = Object.values(schedule).filter((s) => s === 'siang').length;

  return (
    <div
      className={`rounded-3xl border-2 border-amber-300 bg-gradient-to-br from-amber-50/90 via-white to-orange-50/70 shadow-sm space-y-4 ${
        compact ? 'p-4' : 'p-6'
      }`}
    >
      {/* Header Panel */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-amber-200/80 pb-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-amber-500 to-orange-600 text-white flex items-center justify-center shrink-0 shadow-sm">
            <Clock className="w-5 h-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-display font-black text-base sm:text-lg text-slate-900">
                Pengaturan Jadwal Masuk Kelas &amp; Jam Terlambat
              </h3>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase bg-amber-100 text-amber-900 border border-amber-300">
                Pagi: {pagiCount} Rombel • Siang: {siangCount} Rombel
              </span>
            </div>
            <p className="text-xs text-slate-600 mt-1 leading-relaxed">
              Tentukan sesi belajar tiap rombel. Mesin scan presensi otomatis menyesuaikan batas waktu tepat waktu:
              {' '}<strong>Pagi ({CUTOFF_TIME_PAGI} WIB)</strong> atau <strong>Siang ({CUTOFF_TIME_SIANG} WIB)</strong>.
            </p>
          </div>
        </div>

        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="self-start text-xs font-bold text-slate-500 hover:text-slate-800 px-3 py-1.5 rounded-xl border border-slate-200 hover:bg-slate-100 cursor-pointer"
          >
            Tutup
          </button>
        )}
      </div>

      {/* Standar Sesi Penilaian */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="p-3 rounded-2xl bg-emerald-50/90 border border-emerald-200 flex items-center gap-3">
          <div className="w-8 h-8 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0 shadow-2xs">
            <Sunrise className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <span className="text-xs font-black text-emerald-950 block">
              Sesi Pagi (07:00 WIB)
            </span>
            <span className="text-[11px] text-emerald-800 block">
              Batas tepat waktu jam <strong>07:00 WIB</strong>. Scan lewat dari 07:00 tercatat <strong>Terlambat</strong>.
            </span>
          </div>
        </div>

        <div className="p-3 rounded-2xl bg-amber-50/90 border border-amber-200 flex items-center gap-3">
          <div className="w-8 h-8 rounded-xl bg-amber-500 text-white flex items-center justify-center shrink-0 shadow-2xs">
            <Sun className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <span className="text-xs font-black text-amber-950 block">
              Sesi Siang (11:30 WIB)
            </span>
            <span className="text-[11px] text-amber-800 block">
              Batas tepat waktu jam <strong>11:30 WIB</strong>. Scan lewat dari 11:30 tercatat <strong>Terlambat</strong>.
            </span>
          </div>
        </div>
      </div>

      {/* Preset 1-Klik */}
      <div className="space-y-1.5">
        <span className="text-xs font-extrabold text-slate-700 flex items-center gap-1.5">
          <Sparkles className="w-3.5 h-3.5 text-amber-600" /> Pilihan Pengaturan Cepat (Preset 1-Klik):
        </span>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <button
            type="button"
            onClick={() => handleApplyPreset('all_pagi')}
            className={`p-2.5 rounded-2xl text-left border text-xs font-bold transition cursor-pointer flex items-center gap-2.5 ${
              activePreset === 'all_pagi'
                ? 'bg-emerald-600 text-white border-emerald-700 shadow-sm'
                : 'bg-white text-slate-800 border-slate-200 hover:bg-emerald-50/60'
            }`}
          >
            <Sunrise className={`w-4 h-4 shrink-0 ${activePreset === 'all_pagi' ? 'text-white' : 'text-emerald-600'}`} />
            <div>
              <span className="block font-black leading-tight">Semua Masuk Pagi</span>
              <span className={`text-[10px] block ${activePreset === 'all_pagi' ? 'text-emerald-100' : 'text-slate-500'}`}>
                12 Rombel batas jam 07:00
              </span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => handleApplyPreset('high_pagi_low_siang')}
            className={`p-2.5 rounded-2xl text-left border text-xs font-bold transition cursor-pointer flex items-center gap-2.5 ${
              activePreset === 'high_pagi_low_siang'
                ? 'bg-amber-600 text-white border-amber-700 shadow-sm'
                : 'bg-white text-slate-800 border-slate-200 hover:bg-amber-50/60'
            }`}
          >
            <Clock className={`w-4 h-4 shrink-0 ${activePreset === 'high_pagi_low_siang' ? 'text-white' : 'text-amber-600'}`} />
            <div>
              <span className="block font-black leading-tight">Rendah Siang, Tinggi Pagi</span>
              <span className={`text-[10px] block ${activePreset === 'high_pagi_low_siang' ? 'text-amber-100' : 'text-slate-500'}`}>
                Kelas 1–3 (11:30) • Kelas 4–6 (07:00)
              </span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => handleApplyPreset('custom')}
            className={`p-2.5 rounded-2xl text-left border text-xs font-bold transition cursor-pointer flex items-center gap-2.5 ${
              activePreset === 'custom'
                ? 'bg-indigo-600 text-white border-indigo-700 shadow-sm'
                : 'bg-white text-slate-800 border-slate-200 hover:bg-indigo-50/60'
            }`}
          >
            <SlidersHorizontal className={`w-4 h-4 shrink-0 ${activePreset === 'custom' ? 'text-white' : 'text-indigo-600'}`} />
            <div>
              <span className="block font-black leading-tight">Atur Manual per Kelas</span>
              <span className={`text-[10px] block ${activePreset === 'custom' ? 'text-indigo-100' : 'text-slate-500'}`}>
                Sesuaikan sakelar di bawah
              </span>
            </div>
          </button>
        </div>
      </div>

      {/* Grid Rombel (1A s.d. 6B) dengan Sakelar Cepat */}
      <div className="space-y-2">
        <div className="flex items-center justify-between text-xs font-bold text-slate-700">
          <span>Daftar Rombel ({CLASSES_LIST.length} Kelas):</span>
          <span className="text-[11px] text-slate-500">Klik sakelar untuk mengganti sesi Pagi / Siang</span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">
          {CLASSES_LIST.map((cls) => {
            const shift = schedule[cls] || 'pagi';
            const isPagi = shift === 'pagi';

            return (
              <div
                key={cls}
                className={`p-3 rounded-2xl border transition ${
                  isPagi
                    ? 'bg-emerald-50/70 border-emerald-200 hover:border-emerald-300'
                    : 'bg-amber-50/80 border-amber-200 hover:border-amber-300'
                }`}
              >
                <div className="flex items-center justify-between gap-1 mb-2">
                  <span className="font-display font-black text-xs text-slate-900">
                    {cls}
                  </span>
                  <span
                    className={`px-1.5 py-0.5 rounded-md text-[9px] font-black uppercase ${
                      isPagi
                        ? 'bg-emerald-200 text-emerald-900'
                        : 'bg-amber-200 text-amber-900'
                    }`}
                  >
                    {isPagi ? 'Batas 07:00' : 'Batas 11:30'}
                  </span>
                </div>

                <div className="flex items-center gap-1 bg-white p-1 rounded-xl border border-slate-200 shadow-2xs">
                  <button
                    type="button"
                    onClick={() => {
                      if (!isPagi) handleToggleClassShift(cls);
                    }}
                    className={`flex-1 py-1 rounded-lg text-[10px] font-extrabold flex items-center justify-center gap-1 transition cursor-pointer ${
                      isPagi
                        ? 'bg-emerald-600 text-white shadow-2xs'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                    title={`Atur ${cls} masuk Pagi (batas 07:00)`}
                  >
                    <Sunrise className="w-3 h-3" />
                    <span>Pagi</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (isPagi) handleToggleClassShift(cls);
                    }}
                    className={`flex-1 py-1 rounded-lg text-[10px] font-extrabold flex items-center justify-center gap-1 transition cursor-pointer ${
                      !isPagi
                        ? 'bg-amber-500 text-white shadow-2xs'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                    title={`Atur ${cls} masuk Siang (batas 11:30)`}
                  >
                    <Sun className="w-3 h-3" />
                    <span>Siang</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Footer Aksi */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-amber-200">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleReset}
            className="px-3 py-2 rounded-xl border border-slate-300 hover:bg-slate-100 text-slate-700 text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5 text-slate-500" />
            <span>Reset ke Semua Pagi</span>
          </button>
          {hasUnsavedChanges && (
            <span className="text-[11px] font-bold text-amber-700 flex items-center gap-1">
              <AlertCircle className="w-3.5 h-3.5" />
              Ada perubahan belum disimpan
            </span>
          )}
        </div>

        <button
          type="button"
          disabled={isSaving}
          onClick={handleSave}
          className="bg-gradient-to-r from-amber-600 to-orange-600 hover:from-amber-700 hover:to-orange-700 text-white font-display font-extrabold px-5 py-2.5 rounded-xl text-xs shadow-md flex items-center gap-2 transition cursor-pointer disabled:opacity-60"
        >
          <Save className="w-4 h-4" />
          <span>{isSaving ? 'Menyimpan...' : 'Simpan Pengaturan Jadwal'}</span>
        </button>
      </div>
    </div>
  );
};
