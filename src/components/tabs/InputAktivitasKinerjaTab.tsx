import React, { useEffect, useMemo, useRef, useState } from 'react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  Activity,
  AlertCircle,
  ArrowLeft,
  ArrowUpDown,
  Award,
  BarChart3,
  Calendar as CalendarIcon,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  Edit3,
  Eye,
  FileSpreadsheet,
  FolderArchive,
  Info,
  Lock,
  Plus,
  Printer,
  RefreshCw,
  Save,
  Settings,
  ShieldCheck,
  Sparkles,
  Table as TableIcon,
  Target,
  Trash2,
  Upload,
  User,
  UserCheck,
  X,
  XCircle,
  Filter,
  SlidersHorizontal,
  HeartHandshake,
  Search,
  ClipboardCheck,
  ListChecks,
} from 'lucide-react';
import {
  ActiveUser,
  BehaviorAspectRating,
  BehaviorAssessmentRecord,
  BehaviorScoreValue,
  IndicatorRealizationRecord,
  KaldikDay,
  RenkinIndicatorItem,
  RenkinItem1213Mode,
  RenkinRealizationMode,
  SchoolProfile,
  Teacher,
  WorkActivityKind,
  WorkActivityRecord,
  WorkActivityValidationStatus,
  WorkPerformanceProfileSettings,
  canAccessBehaviorAssessment,
  canAccessWorkPerformance,
  canEditBehaviorAssessment,
  isKepalaSekolahUser,
} from '../../types';
import { DEFAULT_NPSN } from '../../utils/attendanceSettings';
import { APP_VERSION } from '../../utils/appVersion';
import { getLocalTodayStr } from '../../utils/dateUtils';
import {
  BEHAVIOR_SCORE_CRITERIA,
  ExcelImportParseResult,
  INDONESIAN_MONTH_NAMES,
  buildIndicatorRealizationDocId,
  buildStrictActivityFingerprint,
  calculateEffectiveMinutes,
  computeAnnualPredicateFromMonthlyPredicates,
  computeBehaviorSummary,
  classifyWorkResultCategory,
  computeRenkinProgress,
  computeThreePerformancePercentages,
  computeYearlyMonthlyTrend,
  createDefaultBehaviorRatings,
  deleteIndicatorRealization,
  deleteWorkActivity,
  doesIndicatorRealizationBelongToTeacher,
  doesIndicatorRealizationMatch,
  exportMonthlyPerformanceToExcel,
  exportWorkActivitiesToExcel,
  exportYearlyPerformanceToExcel,
  filterActiveRenkinIndicators,
  formatIndonesianFullDate,
  getBehaviorCriterion,
  getDefaultRenkinIndicators,
  getMonthWorkCalendarStats,
  matchEkinerjaIndicatorToFinalRenkin,
  parseEkinerjaOrRenkinExcel,
  saveBehaviorAssessment,
  saveIndicatorRealization,
  saveRenkinIndicatorsForYear,
  saveStoredWorkActivitiesLocal,
  saveWorkActivitiesBatch,
  saveWorkActivity,
  saveWorkPerformanceProfile,
  subscribeBehaviorAssessments,
  subscribeIndicatorRealizations,
  subscribeRenkinIndicators,
  subscribeWorkActivities,
  subscribeWorkPerformanceProfile,
  ImportedRenkinPreview,
  WorkPerformanceRoleType,
  matchActivityToRoleIndicator,
} from '../../utils/workPerformance';
import { formatNipLabel } from '../../utils/teacherSync';

export type WorkPerformanceSubTabKey =
  | 'aktivitas'
  | 'rencana_kinerja'
  | 'cek_capaian'
  | 'rekap_tahunan'
  | 'validasi_realisasi_renkin'
  | 'validasi_kinerja'
  | 'penilaian_perilaku'
  | 'impor';

interface Props {
  activeUser: ActiveUser;
  profile: SchoolProfile;
  teachers: Teacher[];
  kaldikDays: KaldikDay[];
  showToast: (msg: string, type?: 'success' | 'error') => void;
  initialSubTab?: WorkPerformanceSubTabKey;
}

type SubTabKey = WorkPerformanceSubTabKey;

const WEEKDAY_HEADERS = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];

function getSundayBasedOffset(year: number, month1To12: number): number {
  return new Date(year, month1To12 - 1, 1).getDay(); // 0=Sun..6=Sat
}

function formatIndonesianShortDate(dateStr: string): string {
  const m = dateStr.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return dateStr;
  const year = m[1];
  const monthIdx = Number(m[2]) - 1;
  const day = Number(m[3]);
  const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agt', 'Sep', 'Okt', 'Nov', 'Des'];
  return `${day} ${monthNames[monthIdx] || m[2]} ${year}`;
}

export const InputAktivitasKinerjaTab: React.FC<Props> = ({
  activeUser,
  profile,
  teachers,
  kaldikDays,
  showToast,
  initialSubTab,
}) => {
  const isWorkPerfUser = canAccessWorkPerformance(activeUser);
  const isKepsekActor = isKepalaSekolahUser(activeUser);
  const isAdminActor = (activeUser.role || '').trim().toLowerCase() === 'admin';
  const isKepsekOnly = !isWorkPerfUser && isKepsekActor;
  const hasBehaviorAccess = canAccessBehaviorAssessment(activeUser);
  const canEditBehavior = canEditBehaviorAssessment(activeUser);
  const hasAccess = isWorkPerfUser || hasBehaviorAccess;
  const safeNpsn = String(profile?.npsn || DEFAULT_NPSN).trim() || DEFAULT_NPSN;

  const todayStr = getLocalTodayStr();
  const [initialYear, initialMonth] = useMemo(() => {
    const m = todayStr.match(/^(\d{4})-(\d{2})/);
    if (m) return [Number(m[1]), Number(m[2])];
    const now = new Date();
    return [now.getFullYear(), now.getMonth() + 1];
  }, [todayStr]);

  const [subTab, setSubTab] = useState<SubTabKey>(() => {
    if (initialSubTab) return initialSubTab;
    return isKepsekOnly ? 'validasi_kinerja' : 'aktivitas';
  });

  useEffect(() => {
    if (initialSubTab) {
      setSubTab(initialSubTab);
    } else if (isKepsekOnly) {
      setSubTab('validasi_kinerja');
    }
  }, [initialSubTab, isKepsekOnly]);

  const [selectedYear, setSelectedYear] = useState<number>(initialYear || 2026);
  const [selectedMonth, setSelectedMonth] = useState<number>(initialMonth || 12);

  // Firestore synchronized states
  const [activities, setActivities] = useState<WorkActivityRecord[]>([]);
  const [behaviorRecords, setBehaviorRecords] = useState<BehaviorAssessmentRecord[]>([]);
  const [renkinIndicators, setRenkinIndicators] = useState<RenkinIndicatorItem[]>(() =>
    getDefaultRenkinIndicators(selectedYear)
  );
  const [item1213Mode, setItem1213Mode] = useState<RenkinItem1213Mode>('both');
  const [profileSettings, setProfileSettings] = useState<WorkPerformanceProfileSettings>(() => ({
    pegawaiNama: 'Endi Soeprapto, S.Pd., Gr.',
    pegawaiNip: '',
    pegawaiJabatan: 'Guru Kelas',
    pegawaiStatus: 'PPPK',
    pegawaiGolongan: 'IX',
    unitKerja: profile?.name || 'SDN Rawa Badak Utara 21',
    penilaiNama: profile?.kepalaSekolah?.nama || 'Darti Isyanti, M.Pd',
    penilaiNip: profile?.kepalaSekolah?.nip || '',
    penilaiJabatan: `Kepala Sekolah ${profile?.name || 'SDN Rawa Badak Utara 21'}`,
    dailyEffectiveMinutes: 300,
    includeSaturday: false,
    item1213Mode: 'both',
    customHolidays: [],
  }));

  // Drawer "Tambah / Edit Aktivitas"
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [editingActivityId, setEditingActivityId] = useState<string | null>(null);
  const [formJenis, setFormJenis] = useState<WorkActivityKind>('Utama');
  const [formDate, setFormDate] = useState<string>(todayStr);
  const [formJamMulai, setFormJamMulai] = useState<string>('07:00');
  const [formJamSelesai, setFormJamSelesai] = useState<string>('12:00');
  const [formWaktuEfektif, setFormWaktuEfektif] = useState<number>(300);
  const [formIndikator, setFormIndikator] = useState<string>('');
  const [formAktivitas, setFormAktivitas] = useState<string>('');
  const [formVolume, setFormVolume] = useState<number>(1);
  const [formSatuanVolume, setFormSatuanVolume] = useState<string>('Dokumen');
  const [formKeterangan, setFormKeterangan] = useState<string>('');
  const [formStatus, setFormStatus] = useState<WorkActivityValidationStatus>('Belum validasi');
  const [isSavingActivity, setIsSavingActivity] = useState(false);

  // Daily Activities Modal (klik angka tanggal)
  const [dailyModalDate, setDailyModalDate] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Settings Modal (Identitas Pegawai, Pejabat Penilai, Target Menit, Libur Kaldik)
  const [isSettingsModalOpen, setIsSettingsModalOpen] = useState(false);
  const [settingsDraft, setSettingsDraft] = useState<WorkPerformanceProfileSettings>(profileSettings);
  const [newHolidayDate, setNewHolidayDate] = useState<string>(todayStr);
  const [newHolidayNote, setNewHolidayNote] = useState<string>('');
  const [isSavingSettings, setIsSavingSettings] = useState(false);

  // Renkin Add/Edit & Penyesuaian Bulan Pengerjaan state
  const [isAddRenkinOpen, setIsAddRenkinOpen] = useState(false);
  const [newRenkinTitle, setNewRenkinTitle] = useState('');
  const [newRenkinTargetYear, setNewRenkinTargetYear] = useState(12);
  const [newRenkinTargetMonth, setNewRenkinTargetMonth] = useState(1);
  const [newRenkinMode, setNewRenkinMode] = useState<RenkinRealizationMode>('AKUMULASI');
  const [newRenkinSatuan, setNewRenkinSatuan] = useState('Dokumen');
  const [renkinMonthFilterMode, setRenkinMonthFilterMode] = useState<'all' | 'scheduled_month'>('all');
  const [editingMonthScheduleId, setEditingMonthScheduleId] = useState<string | null>(null);
  const [isScheduleMatrixOpen, setIsScheduleMatrixOpen] = useState(false);
  const [isManageRenkinOpen, setIsManageRenkinOpen] = useState(false);
  const [isSavingRenkinSchedule, setIsSavingRenkinSchedule] = useState(false);

  // Penilaian Perilaku (Kepala Sekolah) states
  const [behaviorStatusFilter, setBehaviorStatusFilter] = useState<'belum' | 'sudah' | 'semua'>('semua');
  const [behaviorSearch, setBehaviorSearch] = useState('');
  const [behaviorPageSize, setBehaviorPageSize] = useState<number>(15);
  const [behaviorRefreshTick, setBehaviorRefreshTick] = useState(0);
  const [behaviorModalTeacher, setBehaviorModalTeacher] = useState<{
    teacherId: string;
    nrk: string;
    nama: string;
    jabatan: string;
    unitKerja: string;
  } | null>(null);
  const [behaviorDraftRatings, setBehaviorDraftRatings] = useState<BehaviorAspectRating[]>(() =>
    createDefaultBehaviorRatings(2)
  );
  const [behaviorDraftNote, setBehaviorDraftNote] = useState('');
  const [isSavingBehavior, setIsSavingBehavior] = useState(false);

  // Validasi Kinerja & Aktivitas (Kepala Sekolah) states
  const [valStatusFilter, setValStatusFilter] = useState<'Semua' | WorkActivityValidationStatus>(
    'Semua'
  );
  const [valSearch, setValSearch] = useState('');
  const [selectedValidationIds, setSelectedValidationIds] = useState<string[]>([]);
  const [isBulkValidating, setIsBulkValidating] = useState(false);

  // Validasi Realisasi Rencana Kinerja (Kepala Sekolah) states
  const [renkinValSearch, setRenkinValSearch] = useState('');
  const [renkinValPageSize, setRenkinValPageSize] = useState<number>(15);
  const [renkinValFilterMode, setRenkinValFilterMode] = useState<'semua' | 'belum' | 'sudah'>('semua');
  const [isRenkinValFilterOpen, setIsRenkinValFilterOpen] = useState(false);
  const [renkinValSortField, setRenkinValSortField] = useState<'default' | 'nrk' | 'nama'>('default');
  const [renkinValSortDir, setRenkinValSortDir] = useState<'asc' | 'desc'>('asc');
  const [selectedRenkinValTeacherId, setSelectedRenkinValTeacherId] = useState<string | null>(null);
  const [validasiFormTarget, setValidasiFormTarget] = useState<{
    teacherId: string;
    teacherName: string;
    nrk: string;
    indicator: RenkinIndicatorItem;
    targetBulan: number;
    existing?: IndicatorRealizationRecord;
  } | null>(null);
  const [validasiFormScore, setValidasiFormScore] = useState('');
  const [validasiFormNote, setValidasiFormNote] = useState('');
  const [isSavingKepsekValidasi, setIsSavingKepsekValidasi] = useState(false);
  const [lihatProsesTarget, setLihatProsesTarget] = useState<{
    teacherId: string;
    teacherName: string;
    nrk: string;
    indicator: RenkinIndicatorItem;
    targetBulan: number;
    existing?: IndicatorRealizationRecord;
  } | null>(null);

  // Realisasi Indikator Kinerja states
  const [indicatorRealizations, setIndicatorRealizations] = useState<IndicatorRealizationRecord[]>([]);
  const [realFilterBelum, setRealFilterBelum] = useState<boolean>(false);
  const [realFilterSudah, setRealFilterSudah] = useState<boolean>(false);
  const [realFilterKepsek, setRealFilterKepsek] = useState<boolean>(false);
  const [realSearch, setRealSearch] = useState<string>('');
  const [realRefreshTick, setRealRefreshTick] = useState<number>(0);
  const [realModalIndicator, setRealModalIndicator] = useState<RenkinIndicatorItem | null>(null);
  const [realModalMonth, setRealModalMonth] = useState<number | ''>(selectedMonth);
  const [realModalValue, setRealModalValue] = useState<string>('');
  const [realModalNote, setRealModalNote] = useState<string>('');
  const [realModalSaveAsKepsek, setRealModalSaveAsKepsek] = useState<boolean>(false);
  const [isSavingRealization, setIsSavingRealization] = useState<boolean>(false);
  const [detailModalIndicator, setDetailModalIndicator] = useState<RenkinIndicatorItem | null>(null);

  // Impor Excel & e-TPP states
  const importFileInputRef = useRef<HTMLInputElement>(null);
  const [isParsingImport, setIsParsingImport] = useState(false);
  const [importPreview, setImportPreview] = useState<ExcelImportParseResult | null>(null);
  const [isConfirmingImport, setIsConfirmingImport] = useState(false);
  const [importTargetRole, setImportTargetRole] = useState<'auto' | WorkPerformanceRoleType>('auto');
  const [importPreviewFilter, setImportPreviewFilter] = useState<
    'all' | 'ready' | 'duplicate' | 'utama' | 'umum'
  >('all');
  const [importBulkTargetIndicator, setImportBulkTargetIndicator] = useState<string>('');

  // Subscribe to Firestore work activities, renkin indicators, behavior assessments, realizations, and profile settings
  useEffect(() => {
    if (!hasAccess) return;
    const unsubActs = subscribeWorkActivities(safeNpsn, (items) => {
      setActivities(items);
    });
    const unsubBeh = subscribeBehaviorAssessments(safeNpsn, (items) => {
      setBehaviorRecords(items);
    });
    const unsubReal = subscribeIndicatorRealizations(safeNpsn, (items) => {
      setIndicatorRealizations(items);
    });
    const unsubProfile = subscribeWorkPerformanceProfile(safeNpsn, profile, teachers, (cfg) => {
      setProfileSettings(cfg);
      setSettingsDraft(cfg);
      setItem1213Mode(cfg.item1213Mode || 'both');
    });
    return () => {
      unsubActs();
      unsubBeh();
      unsubReal();
      unsubProfile();
    };
  }, [hasAccess, safeNpsn, profile, teachers, behaviorRefreshTick, realRefreshTick]);

  useEffect(() => {
    if (!hasAccess) return;
    const unsubRenkin = subscribeRenkinIndicators(safeNpsn, selectedYear, (docData) => {
      setRenkinIndicators(docData.indicators);
      setItem1213Mode(docData.item1213Mode);
    });
    return () => unsubRenkin();
  }, [hasAccess, safeNpsn, selectedYear, realRefreshTick]);

  const activeIndicators = useMemo(
    () => filterActiveRenkinIndicators(renkinIndicators, item1213Mode),
    [renkinIndicators, item1213Mode]
  );

  // Ensure default dropdown selection is valid
  useEffect(() => {
    if (!formIndikator && activeIndicators.length > 0) {
      setFormIndikator(activeIndicators[0].title);
    }
  }, [activeIndicators, formIndikator]);

  // Calendar stats & monthly target minutes
  const monthCalendarStats = useMemo(
    () =>
      getMonthWorkCalendarStats({
        year: selectedYear,
        month: selectedMonth,
        kaldikDays,
        customHolidays: profileSettings.customHolidays,
        dailyEffectiveMinutes: profileSettings.dailyEffectiveMinutes || 300,
        includeSaturday: profileSettings.includeSaturday,
      }),
    [
      selectedYear,
      selectedMonth,
      kaldikDays,
      profileSettings.customHolidays,
      profileSettings.dailyEffectiveMinutes,
      profileSettings.includeSaturday,
    ]
  );

  const monthPrefix = `${selectedYear}-${String(selectedMonth).padStart(2, '0')}`;

  const monthActivities = useMemo(
    () => activities.filter((a) => a.date.startsWith(monthPrefix)),
    [activities, monthPrefix]
  );

  const activitiesByDate = useMemo(() => {
    const map = new Map<string, WorkActivityRecord[]>();
    monthActivities.forEach((act) => {
      const list = map.get(act.date) || [];
      list.push(act);
      map.set(act.date, list);
    });
    map.forEach((list) => list.sort((a, b) => a.jamMulai.localeCompare(b.jamMulai)));
    return map;
  }, [monthActivities]);

  const monthRecap = useMemo(() => {
    let totalMinutes = 0;
    let approvedCount = 0;
    let approvedMinutes = 0;
    let pendingCount = 0;
    let pendingMinutes = 0;
    let rejectedCount = 0;
    let rejectedMinutes = 0;
    let utamaMinutes = 0;
    let umumMinutes = 0;

    monthActivities.forEach((a) => {
      const mins = Number(a.waktuEfektif) || 0;
      if (a.statusValidasi !== 'Ditolak') {
        totalMinutes += mins;
      }
      if (a.jenis === 'Utama') utamaMinutes += mins;
      else umumMinutes += mins;

      if (a.statusValidasi === 'Disetujui') {
        approvedCount++;
        approvedMinutes += mins;
      } else if (a.statusValidasi === 'Ditolak') {
        rejectedCount++;
        rejectedMinutes += mins;
      } else {
        pendingCount++;
        pendingMinutes += mins;
      }
    });

    const targetMinutes = monthCalendarStats.monthlyTargetMinutes;
    const countedMinutes = targetMinutes > 0 ? Math.min(totalMinutes, targetMinutes) : 0;
    const progressPercent =
      targetMinutes > 0 ? Math.min(100, Math.round((countedMinutes / targetMinutes) * 100)) : 0;

    return {
      totalCount: monthActivities.length,
      totalMinutes,
      countedMinutes,
      targetMinutes,
      progressPercent,
      approvedCount,
      approvedMinutes,
      pendingCount,
      pendingMinutes,
      rejectedCount,
      rejectedMinutes,
      utamaMinutes,
      umumMinutes,
    };
  }, [monthActivities, monthCalendarStats.monthlyTargetMinutes]);

  const primaryEmployeeId = 'endi_soeprapto';
  const primaryEmployeeName = profileSettings.pegawaiNama || 'ENDI SOEPRAPTO';

  const primaryIndicatorRealizations = useMemo(
    () =>
      indicatorRealizations.filter((r) =>
        doesIndicatorRealizationBelongToTeacher(r, primaryEmployeeId, primaryEmployeeName)
      ),
    [indicatorRealizations, primaryEmployeeName]
  );

  const renkinProgressList = useMemo(
    () =>
      computeRenkinProgress({
        indicators: renkinIndicators,
        activities,
        year: selectedYear,
        month: selectedMonth,
        item1213Mode,
        realizations: primaryIndicatorRealizations,
      }),
    [
      renkinIndicators,
      activities,
      selectedYear,
      selectedMonth,
      item1213Mode,
      primaryIndicatorRealizations,
    ]
  );

  const yearlyMonthlyTrend = useMemo(
    () =>
      computeYearlyMonthlyTrend({
        year: selectedYear,
        activities,
        indicators: renkinIndicators,
        item1213Mode,
        kaldikDays,
        profileSettings,
        behaviorRecords,
        targetTeacherName: profileSettings.pegawaiNama || 'Endi Soeprapto',
        realizations: primaryIndicatorRealizations,
      }),
    [
      selectedYear,
      activities,
      renkinIndicators,
      item1213Mode,
      kaldikDays,
      profileSettings,
      behaviorRecords,
      primaryIndicatorRealizations,
    ]
  );

  const currentMonthTrendRow = useMemo(
    () => yearlyMonthlyTrend.find((r) => r.month === selectedMonth) || yearlyMonthlyTrend[0],
    [yearlyMonthlyTrend, selectedMonth]
  );

  const kepsekBehaviorTotalNilai = Math.max(
    0,
    Math.min(21, Number(currentMonthTrendRow?.behaviorRecord?.totalNilai) || 0)
  );

  const threePercentages = useMemo(
    () =>
      computeThreePerformancePercentages({
        jumlahNilaiPerilaku: kepsekBehaviorTotalNilai,
        renkinProgress: renkinProgressList,
        totalWaktuAktivitasMenit: monthRecap.totalMinutes,
        targetWaktuKinerjaBulanMenit: monthRecap.targetMinutes,
      }),
    [
      kepsekBehaviorTotalNilai,
      renkinProgressList,
      monthRecap.totalMinutes,
      monthRecap.targetMinutes,
    ]
  );

  // Indikator yang hanya dijadwalkan pada bulan terpilih (targetBulan > 0)
  const scheduledRenkinProgress = useMemo(
    () => renkinProgressList.filter((row) => row.targetBulan > 0),
    [renkinProgressList]
  );

  // Ringkasan Rekapitulasi Capaian Kinerja Tahunan
  const yearlyRecapTotals = useMemo(() => {
    const totalEffectiveWorkDays = yearlyMonthlyTrend.reduce(
      (acc, r) => acc + r.effectiveWorkDays,
      0
    );
    const totalTargetMinutes = yearlyMonthlyTrend.reduce((acc, r) => acc + r.targetMinutes, 0);
    const totalRealizedMinutes = yearlyMonthlyTrend.reduce(
      (acc, r) => acc + r.realizedMinutes,
      0
    );
    const minutesPercent =
      totalTargetMinutes > 0
        ? Math.min(100, Math.round((totalRealizedMinutes / totalTargetMinutes) * 100))
        : 0;

    const activeMonthsWithSchedule = yearlyMonthlyTrend.filter(
      (r) => r.scheduledIndicatorsCount > 0
    );
    const avgIndicatorPercent =
      activeMonthsWithSchedule.length > 0
        ? Math.round(
            activeMonthsWithSchedule.reduce((acc, r) => acc + r.indicatorPercent, 0) /
              activeMonthsWithSchedule.length
          )
        : 0;

    const assessedMonths = yearlyMonthlyTrend.filter((r) => Boolean(r.behaviorRecord));
    const avgBehaviorScore =
      assessedMonths.length > 0
        ? Number(
            (
              assessedMonths.reduce(
                (acc, r) => acc + (r.behaviorRecord?.rataRataNilai || 0),
                0
              ) / assessedMonths.length
            ).toFixed(2)
          )
        : 0;

    const annualHasilCategory = classifyWorkResultCategory(minutesPercent, avgIndicatorPercent);
    const annualBehaviorCategory =
      assessedMonths.length > 0
        ? avgBehaviorScore >= 2.5
          ? 'Di atas ekspektasi'
          : avgBehaviorScore >= 1.75
          ? 'Sesuai ekspektasi'
          : 'Di bawah ekspektasi'
        : undefined;

    const monthlyPredicates = yearlyMonthlyTrend
      .map((r) => r.periodicPredicate)
      .filter((p): p is NonNullable<typeof p> => Boolean(p));
    const annualFromMonthly = computeAnnualPredicateFromMonthlyPredicates(monthlyPredicates);
    const annualPredicate = annualFromMonthly.predicate;

    return {
      totalEffectiveWorkDays,
      totalTargetMinutes,
      totalRealizedMinutes,
      minutesPercent,
      avgIndicatorPercent,
      assessedMonthsCount: assessedMonths.length,
      avgBehaviorScore,
      annualHasilCategory,
      annualBehaviorCategory,
      annualPredicate,
      annualPredicateAvgScore: annualFromMonthly.averageScore,
    };
  }, [yearlyMonthlyTrend]);

  // Daftar aktivitas terfilter untuk Validasi Kinerja & Aktivitas (Kepala Sekolah)
  const filteredValidationActivities = useMemo(() => {
    const q = valSearch.trim().toLowerCase();
    return monthActivities
      .filter((a) => {
        if (valStatusFilter !== 'Semua' && a.statusValidasi !== valStatusFilter) return false;
        if (!q) return true;
        return (
          a.aktivitas.toLowerCase().includes(q) ||
          a.indikatorKinerja.toLowerCase().includes(q) ||
          (a.keterangan || '').toLowerCase().includes(q) ||
          (a.pegawaiNama || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.date.localeCompare(a.date) || a.jamMulai.localeCompare(b.jamMulai));
  }, [monthActivities, valStatusFilter, valSearch]);

  // Roster guru untuk Penilaian Perilaku (Kepala Sekolah)
  const behaviorRosterRows = useMemo(() => {
    const unitName = (profileSettings.unitKerja || profile?.name || 'SDN RAWA BADAK UTARA 21').toUpperCase();
    const list: Array<{
      teacherId: string;
      nrk: string;
      nama: string;
      jabatan: string;
      unitKerja: string;
      assessment?: BehaviorAssessmentRecord;
    }> = [];

    const nonKepsekTeachers = teachers.filter((t) => {
      const pen = (t.penugasan || '').toLowerCase();
      return !pen.includes('kepala sekolah') && !pen.includes('kepsek');
    });

    const hasEndiInTeachers = nonKepsekTeachers.some((t) =>
      (t.nama || '').toLowerCase().includes('endi soeprapto')
    );

    const sourceList = [...nonKepsekTeachers];
    if (!hasEndiInTeachers) {
      sourceList.unshift({
        id: 'endi_soeprapto',
        nama: profileSettings.pegawaiNama || 'ENDI SOEPRAPTO',
        statusPegawai: 'PPPK',
        nip: profileSettings.pegawaiNip || '204043',
        tempatLahir: '',
        tanggalLahir: '',
        tmtPertama: '',
        statusPernikahan: 'Menikah',
        penugasan: profileSettings.pegawaiJabatan || 'GURU AHLI PERTAMA',
        username: 'endi.soeprapto',
        password: '',
        fotoUrl: '',
      });
    }

    sourceList.forEach((t, idx) => {
      const tKey = (t.id || t.nama || `guru_${idx}`).toLowerCase().replace(/[^a-z0-9]/g, '_');
      const matchedAssessment = behaviorRecords.find(
        (b) =>
          b.year === selectedYear &&
          b.month === selectedMonth &&
          (b.teacherId === t.id ||
            b.teacherName.trim().toLowerCase() === t.nama.trim().toLowerCase())
      );
      list.push({
        teacherId: t.id || tKey,
        nrk: t.nip || t.nuptk || '-',
        nama: t.nama,
        jabatan: (t.jenisPtk || t.penugasan || 'GURU AHLI PERTAMA').toUpperCase(),
        unitKerja: unitName,
        assessment: matchedAssessment,
      });
    });

    const q = behaviorSearch.trim().toLowerCase();
    return list.filter((row) => {
      if (behaviorStatusFilter === 'belum' && row.assessment) return false;
      if (behaviorStatusFilter === 'sudah' && !row.assessment) return false;
      if (!q) return true;
      return (
        row.nama.toLowerCase().includes(q) ||
        row.nrk.toLowerCase().includes(q) ||
        row.jabatan.toLowerCase().includes(q)
      );
    });
  }, [
    teachers,
    profile?.name,
    profileSettings.unitKerja,
    profileSettings.pegawaiNama,
    profileSettings.pegawaiNip,
    profileSettings.pegawaiJabatan,
    behaviorRecords,
    selectedYear,
    selectedMonth,
    behaviorSearch,
    behaviorStatusFilter,
  ]);

  const displayedBehaviorRows = useMemo(() => {
    if (behaviorPageSize <= 0) return behaviorRosterRows;
    return behaviorRosterRows.slice(0, behaviorPageSize);
  }, [behaviorRosterRows, behaviorPageSize]);

  const behaviorModalSummary = useMemo(
    () => computeBehaviorSummary(behaviorDraftRatings),
    [behaviorDraftRatings]
  );

  // Roster Validasi Realisasi Rencana Kinerja (Kepala Sekolah)
  const renkinValidationRosterAll = useMemo(() => {
    const unitName = (
      profileSettings.unitKerja ||
      profile?.name ||
      'SEKOLAH DASAR NEGERI RAWA BADAK UTARA 21'
    ).toUpperCase();
    const list: Array<{
      teacherId: string;
      nrk: string;
      nama: string;
      jabatan: string;
      unitKerja: string;
      targetedItems: Array<{
        indicator: RenkinIndicatorItem;
        targetBulan: number;
        realization?: IndicatorRealizationRecord;
      }>;
      jumlahTarget: number;
      sudahInputRealisasi: number;
      belumDivalidasi: number;
      sudahDivalidasi: number;
    }> = [];

    const nonKepsekTeachers = teachers.filter((t) => {
      const pen = (t.penugasan || '').toLowerCase();
      return !pen.includes('kepala sekolah') && !pen.includes('kepsek');
    });

    const hasEndiInTeachers = nonKepsekTeachers.some((t) =>
      (t.nama || '').toLowerCase().includes('endi soeprapto')
    );

    const sourceList = [...nonKepsekTeachers];
    if (!hasEndiInTeachers) {
      sourceList.unshift({
        id: 'endi_soeprapto',
        nama: profileSettings.pegawaiNama || 'ENDI SOEPRAPTO',
        statusPegawai: 'PPPK',
        nip: profileSettings.pegawaiNip || '204043',
        tempatLahir: '',
        tanggalLahir: '',
        tmtPertama: '',
        statusPernikahan: 'Menikah',
        penugasan: profileSettings.pegawaiJabatan || 'GURU AHLI PERTAMA',
        username: 'endi.soeprapto',
        password: '',
        fotoUrl: '',
      });
    }

    sourceList.forEach((t, idx) => {
      const tKey = (t.id || t.nama || `guru_${idx}`).toLowerCase().replace(/[^a-z0-9]/g, '_');
      const teacherId = t.id || tKey;
      const jabatanUpper = (t.jenisPtk || t.penugasan || 'GURU AHLI PERTAMA').toUpperCase();
      const jabLower = jabatanUpper.toLowerCase();
      const roleIndicators =
        jabLower.includes('tata usaha') ||
        jabLower.includes('operator') ||
        jabLower.includes('administrasi')
          ? filterActiveRenkinIndicators(
              getDefaultRenkinIndicators(selectedYear, 'tata_usaha'),
              item1213Mode
            )
          : activeIndicators;

      const targetedItems = roleIndicators
        .map((ind) => {
          const tBulan = Number(ind.targetBulanan?.[selectedMonth - 1] ?? 0);
          if (tBulan <= 0) return null;
          const matchedReal = indicatorRealizations.find(
            (r) =>
              r.year === selectedYear &&
              r.month === selectedMonth &&
              doesIndicatorRealizationBelongToTeacher(r, teacherId, t.nama) &&
              doesIndicatorRealizationMatch(r, ind)
          );
          return {
            indicator: ind,
            targetBulan: tBulan,
            realization: matchedReal,
          };
        })
        .filter((x): x is NonNullable<typeof x> => Boolean(x));

      const jumlahTarget = targetedItems.length;
      const sudahInputRealisasi = targetedItems.filter((item) => Boolean(item.realization)).length;
      const sudahDivalidasi = targetedItems.filter((item) =>
        Boolean(item.realization?.kepsekVerified)
      ).length;
      const belumDivalidasi = Math.max(0, jumlahTarget - sudahDivalidasi);

      list.push({
        teacherId,
        nrk: t.nip || t.nuptk || (t.nama.toLowerCase().includes('endi') ? '204043' : '-'),
        nama: t.nama,
        jabatan: jabatanUpper,
        unitKerja: unitName,
        targetedItems,
        jumlahTarget,
        sudahInputRealisasi,
        belumDivalidasi,
        sudahDivalidasi,
      });
    });

    return list;
  }, [
    teachers,
    profile?.name,
    profileSettings.unitKerja,
    profileSettings.pegawaiNama,
    profileSettings.pegawaiNip,
    profileSettings.pegawaiJabatan,
    activeIndicators,
    item1213Mode,
    indicatorRealizations,
    selectedYear,
    selectedMonth,
  ]);

  const filteredRenkinValidationRows = useMemo(() => {
    const q = renkinValSearch.trim().toLowerCase();
    const filtered = renkinValidationRosterAll.filter((row) => {
      if (renkinValFilterMode === 'belum' && row.belumDivalidasi === 0) return false;
      if (
        renkinValFilterMode === 'sudah' &&
        (row.jumlahTarget === 0 || row.belumDivalidasi > 0)
      ) {
        return false;
      }
      if (!q) return true;
      return (
        row.nama.toLowerCase().includes(q) ||
        row.nrk.toLowerCase().includes(q) ||
        row.jabatan.toLowerCase().includes(q) ||
        row.unitKerja.toLowerCase().includes(q)
      );
    });

    if (renkinValSortField === 'nrk') {
      return [...filtered].sort((a, b) =>
        renkinValSortDir === 'asc'
          ? a.nrk.localeCompare(b.nrk, undefined, { numeric: true })
          : b.nrk.localeCompare(a.nrk, undefined, { numeric: true })
      );
    }
    if (renkinValSortField === 'nama') {
      return [...filtered].sort((a, b) =>
        renkinValSortDir === 'asc' ? a.nama.localeCompare(b.nama) : b.nama.localeCompare(a.nama)
      );
    }
    return filtered;
  }, [
    renkinValidationRosterAll,
    renkinValSearch,
    renkinValFilterMode,
    renkinValSortField,
    renkinValSortDir,
  ]);

  const displayedRenkinValidationRows = useMemo(() => {
    if (renkinValPageSize <= 0) return filteredRenkinValidationRows;
    return filteredRenkinValidationRows.slice(0, renkinValPageSize);
  }, [filteredRenkinValidationRows, renkinValPageSize]);

  const selectedRenkinValTeacher = useMemo(() => {
    if (!selectedRenkinValTeacherId) return null;
    return (
      renkinValidationRosterAll.find((r) => r.teacherId === selectedRenkinValTeacherId) || null
    );
  }, [renkinValidationRosterAll, selectedRenkinValTeacherId]);

  const openKepsekValidasiModal = (params: {
    teacherId: string;
    teacherName: string;
    nrk: string;
    indicator: RenkinIndicatorItem;
    targetBulan: number;
    existing?: IndicatorRealizationRecord;
  }) => {
    const { existing, targetBulan } = params;
    const defaultScore =
      existing?.kepsekVerified && existing?.kepsekRealisasi !== undefined
        ? String(existing.kepsekRealisasi)
        : existing
        ? String(existing.realisasi)
        : String(targetBulan);
    const defaultNote = existing?.kepsekNote || 'Dilaksanakan.';
    setValidasiFormTarget(params);
    setValidasiFormScore(defaultScore);
    setValidasiFormNote(defaultNote);
  };

  const handleSaveKepsekValidasiSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validasiFormTarget) return;
    const parsedNum = Number(validasiFormScore);
    if (validasiFormScore.trim() === '' || !Number.isFinite(parsedNum) || parsedNum < 0) {
      showToast('Masukkan angka Validasi Atasan yang valid (>= 0).', 'error');
      return;
    }

    const { teacherId, teacherName, indicator, targetBulan, existing } = validasiFormTarget;
    const docId =
      existing?.id ||
      buildIndicatorRealizationDocId(selectedYear, selectedMonth, indicator.id, teacherId);
    const nowIso = new Date().toISOString();

    setIsSavingKepsekValidasi(true);
    try {
      const saved = await saveIndicatorRealization(safeNpsn, {
        id: docId,
        npsn: safeNpsn,
        year: selectedYear,
        month: selectedMonth,
        teacherId,
        teacherName,
        indicatorId: indicator.id,
        indicatorTitle: indicator.title,
        targetBulan,
        realisasi: existing ? Number(existing.realisasi) : 0,
        keterangan: existing?.keterangan || '',
        kepsekVerified: true,
        kepsekRealisasi: parsedNum,
        kepsekVerifiedAt: nowIso,
        kepsekVerifiedBy: activeUser.name || profileSettings.penilaiNama || 'Kepala Sekolah',
        kepsekNote: validasiFormNote.trim() || 'Dilaksanakan.',
        updatedAt: nowIso,
        updatedBy: existing?.updatedBy || teacherName,
      });
      setIndicatorRealizations((prev) => {
        const rest = prev.filter((x) => x.id !== saved.id);
        return [saved, ...rest];
      });
      showToast(
        `Validasi "${indicator.title}" untuk ${teacherName} (${INDONESIAN_MONTH_NAMES[selectedMonth - 1]} ${selectedYear}) berhasil disimpan.`,
        'success'
      );
      setValidasiFormTarget(null);
    } catch (err) {
      console.error('Gagal menyimpan validasi realisasi Kepsek:', err);
      showToast('Gagal menyimpan validasi realisasi rencana kinerja.', 'error');
    } finally {
      setIsSavingKepsekValidasi(false);
    }
  };

  // Realisasi Indikator Kinerja helpers & handlers
  const filteredRealizationRows = useMemo(() => {
    const q = realSearch.trim().toLowerCase();
    const anyFilterActive = realFilterBelum || realFilterSudah || realFilterKepsek;
    return renkinProgressList.filter((row) => {
      if (q && !row.indicator.title.toLowerCase().includes(q)) return false;
      if (!anyFilterActive) return true;

      const monthlyTargets =
        Array.isArray(row.indicator.targetBulanan) && row.indicator.targetBulanan.length === 12
          ? row.indicator.targetBulanan
          : Array(12).fill(0);
      const yearMatches = primaryIndicatorRealizations.filter(
        (r) => r.year === selectedYear && doesIndicatorRealizationMatch(r, row.indicator)
      );

      let hasPink = false;
      let hasYellow = false;
      let hasGreen = false;

      for (let mNum = 1; mNum <= 12; mNum++) {
        const mTarget = Number(monthlyTargets[mNum - 1] || 0);
        if (mTarget <= 0) continue;
        const savedM = yearMatches.find((r) => r.month === mNum);
        if (!savedM) {
          hasPink = true;
        } else if (savedM.kepsekVerified) {
          hasGreen = true;
        } else {
          hasYellow = true;
        }
      }

      if (realFilterBelum && hasPink) return true;
      if (realFilterSudah && hasYellow) return true;
      if (realFilterKepsek && hasGreen) return true;
      return false;
    });
  }, [
    renkinProgressList,
    realSearch,
    primaryIndicatorRealizations,
    selectedYear,
    realFilterBelum,
    realFilterSudah,
    realFilterKepsek,
  ]);

  const openRealizationModal = (ind: RenkinIndicatorItem, monthNum?: number) => {
    const monthlyTargets =
      Array.isArray(ind.targetBulanan) && ind.targetBulanan.length === 12
        ? ind.targetBulanan
        : Array(12).fill(0);

    const isMonthEditable = (m: number) => {
      if (Number(monthlyTargets[m - 1] || 0) <= 0) return false;
      const rec = primaryIndicatorRealizations.find(
        (r) => r.year === selectedYear && r.month === m && doesIndicatorRealizationMatch(r, ind)
      );
      return !rec?.kepsekVerified;
    };

    if (monthNum !== undefined) {
      const targetVal = Number(monthlyTargets[monthNum - 1] || 0);
      if (targetVal <= 0) {
        showToast(
          `${INDONESIAN_MONTH_NAMES[monthNum - 1]} tidak memiliki target kinerja untuk indikator ini.`,
          'error'
        );
        return;
      }
      const existingCheck = primaryIndicatorRealizations.find(
        (r) =>
          r.year === selectedYear &&
          r.month === monthNum &&
          doesIndicatorRealizationMatch(r, ind)
      );
      if (existingCheck?.kepsekVerified) {
        showToast(
          `Realisasi ${INDONESIAN_MONTH_NAMES[monthNum - 1]} sudah dinilai/direalisasi Kepala Sekolah dan terkunci.`,
          'error'
        );
        return;
      }
    }

    const defaultMonth =
      monthNum ||
      (() => {
        if (isMonthEditable(selectedMonth)) return selectedMonth;
        for (let m = 1; m <= 12; m++) {
          if (isMonthEditable(m)) return m;
        }
        return -1;
      })();

    if (defaultMonth === -1) {
      const hasAnyTarget = monthlyTargets.some((v) => Number(v) > 0);
      showToast(
        hasAnyTarget
          ? 'Seluruh bulan bertarget pada indikator ini sudah selesai dinilai oleh Kepala Sekolah.'
          : 'Indikator ini tidak memiliki target kinerja bulanan.',
        'error'
      );
      return;
    }

    const existing = primaryIndicatorRealizations.find(
      (r) =>
        r.year === selectedYear &&
        r.month === defaultMonth &&
        doesIndicatorRealizationMatch(r, ind)
    );
    setRealModalIndicator(ind);
    setRealModalMonth(defaultMonth);
    setRealModalValue(existing ? String(existing.realisasi) : '');
    setRealModalNote(existing?.keterangan || '');
    setRealModalSaveAsKepsek(isKepsekActor);
  };

  const handleRealizationMonthChange = (newMonthVal: number | '') => {
    setRealModalMonth(newMonthVal);
    if (!realModalIndicator || newMonthVal === '') return;
    const existing = primaryIndicatorRealizations.find(
      (r) =>
        r.year === selectedYear &&
        r.month === newMonthVal &&
        doesIndicatorRealizationMatch(r, realModalIndicator)
    );
    setRealModalValue(existing ? String(existing.realisasi) : '');
    setRealModalNote(existing?.keterangan || '');
  };

  const handleSaveIndicatorRealizationSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!realModalIndicator || realModalMonth === '') {
      showToast('Pilih bulan terlebih dahulu.', 'error');
      return;
    }
    const monthNum = Number(realModalMonth);
    const targetBulanVal = Number(realModalIndicator.targetBulanan?.[monthNum - 1] ?? 0);
    if (targetBulanVal <= 0) {
      showToast(
        `Bulan ${INDONESIAN_MONTH_NAMES[monthNum - 1]} tidak memiliki target kinerja.`,
        'error'
      );
      return;
    }
    const existing = primaryIndicatorRealizations.find(
      (r) =>
        r.year === selectedYear &&
        r.month === monthNum &&
        doesIndicatorRealizationMatch(r, realModalIndicator)
    );
    if (existing?.kepsekVerified) {
      showToast(
        `Realisasi bulan ${INDONESIAN_MONTH_NAMES[monthNum - 1]} sudah selesai dinilai Kepala Sekolah dan tidak dapat diubah.`,
        'error'
      );
      return;
    }

    const parsedNum = Number(realModalValue);
    if (realModalValue.trim() === '' || !Number.isFinite(parsedNum) || parsedNum < 0) {
      showToast('Masukkan angka realisasi yang valid (>= 0).', 'error');
      return;
    }
    const docId =
      existing?.id ||
      buildIndicatorRealizationDocId(
        selectedYear,
        monthNum,
        realModalIndicator.id,
        primaryEmployeeId
      );

    const finalizeAsKepsek = isKepsekActor || (isAdminActor && realModalSaveAsKepsek);
    const nowIso = new Date().toISOString();

    setIsSavingRealization(true);
    try {
      const saved = await saveIndicatorRealization(safeNpsn, {
        id: docId,
        npsn: safeNpsn,
        year: selectedYear,
        month: monthNum,
        teacherId: existing?.teacherId || primaryEmployeeId,
        teacherName: existing?.teacherName || primaryEmployeeName,
        indicatorId: realModalIndicator.id,
        indicatorTitle: realModalIndicator.title,
        targetBulan: targetBulanVal,
        realisasi: parsedNum,
        keterangan: realModalNote.trim() || existing?.keterangan || '',
        kepsekVerified: finalizeAsKepsek,
        ...(finalizeAsKepsek
          ? {
              kepsekRealisasi: parsedNum,
              kepsekVerifiedAt: nowIso,
              kepsekVerifiedBy:
                activeUser.name || profileSettings.penilaiNama || 'Kepala Sekolah',
              kepsekNote: realModalNote.trim() || existing?.keterangan || '',
            }
          : {}),
        updatedAt: nowIso,
        updatedBy: activeUser.name || activeUser.username || 'Endi Soeprapto',
      });
      setIndicatorRealizations((prev) => {
        const rest = prev.filter((x) => x.id !== saved.id);
        return [saved, ...rest];
      });
      showToast(
        finalizeAsKepsek
          ? `Realisasi ${realModalIndicator.title} (${INDONESIAN_MONTH_NAMES[monthNum - 1]} ${selectedYear}) telah disahkan Kepala Sekolah (Selesai Dinilai).`
          : `Realisasi pegawai ${realModalIndicator.title} (${INDONESIAN_MONTH_NAMES[monthNum - 1]} ${selectedYear}) berhasil disimpan.`,
        'success'
      );
      setRealModalIndicator(null);
    } catch (err) {
      console.error('Gagal menyimpan realisasi indikator:', err);
      showToast('Gagal menyimpan realisasi indikator ke Cloud Firestore.', 'error');
    } finally {
      setIsSavingRealization(false);
    }
  };

  const handleKepsekVerifyRealizationRecord = async (
    ind: RenkinIndicatorItem,
    monthNum: number,
    existing?: IndicatorRealizationRecord
  ) => {
    if (!isKepsekActor && !isAdminActor) return;
    const targetBulanVal = Number(ind.targetBulanan?.[monthNum - 1] ?? 0);
    if (targetBulanVal <= 0) return;
    if (existing?.kepsekVerified) return;

    const docId =
      existing?.id ||
      buildIndicatorRealizationDocId(selectedYear, monthNum, ind.id, primaryEmployeeId);
    const nowIso = new Date().toISOString();
    const realVal = existing ? Number(existing.realisasi) : targetBulanVal;

    try {
      const saved = await saveIndicatorRealization(safeNpsn, {
        id: docId,
        npsn: safeNpsn,
        year: selectedYear,
        month: monthNum,
        teacherId: existing?.teacherId || primaryEmployeeId,
        teacherName: existing?.teacherName || primaryEmployeeName,
        indicatorId: ind.id,
        indicatorTitle: ind.title,
        targetBulan: targetBulanVal,
        realisasi: realVal,
        keterangan: existing?.keterangan || 'Disahkan oleh Kepala Sekolah',
        kepsekVerified: true,
        kepsekRealisasi: realVal,
        kepsekVerifiedAt: nowIso,
        kepsekVerifiedBy: activeUser.name || profileSettings.penilaiNama || 'Kepala Sekolah',
        kepsekNote: existing?.keterangan || 'Selesai dinilai Kepala Sekolah',
        updatedAt: nowIso,
        updatedBy: activeUser.name || activeUser.username || 'Kepala Sekolah',
      });
      setIndicatorRealizations((prev) => {
        const rest = prev.filter((x) => x.id !== saved.id);
        return [saved, ...rest];
      });
      showToast(
        `Realisasi ${INDONESIAN_MONTH_NAMES[monthNum - 1]} ${selectedYear} selesai dinilai Kepala Sekolah.`,
        'success'
      );
    } catch (err) {
      console.error('Gagal mengesahkan realisasi indikator oleh Kepsek:', err);
      showToast('Gagal menyimpan pengesahan Kepala Sekolah.', 'error');
    }
  };

  const handleDeleteIndicatorRealizationRecord = async (docId: string) => {
    const existing = indicatorRealizations.find((x) => x.id === docId);
    if (existing?.kepsekVerified) {
      showToast('Realisasi yang sudah disahkan Kepala Sekolah tidak dapat dihapus.', 'error');
      return;
    }
    try {
      await deleteIndicatorRealization(safeNpsn, docId);
      setIndicatorRealizations((prev) => prev.filter((x) => x.id !== docId));
      showToast('Catatan realisasi berhasil dihapus.', 'success');
    } catch (err) {
      console.error('Gagal menghapus realisasi indikator:', err);
      showToast('Gagal menghapus realisasi indikator.', 'error');
    }
  };

  // Month Navigation
  const handlePrevMonth = () => {
    if (selectedMonth === 1) {
      setSelectedYear((y) => y - 1);
      setSelectedMonth(12);
    } else {
      setSelectedMonth((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (selectedMonth === 12) {
      setSelectedYear((y) => y + 1);
      setSelectedMonth(1);
    } else {
      setSelectedMonth((m) => m + 1);
    }
  };

  const handleGoCurrentMonth = () => {
    const m = todayStr.match(/^(\d{4})-(\d{2})/);
    if (m) {
      setSelectedYear(Number(m[1]));
      setSelectedMonth(Number(m[2]));
    }
  };

  // Drawer helpers
  const openAddDrawerForDate = (dateStr: string) => {
    setEditingActivityId(null);
    setFormJenis('Utama');
    setFormDate(dateStr);
    setFormJamMulai('07:00');
    setFormJamSelesai('12:00');
    setFormWaktuEfektif(300);
    setFormIndikator(activeIndicators[0]?.title || '');
    setFormAktivitas('');
    setFormVolume(1);
    setFormSatuanVolume('Dokumen');
    setFormKeterangan('');
    setFormStatus('Belum validasi');
    setIsDrawerOpen(true);
  };

  const openEditDrawer = (act: WorkActivityRecord) => {
    setEditingActivityId(act.id);
    setFormJenis(act.jenis);
    setFormDate(act.date);
    setFormJamMulai(act.jamMulai);
    setFormJamSelesai(act.jamSelesai);
    setFormWaktuEfektif(act.waktuEfektif);
    setFormIndikator(act.indikatorKinerja || activeIndicators[0]?.title || '');
    setFormAktivitas(act.aktivitas);
    setFormVolume(act.volume || 1);
    setFormSatuanVolume(act.satuanVolume || 'Dokumen');
    setFormKeterangan(act.keterangan || '');
    setFormStatus(act.statusValidasi);
    setIsDrawerOpen(true);
  };

  const handleTimeChange = (start: string, end: string) => {
    setFormJamMulai(start);
    setFormJamSelesai(end);
    const calc = calculateEffectiveMinutes(start, end);
    if (calc > 0) {
      setFormWaktuEfektif(calc);
    }
  };

  const handleSaveActivityForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formAktivitas.trim()) {
      showToast('Nama aktivitas wajib diisi.', 'error');
      return;
    }
    if (!formDate) {
      showToast('Tanggal wajib diisi.', 'error');
      return;
    }
    const matchedInd = renkinIndicators.find(
      (i) => i.title.toLowerCase() === formIndikator.trim().toLowerCase()
    );
    const nowIso = new Date().toISOString();
    const recordId =
      editingActivityId ||
      `act_${formDate.replace(/-/g, '')}_${Date.now().toString(36)}`;
    const existing = editingActivityId
      ? activities.find((a) => a.id === editingActivityId)
      : undefined;

    const payload: WorkActivityRecord = {
      id: recordId,
      npsn: safeNpsn,
      date: formDate,
      jenis: formJenis,
      jamMulai: formJamMulai,
      jamSelesai: formJamSelesai,
      waktuEfektif: Math.max(1, Number(formWaktuEfektif) || 0),
      indikatorId: matchedInd?.id,
      indikatorKinerja:
        formJenis === 'Umum'
          ? formIndikator.trim()
          : formIndikator.trim() || 'Tugas Pokok Guru Kelas',
      aktivitas: formAktivitas.trim(),
      keterangan: formKeterangan.trim(),
      volume: Math.max(1, Number(formVolume) || 1),
      satuanVolume: formSatuanVolume.trim() || 'Dokumen',
      statusValidasi: formStatus,
      kode:
        existing?.kode ||
        `EK-${formDate.replace(/-/g, '')}-${formJamMulai.replace(':', '')}-${recordId.slice(-4).toUpperCase()}`,
      pegawaiNama: profileSettings.pegawaiNama,
      pegawaiNip: profileSettings.pegawaiNip,
      createdBy: activeUser.name || activeUser.username,
      createdAt: existing?.createdAt || nowIso,
      updatedAt: nowIso,
    };

    setIsSavingActivity(true);
    try {
      await saveWorkActivity(safeNpsn, payload);
      showToast(
        editingActivityId
          ? 'Aktivitas kinerja berhasil diperbarui!'
          : 'Aktivitas kinerja baru berhasil disimpan!',
        'success'
      );
      setIsDrawerOpen(false);
    } catch (err) {
      console.error('Gagal menyimpan aktivitas kinerja:', err);
      showToast('Gagal menyimpan aktivitas ke Cloud Firestore.', 'error');
    } finally {
      setIsSavingActivity(false);
    }
  };

  const handleQuickStatusUpdate = async (
    act: WorkActivityRecord,
    nextStatus: WorkActivityValidationStatus
  ) => {
    try {
      await saveWorkActivity(safeNpsn, {
        ...act,
        statusValidasi: nextStatus,
        updatedAt: new Date().toISOString(),
      });
      showToast(`Status aktivitas diubah menjadi "${nextStatus}".`, 'success');
    } catch {
      showToast('Gagal memperbarui status validasi.', 'error');
    }
  };

  const handleBulkValidateActivities = async (
    nextStatus: WorkActivityValidationStatus,
    targetIds?: string[]
  ) => {
    const idsToUpdate = targetIds || selectedValidationIds;
    if (idsToUpdate.length === 0) {
      showToast('Pilih minimal satu aktivitas untuk divalidasi.', 'error');
      return;
    }
    const idSet = new Set(idsToUpdate);
    const nowIso = new Date().toISOString();
    const targetRecords = monthActivities
      .filter((a) => idSet.has(a.id))
      .map((a) => ({
        ...a,
        statusValidasi: nextStatus,
        updatedAt: nowIso,
      }));
    if (targetRecords.length === 0) return;

    setIsBulkValidating(true);
    try {
      const count = await saveWorkActivitiesBatch(safeNpsn, targetRecords);
      setSelectedValidationIds([]);
      showToast(`${count} aktivitas berhasil diubah menjadi "${nextStatus}".`, 'success');
    } catch {
      showToast('Gagal memvalidasi aktivitas secara massal.', 'error');
    } finally {
      setIsBulkValidating(false);
    }
  };

  const handleDeleteActivity = async (activityId: string) => {
    try {
      await deleteWorkActivity(safeNpsn, activityId);
      setConfirmDeleteId(null);
      showToast('Aktivitas kinerja berhasil dihapus.', 'success');
    } catch {
      showToast('Gagal menghapus aktivitas kinerja.', 'error');
    }
  };

  // Backup month Excel
  const handleBackupMonth = () => {
    try {
      exportWorkActivitiesToExcel({
        activities: monthActivities,
        profileSettings,
        year: selectedYear,
        month: selectedMonth,
      });
      showToast(
        `Cadangan Excel aktivitas ${INDONESIAN_MONTH_NAMES[selectedMonth - 1]} ${selectedYear} berhasil diunduh!`,
        'success'
      );
    } catch {
      showToast('Gagal membuat file cadangan Excel.', 'error');
    }
  };

  // Update Item 12 & 13 selection
  const handleChangeItem1213Mode = async (mode: RenkinItem1213Mode) => {
    setItem1213Mode(mode);
    const updatedProfile = { ...profileSettings, item1213Mode: mode };
    setProfileSettings(updatedProfile);
    setSettingsDraft(updatedProfile);
    try {
      await saveRenkinIndicatorsForYear({
        npsn: safeNpsn,
        year: selectedYear,
        indicators: renkinIndicators,
        item1213Mode: mode,
        updatedBy: activeUser.name || activeUser.username,
      });
      await saveWorkPerformanceProfile(safeNpsn, updatedProfile, activeUser.name || activeUser.username);
      showToast('Pilihan Indikator Item 12 & 13 berhasil disimpan & disinkronkan!', 'success');
    } catch {
      showToast('Gagal menyimpan pilihan Item 12 & 13 ke Firestore.', 'error');
    }
  };

  // Add manual Renkin indicator
  const handleAddRenkinIndicator = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRenkinTitle.trim()) {
      showToast('Nama indikator rencana kinerja wajib diisi.', 'error');
      return;
    }
    const nextNum =
      renkinIndicators.reduce((max, i) => Math.max(max, i.itemNumber), 0) + 1;
    const newItem: RenkinIndicatorItem = {
      id: `renkin_${selectedYear}_custom_${Date.now().toString(36)}`,
      itemNumber: nextNum,
      title: newRenkinTitle.trim(),
      targetTahunan: Math.max(1, Number(newRenkinTargetYear) || 12),
      targetBulanan: Array(12).fill(Math.max(1, Number(newRenkinTargetMonth) || 1)),
      realizationMode: newRenkinMode,
      satuan: newRenkinSatuan.trim() || 'Dokumen',
      active: true,
      isDefault: false,
      source: 'manual',
      updatedAt: new Date().toISOString(),
    };
    const nextList = [...renkinIndicators, newItem];
    try {
      await saveRenkinIndicatorsForYear({
        npsn: safeNpsn,
        year: selectedYear,
        indicators: nextList,
        item1213Mode,
        updatedBy: activeUser.name || activeUser.username,
      });
      setRenkinIndicators(nextList);
      setNewRenkinTitle('');
      setIsAddRenkinOpen(false);
      showToast('Indikator Rencana Kinerja baru berhasil ditambahkan!', 'success');
    } catch {
      showToast('Gagal menyimpan indikator baru.', 'error');
    }
  };

  const handleToggleIndicatorActive = async (indId: string) => {
    const nextList = renkinIndicators.map((i) =>
      i.id === indId ? { ...i, active: !i.active, updatedAt: new Date().toISOString() } : i
    );
    try {
      await saveRenkinIndicatorsForYear({
        npsn: safeNpsn,
        year: selectedYear,
        indicators: nextList,
        item1213Mode,
        updatedBy: activeUser.name || activeUser.username,
      });
      setRenkinIndicators(nextList);
    } catch {
      showToast('Gagal memperbarui status indikator.', 'error');
    }
  };

  // Penyesuaian Jadwal Bulan Pengerjaan Indikator (Jan–Des)
  const persistRenkinList = async (nextList: RenkinIndicatorItem[], toastText?: string) => {
    setIsSavingRenkinSchedule(true);
    try {
      await saveRenkinIndicatorsForYear({
        npsn: safeNpsn,
        year: selectedYear,
        indicators: nextList,
        item1213Mode,
        updatedBy: activeUser.name || activeUser.username,
      });
      setRenkinIndicators(nextList);
      if (toastText) showToast(toastText, 'success');
    } catch {
      showToast('Gagal menyimpan jadwal bulan indikator ke Cloud Firestore.', 'error');
    } finally {
      setIsSavingRenkinSchedule(false);
    }
  };

  const handleToggleIndicatorMonth = async (indId: string, monthIndex0To11: number) => {
    const nowIso = new Date().toISOString();
    const nextList = renkinIndicators.map((ind) => {
      if (ind.id !== indId) return ind;
      const baseMonths =
        Array.isArray(ind.targetBulanan) && ind.targetBulanan.length === 12
          ? [...ind.targetBulanan]
          : Array(12).fill(0);
      baseMonths[monthIndex0To11] = baseMonths[monthIndex0To11] > 0 ? 0 : 1;
      const sumActive = baseMonths.reduce((a, b) => a + (Number(b) || 0), 0);
      const nextTargetTahunan =
        ind.realizationMode === 'ABSOLUT'
          ? Math.max(1, ind.targetTahunan || 1)
          : Math.max(1, sumActive);
      return {
        ...ind,
        targetBulanan: baseMonths,
        targetTahunan: nextTargetTahunan,
        updatedAt: nowIso,
      };
    });
    await persistRenkinList(nextList);
  };

  const handleSetIndicatorMonthValue = async (
    indId: string,
    monthIndex0To11: number,
    value: number
  ) => {
    const cleanVal = Math.max(0, Math.round(value) || 0);
    const nowIso = new Date().toISOString();
    const nextList = renkinIndicators.map((ind) => {
      if (ind.id !== indId) return ind;
      const baseMonths =
        Array.isArray(ind.targetBulanan) && ind.targetBulanan.length === 12
          ? [...ind.targetBulanan]
          : Array(12).fill(0);
      baseMonths[monthIndex0To11] = cleanVal;
      const sumActive = baseMonths.reduce((a, b) => a + (Number(b) || 0), 0);
      return {
        ...ind,
        targetBulanan: baseMonths,
        targetTahunan:
          ind.realizationMode === 'ABSOLUT'
            ? Math.max(1, ind.targetTahunan || 1)
            : Math.max(1, sumActive),
        updatedAt: nowIso,
      };
    });
    await persistRenkinList(nextList);
  };

  const handleApplyIndicatorMonthPreset = async (
    indId: string,
    preset: 'all' | 'sem1' | 'sem2' | 'awal_sem' | 'akhir_sem' | 'clear'
  ) => {
    const activeMonthsMap: Record<typeof preset, number[]> = {
      all: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
      sem1: [7, 8, 9, 10, 11, 12],
      sem2: [1, 2, 3, 4, 5, 6],
      awal_sem: [1, 7],
      akhir_sem: [6, 12],
      clear: [],
    };
    const chosen = activeMonthsMap[preset];
    const nextMonths: number[] = Array.from({ length: 12 }, (_, idx) =>
      chosen.includes(idx + 1) ? 1 : 0
    );
    const nowIso = new Date().toISOString();
    const nextList = renkinIndicators.map((ind) => {
      if (ind.id !== indId) return ind;
      const sumActive = nextMonths.reduce<number>((a, b) => a + b, 0);
      return {
        ...ind,
        targetBulanan: nextMonths,
        targetTahunan:
          ind.realizationMode === 'ABSOLUT'
            ? Math.max(1, chosen.length || 1)
            : Math.max(1, sumActive || 1),
        updatedAt: nowIso,
      };
    });
    await persistRenkinList(nextList, 'Jadwal bulan pengerjaan indikator berhasil disesuaikan!');
  };

  // Penilaian Perilaku Modal Handlers (Kepala Sekolah)
  const openBehaviorInputModal = (row: {
    teacherId: string;
    nrk: string;
    nama: string;
    jabatan: string;
    unitKerja: string;
    assessment?: BehaviorAssessmentRecord;
  }) => {
    setBehaviorModalTeacher({
      teacherId: row.teacherId,
      nrk: row.nrk,
      nama: row.nama,
      jabatan: row.jabatan,
      unitKerja: row.unitKerja,
    });
    if (row.assessment && Array.isArray(row.assessment.ratings) && row.assessment.ratings.length === 7) {
      setBehaviorDraftRatings(row.assessment.ratings.map((r) => ({ ...r })));
      setBehaviorDraftNote(row.assessment.catatanPenilai || '');
    } else {
      setBehaviorDraftRatings(createDefaultBehaviorRatings(1));
      setBehaviorDraftNote('');
    }
  };

  const handleBehaviorScoreChange = (aspectKey: string, nilaiNum: number) => {
    const criterion = getBehaviorCriterion(nilaiNum);
    setBehaviorDraftRatings((prev) =>
      prev.map((item) =>
        item.aspectKey === aspectKey
          ? {
              ...item,
              nilai: criterion.nilai,
              keterangan: criterion.keterangan,
              pengkategorian: criterion.pengkategorian,
            }
          : item
      )
    );
  };

  const handleSetAllBehaviorScores = (nilai: BehaviorScoreValue) => {
    const criterion = getBehaviorCriterion(nilai);
    setBehaviorDraftRatings((prev) =>
      prev.map((item) => ({
        ...item,
        nilai: criterion.nilai,
        keterangan: criterion.keterangan,
        pengkategorian: criterion.pengkategorian,
      }))
    );
  };

  const handleSaveBehaviorAssessment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!behaviorModalTeacher || !canEditBehavior) return;
    setIsSavingBehavior(true);
    try {
      const summary = computeBehaviorSummary(behaviorDraftRatings);
      const cleanTeacherKey = behaviorModalTeacher.teacherId
        .toLowerCase()
        .replace(/[^a-z0-9_]/g, '_')
        .slice(0, 80);
      const docId = `${selectedYear}_${String(selectedMonth).padStart(2, '0')}_${cleanTeacherKey}`;
      const payload: BehaviorAssessmentRecord = {
        id: docId,
        npsn: safeNpsn,
        year: selectedYear,
        month: selectedMonth,
        teacherId: behaviorModalTeacher.teacherId,
        nrk: behaviorModalTeacher.nrk,
        teacherName: behaviorModalTeacher.nama,
        jabatan: behaviorModalTeacher.jabatan,
        unitKerja: behaviorModalTeacher.unitKerja,
        ratings: behaviorDraftRatings,
        totalNilai: summary.totalNilai,
        rataRataNilai: summary.rataRataNilai,
        predikatPerilaku: summary.predikatPerilaku,
        catatanPenilai: behaviorDraftNote.trim(),
        penilaiNama: profileSettings.penilaiNama || activeUser.name || 'Darti Isyanti, M.Pd',
        penilaiNip: profileSettings.penilaiNip || '',
        updatedAt: new Date().toISOString(),
        updatedBy: activeUser.name || activeUser.username || 'Kepala Sekolah',
      };
      await saveBehaviorAssessment(safeNpsn, payload);
      showToast(
        `Penilaian perilaku ${behaviorModalTeacher.nama} (${INDONESIAN_MONTH_NAMES[selectedMonth - 1]} ${selectedYear}) berhasil disimpan!`,
        'success'
      );
      setBehaviorModalTeacher(null);
    } catch (err) {
      console.error('Gagal menyimpan penilaian perilaku:', err);
      showToast('Gagal menyimpan penilaian perilaku ke Cloud Firestore.', 'error');
    } finally {
      setIsSavingBehavior(false);
    }
  };

  // Profile & Holidays Settings save
  const handleSaveSettingsModal = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSavingSettings(true);
    try {
      const saved = await saveWorkPerformanceProfile(
        safeNpsn,
        settingsDraft,
        activeUser.name || activeUser.username
      );
      setProfileSettings(saved);
      setIsSettingsModalOpen(false);
      showToast('Identitas Kinerja, Target Menit & Libur Kaldik berhasil disimpan!', 'success');
    } catch {
      showToast('Gagal menyimpan pengaturan ke Cloud Firestore.', 'error');
    } finally {
      setIsSavingSettings(false);
    }
  };

  const handleAddCustomHoliday = () => {
    if (!newHolidayDate) return;
    const filtered = (settingsDraft.customHolidays || []).filter(
      (h) => h.date !== newHolidayDate
    );
    setSettingsDraft({
      ...settingsDraft,
      customHolidays: [
        ...filtered,
        {
          date: newHolidayDate,
          keterangan: newHolidayNote.trim() || 'Libur Kalender Pendidikan / Sekolah',
          isHoliday: true,
        },
      ].sort((a, b) => a.date.localeCompare(b.date)),
    });
    setNewHolidayNote('');
  };

  const handleRemoveCustomHoliday = (dateStr: string) => {
    setSettingsDraft({
      ...settingsDraft,
      customHolidays: (settingsDraft.customHolidays || []).filter((h) => h.date !== dateStr),
    });
  };

  // Excel / e-TPP Import handler
  const currentWorkUserId =
    activeUser.username ||
    profileSettings.pegawaiNip ||
    activeUser.name ||
    profileSettings.pegawaiNama ||
    'endi_soeprapto';

  const handleImportFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsParsingImport(true);
    try {
      const parsed = await parseEkinerjaOrRenkinExcel({
        file,
        existingActivities: activities,
        existingIndicators: renkinIndicators,
        defaultYear: selectedYear,
        defaultMonth: selectedMonth,
        targetRole: importTargetRole,
        currentUserId: currentWorkUserId,
      });
      setImportPreview(parsed);
      setImportPreviewFilter('all');
      setImportBulkTargetIndicator(activeIndicators[0]?.title || '');
      if (parsed.detectedMetadata?.targetRole) {
        setImportTargetRole(parsed.detectedMetadata.targetRole);
      }
      if (parsed.warnings.length > 0) {
        showToast(parsed.warnings[0], 'error');
      } else {
        const roleLabel = parsed.detectedMetadata?.roleLabel || 'Peran';
        showToast(
          `File e-TPP terbaca (${roleLabel}): ${parsed.summary.utamaCount} Utama, ${parsed.summary.umumCount} Umum — ${parsed.newActivitiesCount} Siap Impor, ${parsed.duplicateCount} Duplikat.`,
          'success'
        );
      }
    } catch (err) {
      console.error('Gagal membaca file Excel impor:', err);
      showToast('Gagal membaca file .xls/.xlsx. Pastikan format file e-TPP / Renkin valid.', 'error');
    } finally {
      setIsParsingImport(false);
      if (importFileInputRef.current) importFileInputRef.current.value = '';
    }
  };

  // Sesuaikan indikator & aktivitas saat pratinjau impor ke peran tertentu (Kepala Sekolah, TU, Guru)
  const handleApplyRoleIndicatorPresetToImport = (role: WorkPerformanceRoleType) => {
    if (!importPreview) return;
    const stdIndicators = getDefaultRenkinIndicators(selectedYear, role);
    const roleLabel =
      role === 'kepsek'
        ? 'Kepala Sekolah'
        : role === 'tata_usaha'
        ? 'Tata Usaha (TU)'
        : 'Guru Kelas SD';

    const newRenkinPreviews: ImportedRenkinPreview[] = stdIndicators.map((ind) => {
      const existingMatch = importPreview.renkinPreviews.find(
        (r) => r.title.trim().toLowerCase() === ind.title.trim().toLowerCase()
      );
      return {
        tempId: `rk_${role}_${ind.itemNumber}_${Math.random().toString(36).slice(2, 6)}`,
        itemNumber: ind.itemNumber,
        title: ind.title,
        targetTahunan: existingMatch ? existingMatch.targetTahunan : ind.targetTahunan,
        targetBulanan: existingMatch ? existingMatch.targetBulanan : ind.targetBulanan,
        realizationMode: ind.realizationMode,
        satuan: ind.satuan,
        status: existingMatch ? existingMatch.status : 'new',
        source: 'import_renkin',
        selected: true,
      };
    });

    const remappedActivities = importPreview.activities.map((act) => {
      if (role === 'guru') {
        const rematch = matchEkinerjaIndicatorToFinalRenkin({
          rawIndicator: act.rawIndicator || act.indikatorKinerja,
          activityName: act.activityName || act.aktivitas,
          sectionType: act.sectionType,
          indicators: stdIndicators,
          role: 'guru',
        });
        return {
          ...act,
          indikatorKinerja: rematch.matchedTitle,
          matchedIndicatorId: rematch.matchedIndicatorId,
          isMatchedRenkin: rematch.isMatchedRenkin,
        };
      }
      if (act.sectionType === 'umum' && !act.rawIndicator) {
        return {
          ...act,
          indikatorKinerja: '',
          matchedIndicatorId: undefined,
          isMatchedRenkin: false,
        };
      }
      const mappedInd = matchActivityToRoleIndicator(
        act.aktivitas,
        act.rawIndicator || act.indikatorKinerja,
        role,
        stdIndicators
      );
      const found = stdIndicators.find(
        (i) => i.title.trim().toLowerCase() === mappedInd.trim().toLowerCase()
      );
      return {
        ...act,
        indikatorKinerja: mappedInd,
        matchedIndicatorId: found?.id,
        isMatchedRenkin: Boolean(found),
      };
    });

    const matchedIndicatorCount = remappedActivities.filter((a) => a.isMatchedRenkin).length;

    setImportPreview({
      ...importPreview,
      renkinPreviews: newRenkinPreviews,
      activities: remappedActivities,
      summary: {
        ...importPreview.summary,
        matchedIndicatorCount,
        unmatchedIndicatorCount: remappedActivities.length - matchedIndicatorCount,
      },
      detectedMetadata: {
        ...importPreview.detectedMetadata,
        targetRole: role,
        roleLabel,
        detectionReason: `Penyesuaian manual indikator ke ${roleLabel}`,
        pegawaiJabatan:
          role === 'kepsek'
            ? 'Kepala Sekolah'
            : role === 'tata_usaha'
            ? 'Pelaksana Tata Usaha'
            : 'Guru Kelas',
      },
    });
    setImportTargetRole(role);
    showToast(
      `Indikator & aktivitas berhasil disesuaikan untuk peran ${roleLabel} (${stdIndicators.length} indikator)!`,
      'success'
    );
  };

  const handleAutoMatchImportToFinalRenkin = () => {
    if (!importPreview) return;
    const targetIndicators =
      renkinIndicators.length > 0 ? renkinIndicators : getDefaultRenkinIndicators(selectedYear, 'guru');
    const remapped = importPreview.activities.map((act) => {
      const m = matchEkinerjaIndicatorToFinalRenkin({
        rawIndicator: act.rawIndicator || act.indikatorKinerja,
        activityName: act.activityName || act.aktivitas,
        sectionType: act.sectionType,
        indicators: targetIndicators,
        role: importPreview.detectedMetadata?.targetRole,
      });
      return {
        ...act,
        indikatorKinerja: m.matchedTitle,
        matchedIndicatorId: m.matchedIndicatorId,
        isMatchedRenkin: m.isMatchedRenkin,
      };
    });
    const matchedCount = remapped.filter((a) => a.isMatchedRenkin).length;
    setImportPreview({
      ...importPreview,
      activities: remapped,
      summary: {
        ...importPreview.summary,
        matchedIndicatorCount: matchedCount,
        unmatchedIndicatorCount: remapped.length - matchedCount,
      },
    });
    showToast(
      `Pencocokan otomatis selesai: ${matchedCount} dari ${remapped.length} baris cocok dengan indikator Renkin final.`,
      'success'
    );
  };

  // Terapkan preset indikator langsung pada subTab Rencana Kinerja
  const handleApplyRolePresetToRencanaKinerja = async (role: WorkPerformanceRoleType) => {
    const stdIndicators = getDefaultRenkinIndicators(selectedYear, role);
    const roleLabel =
      role === 'kepsek'
        ? 'Kepala Sekolah'
        : role === 'tata_usaha'
        ? 'Tata Usaha (TU)'
        : 'Guru Kelas SD';

    try {
      await saveRenkinIndicatorsForYear({
        npsn: safeNpsn,
        year: selectedYear,
        indicators: stdIndicators,
        item1213Mode,
        updatedBy: activeUser.name || activeUser.username,
      });
      setRenkinIndicators(stdIndicators);

      const newJabatan =
        role === 'kepsek'
          ? 'Kepala Sekolah'
          : role === 'tata_usaha'
          ? 'Pelaksana Tata Usaha'
          : 'Guru Kelas';

      const updatedProfile: WorkPerformanceProfileSettings = {
        ...profileSettings,
        pegawaiJabatan: newJabatan,
      };
      await saveWorkPerformanceProfile(
        safeNpsn,
        updatedProfile,
        activeUser.name || activeUser.username
      );
      setProfileSettings(updatedProfile);

      showToast(
        `Indikator Rencana Kinerja (${selectedYear}) berhasil diatur untuk ${roleLabel} (${stdIndicators.length} indikator standar).`,
        'success'
      );
    } catch (err) {
      console.error('Gagal menerapkan preset indikator:', err);
      showToast('Gagal menyimpan preset indikator ke Firestore.', 'error');
    }
  };

  const handleConfirmImport = async () => {
    if (!importPreview) return;
    setIsConfirmingImport(true);
    try {
      const selectedRenkin = importPreview.renkinPreviews.filter((r) => r.selected);

      // Final real-time anti-duplicate guard against latest Firestore state
      const liveCodeSet = new Set(
        activities
          .flatMap((a) => [a.sourceCode, a.kode])
          .map((c) => String(c || '').trim().toLowerCase())
          .filter(Boolean)
      );
      const liveFpSet = new Set(
        activities.map((a) =>
          buildStrictActivityFingerprint({
            userId: a.userId || a.pegawaiNip || a.createdBy || currentWorkUserId,
            date: a.date,
            jamMulai: a.jamMulai,
            jamSelesai: a.jamSelesai,
            aktivitas: a.aktivitas,
            keterangan: a.keterangan,
          })
        )
      );

      const selectedActivities = importPreview.activities.filter((a) => {
        if (!a.selected || a.isDuplicate) return false;
        const codeKey = String(a.sourceCode || a.kode || '').trim().toLowerCase();
        if (codeKey && liveCodeSet.has(codeKey)) return false;
        const fp = buildStrictActivityFingerprint({
          userId: a.userId || currentWorkUserId,
          date: a.date,
          startTime: a.startTime || a.jamMulai,
          endTime: a.endTime || a.jamSelesai,
          activityName: a.activityName || a.aktivitas,
          description: a.description || a.keterangan,
        });
        if (liveFpSet.has(fp)) return false;
        return true;
      });

      let updatedRenkinCount = 0;
      let mergedIndicators = [...renkinIndicators];

      if (selectedRenkin.length > 0) {
        const nowIso = new Date().toISOString();
        const byTitle = new Map<string, number>();
        mergedIndicators.forEach((ind, idx) => {
          byTitle.set(ind.title.trim().toLowerCase(), idx);
        });

        selectedRenkin.forEach((imp) => {
          const key = imp.title.trim().toLowerCase();
          const existingIdx = byTitle.get(key);
          if (existingIdx !== undefined) {
            mergedIndicators[existingIdx] = {
              ...mergedIndicators[existingIdx],
              title: imp.title.trim(),
              targetTahunan: Math.max(1, Number(imp.targetTahunan) || 12),
              targetBulanan:
                imp.targetBulanan.length === 12
                  ? imp.targetBulanan
                  : mergedIndicators[existingIdx].targetBulanan,
              realizationMode: imp.realizationMode,
              satuan: imp.satuan || mergedIndicators[existingIdx].satuan,
              active: true,
              source: imp.source,
              updatedAt: nowIso,
            };
          } else {
            const nextId = `renkin_${selectedYear}_imp_${Date.now().toString(36)}_${updatedRenkinCount}`;
            mergedIndicators.push({
              id: nextId,
              itemNumber: imp.itemNumber || mergedIndicators.length + 1,
              title: imp.title.trim(),
              targetTahunan: Math.max(1, Number(imp.targetTahunan) || 12),
              targetBulanan:
                imp.targetBulanan.length === 12 ? imp.targetBulanan : Array(12).fill(1),
              realizationMode: imp.realizationMode,
              satuan: imp.satuan || 'Dokumen',
              active: true,
              isDefault: false,
              source: imp.source,
              updatedAt: nowIso,
            });
          }
          updatedRenkinCount++;
        });

        await saveRenkinIndicatorsForYear({
          npsn: safeNpsn,
          year: selectedYear,
          indicators: mergedIndicators,
          item1213Mode,
          updatedBy: activeUser.name || activeUser.username,
        });
        setRenkinIndicators(mergedIndicators);
      }

      let savedActsCount = 0;
      let savedRecords: WorkActivityRecord[] = [];
      if (selectedActivities.length > 0) {
        const nowIso = new Date().toISOString();
        savedRecords = selectedActivities.map((a, idx) => {
          const matchedInd = mergedIndicators.find(
            (i) =>
              (a.matchedIndicatorId && i.id === a.matchedIndicatorId) ||
              i.title.trim().toLowerCase() === a.indikatorKinerja.trim().toLowerCase()
          );
          const cleanCodeSlug = String(a.sourceCode || a.kode || '')
            .replace(/[^a-zA-Z0-9_-]/g, '')
            .slice(0, 32);
          const docId = cleanCodeSlug
            ? `etpp_${cleanCodeSlug}`
            : `imp_${a.date.replace(/-/g, '')}_${Date.now().toString(36)}_${idx}`;

          return {
            id: docId,
            npsn: safeNpsn,
            userId: a.userId || currentWorkUserId,
            date: a.date,
            jenis: a.jenis,
            sectionType: a.sectionType,
            jamMulai: a.startTime || a.jamMulai,
            jamSelesai: a.endTime || a.jamSelesai,
            waktuEfektif: a.durationMinutes || a.waktuEfektif,
            indikatorId: matchedInd?.id,
            indikatorKinerja: a.indikatorKinerja,
            rawIndicator: a.rawIndicator,
            aktivitas: a.activityName || a.aktivitas,
            keterangan: a.description ?? a.keterangan,
            volume: a.volume,
            satuanVolume: a.satuanVolume,
            statusValidasi: a.statusValidasi,
            rawStatus: a.rawStatus,
            normalizedStatus: a.normalizedStatus,
            kode: a.sourceCode || a.kode,
            sourceCode: a.sourceCode || a.kode,
            pegawaiNama:
              profileSettings.pegawaiNama || importPreview.detectedMetadata?.pegawaiNama,
            pegawaiNip:
              profileSettings.pegawaiNip || importPreview.detectedMetadata?.pegawaiNip,
            createdBy: activeUser.name || activeUser.username,
            createdAt: nowIso,
            updatedAt: nowIso,
          };
        });
        savedActsCount = await saveWorkActivitiesBatch(safeNpsn, savedRecords);

        // Immediately merge into local state & cache so Kalender Bulanan, Modal Harian, Renkin & Cek Capaian update instantly
        setActivities((prev) => {
          const existingIds = new Set(prev.map((x) => x.id));
          const merged = [...savedRecords.filter((r) => !existingIds.has(r.id)), ...prev].sort(
            (x, y) => y.date.localeCompare(x.date) || x.jamMulai.localeCompare(y.jamMulai)
          );
          saveStoredWorkActivitiesLocal(merged);
          return merged;
        });

        // Switch calendar view to the month/year of the imported records if available
        const firstDateMatch = savedRecords[0]?.date.match(/^(\d{4})-(\d{2})-/);
        if (firstDateMatch) {
          setSelectedYear(Number(firstDateMatch[1]));
          setSelectedMonth(Number(firstDateMatch[2]));
        }
      }

      // Sync detected metadata & role jabatan
      if (importPreview.detectedMetadata) {
        const meta = importPreview.detectedMetadata;
        const targetRole = meta.targetRole;
        let nextJabatan = profileSettings.pegawaiJabatan;
        if (targetRole === 'kepsek' && (!nextJabatan || nextJabatan === 'Guru Kelas')) {
          nextJabatan = 'Kepala Sekolah';
        } else if (targetRole === 'tata_usaha' && (!nextJabatan || nextJabatan === 'Guru Kelas')) {
          nextJabatan = 'Pelaksana Tata Usaha';
        }

        const nextProfile: WorkPerformanceProfileSettings = {
          ...profileSettings,
          pegawaiNama: profileSettings.pegawaiNama || meta.pegawaiNama || 'Endi Soeprapto',
          penilaiNama: profileSettings.penilaiNama || meta.penilaiNama || 'Darti Isyanti, M.Pd',
          pegawaiJabatan: nextJabatan,
          pegawaiNip: profileSettings.pegawaiNip || meta.pegawaiNip || '',
          unitKerja: profileSettings.unitKerja || meta.lokasi || 'SDN Rawa Badak Utara 21',
        };
        await saveWorkPerformanceProfile(
          safeNpsn,
          nextProfile,
          activeUser.name || activeUser.username
        );
        setProfileSettings(nextProfile);
      }

      showToast(
        `Impor e-TPP selesai: ${savedActsCount} aktivitas baru & ${updatedRenkinCount} indikator Renkin disinkronkan ke Kalender & Capaian Kinerja!`,
        'success'
      );
      setImportPreview(null);
      setSubTab(savedActsCount > 0 ? 'aktivitas' : 'rencana_kinerja');
    } catch (err) {
      console.error('Konfirmasi impor e-TPP gagal:', err);
      showToast('Gagal menyimpan hasil impor e-TPP ke Cloud Firestore.', 'error');
    } finally {
      setIsConfirmingImport(false);
    }
  };

  if (!hasAccess) {
    return (
      <div className="bg-white rounded-3xl p-8 border-2 border-rose-200 shadow-sm text-center max-w-xl mx-auto my-8 space-y-3">
        <div className="w-14 h-14 rounded-2xl bg-rose-100 text-rose-600 flex items-center justify-center mx-auto">
          <Lock className="w-7 h-7" />
        </div>
        <h3 className="font-display font-black text-lg text-slate-900">
          Akses Modul Input Aktivitas &amp; Kinerja Terbatas
        </h3>
        <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
          Modul <strong>Input Aktivitas &amp; Kinerja</strong> (Aktivitas, Rencana Kinerja, Cek Capaian Kinerja, dan Impor Aktivitas) hanya diaktifkan khusus untuk akun <strong>Admin</strong> dan <strong>Endi Soeprapto</strong>.
        </p>
      </div>
    );
  }

  const sundayOffset = getSundayBasedOffset(selectedYear, selectedMonth);
  const dailyModalActivities = dailyModalDate ? activitiesByDate.get(dailyModalDate) || [] : [];
  const dailyModalMeta = dailyModalDate
    ? monthCalendarStats.days.find((d) => d.date === dailyModalDate)
    : undefined;
  const dailyModalStatusSummary = (() => {
    if (dailyModalActivities.length === 0) {
      return dailyModalMeta?.isHoliday ? dailyModalMeta.holidayLabel : 'Belum ada aktivitas';
    }
    const approved = dailyModalActivities.filter((a) => a.statusValidasi === 'Disetujui').length;
    const pending = dailyModalActivities.filter((a) => a.statusValidasi === 'Belum validasi').length;
    const rejected = dailyModalActivities.filter((a) => a.statusValidasi === 'Ditolak').length;
    if (approved === dailyModalActivities.length) return 'Disetujui';
    if (pending === dailyModalActivities.length) return 'Belum validasi';
    if (rejected === dailyModalActivities.length) return 'Ditolak';
    const parts: string[] = [];
    if (approved) parts.push(`${approved} Disetujui`);
    if (pending) parts.push(`${pending} Belum validasi`);
    if (rejected) parts.push(`${rejected} Ditolak`);
    return parts.join(', ');
  })();

  return (
    <div className="space-y-5 animate-in fade-in duration-300">
      {/* Header Banner */}
      <div className="bg-gradient-to-br from-slate-900 via-indigo-950 to-slate-900 text-white rounded-3xl p-5 sm:p-6 shadow-lg border border-indigo-800/60">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 text-[10px] font-black uppercase tracking-wider">
                Modul Kinerja Pegawai • {APP_VERSION}
              </span>
              <span className="px-2.5 py-0.5 rounded-full bg-amber-400/20 border border-amber-300/40 text-amber-200 text-[10px] font-black uppercase">
                {isKepsekOnly ? 'Kepala Sekolah • Penilai Kinerja' : 'Admin, Kepsek & Endi Soeprapto'}
              </span>
            </div>
            <h2 className="font-display font-black text-xl sm:text-2xl tracking-tight">
              {subTab === 'validasi_realisasi_renkin'
                ? 'Validasi Realisasi Rencana Kinerja (Kepala Sekolah)'
                : subTab === 'validasi_kinerja'
                ? 'Validasi Kinerja & Aktivitas Pegawai (Kepala Sekolah)'
                : subTab === 'penilaian_perilaku'
                ? 'Penilaian Perilaku Pegawai (BerAKHLAK)'
                : subTab === 'rekap_tahunan'
                ? `Rekapitulasi Capaian Kinerja Tahunan (${selectedYear})`
                : subTab === 'rencana_kinerja'
                ? `Rencana Kinerja & Realisasi Indikator (${selectedYear})`
                : subTab === 'cek_capaian'
                ? 'Capaian Kinerja Bulanan & Matriks Realisasi'
                : 'Input Aktivitas & Kinerja Harian'}
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1 text-xs">
              <div className="px-3 py-2 rounded-2xl bg-white/10 border border-white/15">
                <div className="text-[10px] uppercase tracking-wider text-indigo-200 font-bold">
                  Pegawai yang Dinilai
                </div>
                <div className="font-display font-black text-white text-sm">
                  {profileSettings.pegawaiNama}
                </div>
                <div className="text-[11px] text-slate-300">
                  {profileSettings.pegawaiJabatan} ({profileSettings.pegawaiStatus}
                  {profileSettings.pegawaiGolongan ? ` • Gol. ${profileSettings.pegawaiGolongan}` : ''})
                  {profileSettings.pegawaiNip ? ` • NI PPPK/NIP: ${profileSettings.pegawaiNip}` : ''}
                </div>
              </div>
              <div className="px-3 py-2 rounded-2xl bg-white/10 border border-white/15">
                <div className="text-[10px] uppercase tracking-wider text-amber-200 font-bold">
                  Pejabat Penilai Kinerja
                </div>
                <div className="font-display font-black text-white text-sm">
                  {profileSettings.penilaiNama}
                </div>
                <div className="text-[11px] text-slate-300">
                  {profileSettings.penilaiJabatan}
                  {profileSettings.penilaiNip ? ` • NIP: ${profileSettings.penilaiNip}` : ''}
                </div>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {isWorkPerfUser && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setSettingsDraft(profileSettings);
                    setIsSettingsModalOpen(true);
                  }}
                  className="px-3.5 py-2.5 rounded-2xl bg-white/15 hover:bg-white/25 text-white border border-white/25 font-display font-extrabold text-xs flex items-center gap-1.5 cursor-pointer transition"
                >
                  <Settings className="w-4 h-4 text-amber-300" />
                  <span>Identitas &amp; Libur Kaldik</span>
                </button>
                <button
                  type="button"
                  onClick={handleBackupMonth}
                  className="px-3.5 py-2.5 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white font-display font-extrabold text-xs flex items-center gap-1.5 cursor-pointer shadow-sm transition"
                >
                  <Download className="w-4 h-4" />
                  <span>Cadangkan</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSubTab('impor')}
                  className="px-3.5 py-2.5 rounded-2xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-display font-black text-xs flex items-center gap-1.5 cursor-pointer shadow-sm transition"
                >
                  <Upload className="w-4 h-4" />
                  <span>Impor (.xls/.xlsx)</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Sub-navigation Tabs */}
        <div className="flex flex-wrap items-center gap-2 mt-5 pt-4 border-t border-white/15">
          {(
            isKepsekOnly
              ? ([
                  { id: 'validasi_realisasi_renkin', label: 'Validasi Realisasi Rencana Kinerja', icon: CheckCircle2 },
                  { id: 'validasi_kinerja', label: 'Validasi Kinerja & Aktivitas', icon: ClipboardCheck },
                  { id: 'penilaian_perilaku', label: 'Penilaian Perilaku (BerAKHLAK)', icon: HeartHandshake },
                  { id: 'rencana_kinerja', label: 'Rencana Kinerja', icon: ListChecks },
                  { id: 'cek_capaian', label: 'Capaian Kinerja Bulanan', icon: BarChart3 },
                  { id: 'rekap_tahunan', label: 'Rekap Capaian Tahunan', icon: Award },
                ] as const)
              : ([
                  { id: 'aktivitas', label: 'Aktivitas', icon: CalendarIcon },
                  { id: 'rencana_kinerja', label: 'Rencana Kinerja', icon: ListChecks },
                  { id: 'cek_capaian', label: 'Capaian Kinerja Bulanan', icon: BarChart3 },
                  { id: 'rekap_tahunan', label: 'Rekap Capaian Tahunan', icon: Award },
                  { id: 'validasi_realisasi_renkin', label: 'Validasi Realisasi Renkin (Kepsek)', icon: CheckCircle2 },
                  { id: 'validasi_kinerja', label: 'Validasi Aktivitas (Kepsek)', icon: ClipboardCheck },
                  { id: 'penilaian_perilaku', label: 'Penilaian Perilaku (Kepsek)', icon: HeartHandshake },
                  { id: 'impor', label: 'Impor Aktivitas & Renkin', icon: FileSpreadsheet },
                ] as const)
          ).map((t) => {
            const Icon = t.icon;
            const active = subTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubTab(t.id)}
                className={`px-4 py-2 rounded-2xl font-display font-extrabold text-xs flex items-center gap-2 cursor-pointer transition ${
                  active
                    ? 'bg-white text-slate-900 shadow-md'
                    : 'bg-white/10 text-slate-200 hover:bg-white/20 border border-white/15'
                }`}
              >
                <Icon className={`w-4 h-4 ${active ? 'text-indigo-600' : 'text-indigo-200'}`} />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* =================================================================== */}
      {/* SUB-TAB 1: AKTIVITAS (KALENDER BULANAN + REKAP KANAN + DRAWER) */}
      {/* =================================================================== */}
      {subTab === 'aktivitas' && (
        <div className="space-y-4">
          {/* Calendar Toolbar */}
          <div className="bg-white rounded-3xl p-4 border border-slate-200 shadow-xs flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handlePrevMonth}
                className="w-9 h-9 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center cursor-pointer transition"
                title="Bulan Sebelumnya"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <select
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(Number(e.target.value))}
                className="px-3 py-2 rounded-xl border border-slate-300 bg-white font-display font-extrabold text-xs text-slate-800 outline-none cursor-pointer"
              >
                {INDONESIAN_MONTH_NAMES.map((mName, idx) => (
                  <option key={mName} value={idx + 1}>
                    {mName}
                  </option>
                ))}
              </select>
              <select
                value={selectedYear}
                onChange={(e) => setSelectedYear(Number(e.target.value))}
                className="px-3 py-2 rounded-xl border border-slate-300 bg-white font-display font-extrabold text-xs text-slate-800 outline-none cursor-pointer"
              >
                {[2025, 2026, 2027, 2028].map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={handleNextMonth}
                className="w-9 h-9 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center cursor-pointer transition"
                title="Bulan Berikutnya"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={handleGoCurrentMonth}
                className="px-3 py-2 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 font-display font-extrabold text-xs cursor-pointer transition"
              >
                Bulan Ini
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="px-3.5 py-2 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-extrabold flex items-center gap-2">
                <Clock className="w-4 h-4 text-emerald-600" />
                <span>
                  Waktu efektif Input:{' '}
                  <strong className="font-mono">
                    {monthRecap.totalMinutes.toLocaleString('id-ID')}
                  </strong>{' '}
                  /{' '}
                  <span className="font-mono text-emerald-700">
                    {monthRecap.targetMinutes.toLocaleString('id-ID')} Menit
                  </span>
                </span>
              </div>

              <button
                type="button"
                onClick={() => setSubTab('impor')}
                className="px-3.5 py-2 rounded-2xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-display font-black text-xs flex items-center gap-1.5 cursor-pointer shadow-xs transition"
              >
                <Upload className="w-4 h-4" />
                <span>Impor dari e-TPP</span>
              </button>

              <button
                type="button"
                onClick={() => openAddDrawerForDate(todayStr.startsWith(monthPrefix) ? todayStr : `${monthPrefix}-01`)}
                className="px-4 py-2 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white font-display font-black text-xs flex items-center gap-1.5 cursor-pointer shadow-xs transition"
              >
                <Plus className="w-4 h-4" />
                <span>Tambah Aktivitas</span>
              </button>
            </div>
          </div>

          {/* Grid + Recap Split */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            {/* Left: Monthly Calendar Grid */}
            <div className="lg:col-span-8 bg-white rounded-3xl p-4 sm:p-5 border border-slate-200 shadow-xs space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-display font-black text-base text-slate-900">
                    Kalender Aktivitas — {INDONESIAN_MONTH_NAMES[selectedMonth - 1]} {selectedYear}
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Klik <strong>tanggal</strong> pada kalender untuk melihat <strong>Daftar Aktivitas</strong> harian atau menambah aktivitas baru.
                  </p>
                </div>
                <span className="px-2.5 py-1 rounded-xl bg-slate-100 text-slate-700 text-[11px] font-bold">
                  {monthCalendarStats.effectiveWorkDays} Hari Kerja Efektif
                </span>
              </div>

              <div className="grid grid-cols-7 gap-1.5 sm:gap-2">
                {WEEKDAY_HEADERS.map((wd, idx) => (
                  <div
                    key={wd}
                    className={`py-2 text-center text-[11px] font-display font-black uppercase tracking-wider rounded-xl ${
                      idx === 0
                        ? 'bg-rose-50 text-rose-700'
                        : idx === 6 && !profileSettings.includeSaturday
                        ? 'bg-slate-100 text-slate-500'
                        : 'bg-slate-100 text-slate-700'
                    }`}
                  >
                    {wd}
                  </div>
                ))}

                {Array.from({ length: sundayOffset }).map((_, emptyIdx) => (
                  <div
                    key={`empty_${emptyIdx}`}
                    className="min-h-[86px] sm:min-h-[104px] rounded-2xl bg-slate-50/60 border border-dashed border-slate-200/70"
                  />
                ))}

                {monthCalendarStats.days.map((dayMeta) => {
                  const dayActs = activitiesByDate.get(dayMeta.date) || [];
                  const dayMins = dayActs
                    .filter((a) => a.statusValidasi !== 'Ditolak')
                    .reduce((acc, a) => acc + (Number(a.waktuEfektif) || 0), 0);
                  const isToday = dayMeta.date === todayStr;

                  const hasApproved = dayActs.some((a) => a.statusValidasi === 'Disetujui');
                  const hasPending = dayActs.some((a) => a.statusValidasi === 'Belum validasi');
                  const hasRejected = dayActs.some((a) => a.statusValidasi === 'Ditolak');

                  return (
                    <div
                      key={dayMeta.date}
                      onClick={() => {
                        setDailyModalDate(dayMeta.date);
                        setConfirmDeleteId(null);
                      }}
                      title={`Klik untuk melihat Daftar Aktivitas (${formatIndonesianFullDate(dayMeta.date)})`}
                      className={`min-h-[86px] sm:min-h-[104px] p-1.5 sm:p-2 rounded-2xl border transition cursor-pointer flex flex-col justify-between gap-1 ${
                        dayMeta.isHoliday
                          ? 'bg-rose-50/60 border-rose-200/80 hover:border-rose-400'
                          : dayActs.length > 0
                          ? 'bg-emerald-50/40 border-emerald-200 hover:border-indigo-400'
                          : 'bg-white border-slate-200 hover:border-indigo-400 hover:bg-indigo-50/20'
                      } ${isToday ? 'ring-2 ring-indigo-600 border-indigo-500' : ''}`}
                    >
                      <div className="flex items-start justify-between gap-1">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setDailyModalDate(dayMeta.date);
                            setConfirmDeleteId(null);
                          }}
                          title={`Klik tanggal ${dayMeta.dayOfMonth} untuk melihat Daftar Aktivitas`}
                          className={`w-6 h-6 sm:w-7 sm:h-7 rounded-xl font-mono font-black text-xs flex items-center justify-center cursor-pointer transition ${
                            isToday
                              ? 'bg-indigo-600 text-white shadow-xs'
                              : dayMeta.isHoliday
                              ? 'bg-rose-600 text-white hover:bg-rose-700'
                              : dayActs.length > 0
                              ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                              : 'bg-slate-100 text-slate-800 hover:bg-indigo-600 hover:text-white'
                          }`}
                        >
                          {dayMeta.dayOfMonth}
                        </button>

                        {dayActs.length > 0 && (
                          <div className="flex items-center gap-0.5">
                            {hasApproved && <span className="w-2 h-2 rounded-full bg-emerald-500" title="Disetujui" />}
                            {hasPending && <span className="w-2 h-2 rounded-full bg-amber-500" title="Belum validasi" />}
                            {hasRejected && <span className="w-2 h-2 rounded-full bg-rose-500" title="Ditolak" />}
                          </div>
                        )}
                      </div>

                      {dayMeta.isHoliday && (
                        <div className="text-[9px] leading-tight font-bold text-rose-700 line-clamp-2">
                          {dayMeta.holidayLabel}
                        </div>
                      )}

                      {dayActs.length > 0 ? (
                        <div className="space-y-0.5">
                          <div className="text-[10px] font-black text-slate-800 bg-white/90 px-1.5 py-0.5 rounded-lg border border-slate-200/80 flex items-center justify-between gap-1">
                            <span>{dayActs.length} Akt</span>
                            <span className="font-mono text-emerald-700">{dayMins}m</span>
                          </div>
                          <div className="hidden sm:block text-[9px] text-slate-600 truncate px-0.5">
                            {dayActs[0].aktivitas}
                          </div>
                        </div>
                      ) : (
                        !dayMeta.isHoliday && (
                          <div className="text-[9px] text-slate-400 font-semibold hidden sm:block">
                            + Tambah
                          </div>
                        )
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Right: Rekap Panel, Legenda & Informasi */}
            <div className="lg:col-span-4 space-y-4">
              <div className="bg-white rounded-3xl p-4 sm:p-5 border border-slate-200 shadow-xs space-y-3.5">
                <h4 className="font-display font-black text-sm text-slate-900 flex items-center gap-2">
                  <Activity className="w-4 h-4 text-indigo-600" />
                  <span>Rekapitulasi Bulan Ini</span>
                </h4>

                <div className="grid grid-cols-2 gap-2.5">
                  <div className="p-3 rounded-2xl bg-indigo-50 border border-indigo-200">
                    <div className="text-[10px] font-extrabold uppercase text-indigo-700">
                      Total Input
                    </div>
                    <div className="font-display font-black text-xl text-indigo-950 mt-0.5">
                      {monthRecap.totalCount}
                    </div>
                    <div className="text-[10px] text-indigo-700 font-semibold">Aktivitas</div>
                  </div>
                  <div className="p-3 rounded-2xl bg-emerald-50 border border-emerald-200">
                    <div className="text-[10px] font-extrabold uppercase text-emerald-700">
                      Total Waktu
                    </div>
                    <div className="font-display font-black text-xl text-emerald-950 mt-0.5">
                      {monthRecap.totalMinutes.toLocaleString('id-ID')}
                    </div>
                    <div className="text-[10px] text-emerald-700 font-semibold">
                      dari {monthRecap.targetMinutes.toLocaleString('id-ID')} Menit
                    </div>
                  </div>
                </div>

                {/* Progress Bar */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px] font-bold text-slate-700">
                    <span>Capaian Target Waktu Efektif</span>
                    <span className="font-mono text-indigo-700">{monthRecap.progressPercent}%</span>
                  </div>
                  <div className="h-2.5 rounded-full bg-slate-100 overflow-hidden border border-slate-200">
                    <div
                      className="h-full bg-gradient-to-r from-indigo-600 to-emerald-500 transition-all duration-300"
                      style={{ width: `${monthRecap.progressPercent}%` }}
                    />
                  </div>
                </div>

                {/* Status Validasi Breakdown */}
                <div className="space-y-2 pt-1">
                  <div className="flex items-center justify-between px-3 py-2 rounded-2xl bg-amber-50 border border-amber-200 text-xs">
                    <span className="font-extrabold text-amber-900 flex items-center gap-2">
                      <span className="w-2.5 h-2.5 rounded-full bg-amber-500" />
                      Belum validasi
                    </span>
                    <span className="font-mono font-black text-amber-900">
                      {monthRecap.pendingCount} ({monthRecap.pendingMinutes}m)
                    </span>
                  </div>
                  <div className="flex items-center justify-between px-3 py-2 rounded-2xl bg-emerald-50 border border-emerald-200 text-xs">
                    <span className="font-extrabold text-emerald-900 flex items-center gap-2">
                      <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
                      Disetujui
                    </span>
                    <span className="font-mono font-black text-emerald-900">
                      {monthRecap.approvedCount} ({monthRecap.approvedMinutes}m)
                    </span>
                  </div>
                  <div className="flex items-center justify-between px-3 py-2 rounded-2xl bg-rose-50 border border-rose-200 text-xs">
                    <span className="font-extrabold text-rose-900 flex items-center gap-2">
                      <span className="w-2.5 h-2.5 rounded-full bg-rose-500" />
                      Ditolak
                    </span>
                    <span className="font-mono font-black text-rose-900">
                      {monthRecap.rejectedCount} ({monthRecap.rejectedMinutes}m)
                    </span>
                  </div>
                </div>
              </div>

              {/* Legenda Warna Status */}
              <div className="bg-white rounded-3xl p-4 border border-slate-200 shadow-xs space-y-2.5">
                <h4 className="font-display font-black text-xs uppercase tracking-wider text-slate-700">
                  Legenda Warna Status
                </h4>
                <div className="grid grid-cols-2 gap-2 text-[11px] font-bold text-slate-700">
                  <div className="flex items-center gap-2">
                    <span className="w-3 h-3 rounded-full bg-amber-500 shrink-0" />
                    <span>Belum validasi</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="w-3 h-3 rounded-full bg-emerald-500 shrink-0" />
                    <span>Disetujui</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="w-3 h-3 rounded-full bg-rose-500 shrink-0" />
                    <span>Ditolak</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="w-3 h-3 rounded-full bg-rose-300 border border-rose-500 shrink-0" />
                    <span>Libur / Tanggal Merah</span>
                  </div>
                </div>
              </div>

              {/* Bagian Informasi Target Kaldik */}
              <div className="bg-gradient-to-br from-sky-50 to-indigo-50 rounded-3xl p-4 border border-sky-200 shadow-xs space-y-2 text-xs text-slate-700">
                <h4 className="font-display font-black text-xs uppercase tracking-wider text-sky-900 flex items-center gap-1.5">
                  <Info className="w-4 h-4 text-sky-600" />
                  <span>Informasi Target Kinerja</span>
                </h4>
                <p className="text-[11px] leading-relaxed">
                  Target waktu efektif bulan{' '}
                  <strong>
                    {INDONESIAN_MONTH_NAMES[selectedMonth - 1]} {selectedYear}
                  </strong>{' '}
                  dihitung otomatis:{' '}
                  <strong>{monthCalendarStats.effectiveWorkDays} hari kerja efektif</strong> ×{' '}
                  <strong>{monthCalendarStats.dailyEffectiveMinutes} menit/hari</strong> ={' '}
                  <strong className="text-indigo-900">
                    {monthCalendarStats.monthlyTargetMinutes.toLocaleString('id-ID')} Menit
                  </strong>
                  .
                </p>
                {(() => {
                  const nonWeekendHols = monthCalendarStats.days.filter(
                    (d) => d.isHoliday && d.holidaySource !== 'weekend'
                  );
                  if (nonWeekendHols.length === 0) return null;
                  return (
                    <div className="pt-1 border-t border-sky-200/80 space-y-1">
                      <div className="text-[10px] font-black uppercase text-rose-700">
                        Tanggal Merah / Libur Kaldik Bulan Ini ({nonWeekendHols.length}):
                      </div>
                      <ul className="space-y-0.5 text-[11px] text-slate-700">
                        {nonWeekendHols.map((h) => (
                          <li key={h.date} className="flex items-start gap-1.5">
                            <span className="font-mono font-bold text-rose-700 shrink-0">
                              {h.dayOfMonth} {INDONESIAN_MONTH_NAMES[selectedMonth - 1].slice(0, 3)}:
                            </span>
                            <span>{h.holidayLabel}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  );
                })()}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* SUB-TAB 2: RENCANA KINERJA & REALISASI INDIKATOR (GABUNGAN) */}
      {/* =================================================================== */}
      {subTab === 'rencana_kinerja' && (
        <div className="space-y-4">
          {/* Collapsible Panel Kelola Indikator, Item 12/13, Preset Jabatan & Jadwal Bulan */}
          {isManageRenkinOpen && (
            <div className="space-y-4 p-4 rounded-3xl bg-slate-50 border-2 border-indigo-200 shadow-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-indigo-200/80">
                <div>
                  <h3 className="font-display font-black text-sm sm:text-base text-indigo-950 flex items-center gap-2">
                    <SlidersHorizontal className="w-4 h-4 text-indigo-600" />
                    <span>Pengaturan Indikator Renkin ({selectedYear}) &amp; Penyesuaian Bulan Pengerjaan</span>
                  </h3>
                  <p className="text-[11px] text-slate-600">
                    Kelola opsi Item 12/13, preset jabatan, matriks target bulanan (Jan–Des), atau tambah/impor indikator baru.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setIsManageRenkinOpen(false)}
                  className="px-3 py-1.5 rounded-xl bg-white hover:bg-slate-100 border border-slate-300 text-xs font-bold text-slate-700 cursor-pointer flex items-center gap-1"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>Tutup Pengaturan</span>
                </button>
              </div>

              {/* Opsi Item 12 & Item 13 */}
              <div className="bg-white rounded-3xl p-5 border-2 border-amber-200 shadow-xs space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="font-display font-black text-sm sm:text-base text-slate-900 flex items-center gap-2">
                      <Sparkles className="w-5 h-5 text-amber-500" />
                      <span>Opsi Item 12 (Kokurikuler) &amp; Item 13 (Ekstrakurikuler) — Pilih Salah Satu atau Keduanya</span>
                    </h3>
                    <p className="text-xs text-slate-600 mt-1">
                      Sesuai kesepakatan dengan Kepala Sekolah <strong>{profileSettings.penilaiNama}</strong>, pilih apakah indikator pembimbingan Kokurikuler (Item 12) dan Ekstrakurikuler (Item 13) diaktifkan salah satu atau keduanya.
                    </p>
                  </div>
                  <span className="px-2.5 py-1 rounded-full bg-amber-100 text-amber-900 text-[10px] font-black uppercase">
                    Renkin {selectedYear}
                  </span>
                </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {(
                [
                  {
                    id: 'both',
                    title: 'Pilih Keduanya',
                    desc: 'Aktifkan Item 12 (Kokurikuler) & Item 13 (Ekstrakurikuler)',
                  },
                  {
                    id: 'item12_only',
                    title: 'Pilih Item 12 Saja',
                    desc: 'Hanya Pembimbingan & Pelatihan Kegiatan Kokurikuler',
                  },
                  {
                    id: 'item13_only',
                    title: 'Pilih Item 13 Saja',
                    desc: 'Hanya Pembimbingan & Pelatihan Kegiatan Ekstrakurikuler',
                  },
                ] as const
              ).map((opt) => {
                const active = item1213Mode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => handleChangeItem1213Mode(opt.id)}
                    className={`p-3.5 rounded-2xl border-2 text-left cursor-pointer transition ${
                      active
                        ? 'border-indigo-600 bg-indigo-50/80 shadow-xs'
                        : 'border-slate-200 bg-slate-50/50 hover:border-indigo-300'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-display font-black text-xs text-slate-900">
                        {opt.title}
                      </span>
                      {active && <CheckCircle2 className="w-4 h-4 text-indigo-600 shrink-0" />}
                    </div>
                    <p className="text-[11px] text-slate-600 mt-1">{opt.desc}</p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Preset Indikator Berdasarkan Jabatan: Kepala Sekolah, Tata Usaha, Guru */}
          <div className="bg-slate-900 rounded-3xl p-5 text-white shadow-xs space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-[10px] uppercase tracking-wider text-indigo-300 font-bold flex items-center gap-1.5">
                  <SlidersHorizontal className="w-3.5 h-3.5 text-indigo-400" />
                  <span>Preset Indikator Kinerja Sesuai Jabatan</span>
                </div>
                <h3 className="font-display font-black text-sm sm:text-base text-white mt-0.5">
                  Terapkan Standar Indikator: Kepala Sekolah, Tata Usaha, atau Guru Kelas SD
                </h3>
                <p className="text-xs text-slate-300 mt-0.5">
                  Jabatan tersimpan: <span className="font-bold text-amber-300">{profileSettings.pegawaiJabatan || 'Guru Kelas'}</span>. Klik tombol di kanan untuk menerapkan indikator resmi peran tersebut secara otomatis ke tahun {selectedYear}.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleApplyRolePresetToRencanaKinerja('kepsek')}
                  className="px-3.5 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-amber-950 font-display font-black text-xs cursor-pointer transition shadow-xs flex items-center gap-1.5"
                >
                  <span>👑 Set Kepala Sekolah (8 Indikator)</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleApplyRolePresetToRencanaKinerja('tata_usaha')}
                  className="px-3.5 py-2 rounded-xl bg-sky-400 hover:bg-sky-300 text-sky-950 font-display font-black text-xs cursor-pointer transition shadow-xs flex items-center gap-1.5"
                >
                  <span>🏢 Set Tata Usaha (8 Indikator)</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleApplyRolePresetToRencanaKinerja('guru')}
                  className="px-3.5 py-2 rounded-xl bg-emerald-400 hover:bg-emerald-300 text-emerald-950 font-display font-black text-xs cursor-pointer transition shadow-xs flex items-center gap-1.5"
                >
                  <span>📚 Set Guru Kelas SD (14 Indikator Final)</span>
                </button>
              </div>
            </div>
          </div>

          {/* List Indikator Renkin */}
          <div className="bg-white rounded-3xl p-5 border border-slate-200 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-display font-black text-base text-slate-900">
                  Indikator Kinerja Individu ({selectedYear}) — {profileSettings.pegawaiJabatan || 'Guru Kelas SD'}
                </h3>
                <p className="text-xs text-slate-500">
                  Progres realisasi dokumen dihitung otomatis dari aktivitas harian tercatat (`schools/{safeNpsn}/work_activities`). Anda juga dapat menyesuaikan daftar indikator melalui menu <strong>Impor</strong>.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIsScheduleMatrixOpen((v) => !v)}
                  className={`px-3.5 py-2 rounded-xl font-display font-extrabold text-xs flex items-center gap-1.5 cursor-pointer transition border ${
                    isScheduleMatrixOpen
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-900 border-emerald-200'
                  }`}
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  <span>Penyesuaian Bulan Pengerjaan</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSubTab('impor')}
                  className="px-3.5 py-2 rounded-xl bg-amber-100 hover:bg-amber-200 text-amber-950 font-display font-extrabold text-xs flex items-center gap-1.5 cursor-pointer transition"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Impor / Sesuaikan dari Excel</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIsAddRenkinOpen((v) => !v)}
                  className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-display font-extrabold text-xs flex items-center gap-1.5 cursor-pointer transition"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Tambah Indikator</span>
                </button>
              </div>
            </div>

            {/* Filter tampilan indikator per bulan */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-100">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-display font-black text-xs text-slate-800">
                  Semua Indikator ({renkinProgressList.length})
                </span>
              </div>
              <div className="flex items-center gap-2 text-xs">
                <span className="text-slate-500 font-bold">Lihat Bulan:</span>
                <select
                  value={selectedMonth}
                  onChange={(e) => setSelectedMonth(Number(e.target.value))}
                  className="px-2.5 py-1.5 rounded-xl border border-slate-300 bg-white font-bold text-slate-800"
                >
                  {INDONESIAN_MONTH_NAMES.map((mName, idx) => (
                    <option key={mName} value={idx + 1}>
                      {mName} {selectedYear}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* PANEL MATRIKS PENYESUAIAN BULAN PENGERJAAN INDIKATOR (JAN–DES) */}
            {isScheduleMatrixOpen && (
              <div className="p-4 rounded-2xl bg-emerald-50/60 border-2 border-emerald-200 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="font-display font-black text-sm text-emerald-950 flex items-center gap-2">
                      <CalendarIcon className="w-4 h-4 text-emerald-700" />
                      <span>
                        Menu Penyesuaian Indikator per Bulan Pengerjaan ({selectedYear})
                      </span>
                    </h4>
                    <p className="text-[11px] text-emerald-900">
                      Centang / klik bulan (<strong>Jan–Des</strong>) kapan indikator dikerjakan. Bulan yang tidak dipilih bernilai <code>0</code> dan otomatis tersinkron ke Firestore (<code className="font-mono">renkin_indicators/{selectedYear}</code>).
                    </p>
                  </div>
                  {isSavingRenkinSchedule && (
                    <span className="text-[11px] font-bold text-emerald-800 flex items-center gap-1">
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      <span>Menyimpan...</span>
                    </span>
                  )}
                </div>

                <div className="overflow-x-auto rounded-xl border border-emerald-200 bg-white">
                  <table className="w-full text-left border-collapse text-[11px]">
                    <thead>
                      <tr className="bg-slate-900 text-white">
                        <th className="p-2.5">No</th>
                        <th className="p-2.5 min-w-[220px]">Indikator Rencana Kinerja</th>
                        {INDONESIAN_MONTH_NAMES.map((mName) => (
                          <th key={mName} className="p-1.5 text-center font-mono">
                            {mName.slice(0, 3)}
                          </th>
                        ))}
                        <th className="p-2 text-center">Aksi Cepat</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {renkinProgressList.map((row) => {
                        const monthsArr =
                          Array.isArray(row.indicator.targetBulanan) &&
                          row.indicator.targetBulanan.length === 12
                            ? row.indicator.targetBulanan
                            : Array(12).fill(0);
                        return (
                          <tr key={`mat_${row.indicator.id}`} className="hover:bg-slate-50">
                            <td className="p-2 font-mono font-black text-slate-700">
                              #{row.indicator.itemNumber}
                            </td>
                            <td className="p-2 font-bold text-slate-900">
                              {row.indicator.title}
                            </td>
                            {monthsArr.map((val, mIdx) => {
                              const active = Number(val) > 0;
                              return (
                                <td key={mIdx} className="p-1 text-center">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleToggleIndicatorMonth(row.indicator.id, mIdx)
                                    }
                                    title={`${INDONESIAN_MONTH_NAMES[mIdx]}: ${
                                      active ? `Dikerjakan (target ${val})` : 'Tidak dikerjakan'
                                    }`}
                                    className={`w-7 h-7 rounded-lg font-mono font-black text-[10px] cursor-pointer transition ${
                                      active
                                        ? 'bg-emerald-600 text-white hover:bg-emerald-700 shadow-2xs'
                                        : 'bg-slate-100 text-slate-400 hover:bg-slate-200'
                                    }`}
                                  >
                                    {active ? val : '–'}
                                  </button>
                                </td>
                              );
                            })}
                            <td className="p-1.5 whitespace-nowrap text-center">
                              <div className="inline-flex gap-1">
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleApplyIndicatorMonthPreset(row.indicator.id, 'all')
                                  }
                                  className="px-1.5 py-0.5 rounded bg-indigo-50 hover:bg-indigo-100 text-indigo-800 font-bold text-[10px] cursor-pointer"
                                >
                                  Semua
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleApplyIndicatorMonthPreset(row.indicator.id, 'akhir_sem')
                                  }
                                  className="px-1.5 py-0.5 rounded bg-amber-50 hover:bg-amber-100 text-amber-800 font-bold text-[10px] cursor-pointer"
                                >
                                  Jun/Des
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {isAddRenkinOpen && (
              <form
                onSubmit={handleAddRenkinIndicator}
                className="p-4 rounded-2xl bg-indigo-50/70 border border-indigo-200 grid grid-cols-1 md:grid-cols-12 gap-3 items-end"
              >
                <div className="md:col-span-5">
                  <label className="block text-[11px] font-extrabold text-slate-700 mb-1">
                    Indikator Kinerja Individu
                  </label>
                  <input
                    type="text"
                    value={newRenkinTitle}
                    onChange={(e) => setNewRenkinTitle(e.target.value)}
                    placeholder="Contoh: Laporan Pendampingan Kelas..."
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-bold outline-none focus:border-indigo-600"
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="block text-[11px] font-extrabold text-slate-700 mb-1">
                    Target Tahunan
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={newRenkinTargetYear}
                    onChange={(e) => setNewRenkinTargetYear(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-bold outline-none"
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="block text-[11px] font-extrabold text-slate-700 mb-1">
                    Target / Bulan
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={newRenkinTargetMonth}
                    onChange={(e) => setNewRenkinTargetMonth(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-bold outline-none"
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="block text-[11px] font-extrabold text-slate-700 mb-1">
                    Realisasi
                  </label>
                  <select
                    value={newRenkinMode}
                    onChange={(e) => setNewRenkinMode(e.target.value as RenkinRealizationMode)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-bold outline-none"
                  >
                    <option value="AKUMULASI">AKUMULASI</option>
                    <option value="ABSOLUT">ABSOLUT</option>
                  </select>
                </div>
                <div className="md:col-span-1 flex gap-1">
                  <button
                    type="submit"
                    className="w-full px-3 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-display font-black text-xs cursor-pointer"
                  >
                    Simpan
                  </button>
                </div>
              </form>
            )}

            <div className="space-y-2.5">
              {renkinProgressList.map((row) => {
                  const monthsArr =
                    Array.isArray(row.indicator.targetBulanan) &&
                    row.indicator.targetBulanan.length === 12
                      ? row.indicator.targetBulanan
                      : Array(12).fill(0);
                  const scheduledMonthNames = monthsArr
                    .map((v, idx) => (Number(v) > 0 ? INDONESIAN_MONTH_NAMES[idx].slice(0, 3) : null))
                    .filter(Boolean) as string[];
                  const isEditingThisSchedule = editingMonthScheduleId === row.indicator.id;

                  return (
                    <div
                      key={row.indicator.id}
                      className="p-3.5 rounded-2xl border border-slate-200 bg-slate-50/50 hover:bg-white transition space-y-3"
                    >
                      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                        <div className="space-y-1 flex-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="px-2 py-0.5 rounded-lg bg-slate-900 text-white font-mono font-black text-[10px]">
                              #{row.indicator.itemNumber}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded-lg text-[10px] font-black ${
                                row.indicator.realizationMode === 'ABSOLUT'
                                  ? 'bg-purple-100 text-purple-800'
                                  : 'bg-sky-100 text-sky-800'
                              }`}
                            >
                              {row.indicator.realizationMode}
                            </span>
                            {row.targetBulan > 0 ? (
                              <span className="px-2 py-0.5 rounded-lg bg-emerald-100 text-emerald-800 text-[10px] font-black">
                                Terjadwal {INDONESIAN_MONTH_NAMES[selectedMonth - 1]}
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded-lg bg-slate-200 text-slate-600 text-[10px] font-bold">
                                Tidak dijadwalkan {INDONESIAN_MONTH_NAMES[selectedMonth - 1]}
                              </span>
                            )}
                            {row.indicator.selectableGroup === 'item12' && (
                              <span className="px-2 py-0.5 rounded-lg bg-amber-100 text-amber-900 text-[10px] font-black">
                                Item 12 • Kokurikuler
                              </span>
                            )}
                            {row.indicator.selectableGroup === 'item13' && (
                              <span className="px-2 py-0.5 rounded-lg bg-teal-100 text-teal-900 text-[10px] font-black">
                                Item 13 • Ekstrakurikuler
                              </span>
                            )}
                            {row.indicator.source && row.indicator.source !== 'default' && (
                              <span className="px-2 py-0.5 rounded-lg bg-indigo-100 text-indigo-800 text-[10px] font-bold">
                                Sumber: {row.indicator.source === 'import_renkin' ? 'Impor Renkin' : row.indicator.source === 'import_activity' ? 'Impor Aktivitas' : 'Manual'}
                              </span>
                            )}
                          </div>
                          <h4 className="font-display font-extrabold text-xs sm:text-sm text-slate-900">
                            {row.indicator.title}
                          </h4>
                          <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-3">
                            <span>
                              Bulan {INDONESIAN_MONTH_NAMES[selectedMonth - 1]}:{' '}
                              <strong className="text-slate-800">
                                {row.realisasiBulan} / {row.targetBulan} {row.indicator.satuan}
                              </strong>{' '}
                              ({row.percentBulan}%)
                            </span>
                            <span>
                              Tahunan:{' '}
                              <strong className="text-indigo-800">
                                {row.realisasiTahunan} / {row.targetTahunan} {row.indicator.satuan}
                              </strong>{' '}
                              ({row.percentTahunan}%)
                            </span>
                            <span>
                              Dikerjakan di bulan:{' '}
                              <strong className="text-emerald-800">
                                {scheduledMonthNames.length === 12
                                  ? 'Semua Bulan (Jan–Des)'
                                  : scheduledMonthNames.length > 0
                                  ? scheduledMonthNames.join(', ')
                                  : 'Belum dijadwalkan'}
                              </strong>
                            </span>
                          </div>
                        </div>

                        <div className="flex flex-col sm:flex-row md:flex-col items-stretch sm:items-center md:items-end gap-2 shrink-0">
                          <div className="w-full md:w-56 space-y-1">
                            <div className="flex items-center justify-between text-[11px] font-black text-slate-700">
                              <span>Progres Tahunan</span>
                              <span>
                                {row.realisasiTahunan}/{row.targetTahunan} ({row.percentTahunan}%)
                              </span>
                            </div>
                            <div className="h-2 rounded-full bg-slate-200 overflow-hidden">
                              <div
                                className="h-full bg-emerald-500 transition-all"
                                style={{ width: `${row.percentTahunan}%` }}
                              />
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              setEditingMonthScheduleId((prev) =>
                                prev === row.indicator.id ? null : row.indicator.id
                              )
                            }
                            className={`px-3 py-1.5 rounded-xl text-[11px] font-display font-extrabold flex items-center gap-1.5 cursor-pointer transition ${
                              isEditingThisSchedule
                                ? 'bg-indigo-600 text-white'
                                : 'bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200'
                            }`}
                          >
                            <SlidersHorizontal className="w-3.5 h-3.5" />
                            <span>
                              {isEditingThisSchedule
                                ? 'Tutup Jadwal Bulan'
                                : 'Atur Bulan Pengerjaan'}
                            </span>
                          </button>
                        </div>
                      </div>

                      {isEditingThisSchedule && (
                        <div className="p-3 rounded-2xl bg-indigo-50/70 border border-indigo-200 space-y-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-[11px] font-black text-indigo-950">
                              Pilih bulan pengerjaan &amp; target jumlah ({row.indicator.satuan}):
                            </span>
                            <div className="flex flex-wrap gap-1.5">
                              {(
                                [
                                  { key: 'all', label: 'Semua (Jan–Des)' },
                                  { key: 'sem1', label: 'Sem 1 (Jul–Des)' },
                                  { key: 'sem2', label: 'Sem 2 (Jan–Jun)' },
                                  { key: 'awal_sem', label: 'Awal Sem (Jan & Jul)' },
                                  { key: 'akhir_sem', label: 'Akhir Sem (Jun & Des)' },
                                  { key: 'clear', label: 'Kosongkan' },
                                ] as const
                              ).map((p) => (
                                <button
                                  key={p.key}
                                  type="button"
                                  onClick={() =>
                                    handleApplyIndicatorMonthPreset(row.indicator.id, p.key)
                                  }
                                  className="px-2 py-1 rounded-lg bg-white hover:bg-indigo-100 border border-indigo-200 text-[10px] font-extrabold text-indigo-900 cursor-pointer"
                                >
                                  {p.label}
                                </button>
                              ))}
                            </div>
                          </div>

                          <div className="grid grid-cols-3 sm:grid-cols-6 lg:grid-cols-12 gap-1.5">
                            {INDONESIAN_MONTH_NAMES.map((mName, mIdx) => {
                              const val = Number(monthsArr[mIdx] || 0);
                              const active = val > 0;
                              return (
                                <div
                                  key={mName}
                                  className={`p-2 rounded-xl border text-center space-y-1 transition ${
                                    active
                                      ? 'bg-white border-emerald-400 shadow-2xs'
                                      : 'bg-slate-100/80 border-slate-200 opacity-75'
                                  }`}
                                >
                                  <label className="flex items-center justify-center gap-1 cursor-pointer">
                                    <input
                                      type="checkbox"
                                      checked={active}
                                      onChange={() =>
                                        handleToggleIndicatorMonth(row.indicator.id, mIdx)
                                      }
                                      className="w-3.5 h-3.5 accent-emerald-600 cursor-pointer"
                                    />
                                    <span className="text-[10px] font-black text-slate-800">
                                      {mName.slice(0, 3)}
                                    </span>
                                  </label>
                                  <input
                                    type="number"
                                    min={0}
                                    value={val}
                                    onChange={(e) =>
                                      handleSetIndicatorMonthValue(
                                        row.indicator.id,
                                        mIdx,
                                        Number(e.target.value)
                                      )
                                    }
                                    className="w-full px-1 py-0.5 rounded border border-slate-300 text-center font-mono font-bold text-[11px] bg-white"
                                  />
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
            </div>
          </div>
            </div>
          )}

          {/* 3 Kartu Rumus Persentase Wajib */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {/* 1. Penilaian Perilaku & Persentase Perilaku (Terkoneksi Penilaian Kepsek) */}
            <div className="bg-white rounded-3xl p-5 border border-purple-200 shadow-xs space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-extrabold uppercase tracking-wide text-purple-700">
                  1. Perilaku (Penilaian &amp; Persentase)
                </span>
                <span className="px-2.5 py-0.5 rounded-full bg-purple-100 text-purple-900 font-mono font-black text-xs">
                  {threePercentages.perilakuPercent.toLocaleString('id-ID')}%
                </span>
              </div>
              <div className="space-y-1">
                <div className="font-display font-black text-xl text-slate-900">
                  Persentase Perilaku: {threePercentages.perilakuPercent.toLocaleString('id-ID')}%{' '}
                  <span className="text-xs font-bold text-slate-500">
                    (Nilai Perilaku: {threePercentages.jumlahNilaiPerilaku})
                  </span>
                </div>
                <div className="text-xs font-bold text-purple-800">
                  Penilaian Perilaku:{' '}
                  <span className="font-mono font-black">
                    {threePercentages.perilakuPenilaianPercent.toLocaleString('id-ID')}%
                  </span>{' '}
                  <span className="text-[11px] font-normal text-slate-600">
                    ({threePercentages.jumlahNilaiPerilaku} / 14 × 100%)
                  </span>
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <span className="text-[11px] text-slate-500">
                  Sumber: <strong>Penilaian Perilaku Kepsek</strong>{' '}
                  {currentMonthTrendRow?.behaviorRecord ? (
                    <span className="text-emerald-700 font-bold">
                      ({currentMonthTrendRow.behaviorRecord.predikatPerilaku})
                    </span>
                  ) : (
                    <span className="text-amber-700 font-bold">(Belum dinilai)</span>
                  )}
                </span>
                {canEditBehavior && (
                  <button
                    type="button"
                    onClick={() => setSubTab('penilaian_perilaku')}
                    className="px-2.5 py-1 rounded-lg bg-purple-50 hover:bg-purple-100 text-purple-800 border border-purple-200 font-bold text-[10px] cursor-pointer"
                  >
                    Lihat Penilaian Kepsek
                  </button>
                )}
              </div>
            </div>

            {/* 2. Persentase Realisasi Indikator (Bulan Terpilih) */}
            <div className="bg-white rounded-3xl p-5 border border-teal-200 shadow-xs space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-extrabold uppercase tracking-wide text-teal-700">
                  2. Persentase Realisasi Indikator ({INDONESIAN_MONTH_NAMES[selectedMonth - 1]})
                </span>
                <span className="px-2.5 py-0.5 rounded-full bg-teal-100 text-teal-900 font-mono font-black text-xs">
                  {threePercentages.realisasiIndikatorBulanPercent.toLocaleString('id-ID')}%
                </span>
              </div>
              <div className="font-display font-black text-2xl text-slate-900">
                {threePercentages.realisasiIndikatorBulanPercent.toLocaleString('id-ID')}%{' '}
                <span className="text-xs font-bold text-slate-500">
                  ({threePercentages.scheduledTotalNilaiBulan} / {threePercentages.scheduledCountBulan} × 100%)
                </span>
              </div>
              <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                <div
                  className="h-full bg-teal-500 transition-all"
                  style={{ width: `${Math.min(100, threePercentages.realisasiIndikatorBulanPercent)}%` }}
                />
              </div>
              <p className="text-[11px] text-slate-500">
                Indikator bulan {INDONESIAN_MONTH_NAMES[selectedMonth - 1]}:{' '}
                <strong>{threePercentages.scheduledCountBulan}</strong> (Item 12/13:{' '}
                <strong>
                  {item1213Mode === 'both'
                    ? 'Keduanya'
                    : item1213Mode === 'item12_only'
                    ? 'Kokurikuler'
                    : 'Ekstrakurikuler'}
                </strong>
                ) • Tahunan: <strong>{threePercentages.totalNilaiIndikator}/{threePercentages.jumlahIndikator}</strong> ({threePercentages.realisasiIndikatorTahunanPercent.toLocaleString('id-ID')}%).
              </p>
            </div>

            {/* 3. Persentase Aktivitas (Cap Maksimum Target Bulanan) */}
            <div className="bg-white rounded-3xl p-5 border border-sky-200 shadow-xs space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-extrabold uppercase tracking-wide text-sky-700">
                  3. Persentase Aktivitas (Cap Target)
                </span>
                <span className="px-2.5 py-0.5 rounded-full bg-sky-100 text-sky-900 font-mono font-black text-xs">
                  {threePercentages.aktivitasPercent}%
                </span>
              </div>
              <div className="font-display font-black text-2xl text-slate-900">
                {threePercentages.aktivitasPercent}%{' '}
                <span className="text-xs font-bold text-slate-500">
                  ({threePercentages.countedWaktuAktivitasMenit.toLocaleString('id-ID')} /{' '}
                  {threePercentages.targetWaktuKinerjaBulanMenit.toLocaleString('id-ID')}m)
                </span>
              </div>
              <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                <div
                  className="h-full bg-sky-500 transition-all"
                  style={{ width: `${Math.min(100, threePercentages.aktivitasPercent)}%` }}
                />
              </div>
              <p className="text-[11px] text-slate-500">
                Total dibuat: <strong>{threePercentages.totalWaktuAktivitasMenit.toLocaleString('id-ID')}m</strong> → Dihitung:{' '}
                <code className="font-mono text-sky-800">
                  min({threePercentages.totalWaktuAktivitasMenit.toLocaleString('id-ID')},{' '}
                  {threePercentages.targetWaktuKinerjaBulanMenit.toLocaleString('id-ID')}) ={' '}
                  {threePercentages.countedWaktuAktivitasMenit.toLocaleString('id-ID')}m
                </code>
              </p>
            </div>
          </div>

          {/* Panel Utama Realisasi Indikator Kinerja */}
          <div className="bg-white rounded-3xl p-4 sm:p-5 border border-slate-200 shadow-xs space-y-4">
            {/* Filter Bar (sesuai referensi) */}
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-4">
                  <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={realFilterBelum}
                      onChange={(e) => setRealFilterBelum(e.target.checked)}
                      className="w-4 h-4 rounded border-2 border-pink-500 accent-pink-500 cursor-pointer"
                    />
                    <span className="text-xs font-bold text-slate-700">
                      Belum Input Realisasi
                    </span>
                  </label>

                  <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={realFilterSudah}
                      onChange={(e) => setRealFilterSudah(e.target.checked)}
                      className="w-4 h-4 rounded border-2 border-amber-400 accent-amber-400 cursor-pointer"
                    />
                    <span className="text-xs font-bold text-slate-700">
                      Sudah Input Realisasi (Pegawai)
                    </span>
                  </label>

                  <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={realFilterKepsek}
                      onChange={(e) => setRealFilterKepsek(e.target.checked)}
                      className="w-4 h-4 rounded border-2 border-emerald-500 accent-emerald-500 cursor-pointer"
                    />
                    <span className="text-xs font-bold text-slate-700">
                      Sudah Direalisasi Kepsek
                    </span>
                  </label>
                </div>

                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 font-medium">
                  <span className="inline-flex items-center gap-1">
                    <Info className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                    <span>Klik bulan bertarget untuk input realisasi:</span>
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-3.5 h-3.5 rounded border border-slate-300 bg-[repeating-linear-gradient(-45deg,#f8fafc,#f8fafc_2px,#cbd5e1_2px,#cbd5e1_3.5px)] inline-block" />
                    <span>Tidak ada target (terkunci)</span>
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-3.5 h-3.5 rounded border-2 border-pink-500 bg-white inline-block" />
                    <span>Belum direalisasi</span>
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-3.5 h-3.5 rounded border-2 border-amber-400 bg-amber-50 inline-block" />
                    <span>Input pegawai</span>
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-3.5 h-3.5 rounded border-2 border-emerald-500 bg-emerald-50 inline-block" />
                    <span>Realisasi Kepsek (selesai &amp; terkunci)</span>
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIsManageRenkinOpen((v) => !v)}
                  className={`px-3 py-2 rounded-xl font-display font-extrabold text-xs flex items-center gap-1.5 cursor-pointer border transition ${
                    isManageRenkinOpen
                      ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                      : 'bg-indigo-50 hover:bg-indigo-100 text-indigo-900 border-indigo-200'
                  }`}
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  <span>{isManageRenkinOpen ? 'Tutup Kelola Indikator' : 'Kelola Indikator & Jadwal'}</span>
                </button>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={realSearch}
                    onChange={(e) => setRealSearch(e.target.value)}
                    placeholder="Cari kegiatan..."
                    className="pl-8 pr-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold outline-none focus:border-sky-500 w-44"
                  />
                </div>
                <select
                  value={selectedMonth}
                  onChange={(e) => setSelectedMonth(Number(e.target.value))}
                  className="px-2.5 py-2 rounded-xl border border-slate-300 bg-white font-display font-bold text-xs text-slate-800"
                >
                  {INDONESIAN_MONTH_NAMES.map((mName, idx) => (
                    <option key={mName} value={idx + 1}>
                      {mName}
                    </option>
                  ))}
                </select>
                <select
                  value={selectedYear}
                  onChange={(e) => setSelectedYear(Number(e.target.value))}
                  className="px-2.5 py-2 rounded-xl border border-slate-300 bg-white font-display font-bold text-xs text-slate-800"
                >
                  {[2025, 2026, 2027, 2028].map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => {
                    setRealRefreshTick((t) => t + 1);
                    showToast('Data Rencana Kinerja dimuat ulang.', 'success');
                  }}
                  className="px-4 py-2 rounded-xl bg-sky-500 hover:bg-sky-600 text-white font-display font-extrabold text-xs flex items-center gap-1.5 cursor-pointer shadow-xs transition"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Muat Ulang</span>
                </button>
              </div>
            </div>

            {/* Tabel Target & Realisasi Bulanan (Jan-Des) */}
            <div className="overflow-x-auto rounded-2xl border border-slate-200">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-700">
                    <th colSpan={6} className="py-2 px-3 bg-slate-50" />
                    <th className="py-2 px-3 text-center font-display font-black text-[11px] uppercase tracking-wider border-l border-slate-200">
                      Target
                    </th>
                    <th colSpan={2} className="py-2 px-3 text-center font-display font-black text-[11px] uppercase tracking-wider border-l border-slate-200">
                      Rumus
                    </th>
                  </tr>
                  <tr className="bg-slate-100/80 border-b border-slate-200 text-slate-800">
                    <th className="py-2.5 px-3 font-extrabold text-center w-32">Aksi</th>
                    <th className="py-2.5 px-2 font-extrabold text-center w-10">#</th>
                    <th className="py-2.5 px-3 font-extrabold min-w-[230px]">Kegiatan</th>
                    <th className="py-2.5 px-3 font-extrabold text-center w-24">Target Tahunan</th>
                    <th className="py-2.5 px-3 font-extrabold text-center w-20">Satuan</th>
                    <th className="py-2.5 px-3 font-extrabold text-center w-16">Waktu</th>
                    <th className="py-2.5 px-3 font-extrabold text-center border-l border-slate-200 min-w-[330px]">
                      Bulan
                    </th>
                    <th className="py-2.5 px-3 font-extrabold text-center border-l border-slate-200 w-24">
                      Capaian
                    </th>
                    <th className="py-2.5 px-3 font-extrabold text-center w-24">Realisasi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 bg-white">
                  {filteredRealizationRows.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="p-8 text-center text-slate-500 font-semibold">
                        Tidak ada indikator yang cocok dengan filter yang dipilih.
                      </td>
                    </tr>
                  ) : (
                    filteredRealizationRows.map((row) => {
                      const ind = row.indicator;
                      const monthlyTargets =
                        Array.isArray(ind.targetBulanan) && ind.targetBulanan.length === 12
                          ? ind.targetBulanan
                          : Array(12).fill(0);
                      const activeMonthsCount = monthlyTargets.filter((v) => Number(v) > 0).length || 1;
                      const matchingReals = primaryIndicatorRealizations.filter(
                        (r) => r.year === selectedYear && doesIndicatorRealizationMatch(r, ind)
                      );

                      const hasAnyEditableMonth = monthlyTargets.some((v, idx) => {
                        if (Number(v) <= 0) return false;
                        const saved = matchingReals.find((r) => r.month === idx + 1);
                        return !saved?.kepsekVerified;
                      });

                      return (
                        <tr key={ind.id} className="hover:bg-slate-50/70 align-middle">
                          <td className="p-3 text-center">
                            <div className="flex flex-col items-center gap-1.5">
                              <button
                                type="button"
                                disabled={!hasAnyEditableMonth}
                                onClick={() => openRealizationModal(ind)}
                                title={
                                  hasAnyEditableMonth
                                    ? 'Input atau edit realisasi indikator'
                                    : 'Semua bulan bertarget sudah selesai dinilai Kepala Sekolah'
                                }
                                className={`w-full max-w-[122px] px-2.5 py-1.5 rounded-full font-display font-bold text-[11px] flex items-center justify-center gap-1 shadow-2xs transition ${
                                  hasAnyEditableMonth
                                    ? 'bg-sky-500 hover:bg-sky-600 text-white cursor-pointer'
                                    : 'bg-emerald-100 text-emerald-800 border border-emerald-300 cursor-not-allowed'
                                }`}
                              >
                                {hasAnyEditableMonth ? (
                                  <>
                                    <Edit3 className="w-3 h-3 shrink-0" />
                                    <span>{isKepsekActor ? 'Nilai Realisasi' : 'Input Realisasi'}</span>
                                  </>
                                ) : (
                                  <>
                                    <CheckCircle2 className="w-3 h-3 shrink-0" />
                                    <span>Selesai Dinilai</span>
                                  </>
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() => setDetailModalIndicator(ind)}
                                className="w-full max-w-[122px] px-2.5 py-1 rounded-full bg-white hover:bg-sky-50 text-sky-600 border border-sky-400 font-display font-bold text-[11px] flex items-center justify-center gap-1 cursor-pointer transition"
                              >
                                <ListChecks className="w-3 h-3 shrink-0" />
                                <span>Detail</span>
                              </button>
                            </div>
                          </td>
                          <td className="p-3 text-center font-mono font-bold text-slate-700">
                            {ind.itemNumber}
                          </td>
                          <td className="p-3">
                            <div className="font-semibold text-slate-900 leading-snug">
                              {ind.title}
                            </div>
                            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px]">
                              <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 font-bold">
                                Realisasi Tahunan: {row.realisasiTahunan}/{row.targetTahunan} ({row.percentTahunan}%)
                              </span>
                              {matchingReals.filter((r) => !r.kepsekVerified).length > 0 && (
                                <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 font-bold">
                                  {matchingReals.filter((r) => !r.kepsekVerified).length} input pegawai
                                </span>
                              )}
                              {matchingReals.filter((r) => r.kepsekVerified).length > 0 && (
                                <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-bold">
                                  {matchingReals.filter((r) => r.kepsekVerified).length} dinilai Kepsek
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="p-3 text-center font-mono font-bold text-slate-800">
                            {row.targetTahunan}
                          </td>
                          <td className="p-3 text-center text-slate-700 font-medium lowercase">
                            {ind.satuan}
                          </td>
                          <td className="p-3 text-center font-mono font-bold text-slate-800">
                            {activeMonthsCount}
                          </td>
                          <td className="p-3 border-l border-slate-200">
                            <div className="grid grid-cols-6 gap-1.5 min-w-[330px]">
                              {INDONESIAN_MONTH_NAMES.map((mName, mIdx) => {
                                const mNum = mIdx + 1;
                                const mTarget = Number(monthlyTargets[mIdx] || 0);
                                const savedM = matchingReals.find((r) => r.month === mNum);
                                const mShort = mName === 'Agustus' ? 'Agt' : mName.slice(0, 3);
                                const mPrefix = `${selectedYear}-${String(mNum).padStart(2, '0')}-`;
                                const mActsCount = activities.filter(
                                  (a) =>
                                    a.date.startsWith(mPrefix) &&
                                    a.statusValidasi !== 'Ditolak' &&
                                    (a.indikatorId === ind.id ||
                                      a.indikatorKinerja
                                        .toLowerCase()
                                        .includes(ind.title.toLowerCase().replace(/^jumlah\s+/i, '').slice(0, 18)))
                                ).length;

                                const hasTarget = mTarget > 0;
                                const isKepsekRealized = Boolean(hasTarget && savedM?.kepsekVerified);
                                const isPegawaiRealized = Boolean(hasTarget && savedM && !savedM.kepsekVerified);
                                const isBelumRealized = hasTarget && !savedM;
                                const isBoxClickable = hasTarget && !isKepsekRealized;

                                const displayedRealVal =
                                  savedM?.kepsekVerified && savedM?.kepsekRealisasi !== undefined
                                    ? savedM.kepsekRealisasi
                                    : savedM?.realisasi;

                                const statusLabel = !hasTarget
                                  ? 'Tidak ada kinerja pada bulan ini (non-aktif)'
                                  : isKepsekRealized
                                  ? `Selesai dinilai Kepala Sekolah: ${displayedRealVal} ${ind.satuan} (terkunci)`
                                  : isPegawaiRealized
                                  ? `Sudah input realisasi pegawai: ${displayedRealVal} ${ind.satuan}${savedM?.keterangan ? ` (${savedM.keterangan})` : ''}`
                                  : 'Belum direalisasi (klik untuk input)';

                                const tooltipText = [
                                  `${mName} ${selectedYear}`,
                                  `Target: ${hasTarget ? `${mTarget} ${ind.satuan}` : 'Tidak ada target (-)'}`,
                                  statusLabel,
                                  mActsCount > 0 ? `Aktivitas Tercatat: ${mActsCount} entri` : null,
                                ]
                                  .filter(Boolean)
                                  .join(' | ');

                                return (
                                  <button
                                    key={mName}
                                    type="button"
                                    disabled={!isBoxClickable}
                                    aria-disabled={!isBoxClickable}
                                    title={tooltipText}
                                    onClick={() => {
                                      if (!isBoxClickable) return;
                                      openRealizationModal(ind, mNum);
                                    }}
                                    className={`relative rounded-lg px-1 py-1 text-center transition ${
                                      !hasTarget
                                        ? 'border border-slate-300 bg-[repeating-linear-gradient(-45deg,#f8fafc,#f8fafc_4px,#cbd5e1_4px,#cbd5e1_5.5px)] text-slate-400 cursor-not-allowed'
                                        : isKepsekRealized
                                        ? 'border-2 border-emerald-500 bg-emerald-50 text-emerald-950 shadow-2xs cursor-not-allowed'
                                        : isPegawaiRealized
                                        ? 'border-2 border-amber-400 bg-amber-50/70 text-amber-950 hover:bg-amber-100/80 shadow-2xs cursor-pointer'
                                        : 'border-2 border-pink-500 bg-white text-slate-900 hover:bg-pink-50 shadow-2xs cursor-pointer'
                                    } ${
                                      mNum === selectedMonth && hasTarget
                                        ? 'ring-2 ring-sky-400/60 ring-offset-1'
                                        : ''
                                    }`}
                                  >
                                    <div className="text-[10px] font-bold leading-tight">{mShort}</div>
                                    <div className="text-[11px] font-mono font-bold leading-tight mt-0.5">
                                      {hasTarget ? mTarget : '-'}
                                    </div>
                                    {hasTarget && savedM && (
                                      <div
                                        className={`text-[9px] font-black leading-none mt-0.5 ${
                                          isKepsekRealized ? 'text-emerald-700' : 'text-amber-700'
                                        }`}
                                      >
                                        R:{displayedRealVal}
                                      </div>
                                    )}
                                  </button>
                                );
                              })}
                            </div>
                          </td>
                          <td className="p-3 text-center border-l border-slate-200 font-bold text-slate-800 uppercase">
                            NORMAL
                          </td>
                          <td className="p-3 text-center font-bold text-slate-800 uppercase">
                            {ind.realizationMode}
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

      {/* =================================================================== */}
      {/* SUB-TAB 3: CAPAIAN KINERJA BULANAN (HASIL KERJA + PERILAKU + RENKIN) */}
      {/* =================================================================== */}
      {subTab === 'cek_capaian' && (
        <div className="space-y-4">
          <div className="space-y-4 print:hidden">
          {/* Toolbar Bulan & Tahun Capaian Bulanan */}
          <div className="bg-white rounded-3xl p-4 border border-slate-200 shadow-xs flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handlePrevMonth}
                className="w-9 h-9 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <select
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(Number(e.target.value))}
                className="px-3 py-2 rounded-xl border border-slate-300 bg-white font-display font-extrabold text-xs text-slate-800"
              >
                {INDONESIAN_MONTH_NAMES.map((mName, idx) => (
                  <option key={mName} value={idx + 1}>
                    {mName}
                  </option>
                ))}
              </select>
              <select
                value={selectedYear}
                onChange={(e) => setSelectedYear(Number(e.target.value))}
                className="px-3 py-2 rounded-xl border border-slate-300 bg-white font-display font-extrabold text-xs text-slate-800"
              >
                {[2025, 2026, 2027, 2028].map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={handleNextMonth}
                className="w-9 h-9 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  try {
                    const monthLabel = INDONESIAN_MONTH_NAMES[selectedMonth - 1] || String(selectedMonth);
                    const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
                    pdf.setFont('helvetica', 'bold');
                    pdf.setFontSize(11);
                    pdf.text('PEMERINTAH PROVINSI DKI JAKARTA • DINAS PENDIDIKAN', 105, 14, { align: 'center' });
                    pdf.setFontSize(13);
                    pdf.text((profileSettings.unitKerja || profile?.name || 'SDN RAWA BADAK UTARA 21').toUpperCase(), 105, 20, { align: 'center' });
                    pdf.setFont('helvetica', 'normal');
                    pdf.setFontSize(8.5);
                    pdf.text(`NPSN: ${safeNpsn} • Jl. F. Gg. L. Rt.01/05 No.35, Koja, Jakarta Utara`, 105, 25, { align: 'center' });
                    pdf.setLineWidth(0.6);
                    pdf.line(14, 28, 196, 28);

                    pdf.setFont('helvetica', 'bold');
                    pdf.setFontSize(11);
                    pdf.text(`LAPORAN CAPAIAN KINERJA BULANAN PEGAWAI`, 105, 35, { align: 'center' });
                    pdf.setFont('helvetica', 'normal');
                    pdf.setFontSize(9.5);
                    pdf.text(`Periode: ${monthLabel} ${selectedYear}`, 105, 41, { align: 'center' });

                    autoTable(pdf, {
                      startY: 46,
                      body: [
                        ['Nama Pegawai', profileSettings.pegawaiNama || '-', 'Pejabat Penilai', profileSettings.penilaiNama || 'Darti Isyanti, M.Pd'],
                        ['NIP / NRK', profileSettings.pegawaiNip || '-', 'NIP Pejabat Penilai', profileSettings.penilaiNip || '197710102017082001'],
                        ['Jabatan / Gol.', `${profileSettings.pegawaiJabatan || 'Guru Kelas'} (${profileSettings.pegawaiGolongan || 'IX'})`, 'Predikat Periodik', currentMonthTrendRow?.periodicPredicate || 'Menunggu Nilai Perilaku'],
                      ],
                      theme: 'grid',
                      styles: { fontSize: 8.5, cellPadding: 2, textColor: [0, 0, 0], lineColor: [0, 0, 0], lineWidth: 0.2 },
                      columnStyles: { 0: { fontStyle: 'bold', cellWidth: 32 }, 1: { cellWidth: 60 }, 2: { fontStyle: 'bold', cellWidth: 35 }, 3: { cellWidth: 55 } },
                    });

                    const yAfterMeta = ((pdf as any).lastAutoTable?.finalY || 72) + 6;
                    pdf.setFont('helvetica', 'bold');
                    pdf.setFontSize(9.5);
                    pdf.text('A. Ringkasan 3 Persentase Kinerja Wajib', 14, yAfterMeta);

                    autoTable(pdf, {
                      startY: yAfterMeta + 3,
                      head: [['Komponen Kinerja', 'Rincian Hitungan', 'Capaian']],
                      body: [
                        ['1. Penilaian Perilaku Kerja (Kepsek)', `${threePercentages.jumlahNilaiPerilaku} / 14 × 100%`, `${threePercentages.perilakuPercent.toLocaleString('id-ID')}%`],
                        [`2. Realisasi Indikator (${monthLabel})`, `${threePercentages.scheduledTotalNilaiBulan} / ${threePercentages.scheduledCountBulan} indikator`, `${threePercentages.realisasiIndikatorBulanPercent.toLocaleString('id-ID')}%`],
                        ['3. Aktivitas Harian (Cap Target)', `${threePercentages.countedWaktuAktivitasMenit.toLocaleString('id-ID')} / ${threePercentages.targetWaktuKinerjaBulanMenit.toLocaleString('id-ID')} menit`, `${threePercentages.aktivitasPercent}%`],
                      ],
                      theme: 'grid',
                      styles: { fontSize: 8.5, cellPadding: 2.2, textColor: [0, 0, 0], lineColor: [0, 0, 0], lineWidth: 0.2 },
                      headStyles: { fillColor: [240, 240, 240], textColor: [0, 0, 0], fontStyle: 'bold' },
                      columnStyles: { 2: { halign: 'center', fontStyle: 'bold', cellWidth: 26 } },
                    });

                    const yAfterSummary = ((pdf as any).lastAutoTable?.finalY || 110) + 6;
                    pdf.setFont('helvetica', 'bold');
                    pdf.setFontSize(9.5);
                    pdf.text('B. Rincian Realisasi Rencana Kinerja (Renkin) Bulanan', 14, yAfterSummary);

                    autoTable(pdf, {
                      startY: yAfterSummary + 3,
                      head: [['No', 'Indikator Rencana Kinerja', 'Target Bulan', 'Realisasi', 'Capaian']],
                      body: scheduledRenkinProgress.map((row, i) => [
                        String(i + 1),
                        row.indicator.title,
                        `${row.targetBulan} ${row.indicator.satuan || ''}`.trim(),
                        `${row.realisasiBulan} ${row.indicator.satuan || ''}`.trim(),
                        `${row.percentBulan}%`,
                      ]),
                      theme: 'grid',
                      styles: { fontSize: 8, cellPadding: 2, textColor: [0, 0, 0], lineColor: [0, 0, 0], lineWidth: 0.2 },
                      headStyles: { fillColor: [240, 240, 240], textColor: [0, 0, 0], fontStyle: 'bold' },
                      columnStyles: { 0: { halign: 'center', cellWidth: 10 }, 2: { halign: 'center', cellWidth: 26 }, 3: { halign: 'center', cellWidth: 26 }, 4: { halign: 'center', cellWidth: 20 } },
                    });

                    const sigY = Math.min(252, ((pdf as any).lastAutoTable?.finalY || 200) + 12);
                    pdf.setFont('helvetica', 'normal');
                    pdf.setFontSize(9);
                    pdf.text('Pejabat Penilai / Kepala Sekolah,', 20, sigY);
                    pdf.text(`Jakarta, ${monthLabel} ${selectedYear}`, 132, sigY - 5);
                    pdf.text('Pegawai Yang Dinilai,', 132, sigY);
                    const penilaiTeacher = teachers.find(
                      (t) =>
                        (t.penugasan || '').trim().toLowerCase() === 'kepala sekolah' ||
                        (profileSettings.penilaiNama &&
                          t.nama.toLowerCase() === profileSettings.penilaiNama.toLowerCase())
                    );
                    const pegawaiTeacher = teachers.find(
                      (t) =>
                        (profileSettings.pegawaiNip &&
                          t.nip.replace(/\D/g, '') === profileSettings.pegawaiNip.replace(/\D/g, '')) ||
                        (profileSettings.pegawaiNama &&
                          t.nama.toLowerCase() === profileSettings.pegawaiNama.toLowerCase())
                    );
                    const penilaiNipText = formatNipLabel(
                      penilaiTeacher?.statusPegawai || profile?.kepalaSekolah?.status || 'PNS',
                      profileSettings.penilaiNip || '197710102017082001'
                    );
                    const pegawaiNipText = formatNipLabel(
                      pegawaiTeacher?.statusPegawai || profileSettings.pegawaiStatus || 'PPPK',
                      profileSettings.pegawaiNip
                    );
                    pdf.setFont('helvetica', 'bold');
                    pdf.text(profileSettings.penilaiNama || 'Darti Isyanti, M.Pd', 20, sigY + 18);
                    pdf.text(profileSettings.pegawaiNama || '-', 132, sigY + 18);
                    pdf.setFont('helvetica', 'normal');
                    pdf.text(penilaiNipText, 20, sigY + 23);
                    pdf.text(pegawaiNipText, 132, sigY + 23);

                    pdf.save(`Laporan_Kinerja_Bulanan_${monthLabel}_${selectedYear}.pdf`);
                    showToast(`Laporan Kinerja Bulanan (${monthLabel} ${selectedYear}) PDF berhasil diunduh!`, 'success');
                  } catch {
                    showToast('Gagal membuat file PDF laporan kinerja bulanan.', 'error');
                  }
                }}
                className="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-display font-extrabold text-xs flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Unduh Laporan Bulanan (PDF)</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  try {
                    exportMonthlyPerformanceToExcel({
                      year: selectedYear,
                      month: selectedMonth,
                      profileSettings,
                      trend: yearlyMonthlyTrend,
                      renkinProgress: renkinProgressList,
                      behaviorRecord: currentMonthTrendRow?.behaviorRecord,
                    });
                    showToast(
                      `Laporan Capaian Kinerja Bulanan (${INDONESIAN_MONTH_NAMES[selectedMonth - 1]} ${selectedYear}) berhasil diunduh!`,
                      'success'
                    );
                  } catch {
                    showToast('Gagal mengekspor laporan capaian bulanan.', 'error');
                  }
                }}
                className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-display font-extrabold text-xs flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Ekspor Capaian Bulanan (.xlsx)</span>
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-900 text-white font-display font-extrabold text-xs flex items-center gap-1.5 cursor-pointer no-print"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Cetak Formal</span>
              </button>
            </div>
          </div>

          {/* 3 Kartu Rumus Persentase Wajib (Perilaku Terkoneksi Kepsek, Realisasi Indikator Bulan Terpilih, Aktivitas Ter-Cap) */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="bg-white rounded-3xl p-4 border border-purple-200 shadow-xs space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-extrabold uppercase text-purple-700">
                  Perilaku (Penilaian &amp; Persentase)
                </span>
                <span className="px-2 py-0.5 rounded-full bg-purple-100 text-purple-900 font-mono font-black text-xs">
                  {threePercentages.perilakuPercent.toLocaleString('id-ID')}%
                </span>
              </div>
              <div className="font-display font-black text-lg text-slate-900">
                Persentase: {threePercentages.perilakuPercent.toLocaleString('id-ID')}%{' '}
                <span className="text-xs font-bold text-slate-500">
                  (Nilai Perilaku: {threePercentages.jumlahNilaiPerilaku})
                </span>
              </div>
              <div className="text-[11px] font-bold text-purple-800">
                Penilaian Perilaku: {threePercentages.perilakuPenilaianPercent.toLocaleString('id-ID')}% ({threePercentages.jumlahNilaiPerilaku}/14 × 100%)
              </div>
              <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                <span>
                  {currentMonthTrendRow?.behaviorRecord
                    ? currentMonthTrendRow.behaviorRecord.predikatPerilaku
                    : 'Menunggu Penilaian Kepsek'}
                </span>
                {canEditBehavior && !currentMonthTrendRow?.behaviorRecord && (
                  <button
                    type="button"
                    onClick={() => setSubTab('penilaian_perilaku')}
                    className="px-2 py-0.5 rounded-lg bg-purple-600 text-white font-bold text-[10px] cursor-pointer"
                  >
                    Nilai Sekarang
                  </button>
                )}
              </div>
            </div>

            <div className="bg-white rounded-3xl p-4 border border-teal-200 shadow-xs space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-extrabold uppercase text-teal-700">
                  Persentase Realisasi Indikator ({INDONESIAN_MONTH_NAMES[selectedMonth - 1]})
                </span>
                <span className="px-2 py-0.5 rounded-full bg-teal-100 text-teal-900 font-mono font-black text-xs">
                  {threePercentages.realisasiIndikatorBulanPercent.toLocaleString('id-ID')}%
                </span>
              </div>
              <div className="font-display font-black text-xl text-slate-900">
                {threePercentages.realisasiIndikatorBulanPercent.toLocaleString('id-ID')}%{' '}
                <span className="text-xs font-bold text-slate-500">
                  ({threePercentages.scheduledTotalNilaiBulan} / {threePercentages.scheduledCountBulan} × 100%)
                </span>
              </div>
              <p className="text-[11px] text-slate-500">
                Bulan {INDONESIAN_MONTH_NAMES[selectedMonth - 1]}: <strong>{threePercentages.scheduledCountBulan}</strong> indikator • Tahunan:{' '}
                <strong>{threePercentages.realisasiIndikatorTahunanPercent.toLocaleString('id-ID')}%</strong>
              </p>
            </div>

            <div className="bg-white rounded-3xl p-4 border border-sky-200 shadow-xs space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-extrabold uppercase text-sky-700">
                  Persentase Aktivitas (Cap Maks. Target)
                </span>
                <span className="px-2 py-0.5 rounded-full bg-sky-100 text-sky-900 font-mono font-black text-xs">
                  {threePercentages.aktivitasPercent}%
                </span>
              </div>
              <div className="font-display font-black text-xl text-slate-900">
                {threePercentages.aktivitasPercent}%{' '}
                <span className="text-xs font-bold text-slate-500">
                  ({threePercentages.countedWaktuAktivitasMenit.toLocaleString('id-ID')} /{' '}
                  {threePercentages.targetWaktuKinerjaBulanMenit.toLocaleString('id-ID')}m)
                </span>
              </div>
              <p className="text-[11px] text-slate-500">
                min({threePercentages.totalWaktuAktivitasMenit.toLocaleString('id-ID')},{' '}
                {threePercentages.targetWaktuKinerjaBulanMenit.toLocaleString('id-ID')}) ={' '}
                <strong>{threePercentages.countedWaktuAktivitasMenit.toLocaleString('id-ID')}m</strong>
              </p>
            </div>
          </div>

          {/* 3 Kartu Ringkasan Capaian Kinerja Bulanan */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="bg-white rounded-3xl p-5 border border-slate-200 shadow-xs space-y-2">
              <div className="text-[11px] font-extrabold uppercase text-indigo-700">
                Menit Efektif ({INDONESIAN_MONTH_NAMES[selectedMonth - 1]})
              </div>
              <div className="font-display font-black text-2xl text-slate-900">
                {monthRecap.totalMinutes.toLocaleString('id-ID')}{' '}
                <span className="text-xs font-bold text-slate-500">
                  / {monthRecap.targetMinutes.toLocaleString('id-ID')}m
                </span>
              </div>
              <div className="h-2.5 rounded-full bg-slate-100 overflow-hidden">
                <div
                  className="h-full bg-indigo-600"
                  style={{ width: `${monthRecap.progressPercent}%` }}
                />
              </div>
              <p className="text-[11px] text-slate-500">
                <strong>{monthRecap.progressPercent}%</strong> dari target{' '}
                {monthCalendarStats.effectiveWorkDays} hari efektif.
              </p>
            </div>

            <div className="bg-white rounded-3xl p-5 border border-slate-200 shadow-xs space-y-2">
              <div className="text-[11px] font-extrabold uppercase text-emerald-700">
                Hasil Kerja &amp; Indikator Bulan Ini
              </div>
              <div className="font-display font-black text-2xl text-slate-900">
                {currentMonthTrendRow?.completedIndicatorsCount ?? 0} /{' '}
                {currentMonthTrendRow?.scheduledIndicatorsCount ?? 0}{' '}
                <span className="text-xs font-bold text-slate-500">Indikator</span>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-[11px] font-black">
                <span className="px-2.5 py-0.5 rounded-full bg-indigo-100 text-indigo-900">
                  Capaian: {currentMonthTrendRow?.indicatorPercent ?? 0}%
                </span>
                <span
                  className={`px-2.5 py-0.5 rounded-full ${
                    currentMonthTrendRow?.hasilKerjaCategory === 'Di atas ekspektasi'
                      ? 'bg-emerald-100 text-emerald-800'
                      : currentMonthTrendRow?.hasilKerjaCategory === 'Sesuai ekspektasi'
                      ? 'bg-sky-100 text-sky-800'
                      : 'bg-rose-100 text-rose-800'
                  }`}
                >
                  {currentMonthTrendRow?.hasilKerjaCategory}
                </span>
              </div>
            </div>

            <div className="bg-gradient-to-br from-slate-900 to-indigo-950 text-white rounded-3xl p-5 border border-indigo-800 shadow-xs space-y-2">
              <div className="text-[11px] font-extrabold uppercase text-amber-300">
                Predikat Kinerja Periodik Bulanan
              </div>
              <div className="font-display font-black text-2xl">
                {currentMonthTrendRow?.periodicPredicate || 'Menunggu Nilai Perilaku'}
              </div>
              <p className="text-[11px] text-indigo-200">
                Gabungan <strong>Hasil Kerja</strong> + <strong>Perilaku Kerja</strong> bulan{' '}
                {INDONESIAN_MONTH_NAMES[selectedMonth - 1]} {selectedYear}.
              </p>
            </div>
          </div>

          {/* Rekap Capaian Kinerja Pegawai (Bulanan) */}
          <div className="bg-white rounded-3xl p-5 border border-slate-200 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-display font-black text-base text-slate-900">
                  Rekap Capaian Kinerja Pegawai (Bulanan) — {INDONESIAN_MONTH_NAMES[selectedMonth - 1]} {selectedYear}
                </h3>
                <p className="text-xs text-slate-500">
                  Akumulasi hasil kinerja pegawai (Aktivitas 40% &amp; Rencana Kinerja 60% = Total 100%).
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSubTab('rekap_tahunan')}
                  className="px-3 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 text-xs font-extrabold cursor-pointer transition"
                >
                  Lihat Rekap Capaian Tahunan
                </button>
              </div>
            </div>

            <div className="overflow-x-auto rounded-2xl border border-slate-200">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-900 text-white">
                    <th className="p-3 font-extrabold text-center">No</th>
                    <th className="p-3 font-extrabold">NRK / NIP</th>
                    <th className="p-3 font-extrabold">Nama Pegawai</th>
                    <th className="p-3 font-extrabold">Jabatan</th>
                    <th className="p-3 font-extrabold text-center">Aktivitas (40%)</th>
                    <th className="p-3 font-extrabold text-center">Rencana Kinerja (60%)</th>
                    <th className="p-3 font-extrabold text-center">Total Kinerja</th>
                    <th className="p-3 font-extrabold">Hasil Kinerja / Predikat</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {behaviorRosterRows.map((row, idx) => {
                    const aktPct = Math.min(40, Math.round((monthRecap.progressPercent / 100) * 40));
                    const renPct = Math.min(60, Math.round(((currentMonthTrendRow?.indicatorPercent ?? 100) / 100) * 60));
                    const totalPct = aktPct + renPct;
                    const predikat = row.assessment?.predikatPerilaku || currentMonthTrendRow?.periodicPredicate || 'Sesuai Ekspektasi';
                    return (
                      <tr key={row.teacherId} className="hover:bg-slate-50">
                        <td className="p-3 text-center font-mono font-bold text-slate-700">{idx + 1}</td>
                        <td className="p-3 font-mono font-bold text-slate-700">{row.nrk}</td>
                        <td className="p-3 font-display font-black text-slate-900">{row.nama.toUpperCase()}</td>
                        <td className="p-3 font-semibold text-slate-700">{row.jabatan}</td>
                        <td className="p-3 text-center font-mono font-bold text-indigo-800">{aktPct}%</td>
                        <td className="p-3 text-center font-mono font-bold text-emerald-800">{renPct}%</td>
                        <td className="p-3 text-center font-mono font-black text-slate-900">{totalPct}%</td>
                        <td className="p-3">
                          <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-black ${
                            predikat === 'Di atas ekspektasi' ? 'bg-emerald-100 text-emerald-800' : 'bg-sky-100 text-sky-800'
                          }`}>
                            {predikat}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
          </div>

          {/* Tampilan Cetak Resmi Hitam Putih Capaian Kinerja Bulanan */}
          <div className="hidden print:block bg-white text-black p-4 space-y-4">
            <div className="text-center border-b-2 border-black pb-2">
              <div className="text-xs font-bold uppercase">Pemerintah Provinsi DKI Jakarta • Dinas Pendidikan</div>
              <div className="text-base font-black uppercase">{profileSettings.unitKerja || profile?.name || 'SDN RAWA BADAK UTARA 21'}</div>
              <div className="text-[11px]">NPSN: {safeNpsn} • Jl. F. Gg. L. Rt.01/05 No.35, Koja, Jakarta Utara</div>
            </div>
            <div className="text-center">
              <div className="text-sm font-black uppercase">Laporan Capaian Kinerja Bulanan Pegawai</div>
              <div className="text-xs">Periode: {INDONESIAN_MONTH_NAMES[selectedMonth - 1]} {selectedYear}</div>
            </div>
            <table className="w-full border-collapse border border-black text-xs">
              <tbody>
                <tr>
                  <td className="border border-black px-2 py-1 font-bold w-36">Nama Pegawai</td>
                  <td className="border border-black px-2 py-1">{profileSettings.pegawaiNama || '-'}</td>
                  <td className="border border-black px-2 py-1 font-bold w-36">Pejabat Penilai</td>
                  <td className="border border-black px-2 py-1">{profileSettings.penilaiNama || 'Darti Isyanti, M.Pd'}</td>
                </tr>
                <tr>
                  <td className="border border-black px-2 py-1 font-bold">NIP / NI PPPK / Jabatan</td>
                  <td className="border border-black px-2 py-1">
                    {formatNipLabel(
                      teachers.find(
                        (t) =>
                          (profileSettings.pegawaiNip &&
                            t.nip.replace(/\D/g, '') === profileSettings.pegawaiNip.replace(/\D/g, '')) ||
                          (profileSettings.pegawaiNama &&
                            t.nama.toLowerCase() === profileSettings.pegawaiNama.toLowerCase())
                      )?.statusPegawai ||
                        profileSettings.pegawaiStatus ||
                        'PPPK',
                      profileSettings.pegawaiNip
                    )}{' '}
                    / {profileSettings.pegawaiJabatan || 'Guru Kelas'}
                  </td>
                  <td className="border border-black px-2 py-1 font-bold">Predikat Periodik</td>
                  <td className="border border-black px-2 py-1 font-bold">{currentMonthTrendRow?.periodicPredicate || 'Menunggu Nilai Perilaku'}</td>
                </tr>
              </tbody>
            </table>
            <table className="w-full border-collapse border border-black text-xs">
              <thead>
                <tr className="bg-gray-100">
                  <th className="border border-black px-2 py-1 text-left">Komponen Persentase Wajib</th>
                  <th className="border border-black px-2 py-1 text-left">Rincian</th>
                  <th className="border border-black px-2 py-1 text-center w-24">Capaian</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td className="border border-black px-2 py-1">1. Penilaian Perilaku Kerja (Kepsek)</td>
                  <td className="border border-black px-2 py-1">{threePercentages.jumlahNilaiPerilaku} / 14 × 100%</td>
                  <td className="border border-black px-2 py-1 text-center font-bold">{threePercentages.perilakuPercent.toLocaleString('id-ID')}%</td>
                </tr>
                <tr>
                  <td className="border border-black px-2 py-1">2. Realisasi Indikator ({INDONESIAN_MONTH_NAMES[selectedMonth - 1]})</td>
                  <td className="border border-black px-2 py-1">{threePercentages.scheduledTotalNilaiBulan} / {threePercentages.scheduledCountBulan} indikator</td>
                  <td className="border border-black px-2 py-1 text-center font-bold">{threePercentages.realisasiIndikatorBulanPercent.toLocaleString('id-ID')}%</td>
                </tr>
                <tr>
                  <td className="border border-black px-2 py-1">3. Aktivitas Harian (Cap Maks. Target)</td>
                  <td className="border border-black px-2 py-1">{threePercentages.countedWaktuAktivitasMenit.toLocaleString('id-ID')} / {threePercentages.targetWaktuKinerjaBulanMenit.toLocaleString('id-ID')} menit</td>
                  <td className="border border-black px-2 py-1 text-center font-bold">{threePercentages.aktivitasPercent}%</td>
                </tr>
              </tbody>
            </table>
            <table className="w-full border-collapse border border-black text-[11px]">
              <thead>
                <tr className="bg-gray-100">
                  <th className="border border-black px-2 py-1 text-center w-8">No</th>
                  <th className="border border-black px-2 py-1 text-left">Indikator Rencana Kinerja (Renkin)</th>
                  <th className="border border-black px-2 py-1 text-center w-24">Target</th>
                  <th className="border border-black px-2 py-1 text-center w-24">Realisasi</th>
                  <th className="border border-black px-2 py-1 text-center w-20">Capaian</th>
                </tr>
              </thead>
              <tbody>
                {scheduledRenkinProgress.map((row, idx) => (
                  <tr key={row.indicator.id || idx}>
                    <td className="border border-black px-2 py-1 text-center">{idx + 1}</td>
                    <td className="border border-black px-2 py-1">{row.indicator.title}</td>
                    <td className="border border-black px-2 py-1 text-center">{row.targetBulan} {row.indicator.satuan || ''}</td>
                    <td className="border border-black px-2 py-1 text-center">{row.realisasiBulan} {row.indicator.satuan || ''}</td>
                    <td className="border border-black px-2 py-1 text-center font-bold">{row.percentBulan}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="pt-4 grid grid-cols-2 gap-8 text-xs">
              <div>
                <div>Pejabat Penilai / Kepala Sekolah,</div>
                <div className="h-14" />
                <div className="font-bold underline">{profileSettings.penilaiNama || 'Darti Isyanti, M.Pd'}</div>
                <div>
                  {formatNipLabel(
                    teachers.find(
                      (t) =>
                        (t.penugasan || '').trim().toLowerCase() === 'kepala sekolah' ||
                        (profileSettings.penilaiNama &&
                          t.nama.toLowerCase() === profileSettings.penilaiNama.toLowerCase())
                    )?.statusPegawai ||
                      profile?.kepalaSekolah?.status ||
                      'PNS',
                    profileSettings.penilaiNip || '197710102017082001'
                  )}
                </div>
              </div>
              <div>
                <div>Jakarta, {INDONESIAN_MONTH_NAMES[selectedMonth - 1]} {selectedYear}</div>
                <div>Pegawai Yang Dinilai,</div>
                <div className="h-14" />
                <div className="font-bold underline">{profileSettings.pegawaiNama || '-'}</div>
                <div>
                  {formatNipLabel(
                    teachers.find(
                      (t) =>
                        (profileSettings.pegawaiNip &&
                          t.nip.replace(/\D/g, '') === profileSettings.pegawaiNip.replace(/\D/g, '')) ||
                        (profileSettings.pegawaiNama &&
                          t.nama.toLowerCase() === profileSettings.pegawaiNama.toLowerCase())
                    )?.statusPegawai ||
                      profileSettings.pegawaiStatus ||
                      'PPPK',
                    profileSettings.pegawaiNip
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* SUB-TAB 3A: REKAPITULASI CAPAIAN KINERJA TAHUNAN (SUB MENU TERPISAH) */}
      {/* =================================================================== */}
      {subTab === 'rekap_tahunan' && (
        <div className="space-y-4">
          <div className="bg-white rounded-3xl p-4 border border-slate-200 shadow-xs flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-extrabold text-slate-700">Tahun Kinerja:</span>
              <select
                value={selectedYear}
                onChange={(e) => setSelectedYear(Number(e.target.value))}
                className="px-3 py-2 rounded-xl border border-slate-300 bg-white font-display font-extrabold text-xs text-slate-800"
              >
                {[2025, 2026, 2027, 2028].map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  try {
                    exportYearlyPerformanceToExcel({
                      year: selectedYear,
                      profileSettings,
                      trend: yearlyMonthlyTrend,
                      renkinProgress: renkinProgressList,
                    });
                    showToast(
                      `Rekapitulasi Capaian Kinerja Tahunan ${selectedYear} berhasil diunduh!`,
                      'success'
                    );
                  } catch {
                    showToast('Gagal mengekspor rekapitulasi tahunan.', 'error');
                  }
                }}
                className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-display font-extrabold text-xs flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Ekspor Rekap Tahunan (.xlsx)</span>
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-900 text-white font-display font-extrabold text-xs flex items-center gap-1.5 cursor-pointer no-print"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Cetak</span>
              </button>
            </div>
          </div>

          {/* 4 Kartu Ringkasan Tahunan */}
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
            <div className="bg-white rounded-3xl p-5 border border-slate-200 shadow-xs space-y-1.5">
              <div className="text-[11px] font-extrabold uppercase text-indigo-700">
                Total Menit Efektif ({selectedYear})
              </div>
              <div className="font-display font-black text-2xl text-slate-900">
                {yearlyRecapTotals.totalRealizedMinutes.toLocaleString('id-ID')}{' '}
                <span className="text-xs font-bold text-slate-500">
                  / {yearlyRecapTotals.totalTargetMinutes.toLocaleString('id-ID')}m
                </span>
              </div>
              <p className="text-[11px] text-slate-500">
                <strong>{yearlyRecapTotals.minutesPercent}%</strong> dari{' '}
                {yearlyRecapTotals.totalEffectiveWorkDays} hari kerja efektif setahun.
              </p>
            </div>

            <div className="bg-white rounded-3xl p-5 border border-slate-200 shadow-xs space-y-1.5">
              <div className="text-[11px] font-extrabold uppercase text-emerald-700">
                Rata-rata Capaian Indikator
              </div>
              <div className="font-display font-black text-2xl text-slate-900">
                {yearlyRecapTotals.avgIndicatorPercent}%
              </div>
              <span
                className={`inline-block px-2.5 py-0.5 rounded-full text-[11px] font-black ${
                  yearlyRecapTotals.annualHasilCategory === 'Di atas ekspektasi'
                    ? 'bg-emerald-100 text-emerald-800'
                    : yearlyRecapTotals.annualHasilCategory === 'Sesuai ekspektasi'
                    ? 'bg-sky-100 text-sky-800'
                    : 'bg-rose-100 text-rose-800'
                }`}
              >
                Hasil Kerja: {yearlyRecapTotals.annualHasilCategory}
              </span>
            </div>

            <div className="bg-white rounded-3xl p-5 border border-slate-200 shadow-xs space-y-1.5">
              <div className="text-[11px] font-extrabold uppercase text-purple-700">
                Rekap Perilaku Kerja (Kepsek)
              </div>
              <div className="font-display font-black text-2xl text-slate-900">
                {yearlyRecapTotals.assessedMonthsCount > 0
                  ? yearlyRecapTotals.avgBehaviorScore.toFixed(2)
                  : '–'}{' '}
                <span className="text-xs font-bold text-slate-500">
                  ({yearlyRecapTotals.assessedMonthsCount}/12 bulan dinilai)
                </span>
              </div>
              <div className="text-[11px] font-bold text-slate-600">
                {yearlyRecapTotals.annualBehaviorCategory || 'Belum ada penilaian perilaku'}
              </div>
            </div>

            <div className="bg-gradient-to-br from-slate-900 to-indigo-950 text-white rounded-3xl p-5 border border-indigo-800 shadow-xs space-y-1.5">
              <div className="text-[11px] font-extrabold uppercase text-amber-300">
                Predikat Kinerja Tahunan
              </div>
              <div className="font-display font-black text-2xl">
                {yearlyRecapTotals.annualPredicate || 'Menunggu Penilaian'}
              </div>
              <p className="text-[11px] text-indigo-200">
                Rata-rata predikat kinerja bulanan ({yearlyRecapTotals.assessedMonthsCount}/12 bulan dinilai{yearlyRecapTotals.annualPredicate ? ` • skor ${yearlyRecapTotals.annualPredicateAvgScore}/5` : ''}).
              </p>
            </div>
          </div>

          {/* Rekapitulasi Capaian Kinerja Pegawai (Tahunan) */}
          <div className="bg-white rounded-3xl p-5 border border-slate-200 shadow-xs space-y-3">
            <div>
              <h3 className="font-display font-black text-base text-slate-900">
                Rekapitulasi Capaian Kinerja Pegawai (Tahunan) — Tahun {selectedYear}
              </h3>
              <p className="text-xs text-slate-500">
                Akumulasi capaian kinerja tahunan pegawai (Aktivitas 40% &amp; Rencana Kinerja 60% = Total 100%).
              </p>
            </div>

            <div className="overflow-x-auto rounded-2xl border border-slate-200">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-900 text-white">
                    <th className="p-3 font-extrabold text-center">No</th>
                    <th className="p-3 font-extrabold">NRK / NIP</th>
                    <th className="p-3 font-extrabold">Nama Pegawai</th>
                    <th className="p-3 font-extrabold">Jabatan</th>
                    <th className="p-3 font-extrabold text-center">Aktivitas (40%)</th>
                    <th className="p-3 font-extrabold text-center">Rencana Kinerja (60%)</th>
                    <th className="p-3 font-extrabold text-center">Total Kinerja Tahunan</th>
                    <th className="p-3 font-extrabold">Hasil Kinerja / Predikat</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {behaviorRosterRows.map((row, idx) => {
                    const aktPct = Math.min(40, Math.round((yearlyRecapTotals.minutesPercent / 100) * 40));
                    const renPct = Math.min(60, Math.round((yearlyRecapTotals.avgIndicatorPercent / 100) * 60));
                    const totalPct = aktPct + renPct;
                    const predikat = row.assessment?.predikatPerilaku || yearlyRecapTotals.annualPredicate || 'Sesuai Ekspektasi';
                    return (
                      <tr key={row.teacherId} className="hover:bg-slate-50">
                        <td className="p-3 text-center font-mono font-bold text-slate-700">{idx + 1}</td>
                        <td className="p-3 font-mono font-bold text-slate-700">{row.nrk}</td>
                        <td className="p-3 font-display font-black text-slate-900">{row.nama.toUpperCase()}</td>
                        <td className="p-3 font-semibold text-slate-700">{row.jabatan}</td>
                        <td className="p-3 text-center font-mono font-bold text-indigo-800">{aktPct}%</td>
                        <td className="p-3 text-center font-mono font-bold text-emerald-800">{renPct}%</td>
                        <td className="p-3 text-center font-mono font-black text-slate-900">{totalPct}%</td>
                        <td className="p-3">
                          <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-black ${
                            predikat === 'Di atas ekspektasi' ? 'bg-emerald-100 text-emerald-800' : 'bg-sky-100 text-sky-800'
                          }`}>
                            {predikat}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* SUB-TAB 3A-0: VALIDASI REALISASI RENCANA KINERJA (KEPALA SEKOLAH) */}
      {/* =================================================================== */}
      {subTab === 'validasi_realisasi_renkin' && (
        <div className="space-y-4">
          {!selectedRenkinValTeacher ? (
            /* TAMPILAN 1: DAFTAR RENCANA KERJA */
            <div className="bg-white rounded-3xl p-5 sm:p-6 border border-slate-200 shadow-xs space-y-4">
              <div className="flex items-center gap-2.5">
                <TableIcon className="w-5 h-5 text-slate-700 shrink-0" />
                <h3 className="font-display text-lg text-slate-900">
                  <strong className="font-black">Daftar</strong>{' '}
                  <span className="font-light text-slate-600">Rencana Kerja</span>
                </h3>
              </div>

              {/* Pemilih Bulan & Tahun (November 2026 style) */}
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex items-stretch rounded-xl border border-slate-300 bg-white overflow-hidden focus-within:border-sky-500">
                  <select
                    value={selectedMonth}
                    onChange={(e) => setSelectedMonth(Number(e.target.value))}
                    className="pl-3 pr-2 py-2 text-xs font-semibold text-slate-800 bg-transparent outline-none cursor-pointer"
                  >
                    {INDONESIAN_MONTH_NAMES.map((mName, idx) => (
                      <option key={mName} value={idx + 1}>
                        {mName}
                      </option>
                    ))}
                  </select>
                  <select
                    value={selectedYear}
                    onChange={(e) => setSelectedYear(Number(e.target.value))}
                    className="px-2 py-2 text-xs font-semibold text-slate-800 bg-transparent outline-none cursor-pointer"
                  >
                    {[2025, 2026, 2027, 2028].map((y) => (
                      <option key={y} value={y}>
                        {y}
                      </option>
                    ))}
                  </select>
                  <div className="px-2.5 bg-slate-50 border-l border-slate-200 flex items-center justify-center text-slate-500">
                    <CalendarIcon className="w-4 h-4" />
                  </div>
                </div>
              </div>

              {/* Baris Kontrol: Data Perhalaman, Menampilkan Baris, Muat Ulang, Filter, Pencarian */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600">
                  <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl border border-slate-200 bg-white">
                    <span className="font-medium text-slate-700">Data Perhalaman</span>
                    <select
                      value={renkinValPageSize}
                      onChange={(e) => setRenkinValPageSize(Number(e.target.value))}
                      className="px-2 py-0.5 rounded-lg bg-sky-500 text-white font-black text-xs cursor-pointer outline-none"
                    >
                      <option value={15}>15</option>
                      <option value={30}>30</option>
                      <option value={0}>Semua</option>
                    </select>
                  </div>
                  <span className="italic text-[11px] text-slate-500">
                    Menampilkan baris {displayedRenkinValidationRows.length > 0 ? 1 : 0} -{' '}
                    {displayedRenkinValidationRows.length} dari {filteredRenkinValidationRows.length} baris
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setRealRefreshTick((t) => t + 1);
                      showToast('Daftar Rencana Kerja dimuat ulang.', 'success');
                    }}
                    className="px-4 py-2 rounded-xl bg-sky-500 hover:bg-sky-600 text-white font-display font-bold text-xs flex items-center gap-1.5 cursor-pointer shadow-xs transition"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Muat Ulang</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsRenkinValFilterOpen((v) => !v)}
                    className={`px-4 py-2 rounded-xl font-display font-bold text-xs flex items-center gap-1.5 cursor-pointer shadow-xs transition ${
                      isRenkinValFilterOpen || renkinValFilterMode !== 'semua'
                        ? 'bg-slate-800 text-white'
                        : 'bg-slate-600 hover:bg-slate-700 text-white'
                    }`}
                  >
                    <Filter className="w-3.5 h-3.5" />
                    <span>Filter</span>
                  </button>
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={renkinValSearch}
                      onChange={(e) => setRenkinValSearch(e.target.value)}
                      placeholder="Pencarian"
                      className="pl-8 pr-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold outline-none focus:border-sky-500 w-44 sm:w-52"
                    />
                  </div>
                </div>
              </div>

              {/* Filter Popover Bar */}
              {isRenkinValFilterOpen && (
                <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200 flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-bold text-slate-700">Filter Status Validasi:</span>
                  {(
                    [
                      { id: 'semua', label: 'Semua Pegawai' },
                      { id: 'belum', label: 'Ada Belum Divalidasi' },
                      { id: 'sudah', label: 'Sudah Divalidasi Semua' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setRenkinValFilterMode(opt.id)}
                      className={`px-3 py-1 rounded-xl font-bold cursor-pointer transition ${
                        renkinValFilterMode === opt.id
                          ? 'bg-sky-600 text-white'
                          : 'bg-white border border-slate-300 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              )}

              {/* Tabel Daftar Rencana Kerja */}
              <div className="overflow-x-auto rounded-2xl border border-slate-200">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 text-slate-700 border-b border-slate-200">
                      <th className="p-3 font-extrabold text-center w-28">Aksi</th>
                      <th className="p-3 font-extrabold text-center w-10">#</th>
                      <th className="p-3 font-extrabold">
                        <button
                          type="button"
                          onClick={() => {
                            setRenkinValSortField('nrk');
                            setRenkinValSortDir((d) =>
                              renkinValSortField === 'nrk' && d === 'asc' ? 'desc' : 'asc'
                            );
                          }}
                          className="inline-flex items-center gap-1 cursor-pointer hover:text-sky-700"
                        >
                          <span>NRK</span>
                          <ArrowUpDown className="w-3 h-3 text-slate-400" />
                        </button>
                      </th>
                      <th className="p-3 font-extrabold">
                        <button
                          type="button"
                          onClick={() => {
                            setRenkinValSortField('nama');
                            setRenkinValSortDir((d) =>
                              renkinValSortField === 'nama' && d === 'asc' ? 'desc' : 'asc'
                            );
                          }}
                          className="inline-flex items-center gap-1 cursor-pointer hover:text-sky-700"
                        >
                          <span>Nama</span>
                          <ArrowUpDown className="w-3 h-3 text-slate-400" />
                        </button>
                      </th>
                      <th className="p-3 font-extrabold">Jabatan</th>
                      <th className="p-3 font-extrabold">Unit Kerja</th>
                      <th className="p-3 font-extrabold text-center">Jumlah Target</th>
                      <th className="p-3 font-extrabold text-center">Sudah Input Realisasi</th>
                      <th className="p-3 font-extrabold text-center">Belum Divalidasi</th>
                      <th className="p-3 font-extrabold text-center">Sudah Divalidasi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 bg-white">
                    {displayedRenkinValidationRows.length === 0 ? (
                      <tr>
                        <td colSpan={10} className="p-8 text-center text-slate-500">
                          Tidak ada data pegawai pada filter yang dipilih.
                        </td>
                      </tr>
                    ) : (
                      displayedRenkinValidationRows.map((row, idx) => (
                        <tr key={row.teacherId} className="hover:bg-sky-50/40 transition">
                          <td className="p-3 text-center whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => setSelectedRenkinValTeacherId(row.teacherId)}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white hover:bg-sky-50 text-sky-600 border border-sky-400 font-display font-bold text-[11px] cursor-pointer transition shadow-2xs"
                            >
                              <Info className="w-3.5 h-3.5" />
                              <span>Detail</span>
                            </button>
                          </td>
                          <td className="p-3 text-center font-mono font-bold text-slate-700">
                            {idx + 1}
                          </td>
                          <td className="p-3 font-mono font-semibold text-slate-800">{row.nrk}</td>
                          <td className="p-3 font-display font-bold text-slate-900">
                            {row.nama.toUpperCase()}
                          </td>
                          <td className="p-3 font-semibold text-slate-700">{row.jabatan}</td>
                          <td className="p-3 font-semibold text-slate-700">{row.unitKerja}</td>
                          <td className="p-3 text-center font-mono font-bold text-slate-900">
                            {row.jumlahTarget}
                          </td>
                          <td className="p-3 text-center font-mono font-bold text-slate-900">
                            {row.sudahInputRealisasi}
                          </td>
                          <td
                            className={`p-3 text-center font-mono font-bold ${
                              row.belumDivalidasi > 0 ? 'text-amber-700' : 'text-slate-900'
                            }`}
                          >
                            {row.belumDivalidasi}
                          </td>
                          <td className="p-3 text-center font-mono font-bold text-emerald-700">
                            {row.sudahDivalidasi}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            /* TAMPILAN 2: VALIDASI RENCANA KINERJA PPPK (DETAIL PEGAWAI) */
            <div className="space-y-4">
              <div className="flex items-center gap-2.5">
                <User className="w-5 h-5 text-slate-700 shrink-0" />
                <h3 className="font-display text-lg text-slate-900">
                  <strong className="font-black">Validasi</strong>{' '}
                  <span className="font-light text-slate-600">Rencana Kinerja PPPK</span>
                </h3>
              </div>

              {/* Kartu Identitas Pegawai & Atasan + Tombol Kembali */}
              <div className="bg-white rounded-3xl p-5 sm:p-6 border border-slate-200 shadow-xs space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-x-8 gap-y-4 flex-1">
                    <div>
                      <div className="text-xs font-extrabold text-slate-700">Nama</div>
                      <div className="text-sm font-bold text-slate-800 mt-1">
                        {selectedRenkinValTeacher.nama.toUpperCase()} ({selectedRenkinValTeacher.nrk})
                      </div>
                    </div>
                    <div>
                      <div className="text-xs font-extrabold text-slate-700">Tahun</div>
                      <div className="mt-1">
                        <span className="inline-block px-2 py-0.5 bg-amber-100/80 text-slate-900 font-semibold text-sm rounded">
                          {selectedYear}
                        </span>
                      </div>
                    </div>
                    <div>
                      <div className="text-xs font-extrabold text-slate-700">Bulan</div>
                      <div className="mt-1">
                        <span className="inline-block px-2 py-0.5 bg-amber-100/80 text-slate-900 font-semibold text-sm rounded">
                          {INDONESIAN_MONTH_NAMES[selectedMonth - 1]}
                        </span>
                      </div>
                    </div>
                    <div>
                      <div className="text-xs font-extrabold text-slate-700">Jabatan</div>
                      <div className="text-xs sm:text-sm font-semibold text-slate-600 mt-1">
                        {selectedRenkinValTeacher.jabatan}
                      </div>
                    </div>
                    <div>
                      <div className="text-xs font-extrabold text-slate-700">Unit Kerja</div>
                      <div className="text-xs sm:text-sm font-semibold text-slate-600 mt-1">
                        {selectedRenkinValTeacher.unitKerja}
                      </div>
                    </div>
                    <div>
                      <div className="text-xs font-extrabold text-slate-700">Atasan</div>
                      <div className="text-xs sm:text-sm font-semibold text-slate-600 mt-1">
                        {(
                          profileSettings.penilaiNama ||
                          profile?.kepalaSekolah?.nama ||
                          'DARTI ISYANTI'
                        ).toUpperCase()}
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => setSelectedRenkinValTeacherId(null)}
                    className="px-4 py-2 rounded-xl bg-sky-500 hover:bg-sky-600 text-white font-display font-bold text-xs flex items-center gap-1.5 cursor-pointer shadow-xs transition shrink-0"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>Kembali</span>
                  </button>
                </div>
              </div>

              {/* Tabel Validasi Per Kegiatan */}
              <div className="bg-white rounded-3xl p-5 sm:p-6 border border-slate-200 shadow-xs space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="text-xs font-extrabold text-slate-700 flex items-center gap-1.5">
                      <ClipboardCheck className="w-4 h-4 text-slate-500" />
                      <span>Catatan :</span>
                    </div>
                    <p className="text-xs text-slate-600">
                      Cek kembali <strong>hasil perhitungan</strong> capaian <em>per kegiatan</em>,{' '}
                      <strong>validasi ulang</strong> jika tidak sesuai dengan{' '}
                      <em>rumus realisasi</em> dan <em>rumus capaian</em>
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setRealRefreshTick((t) => t + 1);
                      showToast('Data validasi rencana kinerja dimuat ulang.', 'success');
                    }}
                    className="px-4 py-2 rounded-xl bg-sky-500 hover:bg-sky-600 text-white font-display font-bold text-xs flex items-center gap-1.5 cursor-pointer shadow-xs transition"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Muat Ulang</span>
                  </button>
                </div>

                <div className="overflow-x-auto rounded-2xl border border-slate-200">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50 text-slate-700 border-b border-slate-200">
                        <th className="p-3 font-extrabold text-center w-36">Aksi</th>
                        <th className="p-3 font-extrabold text-center w-10">#</th>
                        <th className="p-3 font-extrabold min-w-[210px]">Kegiatan</th>
                        <th className="p-3 font-extrabold text-center w-20">Target</th>
                        <th className="p-3 font-extrabold text-center w-24">Realisasi</th>
                        <th className="p-3 font-extrabold text-center w-24">Validasi</th>
                        <th className="p-3 font-extrabold text-center w-20">Capaian</th>
                        <th className="p-3 font-extrabold min-w-[140px]">Keterangan Realisasi</th>
                        <th className="p-3 font-extrabold min-w-[140px]">Keterangan Validasi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 bg-white">
                      {selectedRenkinValTeacher.targetedItems.length === 0 ? (
                        <tr>
                          <td colSpan={9} className="p-8 text-center text-slate-500">
                            Tidak ada indikator yang memiliki target pada bulan{' '}
                            {INDONESIAN_MONTH_NAMES[selectedMonth - 1]} {selectedYear}.
                          </td>
                        </tr>
                      ) : (
                        selectedRenkinValTeacher.targetedItems.map((item, idx) => {
                          const realRec = item.realization;
                          const realisasiVal = realRec ? Number(realRec.realisasi) : 0;
                          const isValidated = Boolean(realRec?.kepsekVerified);
                          const validasiVal = isValidated
                            ? Number(
                                realRec?.kepsekRealisasi !== undefined
                                  ? realRec.kepsekRealisasi
                                  : realRec?.realisasi ?? 0
                              )
                            : 0;
                          const capaianVal =
                            isValidated && item.targetBulan > 0
                              ? Math.min(100, Math.round((validasiVal / item.targetBulan) * 100))
                              : 0;

                          return (
                            <tr key={item.indicator.id} className="hover:bg-sky-50/40 align-middle">
                              <td className="p-3 text-center">
                                <div className="flex flex-col items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      openKepsekValidasiModal({
                                        teacherId: selectedRenkinValTeacher.teacherId,
                                        teacherName: selectedRenkinValTeacher.nama,
                                        nrk: selectedRenkinValTeacher.nrk,
                                        indicator: item.indicator,
                                        targetBulan: item.targetBulan,
                                        existing: realRec,
                                      })
                                    }
                                    className="w-full max-w-[118px] px-3 py-1.5 rounded-full bg-sky-500 hover:bg-sky-600 text-white font-display font-bold text-[11px] flex items-center justify-center gap-1 cursor-pointer shadow-2xs transition"
                                  >
                                    <CheckCircle2 className="w-3 h-3 shrink-0" />
                                    <span>Validasi</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setLihatProsesTarget({
                                        teacherId: selectedRenkinValTeacher.teacherId,
                                        teacherName: selectedRenkinValTeacher.nama,
                                        nrk: selectedRenkinValTeacher.nrk,
                                        indicator: item.indicator,
                                        targetBulan: item.targetBulan,
                                        existing: realRec,
                                      })
                                    }
                                    className="w-full max-w-[118px] px-3 py-1 rounded-full bg-white hover:bg-sky-50 text-sky-600 border border-sky-400 font-display font-bold text-[11px] flex items-center justify-center gap-1 cursor-pointer transition"
                                  >
                                    <Eye className="w-3 h-3 shrink-0" />
                                    <span>Lihat Proses</span>
                                  </button>
                                </div>
                              </td>
                              <td className="p-3 text-center font-mono font-bold text-slate-700">
                                {idx + 1}
                              </td>
                              <td className="p-3 font-semibold text-slate-900">
                                {item.indicator.title}
                              </td>
                              <td className="p-3 text-center font-mono font-bold text-slate-800">
                                {item.targetBulan}
                              </td>
                              <td className="p-3 text-center font-mono font-bold text-slate-800">
                                {realRec ? realisasiVal : '-'}
                              </td>
                              <td
                                className={`p-3 text-center font-mono font-bold ${
                                  isValidated ? 'text-emerald-700' : 'text-slate-400'
                                }`}
                              >
                                {isValidated ? validasiVal : '-'}
                              </td>
                              <td
                                className={`p-3 text-center font-mono font-bold ${
                                  isValidated ? 'text-slate-900' : 'text-slate-400'
                                }`}
                              >
                                {isValidated ? capaianVal : 0}
                              </td>
                              <td className="p-3 text-slate-700">
                                {realRec?.keterangan || '-'}
                              </td>
                              <td className="p-3 text-slate-700">
                                {realRec?.kepsekNote || '-'}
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
        </div>
      )}

      {/* =================================================================== */}
      {/* SUB-TAB 3C: VALIDASI KINERJA & AKTIVITAS (KHUSUS KEPALA SEKOLAH) */}
      {/* =================================================================== */}
      {subTab === 'validasi_kinerja' && (
        <div className="space-y-4">
          {/* Toolbar Validasi Bulan & Tahun */}
          <div className="bg-white rounded-3xl p-4 border border-slate-200 shadow-xs flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handlePrevMonth}
                className="w-9 h-9 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <select
                value={selectedMonth}
                onChange={(e) => {
                  setSelectedMonth(Number(e.target.value));
                  setSelectedValidationIds([]);
                }}
                className="px-3 py-2 rounded-xl border border-slate-300 bg-white font-display font-extrabold text-xs text-slate-800"
              >
                {INDONESIAN_MONTH_NAMES.map((mName, idx) => (
                  <option key={mName} value={idx + 1}>
                    {mName}
                  </option>
                ))}
              </select>
              <select
                value={selectedYear}
                onChange={(e) => {
                  setSelectedYear(Number(e.target.value));
                  setSelectedValidationIds([]);
                }}
                className="px-3 py-2 rounded-xl border border-slate-300 bg-white font-display font-extrabold text-xs text-slate-800"
              >
                {[2025, 2026, 2027, 2028].map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={handleNextMonth}
                className="w-9 h-9 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={valSearch}
                  onChange={(e) => setValSearch(e.target.value)}
                  placeholder="Cari aktivitas atau indikator..."
                  className="pl-8 pr-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold outline-none focus:border-sky-600"
                />
              </div>
              {monthRecap.pendingCount > 0 && canEditBehavior && (
                <button
                  type="button"
                  disabled={isBulkValidating}
                  onClick={() =>
                    handleBulkValidateActivities(
                      'Disetujui',
                      monthActivities
                        .filter((a) => a.statusValidasi === 'Belum validasi')
                        .map((a) => a.id)
                    )
                  }
                  className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-display font-black text-xs flex items-center gap-1.5 cursor-pointer shadow-xs"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Setujui Semua Menunggu ({monthRecap.pendingCount})</span>
                </button>
              )}
            </div>
          </div>

          {/* 4 Kartu Status Validasi Bulan Ini */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <button
              type="button"
              onClick={() => setValStatusFilter('Semua')}
              className={`p-4 rounded-2xl border text-left cursor-pointer transition ${
                valStatusFilter === 'Semua'
                  ? 'bg-slate-900 text-white border-slate-900 shadow-sm'
                  : 'bg-white border-slate-200 hover:border-slate-400'
              }`}
            >
              <div className="text-[10px] font-black uppercase opacity-80">Total Aktivitas</div>
              <div className="font-display font-black text-2xl mt-0.5">{monthRecap.totalCount}</div>
              <div className="text-[11px] opacity-80">
                {monthRecap.totalMinutes.toLocaleString('id-ID')} menit efektif
              </div>
            </button>
            <button
              type="button"
              onClick={() => setValStatusFilter('Belum validasi')}
              className={`p-4 rounded-2xl border text-left cursor-pointer transition ${
                valStatusFilter === 'Belum validasi'
                  ? 'bg-amber-600 text-white border-amber-700 shadow-sm'
                  : 'bg-amber-50 border-amber-200 text-amber-950 hover:border-amber-400'
              }`}
            >
              <div className="text-[10px] font-black uppercase opacity-80">Belum Validasi</div>
              <div className="font-display font-black text-2xl mt-0.5">
                {monthRecap.pendingCount}
              </div>
              <div className="text-[11px] opacity-80">
                {monthRecap.pendingMinutes.toLocaleString('id-ID')} menit
              </div>
            </button>
            <button
              type="button"
              onClick={() => setValStatusFilter('Disetujui')}
              className={`p-4 rounded-2xl border text-left cursor-pointer transition ${
                valStatusFilter === 'Disetujui'
                  ? 'bg-emerald-600 text-white border-emerald-700 shadow-sm'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-950 hover:border-emerald-400'
              }`}
            >
              <div className="text-[10px] font-black uppercase opacity-80">Disetujui Kepsek</div>
              <div className="font-display font-black text-2xl mt-0.5">
                {monthRecap.approvedCount}
              </div>
              <div className="text-[11px] opacity-80">
                {monthRecap.approvedMinutes.toLocaleString('id-ID')} menit
              </div>
            </button>
            <button
              type="button"
              onClick={() => setValStatusFilter('Ditolak')}
              className={`p-4 rounded-2xl border text-left cursor-pointer transition ${
                valStatusFilter === 'Ditolak'
                  ? 'bg-rose-600 text-white border-rose-700 shadow-sm'
                  : 'bg-rose-50 border-rose-200 text-rose-950 hover:border-rose-400'
              }`}
            >
              <div className="text-[10px] font-black uppercase opacity-80">Ditolak</div>
              <div className="font-display font-black text-2xl mt-0.5">
                {monthRecap.rejectedCount}
              </div>
              <div className="text-[11px] opacity-80">
                {monthRecap.rejectedMinutes.toLocaleString('id-ID')} menit
              </div>
            </button>
          </div>

          {/* Tabel Validasi Aktivitas Pegawai */}
          <div className="bg-white rounded-3xl p-5 border border-slate-200 shadow-xs space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-display font-black text-base text-slate-900">
                  Daftar Validasi Aktivitas — {INDONESIAN_MONTH_NAMES[selectedMonth - 1]} {selectedYear}
                </h3>
                <p className="text-xs text-slate-500">
                  Pejabat Penilai: <strong>{profileSettings.penilaiNama}</strong> • Pegawai:{' '}
                  <strong>{profileSettings.pegawaiNama}</strong>
                </p>
              </div>
              {selectedValidationIds.length > 0 && canEditBehavior && (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-extrabold text-slate-700">
                    {selectedValidationIds.length} terpilih:
                  </span>
                  <button
                    type="button"
                    disabled={isBulkValidating}
                    onClick={() => handleBulkValidateActivities('Disetujui')}
                    className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black cursor-pointer"
                  >
                    Setujui Terpilih
                  </button>
                  <button
                    type="button"
                    disabled={isBulkValidating}
                    onClick={() => handleBulkValidateActivities('Ditolak')}
                    className="px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-black cursor-pointer"
                  >
                    Tolak Terpilih
                  </button>
                </div>
              )}
            </div>

            <div className="overflow-x-auto rounded-2xl border border-slate-200">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-900 text-white">
                    <th className="p-3 text-center w-10">
                      <input
                        type="checkbox"
                        checked={
                          filteredValidationActivities.length > 0 &&
                          filteredValidationActivities.every((a) =>
                            selectedValidationIds.includes(a.id)
                          )
                        }
                        onChange={(e) => {
                          if (e.target.checked) {
                            setSelectedValidationIds(
                              filteredValidationActivities.map((a) => a.id)
                            );
                          } else {
                            setSelectedValidationIds([]);
                          }
                        }}
                        className="w-4 h-4 accent-emerald-500 cursor-pointer"
                      />
                    </th>
                    <th className="p-3 font-extrabold">Tanggal &amp; Waktu</th>
                    <th className="p-3 font-extrabold">Jenis</th>
                    <th className="p-3 font-extrabold">Aktivitas &amp; Indikator Kinerja</th>
                    <th className="p-3 font-extrabold text-center">Volume</th>
                    <th className="p-3 font-extrabold text-center">Status</th>
                    <th className="p-3 font-extrabold text-right">Aksi Validasi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {filteredValidationActivities.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="p-6 text-center text-slate-500">
                        Tidak ada aktivitas untuk filter status &amp; periode ini.
                      </td>
                    </tr>
                  ) : (
                    filteredValidationActivities.map((act) => (
                      <tr key={act.id} className="hover:bg-sky-50/40 align-top">
                        <td className="p-3 text-center">
                          <input
                            type="checkbox"
                            checked={selectedValidationIds.includes(act.id)}
                            onChange={(e) => {
                              if (e.target.checked) {
                                setSelectedValidationIds((prev) => [...prev, act.id]);
                              } else {
                                setSelectedValidationIds((prev) =>
                                  prev.filter((x) => x !== act.id)
                                );
                              }
                            }}
                            className="w-4 h-4 accent-sky-600 cursor-pointer"
                          />
                        </td>
                        <td className="p-3 whitespace-nowrap">
                          <div className="font-mono font-bold text-slate-900">{act.date}</div>
                          <div className="text-[11px] font-mono text-slate-600">
                            {act.jamMulai}–{act.jamSelesai} ({act.waktuEfektif}m)
                          </div>
                        </td>
                        <td className="p-3">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                              act.jenis === 'Utama'
                                ? 'bg-indigo-100 text-indigo-800'
                                : 'bg-slate-200 text-slate-700'
                            }`}
                          >
                            {act.jenis}
                          </span>
                        </td>
                        <td className="p-3 space-y-1 max-w-md">
                          <div className="font-display font-black text-slate-900">
                            {act.aktivitas}
                          </div>
                          <div className="text-[11px] text-indigo-800 font-semibold">
                            Indikator: {act.indikatorKinerja || (act.jenis === 'Umum' ? 'Laporan Pelaksanaan Tugas Lain yang Relevan' : 'Tugas Pokok')}
                          </div>
                          {act.keterangan && (
                            <div className="text-[11px] text-slate-600">{act.keterangan}</div>
                          )}
                        </td>
                        <td className="p-3 text-center font-mono font-bold whitespace-nowrap">
                          {act.volume} {act.satuanVolume || 'Dokumen'}
                        </td>
                        <td className="p-3 text-center whitespace-nowrap">
                          <span
                            className={`px-2.5 py-1 rounded-full text-[10px] font-black ${
                              act.statusValidasi === 'Disetujui'
                                ? 'bg-emerald-100 text-emerald-800'
                                : act.statusValidasi === 'Ditolak'
                                ? 'bg-rose-100 text-rose-800'
                                : 'bg-amber-100 text-amber-800'
                            }`}
                          >
                            {act.statusValidasi}
                          </span>
                        </td>
                        <td className="p-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleQuickStatusUpdate(act, 'Disetujui')}
                              className={`px-2.5 py-1.5 rounded-xl text-[11px] font-black cursor-pointer transition ${
                                act.statusValidasi === 'Disetujui'
                                  ? 'bg-emerald-600 text-white'
                                  : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-300'
                              }`}
                            >
                              Setujui
                            </button>
                            <button
                              type="button"
                              onClick={() => handleQuickStatusUpdate(act, 'Ditolak')}
                              className={`px-2.5 py-1.5 rounded-xl text-[11px] font-black cursor-pointer transition ${
                                act.statusValidasi === 'Ditolak'
                                  ? 'bg-rose-600 text-white'
                                  : 'bg-rose-50 hover:bg-rose-100 text-rose-800 border border-rose-300'
                              }`}
                            >
                              Tolak
                            </button>
                            {act.statusValidasi !== 'Belum validasi' && (
                              <button
                                type="button"
                                onClick={() => handleQuickStatusUpdate(act, 'Belum validasi')}
                                className="px-2 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold cursor-pointer"
                              >
                                Reset
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Ringkasan Validasi Kinerja Indikator Bulan Berjalan */}
          <div className="bg-white rounded-3xl p-5 border border-slate-200 shadow-xs space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-display font-black text-base text-slate-900">
                  Pantauan Kinerja Indikator Bulan {INDONESIAN_MONTH_NAMES[selectedMonth - 1]} {selectedYear}
                </h3>
                <p className="text-xs text-slate-500">
                  Menampilkan indikator Renkin yang dijadwalkan pada bulan ini ({scheduledRenkinProgress.length} indikator).
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSubTab('penilaian_perilaku')}
                className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-display font-black text-xs cursor-pointer"
              >
                Lanjut ke Penilaian Perilaku
              </button>
            </div>

            {scheduledRenkinProgress.length === 0 ? (
              <p className="text-xs text-slate-500 italic">
                Tidak ada indikator yang dijadwalkan pada bulan {INDONESIAN_MONTH_NAMES[selectedMonth - 1]}.
              </p>
            ) : (
              <div className="overflow-x-auto rounded-2xl border border-slate-200">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-100 text-slate-800 border-b border-slate-200">
                      <th className="p-2.5 font-extrabold">No</th>
                      <th className="p-2.5 font-extrabold">Indikator Rencana Kinerja</th>
                      <th className="p-2.5 font-extrabold text-center">Realisasi / Target Bulan</th>
                      <th className="p-2.5 font-extrabold text-right">Capaian Bulan</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {scheduledRenkinProgress.map((row) => (
                      <tr key={row.indicator.id}>
                        <td className="p-2.5 font-mono font-bold">{row.indicator.itemNumber}</td>
                        <td className="p-2.5 font-bold text-slate-900">{row.indicator.title}</td>
                        <td className="p-2.5 text-center font-mono font-bold">
                          {row.realisasiBulan} / {row.targetBulan}
                        </td>
                        <td className="p-2.5 text-right font-mono font-black text-indigo-800">
                          {row.percentBulan}%
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* SUB-TAB 3B: PENILAIAN PERILAKU PEGAWAI (KEPALA SEKOLAH - BerAKHLAK) */}
      {/* =================================================================== */}
      {subTab === 'penilaian_perilaku' && (
        <div className="space-y-4">
          <div className="bg-white rounded-3xl p-5 border border-slate-200 shadow-xs space-y-4">
            {/* Filter Header (sesuai tampilan Beranda / Penilaian Perilaku) */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-[11px] font-bold text-sky-700">
                  Beranda / <span className="text-slate-900">Penilaian Perilaku</span>
                </div>
                <h3 className="font-display font-black text-base sm:text-lg text-slate-900">
                  Penilaian Perilaku Pegawai — {INDONESIAN_MONTH_NAMES[selectedMonth - 1]} {selectedYear}
                </h3>
                <p className="text-xs text-slate-500">
                  Kriteria Penilaian (1–3): <strong>1 = Di bawah ekspektasi</strong> •{' '}
                  <strong>2 = Sesuai ekspektasi</strong> •{' '}
                  <strong>3 = Di atas ekspektasi</strong> (BerAKHLAK ASN).
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={selectedMonth}
                  onChange={(e) => setSelectedMonth(Number(e.target.value))}
                  className="px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-extrabold text-slate-800"
                >
                  {INDONESIAN_MONTH_NAMES.map((mName, idx) => (
                    <option key={mName} value={idx + 1}>
                      {mName}
                    </option>
                  ))}
                </select>
                <select
                  value={selectedYear}
                  onChange={(e) => setSelectedYear(Number(e.target.value))}
                  className="px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-extrabold text-slate-800"
                >
                  {[2025, 2026, 2027, 2028].map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
                <select
                  value={behaviorStatusFilter}
                  onChange={(e) =>
                    setBehaviorStatusFilter(e.target.value as 'belum' | 'sudah' | 'semua')
                  }
                  className="px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-extrabold text-slate-800"
                >
                  <option value="belum">Belum Dinilai</option>
                  <option value="sudah">Sudah Dinilai</option>
                  <option value="semua">Semua Pegawai</option>
                </select>
                <button
                  type="button"
                  onClick={() => setBehaviorRefreshTick((t) => t + 1)}
                  className="px-3.5 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white font-display font-extrabold text-xs flex items-center gap-1.5 cursor-pointer"
                >
                  <Filter className="w-3.5 h-3.5" />
                  <span>Filter</span>
                </button>
              </div>
            </div>

            {/* Baris Kontrol Tabel (Data Perhalaman, Muat Ulang, Pencarian) */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
              <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
                <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-xl border border-slate-200 bg-slate-50">
                  <span className="font-bold">Data Perhalaman</span>
                  <select
                    value={behaviorPageSize}
                    onChange={(e) => setBehaviorPageSize(Number(e.target.value))}
                    className="px-2 py-0.5 rounded-lg bg-sky-600 text-white font-black text-xs cursor-pointer"
                  >
                    <option value={15}>15</option>
                    <option value={30}>30</option>
                    <option value={0}>Semua</option>
                  </select>
                </div>
                <span className="italic text-[11px]">
                  Menampilkan baris {displayedBehaviorRows.length > 0 ? 1 : 0} -{' '}
                  {displayedBehaviorRows.length} dari {behaviorRosterRows.length} baris
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setBehaviorRefreshTick((t) => t + 1);
                    showToast('Daftar penilaian perilaku dimuat ulang.', 'success');
                  }}
                  className="px-3 py-1.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white font-display font-extrabold text-xs flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Muat Ulang</span>
                </button>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={behaviorSearch}
                    onChange={(e) => setBehaviorSearch(e.target.value)}
                    placeholder="Pencarian nama / NRK..."
                    className="pl-8 pr-3 py-1.5 rounded-xl border border-slate-300 text-xs font-semibold outline-none focus:border-sky-600"
                  />
                </div>
              </div>
            </div>

            {/* Tabel Pegawai Penilaian Perilaku */}
            <div className="overflow-x-auto rounded-2xl border border-slate-200">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-100 text-slate-800 border-b border-slate-200">
                    <th className="p-3 font-extrabold">Aksi</th>
                    <th className="p-3 font-extrabold text-center">#</th>
                    <th className="p-3 font-extrabold">NRK / NIP</th>
                    <th className="p-3 font-extrabold">Nama</th>
                    <th className="p-3 font-extrabold">Jabatan</th>
                    <th className="p-3 font-extrabold">Unit Kerja</th>
                    <th className="p-3 font-extrabold text-right">Nilai</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {displayedBehaviorRows.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="p-6 text-center text-slate-500">
                        Tidak ada data pegawai yang sesuai dengan filter.
                      </td>
                    </tr>
                  ) : (
                    displayedBehaviorRows.map((row, idx) => (
                      <tr key={row.teacherId} className="hover:bg-sky-50/40">
                        <td className="p-3 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => openBehaviorInputModal(row)}
                            className={`px-3 py-1.5 rounded-xl font-display font-extrabold text-[11px] border cursor-pointer transition ${
                              row.assessment
                                ? 'bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border-emerald-300'
                                : 'bg-white hover:bg-sky-50 text-sky-700 border-sky-400'
                            }`}
                          >
                            {row.assessment ? 'Ubah Nilai' : '+ Input Nilai'}
                          </button>
                        </td>
                        <td className="p-3 text-center font-mono font-bold text-slate-600">
                          {idx + 1}
                        </td>
                        <td className="p-3 font-mono font-bold text-slate-700">{row.nrk}</td>
                        <td className="p-3 font-display font-black text-slate-900">
                          {row.nama.toUpperCase()}
                        </td>
                        <td className="p-3 font-semibold text-slate-700">{row.jabatan}</td>
                        <td className="p-3 font-semibold text-slate-700">{row.unitKerja}</td>
                        <td className="p-3 text-right">
                          {row.assessment ? (
                            <div className="inline-flex flex-col items-end gap-0.5">
                              <span className="font-mono font-black text-slate-900">
                                {row.assessment.rataRataNilai.toFixed(2)} ({row.assessment.totalNilai}/21)
                              </span>
                              <span className="text-[10px] font-mono font-bold text-purple-800">
                                Penilaian: {(Math.floor(((row.assessment.totalNilai / 14) * 100 + 1e-9) * 100) / 100).toLocaleString('id-ID')}% • Cap 14:{' '}
                                {(Math.floor(((Math.min(row.assessment.totalNilai, 14) / 14) * 100 + 1e-9) * 100) / 100).toLocaleString('id-ID')}%
                              </span>
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                                  row.assessment.predikatPerilaku === 'Di atas ekspektasi'
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : row.assessment.predikatPerilaku === 'Sesuai ekspektasi'
                                    ? 'bg-sky-100 text-sky-800'
                                    : 'bg-rose-100 text-rose-800'
                                }`}
                              >
                                {row.assessment.predikatPerilaku}
                              </span>
                            </div>
                          ) : (
                            <span className="font-mono font-black text-slate-500">0</span>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* SUB-TAB 4: IMPOR AKTIVITAS & PENYESUAIAN INDIKATOR RENKIN (.XLS/.XLSX) */}
      {/* =================================================================== */}
      {subTab === 'impor' && (
        <div className="space-y-4">
          <div className="bg-white rounded-3xl p-5 sm:p-6 border border-slate-200 shadow-xs space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="font-display font-black text-base sm:text-lg text-slate-900 flex items-center gap-2">
                  <FileSpreadsheet className="w-5 h-5 text-emerald-600" />
                  <span>Impor Aktivitas &amp; Penyesuaian Indikator Renkin (.xls / .xlsx)</span>
                </h3>
                <p className="text-xs text-slate-600 mt-1">
                  Mendukung file backup aktivitas E-Kinerja (seperti <code className="px-1.5 py-0.5 bg-slate-100 rounded">Ekinerja_204043.xlsx</code> dengan bagian <strong>A. AKTIVITAS UTAMA</strong> / <strong>B. AKTIVITAS UMUM</strong> &amp; kolom <strong>KODE</strong> anti-duplikat) maupun template <strong>Renkin Bulanan</strong> (seperti <code className="px-1.5 py-0.5 bg-slate-100 rounded">renkin 2026.xlsx</code>).
                </p>
              </div>
            </div>

            {/* OPSI PENYESUAIAN PERAN SEBELUM IMPOR */}
            <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-display font-black text-xs text-slate-800 flex items-center gap-1.5">
                  <SlidersHorizontal className="w-4 h-4 text-indigo-600" />
                  <span>Pilihan Penyesuaian Indikator Peran / Jabatan Target:</span>
                </span>
                <span className="text-[11px] text-slate-500">
                  Otomatis mendeteksi jabatan atau pilih peran untuk penyesuaian langsung
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <button
                  type="button"
                  onClick={() => setImportTargetRole('auto')}
                  className={`p-2.5 rounded-xl border-2 text-left cursor-pointer transition ${
                    importTargetRole === 'auto'
                      ? 'border-indigo-600 bg-indigo-50 font-black text-indigo-950'
                      : 'border-slate-200 bg-white hover:border-slate-300 text-slate-700 font-bold'
                  } text-xs`}
                >
                  <div className="flex items-center justify-between">
                    <span>✨ Otomatis Deteksi</span>
                    {importTargetRole === 'auto' && <Check className="w-3.5 h-3.5 text-indigo-600" />}
                  </div>
                  <p className="text-[10px] text-slate-500 font-normal mt-0.5">
                    Dari file, sheet, &amp; jabatan
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setImportTargetRole('kepsek')}
                  className={`p-2.5 rounded-xl border-2 text-left cursor-pointer transition ${
                    importTargetRole === 'kepsek'
                      ? 'border-amber-500 bg-amber-50 font-black text-amber-950'
                      : 'border-slate-200 bg-white hover:border-slate-300 text-slate-700 font-bold'
                  } text-xs`}
                >
                  <div className="flex items-center justify-between">
                    <span>👑 Kepala Sekolah</span>
                    {importTargetRole === 'kepsek' && <Check className="w-3.5 h-3.5 text-amber-600" />}
                  </div>
                  <p className="text-[10px] text-slate-500 font-normal mt-0.5">
                    8 Indikator Manajerial &amp; Supervisi
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setImportTargetRole('tata_usaha')}
                  className={`p-2.5 rounded-xl border-2 text-left cursor-pointer transition ${
                    importTargetRole === 'tata_usaha'
                      ? 'border-sky-500 bg-sky-50 font-black text-sky-950'
                      : 'border-slate-200 bg-white hover:border-slate-300 text-slate-700 font-bold'
                  } text-xs`}
                >
                  <div className="flex items-center justify-between">
                    <span>🏢 Tata Usaha (TU)</span>
                    {importTargetRole === 'tata_usaha' && <Check className="w-3.5 h-3.5 text-sky-600" />}
                  </div>
                  <p className="text-[10px] text-slate-500 font-normal mt-0.5">
                    8 Indikator Persuratan, Dapodik &amp; SPJ
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setImportTargetRole('guru')}
                  className={`p-2.5 rounded-xl border-2 text-left cursor-pointer transition ${
                    importTargetRole === 'guru'
                      ? 'border-emerald-500 bg-emerald-50 font-black text-emerald-950'
                      : 'border-slate-200 bg-white hover:border-slate-300 text-slate-700 font-bold'
                  } text-xs`}
                >
                  <div className="flex items-center justify-between">
                    <span>📚 Guru Kelas SD</span>
                    {importTargetRole === 'guru' && <Check className="w-3.5 h-3.5 text-emerald-600" />}
                  </div>
                  <p className="text-[10px] text-slate-500 font-normal mt-0.5">
                    Modul Ajar &amp; Penilaian
                  </p>
                </button>
              </div>
            </div>

            <div className="p-6 rounded-3xl border-2 border-dashed border-indigo-300 bg-indigo-50/40 text-center space-y-3">
              <Upload className="w-9 h-9 text-indigo-600 mx-auto" />
              <div>
                <h4 className="font-display font-black text-sm text-slate-900">
                  Pilih File Excel (.xls / .xlsx) untuk Pratinjau Impor
                </h4>
                <p className="text-xs text-slate-500 mt-0.5">
                  Indikator baru atau target Renkin yang terdeteksi dapat ditinjau &amp; disesuaikan sebelum disimpan ke Firestore.
                </p>
              </div>
              <input
                ref={importFileInputRef}
                type="file"
                accept=".xls,.xlsx"
                onChange={handleImportFileSelected}
                className="hidden"
              />
              <button
                type="button"
                disabled={isParsingImport}
                onClick={() => importFileInputRef.current?.click()}
                className="px-5 py-2.5 rounded-2xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white font-display font-black text-xs inline-flex items-center gap-2 cursor-pointer shadow-sm transition"
              >
                {isParsingImport ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin" />
                    <span>Membaca File Excel...</span>
                  </>
                ) : (
                  <>
                    <FileSpreadsheet className="w-4 h-4" />
                    <span>Pilih File .xls / .xlsx</span>
                  </>
                )}
              </button>
            </div>

            {importPreview && (
              <div className="space-y-4 pt-2">
                {/* HEADER MODAL / PANEL PRATINJAU IMPOR e-TPP */}
                <div className="p-4 sm:p-5 rounded-3xl bg-slate-900 text-white space-y-4 shadow-md border border-slate-800">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="text-[10px] uppercase tracking-wider text-amber-300 font-black flex items-center gap-1.5">
                        <FileSpreadsheet className="w-3.5 h-3.5" />
                        <span>
                          Pratinjau Impor e-TPP — {importPreview.fileName}
                          {importPreview.summary.sheetUsed ? ` (Sheet: ${importPreview.summary.sheetUsed})` : ''}
                        </span>
                      </div>
                      <div className="font-display font-black text-base mt-0.5">
                        {importPreview.summary.readyCount} Baris Siap Impor •{' '}
                        {importPreview.summary.duplicateCount} Duplikat Dilewati
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setImportPreview(null)}
                        className="px-3.5 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-white font-display font-bold text-xs cursor-pointer"
                      >
                        Batal
                      </button>
                      <button
                        type="button"
                        disabled={
                          isConfirmingImport ||
                          (importPreview.activities.filter((a) => a.selected && !a.isDuplicate).length === 0 &&
                            importPreview.renkinPreviews.filter((r) => r.selected).length === 0)
                        }
                        onClick={handleConfirmImport}
                        className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-slate-950 font-display font-black text-xs flex items-center gap-1.5 cursor-pointer"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        <span>
                          {isConfirmingImport ? 'Menyimpan ke Firestore...' : 'Konfirmasi Impor'}
                        </span>
                      </button>
                    </div>
                  </div>

                  {/* RINGKASAN METADATA HEADER FILE e-TPP (NAMA, NIP/NRK, JABATAN, LOKASI) */}
                  {(importPreview.detectedMetadata?.pegawaiNama ||
                    importPreview.detectedMetadata?.pegawaiNip ||
                    importPreview.detectedMetadata?.pegawaiJabatan ||
                    importPreview.detectedMetadata?.lokasi) && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 p-3 rounded-2xl bg-white/10 border border-white/10 text-[11px]">
                      <div>
                        <span className="text-slate-400 block text-[10px] uppercase font-bold">Nama Pegawai</span>
                        <span className="font-bold text-white">{importPreview.detectedMetadata?.pegawaiNama || '-'}</span>
                      </div>
                      <div>
                        <span className="text-slate-400 block text-[10px] uppercase font-bold">NIP / NRK</span>
                        <span className="font-mono font-bold text-white">{importPreview.detectedMetadata?.pegawaiNip || '-'}</span>
                      </div>
                      <div>
                        <span className="text-slate-400 block text-[10px] uppercase font-bold">Jabatan</span>
                        <span className="font-bold text-white">{importPreview.detectedMetadata?.pegawaiJabatan || '-'}</span>
                      </div>
                      <div>
                        <span className="text-slate-400 block text-[10px] uppercase font-bold">Lokasi / Unit Kerja</span>
                        <span className="font-bold text-white">{importPreview.detectedMetadata?.lokasi || profileSettings.unitKerja || '-'}</span>
                      </div>
                    </div>
                  )}

                  {/* 5 KARTU RINGKASAN IMPOR e-TPP */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
                    <div className="p-3 rounded-2xl bg-white/10 border border-white/15">
                      <div className="text-[10px] font-bold uppercase text-indigo-200">Utama vs Umum</div>
                      <div className="font-display font-black text-base text-white mt-0.5">
                        {importPreview.summary.utamaCount} Utama • {importPreview.summary.umumCount} Umum
                      </div>
                      <div className="text-[10px] text-slate-300">
                        Total {importPreview.summary.totalRows} baris aktivitas
                      </div>
                    </div>

                    <div className="p-3 rounded-2xl bg-white/10 border border-white/15">
                      <div className="text-[10px] font-bold uppercase text-emerald-200">Total Durasi Menit</div>
                      <div className="font-display font-black text-base text-white mt-0.5 font-mono">
                        {importPreview.summary.totalDurationMinutes.toLocaleString('id-ID')} m
                      </div>
                      <div className="text-[10px] text-emerald-300">
                        Siap impor: {importPreview.summary.readyDurationMinutes.toLocaleString('id-ID')} menit
                      </div>
                    </div>

                    <div className="p-3 rounded-2xl bg-white/10 border border-white/15">
                      <div className="text-[10px] font-bold uppercase text-sky-200">Total Volume</div>
                      <div className="font-display font-black text-base text-white mt-0.5 font-mono">
                        {importPreview.summary.totalVolume.toLocaleString('id-ID')}
                      </div>
                      <div className="text-[10px] text-sky-300">
                        Siap impor: {importPreview.summary.readyVolume.toLocaleString('id-ID')} dokumen/output
                      </div>
                    </div>

                    <div className="p-3 rounded-2xl bg-white/10 border border-white/15">
                      <div className="text-[10px] font-bold uppercase text-amber-200">Rentang Tanggal</div>
                      <div className="font-mono font-black text-xs text-white mt-1">
                        {importPreview.summary.dateRange
                          ? `${importPreview.summary.dateRange.start} s.d. ${importPreview.summary.dateRange.end}`
                          : '-'}
                      </div>
                      <div className="text-[10px] text-slate-300 mt-0.5">
                        Cocok Renkin: {importPreview.summary.matchedIndicatorCount}/{importPreview.summary.totalRows}
                      </div>
                    </div>

                    <div className="p-3 rounded-2xl bg-white/10 border border-white/15">
                      <div className="text-[10px] font-bold uppercase text-rose-200">Siap Impor vs Duplikat</div>
                      <div className="font-display font-black text-base mt-0.5">
                        <span className="text-emerald-300">{importPreview.summary.readyCount} Siap</span>{' '}
                        <span className="text-slate-400">/</span>{' '}
                        <span className="text-rose-300">{importPreview.summary.duplicateCount} Duplikat</span>
                      </div>
                      <div className="text-[10px] text-slate-300">
                        Anti-duplikat Kode &amp; Sidik Aktivitas
                      </div>
                    </div>
                  </div>
                </div>

                {/* BANNER PENYESUAIAN INDIKATOR PERAN (KEPALA SEKOLAH, TU, GURU) */}
                <div className="p-4 rounded-2xl bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white space-y-3 border border-indigo-500/30">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="text-[10px] uppercase tracking-wider text-indigo-300 font-bold flex items-center gap-1.5">
                        <Sparkles className="w-3.5 h-3.5 text-indigo-400" />
                        <span>Penyesuaian Indikator Kinerja Sesuai Peran</span>
                      </div>
                      <div className="font-display font-black text-sm text-white mt-0.5 flex items-center gap-2">
                        <span>Peran Terpasang:</span>
                        <span className="px-2.5 py-0.5 rounded-lg bg-indigo-500 text-white text-xs font-bold">
                          {importPreview.detectedMetadata?.targetRole === 'kepsek'
                            ? '👑 Kepala Sekolah'
                            : importPreview.detectedMetadata?.targetRole === 'tata_usaha'
                            ? '🏢 Tata Usaha (TU)'
                            : '📚 Guru Kelas SD'}
                        </span>
                      </div>
                      {importPreview.detectedMetadata?.detectionReason && (
                        <p className="text-[11px] text-slate-300 mt-1">
                          {importPreview.detectedMetadata.detectionReason}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] text-indigo-200 mr-1">Sesuaikan Ke:</span>
                      <button
                        type="button"
                        onClick={() => handleApplyRoleIndicatorPresetToImport('kepsek')}
                        className={`px-3 py-1.5 rounded-xl font-display font-bold text-xs cursor-pointer transition ${
                          importPreview.detectedMetadata?.targetRole === 'kepsek'
                            ? 'bg-amber-400 text-amber-950 shadow-sm'
                            : 'bg-white/10 hover:bg-white/20 text-white'
                        }`}
                      >
                        👑 Kepala Sekolah
                      </button>
                      <button
                        type="button"
                        onClick={() => handleApplyRoleIndicatorPresetToImport('tata_usaha')}
                        className={`px-3 py-1.5 rounded-xl font-display font-bold text-xs cursor-pointer transition ${
                          importPreview.detectedMetadata?.targetRole === 'tata_usaha'
                            ? 'bg-sky-400 text-sky-950 shadow-sm'
                            : 'bg-white/10 hover:bg-white/20 text-white'
                        }`}
                      >
                        🏢 Tata Usaha (TU)
                      </button>
                      <button
                        type="button"
                        onClick={() => handleApplyRoleIndicatorPresetToImport('guru')}
                        className={`px-3 py-1.5 rounded-xl font-display font-bold text-xs cursor-pointer transition ${
                          importPreview.detectedMetadata?.targetRole === 'guru'
                            ? 'bg-emerald-400 text-emerald-950 shadow-sm'
                            : 'bg-white/10 hover:bg-white/20 text-white'
                        }`}
                      >
                        📚 Guru Kelas SD
                      </button>
                    </div>
                  </div>
                </div>

                {/* BAGIAN KHUSUS: PENYESUAIAN INDIKATOR RENKIN (JIKA FILE BERISI TABEL RENKIN / PRESET ROLE) */}
                {importPreview.renkinPreviews.length > 0 && (
                  <div className="rounded-2xl border-2 border-amber-200 bg-amber-50/50 p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h4 className="font-display font-black text-sm text-amber-950 flex items-center gap-2">
                          <Target className="w-4 h-4 text-amber-600" />
                          <span>Penyesuaian Indikator Renkin ({selectedYear})</span>
                        </h4>
                        <p className="text-[11px] text-amber-900">
                          Centang &amp; sesuaikan indikator yang akan disimpan atau diperbarui ke koleksi <code className="font-mono">schools/{safeNpsn}/renkin_indicators/{selectedYear}</code> tanpa menghapus indikator bawaan lain.
                        </p>
                      </div>
                    </div>

                    <div className="overflow-x-auto rounded-xl border border-amber-200 bg-white">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="bg-amber-100/80 text-amber-950">
                            <th className="p-2.5">Pilih</th>
                            <th className="p-2.5">Indikator Kinerja Individu</th>
                            <th className="p-2.5">Target Tahunan</th>
                            <th className="p-2.5">Target Bulan ({INDONESIAN_MONTH_NAMES[selectedMonth - 1].slice(0, 3)})</th>
                            <th className="p-2.5">Mode Realisasi</th>
                            <th className="p-2.5">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200">
                          {importPreview.renkinPreviews.map((rk) => (
                            <tr key={rk.tempId}>
                              <td className="p-2.5">
                                <input
                                  type="checkbox"
                                  checked={rk.selected}
                                  onChange={(e) => {
                                    const checked = e.target.checked;
                                    setImportPreview((prev) =>
                                      prev
                                        ? {
                                            ...prev,
                                            renkinPreviews: prev.renkinPreviews.map((x) =>
                                              x.tempId === rk.tempId ? { ...x, selected: checked } : x
                                            ),
                                          }
                                        : null
                                    );
                                  }}
                                  className="w-4 h-4 accent-indigo-600 cursor-pointer"
                                />
                              </td>
                              <td className="p-2.5 min-w-[260px]">
                                <input
                                  type="text"
                                  value={rk.title}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    setImportPreview((prev) =>
                                      prev
                                        ? {
                                            ...prev,
                                            renkinPreviews: prev.renkinPreviews.map((x) =>
                                              x.tempId === rk.tempId ? { ...x, title: val } : x
                                            ),
                                          }
                                        : null
                                    );
                                  }}
                                  className="w-full px-2.5 py-1 rounded-lg border border-slate-300 text-xs font-bold"
                                />
                              </td>
                              <td className="p-2.5 w-24">
                                <input
                                  type="number"
                                  min={1}
                                  value={rk.targetTahunan}
                                  onChange={(e) => {
                                    const num = Math.max(1, Number(e.target.value) || 1);
                                    setImportPreview((prev) =>
                                      prev
                                        ? {
                                            ...prev,
                                            renkinPreviews: prev.renkinPreviews.map((x) =>
                                              x.tempId === rk.tempId
                                                ? { ...x, targetTahunan: num }
                                                : x
                                            ),
                                          }
                                        : null
                                    );
                                  }}
                                  className="w-20 px-2 py-1 rounded-lg border border-slate-300 font-mono font-bold text-xs"
                                />
                              </td>
                              <td className="p-2.5 w-24">
                                <input
                                  type="number"
                                  min={0}
                                  value={rk.targetBulanan[selectedMonth - 1] ?? 1}
                                  onChange={(e) => {
                                    const num = Math.max(0, Number(e.target.value) || 0);
                                    setImportPreview((prev) =>
                                      prev
                                        ? {
                                            ...prev,
                                            renkinPreviews: prev.renkinPreviews.map((x) => {
                                              if (x.tempId !== rk.tempId) return x;
                                              const nextM = [...x.targetBulanan];
                                              nextM[selectedMonth - 1] = num;
                                              return { ...x, targetBulanan: nextM };
                                            }),
                                          }
                                        : null
                                    );
                                  }}
                                  className="w-20 px-2 py-1 rounded-lg border border-slate-300 font-mono font-bold text-xs"
                                />
                              </td>
                              <td className="p-2.5">
                                <select
                                  value={rk.realizationMode}
                                  onChange={(e) => {
                                    const mode = e.target.value as RenkinRealizationMode;
                                    setImportPreview((prev) =>
                                      prev
                                        ? {
                                            ...prev,
                                            renkinPreviews: prev.renkinPreviews.map((x) =>
                                              x.tempId === rk.tempId
                                                ? { ...x, realizationMode: mode }
                                                : x
                                            ),
                                          }
                                        : null
                                    );
                                  }}
                                  className="px-2 py-1 rounded-lg border border-slate-300 text-xs font-bold bg-white"
                                >
                                  <option value="AKUMULASI">AKUMULASI</option>
                                  <option value="ABSOLUT">ABSOLUT</option>
                                </select>
                              </td>
                              <td className="p-2.5">
                                <span
                                  className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${
                                    rk.status === 'new'
                                      ? 'bg-emerald-100 text-emerald-800'
                                      : rk.status === 'update'
                                      ? 'bg-amber-100 text-amber-800'
                                      : 'bg-slate-100 text-slate-600'
                                  }`}
                                >
                                  {rk.status === 'new'
                                    ? 'Baru'
                                    : rk.status === 'update'
                                    ? 'Perbarui Target'
                                    : 'Sudah Ada'}
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {/* PRATINJAU AKTIVITAS HARIAN e-TPP (PEMETAAN INDIKATOR FINAL & ANTI-DUPLIKAT) */}
                {importPreview.activities.length > 0 && (() => {
                  const previewIndicatorOptions: Array<{ id?: string; title: string; num?: number }> = [];
                  const seenOptTitle = new Set<string>();
                  renkinIndicators.forEach((ind) => {
                    const k = ind.title.trim().toLowerCase();
                    if (k && !seenOptTitle.has(k)) {
                      seenOptTitle.add(k);
                      previewIndicatorOptions.push({ id: ind.id, title: ind.title, num: ind.itemNumber });
                    }
                  });
                  importPreview.renkinPreviews.forEach((rk) => {
                    const k = rk.title.trim().toLowerCase();
                    if (k && !seenOptTitle.has(k)) {
                      seenOptTitle.add(k);
                      previewIndicatorOptions.push({ title: rk.title, num: rk.itemNumber });
                    }
                  });

                  const filteredPreviewActs = importPreview.activities.filter((act) => {
                    if (importPreviewFilter === 'ready') return !act.isDuplicate;
                    if (importPreviewFilter === 'duplicate') return act.isDuplicate;
                    if (importPreviewFilter === 'utama') return act.sectionType === 'utama';
                    if (importPreviewFilter === 'umum') return act.sectionType === 'umum';
                    return true;
                  });

                  return (
                    <div className="rounded-2xl border border-slate-200 p-4 space-y-3 bg-slate-50/70">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h4 className="font-display font-black text-sm text-slate-900">
                            Pratinjau Aktivitas e-TPP &amp; Pemetaan Indikator Renkin 2026 Final
                          </h4>
                          <p className="text-[11px] text-slate-500">
                            Cocokkan tiap aktivitas ke indikator final <code className="font-mono">renkin 2026 final</code> atau biarkan kosong untuk Aktivitas Umum. Baris duplikat dilewati otomatis.
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={handleAutoMatchImportToFinalRenkin}
                            className="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-display font-bold text-[11px] cursor-pointer flex items-center gap-1"
                          >
                            <Sparkles className="w-3.5 h-3.5" />
                            <span>Cocokkan Otomatis ke Renkin Final</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setImportPreview((prev) =>
                                prev
                                  ? {
                                      ...prev,
                                      activities: prev.activities.map((x) =>
                                        x.isDuplicate ? x : { ...x, selected: true }
                                      ),
                                    }
                                  : null
                              )
                            }
                            className="px-2.5 py-1.5 rounded-xl bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 font-bold text-[11px] cursor-pointer"
                          >
                            Pilih Semua Siap Impor
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setImportPreview((prev) =>
                                prev
                                  ? {
                                      ...prev,
                                      activities: prev.activities.map((x) => ({
                                        ...x,
                                        selected: false,
                                      })),
                                    }
                                  : null
                              )
                            }
                            className="px-2.5 py-1.5 rounded-xl bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 font-bold text-[11px] cursor-pointer"
                          >
                            Kosongkan Pilihan
                          </button>
                        </div>
                      </div>

                      {/* FILTER BARIS & PEMETAAN MASSAL */}
                      <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl bg-white border border-slate-200">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {(
                            [
                              { id: 'all', label: `Semua (${importPreview.summary.totalRows})` },
                              { id: 'ready', label: `Siap Impor (${importPreview.summary.readyCount})` },
                              { id: 'duplicate', label: `Duplikat (${importPreview.summary.duplicateCount})` },
                              { id: 'utama', label: `Utama (${importPreview.summary.utamaCount})` },
                              { id: 'umum', label: `Umum (${importPreview.summary.umumCount})` },
                            ] as const
                          ).map((f) => (
                            <button
                              key={f.id}
                              type="button"
                              onClick={() => setImportPreviewFilter(f.id)}
                              className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold cursor-pointer transition ${
                                importPreviewFilter === f.id
                                  ? 'bg-slate-900 text-white'
                                  : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                              }`}
                            >
                              {f.label}
                            </button>
                          ))}
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          <select
                            value={importBulkTargetIndicator}
                            onChange={(e) => setImportBulkTargetIndicator(e.target.value)}
                            className="max-w-[240px] px-2 py-1 rounded-lg border border-slate-300 text-[11px] font-bold bg-white"
                          >
                            <option value="">— Aktivitas Umum (Tanpa Indikator) —</option>
                            {previewIndicatorOptions.map((opt) => (
                              <option key={opt.title} value={opt.title}>
                                {opt.num ? `#${opt.num}. ` : ''}
                                {opt.title}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            onClick={() => {
                              const targetOpt = previewIndicatorOptions.find(
                                (o) => o.title === importBulkTargetIndicator
                              );
                              setImportPreview((prev) => {
                                if (!prev) return null;
                                const updated = prev.activities.map((x) => {
                                  if (x.isDuplicate || !x.selected) return x;
                                  if (importPreviewFilter === 'utama' && x.sectionType !== 'utama') return x;
                                  if (importPreviewFilter === 'umum' && x.sectionType !== 'umum') return x;
                                  return {
                                    ...x,
                                    indikatorKinerja: importBulkTargetIndicator,
                                    matchedIndicatorId: targetOpt?.id,
                                    isMatchedRenkin: Boolean(importBulkTargetIndicator),
                                  };
                                });
                                const matchedCount = updated.filter((u) => u.isMatchedRenkin).length;
                                return {
                                  ...prev,
                                  activities: updated,
                                  summary: {
                                    ...prev.summary,
                                    matchedIndicatorCount: matchedCount,
                                    unmatchedIndicatorCount: updated.length - matchedCount,
                                  },
                                };
                              });
                              showToast('Pemetaan indikator diterapkan ke baris terpilih.', 'success');
                            }}
                            className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-extrabold cursor-pointer"
                          >
                            Terapkan ke Terpilih
                          </button>
                        </div>
                      </div>

                      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white max-h-[420px]">
                        <table className="w-full text-left border-collapse text-xs">
                          <thead className="sticky top-0 bg-slate-900 text-white z-10">
                            <tr>
                              <th className="p-2.5">Impor</th>
                              <th className="p-2.5">Tanggal</th>
                              <th className="p-2.5">Bagian</th>
                              <th className="p-2.5">Waktu &amp; Durasi</th>
                              <th className="p-2.5">Pemetaan Indikator Rencana Kinerja</th>
                              <th className="p-2.5">Aktivitas &amp; Keterangan</th>
                              <th className="p-2.5">Vol</th>
                              <th className="p-2.5">Status e-TPP</th>
                              <th className="p-2.5">Kode</th>
                              <th className="p-2.5">Status Impor</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200">
                            {filteredPreviewActs.map((act) => (
                              <tr
                                key={act.tempId}
                                className={act.isDuplicate ? 'bg-rose-50/70 opacity-75' : 'hover:bg-slate-50'}
                              >
                                <td className="p-2.5">
                                  <input
                                    type="checkbox"
                                    disabled={act.isDuplicate}
                                    checked={act.selected && !act.isDuplicate}
                                    onChange={(e) => {
                                      const checked = e.target.checked;
                                      setImportPreview((prev) =>
                                        prev
                                          ? {
                                              ...prev,
                                              activities: prev.activities.map((x) =>
                                                x.tempId === act.tempId
                                                  ? { ...x, selected: checked }
                                                  : x
                                              ),
                                            }
                                          : null
                                      );
                                    }}
                                    className="w-4 h-4 accent-indigo-600 cursor-pointer"
                                  />
                                </td>
                                <td className="p-2.5 font-mono whitespace-nowrap font-bold text-slate-800">
                                  {act.date}
                                </td>
                                <td className="p-2.5">
                                  <button
                                    type="button"
                                    disabled={act.isDuplicate}
                                    onClick={() => {
                                      setImportPreview((prev) =>
                                        prev
                                          ? {
                                              ...prev,
                                              activities: prev.activities.map((x) => {
                                                if (x.tempId !== act.tempId) return x;
                                                const nextSec = x.sectionType === 'utama' ? 'umum' : 'utama';
                                                return {
                                                  ...x,
                                                  sectionType: nextSec,
                                                  jenis: nextSec === 'umum' ? 'Umum' : 'Utama',
                                                };
                                              }),
                                            }
                                          : null
                                      );
                                    }}
                                    className={`px-2 py-0.5 rounded-full text-[10px] font-black cursor-pointer ${
                                      act.jenis === 'Utama'
                                        ? 'bg-indigo-100 text-indigo-800'
                                        : 'bg-amber-100 text-amber-800'
                                    }`}
                                    title="Klik untuk ubah Utama / Umum"
                                  >
                                    {act.jenis}
                                  </button>
                                </td>
                                <td className="p-2.5 font-mono whitespace-nowrap">
                                  <div>
                                    {act.startTime}–{act.endTime}
                                  </div>
                                  <div className="text-[10px] text-emerald-700 font-bold">
                                    {act.durationMinutes} menit
                                  </div>
                                </td>
                                <td className="p-2.5 min-w-[250px] space-y-1">
                                  <select
                                    value={act.indikatorKinerja}
                                    disabled={act.isDuplicate}
                                    onChange={(e) => {
                                      const val = e.target.value;
                                      const opt = previewIndicatorOptions.find((o) => o.title === val);
                                      setImportPreview((prev) => {
                                        if (!prev) return null;
                                        const nextActs = prev.activities.map((x) =>
                                          x.tempId === act.tempId
                                            ? {
                                                ...x,
                                                indikatorKinerja: val,
                                                matchedIndicatorId: opt?.id,
                                                isMatchedRenkin: Boolean(opt),
                                              }
                                            : x
                                        );
                                        const mCount = nextActs.filter((u) => u.isMatchedRenkin).length;
                                        return {
                                          ...prev,
                                          activities: nextActs,
                                          summary: {
                                            ...prev.summary,
                                            matchedIndicatorCount: mCount,
                                            unmatchedIndicatorCount: nextActs.length - mCount,
                                          },
                                        };
                                      });
                                    }}
                                    className="w-full px-2 py-1 rounded-lg border border-slate-300 text-xs font-bold bg-white text-slate-800"
                                  >
                                    <option value="">— Aktivitas Umum (Tanpa Indikator) —</option>
                                    {previewIndicatorOptions.map((opt) => (
                                      <option key={opt.title} value={opt.title}>
                                        {opt.num ? `#${opt.num}. ` : ''}
                                        {opt.title}
                                      </option>
                                    ))}
                                    {act.indikatorKinerja &&
                                      !previewIndicatorOptions.some(
                                        (o) => o.title === act.indikatorKinerja
                                      ) && (
                                        <option value={act.indikatorKinerja}>
                                          (Asli e-TPP) {act.indikatorKinerja}
                                        </option>
                                      )}
                                  </select>
                                  <div className="flex flex-wrap items-center gap-1 text-[10px]">
                                    {act.isMatchedRenkin ? (
                                      <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 font-bold">
                                        Cocok Renkin Final
                                      </span>
                                    ) : act.sectionType === 'umum' && !act.indikatorKinerja ? (
                                      <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 font-bold">
                                        Aktivitas Umum
                                      </span>
                                    ) : (
                                      <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 font-bold">
                                        Sesuaikan Target
                                      </span>
                                    )}
                                    {act.rawIndicator && act.rawIndicator !== act.indikatorKinerja && (
                                      <span className="text-slate-400 truncate max-w-[180px]" title={act.rawIndicator}>
                                        Asli: {act.rawIndicator}
                                      </span>
                                    )}
                                  </div>
                                </td>
                                <td className="p-2.5 min-w-[220px]">
                                  <div className="font-bold text-slate-900">{act.activityName}</div>
                                  {act.description && (
                                    <div className="text-[11px] text-slate-500 line-clamp-2 mt-0.5">
                                      {act.description}
                                    </div>
                                  )}
                                </td>
                                <td className="p-2.5 whitespace-nowrap font-mono font-bold">
                                  {act.volume} {act.satuanVolume}
                                </td>
                                <td className="p-2.5 whitespace-nowrap">
                                  <span
                                    className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                                      act.normalizedStatus === 'disetujui'
                                        ? 'bg-emerald-100 text-emerald-800'
                                        : act.normalizedStatus === 'ditolak'
                                        ? 'bg-rose-100 text-rose-800'
                                        : 'bg-amber-100 text-amber-900'
                                    }`}
                                  >
                                    {act.rawStatus || act.statusValidasi}
                                  </span>
                                </td>
                                <td className="p-2.5 font-mono text-[10px] text-slate-600 whitespace-nowrap">
                                  {act.sourceCode}
                                </td>
                                <td className="p-2.5 whitespace-nowrap">
                                  {act.isDuplicate ? (
                                    <span className="px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 text-[10px] font-black">
                                      Duplikat ({act.duplicateReason})
                                    </span>
                                  ) : (
                                    <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-black">
                                      Siap Impor
                                    </span>
                                  )}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  );
                })()}
              </div>
            )}
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* MODAL DAFTAR AKTIVITAS HARIAN (KLIK ANGKA TANGGAL) */}
      {/* =================================================================== */}
      {dailyModalDate && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-3 sm:p-5"
          onClick={() => setDailyModalDate(null)}
        >
          <div
            className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-4xl max-h-[88vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header Modal sesuai tampilan referensi */}
            <div className="px-6 pt-5 pb-3 flex items-center justify-between gap-3">
              <h3 className="font-display font-extrabold text-base sm:text-lg text-slate-900">
                Daftar Aktivitas {formatIndonesianShortDate(dailyModalDate)} - {dailyModalStatusSummary}
              </h3>
              <button
                type="button"
                onClick={() => setDailyModalDate(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 cursor-pointer transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Tombol + Tambah di kanan atas area tabel */}
            <div className="px-6 pb-2 flex justify-end">
              <button
                type="button"
                onClick={() => {
                  const dt = dailyModalDate;
                  setDailyModalDate(null);
                  openAddDrawerForDate(dt);
                }}
                className="px-4 py-1.5 rounded-full bg-sky-500 hover:bg-sky-600 text-white font-display font-bold text-xs flex items-center gap-1 cursor-pointer shadow-sm transition"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Tambah</span>
              </button>
            </div>

            {/* Tabel Daftar Aktivitas */}
            <div className="px-6 pb-6 overflow-y-auto flex-1">
              <div className="overflow-x-auto rounded-xl border border-slate-100">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 text-slate-500 border-b border-slate-100">
                      <th className="py-3 px-4 font-bold text-[11px] whitespace-nowrap">Jam</th>
                      <th className="py-3 px-2 w-8" />
                      <th className="py-3 px-4 font-bold text-[11px] min-w-[140px]">
                        Indikator Rencana Kinerja
                      </th>
                      <th className="py-3 px-4 font-bold text-[11px] min-w-[150px]">
                        Nama Aktivitas
                      </th>
                      <th className="py-3 px-4 font-bold text-[11px] min-w-[150px]">Laporan</th>
                      <th className="py-3 px-4 w-32" />
                      <th className="py-3 px-4 w-20 text-right" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    {dailyModalActivities.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-10 px-4 text-center text-slate-400 font-semibold">
                          Belum ada aktivitas yang dicatat pada tanggal {formatIndonesianShortDate(dailyModalDate)}.
                        </td>
                      </tr>
                    ) : (
                      dailyModalActivities.map((act) => {
                        const dotColor =
                          act.statusValidasi === 'Disetujui'
                            ? 'bg-emerald-400'
                            : act.statusValidasi === 'Ditolak'
                            ? 'bg-rose-500'
                            : 'bg-amber-400';

                        return (
                          <tr key={act.id} className="hover:bg-slate-50/70 align-middle">
                            <td className="py-4 px-4 whitespace-nowrap">
                              <div className="text-[13px] font-semibold text-slate-800">
                                {act.jamMulai} - {act.jamSelesai}
                              </div>
                              <span className="mt-1.5 inline-block px-2.5 py-0.5 rounded-full border border-slate-300 bg-white text-slate-600 text-[10px] font-medium">
                                Jenis: {act.jenis}
                              </span>
                            </td>
                            <td className="py-4 px-2 text-center">
                              <span
                                title={act.statusValidasi}
                                className={`inline-block w-3 h-3 rounded-full ${dotColor}`}
                              />
                            </td>
                            <td className="py-4 px-4 text-slate-800 text-[13px] leading-snug">
                              {act.indikatorKinerja && act.indikatorKinerja.trim() !== ''
                                ? act.indikatorKinerja
                                : '-'}
                            </td>
                            <td className="py-4 px-4 text-slate-800 text-[13px] font-medium leading-snug">
                              {act.aktivitas}
                            </td>
                            <td className="py-4 px-4 text-slate-700 text-[13px] leading-snug">
                              {act.keterangan || '-'}
                            </td>
                            <td className="py-4 px-4">
                              <div className="flex flex-col items-start gap-1.5">
                                <span className="px-3 py-0.5 rounded-full bg-amber-300/90 text-slate-900 font-bold text-[10px] whitespace-nowrap">
                                  Waktu: {act.waktuEfektif}
                                </span>
                                <span className="px-3 py-0.5 rounded-full bg-sky-500 text-white font-bold text-[10px] whitespace-nowrap">
                                  Volume: {act.volume}
                                </span>
                              </div>
                            </td>
                            <td className="py-4 px-4 text-right">
                              <button
                                type="button"
                                onClick={() => {
                                  setDailyModalDate(null);
                                  openEditDrawer(act);
                                }}
                                className="px-3.5 py-1.5 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 font-bold text-[11px] cursor-pointer transition"
                              >
                                Detil
                              </button>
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
        </div>
      )}

      {/* =================================================================== */}
      {/* RIGHT DRAWER: TAMBAH / EDIT AKTIVITAS */}
      {/* =================================================================== */}
      {isDrawerOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/50 flex justify-end"
          onClick={() => setIsDrawerOpen(false)}
        >
          <div
            className="w-full max-w-md bg-white h-full shadow-2xl border-l border-slate-200 flex flex-col overflow-hidden animate-in slide-in-from-right duration-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 bg-gradient-to-r from-indigo-700 to-slate-900 text-white flex items-center justify-between">
              <div>
                <h3 className="font-display font-black text-base">
                  {editingActivityId ? 'Edit Aktivitas' : 'Tambah Aktivitas'}
                </h3>
                <p className="text-[11px] text-indigo-200">
                  Catat aktivitas kinerja harian sesuai Renkin {selectedYear}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsDrawerOpen(false)}
                className="p-2 rounded-xl bg-white/15 hover:bg-white/25 text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={handleSaveActivityForm}
              className="p-5 space-y-3.5 overflow-y-auto flex-1"
            >
              {/* Tab Pill: Utama / Umum */}
              <div>
                <label className="block text-[11px] font-extrabold text-slate-700 mb-1.5">
                  Jenis Aktivitas
                </label>
                <div className="grid grid-cols-2 gap-2 p-1 rounded-2xl bg-slate-100 border border-slate-200">
                  {(['Utama', 'Umum'] as const).map((kind) => (
                    <button
                      key={kind}
                      type="button"
                      onClick={() => {
                        setFormJenis(kind);
                        if (kind === 'Umum') {
                          const umumInd =
                            activeIndicators.find(
                              (i) =>
                                i.title.toLowerCase().includes('tugas lain') ||
                                i.title.toLowerCase().includes('relevan') ||
                                i.title.toLowerCase().includes('hubungan masyarakat')
                            ) || activeIndicators[activeIndicators.length - 1];
                          if (umumInd) setFormIndikator(umumInd.title);
                        }
                      }}
                      className={`py-2 rounded-xl font-display font-black text-xs cursor-pointer transition ${
                        formJenis === kind
                          ? 'bg-indigo-600 text-white shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {kind}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-extrabold text-slate-700 mb-1">
                  Tanggal
                </label>
                <input
                  type="date"
                  value={formDate}
                  onChange={(e) => setFormDate(e.target.value)}
                  required
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold outline-none focus:border-indigo-600"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-extrabold text-slate-700 mb-1">
                    Jam Mulai
                  </label>
                  <input
                    type="time"
                    value={formJamMulai}
                    onChange={(e) => handleTimeChange(e.target.value, formJamSelesai)}
                    required
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold outline-none focus:border-indigo-600"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-extrabold text-slate-700 mb-1">
                    Jam Selesai
                  </label>
                  <input
                    type="time"
                    value={formJamSelesai}
                    onChange={(e) => handleTimeChange(formJamMulai, e.target.value)}
                    required
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold outline-none focus:border-indigo-600"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-extrabold text-slate-700 mb-1">
                  Indikator Rencana Kinerja
                </label>
                <select
                  value={formIndikator}
                  onChange={(e) => setFormIndikator(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-bold outline-none focus:border-indigo-600"
                >
                  {formJenis === 'Umum' && (
                    <option value="">— Aktivitas Umum (Tanpa Indikator Khusus) —</option>
                  )}
                  {activeIndicators.map((ind) => (
                    <option key={ind.id} value={ind.title}>
                      #{ind.itemNumber}. {ind.title}
                    </option>
                  ))}
                  {formIndikator &&
                    !activeIndicators.some(
                      (i) => i.title.toLowerCase() === formIndikator.toLowerCase()
                    ) && <option value={formIndikator}>{formIndikator}</option>}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-extrabold text-slate-700 mb-1">
                  Aktivitas
                </label>
                <input
                  type="text"
                  value={formAktivitas}
                  onChange={(e) => setFormAktivitas(e.target.value)}
                  placeholder="Contoh: Menyusun Modul Ajar & LKPD Fase C"
                  required
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold outline-none focus:border-indigo-600"
                />
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-[11px] font-extrabold text-slate-700 mb-1">
                    Waktu Efektif (m)
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={formWaktuEfektif}
                    onChange={(e) => setFormWaktuEfektif(Number(e.target.value))}
                    required
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono font-bold text-xs outline-none focus:border-indigo-600"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-extrabold text-slate-700 mb-1">
                    Volume
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={formVolume}
                    onChange={(e) => setFormVolume(Number(e.target.value))}
                    required
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono font-bold text-xs outline-none focus:border-indigo-600"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-extrabold text-slate-700 mb-1">
                    Satuan
                  </label>
                  <input
                    type="text"
                    value={formSatuanVolume}
                    onChange={(e) => setFormSatuanVolume(e.target.value)}
                    placeholder="Dokumen"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold outline-none focus:border-indigo-600"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-extrabold text-slate-700 mb-1">
                  Keterangan
                </label>
                <textarea
                  rows={3}
                  value={formKeterangan}
                  onChange={(e) => setFormKeterangan(e.target.value)}
                  placeholder="Rincian pelaksanaan atau laporan hasil..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold outline-none focus:border-indigo-600"
                />
              </div>

              <div>
                <label className="block text-[11px] font-extrabold text-slate-700 mb-1">
                  Status Validasi
                </label>
                <select
                  value={formStatus}
                  onChange={(e) => setFormStatus(e.target.value as WorkActivityValidationStatus)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-bold outline-none focus:border-indigo-600"
                >
                  <option value="Belum validasi">Belum validasi</option>
                  <option value="Disetujui">Disetujui</option>
                  <option value="Ditolak">Ditolak</option>
                </select>
              </div>

              <div className="pt-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
                {editingActivityId ? (
                  confirmDeleteId === editingActivityId ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={async () => {
                          await handleDeleteActivity(editingActivityId);
                          setIsDrawerOpen(false);
                        }}
                        className="px-3 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-display font-bold text-xs cursor-pointer"
                      >
                        Ya, Hapus
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="px-2.5 py-2 rounded-xl bg-slate-100 text-slate-700 font-bold text-xs cursor-pointer"
                      >
                        Batal
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(editingActivityId)}
                      className="px-3.5 py-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 font-display font-bold text-xs flex items-center gap-1.5 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Hapus</span>
                    </button>
                  )
                ) : (
                  <div />
                )}

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setIsDrawerOpen(false)}
                    className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-display font-bold text-xs cursor-pointer"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={isSavingActivity}
                    className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white font-display font-black text-xs flex items-center gap-1.5 cursor-pointer shadow-xs"
                  >
                    <Save className="w-4 h-4" />
                    <span>{isSavingActivity ? 'Menyimpan...' : 'Simpan'}</span>
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* MODAL PENGATURAN IDENTITAS PEGAWAI, TARGET & LIBUR KALDIK */}
      {/* =================================================================== */}
      {isSettingsModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-3 sm:p-5"
          onClick={() => setIsSettingsModalOpen(false)}
        >
          <div
            className="bg-white rounded-3xl border border-slate-200 shadow-2xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 bg-slate-900 text-white flex items-center justify-between">
              <h3 className="font-display font-black text-sm sm:text-base flex items-center gap-2">
                <Settings className="w-4 h-4 text-amber-300" />
                <span>Identitas Pegawai, Pejabat Penilai &amp; Libur Kaldik</span>
              </h3>
              <button
                type="button"
                onClick={() => setIsSettingsModalOpen(false)}
                className="p-1.5 rounded-xl bg-white/15 hover:bg-white/25 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={handleSaveSettingsModal}
              className="p-5 space-y-4 overflow-y-auto flex-1 text-xs"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-extrabold text-slate-700 mb-1">
                    Nama Pegawai yang Dinilai
                  </label>
                  <input
                    type="text"
                    value={settingsDraft.pegawaiNama}
                    onChange={(e) =>
                      setSettingsDraft({ ...settingsDraft, pegawaiNama: e.target.value })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-bold"
                  />
                </div>
                <div>
                  <label className="block font-extrabold text-slate-700 mb-1">
                    NI PPPK / NIP Pegawai
                  </label>
                  <input
                    type="text"
                    value={settingsDraft.pegawaiNip}
                    onChange={(e) =>
                      setSettingsDraft({ ...settingsDraft, pegawaiNip: e.target.value })
                    }
                    placeholder="Isi nomor NI PPPK / NIP"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="block font-extrabold text-slate-700 mb-1">
                    Status / Jabatan Pegawai
                  </label>
                  <input
                    type="text"
                    value={settingsDraft.pegawaiJabatan}
                    onChange={(e) =>
                      setSettingsDraft({ ...settingsDraft, pegawaiJabatan: e.target.value })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-bold"
                  />
                </div>
                <div>
                  <label className="block font-extrabold text-slate-700 mb-1">
                    Golongan / Pangkat
                  </label>
                  <input
                    type="text"
                    value={settingsDraft.pegawaiGolongan}
                    onChange={(e) =>
                      setSettingsDraft({ ...settingsDraft, pegawaiGolongan: e.target.value })
                    }
                    placeholder="Contoh: IX / Penata Muda"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-bold"
                  />
                </div>
                <div>
                  <label className="block font-extrabold text-slate-700 mb-1">
                    Pejabat Penilai Kinerja
                  </label>
                  <input
                    type="text"
                    value={settingsDraft.penilaiNama}
                    onChange={(e) =>
                      setSettingsDraft({ ...settingsDraft, penilaiNama: e.target.value })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-bold"
                  />
                </div>
                <div>
                  <label className="block font-extrabold text-slate-700 mb-1">
                    NIP Pejabat Penilai
                  </label>
                  <input
                    type="text"
                    value={settingsDraft.penilaiNip}
                    onChange={(e) =>
                      setSettingsDraft({ ...settingsDraft, penilaiNip: e.target.value })
                    }
                    placeholder="NIP Kepala Sekolah..."
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono font-bold"
                  />
                </div>
              </div>

              <div className="p-3.5 rounded-2xl bg-indigo-50 border border-indigo-200 grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
                <div>
                  <label className="block font-extrabold text-indigo-950 mb-1">
                    Standar Menit Efektif / Hari Kerja
                  </label>
                  <input
                    type="number"
                    min={60}
                    max={600}
                    value={settingsDraft.dailyEffectiveMinutes}
                    onChange={(e) =>
                      setSettingsDraft({
                        ...settingsDraft,
                        dailyEffectiveMinutes: Number(e.target.value) || 300,
                      })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-indigo-300 bg-white font-mono font-black"
                  />
                  <span className="text-[10px] text-indigo-700">
                    Bawaan: 300 menit/hari (21 hari = 6.300 Menit)
                  </span>
                </div>
                <label className="flex items-center gap-2.5 cursor-pointer bg-white p-3 rounded-xl border border-indigo-200">
                  <input
                    type="checkbox"
                    checked={settingsDraft.includeSaturday}
                    onChange={(e) =>
                      setSettingsDraft({ ...settingsDraft, includeSaturday: e.target.checked })
                    }
                    className="w-4 h-4 accent-indigo-600"
                  />
                  <span className="font-bold text-slate-800">
                    Hitung Hari Sabtu sebagai Hari Kerja Efektif (6 Hari Kerja)
                  </span>
                </label>
              </div>

              {/* Pengaturan Tanggal Libur Kaldik / Sekolah Tambahan */}
              <div className="p-3.5 rounded-2xl bg-rose-50/60 border border-rose-200 space-y-2.5">
                <div className="font-extrabold text-rose-950">
                  Tambahan Hari Libur Kaldik / Sekolah (Otomatis Mengurangi Hari Efektif)
                </div>
                <div className="flex flex-wrap gap-2">
                  <input
                    type="date"
                    value={newHolidayDate}
                    onChange={(e) => setNewHolidayDate(e.target.value)}
                    className="px-2.5 py-1.5 rounded-xl border border-slate-300 bg-white font-mono font-bold"
                  />
                  <input
                    type="text"
                    value={newHolidayNote}
                    onChange={(e) => setNewHolidayNote(e.target.value)}
                    placeholder="Keterangan libur kaldik/cuti sekolah..."
                    className="flex-1 min-w-[180px] px-3 py-1.5 rounded-xl border border-slate-300 bg-white font-semibold"
                  />
                  <button
                    type="button"
                    onClick={handleAddCustomHoliday}
                    className="px-3 py-1.5 rounded-xl bg-rose-600 text-white font-bold cursor-pointer"
                  >
                    + Tambah Libur
                  </button>
                </div>

                {(settingsDraft.customHolidays || []).length > 0 && (
                  <div className="space-y-1 max-h-32 overflow-y-auto">
                    {settingsDraft.customHolidays.map((h) => (
                      <div
                        key={h.date}
                        className="flex items-center justify-between px-3 py-1.5 rounded-xl bg-white border border-rose-200 text-[11px]"
                      >
                        <span>
                          <strong className="font-mono text-rose-700">{h.date}</strong> —{' '}
                          {h.keterangan}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleRemoveCustomHoliday(h.date)}
                          className="text-rose-600 hover:text-rose-800 font-bold cursor-pointer"
                        >
                          Hapus
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setIsSettingsModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 font-bold cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSavingSettings}
                  className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-display font-black cursor-pointer flex items-center gap-1.5"
                >
                  <Save className="w-4 h-4" />
                  <span>{isSavingSettings ? 'Menyimpan...' : 'Simpan Pengaturan'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* =================================================================== */}
      {/* MODAL INPUT NILAI PENILAIAN PERILAKU (BerAKHLAK — KEPALA SEKOLAH) */}
      {/* =================================================================== */}
      {behaviorModalTeacher && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-3 sm:p-5"
          onClick={() => setBehaviorModalTeacher(null)}
        >
          <div
            className="bg-white rounded-3xl border border-slate-200 shadow-2xl w-full max-w-5xl max-h-[92vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-display font-black text-base sm:text-lg">
                  Input Penilaian Perilaku Pegawai — {behaviorModalTeacher.nama.toUpperCase()}
                </h3>
                <p className="text-[11px] text-indigo-200">
                  NRK/NIP: {behaviorModalTeacher.nrk} • {behaviorModalTeacher.jabatan} •{' '}
                  {behaviorModalTeacher.unitKerja} • Periode:{' '}
                  <strong>
                    {INDONESIAN_MONTH_NAMES[selectedMonth - 1]} {selectedYear}
                  </strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setBehaviorModalTeacher(null)}
                className="p-2 rounded-xl bg-white/15 hover:bg-white/25 text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={handleSaveBehaviorAssessment}
              className="flex flex-col flex-1 overflow-hidden"
            >
              <div className="p-4 sm:p-5 overflow-y-auto flex-1 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-2xl bg-slate-50 border border-slate-200">
                  <div className="text-xs text-slate-700 font-bold">
                    Atur cepat seluruh 7 aspek nilai dasar ASN (BerAKHLAK):
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {([1, 2, 3] as const).map((sc) => (
                      <button
                        key={sc}
                        type="button"
                        onClick={() => handleSetAllBehaviorScores(sc)}
                        className={`px-3 py-1.5 rounded-xl text-[11px] font-black border cursor-pointer transition ${
                          sc === 1
                            ? 'bg-rose-50 hover:bg-rose-100 text-rose-800 border-rose-200'
                            : sc === 2
                            ? 'bg-sky-50 hover:bg-sky-100 text-sky-800 border-sky-200'
                            : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border-emerald-200'
                        }`}
                      >
                        Set Semua = {sc} ({BEHAVIOR_SCORE_CRITERIA[sc].pengkategorian})
                      </button>
                    ))}
                  </div>
                </div>

                <div className="overflow-x-auto rounded-2xl border border-slate-200">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-100 text-slate-800 border-b border-slate-200">
                        <th className="p-3 font-extrabold text-center w-10">No</th>
                        <th className="p-3 font-extrabold w-44">Aspek Yang Dinilai</th>
                        <th className="p-3 font-extrabold min-w-[260px]">Uraian</th>
                        <th className="p-3 font-extrabold text-center w-24">Nilai</th>
                        <th className="p-3 font-extrabold w-48">Keterangan</th>
                        <th className="p-3 font-extrabold w-40">Pengkategorian</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {behaviorDraftRatings.map((item, idx) => (
                        <tr key={item.aspectKey} className="align-top hover:bg-slate-50/70">
                          <td className="p-3 text-center font-mono font-bold text-slate-700">
                            {idx + 1}
                          </td>
                          <td className="p-3 font-display font-black text-slate-900">
                            {item.aspectName}
                          </td>
                          <td className="p-3">
                            <div className="p-2.5 rounded-xl bg-slate-100/80 border border-slate-200 text-slate-600 text-[11px] leading-relaxed">
                              {item.uraian}
                            </div>
                          </td>
                          <td className="p-3 text-center">
                            <select
                              value={item.nilai}
                              onChange={(e) =>
                                handleBehaviorScoreChange(item.aspectKey, Number(e.target.value))
                              }
                              className="w-16 px-2.5 py-2 rounded-xl border-2 border-sky-300 bg-white font-mono font-black text-sm text-slate-900 outline-none focus:border-sky-600 cursor-pointer"
                            >
                              <option value={1}>1</option>
                              <option value={2}>2</option>
                              <option value={3}>3</option>
                            </select>
                          </td>
                          <td className="p-3 text-[11px] font-bold text-slate-800 leading-snug">
                            {item.keterangan}
                          </td>
                          <td className="p-3">
                            <span
                              className={`inline-block px-2.5 py-1 rounded-full text-[11px] font-black ${
                                item.pengkategorian === 'Di atas ekspektasi'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : item.pengkategorian === 'Sesuai ekspektasi'
                                  ? 'bg-sky-100 text-sky-800'
                                  : 'bg-rose-100 text-rose-800'
                              }`}
                            >
                              {item.pengkategorian}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div>
                  <label className="block text-[11px] font-extrabold text-slate-700 mb-1">
                    Catatan / Umpan Balik Pejabat Penilai Kinerja ({profileSettings.penilaiNama})
                  </label>
                  <textarea
                    rows={2}
                    value={behaviorDraftNote}
                    onChange={(e) => setBehaviorDraftNote(e.target.value)}
                    placeholder="Opsional: catatan pembinaan atau apresiasi perilaku kerja..."
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold outline-none focus:border-indigo-600"
                  />
                </div>
              </div>

              <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-3 text-xs">
                  <span className="font-bold text-slate-700">
                    Total Nilai:{' '}
                    <strong className="font-mono text-slate-900">
                      {behaviorModalSummary.totalNilai} / 21
                    </strong>
                  </span>
                  <span className="font-bold text-purple-800">
                    Penilaian (/14):{' '}
                    <strong className="font-mono">
                      {(Math.floor(((behaviorModalSummary.totalNilai / 14) * 100 + 1e-9) * 100) / 100).toLocaleString('id-ID')}%
                    </strong>
                  </span>
                  <span className="font-bold text-emerald-800">
                    Persentase (Cap 14):{' '}
                    <strong className="font-mono">
                      {(Math.floor(((Math.min(behaviorModalSummary.totalNilai, 14) / 14) * 100 + 1e-9) * 100) / 100).toLocaleString('id-ID')}%
                    </strong>
                  </span>
                  <span className="font-bold text-slate-700">
                    Rata-rata:{' '}
                    <strong className="font-mono text-indigo-800">
                      {behaviorModalSummary.rataRataNilai.toFixed(2)}
                    </strong>
                  </span>
                  <span
                    className={`px-3 py-1 rounded-full text-xs font-black ${
                      behaviorModalSummary.predikatPerilaku === 'Di atas ekspektasi'
                        ? 'bg-emerald-100 text-emerald-800'
                        : behaviorModalSummary.predikatPerilaku === 'Sesuai ekspektasi'
                        ? 'bg-sky-100 text-sky-800'
                        : 'bg-rose-100 text-rose-800'
                    }`}
                  >
                    Predikat: {behaviorModalSummary.predikatPerilaku}
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setBehaviorModalTeacher(null)}
                    className="px-4 py-2 rounded-xl bg-white border border-slate-300 text-slate-700 font-display font-bold text-xs cursor-pointer"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={isSavingBehavior}
                    className="px-5 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 disabled:opacity-60 text-white font-display font-black text-xs flex items-center gap-1.5 cursor-pointer shadow-xs"
                  >
                    <Save className="w-4 h-4" />
                    <span>{isSavingBehavior ? 'Menyimpan...' : 'Simpan Penilaian Perilaku'}</span>
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* MODAL INPUT REALISASI RENCANA KINERJA */}
      {/* =================================================================== */}
      {realModalIndicator && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4"
          onClick={() => setRealModalIndicator(null)}
        >
          <div
            className="bg-white rounded-2xl border border-sky-200 shadow-2xl w-full max-w-md overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 pt-5 pb-3 flex items-center justify-between">
              <h3 className="font-display font-extrabold text-base text-slate-800">
                Input Realisasi Rencana Kinerja
              </h3>
              <button
                type="button"
                onClick={() => setRealModalIndicator(null)}
                className="text-slate-400 hover:text-slate-700 p-1 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveIndicatorRealizationSubmit} className="px-6 pb-5 space-y-4">
              {/* Bulan */}
              <div className="space-y-1.5">
                <label className="block text-xs font-extrabold text-slate-700">Bulan</label>
                <div className="flex items-stretch rounded-lg border border-slate-300 overflow-hidden bg-white focus-within:border-sky-500">
                  <div className="relative flex-1 flex items-center">
                    <select
                      value={realModalMonth}
                      onChange={(e) =>
                        handleRealizationMonthChange(
                          e.target.value ? Number(e.target.value) : ''
                        )
                      }
                      className="w-full px-3 py-2 text-xs font-semibold text-slate-800 bg-transparent outline-none appearance-none pr-8 cursor-pointer"
                    >
                      <option value="">-- Pilih Bulan --</option>
                      {INDONESIAN_MONTH_NAMES.map((mName, idx) => {
                        const mNum = idx + 1;
                        const mTargetVal = Number(realModalIndicator.targetBulanan?.[idx] ?? 0);
                        const existingRec = primaryIndicatorRealizations.find(
                          (r) =>
                            r.year === selectedYear &&
                            r.month === mNum &&
                            doesIndicatorRealizationMatch(r, realModalIndicator)
                        );
                        const isLockedKepsek = Boolean(existingRec?.kepsekVerified);
                        const isDisabledOpt = mTargetVal <= 0 || isLockedKepsek;
                        return (
                          <option key={mName} value={mNum} disabled={isDisabledOpt}>
                            {mName}
                            {mTargetVal <= 0
                              ? ' (Tidak ada target)'
                              : isLockedKepsek
                              ? ' (Selesai dinilai Kepsek)'
                              : existingRec
                              ? ' (Sudah input pegawai)'
                              : ''}
                          </option>
                        );
                      })}
                    </select>
                    {realModalMonth !== '' && (
                      <button
                        type="button"
                        onClick={() => handleRealizationMonthChange('')}
                        title="Kosongkan bulan"
                        className="absolute right-2 text-rose-500 hover:text-rose-700 cursor-pointer"
                      >
                        <XCircle className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                  <div className="px-2.5 bg-slate-50 border-l border-slate-300 flex items-center justify-center text-slate-500">
                    <CalendarIcon className="w-4 h-4" />
                  </div>
                </div>
              </div>

              {/* Kegiatan */}
              <div className="space-y-1">
                <label className="block text-xs font-extrabold text-slate-700">Kegiatan</label>
                <div className="text-sm font-medium text-slate-800 leading-snug">
                  {realModalIndicator.title}
                </div>
              </div>

              {/* Target */}
              <div className="space-y-1">
                <label className="block text-xs font-extrabold text-slate-700">Target</label>
                {(() => {
                  if (realModalMonth === '') {
                    return <div className="text-sm font-semibold text-slate-500">-</div>;
                  }
                  const tVal = Number(
                    realModalIndicator.targetBulanan?.[Number(realModalMonth) - 1] ?? 0
                  );
                  return (
                    <div className="text-sm font-bold text-slate-900">
                      {tVal > 0 ? `${tVal} ${realModalIndicator.satuan}` : '- (Tidak ada kinerja)'}
                    </div>
                  );
                })()}
              </div>

              {(() => {
                const mNum = realModalMonth === '' ? 0 : Number(realModalMonth);
                const tVal =
                  mNum > 0 ? Number(realModalIndicator.targetBulanan?.[mNum - 1] ?? 0) : 0;
                const existingRec =
                  mNum > 0
                    ? primaryIndicatorRealizations.find(
                        (r) =>
                          r.year === selectedYear &&
                          r.month === mNum &&
                          doesIndicatorRealizationMatch(r, realModalIndicator)
                      )
                    : undefined;
                const isLockedByKepsek = Boolean(existingRec?.kepsekVerified);
                const isNoTargetMonth = realModalMonth !== '' && tVal <= 0;
                const isFormDisabled = isNoTargetMonth || isLockedByKepsek;

                return (
                  <>
                    {isNoTargetMonth && (
                      <div className="p-2.5 rounded-xl bg-slate-100 border border-slate-300 text-[11px] font-bold text-slate-700">
                        Bulan ini tidak memiliki target kinerja sehingga tidak dapat diisi realisasi.
                      </div>
                    )}
                    {isLockedByKepsek && (
                      <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-300 text-[11px] font-bold text-emerald-900">
                        Bulan ini sudah direalisasi &amp; disahkan oleh Kepala Sekolah (Selesai Dinilai / Terkunci).
                      </div>
                    )}

                    {/* Realisasi */}
                    <div className="space-y-1.5">
                      <label className="block text-xs font-extrabold text-slate-700">Realisasi</label>
                      <input
                        type="number"
                        min={0}
                        step="any"
                        disabled={isFormDisabled}
                        value={realModalValue}
                        onChange={(e) => setRealModalValue(e.target.value)}
                        placeholder="Realisasi"
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-800 outline-none focus:border-sky-500 disabled:bg-slate-100 disabled:text-slate-500"
                      />
                    </div>

                    {/* Keterangan */}
                    <div className="space-y-1.5">
                      <label className="block text-xs font-extrabold text-slate-700">Keterangan</label>
                      <textarea
                        rows={3}
                        disabled={isFormDisabled}
                        value={realModalNote}
                        onChange={(e) => setRealModalNote(e.target.value)}
                        placeholder="Keterangan"
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-800 outline-none focus:border-sky-500 disabled:bg-slate-100 disabled:text-slate-500"
                      />
                    </div>

                    {isKepsekActor && !isFormDisabled && (
                      <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-[11px] font-bold text-emerald-900">
                        Mode Kepala Sekolah: Menyimpan realisasi akan menandai kotak bulan berwarna hijau dan mengunci penilaian (selesai dinilai).
                      </div>
                    )}

                    {isAdminActor && !isKepsekActor && !isFormDisabled && (
                      <label className="flex items-center gap-2 p-2.5 rounded-xl bg-emerald-50/70 border border-emerald-200 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={realModalSaveAsKepsek}
                          onChange={(e) => setRealModalSaveAsKepsek(e.target.checked)}
                          className="w-4 h-4 accent-emerald-600 cursor-pointer"
                        />
                        <span className="text-[11px] font-bold text-emerald-900">
                          Sahkan sebagai Realisasi Kepala Sekolah (Kotak Hijau &amp; Selesai Dinilai)
                        </span>
                      </label>
                    )}

                    <div className="flex items-center justify-end gap-2 pt-2">
                      <button
                        type="button"
                        onClick={() => setRealModalIndicator(null)}
                        className="px-4 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-200 text-slate-600 font-display font-bold text-xs cursor-pointer"
                      >
                        Batal
                      </button>
                      <button
                        type="submit"
                        disabled={
                          isSavingRealization ||
                          realModalMonth === '' ||
                          realModalValue.trim() === '' ||
                          isFormDisabled
                        }
                        className={`px-5 py-2 rounded-lg font-display font-bold text-xs text-white transition ${
                          isSavingRealization ||
                          realModalMonth === '' ||
                          realModalValue.trim() === '' ||
                          isFormDisabled
                            ? 'bg-slate-400 cursor-not-allowed'
                            : isKepsekActor || (isAdminActor && realModalSaveAsKepsek)
                            ? 'bg-emerald-600 hover:bg-emerald-700 shadow-xs cursor-pointer'
                            : 'bg-sky-600 hover:bg-sky-700 shadow-xs cursor-pointer'
                        }`}
                      >
                        {isSavingRealization
                          ? 'Menyimpan...'
                          : isKepsekActor || (isAdminActor && realModalSaveAsKepsek)
                          ? 'Sahkan Realisasi Kepsek'
                          : 'Simpan'}
                      </button>
                    </div>
                  </>
                );
              })()}
            </form>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* MODAL DETAIL REALISASI INDIKATOR (JANUARI - DESEMBER) */}
      {/* =================================================================== */}
      {detailModalIndicator && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4"
          onClick={() => setDetailModalIndicator(null)}
        >
          <div
            className="bg-white rounded-3xl border border-slate-200 shadow-2xl w-full max-w-4xl max-h-[88vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 bg-slate-900 text-white flex items-center justify-between gap-3">
              <div>
                <h3 className="font-display font-black text-base">
                  Detail Realisasi Indikator (#{detailModalIndicator.itemNumber})
                </h3>
                <p className="text-xs text-indigo-200 line-clamp-2 mt-0.5">
                  {detailModalIndicator.title}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetailModalIndicator(null)}
                className="p-2 rounded-xl bg-white/15 hover:bg-white/25 text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 sm:p-5 overflow-y-auto space-y-3">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="px-2.5 py-1 rounded-lg bg-slate-100 font-bold text-slate-800">
                  Target Tahunan: {detailModalIndicator.targetTahunan} {detailModalIndicator.satuan}
                </span>
                <span className="px-2.5 py-1 rounded-lg bg-sky-100 font-bold text-sky-900">
                  Capaian: NORMAL
                </span>
                <span className="px-2.5 py-1 rounded-lg bg-indigo-100 font-bold text-indigo-900">
                  Realisasi: {detailModalIndicator.realizationMode}
                </span>
              </div>

              <div className="overflow-x-auto rounded-2xl border border-slate-200">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-100 text-slate-800 border-b border-slate-200">
                      <th className="p-2.5 font-extrabold">Bulan</th>
                      <th className="p-2.5 font-extrabold text-center">Target</th>
                      <th className="p-2.5 font-extrabold text-center">Realisasi Input</th>
                      <th className="p-2.5 font-extrabold text-center">Status Kotak</th>
                      <th className="p-2.5 font-extrabold">Keterangan</th>
                      <th className="p-2.5 font-extrabold text-center">Aktivitas e-TPP</th>
                      <th className="p-2.5 font-extrabold text-center">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {INDONESIAN_MONTH_NAMES.map((mName, mIdx) => {
                      const mNum = mIdx + 1;
                      const mTarget = Number(detailModalIndicator.targetBulanan?.[mIdx] ?? 0);
                      const saved = primaryIndicatorRealizations.find(
                        (r) =>
                          r.year === selectedYear &&
                          r.month === mNum &&
                          doesIndicatorRealizationMatch(r, detailModalIndicator)
                      );
                      const mPrefix = `${selectedYear}-${String(mNum).padStart(2, '0')}-`;
                      const mActs = activities.filter(
                        (a) =>
                          a.date.startsWith(mPrefix) &&
                          a.statusValidasi !== 'Ditolak' &&
                          (a.indikatorId === detailModalIndicator.id ||
                            a.indikatorKinerja
                              .toLowerCase()
                              .includes(
                                detailModalIndicator.title
                                  .toLowerCase()
                                  .replace(/^jumlah\s+/i, '')
                                  .slice(0, 18)
                              ))
                      );
                      const hasTarget = mTarget > 0;
                      const isKepsekDone = Boolean(hasTarget && saved?.kepsekVerified);
                      const isPegawaiDone = Boolean(hasTarget && saved && !saved.kepsekVerified);
                      const displayVal = saved
                        ? saved.kepsekVerified && saved.kepsekRealisasi !== undefined
                          ? saved.kepsekRealisasi
                          : saved.realisasi
                        : null;

                      return (
                        <tr
                          key={mName}
                          className={
                            !hasTarget
                              ? 'bg-slate-50/70 text-slate-400'
                              : isKepsekDone
                              ? 'bg-emerald-50/40'
                              : 'hover:bg-slate-50'
                          }
                        >
                          <td className="p-2.5 font-bold text-slate-800">
                            {mName} {selectedYear}
                          </td>
                          <td className="p-2.5 text-center font-mono font-bold text-slate-700">
                            {hasTarget ? mTarget : '-'}
                          </td>
                          <td
                            className={`p-2.5 text-center font-mono font-bold ${
                              isKepsekDone
                                ? 'text-emerald-700'
                                : isPegawaiDone
                                ? 'text-amber-700'
                                : 'text-slate-400'
                            }`}
                          >
                            {displayVal !== null ? displayVal : '-'}
                          </td>
                          <td className="p-2.5 text-center">
                            {!hasTarget ? (
                              <span className="inline-block px-2 py-0.5 rounded-full bg-slate-200 text-slate-600 text-[10px] font-bold">
                                Tidak Ada Kinerja
                              </span>
                            ) : isKepsekDone ? (
                              <span className="inline-block px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-300 text-[10px] font-black">
                                Hijau • Dinilai Kepsek
                              </span>
                            ) : isPegawaiDone ? (
                              <span className="inline-block px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-300 text-[10px] font-black">
                                Kuning • Input Pegawai
                              </span>
                            ) : (
                              <span className="inline-block px-2 py-0.5 rounded-full bg-pink-50 text-pink-700 border border-pink-300 text-[10px] font-black">
                                Pink • Belum Direalisasi
                              </span>
                            )}
                          </td>
                          <td className="p-2.5 text-slate-600">{saved?.keterangan || '-'}</td>
                          <td className="p-2.5 text-center text-slate-700">
                            {mActs.length > 0 ? `${mActs.length} aktivitas` : '-'}
                          </td>
                          <td className="p-2.5 text-center">
                            {!hasTarget ? (
                              <span className="text-[11px] text-slate-400 font-semibold">
                                Terkunci
                              </span>
                            ) : isKepsekDone ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-100 text-emerald-800 text-[10px] font-black">
                                <Lock className="w-3 h-3" />
                                Selesai Dinilai
                              </span>
                            ) : (
                              <div className="flex items-center justify-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    const ind = detailModalIndicator;
                                    setDetailModalIndicator(null);
                                    openRealizationModal(ind, mNum);
                                  }}
                                  className="px-2.5 py-1 rounded-lg bg-sky-50 hover:bg-sky-100 text-sky-700 font-bold text-[11px] cursor-pointer"
                                >
                                  {saved ? 'Edit' : 'Input'}
                                </button>
                                {(isKepsekActor || isAdminActor) && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleKepsekVerifyRealizationRecord(
                                        detailModalIndicator,
                                        mNum,
                                        saved
                                      )
                                    }
                                    className="px-2 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[10px] cursor-pointer"
                                    title="Sahkan sebagai Realisasi Kepala Sekolah (Selesai Dinilai)"
                                  >
                                    Sahkan Kepsek
                                  </button>
                                )}
                                {saved && (
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteIndicatorRealizationRecord(saved.id)}
                                    className="p-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-600 cursor-pointer"
                                    title="Hapus realisasi"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* MODAL FORM INPUT VALIDASI (KEPALA SEKOLAH) */}
      {/* =================================================================== */}
      {validasiFormTarget && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4"
          onClick={() => setValidasiFormTarget(null)}
        >
          <div
            className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 pt-5 pb-3 flex items-center justify-between">
              <h3 className="font-display font-extrabold text-base text-slate-800">
                Form Input Validasi
              </h3>
              <button
                type="button"
                onClick={() => setValidasiFormTarget(null)}
                className="text-slate-400 hover:text-slate-700 p-1 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveKepsekValidasiSubmit} className="px-6 pb-6 space-y-4">
              <div className="space-y-1">
                <label className="block text-xs font-extrabold text-slate-700">Kegiatan</label>
                <div className="text-sm font-medium text-slate-800 leading-snug">
                  {validasiFormTarget.indicator.title}
                </div>
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-extrabold text-slate-700">Target</label>
                <div className="text-sm font-semibold text-slate-800">
                  {validasiFormTarget.targetBulan}
                </div>
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-extrabold text-slate-700">Realisasi</label>
                <div className="text-sm font-semibold text-slate-800">
                  {validasiFormTarget.existing
                    ? validasiFormTarget.existing.realisasi
                    : '0 (Belum input pegawai)'}
                </div>
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-extrabold text-slate-700">Keterangan</label>
                <div className="text-sm font-medium text-slate-700">
                  {validasiFormTarget.existing?.keterangan || '-'}
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-extrabold text-slate-700">
                  Validasi Atasan
                </label>
                <input
                  type="number"
                  min={0}
                  step="any"
                  value={validasiFormScore}
                  onChange={(e) => setValidasiFormScore(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border-2 border-teal-400 text-xs font-semibold text-slate-800 outline-none focus:border-sky-500"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-extrabold text-slate-700">
                  Keterangan Validasi
                </label>
                <textarea
                  rows={3}
                  value={validasiFormNote}
                  onChange={(e) => setValidasiFormNote(e.target.value)}
                  placeholder="Dilaksanakan."
                  className="w-full px-3 py-2 rounded-lg border-2 border-teal-400 text-xs font-semibold text-slate-800 outline-none focus:border-sky-500"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setValidasiFormTarget(null)}
                  className="px-4 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-200 text-slate-600 font-display font-bold text-xs cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSavingKepsekValidasi || validasiFormScore.trim() === ''}
                  className="px-5 py-2 rounded-lg bg-sky-500 hover:bg-sky-600 disabled:bg-slate-400 text-white font-display font-bold text-xs cursor-pointer shadow-xs transition"
                >
                  {isSavingKepsekValidasi ? 'Menyimpan...' : 'Simpan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* MODAL LIHAT PROSES CAPAIAN INDIKATOR (KEPALA SEKOLAH) */}
      {/* =================================================================== */}
      {lihatProsesTarget && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4"
          onClick={() => setLihatProsesTarget(null)}
        >
          <div
            className="bg-white rounded-3xl border border-slate-200 shadow-2xl w-full max-w-3xl max-h-[85vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 bg-slate-900 text-white flex items-center justify-between gap-3">
              <div>
                <h3 className="font-display font-black text-base">
                  Proses Perhitungan &amp; Aktivitas — {lihatProsesTarget.teacherName.toUpperCase()}
                </h3>
                <p className="text-xs text-indigo-200 mt-0.5">
                  {lihatProsesTarget.indicator.title} • {INDONESIAN_MONTH_NAMES[selectedMonth - 1]}{' '}
                  {selectedYear}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setLihatProsesTarget(null)}
                className="p-2 rounded-xl bg-white/15 hover:bg-white/25 text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4 text-xs">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200">
                  <div className="text-[10px] font-bold text-slate-500 uppercase">Target</div>
                  <div className="font-mono font-black text-base text-slate-900 mt-0.5">
                    {lihatProsesTarget.targetBulan} {lihatProsesTarget.indicator.satuan}
                  </div>
                </div>
                <div className="p-3 rounded-2xl bg-amber-50 border border-amber-200">
                  <div className="text-[10px] font-bold text-amber-700 uppercase">Realisasi Pegawai</div>
                  <div className="font-mono font-black text-base text-amber-900 mt-0.5">
                    {lihatProsesTarget.existing ? lihatProsesTarget.existing.realisasi : 0}
                  </div>
                </div>
                <div className="p-3 rounded-2xl bg-emerald-50 border border-emerald-200">
                  <div className="text-[10px] font-bold text-emerald-700 uppercase">Validasi Atasan</div>
                  <div className="font-mono font-black text-base text-emerald-900 mt-0.5">
                    {lihatProsesTarget.existing?.kepsekVerified
                      ? lihatProsesTarget.existing.kepsekRealisasi ??
                        lihatProsesTarget.existing.realisasi
                      : '-'}
                  </div>
                </div>
                <div className="p-3 rounded-2xl bg-sky-50 border border-sky-200">
                  <div className="text-[10px] font-bold text-sky-700 uppercase">Rumus &amp; Capaian</div>
                  <div className="font-mono font-black text-base text-sky-900 mt-0.5">
                    {lihatProsesTarget.existing?.kepsekVerified && lihatProsesTarget.targetBulan > 0
                      ? `${Math.min(
                          100,
                          Math.round(
                            ((lihatProsesTarget.existing.kepsekRealisasi ??
                              lihatProsesTarget.existing.realisasi) /
                              lihatProsesTarget.targetBulan) *
                              100
                          )
                        )}%`
                      : '0%'}
                  </div>
                  <div className="text-[10px] text-sky-700">
                    NORMAL / {lihatProsesTarget.indicator.realizationMode}
                  </div>
                </div>
              </div>

              {(() => {
                const isEndiTarget =
                  lihatProsesTarget.teacherId === 'endi_soeprapto' ||
                  lihatProsesTarget.teacherName.toLowerCase().includes('endi');
                const matchedActs = isEndiTarget
                  ? monthActivities.filter(
                      (a) =>
                        a.statusValidasi !== 'Ditolak' &&
                        (a.indikatorId === lihatProsesTarget.indicator.id ||
                          a.indikatorKinerja
                            .toLowerCase()
                            .includes(
                              lihatProsesTarget.indicator.title
                                .toLowerCase()
                                .replace(/^jumlah\s+/i, '')
                                .slice(0, 18)
                            ))
                    )
                  : [];

                return (
                  <div className="space-y-2">
                    <div className="font-display font-black text-slate-800">
                      Riwayat Aktivitas Harian Terkait ({matchedActs.length})
                    </div>
                    {matchedActs.length === 0 ? (
                      <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 text-slate-500">
                        Belum ada entri aktivitas harian e-TPP yang tertaut ke indikator ini pada bulan{' '}
                        {INDONESIAN_MONTH_NAMES[selectedMonth - 1]} {selectedYear}.
                      </div>
                    ) : (
                      <div className="overflow-x-auto rounded-2xl border border-slate-200">
                        <table className="w-full text-left border-collapse text-xs">
                          <thead>
                            <tr className="bg-slate-100 text-slate-800 border-b border-slate-200">
                              <th className="p-2.5 font-extrabold">Tanggal &amp; Jam</th>
                              <th className="p-2.5 font-extrabold">Aktivitas</th>
                              <th className="p-2.5 font-extrabold text-center">Volume</th>
                              <th className="p-2.5 font-extrabold text-center">Status</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200">
                            {matchedActs.map((act) => (
                              <tr key={act.id}>
                                <td className="p-2.5 font-mono text-slate-700">
                                  {act.date} ({act.jamMulai}–{act.jamSelesai})
                                </td>
                                <td className="p-2.5 font-semibold text-slate-900">
                                  {act.aktivitas}
                                </td>
                                <td className="p-2.5 text-center font-mono font-bold">
                                  {act.volume} {act.satuanVolume || lihatProsesTarget.indicator.satuan}
                                </td>
                                <td className="p-2.5 text-center font-bold">
                                  {act.statusValidasi}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
