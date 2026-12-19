import {
  collection,
  doc,
  DocumentReference,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';
import {
  CBTExam,
  CBTQuestion,
  SchoolProfile,
  Student,
  Subject,
  Teacher,
  TKACpTp,
  TKAQuestion,
  isSiswaInklusi,
} from '../types';
import {
  ACADEMIC_YEARS,
  CLASSES_LIST,
  isKelas6Class,
  getActiveFilters,
  getStoredAdminPassword,
  getStoredCBTActivePackages,
  getStoredCBTDurations,
  getStoredCBTExams,
  getStoredEkskulListForTerm,
  getStoredProfile,
  getStoredStudents,
  getStoredSubjectsByClass,
  getStoredTKAActivePackages,
  getStoredTKACpTp,
  getStoredTKADurations,
  getStoredTKAQuestions,
  getStoredTeachers,
  saveActiveFilters,
  saveStoredCBTActivePackages,
  saveStoredCBTDurations,
  saveStoredCBTExams,
  saveStoredEkskulListForTerm,
  saveStoredProfile,
  saveStoredStudents,
  saveStoredSubjectsByClassForTerm,
  saveStoredTKAActivePackages,
  saveStoredTKACpTp,
  saveStoredTKADurations,
  saveStoredTKAQuestions,
  syncSubjectsByClassPerGrade,
} from './storage';
import {
  doesRecordMatchTerm,
  isDefaultInitialTerm,
  isSemesterOneLabel,
  makeTermSegment,
  normalizeSemesterLabel,
  parseAcademicYear,
} from './semesterUtils';
import {
  CP_TP_REGULER_COLLECTION,
  getCpTpRegulerDocId,
  saveBatchCpTpRegulerToCloud,
} from './cpTpRegulerFirestore';
import {
  InklusiCpTpItem,
  getLocalInklusiCpTpItems,
  saveBatchInklusiCpTpItems,
} from './inklusiCurriculumFirestore';
import {
  InclusionKktpEntry,
  InclusionKktpMap,
  getInclusionKktpStorageKeyForTerm,
  getStoredInclusionKktpMap,
  saveInclusionKktpMapForTerm,
} from './kktpInklusiStorage';
import { computeKktpIntervals } from './kktpInterval';
import {
  EkskulItem,
  saveCbtActivePackagesForTermToCloud,
  saveCbtDurationsForTermToCloud,
  saveEkskulListToCloud,
  saveTkaActivePackagesForTermToCloud,
  saveTkaCpTpToCloud,
  saveTkaDurationsForTermToCloud,
} from './akademikMetaFirestore';
import {
  KokurikulerTermConfig,
  buildKokurikulerDocId,
  getStoredKokurikulerConfig,
  saveKokurikulerConfig,
} from './kokurikulerStorage';
import { CBT_EXAMS_COLLECTION, saveCbtExamsBatchToFirestore } from './cbtFirestore';
import { TKA_QUESTIONS_COLLECTION, saveTkaQuestionsBatchToFirestore } from './tkaFirestore';
import {
  LearningAdminDoc,
  cleanSchoolNpsn,
  saveLearningDocsBatchToFirestore,
} from './learningAdminFirestore';
import { getLocalTodayStr } from './dateUtils';
import {
  db,
  enqueueOutboxWrite,
  formatFirebaseTechnicalError,
  guardReadOnlyFirestore,
  isCurrentSessionReadOnly,
  isFirestoreQuotaPaused,
  isQuotaExhaustedError,
  markFirestoreQuotaPaused,
  notifyCloudSyncState,
  resolveTenantNpsn,
  sanitizeForFirestore,
  withFirestoreWriteTimeout,
} from './firebase';
import {
  IMMUTABLE_BUNDLE_IDS,
  IMMUTABLE_LOCAL_KEYS,
  getImmutableKokurikulerBundleId,
  makeSafeDocKey,
  readLocalJsonWithMigration,
  sanitizeBundleSegment,
  stripUndefinedDeep,
  writeImmutableLocalJson,
} from './immutableStorage';
import { STUDENTS_COLLECTION, makeStudentDocId, sortStudentsAlphabetically } from './studentFirestore';
import { TEACHERS_COLLECTION, sortTeachersAlphabetically } from './teacherFirestore';
import {
  DEFAULT_SARAH_CONFIG,
  SARAH_CONFIG_DOC_PATH,
} from './sarahFirestore';
import {
  buildTkaExamDocId,
  extractAnswerKeysFromQuestions,
  SCHOOLS_COLLECTION,
  stripAnswerKeysFromCbtExam,
  stripAnswerKeysFromQuestion,
  TENANT_ANSWER_KEYS_SUBCOLLECTION,
  TENANT_EXAMS_SUBCOLLECTION,
} from './examAnswerKeyFirestore';
import {
  getStoredCustomRaporWatermarkUrl,
  getStoredRaporTemplateSettings,
  getStoredRaporWatermarkMode,
  saveStoredRaporTemplateSettings,
  setStoredCustomRaporWatermarkUrl,
  setStoredRaporWatermarkMode,
} from './raporWatermark';
import { getGradeNumberFromClass } from '../data/classCurriculumData';

// Maksimum operasi per batch write Firestore (aman di bawah limit keras 500)
export const MAX_FIRESTORE_BATCH_OPS = 400;

export type CopyableTermModuleId =
  | 'cp_tp_reguler'
  | 'cp_tp_inklusi'
  | 'ekskul'
  | 'kokurikuler'
  | 'cbt_bank'
  | 'tka_bank'
  | 'learning_docs';

export interface CopyableModuleMeta {
  id: CopyableTermModuleId;
  label: string;
  description: string;
  badge: string;
}

export const COPYABLE_TERM_MODULES: CopyableModuleMeta[] = [
  {
    id: 'cp_tp_reguler',
    label: 'CP, TP & KKTP Reguler (Kelas 1–6)',
    description: 'Menyalin Capaian Pembelajaran, Tujuan Pembelajaran, dan interval KKTP per jenjang kelas.',
    badge: 'Kurikulum',
  },
  {
    id: 'cp_tp_inklusi',
    label: 'CP, TP & KKTP Inklusi (PDBK)',
    description: 'Menyalin data CP/TP adaptif serta ambang batas KKTP Inklusi.',
    badge: 'Inklusi',
  },
  {
    id: 'ekskul',
    label: 'Daftar Ekstrakurikuler',
    description: 'Menyalin daftar kegiatan ekstrakurikuler, pembina, jadwal, dan keanggotaan.',
    badge: 'Ekskul',
  },
  {
    id: 'kokurikuler',
    label: 'Pengaturan Proyek Kokurikuler (P5/P3)',
    description: 'Menyalin tema, nama proyek, deskripsi, dan 3 dimensi pilihan (nilai siswa tetap kosong).',
    badge: 'Kokurikuler',
  },
  {
    id: 'cbt_bank',
    label: 'Bank Soal CBT & Durasi Ujian',
    description: 'Menyalin paket soal CBT beserta pengaturan durasi (tanpa menyalin nilai/riwayat siswa).',
    badge: 'CBT',
  },
  {
    id: 'tka_bank',
    label: 'CP/TP TKA, Bank Soal TKA & Durasi',
    description: 'Menyalin kompetensi TKA, bank soal TKA, dan durasi ujian TKA.',
    badge: 'TKA',
  },
  {
    id: 'learning_docs',
    label: 'Perangkat Pembelajaran (ATP, Prota, Promes, Modul)',
    description: 'Menyalin arsip perangkat ajar ke semester tujuan dengan status verifikasi ulang.',
    badge: 'Administrasi',
  },
];

// ============================================================================
// FORMAT & PARSE KODE SEMESTER (e.g. 2026_2027_S1 <-> 2026/2027 Semester 1)
// ============================================================================

export interface SemesterOptionItem {
  code: string; // e.g. '2026_2027_S1'
  year: string; // e.g. '2026/2027'
  semester: 'Semester 1' | 'Semester 2';
  label: string; // e.g. '2026_2027_S1 — 2026/2027 Semester 1 (Ganjil)'
  shortLabel: string;
}

export function formatSemesterCode(year: string = '2026/2027', semester: string = 'Semester 1'): string {
  const { startYear, endYear } = parseAcademicYear(year);
  const semCode = isSemesterOneLabel(semester) ? 'S1' : 'S2';
  return `${startYear}_${endYear}_${semCode}`;
}

export function parseSemesterCode(code: string): {
  year: string;
  semester: 'Semester 1' | 'Semester 2';
} {
  const clean = String(code || '').trim();
  const match = clean.match(/^(\d{4})[_\-/](\d{4})[_\-/]+(?:S|SEM)?([12])$/i);
  if (match) {
    return {
      year: `${match[1]}/${match[2]}`,
      semester: match[3] === '2' ? 'Semester 2' : 'Semester 1',
    };
  }
  const filters = getActiveFilters();
  return {
    year: filters.year || '2026/2027',
    semester: normalizeSemesterLabel(filters.semester),
  };
}

export function buildSelectableSemesterOptions(years: string[] = ACADEMIC_YEARS): SemesterOptionItem[] {
  const list: SemesterOptionItem[] = [];
  years.forEach((year) => {
    (['Semester 1', 'Semester 2'] as const).forEach((semester) => {
      const code = formatSemesterCode(year, semester);
      const ganGen = semester === 'Semester 1' ? 'Ganjil' : 'Genap';
      list.push({
        code,
        year,
        semester,
        label: `${code} (${year} • ${semester} / ${ganGen})`,
        shortLabel: `${year} • ${semester} (${ganGen})`,
      });
    });
  });
  return list;
}

// ============================================================================
// INSPECTION & PRE-FLIGHT CHECK (LOCAL + FIRESTORE)
// ============================================================================

export interface TermModuleSummary {
  cpTpRegulerFilledCount: number;
  cpTpInklusiCount: number;
  ekskulCount: number;
  kokurikulerConfiguredCount: number;
  cbtExamCount: number;
  tkaQuestionCount: number;
  tkaCpTpCount: number;
  learningDocsCount: number;
  activeStudentsCount: number;
  skippedStudentsCount: number;
  subjectsCount: number;
  kktpCount: number;
}

export interface TargetSemesterCheckResult {
  hasData: boolean;
  targetCode: string;
  targetYear: string;
  targetSemester: 'Semester 1' | 'Semester 2';
  counts: {
    subjectsDocs: number;
    kktpEntries: number;
    cbtExams: number;
    tkaQuestions: number;
    ekskulItems: number;
    assessmentsOrGrades: number;
  };
  warnings: string[];
}

export function isStudentInactiveForNextTerm(student: Partial<Student> | null | undefined): boolean {
  if (!student) return true;
  if (student.status === 'moved_out' || student.status === 'graduated') return true;
  if (student.isAlumni === true) return true;
  const k = String(student.kelas || '').trim().toLowerCase();
  if (k === 'alumni' || k === 'lulus' || k === 'pindah' || k === 'keluar') return true;
  return false;
}

export function isSubjectFilled(sub: Subject): boolean {
  const hasDesc = String(sub.description || '').trim().length > 0;
  const hasTps =
    Array.isArray(sub.tujuanPembelajaran) &&
    sub.tujuanPembelajaran.some((tp) => String(tp || '').trim().length > 0);
  const hasCustomKktp = typeof sub.kktp === 'number' && sub.kktp !== 75;
  return hasDesc || hasTps || hasCustomKktp;
}

function getLocalLearningDocs(npsn?: string): LearningAdminDoc[] {
  const npsnKey = cleanSchoolNpsn(npsn);
  const key = `serbu21_learning_docs_${npsnKey}`;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveLocalLearningDocs(docs: LearningAdminDoc[], npsn?: string): void {
  const npsnKey = cleanSchoolNpsn(npsn);
  const key = `serbu21_learning_docs_${npsnKey}`;
  const seededKey = `serbu21_learning_docs_seeded_${npsnKey}`;
  try {
    localStorage.setItem(seededKey, 'true');
    localStorage.setItem(key, JSON.stringify(docs));
  } catch {
    // ignore quota error
  }
}

function doesInklusiItemMatchTerm(item: InklusiCpTpItem, year: string, semester: string): boolean {
  const itemYear = String(item.tahun_ajaran || '2026/2027').trim();
  if (itemYear !== year.trim()) return false;
  const rawSem = String(item.semester || '').trim().toLowerCase();
  if (!rawSem || rawSem.includes('semua')) {
    return isDefaultInitialTerm(year, semester) || itemYear === year.trim();
  }
  return isSemesterOneLabel(rawSem) === isSemesterOneLabel(semester);
}

export function inspectTermCopyableSummary(
  year: string,
  semester: string,
  npsn?: string
): TermModuleSummary {
  const normSem = normalizeSemesterLabel(semester);
  const byClass = getStoredSubjectsByClass(year, normSem);
  const gradeSampleClasses = ['Kelas 1A', 'Kelas 2A', 'Kelas 3A', 'Kelas 4A', 'Kelas 5A', 'Kelas 6A'];
  let cpTpRegulerFilledCount = 0;
  let subjectsCount = 0;
  let customKktpCount = 0;

  gradeSampleClasses.forEach((cls) => {
    const list = byClass[cls] || [];
    subjectsCount += list.length;
    list.forEach((sub) => {
      if (isSubjectFilled(sub)) cpTpRegulerFilledCount += 1;
      if (typeof sub.kktp === 'number' && sub.kktp !== 75) customKktpCount += 1;
    });
  });

  const inklusiItems = getLocalInklusiCpTpItems().filter((it) => doesInklusiItemMatchTerm(it, year, normSem));
  const inklusiKktpMap = getStoredInclusionKktpMap(year, normSem);
  const ekskulList = getStoredEkskulListForTerm(year, normSem);

  let kokurikulerConfiguredCount = 0;
  CLASSES_LIST.forEach((cls) => {
    const cfg = getStoredKokurikulerConfig(year, normSem, cls);
    if (
      cfg &&
      ((Array.isArray(cfg.selectedDimensionIds) && cfg.selectedDimensionIds.length > 0) ||
        Boolean(cfg.namaProyek?.trim()))
    ) {
      if (isDefaultInitialTerm(year, normSem)) {
        kokurikulerConfiguredCount += 1;
      } else {
        const stableSuffix = `${year.replace(/[^a-zA-Z0-9_-]/g, '_')}_${normSem.replace(/[^a-zA-Z0-9_-]/g, '_')}_${cls.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
        if (localStorage.getItem(`serbu21_data_kokurikuler_${stableSuffix}`)) {
          kokurikulerConfiguredCount += 1;
        }
      }
    }
  });

  const cbtExams = getStoredCBTExams().filter((ex) => doesRecordMatchTerm(ex, year, normSem));
  const tkaQuestions = getStoredTKAQuestions().filter((q) => doesRecordMatchTerm(q, year, normSem));
  const tkaCpTp = getStoredTKACpTp(year, normSem);
  const learningDocs = getLocalLearningDocs(npsn).filter((d) =>
    doesRecordMatchTerm(
      { tahunPelajaran: d.academicYear, semester: d.semester, updatedAt: d.updatedAt },
      year,
      normSem
    )
  );

  const allStudents = getStoredStudents();
  const activeStudentsCount = allStudents.filter((s) => !isStudentInactiveForNextTerm(s)).length;
  const skippedStudentsCount = Math.max(0, allStudents.length - activeStudentsCount);

  return {
    cpTpRegulerFilledCount,
    cpTpInklusiCount: inklusiItems.length,
    ekskulCount: ekskulList.length,
    kokurikulerConfiguredCount,
    cbtExamCount: cbtExams.length,
    tkaQuestionCount: tkaQuestions.length,
    tkaCpTpCount: tkaCpTp.length,
    learningDocsCount: learningDocs.length,
    activeStudentsCount,
    skippedStudentsCount,
    subjectsCount,
    kktpCount: customKktpCount + Object.keys(inklusiKktpMap).length,
  };
}

export async function inspectTargetSemesterHasData(
  targetYear: string,
  targetSemester: string,
  npsnInput?: string
): Promise<TargetSemesterCheckResult> {
  const cleanYear = String(targetYear || '2026/2027').trim();
  const cleanSem = normalizeSemesterLabel(targetSemester);
  const targetCode = formatSemesterCode(cleanYear, cleanSem);
  const npsn = resolveTenantNpsn(npsnInput);
  const termSeg = makeTermSegment(cleanYear, cleanSem);
  const isDefaultTarget = isDefaultInitialTerm(cleanYear, cleanSem);

  // Local inspection
  const localSubjectsKey = isDefaultTarget
    ? IMMUTABLE_LOCAL_KEYS.SUBJECTS_BY_CLASS
    : `${IMMUTABLE_LOCAL_KEYS.SUBJECTS_BY_CLASS}__${termSeg}`;
  let localSubjectDocs = 0;
  try {
    const rawSub = localStorage.getItem(localSubjectsKey);
    if (rawSub) {
      const parsed = JSON.parse(rawSub);
      if (parsed && typeof parsed === 'object') {
        Object.values(parsed).forEach((arr) => {
          if (Array.isArray(arr) && arr.length > 0) localSubjectDocs += arr.length;
        });
      }
    }
  } catch {
    // ignore
  }

  const localKktpKey = isDefaultTarget
    ? IMMUTABLE_LOCAL_KEYS.KKTP_SETTINGS
    : `${IMMUTABLE_LOCAL_KEYS.KKTP_SETTINGS}__${termSeg}`;
  let localKktpEntries = Object.keys(getStoredInclusionKktpMap(cleanYear, cleanSem)).length;
  try {
    const rawKktp = localStorage.getItem(localKktpKey);
    if (rawKktp) {
      localKktpEntries += Object.keys(JSON.parse(rawKktp) || {}).length;
    }
  } catch {
    // ignore
  }

  const localCbtCount = getStoredCBTExams().filter((ex) =>
    doesRecordMatchTerm(ex, cleanYear, cleanSem)
  ).length;
  const localTkaCount = getStoredTKAQuestions().filter((q) =>
    doesRecordMatchTerm(q, cleanYear, cleanSem)
  ).length;

  let localEkskulCount = 0;
  try {
    const ekskulKey = isDefaultTarget
      ? 'serbu21_data_ekskul_list'
      : `serbu21_data_ekskul_list__${termSeg}`;
    const rawEks = localStorage.getItem(ekskulKey);
    if (rawEks) {
      const parsed = JSON.parse(rawEks);
      if (Array.isArray(parsed)) localEkskulCount = parsed.length;
    }
  } catch {
    // ignore
  }

  let cloudSubjectDocs = 0;
  let cloudKktpEntries = 0;
  let cloudEkskulCount = 0;
  let cloudCbtCount = 0;
  let cloudTkaCount = 0;
  let cloudAssessmentsOrGrades = 0;

  if (typeof navigator === 'undefined' || navigator.onLine !== false) {
    try {
      const [cpTpSnap, kktpSnap, metaSnap, cbtSnap, tkaSnap, gradesSnap] = await Promise.all([
        getDocs(query(collection(db, 'schools', npsn, CP_TP_REGULER_COLLECTION), limit(200))).catch(() => null),
        getDoc(doc(db, 'schools', npsn, 'bundled', IMMUTABLE_BUNDLE_IDS.KKTP_SETTINGS)).catch(() => null),
        getDoc(doc(db, 'schools', npsn, 'bundled', IMMUTABLE_BUNDLE_IDS.AKADEMIK_META)).catch(() => null),
        getDocs(query(collection(db, CBT_EXAMS_COLLECTION), limit(150))).catch(() => null),
        getDocs(query(collection(db, TKA_QUESTIONS_COLLECTION), limit(300))).catch(() => null),
        getDocs(query(collection(db, 'schools', npsn, 'final_grades'), limit(150))).catch(() => null),
      ]);

      if (cpTpSnap) {
        cpTpSnap.forEach((d) => {
          const data = d.data() as any;
          const dYear = String(data?.tahunPelajaran || data?.subject?.tahun_ajaran || '2026/2027').trim();
          const dSem = String(data?.semester || data?.subject?.semester || 'Semester 1').trim();
          if (dYear === cleanYear && isSemesterOneLabel(dSem) === isSemesterOneLabel(cleanSem)) {
            cloudSubjectDocs += 1;
          }
        });
      }

      if (kktpSnap && kktpSnap.exists()) {
        const kd = kktpSnap.data() as any;
        if (isDefaultTarget) {
          cloudKktpEntries =
            Object.keys(kd?.byClassAndSubject || {}).length +
            Object.keys(kd?.inklusiByClassAndSubject || {}).length;
        } else {
          const byTerm = kd?.byTerm || {};
          const regKeys = Object.keys(byTerm).filter((k) => k.startsWith(`${termSeg}__`));
          const inkCount = Object.keys(byTerm?.[termSeg] || {}).length;
          cloudKktpEntries = regKeys.length + inkCount;
        }
      }

      if (metaSnap && metaSnap.exists()) {
        const md = metaSnap.data() as any;
        const termEkskul = md?.ekskulListByTerm?.[termSeg]?.list;
        if (Array.isArray(termEkskul)) {
          cloudEkskulCount = termEkskul.length;
        }
      }

      if (cbtSnap) {
        cbtSnap.forEach((d) => {
          const raw = d.data() as any;
          if (!raw?.isSoalChunk && doesRecordMatchTerm(raw, cleanYear, cleanSem)) {
            cloudCbtCount += 1;
          }
        });
      }

      if (tkaSnap) {
        tkaSnap.forEach((d) => {
          const raw = d.data() as any;
          if (doesRecordMatchTerm(raw, cleanYear, cleanSem)) {
            cloudTkaCount += 1;
          }
        });
      }

      if (gradesSnap) {
        gradesSnap.forEach((d) => {
          if (d.id.includes(termSeg) || d.id.includes(cleanSem.replace(/\s+/g, '_'))) {
            cloudAssessmentsOrGrades += 1;
          }
        });
      }
    } catch {
      // ignore offline check failures
    }
  }

  const counts = {
    subjectsDocs: Math.max(localSubjectDocs, cloudSubjectDocs),
    kktpEntries: Math.max(localKktpEntries, cloudKktpEntries),
    cbtExams: Math.max(localCbtCount, cloudCbtCount),
    tkaQuestions: Math.max(localTkaCount, cloudTkaCount),
    ekskulItems: Math.max(localEkskulCount, cloudEkskulCount),
    assessmentsOrGrades: cloudAssessmentsOrGrades,
  };

  const warnings: string[] = [];
  if (counts.subjectsDocs > 0) {
    warnings.push(`Ditemukan ${counts.subjectsDocs} entri mata pelajaran di ${targetCode}.`);
  }
  if (counts.kktpEntries > 0) {
    warnings.push(`Ditemukan ${counts.kktpEntries} pengaturan KKTP di ${targetCode}.`);
  }
  if (counts.cbtExams > 0 || counts.tkaQuestions > 0) {
    warnings.push(`Ditemukan ${counts.cbtExams} paket CBT & ${counts.tkaQuestions} soal TKA di ${targetCode}.`);
  }
  if (counts.ekskulItems > 0) {
    warnings.push(`Ditemukan ${counts.ekskulItems} kegiatan ekstrakurikuler di ${targetCode}.`);
  }
  if (counts.assessmentsOrGrades > 0) {
    warnings.push(`Ditemukan ${counts.assessmentsOrGrades} dokumen nilai rapor di ${targetCode} (tidak akan ditimpa).`);
  }

  const hasData =
    counts.subjectsDocs > 0 ||
    counts.kktpEntries > 0 ||
    counts.cbtExams > 0 ||
    counts.tkaQuestions > 0 ||
    counts.ekskulItems > 0 ||
    counts.assessmentsOrGrades > 0;

  return {
    hasData,
    targetCode,
    targetYear: cleanYear,
    targetSemester: cleanSem,
    counts,
    warnings,
  };
}

// ============================================================================
// CHUNKED FIRESTORE BATCH WRITER (MAKSIMUM 400 OPERASI PER WRITEBATCH)
// ============================================================================

export interface QueuedFirestoreWrite {
  pathSegments: string[];
  data: Record<string, any>;
  merge?: boolean;
}

export class ChunkedBatchWriter {
  private queue: QueuedFirestoreWrite[] = [];

  add(pathSegments: string[], data: Record<string, any>, merge = true): void {
    this.queue.push({
      pathSegments,
      data: sanitizeForFirestore(data),
      merge,
    });
  }

  get size(): number {
    return this.queue.length;
  }

  get batchCount(): number {
    return Math.ceil(this.queue.length / MAX_FIRESTORE_BATCH_OPS);
  }

  async commitAll(
    onBatchProgress?: (completedOps: number, totalOps: number, batchIndex: number, totalBatches: number) => void
  ): Promise<{ committedOps: number; queuedToOutboxOps: number; batchesCommitted: number }> {
    const totalOps = this.queue.length;
    if (totalOps === 0) {
      return { committedOps: 0, queuedToOutboxOps: 0, batchesCommitted: 0 };
    }

    const enqueueRemaining = (fromIdx: number) => {
      for (let idx = fromIdx; idx < this.queue.length; idx++) {
        const item = this.queue[idx];
        enqueueOutboxWrite(item.pathSegments, 'set', item.data, item.merge !== false);
      }
      return this.queue.length - fromIdx;
    };

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      const queued = enqueueRemaining(0);
      notifyCloudSyncState('offline');
      return { committedOps: 0, queuedToOutboxOps: queued, batchesCommitted: 0 };
    }

    if (isFirestoreQuotaPaused()) {
      const queued = enqueueRemaining(0);
      notifyCloudSyncState('offline');
      return { committedOps: 0, queuedToOutboxOps: queued, batchesCommitted: 0 };
    }

    notifyCloudSyncState('syncing');
    const totalBatches = Math.ceil(totalOps / MAX_FIRESTORE_BATCH_OPS);
    let committedOps = 0;
    let batchesCommitted = 0;

    for (let i = 0; i < totalOps; i += MAX_FIRESTORE_BATCH_OPS) {
      const chunk = this.queue.slice(i, i + MAX_FIRESTORE_BATCH_OPS);
      const batchIndex = Math.floor(i / MAX_FIRESTORE_BATCH_OPS) + 1;
      const batch = writeBatch(db);

      chunk.forEach((op) => {
        const [col0, ...rest] = op.pathSegments;
        const ref: DocumentReference = doc(db, col0, ...rest);
        const payload = {
          ...op.data,
          serverTime: serverTimestamp(),
        };
        if (op.merge !== false) {
          batch.set(ref, payload, { merge: true });
        } else {
          batch.set(ref, payload);
        }
      });

      try {
        await withFirestoreWriteTimeout(
          batch.commit(),
          `copy_semester_batch_${batchIndex}_of_${totalBatches}`,
          20000
        );
        committedOps += chunk.length;
        batchesCommitted += 1;
        onBatchProgress?.(committedOps, totalOps, batchIndex, totalBatches);
      } catch (err) {
        if (isQuotaExhaustedError(err)) {
          markFirestoreQuotaPaused(err);
        }
        const queued = enqueueRemaining(i);
        notifyCloudSyncState('offline');
        throw Object.assign(
          new Error(
            `Batch #${batchIndex} gagal dikirim ke Firestore (${formatFirebaseTechnicalError(err).display}). ${queued} operasi dimasukkan ke antrean lokal.`
          ),
          { cause: err }
        );
      }
    }

    notifyCloudSyncState('connected');
    return { committedOps, queuedToOutboxOps: 0, batchesCommitted };
  }
}

// ============================================================================
// SALIN DATA SEMESTER LENGKAP (3 KELOMPOK SESUAI ARSITEKTUR SERBU 21)
// ============================================================================

export interface SemesterCopyProgress {
  stepKey: string;
  stepLabel: string;
  percent: number;
  completedOps?: number;
  totalOps?: number;
}

export interface ExecuteCopySemesterParams {
  sourceYear: string;
  sourceSemester: string;
  targetYear: string;
  targetSemester: string;
  // Kelompok 2 — Opsional (Kelompok 1 selalu disalin otomatis, Kelompok 3 tidak pernah disalin)
  copyKktp: boolean;
  copyExamBank: boolean;
  copyRaporTemplate: boolean;
  overwriteExisting: boolean;
  updatedBy?: string;
  npsn?: string;
  onProgress?: (progress: SemesterCopyProgress) => void;
}

export interface ExecuteCopySemesterResult {
  sourceCode: string;
  targetCode: string;
  targetYear: string;
  targetSemester: 'Semester 1' | 'Semester 2';
  counts: {
    profileAndSarahConfig: number;
    teachersAndUsers: number;
    activeStudentsCopied: number;
    inactiveStudentsSkipped: number;
    subjectsCopied: number;
    ekskulItemsCopied: number;
    kokurikulerClassesCopied: number;
    kktpEntriesCopied: number;
    cbtExamsCopied: number;
    tkaQuestionsCopied: number;
    raporTemplatesCopied: number;
    totalFirestoreOps: number;
    firestoreBatches: number;
  };
  warnings: string[];
}

function stripTermSuffixFromExamId(id: string): string {
  return String(id || '').replace(/__\d{4}_\d{4}__sem[12]$/i, '');
}

function makeTargetCbtExamId(sourceId: string, targetYear: string, targetSemester: string): string {
  const base = stripTermSuffixFromExamId(sourceId) || `cbt_${Date.now()}`;
  const raw = isDefaultInitialTerm(targetYear, targetSemester)
    ? base
    : `${base}__${makeTermSegment(targetYear, targetSemester)}`;
  return raw.replace(/\//g, '_').slice(0, 150);
}

function getUtf8ByteLength(obj: unknown): number {
  const str = JSON.stringify(obj);
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(str).length;
  }
  return str.length * 2;
}

function partitionQuestionsForChunks(questions: CBTQuestion[], maxBytes = 350_000): CBTQuestion[][] {
  if (!Array.isArray(questions) || questions.length === 0) return [];
  const chunks: CBTQuestion[][] = [];
  let current: CBTQuestion[] = [];
  let currentBytes = 2;
  for (const q of questions) {
    const qBytes = getUtf8ByteLength(q) + 2;
    if (current.length > 0 && currentBytes + qBytes > maxBytes) {
      chunks.push(current);
      current = [q];
      currentBytes = 2 + qBytes;
    } else {
      current.push(q);
      currentBytes += qBytes;
    }
  }
  if (current.length > 0) chunks.push(current);
  return chunks;
}

function emitGlobalCopyRefreshEvents(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new Event('sekolahku-cloud-sync-updated'));
  window.dispatchEvent(new Event('sekolahku-akademik-meta-updated'));
  window.dispatchEvent(new Event('sekolahku-ekskul-list-updated'));
  window.dispatchEvent(new Event('sekolahku-cbt-exams-updated'));
  window.dispatchEvent(new Event('sekolahku-cbt-durations-updated'));
  window.dispatchEvent(new Event('sekolahku-tka-questions-updated'));
  window.dispatchEvent(new Event('sekolahku-tka-durations-updated'));
  window.dispatchEvent(new Event('sekolahku-tka-active-updated'));
  window.dispatchEvent(new Event('serbu21-kktp-inklusi-updated'));
  window.dispatchEvent(new Event('serbu21-rapor-watermark-changed'));
  window.dispatchEvent(new Event('serbu21-rapor-template-updated'));
}

/**
 * Eksekusi utama "Salin Data Semester" sesuai arsitektur SERBU 21:
 * - Kelompok 1 (Wajib): Profil, Kepsek, Guru & Akses Akun, SARAH config, Murid aktif (skip moved_out/graduated),
 *   Daftar Mapel Aktif (CP/TP dikosongkan!), Menu Ekskul & Struktur Kokurikuler.
 * - Kelompok 2 (Opsional): Target KKTP & interval nilai (termasuk MBK), Bank Soal CBT & TKA (draft/unpublished, tanpa skor),
 *   Template Rapor & Pengaturan Kop Dokumen (reportDate = null).
 * - Kelompok 3 (Otomatis Dikosongkan / TIDAK disalin): Nilai sumatif/STS/SAS/Rapor/Analisis, CP & TP semester lalu,
 *   Absensi/Jurnal/Catatan/7 Kebiasaan/Remedial, dan Riwayat Submission/Skor CBT & TKA.
 * - Seluruh penulisan Firestore dipecah otomatis dalam chunk writeBatch <= 400 operasi.
 */
export async function executeCopySemesterData(
  params: ExecuteCopySemesterParams
): Promise<ExecuteCopySemesterResult> {
  if (isCurrentSessionReadOnly()) {
    throw new Error('Akses ditolak: akun hanya-baca tidak dapat menyalin data semester.');
  }
  guardReadOnlyFirestore('Salin Data Semester');

  const sourceYear = String(params.sourceYear || '2026/2027').trim();
  const sourceSem = normalizeSemesterLabel(params.sourceSemester || 'Semester 1');
  const targetYear = String(params.targetYear || '2026/2027').trim();
  const targetSem = normalizeSemesterLabel(params.targetSemester || 'Semester 2');

  if (sourceYear === targetYear && sourceSem === targetSem) {
    throw new Error(
      `Semester sumber dan semester tujuan tidak boleh sama (${formatSemesterCode(sourceYear, sourceSem)}).`
    );
  }

  const npsn = resolveTenantNpsn(params.npsn);
  const updatedBy = String(params.updatedBy || 'admin').trim() || 'admin';
  const nowIso = new Date().toISOString();
  const nowTs = Date.now();
  const sourceCode = formatSemesterCode(sourceYear, sourceSem);
  const targetCode = formatSemesterCode(targetYear, targetSem);
  const sourceTermSeg = makeTermSegment(sourceYear, sourceSem);
  const targetTermSeg = makeTermSegment(targetYear, targetSem);
  const isDefaultTarget = isDefaultInitialTerm(targetYear, targetSem);
  const overwrite = Boolean(params.overwriteExisting);
  const warnings: string[] = [];

  const reportProgress = (
    stepKey: string,
    stepLabel: string,
    percent: number,
    completedOps?: number,
    totalOps?: number
  ) => {
    params.onProgress?.({ stepKey, stepLabel, percent, completedOps, totalOps });
  };

  const writer = new ChunkedBatchWriter();

  // ============================================================================
  // STEP 1: KONFIGURASI PROFIL SEKOLAH, KEPSEK, ACTIVE SEMESTER & SARAH (WAJIB)
  // ============================================================================
  reportProgress('config', 'Menyalin profil sekolah, semester aktif & konfigurasi SARAH...', 10);

  const currentProfile = getStoredProfile();
  const targetIsSem1 = isSemesterOneLabel(targetSem);
  const nextProfile: SchoolProfile = {
    ...currentProfile,
    activeAcademicYear: targetYear,
    activeSemester: targetSem,
    academicYears: Array.from(
      new Set([...(currentProfile.academicYears || []), sourceYear, targetYear])
    ),
    // Reset tanggal rapor target menjadi kosong (reportDate = null) tanpa menghapus arsip tanggal semester sumber
    raporTanggal: '',
    raporTanggalSemester1: targetIsSem1 ? '' : currentProfile.raporTanggalSemester1 || '',
    raporTanggalSemester2: !targetIsSem1 ? '' : currentProfile.raporTanggalSemester2 || '',
    reportDate: null,
  };
  saveStoredProfile(nextProfile);

  // Sync config docs ke Firestore (school_data/primary_data + schools/{npsn}/settings/semester_config_*)
  const primarySyncPatch = {
    profile: nextProfile,
    activeYear: targetYear,
    activeSemester: targetSem,
    reportDate: null,
    lastUpdated: nowIso,
    updatedBy,
  };
  writer.add(['school_data', 'primary_data'], primarySyncPatch, true);
  writer.add(['schools', npsn, 'school_data', 'primary_data'], primarySyncPatch, true);
  writer.add(
    ['schools', npsn, 'settings', makeSafeDocKey(`semester_config_${targetTermSeg}`, 180)],
    {
      id: `semester_config_${targetTermSeg}`,
      npsn,
      semesterCode: targetCode,
      activeYear: targetYear,
      activeSemester: targetSem,
      copiedFromCode: sourceCode,
      reportDate: null,
      updatedAt: nowIso,
      updatedBy,
    },
    true
  );

  // Salin / pastikan konfigurasi SARAH tersinkron tanpa menyentuh chat logs siswa
  let sarahCfgToPersist: Record<string, any> = { ...DEFAULT_SARAH_CONFIG };
  try {
    const sarahSnap = await getDoc(doc(db, 'settings', SARAH_CONFIG_DOC_PATH)).catch(() => null);
    if (sarahSnap && sarahSnap.exists()) {
      sarahCfgToPersist = { ...DEFAULT_SARAH_CONFIG, ...sarahSnap.data() };
    }
  } catch {
    // fallback default SARAH config
  }
  writer.add(
    ['settings', SARAH_CONFIG_DOC_PATH],
    {
      ...sarahCfgToPersist,
      activeYear: targetYear,
      activeSemester: targetSem,
      updatedBy,
      updatedAt: nowIso,
    },
    true
  );

  // Pastikan tautan pengetahuan SARAH (config) juga tetap terawat
  let sarahLinksSynced = 0;
  try {
    const linksSnap = await getDocs(collection(db, 'schools', npsn, 'sarah_knowledge_links')).catch(() => null);
    if (linksSnap && !linksSnap.empty) {
      linksSnap.forEach((d) => {
        const data = d.data() as any;
        if (data && data.id && data.title && data.url) {
          sarahLinksSynced += 1;
          writer.add(
            ['schools', npsn, 'sarah_knowledge_links', d.id],
            {
              ...data,
              updatedAt: nowIso,
            },
            true
          );
        }
      });
    }
  } catch {
    // ignore offline links read
  }

  // ============================================================================
  // STEP 2: DATA GURU, WALI KELAS & HAK AKSES AKUN (WAJIB)
  // ============================================================================
  reportProgress('teachers', 'Memelihara data guru, wali kelas & hak akses akun...', 22);

  const localTeachers = sortTeachersAlphabetically(getStoredTeachers());
  const teacherItemsById: Record<string, Teacher> = {};
  localTeachers.forEach((t, idx) => {
    const tid = t.id || `t_${Date.now()}_${idx}`;
    const docId = makeSafeDocKey(tid || t.username || t.nip || `teacher_${idx}`, 128);
    const updatedTeacher: Teacher = {
      ...t,
      id: tid,
    };
    teacherItemsById[tid] = updatedTeacher;
    let payload: Record<string, any> = {
      ...updatedTeacher,
      docKey: docId,
      npsn,
      updatedAt: nowIso,
    };
    try {
      if (
        payload.fotoUrl &&
        typeof payload.fotoUrl === 'string' &&
        payload.fotoUrl.startsWith('data:image/') &&
        JSON.stringify(payload).length > 850_000
      ) {
        payload = { ...payload, fotoUrl: '' };
      }
    } catch {
      // ignore size check
    }
    writer.add(['schools', npsn, TEACHERS_COLLECTION, docId], payload, true);
  });
  if (localTeachers.length > 0) {
    writer.add(
      ['schools', npsn, 'bundled', IMMUTABLE_BUNDLE_IDS.TEACHERS],
      {
        bundleId: IMMUTABLE_BUNDLE_IDS.TEACHERS,
        npsn,
        list: localTeachers,
        itemsById: teacherItemsById,
        count: localTeachers.length,
        updatedAt: nowTs,
      },
      true
    );
  }

  const usersMap = readLocalJsonWithMigration<Record<string, any>>(
    IMMUTABLE_LOCAL_KEYS.USERS,
    ['sekolahku_users'],
    {}
  );
  const usersList = usersMap && typeof usersMap === 'object' ? Object.values(usersMap) : [];
  if (usersList.length > 0) {
    writer.add(
      ['schools', npsn, 'bundled', IMMUTABLE_BUNDLE_IDS.USERS],
      {
        bundleId: IMMUTABLE_BUNDLE_IDS.USERS,
        npsn,
        list: usersList,
        usersById: usersMap,
        count: usersList.length,
        updatedAt: nowTs,
      },
      true
    );
  }
  const adminPass = getStoredAdminPassword().trim() || 'admin';
  writer.add(
    ['settings', 'admin_credentials'],
    {
      password: adminPass,
      active: true,
      updatedAt: nowIso,
    },
    true
  );

  // ============================================================================
  // STEP 3: DATA MURID & ROMBEL AKTIF + RESET PROGRES SEMESTERAN (WAJIB)
  // ============================================================================
  reportProgress('students', 'Menyalin data murid aktif (skip pindah/lulus) & reset progres...', 36);

  const rawStudents = getStoredStudents();
  const alumniIdSet = new Set<string>();
  try {
    const alumniSnap = await getDocs(query(collection(db, 'schools', npsn, 'alumni'), limit(500))).catch(() => null);
    if (alumniSnap) {
      alumniSnap.forEach((d) => {
        const ad = d.data() as any;
        if (ad?.id) alumniIdSet.add(String(ad.id));
        if (ad?.nisn) alumniIdSet.add(String(ad.nisn).trim());
      });
    }
  } catch {
    // ignore alumni lookup error
  }

  const activeCopiedStudents: Student[] = [];
  let inactiveStudentsSkipped = 0;

  rawStudents.forEach((s) => {
    const isInAlumni =
      alumniIdSet.has(s.id) || (s.nisn ? alumniIdSet.has(String(s.nisn).trim()) : false);
    if (isStudentInactiveForNextTerm(s) || isInAlumni) {
      inactiveStudentsSkipped += 1;
      return;
    }

    const derivedIsMbk =
      typeof s.isMBK === 'boolean'
        ? s.isMBK
        : isSiswaInklusi(s.kebutuhanKhusus) || s.learningStatus === 'inklusi';
    const derivedMbkType =
      s.mbkType || (derivedIsMbk ? s.kebutuhanKhusus || 'Inklusi / PDBK' : '');
    const derivedStickerId = s.stickerId || s.barcodeId || '';

    const normalizedStudent: Student = {
      ...s,
      tahunPelajaran: targetYear,
      semester: targetSem,
      status: s.status || 'active',
      isMBK: derivedIsMbk,
      mbkType: derivedMbkType,
      stickerId: derivedStickerId,
      barcodeId: s.barcodeId || derivedStickerId,
      // Reset field progres semesteran
      tkaCompleted: false,
      attendanceSummary: { sakit: 0, izin: 0, alpa: 0 },
      updatedAt: nowIso,
    };
    activeCopiedStudents.push(normalizedStudent);
  });

  const sortedStudents = sortStudentsAlphabetically(activeCopiedStudents);
  if (sortedStudents.length > 0) {
    try {
      localStorage.setItem('sekolahku_students_seeded', 'true');
    } catch {
      // ignore
    }
    saveStoredStudents(sortedStudents);
  }

  const studentItemsById: Record<string, Record<string, any>> = {};
  sortedStudents.forEach((st) => {
    const docId = makeStudentDocId({ id: st.id, nisn: st.nisn });
    let docPayload: Record<string, any> = sanitizeForFirestore({
      ...st,
      docKey: docId,
      npsn,
      updatedAt: nowIso,
    });
    try {
      if (
        docPayload.fotoUrl &&
        typeof docPayload.fotoUrl === 'string' &&
        docPayload.fotoUrl.startsWith('data:image/') &&
        JSON.stringify(docPayload).length > 850_000
      ) {
        docPayload = { ...docPayload, fotoUrl: '' };
      }
    } catch {
      // ignore size check
    }
    studentItemsById[st.id] = docPayload;
    writer.add(['schools', npsn, STUDENTS_COLLECTION, docId], docPayload, true);
  });

  if (sortedStudents.length > 0) {
    writer.add(
      ['schools', npsn, 'bundled', IMMUTABLE_BUNDLE_IDS.STUDENTS],
      {
        bundleId: IMMUTABLE_BUNDLE_IDS.STUDENTS,
        npsn,
        list: Object.values(studentItemsById),
        itemsById: studentItemsById,
        count: sortedStudents.length,
        updatedAt: nowTs,
      },
      true
    );
  }

  // ============================================================================
  // STEP 4: DAFTAR MATA PELAJARAN AKTIF (TANPA CP/TP), EKSKUL & KOKURIKULER (WAJIB)
  //         + OPSIONAL TARGET KKTP & INTERVAL NILAI (REGULER + MBK)
  // ============================================================================
  reportProgress(
    'subjects',
    params.copyKktp
      ? 'Menyalin daftar mata pelajaran aktif & target KKTP (CP/TP dikosongkan)...'
      : 'Menyalin daftar mata pelajaran aktif (CP/TP & KKTP direset bersih)...',
    52
  );

  const sourceByClass = getStoredSubjectsByClass(sourceYear, sourceSem);
  const existingTargetByClass = getStoredSubjectsByClass(targetYear, targetSem);
  const nextTargetByClass: Record<string, Subject[]> = {};
  const uniqueGradeSubjectDocs = new Map<string, Record<string, any>>();
  let subjectsCopiedCount = 0;
  let kktpEntriesCopiedCount = 0;

  // Regular KKTP map preparation
  const targetKktpLocalKey = isDefaultTarget
    ? IMMUTABLE_LOCAL_KEYS.KKTP_SETTINGS
    : `${IMMUTABLE_LOCAL_KEYS.KKTP_SETTINGS}__${targetTermSeg}`;
  const existingTargetKktpMap = readLocalJsonWithMigration<Record<string, any>>(
    targetKktpLocalKey,
    [],
    {}
  );
  const nextRegularKktpMap: Record<string, any> = overwrite ? {} : { ...existingTargetKktpMap };
  const kktpCloudPatch: Record<string, any> = {};

  CLASSES_LIST.forEach((cls) => {
    const srcList = sourceByClass[cls] || [];
    const dstList = existingTargetByClass[cls] || [];
    const useSrcDirectly = overwrite || dstList.length === 0;
    const chosenBase = useSrcDirectly ? srcList : dstList;

    nextTargetByClass[cls] = chosenBase.map((s) => {
      const matchedSrc = srcList.find(
        (src) =>
          (src.code && s.code && src.code === s.code) ||
          src.name.toLowerCase() === s.name.toLowerCase()
      );
      const effectiveKktp = params.copyKktp
        ? typeof (matchedSrc?.kktp ?? s.kktp) === 'number'
          ? (matchedSrc?.kktp ?? s.kktp)
          : 75
        : 75;

      // PENTING (Kelompok 3): CP & TP Semester sebelumnya OTOMATIS DIKOSONGKAN!
      const cleanedSubject: Subject = {
        id: s.id,
        code: s.code,
        name: s.name,
        kategori: s.kategori,
        ...(s.agamaKhusus ? { agamaKhusus: s.agamaKhusus } : {}),
        kktp: effectiveKktp,
        description: '',
        tujuanPembelajaran: [],
        kelas: cls,
        tahun_ajaran: targetYear,
        semester: targetSem,
      };
      subjectsCopiedCount += 1;

      if (params.copyKktp) {
        const computedInterval = computeKktpIntervals(effectiveKktp);
        const kktpEntry = {
          kelas: cls,
          subjectId: cleanedSubject.id,
          subjectName: cleanedSubject.name,
          kktp: effectiveKktp,
          intervalWidth: computedInterval.intervalWidth,
          brackets: computedInterval.brackets.map((b) => ({
            code: b.code,
            label: b.label,
            min: b.min,
            max: b.max,
          })),
          tahunPelajaran: targetYear,
          semester: targetSem,
          semesterId: targetCode,
          updatedAt: nowIso,
          updatedBy,
        };
        const mapKey = `${cls}__${cleanedSubject.id}`;
        nextRegularKktpMap[mapKey] = kktpEntry;
        kktpCloudPatch[
          isDefaultTarget ? sanitizeBundleSegment(mapKey) : `${targetTermSeg}__${sanitizeBundleSegment(mapKey)}`
        ] = kktpEntry;
        kktpEntriesCopiedCount += 1;
      }

      return cleanedSubject;
    });
  });

  const syncedSubjectsByClass = syncSubjectsByClassPerGrade(
    nextTargetByClass,
    targetYear,
    targetSem
  );
  saveStoredSubjectsByClassForTerm(syncedSubjectsByClass, targetYear, targetSem);

  // Queue CP/TP Reguler docs (dengan description: '' & tujuanPembelajaran: [])
  Object.entries(syncedSubjectsByClass).forEach(([clsName, subList]) => {
    const grade = getGradeNumberFromClass(clsName);
    const jenjangKelas = `Kelas ${grade}`;
    subList.forEach((sub) => {
      const kodeMapel = String(sub.code || sub.id || sub.name || 'MAPEL').trim();
      const docId = getCpTpRegulerDocId(jenjangKelas, kodeMapel, targetYear, targetSem);
      if (!uniqueGradeSubjectDocs.has(docId)) {
        uniqueGradeSubjectDocs.set(docId, {
          id: docId,
          npsn,
          grade,
          jenjang_kelas: jenjangKelas,
          kode_mapel: kodeMapel,
          nama_mapel: sub.name || kodeMapel,
          tahunPelajaran: targetYear,
          semester: targetSem,
          semesterId: targetCode,
          subject: {
            ...sub,
            description: '',
            tujuanPembelajaran: [],
            tahun_ajaran: targetYear,
            semester: targetSem,
          },
          clearedAt: nowTs,
          updatedAt: nowIso,
          updatedBy,
        });
      }
    });
  });

  uniqueGradeSubjectDocs.forEach((payload, docId) => {
    writer.add(['schools', npsn, CP_TP_REGULER_COLLECTION, docId], payload, true);
  });

  writer.add(
    ['schools', npsn, 'bundled', IMMUTABLE_BUNDLE_IDS.CP_TP],
    {
      bundleId: IMMUTABLE_BUNDLE_IDS.CP_TP,
      npsn,
      ...(isDefaultTarget
        ? { subjectsByClass: syncedSubjectsByClass }
        : { subjectsByTerm: { [targetTermSeg]: syncedSubjectsByClass } }),
      updatedAt: nowTs,
    },
    true
  );

  // Menu Ekskul (Wajib: struktur kegiatan/pembina tanpa nilai)
  const srcEkskul = getStoredEkskulListForTerm(sourceYear, sourceSem);
  const dstEkskul = getStoredEkskulListForTerm(targetYear, targetSem);
  const ensureEkskulEntry = (e: EkskulItem, idx: number) => ({
    ...e,
    id: e.id || `eks_${nowTs}_${idx}`,
    anggotaIds: [...(e.anggotaIds || [])],
  });
  let nextEkskul = dstEkskul.map((e, idx) => ensureEkskulEntry(e, idx));
  if (overwrite || dstEkskul.length === 0) {
    nextEkskul = srcEkskul.map((e, idx) => ensureEkskulEntry(e, idx));
  } else {
    const existingNames = new Set(dstEkskul.map((d) => d.nama.trim().toLowerCase()));
    const additions = srcEkskul
      .filter((s) => !existingNames.has(s.nama.trim().toLowerCase()))
      .map((e, idx) => ensureEkskulEntry(e, dstEkskul.length + idx));
    nextEkskul = [...nextEkskul, ...additions];
  }
  saveStoredEkskulListForTerm(nextEkskul, targetYear, targetSem);

  // Struktur Kokurikuler (Wajib: tema/proyek/dimensi; ratings & studentNotes SELALU kosong)
  let kokurikulerClassesCopied = 0;
  CLASSES_LIST.forEach((cls) => {
    const srcCfg = getStoredKokurikulerConfig(sourceYear, sourceSem, cls);
    const dstCfg = getStoredKokurikulerConfig(targetYear, targetSem, cls);
    const dstSuffix = `${sanitizeBundleSegment(targetYear)}_${sanitizeBundleSegment(targetSem)}_${sanitizeBundleSegment(cls)}`;
    const dstExists = Boolean(localStorage.getItem(`${IMMUTABLE_LOCAL_KEYS.KOKURIKULER_PREFIX}${dstSuffix}`));
    if (!overwrite && dstExists) return;

    const docId = buildKokurikulerDocId(targetYear, targetSem, cls);
    const nextCfg: KokurikulerTermConfig = stripUndefinedDeep({
      ...srcCfg,
      id: docId,
      academicYear: targetYear,
      semester: targetSem,
      className: cls,
      selectedDimensionIds: [...(srcCfg.selectedDimensionIds || [])],
      ratings: {},
      studentNotes: {},
      updatedAt: nowIso,
      updatedBy,
    });
    try {
      localStorage.setItem(
        `${IMMUTABLE_LOCAL_KEYS.KOKURIKULER_PREFIX}${dstSuffix}`,
        JSON.stringify(nextCfg)
      );
    } catch {
      // ignore quota
    }
    const bundleId = getImmutableKokurikulerBundleId(cls, targetSem);
    writer.add(['schools', npsn, 'kokurikuler', docId], nextCfg, true);
    writer.add(
      ['schools', npsn, 'bundled', bundleId],
      {
        bundleId,
        npsn,
        className: cls,
        semester: targetSem,
        byAcademicYear: {
          [sanitizeBundleSegment(targetYear)]: nextCfg,
        },
        updatedAt: nowTs,
      },
      true
    );
    kokurikulerClassesCopied += 1;
  });

  // ============================================================================
  // STEP 5: OPSIONAL — TARGET KKTP & INTERVAL NILAI (TERMASUK MBK / INKLUSI)
  // ============================================================================
  if (params.copyKktp) {
    reportProgress('kktp', 'Menyalin target KKTP & penyesuaian interval nilai MBK...', 64);

    writeImmutableLocalJson(targetKktpLocalKey, nextRegularKktpMap);

    // Salin KKTP Inklusi / MBK per term
    const srcMbkMap = getStoredInclusionKktpMap(sourceYear, sourceSem);
    const dstMbkMap = getStoredInclusionKktpMap(targetYear, targetSem);
    const mergedMbk: InclusionKktpMap = overwrite
      ? { ...srcMbkMap }
      : { ...srcMbkMap, ...dstMbkMap };
    const mbkCloudPatch: Record<string, InclusionKktpEntry> = {};
    Object.entries(mergedMbk).forEach(([k, entry]) => {
      const updatedEntry: InclusionKktpEntry = {
        ...entry,
        updatedAt: nowIso,
        updatedBy,
      };
      mergedMbk[k] = updatedEntry;
      mbkCloudPatch[sanitizeBundleSegment(k)] = updatedEntry;
      kktpEntriesCopiedCount += 1;
    });

    const targetMbkKey = getInclusionKktpStorageKeyForTerm(targetYear, targetSem);
    writeImmutableLocalJson(targetMbkKey, mergedMbk);

    writer.add(
      ['schools', npsn, 'bundled', IMMUTABLE_BUNDLE_IDS.KKTP_SETTINGS],
      isDefaultTarget
        ? {
            bundleId: IMMUTABLE_BUNDLE_IDS.KKTP_SETTINGS,
            npsn,
            byClassAndSubject: kktpCloudPatch,
            inklusiByClassAndSubject: mbkCloudPatch,
            updatedAt: nowTs,
          }
        : {
            bundleId: IMMUTABLE_BUNDLE_IDS.KKTP_SETTINGS,
            npsn,
            byTerm: {
              ...kktpCloudPatch,
              [targetTermSeg]: mbkCloudPatch,
            },
            updatedAt: nowTs,
          },
      true
    );

    writer.add(
      ['schools', npsn, 'kktp_settings', makeSafeDocKey(`kktp_${targetTermSeg}`, 180)],
      {
        id: `kktp_${targetTermSeg}`,
        npsn,
        semesterId: targetCode,
        tahunPelajaran: targetYear,
        semester: targetSem,
        regularByClassAndSubject: nextRegularKktpMap,
        mbkByClassAndSubject: mergedMbk,
        updatedAt: nowIso,
        updatedBy,
      },
      true
    );
  }

  // ============================================================================
  // STEP 6: OPSIONAL — BANK SOAL TKA / CBT & TRY OUT (DRAFT / TANPA SKOR)
  // ============================================================================
  let cbtExamsCopiedCount = 0;
  let tkaQuestionsCopiedCount = 0;
  const akademikMetaPatch: Record<string, any> = {
    bundleId: IMMUTABLE_BUNDLE_IDS.AKADEMIK_META,
    npsn,
    ...(isDefaultTarget
      ? {
          ekskulList: nextEkskul,
          ekskulListUpdatedAt: nowTs,
        }
      : {}),
    ekskulListByTerm: {
      [targetTermSeg]: {
        year: targetYear,
        semester: targetSem,
        list: nextEkskul,
        updatedAt: nowTs,
      },
    },
    updatedAt: nowTs,
  };

  if (params.copyExamBank) {
    reportProgress('exam_bank', 'Menyalin bank soal CBT & TKA (status draft & tanpa skor murid)...', 74);

    // 6A. CBT Exams
    const allCbtExams = getStoredCBTExams();
    const srcCbt = allCbtExams.filter((ex) => doesRecordMatchTerm(ex, sourceYear, sourceSem));
    const dstCbt = allCbtExams.filter((ex) => doesRecordMatchTerm(ex, targetYear, targetSem));
    const dstCbtSigSet = new Set(
      dstCbt.map(
        (ex) =>
          `${(ex.paketName || ex.judul || '').toLowerCase()}::${(ex.subPaket || 'Paket 1').toLowerCase()}::${ex.mapel.toLowerCase()}::${ex.kelas.toLowerCase()}`
      )
    );

    const copiedCbtExams: CBTExam[] = [];
    srcCbt.forEach((src) => {
      const sig = `${(src.paketName || src.judul || '').toLowerCase()}::${(src.subPaket || 'Paket 1').toLowerCase()}::${src.mapel.toLowerCase()}::${src.kelas.toLowerCase()}`;
      if (!overwrite && dstCbtSigSet.has(sig)) return;
      const newId = makeTargetCbtExamId(src.id, targetYear, targetSem);
      const cleanExam: CBTExam = {
        ...src,
        id: newId,
        tahunPelajaran: targetYear,
        semester: targetSem,
        aktif: false,
        isPublished: false,
        completedBy: [],
        scores: {},
        soalList: (src.soalList || []).map((q) => ({ ...q })),
      };
      copiedCbtExams.push(cleanExam);
    });

    if (copiedCbtExams.length > 0) {
      const copiedIdSet = new Set(copiedCbtExams.map((e) => e.id));
      const baseCbt = overwrite
        ? allCbtExams.filter(
            (ex) => !doesRecordMatchTerm(ex, targetYear, targetSem) && !copiedIdSet.has(ex.id)
          )
        : allCbtExams.filter((ex) => !copiedIdSet.has(ex.id));
      saveStoredCBTExams([...baseCbt, ...copiedCbtExams]);

      copiedCbtExams.forEach((ex, orderIndex) => {
        const cleanDoc = sanitizeForFirestore({
          ...ex,
          id: ex.id,
          orderIndex,
          isSoalChunk: false,
          aktif: false,
          isPublished: false,
          completedBy: [],
          scores: {},
          updatedAt: nowIso,
        });
        if (getUtf8ByteLength(cleanDoc) <= 450_000) {
          writer.add([CBT_EXAMS_COLLECTION, ex.id], { ...cleanDoc, soalChunkCount: 0 }, false);
        } else {
          const chunks = partitionQuestionsForChunks(ex.soalList || []);
          const { soalList: _omit, ...metaOnly } = cleanDoc;
          writer.add(
            [CBT_EXAMS_COLLECTION, ex.id],
            { ...metaOnly, soalList: [], soalChunkCount: chunks.length },
            false
          );
          chunks.forEach((chunkSoal, cIdx) => {
            writer.add(
              [CBT_EXAMS_COLLECTION, `${ex.id}__soalchunk_${cIdx}`],
              {
                id: `${ex.id}__soalchunk_${cIdx}`,
                parentExamId: ex.id,
                isSoalChunk: true,
                chunkIndex: cIdx,
                soalList: chunkSoal,
                updatedAt: nowIso,
              },
              false
            );
          });
        }

        // Separated clean exam + answer keys under schools/{npsn} (patuhi firestore.rules!)
        const sanitizedExam = stripAnswerKeysFromCbtExam(ex);
        const keysByQuestionId = extractAnswerKeysFromQuestions(ex.soalList || []);
        const sepPayload = {
          id: ex.id,
          category: 'cbt' as const,
          jenis_ujian: sanitizedExam.jenis_ujian || 'Sumatif Harian',
          kategori_modul: sanitizedExam.kategori_modul || 'CBT_REGULER',
          tahunPelajaran: targetYear,
          semester: targetSem,
          judul: sanitizedExam.judul || `Ujian CBT ${sanitizedExam.mapel || ''}`.trim() || ex.id,
          mapel: sanitizedExam.mapel || 'Umum',
          kelas: sanitizedExam.kelas || 'Semua Kelas',
          paketName: sanitizedExam.paketName || '',
          subPaket: sanitizedExam.subPaket || 'Paket 1',
          durasiMenit: Number(sanitizedExam.durasiMenit) > 0 ? Number(sanitizedExam.durasiMenit) : 60,
          aktif: false,
          isPublished: false,
          completedBy: [],
          scores: {},
          isSoalChunk: false,
          soalList: sanitizedExam.soalList || [],
          updatedAt: nowIso,
        };
        if (getUtf8ByteLength(sepPayload) <= 550_000) {
          writer.add(
            [SCHOOLS_COLLECTION, npsn, TENANT_EXAMS_SUBCOLLECTION, ex.id],
            { ...sepPayload, soalChunkCount: 0 },
            false
          );
        } else {
          const chunks = partitionQuestionsForChunks(sanitizedExam.soalList || []);
          const { soalList: _sOmit, ...metaSep } = sepPayload;
          writer.add(
            [SCHOOLS_COLLECTION, npsn, TENANT_EXAMS_SUBCOLLECTION, ex.id],
            { ...metaSep, soalList: [], soalChunkCount: chunks.length },
            false
          );
          chunks.forEach((ch, cIdx) => {
            writer.add(
              [SCHOOLS_COLLECTION, npsn, TENANT_EXAMS_SUBCOLLECTION, `${ex.id}__soalchunk_${cIdx}`],
              {
                id: `${ex.id}__soalchunk_${cIdx}`,
                category: 'cbt',
                judul: sepPayload.judul,
                mapel: sepPayload.mapel,
                isSoalChunk: true,
                parentExamId: ex.id,
                chunkIndex: cIdx,
                soalList: ch,
                updatedAt: nowIso,
              },
              false
            );
          });
        }

        writer.add(
          [SCHOOLS_COLLECTION, npsn, TENANT_ANSWER_KEYS_SUBCOLLECTION, ex.id],
          {
            examId: ex.id,
            category: 'cbt',
            npsn,
            judul: sepPayload.judul,
            mapel: sepPayload.mapel,
            paketName: sepPayload.paketName || sepPayload.judul,
            keysByQuestionId,
            updatedAt: nowIso,
          },
          false
        );
      });
      cbtExamsCopiedCount = copiedCbtExams.length;
    }

    const srcCbtDur = getStoredCBTDurations(sourceYear, sourceSem);
    const dstCbtDur = getStoredCBTDurations(targetYear, targetSem);
    const nextCbtDur = overwrite ? { ...srcCbtDur } : { ...srcCbtDur, ...dstCbtDur };
    saveStoredCBTDurations(nextCbtDur, targetYear, targetSem);

    // Pastikan seluruh paket CBT target tidak otomatis aktif (isPublished: false)
    const nextCbtActive: Record<string, boolean> = {};
    Object.keys(getStoredCBTActivePackages(targetYear, targetSem)).forEach((k) => {
      nextCbtActive[k] = false;
    });
    saveStoredCBTActivePackages(nextCbtActive, targetYear, targetSem);

    akademikMetaPatch.cbtDurationsByTerm = {
      [targetTermSeg]: {
        year: targetYear,
        semester: targetSem,
        durations: nextCbtDur,
        updatedAt: nowTs,
      },
    };
    akademikMetaPatch.cbtActivePackagesByTerm = {
      [targetTermSeg]: {
        year: targetYear,
        semester: targetSem,
        activePackages: nextCbtActive,
        updatedAt: nowTs,
      },
    };

    // 6B. TKA / Try Out Questions (TANPA tkaCpTp, TANPA submissions/skor!)
    const allTkaQ = getStoredTKAQuestions();
    const srcTkaQ = allTkaQ.filter((q) => doesRecordMatchTerm(q, sourceYear, sourceSem));
    const dstTkaQ = allTkaQ.filter((q) => doesRecordMatchTerm(q, targetYear, targetSem));
    const dstTkaSigSet = new Set(
      dstTkaQ.map(
        (q) =>
          `${(q.jenisTka || '').toLowerCase()}::${q.mapel.toLowerCase()}::${q.pertanyaan.trim().toLowerCase()}`
      )
    );

    const copiedTkaQ: TKAQuestion[] = [];
    srcTkaQ.forEach((q, idx) => {
      const sig = `${(q.jenisTka || '').toLowerCase()}::${q.mapel.toLowerCase()}::${q.pertanyaan.trim().toLowerCase()}`;
      if (!overwrite && dstTkaSigSet.has(sig)) return;
      const newId = `tka_copy_${nowTs}_${idx}_${Math.random().toString(36).slice(2, 6)}`;
      copiedTkaQ.push({
        ...q,
        id: newId,
        tahunPelajaran: targetYear,
        semester: targetSem,
        aktif: false,
        isPublished: false,
        completedBy: [],
        scores: {},
      });
    });

    if (copiedTkaQ.length > 0) {
      const baseTka = overwrite
        ? allTkaQ.filter((q) => !doesRecordMatchTerm(q, targetYear, targetSem))
        : allTkaQ;
      const finalTargetTka = [...baseTka, ...copiedTkaQ];
      saveStoredTKAQuestions(finalTargetTka);

      copiedTkaQ.forEach((q) => {
        const cleanDoc = sanitizeForFirestore({
          ...q,
          id: q.id,
          npsn,
          aktif: false,
          isPublished: false,
          completedBy: [],
          scores: {},
          updatedAt: nowIso,
        });
        writer.add([TKA_QUESTIONS_COLLECTION, q.id], cleanDoc, true);
        writer.add([SCHOOLS_COLLECTION, npsn, TKA_QUESTIONS_COLLECTION, q.id], cleanDoc, true);
      });

      // Sinkronkan separated buckets TKA (tanpa kunci untuk siswa + kunci terpisah untuk penilai)
      const buckets = new Map<string, TKAQuestion[]>();
      finalTargetTka
        .filter((q) => doesRecordMatchTerm(q, targetYear, targetSem))
        .forEach((q) => {
          const j = String(q.jenisTka || 'Simulasi 1').trim();
          const m = String(q.mapel || 'Bahasa Indonesia').trim();
          const key = `${j}__${m}`;
          const arr = buckets.get(key) || [];
          arr.push(q);
          buckets.set(key, arr);
        });

      buckets.forEach((list) => {
        const first = list[0];
        const baseExamId = buildTkaExamDocId(first.jenisTka, first.mapel);
        const examId = isDefaultTarget
          ? baseExamId
          : `${baseExamId}__${targetTermSeg}`.slice(0, 150);
        const sanitizedList = list.map((q) => stripAnswerKeysFromQuestion(q));
        const keysByQuestionId = extractAnswerKeysFromQuestions(list);
        writer.add(
          [SCHOOLS_COLLECTION, npsn, TENANT_EXAMS_SUBCOLLECTION, examId],
          {
            id: examId,
            category: 'tka',
            judul: `TKA ${first.jenisTka} - ${first.mapel}`,
            mapel: first.mapel,
            paketName: first.jenisTka,
            tahunPelajaran: targetYear,
            semester: targetSem,
            aktif: false,
            isPublished: false,
            completedBy: [],
            scores: {},
            isSoalChunk: false,
            soalList: sanitizedList,
            soalChunkCount: 0,
            updatedAt: nowIso,
          },
          true
        );
        writer.add(
          [SCHOOLS_COLLECTION, npsn, TENANT_ANSWER_KEYS_SUBCOLLECTION, examId],
          {
            examId,
            category: 'tka',
            npsn,
            judul: `TKA ${first.jenisTka} - ${first.mapel}`,
            mapel: first.mapel,
            paketName: first.jenisTka,
            keysByQuestionId,
            updatedAt: nowIso,
          },
          true
        );
      });

      tkaQuestionsCopiedCount = copiedTkaQ.length;
    }

    const srcTkaDur = getStoredTKADurations(sourceYear, sourceSem);
    const dstTkaDur = getStoredTKADurations(targetYear, targetSem);
    const nextTkaDur = overwrite ? { ...srcTkaDur } : { ...srcTkaDur, ...dstTkaDur };
    saveStoredTKADurations(nextTkaDur, targetYear, targetSem);

    // Pastikan seluruh paket TKA target non-aktif (isPublished: false)
    const nextTkaActive: Record<string, boolean> = {};
    Object.keys(getStoredTKAActivePackages(targetYear, targetSem)).forEach((k) => {
      nextTkaActive[k] = false;
    });
    saveStoredTKAActivePackages(nextTkaActive, targetYear, targetSem);

    akademikMetaPatch.tkaDurationsByTerm = {
      [targetTermSeg]: {
        year: targetYear,
        semester: targetSem,
        durations: nextTkaDur,
        updatedAt: nowTs,
      },
    };
    akademikMetaPatch.tkaActivePackagesByTerm = {
      [targetTermSeg]: {
        year: targetYear,
        semester: targetSem,
        activePackages: nextTkaActive,
        updatedAt: nowTs,
      },
    };
  }

  // Simpan bundled akademik_meta (ekskul & durasi CBT/TKA)
  writer.add(['schools', npsn, 'bundled', IMMUTABLE_BUNDLE_IDS.AKADEMIK_META], akademikMetaPatch, true);

  // ============================================================================
  // STEP 7: OPSIONAL — TEMPLATE FORMAT RAPOR & PENGATURAN KOP DOKUMEN
  // ============================================================================
  let raporTemplatesCopied = 0;
  if (params.copyRaporTemplate) {
    reportProgress('rapor_template', 'Menyalin template format rapor & pengaturan kop dokumen...', 82);
    const srcTpl = getStoredRaporTemplateSettings(sourceTermSeg);
    const srcWmMode = srcTpl.watermarkMode || getStoredRaporWatermarkMode();
    const srcCustomWm = srcTpl.customWatermarkUrl ?? getStoredCustomRaporWatermarkUrl();

    const savedTpl = saveStoredRaporTemplateSettings(
      {
        paperSize: srcTpl.paperSize,
        withKop: srcTpl.withKop,
        printMode: srcTpl.printMode,
        watermarkMode: srcWmMode,
        customWatermarkUrl: srcCustomWm,
        reportDate: null,
      },
      targetTermSeg
    );
    setStoredRaporWatermarkMode(srcWmMode);
    if (srcCustomWm) {
      setStoredCustomRaporWatermarkUrl(srcCustomWm);
    }

    writer.add(
      ['schools', npsn, 'settings', makeSafeDocKey(`rapor_template_${targetTermSeg}`, 180)],
      {
        id: `rapor_template_${targetTermSeg}`,
        npsn,
        semesterId: targetCode,
        tahunPelajaran: targetYear,
        semester: targetSem,
        paperSize: savedTpl.paperSize,
        withKop: savedTpl.withKop,
        printMode: savedTpl.printMode,
        watermarkMode: savedTpl.watermarkMode,
        customWatermarkUrl: savedTpl.customWatermarkUrl || '',
        reportDate: null,
        updatedAt: nowIso,
        updatedBy,
      },
      true
    );
    raporTemplatesCopied = 1;
  }

  // ============================================================================
  // STEP 8: COMMIT CHUNKED WRITEBATCH KE FIRESTORE (MAKSIMAL 400 OPS / BATCH)
  // ============================================================================
  const totalQueuedOps = writer.size;
  reportProgress(
    'firestore_commit',
    `Mengirim ${totalQueuedOps} pembaruan dokumen ke Firestore (${writer.batchCount} batch)...`,
    86,
    0,
    totalQueuedOps
  );

  let firestoreBatches = 0;
  try {
    const commitRes = await writer.commitAll((doneOps, allOps, bIdx, bTotal) => {
      const pct = 86 + Math.round((doneOps / Math.max(allOps, 1)) * 12);
      reportProgress(
        'firestore_commit',
        `Menyimpan batch Firestore ${bIdx}/${bTotal} (${doneOps}/${allOps} operasi)...`,
        Math.min(98, pct),
        doneOps,
        allOps
      );
    });
    firestoreBatches = commitRes.batchesCommitted;
    if (commitRes.queuedToOutboxOps > 0) {
      warnings.push(
        `Perangkat sedang offline/kuota terjeda: ${commitRes.queuedToOutboxOps} operasi tersimpan di antrean outbox dan akan dikirim otomatis saat online.`
      );
    }
  } catch (err: any) {
    warnings.push(err?.message || 'Sebagian sinkronisasi Cloud Firestore tertunda ke outbox lokal.');
  }

  // ============================================================================
  // STEP 9: PERBARUI FILTER SEMESTER AKTIF & SEGARKAN STATE APLIKASI
  // ============================================================================
  const filters = getActiveFilters();
  saveActiveFilters(targetYear, targetSem, filters.kelas || 'Kelas 6A');
  emitGlobalCopyRefreshEvents();

  reportProgress('done', `Selesai menyalin data semester ke ${targetCode}!`, 100, totalQueuedOps, totalQueuedOps);

  return {
    sourceCode,
    targetCode,
    targetYear,
    targetSemester: targetSem,
    counts: {
      profileAndSarahConfig: 1 + sarahLinksSynced,
      teachersAndUsers: localTeachers.length + usersList.length,
      activeStudentsCopied: sortedStudents.length,
      inactiveStudentsSkipped,
      subjectsCopied: subjectsCopiedCount,
      ekskulItemsCopied: nextEkskul.length,
      kokurikulerClassesCopied,
      kktpEntriesCopied: kktpEntriesCopiedCount,
      cbtExamsCopied: cbtExamsCopiedCount,
      tkaQuestionsCopied: tkaQuestionsCopiedCount,
      raporTemplatesCopied,
      totalFirestoreOps: totalQueuedOps,
      firestoreBatches,
    },
    warnings,
  };
}

// ============================================================================
// LEGACY WRAPPER (KOMPATIBILITAS MUNDUR UNTUK CALLER LAMA JIKA MASIH DIPANGGIL)
// ============================================================================

export interface CopyTermDataParams {
  sourceYear: string;
  sourceSemester: string;
  targetYear: string;
  targetSemester: string;
  modules: CopyableTermModuleId[];
  overwriteExisting: boolean;
  resetExamActiveFlag?: boolean;
  updatedBy?: string;
  npsn?: string;
}

export interface CopyTermDataResult {
  copiedCounts: Partial<Record<CopyableTermModuleId, number>>;
  warnings: string[];
  totalCopiedItems: number;
}

export async function copyTermData(params: CopyTermDataParams): Promise<CopyTermDataResult> {
  const sourceYear = String(params.sourceYear || '2026/2027').trim();
  const sourceSem = normalizeSemesterLabel(params.sourceSemester || 'Semester 1');
  const targetYear = String(params.targetYear || '2026/2027').trim();
  const targetSem = normalizeSemesterLabel(params.targetSemester || 'Semester 1');

  if (sourceYear === targetYear && sourceSem === targetSem) {
    throw new Error('Semester dan Tahun Ajaran sumber dan tujuan tidak boleh sama.');
  }

  const overwrite = Boolean(params.overwriteExisting);
  const resetActive = params.resetExamActiveFlag !== false;
  const updatedBy = params.updatedBy || 'guru';
  const npsn = params.npsn;
  const nowIso = new Date().toISOString();
  const todayStr = getLocalTodayStr();

  const copiedCounts: Partial<Record<CopyableTermModuleId, number>> = {};
  const warnings: string[] = [];

  if (params.modules.includes('cp_tp_reguler')) {
    const sourceByClass = getStoredSubjectsByClass(sourceYear, sourceSem);
    const existingTargetByClass = getStoredSubjectsByClass(targetYear, targetSem);
    const nextTargetByClass: Record<string, Subject[]> = {};
    let changedSubjects = 0;

    CLASSES_LIST.forEach((cls) => {
      const srcList = sourceByClass[cls] || [];
      const dstList = existingTargetByClass[cls] || [];

      if (overwrite || dstList.length === 0) {
        nextTargetByClass[cls] = srcList.map((s) => ({
          ...s,
          tujuanPembelajaran: [...(s.tujuanPembelajaran || [])],
          kelas: cls,
          tahun_ajaran: targetYear,
          semester: targetSem,
        }));
        changedSubjects += srcList.filter(isSubjectFilled).length;
      } else {
        const mergedList = [...dstList];
        srcList.forEach((srcSub) => {
          const idx = mergedList.findIndex(
            (d) =>
              (d.code && srcSub.code && d.code === srcSub.code) ||
              d.name.toLowerCase() === srcSub.name.toLowerCase()
          );
          if (idx < 0) {
            mergedList.push({
              ...srcSub,
              tujuanPembelajaran: [...(srcSub.tujuanPembelajaran || [])],
              kelas: cls,
              tahun_ajaran: targetYear,
              semester: targetSem,
            });
            changedSubjects += 1;
          } else if (!isSubjectFilled(mergedList[idx]) && isSubjectFilled(srcSub)) {
            mergedList[idx] = {
              ...mergedList[idx],
              ...srcSub,
              tujuanPembelajaran: [...(srcSub.tujuanPembelajaran || [])],
              kelas: cls,
              tahun_ajaran: targetYear,
              semester: targetSem,
            };
            changedSubjects += 1;
          }
        });
        nextTargetByClass[cls] = mergedList;
      }
    });

    const synced = syncSubjectsByClassPerGrade(nextTargetByClass, targetYear, targetSem);
    saveStoredSubjectsByClassForTerm(synced, targetYear, targetSem);
    copiedCounts.cp_tp_reguler = Math.max(changedSubjects, 1);

    try {
      await saveBatchCpTpRegulerToCloud({
        subjectsByClass: synced,
        year: targetYear,
        semester: targetSem,
        updatedBy,
        npsn,
      });
    } catch (err: any) {
      warnings.push(`CP/TP Reguler tersimpan lokal (sinkron cloud tertunda: ${err?.message || 'offline'})`);
    }
  }

  if (params.modules.includes('cp_tp_inklusi')) {
    const allInklusi = getLocalInklusiCpTpItems();
    const sourceInklusi = allInklusi.filter((it) => doesInklusiItemMatchTerm(it, sourceYear, sourceSem));
    const targetExisting = allInklusi.filter((it) => doesInklusiItemMatchTerm(it, targetYear, targetSem));

    let itemsToSave: InklusiCpTpItem[] = [];
    if (sourceInklusi.length > 0) {
      const existingSigSet = new Set(
        targetExisting.map(
          (t) =>
            `${t.jenis_inklusi}::${t.mata_pelajaran}::${t.kelas_fase}::${t.kode_cp}::${t.kode_tp}::${t.nisn_siswa || ''}`
        )
      );
      itemsToSave = sourceInklusi
        .filter((src) => {
          if (overwrite) return true;
          const sig = `${src.jenis_inklusi}::${src.mata_pelajaran}::${src.kelas_fase}::${src.kode_cp}::${src.kode_tp}::${src.nisn_siswa || ''}`;
          return !existingSigSet.has(sig);
        })
        .map((src, idx) => ({
          ...src,
          id: `ink_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
          tahun_ajaran: targetYear,
          semester: targetSem,
          updatedAt: nowIso,
          updatedBy,
        }));
    }

    const srcKktpMap = getStoredInclusionKktpMap(sourceYear, sourceSem);
    const dstKktpMap = getStoredInclusionKktpMap(targetYear, targetSem);
    const nextKktpMap = overwrite ? { ...srcKktpMap } : { ...srcKktpMap, ...dstKktpMap };
    if (Object.keys(srcKktpMap).length > 0) {
      saveInclusionKktpMapForTerm({
        map: nextKktpMap,
        year: targetYear,
        semester: targetSem,
        npsn,
      });
    }

    if (itemsToSave.length > 0) {
      try {
        await saveBatchInklusiCpTpItems(itemsToSave, npsn);
      } catch (err: any) {
        warnings.push(`CP/TP Inklusi tersimpan lokal (${err?.message || 'cloud tertunda'})`);
      }
    }
    copiedCounts.cp_tp_inklusi = itemsToSave.length + Object.keys(srcKktpMap).length;
  }

  if (params.modules.includes('ekskul')) {
    const srcEkskul = getStoredEkskulListForTerm(sourceYear, sourceSem);
    const dstEkskul = getStoredEkskulListForTerm(targetYear, targetSem);
    let nextEkskul = dstEkskul;
    let count = 0;

    if (overwrite || dstEkskul.length === 0) {
      nextEkskul = srcEkskul.map((e) => ({
        ...e,
        anggotaIds: [...(e.anggotaIds || [])],
      }));
      count = nextEkskul.length;
    } else {
      const existingNames = new Set(dstEkskul.map((d) => d.nama.trim().toLowerCase()));
      const additions = srcEkskul
        .filter((s) => !existingNames.has(s.nama.trim().toLowerCase()))
        .map((e) => ({ ...e, anggotaIds: [...(e.anggotaIds || [])] }));
      nextEkskul = [...dstEkskul, ...additions];
      count = additions.length;
    }

    saveStoredEkskulListForTerm(nextEkskul, targetYear, targetSem);
    copiedCounts.ekskul = count;
    try {
      await saveEkskulListToCloud(nextEkskul, npsn, targetYear, targetSem);
    } catch (err: any) {
      warnings.push(`Ekstrakurikuler tersimpan lokal (${err?.message || 'cloud tertunda'})`);
    }
  }

  if (params.modules.includes('kokurikuler')) {
    let copiedClassCount = 0;
    for (const cls of CLASSES_LIST) {
      const srcCfg = getStoredKokurikulerConfig(sourceYear, sourceSem, cls);
      const dstCfg = getStoredKokurikulerConfig(targetYear, targetSem, cls);
      const dstStorageSuffix = `${targetYear.replace(/[^a-zA-Z0-9_-]/g, '_')}_${targetSem.replace(/[^a-zA-Z0-9_-]/g, '_')}_${cls.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
      const dstExistsLocally = Boolean(localStorage.getItem(`serbu21_data_kokurikuler_${dstStorageSuffix}`));

      if (!overwrite && dstExistsLocally) continue;

      const targetCfg: KokurikulerTermConfig = {
        ...srcCfg,
        id: dstCfg.id,
        academicYear: targetYear,
        semester: targetSem,
        className: cls,
        selectedDimensionIds: [...(srcCfg.selectedDimensionIds || [])],
        ratings: {},
        studentNotes: {},
        updatedAt: nowIso,
        updatedBy,
      };
      try {
        await saveKokurikulerConfig(targetCfg, npsn);
      } catch {
        // ignore
      }
      copiedClassCount += 1;
    }
    copiedCounts.kokurikuler = copiedClassCount;
  }

  if (params.modules.includes('cbt_bank')) {
    const allExams = getStoredCBTExams();
    const sourceExams = allExams.filter((ex) => doesRecordMatchTerm(ex, sourceYear, sourceSem));
    const targetExamsExisting = allExams.filter((ex) => doesRecordMatchTerm(ex, targetYear, targetSem));

    const copiedExams: CBTExam[] = [];
    const targetKeySet = new Set(
      targetExamsExisting.map(
        (ex) => `${(ex.paketName || ex.judul || '').toLowerCase()}::${(ex.subPaket || 'Paket 1').toLowerCase()}::${ex.mapel.toLowerCase()}::${ex.kelas.toLowerCase()}`
      )
    );

    sourceExams.forEach((src) => {
      const sig = `${(src.paketName || src.judul || '').toLowerCase()}::${(src.subPaket || 'Paket 1').toLowerCase()}::${src.mapel.toLowerCase()}::${src.kelas.toLowerCase()}`;
      if (!overwrite && targetKeySet.has(sig)) return;
      const newId = makeTargetCbtExamId(src.id, targetYear, targetSem);
      copiedExams.push({
        ...src,
        id: newId,
        tahunPelajaran: targetYear,
        semester: targetSem,
        aktif: resetActive ? false : Boolean(src.aktif),
        isPublished: false,
        completedBy: [],
        scores: {},
        soalList: (src.soalList || []).map((soal) => ({ ...soal })),
      });
    });

    if (copiedExams.length > 0) {
      const copiedIdSet = new Set(copiedExams.map((e) => e.id));
      const baseExams = overwrite
        ? allExams.filter(
            (ex) => !doesRecordMatchTerm(ex, targetYear, targetSem) && !copiedIdSet.has(ex.id)
          )
        : allExams.filter((ex) => !copiedIdSet.has(ex.id));
      saveStoredCBTExams([...baseExams, ...copiedExams]);
      try {
        await saveCbtExamsBatchToFirestore(copiedExams);
      } catch (err: any) {
        warnings.push(`Bank Soal CBT tersimpan lokal (${err?.message || 'cloud tertunda'})`);
      }
    }

    const srcDur = getStoredCBTDurations(sourceYear, sourceSem);
    const dstDur = getStoredCBTDurations(targetYear, targetSem);
    const nextDur = overwrite ? { ...srcDur } : { ...srcDur, ...dstDur };
    saveStoredCBTDurations(nextDur, targetYear, targetSem);
    await saveCbtDurationsForTermToCloud(targetYear, targetSem, nextDur, npsn).catch(() => {});

    if (!resetActive) {
      const srcAct = getStoredCBTActivePackages(sourceYear, sourceSem);
      const dstAct = getStoredCBTActivePackages(targetYear, targetSem);
      const nextAct = overwrite ? { ...srcAct } : { ...srcAct, ...dstAct };
      saveStoredCBTActivePackages(nextAct, targetYear, targetSem);
      await saveCbtActivePackagesForTermToCloud(targetYear, targetSem, nextAct, npsn).catch(() => {});
    }

    copiedCounts.cbt_bank = copiedExams.length;
  }

  if (params.modules.includes('tka_bank')) {
    const srcCp = getStoredTKACpTp(sourceYear, sourceSem);
    const dstCp = getStoredTKACpTp(targetYear, targetSem);
    let nextCp: TKACpTp[] = dstCp;
    let cpCopied = 0;

    if (overwrite || dstCp.length === 0) {
      nextCp = srcCp.map((cp) => ({
        ...cp,
        tahunPelajaran: targetYear,
        semester: targetSem,
        tpList: (cp.tpList || []).map((tp) => ({ ...tp })),
      }));
      cpCopied = nextCp.length;
    } else {
      const dstKodeSet = new Set(dstCp.map((c) => `${c.mapel}::${c.kodeCp}`.toLowerCase()));
      const additions = srcCp
        .filter((s) => !dstKodeSet.has(`${s.mapel}::${s.kodeCp}`.toLowerCase()))
        .map((cp) => ({
          ...cp,
          id: `${cp.id}_${Date.now()}`,
          tahunPelajaran: targetYear,
          semester: targetSem,
          tpList: (cp.tpList || []).map((tp) => ({ ...tp })),
        }));
      nextCp = [...dstCp, ...additions];
      cpCopied = additions.length;
    }
    saveStoredTKACpTp(nextCp, targetYear, targetSem);
    await saveTkaCpTpToCloud(nextCp, npsn, targetYear, targetSem).catch(() => {});

    const allTkaQ = getStoredTKAQuestions();
    const srcQ = allTkaQ.filter((q) => doesRecordMatchTerm(q, sourceYear, sourceSem));
    const dstQ = allTkaQ.filter((q) => doesRecordMatchTerm(q, targetYear, targetSem));
    const dstQSigSet = new Set(
      dstQ.map((q) => `${(q.jenisTka || '').toLowerCase()}::${q.mapel.toLowerCase()}::${q.pertanyaan.trim().toLowerCase()}`)
    );

    const copiedQ: TKAQuestion[] = [];
    srcQ.forEach((q, idx) => {
      const sig = `${(q.jenisTka || '').toLowerCase()}::${q.mapel.toLowerCase()}::${q.pertanyaan.trim().toLowerCase()}`;
      if (!overwrite && dstQSigSet.has(sig)) return;
      copiedQ.push({
        ...q,
        id: `tka_copy_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
        tahunPelajaran: targetYear,
        semester: targetSem,
        aktif: false,
        isPublished: false,
        completedBy: [],
        scores: {},
      });
    });

    if (copiedQ.length > 0) {
      const baseQ = overwrite
        ? allTkaQ.filter((q) => !doesRecordMatchTerm(q, targetYear, targetSem))
        : allTkaQ;
      saveStoredTKAQuestions([...baseQ, ...copiedQ]);
      try {
        await saveTkaQuestionsBatchToFirestore(copiedQ);
      } catch (err: any) {
        warnings.push(`Bank Soal TKA tersimpan lokal (${err?.message || 'cloud tertunda'})`);
      }
    }

    const srcDur = getStoredTKADurations(sourceYear, sourceSem);
    const dstDur = getStoredTKADurations(targetYear, targetSem);
    const nextDur = overwrite ? { ...srcDur } : { ...srcDur, ...dstDur };
    saveStoredTKADurations(nextDur, targetYear, targetSem);
    await saveTkaDurationsForTermToCloud(targetYear, targetSem, nextDur, npsn).catch(() => {});

    if (!resetActive) {
      const srcAct = getStoredTKAActivePackages(sourceYear, sourceSem);
      const dstAct = getStoredTKAActivePackages(targetYear, targetSem);
      const nextAct = overwrite ? { ...srcAct } : { ...srcAct, ...dstAct };
      saveStoredTKAActivePackages(nextAct, targetYear, targetSem);
      await saveTkaActivePackagesForTermToCloud(targetYear, targetSem, nextAct, npsn).catch(() => {});
    }

    copiedCounts.tka_bank = copiedQ.length + cpCopied;
  }

  if (params.modules.includes('learning_docs')) {
    const allDocs = getLocalLearningDocs(npsn);
    const srcDocs = allDocs.filter((d) =>
      doesRecordMatchTerm(
        { tahunPelajaran: d.academicYear, semester: d.semester, updatedAt: d.updatedAt },
        sourceYear,
        sourceSem
      )
    );
    const dstDocs = allDocs.filter((d) =>
      doesRecordMatchTerm(
        { tahunPelajaran: d.academicYear, semester: d.semester, updatedAt: d.updatedAt },
        targetYear,
        targetSem
      )
    );
    const dstTitleSet = new Set(
      dstDocs.map((d) => `${d.type}::${d.kelas}::${d.title.trim().toLowerCase()}`)
    );

    const copiedDocs: LearningAdminDoc[] = [];
    srcDocs.forEach((d, idx) => {
      const sig = `${d.type}::${d.kelas}::${d.title.trim().toLowerCase()}`;
      if (!overwrite && dstTitleSet.has(sig)) return;
      copiedDocs.push({
        ...d,
        id: `doc_copy_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
        academicYear: targetYear,
        semester: targetSem,
        status: 'Menunggu Verifikasi',
        supervisorNote: undefined,
        verifiedAt: undefined,
        updatedAt: todayStr,
      });
    });

    if (copiedDocs.length > 0) {
      const baseDocs = overwrite
        ? allDocs.filter(
            (d) =>
              !doesRecordMatchTerm(
                { tahunPelajaran: d.academicYear, semester: d.semester, updatedAt: d.updatedAt },
                targetYear,
                targetSem
              )
          )
        : allDocs;
      saveLocalLearningDocs([...copiedDocs, ...baseDocs], npsn);
      try {
        await saveLearningDocsBatchToFirestore(npsn, copiedDocs);
      } catch (err: any) {
        warnings.push(`Perangkat Pembelajaran tersimpan lokal (${err?.message || 'cloud tertunda'})`);
      }
    }
    copiedCounts.learning_docs = copiedDocs.length;
  }

  emitGlobalCopyRefreshEvents();

  const totalCopiedItems = Object.values(copiedCounts).reduce((sum, val) => sum + (val || 0), 0);
  return {
    copiedCounts,
    warnings,
    totalCopiedItems,
  };
}

export function getNextAcademicYear(yearStr: string): string {
  const match = (yearStr || '').match(/(\d{4})\D+(\d{4})/);
  if (match) {
    const startY = parseInt(match[1], 10);
    const endY = parseInt(match[2], 10);
    return `${startY + 1}/${endY + 1}`;
  }
  return '2027/2028';
}

export function getPromotedClass(kelasName: string): string {
  if (!kelasName) return kelasName;
  const gradeNum = getGradeNumberFromClass(kelasName);
  if (gradeNum >= 6) return kelasName;
  const nextGrade = gradeNum + 1;
  const replaced = kelasName.replace(/\b([1-5])\b/, String(nextGrade));
  if (replaced !== kelasName) return replaced;
  return kelasName.replace(/(\d+)/, String(nextGrade));
}

export interface PromoteAcademicYearParams {
  sourceYear: string;
  sourceSemester: string;
  targetYear: string;
  targetSemester: string;
  promotionMap: Record<string, string>; // studentId -> targetClass
  graduatedStudentIds: string[]; // Grade 6 student IDs to graduate & archive
  copyKktp: boolean;
  copyExamBank: boolean;
  overwriteExisting: boolean;
  updatedBy?: string;
  npsn?: string;
  onProgress?: (progress: SemesterCopyProgress) => void;
}

export interface PromoteAcademicYearResult {
  sourceCode: string;
  targetCode: string;
  targetYear: string;
  targetSemester: 'Semester 1' | 'Semester 2';
  counts: {
    graduatedCount: number;
    promotedCount: number;
    subjectsCopied: number;
    kktpEntriesCopied: number;
    cbtExamsCopied: number;
    tkaQuestionsCopied: number;
    totalFirestoreOps: number;
    firestoreBatches: number;
  };
  warnings: string[];
}

export async function executePromoteAcademicYear(
  params: PromoteAcademicYearParams
): Promise<PromoteAcademicYearResult> {
  if (isCurrentSessionReadOnly()) {
    throw new Error('Akses ditolak: akun hanya-baca tidak dapat memproses kenaikan tahun ajaran.');
  }
  guardReadOnlyFirestore('Ganti Tahun Ajaran Baru & Naik Kelas');

  const sourceYear = String(params.sourceYear || '2026/2027').trim();
  const sourceSem = normalizeSemesterLabel(params.sourceSemester || 'Semester 2');
  const targetYear = String(params.targetYear || '2027/2028').trim();
  const targetSem = 'Semester 1';

  if (sourceYear === targetYear) {
    throw new Error(`Tahun ajaran sumber dan tujuan tidak boleh sama (${sourceYear}).`);
  }

  const npsn = resolveTenantNpsn(params.npsn);
  const updatedBy = String(params.updatedBy || 'admin').trim() || 'admin';
  const nowIso = new Date().toISOString();
  const nowTs = Date.now();
  const sourceCode = formatSemesterCode(sourceYear, sourceSem);
  const targetCode = formatSemesterCode(targetYear, targetSem);
  const targetTermSeg = makeTermSegment(targetYear, targetSem);
  const isDefaultTarget = isDefaultInitialTerm(targetYear, targetSem);
  const warnings: string[] = [];

  const reportProgress = (
    stepKey: string,
    stepLabel: string,
    percent: number,
    completedOps?: number,
    totalOps?: number
  ) => {
    params.onProgress?.({ stepKey, stepLabel, percent, completedOps, totalOps });
  };

  reportProgress('init', 'Mempersiapkan kenaikan tahun ajaran & rombel siswa...', 5);
  const writer = new ChunkedBatchWriter();

  const currentProfile = getStoredProfile();
  const nextProfile: SchoolProfile = {
    ...currentProfile,
    activeAcademicYear: targetYear,
    activeSemester: targetSem,
    academicYears: Array.from(
      new Set([...(currentProfile.academicYears || []), sourceYear, targetYear])
    ),
    raporTanggal: '',
    raporTanggalSemester1: '',
    raporTanggalSemester2: '',
    reportDate: null,
  };
  saveStoredProfile(nextProfile);

  const primarySyncPatch = {
    profile: nextProfile,
    activeYear: targetYear,
    activeSemester: targetSem,
    reportDate: null,
    lastUpdated: nowIso,
    updatedBy,
  };
  writer.add(['school_data', 'primary_data'], primarySyncPatch, true);
  writer.add(['schools', npsn, 'school_data', 'primary_data'], primarySyncPatch, true);
  writer.add(
    ['schools', npsn, 'settings', makeSafeDocKey(`semester_config_${targetTermSeg}`, 180)],
    {
      id: `semester_config_${targetTermSeg}`,
      npsn,
      semesterCode: targetCode,
      activeYear: targetYear,
      activeSemester: targetSem,
      copiedFromCode: sourceCode,
      reportDate: null,
      updatedAt: nowIso,
      updatedBy,
    },
    true
  );

  reportProgress('teachers', 'Menyalin data guru, wali kelas & hak akses akun...', 20);
  const localTeachers = sortTeachersAlphabetically(getStoredTeachers());
  const teacherItemsById: Record<string, Teacher> = {};
  localTeachers.forEach((t, idx) => {
    const tid = t.id || `t_${Date.now()}_${idx}`;
    const docId = makeSafeDocKey(tid || t.username || t.nip || `teacher_${idx}`, 128);
    const updatedTeacher: Teacher = { ...t, id: tid };
    teacherItemsById[tid] = updatedTeacher;
    writer.add(['schools', npsn, TEACHERS_COLLECTION, docId], { ...updatedTeacher, docKey: docId, npsn, updatedAt: nowIso }, true);
  });
  if (localTeachers.length > 0) {
    writer.add(
      ['schools', npsn, 'bundled', IMMUTABLE_BUNDLE_IDS.TEACHERS],
      {
        bundleId: IMMUTABLE_BUNDLE_IDS.TEACHERS,
        npsn,
        list: localTeachers,
        itemsById: teacherItemsById,
        count: localTeachers.length,
        updatedAt: nowTs,
      },
      true
    );
  }

  reportProgress('students', 'Memproses kelulusan Kelas 6 & kenaikan kelas siswa 1–5...', 40);
  const rawStudents = getStoredStudents();
  const graduatedIdSet = new Set(params.graduatedStudentIds || []);
  let graduatedCount = 0;
  let promotedCount = 0;
  const activeNewStudents: Student[] = [];

  rawStudents.forEach((s) => {
    if (graduatedIdSet.has(s.id) || isKelas6Class(s.kelas)) {
      graduatedCount += 1;
      const alumniDocId = makeStudentDocId({ id: s.id, nisn: s.nisn });
      const alumniPayload = {
        ...s,
        status: 'graduated',
        isAlumni: true,
        graduatedYear: targetYear,
        updatedAt: nowIso,
      };
      writer.add(['schools', npsn, 'alumni', alumniDocId], alumniPayload, true);
      return;
    }

    if (isStudentInactiveForNextTerm(s)) {
      return;
    }

    const targetClass = params.promotionMap[s.id] || getPromotedClass(s.kelas) || s.kelas;
    const derivedIsMbk =
      typeof s.isMBK === 'boolean'
        ? s.isMBK
        : isSiswaInklusi(s.kebutuhanKhusus) || s.learningStatus === 'inklusi';
    const derivedMbkType = s.mbkType || (derivedIsMbk ? s.kebutuhanKhusus || 'Inklusi / PDBK' : '');
    const derivedStickerId = s.stickerId || s.barcodeId || '';

    const promotedStudent: Student = {
      ...s,
      kelas: targetClass,
      tahunPelajaran: targetYear,
      semester: targetSem,
      status: 'active',
      isMBK: derivedIsMbk,
      mbkType: derivedMbkType,
      stickerId: derivedStickerId,
      barcodeId: s.barcodeId || derivedStickerId,
      tkaCompleted: false,
      attendanceSummary: { sakit: 0, izin: 0, alpa: 0 },
      updatedAt: nowIso,
    };
    activeNewStudents.push(promotedStudent);
    promotedCount += 1;
  });

  const sortedNewStudents = sortStudentsAlphabetically(activeNewStudents);
  saveStoredStudents(sortedNewStudents);

  const studentItemsById: Record<string, Record<string, any>> = {};
  sortedNewStudents.forEach((st) => {
    const docId = makeStudentDocId({ id: st.id, nisn: st.nisn });
    const payload = sanitizeForFirestore({ ...st, docKey: docId, npsn, updatedAt: nowIso });
    studentItemsById[st.id] = payload;
    writer.add(['schools', npsn, STUDENTS_COLLECTION, docId], payload, true);
  });

  if (sortedNewStudents.length > 0) {
    writer.add(
      ['schools', npsn, 'bundled', IMMUTABLE_BUNDLE_IDS.STUDENTS],
      {
        bundleId: IMMUTABLE_BUNDLE_IDS.STUDENTS,
        npsn,
        list: Object.values(studentItemsById),
        itemsById: studentItemsById,
        count: sortedNewStudents.length,
        updatedAt: nowTs,
      },
      true
    );
  }

  reportProgress('subjects', 'Menyalin struktur mata pelajaran & pengaturan tahun baru...', 65);
  const sourceByClass = getStoredSubjectsByClass(sourceYear, sourceSem);
  const nextTargetByClass: Record<string, Subject[]> = {};
  const uniqueGradeSubjectDocs = new Map<string, Record<string, any>>();
  let subjectsCopied = 0;
  let kktpEntriesCopied = 0;

  const nextRegularKktpMap: Record<string, any> = {};

  CLASSES_LIST.forEach((cls) => {
    const srcList = sourceByClass[cls] || [];
    nextTargetByClass[cls] = srcList.map((s) => {
      const effectiveKktp = params.copyKktp && typeof s.kktp === 'number' ? s.kktp : 75;
      const cleaned: Subject = {
        ...s,
        id: `sub_${cls.replace(/\s+/g, '')}_${s.code || s.name}`.toLowerCase(),
        kktp: effectiveKktp,
        description: '',
        tujuanPembelajaran: [],
        kelas: cls,
        tahun_ajaran: targetYear,
        semester: targetSem,
      };
      subjectsCopied += 1;

      if (params.copyKktp) {
        const computedInterval = computeKktpIntervals(effectiveKktp);
        const kktpEntry = {
          kelas: cls,
          subjectId: cleaned.id,
          subjectName: cleaned.name,
          kktp: effectiveKktp,
          intervalWidth: computedInterval.intervalWidth,
          brackets: computedInterval.brackets,
          tahunPelajaran: targetYear,
          semester: targetSem,
          semesterId: targetCode,
          updatedAt: nowIso,
          updatedBy,
        };
        const mapKey = `${cls}__${cleaned.id}`;
        nextRegularKktpMap[mapKey] = kktpEntry;
        kktpEntriesCopied += 1;
      }
      return cleaned;
    });
  });

  const syncedSubjectsByClass = syncSubjectsByClassPerGrade(nextTargetByClass, targetYear, targetSem);
  saveStoredSubjectsByClassForTerm(syncedSubjectsByClass, targetYear, targetSem);

  Object.entries(syncedSubjectsByClass).forEach(([clsName, subList]) => {
    const grade = getGradeNumberFromClass(clsName);
    const jenjangKelas = `Kelas ${grade}`;
    subList.forEach((sub) => {
      const kodeMapel = String(sub.code || sub.id || sub.name || 'MAPEL').trim();
      const docId = getCpTpRegulerDocId(jenjangKelas, kodeMapel, targetYear, targetSem);
      if (!uniqueGradeSubjectDocs.has(docId)) {
        uniqueGradeSubjectDocs.set(docId, {
          id: docId,
          npsn,
          grade,
          jenjang_kelas: jenjangKelas,
          kode_mapel: kodeMapel,
          nama_mapel: sub.name || kodeMapel,
          tahunPelajaran: targetYear,
          semester: targetSem,
          semesterId: targetCode,
          subject: { ...sub, description: '', tujuanPembelajaran: [] },
          updatedAt: nowIso,
          updatedBy,
        });
      }
    });
  });

  uniqueGradeSubjectDocs.forEach((payload, docId) => {
    writer.add(['schools', npsn, CP_TP_REGULER_COLLECTION, docId], payload, true);
  });

  if (params.copyKktp && Object.keys(nextRegularKktpMap).length > 0) {
    saveInclusionKktpMapForTerm({
      map: nextRegularKktpMap,
      year: targetYear,
      semester: targetSem,
      npsn,
    });
    writer.add(
      ['schools', npsn, 'bundled', IMMUTABLE_BUNDLE_IDS.KKTP_SETTINGS],
      {
        bundleId: IMMUTABLE_BUNDLE_IDS.KKTP_SETTINGS,
        npsn,
        ...(isDefaultTarget
          ? { byClassAndSubject: nextRegularKktpMap }
          : { byTerm: { [targetTermSeg]: nextRegularKktpMap } }),
        updatedAt: nowTs,
      },
      true
    );
  }

  const srcEkskul = getStoredEkskulListForTerm(sourceYear, sourceSem);
  const nextEkskul = srcEkskul.map((e, idx) => ({ ...e, id: `eks_${nowTs}_${idx}`, anggotaIds: [] }));
  saveStoredEkskulListForTerm(nextEkskul, targetYear, targetSem);

  CLASSES_LIST.forEach((cls) => {
    const srcCfg = getStoredKokurikulerConfig(sourceYear, sourceSem, cls);
    const docId = buildKokurikulerDocId(targetYear, targetSem, cls);
    const nextCfg: KokurikulerTermConfig = {
      ...srcCfg,
      id: docId,
      academicYear: targetYear,
      semester: targetSem,
      className: cls,
      selectedDimensionIds: [...(srcCfg.selectedDimensionIds || [])],
      ratings: {},
      studentNotes: {},
      updatedAt: nowIso,
      updatedBy,
    };
    saveKokurikulerConfig(nextCfg, npsn).catch(() => {});
  });

  let cbtExamsCopied = 0;
  let tkaQuestionsCopied = 0;
  if (params.copyExamBank) {
    reportProgress('exam_bank', 'Menyalin Bank Soal CBT & TKA ke tahun ajaran baru...', 85);
    const allExams = getStoredCBTExams();
    const sourceExams = allExams.filter((ex) => doesRecordMatchTerm(ex, sourceYear, sourceSem));
    const copiedExams: CBTExam[] = sourceExams.map((src) => ({
      ...src,
      id: makeTargetCbtExamId(src.id, targetYear, targetSem),
      tahunPelajaran: targetYear,
      semester: targetSem,
      aktif: false,
      isPublished: false,
      completedBy: [],
      scores: {},
      soalList: (src.soalList || []).map((soal) => ({ ...soal })),
    }));
    if (copiedExams.length > 0) {
      saveStoredCBTExams([...allExams.filter((ex) => !doesRecordMatchTerm(ex, targetYear, targetSem)), ...copiedExams]);
      await saveCbtExamsBatchToFirestore(copiedExams).catch(() => {});
      cbtExamsCopied = copiedExams.length;
    }

    const allTkaQ = getStoredTKAQuestions();
    const sourceTkaQ = allTkaQ.filter((q) => doesRecordMatchTerm(q, sourceYear, sourceSem));
    const copiedTkaQ: TKAQuestion[] = sourceTkaQ.map((q, idx) => ({
      ...q,
      id: `tka_copy_${nowTs}_${idx}`,
      tahunPelajaran: targetYear,
      semester: targetSem,
      aktif: false,
      isPublished: false,
      completedBy: [],
      scores: {},
    }));
    if (copiedTkaQ.length > 0) {
      saveStoredTKAQuestions([...allTkaQ.filter((q) => !doesRecordMatchTerm(q, targetYear, targetSem)), ...copiedTkaQ]);
      await saveTkaQuestionsBatchToFirestore(copiedTkaQ).catch(() => {});
      tkaQuestionsCopied = copiedTkaQ.length;
    }
  }

  reportProgress('commit', 'Menyimpan perubahan ke Firestore...', 95);
  const commitResult = await writer.commitAll((comp, tot) => {
    reportProgress('commit', `Menyimpan data ke Firestore (${comp}/${tot} operasi)...`, Math.round(90 + (comp / tot) * 9));
  });

  emitGlobalCopyRefreshEvents();

  return {
    sourceCode,
    targetCode,
    targetYear,
    targetSemester: targetSem,
    counts: {
      graduatedCount,
      promotedCount,
      subjectsCopied,
      kktpEntriesCopied,
      cbtExamsCopied,
      tkaQuestionsCopied,
      totalFirestoreOps: commitResult.committedOps,
      firestoreBatches: commitResult.batchesCommitted,
    },
    warnings,
  };
}
