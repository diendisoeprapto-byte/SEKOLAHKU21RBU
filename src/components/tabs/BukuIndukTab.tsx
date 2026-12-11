import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Search,
  Save,
  Printer,
  FileDown,
  FileSpreadsheet,
  RefreshCw,
  CheckCircle2,
  UserCheck,
  GraduationCap,
  ArrowRightLeft,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Image as ImageIcon,
  RotateCcw,
} from 'lucide-react';
import {
  ActiveUser,
  AttendanceRecord,
  SchoolProfile,
  Student,
  Subject,
  Teacher,
  hasAdminMenuAccess,
  isReadOnlyRole,
  resolveTeacherHomeroomClass,
} from '../../types';
import { CLASSES_LIST, getStoredSubjectsForClass } from '../../utils/storage';
import {
  BUKU_INDUK_SEMESTER_SLOTS,
  BukuIndukRecord,
  buildInitialBukuIndukFromStudent,
  downloadBukuIndukPdf,
  exportBukuIndukExcel,
  saveBukuIndukRecord,
  subscribeToBukuIndukCollection,
  syncRaporSemesterToBukuInduk,
} from '../../utils/bukuIndukFirestore';
import { formatNipLabel, resolveKepalaSekolah } from '../../utils/teacherSync';
import { loadAllFinalGradesForClassFromCloud } from '../../utils/finalGradeFirestore';
import { RaporWatermarkLayer } from '../RaporWatermarkLayer';
import {
  RAPOR_WATERMARK_CHANGED_EVENT,
  RaporWatermarkMode,
  compressWatermarkImageFile,
  getStoredCustomRaporWatermarkUrl,
  getStoredRaporWatermarkMode,
  resolveEffectiveWatermarkUrl,
  setStoredCustomRaporWatermarkUrl,
  setStoredRaporWatermarkMode,
} from '../../utils/raporWatermark';

interface Props {
  profile: SchoolProfile;
  students: Student[];
  teachers: Teacher[];
  subjects?: Subject[];
  attendanceRecords?: Record<string, AttendanceRecord>;
  activeClass: string;
  activeYear: string;
  activeSemester: string;
  activeUser: ActiveUser;
  showToast: (msg: string, type?: 'success' | 'error') => void;
}

const ROWS_PER_PAGE = 25;

export const BukuIndukTab: React.FC<Props> = ({
  profile,
  students,
  teachers,
  subjects = [],
  attendanceRecords = {},
  activeClass,
  activeYear,
  activeSemester,
  activeUser,
  showToast,
}) => {
  const isReadOnly = isReadOnlyRole(activeUser.role);
  const isAdmin = hasAdminMenuAccess(activeUser);
  const homeroomClass = resolveTeacherHomeroomClass(activeUser, teachers);

  const [classFilter, setClassFilter] = useState<string>(
    isAdmin ? activeClass || 'SEMUA' : homeroomClass || activeClass || 'SEMUA'
  );
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [currentPage, setCurrentPage] = useState(1);

  const [cloudMap, setCloudMap] = useState<Record<string, BukuIndukRecord>>({});
  const [selectedStudentId, setSelectedStudentId] = useState<string>('');
  const [paperSize, setPaperSize] = useState<'A4' | 'F4'>('A4');
  const [watermarkMode, setWatermarkMode] = useState<RaporWatermarkMode>(() =>
    getStoredRaporWatermarkMode()
  );
  const [customWatermarkUrl, setCustomWatermarkUrl] = useState<string>(() =>
    getStoredCustomRaporWatermarkUrl()
  );
  const watermarkInputRef = useRef<HTMLInputElement>(null);
  const [expandedSlotKey, setExpandedSlotKey] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isSyncingSemester, setIsSyncingSemester] = useState(false);
  const [isDownloadingPdf, setIsDownloadingPdf] = useState(false);

  useEffect(() => {
    const syncWatermarkState = () => {
      setWatermarkMode(getStoredRaporWatermarkMode());
      setCustomWatermarkUrl(getStoredCustomRaporWatermarkUrl());
    };
    window.addEventListener(RAPOR_WATERMARK_CHANGED_EVENT, syncWatermarkState);
    window.addEventListener('storage', syncWatermarkState);
    return () => {
      window.removeEventListener(RAPOR_WATERMARK_CHANGED_EVENT, syncWatermarkState);
      window.removeEventListener('storage', syncWatermarkState);
    };
  }, []);

  const effectiveWatermarkUrl = useMemo(
    () => resolveEffectiveWatermarkUrl(profile.logoSekolahUrl, customWatermarkUrl),
    [profile.logoSekolahUrl, customWatermarkUrl]
  );

  const handleChangeWatermarkMode = (nextMode: RaporWatermarkMode) => {
    setWatermarkMode(nextMode);
    setStoredRaporWatermarkMode(nextMode);
  };

  const handleUploadCustomWatermark = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      showToast('Pilih berkas gambar PNG, JPG, WebP, atau SVG untuk watermark.', 'error');
      return;
    }
    try {
      const compressed = await compressWatermarkImageFile(file);
      setStoredCustomRaporWatermarkUrl(compressed);
      setCustomWatermarkUrl(compressed);
      if (watermarkMode === 'none') {
        setWatermarkMode('warna');
        setStoredRaporWatermarkMode('warna');
      }
      showToast('Gambar watermark kustom berhasil diterapkan.', 'success');
    } catch (err: any) {
      showToast(err?.message || 'Gagal memproses gambar watermark kustom.', 'error');
    }
  };

  const handleResetCustomWatermark = () => {
    setStoredCustomRaporWatermarkUrl(null);
    setCustomWatermarkUrl('');
    showToast('Watermark dikembalikan ke logo resmi sekolah.', 'success');
  };

  // Debounce pencarian 250ms agar perpindahan & ketikan ringan di HP/laptop
  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(searchInput.trim().toLowerCase());
      setCurrentPage(1);
    }, 250);
    return () => clearTimeout(t);
  }, [searchInput]);

  // Scoped Firestore listener (hanya aktif saat tab Buku Induk dibuka)
  useEffect(() => {
    const unsub = subscribeToBukuIndukCollection(
      (merged) => setCloudMap(merged),
      () => {},
      profile.npsn
    );
    return () => {
      unsub();
    };
  }, [profile.npsn]);

  const filteredStudents = useMemo(() => {
    return students
      .filter((s) => {
        if (classFilter !== 'SEMUA' && s.kelas !== classFilter) return false;
        if (!debouncedSearch) return true;
        return (
          s.nama.toLowerCase().includes(debouncedSearch) ||
          (s.nis || '').toLowerCase().includes(debouncedSearch) ||
          (s.nisn || '').toLowerCase().includes(debouncedSearch) ||
          (s.nipd || '').toLowerCase().includes(debouncedSearch) ||
          (s.nik || '').toLowerCase().includes(debouncedSearch) ||
          (s.kelas || '').toLowerCase().includes(debouncedSearch)
        );
      })
      .sort((a, b) => (a.nama || '').localeCompare(b.nama || '', 'id', { sensitivity: 'base' }));
  }, [students, classFilter, debouncedSearch]);

  const totalPages = Math.max(1, Math.ceil(filteredStudents.length / ROWS_PER_PAGE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedStudents = useMemo(() => {
    const start = (safePage - 1) * ROWS_PER_PAGE;
    return filteredStudents.slice(start, start + ROWS_PER_PAGE);
  }, [filteredStudents, safePage]);

  useEffect(() => {
    if (
      filteredStudents.length > 0 &&
      (!selectedStudentId || !filteredStudents.some((s) => s.id === selectedStudentId))
    ) {
      setSelectedStudentId(filteredStudents[0].id);
    }
  }, [filteredStudents, selectedStudentId]);

  const selectedStudent = useMemo(
    () => filteredStudents.find((s) => s.id === selectedStudentId) || filteredStudents[0] || null,
    [filteredStudents, selectedStudentId]
  );

  const [draftRecord, setDraftRecord] = useState<BukuIndukRecord | null>(null);

  useEffect(() => {
    if (!selectedStudent) {
      setDraftRecord(null);
      return;
    }
    const existing = cloudMap[selectedStudent.id];
    setDraftRecord(buildInitialBukuIndukFromStudent(selectedStudent, profile.npsn, existing));
  }, [selectedStudent, cloudMap, profile.npsn]);

  const kepsek = useMemo(() => resolveKepalaSekolah(teachers, profile), [teachers, profile]);
  const printDateStr = useMemo(
    () =>
      new Date().toLocaleDateString('id-ID', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      }),
    []
  );

  const handleSaveDraft = async () => {
    if (!draftRecord || isReadOnly) return;
    setIsSaving(true);
    try {
      const saved = await saveBukuIndukRecord(draftRecord, profile.npsn);
      setCloudMap((prev) => ({ ...prev, [saved.studentId]: saved }));
      showToast(`Buku Induk ${saved.nama} berhasil disimpan.`, 'success');
    } catch (err: any) {
      showToast(`Gagal menyimpan Buku Induk: ${err?.message || 'Coba lagi'}`, 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const handleSyncActiveStudentSemester = async () => {
    if (!selectedStudent || isReadOnly) return;
    setIsSyncingSemester(true);
    try {
      await loadAllFinalGradesForClassFromCloud(
        activeYear,
        activeSemester,
        selectedStudent.kelas,
        profile.npsn
      );
      const classSubjects = getStoredSubjectsForClass(selectedStudent.kelas);
      const effectiveSubs = classSubjects.length > 0 ? classSubjects : subjects;
      const synced = await syncRaporSemesterToBukuInduk({
        student: selectedStudent,
        academicYear: activeYear,
        semester: activeSemester,
        className: selectedStudent.kelas,
        subjects: effectiveSubs,
        attendanceRecords,
        npsn: profile.npsn,
      });
      if (synced) {
        setCloudMap((prev) => ({ ...prev, [synced.studentId]: synced }));
        setDraftRecord(synced);
        showToast(
          `Nilai ${activeSemester} (${activeYear}) untuk ${selectedStudent.nama} berhasil direkam ke Buku Induk.`,
          'success'
        );
      } else {
        showToast('Sinkronisasi semester tidak dapat diselesaikan.', 'error');
      }
    } catch (err: any) {
      showToast(`Gagal sinkronisasi semester: ${err?.message || ''}`, 'error');
    } finally {
      setIsSyncingSemester(false);
    }
  };

  const handleSyncWholeFilteredClass = async () => {
    if (isReadOnly || filteredStudents.length === 0) return;
    setIsSyncingSemester(true);
    try {
      const targetClass =
        classFilter !== 'SEMUA' ? classFilter : selectedStudent?.kelas || activeClass;
      await loadAllFinalGradesForClassFromCloud(activeYear, activeSemester, targetClass, profile.npsn);
      const targetList = filteredStudents.filter((s) =>
        classFilter !== 'SEMUA' ? s.kelas === classFilter : s.kelas === targetClass
      );
      const classSubjects = getStoredSubjectsForClass(targetClass);
      const effectiveSubs = classSubjects.length > 0 ? classSubjects : subjects;

      const results = await Promise.allSettled(
        targetList.map((st) =>
          syncRaporSemesterToBukuInduk({
            student: st,
            academicYear: activeYear,
            semester: activeSemester,
            className: st.kelas,
            subjects: effectiveSubs,
            attendanceRecords,
            npsn: profile.npsn,
          })
        )
      );

      let successCount = 0;
      const nextPatch: Record<string, BukuIndukRecord> = {};
      results.forEach((r) => {
        if (r.status === 'fulfilled' && r.value) {
          successCount += 1;
          nextPatch[r.value.studentId] = r.value;
        }
      });

      if (Object.keys(nextPatch).length > 0) {
        setCloudMap((prev) => ({ ...prev, ...nextPatch }));
      }
      showToast(
        `Berhasil merekam ${successCount} dari ${targetList.length} siswa kelas ${targetClass} ke Buku Induk.`,
        'success'
      );
    } catch (err: any) {
      showToast(`Gagal sinkronisasi massal: ${err?.message || ''}`, 'error');
    } finally {
      setIsSyncingSemester(false);
    }
  };

  const buildCohortRecords = (): BukuIndukRecord[] =>
    filteredStudents.map((st) => buildInitialBukuIndukFromStudent(st, profile.npsn, cloudMap[st.id]));

  const handleDownloadPdfSingle = async () => {
    if (!draftRecord) return;
    setIsDownloadingPdf(true);
    try {
      await downloadBukuIndukPdf({
        records: [draftRecord],
        profile,
        paperSize,
        watermarkMode,
        watermarkUrl: effectiveWatermarkUrl,
      });
      showToast(`PDF Buku Induk (${paperSize}) untuk ${draftRecord.nama} diunduh.`, 'success');
    } catch (err: any) {
      showToast(`Gagal mengunduh PDF Buku Induk: ${err?.message || 'Coba lagi'}`, 'error');
    } finally {
      setIsDownloadingPdf(false);
    }
  };

  const handleDownloadPdfCohort = async () => {
    const records = buildCohortRecords();
    if (records.length === 0) return;
    setIsDownloadingPdf(true);
    try {
      await downloadBukuIndukPdf({
        records,
        profile,
        paperSize,
        watermarkMode,
        watermarkUrl: effectiveWatermarkUrl,
      });
      showToast(`PDF Buku Induk massal (${records.length} siswa, ${paperSize}) diunduh.`, 'success');
    } catch (err: any) {
      showToast(`Gagal mengunduh PDF Buku Induk: ${err?.message || 'Coba lagi'}`, 'error');
    } finally {
      setIsDownloadingPdf(false);
    }
  };

  const handleDownloadExcelSingle = () => {
    if (!draftRecord) return;
    const safeName = draftRecord.nama.replace(/[^a-zA-Z0-9_-]/g, '_');
    exportBukuIndukExcel([draftRecord], profile, `Buku_Induk_${safeName}.xlsx`);
    showToast(`Excel Buku Induk ${draftRecord.nama} berhasil diunduh.`, 'success');
  };

  const handleDownloadExcelCohort = () => {
    const records = buildCohortRecords();
    if (records.length === 0) return;
    const clsSuffix = classFilter === 'SEMUA' ? 'Semua_Kelas' : classFilter.replace(/\s+/g, '_');
    exportBukuIndukExcel(records, profile, `Buku_Induk_${clsSuffix}_${profile.npsn}.xlsx`);
    showToast(`Excel Buku Induk (${records.length} siswa) berhasil diunduh.`, 'success');
  };

  return (
    <section className="space-y-6">
      <style>{`
        @media print {
          @page {
            size: ${paperSize === 'F4' ? '215mm 330mm' : '210mm 297mm'};
            margin: 12mm;
          }
          table { page-break-inside: auto; }
          thead { display: table-header-group; }
          tr { break-inside: avoid; page-break-inside: avoid; }
        }
      `}</style>

      {/* Header & Controls */}
      <div className="bg-white dark:bg-slate-900 p-6 rounded-3xl shadow-md border border-slate-100 dark:border-slate-800 space-y-4 no-print">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <span className="text-xs font-extrabold uppercase bg-indigo-100 text-indigo-800 dark:bg-indigo-950 dark:text-indigo-200 px-3 py-1 rounded-full">
              Basis Data Longitudinal • Kelas 1 s.d. Lulus (Sem 1–12)
            </span>
            <h2 className="text-xl font-display font-black text-slate-900 dark:text-white mt-1.5 flex items-center gap-2">
              <BookOpen className="w-6 h-6 text-indigo-600 dark:text-indigo-400" />
              Buku Induk Peserta Didik Berkelanjutan
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
              Menyimpan identitas induk, catatan mutasi masuk, riwayat nilai Semester 1–12 lintas jenjang kelas tanpa menimpa tahun sebelumnya, serta data kelulusan ASAJ &amp; Ijazah.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={paperSize}
              onChange={(e) => setPaperSize(e.target.value as 'A4' | 'F4')}
              className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-display font-extrabold text-slate-800 dark:text-slate-100"
            >
              <option value="A4">Kertas: A4 (210×297 mm)</option>
              <option value="F4">Kertas: F4 / Folio (215×330 mm)</option>
            </select>

            <div className="flex flex-wrap items-center gap-1.5">
              <select
                aria-label="Watermark Kertas Rapor"
                title="Watermark Kertas Rapor"
                value={watermarkMode}
                onChange={(e) => handleChangeWatermarkMode(e.target.value as RaporWatermarkMode)}
                className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-display font-extrabold text-slate-800 dark:text-slate-100 cursor-pointer"
              >
                <option value="warna">Watermark: Berwarna (Pastel Lembut)</option>
                <option value="grayscale">Watermark: Hitam Putih (Grayscale)</option>
                <option value="none">Watermark: Tanpa Watermark (Polos)</option>
              </select>

              {!isReadOnly && (
                <>
                  <input
                    ref={watermarkInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/svg+xml"
                    onChange={(e) => void handleUploadCustomWatermark(e)}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => watermarkInputRef.current?.click()}
                    title="Unggah Gambar Watermark Kustom (Opsional)"
                    className="px-2.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-[11px] font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1 cursor-pointer transition"
                  >
                    <ImageIcon className="w-3.5 h-3.5 text-indigo-600" />
                    <span>{customWatermarkUrl ? 'Ganti Watermark' : 'Watermark Kustom'}</span>
                  </button>
                  {customWatermarkUrl && (
                    <button
                      type="button"
                      onClick={handleResetCustomWatermark}
                      title="Kembalikan ke Logo Sekolah Resmi"
                      className="px-2 py-2 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-[11px] font-bold flex items-center gap-1 cursor-pointer transition"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>Reset</span>
                    </button>
                  )}
                </>
              )}
            </div>

            <button
              type="button"
              onClick={() => window.print()}
              disabled={!draftRecord}
              className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-display font-black text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Printer className="w-4 h-4" />
              <span>Cetak Buku Induk</span>
            </button>

            <button
              type="button"
              onClick={() => void handleDownloadPdfSingle()}
              disabled={!draftRecord || isDownloadingPdf}
              className="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-display font-black text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <FileDown className="w-4 h-4" />
              <span>{isDownloadingPdf ? 'Menyiapkan...' : `PDF Siswa (${paperSize})`}</span>
            </button>

            <button
              type="button"
              onClick={() => void handleDownloadPdfCohort()}
              disabled={filteredStudents.length === 0 || isDownloadingPdf}
              className="px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-display font-black text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <FileDown className="w-4 h-4" />
              <span>{isDownloadingPdf ? 'Menyiapkan...' : `PDF Angkatan (${filteredStudents.length})`}</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadExcelSingle}
              disabled={!draftRecord}
              className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-display font-black text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <FileSpreadsheet className="w-4 h-4" />
              <span>Excel Siswa</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadExcelCohort}
              disabled={filteredStudents.length === 0}
              className="px-3.5 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-display font-black text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <FileSpreadsheet className="w-4 h-4" />
              <span>Excel Rombel ({filteredStudents.length})</span>
            </button>
          </div>
        </div>

        {/* Filter Bar */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
          <div>
            <label className="block text-[11px] font-extrabold text-slate-600 dark:text-slate-400 uppercase mb-1">
              Filter Rombel / Kelas
            </label>
            <select
              value={classFilter}
              onChange={(e) => {
                setClassFilter(e.target.value);
                setCurrentPage(1);
              }}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-display font-bold text-slate-800 dark:text-slate-100"
            >
              <option value="SEMUA">Semua Kelas (Seluruh Siswa Aktif)</option>
              {CLASSES_LIST.map((cls) => (
                <option key={cls} value={cls}>
                  {cls}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-extrabold text-slate-600 dark:text-slate-400 uppercase mb-1">
              Cari Nama / NISN / NIPD / NIK
            </label>
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Ketik nama siswa atau NISN..."
                className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-100 outline-none focus:border-indigo-500"
              />
            </div>
          </div>

          <div className="flex items-end gap-2">
            {!isReadOnly && (
              <button
                type="button"
                disabled={isSyncingSemester || filteredStudents.length === 0}
                onClick={() => void handleSyncWholeFilteredClass()}
                className="w-full px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-display font-black text-xs flex items-center justify-center gap-2 cursor-pointer transition"
              >
                <RefreshCw className={`w-4 h-4 ${isSyncingSemester ? 'animate-spin' : ''}`} />
                <span>
                  Rekam Massal {activeSemester} ({activeYear})
                </span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Main Layout: Left Paginated Directory + Right Longitudinal Ledger */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 no-print">
        {/* Directory List (25 rows/page) */}
        <div className="xl:col-span-4 bg-white dark:bg-slate-900 rounded-3xl shadow-md border border-slate-100 dark:border-slate-800 overflow-hidden flex flex-col">
          <div className="p-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
            <div>
              <h3 className="font-display font-black text-sm text-slate-900 dark:text-white">
                Direktori Induk Siswa
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Total {filteredStudents.length} peserta didik • Hal {safePage}/{totalPages}
              </p>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                disabled={safePage <= 1}
                className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
                aria-label="Halaman sebelumnya"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                disabled={safePage >= totalPages}
                className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
                aria-label="Halaman berikutnya"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[680px] overflow-y-auto">
            {paginatedStudents.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                Tidak ada siswa yang sesuai pencarian.
              </div>
            ) : (
              paginatedStudents.map((st, idx) => {
                const isSelected = st.id === selectedStudent?.id;
                const rec = cloudMap[st.id];
                const recordedSemCount = rec ? Object.keys(rec.semesters || {}).length : 0;
                return (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => setSelectedStudentId(st.id)}
                    className={`w-full text-left p-3.5 flex items-center justify-between gap-3 transition cursor-pointer ${
                      isSelected
                        ? 'bg-indigo-50 dark:bg-indigo-950/60 border-l-4 border-indigo-600'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="font-display font-black text-xs text-slate-900 dark:text-white truncate">
                        {(safePage - 1) * ROWS_PER_PAGE + idx + 1}. {st.nama}
                      </div>
                      <div className="text-[10.5px] font-mono text-slate-500 dark:text-slate-400 mt-0.5">
                        {st.kelas} • NIS/NISN: {st.nis || st.nipd || '-'} / {st.nisn || '-'}
                      </div>
                    </div>
                    <div className="shrink-0 text-right">
                      <span
                        className={`inline-block px-2 py-0.5 rounded-lg text-[10px] font-black ${
                          recordedSemCount > 0
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                            : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                        }`}
                      >
                        {recordedSemCount}/12 Sem
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Right Detail Panel */}
        <div className="xl:col-span-8 space-y-6">
          {!draftRecord ? (
            <div className="bg-white dark:bg-slate-900 rounded-3xl p-12 text-center text-sm text-slate-500 border border-slate-100 dark:border-slate-800">
              Pilih peserta didik di daftar sebelah kiri untuk membuka Buku Induk.
            </div>
          ) : (
            <>
              {/* BAGIAN A: IDENTITAS INDUK, MUTASI MASUK & CATATAN AKHIR KELULUSAN */}
              <div className="bg-white dark:bg-slate-900 rounded-3xl shadow-md border border-slate-100 dark:border-slate-800 p-6 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
                  <div className="flex items-center gap-3">
                    <div className="w-11 h-11 rounded-2xl bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 flex items-center justify-center shrink-0">
                      <UserCheck className="w-6 h-6" />
                    </div>
                    <div>
                      <h3 className="font-display font-black text-base text-slate-900 dark:text-white">
                        Bagian A — Identitas Induk, Mutasi &amp; Kelulusan
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {draftRecord.nama} • {draftRecord.kelasSaatIni} • NISN {draftRecord.nisn}
                      </p>
                    </div>
                  </div>
                  {!isReadOnly && (
                    <button
                      type="button"
                      disabled={isSaving}
                      onClick={() => void handleSaveDraft()}
                      className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-display font-black text-xs flex items-center gap-2 cursor-pointer"
                    >
                      <Save className="w-4 h-4" />
                      <span>{isSaving ? 'Menyimpan...' : 'Simpan Bagian A'}</span>
                    </button>
                  )}
                </div>

                {/* Biodata 17 Butir Ringkas */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs bg-slate-50 dark:bg-slate-800/60 p-4 rounded-2xl border border-slate-200 dark:border-slate-700">
                  <div>
                    <span className="text-[10px] font-bold text-slate-500 uppercase block">NIS / NIPD</span>
                    <input
                      type="text"
                      disabled={isReadOnly}
                      value={draftRecord.nis}
                      onChange={(e) => setDraftRecord({ ...draftRecord, nis: e.target.value })}
                      className="mt-1 w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-bold"
                    />
                  </div>
                  <div>
                    <span className="text-[10px] font-bold text-slate-500 uppercase block">NISN / NIK</span>
                    <div className="mt-1.5 font-mono font-bold text-slate-800 dark:text-slate-200">
                      {draftRecord.nisn} / {draftRecord.nik}
                    </div>
                  </div>
                  <div>
                    <span className="text-[10px] font-bold text-slate-500 uppercase block">Tempat, Tgl Lahir / JK</span>
                    <div className="mt-1.5 font-semibold text-slate-800 dark:text-slate-200">
                      {draftRecord.tempatLahir}, {draftRecord.tanggalLahir} ({draftRecord.jenisKelamin})
                    </div>
                  </div>
                  <div>
                    <span className="text-[10px] font-bold text-slate-500 uppercase block">Agama &amp; Layanan</span>
                    <div className="mt-1.5 font-semibold text-slate-800 dark:text-slate-200">
                      {draftRecord.agama} • {draftRecord.kebutuhanKhusus}
                    </div>
                  </div>
                  <div>
                    <span className="text-[10px] font-bold text-slate-500 uppercase block">Orang Tua / Wali</span>
                    <div className="mt-1.5 font-semibold text-slate-800 dark:text-slate-200">
                      Ayah: {draftRecord.namaAyah} | Ibu: {draftRecord.namaIbu}
                    </div>
                  </div>
                  <div>
                    <span className="text-[10px] font-bold text-slate-500 uppercase block">Alamat Domisili</span>
                    <div className="mt-1.5 text-slate-700 dark:text-slate-300">{draftRecord.alamat}</div>
                  </div>
                </div>

                {/* Catatan Mutasi Masuk & Catatan Akhir Kelas 6 */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  {/* Mutasi Masuk */}
                  <div className="p-4 rounded-2xl border border-sky-200 dark:border-sky-900/60 bg-sky-50/40 dark:bg-sky-950/20 space-y-3">
                    <h4 className="font-display font-black text-xs text-sky-900 dark:text-sky-200 flex items-center gap-1.5 uppercase">
                      <ArrowRightLeft className="w-4 h-4 text-sky-600" />
                      Catatan Mutasi Masuk dari Sekolah Asal
                    </h4>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                      <div className="sm:col-span-2">
                        <label className="text-[10px] font-bold text-slate-600 dark:text-slate-400">
                          Nama Sekolah Asal / TK Asal
                        </label>
                        <input
                          type="text"
                          disabled={isReadOnly}
                          value={draftRecord.mutasiMasuk.sekolahAsal}
                          onChange={(e) =>
                            setDraftRecord({
                              ...draftRecord,
                              mutasiMasuk: { ...draftRecord.mutasiMasuk, sekolahAsal: e.target.value },
                            })
                          }
                          className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-semibold"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="text-[10px] font-bold text-slate-600 dark:text-slate-400">
                          Alamat Sekolah Asal
                        </label>
                        <input
                          type="text"
                          disabled={isReadOnly}
                          value={draftRecord.mutasiMasuk.alamatSekolahAsal}
                          onChange={(e) =>
                            setDraftRecord({
                              ...draftRecord,
                              mutasiMasuk: { ...draftRecord.mutasiMasuk, alamatSekolahAsal: e.target.value },
                            })
                          }
                          className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-semibold"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] font-bold text-slate-600 dark:text-slate-400">
                          No. Surat Pindah Masuk
                        </label>
                        <input
                          type="text"
                          disabled={isReadOnly}
                          value={draftRecord.mutasiMasuk.nomorSuratPindah}
                          onChange={(e) =>
                            setDraftRecord({
                              ...draftRecord,
                              mutasiMasuk: { ...draftRecord.mutasiMasuk, nomorSuratPindah: e.target.value },
                            })
                          }
                          className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-semibold"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] font-bold text-slate-600 dark:text-slate-400">
                          Tanggal Surat Pindah
                        </label>
                        <input
                          type="text"
                          disabled={isReadOnly}
                          value={draftRecord.mutasiMasuk.tanggalSuratPindah}
                          onChange={(e) =>
                            setDraftRecord({
                              ...draftRecord,
                              mutasiMasuk: { ...draftRecord.mutasiMasuk, tanggalSuratPindah: e.target.value },
                            })
                          }
                          className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-semibold"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] font-bold text-slate-600 dark:text-slate-400">
                          Diterima di Kelas
                        </label>
                        <input
                          type="text"
                          disabled={isReadOnly}
                          value={draftRecord.mutasiMasuk.diterimaDiKelas}
                          onChange={(e) =>
                            setDraftRecord({
                              ...draftRecord,
                              mutasiMasuk: { ...draftRecord.mutasiMasuk, diterimaDiKelas: e.target.value },
                            })
                          }
                          className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-semibold"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] font-bold text-slate-600 dark:text-slate-400">
                          Tanggal Diterima
                        </label>
                        <input
                          type="text"
                          disabled={isReadOnly}
                          value={draftRecord.mutasiMasuk.tanggalDiterima}
                          onChange={(e) =>
                            setDraftRecord({
                              ...draftRecord,
                              mutasiMasuk: { ...draftRecord.mutasiMasuk, tanggalDiterima: e.target.value },
                            })
                          }
                          className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-semibold"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Catatan Akhir Kelas 6 / Kelulusan */}
                  <div className="p-4 rounded-2xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/40 dark:bg-emerald-950/20 space-y-3">
                    <h4 className="font-display font-black text-xs text-emerald-900 dark:text-emerald-200 flex items-center gap-1.5 uppercase">
                      <GraduationCap className="w-4 h-4 text-emerald-600" />
                      Catatan Akhir Kelas 6 / Kelulusan
                    </h4>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                      <div>
                        <label className="text-[10px] font-bold text-slate-600 dark:text-slate-400">
                          No. Peserta Ujian Sekolah / ASAJ
                        </label>
                        <input
                          type="text"
                          disabled={isReadOnly}
                          placeholder="Misal: US-20100673-001"
                          value={draftRecord.kelulusan.nomorPesertaAsaj}
                          onChange={(e) =>
                            setDraftRecord({
                              ...draftRecord,
                              kelulusan: { ...draftRecord.kelulusan, nomorPesertaAsaj: e.target.value },
                            })
                          }
                          className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-semibold"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] font-bold text-slate-600 dark:text-slate-400">
                          Status Kelulusan
                        </label>
                        <select
                          disabled={isReadOnly}
                          value={draftRecord.kelulusan.statusKelulusan}
                          onChange={(e) =>
                            setDraftRecord({
                              ...draftRecord,
                              kelulusan: {
                                ...draftRecord.kelulusan,
                                statusKelulusan: e.target.value as any,
                              },
                            })
                          }
                          className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-bold"
                        >
                          <option value="Aktif">Masih Aktif Belajar</option>
                          <option value="Lulus">Lulus</option>
                          <option value="Tidak Lulus">Tidak Lulus</option>
                          <option value="Pindah Sekolah">Pindah Sekolah</option>
                        </select>
                      </div>
                      <div>
                        <label className="text-[10px] font-bold text-slate-600 dark:text-slate-400">
                          Tahun Ajaran Lulus
                        </label>
                        <input
                          type="text"
                          disabled={isReadOnly}
                          placeholder="Misal: 2026/2027"
                          value={draftRecord.kelulusan.tahunAjaranLulus}
                          onChange={(e) =>
                            setDraftRecord({
                              ...draftRecord,
                              kelulusan: { ...draftRecord.kelulusan, tahunAjaranLulus: e.target.value },
                            })
                          }
                          className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-semibold"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] font-bold text-slate-600 dark:text-slate-400">
                          Nomor Seri Ijazah / SKL
                        </label>
                        <input
                          type="text"
                          disabled={isReadOnly}
                          placeholder="DN-01/D-SD/..."
                          value={draftRecord.kelulusan.nomorSeriIjazah}
                          onChange={(e) =>
                            setDraftRecord({
                              ...draftRecord,
                              kelulusan: { ...draftRecord.kelulusan, nomorSeriIjazah: e.target.value },
                            })
                          }
                          className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-semibold"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="text-[10px] font-bold text-slate-600 dark:text-slate-400">
                          Melanjutkan ke Jenjang / Sekolah
                        </label>
                        <input
                          type="text"
                          disabled={isReadOnly}
                          placeholder="Misal: SMP Negeri Jakarta"
                          value={draftRecord.kelulusan.melanjutkanKe}
                          onChange={(e) =>
                            setDraftRecord({
                              ...draftRecord,
                              kelulusan: { ...draftRecord.kelulusan, melanjutkanKe: e.target.value },
                            })
                          }
                          className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-semibold"
                        />
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* BAGIAN B: REKAP NILAI LONGITUDINAL KELAS 1 SEM 1 - KELAS 6 SEM 2 */}
              <div className="bg-white dark:bg-slate-900 rounded-3xl shadow-md border border-slate-100 dark:border-slate-800 p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
                  <div>
                    <h3 className="font-display font-black text-base text-slate-900 dark:text-white flex items-center gap-2">
                      <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                      Bagian B — Rekap Akademik Longitudinal (Kelas 1 Sem 1 s.d. Kelas 6 Sem 2)
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Riwayat semester terdahulu terkunci aman dan tidak tertimpa saat merekam semester baru.
                    </p>
                  </div>
                  {!isReadOnly && (
                    <button
                      type="button"
                      disabled={isSyncingSemester}
                      onClick={() => void handleSyncActiveStudentSemester()}
                      className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-display font-black text-xs flex items-center gap-2 cursor-pointer"
                    >
                      <RefreshCw className={`w-4 h-4 ${isSyncingSemester ? 'animate-spin' : ''}`} />
                      <span>Rekam {activeSemester} ({activeYear})</span>
                    </button>
                  )}
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 font-display font-black text-slate-700 dark:text-slate-200">
                        <th className="p-3">Sem</th>
                        <th className="p-3">Jenjang &amp; Semester</th>
                        <th className="p-3">Rombel</th>
                        <th className="p-3">Tahun Ajaran</th>
                        <th className="p-3 text-center">Rata-rata</th>
                        <th className="p-3 text-center">S / I / A</th>
                        <th className="p-3">Catatan Kenaikan / Kelulusan</th>
                        <th className="p-3 text-center">Rincian Mapel</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {BUKU_INDUK_SEMESTER_SLOTS.map((slot, sIdx) => {
                        const entry = draftRecord.semesters[slot.slotKey];
                        const isExpanded = expandedSlotKey === slot.slotKey;
                        return (
                          <React.Fragment key={slot.slotKey}>
                            <tr className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                              <td className="p-3 font-bold text-slate-500">{sIdx + 1}</td>
                              <td className="p-3 font-display font-black text-slate-900 dark:text-white">
                                {slot.fullLabel}
                              </td>
                              <td className="p-3 font-semibold">{entry?.className || '-'}</td>
                              <td className="p-3 font-mono">{entry?.academicYear || '-'}</td>
                              <td className="p-3 text-center font-mono font-black text-indigo-700 dark:text-indigo-300">
                                {entry && entry.rataRata > 0 ? entry.rataRata.toFixed(1) : '-'}
                              </td>
                              <td className="p-3 text-center font-mono">
                                {entry ? `${entry.sakit} / ${entry.izin} / ${entry.alpa}` : '-'}
                              </td>
                              <td className="p-3 text-slate-700 dark:text-slate-300">
                                {entry?.catatanKenaikan || (
                                  <span className="italic text-slate-400">Belum direkam</span>
                                )}
                              </td>
                              <td className="p-3 text-center">
                                {entry && entry.subjectScores.length > 0 ? (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setExpandedSlotKey(isExpanded ? null : slot.slotKey)
                                    }
                                    className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-indigo-100 dark:hover:bg-indigo-900 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                                  >
                                    <span>{entry.subjectScores.length} Mapel</span>
                                    {isExpanded ? (
                                      <ChevronUp className="w-3.5 h-3.5" />
                                    ) : (
                                      <ChevronDown className="w-3.5 h-3.5" />
                                    )}
                                  </button>
                                ) : (
                                  <span className="text-slate-400">-</span>
                                )}
                              </td>
                            </tr>
                            {isExpanded && entry && (
                              <tr>
                                <td colSpan={8} className="p-3 bg-slate-50 dark:bg-slate-800/70">
                                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
                                    {entry.subjectScores.map((sub, mIdx) => (
                                      <div
                                        key={mIdx}
                                        className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2"
                                      >
                                        <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300 truncate">
                                          {sub.subjectName}
                                        </span>
                                        <span className="font-mono font-black text-xs text-indigo-700 dark:text-indigo-300">
                                          {sub.score > 0 ? sub.score : '-'}
                                        </span>
                                      </div>
                                    ))}
                                  </div>
                                </td>
                              </tr>
                            )}
                          </React.Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      {/* FORMAL BLACK & WHITE PRINT AREA (window.print) */}
      {draftRecord && (
        <div
          className={`buku-induk-page hidden print:flex flex-col relative text-black bg-white p-2 text-xs ${
            paperSize === 'F4' ? 'min-h-[301mm]' : 'min-h-[268mm]'
          }`}
        >
          <RaporWatermarkLayer
            mode={watermarkMode}
            paperSize={paperSize}
            imageUrl={effectiveWatermarkUrl}
          />
          <div className="relative z-10 bg-transparent">
          {/* Kop Resmi Hitam Putih */}
          <div className="flex items-center justify-between border-b-4 border-black pb-2 mb-3">
            {profile.logoKemendikbudUrl && (
              <img src={profile.logoKemendikbudUrl} alt="Logo" className="w-14 h-14 object-contain grayscale" />
            )}
            <div className="text-center flex-1 px-2">
              <div className="text-[10px] font-bold uppercase tracking-widest">
                PEMERINTAH PROVINSI DKI JAKARTA • DINAS PENDIDIKAN
              </div>
              <div className="text-lg font-black uppercase">{profile.name || 'SDN RAWA BADAK UTARA 21'}</div>
              <div className="text-[9.5px]">
                NPSN: {profile.npsn || '20100673'} • {profile.alamat || 'Jl. F. Gg. L. Rt.01/05 No.35, Koja, Jakarta Utara'}
              </div>
            </div>
            {profile.logoSekolahUrl && (
              <img src={profile.logoSekolahUrl} alt="Logo Sekolah" className="w-14 h-14 object-contain grayscale" />
            )}
          </div>

          <div className="text-center mb-3">
            <h1 className="text-sm font-black uppercase tracking-wider">
              LEMBAR BUKU INDUK PESERTA DIDIK BERKELANJUTAN
            </h1>
          </div>

          {/* Bagian A Print Table */}
          <table className="w-full border-collapse border border-black text-[10.5px] mb-3">
            <thead>
              <tr className="bg-gray-100/80">
                <th colSpan={2} className="border border-black p-1.5 text-left font-black uppercase">
                  BAGIAN A — IDENTITAS INDUK, MUTASI MASUK &amp; KELULUSAN
                </th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td className="border border-black p-1.5 font-bold w-1/3">NIS / NISN / NIK</td>
                <td className="border border-black p-1.5">
                  {draftRecord.nis} / {draftRecord.nisn} / {draftRecord.nik}
                </td>
              </tr>
              <tr>
                <td className="border border-black p-1.5 font-bold">Nama Lengkap Peserta Didik</td>
                <td className="border border-black p-1.5 font-bold uppercase">{draftRecord.nama}</td>
              </tr>
              <tr>
                <td className="border border-black p-1.5 font-bold">Tempat, Tgl Lahir / JK / Agama</td>
                <td className="border border-black p-1.5">
                  {draftRecord.tempatLahir}, {draftRecord.tanggalLahir} • {draftRecord.jenisKelamin === 'P' ? 'Perempuan' : 'Laki-laki'} • {draftRecord.agama}
                </td>
              </tr>
              <tr>
                <td className="border border-black p-1.5 font-bold">Kebutuhan Khusus / Layanan</td>
                <td className="border border-black p-1.5">{draftRecord.kebutuhanKhusus}</td>
              </tr>
              <tr>
                <td className="border border-black p-1.5 font-bold">Nama Ayah / Ibu / Wali</td>
                <td className="border border-black p-1.5">
                  Ayah: {draftRecord.namaAyah} | Ibu: {draftRecord.namaIbu} | Wali: {draftRecord.namaWali}
                </td>
              </tr>
              <tr>
                <td className="border border-black p-1.5 font-bold">Alamat &amp; Kontak Orang Tua</td>
                <td className="border border-black p-1.5">
                  {draftRecord.alamat} (Telp: {draftRecord.noTelpOrtu})
                </td>
              </tr>
              <tr>
                <td className="border border-black p-1.5 font-bold">Mutasi Masuk Sekolah Asal</td>
                <td className="border border-black p-1.5">
                  {draftRecord.mutasiMasuk.sekolahAsal} ({draftRecord.mutasiMasuk.alamatSekolahAsal}) • Surat No.{' '}
                  {draftRecord.mutasiMasuk.nomorSuratPindah} ({draftRecord.mutasiMasuk.tanggalSuratPindah}) • Diterima di{' '}
                  {draftRecord.mutasiMasuk.diterimaDiKelas}
                </td>
              </tr>
              <tr>
                <td className="border border-black p-1.5 font-bold">Catatan Akhir Kelas 6 / Kelulusan</td>
                <td className="border border-black p-1.5">
                  Status: {draftRecord.kelulusan.statusKelulusan} | No. Peserta ASAJ:{' '}
                  {draftRecord.kelulusan.nomorPesertaAsaj || '-'} | TA Lulus:{' '}
                  {draftRecord.kelulusan.tahunAjaranLulus || '-'} | No. Ijazah/SKL:{' '}
                  {draftRecord.kelulusan.nomorSeriIjazah || '-'}
                </td>
              </tr>
            </tbody>
          </table>

          {/* Bagian B Print Table */}
          <table className="w-full border-collapse border border-black text-[9.5px] mb-4">
            <thead>
              <tr className="bg-gray-100/80">
                <th className="border border-black p-1 text-center w-8">Sem</th>
                <th className="border border-black p-1 text-left w-28">Jenjang / Sem</th>
                <th className="border border-black p-1 text-center w-16">Rombel</th>
                <th className="border border-black p-1 text-center w-20">TA</th>
                <th className="border border-black p-1 text-center w-12">Rata2</th>
                <th className="border border-black p-1 text-center w-14">S/I/A</th>
                <th className="border border-black p-1 text-left">Ringkasan Nilai Mapel</th>
                <th className="border border-black p-1 text-left w-36">Kenaikan / Kelulusan</th>
              </tr>
            </thead>
            <tbody>
              {BUKU_INDUK_SEMESTER_SLOTS.map((slot, sIdx) => {
                const entry = draftRecord.semesters[slot.slotKey];
                const summary = entry?.subjectScores
                  ?.filter((s) => s.score > 0)
                  .map((s) => `${s.subjectName.split(' ')[0]}:${s.score}`)
                  .join(', ');
                return (
                  <tr key={slot.slotKey}>
                    <td className="border border-black p-1 text-center font-bold">{sIdx + 1}</td>
                    <td className="border border-black p-1 font-bold">{slot.fullLabel}</td>
                    <td className="border border-black p-1 text-center">{entry?.className || '-'}</td>
                    <td className="border border-black p-1 text-center">{entry?.academicYear || '-'}</td>
                    <td className="border border-black p-1 text-center font-bold">
                      {entry && entry.rataRata > 0 ? entry.rataRata.toFixed(1) : '-'}
                    </td>
                    <td className="border border-black p-1 text-center">
                      {entry ? `${entry.sakit}/${entry.izin}/${entry.alpa}` : '-'}
                    </td>
                    <td className="border border-black p-1">{summary || '-'}</td>
                    <td className="border border-black p-1">{entry?.catatanKenaikan || '-'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          {/* Pengesahan Kepala Sekolah */}
          <div className="flex justify-end pr-6 pt-2 text-[10.5px]">
            <div className="w-64 text-left">
              <div>Jakarta, {printDateStr}</div>
              <div>Mengetahui,</div>
              <div>Kepala {profile.name || 'SDN Rawa Badak Utara 21'}</div>
              <div className="h-16" />
              <div className="font-bold underline">{kepsek.nama || 'Darti Isyanti, M.Pd'}</div>
              <div>{formatNipLabel(kepsek.status || 'PNS', kepsek.nip || '197710102017082001')}</div>
            </div>
          </div>
          </div>
        </div>
      )}
    </section>
  );
};
