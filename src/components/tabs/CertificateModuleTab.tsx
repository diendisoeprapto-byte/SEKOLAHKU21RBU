import React, { useState, useEffect, useMemo, useRef } from 'react';
import { Award, Printer, Download, Upload, Trash2, CheckCircle2, Sliders, Sparkles, UserCheck, FileText } from 'lucide-react';
import { SchoolProfile, Student, Teacher } from '../../types';
import { formatNipLabel, formatWaliKelasLabel, resolveKepalaSekolah, resolveWaliKelas } from '../../utils/teacherSync';
import { formatTodayIndonesianDate } from '../../utils/pdfImageHelper';
import {
  CertificateExportOptions,
  CertificateStudentInput,
  exportSingleCertificateToPdf,
  exportBulkCertificatesToPdf,
  getStoredCustomCertBg,
  setStoredCustomCertBg,
} from '../../utils/sertifikatExport';
import {
  getEffectiveSubjectGrade,
  loadAllFinalGradesForClassFromCloud,
  subscribeToFinalGradeBundle,
} from '../../utils/finalGradeFirestore';
import {
  loadAllAssessmentsForClassFromCloud,
  subscribeToClassAssessmentsBundle,
} from '../../utils/assessmentFirestore';
import { calculateClassStudentRankings } from '../../utils/rankingHelper';
import { getStoredSubjectsForClass } from '../../utils/storage';

interface Props {
  profile: SchoolProfile;
  students: Student[];
  teachers: Teacher[];
  activeClass: string;
  activeYear: string;
  activeSemester: string;
  showToast: (msg: string, type?: 'success' | 'error') => void;
}

const AWARD_CATEGORIES = [
  'Capaian Akademik Terbaik (Peringkat 1 Kelas)',
  'Capaian Akademik Terbaik (Peringkat 2 Kelas)',
  'Capaian Akademik Terbaik (Peringkat 3 Kelas)',
  'Bintang Pembelajaran Mendalam (Deep Learning Champion — Penalaran Kritis & Kreativitas)',
  'Teladan 8 Dimensi Profil Lulusan (Keimanan, Kewargaan, Kolaborasi, Kemandirian)',
  'Murid Paling Tekun & Disiplin Kehadiran 100%',
  'Penghargaan Apresiasi Khusus & Keteladanan',
];

export const CertificateModuleTab: React.FC<Props> = ({
  profile,
  students,
  teachers,
  activeClass,
  activeYear,
  activeSemester,
  showToast,
}) => {
  const filteredStudents = useMemo(
    () =>
      students
        .filter((s) => s.kelas === activeClass)
        .sort((a, b) => (a.nama || '').localeCompare(b.nama || '', 'id', { sensitivity: 'base' })),
    [students, activeClass]
  );

  const [selectedStudentId, setSelectedStudentId] = useState<string>(filteredStudents[0]?.id || '');
  const [selectedCategory, setSelectedCategory] = useState<string>(AWARD_CATEGORIES[0]);
  const [customNarrative, setCustomNarrative] = useState<string>('');
  
  // Design mode settings
  const [useCustomBg, setUseCustomBg] = useState<boolean>(false);
  const [customBgDataUrl, setCustomBgDataUrl] = useState<string>(() => getStoredCustomCertBg());
  const [showKopAndLogos, setShowKopAndLogos] = useState<boolean>(true);
  const [showTextCardBg, setShowTextCardBg] = useState<boolean>(true);
  const [textColorMode, setTextColorMode] = useState<'dark' | 'navy' | 'gold' | 'white'>('navy');
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const bgInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (filteredStudents.length > 0 && !filteredStudents.some((s) => s.id === selectedStudentId)) {
      setSelectedStudentId(filteredStudents[0].id);
    }
  }, [filteredStudents, selectedStudentId]);

  const currentStudent = useMemo(
    () => students.find((s) => s.id === selectedStudentId) || filteredStudents[0],
    [students, selectedStudentId, filteredStudents]
  );

  const [gradeSyncTick, setGradeSyncTick] = useState(0);

  useEffect(() => {
    let active = true;
    const bump = () => {
      if (active) setGradeSyncTick((t) => t + 1);
    };

    void Promise.all([
      loadAllFinalGradesForClassFromCloud(activeYear, activeSemester, activeClass, profile.npsn),
      loadAllAssessmentsForClassFromCloud(activeYear, activeSemester, activeClass, profile.npsn),
    ]).then(bump);

    const unsubGrades = subscribeToFinalGradeBundle({
      academicYear: activeYear,
      semester: activeSemester,
      className: activeClass,
      npsn: profile.npsn,
      onUpdate: bump,
    });
    const unsubAssessments = subscribeToClassAssessmentsBundle({
      academicYear: activeYear,
      semester: activeSemester,
      className: activeClass,
      npsn: profile.npsn,
      onUpdate: bump,
    });
    window.addEventListener('sekolahku-cloud-sync-updated', bump);
    return () => {
      active = false;
      unsubGrades();
      unsubAssessments();
      window.removeEventListener('sekolahku-cloud-sync-updated', bump);
    };
  }, [activeYear, activeSemester, activeClass, profile.npsn]);

  const studentRataRata = useMemo(() => {
    if (!currentStudent) return 0;
    const subjectsForClass = getStoredSubjectsForClass(activeClass);
    const rankings = calculateClassStudentRankings(
      students,
      subjectsForClass,
      activeClass,
      activeYear,
      activeSemester
    );
    const row = rankings.studentRows.find((r) => r.student.id === currentStudent.id);
    if (row && row.average > 0) {
      return Number(row.average);
    }
    return 0;
  }, [currentStudent, students, activeClass, activeYear, activeSemester, gradeSyncTick]);

  const handleUploadBg = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      showToast('Pilih berkas gambar background sertifikat (JPG atau PNG).', 'error');
      return;
    }
    const reader = new FileReader();
    reader.onload = (evt) => {
      const res = evt.target?.result as string;
      if (res) {
        setCustomBgDataUrl(res);
        setStoredCustomCertBg(res);
        setUseCustomBg(true);
        showToast('Background sertifikat kustom berhasil diunggah & diterapkan.', 'success');
      }
    };
    reader.readAsDataURL(file);
  };

  const handleRemoveBg = () => {
    setCustomBgDataUrl('');
    setStoredCustomCertBg('');
    setUseCustomBg(false);
    showToast('Background kustom dihapus. Kembali ke Template Resmi Bawaan.', 'success');
  };

  const buildExportOptions = (): CertificateExportOptions => {
    const kepsek = resolveKepalaSekolah(teachers, profile);
    const wali = resolveWaliKelas(teachers, activeClass);
    return {
      schoolName: profile.name || 'SDN Rawa Badak Utara 21',
      schoolAddress: profile.alamat || 'Jl. Rawa Badak Utara, Koja, Jakarta Utara',
      schoolNpsn: profile.npsn || '20100673',
      logoKemendikbudUrl: profile.logoKemendikbudUrl,
      logoSekolahUrl: profile.logoSekolahUrl,
      tahunPelajaran: activeYear,
      semester: activeSemester,
      kelas: activeClass,
      category: selectedCategory,
      customNarrative: customNarrative.trim() || undefined,
      kepsekNama: kepsek.nama,
      kepsekNipLabel: formatNipLabel(kepsek.status, kepsek.nip),
      waliNama: wali?.nama || 'Guru Wali Kelas',
      waliNipLabel: formatNipLabel(wali?.statusPegawai, wali?.nip),
      useCustomBg: useCustomBg && Boolean(customBgDataUrl),
      customBgDataUrl,
      showKopAndLogos,
      showTextCardBg,
      textColorMode,
    };
  };

  const handleDownloadSingle = async () => {
    if (!currentStudent) {
      showToast('Pilih peserta didik terlebih dahulu.', 'error');
      return;
    }
    setIsExporting(true);
    try {
      await exportSingleCertificateToPdf(
        {
          student: currentStudent,
          rataRataNilai: studentRataRata,
        },
        buildExportOptions()
      );
      showToast('Sertifikat apresiasi berhasil diunduh (.PDF)!', 'success');
    } catch (err: any) {
      showToast('Gagal mengunduh sertifikat: ' + (err?.message || 'Kendala sistem'), 'error');
    } finally {
      setIsExporting(false);
    }
  };

  const handleDownloadBulk = async () => {
    if (filteredStudents.length === 0) {
      showToast('Tidak ada data siswa pada kelas ini.', 'error');
      return;
    }
    setIsExporting(true);
    try {
      const items: CertificateStudentInput[] = filteredStudents.map((st) => ({
        student: st,
        rataRataNilai: studentRataRata,
      }));
      await exportBulkCertificatesToPdf(items, buildExportOptions());
      showToast('Bundel sertifikat se-kelas berhasil diunduh (.PDF)!', 'success');
    } catch (err: any) {
      showToast('Gagal mengunduh cetak massal: ' + (err?.message || 'Kendala sistem'), 'error');
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {/* Header Banner */}
      <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white p-6 sm:p-8 rounded-3xl shadow-xl border border-indigo-500/30 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
        <div className="space-y-2">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-400/20 text-amber-300 text-xs font-black uppercase tracking-wider border border-amber-300/40">
            <Sparkles className="w-3.5 h-3.5 text-amber-300" />
            Pembelajaran Mendalam (Deep Learning)
          </div>
          <h2 className="text-xl sm:text-2xl font-display font-black tracking-tight text-white">
            Sertifikat Prestasi &amp; Apresiasi Rapor Siswa
          </h2>
          <p className="text-xs sm:text-sm text-slate-300 max-w-2xl leading-relaxed">
            Cetak sertifikat penghargaan beresolusi vektor tinggi (A4 Landscape) terhubung otomatis ke capaian rapor siswa. Pilih Template Resmi Pembelajaran Mendalam atau unggah Background Kustom Anda sendiri.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <button
            type="button"
            disabled={isExporting || !currentStudent}
            onClick={() => void handleDownloadSingle()}
            className="px-5 py-3 rounded-2xl bg-amber-500 hover:bg-amber-400 active:scale-95 text-slate-950 font-display font-black text-xs sm:text-sm shadow-lg flex items-center gap-2 transition cursor-pointer disabled:opacity-50"
          >
            <Printer className="w-4 h-4" />
            <span>{isExporting ? 'Memproses...' : 'Cetak Sertifikat Siswa Ini'}</span>
          </button>
          <button
            type="button"
            disabled={isExporting || filteredStudents.length === 0}
            onClick={() => void handleDownloadBulk()}
            className="px-5 py-3 rounded-2xl bg-white/10 hover:bg-white/20 active:scale-95 text-white border border-white/20 font-display font-black text-xs sm:text-sm shadow-lg flex items-center gap-2 transition cursor-pointer disabled:opacity-50"
          >
            <Download className="w-4 h-4 text-amber-300" />
            <span>{isExporting ? 'Memproses...' : ('Cetak Massal Se-Kelas (' + filteredStudents.length + ' Siswa)')}</span>
          </button>
        </div>
      </div>

      {/* Main Configuration & Preview Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Column: Settings & Selectors */}
        <div className="lg:col-span-5 space-y-5 bg-white dark:bg-slate-900 p-6 rounded-3xl shadow-md border border-slate-100 dark:border-slate-800">
          <h3 className="font-display font-black text-sm uppercase tracking-wide text-slate-900 dark:text-white flex items-center gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
            <Sliders className="w-4 h-4 text-indigo-600" />
            Pengaturan Sertifikat &amp; Kategori
          </h3>

          {/* Student Selector */}
          <div className="space-y-1.5">
            <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block">
              Pilih Peserta Didik (Kelas {activeClass})
            </label>
            <div className="relative">
              <select
                value={selectedStudentId}
                onChange={(e) => setSelectedStudentId(e.target.value)}
                className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl px-3.5 py-2.5 text-xs font-bold text-slate-900 dark:text-white outline-none cursor-pointer"
              >
                {filteredStudents.map((st) => (
                  <option key={st.id} value={st.id}>
                    {st.nama} (NISN: {st.nisn || '-'})
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Award Category Selector */}
          <div className="space-y-1.5">
            <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block">
              Kategori Penghargaan / Apresiasi
            </label>
            <select
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value)}
              className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl px-3.5 py-2.5 text-xs font-bold text-slate-900 dark:text-white outline-none cursor-pointer"
            >
              {AWARD_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>

          {/* Custom Narrative */}
          <div className="space-y-1.5">
            <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block">
              Kustomisasi Redaksi Narasi (Opsional)
            </label>
            <textarea
              rows={3}
              value={customNarrative}
              onChange={(e) => setCustomNarrative(e.target.value)}
              placeholder="Biarkan kosong untuk menggunakan redaksi otomatis berbasis Deep Learning & Nilai Rapor..."
              className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl p-3 text-xs text-slate-900 dark:text-white outline-none resize-none"
            />
          </div>

          {/* Design Mode Switcher */}
          <div className="space-y-3 pt-3 border-t border-slate-100 dark:border-slate-800">
            <h4 className="font-display font-black text-xs uppercase tracking-wider text-slate-800 dark:text-slate-200">
              Desain Latar Belakang Sertifikat
            </h4>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setUseCustomBg(false)}
                className={`px-3 py-2.5 rounded-2xl text-xs font-bold transition cursor-pointer border text-center ${
                  !useCustomBg
                    ? 'bg-indigo-600 text-white border-indigo-600 shadow-md'
                    : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100'
                }`}
              >
                Template Resmi Bawaan (Deep Learning)
              </button>
              <button
                type="button"
                onClick={() => setUseCustomBg(true)}
                className={`px-3 py-2.5 rounded-2xl text-xs font-bold transition cursor-pointer border text-center ${
                  useCustomBg
                    ? 'bg-indigo-600 text-white border-indigo-600 shadow-md'
                    : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100'
                }`}
              >
                Impor Background Kustom (.JPG/.PNG)
              </button>
            </div>

            {useCustomBg && (
              <div className="space-y-3 p-4 rounded-2xl bg-indigo-50/60 dark:bg-slate-800/60 border border-indigo-100 dark:border-slate-700">
                <input
                  type="file"
                  ref={bgInputRef}
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={handleUploadBg}
                />
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => bgInputRef.current?.click()}
                    className="flex-1 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs flex items-center justify-center gap-2 cursor-pointer shadow-xs"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>Unggah Background Kustom</span>
                  </button>
                  {customBgDataUrl && (
                    <button
                      type="button"
                      onClick={handleRemoveBg}
                      className="px-3 py-2 rounded-xl bg-rose-100 hover:bg-rose-200 text-rose-700 font-bold text-xs flex items-center gap-1 cursor-pointer"
                      title="Hapus background kustom"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                {customBgDataUrl ? (
                  <p className="text-[11px] text-emerald-700 font-bold flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" /> Background kustom aktif (tersimpan lokal)
                  </p>
                ) : (
                  <p className="text-[11px] text-slate-500">
                    Belum ada background diunggah. Disarankan rasio ukuran A4 Landscape.
                  </p>
                )}

                <div className="space-y-2 pt-2 border-t border-indigo-200/50 dark:border-slate-700">
                  <label className="flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={showKopAndLogos}
                      onChange={(e) => setShowKopAndLogos(e.target.checked)}
                      className="rounded text-indigo-600 focus:ring-indigo-500 w-4 h-4"
                    />
                    <span>Tampilkan Kop Sekolah &amp; Logo 1 + Logo 2 Otomatis</span>
                  </label>
                  <label className="flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={showTextCardBg}
                      onChange={(e) => setShowTextCardBg(e.target.checked)}
                      className="rounded text-indigo-600 focus:ring-indigo-500 w-4 h-4"
                    />
                    <span>Beri Latar Transparan Lembut pada Teks Narasi</span>
                  </label>
                </div>
              </div>
            )}

            {/* Text Color Selection */}
            <div className="space-y-1.5 pt-2">
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block">
                Warna Teks Utama Sertifikat
              </label>
              <div className="flex items-center gap-2">
                {[
                  { id: 'navy', label: 'Biru Tua', color: 'bg-indigo-950' },
                  { id: 'dark', label: 'Hitam Gelap', color: 'bg-slate-900' },
                  { id: 'gold', label: 'Emas Klasik', color: 'bg-amber-600' },
                  { id: 'white', label: 'Putih Terang', color: 'bg-slate-200 border border-slate-400' },
                ].map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setTextColorMode(c.id as any)}
                    className={`flex-1 py-1.5 px-2 rounded-xl text-[10px] font-bold transition cursor-pointer flex items-center justify-center gap-1.5 ${
                      textColorMode === c.id
                        ? 'ring-2 ring-indigo-600 font-black shadow-sm bg-white dark:bg-slate-800 text-indigo-900 dark:text-white'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    <span className={`w-2.5 h-2.5 rounded-full ${c.color}`} />
                    {c.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Right Column: Live Visual Certificate Preview */}
        <div className="lg:col-span-7 bg-white dark:bg-slate-900 p-6 rounded-3xl shadow-md border border-slate-100 dark:border-slate-800 flex flex-col justify-between space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
            <h3 className="font-display font-black text-sm uppercase tracking-wide text-slate-900 dark:text-white flex items-center gap-2">
              <FileText className="w-4 h-4 text-amber-600" />
              Pratinjau Tampilan Sertifikat (A4 Landscape)
            </h3>
            <span className="text-[11px] bg-emerald-50 text-emerald-800 px-2.5 py-1 rounded-full font-bold">
              Kelas {activeClass} • {activeSemester}
            </span>
          </div>

          <div className="relative w-full aspect-[1.414/1] rounded-2xl bg-[#FFFDF9] border-[6px] border-[#0F294A] shadow-2xl p-6 flex flex-col justify-between overflow-hidden select-none">
            <div className="absolute inset-2 border border-[#C59B27] pointer-events-none rounded-lg" />

            {(!useCustomBg || showKopAndLogos) && (
              <div className="relative z-10 flex items-center justify-between border-b border-[#C59B27]/40 pb-2">
                <div className="w-10 h-10 rounded-xl bg-slate-200 overflow-hidden flex items-center justify-center text-[9px] font-bold text-slate-700">
                  {profile.logoKemendikbudUrl ? (
                    <img src={profile.logoKemendikbudUrl} alt="Logo" className="w-full h-full object-contain" />
                  ) : (
                    'LOGO'
                  )}
                </div>
                <div className="text-center flex-1 px-2">
                  <div className="text-[8px] font-bold uppercase tracking-wider text-slate-600">
                    PEMERINTAH PROVINSI DKI JAKARTA • DINAS PENDIDIKAN
                  </div>
                  <div className="font-display font-black text-xs sm:text-sm text-[#0F294A] uppercase">
                    {profile.name || 'SDN Rawa Badak Utara 21'}
                  </div>
                </div>
                <div className="w-10 h-10 rounded-xl bg-slate-200 overflow-hidden flex items-center justify-center text-[9px] font-bold text-slate-700">
                  {profile.logoSekolahUrl ? (
                    <img src={profile.logoSekolahUrl} alt="Logo" className="w-full h-full object-contain" />
                  ) : (
                    'SEKOLAH'
                  )}
                </div>
              </div>
            )}

            <div className="relative z-10 text-center space-y-2 my-auto py-2">
              <h1 className="font-serif font-bold text-lg sm:text-2xl text-[#0F294A] tracking-wide">
                SERTIFIKAT PENGHARGAAN
              </h1>
              <div className="text-[10px] sm:text-xs font-black uppercase text-[#C59B27] tracking-widest">
                APRESIASI CAPAIAN PEMBELAJARAN MENDALAM (DEEP LEARNING)
              </div>

              <div className="text-[11px] italic text-slate-700 pt-1">Diberikan dengan bangga kepada:</div>
              <div className="font-serif font-bold text-xl sm:text-3xl text-[#0F294A] uppercase tracking-wide">
                {currentStudent?.nama || 'NAMA PESERTA DIDIK'}
              </div>
              <div className="text-xs font-bold text-slate-600">
                NISN: {currentStudent?.nisn || '-'} • Kelas: {currentStudent?.kelas || activeClass}
              </div>

              <p className="text-[11px] sm:text-xs text-slate-800 max-w-lg mx-auto leading-relaxed px-4 py-2 bg-white/70 backdrop-blur-xs rounded-xl border border-slate-200 shadow-2xs">
                {customNarrative.trim() ||
                  (`Atas dedikasi, keaktifan bereksplorasi secara berkesadaran, bermakna, dan menggembirakan, serta keberhasilannya meraih prestasi sebagai "` + selectedCategory + `" dengan nilai rata-rata rapor ` + studentRataRata.toFixed(2) + ` pada ` + activeSemester + ` Tahun Pelajaran ` + activeYear + `.`)}
              </p>

              <div className="flex items-center justify-center gap-2 pt-1">
                {['Berkesadaran (Mindful)', 'Bermakna (Meaningful)', 'Menggembirakan (Joyful)'].map((p) => (
                  <span
                    key={p}
                    className="px-2 py-0.5 rounded bg-[#0F294A] text-white text-[9px] font-bold tracking-tight"
                  >
                    {p}
                  </span>
                ))}
              </div>
            </div>

            <div className="relative z-10 flex items-end justify-between text-[10px] text-slate-800 pt-3 border-t border-slate-200/60">
              <div className="text-center">
                <div>Mengetahui,</div>
                <div className="font-bold">{formatWaliKelasLabel(currentStudent?.kelas || activeClass)}</div>
                <div className="h-6" />
                <div className="font-bold underline text-[#0F294A]">Guru Wali Kelas</div>
              </div>

              <div className="text-center bg-slate-50 border border-slate-200 px-2 py-1 rounded-lg">
                <div className="text-[8px] font-black text-[#0F294A]">TERVERIFIKASI</div>
                <div className="text-[7px] text-slate-500">SISTEM SERBU 21</div>
              </div>

              <div className="text-center">
                <div>Jakarta, {formatTodayIndonesianDate()}</div>
                <div className="font-bold">Kepala SDN Rawa Badak Utara 21</div>
                <div className="h-6" />
                <div className="font-bold underline text-[#0F294A]">Darti Isyanti, M.Pd</div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
