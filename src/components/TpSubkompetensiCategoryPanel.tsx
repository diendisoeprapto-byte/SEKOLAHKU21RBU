import React, { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  FileSpreadsheet,
  Filter,
  Search,
  Target,
  Users,
} from 'lucide-react';
import { KktpCategoryCode, computeKktpIntervals } from '../utils/kktpInterval';

export interface TpSubkompetensiCategoryItem {
  key: string;
  kode: string;
  deskripsi: string;
  secondaryLabel?: string; // e.g., Mapel (TKA) or Sumber TP (CBT)
  kompetensiInduk?: string;
  questionNumberLabels: string[];
  questionCount: number;
  avgPercent: number;
  tuntasCount: number;
  belumTuntasCount: number;
  evaluatedStudentCount: number;
  categoryCode: KktpCategoryCode | 'BELUM';
  countsByCategory: Record<KktpCategoryCode, number>;
  kurangStudents: Array<{
    studentId: string;
    nama: string;
    kelas: string;
    score: number;
    ambangKktp: number;
  }>;
}

interface TpSubkompetensiCategoryPanelProps {
  mode: 'CBT' | 'TKA';
  title: string;
  subtitle: string;
  kkm: number;
  items: TpSubkompetensiCategoryItem[];
  totalQuestions: number;
  unmappedCount?: number;
  onExportExcel?: () => void;
  scopeMode?: 'paket' | 'all_semester';
  onChangeScopeMode?: (next: 'paket' | 'all_semester') => void;
}

type CategoryFilter = 'all' | KktpCategoryCode | 'BELUM';

interface CategoryVisualMeta {
  code: KktpCategoryCode;
  name: string;
  colorName: string;
  filterActiveClass: string;
  filterIdleClass: string;
  columnHeaderClass: string;
  columnBodyClass: string;
  chipClass: string;
  badgeClass: string;
  barClass: string;
  dotClass: string;
}

const CATEGORY_VISUALS: CategoryVisualMeta[] = [
  {
    code: 'PI',
    name: 'Kurang',
    colorName: 'Merah',
    filterActiveClass: 'bg-red-600 text-white border-red-600 shadow-xs',
    filterIdleClass:
      'bg-white text-slate-800 border-slate-200 hover:border-red-400 hover:bg-red-50/70',
    columnHeaderClass: 'bg-red-600 text-white',
    columnBodyClass: 'bg-red-50/50 border-red-200',
    chipClass: 'bg-white text-red-900 border-red-300 hover:bg-red-100',
    badgeClass: 'bg-red-600 text-white border-red-700',
    barClass: 'bg-red-600',
    dotClass: 'bg-red-600',
  },
  {
    code: 'C',
    name: 'Cukup',
    colorName: 'Kuning',
    filterActiveClass: 'bg-yellow-400 text-slate-950 border-yellow-500 shadow-xs',
    filterIdleClass:
      'bg-white text-slate-800 border-slate-200 hover:border-yellow-500 hover:bg-yellow-50/80',
    columnHeaderClass: 'bg-yellow-400 text-slate-950',
    columnBodyClass: 'bg-yellow-50/60 border-yellow-300',
    chipClass: 'bg-white text-yellow-950 border-yellow-400 hover:bg-yellow-100',
    badgeClass: 'bg-yellow-400 text-slate-950 border-yellow-500',
    barClass: 'bg-yellow-400',
    dotClass: 'bg-yellow-400',
  },
  {
    code: 'B',
    name: 'Baik',
    colorName: 'Biru',
    filterActiveClass: 'bg-blue-600 text-white border-blue-600 shadow-xs',
    filterIdleClass:
      'bg-white text-slate-800 border-slate-200 hover:border-blue-400 hover:bg-blue-50/70',
    columnHeaderClass: 'bg-blue-600 text-white',
    columnBodyClass: 'bg-blue-50/50 border-blue-200',
    chipClass: 'bg-white text-blue-900 border-blue-300 hover:bg-blue-100',
    badgeClass: 'bg-blue-600 text-white border-blue-700',
    barClass: 'bg-blue-600',
    dotClass: 'bg-blue-600',
  },
  {
    code: 'SB',
    name: 'Sangat Baik',
    colorName: 'Hijau',
    filterActiveClass: 'bg-emerald-600 text-white border-emerald-600 shadow-xs',
    filterIdleClass:
      'bg-white text-slate-800 border-slate-200 hover:border-emerald-400 hover:bg-emerald-50/70',
    columnHeaderClass: 'bg-emerald-600 text-white',
    columnBodyClass: 'bg-emerald-50/50 border-emerald-200',
    chipClass: 'bg-white text-emerald-900 border-emerald-300 hover:bg-emerald-100',
    badgeClass: 'bg-emerald-600 text-white border-emerald-700',
    barClass: 'bg-emerald-600',
    dotClass: 'bg-emerald-600',
  },
];

export const TpSubkompetensiCategoryPanel: React.FC<TpSubkompetensiCategoryPanelProps> = ({
  mode,
  title,
  subtitle,
  kkm,
  items,
  totalQuestions,
  unmappedCount = 0,
  onExportExcel,
  scopeMode,
  onChangeScopeMode,
}) => {
  const [selectedCategory, setSelectedCategory] = useState<CategoryFilter>('all');
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [expandedRowKeys, setExpandedRowKeys] = useState<Record<string, boolean>>({});

  const intervals = useMemo(() => computeKktpIntervals(kkm), [kkm]);

  const countsByBucket = useMemo(() => {
    const counts: Record<KktpCategoryCode | 'BELUM', number> = {
      PI: 0,
      C: 0,
      B: 0,
      SB: 0,
      BELUM: 0,
    };
    items.forEach((item) => {
      counts[item.categoryCode] += 1;
    });
    return counts;
  }, [items]);

  const groupedByCategory = useMemo(() => {
    const map: Record<KktpCategoryCode | 'BELUM', TpSubkompetensiCategoryItem[]> = {
      PI: [],
      C: [],
      B: [],
      SB: [],
      BELUM: [],
    };
    items.forEach((item) => {
      map[item.categoryCode].push(item);
    });
    return map;
  }, [items]);

  const filteredItems = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return items.filter((item) => {
      if (selectedCategory !== 'all' && item.categoryCode !== selectedCategory) {
        return false;
      }
      if (!q) return true;
      return (
        item.kode.toLowerCase().includes(q) ||
        item.deskripsi.toLowerCase().includes(q) ||
        (item.secondaryLabel || '').toLowerCase().includes(q) ||
        (item.kompetensiInduk || '').toLowerCase().includes(q)
      );
    });
  }, [items, selectedCategory, searchTerm]);

  const toggleExpand = (key: string) => {
    setExpandedRowKeys((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const visualByCode = (code: KktpCategoryCode | 'BELUM') =>
    CATEGORY_VISUALS.find((v) => v.code === code) || null;

  const unitLabel = mode === 'TKA' ? 'Subkompetensi / TP' : 'TP';

  return (
    <div className="space-y-5">
      {/* Header & Controls */}
      <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="space-y-1 min-w-0">
          <h3 className="font-display font-black text-sm text-slate-900 flex items-center gap-2">
            <Target className="w-4 h-4 text-slate-700 shrink-0" />
            <span>{title}</span>
          </h3>
          <p className="text-[11px] text-slate-600 leading-relaxed">{subtitle}</p>
        </div>

        <div className="no-print flex flex-wrap items-center gap-2 shrink-0">
          {scopeMode && onChangeScopeMode && (
            <div className="inline-flex rounded-xl bg-white border border-slate-200 p-1 text-[11px] font-bold">
              <button
                type="button"
                onClick={() => onChangeScopeMode('paket')}
                className={`px-2.5 py-1 rounded-lg transition cursor-pointer whitespace-nowrap ${
                  scopeMode === 'paket'
                    ? 'bg-emerald-600 text-white font-black'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Paket Terpilih
              </button>
              <button
                type="button"
                onClick={() => onChangeScopeMode('all_semester')}
                className={`px-2.5 py-1 rounded-lg transition cursor-pointer whitespace-nowrap ${
                  scopeMode === 'all_semester'
                    ? 'bg-emerald-600 text-white font-black'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Semua CBT Semester Ini
              </button>
            </div>
          )}

          {onExportExcel && (
            <button
              type="button"
              disabled={items.length === 0}
              onClick={onExportExcel}
              className="px-3 py-2 rounded-xl bg-white hover:bg-emerald-50 disabled:opacity-45 text-emerald-800 border border-emerald-300 font-display font-black text-xs inline-flex items-center gap-1.5 cursor-pointer transition whitespace-nowrap"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
              <span>Ekspor Excel</span>
            </button>
          )}
        </div>
      </div>

      {items.length === 0 ? (
        <div className="p-8 rounded-2xl border border-dashed border-slate-300 bg-slate-50/70 text-center space-y-1.5">
          <p className="font-display font-black text-sm text-slate-800">
            Belum ada butir soal dengan pemetaan {unitLabel} untuk filter ini
          </p>
          <p className="text-xs text-slate-500 max-w-xl mx-auto">
            Pastikan paket ujian yang dipilih memiliki butir soal {mode} agar klasifikasi kategori Kurang, Cukup, Baik, dan Sangat Baik dapat ditampilkan otomatis.
          </p>
        </div>
      ) : (
        <>
          {unmappedCount > 0 && (
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
              Terdapat <strong>{unmappedCount}</strong> dari <strong>{totalQuestions}</strong> butir soal yang belum memiliki kode {unitLabel} spesifik sehingga dikelompokkan sementara sebagai Umum.
            </div>
          )}

          {/* 4-Category KKTP Color Legend & Interactive Filter Cards */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
              <span className="font-bold inline-flex items-center gap-1.5">
                <Filter className="w-3.5 h-3.5 text-slate-500" />
                <span>Filter Kategori Warna KKTP (KKM {intervals.ambang}):</span>
              </span>
              {selectedCategory !== 'all' && (
                <button
                  type="button"
                  onClick={() => setSelectedCategory('all')}
                  className="text-xs font-bold text-slate-700 hover:text-slate-950 underline cursor-pointer"
                >
                  Tampilkan Semua ({items.length})
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
              <button
                type="button"
                onClick={() => setSelectedCategory('all')}
                className={`p-3 rounded-2xl border text-left transition cursor-pointer ${
                  selectedCategory === 'all'
                    ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
                    : 'bg-white text-slate-800 border-slate-200 hover:bg-slate-50'
                }`}
              >
                <div className="text-[11px] font-bold opacity-80">Semua {unitLabel}</div>
                <div className="text-xl font-display font-black tabular-nums mt-0.5">
                  {items.length}
                </div>
                <div className="text-[10px] opacity-75 tabular-nums">
                  {totalQuestions} Butir Soal
                </div>
              </button>

              {CATEGORY_VISUALS.map((cat) => {
                const bracket = intervals.brackets.find((b) => b.code === cat.code);
                const count = countsByBucket[cat.code];
                const isSelected = selectedCategory === cat.code;
                return (
                  <button
                    key={cat.code}
                    type="button"
                    onClick={() =>
                      setSelectedCategory((prev) => (prev === cat.code ? 'all' : cat.code))
                    }
                    className={`p-3 rounded-2xl border text-left transition cursor-pointer ${
                      isSelected ? cat.filterActiveClass : cat.filterIdleClass
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-black">
                        <span
                          className={`w-2.5 h-2.5 rounded-xs shrink-0 ${
                            isSelected ? 'bg-white/90' : cat.dotClass
                          }`}
                        />
                        <span>{cat.name}</span>
                      </span>
                      <span className="text-[10px] font-bold opacity-80">
                        {cat.colorName}
                      </span>
                    </div>
                    <div className="text-xl font-display font-black tabular-nums mt-0.5">
                      {count}
                    </div>
                    <div className="text-[10px] font-mono tabular-nums opacity-85">
                      Rentang {bracket ? `${bracket.min}–${bracket.max}%` : '-'}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 4-Column Grouping Overview: Mana Saja yang Kurang, Cukup, Baik, Sangat Baik */}
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
            {CATEGORY_VISUALS.map((cat) => {
              const bucketItems = groupedByCategory[cat.code];
              const bracket = intervals.brackets.find((b) => b.code === cat.code);
              return (
                <div
                  key={`col_${cat.code}`}
                  className={`rounded-2xl border overflow-hidden flex flex-col ${cat.columnBodyClass}`}
                >
                  <div
                    className={`px-3.5 py-2.5 flex items-center justify-between gap-2 ${cat.columnHeaderClass}`}
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-display font-black truncate">
                        {cat.name} ({cat.colorName})
                      </div>
                      <div className="text-[10px] font-mono tabular-nums opacity-90">
                        Nilai {bracket ? `${bracket.min}–${bracket.max}%` : '-'}
                      </div>
                    </div>
                    <span className="text-sm font-mono font-black tabular-nums shrink-0">
                      {bucketItems.length}
                    </span>
                  </div>

                  <div className="p-3 space-y-1.5 flex-1">
                    {bucketItems.length === 0 ? (
                      <p className="text-[11px] text-slate-500 py-2">
                        Tidak ada {unitLabel} pada kategori {cat.name.toLowerCase()}.
                      </p>
                    ) : (
                      bucketItems.map((it) => (
                        <button
                          key={`chip_${it.key}`}
                          type="button"
                          onClick={() => {
                            setSelectedCategory(cat.code);
                            setSearchTerm(it.kode);
                          }}
                          title={`${it.kode}: ${it.deskripsi} (${it.avgPercent}%)`}
                          className={`w-full text-left px-2.5 py-2 rounded-xl border text-[11px] transition cursor-pointer flex items-start justify-between gap-2 ${cat.chipClass}`}
                        >
                          <div className="min-w-0 space-y-0.5">
                            <div className="font-mono font-black truncate">
                              {it.kode}
                              {it.secondaryLabel ? ` · ${it.secondaryLabel}` : ''}
                            </div>
                            <div className="text-[10.5px] font-medium line-clamp-2 leading-snug opacity-90">
                              {it.deskripsi}
                            </div>
                          </div>
                          <span className="font-mono font-black tabular-nums shrink-0 text-xs">
                            {it.avgPercent}%
                          </span>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Search & Status Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-[220px] max-w-md">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder={`Cari kode atau deskripsi ${unitLabel}...`}
                className="w-full pl-8 pr-8 py-2 rounded-xl border border-slate-300 bg-white text-xs text-slate-800 outline-none focus:border-slate-500"
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => setSearchTerm('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] font-bold text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  Reset
                </button>
              )}
            </div>

            <div className="flex items-center gap-3 text-[11px] font-semibold text-slate-600 tabular-nums">
              {countsByBucket.BELUM > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    setSelectedCategory((prev) => (prev === 'BELUM' ? 'all' : 'BELUM'))
                  }
                  className={`px-2.5 py-1 rounded-lg border cursor-pointer transition ${
                    selectedCategory === 'BELUM'
                      ? 'bg-slate-800 text-white border-slate-800'
                      : 'bg-slate-100 text-slate-700 border-slate-200 hover:bg-slate-200'
                  }`}
                >
                  Belum Diuji: {countsByBucket.BELUM}
                </button>
              )}
              <span>
                Menampilkan <strong>{filteredItems.length}</strong> dari{' '}
                <strong>{items.length}</strong> {unitLabel}
              </span>
            </div>
          </div>

          {/* Detailed Table */}
          <div className="max-h-[60vh] overflow-auto border border-slate-200 rounded-2xl bg-white">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="sticky top-0 z-10 bg-slate-100 text-slate-800 uppercase font-black border-b border-slate-200 text-[11px]">
                <tr>
                  <th className="p-3 w-10 text-center">No</th>
                  <th className="p-3 w-36">Kode</th>
                  <th className="p-3 min-w-[240px]">Deskripsi {unitLabel}</th>
                  <th className="p-3 w-28">Nomor Soal</th>
                  <th className="p-3 w-40">Capaian Kelas</th>
                  <th className="p-3 w-44 text-center">Sebaran Siswa (K/C/B/SB)</th>
                  <th className="p-3 w-36 text-center">Kategori Warna</th>
                  <th className="p-3 w-28 text-right no-print">Siswa Kurang</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredItems.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="p-8 text-center text-slate-500">
                      Tidak ada {unitLabel} yang cocok dengan pencarian atau filter kategori yang dipilih.
                    </td>
                  </tr>
                ) : (
                  filteredItems.map((item, idx) => {
                    const vis = visualByCode(item.categoryCode);
                    const isExpanded = Boolean(expandedRowKeys[item.key]);
                    const hasStudents = item.evaluatedStudentCount > 0;
                    return (
                      <React.Fragment key={item.key}>
                        <tr className="hover:bg-slate-50/80 transition align-top">
                          <td className="p-3 text-center font-mono font-bold text-slate-500 tabular-nums">
                            {idx + 1}
                          </td>
                          <td className="p-3">
                            <div className="font-mono font-black text-slate-900">
                              {item.kode}
                            </div>
                            {item.secondaryLabel && (
                              <div className="text-[10.5px] font-semibold text-slate-500 mt-0.5">
                                {item.secondaryLabel}
                              </div>
                            )}
                          </td>
                          <td className="p-3 space-y-1">
                            {item.kompetensiInduk && (
                              <div className="text-[10.5px] font-semibold text-slate-500">
                                {item.kompetensiInduk}
                              </div>
                            )}
                            <div className="text-slate-800 font-medium leading-relaxed">
                              {item.deskripsi}
                            </div>
                          </td>
                          <td className="p-3 text-[11px] font-mono text-slate-700">
                            {item.questionNumberLabels.join(', ')}
                            <div className="text-[10px] text-slate-400 font-sans mt-0.5">
                              {item.questionCount} butir
                            </div>
                          </td>
                          <td className="p-3 tabular-nums">
                            {hasStudents ? (
                              <div className="space-y-1.5">
                                <div className="flex items-center justify-between font-mono font-black text-slate-900">
                                  <span>{item.avgPercent}%</span>
                                  <span className="text-[10px] font-sans font-semibold text-slate-500">
                                    {item.tuntasCount}/{item.evaluatedStudentCount} tuntas
                                  </span>
                                </div>
                                <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
                                  <div
                                    className={`h-full rounded-full ${
                                      vis ? vis.barClass : 'bg-slate-400'
                                    }`}
                                    style={{ width: `${Math.min(100, item.avgPercent)}%` }}
                                  />
                                </div>
                              </div>
                            ) : (
                              <span className="text-[11px] text-slate-400 font-medium">
                                Belum ada nilai
                              </span>
                            )}
                          </td>
                          <td className="p-3 text-center font-mono text-[11px] tabular-nums">
                            {hasStudents ? (
                              <div className="inline-flex items-center gap-1.5 font-bold">
                                <span className="text-red-700" title="Kurang (Merah)">
                                  {item.countsByCategory.PI}
                                </span>
                                <span className="text-slate-300">/</span>
                                <span className="text-yellow-800" title="Cukup (Kuning)">
                                  {item.countsByCategory.C}
                                </span>
                                <span className="text-slate-300">/</span>
                                <span className="text-blue-700" title="Baik (Biru)">
                                  {item.countsByCategory.B}
                                </span>
                                <span className="text-slate-300">/</span>
                                <span className="text-emerald-700" title="Sangat Baik (Hijau)">
                                  {item.countsByCategory.SB}
                                </span>
                              </div>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>
                          <td className="p-3 text-center whitespace-nowrap">
                            {vis ? (
                              <span
                                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-black ${vis.badgeClass}`}
                              >
                                <span>{vis.name}</span>
                                <span className="opacity-85 font-semibold">
                                  ({vis.colorName})
                                </span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-100 text-slate-600 text-[11px] font-bold">
                                Belum Diuji
                              </span>
                            )}
                          </td>
                          <td className="p-3 text-right whitespace-nowrap no-print">
                            {item.kurangStudents.length > 0 ? (
                              <button
                                type="button"
                                onClick={() => toggleExpand(item.key)}
                                className="px-2.5 py-1 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-red-800 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer transition tabular-nums"
                              >
                                {isExpanded ? (
                                  <ChevronDown className="w-3.5 h-3.5" />
                                ) : (
                                  <ChevronRight className="w-3.5 h-3.5" />
                                )}
                                <span>{item.kurangStudents.length} Siswa</span>
                              </button>
                            ) : (
                              <span className="text-[11px] text-slate-400 font-medium">
                                {hasStudents ? '0 (Tuntas)' : '—'}
                              </span>
                            )}
                          </td>
                        </tr>
                        {isExpanded && item.kurangStudents.length > 0 && (
                          <tr className="bg-red-50/40">
                            <td colSpan={8} className="px-4 py-3 border-t border-red-100">
                              <div className="space-y-2">
                                <div className="flex items-center gap-1.5 text-[11px] font-black text-red-900">
                                  <Users className="w-3.5 h-3.5 text-red-600" />
                                  <span>
                                    Daftar Siswa Kategori Kurang (Merah) pada {item.kode} ({item.kurangStudents.length} siswa):
                                  </span>
                                </div>
                                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5">
                                  {item.kurangStudents.map((st, sIdx) => (
                                    <div
                                      key={`${item.key}_kurang_${st.studentId}_${sIdx}`}
                                      className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-white border border-red-200 text-[11px]"
                                    >
                                      <span className="font-bold text-slate-800 truncate">
                                        {st.nama} ·{' '}
                                        <span className="font-medium text-slate-500">
                                          {st.kelas}
                                        </span>
                                      </span>
                                      <span className="font-mono font-black text-red-700 tabular-nums shrink-0">
                                        {st.score}% / {st.ambangKktp}
                                      </span>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
};
