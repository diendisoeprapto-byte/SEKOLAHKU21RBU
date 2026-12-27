import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Sparkles,
  Search,
  Filter,
  Download,
  Printer,
  Calendar,
  Users,
  CheckCircle2,
  XCircle,
  Clock,
  Eye,
  Trash2,
  RefreshCw,
  Award,
  BookOpen,
  HeartHandshake,
  Layers,
  ChevronRight,
  ShieldCheck,
  AlertTriangle,
  X,
  FileText,
  Check,
  BarChart3,
  Crown,
  TrendingUp,
  TrendingDown,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { collection, getDocs, query, where, deleteDoc, doc, writeBatch } from 'firebase/firestore';
import { db, guardReadOnlyFirestore, isFirestoreQuotaPaused, isQuotaExhaustedError, markFirestoreQuotaPaused } from '../../utils/firebase';
import { recordFirestoreReads, recordFirestoreWrites } from '../../utils/firestoreQuotaTracker';
import { useSmartPolling } from '../../hooks/useSmartPolling';
import { RefreshStatusBar } from '../common/RefreshStatusBar';
import { KebiasaanReportItem, TUJUH_KEBIASAAN_LIST, Student, SchoolProfile, Teacher, KaldikDay, ActiveUser, isReadOnlyRole } from '../../types';
import { CLASSES_LIST } from '../../utils/storage';
import { getLocalTodayStr } from '../../utils/dateUtils';
import {
  formatNipLabel,
  formatSignatureNipLabel,
  resolveKepalaSekolah,
  resolveWaliKelas,
} from '../../utils/teacherSync';
import { getDefaultMonthForSemester, isDateInSemester, isDefaultInitialTerm } from '../../utils/semesterUtils';
import { KebiasaanIndicatorAnalysis } from '../kebiasaan/KebiasaanIndicatorAnalysis';
import {
  BestSevenHabitsHighlightPanel,
  DEFAULT_SEVEN_HABITS_THRESHOLDS,
  HabitCategoryBadge,
  SevenHabitsThresholdsConfig,
} from '../kebiasaan/BestStudentsHighlightPanel';
import {
  buildSevenHabitsEvaluationInputs,
  computeEffectiveDaysForScope,
  evaluateSevenHabitsRanking,
  HabitCategoryKey,
} from '../../utils/studentBestRanking';

export const MONTH_NAMES = [
  { value: '01', label: 'Januari' },
  { value: '02', label: 'Februari' },
  { value: '03', label: 'Maret' },
  { value: '04', label: 'April' },
  { value: '05', label: 'Mei' },
  { value: '06', label: 'Juni' },
  { value: '07', label: 'Juli' },
  { value: '08', label: 'Agustus' },
  { value: '09', label: 'September' },
  { value: '10', label: 'Oktober' },
  { value: '11', label: 'November' },
  { value: '12', label: 'Desember' },
];

interface Props {
  students?: Student[];
  teachers?: Teacher[];
  profile?: SchoolProfile;
  activeClass?: string;
  activeYear?: string;
  activeSemester?: string;
  kaldikDays?: KaldikDay[];
  activeUser?: ActiveUser;
  showToast: (msg: string, type?: 'success' | 'error') => void;
}

export const DashboardKebiasaanTab: React.FC<Props> = ({
  students = [],
  teachers = [],
  profile,
  activeClass: initialClass = 'Semua Kelas',
  activeYear = '2026/2027',
  activeSemester = 'Semester 1',
  kaldikDays = [],
  activeUser,
  showToast,
}) => {
  const isReadOnly = isReadOnlyRole(activeUser?.role);
  const isWali = activeUser?.role === 'wali_murid';

  const [reports, setReports] = useState<KebiasaanReportItem[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [realtimeStatus, setRealtimeStatus] = useState<'connecting' | 'connected' | 'offline'>('connecting');

  // Active Tab inside Laporan 7 Kebiasaan ('rekap_masuk' | 'kebiasaan_terbaik' | 'indikator')
  const [activeSubTab, setActiveSubTab] = useState<'rekap_masuk' | 'kebiasaan_terbaik' | 'indikator'>('rekap_masuk');
  const [rankingMonthFilter, setRankingMonthFilter] = useState<string>('');
  const [rankingThresholds, setRankingThresholds] = useState<SevenHabitsThresholdsConfig>(
    DEFAULT_SEVEN_HABITS_THRESHOLDS
  );
  const [habitSortOrder, setHabitSortOrder] = useState<'desc' | 'asc'>('desc');
  const [habitCategoryFilter, setHabitCategoryFilter] = useState<'semua' | HabitCategoryKey>('semua');
  const [rankingBasisMode, setRankingBasisMode] = useState<'hari_lapor' | 'kaldik'>('hari_lapor');
  const [useMockPreviewFallback, setUseMockPreviewFallback] = useState<boolean>(() =>
    isDefaultInitialTerm(activeYear, activeSemester)
  );

  // Filters (auto-scoped for wali_murid to their child)
  const [selectedClassFilter, setSelectedClassFilter] = useState<string>(() => {
    if (isWali && activeUser?.studentData?.kelas) return activeUser.studentData.kelas;
    if (initialClass && initialClass !== 'Semua Kelas' && initialClass !== 'Semua') {
      return initialClass;
    }
    return 'Semua Kelas';
  });
  const [selectedDateFilter, setSelectedDateFilter] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState<string>(() => {
    if (isWali && activeUser?.studentData?.nama) return activeUser.studentData.nama;
    return '';
  });

  // Detail Modal State
  const [activeModalReport, setActiveModalReport] = useState<KebiasaanReportItem | null>(null);
  const [deleteTargetReportId, setDeleteTargetReportId] = useState<string | null>(null);

  // Modal & Loading State Kosongkan Data
  const [isClearAllModalOpen, setIsClearAllModalOpen] = useState<boolean>(false);
  const [isClearing, setIsClearing] = useState<boolean>(false);

  // Modal & Controls State Cetak Laporan Per Bulan
  const todayStr = getLocalTodayStr();
  const defaultTermYm = getDefaultMonthForSemester(activeYear, activeSemester, todayStr);
  const [isMonthlyPrintModalOpen, setIsMonthlyPrintModalOpen] = useState<boolean>(false);
  const [selectedMonth, setSelectedMonth] = useState<string>(defaultTermYm);
  const [printMonth, setPrintMonth] = useState<string>(defaultTermYm.slice(5, 7));
  const [printYear, setPrintYear] = useState<string>(defaultTermYm.slice(0, 4));
  const [printClass, setPrintClass] = useState<string>('Semua Kelas');
  const [printViewType, setPrintViewType] = useState<'rekap_siswa' | 'jurnal_harian'>('rekap_siswa');

  useEffect(() => {
    const nextYm = getDefaultMonthForSemester(activeYear, activeSemester, getLocalTodayStr());
    setSelectedMonth(nextYm);
    setPrintYear(nextYm.slice(0, 4));
    setPrintMonth(nextYm.slice(5, 7));
    setUseMockPreviewFallback(isDefaultInitialTerm(activeYear, activeSemester));
  }, [activeYear, activeSemester]);

  // One-Time Fetch (getDocs) dengan filter ketat bulan (dan kelas bila dipilih) + Smart Polling 10 menit
  const mapDocToHabitItem = useCallback((id: string, data: any): KebiasaanReportItem => ({
    id,
    namaSiswa: data.namaSiswa || 'Siswa',
    studentId: data.studentId || '',
    kelas: data.kelas || 'Kelas 6A',
    tanggal: data.tanggal || getLocalTodayStr(),
    waktuKirim: data.waktuKirim || '06:30 WIB',
    kebiasaan: data.kebiasaan || {
      bangunPagi: false,
      ibadah: false,
      mandiGosokGigi: false,
      sarapanSehat: false,
      berpamitan: false,
      membacaBuku: false,
      membantuOrangTua: false,
    },
    indikatorTerpilih: data.indikatorTerpilih || {},
    catatan: data.catatan || {},
    skor: typeof data.skor === 'number' ? data.skor : 7,
    catatanSiswa: data.catatanSiswa || '',
    createdAt: data.createdAt || new Date().toISOString(),
  }), []);

  const sortHabitItems = useCallback((list: KebiasaanReportItem[]): KebiasaanReportItem[] =>
    [...list].sort((a, b) => {
      const dateCmp = (b.tanggal || '').localeCompare(a.tanggal || '');
      if (dateCmp !== 0) return dateCmp;
      return (b.waktuKirim || '').localeCompare(a.waktuKirim || '');
    }), []);

  const activeMonthForQuery =
    selectedMonth || getDefaultMonthForSemester(activeYear, activeSemester, getLocalTodayStr());
  const effectiveClassForQuery =
    isWali && activeUser?.studentData?.kelas ? activeUser.studentData.kelas : selectedClassFilter;

  const fetchHabitReports = useCallback(async () => {
    setLoading(true);
    setRealtimeStatus('connecting');

    if (isFirestoreQuotaPaused()) {
      setRealtimeStatus('offline');
      setLoading(false);
      return;
    }

    const colRef = collection(db, 'laporan_kebiasaan');
    const executeQuery = async (includeClassWhere: boolean) => {
      const q =
        includeClassWhere && effectiveClassForQuery && effectiveClassForQuery !== 'Semua Kelas'
          ? query(
              colRef,
              where('bulan', '==', activeMonthForQuery),
              where('kelas', '==', effectiveClassForQuery)
            )
          : query(colRef, where('bulan', '==', activeMonthForQuery));
      return getDocs(q);
    };

    try {
      let snapshot;
      try {
        snapshot = await executeQuery(true);
      } catch (err: any) {
        if (effectiveClassForQuery && effectiveClassForQuery !== 'Semua Kelas' && err?.code === 'failed-precondition') {
          console.warn(
            'Composite index Firestore (bulan, kelas) belum dibuat untuk koleksi laporan_kebiasaan. Buat index di Firebase Console agar hemat kuota read.'
          );
          snapshot = await executeQuery(false);
        } else {
          throw err;
        }
      }

      if (!snapshot.metadata?.fromCache) {
        recordFirestoreReads(snapshot.size || 1);
      }

      const items: KebiasaanReportItem[] = [];
      snapshot.forEach((docSnap) => {
        const data = docSnap.data();
        if (
          effectiveClassForQuery &&
          effectiveClassForQuery !== 'Semua Kelas' &&
          data.kelas &&
          data.kelas !== effectiveClassForQuery
        ) {
          return;
        }
        items.push(mapDocToHabitItem(docSnap.id, data));
      });

      setReports(sortHabitItems(items));
      setRealtimeStatus('connected');
    } catch (error: any) {
      if (isQuotaExhaustedError(error)) markFirestoreQuotaPaused(error);
      console.warn('getDocs laporan_kebiasaan error:', error);
      setRealtimeStatus('offline');
    } finally {
      setLoading(false);
    }
  }, [activeMonthForQuery, effectiveClassForQuery, mapDocToHabitItem, sortHabitItems]);

  const {
    lastUpdated: lastUpdatedTime,
    isRefreshing,
    refresh: handleManualRefresh,
    markUpdated,
  } = useSmartPolling({
    fetchData: fetchHabitReports,
    intervalMs: 15 * 60 * 1000, // Auto-refresh 15 menit hanya saat tab aktif
    deps: [activeMonthForQuery, effectiveClassForQuery, activeYear, activeSemester],
  });

  // Term-scoped reports based on activeYear & activeSemester
  const termReports = useMemo(() => {
    return reports.filter((item) => isDateInSemester(item.tanggal, activeYear, activeSemester));
  }, [reports, activeYear, activeSemester]);

  const mockPreviewReports = useMemo<KebiasaanReportItem[]>(() => {
    const baseYm = getDefaultMonthForSemester(activeYear, activeSemester, todayStr);
    const dates = [`${baseYm}-02`, `${baseYm}-03`, `${baseYm}-04`, `${baseYm}-05`, `${baseYm}-06`];
    const sourceStudents =
      students.length > 0
        ? students.slice(0, 12)
        : [
            { id: 'mock_1', nama: 'Ahmad Faiz Pratama', kelas: 'Kelas 6A' },
            { id: 'mock_2', nama: 'Siti Rahma Azzahra', kelas: 'Kelas 6A' },
            { id: 'mock_3', nama: 'Budi Santoso', kelas: 'Kelas 6B' },
            { id: 'mock_4', nama: 'Dewi Lestari', kelas: 'Kelas 5A' },
            { id: 'mock_5', nama: 'Rian Hidayat', kelas: 'Kelas 5B' },
            { id: 'mock_6', nama: 'Nadia Putri Maharani', kelas: 'Kelas 1A' },
          ];

    const profiles = [
      // Sangat baik (6-7/7)
      { bangunPagi: true, ibadah: true, mandiGosokGigi: true, sarapanSehat: true, berpamitan: true, membacaBuku: true, membantuOrangTua: false },
      { bangunPagi: true, ibadah: true, mandiGosokGigi: true, sarapanSehat: true, berpamitan: true, membacaBuku: false, membantuOrangTua: false },
      // Baik (4-5/7)
      { bangunPagi: true, ibadah: true, mandiGosokGigi: false, sarapanSehat: true, berpamitan: true, membacaBuku: false, membantuOrangTua: false },
      // Kurang (<4/7)
      { bangunPagi: true, ibadah: true, mandiGosokGigi: false, sarapanSehat: true, berpamitan: false, membacaBuku: false, membantuOrangTua: false },
    ];

    const list: KebiasaanReportItem[] = [];
    sourceStudents.forEach((st, sIdx) => {
      const p = profiles[sIdx % profiles.length];
      dates.forEach((dt, dIdx) => {
        const kebiasaan = {
          bangunPagi: p.bangunPagi,
          ibadah: p.ibadah || dIdx % 2 === 0,
          mandiGosokGigi: p.mandiGosokGigi && dIdx !== 3,
          sarapanSehat: p.sarapanSehat,
          berpamitan: p.berpamitan && dIdx % 3 !== 2,
          membacaBuku: p.membacaBuku && dIdx % 2 === 0,
          membantuOrangTua: sIdx === 0 && dIdx % 2 === 0,
        };
        const skor = Object.values(kebiasaan).filter(Boolean).length;
        list.push({
          id: `mock_preview_${st.id}_${dt}`,
          studentId: st.id,
          namaSiswa: st.nama,
          kelas: st.kelas,
          tanggal: dt,
          waktuKirim: '06:35 WIB',
          kebiasaan,
          skor,
          catatanSiswa: 'Data pratinjau sampel 7 Kebiasaan Anak Indonesia Hebat.',
          createdAt: `${dt}T06:35:00.000Z`,
        });
      });
    });
    return list;
  }, [students, activeYear, activeSemester, todayStr]);

  const isMockFallbackActive = !loading && termReports.length === 0 && useMockPreviewFallback;
  const effectiveTermReports = useMemo(() => {
    const base = isMockFallbackActive ? mockPreviewReports : termReports;
    if (!isWali || !activeUser?.studentData) return base;
    const childId = activeUser.studentData.id;
    const childNama = (activeUser.studentData.nama || '').toLowerCase();
    return base.filter(
      (item) =>
        (childId && item.studentId === childId) ||
        (childNama && item.namaSiswa?.toLowerCase() === childNama)
    );
  }, [isMockFallbackActive, mockPreviewReports, termReports, isWali, activeUser]);

  // Filtered reports
  const filteredReports = useMemo(() => {
    return effectiveTermReports.filter((item) => {
      if (!isWali && selectedClassFilter !== 'Semua Kelas' && item.kelas !== selectedClassFilter) {
        return false;
      }
      if (selectedDateFilter && item.tanggal !== selectedDateFilter) {
        return false;
      }
      if (!isWali && searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchesName = item.namaSiswa.toLowerCase().includes(q);
        const matchesClass = item.kelas.toLowerCase().includes(q);
        if (!matchesName && !matchesClass) return false;
      }
      return true;
    });
  }, [effectiveTermReports, selectedClassFilter, selectedDateFilter, searchQuery, isWali]);

  // Opsi dropdown Pilih Bulan (12 bulan tahun ajaran aktif, default bulan aktif mis. Desember 2026)
  const monthOptions = useMemo(() => {
    const parts = (activeYear || '2026/2027').split('/');
    const startYear = Number(parts[0]) || new Date().getFullYear();
    const endYear = Number(parts[1]) || startYear + 1;
    const s1Months = ['07', '08', '09', '10', '11', '12'].map((m) => ({
      value: `${startYear}-${m}`,
      label: `${MONTH_NAMES.find((n) => n.value === m)?.label || m} ${startYear}`,
      semester: 'Semester 1',
    }));
    const s2Months = ['01', '02', '03', '04', '05', '06'].map((m) => ({
      value: `${endYear}-${m}`,
      label: `${MONTH_NAMES.find((n) => n.value === m)?.label || m} ${endYear}`,
      semester: 'Semester 2',
    }));
    const all = [...s1Months, ...s2Months];
    if (selectedMonth && !all.some((opt) => opt.value === selectedMonth)) {
      const [sy, sm] = selectedMonth.split('-');
      all.push({
        value: selectedMonth,
        label: `${MONTH_NAMES.find((n) => n.value === sm)?.label || sm} ${sy}`,
        semester: 'Lainnya',
      });
    }
    return { s1Months, s2Months, all };
  }, [activeYear, selectedMonth]);

  const selectedMonthLabel = useMemo(() => {
    const found = monthOptions.all.find((o) => o.value === selectedMonth);
    if (found) return found.label;
    const [y, m] = (selectedMonth || defaultTermYm).split('-');
    const name = MONTH_NAMES.find((n) => n.value === m)?.label || m;
    return `${name} ${y}`;
  }, [monthOptions, selectedMonth, defaultTermYm]);

  // Scope laporan khusus bulan & kelas yang dipilih (menjadi sumber tunggal untuk KPI + Grafik)
  const monthScopedReports = useMemo(() => {
    return effectiveTermReports.filter((item) => {
      if (selectedMonth && item.tanggal && !item.tanggal.startsWith(selectedMonth)) {
        return false;
      }
      if (!isWali && selectedClassFilter !== 'Semua Kelas' && item.kelas !== selectedClassFilter) {
        return false;
      }
      return true;
    });
  }, [effectiveTermReports, selectedMonth, selectedClassFilter, isWali]);

  // Statistik Agregat KPI (berbasis bulan terpilih & kelas terpilih)
  const isTodayInActiveSemester = isDateInSemester(todayStr, activeYear, activeSemester);
  const todayReportsCount = useMemo(() => {
    return monthScopedReports.filter((r) => r.tanggal === todayStr).length;
  }, [monthScopedReports, todayStr]);

  const avgScore = useMemo(() => {
    if (monthScopedReports.length === 0) return 0;
    const total = monthScopedReports.reduce((acc, curr) => acc + (curr.skor || 0), 0);
    return Math.round((total / monthScopedReports.length) * 10) / 10;
  }, [monthScopedReports]);

  const perfectScoreCount = useMemo(() => {
    const uniquePerfectStudents = new Set<string>();
    monthScopedReports.forEach((r) => {
      if (r.skor === 7) {
        const key = (r.studentId || `${r.namaSiswa}_${r.kelas}`).trim().toLowerCase();
        if (key) uniquePerfectStudents.add(key);
      }
    });
    return uniquePerfectStudents.size;
  }, [monthScopedReports]);

  // =========================================================================
  // PERHITUNGAN OTOMATIS: SISWA DENGAN 7 KEBIASAAN TERBAIK
  // =========================================================================
  const effectiveMonthForRanking = useMemo(() => {
    if (selectedDateFilter) return '';
    return rankingMonthFilter;
  }, [selectedDateFilter, rankingMonthFilter]);

  const rankingHabitReportsScope = useMemo(() => {
    if (!effectiveMonthForRanking) return filteredReports;
    return filteredReports.filter((r) => r.tanggal?.startsWith(effectiveMonthForRanking));
  }, [filteredReports, effectiveMonthForRanking]);

  const uniqueReportDatesCount = useMemo(() => {
    const uniqueDates = new Set<string>();
    rankingHabitReportsScope.forEach((r) => {
      if (r.tanggal) uniqueDates.add(r.tanggal);
    });
    return uniqueDates.size;
  }, [rankingHabitReportsScope]);

  const rankingEffectiveDays = useMemo(() => {
    const customNum = Number(rankingThresholds.customEffectiveDays);
    if (rankingThresholds.customEffectiveDays.trim() !== '' && Number.isFinite(customNum) && customNum > 0) {
      return Math.floor(customNum);
    }
    if (selectedDateFilter) return 1;
    if (rankingBasisMode === 'hari_lapor' && uniqueReportDatesCount > 0) {
      return uniqueReportDatesCount;
    }
    const kaldikEffective = computeEffectiveDaysForScope({
      activeYear,
      activeSemester,
      kaldikDays,
      todayStr,
      monthFilter: effectiveMonthForRanking,
      specificDate: selectedDateFilter,
    });
    if (kaldikEffective > 0) return kaldikEffective;

    return Math.max(1, uniqueReportDatesCount);
  }, [
    rankingThresholds.customEffectiveDays,
    selectedDateFilter,
    rankingBasisMode,
    uniqueReportDatesCount,
    activeYear,
    activeSemester,
    kaldikDays,
    todayStr,
    effectiveMonthForRanking,
  ]);

  const habitsRanked = useMemo(() => {
    const scopedStudents =
      isWali && activeUser?.studentData
        ? students.filter(
            (s) =>
              s.id === activeUser.studentData?.id ||
              (activeUser.studentData?.nisn && s.nisn === activeUser.studentData.nisn) ||
              s.nama.toLowerCase() === activeUser.studentData?.nama?.toLowerCase()
          )
        : students;
    const inputs = buildSevenHabitsEvaluationInputs({
      students: scopedStudents,
      reports: rankingHabitReportsScope,
      classFilter: isWali && activeUser?.studentData?.kelas ? activeUser.studentData.kelas : selectedClassFilter,
      searchQuery: isWali ? '' : searchQuery,
    });
    return evaluateSevenHabitsRanking(inputs, rankingEffectiveDays, {
      minAvg: rankingThresholds.minHabitAvg,
      minVeryGoodCount: rankingThresholds.minVeryGoodHabits,
      minLowestHabit: rankingThresholds.minLowestHabitScore,
    });
  }, [
    students,
    isWali,
    activeUser,
    rankingHabitReportsScope,
    selectedClassFilter,
    searchQuery,
    rankingEffectiveDays,
    rankingThresholds.minHabitAvg,
    rankingThresholds.minVeryGoodHabits,
    rankingThresholds.minLowestHabitScore,
  ]);

  const displayedHabitsTableRows = useMemo(() => {
    const withTrueRank = habitsRanked.map((row, idx) => ({
      ...row,
      trueRank: idx + 1,
    }));
    const filteredByCat =
      habitCategoryFilter === 'semua'
        ? withTrueRank
        : withTrueRank.filter((row) => row.habitCategory === habitCategoryFilter);

    if (habitSortOrder === 'desc') return filteredByCat;
    return filteredByCat.slice().sort((a, b) => {
      if (a.averageScore !== b.averageScore) return a.averageScore - b.averageScore;
      if (a.veryGoodCount !== b.veryGoodCount) return a.veryGoodCount - b.veryGoodCount;
      if (a.lowestHabitScore !== b.lowestHabitScore) return a.lowestHabitScore - b.lowestHabitScore;
      return (a.nama || '').localeCompare(b.nama || '', 'id');
    });
  }, [habitsRanked, habitCategoryFilter, habitSortOrder]);

  const habitsStatusMap = useMemo(() => {
    const map = new Map<string, (typeof habitsRanked)[number]>();
    habitsRanked.forEach((item) => {
      map.set(item.id, item);
      map.set(`${item.nama.toLowerCase()}__${item.kelas}`, item);
    });
    return map;
  }, [habitsRanked]);

  // Handler Hapus Laporan Tunggal (via in-app confirmation modal)
  const confirmDeleteSingleReport = async () => {
    if (isReadOnly) {
      showToast('Aksi ditolak: Akun dalam Mode Lihat Saja (Read-Only).', 'error');
      setDeleteTargetReportId(null);
      return;
    }
    if (!deleteTargetReportId) return;
    const targetId = deleteTargetReportId;
    setDeleteTargetReportId(null);

    try {
      guardReadOnlyFirestore('Hapus Laporan Kebiasaan');
      if (isFirestoreQuotaPaused()) {
        showToast('Kuota tulis harian Firestore sedang habis. Penghapusan dijeda sementara.', 'error');
        return;
      }
      await deleteDoc(doc(db, 'laporan_kebiasaan', targetId));
      recordFirestoreWrites(1);
      setReports((prev) => prev.filter((item) => item.id !== targetId));
      markUpdated();
      showToast('Laporan berhasil dihapus dari sistem Firestore!', 'success');
    } catch (err: any) {
      if (isQuotaExhaustedError(err)) markFirestoreQuotaPaused(err);
      console.error('Delete error:', err);
      showToast(`Gagal menghapus laporan: ${err.message}`, 'error');
    }
  };

  // Handler Kosongkan Data Laporan Semester Aktif dari Firestore
  const handleClearAllReports = async () => {
    if (isReadOnly) {
      showToast('Aksi ditolak: Akun dalam Mode Lihat Saja (Read-Only).', 'error');
      setIsClearAllModalOpen(false);
      return;
    }
    if (termReports.length === 0) return;
    if (isFirestoreQuotaPaused()) {
      showToast('Kuota tulis harian Firestore sedang habis. Pengosongan data dijeda sementara.', 'error');
      setIsClearAllModalOpen(false);
      return;
    }
    setIsClearing(true);
    try {
      guardReadOnlyFirestore('Kosongkan Laporan Kebiasaan');
      const ids = termReports.map((r) => r.id).filter((id): id is string => Boolean(id));
      const CHUNK_SIZE = 400;
      for (let i = 0; i < ids.length; i += CHUNK_SIZE) {
        if (isFirestoreQuotaPaused()) break;
        const chunk = ids.slice(i, i + CHUNK_SIZE);
        const batch = writeBatch(db);
        chunk.forEach((id) => batch.delete(doc(db, 'laporan_kebiasaan', id)));
        await batch.commit();
        recordFirestoreWrites(chunk.length);
      }
      const deletedSet = new Set(ids);
      setReports((prev) => prev.filter((item) => !item.id || !deletedSet.has(item.id)));
      markUpdated();
      setIsClearAllModalOpen(false);
      showToast(`Seluruh data laporan 7 kebiasaan ${activeSemester} (${activeYear}) bulan ${selectedMonth} berhasil dikosongkan! (${ids.length} data dihapus)`, 'success');
    } catch (err: any) {
      if (isQuotaExhaustedError(err)) markFirestoreQuotaPaused(err);
      console.error('Clear all error:', err);
      showToast(`Gagal mengosongkan data: ${err.message}`, 'error');
    } finally {
      setIsClearing(false);
    }
  };

  // Handler Seed Data Sampel (menggunakan writeBatch 1 kali commit, sertakan field bulan YYYY-MM)
  const handleSeedSampleData = async () => {
    if (isReadOnly) {
      showToast('Aksi ditolak: Akun dalam Mode Lihat Saja (Read-Only).', 'error');
      return;
    }
    guardReadOnlyFirestore('Tambah Sampel Laporan Kebiasaan');
    if (isFirestoreQuotaPaused()) {
      showToast('Kuota tulis harian Firestore sedang habis. Pengisian sampel dijeda sementara.', 'error');
      return;
    }
    setLoading(true);
    const sampleNames = [
      { nama: 'Ahmad Faiz Pratama', kelas: 'Kelas 6A', skor: 7 },
      { nama: 'Siti Rahma Azzahra', kelas: 'Kelas 6A', skor: 7 },
      { nama: 'Budi Santoso', kelas: 'Kelas 6B', skor: 6 },
      { nama: 'Dewi Lestari', kelas: 'Kelas 5A', skor: 7 },
      { nama: 'Rian Hidayat', kelas: 'Kelas 5B', skor: 5 },
      { nama: 'Nadia Putri Maharani', kelas: 'Kelas 1A', skor: 7 },
    ];

    try {
      const targetBulan = selectedMonth || todayStr.slice(0, 7);
      const targetTanggal = todayStr.startsWith(targetBulan) ? todayStr : `${targetBulan}-01`;
      const batch = writeBatch(db);
      sampleNames.forEach((s, idx) => {
        const studentId = `std_sample_${targetTanggal.replace(/-/g, '')}_${idx + 1}`;
        const docId = `${studentId}_${targetTanggal}`.replace(/[^a-zA-Z0-9_-]/g, '_');
        batch.set(
          doc(db, 'laporan_kebiasaan', docId),
          {
            namaSiswa: s.nama,
            studentId,
            kelas: s.kelas,
            tanggal: targetTanggal,
            bulan: targetBulan,
            waktuKirim: '06:45 WIB',
            kebiasaan: {
              bangunPagi: true,
              ibadah: true,
              mandiGosokGigi: true,
              sarapanSehat: true,
              berpamitan: true,
              membacaBuku: s.skor >= 6,
              membantuOrangTua: s.skor === 7,
            },
            indikatorTerpilih: {
              bangunPagi: ['Bangun mandiri tanpa dibangunkan', 'Merapikan tempat tidur'],
              ibadah: ['Melaksanakan ibadah wajib tepat waktu', 'Membaca doa sebelum dan sesudah beraktivitas'],
              mandiGosokGigi: ['Mengikuti Senam Anak Indonesia Hebat', 'Melakukan peregangan ringan di pagi hari'],
              sarapanSehat: ['Sarapan pagi sebelum berangkat sekolah', 'Minum air putih yang cukup'],
              berpamitan: ['Mengulang pelajaran dan mengerjakan PR', 'Membaca buku bacaan non-pelajaran'],
              membacaBuku: s.skor >= 6 ? ['Membantu pekerjaan rumah tangga orang tua', 'Berbagi dan bertutur kata santun'] : [],
              membantuOrangTua: s.skor === 7 ? ['Tidur malam maksimal pukul 21.00 WIB', 'Membersihkan diri sebelum tidur'] : [],
            },
            catatan: {
              bangunPagi: 'Bangun pukul 05.00 WIB, merapikan tempat tidur & perlengkapan sekolah',
              ibadah: 'Melaksanakan ibadah wajib tepat waktu & membaca doa harian',
              mandiGosokGigi: 'Melakukan peregangan pagi dan Senam Anak Indonesia Hebat',
              sarapanSehat: 'Sarapan bergizi seimbang & minum air putih 6-8 gelas',
              berpamitan: 'Mengulang pelajaran dan membaca buku cerita 15 menit',
              membacaBuku: s.skor >= 6 ? 'Membantu pekerjaan rumah tangga dan menjaga kebersihan kelas' : '',
              membantuOrangTua: s.skor === 7 ? 'Tidur sebelum pukul 21.00 WIB & menerapkan prinsip 3S' : '',
            },
            skor: s.skor,
            catatanSiswa: 'Hari ini saya sangat bersemangat menjalankan 7 Kebiasaan Anak Indonesia Hebat!',
            createdAt: new Date().toISOString(),
          },
          { merge: true }
        );
      });
      await batch.commit();
      recordFirestoreWrites(sampleNames.length);
      const seededItems: KebiasaanReportItem[] = sampleNames.map((s, idx) => {
        const studentId = `std_sample_${targetTanggal.replace(/-/g, '')}_${idx + 1}`;
        const docId = `${studentId}_${targetTanggal}`.replace(/[^a-zA-Z0-9_-]/g, '_');
        return mapDocToHabitItem(docId, {
          namaSiswa: s.nama,
          studentId,
          kelas: s.kelas,
          tanggal: targetTanggal,
          bulan: targetBulan,
          waktuKirim: '06:45 WIB',
          kebiasaan: {
            bangunPagi: true,
            ibadah: true,
            mandiGosokGigi: true,
            sarapanSehat: true,
            berpamitan: true,
            membacaBuku: s.skor >= 6,
            membantuOrangTua: s.skor === 7,
          },
          skor: s.skor,
          catatanSiswa: 'Hari ini saya sangat bersemangat menjalankan 7 Kebiasaan Anak Indonesia Hebat!',
          createdAt: new Date().toISOString(),
        });
      });
      setReports((prev) => {
        const byId = new Map<string, KebiasaanReportItem>();
        prev.forEach((item) => { if (item.id) byId.set(item.id, item); });
        seededItems.forEach((item) => { if (item.id) byId.set(item.id, item); });
        return sortHabitItems(Array.from(byId.values()));
      });
      markUpdated();
      showToast(`6 Data sampel Laporan 7 Kebiasaan (${targetBulan}) berhasil ditambahkan dalam 1 batch ke Firestore!`, 'success');
    } catch (err: any) {
      if (isQuotaExhaustedError(err)) markFirestoreQuotaPaused(err);
      console.error('Seed error:', err);
      showToast(`Gagal menambahkan data sampel: ${err.message}`, 'error');
    } finally {
      setLoading(false);
    }
  };

  // Export to Excel
  const handleExportXLSX = () => {
    if (filteredReports.length === 0) {
      showToast('Tidak ada data laporan untuk diekspor', 'error');
      return;
    }

    const dataForExcel = filteredReports.map((r, idx) => {
      const indikatorSummary = TUJUH_KEBIASAAN_LIST.map((h) => {
        const list = r.indikatorTerpilih?.[h.id as keyof NonNullable<KebiasaanReportItem['indikatorTerpilih']>];
        if (list && list.length > 0) {
          return `${h.shortLabel}: ${list.join(', ')}`;
        }
        return null;
      })
        .filter(Boolean)
        .join(' | ');

      return {
        No: idx + 1,
        Tanggal: r.tanggal,
        'Waktu Kirim': r.waktuKirim || '-',
        'Nama Siswa': r.namaSiswa,
        Kelas: r.kelas,
        '1. Bangun Pagi': r.kebiasaan?.bangunPagi ? 'Sudah' : 'Belum',
        '2. Beribadah': r.kebiasaan?.ibadah ? 'Sudah' : 'Belum',
        '3. Berolahraga': r.kebiasaan?.mandiGosokGigi ? 'Sudah' : 'Belum',
        '4. Makan Sehat & Bergizi': r.kebiasaan?.sarapanSehat ? 'Sudah' : 'Belum',
        '5. Gemar Belajar': r.kebiasaan?.berpamitan ? 'Sudah' : 'Belum',
        '6. Bermasyarakat': r.kebiasaan?.membacaBuku ? 'Sudah' : 'Belum',
        '7. Tidur Cepat': r.kebiasaan?.membantuOrangTua ? 'Sudah' : 'Belum',
        'Total Skor': `${r.skor} / 7`,
        'Indikator Kegiatan Dipilih': indikatorSummary || '-',
        'Catatan Siswa': r.catatanSiswa || '-',
      };
    });

    const ws = XLSX.utils.json_to_sheet(dataForExcel);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Laporan 7 Kebiasaan');
    XLSX.writeFile(wb, `Laporan_7_Kebiasaan_${selectedClassFilter.replace(/\s+/g, '_')}_${todayStr}.xlsx`);
    showToast('Berkas Excel Laporan 7 Kebiasaan berhasil diunduh!', 'success');
  };

  // =========================================================================
  // LOGIKA PENGHITUNGAN REKAPITULASI LAPORAN BULANAN
  // =========================================================================
  const monthlyReports = useMemo(() => {
    const prefix = `${printYear}-${printMonth}`;
    return termReports.filter((r) => {
      if (!r.tanggal?.startsWith(prefix)) return false;
      if (printClass !== 'Semua Kelas' && r.kelas !== printClass) return false;
      return true;
    });
  }, [termReports, printYear, printMonth, printClass]);

  const monthlyStudentSummaries = useMemo(() => {
    const map: Record<string, {
      studentId: string;
      namaSiswa: string;
      kelas: string;
      nisn?: string;
      totalHari: number;
      totalSkor: number;
      avgSkor: number;
      persentase: number;
      predikat: string;
      kebiasaanCount: {
        bangunPagi: number;
        ibadah: number;
        mandiGosokGigi: number;
        sarapanSehat: number;
        berpamitan: number;
        membacaBuku: number;
        membantuOrangTua: number;
      };
    }> = {};

    const classStudents = printClass === 'Semua Kelas'
      ? students
      : students.filter((s) => s.kelas === printClass);

    classStudents.forEach((s) => {
      map[s.nama.toLowerCase()] = {
        studentId: s.id,
        namaSiswa: s.nama,
        kelas: s.kelas || printClass,
        nisn: s.nisn,
        totalHari: 0,
        totalSkor: 0,
        avgSkor: 0,
        persentase: 0,
        predikat: 'Perlu Pendampingan (D)',
        kebiasaanCount: {
          bangunPagi: 0,
          ibadah: 0,
          mandiGosokGigi: 0,
          sarapanSehat: 0,
          berpamitan: 0,
          membacaBuku: 0,
          membantuOrangTua: 0,
        },
      };
    });

    monthlyReports.forEach((r) => {
      const key = r.namaSiswa.toLowerCase();
      if (!map[key]) {
        const matched = students.find((s) => s.nama.toLowerCase() === key || s.id === r.studentId);
        map[key] = {
          studentId: r.studentId || `std_${Date.now()}`,
          namaSiswa: r.namaSiswa,
          kelas: r.kelas,
          nisn: matched?.nisn,
          totalHari: 0,
          totalSkor: 0,
          avgSkor: 0,
          persentase: 0,
          predikat: 'Perlu Pendampingan (D)',
          kebiasaanCount: {
            bangunPagi: 0,
            ibadah: 0,
            mandiGosokGigi: 0,
            sarapanSehat: 0,
            berpamitan: 0,
            membacaBuku: 0,
            membantuOrangTua: 0,
          },
        };
      }

      const item = map[key];
      item.totalHari += 1;
      item.totalSkor += (r.skor || 0);

      if (r.kebiasaan?.bangunPagi) item.kebiasaanCount.bangunPagi += 1;
      if (r.kebiasaan?.ibadah) item.kebiasaanCount.ibadah += 1;
      if (r.kebiasaan?.mandiGosokGigi) item.kebiasaanCount.mandiGosokGigi += 1;
      if (r.kebiasaan?.sarapanSehat) item.kebiasaanCount.sarapanSehat += 1;
      if (r.kebiasaan?.berpamitan) item.kebiasaanCount.berpamitan += 1;
      if (r.kebiasaan?.membacaBuku) item.kebiasaanCount.membacaBuku += 1;
      if (r.kebiasaan?.membantuOrangTua) item.kebiasaanCount.membantuOrangTua += 1;
    });

    const list = Object.values(map).map((item) => {
      const avg = item.totalHari > 0 ? item.totalSkor / item.totalHari : 0;
      const pct = item.totalHari > 0 ? Math.round((avg / 7) * 100) : 0;
      let predikat = 'Perlu Pendampingan (D)';
      if (pct >= 90) predikat = 'Sangat Membudaya (A)';
      else if (pct >= 75) predikat = 'Membudaya (B)';
      else if (pct >= 60) predikat = 'Mulai Berkembang (C)';

      return {
        ...item,
        avgSkor: Math.round(avg * 10) / 10,
        persentase: pct,
        predikat,
      };
    });

    list.sort((a, b) => {
      if (b.persentase !== a.persentase) return b.persentase - a.persentase;
      return a.namaSiswa.localeCompare(b.namaSiswa);
    });

    return list;
  }, [monthlyReports, students, printClass]);

  const monthlySelectedMonthName = MONTH_NAMES.find((m) => m.value === printMonth)?.label || 'Bulan';
  const monthlyAvgScore = useMemo(() => {
    if (monthlyReports.length === 0) return 0;
    const total = monthlyReports.reduce((acc, c) => acc + (c.skor || 0), 0);
    return Math.round((total / monthlyReports.length) * 10) / 10;
  }, [monthlyReports]);
  const monthlyAvgPct = Math.round((monthlyAvgScore / 7) * 100);

  const countPredikatA = useMemo(() => {
    return monthlyStudentSummaries.filter((s) => s.persentase >= 90).length;
  }, [monthlyStudentSummaries]);

  const waliTeacher = useMemo(() => {
    if (!teachers || teachers.length === 0) return null;
    if (printClass !== 'Semua Kelas') {
      return resolveWaliKelas(teachers, printClass) || null;
    }
    return teachers.find((t) => t.penugasan?.includes('Kelas')) || null;
  }, [teachers, printClass]);

  const kepsekInfo = useMemo(
    () => resolveKepalaSekolah(teachers, profile),
    [teachers, profile]
  );

  const lastDayOfMonth = useMemo(() => {
    return new Date(parseInt(printYear), parseInt(printMonth), 0).getDate();
  }, [printYear, printMonth]);

  // Handler Unduh Excel Bulanan
  const handleExportMonthlyXLSX = () => {
    if (monthlyStudentSummaries.length === 0) {
      showToast('Tidak ada data laporan bulanan untuk diekspor', 'error');
      return;
    }

    const dataForExcel = monthlyStudentSummaries.map((s, idx) => ({
      'No': idx + 1,
      'NISN': s.nisn || '-',
      'Nama Peserta Didik': s.namaSiswa,
      'Kelas': s.kelas,
      'Hari Lapor (Frekuensi)': s.totalHari,
      'Rata-rata Skor (dari 7)': s.avgSkor,
      'Kepatuhan (%)': `${s.persentase}%`,
      'Predikat Karakter': s.predikat,
      '1. Bangun Pagi': s.kebiasaanCount.bangunPagi,
      '2. Beribadah': s.kebiasaanCount.ibadah,
      '3. Berolahraga': s.kebiasaanCount.mandiGosokGigi,
      '4. Makan Sehat & Bergizi': s.kebiasaanCount.sarapanSehat,
      '5. Gemar Belajar': s.kebiasaanCount.berpamitan,
      '6. Bermasyarakat': s.kebiasaanCount.membacaBuku,
      '7. Tidur Cepat': s.kebiasaanCount.membantuOrangTua,
    }));

    const ws = XLSX.utils.json_to_sheet(dataForExcel);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, `Rekap_${monthlySelectedMonthName}`);
    XLSX.writeFile(wb, `Rekap_Bulanan_7_Kebiasaan_${monthlySelectedMonthName}_${printYear}_${printClass.replace(/\s+/g, '_')}.xlsx`);
    showToast(`Berkas Excel Rekap Bulanan ${monthlySelectedMonthName} ${printYear} berhasil diunduh!`, 'success');
  };

  return (
    <section className="space-y-6">
      {/* Top Header Card */}
      <div className="bg-white p-5 sm:p-6 rounded-3xl shadow-sm border border-slate-200 space-y-5">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4 border-b border-slate-100 pb-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-black uppercase tracking-wide bg-amber-100 text-amber-900 px-3 py-1 rounded-full border border-amber-300">
                Menu Administrator • {activeSemester} • {activeYear}
              </span>
              <RefreshStatusBar
                onRefresh={handleManualRefresh}
                isRefreshing={isRefreshing}
                lastUpdated={lastUpdatedTime}
                badgeLabel={realtimeStatus === 'offline' ? 'Mode Offline' : 'Auto-Refresh 15 Menit'}
                badgeTone={realtimeStatus === 'offline' ? 'amber' : 'emerald'}
                compact
                className="no-print"
              />
            </div>
            <h2 className="text-xl sm:text-2xl font-display font-black text-slate-900 mt-2.5 flex items-center gap-2.5 text-balance">
              <Sparkles className="w-6 h-6 text-[#D97706] shrink-0" />
              <span>Dashboard Monitoring Laporan 7 Kebiasaan Siswa</span>
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              Pemantauan harian pembiasaan 7 Kebiasaan Anak Indonesia Hebat periode{' '}
              <strong className="text-slate-700">{selectedMonthLabel}</strong>
              {selectedClassFilter !== 'Semua Kelas' ? ` · ${selectedClassFilter}` : ' · Semua Kelas'}.
            </p>
          </div>

          {/* Action Buttons — satu baris bersih */}
          <div className="no-print flex flex-wrap items-center gap-2 shrink-0">
            {!isReadOnly && termReports.length === 0 && isTodayInActiveSemester && (
              <button
                type="button"
                onClick={handleSeedSampleData}
                className="bg-[#2563EB] hover:bg-blue-700 text-white font-display font-bold px-3.5 py-2 rounded-xl text-xs flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap"
                title="Isi data sampel awal laporan 7 kebiasaan ke Firestore"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Data Sampel</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleExportXLSX}
              className="bg-teal-50 hover:bg-teal-100 text-teal-800 font-display font-bold px-3.5 py-2 rounded-xl text-xs border border-teal-200 flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5 text-[#0D9488]" />
              <span>Ekspor Excel (.xlsx)</span>
            </button>

            <button
              type="button"
              onClick={() => setIsMonthlyPrintModalOpen(true)}
              className="bg-[#D97706] hover:bg-amber-700 text-white font-display font-bold px-3.5 py-2 rounded-xl text-xs flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap"
              title="Buka dialog dan cetak rekapitulasi laporan per bulan 7 kebiasaan siswa"
            >
              <Calendar className="w-3.5 h-3.5" />
              <span>Cetak Per Bulan</span>
            </button>

            <button
              type="button"
              onClick={() => window.print()}
              className="bg-slate-900 hover:bg-slate-800 text-white font-display font-bold px-3.5 py-2 rounded-xl text-xs flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Cetak Rekap Live</span>
            </button>

            {/* Pemisah visual & tombol outline merah lembut terpisah untuk Kosongkan Data */}
            {!isReadOnly && (
              <>
                <span className="hidden sm:inline-block w-px h-6 bg-slate-200 mx-0.5" aria-hidden="true" />
                <button
                  type="button"
                  disabled={termReports.length === 0 || isClearing}
                  onClick={() => setIsClearAllModalOpen(true)}
                  className="bg-white hover:bg-rose-50 text-rose-600 font-display font-bold px-3.5 py-2 rounded-xl text-xs border border-rose-300 flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed"
                  title="Kosongkan data laporan 7 kebiasaan pada bulan/semester aktif di Firestore"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Kosongkan Data</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Kontrol Utama Atas: Dropdown Pilih Bulan & Filter Kelas/Rombel */}
        <div className="no-print flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-2xl bg-slate-50 border border-slate-200">
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-xs font-bold text-slate-700">
              <Calendar className="w-4 h-4 text-[#2563EB] shrink-0" />
              <span className="whitespace-nowrap">Pilih Bulan</span>
              <select
                value={selectedMonth}
                onChange={(e) => {
                  const nextMonth = e.target.value;
                  setSelectedMonth(nextMonth);
                  setPrintYear(nextMonth.slice(0, 4));
                  setPrintMonth(nextMonth.slice(5, 7));
                  if (selectedDateFilter && !selectedDateFilter.startsWith(nextMonth)) {
                    setSelectedDateFilter('');
                  }
                }}
                className="px-3 py-2 rounded-xl border border-slate-300 bg-white font-bold text-xs text-slate-900 outline-none cursor-pointer focus:border-[#2563EB] transition"
              >
                <optgroup label={`Semester 1 (${activeYear.split('/')[0] || '2026'})`}>
                  {monthOptions.s1Months.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </optgroup>
                <optgroup label={`Semester 2 (${activeYear.split('/')[1] || '2027'})`}>
                  {monthOptions.s2Months.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </optgroup>
              </select>
            </label>

            <label className="flex items-center gap-2 text-xs font-bold text-slate-700">
              <Filter className="w-4 h-4 text-[#0D9488] shrink-0" />
              <span className="whitespace-nowrap">Kelas / Rombel</span>
              <select
                value={isWali ? (activeUser?.studentData?.kelas || selectedClassFilter) : selectedClassFilter}
                disabled={isWali}
                onChange={(e) => {
                  if (!isWali) setSelectedClassFilter(e.target.value);
                }}
                className="px-3 py-2 rounded-xl border border-slate-300 bg-white font-bold text-xs text-slate-900 outline-none cursor-pointer focus:border-[#0D9488] transition disabled:bg-slate-100 disabled:cursor-not-allowed"
              >
                <option value="Semua Kelas">Semua Kelas (1A - 6B)</option>
                {CLASSES_LIST.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="flex items-center gap-2 text-[11px] font-semibold text-slate-500">
            <span className="tabular-nums">
              Menampilkan <strong className="text-slate-800">{monthScopedReports.length}</strong> laporan untuk{' '}
              <strong className="text-slate-800">{selectedMonthLabel}</strong>
            </span>
          </div>
        </div>

        {/* Banner Info Pratinjau bila Firestore bulan ini masih kosong */}
        {!loading && termReports.length === 0 && (
          <div className="no-print p-3.5 rounded-2xl bg-amber-50 border border-amber-200 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 text-amber-900">
              <Sparkles className="w-4 h-4 text-[#D97706] shrink-0" />
              <span>
                {isMockFallbackActive
                  ? 'Mode Pratinjau Data Sampel aktif (belum ada laporan Firestore pada bulan ini; grafik menampilkan sampel lokal tanpa menulis ke database).'
                  : `Belum ada laporan 7 kebiasaan di Firestore pada ${selectedMonthLabel}. KPI menampilkan 0 dan grafik menampilkan empty state.`}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setUseMockPreviewFallback((prev) => !prev)}
              className="px-3 py-1.5 rounded-xl bg-white hover:bg-amber-100 border border-amber-300 text-amber-900 font-bold text-[11px] cursor-pointer transition whitespace-nowrap"
            >
              {isMockFallbackActive ? 'Sembunyikan Pratinjau Sampel' : 'Aktifkan Pratinjau Sampel'}
            </button>
          </div>
        )}

        {/* 4 KPI Cards Modern (Berbasis Bulan Terpilih) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {/* KPI 1 */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 sm:p-5 print-avoid-break">
            <div className="flex items-start justify-between gap-2">
              <span className="text-xs font-semibold text-slate-500">
                Total Laporan ({selectedMonthLabel})
              </span>
              <span className="w-9 h-9 rounded-xl bg-blue-50 text-[#2563EB] flex items-center justify-center shrink-0">
                <FileText className="w-4 h-4" />
              </span>
            </div>
            <div className="flex items-baseline gap-2 mt-3">
              <span className="text-3xl font-display font-black text-slate-900 tabular-nums leading-none">
                {monthScopedReports.length}
              </span>
              <span className="text-xs font-medium text-slate-500">laporan</span>
            </div>
          </div>

          {/* KPI 2 */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 sm:p-5 print-avoid-break">
            <div className="flex items-start justify-between gap-2">
              <span className="text-xs font-semibold text-slate-500">
                Laporan Hari Ini
              </span>
              <span className="w-9 h-9 rounded-xl bg-teal-50 text-[#0D9488] flex items-center justify-center shrink-0">
                <Clock className="w-4 h-4" />
              </span>
            </div>
            <div className="flex items-baseline gap-2 mt-3">
              <span className="text-3xl font-display font-black text-slate-900 tabular-nums leading-none">
                {todayReportsCount}
              </span>
              <span className="text-xs font-medium text-slate-500">
                siswa · {todayStr}
              </span>
            </div>
          </div>

          {/* KPI 3 */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 sm:p-5 print-avoid-break">
            <div className="flex items-start justify-between gap-2">
              <span className="text-xs font-semibold text-slate-500">
                Rata-rata Kepatuhan ({selectedMonthLabel})
              </span>
              <span className="w-9 h-9 rounded-xl bg-amber-50 text-[#D97706] flex items-center justify-center shrink-0">
                <BarChart3 className="w-4 h-4" />
              </span>
            </div>
            <div className="flex items-baseline gap-2 mt-3">
              <span className="text-3xl font-display font-black text-slate-900 tabular-nums leading-none">
                {avgScore}
              </span>
              <span className="text-xs font-medium text-slate-500">/ 7 kebiasaan</span>
            </div>
          </div>

          {/* KPI 4 */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 sm:p-5 print-avoid-break">
            <div className="flex items-start justify-between gap-2">
              <span className="text-xs font-semibold text-slate-500">
                Skor Sempurna (7/7) Bulan Ini
              </span>
              <span className="w-9 h-9 rounded-xl bg-violet-50 text-[#7C3AED] flex items-center justify-center shrink-0">
                <Award className="w-4 h-4" />
              </span>
            </div>
            <div className="flex items-baseline gap-2 mt-3">
              <span className="text-3xl font-display font-black text-slate-900 tabular-nums leading-none">
                {perfectScoreCount}
              </span>
              <span className="text-xs font-medium text-slate-500">siswa teladan</span>
            </div>
          </div>
        </div>

        {/* Legend of the 7 Habits */}
        <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 text-xs space-y-2">
          <div className="flex items-center justify-between text-[11px] font-bold text-slate-700">
            <span className="flex items-center gap-1.5 font-display font-black text-slate-800">
              <Layers className="w-3.5 h-3.5 text-amber-500" /> Daftar 7 Kebiasaan Anak Indonesia Hebat:
            </span>
            {lastUpdatedTime && (
              <span className="text-[10px] text-slate-500">
                Diperbarui {lastUpdatedTime} (Auto-Refresh 15 Menit)
              </span>
            )}
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2 text-[11px]">
            {TUJUH_KEBIASAAN_LIST.map((h) => (
              <div key={h.id} className="p-2 rounded-xl bg-white border border-slate-200 flex items-center gap-1.5 shadow-2xs">
                <span className="text-base shrink-0">{h.icon}</span>
                <span className="font-bold text-slate-700 leading-tight text-[10px] truncate" title={h.label}>
                  {h.nomor}. {h.shortLabel}
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* Tab Menu Terpisah Seksi Laporan 7 Kebiasaan */}
        <div className="no-print flex flex-wrap items-center justify-between gap-3 p-1.5 rounded-2xl bg-slate-100 border border-slate-200">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setActiveSubTab('rekap_masuk')}
              className={`px-4 py-2.5 rounded-xl text-xs sm:text-sm font-display font-black flex items-center gap-2 transition cursor-pointer ${
                activeSubTab === 'rekap_masuk'
                  ? 'bg-slate-900 text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-white/70'
              }`}
            >
              <Users className="w-4 h-4 text-amber-400" />
              <span>Tabel Rekapitulasi Laporan Masuk</span>
              <span className="px-2 py-0.5 rounded-full bg-white/15 text-[10px] font-mono">
                {filteredReports.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveSubTab('kebiasaan_terbaik')}
              className={`px-4 py-2.5 rounded-xl text-xs sm:text-sm font-display font-black flex items-center gap-2 transition cursor-pointer ${
                activeSubTab === 'kebiasaan_terbaik'
                  ? 'bg-slate-900 text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-white/70'
              }`}
            >
              <Crown className="w-4 h-4 text-indigo-400" />
              <span>Pemeringkatan &amp; 7 Kebiasaan Terbaik</span>
              <span className="px-2 py-0.5 rounded-full bg-white/15 text-[10px] font-mono">
                {habitsRanked.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveSubTab('indikator')}
              className={`px-4 py-2.5 rounded-xl text-xs sm:text-sm font-display font-black flex items-center gap-2 transition cursor-pointer ${
                activeSubTab === 'indikator'
                  ? 'bg-slate-900 text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-white/70'
              }`}
            >
              <BarChart3 className="w-4 h-4 text-emerald-400" />
              <span>Analisis Indikator &amp; Grafik</span>
            </button>
          </div>

          {/* Filter Periode Bulan Khusus Peringkat 7 Kebiasaan Terbaik (opsional) */}
          {activeSubTab === 'kebiasaan_terbaik' && !selectedDateFilter && (
            <div className="flex items-center gap-2 px-2">
              <span className="text-[11px] font-bold text-slate-600">Periode Peringkat:</span>
              <input
                type="month"
                value={rankingMonthFilter}
                onChange={(e) => setRankingMonthFilter(e.target.value)}
                className="px-2.5 py-1.5 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-800 outline-none"
                title="Kosongkan untuk menghitung seluruh semester aktif"
              />
              {rankingMonthFilter && (
                <button
                  type="button"
                  onClick={() => setRankingMonthFilter('')}
                  className="text-[11px] font-bold text-rose-600 hover:underline cursor-pointer"
                >
                  Semua ({activeSemester})
                </button>
              )}
            </div>
          )}
        </div>

        {/* Filter Bar (Aktif di kedua Tab; dikunci ke data anak untuk wali_murid) */}
        <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 grid grid-cols-1 sm:grid-cols-12 gap-3 items-center text-xs">
          {/* Search by Name */}
          <div className="sm:col-span-5 relative">
            <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={isWali ? (activeUser?.studentData?.nama || searchQuery) : searchQuery}
              disabled={isWali}
              onChange={(e) => {
                if (!isWali) setSearchQuery(e.target.value);
              }}
              placeholder="Cari nama siswa atau kelas..."
              className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 bg-white font-medium text-xs text-slate-800 outline-none focus:border-amber-500 shadow-2xs disabled:bg-slate-100 disabled:text-slate-600"
            />
          </div>

          {/* Filter Class */}
          <div className="sm:col-span-3 flex items-center gap-2">
            <Filter className="w-3.5 h-3.5 text-slate-500 shrink-0" />
            <select
              value={isWali ? (activeUser?.studentData?.kelas || selectedClassFilter) : selectedClassFilter}
              disabled={isWali}
              onChange={(e) => {
                if (!isWali) setSelectedClassFilter(e.target.value);
              }}
              className="w-full p-2 rounded-xl border border-slate-300 bg-white font-extrabold text-xs text-slate-800 outline-none cursor-pointer focus:border-amber-500 shadow-2xs disabled:bg-slate-100 disabled:cursor-not-allowed"
            >
              <option value="Semua Kelas">Semua Kelas (1A - 6B)</option>
              {CLASSES_LIST.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          {/* Filter Month (Wajib scope real-time Firestore hemat read) */}
          <div className="sm:col-span-2 flex items-center gap-1.5">
            <input
              type="month"
              value={selectedMonth}
              onChange={(e) => {
                const nextMonth = e.target.value;
                if (nextMonth) {
                  setSelectedMonth(nextMonth);
                  if (selectedDateFilter && !selectedDateFilter.startsWith(nextMonth)) {
                    setSelectedDateFilter('');
                  }
                }
              }}
              title="Filter Bulan Aktif (Query Real-Time Firestore Hemat Kuota)"
              className="w-full p-2 rounded-xl border border-emerald-300 bg-emerald-50/50 font-extrabold text-xs text-emerald-950 outline-none cursor-pointer focus:border-emerald-500 shadow-2xs"
            />
          </div>

          {/* Filter Date */}
          <div className="sm:col-span-2 flex items-center gap-1.5">
            <Calendar className="w-3.5 h-3.5 text-slate-500 shrink-0" />
            <input
              type="date"
              value={selectedDateFilter}
              onChange={(e) => {
                const nextDate = e.target.value;
                setSelectedDateFilter(nextDate);
                if (nextDate && nextDate.slice(0, 7) !== selectedMonth) {
                  setSelectedMonth(nextDate.slice(0, 7));
                }
              }}
              className="w-full p-2 rounded-xl border border-slate-300 bg-white font-extrabold text-xs text-slate-800 outline-none cursor-pointer focus:border-amber-500 shadow-2xs"
            />
            {selectedDateFilter && (
              <button
                type="button"
                onClick={() => setSelectedDateFilter('')}
                className="text-[10px] text-rose-600 hover:underline font-bold shrink-0 cursor-pointer"
              >
                Reset
              </button>
            )}
          </div>
        </div>

        {/* KONTEN TAB 1: TABEL REKAPITULASI LAPORAN MASUK */}
        {activeSubTab === 'rekap_masuk' && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-display font-black text-sm text-slate-800 flex items-center gap-2">
                <Users className="w-4 h-4 text-amber-500" />
                Tabel Rekapitulasi Laporan Masuk
              </span>
              <span className="text-xs font-bold text-slate-500 bg-slate-100 px-3 py-1 rounded-xl border border-slate-200">
                Menampilkan {filteredReports.length} dari {termReports.length} Laporan ({activeSemester})
              </span>
            </div>

            <div className="overflow-x-auto border-2 border-slate-200 rounded-3xl shadow-xs">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-100 text-slate-800 uppercase font-black border-b border-slate-200">
                    <th className="p-3 w-10 text-center">No</th>
                    <th className="p-3 min-w-[110px]">Tanggal &amp; Waktu</th>
                    <th className="p-3 min-w-[180px]">Nama Peserta Didik</th>
                    <th className="p-3 text-center">Kelas</th>
                    <th className="p-3 text-center min-w-[200px]">Status 7 Kebiasaan</th>
                    <th className="p-3 text-center">Skor</th>
                    <th className="p-3 text-center min-w-[150px]">Status Kebiasaan</th>
                    <th className="p-3 text-center w-24 no-print">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loading ? (
                    <tr>
                      <td colSpan={8} className="p-8 text-center text-slate-500 font-medium">
                        <div className="flex items-center justify-center gap-2">
                          <RefreshCw className="w-5 h-5 animate-spin text-amber-500" />
                          <span>Menghubungkan ke collection Firestore `laporan_kebiasaan`...</span>
                        </div>
                      </td>
                    </tr>
                  ) : filteredReports.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="p-8 text-center text-slate-500 font-medium space-y-2">
                        <p>Belum ada data laporan kebiasaan pada {activeSemester} ({activeYear}).</p>
                        {!isReadOnly && isTodayInActiveSemester && (
                          <button
                            type="button"
                            onClick={handleSeedSampleData}
                            className="text-xs text-indigo-600 hover:underline font-bold cursor-pointer"
                          >
                            + Tambahkan Data Sampel Awal
                          </button>
                        )}
                      </td>
                    </tr>
                  ) : (
                    filteredReports.map((item, idx) => {
                      const matchedStudent = students.find(
                        (s) => s.nama.toLowerCase() === item.namaSiswa.toLowerCase() || s.id === item.studentId
                      );
                      const habitRank =
                        (matchedStudent?.id && habitsStatusMap.get(matchedStudent.id)) ||
                        habitsStatusMap.get(`${item.namaSiswa.toLowerCase()}__${item.kelas}`);

                      return (
                        <tr key={item.id || idx} className="hover:bg-slate-50 transition">
                          <td className="p-3 text-center font-bold text-slate-500">{idx + 1}</td>
                          <td className="p-3">
                            <span className="font-mono font-bold text-slate-800 block text-xs">
                              {item.tanggal}
                            </span>
                            <span className="text-[10px] text-slate-500 flex items-center gap-1 mt-0.5">
                              <Clock className="w-3 h-3 text-slate-400" /> {item.waktuKirim || '06:30 WIB'}
                            </span>
                          </td>
                          <td className="p-3">
                            <div className="flex items-center gap-2.5">
                              <img
                                src={matchedStudent?.fotoUrl || 'https://images.unsplash.com/photo-1544005313-94ddf0286df2?w=150'}
                                alt={item.namaSiswa}
                                className="w-8 h-8 rounded-xl object-cover border border-slate-300 shrink-0 bg-white"
                              />
                              <div>
                                <span className="font-display font-black text-slate-900 block text-xs">
                                  {item.namaSiswa}
                                </span>
                                {matchedStudent?.nisn && (
                                  <span className="text-[10px] font-mono text-slate-500">
                                    NISN: {matchedStudent.nisn}
                                  </span>
                                )}
                              </div>
                            </div>
                          </td>
                          <td className="p-3 text-center">
                            <span className="px-2.5 py-1 rounded-xl bg-slate-100 text-slate-800 font-black text-[11px] border border-slate-200">
                              {item.kelas}
                            </span>
                          </td>
                          <td className="p-3 text-center">
                            {/* 7 Habit Badges Indicators */}
                            <div className="flex items-center justify-center gap-1.5 flex-wrap">
                              {TUJUH_KEBIASAAN_LIST.map((h) => {
                                const done = Boolean(item.kebiasaan?.[h.id as keyof typeof item.kebiasaan]);
                                return (
                                  <span
                                    key={h.id}
                                    title={`${h.label}: ${done ? 'Sudah Dilaksanakan' : 'Belum Dilaksanakan'}`}
                                    className={`w-6 h-6 rounded-lg text-xs flex items-center justify-center border transition ${
                                      done
                                        ? 'bg-emerald-100 text-emerald-800 border-emerald-300 font-bold shadow-2xs'
                                        : 'bg-slate-100 text-slate-400 border-slate-200 opacity-40 grayscale'
                                    }`}
                                  >
                                    {h.icon}
                                  </span>
                                );
                              })}
                            </div>
                          </td>
                          <td className="p-3 text-center">
                            <span
                              className={`px-3 py-1 rounded-full text-xs font-black inline-flex items-center gap-1 ${
                                item.skor === 7
                                  ? 'bg-amber-100 text-amber-900 border border-amber-300 shadow-2xs'
                                  : item.skor >= 5
                                  ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                                  : 'bg-slate-100 text-slate-700 border border-slate-300'
                              }`}
                            >
                              {item.skor === 7 && <Sparkles className="w-3 h-3 text-amber-500 fill-current" />}
                              <span>{item.skor} / 7</span>
                            </span>
                          </td>
                          <td className="p-3 text-center">
                            {habitRank ? (
                              <div className="flex flex-col items-center justify-center gap-1">
                                <HabitCategoryBadge
                                  category={habitRank.habitCategory}
                                  label={habitRank.habitCategoryLabel}
                                />
                                {habitRank.isBestSevenHabits && (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-indigo-100 text-indigo-800 border border-indigo-200 text-[9px] font-black">
                                    <Crown className="w-2.5 h-2.5 shrink-0" />
                                    <span>Terbaik ({habitRank.averageScore}%)</span>
                                  </span>
                                )}
                              </div>
                            ) : (
                              <span className="text-[10px] text-slate-400 font-semibold">—</span>
                            )}
                          </td>
                          <td className="p-3 text-center no-print">
                            <div className="flex items-center justify-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setActiveModalReport(item)}
                                className="p-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 transition cursor-pointer"
                                title="Lihat Rincian Catatan 7 Kebiasaan Siswa"
                              >
                                <Eye className="w-4 h-4" />
                              </button>
                              {!isReadOnly && !String(item.id || '').startsWith('mock_preview_') && (
                                <button
                                  type="button"
                                  onClick={() => item.id && setDeleteTargetReportId(item.id)}
                                  className="p-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 transition cursor-pointer"
                                  title="Hapus Laporan ini"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* KONTEN TAB 2: PEMERINGKATAN OTOMATIS & 7 KEBIASAAN TERBAIK */}
        {activeSubTab === 'kebiasaan_terbaik' && (
          <div className="space-y-5">
            <BestSevenHabitsHighlightPanel
              habitsRanked={habitsRanked}
              effectiveDays={rankingEffectiveDays}
              thresholds={rankingThresholds}
              onChangeThresholds={setRankingThresholds}
              activeCategoryFilter={habitCategoryFilter}
              onChangeCategoryFilter={setHabitCategoryFilter}
              extraControls={
                !selectedDateFilter && rankingThresholds.customEffectiveDays.trim() === '' ? (
                  <div className="inline-flex items-center rounded-xl bg-slate-100 p-0.5 border border-slate-200">
                    <button
                      type="button"
                      onClick={() => setRankingBasisMode('hari_lapor')}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                        rankingBasisMode === 'hari_lapor'
                          ? 'bg-slate-900 text-white shadow-2xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                      title="Hitung persentase berdasarkan jumlah hari yang sudah memiliki laporan masuk"
                    >
                      Hari Lapor ({Math.max(1, uniqueReportDatesCount)} hr)
                    </button>
                    <button
                      type="button"
                      onClick={() => setRankingBasisMode('kaldik')}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                        rankingBasisMode === 'kaldik'
                          ? 'bg-slate-900 text-white shadow-2xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                      title="Hitung persentase berdasarkan seluruh hari efektif kalender pendidikan"
                    >
                      Hari Efektif Kaldik
                    </button>
                  </div>
                ) : null
              }
              scopeLabel={`${selectedClassFilter}${
                selectedDateFilter
                  ? ` • ${selectedDateFilter}`
                  : effectiveMonthForRanking
                  ? ` • ${effectiveMonthForRanking}`
                  : ` • ${activeSemester}`
              }`}
            />

            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <span className="font-display font-black text-sm text-slate-800 flex items-center gap-2">
                    <Award className="w-4 h-4 text-indigo-600" />
                    Daftar Pemeringkatan 7 Kebiasaan Siswa (Berurutan)
                  </span>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Menampilkan {displayedHabitsTableRows.length} dari {habitsRanked.length} siswa • Basis {rankingEffectiveDays} Hari
                  </p>
                </div>

                <div className="no-print flex flex-wrap items-center gap-2">
                  {/* Toggle Urutan Tertinggi <-> Terendah */}
                  <div className="inline-flex items-center rounded-xl bg-slate-100 p-1 border border-slate-200">
                    <button
                      type="button"
                      onClick={() => setHabitSortOrder('desc')}
                      className={`px-3 py-1.5 rounded-lg text-[11px] font-display font-black flex items-center gap-1.5 transition cursor-pointer ${
                        habitSortOrder === 'desc'
                          ? 'bg-emerald-600 text-white shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <TrendingUp className="w-3.5 h-3.5" />
                      <span>Tertinggi → Terendah</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setHabitSortOrder('asc')}
                      className={`px-3 py-1.5 rounded-lg text-[11px] font-display font-black flex items-center gap-1.5 transition cursor-pointer ${
                        habitSortOrder === 'asc'
                          ? 'bg-rose-600 text-white shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <TrendingDown className="w-3.5 h-3.5" />
                      <span>Terendah → Tertinggi</span>
                    </button>
                  </div>

                  {/* Filter Kategori Badge */}
                  <div className="inline-flex items-center flex-wrap gap-1 rounded-xl bg-slate-100 p-1 border border-slate-200">
                    <button
                      type="button"
                      onClick={() => setHabitCategoryFilter('semua')}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                        habitCategoryFilter === 'semua'
                          ? 'bg-slate-900 text-white'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Semua
                    </button>
                    <button
                      type="button"
                      onClick={() => setHabitCategoryFilter('sangat_baik')}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                        habitCategoryFilter === 'sangat_baik'
                          ? 'bg-emerald-600 text-white'
                          : 'text-emerald-800 hover:bg-emerald-100'
                      }`}
                    >
                      Sangat Baik
                    </button>
                    <button
                      type="button"
                      onClick={() => setHabitCategoryFilter('baik')}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                        habitCategoryFilter === 'baik'
                          ? 'bg-sky-600 text-white'
                          : 'text-sky-800 hover:bg-sky-100'
                      }`}
                    >
                      Baik
                    </button>
                    <button
                      type="button"
                      onClick={() => setHabitCategoryFilter('perlu_peningkatan')}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                        habitCategoryFilter === 'perlu_peningkatan'
                          ? 'bg-rose-600 text-white'
                          : 'text-rose-800 hover:bg-rose-100'
                      }`}
                    >
                      Perlu Peningkatan
                    </button>
                  </div>
                </div>
              </div>

              <div className="overflow-x-auto border-2 border-slate-200 rounded-3xl shadow-xs">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-100 text-slate-800 uppercase font-black border-b border-slate-200">
                      <th className="p-3 w-16 text-center">Peringkat</th>
                      <th className="p-3 min-w-[180px]">Nama Peserta Didik</th>
                      <th className="p-3 text-center">Kelas</th>
                      <th className="p-3 text-center">Hari Lapor</th>
                      <th className="p-3 text-center min-w-[160px]">Persentase 7 Kebiasaan</th>
                      <th className="p-3 text-center">Kebiasaan ≥ 80%</th>
                      <th className="p-3 text-center">Kebiasaan Terendah</th>
                      <th className="p-3 text-center min-w-[180px]">Kategori &amp; Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {displayedHabitsTableRows.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="p-8 text-center text-slate-500">
                          Belum ada data siswa pada filter atau kategori saat ini.
                        </td>
                      </tr>
                    ) : (
                      displayedHabitsTableRows.map((row, idx) => {
                        const rankBadgeStyle =
                          row.trueRank === 1
                            ? 'bg-amber-400 text-slate-950 border-amber-500'
                            : row.trueRank === 2
                            ? 'bg-slate-300 text-slate-900 border-slate-400'
                            : row.trueRank === 3
                            ? 'bg-orange-300 text-orange-950 border-orange-400'
                            : 'bg-slate-100 text-slate-700 border-slate-200';

                        const barColorClass =
                          row.habitCategory === 'sangat_baik'
                            ? 'bg-emerald-500'
                            : row.habitCategory === 'baik'
                            ? 'bg-sky-500'
                            : 'bg-rose-500';

                        const scoreTextClass =
                          row.habitCategory === 'sangat_baik'
                            ? 'text-emerald-700'
                            : row.habitCategory === 'baik'
                            ? 'text-sky-700'
                            : 'text-rose-700';

                        return (
                          <tr key={row.id || idx} className="hover:bg-slate-50 transition">
                            <td className="p-3 text-center">
                              <span
                                className={`inline-flex items-center justify-center w-8 h-7 rounded-lg font-mono font-black text-xs border ${rankBadgeStyle}`}
                              >
                                #{row.trueRank}
                              </span>
                            </td>
                            <td className="p-3">
                              <span className="font-display font-black text-slate-900 block text-xs">
                                {row.nama}
                              </span>
                              {row.nisn && (
                                <span className="text-[10px] font-mono text-slate-500">
                                  NISN: {row.nisn}
                                </span>
                              )}
                            </td>
                            <td className="p-3 text-center">
                              <span className="px-2 py-0.5 rounded-lg bg-slate-100 text-slate-800 font-bold text-[11px]">
                                {row.kelas}
                              </span>
                            </td>
                            <td className="p-3 text-center font-mono font-bold text-slate-700">
                              {row.totalReports || 0} hari
                            </td>
                            <td className="p-3">
                              <div className="flex items-center gap-2">
                                <div className="flex-1 h-2.5 rounded-full bg-slate-100 border border-slate-200 overflow-hidden min-w-[72px]">
                                  <div
                                    className={`h-full rounded-full transition-all ${barColorClass}`}
                                    style={{ width: `${Math.min(100, Math.max(0, row.averageScore))}%` }}
                                  />
                                </div>
                                <span className={`font-mono font-black text-xs w-12 text-right ${scoreTextClass}`}>
                                  {row.averageScore}%
                                </span>
                              </div>
                            </td>
                            <td className="p-3 text-center font-mono font-bold text-slate-800">
                              {row.veryGoodCount} / 7
                            </td>
                            <td className="p-3 text-center text-[11px] text-slate-600">
                              {row.lowestHabitLabel} ({row.lowestHabitScore}%)
                            </td>
                            <td className="p-3 text-center">
                              <div className="flex flex-wrap items-center justify-center gap-1">
                                <HabitCategoryBadge
                                  category={row.habitCategory}
                                  label={row.habitCategoryLabel}
                                />
                                {row.isBestSevenHabits && (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-indigo-100 text-indigo-800 border border-indigo-300 text-[10px] font-black">
                                    <Crown className="w-3 h-3 shrink-0" />
                                    <span>Terbaik</span>
                                  </span>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* KONTEN TAB 2: ANALISIS INDIKATOR & GRAFIK KEBERHASILAN */}
        {activeSubTab === 'indikator' && (
          <KebiasaanIndicatorAnalysis
            reports={filteredReports}
            contextLabel={`${selectedClassFilter}${selectedDateFilter ? ` • ${selectedDateFilter}` : ''} • ${activeSemester}`}
          />
        )}
      </div>

      {/* MODAL RINCIAN LAPORAN 7 KEBIASAAN */}
      {activeModalReport && (
        <div className="fixed inset-0 z-[950] bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white max-w-xl w-full rounded-3xl p-6 shadow-2xl border border-slate-100 space-y-5 animate-in zoom-in-95 duration-200 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <span className="text-[10px] font-black uppercase bg-amber-100 text-amber-900 px-2.5 py-0.5 rounded-full border border-amber-200">
                  Rincian Laporan Pembiasaan
                </span>
                <h3 className="font-display font-black text-lg text-slate-800 mt-1">
                  {activeModalReport.namaSiswa} ({activeModalReport.kelas})
                </h3>
                <p className="text-xs text-slate-500 font-mono">
                  Tanggal: {activeModalReport.tanggal} • Jam {activeModalReport.waktuKirim || '-'}
                </p>
              </div>

              <div className="text-right">
                <span className="text-xs font-bold text-slate-500 block">Total Skor</span>
                <span className="text-xl font-display font-black text-emerald-700">
                  {activeModalReport.skor} / 7
                </span>
              </div>
            </div>

            {/* List 7 Habit details */}
            <div className="space-y-2.5 text-xs">
              {TUJUH_KEBIASAAN_LIST.map((h) => {
                const done = Boolean(activeModalReport.kebiasaan?.[h.id as keyof typeof activeModalReport.kebiasaan]);
                const customNote = activeModalReport.catatan?.[h.id as keyof typeof activeModalReport.catatan];
                const chosenIndikators =
                  activeModalReport.indikatorTerpilih?.[
                    h.id as keyof NonNullable<KebiasaanReportItem['indikatorTerpilih']>
                  ] || [];

                return (
                  <div
                    key={h.id}
                    className={`p-3 rounded-2xl border flex items-start justify-between gap-3 ${
                      done
                        ? 'bg-emerald-50/70 border-emerald-200 text-emerald-950'
                        : 'bg-slate-50 border-slate-200 text-slate-500'
                    }`}
                  >
                    <div className="flex items-start gap-2.5 flex-1 min-w-0">
                      <span className="text-xl shrink-0 mt-0.5">{h.icon}</span>
                      <div className="min-w-0">
                        <h4 className="font-display font-black text-xs text-slate-800">
                          {h.label}
                        </h4>
                        {chosenIndikators.length > 0 && (
                          <div className="flex flex-wrap gap-1 mt-1.5">
                            {chosenIndikators.map((indTitle, iIdx) => (
                              <span
                                key={iIdx}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-white border border-emerald-300 text-[10px] font-bold text-emerald-900"
                              >
                                <Check className="w-3 h-3 text-emerald-600 shrink-0" />
                                <span>{indTitle}</span>
                              </span>
                            ))}
                          </div>
                        )}
                        {customNote ? (
                          <p className="text-[11px] text-slate-600 mt-1 italic">
                            &quot;{customNote}&quot;
                          </p>
                        ) : (
                          chosenIndikators.length === 0 && (
                            <p className="text-[10px] text-slate-400 mt-0.5">
                              {done ? 'Sudah dilaksanakan dengan baik' : 'Belum dilaksanakan'}
                            </p>
                          )
                        )}
                      </div>
                    </div>

                    <span
                      className={`px-2.5 py-1 rounded-xl text-[10px] font-black shrink-0 ${
                        done
                          ? 'bg-emerald-600 text-white shadow-2xs'
                          : 'bg-slate-200 text-slate-600'
                      }`}
                    >
                      {done ? '✓ Sudah' : '✗ Belum'}
                    </span>
                  </div>
                );
              })}
            </div>

            {/* Catatan Siswa */}
            {activeModalReport.catatanSiswa && (
              <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 text-xs">
                <span className="font-extrabold text-amber-900 block mb-1">
                  Catatan Tambahan / Refleksi Siswa:
                </span>
                <p className="text-slate-700 italic">
                  "{activeModalReport.catatanSiswa}"
                </p>
              </div>
            )}

            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => setActiveModalReport(null)}
                className="px-5 py-2.5 rounded-2xl bg-slate-900 hover:bg-slate-800 text-white font-display font-black text-xs transition cursor-pointer"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL KONFIRMASI HAPUS LAPORAN TUNGGAL */}
      {deleteTargetReportId && (
        <div className="fixed inset-0 z-[950] bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white max-w-sm w-full rounded-3xl p-6 shadow-2xl border border-rose-200 space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-2xl bg-rose-100 text-rose-600 flex items-center justify-center shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-display font-black text-base text-slate-800">
                  Hapus Laporan Kebiasaan?
                </h3>
                <p className="text-xs text-slate-500">
                  Data yang dihapus dari Firestore tidak dapat dikembalikan.
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setDeleteTargetReportId(null)}
                className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={confirmDeleteSingleReport}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-black text-xs cursor-pointer"
              >
                Ya, Hapus
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL KONFIRMASI KOSONGKAN DATA */}
      {isClearAllModalOpen && (
        <div className="fixed inset-0 z-[950] bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white max-w-md w-full rounded-3xl p-6 shadow-2xl border-2 border-rose-200 space-y-4 animate-in zoom-in-95 duration-200">
            <div className="w-14 h-14 rounded-2xl bg-rose-100 text-rose-600 flex items-center justify-center mx-auto">
              <AlertTriangle className="w-8 h-8" />
            </div>

            <div className="text-center space-y-1">
              <h3 className="font-display font-black text-lg text-slate-800">
                Kosongkan Data Laporan ({activeSemester})?
              </h3>
              <p className="text-xs text-slate-500 leading-relaxed">
                Tindakan ini akan menghapus secara permanen <strong className="text-rose-600 font-bold">{termReports.length} rekaman data</strong> periode {activeSemester} ({activeYear}) dari koleksi Firestore <code className="bg-slate-100 px-1.5 py-0.5 rounded text-slate-700 font-mono">laporan_kebiasaan</code>.
              </p>
            </div>

            <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium space-y-1">
              <span className="font-extrabold block">⚠️ Perhatian Penting:</span>
              <p>
                Data yang telah dikosongkan tidak dapat dipulihkan kembali. Anda disarankan mengunduh cadangan terlebih dahulu dengan tombol <strong>Ekspor Excel</strong> sebelum melanjutkan.
              </p>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                disabled={isClearing}
                onClick={() => setIsClearAllModalOpen(false)}
                className="px-5 py-2.5 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-display font-black text-xs transition cursor-pointer disabled:opacity-50"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={isClearing}
                onClick={handleClearAllReports}
                className="px-5 py-2.5 rounded-2xl bg-rose-600 hover:bg-rose-700 text-white font-display font-black text-xs transition cursor-pointer shadow-md shadow-rose-600/20 flex items-center gap-1.5 disabled:opacity-50"
              >
                <Trash2 className="w-4 h-4" />
                <span>{isClearing ? 'Sedang Mengosongkan...' : 'Ya, Kosongkan Semua Data'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL CETAK LAPORAN BULANAN 7 KEBIASAAN */}
      {isMonthlyPrintModalOpen && (
        <div className="fixed inset-0 z-[960] bg-slate-900/75 flex items-center justify-center p-2 sm:p-4 overflow-y-auto">
          {/* Print Style Injector untuk mengisolasi hanya modal saat window.print() dipanggil */}
          <style>{`
            @media print {
              body * {
                visibility: hidden !important;
              }
              #printable-monthly-kebiasaan, #printable-monthly-kebiasaan * {
                visibility: visible !important;
              }
              #printable-monthly-kebiasaan {
                position: absolute !important;
                left: 0 !important;
                top: 0 !important;
                width: 100% !important;
                margin: 0 !important;
                padding: 15px 25px !important;
                background: white !important;
                color: black !important;
                font-size: 11pt !important;
              }
              .no-print-in-modal {
                display: none !important;
              }
              .print-break-inside-avoid {
                page-break-inside: avoid !important;
                break-inside: avoid !important;
              }
            }
          `}</style>

          <div className="bg-white max-w-5xl w-full max-h-[94vh] rounded-3xl shadow-2xl border-2 border-amber-200 flex flex-col overflow-hidden animate-in zoom-in-95 duration-200">
            {/* Top Modal Header */}
            <div className="px-6 py-4 bg-gradient-to-r from-amber-600 via-orange-600 to-rose-600 text-white flex flex-wrap items-center justify-between gap-3 shrink-0 no-print-in-modal">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-white/20 flex items-center justify-center text-white">
                  <Calendar className="w-5 h-5" />
                </div>
                <div>
                  <span className="text-[10px] font-extrabold uppercase bg-white/20 px-2.5 py-0.5 rounded-full text-amber-100">
                    Dokumen Pelaporan Bulanan Resmi
                  </span>
                  <h3 className="font-display font-black text-base sm:text-lg">
                    Cetak Laporan Bulanan: 7 Kebiasaan Anak Indonesia Hebat
                  </h3>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleExportMonthlyXLSX}
                  className="bg-white hover:bg-amber-50 text-amber-900 font-display font-black px-3.5 py-2 rounded-xl text-xs flex items-center gap-1.5 shadow-xs transition cursor-pointer"
                >
                  <Download className="w-4 h-4 text-emerald-600" />
                  <span>Ekspor Excel Bulanan</span>
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="bg-slate-900 hover:bg-slate-800 text-white font-display font-black px-4 py-2 rounded-xl text-xs flex items-center gap-1.5 shadow-md transition cursor-pointer"
                >
                  <Printer className="w-4 h-4 text-amber-400" />
                  <span>Cetak / PDF Sekarang</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIsMonthlyPrintModalOpen(false)}
                  className="w-9 h-9 rounded-xl bg-white/20 hover:bg-rose-600 text-white flex items-center justify-center text-sm font-bold transition cursor-pointer"
                  title="Tutup dialog"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Filter Bar Inside Modal (Hidden in Print) */}
            <div className="p-4 bg-amber-50/70 border-b border-amber-200 grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs shrink-0 no-print-in-modal">
              {/* Pilih Bulan */}
              <div>
                <label className="block text-[11px] font-black uppercase text-amber-900 mb-1">
                  Pilih Bulan:
                </label>
                <select
                  value={printMonth}
                  onChange={(e) => setPrintMonth(e.target.value)}
                  className="w-full p-2 rounded-xl border border-amber-300 bg-white font-bold text-xs text-slate-800 outline-none cursor-pointer focus:border-amber-600 shadow-2xs"
                >
                  {MONTH_NAMES.map((m) => (
                    <option key={m.value} value={m.value}>
                      {m.label} ({m.value})
                    </option>
                  ))}
                </select>
              </div>

              {/* Pilih Tahun */}
              <div>
                <label className="block text-[11px] font-black uppercase text-amber-900 mb-1">
                  Pilih Tahun:
                </label>
                <select
                  value={printYear}
                  onChange={(e) => setPrintYear(e.target.value)}
                  className="w-full p-2 rounded-xl border border-amber-300 bg-white font-bold text-xs text-slate-800 outline-none cursor-pointer focus:border-amber-600 shadow-2xs"
                >
                  <option value="2025">Tahun 2025</option>
                  <option value="2026">Tahun 2026</option>
                  <option value="2027">Tahun 2027</option>
                  <option value="2028">Tahun 2028</option>
                </select>
              </div>

              {/* Filter Kelas */}
              <div>
                <label className="block text-[11px] font-black uppercase text-amber-900 mb-1">
                  Rombel / Kelas:
                </label>
                <select
                  value={printClass}
                  onChange={(e) => setPrintClass(e.target.value)}
                  className="w-full p-2 rounded-xl border border-amber-300 bg-white font-bold text-xs text-slate-800 outline-none cursor-pointer focus:border-amber-600 shadow-2xs"
                >
                  <option value="Semua Kelas">Semua Kelas (1A - 6B)</option>
                  {CLASSES_LIST.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              {/* Format Tampilan Cetak */}
              <div>
                <label className="block text-[11px] font-black uppercase text-amber-900 mb-1">
                  Format Laporan:
                </label>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setPrintViewType('rekap_siswa')}
                    className={`p-2 rounded-xl text-xs font-bold transition text-center border cursor-pointer ${
                      printViewType === 'rekap_siswa'
                        ? 'bg-amber-600 text-white border-amber-700 shadow-xs'
                        : 'bg-white text-slate-700 border-amber-200 hover:bg-amber-100'
                    }`}
                  >
                    Rekap Siswa
                  </button>
                  <button
                    type="button"
                    onClick={() => setPrintViewType('jurnal_harian')}
                    className={`p-2 rounded-xl text-xs font-bold transition text-center border cursor-pointer ${
                      printViewType === 'jurnal_harian'
                        ? 'bg-amber-600 text-white border-amber-700 shadow-xs'
                        : 'bg-white text-slate-700 border-amber-200 hover:bg-amber-100'
                    }`}
                  >
                    Jurnal Harian
                  </button>
                </div>
              </div>
            </div>

            {/* Scrollable Printable Document Area */}
            <div className="p-4 sm:p-8 overflow-y-auto flex-1 bg-slate-100">
              <div
                id="printable-monthly-kebiasaan"
                className="bg-white p-6 sm:p-10 rounded-2xl shadow-sm border border-slate-200 text-slate-900 mx-auto max-w-4xl space-y-5"
              >
                {/* 1. KOP SURAT RESMI */}
                <div className="flex items-center justify-between gap-4 border-b-4 border-double border-slate-900 pb-3">
                  <div className="w-20 sm:w-24 shrink-0 text-center">
                    <img
                      src={
                        profile?.logoKemendikbudUrl ||
                        'https://upload.wikimedia.org/wikipedia/commons/9/9c/Logo_of_Ministry_of_Education_and_Culture_of_Republic_of_Indonesia.svg'
                      }
                      alt="Logo Dinas"
                      className="w-16 h-16 sm:w-20 sm:h-20 object-contain mx-auto"
                    />
                  </div>

                  <div className="flex-1 text-center space-y-0.5">
                    <h4 className="text-xs sm:text-sm font-bold uppercase tracking-wider text-slate-700">
                      Pemerintah Provinsi Daerah Khusus Ibukota Jakarta
                    </h4>
                    <h5 className="text-xs sm:text-sm font-bold uppercase tracking-wider text-slate-700">
                      Dinas Pendidikan • Suku Dinas Wilayah {profile?.kecamatan || 'Jakarta Selatan'}
                    </h5>
                    <h2 className="text-base sm:text-xl font-display font-black uppercase text-slate-900 tracking-tight">
                      {profile?.name || 'SD NEGERI CIPETE UTARA 01 PAGI'}
                    </h2>
                    <p className="text-[10px] sm:text-[11px] text-slate-600 leading-tight">
                      {profile?.alamat || 'Jl. H. Jian No. 2, Cipete Utara, Kebayoran Baru, Jakarta Selatan'}
                    </p>
                    <p className="text-[10px] sm:text-[11px] text-slate-600">
                      NPSN: <span className="font-mono font-bold">{profile?.npsn || '20101234'}</span> • Akreditasi: <strong>A (Unggul)</strong> • Kurikulum Merdeka
                    </p>
                  </div>

                  <div className="w-20 sm:w-24 shrink-0 text-center">
                    <img
                      src={
                        profile?.logoSekolahUrl ||
                        'https://images.unsplash.com/photo-1546410531-bb4caa6b424d?w=150'
                      }
                      alt="Logo Sekolah"
                      className="w-16 h-16 sm:w-20 sm:h-20 object-contain mx-auto rounded-xl"
                    />
                  </div>
                </div>

                {/* 2. JUDUL DOKUMEN & IDENTITAS PERIODE */}
                <div className="text-center space-y-1">
                  <h3 className="font-display font-black text-sm sm:text-base uppercase tracking-wide text-slate-900 underline decoration-2 underline-offset-4">
                    REKAPITULASI BULANAN PELAKSANAAN 7 KEBIASAAN ANAK INDONESIA HEBAT
                  </h3>
                  <p className="text-xs font-bold text-slate-700">
                    Periode: Bulan <strong>{monthlySelectedMonthName} {printYear}</strong> (1 s/d {lastDayOfMonth} {monthlySelectedMonthName} {printYear})
                  </p>
                  <p className="text-xs text-slate-600">
                    Rombongan Belajar: <strong className="uppercase">{printClass}</strong> • Fokus: Pembiasaan Karakter Profil Pelajar Pancasila
                  </p>
                </div>

                {/* 3. KOTAK STATISTIK BULAN INI */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                  <div className="p-3 rounded-xl border border-slate-900 bg-slate-50 text-center">
                    <span className="text-[10px] font-bold text-slate-600 block">Siswa Terdata</span>
                    <span className="text-lg font-black text-slate-900">{monthlyStudentSummaries.length} Siswa</span>
                  </div>
                  <div className="p-3 rounded-xl border border-slate-900 bg-slate-50 text-center">
                    <span className="text-[10px] font-bold text-slate-600 block">Total Laporan Masuk</span>
                    <span className="text-lg font-black text-slate-900">{monthlyReports.length} Laporan</span>
                  </div>
                  <div className="p-3 rounded-xl border border-slate-900 bg-slate-50 text-center">
                    <span className="text-[10px] font-bold text-slate-600 block">Rata-rata Kepatuhan</span>
                    <span className="text-lg font-black text-emerald-800">{monthlyAvgScore} / 7 ({monthlyAvgPct}%)</span>
                  </div>
                  <div className="p-3 rounded-xl border border-slate-900 bg-slate-50 text-center">
                    <span className="text-[10px] font-bold text-slate-600 block">Predikat Sangat Membudaya</span>
                    <span className="text-lg font-black text-amber-800">{countPredikatA} Siswa</span>
                  </div>
                </div>

                {/* 4. KETERANGAN 7 KEBIASAAN (LEGEND) */}
                <div className="p-2.5 rounded-xl border border-slate-300 bg-slate-50/60 text-[10px] leading-tight space-y-1">
                  <span className="font-black text-slate-800 block">
                    Keterangan Kolom 7 Indikator Kebiasaan:
                  </span>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-2 gap-y-0.5 text-slate-700">
                    <span><strong>1. BP</strong>: Bangun Pagi</span>
                    <span><strong>2. IB</strong>: Beribadah</span>
                    <span><strong>3. BO</strong>: Berolahraga</span>
                    <span><strong>4. MS</strong>: Makan Sehat &amp; Bergizi</span>
                    <span><strong>5. GB</strong>: Gemar Belajar</span>
                    <span><strong>6. BM</strong>: Bermasyarakat</span>
                    <span className="col-span-2"><strong>7. TC</strong>: Tidur Cepat</span>
                  </div>
                </div>

                {/* 5. TABEL UTAMA */}
                {printViewType === 'rekap_siswa' ? (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse border border-slate-900 text-[10.5px]">
                      <thead>
                        <tr className="bg-slate-200 text-slate-900 font-black border-b border-slate-900 text-center">
                          <th className="p-1.5 border-r border-slate-900 w-7">No</th>
                          <th className="p-1.5 border-r border-slate-900 w-24">NISN</th>
                          <th className="p-1.5 border-r border-slate-900 text-left min-w-[150px]">Nama Peserta Didik</th>
                          <th className="p-1.5 border-r border-slate-900 w-16">Kelas</th>
                          <th className="p-1.5 border-r border-slate-900 w-14">Hari Lapor</th>
                          <th className="p-1.5 border-r border-slate-900 w-14">Rerata Skor</th>
                          <th className="p-1.5 border-r border-slate-900 w-14">% Kepatuhan</th>
                          <th className="p-1 border-r border-slate-900 text-center" colSpan={7}>
                            Frekuensi Pelaksanaan 7 Kebiasaan (Hari)
                          </th>
                          <th className="p-1.5 min-w-[110px]">Predikat Karakter</th>
                        </tr>
                        <tr className="bg-slate-100 text-slate-800 font-extrabold border-b border-slate-900 text-center text-[9px]">
                          <th className="border-r border-slate-900" colSpan={7}></th>
                          <th className="p-1 border-r border-slate-900 w-6" title="Bangun Pagi">BP</th>
                          <th className="p-1 border-r border-slate-900 w-6" title="Beribadah">IB</th>
                          <th className="p-1 border-r border-slate-900 w-6" title="Berolahraga">BO</th>
                          <th className="p-1 border-r border-slate-900 w-6" title="Makan Sehat dan Bergizi">MS</th>
                          <th className="p-1 border-r border-slate-900 w-6" title="Gemar Belajar">GB</th>
                          <th className="p-1 border-r border-slate-900 w-6" title="Bermasyarakat">BM</th>
                          <th className="p-1 border-r border-slate-900 w-6" title="Tidur Cepat">TC</th>
                          <th></th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-400">
                        {monthlyStudentSummaries.length === 0 ? (
                          <tr>
                            <td colSpan={15} className="p-6 text-center text-slate-500 italic">
                              Belum ada rekaman laporan 7 kebiasaan pada bulan {monthlySelectedMonthName} {printYear} untuk {printClass}.
                            </td>
                          </tr>
                        ) : (
                          monthlyStudentSummaries.map((s, idx) => (
                            <tr key={s.studentId || idx} className="hover:bg-slate-50">
                              <td className="p-1.5 border-r border-slate-900 text-center font-bold">{idx + 1}</td>
                              <td className="p-1.5 border-r border-slate-900 font-mono text-[10px] text-center">{s.nisn || '-'}</td>
                              <td className="p-1.5 border-r border-slate-900 font-bold uppercase">{s.namaSiswa}</td>
                              <td className="p-1.5 border-r border-slate-900 text-center">{s.kelas}</td>
                              <td className="p-1.5 border-r border-slate-900 text-center font-bold">{s.totalHari} hr</td>
                              <td className="p-1.5 border-r border-slate-900 text-center font-mono font-bold">
                                {s.totalHari > 0 ? s.avgSkor : '-'}
                              </td>
                              <td className="p-1.5 border-r border-slate-900 text-center font-mono font-black">
                                {s.totalHari > 0 ? `${s.persentase}%` : '0%'}
                              </td>
                              <td className="p-1 border-r border-slate-900 text-center font-mono">{s.kebiasaanCount.bangunPagi}</td>
                              <td className="p-1 border-r border-slate-900 text-center font-mono">{s.kebiasaanCount.ibadah}</td>
                              <td className="p-1 border-r border-slate-900 text-center font-mono">{s.kebiasaanCount.mandiGosokGigi}</td>
                              <td className="p-1 border-r border-slate-900 text-center font-mono">{s.kebiasaanCount.sarapanSehat}</td>
                              <td className="p-1 border-r border-slate-900 text-center font-mono">{s.kebiasaanCount.berpamitan}</td>
                              <td className="p-1 border-r border-slate-900 text-center font-mono">{s.kebiasaanCount.membacaBuku}</td>
                              <td className="p-1 border-r border-slate-900 text-center font-mono">{s.kebiasaanCount.membantuOrangTua}</td>
                              <td className="p-1.5 text-center font-bold text-[10px]">
                                {s.predikat}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  /* Format Jurnal Harian Detail */
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse border border-slate-900 text-[10.5px]">
                      <thead>
                        <tr className="bg-slate-200 text-slate-900 font-black border-b border-slate-900 text-center">
                          <th className="p-1.5 border-r border-slate-900 w-7">No</th>
                          <th className="p-1.5 border-r border-slate-900 w-24">Tanggal &amp; Waktu</th>
                          <th className="p-1.5 border-r border-slate-900 text-left min-w-[140px]">Nama Peserta Didik</th>
                          <th className="p-1.5 border-r border-slate-900 w-14">Kelas</th>
                          <th className="p-1.5 border-r border-slate-900 text-center min-w-[130px]">Status 7 Kebiasaan</th>
                          <th className="p-1.5 border-r border-slate-900 w-12 text-center">Skor</th>
                          <th className="p-1.5 text-left">Refleksi / Catatan Siswa</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-400">
                        {monthlyReports.length === 0 ? (
                          <tr>
                            <td colSpan={7} className="p-6 text-center text-slate-500 italic">
                              Tidak ada log harian laporan 7 kebiasaan pada periode {monthlySelectedMonthName} {printYear}.
                            </td>
                          </tr>
                        ) : (
                          monthlyReports.map((r, idx) => (
                            <tr key={r.id || idx} className="hover:bg-slate-50">
                              <td className="p-1.5 border-r border-slate-900 text-center font-bold">{idx + 1}</td>
                              <td className="p-1.5 border-r border-slate-900 font-mono text-[10px]">
                                {r.tanggal} ({r.waktuKirim || '-'})
                              </td>
                              <td className="p-1.5 border-r border-slate-900 font-bold uppercase">{r.namaSiswa}</td>
                              <td className="p-1.5 border-r border-slate-900 text-center">{r.kelas}</td>
                              <td className="p-1.5 border-r border-slate-900 text-center font-mono font-bold text-[9px]">
                                {r.skor}/7 Terlaksana
                              </td>
                              <td className="p-1.5 border-r border-slate-900 text-center font-bold font-mono">
                                {r.skor}
                              </td>
                              <td className="p-1.5 italic text-slate-700 text-[10px]">
                                {r.catatanSiswa || '-'}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                )}

                {/* 5B. ANALISIS INDIKATOR & GRAFIK KEBERHASILAN */}
                <KebiasaanIndicatorAnalysis
                  reports={monthlyReports}
                  contextLabel={`${monthlySelectedMonthName} ${printYear} • ${printClass}`}
                  compactPrint
                />

                {/* 6. CATATAN & EVALUASI PEMBIASAAN */}
                <div className="border border-slate-900 rounded-xl p-3 bg-slate-50/40 text-xs space-y-1 print-break-inside-avoid">
                  <span className="font-black text-slate-900 block">
                    Catatan Evaluasi Guru Pembina &amp; Wali Kelas:
                  </span>
                  <p className="text-[11px] text-slate-700 leading-relaxed italic">
                    "Secara umum pada bulan {monthlySelectedMonthName} {printYear}, peserta didik telah menunjukkan pembiasaan diri yang baik dalam menjalankan 7 Kebiasaan Anak Indonesia Hebat. Diharapkan kerja sama yang berkesinambungan antara pihak sekolah dan orang tua di rumah agar nilai-nilai integritas, religiusitas, kemandirian, dan gotong royong terus membudaya dalam kehidupan sehari-hari."
                  </p>
                </div>

                {/* 7. LEMBAR TANDA TANGAN RESMI */}
                <div className="grid grid-cols-2 gap-8 pt-4 text-xs font-medium text-slate-900 print-break-inside-avoid">
                  {/* Kiri: Mengetahui Kepala Sekolah */}
                  <div className="text-center">
                    <div>
                      <p>Mengetahui,</p>
                      <p className="font-bold">Kepala {profile?.name || 'SDN Rawa Badak Utara 21'}</p>
                    </div>
                    <div style={{ height: '4cm' }} />
                    <div>
                      <p className="font-bold underline tracking-tight text-slate-900">
                        {kepsekInfo.nama}
                      </p>
                      <p className="text-[11px] font-mono text-slate-700">
                        {formatNipLabel(kepsekInfo.status, kepsekInfo.nip)}
                      </p>
                    </div>
                  </div>

                  {/* Kanan: Guru Kelas / Pembina */}
                  <div className="text-center">
                    <div>
                      <p>Jakarta, {lastDayOfMonth} {monthlySelectedMonthName} {printYear}</p>
                      <p className="font-bold">Guru Kelas / Pembina Karakter</p>
                    </div>
                    <div style={{ height: '4cm' }} />
                    <div>
                      {waliTeacher?.nama ? (
                        <>
                          <p className="font-bold underline tracking-tight text-slate-900">
                            {waliTeacher.nama}
                          </p>
                          <p className="text-[11px] font-mono text-slate-700 min-h-[16px]">
                            {formatSignatureNipLabel(waliTeacher.statusPegawai, waliTeacher.nip)}
                          </p>
                        </>
                      ) : (
                        <>
                          <div className="w-40 border-b border-slate-700 mx-auto mb-1" />
                          <p className="text-[11px] font-mono text-slate-700 min-h-[16px]" />
                        </>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Bottom Modal Footer */}
            <div className="px-6 py-3 bg-slate-100 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3 text-xs shrink-0 no-print-in-modal">
              <span className="text-slate-500 font-bold">
                Dokumen siap dicetak dalam format resmi (A4 / Folio) dengan Kop Surat &amp; Tanda Tangan.
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIsMonthlyPrintModalOpen(false)}
                  className="px-5 py-2.5 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-700 font-bold transition cursor-pointer"
                >
                  Tutup
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="px-6 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-black shadow-md transition cursor-pointer flex items-center gap-1.5"
                >
                  <Printer className="w-4 h-4 text-amber-200" />
                  <span>Cetak / PDF Dokumen</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
