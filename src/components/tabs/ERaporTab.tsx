import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Printer,
  UserCheck,
  FileText,
  Info,
  FileDown,
  FileSpreadsheet,
  Sliders,
  BookOpen,
  Upload,
  X,
  CheckCircle2,
  Users,
  Calendar,
  CalendarDays,
  Edit3,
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
} from '../../types';
import {
  CLASSES_LIST,
  getStoredEkskulListForTerm,
  getStoredKaldik,
  getStoredReportNotesForTerm,
  getStoredSubjectsForClass,
} from '../../utils/storage';
import { areSubjectsEquivalent } from '../../utils/subjectNormalization';
import {
  extractSeniBudayaBranch,
  getGradeNumberFromClass,
  getSeniBudayaPreset,
} from '../../data/classCurriculumData';
import { LOGO_JAYA_RAYA_DEFAULT } from '../../data/defaultData';
import { getStoredPenilaianEkskul } from './PenilaianEkskulTab';
import { getCatatanWaliOtomatisByRank } from './CatatanWaliTab';
import {
  formatNipLabel,
  resolveKepalaSekolah,
  resolveWaliKelas,
} from '../../utils/teacherSync';
import { isDateInSemester, isSemesterOneLabel, makeTermSegment } from '../../utils/semesterUtils';
import {
  getEffectiveSubjectGrade,
  loadAllFinalGradesForClassFromCloud,
  subscribeToFinalGradeBundle,
} from '../../utils/finalGradeFirestore';
import {
  loadAllAssessmentsForClassFromCloud,
  subscribeToClassAssessmentsBundle,
} from '../../utils/assessmentFirestore';
import { isEndiSoepraptoUser } from '../../utils/sarahAttachments';
import { isUsableRealPhotoUrl } from '../../utils/faceRecognition';
import { isReligionSubject, matchesStudentReligion, normalizeAgama } from '../../utils/religionUtils';
import {
  InklusiCpTpItem,
  resolveAdaptiveCurriculumForStudent,
  subscribeToInklusiCurriculum,
} from '../../utils/inklusiCurriculumFirestore';
import {
  KOKURIKULER_EIGHT_DIMENSIONS,
  KokurikulerTermConfig,
  getStoredKokurikulerConfig,
  loadKokurikulerConfigFromCloud,
  subscribeToKokurikulerBundle,
} from '../../utils/kokurikulerStorage';
import {
  DEFAULT_INKLUSI_KKTP,
  InclusionKktpMap,
  KKTP_INKLUSI_UPDATED_EVENT,
  getStoredInclusionKktpMap,
} from '../../utils/kktpInklusiStorage';
import KKTPIntervalSimulator from '../KKTPIntervalSimulator';
import { syncRaporSemesterToBukuInduk } from '../../utils/bukuIndukFirestore';
import { APP_VERSION } from '../../utils/appVersion';
import {
  ManualAbsenMap,
  getManualTermEntryKey,
  getStoredManualAttendanceForTerm,
  saveStoredManualAttendanceForTerm,
} from './InputKetidakhadiranManualTab';
import { IMMUTABLE_BUNDLE_IDS, subscribeToBundledDoc } from '../../utils/immutableStorage';
import {
  SCHOOL_IDENTITY_DEFAULTS,
  StudentRaporBundleItem,
  StudentRaporSubjectRow,
  buildDapodikPreviewRows,
  downloadERaporNilaiPdf,
  downloadRaporDepanPdf,
  exportDapodikFilledExcel,
} from '../../utils/raporExportHelpers';
import { RaporPaperSheet } from '../RaporPaperSheet';
import {
  RAPOR_TEMPLATE_UPDATED_EVENT,
  RAPOR_WATERMARK_CHANGED_EVENT,
  RaporWatermarkMode,
  compressWatermarkImageFile,
  getStoredCustomRaporWatermarkUrl,
  getStoredRaporTemplateSettings,
  getStoredRaporWatermarkMode,
  resolveEffectiveWatermarkUrl,
  saveStoredRaporTemplateSettings,
  setStoredCustomRaporWatermarkUrl,
  setStoredRaporWatermarkMode,
} from '../../utils/raporWatermark';
import { CertificateModuleTab } from './CertificateModuleTab';
import { getDoc } from 'firebase/firestore';
import { tenantDoc } from '../../utils/firebase';
import { subscribeToAkademikMetaBundle } from '../../utils/akademikMetaFirestore';
import { subscribeToCpTpRegulerCollection } from '../../utils/cpTpRegulerFirestore';
import {
  SumatifTpDocPayload,
  loadSumatifTpFromCloud,
} from '../../utils/sumatifTpFirestore';
import {
  MerdekaPrintMode,
  buildMerdekaRaporModel,
} from '../../utils/merdekaRaporBuilder';
import { MerdekaRingkasanPage } from '../rapor/MerdekaRingkasanPage';
import {
  MerdekaLaporanHasilPage,
  getMerdekaLaporanPageCount,
} from '../rapor/MerdekaLaporanHasilPage';

interface Props {
  profile: SchoolProfile;
  students: Student[];
  teachers: Teacher[];
  subjects?: Subject[];
  activeClass: string;
  activeYear: string;
  activeSemester: string;
  attendanceRecords?: Record<string, AttendanceRecord>;
  activeUser?: ActiveUser;
  onSaveProfile?: (profile: SchoolProfile) => void;
  showToast: (msg: string, type?: 'success' | 'error') => void;
}

export const ERaporTab: React.FC<Props> = ({
  profile,
  students,
  teachers,
  subjects,
  activeClass,
  activeYear,
  activeSemester,
  attendanceRecords = {},
  activeUser,
  onSaveProfile,
  showToast,
}) => {
  const isWali = activeUser?.role === 'wali_murid';
  const isReadOnly = isReadOnlyRole(activeUser?.role);

  const [selectedClass, setSelectedClass] = useState<string>(activeClass);
  const [selectedSemester, setSelectedSemester] = useState<string>(activeSemester);

  useEffect(() => {
    setSelectedClass(activeClass);
  }, [activeClass]);

  useEffect(() => {
    setSelectedSemester(activeSemester);
  }, [activeSemester]);

  const filteredStudents = useMemo(
    () =>
      students
        .filter((s) => s.kelas === selectedClass)
        .sort((a, b) => (a.nama || '').localeCompare(b.nama || '', 'id', { sensitivity: 'base' })),
    [students, selectedClass]
  );

  const activeTermSeg = useMemo(
    () => makeTermSegment(activeYear, selectedSemester),
    [activeYear, selectedSemester]
  );

  const [submenu, setSubmenu] = useState<'nilai' | 'depan' | 'sertifikat'>('nilai');
  const [printMode, setPrintMode] = useState<MerdekaPrintMode>(() =>
    getStoredRaporTemplateSettings(makeTermSegment(activeYear, activeSemester)).printMode
  );
  const [selectedStudentId, setSelectedStudentId] = useState<string>(() => {
    if (isWali && activeUser?.studentData?.id) return activeUser.studentData.id;
    return filteredStudents[0]?.id || '';
  });
  const [printScope, setPrintScope] = useState<'single' | 'rombel'>('single');
  const [paperSize, setPaperSize] = useState<'A4' | 'F4'>(() =>
    getStoredRaporTemplateSettings(makeTermSegment(activeYear, activeSemester)).paperSize
  );
  const [watermarkMode, setWatermarkMode] = useState<RaporWatermarkMode>(() =>
    getStoredRaporWatermarkMode()
  );
  const [customWatermarkUrl, setCustomWatermarkUrl] = useState<string>(() =>
    getStoredCustomRaporWatermarkUrl()
  );
  const watermarkInputRef = useRef<HTMLInputElement>(null);
  const [withKop, setWithKop] = useState<boolean>(() =>
    getStoredRaporTemplateSettings(makeTermSegment(activeYear, activeSemester)).withKop
  );
  const [showSimulator, setShowSimulator] = useState(false);
  const [finalGradeSyncTick, setFinalGradeSyncTick] = useState(0);
  const [inklusiItems, setInklusiItems] = useState<InklusiCpTpItem[]>([]);
  const [inclusionKktpMap, setInclusionKktpMap] = useState<InclusionKktpMap>(() =>
    getStoredInclusionKktpMap(activeYear, selectedSemester)
  );
  const [kokurikulerConfig, setKokurikulerConfig] = useState<KokurikulerTermConfig>(() =>
    getStoredKokurikulerConfig(activeYear, selectedSemester, selectedClass)
  );
  const [sumatifTpDocsBySubjectKey, setSumatifTpDocsBySubjectKey] = useState<
    Record<string, SumatifTpDocPayload | null>
  >({});
  const [isSyncingBukuInduk, setIsSyncingBukuInduk] = useState(false);
  const [isDownloadingPdf, setIsDownloadingPdf] = useState(false);
  const [failedCoverPhotoIds, setFailedCoverPhotoIds] = useState<Record<string, boolean>>({});

  useEffect(() => {
    setInclusionKktpMap(getStoredInclusionKktpMap(activeYear, selectedSemester));
    const syncInklusiKktp = () =>
      setInclusionKktpMap(getStoredInclusionKktpMap(activeYear, selectedSemester));
    window.addEventListener(KKTP_INKLUSI_UPDATED_EVENT, syncInklusiKktp);
    window.addEventListener('storage', syncInklusiKktp);
    return () => {
      window.removeEventListener(KKTP_INKLUSI_UPDATED_EVENT, syncInklusiKktp);
      window.removeEventListener('storage', syncInklusiKktp);
    };
  }, [activeYear, selectedSemester]);

  useEffect(() => {
    const syncTemplateState = () => {
      const tpl = getStoredRaporTemplateSettings(activeTermSeg);
      setPaperSize(tpl.paperSize);
      setWithKop(tpl.withKop);
      setPrintMode(tpl.printMode);
    };
    syncTemplateState();
    window.addEventListener(RAPOR_TEMPLATE_UPDATED_EVENT, syncTemplateState);
    return () => {
      window.removeEventListener(RAPOR_TEMPLATE_UPDATED_EVENT, syncTemplateState);
    };
  }, [activeTermSeg]);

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

  // Otoritas Pengaturan Tanggal Rapor: Administrator & Endi Soeprapto
  const isSemester1 = isSemesterOneLabel(selectedSemester);
  const canEditTanggalRapor = Boolean(
    !isReadOnly &&
      activeUser &&
      (activeUser.role === 'admin' ||
        hasAdminMenuAccess(activeUser) ||
        isEndiSoepraptoUser(activeUser))
  );

  const [isDateModalOpen, setIsDateModalOpen] = useState(false);
  const [tempSem1Date, setTempSem1Date] = useState<string>(
    profile.raporTanggalSemester1 || profile.raporTanggal || '18 Desember 2026'
  );
  const [tempSem2Date, setTempSem2Date] = useState<string>(
    profile.raporTanggalSemester2 || profile.raporTanggal || '20 Juni 2026'
  );
  const [editablePrintDate, setEditablePrintDate] = useState<string>(() => {
    const sem1 = isSemesterOneLabel(activeSemester);
    return (
      (sem1 ? profile.raporTanggalSemester1 : profile.raporTanggalSemester2) ||
      profile.raporTanggal ||
      (sem1 ? '18 Desember 2026' : '20 Juni 2026')
    );
  });

  useEffect(() => {
    if (profile.raporTanggalSemester1) setTempSem1Date(profile.raporTanggalSemester1);
    if (profile.raporTanggalSemester2) setTempSem2Date(profile.raporTanggalSemester2);
  }, [profile.raporTanggalSemester1, profile.raporTanggalSemester2]);

  useEffect(() => {
    const nextDefault =
      (isSemester1 ? profile.raporTanggalSemester1 : profile.raporTanggalSemester2) ||
      profile.raporTanggal ||
      (isSemester1 ? '18 Desember 2026' : '20 Juni 2026');
    setEditablePrintDate(nextDefault);
  }, [isSemester1, profile.raporTanggalSemester1, profile.raporTanggalSemester2, profile.raporTanggal]);

  // Modal Dapodik
  const [isDapodikModalOpen, setIsDapodikModalOpen] = useState(false);
  const [dapodikTemplateFile, setDapodikTemplateFile] = useState<File | null>(null);
  const [isExportingDapodik, setIsExportingDapodik] = useState(false);
  const dapodikInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let active = true;
    const bump = () => {
      if (active) setFinalGradeSyncTick((t) => t + 1);
    };

    void Promise.all([
      loadAllFinalGradesForClassFromCloud(activeYear, selectedSemester, selectedClass, profile.npsn),
      loadAllAssessmentsForClassFromCloud(activeYear, selectedSemester, selectedClass, profile.npsn),
    ]).then(() => {
      bump();
    });

    const unsubGrades = subscribeToFinalGradeBundle({
      academicYear: activeYear,
      semester: selectedSemester,
      className: selectedClass,
      npsn: profile.npsn,
      onUpdate: () => bump(),
    });

    const unsubAssessments = subscribeToClassAssessmentsBundle({
      academicYear: activeYear,
      semester: selectedSemester,
      className: selectedClass,
      npsn: profile.npsn,
      onUpdate: () => bump(),
    });

    const termKey = getManualTermEntryKey(selectedClass, activeYear, selectedSemester);
    const unsubAttendance = subscribeToBundledDoc<{ manualByTerm?: Record<string, ManualAbsenMap> }>({
      bundleId: IMMUTABLE_BUNDLE_IDS.ATTENDANCE,
      npsn: profile.npsn,
      onData: (bundleData) => {
        if (!active) return;
        const cloudTermMap = bundleData?.manualByTerm?.[termKey];
        if (cloudTermMap && typeof cloudTermMap === 'object' && !Array.isArray(cloudTermMap)) {
          saveStoredManualAttendanceForTerm(selectedClass, activeYear, selectedSemester, cloudTermMap);
          bump();
        }
      },
    });

    const legacyBundleKey = `attendance_${selectedClass.replace(/\s+/g, '_')}_${activeYear.replace(/[\/\\]/g, '-')}_${selectedSemester.replace(/\s+/g, '_')}`;
    void getDoc(tenantDoc('bundled', legacyBundleKey, profile.npsn))
      .then((snap) => {
        if (!active || !snap.exists()) return;
        const cloudData = snap.data()?.dataMap;
        if (cloudData && typeof cloudData === 'object' && !Array.isArray(cloudData) && Object.keys(cloudData).length > 0) {
          const currentLocal = getStoredManualAttendanceForTerm(selectedClass, activeYear, selectedSemester);
          const merged: ManualAbsenMap = { ...cloudData, ...currentLocal };
          saveStoredManualAttendanceForTerm(selectedClass, activeYear, selectedSemester, merged);
          bump();
        }
      })
      .catch(() => {});

    const unsubAkademikMeta = subscribeToAkademikMetaBundle(profile.npsn, () => bump());
    const unsubCpTpReguler = subscribeToCpTpRegulerCollection(
      profile.npsn,
      () => bump(),
      activeYear,
      selectedSemester
    );

    const handleSyncEvent = () => bump();
    window.addEventListener('sekolahku-cloud-sync-updated', handleSyncEvent);
    window.addEventListener('sekolahku-akademik-meta-updated', handleSyncEvent);
    window.addEventListener('sekolahku-ekskul-list-updated', handleSyncEvent);

    return () => {
      active = false;
      unsubGrades();
      unsubAssessments();
      unsubAttendance();
      unsubAkademikMeta();
      unsubCpTpReguler();
      window.removeEventListener('sekolahku-cloud-sync-updated', handleSyncEvent);
      window.removeEventListener('sekolahku-akademik-meta-updated', handleSyncEvent);
      window.removeEventListener('sekolahku-ekskul-list-updated', handleSyncEvent);
    };
  }, [activeYear, selectedSemester, selectedClass, profile.npsn]);

  // Scoped listener CP & TP Inklusi (auto-unsubscribe saat keluar menu e-Rapor)
  useEffect(() => {
    const unsub = subscribeToInklusiCurriculum(
      (list) => setInklusiItems(list),
      () => {},
      profile.npsn
    );
    return () => unsub();
  }, [profile.npsn]);

  // Load 3 Dimensi Profil Lulusan Kokurikuler dari lokal & cloud (realtime)
  useEffect(() => {
    let active = true;
    setKokurikulerConfig(getStoredKokurikulerConfig(activeYear, selectedSemester, selectedClass));
    void loadKokurikulerConfigFromCloud(activeYear, selectedSemester, selectedClass, profile.npsn).then(
      (cfg) => {
        if (active) setKokurikulerConfig(cfg);
      }
    );
    const unsubKokur = subscribeToKokurikulerBundle({
      academicYear: activeYear,
      semester: selectedSemester,
      className: selectedClass,
      npsn: profile.npsn,
      onUpdate: (cfg) => {
        if (active) setKokurikulerConfig(cfg);
      },
    });
    return () => {
      active = false;
      unsubKokur();
    };
  }, [activeYear, selectedSemester, selectedClass, profile.npsn]);

  useEffect(() => {
    if (isWali && activeUser?.studentData?.id) {
      setSelectedStudentId(activeUser.studentData.id);
      setPrintScope('single');
      return;
    }
    if (filteredStudents.length > 0 && !filteredStudents.some((s) => s.id === selectedStudentId)) {
      setSelectedStudentId(filteredStudents[0].id);
    }
  }, [selectedClass, filteredStudents, selectedStudentId, isWali, activeUser]);

  const effectiveSubjects = useMemo(
    () => getStoredSubjectsForClass(selectedClass, activeYear, selectedSemester),
    [selectedClass, subjects, finalGradeSyncTick, activeYear, selectedSemester]
  );

  // Load data Penilaian Sumatif per TP dari Firestore / cache lokal untuk seluruh mapel kelas terpilih
  useEffect(() => {
    let active = true;
    if (effectiveSubjects.length === 0) {
      setSumatifTpDocsBySubjectKey({});
      return () => {
        active = false;
      };
    }

    const loadAllSumatifTp = async () => {
      const entries = await Promise.all(
        effectiveSubjects.map(async (sub) => {
          const key = sub.code || sub.id;
          let docData = await loadSumatifTpFromCloud(
            activeYear,
            selectedSemester,
            selectedClass,
            key,
            profile.npsn
          );
          if (!docData && sub.code && sub.id && sub.code !== sub.id) {
            docData = await loadSumatifTpFromCloud(
              activeYear,
              selectedSemester,
              selectedClass,
              sub.id,
              profile.npsn
            );
          }
          return { key, id: sub.id, code: sub.code, docData };
        })
      );
      if (!active) return;
      const nextMap: Record<string, SumatifTpDocPayload | null> = {};
      entries.forEach((entry) => {
        if (entry.key) nextMap[entry.key] = entry.docData;
        if (entry.id) nextMap[entry.id] = entry.docData;
        if (entry.code) nextMap[entry.code] = entry.docData;
      });
      setSumatifTpDocsBySubjectKey(nextMap);
    };

    void loadAllSumatifTp();
    return () => {
      active = false;
    };
  }, [activeYear, selectedSemester, selectedClass, profile.npsn, effectiveSubjects, finalGradeSyncTick]);

  const student = filteredStudents.find((s) => s.id === selectedStudentId) || filteredStudents[0];
  const wali = useMemo(() => resolveWaliKelas(teachers, selectedClass), [teachers, selectedClass]);
  const kepsek = useMemo(() => resolveKepalaSekolah(teachers, profile), [teachers, profile]);
  const notesMap = useMemo(
    () => getStoredReportNotesForTerm(activeYear, selectedSemester),
    [activeYear, selectedSemester, finalGradeSyncTick]
  );
  const kaldikDays = useMemo(() => getStoredKaldik(), [finalGradeSyncTick]);

  const getDefaultDecision = (kelas: string) => {
    if (kelas.startsWith('Kelas 6') || kelas.includes('6')) return 'Lulus ke Jenjang SMP';
    if (kelas.includes('1') || kelas.toUpperCase().includes(' I')) return 'Naik ke Kelas II (Dua)';
    if (kelas.includes('2') || kelas.toUpperCase().includes(' II')) return 'Naik ke Kelas III (Tiga)';
    if (kelas.includes('3') || kelas.toUpperCase().includes(' III')) return 'Naik ke Kelas IV (Empat)';
    if (kelas.includes('4') || kelas.toUpperCase().includes(' IV')) return 'Naik ke Kelas V (Lima)';
    if (kelas.includes('5') || kelas.toUpperCase().includes(' V')) return 'Naik ke Kelas VI (Enam)';
    return 'Lulus ke Jenjang SMP';
  };

  const getSubjectRowsForStudent = (targetStudent?: Student): StudentRaporSubjectRow[] => {
    if (!targetStudent) return [];
    const normalizedRel = normalizeAgama(targetStudent.agama) || 'Islam';
    const agamaLabel =
      normalizedRel === 'Kristen'
        ? 'Pendidikan Agama Kristen dan Budi Pekerti'
        : normalizedRel === 'Katolik'
        ? 'Pendidikan Agama Katolik dan Budi Pekerti'
        : normalizedRel === 'Buddha'
        ? 'Pendidikan Agama Buddha dan Budi Pekerti'
        : normalizedRel === 'Hindu'
        ? 'Pendidikan Agama Hindu dan Budi Pekerti'
        : normalizedRel === 'Konghucu'
        ? 'Pendidikan Agama Konghucu dan Budi Pekerti'
        : 'Pendidikan Agama Islam dan Budi Pekerti';

    const gradeNum = getGradeNumberFromClass(selectedClass);
    const seniSubject = effectiveSubjects.find(
      (s) =>
        (s.code || '').toUpperCase().startsWith('SENI') ||
        (s.name || '').toLowerCase().includes('seni dan budaya')
    );
    const seniBranch = extractSeniBudayaBranch(seniSubject?.name);
    const seniPreset = getSeniBudayaPreset(gradeNum, seniBranch);
    const seniDisplayName = seniSubject?.name || seniPreset.name;

    const agamaItem = {
      name: agamaLabel,
      cap: 'Menunjukkan pemahaman yang sangat baik dalam memahami makna nilai keagamaan serta berakhlak mulia.',
    };
    const pancasilaItem = {
      name: 'Pendidikan Pancasila',
      cap: 'Sangat baik dalam memahami hak dan kewajiban sebagai warga negara serta gotong royong di lingkungan sekolah.',
    };
    const bindoItem = {
      name: 'Bahasa Indonesia',
      cap: 'Sangat mahir dalam menyusun teks deskripsi, membaca pemahaman teks informatif, dan mengekspresikan gagasan.',
    };
    const mtkItem = {
      name: 'Matematika',
      cap: 'Menunjukkan kemampuan baik dalam operasi hitung bilangan serta pemecahan masalah bangun datar dan ruang.',
    };
    const ipasItem = {
      name: 'Ilmu Pengetahuan Alam dan Sosial (IPAS)',
      cap: 'Menunjukkan penguasaan sangat baik dalam memahami fenomena alam dan interaksi sosial masyarakat.',
    };
    const pjokItem = {
      name: 'Pendidikan Jasmani, Olahraga, dan Kesehatan (PJOK)',
      cap: 'Sangat baik dalam mempraktikkan gerak dasar manipulatif dan kerja sama dalam permainan.',
    };
    const seniItem = {
      name: seniDisplayName,
      cap: `Sangat kreatif dalam mengeksplorasi dan menyajikan karya ${seniBranch} sesuai capaian pembelajaran.`,
    };
    const bingItem = {
      name: 'Bahasa Inggris',
      cap: 'Mampu berkomunikasi menggunakan kalimat sederhana sehari-hari dengan lafal yang baik.',
    };
    const kkaItem = {
      name: 'Koding dan Kecerdasan Artifisial (KKA)',
      cap: 'Sangat baik dalam menerapkan berpikir komputasional, algoritma visual, dan etika Kecerdasan Artifisial.',
    };
    const plbjItem = {
      name: 'Muatan Lokal: Pendidikan Lingkungan dan Budaya Jakarta (PLBJ)',
      cap: 'Sangat menguasai materi pelestarian lingkungan kota Jakarta dan budaya Betawi.',
    };

    const hasBahasaInggrisInGrade = effectiveSubjects.some(
      (s) => (s.code || '').toUpperCase().startsWith('BING') || (s.name || '').toLowerCase().includes('inggris')
    );
    const hasKkaInGrade =
      gradeNum >= 5 ||
      effectiveSubjects.some(
        (s) => (s.code || '').toUpperCase().startsWith('KKA') || (s.name || '').toLowerCase().includes('koding')
      );

    // Susunan mata pelajaran per jenjang sesuai Kurikulum Merdeka / Permendikdasmen Nomor 13 Tahun 2025
    const baseList =
      gradeNum <= 2
        ? [agamaItem, pancasilaItem, bindoItem, mtkItem, pjokItem, seniItem, plbjItem]
        : gradeNum <= 4
        ? [
            agamaItem,
            pancasilaItem,
            bindoItem,
            mtkItem,
            ipasItem,
            seniItem,
            pjokItem,
            ...(hasBahasaInggrisInGrade ? [bingItem] : []),
            plbjItem,
          ]
        : [
            agamaItem,
            pancasilaItem,
            bindoItem,
            mtkItem,
            ipasItem,
            pjokItem,
            seniItem,
            bingItem,
            ...(hasKkaInGrade ? [kkaItem] : []),
            plbjItem,
          ];

    return baseList.map((item) => {
      let finalScore = 0;
      let dynamicCap = 'Belum ada nilai dan deskripsi capaian kompetensi untuk semester ini.';
      let gradeSource: 'final_grade' | 'regular' | 'none' = 'none';
      let isAdaptiveInklusi = false;
      let ambangKktp = 75;

      const matched = effectiveSubjects.find((s) => {
        if (item.name === agamaLabel) {
          return isReligionSubject(s) && matchesStudentReligion(targetStudent.agama, s);
        }
        if (isReligionSubject(s)) return false;
        return (
          areSubjectsEquivalent({ name: item.name }, s) ||
          s.name.toLowerCase().includes(item.name.toLowerCase()) ||
          item.name.toLowerCase().includes(s.name.toLowerCase()) ||
          (item.name.toLowerCase().includes('seni') &&
            ((s.code || '').toUpperCase().startsWith('SENI') ||
              s.name.toLowerCase().includes('seni'))) ||
          (item.name.includes('PLBJ') &&
            ((s.code || '').toUpperCase().startsWith('PLBJ') ||
              s.name.toLowerCase().includes('plbj') ||
              s.name.toLowerCase().includes('budaya jakarta'))) ||
          (item.name.includes('KKA') &&
            ((s.code || '').toUpperCase().startsWith('KKA') || s.name.toLowerCase().includes('koding')))
        );
      });

      const adaptive = resolveAdaptiveCurriculumForStudent({
        student: targetStudent,
        subject: matched || { name: item.name, kktp: 75 },
        className: selectedClass,
        semester: selectedSemester,
        inklusiItems,
        inclusionKktpMap,
        academicYear: activeYear,
      });

      const hasAdaptiveCpTp = adaptive.isInklusi && adaptive.matchedItems.length > 0;
      isAdaptiveInklusi = adaptive.isInklusi;
      ambangKktp = adaptive.ambangKktp;

      if (matched) {
        const eff = getEffectiveSubjectGrade(
          targetStudent.id,
          matched.id,
          selectedClass,
          activeYear,
          selectedSemester,
          matched,
          item.cap
        );
        finalScore = eff.finalScore;
        dynamicCap = eff.description;
        gradeSource = eff.source;
      }

      if (hasAdaptiveCpTp && finalScore > 0 && !dynamicCap.includes('Adaptif')) {
        dynamicCap = `[Program Adaptif PDBK • KKTP ${ambangKktp}] ${dynamicCap}`;
      }

      return {
        name: item.name,
        score: finalScore,
        cap: dynamicCap,
        source: gradeSource,
        isAdaptiveInklusi,
        hasAdaptiveCpTp,
        ambangKktp,
      };
    });
  };

  const getStudentEkskulsFor = (targetStudent?: Student) => {
    if (!targetStudent) return [];
    try {
      const ekskulList = getStoredEkskulListForTerm(activeYear, selectedSemester);
      const store = getStoredPenilaianEkskul(activeYear, selectedSemester);
      const results: Array<{ nama: string; predikat: string; keterangan: string }> = [];

      ekskulList.forEach((ek) => {
        const ratings = store[ek.id] || [];
        const studentRating = ratings.find((r) => r.studentId === targetStudent.id);
        const isEnrolled = ek.anggotaIds && ek.anggotaIds.includes(targetStudent.id);

        if (studentRating && studentRating.predikat) {
          results.push({
            nama: ek.nama,
            predikat: studentRating.predikat,
            keterangan:
              studentRating.keterangan ||
              `Menunjukkan keaktifan dan penguasaan teknik yang baik dalam kegiatan ${ek.nama}.`,
          });
        } else if (isEnrolled && activeYear === '2026/2027' && isSemesterOneLabel(selectedSemester)) {
          results.push({
            nama: ek.nama,
            predikat: 'Baik',
            keterangan: `Aktif mengikuti kegiatan ${ek.nama} dengan tertib dan berdisiplin tinggi.`,
          });
        }
      });
      return results;
    } catch {
      return [];
    }
  };

  const buildBundleForStudent = (targetStudent: Student, idxInClass: number): StudentRaporBundleItem => {
    const subs = getSubjectRowsForStudent(targetStudent);
    const ekskulList = getStudentEkskulsFor(targetStudent);
    const notes = notesMap[targetStudent.id];
    const hasScores = subs.some((s) => s.score > 0);
    const isInitialDefaultTerm = activeYear === '2026/2027' && isSemesterOneLabel(selectedSemester);

    const rawDecision =
      notes?.keputusanKenaikan ||
      (hasScores || isInitialDefaultTerm
        ? getDefaultDecision(selectedClass)
        : 'Menunggu pengisian penilaian semester ini');
    const keputusan = rawDecision.includes('VII') ? 'Lulus ke Jenjang SMP' : rawDecision;

    const manualAbsenMap = getStoredManualAttendanceForTerm(selectedClass, activeYear, selectedSemester);
    const manualItem = manualAbsenMap[targetStudent.id];
    const absenceStats = manualItem
      ? { S: Number(manualItem.sakit) || 0, I: Number(manualItem.izin) || 0, A: Number(manualItem.alpa) || 0 }
      : { S: 0, I: 0, A: 0 };
    if (!manualItem) {
      Object.values(attendanceRecords).forEach((rec) => {
        if (rec.studentId === targetStudent.id && isDateInSemester(rec.date, activeYear, selectedSemester)) {
          if (rec.status === 'S') absenceStats.S += 1;
          else if (rec.status === 'I') absenceStats.I += 1;
          else if (rec.status === 'A') absenceStats.A += 1;
        }
      });
    }

    const adaptiveMeta = resolveAdaptiveCurriculumForStudent({
      student: targetStudent,
      subject: effectiveSubjects[0],
      className: selectedClass,
      semester: selectedSemester,
      inklusiItems,
      inclusionKktpMap,
      academicYear: activeYear,
    });

    const classDefaultAmbang = effectiveSubjects[0]?.kktp || 76;
    let kktpAmbangEffective = classDefaultAmbang;
    if (adaptiveMeta.isInklusi) {
      const freq = new Map<number, number>();
      subs.forEach((s) => {
        const val = typeof s.ambangKktp === 'number' ? s.ambangKktp : DEFAULT_INKLUSI_KKTP;
        freq.set(val, (freq.get(val) || 0) + 1);
      });
      let bestVal = adaptiveMeta.ambangKktp || DEFAULT_INKLUSI_KKTP;
      let bestCount = -1;
      freq.forEach((cnt, val) => {
        if (cnt > bestCount) {
          bestCount = cnt;
          bestVal = val;
        }
      });
      kktpAmbangEffective = bestVal;
    }

    const catatanWali = notes?.catatanWali
      ? notes.catatanWali
      : hasScores
      ? getCatatanWaliOtomatisByRank(idxInClass >= 0 ? idxInClass + 1 : 1)
      : 'Belum ada catatan wali kelas untuk semester ini.';

    return {
      student: targetStudent,
      subjectsWithGrades: subs,
      ekskulList,
      absenceStats,
      catatanWali,
      keputusan,
      isInklusi: adaptiveMeta.isInklusi,
      jenisInklusi: adaptiveMeta.jenisInklusi,
      kktpAmbangEffective,
    };
  };

  const targetStudentsToRender = useMemo(() => {
    if (!isWali && printScope === 'rombel') return filteredStudents;
    return student ? [student] : [];
  }, [isWali, printScope, filteredStudents, student]);

  const renderedBundles = useMemo(
    () =>
      targetStudentsToRender.map((st) =>
        buildBundleForStudent(
          st,
          filteredStudents.findIndex((x) => x.id === st.id)
        )
      ),
    [
      targetStudentsToRender,
      filteredStudents,
      effectiveSubjects,
      selectedClass,
      activeYear,
      selectedSemester,
      finalGradeSyncTick,
      inklusiItems,
      inclusionKktpMap,
      attendanceRecords,
      notesMap,
    ]
  );

  const merdekaModels = useMemo(
    () =>
      targetStudentsToRender.map((st) =>
        buildMerdekaRaporModel({
          student: st,
          idxInClass: filteredStudents.findIndex((x) => x.id === st.id),
          profile,
          teachers,
          effectiveSubjects,
          activeClass: selectedClass,
          activeYear,
          activeSemester: selectedSemester,
          inklusiItems,
          inclusionKktpMap,
          kokurikulerConfig,
          attendanceRecords,
          sumatifTpDocsBySubjectKey,
          kaldikDays,
        })
      ),
    [
      targetStudentsToRender,
      filteredStudents,
      profile,
      teachers,
      effectiveSubjects,
      selectedClass,
      activeYear,
      selectedSemester,
      inklusiItems,
      inclusionKktpMap,
      kokurikulerConfig,
      attendanceRecords,
      sumatifTpDocsBySubjectKey,
      kaldikDays,
      finalGradeSyncTick,
      notesMap,
    ]
  );

  const primaryBundle = renderedBundles[0] || null;
  const primaryMerdekaModel = merdekaModels[0] || null;
  const hasAnySubjectScores = primaryMerdekaModel
    ? primaryMerdekaModel.hasAnyScore
    : primaryBundle
    ? primaryBundle.subjectsWithGrades.some((s) => s.score > 0)
    : false;
  const defaultKktpAmbang = effectiveSubjects[0]?.kktp || 76;

  const formattedPrintDate = new Date().toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

  const effectivePrintDate = useMemo(() => {
    const edited = editablePrintDate.trim();
    if (edited) return edited;
    const custom = isSemester1 ? profile.raporTanggalSemester1 : profile.raporTanggalSemester2;
    return custom || profile.raporTanggal || formattedPrintDate;
  }, [
    editablePrintDate,
    isSemester1,
    profile.raporTanggalSemester1,
    profile.raporTanggalSemester2,
    profile.raporTanggal,
    formattedPrintDate,
  ]);

  const handleSaveTanggalRapor = () => {
    if (!onSaveProfile) {
      showToast('Fungsi penyimpan profil sekolah tidak tersedia.', 'error');
      return;
    }
    const updated: SchoolProfile = {
      ...profile,
      raporTanggalSemester1: tempSem1Date.trim(),
      raporTanggalSemester2: tempSem2Date.trim(),
      raporTanggal: isSemester1 ? tempSem1Date.trim() : tempSem2Date.trim(),
    };
    onSaveProfile(updated);
    setEditablePrintDate(isSemester1 ? tempSem1Date.trim() : tempSem2Date.trim());
    showToast('Pengaturan tanggal pembagian rapor berhasil disimpan.', 'success');
    setIsDateModalOpen(false);
  };

  const handleDownloadPdf = async (chosenSize: 'A4' | 'F4') => {
    setIsDownloadingPdf(true);
    try {
      if (submenu === 'depan') {
        const fname = await downloadRaporDepanPdf({
          students: targetStudentsToRender,
          profile,
          kepsek,
          activeClass: selectedClass,
          paperSize: chosenSize,
          customPrintDate: effectivePrintDate,
          watermarkMode,
          watermarkUrl: effectiveWatermarkUrl,
        });
        showToast(
          `PDF ${fname || 'Rapor Depan 4 Lembar'} (${chosenSize}) berhasil diunduh.`,
          'success'
        );
      } else {
        const fname = await downloadERaporNilaiPdf({
          bundles: renderedBundles,
          profile,
          activeYear,
          activeSemester: selectedSemester,
          activeClass: selectedClass,
          kepsek,
          wali,
          teachers,
          paperSize: chosenSize,
          kokurikulerConfig,
          withKop,
          kktpAmbang: defaultKktpAmbang,
          customPrintDate: effectivePrintDate,
          watermarkMode,
          watermarkUrl: effectiveWatermarkUrl,
        });
        showToast(
          `PDF ${fname || 'e-Rapor Merdeka'} (${chosenSize}) berhasil diunduh.`,
          'success'
        );
      }
    } catch (err: any) {
      showToast(`Gagal mengunduh PDF rapor: ${err?.message || 'Terjadi kesalahan'}`, 'error');
    } finally {
      setIsDownloadingPdf(false);
    }
  };

  const handleSyncToBukuInduk = async () => {
    if (isReadOnly || targetStudentsToRender.length === 0) return;
    setIsSyncingBukuInduk(true);
    try {
      const results = await Promise.allSettled(
        targetStudentsToRender.map((st) =>
          syncRaporSemesterToBukuInduk({
            student: st,
            academicYear: activeYear,
            semester: selectedSemester,
            className: selectedClass,
            subjects: effectiveSubjects,
            attendanceRecords,
            npsn: profile.npsn,
          })
        )
      );
      const okCount = results.filter((r) => r.status === 'fulfilled' && r.value).length;
      showToast(
        `${okCount} dari ${targetStudentsToRender.length} data rapor semester ${selectedSemester} berhasil direkam ke Buku Induk Berkelanjutan.`,
        'success'
      );
    } catch (err: any) {
      showToast(`Gagal sinkronisasi ke Buku Induk: ${err?.message || ''}`, 'error');
    } finally {
      setIsSyncingBukuInduk(false);
    }
  };

  const dapodikPreviewRows = useMemo(
    () => buildDapodikPreviewRows(filteredStudents, getSubjectRowsForStudent),
    [filteredStudents, effectiveSubjects, selectedClass, activeYear, selectedSemester, finalGradeSyncTick, inklusiItems]
  );

  const handleRunDapodikExport = async () => {
    setIsExportingDapodik(true);
    try {
      const res = await exportDapodikFilledExcel({
        previewRows: dapodikPreviewRows,
        uploadedTemplateFile: dapodikTemplateFile,
        activeClass: selectedClass,
        activeYear,
        activeSemester: selectedSemester,
      });
      showToast(
        `File Excel Dapodik (${res.fileName}) diunduh (${res.matchedRows} baris siswa diproses).`,
        'success'
      );
      setIsDapodikModalOpen(false);
    } catch (err: any) {
      showToast(`Gagal mengekspor Excel Dapodik: ${err?.message || ''}`, 'error');
    } finally {
      setIsExportingDapodik(false);
    }
  };

  return (
    <section className="space-y-6">
      {/* Dynamic Print Styles for A4 & F4 */}
      <style>{`
        @media print {
          @page {
            size: ${paperSize === 'F4' ? '215mm 330mm' : '210mm 297mm'};
            margin: 12mm 14mm 14mm 14mm;
            @top-left { content: none !important; }
            @top-center { content: none !important; }
            @top-right { content: none !important; }
            @bottom-left { content: none !important; }
            @bottom-center { content: none !important; }
            @bottom-right { content: none !important; }
          }
          table { page-break-inside: auto; }
          thead { display: table-header-group; }
          tr { break-inside: avoid; page-break-inside: avoid; }
          .rapor-page-break { page-break-after: always; break-after: page; }
          .print-avoid-break { break-inside: avoid !important; page-break-inside: avoid !important; }
        }
      `}</style>

      {/* Control Bar */}
      <div className="bg-white dark:bg-slate-900 p-6 rounded-3xl shadow-md border border-slate-100 dark:border-slate-800 space-y-4 no-print">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <span className="text-xs font-extrabold uppercase bg-emerald-100 text-emerald-800 px-3 py-1 rounded-full">
              e-Rapor Kurikulum Merdeka {APP_VERSION} • SDN Rawa Badak Utara 21
            </span>
            <h2 className="text-xl font-display font-black text-slate-900 dark:text-white mt-1.5 flex items-center gap-2">
              <FileText className="w-5 h-5 text-emerald-600" />
              <span>Cetak &amp; Unduh e-Rapor Terpadu (Depan 4 Lembar + Nilai)</span>
            </h2>
          </div>

          {/* Submenu Tabs: Halaman Rapor Depan vs Rapor Nilai */}
          <div className="flex flex-wrap items-center gap-2 bg-slate-100 dark:bg-slate-800 p-1.5 rounded-2xl">
            <button
              type="button"
              onClick={() => setSubmenu('depan')}
              className={`px-3.5 py-2 rounded-xl text-xs font-display font-black transition cursor-pointer ${
                submenu === 'depan'
                  ? 'bg-slate-900 text-white shadow-xs'
                  : 'text-slate-700 dark:text-slate-300 hover:bg-white/70'
              }`}
            >
              1. Halaman Rapor Depan (4 Lembar)
            </button>
            <button
              type="button"
              onClick={() => setSubmenu('nilai')}
              className={`px-3.5 py-2 rounded-xl text-xs font-display font-black transition cursor-pointer ${
                submenu === 'nilai'
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'text-slate-700 dark:text-slate-300 hover:bg-white/70'
              }`}
            >
              2. Rapor Nilai &amp; Capaian Merdeka
            </button>
            <button
              type="button"
              onClick={() => setSubmenu('sertifikat')}
              className={`px-3.5 py-2 rounded-xl text-xs font-display font-black transition cursor-pointer ${
                submenu === 'sertifikat'
                  ? 'bg-amber-600 text-white shadow-xs'
                  : 'text-slate-700 dark:text-slate-300 hover:bg-white/70'
              }`}
            >
              3. Sertifikat Prestasi &amp; Apresiasi Rapor
            </button>
          </div>
        </div>

        {/* Action & Selection Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-2.5">
            {isWali ? (
              <div className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-emerald-50 border-2 border-emerald-500 text-xs font-display font-extrabold text-emerald-900 shadow-2xs">
                <UserCheck className="w-4 h-4 text-emerald-600" />
                <span>Data Rapor Ananda: {student?.nama || activeUser?.name}</span>
              </div>
            ) : (
              <>
                <select
                  aria-label="Pilih Rombel"
                  value={selectedClass}
                  onChange={(e) => {
                    setSelectedClass(e.target.value);
                    setPrintScope('single');
                  }}
                  className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-extrabold text-slate-800 dark:text-slate-100 cursor-pointer"
                >
                  {CLASSES_LIST.map((cls) => (
                    <option key={cls} value={cls}>
                      {cls}
                    </option>
                  ))}
                </select>

                <select
                  aria-label="Pilih Semester"
                  value={selectedSemester}
                  onChange={(e) => setSelectedSemester(e.target.value)}
                  className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-extrabold text-slate-800 dark:text-slate-100 cursor-pointer"
                >
                  <option value="Semester 1">Semester 1 (Ganjil)</option>
                  <option value="Semester 2">Semester 2 (Genap)</option>
                </select>

                <div className="flex items-center gap-2">
                  <UserCheck className="w-4 h-4 text-slate-500" />
                  <select
                    value={selectedStudentId}
                    onChange={(e) => {
                      setSelectedStudentId(e.target.value);
                      setPrintScope('single');
                    }}
                    className="px-3.5 py-2 rounded-xl border-2 border-emerald-500 bg-white dark:bg-slate-800 font-display font-extrabold text-xs text-slate-800 dark:text-white outline-none cursor-pointer max-w-[230px]"
                  >
                    {filteredStudents.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.nama} ({s.barcodeId})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex items-center rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-1">
                  <button
                    type="button"
                    onClick={() => setPrintScope('single')}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-black cursor-pointer ${
                      printScope === 'single'
                        ? 'bg-indigo-600 text-white'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    1 Murid
                  </button>
                  <button
                    type="button"
                    onClick={() => setPrintScope('rombel')}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-black cursor-pointer flex items-center gap-1 ${
                      printScope === 'rombel'
                        ? 'bg-indigo-600 text-white'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    <Users className="w-3 h-3" />
                    <span>Cetak Satu Kelas Sekaligus ({filteredStudents.length})</span>
                  </button>
                </div>
              </>
            )}

            <select
              value={paperSize}
              onChange={(e) => {
                const nextSize = e.target.value as 'A4' | 'F4';
                setPaperSize(nextSize);
                saveStoredRaporTemplateSettings({ paperSize: nextSize }, activeTermSeg);
              }}
              className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-extrabold bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-100"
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
                className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-extrabold bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-100 cursor-pointer"
              >
                <option value="warna">Watermark: Berwarna (Pastel Lembut)</option>
                <option value="grayscale">Watermark: Hitam Putih (Grayscale)</option>
                <option value="none">Watermark: Tanpa Watermark (Polos)</option>
              </select>

              {!isWali && !isReadOnly && (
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
                    <ImageIcon className="w-3.5 h-3.5 text-emerald-600" />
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

            {/* Tanggal Rapor Editable Langsung + Modal Pengaturan */}
            <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700">
              <Calendar className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              <span className="text-[11px] font-bold shrink-0">Tgl Rapor:</span>
              <input
                type="text"
                value={editablePrintDate}
                onChange={(e) => setEditablePrintDate(e.target.value)}
                readOnly={isWali}
                aria-label="Tanggal Cetak Rapor"
                className="w-36 px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-900 dark:text-white font-bold text-[11px] outline-none"
              />
              {canEditTanggalRapor && (
                <button
                  type="button"
                  onClick={() => setIsDateModalOpen(true)}
                  title="Simpan Default Tanggal Rapor ke Profil Sekolah"
                  className="px-2 py-1 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[10px] flex items-center gap-1 transition cursor-pointer"
                >
                  <Edit3 className="w-2.5 h-2.5" />
                  <span>Default</span>
                </button>
              )}
            </div>

            {submenu === 'nilai' && (
              <label className="flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 px-3 py-2 rounded-xl cursor-pointer">
                <input
                  type="checkbox"
                  checked={withKop}
                  onChange={(e) => {
                    const nextKop = e.target.checked;
                    setWithKop(nextKop);
                    saveStoredRaporTemplateSettings({ withKop: nextKop }, activeTermSeg);
                  }}
                  className="w-4 h-4 text-emerald-600 rounded"
                />
                Kop Resmi
              </label>
            )}
          </div>

          {/* Export / Print Buttons */}
          <div className="flex flex-wrap items-center gap-2">
            {submenu === 'nilai' && (
              <>
                <button
                  type="button"
                  onClick={() => setShowSimulator((v) => !v)}
                  className={`px-3 py-2 rounded-xl border text-xs font-display font-extrabold flex items-center gap-1.5 cursor-pointer transition ${
                    showSimulator
                      ? 'bg-amber-600 text-white border-amber-600'
                      : 'bg-amber-50 hover:bg-amber-100 text-amber-900 border-amber-300'
                  }`}
                >
                  <Sliders className="w-3.5 h-3.5" />
                  <span>Simulator KKTP</span>
                </button>

                {!isWali && !isReadOnly && (
                  <>
                    <button
                      type="button"
                      onClick={() => void handleSyncToBukuInduk()}
                      disabled={isSyncingBukuInduk || targetStudentsToRender.length === 0}
                      className="px-3 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-display font-black text-xs flex items-center gap-1.5 cursor-pointer"
                    >
                      <BookOpen className="w-3.5 h-3.5" />
                      <span>{isSyncingBukuInduk ? 'Menyimpan...' : 'Rekam ke Buku Induk'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setIsDapodikModalOpen(true)}
                      className="px-3 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-display font-black text-xs flex items-center gap-1.5 cursor-pointer"
                    >
                      <FileSpreadsheet className="w-3.5 h-3.5" />
                      <span>Ekspor Dapodik (.xlsx)</span>
                    </button>
                  </>
                )}
              </>
            )}

            <button
              type="button"
              onClick={() => void handleDownloadPdf('A4')}
              disabled={renderedBundles.length === 0 || isDownloadingPdf}
              className="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-display font-black text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <FileDown className="w-4 h-4" />
              <span>{isDownloadingPdf ? 'Menyiapkan PDF...' : 'Unduh PDF A4'}</span>
            </button>

            <button
              type="button"
              onClick={() => void handleDownloadPdf('F4')}
              disabled={renderedBundles.length === 0 || isDownloadingPdf}
              className="px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-display font-black text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <FileDown className="w-4 h-4" />
              <span>{isDownloadingPdf ? 'Menyiapkan PDF...' : 'Unduh PDF F4'}</span>
            </button>

            <button
              type="button"
              onClick={() => window.print()}
              className="bg-emerald-600 hover:bg-emerald-700 text-white font-display font-black px-4 py-2 rounded-xl text-xs shadow-md shadow-emerald-500/20 flex items-center gap-1.5 cursor-pointer transition"
            >
              <Printer className="w-4 h-4" />
              <span>Cetak / Save PDF ({paperSize})</span>
            </button>
          </div>
        </div>

        {/* OPSI MODE CETAK KHUSUS E-RAPOR MERDEKA (SUBMENU NILAI) */}
        {submenu === 'nilai' && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
            <div className="text-xs font-bold text-slate-700 dark:text-slate-300">
              Mode Tampilan &amp; Cetak Dokumen e-Rapor Merdeka ({selectedClass} &middot; {selectedSemester}):
            </div>
            <div
              role="radiogroup"
              aria-label="Opsi Mode Cetak Rapor Merdeka"
              className="flex flex-wrap items-center gap-2"
            >
              {[
                {
                  id: 'ringkasan' as const,
                  label: '📊 Cetak Ringkasan Saja',
                  desc: 'Halaman 1: Ringkasan Rapor visual',
                },
                {
                  id: 'rapor' as const,
                  label: '📄 Cetak Rapor Saja',
                  desc: 'Laporan Hasil Belajar (Bagian A–H)',
                },
                {
                  id: 'keduanya' as const,
                  label: '📑 Cetak Keduanya (Ringkasan + Rapor)',
                  desc: 'Ringkasan Hal. 1 + Laporan Bagian A–H',
                },
              ].map((opt) => {
                const isSelected = printMode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    title={opt.desc}
                    onClick={() => {
                      setPrintMode(opt.id);
                      saveStoredRaporTemplateSettings({ printMode: opt.id }, activeTermSeg);
                    }}
                    className={`px-3.5 py-2 rounded-xl text-xs font-display font-black border transition cursor-pointer ${
                      isSelected
                        ? 'bg-slate-900 text-white border-slate-900 shadow-sm'
                        : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Collapsible Simulator Interval KKTP */}
      {submenu === 'nilai' && showSimulator && (
        <div className="no-print">
          <KKTPIntervalSimulator
            variant={primaryBundle?.isInklusi ? 'inklusi' : 'reguler'}
            initialAmbang={primaryBundle?.kktpAmbangEffective ?? defaultKktpAmbang}
            subjectLabel={
              primaryBundle?.isInklusi
                ? `Inklusi (${primaryBundle.jenisInklusi.split('(')[0].trim()}) • ${selectedClass}`
                : `${selectedClass} • ${effectiveSubjects[0]?.name || 'Umum'}`
            }
            readOnly={true}
            compact={true}
          />
        </div>
      )}

      {submenu === 'nilai' && !hasAnySubjectScores && (
        <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 text-xs text-amber-900 flex items-center gap-3 no-print">
          <Info className="w-5 h-5 text-amber-600 shrink-0" />
          <div>
            <span className="font-black block">
              Belum Ada Nilai Mata Pelajaran untuk {selectedSemester} ({activeYear}) — {selectedClass}
            </span>
            <span className="text-[11px] text-amber-800">
              Nilai akhir, ekskul, catatan wali kelas, dan ketidakhadiran ditampilkan kosong/nol sampai guru menginput data pada semester ini.
            </span>
          </div>
        </div>
      )}

      {/* SUBMENU 1: HALAMAN RAPOR DEPAN (4 LEMBAR RESMI) */}
      {submenu === 'depan' && (
        <div id="rapor-print-area" className="rapor-print-area space-y-8 bg-slate-200/60 dark:bg-slate-800/40 p-3 sm:p-6 lg:p-8 rounded-3xl print:p-0 print:bg-transparent print:rounded-none">
          {targetStudentsToRender.map((st, sIdx) => (
            <div key={st.id} className="space-y-6 print:space-y-0">
              {printScope === 'rombel' && (
                <div className="no-print text-center text-xs font-black text-slate-600 dark:text-slate-300 uppercase">
                  — Berkas Depan Siswa {sIdx + 1}: {st.nama} ({st.kelas}) —
                </div>
              )}

              {/* LEMBAR 1: COVER RESMI */}
              <RaporPaperSheet
                paperSize={paperSize}
                watermarkMode="none"
                watermarkUrl=""
                pageBreakAfter={true}
                sheetClassName="text-center"
              >
                <div className="flex-1 flex flex-col justify-between px-4 py-4">
                  <div className="pt-2 space-y-7">
                    <img
                      src={profile.logoKemendikbudUrl || LOGO_JAYA_RAYA_DEFAULT}
                      alt="Logo 1 Rapor"
                      className="w-28 h-28 object-contain mx-auto"
                    />

                    <div className="space-y-1">
                      <div className="text-2xl font-display font-black uppercase tracking-wide text-slate-900">
                        SEKOLAH DASAR
                      </div>
                      <div className="text-2xl font-display font-black uppercase tracking-wider text-slate-900">
                        ( SD )
                      </div>
                    </div>

                    <div className="pt-2">
                      <img
                        src={profile.logoSekolahUrl}
                        alt="Logo Sekolah"
                        className="w-32 h-32 object-contain mx-auto"
                      />
                    </div>
                  </div>

                  <div className="max-w-md w-full mx-auto space-y-6 my-auto pt-4">
                    <div>
                      <div className="text-sm font-display font-black text-slate-900 mb-2">
                        Nama Peserta Didik
                      </div>
                      <div className="border border-slate-500 py-2.5 px-4 font-display font-black text-base uppercase tracking-wide text-slate-900 bg-transparent">
                        {st.nama}
                      </div>
                    </div>

                    <div>
                      <div className="text-sm font-display font-black text-slate-900 mb-2">
                        NISN / NIS
                      </div>
                      <div className="border border-slate-500 py-2.5 px-4 font-display font-black text-base text-slate-900 bg-transparent">
                        {st.nisn || '-'} / {st.nis || st.nipd || st.barcodeId || '-'}
                      </div>
                    </div>
                  </div>

                  <div className="pb-4 space-y-2">
                    <div className="text-base sm:text-lg font-display font-black uppercase tracking-wide text-slate-900">
                      KEMENTERIAN PENDIDIKAN DASAR DAN MENENGAH
                    </div>
                    <div className="text-base sm:text-lg font-display font-black uppercase tracking-wide text-slate-900">
                      REPUBLIK INDONESIA
                    </div>
                  </div>
                </div>
              </RaporPaperSheet>

              {/* LEMBAR 2: IDENTITAS SEKOLAH */}
              <RaporPaperSheet
                paperSize={paperSize}
                watermarkMode={watermarkMode}
                watermarkUrl={effectiveWatermarkUrl}
                pageBreakAfter={true}
              >
                <div className="flex-1 flex flex-col justify-between px-2 py-2">
                  <div>
                    <div className="text-center space-y-1 mb-10 pt-4">
                      <h2 className="text-lg font-display font-black uppercase tracking-wider">
                        LAPORAN HASIL BELAJAR PESERTA DIDIK
                      </h2>
                      <div className="text-sm font-display font-bold uppercase text-slate-700">
                        IDENTITAS SEKOLAH DASAR
                      </div>
                    </div>

                    <table className="w-full text-sm border-collapse">
                      <tbody className="divide-y divide-slate-200">
                        {[
                          ['Nama Sekolah', (profile.name || SCHOOL_IDENTITY_DEFAULTS.namaSekolah).toUpperCase()],
                          ['NPSN', profile.npsn || SCHOOL_IDENTITY_DEFAULTS.npsn],
                          ['NIS / NSS / NDS', SCHOOL_IDENTITY_DEFAULTS.nisNssNds],
                          ['Alamat Sekolah', profile.alamat || SCHOOL_IDENTITY_DEFAULTS.alamatSekolah],
                          ['Kode Pos', SCHOOL_IDENTITY_DEFAULTS.kodePos],
                          ['Kelurahan', SCHOOL_IDENTITY_DEFAULTS.kelurahan],
                          ['Kecamatan', profile.kecamatan || SCHOOL_IDENTITY_DEFAULTS.kecamatan],
                          ['Kota / Kabupaten', profile.kota || SCHOOL_IDENTITY_DEFAULTS.kota],
                          ['Provinsi', profile.provinsi || SCHOOL_IDENTITY_DEFAULTS.provinsi],
                          ['Website', SCHOOL_IDENTITY_DEFAULTS.website],
                          ['E-mail', SCHOOL_IDENTITY_DEFAULTS.email],
                        ].map(([label, value], i) => (
                          <tr key={i}>
                            <td className="py-3.5 font-bold text-slate-800 w-56">{label}</td>
                            <td className="py-3.5 font-bold w-6">:</td>
                            <td className="py-3.5 font-semibold text-slate-900">{value}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <div className="text-center text-[10px] text-slate-500 pt-6 border-t border-slate-200">
                    Identitas Resmi Satuan Pendidikan • {profile.name || SCHOOL_IDENTITY_DEFAULTS.namaSekolah}
                  </div>
                </div>
              </RaporPaperSheet>

              {/* LEMBAR 3: IDENTITAS PESERTA DIDIK (17 BUTIR LENGKAP) */}
              <RaporPaperSheet
                paperSize={paperSize}
                watermarkMode={watermarkMode}
                watermarkUrl={effectiveWatermarkUrl}
                pageBreakAfter={true}
              >
                <div className="flex-1 flex flex-col py-1">
                  <div>
                    <h2 className="text-center text-base font-display font-black uppercase tracking-wider mb-4">
                      IDENTITAS PESERTA DIDIK
                    </h2>

                    <table className="w-full text-xs border-collapse">
                      <tbody>
                        {[
                          ['1.', 'Nama Lengkap Peserta Didik', st.nama.toUpperCase()],
                          ['2.', 'NIS / NISN', `${st.nis || st.nipd || st.barcodeId || '-'} / ${st.nisn || '-'}`],
                          ['3.', 'Tempat, Tanggal Lahir', `${st.tempatLahir || 'Jakarta'}, ${st.tanggalLahir || '-'}`],
                          ['4.', 'Jenis Kelamin', st.jenisKelamin === 'P' ? 'Perempuan' : 'Laki-laki'],
                          ['5.', 'Agama', st.agama || 'Islam'],
                          ['6.', 'Pendidikan Sebelumnya', 'TK / PAUD'],
                          ['7.', 'Alamat Peserta Didik', st.alamat || 'Jl. Rawabadak Utara, Koja, Jakarta Utara'],
                          ['8.', 'Nama Orang Tua', ''],
                          ['', 'a. Ayah', st.namaAyah || '-'],
                          ['', 'b. Ibu', st.namaIbu || '-'],
                          ['9.', 'Pekerjaan Orang Tua', ''],
                          ['', 'a. Ayah', 'Wiraswasta / Karyawan'],
                          ['', 'b. Ibu', 'Ibu Rumah Tangga'],
                          ['10.', 'Alamat Orang Tua', ''],
                          ['', 'Jalan', st.alamat || '-'],
                          ['', 'Kelurahan / Desa', SCHOOL_IDENTITY_DEFAULTS.kelurahan],
                          ['', 'Kecamatan', profile.kecamatan || SCHOOL_IDENTITY_DEFAULTS.kecamatan],
                          ['', 'Kabupaten / Kota', profile.kota || SCHOOL_IDENTITY_DEFAULTS.kota],
                          ['', 'Provinsi', profile.provinsi || SCHOOL_IDENTITY_DEFAULTS.provinsi],
                          ['11.', 'Wali Peserta Didik', ''],
                          ['', 'a. Nama Wali', st.namaWali || '-'],
                          ['', 'b. Pekerjaan Wali', '-'],
                          ['', 'c. Alamat Wali', st.namaWali ? st.alamat || '-' : '-'],
                        ].map(([no, lbl, val], idx) => (
                          <tr key={idx}>
                            <td className="py-[2.5px] w-8 font-bold align-top">{no}</td>
                            <td className="py-[2.5px] w-56 font-bold align-top">{lbl}</td>
                            <td className="py-[2.5px] w-4 font-bold align-top">{val !== '' ? ':' : ''}</td>
                            <td className="py-[2.5px] font-semibold align-top">{val}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* Pas Foto 3x4 + TTD Kepala Sekolah (Jarak dengan bawah kertas tepat 5 cm / 50mm) */}
                  <div
                    className="flex items-start text-xs print-avoid-break mt-auto"
                    style={{
                      marginBottom: '36mm',
                    }}
                  >
                    {/* Kolom Kiri — Kotak Pas Foto (3 x 4 cm) */}
                    <div
                      className="border border-black overflow-hidden bg-white shrink-0 flex items-center justify-center text-center"
                      style={{
                        width: '30mm',
                        height: '40mm',
                        marginLeft: paperSize === 'F4' ? '55mm' : '50mm',
                      }}
                    >
                      {isUsableRealPhotoUrl(st.fotoUrl) && !failedCoverPhotoIds[st.id] ? (
                        <img
                          src={st.fotoUrl}
                          alt={st.nama}
                          onError={() =>
                            setFailedCoverPhotoIds((prev) =>
                              prev[st.id] ? prev : { ...prev, [st.id]: true }
                            )
                          }
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <span className="text-[8.5pt] text-slate-500 font-normal select-none px-1">
                          Pas Foto<br />3 x 4
                        </span>
                      )}
                    </div>

                    {/* Kolom Kanan — Blok Tanda Tangan Kepala Sekolah (Jarak 2 cm / 20mm dari foto) */}
                    <div
                      className="text-left shrink-0"
                      style={{
                        marginLeft: '20mm',
                      }}
                    >
                      <div className="text-[10pt] leading-tight">Jakarta, {effectivePrintDate}</div>
                      <div className="text-[10pt] leading-tight">Kepala Sekolah,</div>
                      <div style={{ height: paperSize === 'F4' ? '26mm' : '22mm' }} />
                      <div className="mb-0.5">
                        <span className="inline-block font-normal text-[10pt] leading-tight text-slate-900 border-b-[1.5px] border-slate-900 pb-[1px]">
                          {kepsek.nama || 'Darti Isyanti, M.Pd'}
                        </span>
                      </div>
                      <div className="text-[9.5pt] leading-tight font-normal">
                        {formatNipLabel(kepsek.status || 'PNS', kepsek.nip || '197710102017082001')}
                      </div>
                    </div>
                  </div>
                </div>
              </RaporPaperSheet>

              {/* LEMBAR 4: KETERANGAN PINDAH SEKOLAH (KELUAR) */}
              <RaporPaperSheet
                paperSize={paperSize}
                watermarkMode={watermarkMode}
                watermarkUrl={effectiveWatermarkUrl}
                pageBreakAfter={printScope === 'rombel' && sIdx < targetStudentsToRender.length - 1}
              >
                <div className="flex-1 flex flex-col justify-between py-1">
                  <div>
                    <h2 className="text-center text-base font-display font-black uppercase tracking-wider mb-3">
                      KETERANGAN PINDAH SEKOLAH
                    </h2>
                    <div className="text-xs font-bold mb-4">
                      Nama Peserta Didik : <span className="uppercase">{st.nama}</span>
                    </div>

                    <table className="w-full border-collapse border border-slate-900 text-[11px]">
                      <thead>
                        <tr className="bg-slate-100/80">
                          <th colSpan={4} className="border border-slate-900 p-2 text-center font-black uppercase">
                            KELUAR
                          </th>
                        </tr>
                        <tr className="bg-slate-100/80 font-bold text-center">
                          <th className="border border-slate-900 p-2 w-28">Tanggal</th>
                          <th className="border border-slate-900 p-2 w-32">Kelas yang Ditinggalkan</th>
                          <th className="border border-slate-900 p-2">
                            Sebab-Sebab Keluar atau Atas Permintaan (Tertulis)
                          </th>
                          <th className="border border-slate-900 p-2 w-56">
                            Tanda Tangan Kepala Sekolah, Stempel Sekolah, dan Tanda Tangan Orang Tua/Wali
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {[1, 2, 3].map((rowNo) => (
                          <tr key={rowNo}>
                            <td className="border border-slate-900 p-3 h-44 align-top" />
                            <td className="border border-slate-900 p-3 align-top" />
                            <td className="border border-slate-900 p-3 align-top" />
                            <td className="border border-slate-900 p-3 align-top text-[10px]">
                              <div>.................., ....................</div>
                              <div>Kepala Sekolah,</div>
                              <div className="h-12" />
                              <div className="mb-0.5">
                                <span className="inline-block font-normal text-slate-900 border-b-[1.5px] border-slate-900 pb-[1px]">
                                  {kepsek.nama || 'Darti Isyanti, M.Pd'}
                                </span>
                              </div>
                              <div className="font-mono text-[9.5px] mb-3">
                                {formatNipLabel(kepsek.status || 'PNS', kepsek.nip || '197710102017082001')}
                              </div>
                              <div>Orang Tua / Wali,</div>
                              <div className="h-8" />
                              <div>(....................................)</div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <div className="text-center text-[10px] text-slate-500 pt-4">
                    Catatan Mutasi Keluar Resmi • {profile.name || SCHOOL_IDENTITY_DEFAULTS.namaSekolah}
                  </div>
                </div>
              </RaporPaperSheet>
            </div>
          ))}
        </div>
      )}

      {/* SUBMENU 3: SERTIFIKAT PRESTASI & APRESIASI RAPOR */}
      {submenu === 'sertifikat' && (
        <CertificateModuleTab
          profile={profile}
          students={students}
          teachers={teachers}
          activeClass={selectedClass}
          activeYear={activeYear}
          activeSemester={selectedSemester}
          showToast={showToast}
        />
      )}

      {/* SUBMENU 2: RAPOR NILAI & CAPAIAN MERDEKA (RINGKASAN VISUAL + LAPORAN HASIL BELAJAR A–H) */}
      {submenu === 'nilai' && (
        <div
          id="rapor-print-area"
          className="rapor-print-area space-y-8 bg-slate-200/60 dark:bg-slate-800/40 p-3 sm:p-6 lg:p-8 rounded-3xl print:p-0 print:bg-transparent print:rounded-none"
        >
          {merdekaModels.map((model, mIdx) => {
            const showRingkasan = printMode === 'ringkasan' || printMode === 'keduanya';
            const showRapor = printMode === 'rapor' || printMode === 'keduanya';
            const laporanPageCount = showRapor
              ? getMerdekaLaporanPageCount(model, withKop, paperSize)
              : 0;
            const totalPagesForStudent =
              (showRingkasan ? 1 : 0) + laporanPageCount;
            const isLastStudentInBatch = mIdx === merdekaModels.length - 1;

            return (
              <div key={model.student.id} className="space-y-6 print:space-y-0">
                {printScope === 'rombel' && (
                  <div className="no-print text-center text-xs font-black text-slate-600 dark:text-slate-300 uppercase">
                    &mdash; Rapor Murid {mIdx + 1}: {model.student.nama} ({model.student.kelas}) &mdash;
                  </div>
                )}

                {showRingkasan && (
                  <MerdekaRingkasanPage
                    model={model}
                    profile={profile}
                    paperSize={paperSize}
                    watermarkMode={watermarkMode}
                    watermarkUrl={effectiveWatermarkUrl}
                    pageNumber={1}
                    totalPages={totalPagesForStudent}
                    pageBreakAfter={showRapor || !isLastStudentInBatch}
                  />
                )}

                {showRapor && (
                  <MerdekaLaporanHasilPage
                    model={model}
                    profile={profile}
                    paperSize={paperSize}
                    watermarkMode={watermarkMode}
                    watermarkUrl={effectiveWatermarkUrl}
                    withKop={withKop}
                    effectivePrintDate={effectivePrintDate}
                    startPageNumber={showRingkasan ? 2 : 1}
                    totalPages={totalPagesForStudent}
                    isLastStudentInBatch={isLastStudentInBatch}
                  />
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* MODAL EKSPOR / ISI OTOMATIS DAPODIK (.XLSX) */}
      {isDapodikModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4 no-print">
          <div className="bg-white dark:bg-slate-900 rounded-3xl max-w-4xl w-full p-6 shadow-2xl border border-slate-100 dark:border-slate-800 space-y-4 max-h-[90vh] flex flex-col">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
              <div>
                <h3 className="font-display font-black text-base text-slate-900 dark:text-white flex items-center gap-2">
                  <FileSpreadsheet className="w-5 h-5 text-teal-600" />
                  <span>Ekspor &amp; Isi Otomatis Blanko e-Rapor Dapodik ({selectedClass})</span>
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Nilai dibulatkan ke bilangan bulat 0–100 dan diselaraskan dengan NISN serta Agama peserta didik. Unggah template kosong Dapodik (opsional) atau langsung unduh rekap siap impor.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsDapodikModalOpen(false)}
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 rounded-2xl bg-teal-50/70 dark:bg-teal-950/30 border border-teal-200 dark:border-teal-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="text-xs space-y-1">
                <div className="font-display font-black text-teal-950 dark:text-teal-200">
                  1. Unggah Template Blanko Dapodik (Opsional)
                </div>
                <p className="text-[11px] text-teal-800 dark:text-teal-300">
                  {dapodikTemplateFile
                    ? `File dipilih: ${dapodikTemplateFile.name} (nilai akan diisikan otomatis sesuai kolom NISN & Mapel)`
                    : 'Jika dikosongkan, sistem membuat file Excel standar e-Rapor Dapodik siap pakai.'}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <input
                  ref={dapodikInputRef}
                  type="file"
                  accept=".xlsx,.xls"
                  onChange={(e) => setDapodikTemplateFile(e.target.files?.[0] || null)}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => dapodikInputRef.current?.click()}
                  className="px-3.5 py-2 rounded-xl bg-white dark:bg-slate-800 border border-teal-400 text-teal-900 dark:text-teal-200 font-display font-black text-xs flex items-center gap-1.5 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>{dapodikTemplateFile ? 'Ganti File Template' : 'Pilih Blanko (.xlsx)'}</span>
                </button>
                {dapodikTemplateFile && (
                  <button
                    type="button"
                    onClick={() => setDapodikTemplateFile(null)}
                    className="px-2.5 py-2 rounded-xl bg-rose-50 text-rose-700 text-xs font-bold cursor-pointer"
                  >
                    Reset
                  </button>
                )}
              </div>
            </div>

            {/* Pratinjau Data Sebelum Unduh */}
            <div className="overflow-auto flex-1 border border-slate-200 dark:border-slate-700 rounded-2xl">
              <table className="w-full text-left border-collapse text-[11px]">
                <thead className="sticky top-0 bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 font-display font-black">
                  <tr>
                    <th className="p-2.5">No</th>
                    <th className="p-2.5">NISN</th>
                    <th className="p-2.5">Nama Siswa</th>
                    <th className="p-2.5">Agama</th>
                    <th className="p-2.5 text-center">PAI/PAK</th>
                    <th className="p-2.5 text-center">Pancasila</th>
                    <th className="p-2.5 text-center">B. Indo</th>
                    <th className="p-2.5 text-center">MTK</th>
                    <th className="p-2.5 text-center">IPAS</th>
                    <th className="p-2.5 text-center">PJOK</th>
                    <th className="p-2.5 text-center">PLBJ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {dapodikPreviewRows.slice(0, 35).map((r, i) => {
                    const findScore = (kw: string) => {
                      const found = Object.entries(r.scoresBySubject).find(([k]) =>
                        k.toLowerCase().includes(kw)
                      );
                      return found && found[1] > 0 ? found[1] : '-';
                    };
                    return (
                      <tr key={r.studentId}>
                        <td className="p-2 text-slate-500">{i + 1}</td>
                        <td className="p-2 font-mono">{r.nisn}</td>
                        <td className="p-2 font-bold text-slate-900 dark:text-white">{r.nama}</td>
                        <td className="p-2">{r.agama}</td>
                        <td className="p-2 text-center font-mono font-bold">{findScore('agama')}</td>
                        <td className="p-2 text-center font-mono font-bold">{findScore('pancasila')}</td>
                        <td className="p-2 text-center font-mono font-bold">{findScore('indonesia')}</td>
                        <td className="p-2 text-center font-mono font-bold">{findScore('matematika')}</td>
                        <td className="p-2 text-center font-mono font-bold">{findScore('ipas')}</td>
                        <td className="p-2 text-center font-mono font-bold">{findScore('pjok')}</td>
                        <td className="p-2 text-center font-mono font-bold">{findScore('plbj')}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="flex items-center justify-between pt-2">
              <span className="text-[11px] font-bold text-slate-500 flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                Total {dapodikPreviewRows.length} siswa siap diekspor ke Excel Dapodik
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIsDapodikModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs cursor-pointer"
                >
                  Tutup
                </button>
                <button
                  type="button"
                  disabled={isExportingDapodik || dapodikPreviewRows.length === 0}
                  onClick={() => void handleRunDapodikExport()}
                  className="px-5 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 disabled:opacity-50 text-white font-display font-black text-xs flex items-center gap-2 cursor-pointer"
                >
                  <FileSpreadsheet className="w-4 h-4" />
                  <span>{isExportingDapodik ? 'Memproses...' : 'Unduh Excel Dapodik'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL PENGATURAN TANGGAL PEMBAGIAN RAPOR (ADMIN & ENDI SOEPRAPTO) */}
      {isDateModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4 no-print">
          <div className="bg-white dark:bg-slate-900 rounded-3xl max-w-lg w-full p-6 shadow-2xl border border-slate-100 dark:border-slate-800 space-y-5">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 flex items-center justify-center shrink-0">
                  <CalendarDays className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-display font-black text-base text-slate-900 dark:text-white">
                    Pengaturan Tanggal Rapor
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Otoritas Khusus: Administrator &amp; Akun Endi Soeprapto
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsDateModalOpen(false)}
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-3.5 rounded-2xl bg-emerald-50/80 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-900 dark:text-emerald-200 space-y-1">
              <span className="font-bold block">Penyelarasan Tanggal Resmi:</span>
              <p className="text-[11px] text-emerald-800 dark:text-emerald-300">
                Tanggal yang disimpan akan otomatis tertera pada tanda tangan halaman e-Rapor dan dokumen PDF unduhan resmi (A4 &amp; F4) sesuai semester aktif.
              </p>
            </div>

            <div className="space-y-4 text-xs">
              <div>
                <label className="block font-display font-black text-slate-800 dark:text-slate-200 mb-1">
                  1. Tanggal Rapor Semester 1 (Ganjil)
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={tempSem1Date}
                    onChange={(e) => setTempSem1Date(e.target.value)}
                    placeholder="Contoh: 19 Desember 2026"
                    className="flex-1 px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-bold outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setTempSem1Date('19 Desember 2026')}
                    className="px-2.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-[11px] font-bold cursor-pointer"
                  >
                    Default
                  </button>
                </div>
              </div>

              <div>
                <label className="block font-display font-black text-slate-800 dark:text-slate-200 mb-1">
                  2. Tanggal Rapor Semester 2 (Genap)
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={tempSem2Date}
                    onChange={(e) => setTempSem2Date(e.target.value)}
                    placeholder="Contoh: 20 Juni 2026"
                    className="flex-1 px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-bold outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setTempSem2Date('20 Juni 2026')}
                    className="px-2.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-[11px] font-bold cursor-pointer"
                  >
                    Default
                  </button>
                </div>
              </div>

              <div className="pt-1 flex items-center justify-between text-[11px] text-slate-500">
                <span>Semester aktif saat ini: <strong>{selectedSemester}</strong></span>
                <button
                  type="button"
                  onClick={() => {
                    const todayStr = new Date().toLocaleDateString('id-ID', {
                      day: 'numeric',
                      month: 'long',
                      year: 'numeric',
                    });
                    if (isSemester1) setTempSem1Date(todayStr);
                    else setTempSem2Date(todayStr);
                  }}
                  className="text-emerald-600 hover:text-emerald-700 font-bold underline cursor-pointer"
                >
                  Gunakan Tanggal Hari Ini
                </button>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setIsDateModalOpen(false)}
                className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold text-xs cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleSaveTanggalRapor}
                className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-display font-black text-xs flex items-center gap-1.5 cursor-pointer shadow-md shadow-emerald-500/20"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>Simpan Tanggal Rapor</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
