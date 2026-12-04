import React, { useEffect, useState } from 'react';
import { RotateCcw, Save, ScanFace, SlidersHorizontal } from 'lucide-react';
import {
  DEFAULT_FACE_MATCH_PERCENT,
  DEFAULT_NPSN,
  MAX_FACE_MATCH_PERCENT,
  MIN_FACE_MATCH_PERCENT,
  clampFaceMatchPercent,
  getFaceMatchSensitivityMeta,
  getStoredAttendanceSettings,
  saveAttendanceSettingsToCloud,
  subscribeAttendanceSettingsFromCloud,
} from '../utils/attendanceSettings';

interface Props {
  npsn?: string;
  adminName?: string;
  showToast: (msg: string, type?: 'success' | 'error') => void;
  compact?: boolean;
}

export const FaceMatchThresholdPanel: React.FC<Props> = ({
  npsn,
  adminName = 'admin',
  showToast,
  compact = false,
}) => {
  const safeNpsn = String(npsn || DEFAULT_NPSN).trim() || DEFAULT_NPSN;
  const [savedPercent, setSavedPercent] = useState<number>(
    () => getStoredAttendanceSettings().minFaceMatchPercent
  );
  const [draftPercent, setDraftPercent] = useState<number>(
    () => getStoredAttendanceSettings().minFaceMatchPercent
  );
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    const unsub = subscribeAttendanceSettingsFromCloud(safeNpsn, (settings) => {
      setSavedPercent(settings.minFaceMatchPercent);
      setDraftPercent(settings.minFaceMatchPercent);
    });
    return () => unsub();
  }, [safeNpsn]);

  const sensitivity = getFaceMatchSensitivityMeta(draftPercent);
  const hasUnsavedChanges = draftPercent !== savedPercent;

  const handleSliderOrInput = (raw: string | number) => {
    setDraftPercent(clampFaceMatchPercent(raw));
  };

  const handleResetDefault = () => {
    setDraftPercent(DEFAULT_FACE_MATCH_PERCENT);
  };

  const handleSave = async () => {
    const finalValue = clampFaceMatchPercent(draftPercent);
    setDraftPercent(finalValue);
    setIsSaving(true);
    try {
      const saved = await saveAttendanceSettingsToCloud(
        {
          minFaceMatchPercent: finalValue,
          updatedBy: adminName,
        },
        safeNpsn
      );
      setSavedPercent(saved.minFaceMatchPercent);
      showToast(
        `Ambang batas scan wajah berhasil disimpan (${saved.minFaceMatchPercent}%) & langsung aktif!`,
        'success'
      );
    } catch (err) {
      console.error('Gagal menyimpan pengaturan ambang scan wajah:', err);
      showToast('Gagal menyimpan pengaturan ke Firestore. Cek koneksi internet.', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      className={`rounded-3xl border-2 border-indigo-200 bg-gradient-to-br from-indigo-50/80 via-white to-sky-50/70 shadow-xs ${
        compact ? 'p-4 space-y-3' : 'p-5 sm:p-6 space-y-4'
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-2xl bg-indigo-600 text-white flex items-center justify-center shrink-0 shadow-sm">
            <ScanFace className="w-5 h-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h4 className="font-display font-black text-sm sm:text-base text-slate-900">
                Pengaturan Presensi / Scan Wajah (Khusus Admin)
              </h4>
              <span className="px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800 text-[10px] font-black uppercase">
                Aktif: {savedPercent}%
              </span>
            </div>
            <p className="text-xs text-slate-600 mt-0.5">
              Atur <strong>Ambang Batas Scan Wajah (%)</strong> dari <strong>90% ke atas</strong> sebagai syarat sah kecocokan wajah agar tidak tertukar ke nama siswa lain (bawaan: <strong>90%</strong>).
            </p>
          </div>
        </div>

        <span
          className={`px-2.5 py-1 rounded-xl border text-[11px] font-extrabold whitespace-nowrap ${sensitivity.badgeCls}`}
        >
          {sensitivity.label}
        </span>
      </div>

      <div className="p-3.5 rounded-2xl bg-white border border-indigo-100 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label
            htmlFor={`face-threshold-slider-${compact ? 'compact' : 'main'}`}
            className="text-xs font-extrabold text-slate-800 flex items-center gap-1.5"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-indigo-600" />
            <span>Ambang Batas Scan Wajah (%)</span>
          </label>
          <div className="flex items-center gap-2">
            <input
              type="number"
              min={MIN_FACE_MATCH_PERCENT}
              max={MAX_FACE_MATCH_PERCENT}
              value={draftPercent}
              onChange={(e) => handleSliderOrInput(e.target.value)}
              aria-label="Input angka ambang batas scan wajah dalam persen"
              className="w-20 px-2.5 py-1.5 rounded-xl border-2 border-indigo-300 bg-indigo-50/40 font-mono font-black text-sm text-indigo-950 text-center outline-none focus:border-indigo-600"
            />
            <span className="text-xs font-black text-slate-600">%</span>
          </div>
        </div>

        <div className="space-y-1">
          <input
            id={`face-threshold-slider-${compact ? 'compact' : 'main'}`}
            type="range"
            min={MIN_FACE_MATCH_PERCENT}
            max={MAX_FACE_MATCH_PERCENT}
            step={1}
            value={draftPercent}
            onChange={(e) => handleSliderOrInput(e.target.value)}
            className="w-full accent-indigo-600 cursor-pointer"
          />
          <div className="flex items-center justify-between text-[10px] font-bold text-slate-500">
            <span>70% (Longgar)</span>
            <span>90% (Default Ketat / Aman Tinggi)</span>
            <span>98% (Maksimal)</span>
          </div>
        </div>

        <p className="text-[11px] text-slate-600 bg-slate-50 px-3 py-2 rounded-xl border border-slate-200 leading-relaxed">
          <strong className="text-slate-800">Sensitivitas ({draftPercent}%):</strong>{' '}
          {sensitivity.description}{' '}
          <span className="text-slate-500">
            (Panduan: 70–84% Longgar • 85–89% Seimbang • ≥ 90% Ketat / Aman Tinggi)
          </span>
        </p>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={handleResetDefault}
          disabled={draftPercent === DEFAULT_FACE_MATCH_PERCENT}
          className="px-3.5 py-2 rounded-xl bg-white hover:bg-slate-100 disabled:opacity-50 text-slate-700 border border-slate-300 font-display font-extrabold text-xs flex items-center gap-1.5 cursor-pointer transition"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>Reset ke 90%</span>
        </button>

        <div className="flex items-center gap-2">
          {hasUnsavedChanges && (
            <span className="text-[11px] font-bold text-amber-700">
              Belum disimpan
            </span>
          )}
          <button
            type="button"
            onClick={handleSave}
            disabled={isSaving}
            className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white font-display font-black text-xs flex items-center gap-1.5 cursor-pointer shadow-xs transition"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{isSaving ? 'Menyimpan...' : 'Simpan Pengaturan'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
