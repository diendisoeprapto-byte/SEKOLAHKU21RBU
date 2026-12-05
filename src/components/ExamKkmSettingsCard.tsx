import React, { useEffect, useState } from 'react';
import { Award, CheckCircle2, Eye, RotateCcw, Save } from 'lucide-react';
import {
  DEFAULT_BAIK_MIN,
  DEFAULT_EXAM_KKM,
  DEFAULT_SANGAT_BAIK_MIN,
  DEFAULT_SCHOOL_NPSN,
  ExamEvalSettings,
  getCachedExamEvalSettings,
  normalizeExamEvalSettings,
  saveExamEvalSettingsToFirestore,
  subscribeToExamEvalSettings,
} from '../utils/examResultEvaluation';

interface ExamKkmSettingsCardProps {
  npsn?: string;
  updatedBy?: string;
  accent?: 'emerald' | 'purple';
  showToast: (msg: string, type?: 'success' | 'error') => void;
}

export const ExamKkmSettingsCard: React.FC<ExamKkmSettingsCardProps> = ({
  npsn = DEFAULT_SCHOOL_NPSN,
  updatedBy = 'Guru / Admin',
  accent = 'emerald',
  showToast,
}) => {
  const [settings, setSettings] = useState<ExamEvalSettings>(() =>
    getCachedExamEvalSettings()
  );
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    const unsub = subscribeToExamEvalSettings(npsn, (synced) => {
      setSettings(synced);
    });
    return () => unsub();
  }, [npsn]);

  const handleSave = async () => {
    setIsSaving(true);
    try {
      const normalized = normalizeExamEvalSettings({
        ...settings,
        updatedBy,
      });
      const saved = await saveExamEvalSettingsToFirestore(normalized, npsn);
      setSettings(saved);
      showToast(
        `Pengaturan KKM (${saved.defaultKkm}) & Predikat KKTP berhasil disimpan.`,
        'success'
      );
    } catch (err) {
      console.warn('Save exam KKM settings error:', err);
      showToast(
        'Pengaturan tersimpan di perangkat, namun gagal sinkron ke server (periksa koneksi atau hak akses).',
        'error'
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleResetDefaults = () => {
    setSettings((prev) => ({
      ...prev,
      defaultKkm: DEFAULT_EXAM_KKM,
      baikMin: DEFAULT_BAIK_MIN,
      sangatBaikMin: DEFAULT_SANGAT_BAIK_MIN,
      allowAnswerReview: true,
      customPassMessage: '',
      customSupportMessage: '',
    }));
  };

  const iconBg = accent === 'purple' ? 'bg-purple-700' : 'bg-emerald-700';
  const btnBg =
    accent === 'purple'
      ? 'bg-purple-700 hover:bg-purple-800'
      : 'bg-emerald-700 hover:bg-emerald-800';

  return (
    <div className="p-5 sm:p-6 rounded-3xl bg-white border border-slate-200 shadow-xs space-y-5 text-left">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div
            className={`w-10 h-10 rounded-2xl ${iconBg} text-white flex items-center justify-center shrink-0`}
          >
            <Award className="w-5 h-5" />
          </div>
          <div>
            <h4 className="font-display font-black text-sm text-slate-900">
              Evaluasi KKM / KKTP, Predikat &amp; Ringkasan Hasil Siswa
            </h4>
            <p className="text-[11px] text-slate-600 mt-0.5 leading-relaxed">
              Atur batas KKM/KKTP bawaan (default 75), ambang Predikat KKTP, pesan karakter, dan izin tinjau ringkasan jawaban setelah siswa mengirim soal CBT maupun TKA.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleResetDefaults}
          className="px-3 py-1.5 rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer self-start sm:self-auto"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>Bawaan (75)</span>
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
        <div>
          <label className="block text-[11px] font-extrabold text-slate-700 mb-1">
            Batas KKM / KKTP (Predikat Cukup)
          </label>
          <input
            type="number"
            min={40}
            max={96}
            value={settings.defaultKkm}
            onChange={(e) =>
              setSettings((prev) => ({
                ...prev,
                defaultKkm: Number(e.target.value) || 0,
              }))
            }
            className="w-full px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-sm font-display font-black text-slate-900 tabular-nums outline-none focus:border-slate-700"
          />
          <span className="block text-[10px] text-slate-500 mt-1">
            Di bawah nilai ini otomatis berpredikat <strong>Perlu Bimbingan</strong>.
          </span>
        </div>

        <div>
          <label className="block text-[11px] font-extrabold text-slate-700 mb-1">
            Minimal Predikat Baik
          </label>
          <input
            type="number"
            min={45}
            max={98}
            value={settings.baikMin}
            onChange={(e) =>
              setSettings((prev) => ({
                ...prev,
                baikMin: Number(e.target.value) || 0,
              }))
            }
            className="w-full px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-sm font-display font-black text-slate-900 tabular-nums outline-none focus:border-slate-700"
          />
          <span className="block text-[10px] text-slate-500 mt-1">
            Nilai {settings.defaultKkm}–{Math.max(settings.defaultKkm, settings.baikMin - 1)} masuk predikat <strong>Cukup</strong>.
          </span>
        </div>

        <div>
          <label className="block text-[11px] font-extrabold text-slate-700 mb-1">
            Minimal Predikat Sangat Baik
          </label>
          <input
            type="number"
            min={50}
            max={100}
            value={settings.sangatBaikMin}
            onChange={(e) =>
              setSettings((prev) => ({
                ...prev,
                sangatBaikMin: Number(e.target.value) || 0,
              }))
            }
            className="w-full px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-sm font-display font-black text-slate-900 tabular-nums outline-none focus:border-slate-700"
          />
          <span className="block text-[10px] text-slate-500 mt-1">
            Nilai {settings.sangatBaikMin}–100 masuk predikat <strong>Sangat Baik</strong>.
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
        <div>
          <label className="block text-[11px] font-extrabold text-slate-700 mb-1">
            Pesan Khusus Saat Melewati KKM (Opsional)
          </label>
          <textarea
            rows={2}
            value={settings.customPassMessage || ''}
            onChange={(e) =>
              setSettings((prev) => ({
                ...prev,
                customPassMessage: e.target.value,
              }))
            }
            placeholder="Kosongkan untuk memakai pesan pendidikan karakter otomatis (kejujuran, ketekunan, ketelitian, tanggung jawab, rasa ingin tahu)."
            className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-slate-50/50 text-xs text-slate-800 outline-none focus:border-slate-700"
          />
        </div>

        <div>
          <label className="block text-[11px] font-extrabold text-slate-700 mb-1">
            Pesan Penguatan Saat Di Bawah KKM (Opsional)
          </label>
          <textarea
            rows={2}
            value={settings.customSupportMessage || ''}
            onChange={(e) =>
              setSettings((prev) => ({
                ...prev,
                customSupportMessage: e.target.value,
              }))
            }
            placeholder="Kosongkan untuk memakai pesan motivasi pantang menyerah & kesabaran otomatis."
            className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-slate-50/50 text-xs text-slate-800 outline-none focus:border-slate-700"
          />
        </div>
      </div>

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-slate-200">
        <label className="inline-flex items-center gap-2.5 text-xs font-bold text-slate-800 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={settings.allowAnswerReview}
            onChange={(e) =>
              setSettings((prev) => ({
                ...prev,
                allowAnswerReview: e.target.checked,
              }))
            }
            className="w-4 h-4 rounded accent-emerald-700 cursor-pointer"
          />
          <Eye className="w-4 h-4 text-slate-600" />
          <span>Tampilkan tombol &ldquo;Tinjau Ringkasan Jawaban&rdquo; ke siswa setelah selesai</span>
        </label>

        <button
          type="button"
          onClick={handleSave}
          disabled={isSaving}
          className={`px-5 py-2.5 rounded-xl ${btnBg} disabled:opacity-60 text-white font-display font-black text-xs inline-flex items-center justify-center gap-2 cursor-pointer transition shadow-xs`}
        >
          {isSaving ? (
            <>
              <CheckCircle2 className="w-4 h-4 animate-spin" />
              <span>Menyimpan...</span>
            </>
          ) : (
            <>
              <Save className="w-4 h-4" />
              <span>Simpan Pengaturan KKM &amp; KKTP</span>
            </>
          )}
        </button>
      </div>
    </div>
  );
};
