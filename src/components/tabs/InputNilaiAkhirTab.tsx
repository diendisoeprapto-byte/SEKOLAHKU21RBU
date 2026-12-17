import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Award,
  Lock,
  Unlock,
  Save,
  RefreshCcw,
  Sparkles,
  AlertTriangle,
  X,
  Upload,
  FileSpreadsheet,
  RotateCcw,
  CheckCircle2,
  ChevronDown,
} from 'lucide-react';
import {
  Student,
  SchoolProfile,
  Subject,
  ActiveUser,
  hasAdminMenuAccess,
  isReadOnlyRole,
  isNonTkaCbtExam,
} from '../../types';
import { getDefaultSubjectsForGrade, getGradeNumberFromClass } from '../../data/classCurriculumData';
import { isEndiSoepraptoUser } from '../../utils/sarahAttachments';
import { formatFirebaseTechnicalError, guardReadOnlyFirestore } from '../../utils/firebase';
import {
  areSubjectsEquivalent,
  deduplicateAndNormalizeSubjectList,
} from '../../utils/subjectNormalization';
import {
  downloadFinalGradeTemplateXlsx,
  formatAutoRaporDescription,
  getStudentNickname,
  parseFinalGradeExcel,
} from '../../utils/finalGradeImportExport';
import {
  FinalGradeItem,
  FinalGradeLockDoc,
  loadBundledCpTpFromCloud,
  loadFinalGradesFromCloud,
  saveFinalGradesBatchWithNestedMerge,
  clearFinalGradesForSubjectClass,
  loadFinalGradeLockStatus,
  saveFinalGradeLockStatus,
  subscribeFinalGradeLock,
  subscribeToFinalGradeBundle,
} from '../../utils/finalGradeFirestore';
import {
  loadAllAssessmentsForClassFromCloud,
  subscribeToClassAssessmentsBundle,
} from '../../utils/assessmentFirestore';
import {
  ACADEMIC_YEARS,
  CLASSES_LIST,
  getStoredAssessments,
  getStoredCBTExams,
  getStoredCBTResults,
  getStoredSubjectsForClass,
  getSiblingClassesForGrade,
  isTkaResultEntry,
} from '../../utils/storage';
import { APP_VERSION } from '../../utils/appVersion';
import {
  InklusiCpTpItem,
  getLocalInklusiCpTpItems,
  resolveAdaptiveCurriculumForStudent,
  subscribeToInklusiCurriculum,
} from '../../utils/inklusiCurriculumFirestore';
import { syncRaporSemesterToBukuInduk } from '../../utils/bukuIndukFirestore';
import { KktpCategoryCode, classifyKktpScore, computeKktpIntervals } from '../../utils/kktpInterval';
import {
  InclusionKktpMap,
  KKTP_INKLUSI_UPDATED_EVENT,
  getEffectiveInclusionKktpForSubject,
  getStoredInclusionKktpMap,
} from '../../utils/kktpInklusiStorage';
import {
  extractSubjectReligion,
  isReligionSubject,
  matchesStudentReligion,
} from '../../utils/religionUtils';
import { pullTpScoresFromSemesterCbt } from '../../utils/cbtTpAnalysis';
import {
  SumatifTpStudentRecord,
  clearSumatifTpFromCloud,
  computeAverageOfTpScores,
  deriveCategoriesFromLegacyTpLists,
  deriveLegacyTpListsFromCategories,
  formatSumatifTpAutoDescription,
  loadSumatifTpFromCloud,
  sanitizeDisjointTpPair,
  sanitizeKktpCategoryMap,
  saveSumatifTpToCloud,
  subscribeToSumatifTpDoc,
} from '../../utils/sumatifTpFirestore';

const KKTP_CHECKLIST_CATEGORIES: Array<{
  code: KktpCategoryCode;
  label: string;
  fullLabel: string;
  badgeClass: string;
  activeChipClass: string;
  idleChipClass: string;
  inputCellClass: string;
}> = [
  {
    code: 'PI',
    label: 'Kurang',
    fullLabel: 'Kurang (Merah)',
    badgeClass: 'bg-red-100 text-red-800 border-red-300',
    activeChipClass: 'bg-red-600 text-white border-red-600 shadow-2xs',
    idleChipClass:
      'bg-white text-slate-700 border-slate-300 hover:border-red-400 hover:bg-red-50 hover:text-red-800',
    inputCellClass: 'border-red-400 bg-red-50/75 text-red-900 focus:border-red-600',
  },
  {
    code: 'C',
    label: 'Cukup',
    fullLabel: 'Cukup (Kuning)',
    badgeClass: 'bg-yellow-100 text-yellow-900 border-yellow-400',
    activeChipClass: 'bg-yellow-400 text-slate-950 border-yellow-500 shadow-2xs',
    idleChipClass:
      'bg-white text-slate-700 border-slate-300 hover:border-yellow-500 hover:bg-yellow-50 hover:text-yellow-900',
    inputCellClass: 'border-yellow-400 bg-yellow-50/85 text-yellow-950 focus:border-yellow-600',
  },
  {
    code: 'B',
    label: 'Baik',
    fullLabel: 'Baik (Biru)',
    badgeClass: 'bg-blue-100 text-blue-800 border-blue-300',
    activeChipClass: 'bg-blue-600 text-white border-blue-600 shadow-2xs',
    idleChipClass:
      'bg-white text-slate-700 border-slate-300 hover:border-blue-400 hover:bg-blue-50 hover:text-blue-800',
    inputCellClass: 'border-blue-400 bg-blue-50/75 text-blue-900 focus:border-blue-600',
  },
  {
    code: 'SB',
    label: 'S. Baik',
    fullLabel: 'Sangat Baik (Hijau)',
    badgeClass: 'bg-emerald-100 text-emerald-800 border-emerald-300',
    activeChipClass: 'bg-emerald-600 text-white border-emerald-600 shadow-2xs',
    idleChipClass:
      'bg-white text-slate-700 border-slate-300 hover:border-emerald-400 hover:bg-emerald-50 hover:text-emerald-800',
    inputCellClass: 'border-emerald-400 bg-emerald-50/75 text-emerald-900 focus:border-emerald-600',
  },
];

const KKTP_LABEL_BY_CODE: Record<KktpCategoryCode, string> = {
  PI: 'Kurang (Merah)',
  C: 'Cukup (Kuning)',
  B: 'Baik (Biru)',
  SB: 'Sangat Baik (Hijau)',
};

interface Props {
  profile: SchoolProfile;
  students: Student[];
  subjects?: Subject[];
  activeClass: string;
  activeYear: string;
  activeSemester: string;
  activeUser: ActiveUser;
  showToast: (msg: string, type?: 'success' | 'error') => void;
}

export const InputNilaiAkhirTab: React.FC<Props> = ({
  profile,
  students,
  subjects = [],
  activeClass,
  activeYear,
  activeSemester,
  activeUser,
  showToast,
}) => {
  const [selectedClass, setSelectedClass] = useState<string>(activeClass);
  const [selectedYear, setSelectedYear] = useState<string>(activeYear);
  const [selectedSemester, setSelectedSemester] = useState<string>(activeSemester);

  useEffect(() => {
    setSelectedClass(activeClass);
  }, [activeClass]);

  useEffect(() => {
    setSelectedYear(activeYear);
  }, [activeYear]);

  useEffect(() => {
    setSelectedSemester(activeSemester);
  }, [activeSemester]);

  const availableSubjects = useMemo(() => {
    const grade = getGradeNumberFromClass(selectedClass);
    const defaultList = getDefaultSubjectsForGrade(grade, selectedClass);
    const classList = getStoredSubjectsForClass(selectedClass);
    if (classList.length > 0) {
      return deduplicateAndNormalizeSubjectList(classList, grade, defaultList);
    }
    return defaultList;
  }, [selectedClass, subjects]);

  const gradeSiblingsLabel = useMemo(
    () => getSiblingClassesForGrade(selectedClass).join(' & '),
    [selectedClass]
  );

  const [selectedSubjectId, setSelectedSubjectId] = useState<string>(availableSubjects[0]?.id || 'pancasila');
  const selectedSubject = availableSubjects.find((s) => s.id === selectedSubjectId) || availableSubjects[0];
  const activeSubjectReligion = extractSubjectReligion(selectedSubject);

  const filteredStudents = useMemo(
    () =>
      students.filter((s) => {
        if (s.kelas !== selectedClass) return false;
        if (isReligionSubject(selectedSubject)) {
          return matchesStudentReligion(s.agama, selectedSubject);
        }
        return true;
      }),
    [students, selectedClass, selectedSubject]
  );

  const [gradesMap, setGradesMap] = useState<Record<string, FinalGradeItem>>({});
  const [tpScoresByStudentId, setTpScoresByStudentId] = useState<
    Record<string, Record<string, number | ''>>
  >({});
  const [sumatifKktpByStudentId, setSumatifKktpByStudentId] = useState<
    Record<string, Record<string, KktpCategoryCode>>
  >({});
  const [sourceExamIdsByStudentId, setSourceExamIdsByStudentId] = useState<
    Record<string, string[]>
  >({});
  const [lastCbtPullBanner, setLastCbtPullBanner] = useState<string>('');
  const hasUnsavedTpEditRef = useRef<boolean>(false);
  const [lockDoc, setLockDoc] = useState<FinalGradeLockDoc>({ isLocked: false, updatedBy: '', updatedAt: '' });
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [isResetConfirmOpen, setIsResetConfirmOpen] = useState<boolean>(false);
  const [inklusiItems, setInklusiItems] = useState<InklusiCpTpItem[]>(() => getLocalInklusiCpTpItems());
  const [inclusionKktpMap, setInclusionKktpMap] = useState<InclusionKktpMap>(() =>
    getStoredInclusionKktpMap()
  );
  const [bundledCpTpDoc, setBundledCpTpDoc] = useState<Record<string, any> | null>(null);

  useEffect(() => {
    const syncInklusiKktp = () => setInclusionKktpMap(getStoredInclusionKktpMap());
    window.addEventListener(KKTP_INKLUSI_UPDATED_EVENT, syncInklusiKktp);
    window.addEventListener('storage', syncInklusiKktp);
    return () => {
      window.removeEventListener(KKTP_INKLUSI_UPDATED_EVENT, syncInklusiKktp);
      window.removeEventListener('storage', syncInklusiKktp);
    };
  }, []);

  // State Import & Unduh Template Excel Nilai Akhir
  const [isImportModalOpen, setIsImportModalOpen] = useState<boolean>(false);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [isImporting, setIsImporting] = useState<boolean>(false);
  const [isDownloadingTemplate, setIsDownloadingTemplate] = useState<boolean>(false);
  const excelInputRef = useRef<HTMLInputElement>(null);

  // Scoped Firestore listener khusus tab Input Nilai Akhir (auto-unsubscribe saat pindah menu)
  useEffect(() => {
    const unsub = subscribeToInklusiCurriculum(
      (list) => setInklusiItems(list),
      () => {},
      profile.npsn
    );
    void loadBundledCpTpFromCloud(profile.npsn).then((docData) => {
      if (docData) setBundledCpTpDoc(docData);
    });
    return () => unsub();
  }, [profile.npsn]);

  useEffect(() => {
    if (availableSubjects.length > 0 && !availableSubjects.some((s) => s.id === selectedSubjectId)) {
      setSelectedSubjectId(availableSubjects[0].id);
    }
  }, [availableSubjects, selectedSubjectId]);

  const isReadOnlyUser = isReadOnlyRole(activeUser.role);

  // Check lock authority: admin, tata_usaha, or Endi Soeprapto
  const userDetailLower = (activeUser.detail || '').toLowerCase();
  const userNameLower = (activeUser.name || '').toLowerCase();
  const userUsernameLower = (activeUser.username || '').toLowerCase();
  const canLockUnlock =
    !isReadOnlyUser &&
    (activeUser.role === 'admin' ||
      hasAdminMenuAccess(activeUser) ||
      isEndiSoepraptoUser(activeUser) ||
      userDetailLower.includes('tata usaha') ||
      userUsernameLower.includes('tata_usaha') ||
      userNameLower.includes('endi soeprapto') ||
      userUsernameLower.includes('endi'));

  const isFormDisabled = isReadOnlyUser || (lockDoc.isLocked && !canLockUnlock);

  const subjectStorageKey = selectedSubject?.code || selectedSubjectId;

  // Load final grades, sumatif TP split doc & lock status + realtime bundle listeners
  useEffect(() => {
    let active = true;
    hasUnsavedTpEditRef.current = false;
    setTpScoresByStudentId({});
    setSumatifKktpByStudentId({});
    setSourceExamIdsByStudentId({});
    setLastCbtPullBanner('');
    setIsLoading(true);
    void Promise.all([
      loadFinalGradesFromCloud(
        selectedYear,
        selectedSemester,
        selectedClass,
        selectedSubjectId,
        profile.npsn
      ),
      loadAllAssessmentsForClassFromCloud(
        selectedYear,
        selectedSemester,
        selectedClass,
        profile.npsn
      ),
      loadSumatifTpFromCloud(
        selectedYear,
        selectedSemester,
        selectedClass,
        subjectStorageKey,
        profile.npsn
      ),
    ]).then(([map, , sumatifTpDoc]) => {
      if (!active) return;
      setGradesMap(map);
      if (sumatifTpDoc?.itemsByStudentId && !hasUnsavedTpEditRef.current) {
        const nextTp: Record<string, Record<string, number | ''>> = {};
        const nextCat: Record<string, Record<string, KktpCategoryCode>> = {};
        const nextSrc: Record<string, string[]> = {};
        Object.entries(sumatifTpDoc.itemsByStudentId).forEach(([stId, rec]) => {
          nextTp[stId] = rec.tpScores || {};
          if (rec.tpKktpCategories) {
            nextCat[stId] = sanitizeKktpCategoryMap(rec.tpKktpCategories);
          }
          nextSrc[stId] = rec.sourceExamIds || [];
        });
        setTpScoresByStudentId(nextTp);
        setSumatifKktpByStudentId(nextCat);
        setSourceExamIdsByStudentId(nextSrc);
      }
      setIsLoading(false);
    });

    void loadFinalGradeLockStatus(profile.npsn).then((docData) => {
      if (active) setLockDoc(docData);
    });

    const unsubLock = subscribeFinalGradeLock(profile.npsn, (newLock) => {
      if (active) setLockDoc(newLock);
    });

    const unsubGrades = subscribeToFinalGradeBundle({
      academicYear: selectedYear,
      semester: selectedSemester,
      className: selectedClass,
      subjectId: selectedSubjectId,
      npsn: profile.npsn,
      onUpdate: (liveMap) => {
        if (!active) return;
        setGradesMap(liveMap);
      },
    });

    const unsubSumatifTp = subscribeToSumatifTpDoc({
      academicYear: selectedYear,
      semester: selectedSemester,
      className: selectedClass,
      subjectCodeOrId: subjectStorageKey,
      npsn: profile.npsn,
      onUpdate: (liveDoc) => {
        if (!active || !liveDoc?.itemsByStudentId || hasUnsavedTpEditRef.current) return;
        const nextTp: Record<string, Record<string, number | ''>> = {};
        const nextCat: Record<string, Record<string, KktpCategoryCode>> = {};
        const nextSrc: Record<string, string[]> = {};
        Object.entries(liveDoc.itemsByStudentId).forEach(([stId, rec]) => {
          nextTp[stId] = rec.tpScores || {};
          if (rec.tpKktpCategories) {
            nextCat[stId] = sanitizeKktpCategoryMap(rec.tpKktpCategories);
          }
          nextSrc[stId] = rec.sourceExamIds || [];
        });
        setTpScoresByStudentId(nextTp);
        setSumatifKktpByStudentId(nextCat);
        setSourceExamIdsByStudentId(nextSrc);
      },
    });

    const unsubAssessments = subscribeToClassAssessmentsBundle({
      academicYear: selectedYear,
      semester: selectedSemester,
      className: selectedClass,
      npsn: profile.npsn,
      onUpdate: () => {
        if (!active) return;
        setGradesMap((prev) => ({ ...prev }));
      },
    });

    return () => {
      active = false;
      unsubLock();
      unsubGrades();
      unsubSumatifTp();
      unsubAssessments();
    };
  }, [selectedYear, selectedSemester, selectedClass, selectedSubjectId, subjectStorageKey, profile.npsn]);

  // Resolve master TP Reguler dari state kurikulum + opsional bundled/cp_tp Firestore
  const effectiveSelectedSubject = useMemo(() => {
    if (!selectedSubject) return selectedSubject;
    const bundledList: Subject[] | undefined =
      bundledCpTpDoc?.subjectsByClass?.[selectedClass] ||
      bundledCpTpDoc?.[selectedClass];
    const bundledSub = Array.isArray(bundledList)
      ? bundledList.find(
          (b) =>
            b.id === selectedSubject.id ||
            areSubjectsEquivalent(b, selectedSubject) ||
            (b.name || '').toLowerCase() === (selectedSubject.name || '').toLowerCase()
        )
      : undefined;
    const bundledTps = Array.isArray(bundledSub?.tujuanPembelajaran)
      ? bundledSub!.tujuanPembelajaran.filter(Boolean)
      : [];
    const localTps = Array.isArray(selectedSubject.tujuanPembelajaran)
      ? selectedSubject.tujuanPembelajaran.filter(Boolean)
      : [];
    if (localTps.length === 0 && bundledTps.length > 0) {
      return { ...selectedSubject, tujuanPembelajaran: bundledTps };
    }
    return selectedSubject;
  }, [selectedSubject, bundledCpTpDoc, selectedClass]);

  const effectiveInklusiItems = useMemo(
    () => (inklusiItems.length > 0 ? inklusiItems : getLocalInklusiCpTpItems()),
    [inklusiItems]
  );

  // Ensure local state for each filtered student (including adaptive TP for Inklusi/PDBK)
  const studentRows = useMemo(() => {
    return filteredStudents.map((st) => {
      const docKey = `${selectedYear}_${selectedSemester}_${selectedClass}_${selectedSubjectId}_${st.id}`;
      const existing = gradesMap[docKey];
      const adaptive = resolveAdaptiveCurriculumForStudent({
        student: st,
        subject: effectiveSelectedSubject,
        className: selectedClass,
        semester: selectedSemester,
        inklusiItems: effectiveInklusiItems,
        inclusionKktpMap,
        academicYear: selectedYear,
      });
      return {
        student: st,
        docKey,
        adaptive,
        nilaiAkhir: existing?.nilaiAkhir !== undefined ? existing.nilaiAkhir : '',
        tpTerbaik: existing?.tpTerbaik || [],
        tpKurang: existing?.tpKurang || [],
        tpKktpCategories: existing?.tpKktpCategories || {},
        deskripsiManual: existing?.deskripsiManual || '',
        deskripsiOtomatis: existing?.deskripsiOtomatis || '',
      };
    });
  }, [
    filteredStudents,
    gradesMap,
    selectedYear,
    selectedSemester,
    selectedClass,
    selectedSubjectId,
    effectiveSelectedSubject,
    effectiveInklusiItems,
    inclusionKktpMap,
  ]);

  const subjectInclusionKktp = useMemo(
    () =>
      getEffectiveInclusionKktpForSubject(
        selectedClass,
        effectiveSelectedSubject,
        effectiveSelectedSubject?.kktp || 75,
        inclusionKktpMap
      ),
    [selectedClass, effectiveSelectedSubject, inclusionKktpMap]
  );

  const subjectInclusionIntervals = useMemo(
    () => computeKktpIntervals(subjectInclusionKktp.ambang),
    [subjectInclusionKktp.ambang]
  );

  const hasInclusionStudentInSubject = useMemo(
    () => studentRows.some((r) => r.adaptive.isInklusi),
    [studentRows]
  );

  type RowEditItem = {
    nilaiAkhir: number | '';
    tpTerbaik: number[];
    tpKurang: number[];
    tpKktpCategories: Record<string, KktpCategoryCode>;
    deskripsiManual?: string;
  };

  const [rowEdits, setRowEdits] = useState<Record<string, RowEditItem>>({});
  const lastHydratedContextRef = useRef<string>('');
  const activeFilterContextKey = `${selectedYear}__${selectedSemester}__${selectedClass}__${selectedSubjectId}`;

  useEffect(() => {
    const contextChanged = lastHydratedContextRef.current !== activeFilterContextKey;
    if (contextChanged) {
      lastHydratedContextRef.current = activeFilterContextKey;
      hasUnsavedTpEditRef.current = false;
    }

    setRowEdits((prev) => {
      const nextEdits: Record<string, RowEditItem> = {};

      studentRows.forEach((r) => {
        const stId = r.student.id;
        if (!contextChanged && hasUnsavedTpEditRef.current && prev[stId]) {
          const cleanCat = sanitizeKktpCategoryMap(prev[stId].tpKktpCategories);
          const legacy = deriveLegacyTpListsFromCategories(cleanCat);
          nextEdits[stId] = {
            ...prev[stId],
            tpKktpCategories: cleanCat,
            tpTerbaik: legacy.tpTerbaik,
            tpKurang: legacy.tpKurang,
          };
          return;
        }

        const studentTpScores = tpScoresByStudentId[stId] || {};
        const hasNumericTp = Object.values(studentTpScores).some(
          (v) => v !== '' && v !== null && v !== undefined && Number.isFinite(Number(v))
        );

        const storedSumatifCat = sanitizeKktpCategoryMap(sumatifKktpByStudentId[stId]);
        const storedGradeCat = sanitizeKktpCategoryMap(r.tpKktpCategories);

        let initialNilai = r.nilaiAkhir;
        let initialCategories: Record<string, KktpCategoryCode> = {};

        if (Object.keys(storedGradeCat).length > 0) {
          initialCategories = storedGradeCat;
        } else if (Object.keys(storedSumatifCat).length > 0) {
          initialCategories = storedSumatifCat;
        } else if (hasNumericTp) {
          const autoDesc = formatSumatifTpAutoDescription({
            student: r.student,
            tpScores: studentTpScores,
            tpDescriptions: r.adaptive.tps,
            ambangKktp: r.adaptive.ambangKktp,
          });
          initialCategories = autoDesc.tpKktpCategories;
        } else if (r.tpTerbaik.length > 0 || r.tpKurang.length > 0) {
          initialCategories = deriveCategoriesFromLegacyTpLists({
            tpTerbaik: r.tpTerbaik,
            tpKurang: r.tpKurang,
            tpScores: studentTpScores,
            ambangKktp: r.adaptive.ambangKktp,
            nilaiAkhir: initialNilai,
          });
        }

        if (hasNumericTp && initialNilai === '') {
          initialNilai = computeAverageOfTpScores(studentTpScores, r.adaptive.tps.length);
        }

        const legacy = deriveLegacyTpListsFromCategories(initialCategories);
        nextEdits[stId] = {
          nilaiAkhir: initialNilai,
          tpTerbaik: legacy.tpTerbaik,
          tpKurang: legacy.tpKurang,
          tpKktpCategories: initialCategories,
          deskripsiManual: r.deskripsiManual || '',
        };
      });

      return nextEdits;
    });
  }, [studentRows, tpScoresByStudentId, sumatifKktpByStudentId, activeFilterContextKey]);

  const getTpList = (): string[] => {
    if (effectiveSelectedSubject?.tujuanPembelajaran && effectiveSelectedSubject.tujuanPembelajaran.length > 0) {
      return effectiveSelectedSubject.tujuanPembelajaran;
    }
    return [
      'Memahami konsep dasar materi dan mengaplikasikannya dalam kehidupan sehari-hari.',
      'Menyusun argumen logis, membaca pemahaman, serta menyelesaikan latihan soal secara mandiri.',
      'Melakukan praktik atau eksperimen terbimbing dengan ketelitian dan tanggung jawab.',
      'Menunjukkan kerja sama kelompok, kreativitas, dan kedisiplinan dalam menyelesaikan proyek belajar.',
    ];
  };

  const tpList = getTpList();

  const activeTpCount = useMemo(
    () => Math.max(tpList.length, ...studentRows.map((r) => r.adaptive.tps.length), 1),
    [tpList.length, studentRows]
  );

  const dynamicTpKeys = useMemo(
    () => Array.from({ length: activeTpCount }, (_, i) => `TP_${i + 1}`),
    [activeTpCount]
  );

  const generateAutoDescription = (
    tpBest: number[],
    tpWorst: number[],
    studentTpList: string[] = tpList,
    student?: Student | null,
    deskripsiManual?: string,
    studentTpScores?: Record<string, number | ''>,
    ambangKktp: number = 75,
    tpKktpCategories?: Record<string, KktpCategoryCode>
  ): string => {
    if (deskripsiManual && deskripsiManual.trim()) {
      return deskripsiManual.trim();
    }
    const cleanCategories = sanitizeKktpCategoryMap(tpKktpCategories);
    if (Object.keys(cleanCategories).length > 0) {
      return formatSumatifTpAutoDescription({
        student,
        tpScores: studentTpScores || {},
        tpDescriptions: studentTpList,
        ambangKktp,
        overrideKktpCategories: cleanCategories,
      }).deskripsi;
    }
    const sanitized = sanitizeDisjointTpPair(tpBest, tpWorst, 'best');
    if (sanitized.tpTerbaik.length > 0 || sanitized.tpKurang.length > 0) {
      return formatSumatifTpAutoDescription({
        student,
        tpScores: studentTpScores || {},
        tpDescriptions: studentTpList,
        ambangKktp,
        overrideTpTerbaik: sanitized.tpTerbaik,
        overrideTpKurang: sanitized.tpKurang,
      }).deskripsi;
    }
    return formatAutoRaporDescription({
      student,
      tpTerbaik: [],
      tpKurang: [],
      tpList: studentTpList,
      deskripsiManual,
    });
  };

  const handleToggleTpKktpCategory = (
    studentId: string,
    catCode: KktpCategoryCode,
    tpNum: number
  ) => {
    if (isFormDisabled) {
      showToast(
        isReadOnlyUser
          ? 'Mode Lihat Saja tidak diizinkan mengubah nilai.'
          : 'Form Input Nilai Akhir terkunci oleh Administrator / Tata Usaha.',
        'error'
      );
      return;
    }

    const tpKey = `TP_${tpNum}`;
    const currentSnap = rowEdits[studentId];
    const currentCode = currentSnap?.tpKktpCategories?.[tpKey];
    if (currentCode && currentCode !== catCode) {
      showToast(
        `TP ${tpNum} sudah terisi di kategori ${KKTP_LABEL_BY_CODE[currentCode]} dan tidak boleh sama di kategori lain.`,
        'error'
      );
      return;
    }

    hasUnsavedTpEditRef.current = true;

    setRowEdits((prev) => {
      const current: RowEditItem = prev[studentId] || {
        nilaiAkhir: '',
        tpTerbaik: [],
        tpKurang: [],
        tpKktpCategories: {},
        deskripsiManual: '',
      };
      const nextCats = sanitizeKktpCategoryMap(current.tpKktpCategories);
      const existing = nextCats[tpKey];
      if (existing && existing !== catCode) {
        return prev;
      }
      if (existing === catCode) {
        delete nextCats[tpKey];
      } else {
        nextCats[tpKey] = catCode;
      }
      const legacy = deriveLegacyTpListsFromCategories(nextCats);
      return {
        ...prev,
        [studentId]: {
          ...current,
          tpKktpCategories: nextCats,
          tpTerbaik: legacy.tpTerbaik,
          tpKurang: legacy.tpKurang,
        },
      };
    });
  };

  const handleFieldChange = (
    studentId: string,
    field: 'nilaiAkhir' | 'deskripsiManual',
    val: any
  ) => {
    if (isFormDisabled) {
      showToast(
        isReadOnlyUser
          ? 'Mode Lihat Saja tidak diizinkan mengubah nilai.'
          : 'Form Input Nilai Akhir terkunci oleh Administrator / Tata Usaha.',
        'error'
      );
      return;
    }

    hasUnsavedTpEditRef.current = true;

    setRowEdits((prev) => {
      const current: RowEditItem = prev[studentId] || {
        nilaiAkhir: '',
        tpTerbaik: [],
        tpKurang: [],
        tpKktpCategories: {},
        deskripsiManual: '',
      };
      return {
        ...prev,
        [studentId]: {
          ...current,
          [field]:
            field === 'nilaiAkhir'
              ? val === ''
                ? ''
                : Math.max(0, Math.min(100, Number(val)))
              : String(val ?? ''),
        },
      };
    });
  };

  const handleTpScoreChange = (studentId: string, tpKey: string, rawVal: string) => {
    if (isFormDisabled) {
      showToast(
        isReadOnlyUser
          ? 'Mode Lihat Saja tidak diizinkan mengubah nilai.'
          : 'Form Input Nilai Akhir terkunci oleh Administrator / Tata Usaha.',
        'error'
      );
      return;
    }

    hasUnsavedTpEditRef.current = true;
    const prevStudentTp = tpScoresByStudentId[studentId] || {};
    const prevHadNumericTp = Object.values(prevStudentTp).some(
      (v) => v !== '' && v !== null && v !== undefined && Number.isFinite(Number(v))
    );

    const sanitizedVal: number | '' =
      rawVal.trim() === ''
        ? ''
        : Math.max(0, Math.min(100, Math.round(Number(rawVal))));

    const nextStudentTp: Record<string, number | ''> = {
      ...prevStudentTp,
      [tpKey]: sanitizedVal,
    };

    setTpScoresByStudentId((prev) => ({
      ...prev,
      [studentId]: nextStudentTp,
    }));

    const row = studentRows.find((r) => r.student.id === studentId);
    if (!row) return;

    const avg = computeAverageOfTpScores(nextStudentTp, Math.max(row.adaptive.tps.length, activeTpCount));
    const autoDesc = formatSumatifTpAutoDescription({
      student: row.student,
      tpScores: nextStudentTp,
      tpDescriptions: row.adaptive.tps,
      ambangKktp: row.adaptive.ambangKktp,
    });

    setRowEdits((prev) => {
      const current: RowEditItem = prev[studentId] || {
        nilaiAkhir: '',
        tpTerbaik: [],
        tpKurang: [],
        tpKktpCategories: {},
        deskripsiManual: '',
      };
      return {
        ...prev,
        [studentId]: {
          ...current,
          nilaiAkhir: avg !== '' ? avg : prevHadNumericTp ? '' : current.nilaiAkhir,
          tpKktpCategories: autoDesc.tpKktpCategories,
          tpTerbaik: autoDesc.tpTerbaik,
          tpKurang: autoDesc.tpKurang,
        },
      };
    });
  };

  const handlePullTpFromSemesterCbt = () => {
    if (isFormDisabled) {
      showToast(
        isReadOnlyUser
          ? 'Mode Lihat Saja tidak diizinkan menarik nilai CBT.'
          : 'Form Input Nilai Akhir terkunci oleh Administrator / Tata Usaha.',
        'error'
      );
      return;
    }
    if (!effectiveSelectedSubject) {
      showToast('Pilih Mata Pelajaran aktif terlebih dahulu.', 'error');
      return;
    }

    const nonTkaExams = getStoredCBTExams().filter(isNonTkaCbtExam);
    const nonTkaResults = getStoredCBTResults().filter(
      (r) => !isTkaResultEntry(r) && isNonTkaCbtExam(r)
    );

    const pullRes = pullTpScoresFromSemesterCbt({
      academicYear: selectedYear,
      semester: selectedSemester,
      className: selectedClass,
      subject: effectiveSelectedSubject,
      students: filteredStudents,
      exams: nonTkaExams,
      results: nonTkaResults,
      inklusiItems: effectiveInklusiItems,
      inclusionKktpMap,
    });

    if (pullRes.matchedStudentCount === 0) {
      showToast(
        `Belum ditemukan hasil CBT Non-TKA yang terpetakan ke TP untuk ${effectiveSelectedSubject.name} di ${selectedClass} (${selectedSemester} ${selectedYear}). Pastikan butir soal CBT sudah memilih Tujuan Pembelajaran (TP).`,
        'error'
      );
      return;
    }

    hasUnsavedTpEditRef.current = true;
    const nextTpByStudent: Record<string, Record<string, number | ''>> = {
      ...tpScoresByStudentId,
    };
    const nextEdits: Record<string, RowEditItem> = { ...rowEdits };

    studentRows.forEach((row) => {
      const pulledSlots = pullRes.tpScoresByStudentId[row.student.id];
      if (!pulledSlots) return;

      const mergedStudentTp: Record<string, number | ''> = {
        ...(nextTpByStudent[row.student.id] || {}),
        ...pulledSlots,
      };
      nextTpByStudent[row.student.id] = mergedStudentTp;

      const avg = computeAverageOfTpScores(mergedStudentTp, row.adaptive.tps.length);
      const autoDesc = formatSumatifTpAutoDescription({
        student: row.student,
        tpScores: mergedStudentTp,
        tpDescriptions: row.adaptive.tps,
        ambangKktp: row.adaptive.ambangKktp,
      });

      const currentEdit: RowEditItem = nextEdits[row.student.id] || {
        nilaiAkhir: '',
        tpTerbaik: [],
        tpKurang: [],
        tpKktpCategories: {},
        deskripsiManual: '',
      };

      nextEdits[row.student.id] = {
        ...currentEdit,
        nilaiAkhir: avg !== '' ? avg : currentEdit.nilaiAkhir,
        tpKktpCategories: autoDesc.tpKktpCategories,
        tpTerbaik: autoDesc.tpTerbaik,
        tpKurang: autoDesc.tpKurang,
      };
    });

    setTpScoresByStudentId(nextTpByStudent);
    setSourceExamIdsByStudentId((prev) => ({
      ...prev,
      ...pullRes.matchedExamIdsByStudentId,
    }));
    setRowEdits(nextEdits);
    const examListLabel = pullRes.sourceExamLabels.join(', ');
    setLastCbtPullBanner(
      `Berhasil menarik nilai TP dari ${pullRes.matchedExamCount} paket CBT Non-TKA semester ini (${examListLabel}) untuk ${pullRes.matchedStudentCount} siswa. Klik "Simpan Semua Nilai Akhir" untuk menyimpan ke Cloud Firestore.`
    );
    showToast(
      `Nilai TP dari CBT semester ini (${examListLabel}) berhasil ditarik untuk ${pullRes.matchedStudentCount} siswa!`,
      'success'
    );
  };

  const buildSuggestedCategoriesForRow = (
    student: Student,
    stTpScores: Record<string, number | ''>,
    tps: string[],
    ambangKktp: number,
    nilaiAkhir: number | ''
  ): Record<string, KktpCategoryCode> => {
    const hasNumericTp = Object.values(stTpScores).some(
      (v) => v !== '' && v !== null && v !== undefined && Number.isFinite(Number(v))
    );
    if (hasNumericTp) {
      return formatSumatifTpAutoDescription({
        student,
        tpScores: stTpScores,
        tpDescriptions: tps,
        ambangKktp,
      }).tpKktpCategories;
    }

    const score = nilaiAkhir === '' ? 80 : Number(nilaiAkhir);
    const maxTp = tps.length;
    const catCode = classifyKktpScore(score, ambangKktp).bracket.code;
    const cats: Record<string, KktpCategoryCode> = {};

    if (catCode === 'SB') {
      if (maxTp >= 1) cats.TP_1 = 'SB';
      if (maxTp >= 2) cats.TP_2 = 'SB';
      if (maxTp >= 3) cats.TP_3 = 'B';
    } else if (catCode === 'B') {
      if (maxTp >= 1) cats.TP_1 = 'B';
      if (maxTp >= 2) cats.TP_2 = 'B';
      if (maxTp >= 3) cats.TP_3 = 'C';
    } else if (catCode === 'C') {
      if (maxTp >= 1) cats.TP_1 = 'C';
      if (maxTp >= 2) cats.TP_2 = 'C';
      if (maxTp >= 3) cats.TP_3 = 'PI';
    } else {
      if (maxTp >= 1) cats.TP_1 = 'C';
      if (maxTp >= 2) cats.TP_2 = 'PI';
      if (maxTp >= 3) cats.TP_3 = 'PI';
    }
    return cats;
  };

  const handleAutoSuggestAllTp = () => {
    if (isFormDisabled) {
      showToast('Form nilai akhir terkunci.', 'error');
      return;
    }
    hasUnsavedTpEditRef.current = true;
    const nextEdits: Record<string, RowEditItem> = { ...rowEdits };
    let updatedCount = 0;

    studentRows.forEach((r) => {
      const current: RowEditItem = nextEdits[r.student.id] || {
        nilaiAkhir: '',
        tpTerbaik: [],
        tpKurang: [],
        tpKktpCategories: {},
      };
      const stTpScores = tpScoresByStudentId[r.student.id] || {};
      const nextCats = buildSuggestedCategoriesForRow(
        r.student,
        stTpScores,
        r.adaptive.tps,
        r.adaptive.ambangKktp,
        current.nilaiAkhir
      );
      const legacy = deriveLegacyTpListsFromCategories(nextCats);
      nextEdits[r.student.id] = {
        ...current,
        tpKktpCategories: nextCats,
        tpTerbaik: legacy.tpTerbaik,
        tpKurang: legacy.tpKurang,
      };
      updatedCount += 1;
    });

    setRowEdits(nextEdits);
    showToast(`Berhasil menyusun saran otomatis TP KKTP untuk ${updatedCount} peserta didik!`, 'success');
  };

  const handleAutoSuggestSingleStudent = (studentId: string) => {
    if (isFormDisabled) return;
    const r = studentRows.find((x) => x.student.id === studentId);
    if (!r) return;

    hasUnsavedTpEditRef.current = true;
    const current: RowEditItem = rowEdits[studentId] || {
      nilaiAkhir: '',
      tpTerbaik: [],
      tpKurang: [],
      tpKktpCategories: {},
    };
    const stTpScores = tpScoresByStudentId[studentId] || {};
    const nextCats = buildSuggestedCategoriesForRow(
      r.student,
      stTpScores,
      r.adaptive.tps,
      r.adaptive.ambangKktp,
      current.nilaiAkhir
    );
    const legacy = deriveLegacyTpListsFromCategories(nextCats);

    setRowEdits((prev) => ({
      ...prev,
      [studentId]: {
        ...current,
        tpKktpCategories: nextCats,
        tpTerbaik: legacy.tpTerbaik,
        tpKurang: legacy.tpKurang,
      },
    }));
    showToast(`Saran TP KKTP disesuaikan untuk ${r.student.nama}`, 'success');
  };

  const handleResetStudentTp = (studentId: string, which?: 'all' | KktpCategoryCode) => {
    if (isFormDisabled) return;
    hasUnsavedTpEditRef.current = true;
    setRowEdits((prev) => {
      const current: RowEditItem = prev[studentId] || {
        nilaiAkhir: '',
        tpTerbaik: [],
        tpKurang: [],
        tpKktpCategories: {},
      };
      if (!which || which === 'all') {
        return {
          ...prev,
          [studentId]: {
            ...current,
            tpKktpCategories: {},
            tpTerbaik: [],
            tpKurang: [],
          },
        };
      }
      const nextCats = sanitizeKktpCategoryMap(current.tpKktpCategories);
      Object.entries(nextCats).forEach(([k, code]) => {
        if (code === which) delete nextCats[k];
      });
      const legacy = deriveLegacyTpListsFromCategories(nextCats);
      return {
        ...prev,
        [studentId]: {
          ...current,
          tpKktpCategories: nextCats,
          tpTerbaik: legacy.tpTerbaik,
          tpKurang: legacy.tpKurang,
        },
      };
    });
  };

  const handleDownloadExcelTemplate = async () => {
    if (!effectiveSelectedSubject) return;
    setIsDownloadingTemplate(true);
    try {
      // Pastikan menyertakan master CP & TP terbaru (termasuk opsional bundled/cp_tp)
      let latestBundled = bundledCpTpDoc;
      if (!latestBundled) {
        latestBundled = await loadBundledCpTpFromCloud(profile.npsn);
        if (latestBundled) setBundledCpTpDoc(latestBundled);
      }
      const adaptiveByStudentId: Record<
        string,
        { isInklusi: boolean; jenisInklusi: string; ambangKktp: number; tps: string[] }
      > = {};
      studentRows.forEach((r) => {
        adaptiveByStudentId[r.student.id] = {
          isInklusi: r.adaptive.isInklusi,
          jenisInklusi: r.adaptive.jenisInklusi,
          ambangKktp: r.adaptive.ambangKktp,
          tps: r.adaptive.tps,
        };
      });
      const fileName = await downloadFinalGradeTemplateXlsx({
        students: filteredStudents,
        subject: effectiveSelectedSubject,
        allClassSubjects: availableSubjects,
        activeClass: selectedClass,
        activeYear: selectedYear,
        activeSemester: selectedSemester,
        tpList,
        inklusiItems: effectiveInklusiItems,
        adaptiveByStudentId,
        existingEdits: rowEdits,
      });
      showToast(
        `Template Excel Nilai (${fileName}) dengan dropdown TP Reguler & Inklusi berhasil diunduh.`,
        'success'
      );
    } catch (err: any) {
      showToast(`Gagal mengunduh template: ${err?.message || ''}`, 'error');
    } finally {
      setIsDownloadingTemplate(false);
    }
  };

  const handleExecuteImportExcel = async () => {
    if (!importFile) return;
    if (isFormDisabled) {
      showToast('Form Input Nilai Akhir terkunci.', 'error');
      return;
    }
    setIsImporting(true);
    try {
      const adaptiveByStudentId: Record<
        string,
        { isInklusi: boolean; ambangKktp: number; maxTpCount: number; tps: string[] }
      > = {};
      studentRows.forEach((r) => {
        adaptiveByStudentId[r.student.id] = {
          isInklusi: r.adaptive.isInklusi,
          ambangKktp: r.adaptive.ambangKktp,
          maxTpCount: r.adaptive.tps.length,
          tps: r.adaptive.tps,
        };
      });

      const res = await parseFinalGradeExcel({
        file: importFile,
        students: filteredStudents,
        tpList,
        maxTpCount: tpList.length,
        adaptiveByStudentId,
      });

      const nextEdits: Record<string, RowEditItem> = { ...rowEdits };

      Object.entries(res.parsedEdits).forEach(([stId, edit]) => {
        const stRow = studentRows.find((r) => r.student.id === stId);
        const sanitized = sanitizeDisjointTpPair(edit.tpTerbaik, edit.tpKurang, 'best');
        const derivedCats = deriveCategoriesFromLegacyTpLists({
          tpTerbaik: sanitized.tpTerbaik,
          tpKurang: sanitized.tpKurang,
          ambangKktp: stRow?.adaptive.ambangKktp || 75,
          nilaiAkhir: edit.nilaiAkhir,
        });
        nextEdits[stId] = {
          nilaiAkhir: edit.nilaiAkhir,
          tpTerbaik: sanitized.tpTerbaik,
          tpKurang: sanitized.tpKurang,
          tpKktpCategories: derivedCats,
          deskripsiManual: edit.deskripsiManual ?? '',
        };
      });
      setRowEdits(nextEdits);

      // Susun item lengkap & langsung simpan aman via Nested Field Merge
      const itemsToPersist: FinalGradeItem[] = [];
      const nextMap: Record<string, FinalGradeItem> = { ...gradesMap };
      const importedStudentsForInduk: Student[] = [];

      studentRows.forEach((r) => {
        const importedEdit = res.parsedEdits[r.student.id];
        if (!importedEdit) return;
        if (
          importedEdit.nilaiAkhir === '' &&
          importedEdit.tpTerbaik.length === 0 &&
          importedEdit.tpKurang.length === 0 &&
          !importedEdit.deskripsiManual
        ) {
          return;
        }
        const importedCats = deriveCategoriesFromLegacyTpLists({
          tpTerbaik: importedEdit.tpTerbaik,
          tpKurang: importedEdit.tpKurang,
          ambangKktp: r.adaptive.ambangKktp,
          nilaiAkhir: importedEdit.nilaiAkhir,
        });
        const desc = generateAutoDescription(
          importedEdit.tpTerbaik,
          importedEdit.tpKurang,
          r.adaptive.tps,
          r.student,
          importedEdit.deskripsiManual,
          undefined,
          r.adaptive.ambangKktp,
          importedCats
        );
        const item: FinalGradeItem = {
          id: r.docKey,
          studentId: r.student.id,
          className: selectedClass,
          subjectId: selectedSubjectId,
          academicYear: selectedYear,
          semester: selectedSemester,
          nilaiAkhir: importedEdit.nilaiAkhir,
          tpTerbaik: importedEdit.tpTerbaik,
          tpKurang: importedEdit.tpKurang,
          tpKktpCategories: importedCats,
          deskripsiOtomatis: desc,
          ...(importedEdit.deskripsiManual
            ? { deskripsiManual: importedEdit.deskripsiManual }
            : {}),
          inputMode: 'manual_final',
          updatedAt: new Date().toISOString(),
          updatedBy: activeUser.name,
        };
        nextMap[r.docKey] = item;
        itemsToPersist.push(item);
        importedStudentsForInduk.push(r.student);
      });

      if (itemsToPersist.length > 0) {
        await saveFinalGradesBatchWithNestedMerge(itemsToPersist, profile.npsn);
        setGradesMap(nextMap);
        try {
          await Promise.allSettled(
            importedStudentsForInduk.map((st) =>
              syncRaporSemesterToBukuInduk({
                student: st,
                academicYear: selectedYear,
                semester: selectedSemester,
                className: selectedClass,
                subjects: availableSubjects,
                npsn: profile.npsn,
              })
            )
          );
        } catch {
          // Sinkronisasi Buku Induk non-blocking
        }
      }

      showToast(
        `${res.summaryMessage} Ceklis TP, narasi Nama Panggilan, dan simpan Nested Field Merge berhasil diterapkan.`,
        'success'
      );
      setIsImportModalOpen(false);
      setImportFile(null);
    } catch (err: any) {
      showToast(`Gagal mengimpor/menyimpan nilai akhir: ${formatFirebaseTechnicalError(err).display}`, 'error');
    } finally {
      setIsImporting(false);
    }
  };

  const handleSaveAll = async () => {
    if (isFormDisabled) {
      showToast(
        isReadOnlyUser
          ? 'Mode Lihat Saja tidak diizinkan menyimpan nilai.'
          : 'Form Input Nilai Akhir terkunci oleh Administrator / Tata Usaha.',
        'error'
      );
      return;
    }
    guardReadOnlyFirestore('Simpan Nilai Akhir Rapor');

    setIsSaving(true);
    try {
      const itemsToSave: FinalGradeItem[] = [];
      const nextMap: Record<string, FinalGradeItem> = { ...gradesMap };
      const sumatifItemsByStudentId: Record<string, SumatifTpStudentRecord> = {};

      const updatedStudentsForInduk: Student[] = [];
      studentRows.forEach((r) => {
        const edit: RowEditItem = rowEdits[r.student.id] || {
          nilaiAkhir: '',
          tpTerbaik: [],
          tpKurang: [],
          tpKktpCategories: {},
          deskripsiManual: '',
        };
        const studentTpScores = tpScoresByStudentId[r.student.id] || {};
        const hasNumericTp = Object.values(studentTpScores).some(
          (v) => v !== '' && v !== null && v !== undefined && Number.isFinite(Number(v))
        );
        const cleanCats = sanitizeKktpCategoryMap(edit.tpKktpCategories);
        const hasCategoryChecks = Object.keys(cleanCats).length > 0;

        if (
          edit.nilaiAkhir === '' &&
          !hasNumericTp &&
          !hasCategoryChecks &&
          edit.tpTerbaik.length === 0 &&
          edit.tpKurang.length === 0 &&
          !edit.deskripsiManual?.trim()
        ) {
          return;
        }

        const sanitizedEditTp = hasCategoryChecks
          ? deriveLegacyTpListsFromCategories(cleanCats)
          : sanitizeDisjointTpPair(edit.tpTerbaik, edit.tpKurang, 'best');

        const computedFinalFromTp = hasNumericTp
          ? computeAverageOfTpScores(studentTpScores, r.adaptive.tps.length)
          : '';
        const finalScoreToSave =
          edit.nilaiAkhir !== '' ? edit.nilaiAkhir : computedFinalFromTp;

        const desc = generateAutoDescription(
          sanitizedEditTp.tpTerbaik,
          sanitizedEditTp.tpKurang,
          r.adaptive.tps,
          r.student,
          edit.deskripsiManual,
          studentTpScores,
          r.adaptive.ambangKktp,
          cleanCats
        );

        sumatifItemsByStudentId[r.student.id] = {
          studentId: r.student.id,
          studentName: r.student.nama,
          nisn: r.student.nisn || '',
          tpScores: studentTpScores,
          nilaiAkhir: finalScoreToSave,
          tpTerbaik: sanitizedEditTp.tpTerbaik,
          tpKurang: sanitizedEditTp.tpKurang,
          tpKktpCategories: cleanCats,
          deskripsiRapor: desc,
          isInklusi: r.adaptive.isInklusi,
          ambangKktp: r.adaptive.ambangKktp,
          sourceExamIds: sourceExamIdsByStudentId[r.student.id] || [],
          updatedAt: new Date().toISOString(),
        };

        const item: FinalGradeItem = {
          id: r.docKey,
          studentId: r.student.id,
          className: selectedClass,
          subjectId: selectedSubjectId,
          academicYear: selectedYear,
          semester: selectedSemester,
          nilaiAkhir: finalScoreToSave,
          tpTerbaik: sanitizedEditTp.tpTerbaik,
          tpKurang: sanitizedEditTp.tpKurang,
          tpKktpCategories: cleanCats,
          deskripsiOtomatis: desc,
          ...(edit.deskripsiManual?.trim()
            ? { deskripsiManual: edit.deskripsiManual.trim() }
            : {}),
          inputMode: 'manual_final',
          updatedAt: new Date().toISOString(),
          updatedBy: activeUser.name,
        };

        nextMap[r.docKey] = item;
        itemsToSave.push(item);
        updatedStudentsForInduk.push(r.student);
      });

      // 1. Simpan dokumen terpisah Penilaian Sumatif per TP per [tahun_ajaran]_[semester]_[rombel]_[kode_mapel]
      await saveSumatifTpToCloud(
        {
          academicYear: selectedYear,
          semester: selectedSemester,
          className: selectedClass,
          subjectId: selectedSubjectId,
          subjectCode: selectedSubject?.code || selectedSubjectId,
          subjectName: selectedSubject?.name || selectedSubjectId,
          activeTpLabels: tpList.map((desc, idx) => ({
            kode: `TP_${idx + 1}`,
            deskripsi: desc,
          })),
          itemsByStudentId: sumatifItemsByStudentId,
          updatedBy: activeUser.name || 'Guru',
        },
        profile.npsn
      );

      // 2. Sinkronkan ke koleksi final_grades untuk e-Rapor & Leger
      await saveFinalGradesBatchWithNestedMerge(itemsToSave, profile.npsn);
      hasUnsavedTpEditRef.current = false;
      setGradesMap(nextMap);

      // Rekam otomatis ke Buku Induk siswa dalam try/catch tanpa menimpa semester terdahulu
      try {
        await Promise.allSettled(
          updatedStudentsForInduk.map((st) =>
            syncRaporSemesterToBukuInduk({
              student: st,
              academicYear: selectedYear,
              semester: selectedSemester,
              className: selectedClass,
              subjects: availableSubjects,
              npsn: profile.npsn,
            })
          )
        );
      } catch {
        // Sinkronisasi Buku Induk non-blocking
      }

      showToast(
        'Nilai Sumatif per TP & Nilai Akhir Rapor berhasil disimpan langsung ke Firestore, disinkronkan ke e-Rapor, Leger & Buku Induk!',
        'success'
      );
    } catch (err: any) {
      showToast(`Gagal menyimpan nilai akhir ke Firestore: ${formatFirebaseTechnicalError(err).display}`, 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const handleOpenResetModal = () => {
    if (isFormDisabled) {
      showToast(
        isReadOnlyUser
          ? 'Mode Lihat Saja tidak diizinkan mengosongkan nilai.'
          : 'Form Input Nilai Akhir terkunci oleh Administrator / Tata Usaha.',
        'error'
      );
      return;
    }
    setIsResetConfirmOpen(true);
  };

  const executeResetAll = async () => {
    if (isFormDisabled) return;
    guardReadOnlyFirestore('Kosongkan Nilai Akhir Rapor');
    setIsResetConfirmOpen(false);
    setIsSaving(true);
    try {
      await Promise.all([
        clearFinalGradesForSubjectClass(
          selectedYear,
          selectedSemester,
          selectedClass,
          selectedSubjectId,
          profile.npsn
        ),
        clearSumatifTpFromCloud(
          selectedYear,
          selectedSemester,
          selectedClass,
          subjectStorageKey,
          profile.npsn
        ),
      ]);
      hasUnsavedTpEditRef.current = false;
      setGradesMap({});
      setTpScoresByStudentId({});
      setSumatifKktpByStudentId({});
      setSourceExamIdsByStudentId({});
      setLastCbtPullBanner('');
      const resetEdits: Record<string, RowEditItem> = {};
      studentRows.forEach((r) => {
        resetEdits[r.student.id] = {
          nilaiAkhir: '',
          tpTerbaik: [],
          tpKurang: [],
          tpKktpCategories: {},
          deskripsiManual: '',
        };
      });
      setRowEdits(resetEdits);
      showToast('Nilai Sumatif per TP & nilai akhir berhasil dikosongkan. Kembali ke perhitungan reguler.', 'success');
    } catch (err: any) {
      showToast(`Gagal mengosongkan nilai di Firestore: ${formatFirebaseTechnicalError(err).display}`, 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggleLock = async () => {
    if (!canLockUnlock) {
      showToast('Hanya Administrator, Tata Usaha, atau akun Endi Soeprapto yang memiliki otoritas mengunci/membuka nilai akhir.', 'error');
      return;
    }
    guardReadOnlyFirestore('Kunci/Buka Kunci Nilai Akhir');
    const nextLocked = !lockDoc.isLocked;
    try {
      await saveFinalGradeLockStatus(nextLocked, activeUser.name, profile.npsn);
      setLockDoc({ isLocked: nextLocked, updatedBy: activeUser.name, updatedAt: new Date().toISOString() });
      showToast(nextLocked ? 'Form Input Nilai Akhir BERHASIL DIKUNCI.' : 'Form Input Nilai Akhir DIBUKA KEMBALI.', 'success');
    } catch (err: any) {
      showToast(`Gagal mengubah kunci nilai akhir: ${formatFirebaseTechnicalError(err).display}`, 'error');
    }
  };

  return (
    <section className="space-y-6">
      {/* Header & Filter Bar */}
      <div className="bg-white p-6 rounded-3xl shadow-md border border-slate-100 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-extrabold uppercase bg-indigo-100 text-indigo-800 px-3 py-1 rounded-full">
                Modul Akademik {APP_VERSION.toUpperCase()}
              </span>
              {lockDoc.isLocked && (
                <span className="text-xs font-black uppercase bg-rose-100 text-rose-700 px-2.5 py-1 rounded-full flex items-center gap-1">
                  <Lock className="w-3.5 h-3.5" /> Terkunci
                </span>
              )}
            </div>
            <h2 className="text-xl font-display font-black text-slate-900 mt-1.5 flex items-center gap-2">
              <Award className="w-6 h-6 text-indigo-600" /> Input Nilai Akhir Rapor &amp; Tujuan Pembelajaran (TP)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Input nilai akhir langsung (0–100) dan ceklis TP Terbaik / Kurang untuk menyusun deskripsi rapor e-Rapor &amp; Leger secara instan.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {canLockUnlock && (
              <button
                type="button"
                onClick={() => void handleToggleLock()}
                className={`px-4 py-2.5 rounded-xl font-display font-black text-xs flex items-center gap-2 shadow-xs transition cursor-pointer ${
                  lockDoc.isLocked
                    ? 'bg-amber-500 hover:bg-amber-600 text-white'
                    : 'bg-slate-900 hover:bg-slate-800 text-white'
                }`}
              >
                {lockDoc.isLocked ? <Unlock className="w-4 h-4" /> : <Lock className="w-4 h-4" />}
                <span>{lockDoc.isLocked ? 'Buka Kunci Input' : 'Kunci Input Nilai Akhir'}</span>
              </button>
            )}

            {!isReadOnlyUser && (
              <>
                <button
                  type="button"
                  disabled={isDownloadingTemplate}
                  onClick={() => void handleDownloadExcelTemplate()}
                  title="Unduh Template Excel Nilai (.xlsx) dengan dropdown TP Reguler & TP Inklusi langsung dari master CP & TP"
                  className="px-3.5 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 disabled:opacity-60 text-slate-800 font-display font-black text-xs flex items-center gap-1.5 transition cursor-pointer"
                >
                  <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
                  <span>{isDownloadingTemplate ? 'Menyiapkan...' : 'Template Excel Nilai (.xlsx)'}</span>
                </button>

                <button
                  type="button"
                  disabled={isFormDisabled}
                  onClick={() => setIsImportModalOpen(true)}
                  title="Impor nilai akhir, dropdown TP Reguler/Inklusi, dan deskripsi manual dari Excel (.xlsx / .xls)"
                  className="px-3.5 py-2.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-300 font-display font-black text-xs flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50"
                >
                  <Upload className="w-4 h-4 text-emerald-600" />
                  <span>Impor Excel Nilai</span>
                </button>

                <button
                  type="button"
                  disabled={isFormDisabled}
                  onClick={handlePullTpFromSemesterCbt}
                  title="Tarik otomatis nilai masing-masing TP dari hasil ujian CBT Non-TKA semester aktif (dirata-rata jika lebih dari 1 ujian)"
                  className="px-3.5 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-display font-black text-xs flex items-center gap-1.5 shadow-xs transition cursor-pointer disabled:opacity-50"
                >
                  <span>🔄 Tarik Nilai TP dari Hasil CBT Semester Ini</span>
                </button>

                <button
                  type="button"
                  disabled={isFormDisabled}
                  onClick={handleAutoSuggestAllTp}
                  title="Susun otomatis TP Terbaik dan TP Perlu Bimbingan untuk seluruh siswa berdasarkan nilai akhir dan KKTP"
                  className="px-3.5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white font-display font-black text-xs flex items-center gap-1.5 shadow-xs transition cursor-pointer disabled:opacity-50"
                >
                  <Sparkles className="w-4 h-4 text-amber-200" />
                  <span>✨ Saran Otomatis Semua TP</span>
                </button>

                <button
                  type="button"
                  disabled={isSaving || isFormDisabled}
                  onClick={() => void handleSaveAll()}
                  className="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-display font-black text-xs flex items-center gap-2 shadow-xs transition cursor-pointer"
                >
                  <Save className="w-4 h-4" />
                  <span>{isSaving ? 'Menyimpan...' : 'Simpan Semua Nilai Akhir'}</span>
                </button>

                <button
                  type="button"
                  disabled={isSaving || isFormDisabled}
                  onClick={handleOpenResetModal}
                  className="px-3.5 py-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 disabled:opacity-50 text-rose-700 border border-rose-200 font-display font-extrabold text-xs flex items-center gap-1.5 transition cursor-pointer"
                >
                  <RefreshCcw className="w-3.5 h-3.5" />
                  <span>Kosongkan Nilai</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Filters */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-3 border-t border-slate-100">
          <div>
            <label className="block text-[11px] font-extrabold text-slate-600 uppercase mb-1">
              Tahun Ajaran
            </label>
            <select
              value={selectedYear}
              onChange={(e) => setSelectedYear(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-display font-bold text-slate-800 outline-none cursor-pointer"
            >
              {ACADEMIC_YEARS.map((yr) => (
                <option key={yr} value={yr}>
                  {yr}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-extrabold text-slate-600 uppercase mb-1">
              Semester
            </label>
            <select
              value={selectedSemester}
              onChange={(e) => setSelectedSemester(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-display font-bold text-slate-800 outline-none cursor-pointer"
            >
              <option value="Semester 1">Semester 1 (Ganjil)</option>
              <option value="Semester 2">Semester 2 (Genap)</option>
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-extrabold text-slate-600 uppercase mb-1">
              Kelas / Rombel
            </label>
            <select
              value={selectedClass}
              onChange={(e) => setSelectedClass(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-display font-bold text-slate-800 outline-none cursor-pointer"
            >
              {CLASSES_LIST.map((cls) => (
                <option key={cls} value={cls}>
                  {cls}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-extrabold text-slate-600 uppercase mb-1">
              Mata Pelajaran Aktif
            </label>
            <select
              value={selectedSubjectId}
              onChange={(e) => setSelectedSubjectId(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border-2 border-indigo-200 bg-indigo-50/40 text-xs font-display font-black text-slate-900 outline-none cursor-pointer"
            >
              {availableSubjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.code}){s.agamaKhusus ? ` • Khusus ${s.agamaKhusus}` : ''}
                </option>
              ))}
            </select>
          </div>
        </div>

        {isReligionSubject(selectedSubject) && (
          <div className="p-3 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-900 font-semibold flex items-center justify-between gap-2 flex-wrap">
            <span>
              Filter Agama Aktif: Menampilkan peserta didik beragama{' '}
              <strong>{activeSubjectReligion || selectedSubject?.agamaKhusus || 'tertentu'}</strong> di{' '}
              <strong>{selectedClass}</strong> agar nilai agama tidak tertukar.
            </span>
            <span className="px-2.5 py-0.5 rounded-full bg-amber-200/80 text-amber-950 font-black text-[11px]">
              {filteredStudents.length} Siswa
            </span>
          </div>
        )}
      </div>

      {/* Lock Banner */}
      {lockDoc.isLocked && (
        <div className="p-4 rounded-2xl bg-rose-50 border-2 border-rose-200 text-rose-900 text-xs flex items-center justify-between gap-3 shadow-xs">
          <div className="flex items-center gap-2.5">
            <Lock className="w-5 h-5 text-rose-600 shrink-0" />
            <div>
              <span className="font-display font-black">Status Rapor Dikunci:</span> Form input nilai akhir dikunci oleh {lockDoc.updatedBy || 'Administrator'}. Guru lain hanya dapat melihat data.
            </div>
          </div>
          {!canLockUnlock && (
            <span className="text-[11px] font-bold bg-white px-3 py-1 rounded-xl border border-rose-200 text-rose-700">
              Mode Lihat Saja
            </span>
          )}
        </div>
      )}

      {/* Panel Referensi TP */}
      <div className="bg-gradient-to-br from-indigo-900 to-slate-900 text-white p-5 rounded-3xl shadow-md space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-display font-black text-sm text-indigo-200 flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-amber-300" /> Referensi Tujuan Pembelajaran (TP 1 – TP {tpList.length}) • {selectedSubject?.name}
          </h3>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[10px] font-bold text-emerald-200 bg-emerald-950/70 border border-emerald-500/40 px-2.5 py-0.5 rounded-full">
              Sinkron Jenjang ({gradeSiblingsLabel})
            </span>
            <span className="text-[10px] font-mono text-indigo-300 bg-indigo-950 px-2.5 py-0.5 rounded-full">
              KKTP Reguler: {selectedSubject?.kktp || 75}
            </span>
            {hasInclusionStudentInSubject && (
              <span className="text-[10px] font-mono font-bold text-teal-200 bg-teal-950/80 border border-teal-400/40 px-2.5 py-0.5 rounded-full">
                KKTP Inklusi: {subjectInclusionKktp.ambang}
              </span>
            )}
          </div>
        </div>
        {hasInclusionStudentInSubject && (
          <div className="px-3 py-2 rounded-2xl bg-teal-950/60 border border-teal-400/30 text-[11px] text-teal-100 flex flex-wrap items-center justify-between gap-2">
            <span className="font-bold">
              Interval KKTP Inklusi (Ambang {subjectInclusionIntervals.ambang}, i={subjectInclusionIntervals.intervalLabel}):
            </span>
            <div className="flex flex-wrap gap-2 font-mono font-bold">
              {subjectInclusionIntervals.brackets.map((br) => (
                <span key={br.code}>
                  {br.code}: {br.min}–{br.max}
                </span>
              ))}
            </div>
          </div>
        )}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          {tpList.map((tpText, idx) => (
            <div key={idx} className="p-3 rounded-2xl bg-white/10 border border-white/15 space-y-1">
              <div className="font-display font-black text-xs text-amber-300">TP {idx + 1}</div>
              <p className="text-[11px] text-slate-200 leading-snug line-clamp-3">{tpText}</p>
            </div>
          ))}
        </div>
      </div>

      {/* Student Input Table */}
      <div className="bg-white rounded-3xl shadow-md border border-slate-100 overflow-hidden">
        <div className="p-5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display font-black text-base text-slate-800">
              Penilaian Sumatif per TP &amp; Nilai Akhir ({filteredStudents.length} Siswa) • {selectedClass}
            </h3>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Isi kolom <strong>TP 1–TP {activeTpCount}</strong> secara manual (remedial) atau tarik otomatis dari hasil CBT Non-TKA semester ini. Rata-rata &amp; deskripsi Rapor Merdeka dihitung otomatis.
            </p>
          </div>
          <span className="text-xs font-bold text-slate-500">
            Mapel: {selectedSubject?.name} ({selectedYear} • {selectedSemester})
          </span>
        </div>

        {lastCbtPullBanner && (
          <div className="mx-5 mt-4 p-3 rounded-2xl bg-teal-50 border border-teal-200 text-xs text-teal-900 font-semibold flex items-center justify-between gap-2">
            <span>{lastCbtPullBanner}</span>
            <button
              type="button"
              onClick={() => setLastCbtPullBanner('')}
              className="p-1 rounded-lg hover:bg-teal-100 text-teal-700 cursor-pointer shrink-0"
              aria-label="Tutup banner info"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {isLoading ? (
          <div className="p-12 text-center text-slate-500 text-sm font-bold">Memuat data nilai akhir &amp; nilai per TP...</div>
        ) : studentRows.length === 0 ? (
          <div className="p-12 text-center text-slate-500 text-sm font-bold">
            {isReligionSubject(selectedSubject)
              ? `Tidak ada peserta didik beragama ${activeSubjectReligion || selectedSubject?.agamaKhusus || 'tersebut'} di ${selectedClass}.`
              : `Tidak ada siswa terdaftar di kelas ${selectedClass}.`}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-700 font-display font-black">
                  <th className="p-3.5 text-center w-12">No</th>
                  <th className="p-3.5 min-w-[190px]">Nama Siswa &amp; NISN</th>
                  {dynamicTpKeys.map((tpKey, tpIdx) => (
                    <th
                      key={tpKey}
                      title={tpList[tpIdx] || `Tujuan Pembelajaran ${tpIdx + 1}`}
                      className="p-2.5 text-center min-w-[78px] bg-teal-50/70 text-teal-900 border-x border-slate-200/60"
                    >
                      <div className="font-mono font-black">{tpKey}</div>
                      <div className="text-[9.5px] font-normal text-slate-500 truncate max-w-[82px]">
                        {tpList[tpIdx] ? tpList[tpIdx].slice(0, 18) : `TP ${tpIdx + 1}`}
                      </div>
                    </th>
                  ))}
                  <th className="p-3.5 text-center w-36">Nilai Akhir (0–100)</th>
                  <th className="p-3.5 min-w-[320px]">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span>Ceklis TP Sesuai Kriteria KKTP</span>
                      <span className="text-[10px] font-bold text-indigo-700">(Bisa &gt; 1 TP, Tidak Boleh Sama)</span>
                    </div>
                    <div className="mt-1.5 flex flex-wrap gap-1.5 text-[9.5px] font-extrabold">
                      <span className="px-2 py-0.5 rounded bg-red-100 text-red-800 border border-red-300">
                        Merah: Kurang
                      </span>
                      <span className="px-2 py-0.5 rounded bg-yellow-100 text-yellow-900 border border-yellow-400">
                        Kuning: Cukup
                      </span>
                      <span className="px-2 py-0.5 rounded bg-blue-100 text-blue-800 border border-blue-300">
                        Biru: Baik
                      </span>
                      <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 border border-emerald-300">
                        Hijau: Sangat Baik
                      </span>
                    </div>
                  </th>
                  <th className="p-3.5 min-w-[240px]">Pratinjau Deskripsi Otomatis</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {studentRows.map((row, index) => {
                  const edit: RowEditItem = rowEdits[row.student.id] || {
                    nilaiAkhir: '',
                    tpTerbaik: [],
                    tpKurang: [],
                    tpKktpCategories: {},
                    deskripsiManual: '',
                  };
                  const studentTpScores = tpScoresByStudentId[row.student.id] || {};
                  const rowTps = row.adaptive.tps;
                  const studentNickname = getStudentNickname(row.student);
                  const previewDesc = generateAutoDescription(
                    edit.tpTerbaik,
                    edit.tpKurang,
                    rowTps,
                    row.student,
                    edit.deskripsiManual,
                    studentTpScores,
                    row.adaptive.ambangKktp,
                    edit.tpKktpCategories
                  );
                  const numericScore = edit.nilaiAkhir === '' ? null : Number(edit.nilaiAkhir);
                  const kktpResult =
                    numericScore !== null ? classifyKktpScore(numericScore, row.adaptive.ambangKktp) : null;
                  const studentIntervals = computeKktpIntervals(row.adaptive.ambangKktp);

                  // Check regular assessment status
                  const assessmentKey = `${selectedYear}_${selectedSemester}_${selectedClass}_${selectedSubjectId}`;
                  const regData = getStoredAssessments(assessmentKey)[row.student.id];
                  const hasRegScore = regData && (regData.asts > 0 || regData.asas > 0 || Object.keys(regData.sumatif || {}).length > 0);

                  return (
                    <tr key={row.student.id} className={`hover:bg-slate-50/70 transition ${row.adaptive.isInklusi ? 'bg-amber-50/30' : ''}`}>
                      <td className="p-3.5 text-center font-bold text-slate-500">{index + 1}</td>
                      <td className="p-3.5">
                        <div className="font-display font-black text-slate-900">{row.student.nama}</div>
                        <div className="text-[11px] text-slate-500 font-mono">NISN: {row.student.nisn || '-'}</div>
                        <div className="mt-1 flex flex-wrap gap-1">
                          {row.adaptive.isInklusi ? (
                            <span
                              title={`CP Adaptif: ${row.adaptive.cpDescription || '-'} • Ambang KKTP: ${row.adaptive.ambangKktp}`}
                              className="inline-block px-2 py-0.5 rounded bg-amber-100 text-amber-900 border border-amber-300 text-[10px] font-black"
                            >
                              PDBK/Inklusi: {row.adaptive.jenisInklusi.split('(')[0].trim()}
                              {row.adaptive.isPpiMatch ? ' (PPI)' : ''} • KKTP {row.adaptive.ambangKktp}
                            </span>
                          ) : (
                            <span className="inline-block px-2 py-0.5 rounded bg-indigo-50 text-indigo-800 border border-indigo-200 text-[10px] font-bold">
                              Reguler • KKTP {row.adaptive.ambangKktp}
                            </span>
                          )}
                          {hasRegScore ? (
                            <span className="inline-block px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                              Reguler Tersedia
                            </span>
                          ) : (
                            <span className="inline-block px-2 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-bold">
                              Reguler Kosong
                            </span>
                          )}
                        </div>
                        {row.adaptive.isInklusi && row.adaptive.cpDescription && (
                          <div className="mt-1 text-[10px] text-amber-800 bg-amber-50/80 border border-amber-200/80 rounded-lg px-2 py-1 line-clamp-2" title={row.adaptive.cpDescription}>
                            <strong>CP Adaptif:</strong> {row.adaptive.cpDescription}
                          </div>
                        )}
                      </td>
                      {dynamicTpKeys.map((tpKey, tpIdx) => {
                        const tpDescForStudent = rowTps[tpIdx];
                        const isValidSlot = tpIdx < rowTps.length;
                        const rawCell = studentTpScores[tpKey];
                        const hasCellNum =
                          rawCell !== '' &&
                          rawCell !== undefined &&
                          rawCell !== null &&
                          Number.isFinite(Number(rawCell));
                        const cellBracket = hasCellNum
                          ? classifyKktpScore(Number(rawCell), row.adaptive.ambangKktp).bracket
                          : null;
                        const cellMeta = cellBracket
                          ? KKTP_CHECKLIST_CATEGORIES.find((m) => m.code === cellBracket.code)
                          : null;
                        return (
                          <td
                            key={`${row.student.id}_${tpKey}`}
                            className="p-2 text-center bg-teal-50/20 border-x border-slate-100"
                          >
                            {isValidSlot ? (
                              <div className="space-y-0.5">
                                <input
                                  type="number"
                                  min="0"
                                  max="100"
                                  disabled={isFormDisabled}
                                  value={rawCell ?? ''}
                                  onChange={(e) =>
                                    handleTpScoreChange(row.student.id, tpKey, e.target.value)
                                  }
                                  title={`${row.adaptive.isInklusi ? `TP-Ad ${tpIdx + 1}` : tpKey}: ${tpDescForStudent || ''}${cellBracket ? ` (${cellBracket.label})` : ''}`}
                                  placeholder="-"
                                  className={`w-16 text-center px-1.5 py-1.5 rounded-lg border font-mono font-black text-xs tabular-nums outline-none disabled:bg-slate-100 ${
                                    cellMeta
                                      ? cellMeta.inputCellClass
                                      : 'border-slate-300 bg-white text-slate-800 focus:border-teal-600'
                                  }`}
                                />
                                {row.adaptive.isInklusi && (
                                  <div className="text-[9px] font-bold text-amber-800">
                                    TP-Ad {tpIdx + 1}
                                  </div>
                                )}
                              </div>
                            ) : (
                              <span className="text-slate-300 font-mono text-[11px]">—</span>
                            )}
                          </td>
                        );
                      })}
                      <td className="p-3.5 text-center">
                        <input
                          type="number"
                          min="0"
                          max="100"
                          disabled={isFormDisabled}
                          value={edit.nilaiAkhir}
                          onChange={(e) => handleFieldChange(row.student.id, 'nilaiAkhir', e.target.value)}
                          placeholder="Kosong"
                          className="w-24 text-center px-3 py-2 rounded-xl border-2 border-slate-300 focus:border-indigo-600 font-display font-black text-sm text-slate-900 outline-none disabled:bg-slate-100 tabular-nums"
                        />
                        {kktpResult && (
                          <div
                            className={`mt-1 text-[10px] font-black ${
                              kktpResult.bracket.code === 'SB'
                                ? 'text-emerald-700'
                                : kktpResult.bracket.code === 'B'
                                ? 'text-blue-700'
                                : kktpResult.bracket.code === 'C'
                                ? 'text-yellow-700'
                                : 'text-red-700'
                            }`}
                          >
                            {kktpResult.bracket.code} ({kktpResult.bracket.min}–{kktpResult.bracket.max}) •{' '}
                            {kktpResult.bracket.code === 'SB'
                              ? 'Sangat Baik'
                              : kktpResult.bracket.code === 'B'
                              ? 'Baik'
                              : kktpResult.bracket.code === 'C'
                              ? 'Cukup'
                              : 'Kurang'}
                          </div>
                        )}
                        {!isFormDisabled && (
                          <button
                            type="button"
                            onClick={() => handleAutoSuggestSingleStudent(row.student.id)}
                            title="Beri saran TP sesuai kriteria KKTP otomatis untuk siswa ini"
                            className="mt-1.5 px-2 py-0.5 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-300 text-[10px] font-black inline-flex items-center gap-1 cursor-pointer transition"
                          >
                            <Sparkles className="w-2.5 h-2.5 text-amber-600" />
                            <span>Saran TP</span>
                          </button>
                        )}
                      </td>
                      <td className="p-3">
                        <div className="space-y-1.5">
                          {KKTP_CHECKLIST_CATEGORIES.map((cat) => {
                            const bracket = studentIntervals.brackets.find((b) => b.code === cat.code);
                            const rangeText = bracket ? `${bracket.min}–${bracket.max}` : '';
                            return (
                              <div key={cat.code} className="flex items-center gap-1.5">
                                <span
                                  title={`${cat.fullLabel} (${rangeText})`}
                                  className={`w-[68px] shrink-0 text-center px-1.5 py-1 rounded-lg border text-[10px] font-black ${cat.badgeClass}`}
                                >
                                  {cat.label}
                                </span>
                                <div className="flex flex-wrap gap-1 flex-1">
                                  {rowTps.map((tpText, tpIdx) => {
                                    const tpNum = tpIdx + 1;
                                    const tpKey = `TP_${tpNum}`;
                                    const assignedCode = edit.tpKktpCategories?.[tpKey];
                                    const isChecked = assignedCode === cat.code;
                                    const isBlockedByOther = Boolean(
                                      assignedCode && assignedCode !== cat.code
                                    );
                                    const isChipDisabled = isFormDisabled || isBlockedByOther;
                                    const tpLabel = row.adaptive.isInklusi
                                      ? `TP-Ad ${tpNum}`
                                      : `TP ${tpNum}`;
                                    return (
                                      <button
                                        key={tpNum}
                                        type="button"
                                        disabled={isChipDisabled}
                                        onClick={() =>
                                          handleToggleTpKktpCategory(row.student.id, cat.code, tpNum)
                                        }
                                        title={
                                          isBlockedByOther && assignedCode
                                            ? `${tpLabel} sudah terisi di kategori ${KKTP_LABEL_BY_CODE[assignedCode]} (tidak boleh sama)`
                                            : `${tpLabel} (${cat.fullLabel} ${rangeText}): ${tpText}`
                                        }
                                        className={`px-2 py-0.5 rounded-lg border text-[10.5px] font-bold select-none transition ${
                                          isChipDisabled ? 'cursor-not-allowed' : 'cursor-pointer'
                                        } ${
                                          isChecked
                                            ? cat.activeChipClass
                                            : isBlockedByOther
                                            ? 'bg-slate-100 text-slate-400 border-slate-200 opacity-45 line-through'
                                            : isFormDisabled
                                            ? 'bg-white text-slate-700 border-slate-300 opacity-60'
                                            : cat.idleChipClass
                                        }`}
                                      >
                                        {isChecked ? '✓ ' : ''}
                                        {tpLabel}
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>
                            );
                          })}
                          {Object.keys(edit.tpKktpCategories || {}).length > 0 && !isFormDisabled && (
                            <div className="pt-0.5 flex items-center justify-end">
                              <button
                                type="button"
                                onClick={() => handleResetStudentTp(row.student.id, 'all')}
                                title="Kosongkan semua ceklis TP siswa ini"
                                className="text-[10px] font-bold text-slate-500 hover:text-red-600 inline-flex items-center gap-1 cursor-pointer"
                              >
                                <RotateCcw className="w-3 h-3" />
                                <span>Reset Ceklis TP</span>
                              </button>
                            </div>
                          )}
                        </div>
                      </td>
                      <td className="p-3.5 space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[10px] font-bold text-indigo-700">
                            Panggilan: {studentNickname || '-'}
                          </span>
                          {edit.deskripsiManual?.trim() && (
                            <span className="text-[9.5px] font-black px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 border border-amber-300">
                              Deskripsi Manual
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-600 italic bg-slate-50 p-2.5 rounded-xl border border-slate-200/80 leading-relaxed">
                          &ldquo;{previewDesc}&rdquo;
                        </p>
                        {edit.deskripsiManual?.trim() && !isFormDisabled && (
                          <button
                            type="button"
                            onClick={() => handleFieldChange(row.student.id, 'deskripsiManual', '')}
                            className="text-[10px] font-bold text-rose-600 hover:underline cursor-pointer"
                          >
                            Hapus Deskripsi Manual (kembali otomatis)
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Inline Confirmation Modal for Resetting Final Grades */}
      {isResetConfirmOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-slate-100 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-rose-100 text-rose-600 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-display font-black text-base text-slate-900">
                    Kosongkan Nilai Akhir Rapor?
                  </h3>
                  <p className="text-xs text-slate-500">
                    {selectedSubject?.name} • {selectedClass} ({selectedYear})
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsResetConfirmOpen(false)}
                className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-400 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Seluruh nilai akhir manual dan pilihan TP pada mata pelajaran ini akan dihapus, sehingga e-Rapor dan Leger kembali menggunakan perhitungan nilai reguler (Sumatif, ASTS, ASAS).
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setIsResetConfirmOpen(false)}
                className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-display font-bold text-xs cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => void executeResetAll()}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-display font-black text-xs cursor-pointer"
              >
                Ya, Kosongkan Nilai
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL IMPORT NILAI AKHIR EXCEL */}
      {isImportModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl border border-slate-100 space-y-5">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                  <FileSpreadsheet className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-display font-black text-base text-slate-900">
                    Import Nilai Akhir Rapor (.xlsx / .xls)
                  </h3>
                  <p className="text-xs text-slate-500">
                    {selectedSubject?.name} • {selectedClass} ({selectedSemester})
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsImportModalOpen(false)}
                className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-400 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 space-y-1">
              <div className="font-black">Panduan Cepat Template Dropdown TP &amp; Impor Nilai:</div>
              <p className="text-[11px] text-emerald-800 leading-relaxed">
                Template Excel menyediakan dropdown otomatis pada kolom <strong>TP Terbaik 1/2</strong> dan <strong>TP Kurang 1/2</strong> yang terhubung langsung ke master <strong>CP &amp; TP Reguler</strong> maupun <strong>CP &amp; TP Inklusi</strong> di sheet <code>Referensi_TP</code>. Saat diimpor, tombol TP, narasi Nama Panggilan, dan simpan cloud Nested Field Merge langsung aktif.
              </p>
            </div>

            <div className="flex items-center justify-between gap-2 p-3 rounded-2xl bg-slate-50 border border-slate-200 text-xs">
              <span className="font-bold text-slate-700">Belum punya template kelas ini?</span>
              <button
                type="button"
                disabled={isDownloadingTemplate}
                onClick={() => void handleDownloadExcelTemplate()}
                className="px-3 py-1.5 rounded-xl bg-white hover:bg-slate-100 disabled:opacity-60 border border-slate-300 text-emerald-700 font-display font-black text-xs flex items-center gap-1.5 cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>{isDownloadingTemplate ? 'Menyiapkan...' : 'Template Excel Nilai (.xlsx)'}</span>
              </button>
            </div>

            <div className="space-y-2">
              <input
                ref={excelInputRef}
                type="file"
                accept=".xlsx,.xls"
                onChange={(e) => setImportFile(e.target.files?.[0] || null)}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => excelInputRef.current?.click()}
                className="w-full border-2 border-dashed border-emerald-400 hover:border-emerald-500 bg-emerald-50/40 hover:bg-emerald-50/70 p-6 rounded-2xl flex flex-col items-center justify-center text-center cursor-pointer transition"
              >
                <Upload className="w-8 h-8 text-emerald-600 mb-2" />
                <span className="font-display font-black text-xs text-emerald-950">
                  {importFile ? `File dipilih: ${importFile.name}` : 'Klik untuk Memilih Berkas Excel (.xlsx / .xls)'}
                </span>
                <span className="text-[11px] text-slate-500 mt-1">
                  Setelah diimpor, klik &quot;Simpan Semua Nilai Akhir&quot; untuk menyinkronkan ke e-Rapor &amp; Cloud.
                </span>
              </button>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => {
                  setIsImportModalOpen(false);
                  setImportFile(null);
                }}
                className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-display font-bold text-xs cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={!importFile || isImporting}
                onClick={() => void handleExecuteImportExcel()}
                className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-display font-black text-xs flex items-center gap-1.5 cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>{isImporting ? 'Memproses...' : 'Terapkan Data Excel'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
