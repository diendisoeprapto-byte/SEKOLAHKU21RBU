/**
 * ============================================================================
 * Aplikasi : SERBU 21 (SDN Rawa Badak Utara 21)
 * Original Creator & Architect : Endi Soeprapto, S.Pd., Gr.
 * Dedikasi : "For my beloved daughter, Assyuwaifah Dilanesa"
 * Tahun : 2026
 * ============================================================================
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef, useCallback, Suspense } from 'react';
import {
  SchoolProfile,
  Teacher,
  Student,
  Subject,
  KaldikDay,
  ActiveUser,
  ActiveExamHeaderStatus,
  canAccessSarahAssistant,
  canAccessSettingTka,
  canAccessStudentIncidents,
  canAccessWorkPerformance,
  canAccessBehaviorAssessment,
  canUseDarkLightMode,
  hasAdminMenuAccess,
  isReadOnlyRole,
} from './types';
import {
  getStoredProfile,
  saveStoredProfile,
  getStoredTeachers,
  saveStoredTeachers,
  getStoredStudents,
  saveStoredStudents,
  getStoredSubjects,
  saveStoredSubjects,
  getStoredSubjectsForClass,
  saveStoredSubjectsForClass,
  getStoredSubjectsByClass,
  saveStoredSubjectsByClassForTerm,
  saveStoredEkskulListForTerm,
  syncSubjectsByClassPerGrade,
  getStoredKaldik,
  saveStoredKaldik,
  getStoredAttendance,
  saveStoredAttendance,
  getActiveFilters,
  saveActiveFilters,
  saveStoredReportNotes,
  saveStoredTKADurations,
  saveStoredCBTDurations,
  saveStoredCBTActivePackages,
  saveStoredTKAActivePackages,
  getStoredCBTExams,
  saveStoredCBTExams,
  getStoredTKAQuestions,
  saveStoredTKAQuestions,
  getStoredTKASubmissions,
  saveStoredTKASubmissions,
  getStoredCBTResults,
  saveStoredCBTResults,
  getStoredTKAResults,
  saveStoredTKAResults,
  getStoredExamResultsResetMeta,
  saveStoredExamResultsResetMeta,
  mergeExamResultsResetMeta,
  filterExamResultsByResetMeta,
  registerStorageMutationHook,
  runWithoutStorageSync,
  safeSetLocalStorage,
  hydrateLargeCollectionsFromIDB,
  markLargeCollectionHydratedFromCloud,
  STORAGE_KEYS,
  normalizeImmutableStorageKey,
  AttendanceRecordItem,
} from './utils/storage';
import {
  IMMUTABLE_BUNDLE_IDS,
  IMMUTABLE_LOCAL_KEYS,
  isDeletingRef,
  isEmptyCorePayload,
  safeWriteBundledDoc,
  setPendingLocalChanges,
  subscribeToBundledDoc,
  writeImmutableLocalJson,
} from './utils/immutableStorage';
import { subscribeToAkademikMetaBundle } from './utils/akademikMetaFirestore';
import {
  KKTP_INKLUSI_UPDATED_EVENT,
  getInclusionKktpStorageKeyForTerm,
  normalizeInclusionKktpMap,
} from './utils/kktpInklusiStorage';
import {
  isDefaultInitialTerm,
  makeTermSegment,
} from './utils/semesterUtils';
import { CopyableTermModuleId } from './utils/termCarryOver';
import { DEFAULT_SCHOOL_PROFILE, DEFAULT_TEACHERS, DEFAULT_STUDENTS, DEFAULT_SUBJECTS, DEFAULT_KALDIK_HOLIDAYS } from './data/defaultData';
import { getGradeNumberFromClass } from './data/classCurriculumData';

import { Header } from './components/Header';
import { Sidebar, TabId } from './components/Sidebar';
import { LoginScreen } from './components/LoginScreen';
import { SecurityGuard } from './components/SecurityGuard';
import {
  applyDynamicThemeToDocument,
  getDynamicThemeLocal,
  saveDynamicThemeLocal,
  saveDynamicThemeToSchoolFirestore,
  fetchSchoolDynamicTheme,
  syncThemeWithAppReleaseVersion,
  toggleThemeMode,
} from './utils/dynamicThemeEngine';

import { Info } from 'lucide-react';
import { OfflineIndicator } from './components/pwa/PWAInstallButton';
import { APP_VERSION_FOOTER_TEXT, checkAndBumpAppVersionCache } from './utils/appVersion';
import { sanitizeLogoIfHasBlackBorder } from './utils/pdfImageHelper';
import {
  _CREATOR_SIGNATURE_ENDI_DILANESA,
  SYSTEM_CREDIT_TEXT,
  verifySystemOwnershipIntegrity,
} from './utils/ownershipWatermark';
import {
  autoSyncPendingData,
  forceSyncPendingQueueNow,
  formatFirebaseTechnicalError,
  getPendingSyncCount,
  isCurrentSessionReadOnly,
  isFirestoreQuotaPaused,
  registerRecoveryFlushHook,
  testConnection,
  isDataLoadedRef,
} from './utils/firebase';
import {
  saveBatchCpTpRegulerToCloud,
  subscribeToCpTpRegulerCollection,
} from './utils/cpTpRegulerFirestore';
import {
  applyBackupMapToLocalStorage,
  pullAllDataFromCloud,
  pullSnapshotChunksFromCloud,
  pushAllDataToCloud,
  scheduleRealtimeModuleSync,
  subscribeToCloudChanges,
  syncAllLocalToCloud,
  LAST_PUSHED_VERSION_KEY,
  LAST_RESTORE_VERSION_KEY,
  LAST_SNAPSHOT_REV_KEY,
} from './utils/cloudSync';
import {
  fetchStudentsFromFirestore,
  saveStudentsToFirestoreBatch,
  sortStudentsAlphabetically,
} from './utils/studentFirestore';
import {
  findKepalaSekolahInTeachers,
  syncProfileKepsekWithTeachers,
} from './utils/teacherSync';
import {
  subscribeToAttendanceCollection,
  fetchAttendanceByDate,
  saveSingleAttendanceToFirestore,
  saveBatchAttendanceToFirestore,
  deleteAttendanceRecordsFromFirestore,
  applyPendingAttendanceOverlay,
  flushPendingAttendanceToFirestore,
  fetchKaldikFromFirestore,
  saveKaldikToFirestore,
} from './utils/attendanceFirestore';
import { flushPendingAssessmentsToFirestore } from './utils/assessmentFirestore';
import {
  fetchTkaQuestionsFromFirestore,
  subscribeToTkaSubmissionsCollection,
  getPendingTkaSubmissions,
  mergeTkaSubmissionLists,
  flushPendingTkaSubmissionsToFirestore,
  alignTkaSubmissionsWithStudents,
  syncTkaSubmissionsWithLiveStudents,
} from './utils/tkaFirestore';
import {
  fetchCbtExamsFromFirestore,
} from './utils/cbtFirestore';
import {
  stripAnswerKeysFromCbtExam,
  stripAnswerKeysFromQuestion,
} from './utils/examAnswerKeyFirestore';
import {
  subscribeToCbtResultsCollection,
  applyMergedCbtResultsToLocal,
  flushPendingCbtResultsToFirestore,
} from './utils/cbtResultFirestore';
import {
  fetchTeachersFromFirestore,
  subscribeToUsersCollection,
  replaceTeachersInFirestore,
  deleteTeacherPermanently,
  sortTeachersAlphabetically,
} from './utils/teacherFirestore';
import { getLocalTodayStr } from './utils/dateUtils';
import { ensureFirebaseSessionUser } from './utils/authSession';
import { isEndiSoepraptoUser } from './utils/sarahAttachments';

const retryDynamicImport = async <M,>(
  loader: () => Promise<M>,
  retries = 2,
  delayMs = 350
): Promise<M> => {
  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      return await loader();
    } catch (error) {
      lastError = error;
      if (attempt < retries) {
        await new Promise((resolve) => window.setTimeout(resolve, delayMs * (attempt + 1)));
      }
    }
  }
  throw lastError;
};

const lazyNamed = <
  M extends Record<string, any>,
  K extends keyof M
>(
  loader: () => Promise<M>,
  exportName: K
) =>
  React.lazy(() =>
    retryDynamicImport(loader).then((m) => ({
      default: m[exportName] as M[K] extends React.ComponentType<any> ? M[K] : React.ComponentType<any>,
    }))
  );

class ModuleLoadErrorBoundary extends React.Component<
  { resetKey: string; children: React.ReactNode },
  { hasError: boolean; errorMessage: string }
> {
  constructor(props: { resetKey: string; children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: unknown) {
    const msg = error instanceof Error ? error.message : String(error || 'Gagal memuat modul.');
    return { hasError: true, errorMessage: msg };
  }

  componentDidUpdate(prevProps: { resetKey: string }) {
    if (prevProps.resetKey !== this.props.resetKey && this.state.hasError) {
      this.setState({ hasError: false, errorMessage: '' });
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="bg-white rounded-3xl border border-rose-200 p-6 shadow-sm text-center space-y-3">
          <h3 className="text-base font-display font-black text-rose-800">
            Modul sedang diperbarui atau gagal dimuat
          </h3>
          <p className="text-xs text-slate-600 max-w-md mx-auto">
            {this.state.errorMessage || 'Koneksi ke modul sempat terputus. Silakan coba muat ulang modul atau muat ulang halaman.'}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => this.setState({ hasError: false, errorMessage: '' })}
              className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold cursor-pointer transition"
            >
              Coba Lagi
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer transition"
            >
              Muat Ulang Halaman
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

// Lazy-loaded Modals & Special Panels
const EndiSuperAccessPanel = lazyNamed(() => import('./components/EndiSuperAccessPanel'), 'EndiSuperAccessPanel');
const DynamicThemeStudio = lazyNamed(() => import('./components/DynamicThemeStudio'), 'DynamicThemeStudio');
const ImageZoomModal = lazyNamed(() => import('./components/modals/ImageZoomModal'), 'ImageZoomModal');
const CustomHolidayModal = lazyNamed(() => import('./components/modals/CustomHolidayModal'), 'CustomHolidayModal');
const MonthlyAttendanceModal = lazyNamed(() => import('./components/modals/MonthlyAttendanceModal'), 'MonthlyAttendanceModal');
const ChangePasswordModal = lazyNamed(() => import('./components/modals/ChangePasswordModal'), 'ChangePasswordModal');
const AdminProfilePhotoModal = lazyNamed(() => import('./components/modals/AdminProfilePhotoModal'), 'AdminProfilePhotoModal');
const OwnershipCertificateModal = lazyNamed(() => import('./components/modals/OwnershipCertificateModal'), 'OwnershipCertificateModal');
const ChangelogModal = lazyNamed(() => import('./components/ChangelogModal'), 'ChangelogModal');
const SalinDataSemesterModal = lazyNamed(() => import('./components/modals/SalinDataSemesterModal'), 'SalinDataSemesterModal');

// Lazy-loaded Tabs & Student Portal
const DashboardTab = lazyNamed(() => import('./components/tabs/DashboardTab'), 'DashboardTab');
const ProfilSekolahTab = lazyNamed(() => import('./components/tabs/ProfilSekolahTab'), 'ProfilSekolahTab');
const GuruTab = lazyNamed(() => import('./components/tabs/GuruTab'), 'GuruTab');
const RombelTab = lazyNamed(() => import('./components/tabs/RombelTab'), 'RombelTab');
const SiswaTab = lazyNamed(() => import('./components/tabs/SiswaTab'), 'SiswaTab');
const AbsensiTab = lazyNamed(() => import('./components/tabs/AbsensiTab'), 'AbsensiTab');
const KalenderTab = lazyNamed(() => import('./components/tabs/KalenderTab'), 'KalenderTab');
const LaporanAbsensiTab = lazyNamed(() => import('./components/tabs/LaporanAbsensiTab'), 'LaporanAbsensiTab');
const KurikulumTabs = lazyNamed(() => import('./components/tabs/KurikulumTabs'), 'KurikulumTabs');
const PenilaianTab = lazyNamed(() => import('./components/tabs/PenilaianTab'), 'PenilaianTab');
const PenilaianEkskulTab = lazyNamed(() => import('./components/tabs/PenilaianEkskulTab'), 'PenilaianEkskulTab');
const InputNilaiAkhirTab = lazyNamed(() => import('./components/tabs/InputNilaiAkhirTab'), 'InputNilaiAkhirTab');
const InputAktivitasKinerjaTab = lazyNamed(() => import('./components/tabs/InputAktivitasKinerjaTab'), 'InputAktivitasKinerjaTab');
const CatatanWaliTab = lazyNamed(() => import('./components/tabs/CatatanWaliTab'), 'CatatanWaliTab');
const LegerAnalisisTab = lazyNamed(() => import('./components/tabs/LegerAnalisisTab'), 'LegerAnalisisTab');
const CBTTab = lazyNamed(() => import('./components/tabs/CBTTab'), 'CBTTab');
const ERaporTab = lazyNamed(() => import('./components/tabs/ERaporTab'), 'ERaporTab');
const BukuIndukTab = lazyNamed(() => import('./components/tabs/BukuIndukTab'), 'BukuIndukTab');
const BackupTab = lazyNamed(() => import('./components/tabs/BackupTab'), 'BackupTab');
const TKATabs = lazyNamed(() => import('./components/tabs/TKATabs'), 'TKATabs');
const DashboardKebiasaanTab = lazyNamed(() => import('./components/tabs/DashboardKebiasaanTab'), 'DashboardKebiasaanTab');
const StudentIncidentsTab = lazyNamed(() => import('./components/tabs/StudentIncidentsTab'), 'StudentIncidentsTab');
const ManajemenASAJTab = lazyNamed(() => import('./components/tabs/ManajemenASAJTab'), 'ManajemenASAJTab');
const PortalAlumniTab = lazyNamed(() => import('./components/tabs/PortalAlumniTab'), 'PortalAlumniTab');
const PerpustakaanTab = lazyNamed(() => import('./components/tabs/PerpustakaanTab'), 'PerpustakaanTab');
const MediaAjarTab = lazyNamed(() => import('./components/tabs/MediaAjarTab'), 'MediaAjarTab');
const AdministrasiPembelajaranTab = lazyNamed(() => import('./components/tabs/AdministrasiPembelajaranTab'), 'AdministrasiPembelajaranTab');
const InputKetidakhadiranManualTab = lazyNamed(() => import('./components/tabs/InputKetidakhadiranManualTab'), 'InputKetidakhadiranManualTab');
const InventoryTab = lazyNamed(() => import('./components/tabs/InventoryTab'), 'InventoryTab');
const KkgLibraryTab = lazyNamed(() => import('./components/tabs/KkgLibraryTab'), 'KkgLibraryTab');
const SarahAssistantTab = lazyNamed(() => import('./components/tabs/SarahAssistantTab'), 'SarahAssistantTab');
const SarahStudentWidget = lazyNamed(() => import('./components/SarahStudentWidget'), 'SarahStudentWidget');
const StudentDashboard = lazyNamed(() => import('./components/StudentDashboard'), 'StudentDashboard');
const KartuPelajarTab = lazyNamed(() => import('./components/tabs/KartuPelajarTab'), 'KartuPelajarTab');

const TabLoadingFallback: React.FC = () => (
  <div className="bg-white/95 dark:bg-slate-900/85 rounded-3xl border border-slate-200/80 dark:border-slate-800 p-6 shadow-sm space-y-4 animate-pulse">
    <div className="flex items-center gap-3">
      <div className="w-7 h-7 rounded-full border-3 border-rose-200 border-t-rose-600 animate-spin shrink-0" />
      <div className="h-4 w-52 bg-slate-200 dark:bg-slate-700 rounded-lg" />
      <span className="ml-auto text-xs font-bold text-slate-500 dark:text-slate-400">Memuat modul aktif...</span>
    </div>
    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
      <div className="h-20 bg-slate-100 dark:bg-slate-800 rounded-2xl" />
      <div className="h-20 bg-slate-100 dark:bg-slate-800 rounded-2xl" />
      <div className="h-20 bg-slate-100 dark:bg-slate-800 rounded-2xl" />
    </div>
    <div className="h-36 bg-slate-100 dark:bg-slate-800 rounded-2xl" />
  </div>
);

const buildExamCollectionSignature = (items: Array<{ id?: string; updatedAt?: string; soalList?: any[] }>): string => {
  if (!items || items.length === 0) return '0';
  let latest = '';
  let totalSoal = 0;
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (it?.updatedAt && it.updatedAt > latest) latest = it.updatedAt;
    if (Array.isArray(it?.soalList)) totalSoal += it.soalList.length;
  }
  return `${items.length}:${totalSoal}:${items[0]?.id || ''}:${items[items.length - 1]?.id || ''}:${latest}`;
};

export default function App() {
  // Database States
  const [teachers, setTeachers] = useState<Teacher[]>(() => sortTeachersAlphabetically(getStoredTeachers()));
  const [profile, setProfile] = useState<SchoolProfile>(() =>
    syncProfileKepsekWithTeachers(getStoredProfile(), getStoredTeachers()).profile
  );
  const [students, setStudents] = useState<Student[]>(() => sortStudentsAlphabetically(getStoredStudents()));
  const [isDataLoaded, setIsDataLoaded] = useState(false);
  const studentsCollectionLoadedRef = React.useRef(false);
  const teachersCollectionLoadedRef = React.useRef(false);
  const attendanceCollectionLoadedRef = React.useRef(false);
  const kaldikDocLoadedRef = React.useRef(false);
  const tkaQuestionsCollectionLoadedRef = React.useRef(false);
  const tkaSubmissionsCollectionLoadedRef = React.useRef(false);
  const cbtExamsCollectionLoadedRef = React.useRef(false);
  const lastTkaQuestionsSigRef = React.useRef<string>('');
  const lastCbtExamsSigRef = React.useRef<string>('');
  const activeUserRef = React.useRef<ActiveUser | null>(null);
  const [restoreTick, setRestoreTick] = useState(0);
  const [activeExamStatus, setActiveExamStatus] = useState<ActiveExamHeaderStatus | null>(null);
  const [isExamActive, setIsExamActive] = useState<boolean>(false);

  const [isOwnershipModalOpen, setIsOwnershipModalOpen] = useState(false);
  const ownershipStatus = React.useMemo(() => verifySystemOwnershipIntegrity(), []);
  const logoClickTrackerRef = React.useRef<{ count: number; lastClickAt: number }>({
    count: 0,
    lastClickAt: 0,
  });
  const secretKeyTrackerRef = React.useRef<{ buffer: string; lastKeyAt: number }>({
    buffer: '',
    lastKeyAt: 0,
  });

  const handleSecretLogoClick = React.useCallback(() => {
    const now = Date.now();
    const tracker = logoClickTrackerRef.current;
    const nextCount = now - tracker.lastClickAt <= 2500 ? tracker.count + 1 : 1;
    if (nextCount >= 5) {
      logoClickTrackerRef.current = { count: 0, lastClickAt: 0 };
      setIsOwnershipModalOpen(true);
    } else {
      logoClickTrackerRef.current = { count: nextCount, lastClickAt: now };
    }
  }, []);

  useEffect(() => {
    const handleSecretKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      const key = e.key.toLowerCase();
      if (!/^[a-z]$/.test(key)) return;

      const now = Date.now();
      const tracker = secretKeyTrackerRef.current;
      const prevBuf = now - tracker.lastKeyAt <= 2500 ? tracker.buffer : '';
      const nextBuf = `${prevBuf}${key}`.slice(-20);

      if (nextBuf.endsWith('assyuwaifahdilanesa') || nextBuf.endsWith('dilanesa')) {
        secretKeyTrackerRef.current = { buffer: '', lastKeyAt: 0 };
        setIsOwnershipModalOpen(true);
      } else {
        secretKeyTrackerRef.current = { buffer: nextBuf, lastKeyAt: now };
      }
    };

    window.addEventListener('keydown', handleSecretKeyDown);
    return () => window.removeEventListener('keydown', handleSecretKeyDown);
  }, []);

  const initialFilters = getActiveFilters();
  const activeClassRef = React.useRef<string>(initialFilters.kelas);
  const activeYearRef = React.useRef<string>(initialFilters.year);
  const activeSemesterRef = React.useRef<string>(initialFilters.semester);
  const [subjects, setSubjects] = useState<Subject[]>(() =>
    getStoredSubjectsForClass(initialFilters.kelas, initialFilters.year, initialFilters.semester)
  );
  const [kaldikDays, setKaldikDays] = useState<KaldikDay[]>(getStoredKaldik());
  const [attendanceRecords, setAttendanceRecords] = useState<Record<string, AttendanceRecordItem>>(
    getStoredAttendance()
  );

  // Real-time local date state (otomatis berubah saat pergantian hari tengah malam)
  const [liveTodayStr, setLiveTodayStr] = useState<string>(() => getLocalTodayStr());
  const [selectedAttendanceDate, setSelectedAttendanceDate] = useState<string>(() => getLocalTodayStr());
  const [selectedCalendarDate, setSelectedCalendarDate] = useState<string>(() => getLocalTodayStr());

  useEffect(() => {
    const checkDateRollover = () => {
      const currentToday = getLocalTodayStr();
      setLiveTodayStr((prevToday) => {
        if (prevToday !== currentToday) {
          setSelectedAttendanceDate((prevSel) => (prevSel === prevToday ? currentToday : prevSel));
          setSelectedCalendarDate((prevCal) => (prevCal === prevToday ? currentToday : prevCal));
          return currentToday;
        }
        return prevToday;
      });
    };
    const timer = setInterval(checkDateRollover, 15000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    let active = true;
    // Muat tema sekolah 1 kali per sesi (getDoc + persistentLocalCache) agar tidak memantau dokumen root sekolah terus-menerus
    void fetchSchoolDynamicTheme(profile.npsn).then((cloudTheme) => {
      if (!active || !cloudTheme) return;
      const normalized = cloudTheme && cloudTheme.enabled ? cloudTheme : null;
      saveDynamicThemeLocal(normalized, profile.npsn);
      const allowDarkLight = canUseDarkLightMode(activeUserRef.current);
      applyDynamicThemeToDocument(
        normalized,
        allowDarkLight ? undefined : 'light',
        { persistMode: allowDarkLight }
      );
      setProfile((prev) => {
        const prevStr = JSON.stringify(prev.dynamicTheme || null);
        const nextStr = JSON.stringify(normalized);
        if (prevStr === nextStr) return prev;
        const next = { ...prev };
        if (normalized) {
          next.dynamicTheme = normalized;
          if (normalized.syncLoginWallpaper && normalized.wallpaperUrl) {
            next.loginBackgroundUrl = normalized.wallpaperUrl;
          }
        } else {
          delete next.dynamicTheme;
        }
        saveStoredProfile(next);
        return next;
      });
    });
    return () => {
      active = false;
    };
  }, [profile.npsn]);

  // Sinkronkan wallpaper & tema secara otomatis ketika versi SERBU naik ke generasi baru
  useEffect(() => {
    let active = true;
    const currentCfg = profile.dynamicTheme?.enabled
      ? profile.dynamicTheme
      : getDynamicThemeLocal(profile.npsn);
    void syncThemeWithAppReleaseVersion(profile.npsn, currentCfg, {
      allowCloudWrite: false,
      currentUserName: activeUserRef.current?.name,
      allowDarkMode: canUseDarkLightMode(activeUserRef.current),
    }).then((syncedConfig) => {
      if (!active || !syncedConfig) return;
      setProfile((prev) => {
        const next: SchoolProfile = {
          ...prev,
          dynamicTheme: syncedConfig,
          ...(syncedConfig.syncLoginWallpaper && syncedConfig.wallpaperUrl
            ? { loginBackgroundUrl: syncedConfig.wallpaperUrl }
            : {}),
        };
        saveStoredProfile(next);
        return next;
      });
    });
    return () => {
      active = false;
    };
  }, [profile.npsn]);

  const handleToggleDynamicThemeMode = React.useCallback(() => {
    if (!canUseDarkLightMode(activeUserRef.current)) return;
    const current = profile.dynamicTheme?.enabled
      ? profile.dynamicTheme
      : getDynamicThemeLocal(profile.npsn);
    const { updatedConfig } = toggleThemeMode(current, profile.npsn);
    const nextProfile = { ...profile, dynamicTheme: updatedConfig };
    setProfile(nextProfile);
    saveStoredProfile(nextProfile);
    void saveDynamicThemeToSchoolFirestore(updatedConfig, profile.npsn).catch(() => {});
  }, [profile]);

  // Test Firebase connection & Multi-device Cloud Sync
  useEffect(() => {
    testConnection();

    let isMounted = true;
    const idbHydrationPromise = hydrateLargeCollectionsFromIDB({
      onStudents: (idbStudents) => {
        if (!isMounted || studentsCollectionLoadedRef.current) return;
        setStudents(sortStudentsAlphabetically(idbStudents));
      },
      onTeachers: (idbTeachers) => {
        if (!isMounted || teachersCollectionLoadedRef.current) return;
        const sortedIdbTeachers = sortTeachersAlphabetically(idbTeachers);
        setTeachers(sortedIdbTeachers);
        setProfile((prev) => {
          const synced = syncProfileKepsekWithTeachers(prev, sortedIdbTeachers);
          if (synced.changed) {
            runWithoutStorageSync(() => saveStoredProfile(synced.profile));
          }
          return synced.profile;
        });
      },
      onAttendance: (idbAttendance) => {
        if (!isMounted || attendanceCollectionLoadedRef.current) return;
        setAttendanceRecords(idbAttendance);
      },
    });

    // Sinkronkan perubahan modul non-koleksi (Ekskul, Catatan, Durasi, Aktivasi) secara realtime ke cloud.
    // Koleksi & data berfrekuensi tinggi serta kunci internal/metadata dilewati agar hemat kuota tulis Firestore.
    const ISOLATED_STORAGE_KEYS = new Set<string>([
      STORAGE_KEYS.PROFILE,
      IMMUTABLE_LOCAL_KEYS.USERS,
      STORAGE_KEYS.ASSESSMENTS,
      STORAGE_KEYS.EXAM_RESET_META,
      STORAGE_KEYS.KALDIK,
      STORAGE_KEYS.NOTES,
      STORAGE_KEYS.AS_COUNT,
      STORAGE_KEYS.TKA_CP_TP,
      IMMUTABLE_LOCAL_KEYS.FINAL_GRADES,
      IMMUTABLE_LOCAL_KEYS.FINAL_GRADE_LOCK,
      IMMUTABLE_LOCAL_KEYS.INKLUSI_CP_TP,
      IMMUTABLE_LOCAL_KEYS.KKTP_SETTINGS,
      IMMUTABLE_LOCAL_KEYS.KKTP_INKLUSI_SETTINGS,
      IMMUTABLE_LOCAL_KEYS.BUKU_INDUK,
      STORAGE_KEYS.TKA_QUESTIONS,
      STORAGE_KEYS.CBT_EXAMS,
      STORAGE_KEYS.TKA_SUBMISSIONS,
      STORAGE_KEYS.CBT_RESULTS,
      STORAGE_KEYS.TKA_RESULTS,
      STORAGE_KEYS.EXAM_DELETION_LOG,
      STORAGE_KEYS.STUDENTS,
      STORAGE_KEYS.TEACHERS,
      STORAGE_KEYS.ATTENDANCE,
      STORAGE_KEYS.SUBJECTS_BY_CLASS,
      STORAGE_KEYS.ACTIVE_USER,
      LAST_SNAPSHOT_REV_KEY,
      LAST_PUSHED_VERSION_KEY,
      LAST_RESTORE_VERSION_KEY,
      'sekolahku_last_snapshot_hash_v1',
      'sekolahku_last_activity',
      'sekolahku_last_tab',
      'sekolahku_last_cloud_sync',
      'sekolahku_kaldik_holidays',
      'sekolahku_report_notes',
      'sekolahku_assessment_counts',
      'sekolahku_tka_cp_tp',
      'sekolahku_ekskul_list',
      'sekolahku_penilaian_ekskul',
      'sekolahku-cbt-results-updated',
      'sekolahku-exam-results-updated',
      'sekolahku_tka_questions',
      'sekolahku_cbt_exams',
      'sekolahku_tka_submissions',
      'sekolahku_cbt_results',
      'sekolahku_tka_results',
      'sekolahku_student_exam_drafts_v1',
      'sekolahku_tka_exam_drafts_v1',
      'sekolahku_face_profiles_v1',
      'sekolahku_attendance_notif_logs_v1',
      'sekolahku_attendance_notif_config_v1',
      'sekolahku_exam_deletion_log',
      'sekolahku_students',
      'sekolahku_teachers',
      'sekolahku_attendance_records',
      'sekolahku_students_seeded',
      'sekolahku_teachers_seeded',
      'sekolahku_attendance_seeded',
      'sekolahku_tka_questions_seeded',
      'sekolahku_tka_submissions_seeded',
      'sekolahku_cbt_exams_seeded',
      'sekolahku_separated_exams_synced_v1',
      'serbu21_firestore_quota_paused_until',
      'serbu21_pending_sync_queue',
      'serbu21_synced_session_sig_v1',
      'serbu21_app_version',
      'serbu21_auto_recalc_sig_v1',
      'serbu21_attendance_face_settings_v1',
      'serbu21_attendance_schedule_v1',
      'serbu21_exam_eval_settings_v1',
    ]);

    registerStorageMutationHook((storageKey) => {
      const normalized = normalizeImmutableStorageKey(storageKey);
      if (
        !storageKey ||
        ISOLATED_STORAGE_KEYS.has(storageKey) ||
        ISOLATED_STORAGE_KEYS.has(normalized) ||
        storageKey.endsWith('_seeded') ||
        storageKey.endsWith('_in_idb') ||
        storageKey.startsWith('serbu21_data_assessments_data_') ||
        storageKey.startsWith('serbu21_data_report_notes_') ||
        storageKey.startsWith('sekolahku_report_notes_') ||
        storageKey.startsWith('serbu21_data_kokurikuler_') ||
        storageKey.startsWith('sekolahku_kokurikuler_v7_') ||
        storageKey.startsWith('serbu21_data_manual_attendance') ||
        storageKey.startsWith('sekolahku_manual_attendance_') ||
        storageKey.startsWith('sekolahku_penilaian_ekskul_') ||
        storageKey.startsWith('sekolahku_student_exam_drafts') ||
        storageKey.startsWith('sekolahku_tka_exam_drafts') ||
        storageKey.startsWith('serbu21_data_media_ajar_') ||
        storageKey.startsWith('serbu21_data_perpustakaan_') ||
        storageKey.startsWith('serbu21_student_incidents_') ||
        storageKey.startsWith(STORAGE_KEYS.SUBJECTS_BY_CLASS) ||
        storageKey.startsWith(STORAGE_KEYS.TKA_CP_TP) ||
        storageKey.startsWith(STORAGE_KEYS.CBT_DURATIONS) ||
        storageKey.startsWith(STORAGE_KEYS.CBT_ACTIVE_PACKAGES) ||
        storageKey.startsWith(STORAGE_KEYS.TKA_DURATIONS) ||
        storageKey.startsWith(STORAGE_KEYS.TKA_ACTIVE_PACKAGES) ||
        storageKey.startsWith('sekolahku_ekskul_list') ||
        storageKey.startsWith('serbu21_data_kktp_inklusi_settings') ||
        storageKey.startsWith('sekolahku_kktp_inklusi_settings') ||
        storageKey.startsWith('serbu21_pending_') ||
        storageKey.startsWith('sekolahku_pending_') ||
        storageKey.includes('_pending_')
      ) {
        return;
      }
      if (isFirestoreQuotaPaused() || isReadOnlyRole(activeUserRef.current?.role)) {
        return;
      }
      scheduleRealtimeModuleSync(activeUserRef.current?.name || 'admin');
    });

    let applyQueue: Promise<void> = Promise.resolve();

    const applyCloudPayload = async (cloudData: any) => {
      if (!cloudData) return;

      const incomingVersion = cloudData.version ? String(cloudData.version) : '';
      const lastPushedVer = localStorage.getItem(LAST_PUSHED_VERSION_KEY) || '';
      const isLocalEcho = Boolean(incomingVersion && lastPushedVer && incomingVersion === lastPushedVer);
      const activeStudentId =
        activeUserRef.current?.role === 'siswa' ? activeUserRef.current?.studentData?.id : undefined;

      let didMutateFromRemote = false;

      // 1. Terapkan snapshot chunked bila ada revisi snapshot baru dari perangkat lain / restore backup
      const incomingSnapRev = cloudData.snapshotRevision ? String(cloudData.snapshotRevision) : '';
      const lastSnapRev = localStorage.getItem(LAST_SNAPSHOT_REV_KEY) || '';
      const chunkCount = Number(cloudData.snapshotChunkCount || 0);

      if (chunkCount > 0 && incomingSnapRev && !isLocalEcho && incomingSnapRev !== lastSnapRev) {
        try {
          const snapshotMap = await pullSnapshotChunksFromCloud(chunkCount, incomingSnapRev);
          if (snapshotMap && Object.keys(snapshotMap).length > 0) {
            const incomingRestoreVer = cloudData.restoreVersion ? String(cloudData.restoreVersion) : '';
            const lastRestoreVer = localStorage.getItem(LAST_RESTORE_VERSION_KEY) || '';
            const isFullRestoreEvent = Boolean(incomingRestoreVer && incomingRestoreVer !== lastRestoreVer);

            runWithoutStorageSync(() => {
              applyBackupMapToLocalStorage(snapshotMap, {
                replaceAllNonSession: isFullRestoreEvent,
                currentStudentId: activeStudentId,
              });
              safeSetLocalStorage(LAST_SNAPSHOT_REV_KEY, incomingSnapRev);
              if (incomingRestoreVer) {
                safeSetLocalStorage(LAST_RESTORE_VERSION_KEY, incomingRestoreVer);
              }
            });
            didMutateFromRemote = true;
          } else {
            // Chunk di Firestore tidak valid / tercampur: tandai agar tidak diulang terus-menerus
            runWithoutStorageSync(() => {
              safeSetLocalStorage(LAST_SNAPSHOT_REV_KEY, incomingSnapRev);
            });
          }
        } catch (err) {
          console.warn('Gagal mengambil snapshot chunked dari Firestore:', err);
        }
      } else if (cloudData.localStorageSnapshot && typeof cloudData.localStorageSnapshot === 'object') {
        const incomingRestoreVer = cloudData.restoreVersion ? String(cloudData.restoreVersion) : '';
        const lastRestoreVer = localStorage.getItem(LAST_RESTORE_VERSION_KEY) || '';
        if (incomingRestoreVer && !isLocalEcho && incomingRestoreVer !== lastRestoreVer) {
          runWithoutStorageSync(() => {
            applyBackupMapToLocalStorage(cloudData.localStorageSnapshot, {
              currentStudentId: activeStudentId,
            });
            safeSetLocalStorage(LAST_RESTORE_VERSION_KEY, incomingRestoreVer);
          });
          didMutateFromRemote = true;
        }
      }

      // 2. Terapkan field dokumen utama dalam mode suppressed agar tidak memantul balik ke Firestore
      runWithoutStorageSync(() => {
        const hasCloudTeachers = Array.isArray(cloudData.teachers) && cloudData.teachers.length > 0;
        const authoritativeTeachers =
          hasCloudTeachers && !teachersCollectionLoadedRef.current
            ? sortTeachersAlphabetically(cloudData.teachers)
            : getStoredTeachers();
        if (hasCloudTeachers && !teachersCollectionLoadedRef.current) {
          setTeachers(authoritativeTeachers);
          saveStoredTeachers(authoritativeTeachers);
        }
        if (cloudData.profile) {
          const syncedProfile = syncProfileKepsekWithTeachers(
            cloudData.profile,
            authoritativeTeachers
          ).profile;
          setProfile(syncedProfile);
          saveStoredProfile(syncedProfile);
          if (activeUserRef.current?.role === 'admin') {
            const nextAdminFoto =
              syncedProfile.adminFotoUrl || syncedProfile.logoSekolahUrl;
            if (nextAdminFoto && activeUserRef.current.fotoUrl !== nextAdminFoto) {
              const updatedAdmin = { ...activeUserRef.current, fotoUrl: nextAdminFoto };
              setActiveUser(updatedAdmin);
              safeSetLocalStorage('sekolahku_active_user', JSON.stringify(updatedAdmin));
            }
          }
        } else if (hasCloudTeachers && !teachersCollectionLoadedRef.current) {
          setProfile((prev) => {
            const synced = syncProfileKepsekWithTeachers(prev, authoritativeTeachers);
            if (synced.changed) saveStoredProfile(synced.profile);
            return synced.profile;
          });
        }
        if (Array.isArray(cloudData.students) && cloudData.students.length > 0 && !studentsCollectionLoadedRef.current) {
          const sortedCloudStudents = sortStudentsAlphabetically(cloudData.students);
          setStudents(sortedCloudStudents);
          saveStoredStudents(sortedCloudStudents);
        }
        if (cloudData.subjectsByClass && !isEmptyCorePayload(cloudData.subjectsByClass)) {
          const syncedByClass = syncSubjectsByClassPerGrade(
            cloudData.subjectsByClass,
            '2026/2027',
            'Semester 1'
          );
          saveStoredSubjectsByClassForTerm(syncedByClass, '2026/2027', 'Semester 1');
          const currentClassSubjects = getStoredSubjectsForClass(
            activeClassRef.current,
            activeYearRef.current,
            activeSemesterRef.current
          );
          setSubjects(currentClassSubjects);
        } else if (Array.isArray(cloudData.subjects) && cloudData.subjects.length > 0) {
          setSubjects(cloudData.subjects);
          saveStoredSubjects(cloudData.subjects);
        } else if (didMutateFromRemote) {
          setSubjects(
            getStoredSubjectsForClass(
              activeClassRef.current,
              activeYearRef.current,
              activeSemesterRef.current
            )
          );
        }
        if (Array.isArray(cloudData.kaldikDays) && cloudData.kaldikDays.length > 0 && !kaldikDocLoadedRef.current) {
          setKaldikDays(cloudData.kaldikDays);
          saveStoredKaldik(cloudData.kaldikDays);
        }
        if (cloudData.attendance && !isEmptyCorePayload(cloudData.attendance) && !attendanceCollectionLoadedRef.current) {
          const mergedCloudAtt = applyPendingAttendanceOverlay(cloudData.attendance);
          setAttendanceRecords(mergedCloudAtt);
          saveStoredAttendance(mergedCloudAtt);
        }
        if (cloudData.ekskulList) {
          saveStoredEkskulListForTerm(cloudData.ekskulList, '2026/2027', 'Semester 1');
        }
        if (cloudData.penilaianEkskul) {
          safeSetLocalStorage('sekolahku_penilaian_ekskul', JSON.stringify(cloudData.penilaianEkskul));
        }
        if (cloudData.reportNotes && !isEmptyCorePayload(cloudData.reportNotes)) {
          saveStoredReportNotes(cloudData.reportNotes);
        }
        if (typeof cloudData.cbtAcakSoal === 'boolean') {
          safeSetLocalStorage('sekolahku_cbt_acak_soal', String(cloudData.cbtAcakSoal));
        }
        if (typeof cloudData.cbtAcakJawaban === 'boolean') {
          safeSetLocalStorage('sekolahku_cbt_acak_jawaban', String(cloudData.cbtAcakJawaban));
        }
        if (typeof cloudData.tkaAcakSoal === 'boolean') {
          safeSetLocalStorage('sekolahku_tka_acak_soal', String(cloudData.tkaAcakSoal));
        }
        if (typeof cloudData.tkaAcakJawaban === 'boolean') {
          safeSetLocalStorage('sekolahku_tka_acak_jawaban', String(cloudData.tkaAcakJawaban));
        }
        if (cloudData.tkaDurations && typeof cloudData.tkaDurations === 'object') {
          saveStoredTKADurations(cloudData.tkaDurations, '2026/2027', 'Semester 1');
        }
        if (cloudData.cbtDurations && typeof cloudData.cbtDurations === 'object') {
          saveStoredCBTDurations(cloudData.cbtDurations, '2026/2027', 'Semester 1');
        }
        if (cloudData.cbtActivePackages && typeof cloudData.cbtActivePackages === 'object') {
          saveStoredCBTActivePackages(cloudData.cbtActivePackages, '2026/2027', 'Semester 1');
        }
        if (cloudData.tkaActivePackages && typeof cloudData.tkaActivePackages === 'object') {
          saveStoredTKAActivePackages(cloudData.tkaActivePackages, '2026/2027', 'Semester 1');
        }
        if (cloudData.examResultsResetMeta && typeof cloudData.examResultsResetMeta === 'object') {
          const mergedMeta = mergeExamResultsResetMeta(
            getStoredExamResultsResetMeta(),
            cloudData.examResultsResetMeta
          );
          saveStoredExamResultsResetMeta(mergedMeta);
          try {
            const localCbt = getStoredCBTResults();
            if (localCbt.length > 0) {
              saveStoredCBTResults(
                filterExamResultsByResetMeta(localCbt, undefined, mergedMeta)
              );
            }
            const localTka = getStoredTKAResults();
            if (localTka.length > 0) {
              saveStoredTKAResults(
                filterExamResultsByResetMeta(localTka, 'tka', mergedMeta)
              );
            }
            const tkaClearedAt = Number(mergedMeta.tkaClearedAt || 0);
            const deletedTkaIds = mergedMeta.deletedTkaIds || {};
            if (tkaClearedAt > 0 || Object.keys(deletedTkaIds).length > 0) {
              const localSubs = getStoredTKASubmissions();
              if (localSubs.length > 0) {
                const keptSubs = localSubs.filter((item) => {
                  const ts = item.updatedAt ? Date.parse(item.updatedAt) : 0;
                  const safeTs = Number.isFinite(ts) ? ts : 0;
                  if (tkaClearedAt > 0 && safeTs <= tkaClearedAt) return false;
                  const delTs = item.id ? Number(deletedTkaIds[item.id] || 0) : 0;
                  if (delTs > 0 && safeTs <= delTs) return false;
                  return true;
                });
                if (keptSubs.length !== localSubs.length) {
                  saveStoredTKASubmissions(keptSubs);
                }
              }
            }
          } catch {}
        }
      });

      if (!isLocalEcho) {
        window.dispatchEvent(new Event('sekolahku-cloud-sync-updated'));
        window.dispatchEvent(new Event('sekolahku-exam-results-updated'));
        window.dispatchEvent(new Event('sekolahku-cbt-exams-updated'));
        window.dispatchEvent(new Event('sekolahku-cbt-durations-updated'));
        window.dispatchEvent(new Event('sekolahku-tka-durations-updated'));
        window.dispatchEvent(new Event('sekolahku-tka-active-updated'));
        window.dispatchEvent(new Event('sekolahku-tka-questions-updated'));
      }
    };

    const enqueueCloudPayload = (cloudData: any) => {
      applyQueue = applyQueue.then(() => applyCloudPayload(cloudData)).catch((err) => {
        console.warn('Cloud sync queue error:', err);
      });
    };

    let cleanupCloudListeners: (() => void) | null = null;

    const handlePendingQueueChange = () => {
      if (!isDeletingRef.current) {
        setPendingLocalChanges(getPendingSyncCount() > 0);
      }
    };
    window.addEventListener('serbu21-pending-sync-changed', handlePendingQueueChange);

    const unsubRecovery = registerRecoveryFlushHook(async () => {
      const current = activeUserRef.current;
      if (!current || isReadOnlyRole(current.role) || isFirestoreQuotaPaused()) return;
      await flushPendingAttendanceToFirestore().catch(() => {});
      await flushPendingAssessmentsToFirestore().catch(() => {});
      await flushPendingTkaSubmissionsToFirestore().catch(() => {});
      await flushPendingCbtResultsToFirestore().catch(() => {});
      setPendingLocalChanges(getPendingSyncCount() > 0);
    });

    const bootCloudSyncAndListeners = async () => {
      await idbHydrationPromise;
      if (!isMounted) return;

      // 1. Dorong antrean lokal (serbu21_pending_sync_queue) ke Firestore terlebih dahulu
      // sebelum memasang listener onSnapshot agar data lokal tidak tertimpa snapshot lama server.
      const queuedCount = getPendingSyncCount();
      if (queuedCount > 0) {
        setPendingLocalChanges(true);
        if (!isCurrentSessionReadOnly() && !isFirestoreQuotaPaused() && navigator.onLine !== false) {
          await autoSyncPendingData().catch(() => {});
        }
        if (!isMounted) return;
        setPendingLocalChanges(getPendingSyncCount() > 0);
      }

      if (
        !isCurrentSessionReadOnly() &&
        !isFirestoreQuotaPaused() &&
        navigator.onLine !== false &&
        activeUserRef.current &&
        !isReadOnlyRole(activeUserRef.current.role)
      ) {
        await Promise.allSettled([
          flushPendingAttendanceToFirestore(),
          flushPendingAssessmentsToFirestore(),
          flushPendingTkaSubmissionsToFirestore(),
          flushPendingCbtResultsToFirestore(),
        ]);
      }
      if (!isMounted) return;

      // 2. Pull initial cloud state if available (read-only hydration; tidak auto-write ke cloud saat mount)
      void pullAllDataFromCloud().then(async (cloudData) => {
        await idbHydrationPromise;
        if (!isMounted) return;
        if (
          cloudData &&
          (cloudData.profile ||
            cloudData.teachers ||
            cloudData.snapshotChunkCount ||
            cloudData.snapshotRevision ||
            cloudData.students)
        ) {
          enqueueCloudPayload(cloudData);
        }
      });

      // Listener real-time lintas perangkat (primary_data) hanya untuk akun staf agar hemat kuota saat ratusan siswa login
      const bootRole = String(activeUserRef.current?.role || '').toLowerCase();
      const isBootLearner = bootRole === 'siswa' || bootRole === 'wali_murid';
      const unsubscribe = isBootLearner
        ? () => {}
        : subscribeToCloudChanges((cloudData) => {
            if (cloudData) {
              enqueueCloudPayload(cloudData);
            }
          });

      // Akun siswa/wali murid yang sudah membawa data diri sendiri tidak perlu mengunduh seluruh koleksi siswa
      const learnerHasOwnData = isBootLearner && Boolean(activeUserRef.current?.studentData?.id);
      if (learnerHasOwnData) {
        const localStudents = getStoredStudents();
        if (localStudents.length > 0) {
          studentsCollectionLoadedRef.current = true;
          setStudents(sortStudentsAlphabetically(localStudents));
        }
      } else {
        // Muat data siswa 1 kali per sesi (getDocs + TTL cache 6 jam + persistentLocalCache)
        void fetchStudentsFromFirestore()
          .then(async (firestoreStudents) => {
            await idbHydrationPromise;
            if (!isMounted) return;

            if (firestoreStudents.length > 0) {
              studentsCollectionLoadedRef.current = true;
              markLargeCollectionHydratedFromCloud(STORAGE_KEYS.STUDENTS);
              runWithoutStorageSync(() => {
                safeSetLocalStorage('sekolahku_students_seeded', 'true');
                saveStoredStudents(firestoreStudents);
              });
              setStudents(firestoreStudents);
            } else {
              const localStudents = getStoredStudents();
              if (localStudents.length > 0) {
                studentsCollectionLoadedRef.current = true;
                runWithoutStorageSync(() => {
                  safeSetLocalStorage('sekolahku_students_seeded', 'true');
                });
                setStudents(sortStudentsAlphabetically(localStudents));
              }
            }
          })
          .catch((err) => {
            console.warn('Fetch students one-time warning:', err);
          });
      }

      // Muat data guru 1 kali per sesi dari bundled/teachers (1 read + persistentLocalCache) dengan fallback berlapis
      void fetchTeachersFromFirestore()
        .then(async (firestoreTeachers) => {
          await idbHydrationPromise;
          if (!isMounted || isDeletingRef.current) return;
          if (firestoreTeachers.length === 0) {
            const localTeachers = sortTeachersAlphabetically(getStoredTeachers());
            if (localTeachers.length > 0) {
              teachersCollectionLoadedRef.current = true;
              setTeachers(localTeachers);
            }
            return;
          }

          teachersCollectionLoadedRef.current = true;
          markLargeCollectionHydratedFromCloud(STORAGE_KEYS.TEACHERS);
          runWithoutStorageSync(() => {
            safeSetLocalStorage('sekolahku_teachers_seeded', 'true');
            saveStoredTeachers(firestoreTeachers);
          });
          setTeachers(firestoreTeachers);
          setProfile((prevProf) => {
            const synced = syncProfileKepsekWithTeachers(prevProf, firestoreTeachers);
            if (synced.changed) {
              runWithoutStorageSync(() => saveStoredProfile(synced.profile));
            }
            return synced.profile;
          });
        })
        .catch((err) => {
          console.warn('Fetch teachers one-time warning:', err);
        });

      // Realtime listener langsung untuk bundled/users (hanya 1 dokumen ringkas, dipakai untuk sinkronisasi login/peran staf)
      const unsubUsers = isBootLearner ? () => {} : subscribeToUsersCollection();

      // Muat Kaldik 1 kali per sesi (getDoc + persistentLocalCache) karena jarang berubah
      void fetchKaldikFromFirestore()
        .then((firestoreKaldik) => {
          if (!isMounted || !firestoreKaldik || firestoreKaldik.length === 0) return;
          kaldikDocLoadedRef.current = true;
          runWithoutStorageSync(() => {
            setKaldikDays(firestoreKaldik);
            saveStoredKaldik(firestoreKaldik);
          });
        })
        .catch((err) => {
          console.warn('Fetch kaldik one-time warning:', err);
        });

      // Realtime listener dokumen bundled akademik_meta (catatan wali, ekskul, jumlah asesmen, tkaCpTp, durasi/aktif per term)
      const unsubAkademikMeta = subscribeToAkademikMetaBundle(getStoredProfile().npsn);

      cleanupCloudListeners = () => {
        unsubscribe();
        unsubUsers();
        unsubAkademikMeta();
      };

      isDataLoadedRef.current = true;
      setIsDataLoaded(true);
    };

    void bootCloudSyncAndListeners();

    const handleOnlineSync = () => {
      const current = activeUserRef.current;
      if (!current || isReadOnlyRole(current.role) || isFirestoreQuotaPaused()) return;
      void forceSyncPendingQueueNow();
    };
    window.addEventListener('online', handleOnlineSync);

    return () => {
      isMounted = false;
      window.removeEventListener('online', handleOnlineSync);
      window.removeEventListener('serbu21-pending-sync-changed', handlePendingQueueChange);
      unsubRecovery();
      if (cleanupCloudListeners) cleanupCloudListeners();
    };
  }, []);

  const GUEST_ALLOWED_TABS: TabId[] = [
    'dashboard',
    'laporan-absensi',
    'cp',
    'tp',
    'kktp',
    'administrasi-pembelajaran',
    'media-ajar',
    'laporan-kebiasaan',
  ];

  const WALI_ALLOWED_TABS: TabId[] = [
    'rapor',
    'hasil-tka',
    'analisis-tka',
    'manajemen-asaj',
    'laporan-kebiasaan',
    'laporan_catatan_siswa',
  ];

  // Authentication & Session Persistence with 30-minute auto-logout
  const getInitialSession = (): { user: ActiveUser | null; tab: TabId } => {
    try {
      const storedUser = localStorage.getItem('sekolahku_active_user');
      const lastActivity = localStorage.getItem('sekolahku_last_activity');
      const storedTab = (localStorage.getItem('sekolahku_last_tab') as TabId) || 'dashboard';

      if (storedUser && lastActivity) {
        const timeDiff = Date.now() - Number(lastActivity);
        const THIRTY_MINUTES = 30 * 60 * 1000;
        if (timeDiff < THIRTY_MINUTES) {
          const user = JSON.parse(storedUser) as ActiveUser;
          let resolvedTab: TabId = storedTab;
          if (user?.role === 'guest') {
            resolvedTab = GUEST_ALLOWED_TABS.includes(storedTab) ? storedTab : 'dashboard';
          } else if (user?.role === 'wali_murid') {
            resolvedTab = WALI_ALLOWED_TABS.includes(storedTab) ? storedTab : 'rapor';
          } else if (storedTab === 'laporan_catatan_siswa' && !canAccessStudentIncidents(user)) {
            resolvedTab = 'dashboard';
          } else if (storedTab === 'asisten-sarah' && !canAccessSarahAssistant(user)) {
            resolvedTab = 'dashboard';
          } else if (storedTab === 'input-aktivitas-kinerja' && !canAccessWorkPerformance(user)) {
            resolvedTab = 'dashboard';
          } else if (storedTab === 'setting-tka' && !canAccessSettingTka(user, teachers)) {
            resolvedTab = 'dashboard';
          } else if (
            (storedTab === 'penilaian-perilaku' ||
              storedTab === 'validasi-kinerja-kepsek' ||
              storedTab === 'validasi-realisasi-renkin' ||
              storedTab === 'rekap-capaian-tahunan') &&
            !canAccessBehaviorAssessment(user)
          ) {
            resolvedTab = 'dashboard';
          }
          return { user, tab: resolvedTab };
        }
      }
    } catch (e) {
      console.error(e);
    }
    return { user: null, tab: 'dashboard' };
  };

  const initialSession = getInitialSession();
  const [activeUser, setActiveUser] = useState<ActiveUser | null>(initialSession.user);
  activeUserRef.current = activeUser;

  const lastSyncedSessionKeyRef = useRef<string>('');
  useEffect(() => {
    activeUserRef.current = activeUser;
    if (!activeUser) {
      lastSyncedSessionKeyRef.current = '';
      return;
    }
    const sessionKey = `${activeUser.role}:${activeUser.username || activeUser.name || ''}`;
    if (lastSyncedSessionKeyRef.current === sessionKey) {
      return;
    }
    lastSyncedSessionKeyRef.current = sessionKey;
    void ensureFirebaseSessionUser(activeUser);
    if (!isFirestoreQuotaPaused() && !isReadOnlyRole(activeUser.role)) {
      if (getPendingSyncCount() > 0) {
        autoSyncPendingData().catch(() => {});
      }
      flushPendingAttendanceToFirestore().catch(() => {});
      flushPendingAssessmentsToFirestore().catch(() => {});
      flushPendingTkaSubmissionsToFirestore().catch(() => {});
      flushPendingCbtResultsToFirestore().catch(() => {});
    }
  }, [activeUser?.role, activeUser?.username]);

  // Sinkronisasi & Penerapan Tema Dinamis Global (localStorage + Firestore schools/{npsn})
  // Catatan: Mode Gelap / Terang hanya diaktifkan untuk Admin dan user Endi Soeprapto.
  useEffect(() => {
    const localOrProfileTheme = profile.dynamicTheme?.enabled
      ? profile.dynamicTheme
      : getDynamicThemeLocal(profile.npsn);
    const allowDarkLight = canUseDarkLightMode(activeUser);
    applyDynamicThemeToDocument(
      localOrProfileTheme || null,
      allowDarkLight ? undefined : 'light',
      { persistMode: allowDarkLight }
    );
  }, [profile.dynamicTheme, profile.npsn, activeUser]);

  // Proses hitung ulang otomatis hanya saat soal/ujian lokal diedit oleh guru/admin (tidak menembak write saat onSnapshot/hydration)
  useEffect(() => {
    if (
      !activeUser ||
      activeUser.role === 'siswa' ||
      activeUser.role === 'guest' ||
      activeUser.role === 'wali_murid'
    ) {
      return;
    }
    let timerId: number | null = null;
    const scheduleAutoRecalc = (delayMs = 2200) => {
      if (isFirestoreQuotaPaused()) return;
      if (timerId !== null) window.clearTimeout(timerId);
      timerId = window.setTimeout(() => {
        timerId = null;
        if (isFirestoreQuotaPaused()) return;
        import('./utils/examScoreUnlock')
          .then(({ autoRecalculateAllSubmittedTests }) =>
            autoRecalculateAllSubmittedTests({
              activeUser: activeUserRef.current,
            })
          )
          .catch(() => {});
      }, delayMs);
    };

    const handleEventRecalc = () => scheduleAutoRecalc(2200);
    window.addEventListener('sekolahku-local-exam-mutation', handleEventRecalc);

    return () => {
      if (timerId !== null) window.clearTimeout(timerId);
      window.removeEventListener('sekolahku-local-exam-mutation', handleEventRecalc);
    };
  }, [activeUser?.role, activeUser?.username]);

  // Filters State
  const [activeYear, setActiveYear] = useState<string>(initialFilters.year);
  const [activeSemester, setActiveSemester] = useState<string>(initialFilters.semester);
  const [activeClass, setActiveClass] = useState<string>(initialFilters.kelas);

  // Sync subjects & refs whenever activeClass, activeYear, or activeSemester changes
  useEffect(() => {
    activeClassRef.current = activeClass;
    activeYearRef.current = activeYear;
    activeSemesterRef.current = activeSemester;
    setSubjects(getStoredSubjectsForClass(activeClass, activeYear, activeSemester));
  }, [activeClass, activeYear, activeSemester]);

  // Reactive term-scoped Cloud listeners for CP/TP Reguler & KKTP (re-binds when Tahun Ajaran / Semester changes)
  useEffect(() => {
    let mounted = true;
    const isDefaultTerm = isDefaultInitialTerm(activeYear, activeSemester);
    const termSeg = makeTermSegment(activeYear, activeSemester);
    const npsn = profile.npsn || getStoredProfile().npsn;

    const unsubCpTpBundle = subscribeToBundledDoc<{
      subjectsByClass?: Record<string, Subject[]>;
      subjectsByTerm?: Record<string, Record<string, Subject[]>>;
      cpClearedAt?: number;
    }>({
      bundleId: IMMUTABLE_BUNDLE_IDS.CP_TP,
      npsn,
      onData: (bundleData) => {
        if (!mounted || !bundleData) return;
        const incomingByClass = isDefaultTerm
          ? bundleData.subjectsByClass
          : bundleData.subjectsByTerm?.[termSeg];
        const cpClearedAt = Number(bundleData.cpClearedAt || 0);
        if (
          incomingByClass &&
          typeof incomingByClass === 'object' &&
          (!isEmptyCorePayload(incomingByClass) || cpClearedAt > 0)
        ) {
          runWithoutStorageSync(() => {
            const syncedByClass = syncSubjectsByClassPerGrade(incomingByClass, activeYear, activeSemester);
            saveStoredSubjectsByClassForTerm(syncedByClass, activeYear, activeSemester);
            setSubjects(getStoredSubjectsForClass(activeClassRef.current, activeYear, activeSemester));
          });
          window.dispatchEvent(new Event('sekolahku-cloud-sync-updated'));
        }
      },
    });

    const unsubCpTpReguler = subscribeToCpTpRegulerCollection(
      npsn,
      (syncedByClass) => {
        if (!mounted || !syncedByClass) return;
        runWithoutStorageSync(() => {
          setSubjects(getStoredSubjectsForClass(activeClassRef.current, activeYear, activeSemester));
        });
        window.dispatchEvent(new Event('sekolahku-cloud-sync-updated'));
      },
      activeYear,
      activeSemester
    );

    const unsubKktpBundle = subscribeToBundledDoc<{
      byClassAndSubject?: Record<string, { kelas?: string; subjectId?: string; kktp?: number }>;
      inklusiByClassAndSubject?: Record<string, any>;
      byTerm?: Record<string, any>;
    }>({
      bundleId: IMMUTABLE_BUNDLE_IDS.KKTP_SETTINGS,
      npsn,
      onData: (bundleData) => {
        if (!mounted || !bundleData) return;

        let regularKktpMap: Record<string, { kelas?: string; subjectId?: string; kktp?: number }> = {};
        if (isDefaultTerm) {
          if (bundleData.byClassAndSubject && typeof bundleData.byClassAndSubject === 'object') {
            regularKktpMap = bundleData.byClassAndSubject;
          }
        } else if (bundleData.byTerm && typeof bundleData.byTerm === 'object') {
          Object.entries(bundleData.byTerm).forEach(([k, val]) => {
            if (
              k.startsWith(`${termSeg}__`) &&
              val &&
              typeof val === 'object' &&
              typeof (val as any).kktp === 'number'
            ) {
              regularKktpMap[k.slice(`${termSeg}__`.length)] = val as any;
            }
          });
        }

        if (!isEmptyCorePayload(regularKktpMap)) {
          runWithoutStorageSync(() => {
            const kktpLocalKey = isDefaultTerm
              ? IMMUTABLE_LOCAL_KEYS.KKTP_SETTINGS
              : `${IMMUTABLE_LOCAL_KEYS.KKTP_SETTINGS}__${termSeg}`;
            writeImmutableLocalJson(kktpLocalKey, regularKktpMap);
            const currentByClass = getStoredSubjectsByClass(activeYear, activeSemester);
            let changed = false;
            Object.values(regularKktpMap).forEach((entry) => {
              if (!entry?.kelas || !entry?.subjectId || typeof entry.kktp !== 'number') return;
              const list = currentByClass[entry.kelas];
              if (!Array.isArray(list)) return;
              currentByClass[entry.kelas] = list.map((subj) => {
                if (subj.id === entry.subjectId && subj.kktp !== entry.kktp) {
                  changed = true;
                  return { ...subj, kktp: entry.kktp! };
                }
                return subj;
              });
            });
            if (changed) {
              saveStoredSubjectsByClassForTerm(
                syncSubjectsByClassPerGrade(currentByClass, activeYear, activeSemester),
                activeYear,
                activeSemester
              );
              setSubjects(getStoredSubjectsForClass(activeClassRef.current, activeYear, activeSemester));
            }
          });
        }

        const rawInklusiKktp = isDefaultTerm
          ? bundleData.inklusiByClassAndSubject
          : bundleData.byTerm?.[termSeg];
        if (
          rawInklusiKktp &&
          typeof rawInklusiKktp === 'object' &&
          !Array.isArray(rawInklusiKktp) &&
          typeof (rawInklusiKktp as any).kktp !== 'number' &&
          !isEmptyCorePayload(rawInklusiKktp)
        ) {
          const normalizedInklusi = normalizeInclusionKktpMap(rawInklusiKktp);
          if (!isEmptyCorePayload(normalizedInklusi)) {
            runWithoutStorageSync(() => {
              writeImmutableLocalJson(
                getInclusionKktpStorageKeyForTerm(activeYear, activeSemester),
                normalizedInklusi
              );
              window.dispatchEvent(new CustomEvent(KKTP_INKLUSI_UPDATED_EVENT));
            });
          }
        }
      },
    });

    return () => {
      mounted = false;
      unsubCpTpBundle();
      unsubCpTpReguler();
      unsubKktpBundle();
    };
  }, [activeYear, activeSemester, profile.npsn]);

  // Refresh active-term subjects when background sync/copy completes
  useEffect(() => {
    const refreshSubjects = () => {
      setSubjects(
        getStoredSubjectsForClass(
          activeClassRef.current,
          activeYearRef.current,
          activeSemesterRef.current
        )
      );
    };
    window.addEventListener('sekolahku-cloud-sync-updated', refreshSubjects);
    return () => window.removeEventListener('sekolahku-cloud-sync-updated', refreshSubjects);
  }, []);

  // Navigation State (Menu starts minimized when logged in)
  const [activeTab, setActiveTabState] = useState<TabId>(initialSession.tab);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);

  const setActiveTab = (tab: TabId) => {
    const currentUser = activeUserRef.current;
    const currentRole = currentUser?.role;
    let safeTab = tab;
    if (currentRole === 'guest' && !GUEST_ALLOWED_TABS.includes(tab)) {
      safeTab = 'dashboard';
    } else if (currentRole === 'wali_murid' && !WALI_ALLOWED_TABS.includes(tab)) {
      safeTab = 'rapor';
    } else if (tab === 'laporan_catatan_siswa' && !canAccessStudentIncidents(currentUser)) {
      safeTab = 'dashboard';
    } else if (tab === 'asisten-sarah' && !canAccessSarahAssistant(currentUser)) {
      safeTab = 'dashboard';
    } else if (tab === 'input-aktivitas-kinerja' && !canAccessWorkPerformance(currentUser)) {
      safeTab = 'dashboard';
    } else if (tab === 'setting-tka' && !canAccessSettingTka(currentUser, teachers)) {
      safeTab = 'dashboard';
    } else if (
      (tab === 'penilaian-perilaku' ||
        tab === 'validasi-kinerja-kepsek' ||
        tab === 'validasi-realisasi-renkin' ||
        tab === 'rekap-capaian-tahunan') &&
      !canAccessBehaviorAssessment(currentUser)
    ) {
      safeTab = 'dashboard';
    }
    setActiveTabState(safeTab);
    localStorage.setItem('sekolahku_last_tab', safeTab);
  };

  // Reset kunci ujian jika pengguna membuka menu/tab lain di luar modul ujian CBT/TKA
  useEffect(() => {
    if (activeTab !== 'ujian' && activeTab !== 'tes-tka-siswa') {
      setIsExamActive(false);
      setActiveExamStatus(null);
    }
  }, [activeTab]);

  // Scoped Listener 1: Absensi (khusus staf/guru; akun siswa & wali murid tidak memakai attendanceRecords sehingga dilewati untuk menghemat ribuan read)
  useEffect(() => {
    if (!activeUser) return;
    const isLearnerRole =
      activeUser.role === 'siswa' || String(activeUser.role) === 'wali_murid';
    if (isLearnerRole) return;
    const ATTENDANCE_TABS = new Set<string>([
      'dashboard',
      'absensi',
      'kalender',
      'laporan-absensi',
      'siswa',
      'verifikasi-inklusi',
      'rapor',
      'buku-induk',
      'setting-tka',
      'administrasi-pembelajaran',
      'portal-alumni',
      'manajemen-asaj',
      'backup',
    ]);
    if (!ATTENDANCE_TABS.has(activeTab)) return;

    let mounted = true;
    const unsubAttendance = subscribeToAttendanceCollection(
      async (firestoreAttendance, meta) => {
        if (!mounted) return;
        const alreadySeeded = localStorage.getItem('sekolahku_attendance_seeded') === 'true';
        const overlaidAttendance = applyPendingAttendanceOverlay(firestoreAttendance);
        const recordList = Object.values(overlaidAttendance);

        if (recordList.length > 0) {
          attendanceCollectionLoadedRef.current = true;
          markLargeCollectionHydratedFromCloud(STORAGE_KEYS.ATTENDANCE);
          runWithoutStorageSync(() => {
            safeSetLocalStorage('sekolahku_attendance_seeded', 'true');
            saveStoredAttendance(overlaidAttendance);
          });
          setAttendanceRecords(overlaidAttendance);
        } else {
          const localAtt = applyPendingAttendanceOverlay(getStoredAttendance());
          const localList = Object.values(localAtt);
          if (localList.length > 0) {
            attendanceCollectionLoadedRef.current = true;
            runWithoutStorageSync(() => {
              safeSetLocalStorage('sekolahku_attendance_seeded', 'true');
              if (!meta?.fromCache) {
                saveStoredAttendance(localAtt);
              }
            });
            setAttendanceRecords(localAtt);
          } else if (!attendanceCollectionLoadedRef.current && !alreadySeeded) {
            attendanceCollectionLoadedRef.current = true;
            runWithoutStorageSync(() => {
              safeSetLocalStorage('sekolahku_attendance_seeded', 'true');
            });
          }
        }
      },
      (err) => {
        console.warn('Attendance scoped listener warning:', err);
      }
    );

    return () => {
      mounted = false;
      unsubAttendance();
    };
  }, [activeUser?.role, activeUser?.username, activeTab]);

  // Scoped Listener 2: TKA Questions & TKA Submissions (auto-unsubscribe saat pindah keluar modul TKA)
  useEffect(() => {
    if (!activeUser) return;
    const isStudentRole = activeUser.role === 'siswa';
    const TKA_TABS_STAFF = new Set<string>([
      'siswa-tka',
      'cp-tp-tka',
      'bank-soal-tka',
      'pengaturan-tka',
      'setting-tka',
      'analisis-tka',
      'hasil-tka',
      'tes-tka-siswa',
      'dashboard',
      'backup',
    ]);
    const TKA_TABS_STUDENT = new Set<string>(['dashboard', 'tes-tka-siswa', 'ujian']);
    if (isStudentRole ? !TKA_TABS_STUDENT.has(activeTab) : !TKA_TABS_STAFF.has(activeTab)) {
      return;
    }

    let mounted = true;
    const isStaffUser = !isStudentRole;

    // Ambil Bank Soal TKA 1 kali per sesi menggunakan getDocs() (tanpa onSnapshot agar hemat read kuota Spark)
    if (!tkaQuestionsCollectionLoadedRef.current) {
      fetchTkaQuestionsFromFirestore()
        .then((firestoreTkaQuestions) => {
          if (!mounted) return;
          const alreadySeeded = localStorage.getItem('sekolahku_tka_questions_seeded') === 'true';
          if (firestoreTkaQuestions.length > 0) {
            tkaQuestionsCollectionLoadedRef.current = true;
            markLargeCollectionHydratedFromCloud('sekolahku_tka_questions');
            runWithoutStorageSync(() => {
              safeSetLocalStorage('sekolahku_tka_questions_seeded', 'true');
            });
            const storedPayload = isStaffUser
              ? firestoreTkaQuestions
              : firestoreTkaQuestions.map((q) => stripAnswerKeysFromQuestion(q));
            const nextSig = `${isStaffUser ? 'staff' : 'stu'}:${buildExamCollectionSignature(storedPayload)}`;
            if (lastTkaQuestionsSigRef.current !== nextSig) {
              lastTkaQuestionsSigRef.current = nextSig;
              runWithoutStorageSync(() => {
                saveStoredTKAQuestions(storedPayload);
              });
            }
          } else if (!alreadySeeded && isStaffUser) {
            tkaQuestionsCollectionLoadedRef.current = true;
            runWithoutStorageSync(() => {
              safeSetLocalStorage('sekolahku_tka_questions_seeded', 'true');
            });
          } else {
            tkaQuestionsCollectionLoadedRef.current = true;
            markLargeCollectionHydratedFromCloud('sekolahku_tka_questions');
            runWithoutStorageSync(() => {
              saveStoredTKAQuestions([]);
            });
          }
        })
        .catch((err) => {
          console.warn('TKA questions one-time fetch warning:', err);
        });
    }

    const isScopedLearner =
      activeUser.role === 'siswa' || String(activeUser.role) === 'wali_murid';
    const scopedStudentIds = isScopedLearner
      ? Array.from(
          new Set(
            [
              activeUser.studentData?.id,
              activeUser.studentData?.nisn,
              !activeUser.studentData?.id ? activeUser.username : '',
            ]
              .map((v) => String(v || '').trim())
              .filter(Boolean)
          )
        )
      : undefined;

    let tkaEmptyReconcileAttempted = false;
    const unsubTkaSubmissions =
      isScopedLearner && (!scopedStudentIds || scopedStudentIds.length === 0)
        ? () => {}
        : subscribeToTkaSubmissionsCollection(
            async (firestoreSubs) => {
        if (!mounted) return;
        const resetMeta = getStoredExamResultsResetMeta();
        const tkaClearedAt = Number(resetMeta?.tkaClearedAt || 0);
        const deletedTkaIds = resetMeta?.deletedTkaIds || {};

        const isNotResetDeleted = (item: { id?: string; updatedAt?: string }) => {
          const ts = item.updatedAt ? Date.parse(item.updatedAt) : 0;
          const safeTs = Number.isFinite(ts) ? ts : 0;
          if (tkaClearedAt > 0 && safeTs <= tkaClearedAt) return false;
          const delTs = item.id ? Number(deletedTkaIds[item.id] || 0) : 0;
          if (delTs > 0 && safeTs <= delTs) return false;
          return true;
        };

        const validFirestoreSubs = firestoreSubs.filter(isNotResetDeleted);
        const validPending = getPendingTkaSubmissions().filter(isNotResetDeleted);
        const mergedSubs = mergeTkaSubmissionLists(validFirestoreSubs, validPending);

        const liveStudentList = studentsCollectionLoadedRef.current ? getStoredStudents() : [];
        const alignedMerged =
          liveStudentList.length > 0
            ? alignTkaSubmissionsWithStudents(mergedSubs, liveStudentList).alignedSubmissions
            : mergedSubs;

        if (alignedMerged.length > 0) {
          tkaSubmissionsCollectionLoadedRef.current = true;
          markLargeCollectionHydratedFromCloud('sekolahku_tka_submissions');
          runWithoutStorageSync(() => {
            safeSetLocalStorage('sekolahku_tka_submissions_seeded', 'true');
            saveStoredTKASubmissions(alignedMerged);
          });
          return;
        }

        const localSubs = getStoredTKASubmissions().filter(isNotResetDeleted);
        const alignedLocal =
          liveStudentList.length > 0 && localSubs.length > 0
            ? alignTkaSubmissionsWithStudents(localSubs, liveStudentList).alignedSubmissions
            : localSubs;

        if (alignedLocal.length > 0) {
          tkaSubmissionsCollectionLoadedRef.current = true;
          markLargeCollectionHydratedFromCloud('sekolahku_tka_submissions');
          runWithoutStorageSync(() => {
            safeSetLocalStorage('sekolahku_tka_submissions_seeded', 'true');
            saveStoredTKASubmissions(alignedLocal);
          });
          return;
        }

        tkaSubmissionsCollectionLoadedRef.current = true;
        markLargeCollectionHydratedFromCloud('sekolahku_tka_submissions');
        runWithoutStorageSync(() => {
          safeSetLocalStorage('sekolahku_tka_submissions_seeded', 'true');
          if (tkaClearedAt > 0 || firestoreSubs.length === 0) {
            saveStoredTKASubmissions([]);
          }
        });
      },
            (err) => {
              console.warn('TKA submissions scoped listener warning:', err);
            },
            undefined,
            scopedStudentIds
          );

    return () => {
      mounted = false;
      unsubTkaSubmissions();
    };
  }, [activeUser?.role, activeUser?.username, activeUser?.studentData?.id, activeUser?.studentData?.nisn, activeTab]);

  // Scoped Listener 3: CBT Exams & CBT Results (auto-unsubscribe saat pindah keluar modul CBT/Penilaian)
  useEffect(() => {
    if (!activeUser) return;
    const isStudentRole = activeUser.role === 'siswa';
    const CBT_TABS_STAFF = new Set<string>([
      'ujian',
      'pengaturan-cbt',
      'analisis-soal',
      'dashboard',
      'rapor',
      'leger',
      'penilaian',
      'backup',
    ]);
    const CBT_TABS_STUDENT = new Set<string>(['dashboard', 'ujian', 'rapor']);
    if (isStudentRole ? !CBT_TABS_STUDENT.has(activeTab) : !CBT_TABS_STAFF.has(activeTab)) {
      return;
    }

    let mounted = true;
    const isStaffUser = !isStudentRole;

    // Ambil Bank Soal CBT 1 kali per sesi menggunakan getDocs() (tanpa onSnapshot agar hemat read kuota Spark)
    if (!cbtExamsCollectionLoadedRef.current) {
      fetchCbtExamsFromFirestore()
        .then((firestoreCbtExams) => {
          if (!mounted) return;
          const alreadySeeded = localStorage.getItem('sekolahku_cbt_exams_seeded') === 'true';
          if (firestoreCbtExams.length > 0) {
            cbtExamsCollectionLoadedRef.current = true;
            markLargeCollectionHydratedFromCloud('sekolahku_cbt_exams');
            runWithoutStorageSync(() => {
              safeSetLocalStorage('sekolahku_cbt_exams_seeded', 'true');
            });
            const storedPayload = isStaffUser
              ? firestoreCbtExams
              : firestoreCbtExams.map((ex) => stripAnswerKeysFromCbtExam(ex));
            const nextSig = `${isStaffUser ? 'staff' : 'stu'}:${buildExamCollectionSignature(storedPayload)}`;
            if (lastCbtExamsSigRef.current !== nextSig) {
              lastCbtExamsSigRef.current = nextSig;
              runWithoutStorageSync(() => {
                saveStoredCBTExams(storedPayload);
              });
            }
          } else if (!alreadySeeded && isStaffUser) {
            cbtExamsCollectionLoadedRef.current = true;
            runWithoutStorageSync(() => {
              safeSetLocalStorage('sekolahku_cbt_exams_seeded', 'true');
            });
          } else {
            cbtExamsCollectionLoadedRef.current = true;
            markLargeCollectionHydratedFromCloud('sekolahku_cbt_exams');
            runWithoutStorageSync(() => {
              saveStoredCBTExams([]);
            });
          }
        })
        .catch((err) => {
          console.warn('CBT exams one-time fetch warning:', err);
        });
    }

    const isScopedLearner =
      activeUser.role === 'siswa' || String(activeUser.role) === 'wali_murid';
    const scopedStudentIds = isScopedLearner
      ? Array.from(
          new Set(
            [
              activeUser.studentData?.id,
              activeUser.studentData?.nisn,
              !activeUser.studentData?.id ? activeUser.username : '',
            ]
              .map((v) => String(v || '').trim())
              .filter(Boolean)
          )
        )
      : undefined;

    const unsubCbtResults =
      isScopedLearner && (!scopedStudentIds || scopedStudentIds.length === 0)
        ? () => {}
        : subscribeToCbtResultsCollection(
            async (cloudCbtResults) => {
              if (!mounted) return;
              markLargeCollectionHydratedFromCloud('sekolahku_cbt_results');
              applyMergedCbtResultsToLocal(cloudCbtResults);
            },
            (err) => {
              console.warn('CBT results scoped listener warning:', err);
            },
            scopedStudentIds
          );

    return () => {
      mounted = false;
      unsubCbtResults();
    };
  }, [activeUser?.role, activeUser?.username, activeUser?.studentData?.id, activeUser?.studentData?.nisn, activeTab]);

  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (activeUser?.role === 'siswa' && isExamActive && Boolean(activeExamStatus?.isRunning)) {
        e.preventDefault();
        e.returnValue = 'Ujian sedang berlangsung! Jika Anda meninggalkan halaman ini, progres ujian bisa terganggu.';
        return e.returnValue;
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [activeUser?.role, isExamActive, activeExamStatus?.isRunning]);

  // Activity tracking and 30-minute inactivity auto-logout (throttled to avoid synchronous localStorage writes on mousemove/scroll)
  useEffect(() => {
    if (!activeUser) return;

    let lastMemActivity = Date.now();
    let lastFlushedAt = lastMemActivity;
    try {
      localStorage.setItem('sekolahku_last_activity', String(lastFlushedAt));
    } catch {}

    const recordActivity = () => {
      const now = Date.now();
      lastMemActivity = now;
      if (now - lastFlushedAt >= 15000) {
        lastFlushedAt = now;
        try {
          localStorage.setItem('sekolahku_last_activity', String(now));
        } catch {}
      }
    };

    const flushOnHide = () => {
      if (document.visibilityState === 'hidden') {
        try {
          localStorage.setItem('sekolahku_last_activity', String(lastMemActivity));
        } catch {}
      }
    };

    const checkInactivity = () => {
      const storedActivity = Number(localStorage.getItem('sekolahku_last_activity') || 0);
      const lastActivity = Math.max(lastMemActivity, storedActivity);
      const THIRTY_MINUTES = 30 * 60 * 1000;
      if (lastActivity && Date.now() - lastActivity > THIRTY_MINUTES) {
        setActiveUser(null);
        localStorage.removeItem('sekolahku_active_user');
        localStorage.removeItem('sekolahku_last_activity');
        showToast('Sesi telah berakhir (tidak ada aktivitas selama lebih dari 30 menit). Silakan login kembali.', 'error');
      }
    };

    const interval = setInterval(checkInactivity, 30000);
    const events = ['mousemove', 'keydown', 'click', 'scroll', 'touchstart'];
    events.forEach((evt) => window.addEventListener(evt, recordActivity, { passive: true }));
    document.addEventListener('visibilitychange', flushOnHide);

    return () => {
      clearInterval(interval);
      events.forEach((evt) => window.removeEventListener(evt, recordActivity));
      document.removeEventListener('visibilitychange', flushOnHide);
    };
  }, [activeUser]);

  // Modals State
  const [zoomModal, setZoomModal] = useState<{ isOpen: boolean; url: string; title: string }>({
    isOpen: false,
    url: '',
    title: '',
  });
  const [isCustomHolidayOpen, setIsCustomHolidayOpen] = useState(false);
  const [monthlyModalYm, setMonthlyModalYm] = useState<string | null>(null);
  const [isGoogleSitesModalOpen, setIsGoogleSitesModalOpen] = useState(false);
  const [isChangePasswordModalOpen, setIsChangePasswordModalOpen] = useState(false);
  const [isAdminProfileModalOpen, setIsAdminProfileModalOpen] = useState(false);
  const [isChangelogModalOpen, setIsChangelogModalOpen] = useState(false);
  const [copyTermModalState, setCopyTermModalState] = useState<{
    isOpen: boolean;
    initialModule: CopyableTermModuleId | null;
  }>({ isOpen: false, initialModule: null });

  useEffect(() => {
    const handleOpenCopyTermModal = (evt: Event) => {
      const custom = evt as CustomEvent<{ initialModule?: CopyableTermModuleId }>;
      setCopyTermModalState({
        isOpen: true,
        initialModule: custom?.detail?.initialModule || null,
      });
    };
    window.addEventListener('serbu21-open-copy-term-modal', handleOpenCopyTermModal);
    return () => window.removeEventListener('serbu21-open-copy-term-modal', handleOpenCopyTermModal);
  }, []);

  // Toast System
  const [toasts, setToasts] = useState<Array<{ id: number; text: string; type: 'success' | 'error' }>>([]);

  const showToast = (text: string, type: 'success' | 'error' = 'success') => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setToasts((prev) => [...prev, { id, text, type }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, type === 'error' ? 8000 : 3500);
  };

  // Cek pembaruan versi aplikasi & bersihkan cache usang
  useEffect(() => {
    const res = checkAndBumpAppVersionCache();
    if (res.upgraded && activeUser) {
      showToast(`Aplikasi berhasil diperbarui ke versi ${res.currentVersion}`, 'success');
    }
  }, [activeUser]);

  // Bersihkan otomatis bingkai/latar hitam pada logo tersimpan (jika ada) agar UI & PDF bersih
  const inspectedLogoSignaturesRef = React.useRef<Set<string>>(new Set());
  useEffect(() => {
    let cancelled = false;
    const checkAndCleanLogos = async () => {
      const kUrl = profile.logoKemendikbudUrl || '';
      const sUrl = profile.logoSekolahUrl || '';
      const kKey = `k:${kUrl.length}:${kUrl.slice(0, 64)}:${kUrl.slice(-24)}`;
      const sKey = `s:${sUrl.length}:${sUrl.slice(0, 64)}:${sUrl.slice(-24)}`;

      const needCheckK = Boolean(kUrl) && !inspectedLogoSignaturesRef.current.has(kKey);
      const needCheckS = Boolean(sUrl) && !inspectedLogoSignaturesRef.current.has(sKey);
      if (!needCheckK && !needCheckS) return;

      if (needCheckK) inspectedLogoSignaturesRef.current.add(kKey);
      if (needCheckS) inspectedLogoSignaturesRef.current.add(sKey);

      const [cleanedK, cleanedS] = await Promise.all([
        needCheckK ? sanitizeLogoIfHasBlackBorder(kUrl) : Promise.resolve(null),
        needCheckS ? sanitizeLogoIfHasBlackBorder(sUrl) : Promise.resolve(null),
      ]);
      if (cancelled || (!cleanedK && !cleanedS)) return;

      const nextProfile: SchoolProfile = {
        ...profile,
        ...(cleanedK ? { logoKemendikbudUrl: cleanedK } : {}),
        ...(cleanedS ? { logoSekolahUrl: cleanedS } : {}),
      };
      setProfile(nextProfile);
      runWithoutStorageSync(() => saveStoredProfile(nextProfile));
    };
    void checkAndCleanLogos();
    return () => {
      cancelled = true;
    };
  }, [profile]);

  // Sync profile update with cloud & sync Kepala Sekolah record in Data Guru
  const handleSaveProfile = (newProfile: SchoolProfile) => {
    if (isReadOnlyRole(activeUserRef.current?.role)) return;
    setProfile(newProfile);
    saveStoredProfile(newProfile);
    const kepsekInTeachers = findKepalaSekolahInTeachers(teachers);
    if (
      kepsekInTeachers &&
      (kepsekInTeachers.nama !== newProfile.kepalaSekolah.nama ||
        kepsekInTeachers.nip !== newProfile.kepalaSekolah.nip ||
        kepsekInTeachers.statusPegawai !== newProfile.kepalaSekolah.status)
    ) {
      const updatedTeachers = teachers.map((t) =>
        t.id === kepsekInTeachers.id
          ? {
              ...t,
              nama: newProfile.kepalaSekolah.nama,
              nip: newProfile.kepalaSekolah.nip,
              statusPegawai: newProfile.kepalaSekolah.status,
            }
          : t
      );
      setTeachers(updatedTeachers);
      saveStoredTeachers(updatedTeachers);
      replaceTeachersInFirestore(updatedTeachers).catch((e) =>
        console.warn('Sync kepsek profile->teachers warning:', e)
      );
    }
    if (activeUser?.role === 'admin') {
      const updatedAdmin: ActiveUser = {
        ...activeUser,
        fotoUrl: newProfile.adminFotoUrl || newProfile.logoSekolahUrl,
      };
      setActiveUser(updatedAdmin);
      safeSetLocalStorage('sekolahku_active_user', JSON.stringify(updatedAdmin));
    }
    pushAllDataToCloud({ profile: newProfile }, activeUser?.name || 'admin');
  };

  // Sync teachers update directly to dedicated Firestore /teachers collection & sync Kepala Sekolah to profile
  const handleSaveTeachers = (newTeachers: Teacher[]) => {
    if (isReadOnlyRole(activeUserRef.current?.role)) return;
    const sorted = sortTeachersAlphabetically(newTeachers);
    setTeachers(sorted);
    saveStoredTeachers(sorted);
    const synced = syncProfileKepsekWithTeachers(profile, sorted);
    if (synced.changed) {
      setProfile(synced.profile);
      saveStoredProfile(synced.profile);
      pushAllDataToCloud({ profile: synced.profile }, activeUser?.name || 'admin');
    }
    replaceTeachersInFirestore(sorted).catch((e) =>
      console.warn('replaceTeachersInFirestore sync warning:', e)
    );
  };

  // Hapus guru & akun login permanen dari Cloud Firestore (langsung terhapus lintas perangkat)
  const handleDeleteTeacher = async (teacherId: string): Promise<boolean> => {
    if (isReadOnlyRole(activeUserRef.current?.role)) return false;
    isDeletingRef.current = true;
    try {
      const res = await deleteTeacherPermanently(teacherId, teachers, profile.npsn);
      if (res.success) {
        setTeachers(res.updatedTeachers);
        saveStoredTeachers(res.updatedTeachers);
        const synced = syncProfileKepsekWithTeachers(profile, res.updatedTeachers);
        if (synced.changed) {
          setProfile(synced.profile);
          saveStoredProfile(synced.profile);
        }
        return true;
      }
      return false;
    } finally {
      isDeletingRef.current = false;
    }
  };

  // Sync students update with cloud (instantly syncs deletions and additions across laptop & tablet)
  const handleSaveStudents = (newStudents: Student[], skipCloudWrite: boolean = false) => {
    if (isReadOnlyRole(activeUserRef.current?.role)) return;
    const sorted = sortStudentsAlphabetically(newStudents);
    setStudents(sorted);
    saveStoredStudents(sorted);
    if (!skipCloudWrite && !isFirestoreQuotaPaused()) {
      syncTkaSubmissionsWithLiveStudents(sorted).catch(() => {});
      saveStudentsToFirestoreBatch(sorted, activeUser?.name || 'admin').catch((e) =>
        console.warn('saveStudentsToFirestoreBatch background sync warning:', e)
      );
    }
  };

  // Sync kaldik update with cloud (dedicated settings/kaldik_days)
  const handleSaveKaldik = (newDays: KaldikDay[]) => {
    if (isReadOnlyRole(activeUserRef.current?.role)) return;
    setKaldikDays(newDays);
    saveStoredKaldik(newDays);
    void saveKaldikToFirestore(newDays);
  };

  // Simpan satu catatan kehadiran secara permanen ke koleksi Firestore 'attendance'
  const handleRecordSingleAttendance = async (record: AttendanceRecordItem): Promise<boolean> => {
    if (isReadOnlyRole(activeUserRef.current?.role)) return false;
    const key = `${record.date}_${record.studentId}`;
    const cleanRecord: AttendanceRecordItem = {
      ...record,
      id: key,
      updatedAt: record.updatedAt || new Date().toISOString(),
    };
    safeSetLocalStorage('sekolahku_attendance_seeded', 'true');
    setAttendanceRecords((prev) => {
      const next = { ...prev, [key]: cleanRecord };
      saveStoredAttendance(next);
      return next;
    });
    return await saveSingleAttendanceToFirestore(cleanRecord);
  };

  // Segarkan absensi hanya untuk 1 tanggal tertentu (hemat kuota Firestore)
  const handleRefreshAttendanceByDate = useCallback(async (dateKey: string): Promise<void> => {
    const cleanDate = String(dateKey || '').trim();
    if (!cleanDate) return;
    const fetched = await fetchAttendanceByDate(cleanDate);
    if (fetched && Object.keys(fetched).length > 0) {
      setAttendanceRecords((prev) => {
        const next = { ...prev, ...fetched };
        saveStoredAttendance(next);
        return next;
      });
    }
  }, []);

  // Simpan banyak catatan kehadiran sekaligus (Tandai Semua Hadir) ke koleksi Firestore 'attendance'
  const handleSaveBatchAttendance = async (records: AttendanceRecordItem[]): Promise<boolean> => {
    if (isReadOnlyRole(activeUserRef.current?.role)) return false;
    const nowIso = new Date().toISOString();
    const cleanRecords = records.map((rec) => {
      const key = `${rec.date}_${rec.studentId}`;
      return { ...rec, id: key, updatedAt: rec.updatedAt || nowIso };
    });
    safeSetLocalStorage('sekolahku_attendance_seeded', 'true');
    setAttendanceRecords((prev) => {
      const next = { ...prev };
      cleanRecords.forEach((rec) => {
        next[rec.id] = rec;
      });
      saveStoredAttendance(next);
      return next;
    });
    return await saveBatchAttendanceToFirestore(cleanRecords);
  };

  // Hapus catatan kehadiran (Reset Harian / Reset Bulanan di Kalender)
  const handleDeleteAttendanceRecords = async (recordsToDelete: AttendanceRecordItem[]): Promise<boolean> => {
    if (isReadOnlyRole(activeUserRef.current?.role)) return false;
    const ids = Array.from(
      new Set(
        recordsToDelete
          .flatMap((r) => [r.id, `${r.date}_${r.studentId}`])
          .filter(Boolean)
      )
    );
    safeSetLocalStorage('sekolahku_attendance_seeded', 'true');
    setAttendanceRecords((prev) => {
      const next = { ...prev };
      recordsToDelete.forEach((r) => {
        delete next[`${r.date}_${r.studentId}`];
        if (r.id) delete next[r.id];
      });
      saveStoredAttendance(next);
      return next;
    });
    return await deleteAttendanceRecordsFromFirestore(ids);
  };

  const handleOpenAttendanceForDate = (dateStr: string) => {
    setSelectedAttendanceDate(dateStr);
    setActiveTab('absensi');
  };

  const handleOpenCalendarForDate = (dateStr: string) => {
    setSelectedCalendarDate(dateStr);
    setActiveTab('kalender');
  };

  // Global filters
  const handleFilterChange = (y: string, s: string, c: string) => {
    const lockedClass =
      activeUserRef.current?.role === 'wali_murid' && activeUserRef.current.studentData?.kelas
        ? activeUserRef.current.studentData.kelas
        : c;
    setActiveYear(y);
    setActiveSemester(s);
    setActiveClass(lockedClass);
    saveActiveFilters(y, s, lockedClass);
  };

  // Login & Logout: supports direct targetTab for Instant Guest Login
  const handleLoginSuccess = (user: ActiveUser, initialTab?: TabId) => {
    const normalizedUser: ActiveUser =
      user.role === 'guest'
        ? {
            ...user,
            isGuest: true,
            readOnly: true,
            canWrite: false,
            canDelete: false,
            canUseSarahAI: false,
          }
        : user.role === 'wali_murid'
        ? {
            ...user,
            isGuest: false,
            readOnly: true,
            canWrite: false,
            canDelete: false,
            canUseSarahAI: false,
          }
        : user;

    activeUserRef.current = normalizedUser;
    setActiveUser(normalizedUser);
    void ensureFirebaseSessionUser(normalizedUser);
    localStorage.setItem('sekolahku_active_user', JSON.stringify(normalizedUser));
    localStorage.setItem('sekolahku_last_activity', String(Date.now()));
    // Bridge userRole & identitas untuk modul standalone asaj.html
    const mappedRole =
      normalizedUser.role === 'guru'
        ? normalizedUser.kelasDiampu?.includes('6')
          ? 'guru_kelas_6'
          : 'guru_mapel'
        : normalizedUser.role;
    localStorage.setItem('userRole', mappedRole);
    localStorage.setItem('userName', normalizedUser.name || '');
    localStorage.setItem('userNisn', normalizedUser.studentData?.nisn || '');
    localStorage.setItem('userUid', normalizedUser.studentData?.id || '');
    setIsSidebarOpen(false); // Menu tampil dalam posisi minimize saat login
    if (normalizedUser.role === 'siswa') {
      // Pastikan seluruh soal di storage siswa bersih dari kunci jawaban
      runWithoutStorageSync(() => {
        const currentCbt = getStoredCBTExams();
        if (currentCbt.length > 0) {
          saveStoredCBTExams(currentCbt.map((ex) => stripAnswerKeysFromCbtExam(ex)));
        }
        const currentTka = getStoredTKAQuestions();
        if (currentTka.length > 0) {
          saveStoredTKAQuestions(currentTka.map((q) => stripAnswerKeysFromQuestion(q)));
        }
      });
      // Selalu tampilkan portal dashboard kartu utama siswa saat baru login
      setActiveTab('dashboard');
      if (normalizedUser.studentData?.kelas) {
        setActiveClass(normalizedUser.studentData.kelas);
      }
    } else if (normalizedUser.role === 'guest') {
      const target = initialTab && GUEST_ALLOWED_TABS.includes(initialTab) ? initialTab : 'dashboard';
      setActiveTab(target);
    } else if (normalizedUser.role === 'wali_murid') {
      const target = initialTab && WALI_ALLOWED_TABS.includes(initialTab) ? initialTab : 'rapor';
      setActiveTab(target);
      if (normalizedUser.studentData?.kelas) {
        setActiveClass(normalizedUser.studentData.kelas);
      }
    } else {
      // Selalu tampilkan menu beranda sekolah saat baru login
      setActiveTab(initialTab || 'dashboard');
      if (normalizedUser.kelasDiampu) {
        setActiveClass(normalizedUser.kelasDiampu);
      }
    }
  };

  const handleLogout = () => {
    activeUserRef.current = null;
    runWithoutStorageSync(() => {
      const currentCbt = getStoredCBTExams();
      if (currentCbt.length > 0) {
        saveStoredCBTExams(currentCbt.map((ex) => stripAnswerKeysFromCbtExam(ex)));
      }
      const currentTka = getStoredTKAQuestions();
      if (currentTka.length > 0) {
        saveStoredTKAQuestions(currentTka.map((q) => stripAnswerKeysFromQuestion(q)));
      }
    });
    setActiveUser(null);
    setActiveExamStatus(null);
    localStorage.removeItem('sekolahku_active_user');
    localStorage.removeItem('sekolahku_last_activity');
    localStorage.removeItem('userRole');
    localStorage.removeItem('userName');
    localStorage.removeItem('userNisn');
    localStorage.removeItem('userUid');
    showToast('Anda telah keluar dari aplikasi SERBU 21', 'success');
  };

  // Refresh seluruh React state secara langsung setelah restore realtime tanpa reload paksa
  const handleRefreshStateAfterRestore = () => {
    studentsCollectionLoadedRef.current = true;
    teachersCollectionLoadedRef.current = true;
    attendanceCollectionLoadedRef.current = true;
    kaldikDocLoadedRef.current = true;
    tkaQuestionsCollectionLoadedRef.current = true;
    cbtExamsCollectionLoadedRef.current = true;
    localStorage.setItem('sekolahku_students_seeded', 'true');
    localStorage.setItem('sekolahku_teachers_seeded', 'true');
    localStorage.setItem('sekolahku_attendance_seeded', 'true');
    localStorage.setItem('sekolahku_tka_questions_seeded', 'true');
    localStorage.setItem('sekolahku_cbt_exams_seeded', 'true');
    const restoredTeachers = sortTeachersAlphabetically(getStoredTeachers());
    const restoredProfile = syncProfileKepsekWithTeachers(getStoredProfile(), restoredTeachers).profile;
    setProfile(restoredProfile);
    setTeachers(restoredTeachers);
    setStudents(sortStudentsAlphabetically(getStoredStudents()));
    setSubjects(
      getStoredSubjectsForClass(
        activeClassRef.current,
        activeYearRef.current,
        activeSemesterRef.current
      )
    );
    setKaldikDays(getStoredKaldik());
    setAttendanceRecords(getStoredAttendance());
    setRestoreTick((t) => t + 1);
  };

  // Reset to Factory Default
  const handleResetAll = () => {
    if (isReadOnlyRole(activeUserRef.current?.role)) return;
    if (confirm('Apakah Anda yakin ingin mereset seluruh data ke setelan awal resmi SDN Rawa Badak Utara 21?')) {
      localStorage.clear();
      setProfile(DEFAULT_SCHOOL_PROFILE);
      setTeachers(DEFAULT_TEACHERS);
      setStudents(DEFAULT_STUDENTS);
      setSubjects(DEFAULT_SUBJECTS);
      setKaldikDays(DEFAULT_KALDIK_HOLIDAYS);
      showToast('Seluruh data berhasil di-reset ke standar SDN Rawa Badak Utara 21!', 'success');
      setTimeout(() => window.location.reload(), 1000);
    }
  };

  const todayStr = liveTodayStr;

  return (
    <div className="min-h-screen flex flex-col antialiased selection:bg-rose-500 selection:text-white">
      <SecurityGuard />
      {/* Toast Notification Stack */}
      <div className="fixed top-4 right-4 z-[999] flex flex-col gap-2 max-w-sm w-full pointer-events-none px-4 sm:px-0">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`p-3.5 rounded-2xl shadow-xl border-2 text-xs font-display font-extrabold flex items-center gap-2 pointer-events-auto transition-all ${
              t.type === 'error'
                ? 'bg-rose-600 text-white border-rose-700'
                : 'bg-emerald-600 text-white border-emerald-700'
            }`}
          >
            <span>{t.text}</span>
          </div>
        ))}
      </div>

      {/* Lazy Modals wrapped in Suspense */}
      <Suspense fallback={null}>
        {zoomModal.isOpen && (
          <ImageZoomModal
            isOpen={zoomModal.isOpen}
            imageUrl={zoomModal.url}
            title={zoomModal.title}
            onClose={() => setZoomModal({ isOpen: false, url: '', title: '' })}
          />
        )}

        {isCustomHolidayOpen && (
          <CustomHolidayModal
            isOpen={isCustomHolidayOpen}
            onClose={() => setIsCustomHolidayOpen(false)}
            kaldikDays={kaldikDays}
            onSaveDays={handleSaveKaldik}
            showToast={showToast}
          />
        )}

        {monthlyModalYm && (
          <MonthlyAttendanceModal
            isOpen={true}
            onClose={() => setMonthlyModalYm(null)}
            yearMonth={monthlyModalYm}
            students={students.filter((s) => s.kelas === activeClass)}
            attendanceRecords={attendanceRecords}
            kaldikDays={kaldikDays}
          />
        )}

        {isChangePasswordModalOpen && (
          <ChangePasswordModal
            isOpen={isChangePasswordModalOpen}
            onClose={() => setIsChangePasswordModalOpen(false)}
            showToast={showToast}
            allowResetAdmin={activeUser?.role === 'admin'}
          />
        )}

        {isAdminProfileModalOpen && (
          <AdminProfilePhotoModal
            isOpen={isAdminProfileModalOpen}
            onClose={() => setIsAdminProfileModalOpen(false)}
            profile={profile}
            onSaveProfile={handleSaveProfile}
            showToast={showToast}
          />
        )}

        {isOwnershipModalOpen && (
          <OwnershipCertificateModal
            isOpen={isOwnershipModalOpen}
            onClose={() => setIsOwnershipModalOpen(false)}
            ownershipStatus={ownershipStatus}
          />
        )}

        {copyTermModalState.isOpen && activeUser && (
          <SalinDataSemesterModal
            isOpen={copyTermModalState.isOpen}
            onClose={() => setCopyTermModalState({ isOpen: false, initialModule: null })}
            activeYear={activeYear}
            activeSemester={activeSemester}
            initialModule={copyTermModalState.initialModule}
            npsn={profile.npsn}
            updatedBy={activeUser.name}
            showToast={showToast}
            onCopiedSuccess={(copiedYear, copiedSemester) => {
              activeYearRef.current = copiedYear;
              activeSemesterRef.current = copiedSemester;
              handleFilterChange(copiedYear, copiedSemester, activeClassRef.current);
              handleRefreshStateAfterRestore();
            }}
          />
        )}
      </Suspense>

      {/* Google Sites Guide Modal */}
      {isGoogleSitesModalOpen && (
        <div className="fixed inset-0 z-[900] bg-slate-900/70 flex items-center justify-center p-4">
          <div className="bg-white max-w-lg w-full rounded-3xl p-6 shadow-2xl border-2 border-rose-200 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="font-display font-black text-lg text-slate-800 flex items-center gap-2">
                Panduan Pasang di Google Sites
              </h3>
              <button
                type="button"
                onClick={() => setIsGoogleSitesModalOpen(false)}
                className="w-8 h-8 rounded-xl bg-slate-100 hover:bg-rose-100 text-slate-600 hover:text-rose-600 flex items-center justify-center font-bold"
              >
                ✕
              </button>
            </div>
            <ol className="text-xs sm:text-sm text-slate-600 space-y-2 list-decimal list-inside leading-relaxed">
              <li>Buka <strong>Google Sites</strong> sekolah Anda, lalu pilih menu <strong>Sisipkan (Insert) &rarr; Sematkan (Embed)</strong>.</li>
              <li>Pilih tab <strong>Sematkan URL (Embed URL)</strong> atau salin URL aplikasi ini.</li>
              <li>Atur ukuran bingkai secara penuh agar tampilan responsif di HP, Tablet, maupun Laptop.</li>
              <li>Aplikasi SERBU 21 siap digunakan oleh seluruh guru, murid, dan wali murid!</li>
            </ol>
            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => setIsGoogleSitesModalOpen(false)}
                className="bg-rose-600 hover:bg-rose-700 text-white font-display font-extrabold px-5 py-2.5 rounded-2xl text-xs cursor-pointer shadow-xs"
              >
                Tutup Panduan
              </button>
            </div>
          </div>
        </div>
      )}

      {/* If Not Logged In -> Show Login Screen */}
      {!activeUser ? (
        <LoginScreen
          profile={profile}
          teachers={teachers}
          students={students}
          onLoginSuccess={handleLoginSuccess}
          showToast={showToast}
          onOpenGoogleSitesGuide={() => setIsGoogleSitesModalOpen(true)}
          onLogoSecretClick={handleSecretLogoClick}
        />
      ) : (
        /* Main App Interface */
        <div
          className="flex flex-col min-h-screen"
          data-system-signature={_CREATOR_SIGNATURE_ENDI_DILANESA.raw}
        >
          <Header
            profile={profile}
            activeUser={activeUser}
            year={activeYear}
            semester={activeSemester}
            kelas={activeClass}
            onFilterChange={handleFilterChange}
            onToggleSidebar={() => setIsSidebarOpen(!isSidebarOpen)}
            onLogout={handleLogout}
            onOpenChangePassword={
              !isReadOnlyRole(activeUser.role) ? () => setIsChangePasswordModalOpen(true) : undefined
            }
            onOpenAdminProfile={
              !isReadOnlyRole(activeUser.role) && hasAdminMenuAccess(activeUser)
                ? () => setIsAdminProfileModalOpen(true)
                : undefined
            }
            activeExamStatus={activeExamStatus}
            onLogoSecretClick={handleSecretLogoClick}
            isExamActive={isExamActive}
            onOpenThemeStudio={
              activeUser.role !== 'siswa' && !isReadOnlyRole(activeUser.role)
                ? () => setActiveTab('tema-dinamis')
                : undefined
            }
            onToggleThemeMode={canUseDarkLightMode(activeUser) ? handleToggleDynamicThemeMode : undefined}
            onOpenChangelog={() => setIsChangelogModalOpen(true)}
            onSyncNotification={showToast}
          />

          <div className="max-w-[1600px] w-full mx-auto flex-1 flex flex-col lg:flex-row gap-6 p-4 sm:p-6">
            {!(activeUser?.role === 'siswa' && isExamActive && Boolean(activeExamStatus?.isRunning)) && (
              <Sidebar
                activeTab={activeTab}
                onSelectTab={setActiveTab}
                activeUser={activeUser}
                profile={profile}
                students={students}
                teachers={teachers}
                isOpen={isSidebarOpen}
                onOpenZoom={(url, title) => setZoomModal({ isOpen: true, url, title })}
                onOpenChangePassword={
                  !isReadOnlyRole(activeUser.role) ? () => setIsChangePasswordModalOpen(true) : undefined
                }
                onOpenAdminProfile={
                  !isReadOnlyRole(activeUser.role) && hasAdminMenuAccess(activeUser)
                    ? () => setIsAdminProfileModalOpen(true)
                    : undefined
                }
                activeExamStatus={activeExamStatus}
                onLogout={handleLogout}
                isExamActive={isExamActive}
                onOpenChangelog={() => setIsChangelogModalOpen(true)}
                onOpenCopyTermModal={
                  !isReadOnlyRole(activeUser.role) && activeUser.role !== 'siswa'
                    ? () => setCopyTermModalState({ isOpen: true, initialModule: null })
                    : undefined
                }
              />
            )}

            <main className="flex-1 min-w-0 space-y-6">
              {isReadOnlyRole(activeUser.role) && (
                <div className="bg-amber-50 dark:bg-amber-950/50 border border-amber-300 dark:border-amber-800 rounded-2xl p-3 flex flex-wrap items-center justify-between gap-2 text-amber-900 dark:text-amber-200 text-xs font-bold no-print shadow-xs">
                  <div className="flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-full bg-amber-500 animate-pulse shrink-0" />
                    <span>
                      {activeUser.role === 'guest'
                        ? 'Mode Tamu — Lihat Saja (Read-Only)'
                        : 'Mode Lihat Saja (Read-Only) — Orang Tua / Wali Murid'}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handleLogout}
                    className="px-3.5 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-extrabold shadow-2xs transition cursor-pointer"
                  >
                    Keluar / Kembali ke Login
                  </button>
                </div>
              )}
              <ModuleLoadErrorBoundary resetKey={`${activeTab}_${restoreTick}`}>
              <Suspense fallback={<TabLoadingFallback />}>
              <React.Fragment key={`restore_${restoreTick}`}>
              {/* Portal Siswa Khusus: Dashboard Cards, Alur Ujian (CBT & TKA), & Form Laporan 7 Kebiasaan */}
              {activeUser.role === 'siswa' &&
                (activeTab === 'dashboard' ||
                  activeTab === 'ujian' ||
                  activeTab === 'tes-tka-siswa' ||
                  activeTab === 'laporan-kebiasaan') && (
                  <StudentDashboard
                    activeUser={activeUser}
                    students={students}
                    subjects={subjects}
                    activeClass={activeClass}
                    activeYear={activeYear}
                    activeSemester={activeSemester}
                    profile={profile}
                    showToast={showToast}
                    onNavigateTab={setActiveTab}
                    initialTab={activeTab}
                    onExamStatusChange={setActiveExamStatus}
                    onExamActiveChange={setIsExamActive}
                  />
                )}

              {/* Tab 1: Beranda Sekolah (Khusus Guru / Admin / Kepsek / TU / Tamu) */}
              {activeUser.role !== 'siswa' && activeUser.role !== 'wali_murid' && activeTab === 'dashboard' && (
                <DashboardTab
                  profile={profile}
                  activeClass={activeClass}
                  activeYear={activeYear}
                  activeSemester={activeSemester}
                  students={students}
                  teachers={teachers}
                  attendanceRecords={attendanceRecords}
                  todayDate={todayStr}
                  kaldikDays={kaldikDays}
                  onNavigateTab={setActiveTab}
                  onOpenZoom={(url, title) => setZoomModal({ isOpen: true, url, title })}
                  onSelectClass={setActiveClass}
                  showToast={showToast}
                  isReadOnly={isReadOnlyRole(activeUser.role)}
                  activeUser={activeUser}
                  onTriggerSync={
                    isReadOnlyRole(activeUser.role)
                      ? undefined
                      : async () => {
                          const success = await syncAllLocalToCloud(activeUser?.name || 'admin');
                          if (success) {
                            showToast('Data berhasil disinkronkan ke Cloud Firestore!', 'success');
                          } else {
                            showToast('Sinkronisasi cloud gagal. Cek koneksi internet.', 'error');
                          }
                        }
                  }
                />
              )}

              {/* Tab 1.1: Profil Sekolah */}
              {!isReadOnlyRole(activeUser.role) && activeUser.role !== 'siswa' && activeTab === 'profil-sekolah' && (
                <ProfilSekolahTab
                  profile={profile}
                  onSaveProfile={handleSaveProfile}
                  showToast={showToast}
                  canManageCopyTerm
                  onOpenCopyTermModal={() => setCopyTermModalState({ isOpen: true, initialModule: null })}
                />
              )}

              {/* Tab 1.2: Guru */}
              {!isReadOnlyRole(activeUser.role) && activeUser.role !== 'siswa' && activeTab === 'guru' && (
                <GuruTab
                  teachers={teachers}
                  profile={profile}
                  onSaveTeachers={handleSaveTeachers}
                  onDeleteTeacher={handleDeleteTeacher}
                  showToast={showToast}
                  onOpenZoom={(url, title) => setZoomModal({ isOpen: true, url, title })}
                />
              )}

              {/* Tab 2.5: Dashboard Laporan 7 Kebiasaan Siswa (One-Time Fetch + Smart Polling 10 Menit) */}
              {activeUser.role !== 'siswa' && activeTab === 'laporan-kebiasaan' && (
                <DashboardKebiasaanTab
                  students={students}
                  teachers={teachers}
                  profile={profile}
                  activeClass={activeClass}
                  activeYear={activeYear}
                  activeSemester={activeSemester}
                  kaldikDays={kaldikDays}
                  activeUser={activeUser}
                  showToast={showToast}
                />
              )}

              {/* Tab 2.6: Catatan Masalah & Bimbingan Siswa (RBAC Ketat) */}
              {canAccessStudentIncidents(activeUser) && activeTab === 'laporan_catatan_siswa' && (
                <StudentIncidentsTab
                  activeUser={activeUser}
                  profile={profile}
                  students={students}
                  teachers={teachers}
                  activeYear={activeYear}
                  activeSemester={activeSemester}
                  activeClass={activeClass}
                  showToast={showToast}
                />
              )}

              {/* Tab 1.3: Rombel */}
              {!isReadOnlyRole(activeUser.role) && activeUser.role !== 'siswa' && activeTab === 'rombel' && (
                <RombelTab
                  activeClass={activeClass}
                  onSelectClass={setActiveClass}
                  students={students}
                  teachers={teachers}
                  onNavigateTab={setActiveTab}
                />
              )}

              {/* Tab 2.1: Siswa, Akun, Barcode & Verifikasi Siswa Inklusi */}
              {!isReadOnlyRole(activeUser.role) && activeUser.role !== 'siswa' && (activeTab === 'siswa' || activeTab === 'verifikasi-inklusi') && (
                <SiswaTab
                  students={students}
                  onSaveStudents={handleSaveStudents}
                  profile={profile}
                  activeClass={activeClass}
                  activeYear={activeYear}
                  attendanceRecords={attendanceRecords}
                  liveTodayStr={liveTodayStr}
                  showToast={showToast}
                  onOpenZoom={(url, title) => setZoomModal({ isOpen: true, url, title })}
                  onSelectClass={setActiveClass}
                  initialSubTab={activeTab === 'verifikasi-inklusi' ? 'inklusi' : 'daftar'}
                  onOpenKartuPelajar={() => setActiveTab('kartu-pelajar')}
                />
              )}

              {/* Tab 2.1b: Cetak Kartu Pelajar CR80 */}
              {!isReadOnlyRole(activeUser.role) && activeUser.role !== 'siswa' && activeTab === 'kartu-pelajar' && (
                <KartuPelajarTab
                  students={students}
                  profile={profile}
                  activeUser={activeUser}
                  activeClass={activeClass}
                  activeYear={activeYear}
                  showToast={showToast}
                  onSaveStudents={handleSaveStudents}
                />
              )}

              {/* Tab 2.2: Scan Absensi Barcode */}
              {!isReadOnlyRole(activeUser.role) && activeUser.role !== 'siswa' && activeTab === 'absensi' && (
                <AbsensiTab
                  students={students}
                  activeClass={activeClass}
                  attendanceRecords={attendanceRecords}
                  selectedDate={selectedAttendanceDate}
                  onChangeDate={setSelectedAttendanceDate}
                  liveTodayStr={liveTodayStr}
                  onRecordSingleAttendance={handleRecordSingleAttendance}
                  onSaveBatchAttendance={handleSaveBatchAttendance}
                  onDeleteAttendanceRecords={handleDeleteAttendanceRecords}
                  kaldikDays={kaldikDays}
                  onOpenCalendarForDate={handleOpenCalendarForDate}
                  onNavigateTab={setActiveTab}
                  showToast={showToast}
                  onOpenZoom={(url, title) => setZoomModal({ isOpen: true, url, title })}
                  activeUser={activeUser}
                  schoolNpsn={profile.npsn}
                  onSaveStudents={handleSaveStudents}
                  onRefreshAttendanceDate={handleRefreshAttendanceByDate}
                />
              )}

              {/* Tab 2.3: Kalender */}
              {!isReadOnlyRole(activeUser.role) && activeUser.role !== 'siswa' && activeTab === 'kalender' && (
                <KalenderTab
                  students={students}
                  activeClass={activeClass}
                  activeYear={activeYear}
                  activeSemester={activeSemester}
                  attendanceRecords={attendanceRecords}
                  selectedDateProp={selectedCalendarDate}
                  onChangeSelectedDate={setSelectedCalendarDate}
                  liveTodayStr={liveTodayStr}
                  onDeleteAttendanceRecords={handleDeleteAttendanceRecords}
                  onOpenAttendanceForDate={handleOpenAttendanceForDate}
                  kaldikDays={kaldikDays}
                  onSaveKaldik={handleSaveKaldik}
                  onOpenCustomModal={() => setIsCustomHolidayOpen(true)}
                  onNavigateTab={setActiveTab}
                  showToast={showToast}
                />
              )}

              {/* Tab 2.4: Laporan Kehadiran */}
              {activeUser.role !== 'siswa' && activeUser.role !== 'wali_murid' && activeTab === 'laporan-absensi' && (
                <LaporanAbsensiTab
                  students={students}
                  teachers={teachers}
                  profile={profile}
                  activeClass={activeClass}
                  activeYear={activeYear}
                  activeSemester={activeSemester}
                  attendanceRecords={attendanceRecords}
                  kaldikDays={kaldikDays}
                  onOpenMonthlyModal={(ym) => setMonthlyModalYm(ym)}
                  onNavigateTab={setActiveTab}
                  showToast={showToast}
                  onOpenZoom={(url, title) => setZoomModal({ isOpen: true, url, title })}
                  isReadOnly={isReadOnlyRole(activeUser.role)}
                  onRefreshAttendanceDate={handleRefreshAttendanceByDate}
                />
              )}

              {/* Tab 2.7: Input Ketidakhadiran Manual (e-Rapor) */}
              {activeUser.role !== 'siswa' && activeUser.role !== 'wali_murid' && activeTab === 'input-ketidakhadiran-manual' && (
                <InputKetidakhadiranManualTab
                  students={students}
                  profile={profile}
                  activeClass={activeClass}
                  activeYear={activeYear}
                  activeSemester={activeSemester}
                  attendanceRecords={attendanceRecords}
                  activeUser={activeUser}
                  showToast={showToast}
                />
              )}

              {/* Tab 3: Kurikulum (CP, TP, KKTP, Ekskul, Kokurikuler) */}
              {activeUser.role !== 'siswa' &&
                activeUser.role !== 'wali_murid' &&
                (activeTab === 'cp' ||
                  activeTab === 'tp' ||
                  activeTab === 'kktp' ||
                  (!isReadOnlyRole(activeUser.role) &&
                    (activeTab === 'ekskul' || activeTab === 'kokurikuler'))) && (
                <KurikulumTabs
                  subType={activeTab}
                  subjects={subjects}
                  teachers={teachers}
                  isReadOnly={isReadOnlyRole(activeUser.role)}
                  onUpdateSubjects={
                    isReadOnlyRole(activeUser.role)
                      ? undefined
                      : (updated, targetClass) => {
                          const cls = targetClass || activeClass;
                          saveStoredSubjectsForClass(cls, updated, activeYear, activeSemester);
                          if (getGradeNumberFromClass(cls) === getGradeNumberFromClass(activeClass)) {
                            setSubjects(getStoredSubjectsForClass(activeClass, activeYear, activeSemester));
                          }
                        }
                  }
                  activeClass={activeClass}
                  activeYear={activeYear}
                  activeSemester={activeSemester}
                  profile={profile}
                  activeUser={activeUser}
                  students={students}
                  showToast={showToast}
                />
              )}

              {/* Tab 4.1: Penilaian & Remedial (Sumatif AS, Rem, ASTS, ASAS) */}
              {!isReadOnlyRole(activeUser.role) && activeUser.role !== 'siswa' && activeTab === 'penilaian' && (
                <PenilaianTab
                  subjects={subjects}
                  students={students}
                  activeClass={activeClass}
                  activeYear={activeYear}
                  activeSemester={activeSemester}
                  showToast={showToast}
                  onOpenZoom={(url, title) => setZoomModal({ isOpen: true, url, title })}
                />
              )}

              {/* Tab 4.1b: Penilaian Ekstrakurikuler */}
              {!isReadOnlyRole(activeUser.role) && activeUser.role !== 'siswa' && activeTab === 'penilaian-ekskul' && (
                <PenilaianEkskulTab
                  students={students}
                  activeYear={activeYear}
                  activeSemester={activeSemester}
                  showToast={showToast}
                  onOpenZoom={(url, title) => setZoomModal({ isOpen: true, url, title })}
                />
              )}

              {/* Tab 4.1c: Input Nilai Akhir Rapor */}
              {!isReadOnlyRole(activeUser.role) && activeUser.role !== 'siswa' && activeTab === 'input-nilai-akhir' && (
                <InputNilaiAkhirTab
                  profile={profile}
                  students={students}
                  subjects={subjects}
                  activeClass={activeClass}
                  activeYear={activeYear}
                  activeSemester={activeSemester}
                  activeUser={activeUser}
                  showToast={showToast}
                />
              )}

              {/* Tab 4.2: Catatan Wali */}
              {!isReadOnlyRole(activeUser.role) && activeUser.role !== 'siswa' && activeTab === 'catatan' && (
                <CatatanWaliTab
                  students={students}
                  subjects={subjects}
                  activeClass={activeClass}
                  activeYear={activeYear}
                  activeSemester={activeSemester}
                  showToast={showToast}
                  onOpenZoom={(url, title) => setZoomModal({ isOpen: true, url, title })}
                />
              )}

              {/* Tab 4.3: Leger & Analisis Soal (Tab Menu Terpadu) */}
              {!isReadOnlyRole(activeUser.role) && activeUser.role !== 'siswa' && (activeTab === 'leger' || activeTab === 'analisis-soal') && (
                <LegerAnalisisTab
                  activeUser={activeUser}
                  profile={profile}
                  subjects={subjects}
                  students={students}
                  teachers={teachers}
                  activeClass={activeClass}
                  activeYear={activeYear}
                  activeSemester={activeSemester}
                  showToast={showToast}
                  onOpenZoom={(url, title) => setZoomModal({ isOpen: true, url, title })}
                  initialSubTab={activeTab === 'analisis-soal' ? 'analisis' : 'leger'}
                />
              )}

              {/* Tab 4.4: CBT Exam (Bank Soal & Pengaturan untuk Guru/Admin) */}
              {!isReadOnlyRole(activeUser.role) && activeUser.role !== 'siswa' && (activeTab === 'ujian' || activeTab === 'pengaturan-cbt') && (
                <CBTTab
                  activeUser={activeUser}
                  activeClass={activeClass}
                  students={students}
                  teachers={teachers}
                  profile={profile}
                  activeYear={activeYear}
                  activeSemester={activeSemester}
                  subjects={subjects}
                  requestedSubTab={activeTab === 'pengaturan-cbt' ? 'pengaturan' : 'bank-soal'}
                  onNavigateTab={setActiveTab}
                  onUpdateSubjects={(updated, targetClass) => {
                    const cls = targetClass || activeClass;
                    saveStoredSubjectsForClass(cls, updated, activeYear, activeSemester);
                    if (getGradeNumberFromClass(cls) === getGradeNumberFromClass(activeClass)) {
                      setSubjects(getStoredSubjectsForClass(activeClass, activeYear, activeSemester));
                    }
                    const allByClass = getStoredSubjectsByClass(activeYear, activeSemester);
                    saveBatchCpTpRegulerToCloud({
                      subjectsByClass: allByClass,
                      affectedGrades: [getGradeNumberFromClass(cls)],
                      year: activeYear,
                      semester: activeSemester,
                      updatedBy: activeUser?.name || 'admin',
                      npsn: profile.npsn,
                    }).catch((err) => {
                      showToast(
                        `Gagal menyinkronkan CP & TP ke Firestore: ${formatFirebaseTechnicalError(err).display}`,
                        'error'
                      );
                    });
                  }}
                  showToast={showToast}
                />
              )}

              {/* Tab 4.6: e-Rapor Merdeka */}
              {activeUser.role !== 'guest' && activeTab === 'rapor' && (
                <ERaporTab
                  profile={profile}
                  students={students}
                  teachers={teachers}
                  subjects={subjects}
                  activeClass={activeClass}
                  activeYear={activeYear}
                  activeSemester={activeSemester}
                  attendanceRecords={attendanceRecords}
                  activeUser={activeUser}
                  onSaveProfile={handleSaveProfile}
                  showToast={showToast}
                />
              )}

              {/* Tab 4.7: Buku Induk Siswa Berkelanjutan */}
              {!isReadOnlyRole(activeUser.role) && activeUser.role !== 'siswa' && activeTab === 'buku-induk' && (
                <BukuIndukTab
                  profile={profile}
                  students={students}
                  teachers={teachers}
                  subjects={subjects}
                  attendanceRecords={attendanceRecords}
                  activeClass={activeClass}
                  activeYear={activeYear}
                  activeSemester={activeSemester}
                  activeUser={activeUser}
                  showToast={showToast}
                />
              )}

              {/* Tab 4.8: Manajemen ASAJ, Rekapitulasi, SKL & Ijazah / Pengumuman Siswa */}
              {activeUser.role !== 'guest' && activeTab === 'manajemen-asaj' && (
                <ManajemenASAJTab
                  activeUser={activeUser}
                  profile={profile}
                  students={students}
                  activeYear={activeYear}
                  showToast={showToast}
                />
              )}

              {/* Tab 4.9: Portal Alumni & Arsip Lulusan */}
              {!isReadOnlyRole(activeUser.role) && activeUser.role !== 'siswa' && activeTab === 'portal-alumni' && (
                <PortalAlumniTab
                  activeUser={activeUser}
                  profile={profile}
                  students={students}
                  activeYear={activeYear}
                  showToast={showToast}
                />
              )}

              {/* Tab 4.10: Perpustakaan Digital & Literasi */}
              {!isReadOnlyRole(activeUser.role) && activeTab === 'perpustakaan' && (
                <PerpustakaanTab
                  activeUser={activeUser}
                  profile={profile}
                  students={students}
                  activeClass={activeClass}
                  showToast={showToast}
                  onOpenZoom={(url, title) => setZoomModal({ isOpen: true, url, title })}
                  onNavigateTab={setActiveTab}
                />
              )}

              {/* Tab 3.6: Bank Media Ajar PPT */}
              {activeUser.role !== 'wali_murid' && activeTab === 'media-ajar' && (
                <MediaAjarTab
                  activeUser={activeUser}
                  students={students}
                  profile={profile}
                  showToast={showToast}
                />
              )}

              {activeUser.role !== 'siswa' && activeUser.role !== 'wali_murid' && activeTab === 'administrasi-pembelajaran' && (
                <AdministrasiPembelajaranTab
                  activeUser={activeUser}
                  profile={profile}
                  teachers={teachers}
                  students={students}
                  attendanceRecords={attendanceRecords}
                  subjects={subjects}
                  activeYear={activeYear}
                  activeSemester={activeSemester}
                  activeClass={activeClass}
                  showToast={showToast}
                  onUpdateSchoolProfile={
                    isReadOnlyRole(activeUser.role)
                      ? undefined
                      : (updated) => handleSaveProfile({ ...profile, ...updated })
                  }
                />
              )}

              {/* Tab 5: Modul TKA (Siswa TKA, CP & TP TKA, Bank Soal TKA, Pengaturan TKA, Setting TKA, Analisis Soal TKA) */}
              {activeUser.role !== 'siswa' &&
                activeUser.role !== 'guest' &&
                (activeTab === 'siswa-tka' ||
                  activeTab === 'cp-tp-tka' ||
                  activeTab === 'bank-soal-tka' ||
                  activeTab === 'pengaturan-tka' ||
                  (activeTab === 'setting-tka' && canAccessSettingTka(activeUser, teachers)) ||
                  activeTab === 'analisis-tka' ||
                  activeTab === 'hasil-tka' ||
                  activeTab === 'tes-tka-siswa') &&
                (activeUser.role !== 'wali_murid' ||
                  activeTab === 'hasil-tka' ||
                  activeTab === 'analisis-tka') && (
                <TKATabs
                  subType={activeTab}
                  students={students}
                  teachers={teachers}
                  attendanceRecords={attendanceRecords}
                  profile={profile}
                  activeYear={activeYear}
                  activeSemester={activeSemester}
                  activeUser={activeUser}
                  showToast={showToast}
                  onOpenZoom={(url, title) => setZoomModal({ isOpen: true, url, title })}
                  onSaveStudents={isReadOnlyRole(activeUser.role) ? undefined : handleSaveStudents}
                />
              )}
              </React.Fragment>

              {/* Tab 6: 2 Logo & Backup Data */}
              {!isReadOnlyRole(activeUser.role) && activeUser.role !== 'siswa' && activeTab === 'backup' && (
                <BackupTab
                  profile={profile}
                  students={students}
                  teachers={teachers}
                  activeUser={activeUser}
                  onSaveProfile={handleSaveProfile}
                  showToast={showToast}
                  onResetAll={handleResetAll}
                  activeUserName={activeUser.name}
                  onBackupRestored={handleRefreshStateAfterRestore}
                  isAdmin={hasAdminMenuAccess(activeUser)}
                  allowResetAdmin={activeUser.role === 'admin'}
                  onOpenChangePassword={() => setIsChangePasswordModalOpen(true)}
                  onNavigateTab={setActiveTab}
                  onToggleThemeMode={canUseDarkLightMode(activeUser) ? handleToggleDynamicThemeMode : undefined}
                  onOpenCopyTermModal={() => setCopyTermModalState({ isOpen: true, initialModule: null })}
                />
              )}

              {/* Tab Tema Dinamis Berbasis Wallpaper */}
              {activeUser.role !== 'siswa' && !isReadOnlyRole(activeUser.role) && activeTab === 'tema-dinamis' && (
                <DynamicThemeStudio
                  profile={profile}
                  activeUser={activeUser}
                  onSaveProfile={handleSaveProfile}
                  showToast={showToast}
                />
              )}

              {/* Tab Inventaris & Sarpras Digital QR */}
              {activeUser.role !== 'siswa' && !isReadOnlyRole(activeUser.role) && activeTab === 'inventaris-sarpras' && (
                <InventoryTab
                  activeUser={activeUser}
                  profile={profile}
                  showToast={showToast}
                  onOpenZoom={(url, title) => setZoomModal({ isOpen: true, url, title })}
                />
              )}

              {/* Tab Pustaka KKG Bersama (Lintas Sekolah) */}
              {activeUser.role !== 'siswa' && !isReadOnlyRole(activeUser.role) && activeTab === 'pustaka-kkg' && (
                <KkgLibraryTab
                  activeUser={activeUser}
                  profile={profile}
                  showToast={showToast}
                />
              )}

              {/* Tab Asisten AI SARAH (Khusus Guru & Admin - Dinonaktifkan Penuh untuk Tamu, Wali Murid, Asesor, & Pengawas) */}
              {activeUser.role !== 'siswa' &&
                !isReadOnlyRole(activeUser.role) &&
                canAccessSarahAssistant(activeUser) &&
                activeTab === 'asisten-sarah' && (
                <SarahAssistantTab
                  activeUser={activeUser}
                  profile={profile}
                  activeClass={activeClass}
                  subjects={subjects}
                  showToast={showToast}
                  onNavigateTab={setActiveTab}
                />
              )}

              {/* Tab Input Aktivitas & Kinerja + Menu Kepala Sekolah */}
              {((activeTab === 'input-aktivitas-kinerja' && canAccessWorkPerformance(activeUser)) ||
                ((activeTab === 'penilaian-perilaku' ||
                  activeTab === 'validasi-kinerja-kepsek' ||
                  activeTab === 'validasi-realisasi-renkin' ||
                  activeTab === 'rekap-capaian-tahunan') &&
                  canAccessBehaviorAssessment(activeUser))) && (
                <InputAktivitasKinerjaTab
                  key={activeTab}
                  activeUser={activeUser}
                  profile={profile}
                  teachers={teachers}
                  kaldikDays={kaldikDays}
                  showToast={showToast}
                  initialSubTab={
                    activeTab === 'penilaian-perilaku'
                      ? 'penilaian_perilaku'
                      : activeTab === 'validasi-kinerja-kepsek'
                      ? 'validasi_kinerja'
                      : activeTab === 'validasi-realisasi-renkin'
                      ? 'validasi_realisasi_renkin'
                      : activeTab === 'rekap-capaian-tahunan'
                      ? 'rekap_tahunan'
                      : 'aktivitas'
                  }
                />
              )}

              {/* Tab Super-Access Khusus Endi Soeprapto */}
              {activeTab === 'super-access-endi' && isEndiSoepraptoUser(activeUser) && activeUser.role !== 'siswa' && (
                <EndiSuperAccessPanel
                  activeUser={activeUser}
                  profile={profile}
                  students={students}
                  teachers={teachers}
                  onUpdateProfile={handleSaveProfile}
                  showToast={showToast}
                  onBackupRestored={handleRefreshStateAfterRestore}
                />
              )}
              </Suspense>
              </ModuleLoadErrorBoundary>
            </main>
          </div>

          {/* Widget Mengambang Tanya SARAH (Khusus Portal Siswa dengan Kunci Ujian CBT Otomatis) */}
          {activeUser.role === 'siswa' && !isExamActive && (
            <Suspense fallback={null}>
              <SarahStudentWidget
                activeUser={activeUser}
                students={students}
                subjects={subjects}
                profile={profile}
                activeExamStatus={activeExamStatus}
                showToast={showToast}
              />
            </Suspense>
          )}

          {/* Minimalist App Credit Footer with Interactive Version Button */}
          <footer className="mt-auto border-t border-slate-200/80 bg-white/85 py-3 px-4 no-print">
            <div className="max-w-[1600px] mx-auto flex flex-col sm:flex-row items-center justify-between gap-2.5">
              <p className="text-[11px] font-semibold text-slate-500 tracking-wide text-center sm:text-left">
                {SYSTEM_CREDIT_TEXT}
              </p>
              <button
                type="button"
                onClick={() => setIsChangelogModalOpen(true)}
                className="group inline-flex items-center gap-2 px-3 py-1 rounded-xl bg-slate-100 hover:bg-rose-50 border border-slate-200 hover:border-rose-300 text-xs font-semibold text-slate-600 hover:text-rose-700 transition cursor-pointer shadow-2xs active:scale-95"
              >
                <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0 group-hover:ring-3 group-hover:ring-emerald-100 transition-all" aria-hidden="true" />
                <Info className="w-3.5 h-3.5 text-slate-400 group-hover:text-rose-600 transition" />
                <span className="font-mono text-slate-800 group-hover:text-rose-700">
                  {APP_VERSION_FOOTER_TEXT}
                </span>
              </button>
            </div>
          </footer>

          {/* Changelog / Riwayat Pembaruan Modal Responsif */}
          {isChangelogModalOpen && (
            <Suspense fallback={null}>
              <ChangelogModal
                isOpen={isChangelogModalOpen}
                onClose={() => setIsChangelogModalOpen(false)}
              />
            </Suspense>
          )}
        </div>
      )}
      <OfflineIndicator />
    </div>
  );
}
