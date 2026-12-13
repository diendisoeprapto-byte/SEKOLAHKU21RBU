import React, { useEffect, useMemo, useState } from 'react';
import { Sliders, CheckCircle2, AlertCircle, Sparkles } from 'lucide-react';
import { classifyKktpScore, clampKktpAmbang, computeKktpIntervals } from '../utils/kktpInterval';

interface Props {
  initialAmbang?: number;
  subjectLabel?: string;
  onApplyAmbang?: (newAmbang: number) => void;
  applyButtonLabel?: string;
  onApplyAllSubjects?: (newAmbang: number) => void;
  applyAllButtonLabel?: string;
  variant?: 'reguler' | 'inklusi';
  readOnly?: boolean;
  compact?: boolean;
}

export const KKTPIntervalSimulator: React.FC<Props> = ({
  initialAmbang = 76,
  subjectLabel,
  onApplyAmbang,
  applyButtonLabel,
  onApplyAllSubjects,
  applyAllButtonLabel,
  variant = 'reguler',
  readOnly = false,
  compact = false,
}) => {
  const isInklusiVariant = variant === 'inklusi';
  const [sliderAmbang, setSliderAmbang] = useState<number>(() => clampKktpAmbang(initialAmbang));
  const [debouncedAmbang, setDebouncedAmbang] = useState<number>(() => clampKktpAmbang(initialAmbang));
  const [testScore, setTestScore] = useState<number>(() => (isInklusiVariant ? 75 : 84));

  useEffect(() => {
    const clamped = clampKktpAmbang(initialAmbang);
    setSliderAmbang(clamped);
    setDebouncedAmbang(clamped);
  }, [initialAmbang]);

  // Debounce slider 250ms agar pergerakan halus tanpa recalculation berat
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedAmbang(sliderAmbang);
    }, 250);
    return () => clearTimeout(timer);
  }, [sliderAmbang]);

  const intervalResult = useMemo(
    () => computeKktpIntervals(debouncedAmbang),
    [debouncedAmbang]
  );

  const scoreClassification = useMemo(
    () => classifyKktpScore(testScore, debouncedAmbang),
    [testScore, debouncedAmbang]
  );

  return (
    <div
      className={`rounded-3xl border shadow-xs ${
        isInklusiVariant
          ? 'border-teal-200 bg-gradient-to-br from-teal-50/70 via-white to-amber-50/50'
          : 'border-amber-200 bg-gradient-to-br from-amber-50/70 via-white to-emerald-50/40'
      } ${compact ? 'p-4 space-y-3' : 'p-5 sm:p-6 space-y-4'}`}
    >
      <div
        className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b pb-3 ${
          isInklusiVariant ? 'border-teal-200/70' : 'border-amber-200/70'
        }`}
      >
        <div>
          <span
            className={`text-[11px] font-bold uppercase tracking-wide ${
              isInklusiVariant ? 'text-teal-800' : 'text-amber-800'
            }`}
          >
            {isInklusiVariant
              ? 'Simulator KKTP Inklusi / PDBK • Terhubung ke Nilai & e-Rapor'
              : 'Simulator Interval KKTP • Geser Ambang, Lihat Kategorinya'}
          </span>
          <h3 className="font-display font-black text-base text-slate-900 flex items-center gap-2 mt-0.5">
            <Sliders className={`w-4 h-4 ${isInklusiVariant ? 'text-teal-600' : 'text-amber-600'}`} />
            <span>
              {isInklusiVariant ? 'Kalkulator KKTP Inklusi' : 'Kalkulator Interval Ketuntasan'}{' '}
              {subjectLabel ? `(${subjectLabel})` : 'Kurikulum Merdeka'}
            </span>
          </h3>
          <p className="text-xs text-slate-600 mt-0.5">
            Rumus interval baku: <span className="font-mono font-bold text-slate-900">i = (100 − {debouncedAmbang}) / 3 = {intervalResult.intervalLabel}</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div
            className={`px-3.5 py-2 rounded-2xl bg-white border shadow-2xs flex items-center gap-2 ${
              isInklusiVariant ? 'border-teal-300' : 'border-amber-300'
            }`}
          >
            <span className="text-[11px] font-bold text-slate-600">
              {isInklusiVariant ? 'Ambang Inklusi:' : 'Ambang KKTP:'}
            </span>
            <input
              type="number"
              min={40}
              max={97}
              disabled={readOnly}
              value={sliderAmbang}
              onChange={(e) => setSliderAmbang(clampKktpAmbang(Number(e.target.value)))}
              className={`w-16 text-center px-2 py-1 rounded-lg border font-mono font-black text-sm outline-none ${
                isInklusiVariant
                  ? 'border-teal-300 text-teal-900 bg-teal-50/60'
                  : 'border-amber-300 text-amber-900 bg-amber-50/60'
              }`}
            />
          </div>

          {onApplyAmbang && !readOnly && (
            <button
              type="button"
              onClick={() => onApplyAmbang(sliderAmbang)}
              className={`px-4 py-2 rounded-xl text-white font-display font-black text-xs cursor-pointer shadow-xs transition ${
                isInklusiVariant
                  ? 'bg-teal-600 hover:bg-teal-700'
                  : 'bg-amber-600 hover:bg-amber-700'
              }`}
            >
              {applyButtonLabel || 'Terapkan ke Mapel Ini'}
            </button>
          )}

          {onApplyAllSubjects && !readOnly && (
            <button
              type="button"
              onClick={() => onApplyAllSubjects(sliderAmbang)}
              className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-900 text-white font-display font-black text-xs cursor-pointer shadow-xs transition"
            >
              {applyAllButtonLabel || 'Terapkan ke Semua Mapel'}
            </button>
          )}
        </div>
      </div>

      {/* Slider Control */}
      <div className="space-y-1.5 bg-white p-3.5 rounded-2xl border border-slate-200">
        <div className="flex items-center justify-between text-xs font-bold text-slate-700">
          <span>Geser Ambang Ketuntasan (40 – 97):</span>
          <span className="font-mono text-amber-800 font-black">
            Target Tuntas ≥ {sliderAmbang} (Interval i = {intervalResult.intervalLabel})
          </span>
        </div>
        <input
          type="range"
          min={40}
          max={97}
          step={1}
          disabled={readOnly}
          value={sliderAmbang}
          onChange={(e) => setSliderAmbang(clampKktpAmbang(Number(e.target.value)))}
          className="w-full accent-amber-600 cursor-pointer h-2.5 bg-slate-200 rounded-lg"
        />
        <div className="flex justify-between text-[10px] font-mono text-slate-500">
          <span>40</span>
          <span>60</span>
          <span>70</span>
          <span>75</span>
          <span>76</span>
          <span>80</span>
          <span>90</span>
          <span>97</span>
        </div>
      </div>

      {/* 4 Category Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {intervalResult.brackets.map((br) => (
          <div
            key={br.code}
            className={`p-3.5 rounded-2xl border transition ${br.cardClass} ${
              scoreClassification.bracket.code === br.code ? 'ring-2 ring-slate-900 shadow-sm' : ''
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className={`px-2 py-0.5 rounded-md border text-[10px] font-black uppercase ${br.badgeClass}`}>
                {br.code} • {br.isTuntas ? 'Tuntas' : 'Belum Tuntas'}
              </span>
              <span className="font-mono font-black text-sm tabular-nums">
                {br.min} – {br.max}
              </span>
            </div>
            <div className="font-display font-black text-xs mt-2">{br.label}</div>
            {!compact && (
              <p className="text-[11px] opacity-85 mt-1 leading-snug">{br.description}</p>
            )}
          </div>
        ))}
      </div>

      {/* Live Student Score Simulator */}
      <div className="bg-white p-3.5 rounded-2xl border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 flex-wrap">
          <Sparkles className="w-4 h-4 text-indigo-600 shrink-0" />
          <label className="text-xs font-bold text-slate-700">Simulasi Cek Skor Siswa (0–100):</label>
          <input
            type="number"
            min={0}
            max={100}
            value={testScore}
            onChange={(e) => {
              const v = Number(e.target.value);
              setTestScore(Number.isFinite(v) ? Math.max(0, Math.min(100, v)) : 0);
            }}
            className="w-20 text-center px-2.5 py-1.5 rounded-xl border-2 border-indigo-300 font-mono font-black text-sm text-indigo-950 outline-none"
          />
          <input
            type="range"
            min={0}
            max={100}
            value={testScore}
            onChange={(e) => setTestScore(Number(e.target.value))}
            className="w-32 accent-indigo-600 cursor-pointer"
          />
        </div>

        <div className="flex items-center gap-2">
          {scoreClassification.bracket.isTuntas ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
          )}
          <span className={`px-3 py-1 rounded-xl border text-xs font-black ${scoreClassification.bracket.badgeClass}`}>
            Nilai {testScore} → {scoreClassification.bracket.code}: {scoreClassification.bracket.label} ({scoreClassification.bracket.min}–{scoreClassification.bracket.max})
          </span>
        </div>
      </div>
    </div>
  );
};

export default KKTPIntervalSimulator;
