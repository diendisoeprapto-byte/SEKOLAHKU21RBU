import React from 'react';
import { RefreshCw, Clock, Database } from 'lucide-react';

export interface RefreshStatusBarProps {
  /** Fungsi refresh manual saat tombol "Segarkan Data" diklik. */
  onRefresh: () => void | Promise<void>;
  /** Status memuat agar ikon berputar dan tombol dinonaktifkan sementara. */
  isRefreshing: boolean;
  /** Waktu pembaruan terakhir format `HH:mm`. */
  lastUpdated?: string;
  /** Label badge singkat sesuai kategori menu (mis. "Auto-Refresh 10 Menit", "Cache Lokal"). */
  badgeLabel?: string;
  /** Tema warna badge status. */
  badgeTone?: 'emerald' | 'sky' | 'amber' | 'slate';
  /** Teks tombol kustom (default: "Segarkan Data"). */
  buttonLabel?: string;
  /** Tampilan lebih ringkas untuk header yang padat. */
  compact?: boolean;
  className?: string;
}

const BADGE_STYLES: Record<NonNullable<RefreshStatusBarProps['badgeTone']>, string> = {
  emerald: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  sky: 'bg-sky-50 text-sky-700 border-sky-200',
  amber: 'bg-amber-50 text-amber-700 border-amber-200',
  slate: 'bg-slate-100 text-slate-600 border-slate-200',
};

const DOT_STYLES: Record<NonNullable<RefreshStatusBarProps['badgeTone']>, string> = {
  emerald: 'bg-emerald-500',
  sky: 'bg-sky-500',
  amber: 'bg-amber-500',
  slate: 'bg-slate-400',
};

export const RefreshStatusBar: React.FC<RefreshStatusBarProps> = ({
  onRefresh,
  isRefreshing,
  lastUpdated,
  badgeLabel = 'Auto-Refresh 10 Menit',
  badgeTone = 'emerald',
  buttonLabel = 'Segarkan Data',
  compact = false,
  className = '',
}) => {
  return (
    <div
      className={`flex flex-wrap items-center gap-2 ${className}`}
    >
      {badgeLabel && (
        <span
          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-bold tracking-tight ${BADGE_STYLES[badgeTone]}`}
        >
          {badgeTone === 'slate' ? (
            <Database className="w-3 h-3 shrink-0" />
          ) : (
            <span
              className={`h-1.5 w-1.5 rounded-full ${DOT_STYLES[badgeTone]} ${
                isRefreshing ? 'animate-pulse' : ''
              }`}
            />
          )}
          {badgeLabel}
        </span>
      )}

      {lastUpdated && (
        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500">
          <Clock className="w-3 h-3 shrink-0 text-slate-400" />
          Diperbarui {lastUpdated}
        </span>
      )}

      <button
        type="button"
        onClick={() => {
          void onRefresh();
        }}
        disabled={isRefreshing}
        className={`inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white font-bold text-slate-700 shadow-xs transition hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700 active:scale-95 disabled:cursor-not-allowed disabled:opacity-60 cursor-pointer ${
          compact ? 'px-2.5 py-1 text-[11px]' : 'px-3 py-1.5 text-xs'
        }`}
        title="Ambil data terbaru dari Firebase Firestore"
      >
        <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${isRefreshing ? 'animate-spin text-indigo-600' : ''}`} />
        <span>{isRefreshing ? 'Menyegarkan...' : buttonLabel}</span>
      </button>
    </div>
  );
};
