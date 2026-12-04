import React from 'react';
import { Camera, CheckCircle2, Lightbulb, ShieldCheck, Sun, UserCheck, X } from 'lucide-react';

interface PanelProps {
  minFaceMatchPercent?: number;
  compact?: boolean;
}

const ENROLLMENT_STEPS = [
  {
    title: 'Ambil Langsung dari Kamera Real-Time',
    detail:
      'Gunakan kamera beresolusi minimal HD (720p/1080p) saat pendaftaran. Hindari foto lama, buram, atau gambar hasil kompresi berat.',
  },
  {
    title: 'Posisi Wajah Lurus & Netral',
    detail:
      'Arahkan wajah lurus ke kamera dengan ekspresi wajar/tenang, mata terbuka jelas, serta tinggi wajah memenuhi sekitar 35%–55% bingkai tanpa terpotong.',
  },
  {
    title: 'Konsistensi Atribut Harian',
    detail:
      'Jika siswa memakai hijab atau kacamata bening/minus sehari-hari, daftarkan embedding saat memakai atribut tersebut. Hindari topi, masker, atau kacamata gelap saat mendaftar maupun absen.',
  },
  {
    title: 'Satu Wajah per Frame & Multi-Sampel',
    detail:
      'Pastikan hanya ada 1 wajah siswa di dalam bingkai saat pendaftaran dan ambil 3 sampel lurus dari kamera agar rata-rata embedding lebih stabil.',
  },
  {
    title: 'Pendaftaran Ulang Bila Berubah',
    detail:
      'Lakukan perekaman ulang embedding apabila siswa mengalami perubahan penampilan yang mencolok (misalnya ganti model kacamata atau potongan rambut drastis).',
  },
];

const LIGHTING_PLACEMENT_STEPS = [
  {
    title: 'Cahaya Depan Merata (Front Lighting)',
    detail:
      'Pastikan sumber cahaya berada di depan wajah siswa. Hindari cahaya kuat dari belakang (backlight jendela/pintu) yang membuat wajah tampak gelap/siluet.',
  },
  {
    title: 'Hindari Bayangan Keras & Silau',
    detail:
      'Cegah bayangan topi atau atap jatuh di area mata, serta hindari pantulan silau berlebih pada lensa kacamata atau permukaan wajah.',
  },
  {
    title: 'Tinggi & Jarak Kamera Sejajar Wajah',
    detail:
      'Pasang kamera/tablet sejajar tinggi wajah siswa SD dengan jarak yang konsisten (sekitar 45–70 cm) dan latar belakang yang tenang/tidak ramai.',
  },
];

export const FaceGuidancePanel: React.FC<PanelProps> = ({
  minFaceMatchPercent = 90,
  compact = false,
}) => {
  return (
    <div
      className={`rounded-2xl border border-indigo-200 bg-gradient-to-br from-indigo-50/80 via-white to-emerald-50/60 ${
        compact ? 'p-3.5 space-y-3' : 'p-4 sm:p-5 space-y-4'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-indigo-100 pb-2.5">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-xl bg-indigo-600 text-white flex items-center justify-center shrink-0 shadow-xs">
            <Lightbulb className="w-4 h-4" />
          </div>
          <div>
            <h4 className="font-display font-black text-xs sm:text-sm text-slate-900">
              Panduan Teknis Pendaftaran Wajah &amp; Pencahayaan Kamera
            </h4>
            <p className="text-[11px] text-slate-600">
              Jaga kualitas embedding &amp; posisi agar skor kecocokan konsisten mencapai{' '}
              <strong className="text-emerald-700">≥ {minFaceMatchPercent}%</strong>
            </p>
          </div>
        </div>
        <span className="px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-300 text-[10px] font-black uppercase">
          Target Skor ≥ {minFaceMatchPercent}%
        </span>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        {/* Bagian 1: Pendaftaran Foto & Embedding */}
        <div className="p-3 rounded-2xl bg-white border border-indigo-100 space-y-2">
          <div className="flex items-center gap-1.5 text-xs font-display font-black text-indigo-900">
            <UserCheck className="w-4 h-4 text-indigo-600 shrink-0" />
            <span>1. Pendaftaran Foto &amp; Embedding Wajah Siswa</span>
          </div>
          <ol className="space-y-1.5 text-[11px] text-slate-700 leading-snug">
            {ENROLLMENT_STEPS.map((item, idx) => (
              <li key={item.title} className="flex items-start gap-2">
                <span className="w-4 h-4 rounded-full bg-indigo-100 text-indigo-800 font-black text-[10px] flex items-center justify-center shrink-0 mt-0.5">
                  {idx + 1}
                </span>
                <div>
                  <strong className="text-slate-900">{item.title}:</strong> {item.detail}
                </div>
              </li>
            ))}
          </ol>
        </div>

        {/* Bagian 2: Pencahayaan & Penempatan Kamera */}
        <div className="p-3 rounded-2xl bg-white border border-emerald-100 space-y-2 flex flex-col justify-between">
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-display font-black text-emerald-900">
              <Sun className="w-4 h-4 text-amber-500 shrink-0" />
              <span>2. Pencahayaan &amp; Penempatan Kamera (Kelas / Gerbang)</span>
            </div>
            <ol className="space-y-1.5 text-[11px] text-slate-700 leading-snug">
              {LIGHTING_PLACEMENT_STEPS.map((item, idx) => (
                <li key={item.title} className="flex items-start gap-2">
                  <span className="w-4 h-4 rounded-full bg-emerald-100 text-emerald-800 font-black text-[10px] flex items-center justify-center shrink-0 mt-0.5">
                    {idx + 1}
                  </span>
                  <div>
                    <strong className="text-slate-900">{item.title}:</strong> {item.detail}
                  </div>
                </li>
              ))}
            </ol>
          </div>

          <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-950 flex items-start gap-2">
            <ShieldCheck className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <span>
              <strong>Keamanan Ketat ({minFaceMatchPercent}%):</strong> Jika skor di bawah{' '}
              <strong>{minFaceMatchPercent}%</strong>, sistem menolak pencocokan otomatis agar tidak tertukar ke siswa lain. Gunakan Barcode / presensi pendamping bila cahaya sedang redup.
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};

interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  minFaceMatchPercent?: number;
}

export const FaceGuidanceModal: React.FC<ModalProps> = ({
  isOpen,
  onClose,
  minFaceMatchPercent = 88,
}) => {
  if (!isOpen) return null;
  return (
    <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-3xl shadow-2xl border border-slate-200 w-full max-w-3xl max-h-[90vh] overflow-hidden flex flex-col">
        <div className="p-4 sm:p-5 border-b border-slate-100 flex items-center justify-between gap-3 bg-indigo-50/70">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-indigo-600 text-white flex items-center justify-center shadow-sm">
              <Camera className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-display font-black text-sm sm:text-base text-slate-900">
                Panduan Teknis Scan Wajah &amp; Pencahayaan (Target Skor ≥ {minFaceMatchPercent}%)
              </h3>
              <p className="text-xs text-slate-600">
                Standar operasional pendaftaran &amp; penempatan kamera SERBU 21
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl bg-white hover:bg-slate-100 text-slate-600 border border-slate-200 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 sm:p-5 overflow-y-auto">
          <FaceGuidancePanel minFaceMatchPercent={minFaceMatchPercent} />
        </div>

        <div className="p-4 border-t border-slate-100 bg-slate-50 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-display font-black text-xs flex items-center gap-1.5 cursor-pointer shadow-xs"
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>Mengerti</span>
          </button>
        </div>
      </div>
    </div>
  );
};
