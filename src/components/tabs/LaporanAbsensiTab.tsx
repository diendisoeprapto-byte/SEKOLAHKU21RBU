import React, { useState, useEffect } from 'react';
import {
  PieChart,
  TableProperties,
  FileSpreadsheet,
  Printer,
  Calendar,
  CheckCircle2,
  Clock,
  ArrowRight,
  Trophy,
  Crown,
  Medal,
  Award,
  Sparkles,
  LayoutGrid,
  List,
  FileText,
  Download,
  X,
  SlidersHorizontal,
  RotateCcw,
  UserCheck,
  Sunrise,
} from 'lucide-react';
import { Student, KaldikDay, Teacher, SchoolProfile } from '../../types';
import { AttendanceRecordItem } from '../../utils/storage';
import { getLocalTodayStr, getLocalYearMonthStr, parseLocalDate } from '../../utils/dateUtils';
import { formatNipLabel, formatWaliKelasLabel, resolveKepalaSekolah, resolveWaliKelas } from '../../utils/teacherSync';
import {
  isDateInSemester,
  getDefaultMonthForSemester,
  countSemesterEffectiveDays,
  getSemesterDateRange,
} from '../../utils/semesterUtils';
import { TabId } from '../Sidebar';
import {
  buildAttendanceEvaluationInputs,
  computeEffectiveDaysForScope,
  evaluateAttendanceRanking,
} from '../../utils/studentBestRanking';
import {
  AttendanceThresholdsConfig,
  DEFAULT_ATTENDANCE_THRESHOLDS,
} from '../kebiasaan/BestStudentsHighlightPanel';
import {
  ClassScheduleMap,
  getStoredClassSchedule,
  subscribeClassSchedule,
} from '../../utils/attendanceSchedule';
import { AttendanceSchedulePanel } from '../AttendanceSchedulePanel';
import { useSmartPolling } from '../../hooks/useSmartPolling';
import { RefreshStatusBar } from '../common/RefreshStatusBar';

interface Props {
  students: Student[];
  teachers?: Teacher[];
  profile?: SchoolProfile;
  activeClass: string;
  activeYear?: string;
  activeSemester: string;
  attendanceRecords: Record<string, AttendanceRecordItem>;
  kaldikDays: KaldikDay[];
  onOpenMonthlyModal: (ym: string) => void;
  onNavigateTab: (tab: TabId) => void;
  showToast: (msg: string, type?: 'success' | 'error') => void;
  onOpenZoom?: (url: string, title: string) => void;
  isReadOnly?: boolean;
  onRefreshAttendanceDate?: (dateKey: string) => Promise<void>;
}

export const LaporanAbsensiTab: React.FC<Props> = ({
  students,
  teachers = [],
  profile,
  activeClass,
  activeYear = '2026/2027',
  activeSemester,
  attendanceRecords,
  kaldikDays,
  onOpenMonthlyModal,
  onNavigateTab,
  showToast,
  onOpenZoom,
  isReadOnly = false,
  onRefreshAttendanceDate,
}) => {
  const [selectedMonth, setSelectedMonth] = useState(() =>
    getDefaultMonthForSemester(activeYear, activeSemester, getLocalTodayStr())
  );

  const {
    lastUpdated: attendanceLastUpdated,
    isRefreshing: isRefreshingAttendance,
    refresh: refreshAttendance,
  } = useSmartPolling({
    fetchData: async () => {
      if (onRefreshAttendanceDate) {
        await onRefreshAttendanceDate(getLocalTodayStr());
      }
    },
    intervalMs: 15 * 60 * 1000,
    enabled: Boolean(onRefreshAttendanceDate),
    deps: [activeClass],
  });

  useEffect(() => {
    setSelectedMonth(getDefaultMonthForSemester(activeYear, activeSemester, getLocalTodayStr()));
  }, [activeYear, activeSemester]);
  const [top5ViewMode, setTop5ViewMode] = useState<'cards' | 'table'>('cards');
  const [top5Scope, setTop5Scope] = useState<'kelas' | 'semua'>('kelas');
  const [rankingPeriod, setRankingPeriod] = useState<'semester' | 'bulan'>('semester');
  const [showAllInTable, setShowAllInTable] = useState<boolean>(false);
  const [showThresholdControls, setShowThresholdControls] = useState<boolean>(false);
  const [attendanceThresholds, setAttendanceThresholds] = useState<AttendanceThresholdsConfig>(() => {
    try {
      const saved = localStorage.getItem('serbu21_attendance_thresholds');
      if (saved) {
        return { ...DEFAULT_ATTENDANCE_THRESHOLDS, ...JSON.parse(saved) };
      }
    } catch {
      // ignore storage errors
    }
    return DEFAULT_ATTENDANCE_THRESHOLDS;
  });

  useEffect(() => {
    try {
      localStorage.setItem('serbu21_attendance_thresholds', JSON.stringify(attendanceThresholds));
    } catch {
      // ignore storage errors
    }
  }, [attendanceThresholds]);

  const schoolNpsn = profile?.npsn || '20100673';
  const [classSchedule, setClassSchedule] = useState<ClassScheduleMap>(() =>
    getStoredClassSchedule(schoolNpsn)
  );
  const [isScheduleModalOpen, setIsScheduleModalOpen] = useState(false);

  useEffect(() => {
    const unsub = subscribeClassSchedule(schoolNpsn, (cfg) => {
      setClassSchedule(cfg.schedule);
    });
    return () => unsub();
  }, [schoolNpsn]);

  const [selectedPiagam, setSelectedPiagam] = useState<{
    student: Student;
    rank: number;
    hadir: number;
    sakit: number;
    izin: number;
    alfa: number;
    percentage: number;
    predikat: string;
  } | null>(null);

  const filteredStudents = students.filter((s) => s.kelas === activeClass);

  // Statistics for selected month
  let mHadir = 0;
  let mSakit = 0;
  let mIzin = 0;
  let mAlfa = 0;

  Object.values(attendanceRecords).forEach((r) => {
    if (r.date.startsWith(selectedMonth)) {
      const isStudentInClass = filteredStudents.some((s) => s.id === r.studentId);
      if (isStudentInClass) {
        if (r.status === 'H') mHadir++;
        else if (r.status === 'S') mSakit++;
        else if (r.status === 'I') mIzin++;
        else if (r.status === 'A') mAlfa++;
      }
    }
  });

  const mRawTotal = mHadir + mSakit + mIzin + mAlfa;
  let mPctHadir = 0;
  let mPctSakit = 0;
  let mPctIzin = 0;
  let mPctAlfa = 0;

  if (mRawTotal > 0) {
    mPctHadir = Math.round((mHadir / mRawTotal) * 100);
    mPctSakit = Math.round((mSakit / mRawTotal) * 100);
    mPctIzin = Math.round((mIzin / mRawTotal) * 100);
    mPctAlfa = Math.max(0, 100 - (mPctHadir + mPctSakit + mPctIzin));
  } else {
    // Kosong / 0 jika belum ada transaksi kehadiran di bulan terpilih
    mPctHadir = 0;
    mPctSakit = 0;
    mPctIzin = 0;
    mPctAlfa = 0;
  }

  // Daily attendance calculation synchronized with active class, students count, and semester range
  const todayDate = getLocalTodayStr();
  const isTodayInActiveSemester = isDateInSemester(todayDate, activeYear, activeSemester);
  const todayKaldik = kaldikDays.find((k) => k.date === todayDate);
  const isTodaySunday = parseLocalDate(todayDate).getDay() === 0;
  const isTodayHoliday = isTodaySunday || (todayKaldik ? todayKaldik.isHoliday : false);

  let todayHadir = 0;
  let todaySakit = 0;
  let todayIzin = 0;
  let todayAlfa = 0;

  if (!isTodayHoliday && isTodayInActiveSemester) {
    filteredStudents.forEach((s) => {
      const rec = attendanceRecords[`${todayDate}_${s.id}`];
      if (rec) {
        if (rec.status === 'H') todayHadir++;
        else if (rec.status === 'S') todaySakit++;
        else if (rec.status === 'I') todayIzin++;
        else if (rec.status === 'A') todayAlfa++;
      }
    });
  }

  const totalClassStudents = filteredStudents.length;
  const totalRecordedToday = todayHadir + todaySakit + todayIzin + todayAlfa;
  const belumAbsenCount =
    isTodayHoliday || !isTodayInActiveSemester ? 0 : Math.max(0, totalClassStudents - totalRecordedToday);
  const todayPct =
    !isTodayHoliday && isTodayInActiveSemester && totalClassStudents > 0
      ? Math.round((todayHadir / totalClassStudents) * 100)
      : 0;

  // Semester attendance calculation synchronized strictly with activeYear & activeSemester
  let semHadir = 0;
  let semSakit = 0;
  let semIzin = 0;
  let semAlfa = 0;

  Object.values(attendanceRecords).forEach((r) => {
    if (isDateInSemester(r.date, activeYear, activeSemester)) {
      if (filteredStudents.some((s) => s.id === r.studentId)) {
        if (r.status === 'H') semHadir++;
        else if (r.status === 'S') semSakit++;
        else if (r.status === 'I') semIzin++;
        else if (r.status === 'A') semAlfa++;
      }
    }
  });

  const semTotal = semHadir + semSakit + semIzin + semAlfa;
  const semPctHadir = semTotal > 0 ? Math.round((semHadir / semTotal) * 100) : 0;
  const semPctSakit = semTotal > 0 ? Math.round((semSakit / semTotal) * 100) : 0;
  const semPctIzin = semTotal > 0 ? Math.round((semIzin / semTotal) * 100) : 0;
  const semPctAlfa = semTotal > 0 ? Math.max(0, 100 - (semPctHadir + semPctSakit + semPctIzin)) : 0;

  // Calculate Top 5 Students strictly per activeYear + activeSemester (real data only, no dummy fallback)
  const semesterRange = getSemesterDateRange(activeYear, activeSemester);
  const holidayDateSet = new Set<string>(
    kaldikDays.filter((k) => k.isHoliday).map((k) => k.date)
  );
  const semEffectiveDays = countSemesterEffectiveDays(
    activeYear,
    activeSemester,
    holidayDateSet,
    todayDate
  );

  // Distinct active attendance dates recorded in this semester
  const semRecordedDates = new Set<string>();
  Object.values(attendanceRecords).forEach((rec) => {
    if (isDateInSemester(rec.date, activeYear, activeSemester)) {
      semRecordedDates.add(rec.date);
    }
  });

  const targetStudents = top5Scope === 'kelas' ? filteredStudents : students;

  // Monthly stats per student for CSV Bulanan
  const monthlyStudentStats = filteredStudents.map((s) => {
    let mSHadir = 0;
    let mSSakit = 0;
    let mSIzin = 0;
    let mSAlfa = 0;
    Object.values(attendanceRecords).forEach((rec) => {
      if (rec.studentId === s.id && rec.date.startsWith(selectedMonth)) {
        if (rec.status === 'H') mSHadir++;
        else if (rec.status === 'S') mSSakit++;
        else if (rec.status === 'I') mSIzin++;
        else if (rec.status === 'A') mSAlfa++;
      }
    });
    const mTotal = mSHadir + mSSakit + mSIzin + mSAlfa;
    return {
      student: s,
      hadir: mSHadir,
      sakit: mSSakit,
      izin: mSIzin,
      alfa: mSAlfa,
      percentage: mTotal > 0 ? Math.round((mSHadir / mTotal) * 100) : 0,
    };
  });

  const effectiveBase = semEffectiveDays > 0 ? semEffectiveDays : semRecordedDates.size;

  // Hari efektif gabungan sesuai periode terpilih (Semester aktif atau Bulan terpilih) + opsi manual
  const rankingEffectiveDays = (() => {
    const customNum = Number(attendanceThresholds.customEffectiveDays);
    if (
      attendanceThresholds.customEffectiveDays.trim() !== '' &&
      Number.isFinite(customNum) &&
      customNum > 0
    ) {
      return Math.floor(customNum);
    }
    const kaldikEffective = computeEffectiveDaysForScope({
      activeYear,
      activeSemester,
      kaldikDays,
      todayStr: todayDate,
      monthFilter: rankingPeriod === 'bulan' ? selectedMonth : '',
    });
    if (kaldikEffective > 0) return kaldikEffective;
    return Math.max(1, effectiveBase);
  })();

  const studentByIdMap = new Map(students.map((s) => [s.id, s]));

  const unifiedAttendanceRanked = (() => {
    const scopeClass = top5Scope === 'kelas' ? activeClass : 'Semua Kelas';
    const evalInputs = buildAttendanceEvaluationInputs({
      students: targetStudents,
      attendanceRecords,
      activeYear,
      activeSemester,
      classFilter: scopeClass,
      monthFilter: rankingPeriod === 'bulan' ? selectedMonth : '',
      classSchedule,
    });
    const ranked = evaluateAttendanceRanking(evalInputs, rankingEffectiveDays, {
      minRate: attendanceThresholds.minAttendanceRate,
      maxLate: attendanceThresholds.maxLate,
      evaluateByTime: attendanceThresholds.evaluateByTime,
    });

    return ranked.map((r) => {
      const totalRec = r.hadir + r.sakit + r.izin + r.alpa;
      let predikat = 'Sangat Disiplin (Teladan)';
      if (totalRec === 0) predikat = 'Belum Ada Data';
      else if (r.attendanceRate < 85) predikat = 'Cukup Baik';
      else if (r.attendanceRate < 95) predikat = 'Disiplin';

      const studentObj =
        studentByIdMap.get(r.id) ||
        ({
          id: r.id,
          nama: r.nama,
          kelas: r.kelas,
          nisn: r.nisn || '-',
          barcodeId: r.barcodeId || '-',
          fotoUrl: r.fotoUrl || '',
          jenisKelamin: 'L',
        } as Student);

      return {
        student: studentObj,
        hadir: r.hadir,
        sakit: r.sakit,
        izin: r.izin,
        alfa: r.alpa,
        totalRec,
        percentage: r.attendanceRate,
        terlambat: r.terlambat,
        avgEarlyMinutes: r.avgEarlyMinutes ?? null,
        isBestAttendance: r.isBestAttendance,
        statusLabel: r.statusLabel,
        predikat,
      };
    });
  })();

  const qualifiedBestCount = unifiedAttendanceRanked.filter((item) => item.isBestAttendance).length;

  // Top 5 siswa yang memiliki catatan kehadiran pada periode terpilih
  const top5Students = unifiedAttendanceRanked
    .filter((item) => item.totalRec > 0)
    .slice(0, 5);

  const displayedTableStudents = showAllInTable ? unifiedAttendanceRanked : top5Students;

  const handleDownloadTop5CSV = () => {
    const periodLabel = rankingPeriod === 'bulan' ? `Bulan ${selectedMonth}` : activeSemester;
    if (top5Students.length === 0) {
      showToast(`Belum ada data kehadiran pada ${periodLabel} (${activeYear}) untuk diunduh.`, 'error');
      return;
    }
    const rows: string[][] = [
      [
        'Peringkat',
        'Nama Siswa',
        'NISN',
        'Kelas',
        'Periode',
        'Tahun Pelajaran',
        'Hari Efektif',
        'Hadir',
        'Sakit',
        'Izin',
        'Alfa',
        ...(attendanceThresholds.evaluateByTime ? ['Terlambat (x)'] : []),
        'Persentase (%)',
        'Predikat Disiplin',
        'Status Absensi Terbaik',
      ],
    ];
    top5Students.forEach((item, idx) => {
      rows.push([
        `Juara ${idx + 1}`,
        item.student.nama,
        item.student.nisn,
        item.student.kelas,
        periodLabel,
        activeYear,
        String(rankingEffectiveDays),
        String(item.hadir),
        String(item.sakit),
        String(item.izin),
        String(item.alfa),
        ...(attendanceThresholds.evaluateByTime ? [String(item.terlambat)] : []),
        `${item.percentage}%`,
        item.predikat,
        item.isBestAttendance ? 'Absensi Terbaik (Memenuhi Kriteria)' : 'Hampir Memenuhi',
      ]);
    });
    const csvContent =
      'data:text/csv;charset=utf-8,' +
      rows.map((e) => e.map((val) => `"${val}"`).join(',')).join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute(
      'download',
      `Peringkat_Absensi_Terbaik_${top5Scope === 'kelas' ? activeClass.replace(/\s+/g, '_') : 'Semua_Kelas'}_${periodLabel.replace(/\s+/g, '_')}_${activeYear.replace('/', '-')}.csv`
    );
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    showToast(`Laporan CSV Peringkat & Absensi Terbaik (${periodLabel}) berhasil diunduh!`, 'success');
  };

  const handleDownloadCSV = (type: 'harian' | 'bulanan') => {
    const rows: string[][] = [];
    if (type === 'harian') {
      rows.push(['No', 'Nama Siswa', 'NISN', 'Kelas', 'Tanggal', 'Status Kehadiran']);
      filteredStudents.forEach((s, idx) => {
        const rec = isTodayInActiveSemester ? attendanceRecords[`${todayDate}_${s.id}`] : undefined;
        const label =
          rec?.status === 'H'
            ? 'Hadir (H)'
            : rec?.status === 'S'
            ? 'Sakit (S)'
            : rec?.status === 'I'
            ? 'Izin (I)'
            : rec?.status === 'A'
            ? 'Alfa (A)'
            : '-';
        rows.push([String(idx + 1), s.nama, s.nisn, s.kelas, todayDate, label]);
      });
    } else {
      rows.push([
        'No',
        'Nama Siswa',
        'NISN',
        'Kelas',
        'Bulan',
        'Hadir',
        'Sakit',
        'Izin',
        'Alfa',
        'Persentase Kehadiran (%)',
      ]);
      monthlyStudentStats.forEach((stat, idx) => {
        rows.push([
          String(idx + 1),
          stat.student.nama,
          stat.student.nisn,
          stat.student.kelas,
          selectedMonth,
          String(stat.hadir),
          String(stat.sakit),
          String(stat.izin),
          String(stat.alfa),
          `${stat.percentage}%`,
        ]);
      });
    }
    const csvContent =
      'data:text/csv;charset=utf-8,' +
      rows.map((e) => e.map((val) => `"${val}"`).join(',')).join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute(
      'download',
      `Rekap_Absensi_${type.toUpperCase()}_${activeClass.replace(/\s+/g, '_')}_${selectedMonth}.csv`
    );
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    showToast(`Laporan CSV ${type} berhasil diunduh!`, 'success');
  };

  return (
    <section className="space-y-6">
      {/* Sub-menu bar */}
      <div className="bg-white p-4 rounded-3xl shadow-xs border border-sky-200 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="w-9 h-9 rounded-2xl bg-sky-600 text-white flex items-center justify-center text-sm font-bold">
            <PieChart className="w-5 h-5" />
          </span>
          <div>
            <span className="text-[10px] font-extrabold uppercase text-sky-700">
              Sub-Menu 2.4 • Terhubung Langsung dengan Scan Absensi & Kalender
            </span>
            <h3 className="font-display font-black text-sm sm:text-base text-slate-800">
              Laporan & Rekapitulasi Kehadiran Harian serta Bulanan ({activeClass})
            </h3>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {onRefreshAttendanceDate && (
            <RefreshStatusBar
              onRefresh={refreshAttendance}
              isRefreshing={isRefreshingAttendance}
              lastUpdated={attendanceLastUpdated}
              badgeLabel="Auto-Refresh 15 Menit"
              badgeTone="emerald"
              compact
            />
          )}
          {!isReadOnly && (
            <>
              <button
                type="button"
                onClick={() => onNavigateTab('absensi')}
                className="bg-emerald-600 hover:bg-emerald-700 text-white font-display font-extrabold px-3.5 py-2 rounded-xl text-xs transition flex items-center gap-1.5 cursor-pointer"
              >
                <Clock className="w-4 h-4" /> Ke Scan Absensi
              </button>
              <button
                type="button"
                onClick={() => onNavigateTab('kalender')}
                className="bg-rose-50 hover:bg-rose-600 hover:text-white text-rose-800 border border-rose-200 font-display font-extrabold px-3.5 py-2 rounded-xl text-xs transition flex items-center gap-1.5 cursor-pointer"
              >
                <Calendar className="w-4 h-4" /> Ke Kalender Pendidikan
              </button>
            </>
          )}
        </div>
      </div>

      <div className="bg-white p-6 rounded-3xl shadow-md border border-slate-100 space-y-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-100 pb-4">
          <div>
            <span className="text-xs font-extrabold uppercase bg-sky-100 text-sky-800 px-3 py-1 rounded-full">
              Analitik & Visualisasi Kehadiran Tersinkron Kalender
            </span>
            <h3 className="text-xl font-display font-black text-slate-800 mt-1">
              Laporan Kehadiran Harian & Bulanan (Grafik & Persentase)
            </h3>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="month"
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
              className="bg-slate-100 px-3 py-2 rounded-xl border border-slate-300 text-xs font-extrabold"
            />
            <button
              type="button"
              onClick={() => onOpenMonthlyModal(selectedMonth)}
              className="bg-indigo-600 hover:bg-indigo-700 text-white font-display font-extrabold px-4 py-2 rounded-xl text-xs shadow-xs flex items-center gap-1.5 transition cursor-pointer"
            >
              <TableProperties className="w-4 h-4" /> View Rekap Absensi Bulanan
            </button>
            <button
              type="button"
              onClick={() => handleDownloadCSV('harian')}
              className="bg-emerald-600 hover:bg-emerald-700 text-white font-display font-extrabold px-3.5 py-2 rounded-xl text-xs flex items-center gap-1.5 cursor-pointer"
            >
              <FileSpreadsheet className="w-4 h-4" /> CSV Harian
            </button>
            <button
              type="button"
              onClick={() => handleDownloadCSV('bulanan')}
              className="bg-sky-600 hover:bg-sky-700 text-white font-display font-extrabold px-3.5 py-2 rounded-xl text-xs flex items-center gap-1.5 cursor-pointer"
            >
              <FileSpreadsheet className="w-4 h-4" /> CSV Bulanan
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="bg-amber-400 hover:bg-amber-500 text-slate-900 font-display font-extrabold px-3.5 py-2 rounded-xl text-xs flex items-center gap-1.5 cursor-pointer"
            >
              <Printer className="w-4 h-4" /> Cetak Laporan
            </button>
          </div>
        </div>

        {/* GABUNGAN OTOMATIS: PERINGKAT 5 BESAR & SISWA ABSENSI TERBAIK */}
        <div className="p-6 rounded-3xl bg-gradient-to-br from-amber-50/90 via-white to-emerald-50/60 border-2 border-amber-300 shadow-md space-y-4">
          <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4 border-b border-amber-200/80 pb-4">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="p-1.5 rounded-xl bg-amber-400 text-slate-950 font-black text-xs inline-flex items-center gap-1 shadow-xs">
                  <Crown className="w-4 h-4 text-slate-950" /> Peringkat &amp; Siswa Absensi Terbaik
                </span>
                <span className="text-[11px] font-bold text-amber-800 bg-amber-100 px-2.5 py-0.5 rounded-full border border-amber-200">
                  {rankingPeriod === 'bulan' ? `Bulan ${selectedMonth}` : activeSemester} • {activeYear} • {rankingEffectiveDays} Hari Efektif
                </span>
                <span
                  className={`text-[11px] font-black px-2.5 py-0.5 rounded-full border ${
                    qualifiedBestCount > 0
                      ? 'bg-emerald-600 text-white border-emerald-700'
                      : 'bg-amber-100 text-amber-900 border-amber-300'
                  }`}
                >
                  {qualifiedBestCount > 0
                    ? `${qualifiedBestCount} Memenuhi Kriteria Absensi Terbaik`
                    : 'Top Peringkat'}
                </span>
              </div>

              <h3 className="font-display font-black text-lg text-slate-900 mt-1 flex items-center gap-2">
                <Trophy className="w-5 h-5 text-amber-500" /> Peringkat 5 Besar &amp; Siswa Absensi Terbaik (
                {top5Scope === 'kelas' ? activeClass : 'Semua Rombel'})
              </h3>

              <p className="text-xs text-slate-600">
                Syarat Absensi Terbaik: Hadir ≥ <strong>{attendanceThresholds.minAttendanceRate}%</strong> • Alpa <strong>0</strong>
                {attendanceThresholds.evaluateByTime ? (
                  <>
                    {' '}• Terlambat ≤ <strong>{attendanceThresholds.maxLate}x</strong>{' '}
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 font-bold text-[10px]">
                      Penilaian Waktu 07:00: ON
                    </span>
                  </>
                ) : (
                  <>
                    {' '}•{' '}
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-200 text-slate-800 font-bold text-[10px]">
                      Penilaian Waktu Masuk: OFF (Mode Percobaan)
                    </span>
                  </>
                )}
              </p>
            </div>

            {/* Controls: Time Evaluation ON/OFF, Period, Scope, View Mode, Thresholds, CSV */}
            <div className="no-print flex flex-wrap items-center gap-2">
              {/* Menu ON/OFF Penilaian Berdasarkan Waktu Absensi */}
              {!isReadOnly && (
                <button
                  type="button"
                  onClick={() =>
                    setAttendanceThresholds((prev) => ({
                      ...prev,
                      evaluateByTime: !prev.evaluateByTime,
                    }))
                  }
                  title="Aktifkan atau nonaktifkan penilaian keterlambatan/jam scan masuk (07:00)"
                  className={`px-3 py-1.5 rounded-2xl text-xs font-display font-black border flex items-center gap-2 transition cursor-pointer shadow-2xs ${
                    attendanceThresholds.evaluateByTime
                      ? 'bg-emerald-600 text-white border-emerald-700'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  <Clock className="w-3.5 h-3.5 shrink-0" />
                  <span>Waktu Masuk: {attendanceThresholds.evaluateByTime ? 'ON' : 'OFF'}</span>
                  <span
                    className={`w-7 h-4 rounded-full p-0.5 flex items-center transition ${
                      attendanceThresholds.evaluateByTime ? 'bg-emerald-800 justify-end' : 'bg-slate-300 justify-start'
                    }`}
                  >
                    <span className="w-3 h-3 rounded-full bg-white shadow-2xs" />
                  </span>
                </button>
              )}

              {!isReadOnly && (
                <button
                  type="button"
                  onClick={() => setIsScheduleModalOpen(true)}
                  title="Atur jam masuk tiap rombel: Sesi Pagi (07:00) vs Sesi Siang (11:30)"
                  className="px-3 py-1.5 rounded-2xl text-xs font-display font-black border flex items-center gap-1.5 transition cursor-pointer shadow-2xs bg-amber-50 hover:bg-amber-100 text-amber-900 border-amber-300"
                >
                  <Sunrise className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                  <span>Jadwal Masuk (Pagi / Siang)</span>
                </button>
              )}

              {/* Period Switch: Bulan vs Semester */}
              <div className="bg-white/80 p-1 rounded-2xl border border-amber-200 flex items-center shadow-2xs">
                <button
                  type="button"
                  onClick={() => setRankingPeriod('semester')}
                  className={`px-2.5 py-1.5 rounded-xl text-xs font-display font-black transition cursor-pointer ${
                    rankingPeriod === 'semester'
                      ? 'bg-indigo-600 text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {activeSemester}
                </button>
                <button
                  type="button"
                  onClick={() => setRankingPeriod('bulan')}
                  className={`px-2.5 py-1.5 rounded-xl text-xs font-display font-black transition cursor-pointer ${
                    rankingPeriod === 'bulan'
                      ? 'bg-indigo-600 text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Bulan {selectedMonth}
                </button>
              </div>

              {/* Scope Switch */}
              <div className="bg-white/80 p-1 rounded-2xl border border-amber-200 flex items-center shadow-2xs">
                <button
                  type="button"
                  onClick={() => setTop5Scope('kelas')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-display font-black transition cursor-pointer ${
                    top5Scope === 'kelas'
                      ? 'bg-amber-500 text-slate-950 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {activeClass}
                </button>
                <button
                  type="button"
                  onClick={() => setTop5Scope('semua')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-display font-black transition cursor-pointer ${
                    top5Scope === 'semua'
                      ? 'bg-amber-500 text-slate-950 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Semua Kelas
                </button>
              </div>

              {/* View Mode Toggle: Cards vs Table */}
              <div className="bg-white/80 p-1 rounded-2xl border border-amber-200 flex items-center shadow-2xs">
                <button
                  type="button"
                  onClick={() => setTop5ViewMode('cards')}
                  title="Tampilan Kartu Podium"
                  className={`px-3 py-1.5 rounded-xl text-xs font-display font-black flex items-center gap-1.5 transition cursor-pointer ${
                    top5ViewMode === 'cards'
                      ? 'bg-rose-600 text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <LayoutGrid className="w-3.5 h-3.5" />
                  <span>Podium</span>
                </button>
                <button
                  type="button"
                  onClick={() => setTop5ViewMode('table')}
                  title="Tampilan Tabel Peringkat"
                  className={`px-3 py-1.5 rounded-xl text-xs font-display font-black flex items-center gap-1.5 transition cursor-pointer ${
                    top5ViewMode === 'table'
                      ? 'bg-rose-600 text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <List className="w-3.5 h-3.5" />
                  <span>Tabel</span>
                </button>
              </div>

              {/* Atur Ambang Batas */}
              {!isReadOnly && (
                <button
                  type="button"
                  onClick={() => setShowThresholdControls((prev) => !prev)}
                  className="px-3 py-2 rounded-2xl bg-white hover:bg-slate-50 border border-amber-200 text-slate-700 text-xs font-display font-extrabold flex items-center gap-1.5 shadow-2xs transition cursor-pointer"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5 text-amber-600" />
                  <span>{showThresholdControls ? 'Tutup Kriteria' : 'Atur Kriteria'}</span>
                </button>
              )}

              {/* Export Top 5 CSV */}
              <button
                type="button"
                onClick={handleDownloadTop5CSV}
                className="bg-emerald-600 hover:bg-emerald-700 text-white font-display font-extrabold px-3 py-2 rounded-2xl text-xs flex items-center gap-1.5 shadow-xs transition cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Unduh CSV</span>
              </button>
            </div>
          </div>

          {/* Collapsible Threshold & Time Evaluation Settings */}
          {!isReadOnly && showThresholdControls && (
            <div className="no-print p-4 rounded-2xl bg-white/95 border border-amber-200 space-y-3 text-xs shadow-2xs">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-100 pb-2">
                <span className="font-display font-black text-slate-800">
                  Pengaturan Kriteria Peringkat &amp; Absensi Terbaik (Real-Time)
                </span>
                <button
                  type="button"
                  onClick={() => setAttendanceThresholds(DEFAULT_ATTENDANCE_THRESHOLDS)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-200 text-[11px] font-bold text-slate-700 cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Reset Bawaan</span>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
                <div className="p-2.5 rounded-xl border border-slate-200 bg-slate-50 flex items-center justify-between gap-2">
                  <div>
                    <span className="block text-[11px] font-black text-slate-800">
                      Penilaian Waktu Absen (07:00)
                    </span>
                    <span className="block text-[10px] text-slate-500">
                      {attendanceThresholds.evaluateByTime
                        ? 'Aktif: Jam scan > 07:00 dihitung terlambat'
                        : 'Mode Percobaan: Jam kedatangan diabaikan'}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setAttendanceThresholds((prev) => ({
                        ...prev,
                        evaluateByTime: !prev.evaluateByTime,
                      }))
                    }
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-black cursor-pointer transition shrink-0 ${
                      attendanceThresholds.evaluateByTime
                        ? 'bg-emerald-600 text-white'
                        : 'bg-slate-300 text-slate-800'
                    }`}
                  >
                    {attendanceThresholds.evaluateByTime ? 'ON' : 'OFF'}
                  </button>
                </div>

                <label className="space-y-1">
                  <span className="block text-[10px] font-bold text-slate-600">
                    Min. Kehadiran Terbaik (%)
                  </span>
                  <input
                    type="number"
                    min={50}
                    max={100}
                    value={attendanceThresholds.minAttendanceRate}
                    onChange={(e) =>
                      setAttendanceThresholds((prev) => ({
                        ...prev,
                        minAttendanceRate: Math.max(0, Math.min(100, Number(e.target.value) || 0)),
                      }))
                    }
                    className="w-full px-2.5 py-1.5 rounded-xl border border-slate-300 bg-white font-mono font-bold text-slate-900 text-xs"
                  />
                </label>

                <label className={`space-y-1 ${!attendanceThresholds.evaluateByTime ? 'opacity-50' : ''}`}>
                  <span className="block text-[10px] font-bold text-slate-600">
                    Maks. Terlambat (x) {!attendanceThresholds.evaluateByTime && '(Nonaktif)'}
                  </span>
                  <input
                    type="number"
                    min={0}
                    max={30}
                    disabled={!attendanceThresholds.evaluateByTime}
                    value={attendanceThresholds.maxLate}
                    onChange={(e) =>
                      setAttendanceThresholds((prev) => ({
                        ...prev,
                        maxLate: Math.max(0, Number(e.target.value) || 0),
                      }))
                    }
                    className="w-full px-2.5 py-1.5 rounded-xl border border-slate-300 bg-white font-mono font-bold text-slate-900 text-xs disabled:bg-slate-100"
                  />
                </label>

                <label className="space-y-1">
                  <span className="block text-[10px] font-bold text-slate-600">
                    Hari Efektif (Opsional)
                  </span>
                  <input
                    type="number"
                    min={1}
                    max={250}
                    placeholder={`Auto (${rankingEffectiveDays})`}
                    value={attendanceThresholds.customEffectiveDays}
                    onChange={(e) =>
                      setAttendanceThresholds((prev) => ({
                        ...prev,
                        customEffectiveDays: e.target.value,
                      }))
                    }
                    className="w-full px-2.5 py-1.5 rounded-xl border border-slate-300 bg-white font-mono font-bold text-slate-900 text-xs"
                  />
                </label>
              </div>
            </div>
          )}

          {/* VIEW MODE 1: CARDS (PODIUM) */}
          {top5ViewMode === 'cards' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
              {top5Students.map((item, rankIdx) => {
                const rank = rankIdx + 1;
                const isFirst = rank === 1;
                const isSecond = rank === 2;
                const isThird = rank === 3;

                const borderStyle = isFirst
                  ? 'border-2 border-amber-400 bg-gradient-to-b from-amber-100/60 to-white shadow-md ring-2 ring-amber-300/50'
                  : isSecond
                  ? 'border-2 border-slate-300 bg-gradient-to-b from-slate-100/60 to-white shadow-sm'
                  : isThird
                  ? 'border-2 border-amber-600/30 bg-gradient-to-b from-amber-50/50 to-white shadow-sm'
                  : 'border border-slate-200 bg-white hover:border-slate-300';

                const rankBadge = isFirst
                  ? 'bg-gradient-to-r from-amber-400 to-yellow-500 text-slate-950 font-black'
                  : isSecond
                  ? 'bg-slate-300 text-slate-900 font-black'
                  : isThird
                  ? 'bg-amber-600 text-white font-black'
                  : 'bg-slate-100 text-slate-700 font-extrabold';

                const rankTitle = isFirst
                  ? '🏆 Juara 1 Kehadiran'
                  : isSecond
                  ? '🥈 Peringkat 2'
                  : isThird
                  ? '🥉 Peringkat 3'
                  : `Peringkat ${rank}`;

                return (
                  <div
                    key={item.student.id}
                    className={`p-4 rounded-3xl transition flex flex-col justify-between space-y-3 relative overflow-hidden ${borderStyle}`}
                  >
                    {isFirst && (
                      <div className="absolute top-2 right-2 text-amber-500">
                        <Sparkles className="w-4 h-4 animate-pulse" />
                      </div>
                    )}

                    <div className="flex items-center justify-between gap-1">
                      <span className={`text-[10px] uppercase px-2.5 py-0.5 rounded-full ${rankBadge}`}>
                        {rankTitle}
                      </span>
                      <span className="font-display font-black text-sm text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-lg border border-emerald-200">
                        {item.percentage}%
                      </span>
                    </div>

                    <div className="flex items-center gap-3">
                      <img
                        src={item.student.fotoUrl}
                        alt={item.student.nama}
                        onClick={() => onOpenZoom && onOpenZoom(item.student.fotoUrl, item.student.nama)}
                        className={`w-12 h-12 rounded-2xl object-cover cursor-zoom-in shrink-0 border-2 ${
                          isFirst ? 'border-amber-400' : 'border-slate-300'
                        }`}
                      />
                      <div className="min-w-0 flex-1">
                        <h4 className="font-display font-black text-xs text-slate-900 truncate" title={item.student.nama}>
                          {item.student.nama}
                        </h4>
                        <p className="text-[10px] font-mono text-slate-500 truncate">
                          NISN: {item.student.nisn}
                        </p>
                        <p className="text-[10px] font-bold text-sky-700 truncate">
                          {item.student.kelas} • <span className="font-mono text-rose-700">{item.student.barcodeId}</span>
                        </p>
                      </div>
                    </div>

                    <div className="pt-2 border-t border-slate-200/80 grid grid-cols-4 gap-1 text-center text-[10px]">
                      <div className="bg-emerald-50 rounded-lg p-1 border border-emerald-200/60">
                        <span className="block font-bold text-emerald-800">H</span>
                        <strong className="text-emerald-900 font-mono">{item.hadir}</strong>
                      </div>
                      <div className="bg-sky-50 rounded-lg p-1 border border-sky-200/60">
                        <span className="block font-bold text-sky-800">S</span>
                        <strong className="text-sky-900 font-mono">{item.sakit}</strong>
                      </div>
                      <div className="bg-amber-50 rounded-lg p-1 border border-amber-200/60">
                        <span className="block font-bold text-amber-800">I</span>
                        <strong className="text-amber-900 font-mono">{item.izin}</strong>
                      </div>
                      <div className="bg-rose-50 rounded-lg p-1 border border-rose-200/60">
                        <span className="block font-bold text-rose-800">A</span>
                        <strong className="text-rose-900 font-mono">{item.alfa}</strong>
                      </div>
                    </div>

                    {attendanceThresholds.evaluateByTime && (
                      <div className="flex items-center justify-between gap-1 text-[10px] font-mono px-2 py-1 rounded-lg bg-slate-50 border border-slate-200">
                        <span className="text-amber-800 font-bold">Telat: {item.terlambat}x</span>
                        {typeof item.avgEarlyMinutes === 'number' && (
                          <span className="text-slate-600">
                            {item.avgEarlyMinutes >= 0
                              ? `-${item.avgEarlyMinutes}m awal`
                              : `+${Math.abs(item.avgEarlyMinutes)}m lewat`}
                          </span>
                        )}
                      </div>
                    )}

                    <div className="pt-1 flex items-center justify-between gap-1">
                      <div className="flex flex-wrap items-center gap-1 min-w-0">
                        {item.isBestAttendance ? (
                          <span className="inline-flex items-center gap-1 text-[9px] font-black text-emerald-900 bg-emerald-100 border border-emerald-300 px-2 py-0.5 rounded-md truncate">
                            <UserCheck className="w-3 h-3 shrink-0" />
                            <span>Absensi Terbaik</span>
                          </span>
                        ) : (
                          <span className="text-[9px] font-bold text-amber-900 bg-amber-100/80 px-2 py-0.5 rounded-md truncate">
                            {item.predikat}
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => setSelectedPiagam({ ...item, rank })}
                        className="text-[10px] font-display font-extrabold text-indigo-700 hover:text-indigo-900 hover:underline flex items-center gap-1 cursor-pointer shrink-0"
                      >
                        <FileText className="w-3 h-3" /> Piagam
                      </button>
                    </div>
                  </div>
                );
              })}

              {top5Students.length === 0 && (
                <div className="col-span-5 p-6 text-center text-xs text-slate-500 italic bg-white rounded-2xl border border-dashed border-amber-300">
                  Belum ada data kehadiran siswa tercatat pada{' '}
                  <strong>{rankingPeriod === 'bulan' ? `Bulan ${selectedMonth}` : activeSemester}</strong> ({activeYear}) untuk{' '}
                  {top5Scope === 'kelas' ? activeClass : 'seluruh kelas'}.
                </div>
              )}
            </div>
          )}

          {/* VIEW MODE 2: TABLE */}
          {top5ViewMode === 'table' && (
            <div className="space-y-2.5">
              <div className="no-print flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-slate-600 font-bold">
                  Menampilkan {displayedTableStudents.length} siswa (diurutkan otomatis dari peringkat tertinggi)
                </span>
                <div className="bg-white p-0.5 rounded-xl border border-amber-200 inline-flex items-center">
                  <button
                    type="button"
                    onClick={() => setShowAllInTable(false)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-display font-bold transition cursor-pointer ${
                      !showAllInTable ? 'bg-amber-400 text-slate-950' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Top 5 Besar
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowAllInTable(true)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-display font-bold transition cursor-pointer ${
                      showAllInTable ? 'bg-amber-400 text-slate-950' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Semua Siswa ({unifiedAttendanceRanked.length})
                  </button>
                </div>
              </div>

              <div className="overflow-x-auto rounded-2xl border border-amber-200/80 bg-white">
                <table className="w-full text-xs text-left">
                  <thead className="bg-amber-100/60 text-slate-700 uppercase font-display font-black text-[10px] tracking-wider border-b border-amber-200">
                    <tr>
                      <th className="px-3.5 py-3 text-center">Peringkat</th>
                      <th className="px-3.5 py-3">Nama Siswa</th>
                      <th className="px-3.5 py-3">NISN &amp; Barcode</th>
                      <th className="px-3.5 py-3 text-center">Kelas</th>
                      <th className="px-3.5 py-3 text-center bg-emerald-50/50 text-emerald-900">Hadir (H)</th>
                      <th className="px-3.5 py-3 text-center bg-sky-50/50 text-sky-900">Sakit (S)</th>
                      <th className="px-3.5 py-3 text-center bg-amber-50/50 text-amber-900">Izin (I)</th>
                      <th className="px-3.5 py-3 text-center bg-rose-50/50 text-rose-900">Alfa (A)</th>
                      {attendanceThresholds.evaluateByTime && (
                        <>
                          <th className="px-3.5 py-3 text-center bg-amber-50/50 text-amber-900">Terlambat</th>
                          <th className="px-3.5 py-3 text-center">Kedatangan</th>
                        </>
                      )}
                      <th className="px-3.5 py-3 text-center font-black">Persentase</th>
                      <th className="px-3.5 py-3">Predikat &amp; Status Terbaik</th>
                      <th className="px-3.5 py-3 text-center no-print">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {displayedTableStudents.map((item, rankIdx) => {
                      const rank = rankIdx + 1;
                      const isFirst = rank === 1 && item.totalRec > 0;
                      const isSecond = rank === 2 && item.totalRec > 0;
                      const isThird = rank === 3 && item.totalRec > 0;

                      return (
                        <tr
                          key={item.student.id}
                          className={`hover:bg-amber-50/40 transition ${
                            isFirst ? 'bg-amber-50/30 font-bold' : ''
                          }`}
                        >
                          <td className="px-3.5 py-3 text-center">
                            {isFirst ? (
                              <span className="inline-flex items-center gap-1 bg-amber-400 text-slate-950 font-black px-2.5 py-0.5 rounded-full text-[11px] shadow-xs">
                                <Crown className="w-3.5 h-3.5" /> #1
                              </span>
                            ) : isSecond ? (
                              <span className="inline-flex items-center gap-1 bg-slate-300 text-slate-900 font-black px-2.5 py-0.5 rounded-full text-[11px]">
                                <Medal className="w-3.5 h-3.5 text-slate-600" /> #2
                              </span>
                            ) : isThird ? (
                              <span className="inline-flex items-center gap-1 bg-amber-600 text-white font-black px-2.5 py-0.5 rounded-full text-[11px]">
                                <Medal className="w-3.5 h-3.5 text-amber-200" /> #3
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 bg-slate-100 text-slate-700 font-extrabold px-2.5 py-0.5 rounded-full text-[11px]">
                                #{rank}
                              </span>
                            )}
                          </td>
                          <td className="px-3.5 py-3">
                            <div className="flex items-center gap-2.5">
                              <img
                                src={item.student.fotoUrl}
                                alt={item.student.nama}
                                onClick={() => onOpenZoom && onOpenZoom(item.student.fotoUrl, item.student.nama)}
                                className="w-8 h-8 rounded-xl object-cover cursor-zoom-in border border-amber-300 shrink-0"
                              />
                              <span className="font-display font-black text-slate-900 text-xs">
                                {item.student.nama}
                              </span>
                            </div>
                          </td>
                          <td className="px-3.5 py-3 font-mono text-[11px]">
                            <div>{item.student.nisn}</div>
                            <div className="text-rose-700 font-bold">{item.student.barcodeId}</div>
                          </td>
                          <td className="px-3.5 py-3 text-center font-extrabold text-sky-800">
                            {item.student.kelas}
                          </td>
                          <td className="px-3.5 py-3 text-center font-mono font-bold text-emerald-800 bg-emerald-50/30">
                            {item.hadir}
                          </td>
                          <td className="px-3.5 py-3 text-center font-mono font-bold text-sky-800 bg-sky-50/30">
                            {item.sakit}
                          </td>
                          <td className="px-3.5 py-3 text-center font-mono font-bold text-amber-800 bg-amber-50/30">
                            {item.izin}
                          </td>
                          <td className="px-3.5 py-3 text-center font-mono font-bold text-rose-800 bg-rose-50/30">
                            {item.alfa}
                          </td>
                          {attendanceThresholds.evaluateByTime && (
                            <>
                              <td className="px-3.5 py-3 text-center font-mono font-bold text-amber-800 bg-amber-50/30">
                                {item.terlambat}x
                              </td>
                              <td className="px-3.5 py-3 text-center font-mono text-[11px] text-slate-600">
                                {typeof item.avgEarlyMinutes === 'number'
                                  ? item.avgEarlyMinutes >= 0
                                    ? `-${item.avgEarlyMinutes}m awal`
                                    : `+${Math.abs(item.avgEarlyMinutes)}m lewat`
                                  : '—'}
                              </td>
                            </>
                          )}
                          <td className="px-3.5 py-3 text-center">
                            <div className="flex items-center justify-center gap-2">
                              <div className="w-16 bg-slate-100 h-2 rounded-full overflow-hidden">
                                <div
                                  className="bg-emerald-500 h-full rounded-full"
                                  style={{ width: `${item.percentage}%` }}
                                />
                              </div>
                              <span className="font-display font-black text-emerald-700">{item.percentage}%</span>
                            </div>
                          </td>
                          <td className="px-3.5 py-3">
                            <div className="flex flex-wrap items-center gap-1">
                              {item.isBestAttendance ? (
                                <span className="inline-flex items-center gap-1 text-[10px] font-black text-emerald-800 bg-emerald-100 border border-emerald-300 px-2 py-0.5 rounded-md">
                                  <UserCheck className="w-3 h-3 shrink-0" />
                                  <span>Absensi Terbaik</span>
                                </span>
                              ) : (
                                <span className="text-[11px] font-extrabold text-amber-900 bg-amber-100 px-2 py-0.5 rounded-md">
                                  {item.predikat}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-3.5 py-3 text-center no-print">
                            <button
                              type="button"
                              onClick={() => setSelectedPiagam({ ...item, rank })}
                              className="bg-indigo-600 hover:bg-indigo-700 text-white font-display font-extrabold px-3 py-1.5 rounded-xl text-[11px] inline-flex items-center gap-1 shadow-xs cursor-pointer transition"
                            >
                              <FileText className="w-3 h-3" /> Piagam
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                {displayedTableStudents.length === 0 && (
                  <div className="p-6 text-center text-xs text-slate-500 italic bg-white border-t border-amber-100">
                    Belum ada data kehadiran siswa tercatat pada{' '}
                    <strong>{rankingPeriod === 'bulan' ? `Bulan ${selectedMonth}` : activeSemester}</strong> ({activeYear}).
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* MODAL PIAGAM PENGHARGAAN KEHADIRAN */}
        {selectedPiagam && (
          <div className="fixed inset-0 z-[950] bg-slate-900/75 flex items-center justify-center p-4 overflow-y-auto">
            <div className="bg-white max-w-2xl w-full rounded-3xl p-6 shadow-2xl border-4 border-amber-300 space-y-5 relative my-8">
              {/* Close Button */}
              <button
                type="button"
                onClick={() => setSelectedPiagam(null)}
                className="absolute top-4 right-4 w-9 h-9 rounded-2xl bg-slate-100 hover:bg-rose-100 text-slate-500 hover:text-rose-600 flex items-center justify-center transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>

              {/* Piagam Certificate Canvas */}
              <div
                id="piagam-print-area"
                className="p-8 rounded-2xl bg-gradient-to-br from-amber-50/60 via-white to-amber-50/40 border-4 border-amber-400/80 shadow-inner text-center space-y-4 relative overflow-hidden"
              >
                <div className="border-b-2 border-slate-900 pb-3 flex items-center justify-between gap-3 text-left">
                  <div className="w-12 h-12 rounded-xl bg-amber-500 text-slate-950 flex items-center justify-center font-black text-xl shadow-xs shrink-0">
                    🏆
                  </div>
                  <div className="flex-1 text-center">
                    <h5 className="font-display font-extrabold text-[11px] tracking-wider uppercase text-slate-700">
                      Pemerintah Provinsi Daerah Khusus Ibukota Jakarta • Dinas Pendidikan
                    </h5>
                    <h4 className="font-display font-black text-sm uppercase text-slate-900">
                      SEKOLAH DASAR NEGERI RAWA BADAK UTARA 21
                    </h4>
                    <p className="text-[10px] text-slate-600">
                      Jl. Alur Laut No. 1, Rawa Badak Utara, Koja, Jakarta Utara • NPSN: 20105051
                    </p>
                  </div>
                  <div className="w-12 h-12 rounded-xl bg-emerald-600 text-white flex items-center justify-center font-black text-xs shadow-xs shrink-0">
                    SDN 21
                  </div>
                </div>

                <div className="py-2">
                  <span className="text-[10px] font-mono tracking-widest uppercase bg-amber-200 text-slate-900 px-3 py-1 rounded-full font-bold">
                    NOMOR: 045/SDN-RBU21/ABS/{selectedMonth}/{selectedPiagam.rank}
                  </span>
                  <h2 className="font-display font-black text-2xl text-amber-700 mt-2 uppercase tracking-wide">
                    Piagam Penghargaan
                  </h2>
                  <p className="font-display font-extrabold text-xs uppercase text-slate-700 tracking-wider">
                    Siswa Teladan Kehadiran & Kedisiplinan Tertinggi
                  </p>
                </div>

                <div className="py-2 space-y-1">
                  <p className="text-xs text-slate-600 italic">Diberikan dengan penuh apresiasi dan bangga kepada:</p>
                  <h3 className="font-display font-black text-2xl text-slate-900 border-b-2 border-amber-400 inline-block px-6 pb-1">
                    {selectedPiagam.student.nama}
                  </h3>
                  <p className="text-xs font-mono font-bold text-slate-700 pt-1">
                    NISN: {selectedPiagam.student.nisn} • Rombel: {selectedPiagam.student.kelas}
                  </p>
                </div>

                <p className="text-xs text-slate-700 max-w-lg mx-auto leading-relaxed">
                  Atas prestasi membanggakan sebagai{' '}
                  <strong className="text-amber-800 font-display font-black">
                    Peringkat ke-{selectedPiagam.rank} Kehadiran Terbaik
                  </strong>{' '}
                  dengan persentase kehadiran sebesar{' '}
                  <strong className="text-emerald-700 font-black">{selectedPiagam.percentage}%</strong> ({selectedPiagam.hadir} hari hadir efektif) pada periode{' '}
                  <strong>{activeSemester} ({activeYear})</strong>, serta memperoleh predikat{' '}
                  <strong>&quot;{selectedPiagam.predikat}&quot;</strong>.
                </p>

                {/* Signatures (4cm signature gap) */}
                {(() => {
                  const waliPiagam = resolveWaliKelas(teachers, selectedPiagam.student.kelas);
                  const kepsekPiagam = resolveKepalaSekolah(teachers, profile);
                  return (
                    <div className="pt-6 grid grid-cols-2 gap-8 text-xs text-slate-800">
                      <div>
                        <p>Mengetahui,<br />{formatWaliKelasLabel(selectedPiagam.student.kelas, 'Guru / Wali Kelas')}</p>
                        <div style={{ height: '4cm' }} />
                        <div>
                          <p className="font-display font-black text-slate-900 underline">
                            {waliPiagam?.nama || 'Belum Ditugaskan'}
                          </p>
                          <p className="text-[10px] font-mono text-slate-500">
                            {formatNipLabel(waliPiagam?.statusPegawai, waliPiagam?.nip)}
                          </p>
                        </div>
                      </div>
                      <div>
                        <p>
                          Jakarta, {new Date().toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' })}
                          <br />Kepala Sekolah {profile?.name || 'SDN Rawa Badak Utara 21'}
                        </p>
                        <div style={{ height: '4cm' }} />
                        <div>
                          <p className="font-display font-black text-slate-900 underline">
                            {kepsekPiagam.nama}
                          </p>
                          <p className="text-[10px] font-mono text-slate-500">
                            {formatNipLabel(kepsekPiagam.status, kepsekPiagam.nip)}
                          </p>
                        </div>
                      </div>
                    </div>
                  );
                })()}
              </div>

              {/* Action Buttons */}
              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setSelectedPiagam(null)}
                  className="px-4 py-2.5 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-display font-bold text-xs cursor-pointer"
                >
                  Tutup
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="px-5 py-2.5 rounded-2xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-display font-black text-xs flex items-center gap-2 shadow-md cursor-pointer"
                >
                  <Printer className="w-4 h-4" /> Cetak Piagam Penghargaan
                </button>
              </div>
            </div>
          </div>
        )}

        {/* 3 Donut Graphs */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          {/* 1. Daily */}
          <div className="p-5 rounded-3xl bg-slate-50 border border-slate-200 flex flex-col justify-between space-y-4">
            <div className="flex items-center justify-between">
              <h4 className="font-display font-extrabold text-sm text-slate-800 flex items-center gap-1.5">
                <PieChart className="w-4 h-4 text-emerald-600" /> Grafik Kehadiran Harian
              </h4>
              <span className="text-[11px] font-mono font-bold bg-white px-2.5 py-1 rounded-lg border">
                Hari Ini ({todayDate})
              </span>
            </div>

            <div className="flex flex-col sm:flex-row items-center justify-center gap-4 my-2">
              <div className="relative w-32 h-32 flex items-center justify-center shrink-0">
                <svg className="w-full h-full transform -rotate-90" viewBox="0 0 36 36">
                  <path
                    className="text-slate-200"
                    strokeWidth="3.8"
                    stroke="currentColor"
                    fill="none"
                    d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                  />
                  <path
                    className={isTodayHoliday ? 'text-slate-300' : 'text-emerald-500'}
                    strokeDasharray={`${todayPct}, 100`}
                    strokeWidth="3.8"
                    strokeLinecap="round"
                    stroke="currentColor"
                    fill="none"
                    d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                  />
                </svg>
                <div className="absolute text-center">
                  <span
                    className={`text-xl font-display font-black ${
                      isTodayHoliday ? 'text-rose-600' : totalRecordedToday === 0 ? 'text-slate-400' : 'text-slate-800'
                    }`}
                  >
                    {isTodayHoliday ? '0%' : `${todayPct}%`}
                  </span>
                  <span
                    className={`block text-[9px] uppercase font-bold ${
                      isTodayHoliday ? 'text-rose-500' : totalRecordedToday === 0 ? 'text-slate-400' : 'text-emerald-600'
                    }`}
                  >
                    {isTodayHoliday ? 'Libur' : totalRecordedToday === 0 ? 'Belum Absen' : 'Hadir'}
                  </span>
                </div>
              </div>

              <div className="flex-1 space-y-1.5 text-xs w-full">
                {isTodayHoliday ? (
                  <div className="bg-rose-50 border border-rose-200 p-3 rounded-2xl text-center space-y-1">
                    <span className="text-[11px] font-black text-rose-700 block">
                      Hari Libur Sekolah ({todayKaldik?.keterangan || 'Minggu'})
                    </span>
                    <span className="text-[10px] text-rose-600 block leading-tight">
                      Tidak ada KBM & absensi. Grafik rekap kehadiran hari ini kosong (0%).
                    </span>
                  </div>
                ) : (
                  <>
                    <div className="flex justify-between font-bold text-slate-700 bg-white p-1.5 rounded-lg border border-slate-200">
                      <span className="text-emerald-700">Hadir (H):</span>
                      <span className="font-mono font-black text-emerald-800">
                        {todayHadir} / {totalClassStudents} siswa ({todayPct}%)
                      </span>
                    </div>
                    <div className="flex justify-between font-bold text-slate-700 bg-white p-1.5 rounded-lg border border-slate-200">
                      <span className="text-sky-700">Sakit (S):</span>
                      <span className="font-mono">{todaySakit} siswa</span>
                    </div>
                    <div className="flex justify-between font-bold text-slate-700 bg-white p-1.5 rounded-lg border border-slate-200">
                      <span className="text-amber-700">Izin (I):</span>
                      <span className="font-mono">{todayIzin} siswa</span>
                    </div>
                    <div className="flex justify-between font-bold text-slate-700 bg-white p-1.5 rounded-lg border border-slate-200">
                      <span className="text-rose-700">Alfa (A):</span>
                      <span className="font-mono">{todayAlfa} siswa</span>
                    </div>
                    {belumAbsenCount > 0 && (
                      <div className="flex justify-between font-bold text-slate-500 text-[11px] px-1 pt-0.5">
                        <span>Belum Absen:</span>
                        <span className="font-mono">{belumAbsenCount} siswa</span>
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>

            <div className="text-center">
              <span className="text-[11px] font-extrabold uppercase bg-white px-3 py-1 rounded-full border border-slate-200 text-slate-600">
                {activeClass} • Total {totalClassStudents} Siswa
              </span>
            </div>
          </div>

          {/* 2. Monthly */}
          <div className="p-5 rounded-3xl bg-slate-50 border border-slate-200 flex flex-col justify-between space-y-4">
            <div className="flex items-center justify-between">
              <h4 className="font-display font-extrabold text-sm text-slate-800 flex items-center gap-1.5">
                <PieChart className="w-4 h-4 text-sky-600" /> Grafik Kehadiran Bulanan
              </h4>
              <span className="text-[11px] font-mono font-bold bg-white px-2.5 py-1 rounded-lg border">
                {selectedMonth}
              </span>
            </div>

            <div className="flex flex-col sm:flex-row items-center justify-center gap-4 my-2">
              <div className="relative w-32 h-32 flex items-center justify-center shrink-0">
                <svg className="w-full h-full transform -rotate-90" viewBox="0 0 36 36">
                  <path
                    className="text-slate-200"
                    strokeWidth="3.8"
                    stroke="currentColor"
                    fill="none"
                    d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                  />
                  <path
                    className="text-sky-500"
                    strokeDasharray={`${mPctHadir}, 100`}
                    strokeWidth="3.8"
                    strokeLinecap="round"
                    stroke="currentColor"
                    fill="none"
                    d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                  />
                </svg>
                <div className="absolute text-center">
                  <span className={`text-xl font-display font-black ${mRawTotal === 0 ? 'text-slate-400' : 'text-slate-800'}`}>
                    {mPctHadir}%
                  </span>
                  <span className={`block text-[9px] uppercase font-bold ${mRawTotal === 0 ? 'text-slate-400' : 'text-sky-600'}`}>
                    {mRawTotal === 0 ? 'Kosong' : 'Akumulasi'}
                  </span>
                </div>
              </div>

              <div className="flex-1 space-y-1.5 text-xs w-full">
                {mRawTotal === 0 ? (
                  <div className="bg-slate-100 p-3 rounded-2xl text-center text-slate-500 text-xs">
                    Belum ada data kehadiran tersimpan pada bulan {selectedMonth} untuk kelas {activeClass}.
                  </div>
                ) : (
                  <>
                    <div className="flex justify-between items-center font-bold text-slate-700 bg-emerald-50/60 px-3 py-1.5 rounded-xl">
                      <span className="text-emerald-800">Hadir (H):</span>
                      <span className="font-mono font-black text-emerald-900 text-sm">
                        {mHadir} ({mPctHadir}%)
                      </span>
                    </div>
                    <div className="flex justify-between items-center font-bold text-slate-700 bg-sky-50/60 px-3 py-1.5 rounded-xl">
                      <span className="text-sky-800">Sakit (S):</span>
                      <span className="font-mono font-black text-sky-900 text-sm">
                        {mSakit} ({mPctSakit}%)
                      </span>
                    </div>
                    <div className="flex justify-between items-center font-bold text-slate-700 bg-amber-50/60 px-3 py-1.5 rounded-xl">
                      <span className="text-amber-800">Izin (I):</span>
                      <span className="font-mono font-black text-amber-900 text-sm">
                        {mIzin} ({mPctIzin}%)
                      </span>
                    </div>
                    <div className="flex justify-between items-center font-bold text-slate-700 bg-rose-50/60 px-3 py-1.5 rounded-xl">
                      <span className="text-rose-800">Alfa (A):</span>
                      <span className="font-mono font-black text-rose-900 text-sm">
                        {mAlfa} ({mPctAlfa}%)
                      </span>
                    </div>
                  </>
                )}
              </div>
            </div>

            <div className="text-center">
              <span className="text-[11px] font-extrabold uppercase bg-white px-3 py-1 rounded-full border border-slate-200 text-sky-700">
                Bulan Terpilih • {activeClass}
              </span>
            </div>
          </div>

          {/* 3. Semester */}
          <div className="p-5 rounded-3xl bg-slate-50 border border-slate-200 flex flex-col justify-between space-y-4">
            <div className="flex items-center justify-between">
              <h4 className="font-display font-extrabold text-sm text-slate-800 flex items-center gap-1.5">
                <PieChart className="w-4 h-4 text-indigo-600" /> Grafik Kehadiran Semester
              </h4>
              <span className="text-[11px] font-mono font-bold bg-white px-2.5 py-1 rounded-lg border">
                {activeSemester}
              </span>
            </div>

            <div className="flex flex-col sm:flex-row items-center justify-center gap-4 my-2">
              <div className="relative w-32 h-32 flex items-center justify-center shrink-0">
                <svg className="w-full h-full transform -rotate-90" viewBox="0 0 36 36">
                  <path
                    className="text-slate-200"
                    strokeWidth="3.8"
                    stroke="currentColor"
                    fill="none"
                    d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                  />
                  <path
                    className="text-indigo-600"
                    strokeDasharray={`${semPctHadir}, 100`}
                    strokeWidth="3.8"
                    strokeLinecap="round"
                    stroke="currentColor"
                    fill="none"
                    d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                  />
                </svg>
                <div className="absolute text-center">
                  <span className={`text-xl font-display font-black ${semTotal === 0 ? 'text-slate-400' : 'text-slate-800'}`}>
                    {semPctHadir}%
                  </span>
                  <span className={`block text-[9px] uppercase font-bold ${semTotal === 0 ? 'text-slate-400' : 'text-indigo-600'}`}>
                    {semTotal === 0 ? 'Kosong' : 'Semester'}
                  </span>
                </div>
              </div>

              <div className="flex-1 space-y-1.5 text-xs w-full">
                {semTotal === 0 ? (
                  <div className="bg-slate-100 p-3 rounded-2xl text-center text-slate-500 text-xs">
                    Belum ada rekaman kehadiran pada {activeSemester} untuk kelas {activeClass}.
                  </div>
                ) : (
                  <>
                    <div className="flex justify-between font-bold text-slate-700 bg-white p-1.5 rounded-lg border border-slate-200">
                      <span className="text-emerald-700">Rata-rata Hadir:</span>
                      <span className="font-mono font-black">{semPctHadir}% ({semHadir} data)</span>
                    </div>
                    <div className="flex justify-between font-bold text-slate-700 bg-white p-1.5 rounded-lg border border-slate-200">
                      <span className="text-sky-700">Rata-rata Sakit:</span>
                      <span className="font-mono">{semPctSakit}% ({semSakit} data)</span>
                    </div>
                    <div className="flex justify-between font-bold text-slate-700 bg-white p-1.5 rounded-lg border border-slate-200">
                      <span className="text-amber-700">Rata-rata Izin:</span>
                      <span className="font-mono">{semPctIzin}% ({semIzin} data)</span>
                    </div>
                    <div className="flex justify-between font-bold text-slate-700 bg-white p-1.5 rounded-lg border border-slate-200">
                      <span className="text-rose-700">Rata-rata Alfa:</span>
                      <span className="font-mono">{semPctAlfa}% ({semAlfa} data)</span>
                    </div>
                  </>
                )}
              </div>
            </div>

            <div className="text-center">
              <span className="text-[11px] font-extrabold uppercase bg-white px-3 py-1 rounded-full border border-slate-200 text-indigo-700">
                {activeSemester} • {activeClass}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Modal Pengaturan Jadwal Masuk Kelas Pagi (07:00) vs Siang (11:30) */}
      {isScheduleModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto no-print">
          <div className="w-full max-w-4xl my-8">
            <AttendanceSchedulePanel
              npsn={schoolNpsn}
              adminName="Guru"
              showToast={showToast}
              onClose={() => setIsScheduleModalOpen(false)}
            />
          </div>
        </div>
      )}
    </section>
  );
};
