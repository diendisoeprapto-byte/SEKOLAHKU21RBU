import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Edit3,
  FileText,
  Image as ImageIcon,
  Layers,
  Loader2,
  Save,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { TKAJenis, TKAQuestion } from '../../types';
import { TKA_JENIS_LIST, TKA_MAPEL_LIST } from '../../data/defaultData';
import {
  TkaDocxParseOutput,
  TkaDocxParsedItem,
  normalizeTkaJenisValue,
  normalizeTkaMapelValue,
  normalizeTkaTipeSoal,
} from '../../utils/tkaDocxImporter';
import { MathRenderer } from '../MathRenderer';
import { QuestionContent } from '../QuestionContent';
import { splitTkaQuestionParts } from '../../utils/tkaSplitContent';

interface TkaDocxPreviewModalProps {
  isOpen: boolean;
  parseResult: TkaDocxParseOutput | null;
  activePaket?: TKAJenis;
  initialBulkPaket?: 'sesuai_file' | TKAJenis;
  isSaving: boolean;
  onClose: () => void;
  onConfirmImport: (selectedItems: TkaDocxParsedItem[]) => Promise<void> | void;
}

const TYPE_STYLE_MAP: Record<1 | 2 | 3 | 4 | 5 | 6, string> = {
  1: 'bg-sky-100 text-sky-900 border-sky-200',
  2: 'bg-indigo-100 text-indigo-900 border-indigo-200',
  3: 'bg-emerald-100 text-emerald-900 border-emerald-200',
  4: 'bg-amber-100 text-amber-900 border-amber-200',
  5: 'bg-purple-100 text-purple-900 border-purple-200',
  6: 'bg-rose-100 text-rose-900 border-rose-200',
};

function revalidateItem(item: TkaDocxParsedItem): TkaDocxParsedItem {
  const q = item.question;
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!String(q.pertanyaan || '').trim()) {
    errors.push('Teks pertanyaan wajib diisi.');
  }

  if (q.tipe === 'pg') {
    if (!Array.isArray(q.opsi) || q.opsi.length < 2) {
      errors.push('Pilihan Ganda minimal membutuhkan 2 opsi.');
    }
    if (!String(q.kunciJawaban || '').trim()) {
      warnings.push('Kunci jawaban Pilihan Ganda belum ditentukan.');
    }
  } else if (q.tipe === 'pg_kompleks') {
    if (!Array.isArray(q.opsi) || q.opsi.length < 2) {
      errors.push('PG Kompleks minimal membutuhkan 2 opsi.');
    }
    if (!Array.isArray(q.kunciJawaban) || q.kunciJawaban.length === 0) {
      warnings.push('Kunci PG Kompleks kosong.');
    }
  } else if (q.tipe === 'isian') {
    if (!String(q.kunciJawaban || '').trim()) {
      errors.push('Kunci jawaban Isian Singkat wajib diisi.');
    }
  } else if (q.tipe === 'benar_salah') {
    const validBs = Array.isArray(q.benarSalahItems)
      ? q.benarSalahItems.filter((it) => String(it?.pernyataan || '').trim())
      : [];
    if (validBs.length === 0) {
      errors.push('Benar/Salah minimal membutuhkan 1 pernyataan.');
    }
  } else if (q.tipe === 'menjodohkan') {
    if (
      !q.menjodohkanData ||
      q.menjodohkanData.kolomKiri.length === 0 ||
      q.menjodohkanData.kolomKanan.length === 0
    ) {
      errors.push('Menjodohkan membutuhkan premis dan respon.');
    }
  } else if (q.tipe === 'uraian') {
    if (!String(q.rubrik || q.kunciJawaban || '').trim()) {
      warnings.push('Rubrik/pedoman penskoran Uraian belum diisi.');
    }
  }

  const metaByTipe: Record<TKAQuestion['tipe'], { badge: 1 | 2 | 3 | 4 | 5 | 6; label: string }> = {
    pg: { badge: 1, label: 'Pilihan Ganda' },
    pg_kompleks: { badge: 2, label: 'Pilihan Ganda Kompleks' },
    isian: { badge: 3, label: 'Isian Singkat' },
    benar_salah: { badge: 4, label: 'Benar/Salah' },
    menjodohkan: { badge: 5, label: 'Menjodohkan' },
    uraian: { badge: 6, label: 'Uraian' },
  };
  const meta = metaByTipe[q.tipe] || metaByTipe.pg;

  return {
    ...item,
    typeBadgeNumber: meta.badge,
    typeLabel: meta.label,
    errors,
    warnings,
  };
}

export const TkaDocxPreviewModal: React.FC<TkaDocxPreviewModalProps> = ({
  isOpen,
  parseResult,
  activePaket,
  initialBulkPaket,
  isSaving,
  onClose,
  onConfirmImport,
}) => {
  const [items, setItems] = useState<TkaDocxParsedItem[]>(() => parseResult?.items || []);
  const [selectedIds, setSelectedIds] = useState<Record<string, boolean>>(() => {
    const map: Record<string, boolean> = {};
    (parseResult?.items || []).forEach((it) => {
      map[it.tempId] = it.errors.length === 0;
    });
    return map;
  });
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [editingTempId, setEditingTempId] = useState<string | null>(null);
  const [bulkPaketMode, setBulkPaketMode] = useState<'sesuai_file' | TKAJenis>(
    initialBulkPaket || 'sesuai_file'
  );

  React.useEffect(() => {
    const mode = initialBulkPaket || 'sesuai_file';
    setBulkPaketMode(mode);
    const rawItems = parseResult?.items || [];
    const next =
      mode === 'sesuai_file'
        ? rawItems
        : rawItems.map((it) =>
            revalidateItem({
              ...it,
              question: {
                ...it.question,
                jenisTka: mode,
              },
            })
          );
    setItems(next);
    const map: Record<string, boolean> = {};
    next.forEach((it) => {
      map[it.tempId] = it.errors.length === 0;
    });
    setSelectedIds(map);
    setTypeFilter('all');
    setEditingTempId(null);
  }, [parseResult, initialBulkPaket]);

  const handleBulkPaketChange = (nextMode: 'sesuai_file' | TKAJenis) => {
    setBulkPaketMode(nextMode);
    setItems((prev) =>
      prev.map((it) => {
        const nextJenis = nextMode === 'sesuai_file' ? it.originalJenisTka || it.question.jenisTka : nextMode;
        return revalidateItem({
          ...it,
          question: {
            ...it.question,
            jenisTka: nextJenis,
          },
        });
      })
    );
  };

  const filteredItems = useMemo(() => {
    if (typeFilter === 'all') return items;
    return items.filter((it) => String(it.typeBadgeNumber) === typeFilter);
  }, [items, typeFilter]);

  const summary = useMemo(() => {
    const selectedValid = items.filter(
      (it) => selectedIds[it.tempId] && it.errors.length === 0
    );
    const errorItems = items.filter((it) => it.errors.length > 0);
    const warningItems = items.filter((it) => it.errors.length === 0 && it.warnings.length > 0);
    return {
      total: items.length,
      selectedValidCount: selectedValid.length,
      selectedValidItems: selectedValid,
      errorCount: errorItems.length,
      warningCount: warningItems.length,
    };
  }, [items, selectedIds]);

  if (!isOpen || !parseResult) return null;

  const updateItem = (tempId: string, updater: (prev: TkaDocxParsedItem) => TkaDocxParsedItem) => {
    setItems((prev) =>
      prev.map((it) => {
        if (it.tempId !== tempId) return it;
        const updated = revalidateItem(updater(it));
        if (updated.errors.length === 0 && !selectedIds[tempId]) {
          setSelectedIds((s) => ({ ...s, [tempId]: true }));
        }
        return updated;
      })
    );
  };

  return (
    <div className="fixed inset-0 z-[1100] bg-slate-950/75 flex items-center justify-center p-3 sm:p-5">
      <div className="bg-white rounded-3xl max-w-5xl w-full max-h-[92vh] flex flex-col shadow-2xl border border-slate-200 overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 sm:py-5 border-b border-slate-200 bg-slate-50 flex items-start justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-indigo-800">
              <FileText className="w-4 h-4 shrink-0" />
              <span>Pratinjau Impor Word (.docx) · 6 Tipe Soal TKA</span>
            </div>
            <h3 className="font-display font-black text-lg sm:text-xl text-slate-900 truncate">
              {parseResult.fileName}
            </h3>
            <p className="text-xs text-slate-600">
              Format terdeteksi: <strong className="text-slate-800">{parseResult.detectedFormat}</strong> ·{' '}
              <span className="tabular-nums">{summary.total}</span> butir terbaca ·{' '}
              <span className="tabular-nums text-emerald-700 font-bold">
                {summary.selectedValidCount} siap masuk Bank Soal
              </span>
              {parseResult.extractedImagesCount > 0 && (
                <> · <span className="tabular-nums font-bold text-indigo-700">{parseResult.extractedImagesCount} gambar tertanam diekstrak</span></>
              )}
              {summary.errorCount > 0 && (
                <> · <span className="tabular-nums font-bold text-rose-700">{summary.errorCount} perlu dilengkapi</span></>
              )}
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={isSaving}
            className="p-2 rounded-xl text-slate-500 hover:text-slate-900 hover:bg-slate-200/70 transition cursor-pointer shrink-0"
            aria-label="Tutup pratinjau"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Paket Soal Tujuan Bar */}
        <div className="px-6 py-2.5 border-b border-indigo-100 bg-indigo-50/70 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-display font-black text-indigo-950">
              Paket Soal Tujuan Impor:
            </span>
            <select
              value={bulkPaketMode}
              onChange={(e) => handleBulkPaketChange(e.target.value as 'sesuai_file' | TKAJenis)}
              className="px-3 py-1.5 rounded-xl border border-indigo-300 bg-white text-xs font-extrabold text-indigo-950 outline-none focus:ring-2 focus:ring-indigo-300 cursor-pointer"
            >
              <option value="sesuai_file">Sesuai Tag [PAKET_TKA] di Dokumen</option>
              {TKA_JENIS_LIST.map((p) => (
                <option key={p} value={p}>
                  Sesuaikan Semua ke: {p}
                </option>
              ))}
            </select>
            {activePaket && bulkPaketMode !== activePaket && (
              <button
                type="button"
                onClick={() => handleBulkPaketChange(activePaket)}
                className="px-3 py-1.5 rounded-xl bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-extrabold cursor-pointer transition"
              >
                Samakan ke {activePaket}
              </button>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold text-indigo-900">
            {Array.from(new Set(items.map((it) => it.question.jenisTka))).map((pkt) => {
              const cnt = items.filter((it) => it.question.jenisTka === pkt).length;
              return (
                <span
                  key={pkt}
                  className="px-2.5 py-0.5 rounded-lg bg-white border border-indigo-200 tabular-nums"
                >
                  {pkt}: {cnt} soal
                </span>
              );
            })}
          </div>
        </div>

        {/* Filter Bar */}
        <div className="px-6 py-3 border-b border-slate-200 bg-white flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setTypeFilter('all')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold border cursor-pointer transition tabular-nums ${
                typeFilter === 'all'
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
              }`}
            >
              Semua ({items.length})
            </button>
            {[
              { num: 1, label: '1. PG' },
              { num: 2, label: '2. PG Kompleks' },
              { num: 3, label: '3. Isian' },
              { num: 4, label: '4. Benar/Salah' },
              { num: 5, label: '5. Menjodohkan' },
              { num: 6, label: '6. Uraian' },
            ].map((t) => {
              const count = items.filter((it) => it.typeBadgeNumber === t.num).length;
              if (count === 0) return null;
              return (
                <button
                  key={t.num}
                  type="button"
                  onClick={() => setTypeFilter(String(t.num))}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold border cursor-pointer transition tabular-nums ${
                    typeFilter === String(t.num)
                      ? 'bg-indigo-700 text-white border-indigo-700'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {t.label} ({count})
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2 text-xs">
            <button
              type="button"
              onClick={() => {
                const next: Record<string, boolean> = {};
                items.forEach((it) => {
                  next[it.tempId] = it.errors.length === 0;
                });
                setSelectedIds(next);
              }}
              className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold cursor-pointer"
            >
              Pilih Semua Valid
            </button>
            <button
              type="button"
              onClick={() => setSelectedIds({})}
              className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold cursor-pointer"
            >
              Kosongkan Pilihan
            </button>
          </div>
        </div>

        {/* Question List */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-4 bg-slate-50/70">
          {filteredItems.length === 0 && (
            <div className="p-8 rounded-2xl bg-white border border-slate-200 text-center text-sm text-slate-500">
              Tidak ada soal pada filter tipe ini.
            </div>
          )}

          {filteredItems.map((item) => {
            const q = item.question;
            const isSelected = Boolean(selectedIds[item.tempId]);
            const isEditing = editingTempId === item.tempId;
            const hasError = item.errors.length > 0;
            const badgeStyle = TYPE_STYLE_MAP[item.typeBadgeNumber];

            return (
              <div
                key={item.tempId}
                className={`rounded-2xl bg-white border p-4 sm:p-5 space-y-3.5 transition ${
                  hasError
                    ? 'border-rose-300'
                    : isSelected
                    ? 'border-indigo-300 shadow-2xs'
                    : 'border-slate-200 opacity-80'
                }`}
              >
                {/* Top Card Row */}
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    <input
                      type="checkbox"
                      checked={isSelected}
                      disabled={hasError}
                      onChange={(e) =>
                        setSelectedIds((prev) => ({
                          ...prev,
                          [item.tempId]: e.target.checked,
                        }))
                      }
                      className="mt-1 w-4 h-4 rounded accent-indigo-700 cursor-pointer shrink-0"
                    />
                    <div className="space-y-1 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-display font-black text-sm text-slate-900 tabular-nums">
                          #{item.sourceIndex}
                        </span>
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-lg border text-[11px] font-display font-black ${badgeStyle}`}
                        >
                          Tipe {item.typeBadgeNumber} · {item.typeLabel}
                        </span>
                        {hasError ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-extrabold text-rose-700">
                            <XCircle className="w-3.5 h-3.5" />
                            <span>Perlu Dilengkapi</span>
                          </span>
                        ) : item.warnings.length > 0 ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-extrabold text-amber-700">
                            <AlertTriangle className="w-3.5 h-3.5" />
                            <span>Peringatan Ringan</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[11px] font-extrabold text-emerald-700">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Lengkap &amp; Siap Simpan</span>
                          </span>
                        )}
                      </div>

                      <p className="text-xs text-slate-600 font-medium leading-relaxed">
                        {q.jenisTka} · {q.mapel} · {item.targetKelas} · Level {q.tingkatKesulitan || 'Sedang'} ({item.levelKognitif}) ·{' '}
                        <span className="tabular-nums font-bold text-slate-800">{q.bobot} Poin</span> ·{' '}
                        <span className="tabular-nums">{item.waktuMenit} Menit</span>
                      </p>

                      {(item.kompetensiTka || item.subKompetensi || item.kodeSubKompetensi) && (
                        <p className="text-[11px] text-slate-500">
                          {item.kodeSubKompetensi && <strong className="text-slate-700">[{item.kodeSubKompetensi}] </strong>}
                          {item.subKompetensi || item.kompetensiTka}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => setEditingTempId(isEditing ? null : item.tempId)}
                      className={`px-3 py-1.5 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition ${
                        isEditing
                          ? 'bg-indigo-700 text-white border-indigo-700'
                          : 'bg-slate-50 hover:bg-slate-100 text-slate-800 border-slate-200'
                      }`}
                    >
                      {isEditing ? <Save className="w-3.5 h-3.5" /> : <Edit3 className="w-3.5 h-3.5" />}
                      <span>{isEditing ? 'Tutup Edit' : 'Edit Cepat'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setItems((prev) => prev.filter((it) => it.tempId !== item.tempId))
                      }
                      className="p-1.5 rounded-xl border border-slate-200 text-slate-500 hover:text-rose-700 hover:border-rose-200 hover:bg-rose-50 cursor-pointer transition"
                      title="Hapus baris ini dari pratinjau"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Validation Alerts */}
                {(item.errors.length > 0 || item.warnings.length > 0) && (
                  <div className="space-y-1">
                    {item.errors.map((err, idx) => (
                      <p key={`err_${idx}`} className="text-xs font-bold text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-1.5">
                        {err}
                      </p>
                    ))}
                    {item.warnings.map((warn, idx) => (
                      <p key={`warn_${idx}`} className="text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-1.5">
                        {warn}
                      </p>
                    ))}
                  </div>
                )}

                {/* Quick Edit Form */}
                {isEditing ? (
                  <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3 text-xs">
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                      <div>
                        <label className="block font-bold text-slate-700 mb-1">Paket TKA</label>
                        <select
                          value={q.jenisTka}
                          onChange={(e) =>
                            updateItem(item.tempId, (prev) => ({
                              ...prev,
                              question: {
                                ...prev.question,
                                jenisTka: normalizeTkaJenisValue(e.target.value, prev.question.jenisTka),
                              },
                            }))
                          }
                          className="w-full px-2.5 py-1.5 rounded-xl border border-slate-300 bg-white font-bold text-slate-800"
                        >
                          {TKA_JENIS_LIST.map((j) => (
                            <option key={j} value={j}>{j}</option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block font-bold text-slate-700 mb-1">Mata Pelajaran</label>
                        <select
                          value={q.mapel}
                          onChange={(e) =>
                            updateItem(item.tempId, (prev) => ({
                              ...prev,
                              question: {
                                ...prev.question,
                                mapel: normalizeTkaMapelValue(e.target.value, prev.question.mapel),
                              },
                            }))
                          }
                          className="w-full px-2.5 py-1.5 rounded-xl border border-slate-300 bg-white font-bold text-slate-800"
                        >
                          {TKA_MAPEL_LIST.map((m) => (
                            <option key={m} value={m}>{m}</option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block font-bold text-slate-700 mb-1">Tipe Soal (1–6)</label>
                        <select
                          value={q.tipe}
                          onChange={(e) => {
                            const nextTipe = normalizeTkaTipeSoal(e.target.value);
                            updateItem(item.tempId, (prev) => {
                              const prevQ = prev.question;
                              if (nextTipe === 'benar_salah') {
                                const existingBs =
                                  Array.isArray(prevQ.benarSalahItems) && prevQ.benarSalahItems.length > 0
                                    ? prevQ.benarSalahItems
                                    : Array.isArray(prevQ.opsi) && prevQ.opsi.length > 0
                                    ? prevQ.opsi.map((op, i) => ({
                                        id: `bs_${i + 1}`,
                                        pernyataan: op,
                                        kunci: 'Benar' as const,
                                      }))
                                    : [{ id: 'bs_1', pernyataan: '', kunci: 'Benar' as const }];
                                return {
                                  ...prev,
                                  question: {
                                    ...prevQ,
                                    tipe: nextTipe,
                                    benarSalahItems: existingBs,
                                    opsi: existingBs.map((b) => b.pernyataan),
                                    kunciJawaban: existingBs
                                      .map((b, i) => `${i + 1}: ${b.kunci}`)
                                      .join(', '),
                                  },
                                };
                              }
                              return {
                                ...prev,
                                question: {
                                  ...prevQ,
                                  tipe: nextTipe,
                                },
                              };
                            });
                          }}
                          className="w-full px-2.5 py-1.5 rounded-xl border border-slate-300 bg-white font-bold text-slate-800"
                        >
                          <option value="pg">1. Pilihan Ganda</option>
                          <option value="pg_kompleks">2. Pilihan Ganda Kompleks</option>
                          <option value="isian">3. Isian Singkat</option>
                          <option value="benar_salah">4. Benar/Salah</option>
                          <option value="menjodohkan">5. Menjodohkan</option>
                          <option value="uraian">6. Uraian</option>
                        </select>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block font-bold text-slate-700 mb-1">Poin</label>
                          <input
                            type="number"
                            min={1}
                            max={100}
                            value={q.bobot}
                            onChange={(e) =>
                              updateItem(item.tempId, (prev) => ({
                                ...prev,
                                question: {
                                  ...prev.question,
                                  bobot: Number(e.target.value) || 10,
                                },
                              }))
                            }
                            className="w-full px-2.5 py-1.5 rounded-xl border border-slate-300 bg-white font-bold text-slate-900 tabular-nums"
                          />
                        </div>
                        <div>
                          <label className="block font-bold text-slate-700 mb-1">Level</label>
                          <select
                            value={q.tingkatKesulitan || 'Sedang'}
                            onChange={(e) =>
                              updateItem(item.tempId, (prev) => ({
                                ...prev,
                                question: {
                                  ...prev.question,
                                  tingkatKesulitan: e.target.value as 'Mudah' | 'Sedang' | 'Sulit',
                                },
                              }))
                            }
                            className="w-full px-2 py-1.5 rounded-xl border border-slate-300 bg-white font-bold text-slate-800"
                          >
                            <option value="Mudah">Mudah</option>
                            <option value="Sedang">Sedang</option>
                            <option value="Sulit">Sulit</option>
                          </select>
                        </div>
                      </div>
                    </div>

                    <div>
                      <label className="block font-bold text-slate-700 mb-1">Judul Bacaan (Opsional)</label>
                      <input
                        type="text"
                        value={q.judulTeks || ''}
                        onChange={(e) =>
                          updateItem(item.tempId, (prev) => ({
                            ...prev,
                            question: {
                              ...prev.question,
                              judulTeks: e.target.value || undefined,
                            },
                          }))
                        }
                        className="w-full px-3 py-1.5 rounded-xl border border-slate-300 bg-white text-slate-900"
                      />
                    </div>

                    <div>
                      <label className="block font-bold text-slate-700 mb-1">Pertanyaan</label>
                      <textarea
                        rows={3}
                        value={q.pertanyaan}
                        onChange={(e) =>
                          updateItem(item.tempId, (prev) => ({
                            ...prev,
                            question: {
                              ...prev.question,
                              pertanyaan: e.target.value,
                            },
                          }))
                        }
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-slate-900"
                      />
                    </div>

                    {(q.tipe === 'pg' || q.tipe === 'pg_kompleks') && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {['A', 'B', 'C', 'D', 'E'].map((letter, idx) => (
                          <div key={letter}>
                            <label className="block font-bold text-slate-700 mb-0.5">
                              Opsi {letter}
                            </label>
                            <input
                              type="text"
                              value={q.opsi?.[idx] || ''}
                              onChange={(e) => {
                                const nextOpsi = [...(q.opsi || [])];
                                nextOpsi[idx] = e.target.value;
                                updateItem(item.tempId, (prev) => ({
                                  ...prev,
                                  question: {
                                    ...prev.question,
                                    opsi: nextOpsi.filter((v, i) => v.trim() || i < 2),
                                  },
                                }));
                              }}
                              className="w-full px-2.5 py-1.5 rounded-xl border border-slate-300 bg-white text-slate-900"
                            />
                          </div>
                        ))}
                      </div>
                    )}

                    {q.tipe === 'benar_salah' && (
                      <div className="space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <label className="block font-bold text-slate-700">
                            Daftar Pernyataan &amp; Kunci Benar/Salah
                          </label>
                          <button
                            type="button"
                            onClick={() => {
                              const currentBs = Array.isArray(q.benarSalahItems) ? q.benarSalahItems : [];
                              const nextBs = [
                                ...currentBs,
                                {
                                  id: `bs_${currentBs.length + 1}`,
                                  pernyataan: '',
                                  kunci: 'Benar' as const,
                                },
                              ];
                              updateItem(item.tempId, (prev) => ({
                                ...prev,
                                question: {
                                  ...prev.question,
                                  benarSalahItems: nextBs,
                                  opsi: nextBs.map((b) => b.pernyataan),
                                  kunciJawaban: nextBs
                                    .map((b, i) => `${i + 1}: ${b.kunci}`)
                                    .join(', '),
                                },
                              }));
                            }}
                            className="px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 font-bold cursor-pointer transition"
                          >
                            + Tambah Pernyataan
                          </button>
                        </div>

                        {(q.benarSalahItems || []).map((bs, bsIdx) => {
                          const syncBs = (nextBs: NonNullable<TKAQuestion['benarSalahItems']>) => {
                            updateItem(item.tempId, (prev) => ({
                              ...prev,
                              question: {
                                ...prev.question,
                                benarSalahItems: nextBs,
                                opsi: nextBs.map((b) => b.pernyataan),
                                kunciJawaban: nextBs
                                  .map((b, i) => `${i + 1}: ${b.kunci}`)
                                  .join(', '),
                              },
                            }));
                          };

                          return (
                            <div
                              key={bs.id || bsIdx}
                              className="p-2.5 rounded-xl bg-white border border-slate-200 flex flex-col sm:flex-row sm:items-center gap-2"
                            >
                              <span className="font-mono font-black text-slate-500 shrink-0 tabular-nums">
                                {bsIdx + 1}.
                              </span>
                              <input
                                type="text"
                                value={bs.pernyataan}
                                placeholder={`Tulis pernyataan ke-${bsIdx + 1}...`}
                                onChange={(e) => {
                                  const nextBs = [...(q.benarSalahItems || [])];
                                  nextBs[bsIdx] = { ...bs, pernyataan: e.target.value };
                                  syncBs(nextBs);
                                }}
                                className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-900"
                              />
                              <div className="flex items-center gap-1.5 shrink-0">
                                {(['Benar', 'Salah'] as const).map((choice) => (
                                  <button
                                    key={choice}
                                    type="button"
                                    onClick={() => {
                                      const nextBs = [...(q.benarSalahItems || [])];
                                      nextBs[bsIdx] = { ...bs, kunci: choice };
                                      syncBs(nextBs);
                                    }}
                                    className={`px-2.5 py-1 rounded-lg border font-extrabold cursor-pointer transition ${
                                      bs.kunci === choice
                                        ? choice === 'Benar'
                                          ? 'bg-emerald-600 text-white border-emerald-600'
                                          : 'bg-rose-600 text-white border-rose-600'
                                        : 'bg-slate-50 text-slate-600 border-slate-300 hover:bg-slate-100'
                                    }`}
                                  >
                                    {choice}
                                  </button>
                                ))}
                                {(q.benarSalahItems || []).length > 1 && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const nextBs = (q.benarSalahItems || []).filter(
                                        (_, i) => i !== bsIdx
                                      );
                                      syncBs(nextBs);
                                    }}
                                    className="p-1.5 rounded-lg text-slate-400 hover:text-rose-700 hover:bg-rose-50 cursor-pointer transition"
                                    title="Hapus pernyataan"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {q.tipe !== 'benar_salah' && (
                      <div>
                        <label className="block font-bold text-slate-700 mb-1">
                          {q.tipe === 'uraian'
                            ? 'Rubrik / Pedoman Penskoran Uraian'
                            : q.tipe === 'pg_kompleks'
                            ? 'Kunci Jawaban (pisahkan koma, misal: A, B, D)'
                            : q.tipe === 'isian'
                            ? 'Kunci Jawaban (pisahkan alternatif dengan tanda | )'
                            : 'Kunci Jawaban'}
                        </label>
                        <input
                          type="text"
                          value={
                            Array.isArray(q.kunciJawaban)
                              ? q.kunciJawaban.join(', ')
                              : String(q.kunciJawaban || '')
                          }
                          onChange={(e) => {
                            const raw = e.target.value;
                            const nextVal =
                              q.tipe === 'pg_kompleks'
                                ? raw
                                    .toUpperCase()
                                    .split(/[,;\s]+/)
                                    .map((s) => s.replace(/[^A-E]/g, ''))
                                    .filter(Boolean)
                                : raw;
                            updateItem(item.tempId, (prev) => ({
                              ...prev,
                              question: {
                                ...prev.question,
                                kunciJawaban: nextVal,
                                ...(q.tipe === 'uraian' ? { rubrik: raw } : {}),
                              },
                            }));
                          }}
                          className="w-full px-3 py-1.5 rounded-xl border border-slate-300 bg-white font-bold text-slate-900"
                        />
                      </div>
                    )}
                  </div>
                ) : (
                  /* Read-Only Preview Body (Split Layout: Gambar & Bacaan di Kiri, Pertanyaan & Jawaban Menurun di Kanan) */
                  (() => {
                    const splitParts = splitTkaQuestionParts(q.pertanyaan, q.judulTeks);
                    const hasLeftVisual = Boolean(
                      splitParts.leftText || splitParts.leftJudul || q.gambarUrl || q.gambarUrl2
                    );
                    return (
                      <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-start">
                        {/* Kiri: Gambar & Teks Bacaan */}
                        <div className="md:col-span-6 p-3.5 rounded-2xl bg-slate-50/80 border border-slate-200 space-y-2.5">
                          <div className="text-[10px] font-black uppercase tracking-wider text-slate-500">
                            Panel Kiri: Gambar &amp; Teks Bacaan
                          </div>
                          {hasLeftVisual ? (
                            <QuestionContent
                              pertanyaan={splitParts.leftText}
                              judulTeks={splitParts.leftJudul}
                              gambarUrl={q.gambarUrl}
                              gambarUrl2={q.gambarUrl2}
                              posisiGambar={q.posisiGambar}
                              compact
                              titleClassName="text-xs sm:text-sm font-display font-black text-slate-900"
                              bodyClassName="text-xs text-slate-800 leading-relaxed"
                            />
                          ) : (
                            <p className="text-[11px] text-slate-400 italic py-2">
                              Tidak ada gambar atau teks bacaan terpisah pada soal ini.
                            </p>
                          )}
                        </div>

                        {/* Kanan: Pertanyaan & Pilihan Jawaban Menurun */}
                        <div className="md:col-span-6 p-3.5 rounded-2xl bg-indigo-50/40 border border-indigo-200 space-y-3">
                          <div className="text-[10px] font-black uppercase tracking-wider text-indigo-700">
                            Panel Kanan: Pertanyaan &amp; Pilihan Jawaban (Menurun)
                          </div>
                          <div className="p-3 rounded-xl bg-white border border-indigo-200/80">
                            <QuestionContent
                              pertanyaan={splitParts.rightPromptText}
                              compact
                              bodyClassName="text-xs sm:text-sm font-bold text-slate-900 leading-relaxed"
                            />
                          </div>

                          {(q.tipe === 'pg' || q.tipe === 'pg_kompleks') && Array.isArray(q.opsi) && (
                            <div className="flex flex-col gap-1.5 text-xs">
                              {q.opsi.map((opt, idx) => {
                                const letter = String.fromCharCode(65 + idx);
                                const isKey = Array.isArray(q.kunciJawaban)
                                  ? q.kunciJawaban.includes(letter)
                                  : String(q.kunciJawaban).toUpperCase() === letter;
                                return (
                                  <div
                                    key={letter}
                                    className={`px-3 py-2 rounded-xl border flex items-start gap-2 ${
                                      isKey
                                        ? 'bg-emerald-50 border-emerald-300 font-bold text-emerald-950'
                                        : 'bg-white border-slate-200 text-slate-700'
                                    }`}
                                  >
                                    <span className="font-black shrink-0">{letter}.</span>
                                    <span className="flex-1 whitespace-pre-wrap leading-relaxed">
                                      <MathRenderer text={opt} />
                                    </span>
                                  </div>
                                );
                              })}
                            </div>
                          )}

                          {q.tipe === 'isian' && (
                            <div className="px-3.5 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-950">
                              <span className="font-bold">Kunci Isian (alternatif |): </span>
                              <span className="font-black">{String(q.kunciJawaban || '-')}</span>
                            </div>
                          )}

                          {q.tipe === 'benar_salah' && Array.isArray(q.benarSalahItems) && (
                            <div className="rounded-xl border border-slate-200 overflow-hidden text-xs">
                              {q.benarSalahItems.map((bs, idx) => (
                                <div
                                  key={bs.id}
                                  className="px-3 py-1.5 flex items-center justify-between gap-3 border-b last:border-b-0 border-slate-200 bg-white"
                                >
                                  <span className="text-slate-800">
                                    <strong className="mr-1.5 tabular-nums">{idx + 1}.</strong>
                                    <MathRenderer text={bs.pernyataan} />
                                  </span>
                                  <span
                                    className={`font-display font-black shrink-0 ${
                                      bs.kunci === 'Benar' ? 'text-emerald-700' : 'text-rose-700'
                                    }`}
                                  >
                                    {bs.kunci}
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}

                          {q.tipe === 'menjodohkan' && q.menjodohkanData && (
                            <div className="p-3 rounded-xl bg-white border border-slate-200 text-xs space-y-2">
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div>
                                  <span className="font-extrabold text-slate-700 block mb-1">Premis (Kiri):</span>
                                  {q.menjodohkanData.kolomKiri.map((k, idx) => (
                                    <div key={idx} className="text-slate-800">
                                      <strong className="tabular-nums">{idx + 1}.</strong> {k}
                                    </div>
                                  ))}
                                </div>
                                <div>
                                  <span className="font-extrabold text-slate-700 block mb-1">Respon (Kanan):</span>
                                  {q.menjodohkanData.kolomKanan.map((r, idx) => (
                                    <div key={idx} className="text-slate-800">
                                      <strong>{String.fromCharCode(65 + idx)}.</strong> {r}
                                    </div>
                                  ))}
                                </div>
                              </div>
                              <div className="pt-1 border-t border-slate-200 font-bold text-purple-900">
                                Pasangan Kunci: {String(q.kunciJawaban)}
                              </div>
                            </div>
                          )}

                          {q.tipe === 'uraian' && (
                            <div className="px-3.5 py-2.5 rounded-xl bg-rose-50/70 border border-rose-200 text-xs text-rose-950 space-y-0.5">
                              <span className="font-extrabold block">
                                Rubrik / Pedoman Penskoran ({q.bobot} Poin):
                              </span>
                              <p className="leading-relaxed">{String(q.rubrik || q.kunciJawaban || '-')}</p>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })()
                )}
              </div>
            );
          })}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-slate-200 bg-white flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-slate-600">
            Soal terpilih akan disimpan ke Bank Soal TKA &amp; koleksi Firestore sekolah.
          </p>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              disabled={isSaving}
              className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-display font-bold text-xs cursor-pointer transition"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={isSaving || summary.selectedValidCount === 0}
              onClick={() => onConfirmImport(summary.selectedValidItems)}
              className="px-5 py-2.5 rounded-xl bg-indigo-700 hover:bg-indigo-800 disabled:opacity-50 text-white font-display font-black text-xs inline-flex items-center gap-2 cursor-pointer transition shadow-xs"
            >
              {isSaving ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Menyimpan ke Bank Soal TKA...</span>
                </>
              ) : (
                <>
                  <Layers className="w-4 h-4" />
                  <span>Masukkan ke Soal TKA ({summary.selectedValidCount} Soal)</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
