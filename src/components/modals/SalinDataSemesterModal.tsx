import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Ban,
  CheckCircle2,
  Copy,
  FileCheck2,
  GraduationCap,
  Lock,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Users,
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
  executePromoteAcademicYear,
  formatSemesterCode,
  getNextAcademicYear,
  getPromotedClass,
  inspectTargetSemesterHasData,
  inspectTermCopyableSummary,
  MAX_FIRESTORE_BATCH_OPS,
  parseSemesterCode,
  PromoteAcademicYearResult,
  SemesterCopyProgress,
  TargetSemesterCheckResult,
} from '../../utils/termCarryOver';
import { CLASSES_LIST, getStoredStudents, isKelas6Class } from '../../utils/storage';
import { getGradeNumberFromClass } from '../../data/classCurriculumData';
import { Student } from '../../types';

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

const MANDATORY_ITEMS_SEMESTER = [
  {
    id: 'm1',
    title: 'Profil sekolah, identitas Kepala Sekolah, data guru/wali kelas, & hak akses akun',
    detail: 'Menyalin identitas sekolah, Kepsek, data guru, akun login, serta memperbarui semester aktif.',
  },
  {
    id: 'm2',
    title: 'Data murid & rombel (nama, NIS, NISN, kelas, JK, status/tipe MBK & stiker)',
    detail: 'Otomatis melewati murid berstatus moved_out / graduated / alumni. Mereset progres semesteran.',
  },
  {
    id: 'm3',
    title: 'Daftar mata pelajaran aktif, menu ekskul/kokurikuler, & konfigurasi asisten SARAH',
    detail: 'Struktur mapel aktif (tanpa CP/TP semester lama), susunan ekskul & tema kokurikuler.',
  },
];

const MANDATORY_ITEMS_YEAR = [
  {
    id: 'my1',
    title: 'Profil sekolah, kop surat, logo, identitas guru/akun, & hak akses',
    detail: 'Mempertahankan seluruh identitas institusi, guru, dan kredensial akses login.',
  },
  {
    id: 'my2',
    title: 'Struktur mata pelajaran, menu ekskul/kokurikuler, & konfigurasi SARAH',
    detail: 'Mempersiapkan mata pelajaran baru dan struktur ekstrakurikuler untuk tahun ajaran baru.',
  },
  {
    id: 'my3',
    title: 'Template format rapor & cetak dokumen',
    detail: 'Menyalin pengaturan format rapor, ukuran kertas, dan kop dokumen.',
  },
];

const AUTO_CLEARED_ITEMS = [
  'Seluruh nilai sumatif per TP, STS, SAS, rapor, matriks analisis butir soal & rekap TKA',
  'CP & TP semester / tahun pelajaran sebelumnya',
  'Absensi, jurnal mengajar, catatan harian, laporan 7 Kebiasaan Anak Indonesia Hebat',
  'Riwayat pengerjaan / submission CBT/TKA & jadwal ujian lama',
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
  const [activeTab, setActiveTab] = useState<'semester' | 'academic_year'>('semester');

  // Mode A State (Semester Transition)
  const semesterOptions = useMemo(() => buildSelectableSemesterOptions(), []);
  const optionCodes = useMemo(() => new Set(semesterOptions.map((o) => o.code)), [semesterOptions]);

  const [sourceCode, setSourceCode] = useState<string>('2026_2027_S1');
  const [targetCode, setTargetCode] = useState<string>('2026_2027_S2');
  const [copyKktp, setCopyKktp] = useState<boolean>(true);
  const [copyExamBank, setCopyExamBank] = useState<boolean>(true);
  const [copyRaporTemplate, setCopyRaporTemplate] = useState<boolean>(true);

  // Mode B State (Academic Year Promotion)
  const [sourceYearTerm, setSourceYearTerm] = useState<string>('2026_2027_S2');
  const [targetAcademicYear, setTargetAcademicYear] = useState<string>('2027/2028');
  const [copyKktpYear, setCopyKktpYear] = useState<boolean>(true);
  const [copyExamBankYear, setCopyExamBankYear] = useState<boolean>(true);

  // Student Roster Wizard State for Mode B
  const [allStudents, setAllStudents] = useState<Student[]>([]);
  const [promotionMap, setPromotionMap] = useState<Record<string, string>>({}); // studentId -> targetClass
  const [graduatedStudentIds, setGraduatedStudentIds] = useState<string[]>([]); // Grade 6 student IDs

  // Safety & Validation
  const [targetCheck, setTargetCheck] = useState<TargetSemesterCheckResult | null>(null);
  const [isCheckingTarget, setIsCheckingTarget] = useState<boolean>(false);
  const [overwriteExisting, setOverwriteExisting] = useState<boolean>(false);
  const [isSafetyConfirmed, setIsSafetyConfirmed] = useState<boolean>(false);
  const [confirmationWord, setConfirmationWord] = useState<string>('');

  // Progress & Execution
  const [isCopying, setIsCopying] = useState<boolean>(false);
  const [progress, setProgress] = useState<SemesterCopyProgress | null>(null);
  const [copyResult, setCopyResult] = useState<ExecuteCopySemesterResult | null>(null);
  const [promoteResult, setPromoteResult] = useState<PromoteAcademicYearResult | null>(null);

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
    setSourceYearTerm(defaultDstCode);
    setTargetAcademicYear(getNextAcademicYear(cleanActiveYear));

    setOverwriteExisting(false);
    setIsSafetyConfirmed(false);
    setConfirmationWord('');
    setProgress(null);
    setCopyResult(null);
    setPromoteResult(null);

    // Load students for wizard promotion map
    const students = getStoredStudents();
    setAllStudents(students);

    const initialPromoMap: Record<string, string> = {};
    const initialGrads: string[] = [];
    students.forEach((s) => {
      const gradeNum = getGradeNumberFromClass(s.kelas);
      if (gradeNum >= 6 || isKelas6Class(s.kelas)) {
        initialGrads.push(s.id);
      } else {
        initialPromoMap[s.id] = getPromotedClass(s.kelas);
      }
    });
    setPromotionMap(initialPromoMap);
    setGraduatedStudentIds(initialGrads);
  }, [isOpen, activeYear, activeSemester, optionCodes]);

  const sourceParsed = useMemo(() => parseSemesterCode(sourceCode), [sourceCode]);
  const targetParsed = useMemo(() => parseSemesterCode(targetCode), [targetCode]);
  const isSameTerm = sourceCode === targetCode;

  const sourceYearParsed = useMemo(() => parseSemesterCode(sourceYearTerm), [sourceYearTerm]);

  // Target Check for Mode A
  useEffect(() => {
    if (!isOpen || activeTab !== 'semester' || isSameTerm) {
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
  }, [isOpen, activeTab, isSameTerm, targetParsed.year, targetParsed.semester, npsn]);

  const sourceSummary = useMemo(
    () => (isOpen ? inspectTermCopyableSummary(sourceParsed.year, sourceParsed.semester, npsn) : null),
    [isOpen, sourceParsed.year, sourceParsed.semester, npsn]
  );

  const grade6Students = useMemo(
    () => allStudents.filter((s) => getGradeNumberFromClass(s.kelas) >= 6 || isKelas6Class(s.kelas)),
    [allStudents]
  );

  const activePromoStudents = useMemo(
    () => allStudents.filter((s) => getGradeNumberFromClass(s.kelas) < 6 && !isKelas6Class(s.kelas)),
    [allStudents]
  );

  if (!isOpen) return null;

  const targetHasExistingData = Boolean(targetCheck?.hasData);
  const canStartSemesterCopy =
    !isCopying &&
    !isCheckingTarget &&
    !isSameTerm &&
    isSafetyConfirmed &&
    (!targetHasExistingData || overwriteExisting);

  const canStartPromotion =
    !isCopying &&
    isSafetyConfirmed &&
    confirmationWord.trim().toUpperCase() === 'NAIK KELAS';

  const handleExecuteSemesterCopy = async () => {
    if (isSameTerm) {
      showToast('Semester Sumber dan Semester Tujuan tidak boleh sama.', 'error');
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
      showToast(
        `Berhasil menyalin data semester ${result.sourceCode} → ${result.targetCode} (${result.counts.activeStudentsCopied} murid aktif)!`,
        'success'
      );
    } catch (err: any) {
      showToast(err?.message || 'Gagal menyalin data semester ke Firestore.', 'error');
    } finally {
      setIsCopying(false);
    }
  };

  const handleExecutePromotion = async () => {
    if (!isSafetyConfirmed) {
      showToast('Centang konfirmasi keamanan terlebih dahulu.', 'error');
      return;
    }
    if (confirmationWord.trim().toUpperCase() !== 'NAIK KELAS') {
      showToast('Ketik kata konfirmasi "NAIK KELAS" dengan benar.', 'error');
      return;
    }

    setIsCopying(true);
    setPromoteResult(null);
    setProgress({
      stepKey: 'init',
      stepLabel: `Memproses kenaikan tahun ajaran ke ${targetAcademicYear}...`,
      percent: 4,
    });

    try {
      const result = await executePromoteAcademicYear({
        sourceYear: sourceYearParsed.year,
        sourceSemester: sourceYearParsed.semester,
        targetYear: targetAcademicYear,
        targetSemester: 'Semester 1',
        promotionMap,
        graduatedStudentIds,
        copyKktp: copyKktpYear,
        copyExamBank: copyExamBankYear,
        overwriteExisting: true,
        updatedBy,
        npsn,
        onProgress: (p) => setProgress(p),
      });

      setPromoteResult(result);
      onCopiedSuccess?.(result.targetYear, result.targetSemester);
      showToast(
        `Berhasil menaikkan tahun ajaran ke ${targetAcademicYear} (${result.counts.promotedCount} murid naik kelas, ${result.counts.graduatedCount} lulus/alumni)!`,
        'success'
      );
    } catch (err: any) {
      showToast(err?.message || 'Gagal memproses kenaikan tahun ajaran ke Firestore.', 'error');
    } finally {
      setIsCopying(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[920] bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 overflow-y-auto">
      <div className="bg-white rounded-3xl shadow-2xl border border-rose-100 max-w-4xl w-full overflow-hidden my-auto flex flex-col max-h-[90vh]">
        {/* Header Modal */}
        <div className="bg-gradient-to-r from-rose-700 via-rose-600 to-red-600 px-5 sm:px-6 py-4 text-white flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-2xl bg-white/15 border border-white/25 flex items-center justify-center shrink-0">
              <Copy className="w-5 h-5 text-yellow-300" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display font-black text-base sm:text-lg leading-tight truncate">
                Manajemen Transisi Semester &amp; Tahun Ajaran — SERBU 21
              </h2>
              <p className="text-[11px] sm:text-xs text-rose-100 truncate">
                Transisi aman antar semester atau kenaikan tahun ajaran baru &amp; kelulusan Kelas 6.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isCopying}
            className="w-9 h-9 rounded-xl bg-white/15 hover:bg-white/25 disabled:opacity-40 text-white flex items-center justify-center cursor-pointer transition shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tab Navigation */}
        <div className="flex border-b border-slate-200 bg-slate-50 px-5 pt-3 shrink-0 gap-3">
          <button
            type="button"
            onClick={() => {
              if (!isCopying) {
                setActiveTab('semester');
                setCopyResult(null);
                setPromoteResult(null);
              }
            }}
            className={`pb-3 px-4 font-display font-extrabold text-xs sm:text-sm border-b-2 transition cursor-pointer flex items-center gap-2 ${
              activeTab === 'semester'
                ? 'border-rose-600 text-rose-700 bg-white rounded-t-xl shadow-xs'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <Copy className="w-4 h-4" />
            <span>Mode A: Ganti Semester (S1 Ganjil → S2 Genap)</span>
          </button>
          <button
            type="button"
            onClick={() => {
              if (!isCopying) {
                setActiveTab('academic_year');
                setCopyResult(null);
                setPromoteResult(null);
              }
            }}
            className={`pb-3 px-4 font-display font-extrabold text-xs sm:text-sm border-b-2 transition cursor-pointer flex items-center gap-2 ${
              activeTab === 'academic_year'
                ? 'border-indigo-600 text-indigo-700 bg-white rounded-t-xl shadow-xs'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <GraduationCap className="w-4 h-4" />
            <span>Mode B: Ganti Tahun Ajaran Baru &amp; Naik Kelas</span>
          </button>
        </div>

        {/* Body Content */}
        <div className="p-5 sm:p-6 space-y-5 overflow-y-auto flex-1">
          {activeTab === 'semester' ? (
            /* ================= MODE A: GANTI SEMESTER ================= */
            <div className="space-y-5 animate-in fade-in duration-200">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-700">
                  Pilih Semester Sumber (Arsip Asal) dan Semester Tujuan (Aktif Baru).
                </span>
                <span className="text-[11px] font-bold text-slate-500">
                  Maks. {MAX_FIRESTORE_BATCH_OPS} operasi/batch writeBatch
                </span>
              </div>

              {/* Dropdown Source & Target Semester */}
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
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-white text-xs font-extrabold text-slate-800 outline-none"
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
                      <span>• {sourceSummary.ekskulCount} ekskul</span>
                      <span>• {sourceSummary.cbtExamCount} CBT</span>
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
                    className="w-full px-3 py-2.5 rounded-xl border border-rose-300 bg-white text-xs font-extrabold text-slate-800 outline-none"
                  >
                    {semesterOptions.map((opt) => (
                      <option key={opt.code} value={opt.code}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                  <div className="text-[11px] text-slate-500 font-semibold pt-0.5">
                    {isCheckingTarget
                      ? 'Memeriksa data di semester tujuan...'
                      : targetHasExistingData
                      ? 'Terdeteksi data eksisting di semester tujuan.'
                      : 'Semester tujuan masih bersih.'}
                  </div>
                </div>
              </div>

              {isSameTerm && (
                <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-300 text-xs text-rose-800 font-bold flex items-center gap-2.5">
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>Validasi gagal: Semester Sumber dan Semester Tujuan tidak boleh sama.</span>
                </div>
              )}

              {/* Checklist Mode A */}
              <div className="space-y-4">
                {/* Wajib Disalin */}
                <div className="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-4 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="font-display font-black text-xs text-emerald-950 flex items-center gap-2">
                      <Lock className="w-4 h-4 text-emerald-600" />
                      <span>1. Wajib Disalin</span>
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-emerald-600 text-white text-[10px] font-black uppercase">
                      Terkunci
                    </span>
                  </div>
                  <div className="space-y-2">
                    {MANDATORY_ITEMS_SEMESTER.map((item) => (
                      <div key={item.id} className="p-2.5 rounded-xl bg-white border border-emerald-200 text-xs flex items-start gap-2.5">
                        <input type="checkbox" checked disabled className="mt-0.5 w-4 h-4 accent-emerald-600 rounded shrink-0 cursor-not-allowed" />
                        <div>
                          <div className="font-extrabold text-slate-800">{item.title}</div>
                          <div className="text-[11px] text-slate-500">{item.detail}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Opsional Mode A */}
                <div className="rounded-2xl border border-sky-200 bg-sky-50/50 p-4 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="font-display font-black text-xs text-sky-950 flex items-center gap-2">
                      <FileCheck2 className="w-4 h-4 text-sky-600" />
                      <span>2. Opsional (Bisa Dicentang/Dilepas)</span>
                    </span>
                  </div>
                  <div className="space-y-2">
                    <label className="flex items-start gap-2.5 p-3 rounded-xl bg-white border border-sky-200 cursor-pointer">
                      <input type="checkbox" disabled={isCopying} checked={copyKktp} onChange={(e) => setCopyKktp(e.target.checked)} className="mt-0.5 w-4 h-4 accent-sky-600 rounded shrink-0" />
                      <div className="text-xs font-extrabold text-slate-800">
                        Target KKTP &amp; interval nilai per mapel (termasuk penyesuaian interval MBK)
                      </div>
                    </label>
                    <label className="flex items-start gap-2.5 p-3 rounded-xl bg-white border border-sky-200 cursor-pointer">
                      <input type="checkbox" disabled={isCopying} checked={copyExamBank} onChange={(e) => setCopyExamBank(e.target.checked)} className="mt-0.5 w-4 h-4 accent-sky-600 rounded shrink-0" />
                      <div className="text-xs font-extrabold text-slate-800">
                        Bank Soal TKA / CBT &amp; Try Out (soal, kunci jawaban, &amp; media saja; tanpa skor)
                      </div>
                    </label>
                    <label className="flex items-start gap-2.5 p-3 rounded-xl bg-white border border-sky-200 cursor-pointer">
                      <input type="checkbox" disabled={isCopying} checked={copyRaporTemplate} onChange={(e) => setCopyRaporTemplate(e.target.checked)} className="mt-0.5 w-4 h-4 accent-sky-600 rounded shrink-0" />
                      <div className="text-xs font-extrabold text-slate-800">
                        Template format rapor &amp; pengaturan kop dokumen
                      </div>
                    </label>
                  </div>
                </div>

                {/* Otomatis Dikosongkan */}
                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-display font-black text-xs text-slate-800 flex items-center gap-2">
                      <Ban className="w-4 h-4 text-slate-500" />
                      <span>3. Otomatis Dikosongkan (Tidak Disalin)</span>
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] text-slate-600">
                    {AUTO_CLEARED_ITEMS.map((text, idx) => (
                      <div key={idx} className="p-2.5 rounded-xl bg-white border border-slate-200 font-semibold">
                        • {text}
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Progress & Result for Mode A */}
              {(isCopying || progress) && !copyResult && (
                <div className="p-4 rounded-2xl bg-indigo-50 border border-indigo-200 space-y-2">
                  <div className="flex items-center justify-between text-xs font-extrabold text-indigo-950">
                    <span>{progress?.stepLabel || 'Memproses penyalinan data...'}</span>
                    <span>{progress?.percent ?? 0}%</span>
                  </div>
                  <div className="w-full h-2.5 bg-indigo-100 rounded-full overflow-hidden">
                    <div className="h-full bg-indigo-600 transition-all duration-300" style={{ width: `${progress?.percent ?? 4}%` }} />
                  </div>
                </div>
              )}

              {copyResult && (
                <div className="p-4 rounded-2xl bg-emerald-50 border-2 border-emerald-300 space-y-2 text-xs">
                  <div className="font-display font-black text-emerald-950 text-sm flex items-center gap-2">
                    <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                    <span>Salin Data Semester Berhasil ({copyResult.sourceCode} → {copyResult.targetCode})</span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <div className="p-2 bg-white rounded-xl border border-emerald-200">
                      <div>Murid Aktif</div>
                      <div className="font-black text-sm">{copyResult.counts.activeStudentsCopied}</div>
                    </div>
                    <div className="p-2 bg-white rounded-xl border border-emerald-200">
                      <div>Mapel Disalin</div>
                      <div className="font-black text-sm">{copyResult.counts.subjectsCopied}</div>
                    </div>
                    <div className="p-2 bg-white rounded-xl border border-emerald-200">
                      <div>Bank Soal CBT</div>
                      <div className="font-black text-sm">{copyResult.counts.cbtExamsCopied}</div>
                    </div>
                    <div className="p-2 bg-white rounded-xl border border-emerald-200">
                      <div>Batch Firestore</div>
                      <div className="font-black text-sm">{copyResult.counts.firestoreBatches}</div>
                    </div>
                  </div>
                </div>
              )}

              {!copyResult && (
                <label className="flex items-start gap-2.5 p-3.5 rounded-2xl bg-rose-50 border border-rose-200 cursor-pointer text-xs">
                  <input type="checkbox" disabled={isCopying} checked={isSafetyConfirmed} onChange={(e) => setIsSafetyConfirmed(e.target.checked)} className="mt-0.5 w-4 h-4 accent-rose-600 rounded shrink-0 cursor-pointer" />
                  <span className="font-semibold text-rose-950">
                    Saya memahami bahwa data sumber akan tetap tersimpan sebagai arsip dan nilai semester baru dimulai bersih dari nol.
                  </span>
                </label>
              )}

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                {copyResult ? (
                  <button type="button" onClick={onClose} className="px-5 py-2.5 rounded-2xl bg-emerald-600 text-white font-black text-xs cursor-pointer">
                    Tutup &amp; Gunakan Semester Baru
                  </button>
                ) : (
                  <>
                    <button type="button" onClick={onClose} disabled={isCopying} className="px-4 py-2.5 rounded-2xl bg-slate-100 font-bold text-xs cursor-pointer">
                      Batal
                    </button>
                    <button type="button" disabled={!canStartSemesterCopy} onClick={() => void handleExecuteSemesterCopy()} className="px-5 py-2.5 rounded-2xl bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white font-black text-xs shadow-md cursor-pointer">
                      {isCopying ? 'Menyalin Data...' : 'Mulai Salin Data Semester'}
                    </button>
                  </>
                )}
              </div>
            </div>
          ) : (
            /* ================= MODE B: GANTI TAHUN AJARAN BARU & KENAIKAN KELAS ================= */
            <div className="space-y-5 animate-in fade-in duration-200">
              <div className="p-4 rounded-2xl bg-indigo-50 border border-indigo-200 text-xs text-indigo-950 space-y-1">
                <div className="font-display font-black text-sm flex items-center gap-2">
                  <GraduationCap className="w-5 h-5 text-indigo-600" />
                  <span>Wizard Transisi Tahun Ajaran Baru &amp; Kenaikan Kelas (1–5)</span>
                </div>
                <p>
                  Siswa <strong>Kelas 6</strong> akan otomatis diluluskan dan diarsipkan ke Portal Alumni. Siswa <strong>Kelas 1–5</strong> akan naik satu tingkat ke atas ke tahun ajaran baru.
                </p>
              </div>

              {/* Setup Tahun */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-slate-50 p-4 rounded-2xl border border-slate-200">
                <div className="space-y-1">
                  <label className="block text-[11px] font-black uppercase text-slate-600">Arsip Sumber (Akhir Tahun)</label>
                  <select
                    value={sourceYearTerm}
                    disabled={isCopying}
                    onChange={(e) => setSourceYearTerm(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-bold"
                  >
                    {semesterOptions.map((opt) => (
                      <option key={opt.code} value={opt.code}>{opt.label}</option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="block text-[11px] font-black uppercase text-indigo-700">Tahun Ajaran Baru (Tujuan)</label>
                  <input
                    type="text"
                    value={targetAcademicYear}
                    disabled={isCopying}
                    onChange={(e) => setTargetAcademicYear(e.target.value)}
                    placeholder="Contoh: 2027/2028"
                    className="w-full px-3 py-2 rounded-xl border border-indigo-300 bg-white text-xs font-black text-indigo-950"
                  />
                </div>
              </div>

              {/* Wizard Preview Rombel & Kenaikan Kelas */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-display font-black text-xs text-slate-800 flex items-center gap-2">
                    <Users className="w-4 h-4 text-indigo-600" />
                    <span>Preview Kelulusan Kelas 6 &amp; Kenaikan Kelas 1–5</span>
                  </h3>
                  <div className="flex gap-2 text-[11px] font-bold">
                    <span className="px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                      Lulus Kelas 6: {grade6Students.length} murid
                    </span>
                    <span className="px-2.5 py-0.5 rounded-full bg-indigo-100 text-indigo-800">
                      Naik Kelas 1–5: {activePromoStudents.length} murid
                    </span>
                  </div>
                </div>

                {/* Grade 6 Graduation Summary Box */}
                <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-950 space-y-1.5">
                  <div className="font-bold flex items-center gap-1.5 text-emerald-900">
                    <GraduationCap className="w-4 h-4" />
                    <span>Siswa Kelas 6 yang Akan Diluluskan ke Portal Alumni ({grade6Students.length} siswa):</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5 pt-1 max-h-24 overflow-y-auto">
                    {grade6Students.length > 0 ? (
                      grade6Students.map((s) => (
                        <span key={s.id} className="px-2 py-0.5 bg-white rounded-lg border border-emerald-300 text-[11px] font-bold text-slate-800">
                          {s.nama} ({s.kelas})
                        </span>
                      ))
                    ) : (
                      <span className="italic text-slate-500">Tidak ada siswa Kelas 6 terdeteksi.</span>
                    )}
                  </div>
                </div>

                {/* Grades 1-5 Promotion Table/List */}
                <div className="border border-slate-200 rounded-2xl overflow-hidden max-h-60 overflow-y-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="bg-slate-100 text-slate-700 uppercase font-black text-[10px] sticky top-0">
                      <tr>
                        <th className="p-2.5">Nama Siswa</th>
                        <th className="p-2.5">NISN</th>
                        <th className="p-2.5">Kelas Saat Ini</th>
                        <th className="p-2.5">Kelas Baru (Tahun Depan)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-semibold">
                      {activePromoStudents.map((s) => {
                        const currentTargetClass = promotionMap[s.id] || getPromotedClass(s.kelas);
                        return (
                          <tr key={s.id} className="hover:bg-slate-50">
                            <td className="p-2.5 font-bold text-slate-900">{s.nama}</td>
                            <td className="p-2.5 font-mono text-slate-500">{s.nisn || '-'}</td>
                            <td className="p-2.5 text-slate-600">{s.kelas}</td>
                            <td className="p-2.5">
                              <select
                                value={currentTargetClass}
                                disabled={isCopying}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setPromotionMap((prev) => ({ ...prev, [s.id]: val }));
                                }}
                                className="px-2.5 py-1 rounded-xl border border-slate-300 bg-white text-xs font-black text-indigo-900"
                              >
                                {CLASSES_LIST.map((cls) => (
                                  <option key={cls} value={cls}>
                                    {cls}
                                  </option>
                                ))}
                              </select>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Options for Mode B */}
              <div className="rounded-2xl border border-sky-200 bg-sky-50/50 p-4 space-y-2">
                <span className="font-display font-black text-xs text-sky-950 block">Opsional Tahun Ajaran Baru:</span>
                <label className="flex items-center gap-2 text-xs font-bold text-slate-800 cursor-pointer">
                  <input type="checkbox" disabled={isCopying} checked={copyKktpYear} onChange={(e) => setCopyKktpYear(e.target.checked)} className="w-4 h-4 accent-sky-600 rounded" />
                  <span>Salin Target KKTP &amp; Interval Nilai sebagai acuan awal tahun baru</span>
                </label>
                <label className="flex items-center gap-2 text-xs font-bold text-slate-800 cursor-pointer">
                  <input type="checkbox" disabled={isCopying} checked={copyExamBankYear} onChange={(e) => setCopyExamBankYear(e.target.checked)} className="w-4 h-4 accent-sky-600 rounded" />
                  <span>Salin Bank Soal CBT / TKA &amp; Try Out ke tahun baru (draft, tanpa skor)</span>
                </label>
              </div>

              {promoteResult && (
                <div className="p-4 rounded-2xl bg-emerald-50 border-2 border-emerald-300 space-y-2 text-xs">
                  <div className="font-display font-black text-emerald-950 text-sm flex items-center gap-2">
                    <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                    <span>Transisi Tahun Ajaran Baru Berhasil ({promoteResult.targetYear})</span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <div className="p-2 bg-white rounded-xl border border-emerald-200">
                      <div>Naik Kelas</div>
                      <div className="font-black text-sm">{promoteResult.counts.promotedCount}</div>
                    </div>
                    <div className="p-2 bg-white rounded-xl border border-emerald-200">
                      <div>Lulus Kelas 6</div>
                      <div className="font-black text-sm">{promoteResult.counts.graduatedCount}</div>
                    </div>
                    <div className="p-2 bg-white rounded-xl border border-emerald-200">
                      <div>Mapel Disalin</div>
                      <div className="font-black text-sm">{promoteResult.counts.subjectsCopied}</div>
                    </div>
                    <div className="p-2 bg-white rounded-xl border border-emerald-200">
                      <div>Batch Firestore</div>
                      <div className="font-black text-sm">{promoteResult.counts.firestoreBatches}</div>
                    </div>
                  </div>
                </div>
              )}

              {/* Double Confirmation for Mode B */}
              {!promoteResult && (
                <div className="p-4 rounded-2xl bg-rose-50 border-2 border-rose-300 space-y-3 text-xs">
                  <label className="flex items-start gap-2.5 cursor-pointer">
                    <input type="checkbox" disabled={isCopying} checked={isSafetyConfirmed} onChange={(e) => setIsSafetyConfirmed(e.target.checked)} className="mt-0.5 w-4 h-4 accent-rose-600 rounded shrink-0 cursor-pointer" />
                    <span className="font-semibold text-rose-950">
                      Saya memahami bahwa data tahun ajaran sumber akan tetap tersimpan utuh sebagai arsip dan rombel tahun ajaran baru akan dimulai bersih.
                    </span>
                  </label>
                  <div className="space-y-1">
                    <label className="block font-bold text-rose-900">
                      Ketik kata konfirmasi <code className="px-1.5 py-0.5 bg-rose-200 rounded font-mono text-rose-950">NAIK KELAS</code> di bawah untuk mengaktifkan tombol eksekusi:
                    </label>
                    <input
                      type="text"
                      disabled={isCopying}
                      value={confirmationWord}
                      onChange={(e) => setConfirmationWord(e.target.value)}
                      placeholder="Ketik NAIK KELAS"
                      className="w-full px-3 py-2 rounded-xl border border-rose-300 bg-white font-mono font-black uppercase text-xs text-rose-900"
                    />
                  </div>
                </div>
              )}

              {/* Progress Bar Mode B */}
              {(isCopying || progress) && !promoteResult && (
                <div className="p-4 rounded-2xl bg-indigo-50 border border-indigo-200 space-y-2">
                  <div className="flex items-center justify-between text-xs font-extrabold text-indigo-950">
                    <span>{progress?.stepLabel || 'Memproses kenaikan tahun ajaran...'}</span>
                    <span>{progress?.percent ?? 0}%</span>
                  </div>
                  <div className="w-full h-2.5 bg-indigo-100 rounded-full overflow-hidden">
                    <div className="h-full bg-indigo-600 transition-all duration-300" style={{ width: `${progress?.percent ?? 4}%` }} />
                  </div>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                {promoteResult ? (
                  <button type="button" onClick={onClose} className="px-5 py-2.5 rounded-2xl bg-emerald-600 text-white font-black text-xs cursor-pointer">
                    Tutup &amp; Gunakan Tahun Ajaran {promoteResult.targetYear}
                  </button>
                ) : (
                  <>
                    <button type="button" onClick={onClose} disabled={isCopying} className="px-4 py-2.5 rounded-2xl bg-slate-100 font-bold text-xs cursor-pointer">
                      Batal
                    </button>
                    <button type="button" disabled={!canStartPromotion} onClick={() => void handleExecutePromotion()} className="px-5 py-2.5 rounded-2xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed text-white font-black text-xs shadow-md cursor-pointer">
                      {isCopying ? 'Memproses Transisi...' : '🚀 Mulai Transisi Tahun Ajaran Baru'}
                    </button>
                  </>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
