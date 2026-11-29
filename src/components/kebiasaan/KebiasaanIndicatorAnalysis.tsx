import React, { useMemo } from 'react';
import {
  BarChart3,
  CheckCircle2,
  TrendingUp,
  AlertCircle,
  Target,
} from 'lucide-react';
import { KebiasaanKey, KebiasaanReportItem, TUJUH_KEBIASAAN_LIST } from '../../types';

interface HabitMetric {
  id: KebiasaanKey;
  nomor: number;
  icon: string;
  name: string;
  doneCount: number;
  totalCount: number;
  percentage: number;
  category: 'sangat_baik' | 'baik' | 'kurang';
  followUpTip: string;
}

const HABIT_FOLLOW_UP_TIPS: Record<KebiasaanKey, string> = {
  bangunPagi:
    'Orang tua dapat membiasakan alarm pukul 05.00 WIB dan memberi apresiasi ketika anak bangun mandiri.',
  ibadah:
    'Guru dan orang tua perlu mendampingi jadwal ibadah harian anak serta mengingatkan doa sebelum beraktivitas.',
  mandiGosokGigi:
    'Ajak anak melakukan peregangan pagi 5–10 menit atau Senam Anak Indonesia Hebat secara rutin.',
  sarapanSehat:
    'Biasakan sarapan bergizi sebelum sekolah serta membekali air putih dan makanan sehat dari rumah.',
  berpamitan:
    'Tetapkan waktu belajar mandiri 15–20 menit di rumah dengan membaca buku atau mengulang pelajaran.',
  membacaBuku:
    'Libatkan anak dalam tugas rumah tangga ringan, piket kelas, dan pembiasaan tutur kata santun.',
  membantuOrangTua:
    'Terapkan bebas gawai 30 menit sebelum tidur agar anak beristirahat maksimal pukul 21.00 WIB.',
};

const HABIT_DISPLAY_NAMES: Record<KebiasaanKey, string> = {
  bangunPagi: 'Bangun Pagi',
  ibadah: 'Beribadah',
  mandiGosokGigi: 'Berolahraga',
  sarapanSehat: 'Makan Sehat dan Bergizi',
  berpamitan: 'Gemar Belajar',
  membacaBuku: 'Bermasyarakat',
  membantuOrangTua: 'Tidur Cepat',
};

interface Props {
  reports: KebiasaanReportItem[];
  contextLabel?: string;
  compactPrint?: boolean;
}

export const KebiasaanIndicatorAnalysis: React.FC<Props> = ({
  reports,
  contextLabel,
  compactPrint = false,
}) => {
  const metrics = useMemo<HabitMetric[]>(() => {
    const totalCount = reports.length;
    return TUJUH_KEBIASAAN_LIST.map((habit) => {
      const id = habit.id as KebiasaanKey;
      const doneCount =
        totalCount > 0
          ? reports.reduce((acc, r) => acc + (r.kebiasaan?.[id] ? 1 : 0), 0)
          : 0;
      const percentage = totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0;

      let category: HabitMetric['category'] = 'kurang';
      if (percentage >= 80) category = 'sangat_baik';
      else if (percentage >= 60) category = 'baik';

      return {
        id,
        nomor: habit.nomor,
        icon: habit.icon,
        name: HABIT_DISPLAY_NAMES[id] || habit.shortLabel,
        doneCount,
        totalCount,
        percentage,
        category,
        followUpTip: HABIT_FOLLOW_UP_TIPS[id],
      };
    });
  }, [reports]);

  const sortedMetrics = useMemo(() => {
    return metrics.slice().sort((a, b) => {
      if (b.percentage !== a.percentage) return b.percentage - a.percentage;
      return a.nomor - b.nomor;
    });
  }, [metrics]);

  const hasData = reports.length > 0;
  const sangatBaikList = useMemo(
    () => (hasData ? sortedMetrics.filter((m) => m.category === 'sangat_baik') : []),
    [hasData, sortedMetrics]
  );
  const baikList = useMemo(
    () => (hasData ? sortedMetrics.filter((m) => m.category === 'baik') : []),
    [hasData, sortedMetrics]
  );
  const kurangList = useMemo(
    () => (hasData ? sortedMetrics.filter((m) => m.category === 'kurang') : []),
    [hasData, sortedMetrics]
  );

  return (
    <div
      className={`rounded-3xl border border-slate-200 bg-white space-y-5 print-avoid-break print-break-inside-avoid ${
        compactPrint ? 'p-4 border-slate-900 rounded-xl space-y-4' : 'p-5 sm:p-6 shadow-xs'
      }`}
    >
      {/* Header Seksi */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-slate-100 pb-3.5">
        <div>
          <h3
            className={`font-display font-black text-slate-900 flex items-center gap-2 ${
              compactPrint ? 'text-sm' : 'text-base sm:text-lg'
            }`}
          >
            <BarChart3 className="w-5 h-5 text-emerald-600 shrink-0" />
            <span>Analisis Indikator &amp; Grafik Keberhasilan</span>
          </h3>
          <p className="text-xs text-slate-600 mt-0.5">
            Rata-rata keterlaksanaan 7 Kebiasaan Anak Indonesia Hebat dari{' '}
            <strong className="text-slate-900">{reports.length} laporan</strong> yang ditampilkan
            {contextLabel ? ` (${contextLabel})` : ''}.
          </p>
        </div>

        {/* Category Legend */}
        <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold shrink-0">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 shrink-0" />
            <span>Sangat Baik (≥ 80%)</span>
          </span>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-blue-50 border border-blue-200 text-blue-800">
            <span className="w-2.5 h-2.5 rounded-full bg-blue-500 shrink-0" />
            <span>Baik (60% – 79%)</span>
          </span>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-orange-50 border border-orange-200 text-orange-800">
            <span className="w-2.5 h-2.5 rounded-full bg-orange-500 shrink-0" />
            <span>Kurang (&lt; 60%)</span>
          </span>
        </div>
      </div>

      {/* 3 Kartu Ringkasan Indikator (3 kolom di desktop/PID & cetak, 1 kolom di HP) */}
      <div className="grid grid-cols-1 md:grid-cols-3 print:grid-cols-3 gap-3 sm:gap-4">
        {/* Kartu Hijau: Sangat Baik (>= 80%) */}
        <div className="rounded-2xl border-2 border-emerald-200 bg-emerald-50/70 p-4 flex flex-col gap-3 print-break-inside-avoid">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-4 h-4" />
              </div>
              <div>
                <h4 className="font-display font-black text-xs sm:text-sm text-emerald-950 leading-tight">
                  Sudah Sangat Baik
                </h4>
                <span className="text-[11px] font-extrabold text-emerald-700">
                  Skor ≥ 80%
                </span>
              </div>
            </div>
            <span className="px-2 py-0.5 rounded-lg bg-emerald-600 text-white font-mono font-black text-[11px] shrink-0">
              {sangatBaikList.length}
            </span>
          </div>

          <p className="text-[11px] text-emerald-900/80 leading-snug">
            Indikator kegiatan yang sudah membudaya dan konsisten.
          </p>

          {sangatBaikList.length > 0 ? (
            <ul className="space-y-1.5 mt-auto">
              {sangatBaikList.map((item) => (
                <li
                  key={item.id}
                  className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-white border border-emerald-200 text-xs"
                >
                  <span className="font-bold text-slate-800 flex items-center gap-1.5 min-w-0">
                    <span className="shrink-0">{item.icon}</span>
                    <span className="truncate">{item.name}</span>
                  </span>
                  <span className="px-2 py-0.5 rounded-md bg-emerald-600 text-white font-mono font-black text-[11px] shrink-0">
                    {item.percentage}%
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <div className="mt-auto p-3 rounded-xl bg-white/80 border border-dashed border-emerald-300 text-xs font-semibold text-emerald-800 text-center">
              Belum ada indikator mencapai ≥ 80%
            </div>
          )}
        </div>

        {/* Kartu Biru: Baik (60% - 79%) */}
        <div className="rounded-2xl border-2 border-blue-200 bg-blue-50/70 p-4 flex flex-col gap-3 print-break-inside-avoid">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-xl bg-blue-600 text-white flex items-center justify-center shrink-0">
                <TrendingUp className="w-4 h-4" />
              </div>
              <div>
                <h4 className="font-display font-black text-xs sm:text-sm text-blue-950 leading-tight">
                  Sudah Baik
                </h4>
                <span className="text-[11px] font-extrabold text-blue-700">
                  Skor 60% – 79%
                </span>
              </div>
            </div>
            <span className="px-2 py-0.5 rounded-lg bg-blue-600 text-white font-mono font-black text-[11px] shrink-0">
              {baikList.length}
            </span>
          </div>

          <p className="text-[11px] text-blue-900/80 leading-snug">
            Indikator kegiatan yang sudah berjalan baik namun perlu penguatan.
          </p>

          {baikList.length > 0 ? (
            <ul className="space-y-1.5 mt-auto">
              {baikList.map((item) => (
                <li
                  key={item.id}
                  className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-white border border-blue-200 text-xs"
                >
                  <span className="font-bold text-slate-800 flex items-center gap-1.5 min-w-0">
                    <span className="shrink-0">{item.icon}</span>
                    <span className="truncate">{item.name}</span>
                  </span>
                  <span className="px-2 py-0.5 rounded-md bg-blue-600 text-white font-mono font-black text-[11px] shrink-0">
                    {item.percentage}%
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <div className="mt-auto p-3 rounded-xl bg-white/80 border border-dashed border-blue-300 text-xs font-semibold text-blue-800 text-center">
              {hasData
                ? 'Tidak ada indikator pada rentang 60% – 79%'
                : 'Belum ada data laporan pada filter saat ini'}
            </div>
          )}
        </div>

        {/* Kartu Amber/Merah: Kurang / Masih Perlu Ditingkatkan (< 60%) */}
        <div className="rounded-2xl border-2 border-orange-200 bg-orange-50/80 p-4 flex flex-col gap-3 print-break-inside-avoid">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-xl bg-orange-600 text-white flex items-center justify-center shrink-0">
                <AlertCircle className="w-4 h-4" />
              </div>
              <div>
                <h4 className="font-display font-black text-xs sm:text-sm text-orange-950 leading-tight">
                  Kurang / Masih Perlu Ditingkatkan
                </h4>
                <span className="text-[11px] font-extrabold text-red-700">
                  Skor &lt; 60%
                </span>
              </div>
            </div>
            <span className="px-2 py-0.5 rounded-lg bg-red-600 text-white font-mono font-black text-[11px] shrink-0">
              {kurangList.length}
            </span>
          </div>

          <p className="text-[11px] text-orange-950/80 leading-snug">
            Indikator kegiatan prioritas yang masih membutuhkan bimbingan.
          </p>

          {kurangList.length > 0 ? (
            <ul className="space-y-2 mt-auto">
              {kurangList.map((item) => (
                <li
                  key={item.id}
                  className="p-2.5 rounded-xl bg-white border border-orange-200 text-xs space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-slate-900 flex items-center gap-1.5 min-w-0">
                      <span className="shrink-0">{item.icon}</span>
                      <span className="truncate">{item.name}</span>
                    </span>
                    <span className="px-2 py-0.5 rounded-md bg-red-600 text-white font-mono font-black text-[11px] shrink-0">
                      {item.percentage}%
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-600 leading-snug">
                    <strong className="text-orange-800">Saran:</strong> {item.followUpTip}
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <div className="mt-auto p-3 rounded-xl bg-white/80 border border-dashed border-orange-300 text-xs font-semibold text-orange-900 text-center">
              {hasData
                ? 'Seluruh indikator telah mencapai ≥ 60%. Pertahankan pendampingan guru & orang tua.'
                : 'Belum ada data laporan untuk dianalisis.'}
            </div>
          )}
        </div>
      </div>

      {/* Grafik Keberhasilan 7 Kebiasaan (Horizontal Bar Chart) */}
      <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 sm:p-5 space-y-4 print-avoid-break print-break-inside-avoid">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h4 className="font-display font-black text-xs sm:text-sm text-slate-900">
              Grafik Persentase Keberhasilan 7 Kebiasaan (Tertinggi ke Terendah)
            </h4>
            <p className="text-[11px] text-slate-500">
              Garis putus-putus menandai ambang target pembiasaan <strong>80%</strong>.
            </p>
          </div>
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-[11px] font-bold text-emerald-800 self-start sm:self-auto">
            <Target className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
            <span>Target Minimal: 80%</span>
          </div>
        </div>

        {/* Chart Body */}
        <div className="space-y-3">
          {/* Scale Header with Target 80% marker */}
          <div className="hidden sm:grid sm:grid-cols-12 items-end gap-3 text-[10px] font-mono font-bold text-slate-500">
            <div className="sm:col-span-4">Indikator Kebiasaan</div>
            <div className="sm:col-span-8 relative h-5">
              <span className="absolute left-0 bottom-0">0%</span>
              <span className="absolute left-[40%] -translate-x-1/2 bottom-0">40%</span>
              <span className="absolute left-[60%] -translate-x-1/2 bottom-0 text-blue-700">60%</span>
              <span className="absolute left-[80%] -translate-x-1/2 bottom-0 px-1.5 py-0.5 rounded bg-emerald-600 text-white text-[9px] font-sans font-extrabold">
                Target 80%
              </span>
              <span className="absolute right-0 bottom-0">100%</span>
            </div>
          </div>

          <div className="space-y-2.5">
            {sortedMetrics.map((item, idx) => {
              const barColorClass =
                item.category === 'sangat_baik'
                  ? 'bg-emerald-500'
                  : item.category === 'baik'
                  ? 'bg-blue-500'
                  : 'bg-orange-500';
              const valueTextClass =
                item.category === 'sangat_baik'
                  ? 'text-emerald-700'
                  : item.category === 'baik'
                  ? 'text-blue-700'
                  : 'text-red-700';

              const barWidthPct = Math.max(0, Math.min(100, item.percentage));

              return (
                <div
                  key={item.id}
                  className="grid grid-cols-1 sm:grid-cols-12 items-center gap-1.5 sm:gap-3"
                >
                  {/* Left Label */}
                  <div className="sm:col-span-4 flex items-center justify-between sm:justify-start gap-2 min-w-0">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="w-5 h-5 rounded-md bg-white border border-slate-200 font-mono font-black text-[10px] text-slate-600 flex items-center justify-center shrink-0">
                        {idx + 1}
                      </span>
                      <span className="text-sm shrink-0">{item.icon}</span>
                      <span className="font-display font-bold text-xs text-slate-800 truncate">
                        {item.name}
                      </span>
                    </div>
                    <span className="text-[10px] font-mono text-slate-500 shrink-0">
                      ({item.doneCount}/{item.totalCount})
                    </span>
                  </div>

                  {/* Horizontal Bar Track + 80% Target Line + Percentage Label */}
                  <div className="sm:col-span-8 flex items-center gap-2.5">
                    <div className="relative flex-1 h-7 rounded-xl bg-white border border-slate-200 overflow-hidden shadow-2xs">
                      {/* 60% subtle guide */}
                      <div
                        aria-hidden="true"
                        className="absolute inset-y-0 left-[60%] border-l border-dotted border-blue-300 z-10 pointer-events-none"
                      />
                      {/* 80% Target Threshold Dashed Line */}
                      <div
                        aria-hidden="true"
                        title="Garis Batas Target 80%"
                        className="absolute inset-y-0 left-[80%] border-l-2 border-dashed border-emerald-600 z-20 pointer-events-none"
                      />

                      {/* Filled Progress Bar */}
                      <div
                        role="progressbar"
                        aria-valuenow={item.percentage}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-label={`${item.name}: ${item.percentage}%`}
                        style={{ width: `${barWidthPct}%` }}
                        className={`h-full ${barColorClass} transition-all duration-500 flex items-center justify-end pr-2 rounded-r-lg`}
                      >
                        {item.percentage >= 18 && (
                          <span className="font-mono font-black text-[11px] text-white drop-shadow-xs">
                            {item.percentage}%
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Right-end Percentage Badge (always aligned & visible even for <18%) */}
                    <span
                      className={`w-11 text-right font-mono font-black text-xs tabular-nums shrink-0 ${valueTextClass}`}
                    >
                      {item.percentage}%
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
