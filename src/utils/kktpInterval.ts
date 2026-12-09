export type KktpCategoryCode = 'PI' | 'C' | 'B' | 'SB';

export interface KktpIntervalBracket {
  code: KktpCategoryCode;
  shortLabel: string;
  label: string;
  min: number;
  max: number;
  isTuntas: boolean;
  description: string;
  badgeClass: string;
  cardClass: string;
}

export interface KktpIntervalResult {
  ambang: number;
  intervalWidth: number;
  intervalLabel: string;
  brackets: KktpIntervalBracket[];
}

export function clampKktpAmbang(value: number): number {
  if (!Number.isFinite(value)) return 75;
  return Math.max(40, Math.min(97, Math.round(value)));
}

/**
 * Menghitung interval KKTP resmi menggunakan rumus i = (100 - ambang) / 3.
 * Contoh ambang 76 -> i = 8 ->
 *  - PI (Perlu Intervensi): 0 - 75 (Belum Tuntas)
 *  - C (Cukup): 76 - 83 (Tuntas)
 *  - B (Baik): 84 - 91 (Tuntas)
 *  - SB (Sangat Baik): 92 - 100 (Tuntas)
 */
export function computeKktpIntervals(rawAmbang: number): KktpIntervalResult {
  const ambang = clampKktpAmbang(rawAmbang);
  const rawI = (100 - ambang) / 3;
  const intervalLabel = Number.isInteger(rawI) ? `${rawI}` : rawI.toFixed(2);

  const cEndRaw = Math.round(ambang + rawI) - 1;
  const cMax = Math.max(ambang, Math.min(98, cEndRaw));
  const bMin = cMax + 1;
  const bEndRaw = Math.round(ambang + rawI * 2) - 1;
  const bMax = Math.max(bMin, Math.min(99, bEndRaw));
  const sbMin = Math.min(100, bMax + 1);

  const brackets: KktpIntervalBracket[] = [
    {
      code: 'PI',
      shortLabel: 'PI (Belum Tuntas)',
      label: 'Perlu Intervensi / Bimbingan',
      min: 0,
      max: Math.max(0, ambang - 1),
      isTuntas: false,
      description: 'Belum mencapai KKTP; perlu remedial atau pendampingan khusus pada TP prioritas.',
      badgeClass: 'bg-rose-100 text-rose-800 border-rose-300',
      cardClass: 'bg-rose-50/70 border-rose-200 text-rose-950',
    },
    {
      code: 'C',
      shortLabel: 'C (Tuntas)',
      label: 'Cukup (Tuntas Minimal)',
      min: ambang,
      max: cMax,
      isTuntas: true,
      description: 'Sudah mencapai ketuntasan minimal; perlu penguatan pemahaman konsep lanjutan.',
      badgeClass: 'bg-amber-100 text-amber-900 border-amber-300',
      cardClass: 'bg-amber-50/70 border-amber-200 text-amber-950',
    },
    {
      code: 'B',
      shortLabel: 'B (Tuntas)',
      label: 'Baik (Tuntas Optimal)',
      min: bMin,
      max: bMax,
      isTuntas: true,
      description: 'Menunjukkan penguasaan kompetensi yang baik dan konsisten pada sebagian besar TP.',
      badgeClass: 'bg-sky-100 text-sky-900 border-sky-300',
      cardClass: 'bg-sky-50/70 border-sky-200 text-sky-950',
    },
    {
      code: 'SB',
      shortLabel: 'SB (Tuntas)',
      label: 'Sangat Baik (Mahir)',
      min: sbMin,
      max: 100,
      isTuntas: true,
      description: 'Menunjukkan penguasaan sangat mahir, bernalar kritis, dan siap pengayaan.',
      badgeClass: 'bg-emerald-100 text-emerald-900 border-emerald-300',
      cardClass: 'bg-emerald-50/70 border-emerald-200 text-emerald-950',
    },
  ];

  return {
    ambang,
    intervalWidth: rawI,
    intervalLabel,
    brackets,
  };
}

export function classifyKktpScore(
  score: number,
  rawAmbang: number
): {
  bracket: KktpIntervalBracket;
  intervals: KktpIntervalResult;
} {
  const intervals = computeKktpIntervals(rawAmbang);
  const safeScore = Number.isFinite(score) ? Math.max(0, Math.min(100, score)) : 0;
  const [pi, c, b, sb] = intervals.brackets;

  if (safeScore < intervals.ambang) {
    return { bracket: pi, intervals };
  }
  if (safeScore < b.min) {
    return { bracket: c, intervals };
  }
  if (safeScore < sb.min) {
    return { bracket: b, intervals };
  }
  return { bracket: sb, intervals };
}
