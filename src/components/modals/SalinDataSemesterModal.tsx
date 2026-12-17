import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Ban,
  CheckCircle2,
  Copy,
  FileCheck2,
  Lock,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import {
  getNextSemesterTerm,
  getPreviousSemesterTerm,
  isSemesterOneLabel,
  normalizeSemesterLabel,
} from '../../utils/semesterUtils';
import {
  buildSelectableSemesterOptions,
  CopyableTermModuleId,
  executeCopySemesterData,
  ExecuteCopySemesterResult,
  formatSemesterCode,
  inspectTargetSemesterHasData,
  inspectTermCopyableSummary,
  MAX_FIRESTORE_BATCH_OPS,
  parseSemesterCode,
  SemesterCopyProgress,
  TargetSemesterCheckResult,
} from '../../utils/termCarryOver';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  activeYear: string;
  activeSemester: string;
  initialModule?: CopyableTermModuleId | null;
  npsn?: string;
  updatedBy?: string;
  showToast: (msg: string, type?: 'success' | 'error') => void;
  onCopiedSuccess?: (targetYear: string, targetSemester: string) => void;
}

const MANDATORY_ITEMS = [
  {
    id: 'm1',
    title: 'Profil sekolah, identitas Kepala Sekolah, data guru/wali kelas, & hak akses akun',
    detail:
      'Menyalin identitas sekolah, Kepsek, data guru, akun login, serta memperbarui semester aktif dan mereset reportDate menjadi null.',
  },
  {
    id: 'm2',
    title: 'Data murid & rombel (nama, NIS, NISN, kelas, JK, status/tipe MBK & stiker)',
    detail:
      'Otomatis melewati murid berstatus moved_out / graduated / alumni. Mereset tkaCompleted: false, attendanceSummary: { sakit: 0, izin: 0, alpa: 0 }, & updatedAt.',
  },
  {
    id: 'm3',
    title: 'Daftar mata pelajaran aktif, menu ekskul/kokurikuler, & konfigurasi asisten SARAH',
    detail:
      'Struktur mapel aktif (tanpa CP/TP semester lama), susunan ekskul & tema kokurikuler (tanpa nilai murid), serta konfigurasi asisten SARAH.',
  },
];

const AUTO_CLEARED_ITEMS = [
  'Nilai sumatif per TP, STS, SAS, nilai rapor, & matriks analisis butir soal',
  'CP & TP Semester sebelumnya',
  'Absensi, jurnal harian, & catatan perkembangan murid (termasuk 7 Kebiasaan & remedial)',
  'Riwayat pengerjaan / submission & status selesai ujian CBT/TKA',
];

export const SalinDataSemesterModal: React.FC<Props> = ({
  isOpen,
  onClose,
  activeYear,
  activeSemester,
  initialModule,
  npsn,
  updatedBy,
  showToast,
  onCopiedSuccess,
}) => {
  const semesterOptions = useMemo(() => buildSelectableSemesterOptions(), []);
  const optionCodes = useMemo(() => new Set(semesterOptions.map((o) => o.code)), [semesterOptions]);

  const [sourceCode, setSourceCode] = useState<string>('2026_2027_S1');
  const [targetCode, setTargetCode] = useState<string>('2026_2027_S2');

  // Kelompok 2 — Opsional
  const [copyKktp, setCopyKktp] = useState<boolean>(true);
  const [copyExamBank, setCopyExamBank] = useState<boolean>(true);
  const [copyRaporTemplate, setCopyRaporTemplate] = useState<boolean>(true);

  // Keamanan & Validasi Target
  const [targetCheck, setTargetCheck] = useState<TargetSemesterCheckResult | null>(null);
  const [isCheckingTarget, setIsCheckingTarget] = useState<boolean>(false);
  const [overwriteExisting, setOverwriteExisting] = useState<boolean>(false);
  const [isSafetyConfirmed, setIsSafetyConfirmed] = useState<boolean>(false);

  // Progress & Hasil Eksekusi
  const [isCopying, setIsCopying] = useState<boolean>(false);
  const [progress, setProgress] = useState<SemesterCopyProgress | null>(null);
  const [copyResult, setCopyResult] = useState<ExecuteCopySemesterResult | null>(null);

  // Inisialisasi default Semester Sumber & Tujuan saat modal dibuka
  useEffect(() => {
    if (!isOpen) return;

    const cleanActiveYear = activeYear || '2026/2027';
    const cleanActiveSem = normalizeSemesterLabel(activeSemester || 'Semester 1');
    let defaultSrcCode = formatSemesterCode(cleanActiveYear, cleanActiveSem);
    let defaultDstCode = formatSemesterCode(cleanActiveYear, 'Semester 2');

    if (isSemesterOneLabel(cleanActiveSem)) {
      const nxt = getNextSemesterTerm(cleanActiveYear, cleanActiveSem);
      const candidateDst = formatSemesterCode(nxt.year, nxt.semester);
      defaultSrcCode = formatSemesterCode(cleanActiveYear, cleanActiveSem);
      defaultDstCode = optionCodes.has(candidateDst) ? candidateDst : '2026_2027_S2';
    } else {
      const prev = getPreviousSemesterTerm(cleanActiveYear, cleanActiveSem);
      const candidateSrc = formatSemesterCode(prev.year, prev.semester);
      defaultSrcCode = optionCodes.has(candidateSrc) ? candidateSrc : '2026_2027_S1';
      defaultDstCode = formatSemesterCode(cleanActiveYear, cleanActiveSem);
    }

    if (defaultSrcCode === defaultDstCode) {
      defaultSrcCode = '2026_2027_S1';
      defaultDstCode = '2026_2027_S2';
    }

    setSourceCode(defaultSrcCode);
    setTargetCode(defaultDstCode);
    setOverwriteExisting(false);
    setIsSafetyConfirmed(false);
    setProgress(null);
    setCopyResult(null);

    if (initialModule === 'cbt_bank' || initialModule === 'tka_bank') {
      setCopyKktp(false);
      setCopyExamBank(true);
      setCopyRaporTemplate(false);
    } else if (initialModule === 'cp_tp_reguler' || initialModule === 'cp_tp_inklusi') {
      setCopyKktp(true);
      setCopyExamBank(false);
      setCopyRaporTemplate(true);
    } else {
      setCopyKktp(true);
      setCopyExamBank(true);
      setCopyRaporTemplate(true);
    }
  }, [isOpen, activeYear, activeSemester, initialModule, optionCodes]);

  const sourceParsed = useMemo(() => parseSemesterCode(sourceCode), [sourceCode]);
  const targetParsed = useMemo(() => parseSemesterCode(targetCode), [targetCode]);
  const isSameTerm = sourceCode === targetCode;

  // Cek apakah semester tujuan sudah berisi data (lokal & Firestore)
  useEffect(() => {
    if (!isOpen || isSameTerm) {
      setTargetCheck(null);
      setIsCheckingTarget(false);
      return;
    }

    let cancelled = false;
    setIsCheckingTarget(true);
    setOverwriteExisting(false);

    inspectTargetSemesterHasData(targetParsed.year, targetParsed.semester, npsn)
      .then((res) => {
        if (!cancelled) setTargetCheck(res);
      })
      .catch(() => {
        if (!cancelled) setTargetCheck(null);
      })
      .finally(() => {
        if (!cancelled) setIsCheckingTarget(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, isSameTerm, targetParsed.year, targetParsed.semester, npsn]);

  const sourceSummary = useMemo(
    () => (isOpen ? inspectTermCopyableSummary(sourceParsed.year, sourceParsed.semester, npsn) : null),
    [isOpen, sourceParsed.year, sourceParsed.semester, npsn]
  );

  if (!isOpen) return null;

  const targetHasExistingData = Boolean(targetCheck?.hasData);
  const canStartCopy =
    !isCopying &&
    !isCheckingTarget &&
    !isSameTerm &&
    isSafetyConfirmed &&
    (!targetHasExistingData || overwriteExisting);

  const handlePresetS1ToS2 = () => {
    if (isCopying) return;
    setSourceCode('2026_2027_S1');
    setTargetCode('2026_2027_S2');
    setCopyResult(null);
  };

  const handleExecuteCopy = async () => {
    if (isSameTerm) {
      showToast('Semester Sumber dan Semester Tujuan tidak boleh sama.', 'error');
      return;
    }
    if (targetHasExistingData && !overwriteExisting) {
      showToast(
        `Semester ${targetCode} sudah berisi data. Centang persetujuan penimpaan terlebih dahulu untuk melanjutkan.`,
        'error'
      );
      return;
    }
    if (!isSafetyConfirmed) {
      showToast('Centang kotak konfirmasi keamanan sebelum memulai penyalinan data.', 'error');
      return;
    }

    setIsCopying(true);
    setCopyResult(null);
    setProgress({
      stepKey: 'init',
      stepLabel: `Mempersiapkan penyalinan ${sourceCode} ke ${targetCode}...`,
      percent: 4,
    });

    try {
      const result = await executeCopySemesterData({
        sourceYear: sourceParsed.year,
        sourceSemester: sourceParsed.semester,
        targetYear: targetParsed.year,
        targetSemester: targetParsed.semester,
        copyKktp,
        copyExamBank,
        copyRaporTemplate,
        overwriteExisting,
        updatedBy,
        npsn,
        onProgress: (p) => setProgress(p),
      });

      setCopyResult(result);
      onCopiedSuccess?.(result.targetYear, result.targetSemester);

      if (result.warnings.length > 0) {
        showToast(
          `Salin data ke ${result.targetCode} selesai (${result.counts.activeStudentsCopied} murid aktif, ${result.counts.subjectsCopied} entri mapel). Catatan: ${result.warnings[0]}`,
          'success'
        );
      } else {
        showToast(
          `Berhasil menyalin data ${result.sourceCode} → ${result.targetCode} (${result.counts.activeStudentsCopied} murid aktif, ${result.counts.firestoreBatches} batch Firestore)!`,
          'success'
        );
      }
    } catch (err: any) {
      showToast(err?.message || 'Gagal menyalin data semester ke Firestore.', 'error');
    } finally {
      setIsCopying(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[920] bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 overflow-y-auto">
      <div className="bg-white rounded-3xl shadow-2xl border border-rose-100 max-w-4xl w-full overflow-hidden my-auto">
        {/* Header Modal */}
        <div className="bg-gradient-to-r from-rose-700 via-rose-600 to-red-600 px-5 sm:px-6 py-4 text-white flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-2xl bg-white/15 border border-white/25 flex items-center justify-center shrink-0">
              <Copy className="w-5 h-5 text-yellow-300" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display font-black text-base sm:text-lg leading-tight truncate">
                Salin Data Semester — SERBU 21
              </h2>
              <p className="text-[11px] sm:text-xs text-rose-100 truncate">
                Transisi aman antar semester (arsip sumber terjaga, nilai &amp; absensi semester baru mulai bersih).
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isCopying}
            title={isCopying ? 'Tunggu proses selesai' : 'Tutup'}
            className="w-9 h-9 rounded-xl bg-white/15 hover:bg-white/25 disabled:opacity-40 text-white flex items-center justify-center cursor-pointer transition shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 sm:p-6 space-y-5 max-h-[84vh] overflow-y-auto">
          {/* Quick Preset */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              disabled={isCopying}
              onClick={handlePresetS1ToS2}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-50 hover:bg-amber-100 disabled:opacity-50 border border-amber-200 text-amber-900 text-xs font-extrabold cursor-pointer transition"
            >
              <Sparkles className="w-3.5 h-3.5 text-amber-600" />
              <span>Transisi 2026_2027_S1 → 2026_2027_S2 (Semester 1 ke 2)</span>
            </button>
            <span className="text-[11px] font-bold text-slate-500">
              Maks. {MAX_FIRESTORE_BATCH_OPS} operasi/batch writeBatch Firestore
            </span>
          </div>

          {/* Dropdown Semester Sumber & Semester Tujuan */}
          <div className="grid grid-cols-1 md:grid-cols-[1fr_auto_1fr] gap-3 items-center bg-slate-50 p-4 rounded-2xl border border-slate-200">
            <div className="space-y-1.5">
              <label className="block text-[11px] font-black uppercase tracking-wider text-slate-600">
                1. Semester Sumber (Arsip Asal)
              </label>
              <select
                value={sourceCode}
                disabled={isCopying}
                onChange={(e) => {
                  setSourceCode(e.target.value);
                  setCopyResult(null);
                }}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-white text-xs font-extrabold text-slate-800 outline-none focus:border-slate-500"
              >
                {semesterOptions.map((opt) => (
                  <option key={opt.code} value={opt.code}>
                    {opt.label}
                  </option>
                ))}
              </select>
              {sourceSummary && (
                <div className="text-[11px] text-slate-500 font-semibold flex flex-wrap gap-x-2 gap-y-0.5 pt-0.5">
                  <span>{sourceSummary.activeStudentsCount} murid aktif</span>
                  {sourceSummary.skippedStudentsCount > 0 && (
                    <span className="text-amber-700">
                      ({sourceSummary.skippedStudentsCount} pindah/lulus dilewati)
                    </span>
                  )}
                  <span>• {sourceSummary.ekskulCount} ekskul</span>
                  <span>• {sourceSummary.cbtExamCount} CBT</span>
                  <span>• {sourceSummary.tkaQuestionCount} soal TKA</span>
                </div>
              )}
            </div>

            <div className="flex items-center justify-center">
              <div className="w-9 h-9 rounded-full bg-rose-100 text-rose-600 flex items-center justify-center shadow-2xs">
                <ArrowRight className="w-4 h-4 rotate-90 md:rotate-0" />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="block text-[11px] font-black uppercase tracking-wider text-rose-700">
                2. Semester Tujuan (Aktif Baru)
              </label>
              <select
                value={targetCode}
                disabled={isCopying}
                onChange={(e) => {
                  setTargetCode(e.target.value);
                  setCopyResult(null);
                }}
                className="w-full px-3 py-2.5 rounded-xl border border-rose-300 bg-white text-xs font-extrabold text-slate-800 outline-none focus:border-rose-500"
              >
                {semesterOptions.map((opt) => (
                  <option key={opt.code} value={opt.code}>
                    {opt.label}
                  </option>
                ))}
              </select>
              <div className="text-[11px] text-slate-500 font-semibold pt-0.5">
                {isCheckingTarget
                  ? 'Memeriksa ketersediaan data di semester tujuan...'
                  : targetHasExistingData
                  ? 'Terdeteksi data eksisting di semester tujuan (lihat peringatan di bawah).'
                  : 'Semester tujuan masih bersih dan siap disalin.'}
              </div>
            </div>
          </div>

          {/* Validasi: Semester Sumber === Tujuan */}
          {isSameTerm && (
            <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-300 text-xs text-rose-800 font-bold flex items-center gap-2.5">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>
                Validasi gagal: Semester Sumber dan Semester Tujuan tidak boleh sama ({sourceCode}). Pilih semester yang berbeda.
              </span>
            </div>
          )}

          {/* Peringatan jika Semester Tujuan sudah berisi data */}
          {!isSameTerm && targetHasExistingData && targetCheck && !copyResult && (
            <div className="p-4 rounded-2xl bg-amber-50 border-2 border-amber-300 space-y-2.5">
              <div className="flex items-start gap-2.5">
                <ShieldAlert className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                <div className="space-y-1 text-xs text-amber-950">
                  <div className="font-display font-black">
                    Peringatan: Semester Tujuan ({targetCheck.targetCode}) Sudah Memiliki Data!
                  </div>
                  <ul className="list-disc list-inside space-y-0.5 text-[11px] text-amber-900">
                    {targetCheck.warnings.map((w, idx) => (
                      <li key={idx}>{w}</li>
                    ))}
                  </ul>
                </div>
              </div>
              <label className="flex items-start gap-2.5 p-2.5 rounded-xl bg-white/80 border border-amber-300 cursor-pointer text-xs">
                <input
                  type="checkbox"
                  disabled={isCopying}
                  checked={overwriteExisting}
                  onChange={(e) => setOverwriteExisting(e.target.checked)}
                  className="mt-0.5 w-4 h-4 accent-amber-600 rounded cursor-pointer shrink-0"
                />
                <span className="font-extrabold text-amber-950">
                  Saya memahami risikonya dan setuju menimpa/menggabungkan konfigurasi, mapel, KKTP, dan paket bank soal di {targetCheck.targetCode} (nilai &amp; absensi tetap tidak ditimpa).
                </span>
              </label>
            </div>
          )}

          {/* 3 KELOMPOK CHECKLIST */}
          <div className="space-y-4">
            {/* Kelompok 1: Wajib Disalin */}
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-4 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-display font-black text-xs sm:text-sm text-emerald-950 flex items-center gap-2">
                  <Lock className="w-4 h-4 text-emerald-600" />
                  <span>1. Wajib Disalin</span>
                </h3>
                <span className="px-2.5 py-0.5 rounded-full bg-emerald-600 text-white text-[10px] font-black uppercase tracking-wide">
                  Tercentang &amp; Terkunci
                </span>
              </div>
              <div className="space-y-2">
                {MANDATORY_ITEMS.map((item) => (
                  <label
                    key={item.id}
                    className="flex items-start gap-2.5 p-2.5 rounded-xl bg-white/90 border border-emerald-200/80 opacity-95 cursor-not-allowed select-none"
                  >
                    <input
                      type="checkbox"
                      checked
                      disabled
                      readOnly
                      className="mt-0.5 w-4 h-4 accent-emerald-600 rounded shrink-0 cursor-not-allowed"
                    />
                    <div className="min-w-0">
                      <div className="text-xs font-extrabold text-slate-800">{item.title}</div>
                      <div className="text-[11px] text-slate-500 leading-snug">{item.detail}</div>
                    </div>
                  </label>
                ))}
              </div>
            </div>

            {/* Kelompok 2: Opsional */}
            <div className="rounded-2xl border border-sky-200 bg-sky-50/50 p-4 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-display font-black text-xs sm:text-sm text-sky-950 flex items-center gap-2">
                  <FileCheck2 className="w-4 h-4 text-sky-600" />
                  <span>2. Opsional (Sesuai Kebutuhan Guru / Admin)</span>
                </h3>
                <span className="px-2.5 py-0.5 rounded-full bg-sky-600 text-white text-[10px] font-black uppercase tracking-wide">
                  Dapat Dicentang / Dilepas
                </span>
              </div>
              <div className="space-y-2">
                <label className="flex items-start gap-2.5 p-3 rounded-xl bg-white border border-sky-200 hover:border-sky-400 cursor-pointer transition">
                  <input
                    type="checkbox"
                    disabled={isCopying}
                    checked={copyKktp}
                    onChange={(e) => setCopyKktp(e.target.checked)}
                    className="mt-0.5 w-4 h-4 accent-sky-600 rounded cursor-pointer shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center justify-between gap-1">
                      <span className="text-xs font-extrabold text-slate-800">
                        Target KKTP &amp; interval nilai per mapel (termasuk penyesuaian interval MBK)
                      </span>
                      {sourceSummary && (
                        <span className="text-[10px] font-bold text-sky-700 bg-sky-50 px-2 py-0.5 rounded-full border border-sky-200">
                          {sourceSummary.kktpCount} pengaturan kustom
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500 leading-snug mt-0.5">
                      Menyalin skor target KKTP reguler &amp; inklusi/MBK beserta rentang interval deskripsi dengan semesterId tujuan.
                    </p>
                  </div>
                </label>

                <label className="flex items-start gap-2.5 p-3 rounded-xl bg-white border border-sky-200 hover:border-sky-400 cursor-pointer transition">
                  <input
                    type="checkbox"
                    disabled={isCopying}
                    checked={copyExamBank}
                    onChange={(e) => setCopyExamBank(e.target.checked)}
                    className="mt-0.5 w-4 h-4 accent-sky-600 rounded cursor-pointer shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center justify-between gap-1">
                      <span className="text-xs font-extrabold text-slate-800">
                        Bank Soal TKA / CBT &amp; Try Out (soal, kunci jawaban, &amp; media saja)
                      </span>
                      {sourceSummary && (
                        <span className="text-[10px] font-bold text-sky-700 bg-sky-50 px-2 py-0.5 rounded-full border border-sky-200">
                          {sourceSummary.cbtExamCount} CBT • {sourceSummary.tkaQuestionCount} TKA
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500 leading-snug mt-0.5">
                      Otomatis disetel <code className="px-1 bg-slate-100 rounded">isPublished: false</code>,{' '}
                      <code className="px-1 bg-slate-100 rounded">completedBy: []</code>, dan{' '}
                      <code className="px-1 bg-slate-100 rounded">scores: {'{}'}</code> tanpa riwayat murid.
                    </p>
                  </div>
                </label>

                <label className="flex items-start gap-2.5 p-3 rounded-xl bg-white border border-sky-200 hover:border-sky-400 cursor-pointer transition">
                  <input
                    type="checkbox"
                    disabled={isCopying}
                    checked={copyRaporTemplate}
                    onChange={(e) => setCopyRaporTemplate(e.target.checked)}
                    className="mt-0.5 w-4 h-4 accent-sky-600 rounded cursor-pointer shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-extrabold text-slate-800">
                      Template format rapor &amp; pengaturan kop dokumen
                    </div>
                    <p className="text-[11px] text-slate-500 leading-snug mt-0.5">
                      Menyalin ukuran kertas (A4/F4), tampilan kop resmi, mode cetak, serta watermark e-Rapor dengan tanggal rapor baru dikosongkan.
                    </p>
                  </div>
                </label>
              </div>
            </div>

            {/* Kelompok 3: Otomatis Dikosongkan */}
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-display font-black text-xs sm:text-sm text-slate-800 flex items-center gap-2">
                  <Ban className="w-4 h-4 text-slate-500" />
                  <span>3. Otomatis Dikosongkan</span>
                </h3>
                <span className="px-2.5 py-0.5 rounded-full bg-slate-200 text-slate-700 text-[10px] font-black uppercase tracking-wide">
                  Info: Tidak Disalin
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {AUTO_CLEARED_ITEMS.map((text, idx) => (
                  <div
                    key={idx}
                    className="flex items-start gap-2 p-2.5 rounded-xl bg-white border border-slate-200/80 text-[11px] text-slate-600"
                  >
                    <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-500 font-black text-[9px] uppercase shrink-0 mt-0.5">
                      Kosong
                    </span>
                    <span className="leading-snug font-semibold">{text}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Progress Bar saat Menyalin */}
          {(isCopying || progress) && !copyResult && (
            <div className="p-4 rounded-2xl bg-indigo-50 border border-indigo-200 space-y-2">
              <div className="flex items-center justify-between gap-2 text-xs font-extrabold text-indigo-950">
                <span className="flex items-center gap-2">
                  <RefreshCw className={`w-4 h-4 text-indigo-600 ${isCopying ? 'animate-spin' : ''}`} />
                  <span>{progress?.stepLabel || 'Memproses penyalinan data...'}</span>
                </span>
                <span className="font-mono text-indigo-700">{progress?.percent ?? 0}%</span>
              </div>
              <div className="w-full h-2.5 bg-indigo-100 rounded-full overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-rose-500 via-indigo-500 to-emerald-500 transition-all duration-300"
                  style={{ width: `${Math.max(4, Math.min(100, progress?.percent ?? 4))}%` }}
                />
              </div>
              {typeof progress?.totalOps === 'number' && progress.totalOps > 0 && (
                <div className="text-[11px] text-indigo-700 font-semibold">
                  Operasi Firestore: {progress.completedOps ?? 0} / {progress.totalOps} dokumen (maks. {MAX_FIRESTORE_BATCH_OPS}/batch)
                </div>
              )}
            </div>
          )}

          {/* Ringkasan Hasil Setelah Selesai */}
          {copyResult && (
            <div className="p-4 rounded-2xl bg-emerald-50 border-2 border-emerald-300 space-y-3">
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                <div>
                  <div className="font-display font-black text-sm text-emerald-950">
                    Salin Data Semester Selesai: {copyResult.sourceCode} → {copyResult.targetCode}
                  </div>
                  <p className="text-xs text-emerald-800">
                    Semester aktif telah dialihkan ke <strong>{copyResult.targetYear} ({copyResult.targetSemester})</strong> dan tampilan aplikasi langsung disegarkan.
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                <div className="p-2 rounded-xl bg-white border border-emerald-200">
                  <div className="text-slate-500">Murid Aktif</div>
                  <div className="font-black text-slate-900 text-sm">{copyResult.counts.activeStudentsCopied}</div>
                  {copyResult.counts.inactiveStudentsSkipped > 0 && (
                    <div className="text-[10px] text-amber-700">
                      {copyResult.counts.inactiveStudentsSkipped} lulus/pindah dilewati
                    </div>
                  )}
                </div>
                <div className="p-2 rounded-xl bg-white border border-emerald-200">
                  <div className="text-slate-500">Mapel &amp; Ekskul</div>
                  <div className="font-black text-slate-900 text-sm">
                    {copyResult.counts.subjectsCopied} / {copyResult.counts.ekskulItemsCopied}
                  </div>
                  <div className="text-[10px] text-slate-500">
                    {copyResult.counts.kokurikulerClassesCopied} rombel kokurikuler
                  </div>
                </div>
                <div className="p-2 rounded-xl bg-white border border-emerald-200">
                  <div className="text-slate-500">KKTP &amp; Bank Soal</div>
                  <div className="font-black text-slate-900 text-sm">
                    {copyResult.counts.kktpEntriesCopied} / {copyResult.counts.cbtExamsCopied + copyResult.counts.tkaQuestionsCopied}
                  </div>
                  <div className="text-[10px] text-slate-500">
                    {copyResult.counts.cbtExamsCopied} CBT • {copyResult.counts.tkaQuestionsCopied} TKA
                  </div>
                </div>
                <div className="p-2 rounded-xl bg-white border border-emerald-200">
                  <div className="text-slate-500">Batch Firestore</div>
                  <div className="font-black text-slate-900 text-sm">
                    {copyResult.counts.firestoreBatches} batch
                  </div>
                  <div className="text-[10px] text-slate-500">
                    {copyResult.counts.totalFirestoreOps} total operasi tulis
                  </div>
                </div>
              </div>
              {copyResult.warnings.length > 0 && (
                <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-900 font-semibold">
                  {copyResult.warnings.join(' ')}
                </div>
              )}
            </div>
          )}

          {/* Konfirmasi Keamanan sebelum tombol Mulai Salin Data aktif */}
          {!copyResult && (
            <label className="flex items-start gap-2.5 p-3.5 rounded-2xl bg-rose-50/70 border border-rose-200 cursor-pointer text-xs">
              <input
                type="checkbox"
                disabled={isCopying}
                checked={isSafetyConfirmed}
                onChange={(e) => setIsSafetyConfirmed(e.target.checked)}
                className="mt-0.5 w-4 h-4 accent-rose-600 rounded cursor-pointer shrink-0"
              />
              <div className="space-y-0.5">
                <div className="font-display font-black text-rose-950 flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>Konfirmasi Keamanan Penyalinan Semester</span>
                </div>
                <p className="text-[11px] text-rose-900 leading-snug">
                  Saya mengerti bahwa seluruh data pada <strong>Semester Sumber ({sourceCode})</strong> tetap tersimpan utuh sebagai arsip, nilai &amp; absensi pada <strong>Semester Tujuan ({targetCode})</strong> akan dimulai bersih dari nol, dan semester aktif akan dialihkan ke semester tujuan.
                </p>
              </div>
            </label>
          )}

          {/* Footer Actions */}
          <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
            {copyResult ? (
              <button
                type="button"
                onClick={onClose}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-display font-black text-xs shadow-md cursor-pointer transition"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>Tutup &amp; Gunakan {copyResult.targetCode}</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={onClose}
                  disabled={isCopying}
                  className="px-4 py-2.5 rounded-2xl bg-slate-100 hover:bg-slate-200 disabled:opacity-50 text-slate-700 font-display font-bold text-xs cursor-pointer transition"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={!canStartCopy}
                  onClick={() => void handleExecuteCopy()}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-2xl bg-rose-600 hover:bg-rose-700 disabled:opacity-50 disabled:cursor-not-allowed text-white font-display font-black text-xs shadow-md cursor-pointer transition active:scale-95"
                >
                  {isCopying ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin" />
                      <span>Menyalin Data...</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-4 h-4" />
                      <span>Mulai Salin Data ({sourceCode} → {targetCode})</span>
                    </>
                  )}
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
