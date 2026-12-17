import {
  AttendanceRecord,
  KaldikDay,
  SchoolProfile,
  Student,
  Subject,
  Teacher,
} from '../types';
import {
  extractSeniBudayaBranch,
  getGradeNumberFromClass,
  getSeniBudayaPreset,
} from '../data/classCurriculumData';
import { areSubjectsEquivalent } from './subjectNormalization';
import { isReligionSubject, matchesStudentReligion, normalizeAgama } from './religionUtils';
import {
  InklusiCpTpItem,
  resolveAdaptiveCurriculumForStudent,
} from './inklusiCurriculumFirestore';
import { InclusionKktpMap } from './kktpInklusiStorage';
import {
  KOKURIKULER_EIGHT_DIMENSIONS,
  KokurikulerPredikatCode,
  KokurikulerTermConfig,
  getPredikatLabel,
} from './kokurikulerStorage';
import {
  SumatifTpDocPayload,
  buildSumatifTpDocId,
} from './sumatifTpFirestore';
import { getEffectiveSubjectGrade, getFinalGradeDocId, getStoredFinalGradesMap } from './finalGradeFirestore';
import { getAssessmentCount, getStoredAssessments, getStoredReportNotesForTerm } from './storage';
import { getStoredPenilaianEkskul } from '../components/tabs/PenilaianEkskulTab';
import { getStoredManualAttendanceForTerm } from '../components/tabs/InputKetidakhadiranManualTab';
import { getCatatanWaliOtomatisByRank } from '../components/tabs/CatatanWaliTab';
import { isDateInSemester, isSemesterOneLabel } from './semesterUtils';
import { resolveKepalaSekolah, resolveWaliKelas } from './teacherSync';
import { stripTpPrefix } from './finalGradeImportExport';
import { computeKktpIntervals } from './kktpInterval';

export type MerdekaPrintMode = 'ringkasan' | 'rapor' | 'keduanya';

export type MerdekaKategoriLabel =
  | 'Perlu Intervensi'
  | 'Cukup'
  | 'Baik'
  | 'Sangat Baik'
  | 'Belum Dinilai';

export type MerdekaKategoriCode = 'PI' | 'C' | 'B' | 'SB' | 'NONE';

export type MerdekaSubjectGroup =
  | 'Mata Pelajaran Wajib'
  | 'Mata Pelajaran Pilihan'
  | 'Muatan Lokal';

export type MerdekaKokurikulerLevel = 'Berkembang' | 'Cakap' | 'Mahir';

export interface MerdekaTpEntry {
  index: number;
  kode: string; // e.g. 'TP 1'
  deskripsi: string;
  isEsensial: boolean;
  weight: number; // 2 for Esensial ★, 1 for Pendukung
  kktp: number;
  score: number | null;
  kategori: MerdekaKategoriLabel;
  kategoriCode: MerdekaKategoriCode;
  isTuntas: boolean;
}

export interface MerdekaSubjectEntry {
  id: string;
  code: string;
  name: string;
  shortName: string;
  radarLabel: string;
  group: MerdekaSubjectGroup;
  kktp: number;
  nilaiAkhir: number | null;
  kategori: MerdekaKategoriLabel;
  kategoriCode: MerdekaKategoriCode;
  isTuntas: boolean;
  tps: MerdekaTpEntry[];
  counts: {
    sangatBaik: number;
    baik: number;
    cukup: number;
    perluIntervensi: number;
  };
  semuaTpTercapai: boolean;
  tpTercapaiCount: number;
  isAdaptiveInklusi: boolean;
  hasAdaptiveCpTp: boolean;
  hasManualOrDerivedTpScores: boolean;
  deskripsiSingkat: string;
}

export interface MerdekaTpHighlight {
  subjectName: string;
  subjectShortName: string;
  tpKode: string;
  tpIndex: number;
  deskripsi: string;
  score: number;
  kktp: number;
  kategori: MerdekaKategoriLabel;
  kategoriCode: MerdekaKategoriCode;
}

export interface MerdekaMonthlyAttendance {
  monthIndex: number; // 1-12
  year: number;
  label: string; // e.g. 'Jul', 'Agu'
  hariEfektif: number;
  hadir: number;
  sakit: number;
  izin: number;
  alpa: number;
}

export interface MerdekaKokurikulerRow {
  dimensionId: string;
  dimensionName: string;
  shortName: string;
  code: KokurikulerPredikatCode;
  fullLabel: string;
  level: MerdekaKokurikulerLevel;
  kegiatan: string;
  deskripsi: string;
}

export interface MerdekaAchievementItem {
  id: string;
  jenis: string;
  tingkat: string;
  keterangan: string;
}

export interface MerdekaRaporStudentModel {
  student: Student;
  academicYear: string;
  semester: string;
  semesterLabelFull: string; // e.g. '1 (Ganjil)' or '2 (Genap)'
  rombelShort: string; // e.g. '6-B'
  fase: string; // 'A' | 'B' | 'C'
  isInklusi: boolean;
  jenisInklusi: string;
  effectiveSampleKktp: number;
  waliKelasNama: string;
  waliKelasNip: string;
  waliKelasStatus: 'PNS' | 'PPPK' | 'KKI' | 'Honor';
  kepalaSekolahNama: string;
  kepalaSekolahNip: string;
  kepalaSekolahStatus: 'PNS' | 'PPPK' | 'KKI' | 'Honor';
  subjects: MerdekaSubjectEntry[];
  subjectsByGroup: Array<{
    group: MerdekaSubjectGroup;
    items: MerdekaSubjectEntry[];
  }>;
  mapelTuntasCount: number;
  totalMapelWithGrades: number;
  totalMapelCount: number;
  tpEsensialTercapaiCount: number;
  tpEsensialTotalCount: number;
  topBestTps: MerdekaTpHighlight[];
  needInterventionTps: MerdekaTpHighlight[];
  kokurikulerProject: {
    tema: string;
    nama: string;
    deskripsi: string;
  };
  kokurikulerRows: MerdekaKokurikulerRow[];
  ekskulList: Array<{ nama: string; predikat: string; keterangan: string }>;
  prestasiList: MerdekaAchievementItem[];
  monthlyAttendance: MerdekaMonthlyAttendance[];
  attendanceTotals: {
    sakit: number;
    izin: number;
    alpa: number;
    jumlahTidakHadir: number;
    hariEfektif: number;
    hadir: number;
    persentaseHadir: number;
    persentaseFormatted: string;
  };
  catatanWali: string;
  keputusan: string;
  hasAnyScore: boolean;
}

/**
 * Klasifikasi skor berdasarkan rumus resmi:
 * i = (100 - KKTP) / 3
 * - Perlu Intervensi: nilai < KKTP
 * - Cukup: KKTP <= nilai < KKTP + i
 * - Baik: KKTP + i <= nilai < KKTP + 2i
 * - Sangat Baik: nilai >= KKTP + 2i
 */
export function classifyMerdekaTpScore(
  rawScore: number | null | undefined,
  rawKktp: number
): {
  kategori: MerdekaKategoriLabel;
  code: MerdekaKategoriCode;
  isTuntas: boolean;
} {
  if (rawScore === null || rawScore === undefined || !Number.isFinite(rawScore)) {
    return { kategori: 'Belum Dinilai', code: 'NONE', isTuntas: false };
  }
  const kktp = Math.max(40, Math.min(97, Number.isFinite(rawKktp) ? rawKktp : 75));
  const i = (100 - kktp) / 3;
  const val = Math.max(0, Math.min(100, Number(rawScore)));

  if (val < kktp) {
    return { kategori: 'Perlu Intervensi', code: 'PI', isTuntas: false };
  }
  if (val < kktp + i) {
    return { kategori: 'Cukup', code: 'C', isTuntas: true };
  }
  if (val < kktp + 2 * i) {
    return { kategori: 'Baik', code: 'B', isTuntas: true };
  }
  return { kategori: 'Sangat Baik', code: 'SB', isTuntas: true };
}

export function getMerdekaCategoryColors(code: MerdekaKategoriCode): {
  bg: string;
  text: string;
  border: string;
  bar: string;
  dot: string;
} {
  switch (code) {
    case 'PI':
      return {
        bg: '#FEE2E2',
        text: '#991B1B',
        border: '#FCA5A5',
        bar: '#EF4444',
        dot: '#DC2626',
      };
    case 'C':
      return {
        bg: '#FEF3C7',
        text: '#92400E',
        border: '#FCD34D',
        bar: '#F59E0B',
        dot: '#D97706',
      };
    case 'B':
      return {
        bg: '#DBEAFE',
        text: '#1E40AF',
        border: '#93C5FD',
        bar: '#3B82F6',
        dot: '#2563EB',
      };
    case 'SB':
      return {
        bg: '#D1FAE5',
        text: '#065F46',
        border: '#6EE7B7',
        bar: '#10B981',
        dot: '#059669',
      };
    default:
      return {
        bg: '#F1F5F9',
        text: '#475569',
        border: '#CBD5E1',
        bar: '#94A3B8',
        dot: '#64748B',
      };
  }
}

export function shortenSubjectName(name: string): string {
  const lower = name.toLowerCase();
  if (lower.includes('pendidikan agama')) return 'Pendidikan Agama';
  if (lower.includes('pancasila')) return 'Pendidikan Pancasila';
  if (lower.includes('bahasa indonesia')) return 'Bahasa Indonesia';
  if (lower.includes('matematika')) return 'Matematika';
  if (lower.includes('ilmu pengetahuan alam') || lower.includes('ipas')) return 'IPAS';
  if (lower.includes('jasmani') || lower.includes('pjok')) return 'PJOK';
  if (lower.includes('seni rupa')) return 'Seni Rupa';
  if (lower.includes('seni musik')) return 'Seni Musik';
  if (lower.includes('seni tari')) return 'Seni Tari';
  if (lower.includes('seni teater')) return 'Seni Teater';
  if (lower.includes('seni dan budaya')) return 'Seni dan Budaya';
  if (lower.includes('bahasa inggris')) return 'Bahasa Inggris';
  if (lower.includes('koding') || lower.includes('kecerdasan artifisial') || lower.includes('kka')) {
    return 'Koding & KA';
  }
  if (lower.includes('plbj') || lower.includes('budaya jakarta')) {
    return 'PLBJ';
  }
  return name;
}

export function getRadarSubjectLabel(name: string): string {
  const lower = name.toLowerCase();
  if (lower.includes('pendidikan agama')) return 'Agama';
  if (lower.includes('pancasila')) return 'Pancasila';
  if (lower.includes('bahasa indonesia')) return 'B. Indo';
  if (lower.includes('matematika')) return 'MTK';
  if (lower.includes('ilmu pengetahuan alam') || lower.includes('ipas')) return 'IPAS';
  if (lower.includes('jasmani') || lower.includes('pjok')) return 'PJOK';
  if (lower.includes('seni rupa')) return 'Seni Rupa';
  if (lower.includes('seni musik')) return 'Seni Musik';
  if (lower.includes('seni tari')) return 'Seni Tari';
  if (lower.includes('seni teater')) return 'Seni Teater';
  if (lower.includes('seni')) return 'Seni';
  if (lower.includes('bahasa inggris')) return 'B. Inggris';
  if (lower.includes('koding') || lower.includes('kecerdasan artifisial') || lower.includes('kka')) {
    return 'KKA';
  }
  if (lower.includes('plbj') || lower.includes('budaya jakarta')) return 'PLBJ';
  return shortenSubjectName(name);
}

export function formatRombelShort(kelas: string): string {
  const clean = String(kelas || '').replace(/^kelas\s+/i, '').trim();
  const match = clean.match(/^([1-6])\s*[- ]?\s*([A-Z])$/i);
  if (match) return `${match[1]}-${match[2].toUpperCase()}`;
  return clean || '-';
}

export function formatFaseShort(kelas: string): string {
  const num = getGradeNumberFromClass(kelas);
  if (num <= 2) return 'A';
  if (num <= 4) return 'B';
  return 'C';
}

function readLocalSumatifTpByKey(
  academicYear: string,
  semester: string,
  className: string,
  subjectCodeOrId: string
): SumatifTpDocPayload | null {
  try {
    const docId = buildSumatifTpDocId(academicYear, semester, className, subjectCodeOrId);
    const raw = localStorage.getItem(`sekolahku_sumatif_tp_v1::${docId}`);
    if (!raw) return null;
    return JSON.parse(raw) as SumatifTpDocPayload;
  } catch {
    return null;
  }
}

function cleanTpDescription(raw: string): string {
  const withoutPrefix = stripTpPrefix(raw || '');
  return withoutPrefix
    .replace(/\[?\s*(?:esensial|pendukung|★|\*)\s*\]?\s*[:\-–]?\s*/gi, '')
    .replace(/★/g, '')
    .trim();
}

function isTpMarkedEsensial(rawText: string, indexZeroBased: number, totalCount: number, hasExplicitTags: boolean): boolean {
  const lower = (rawText || '').toLowerCase();
  if (
    rawText.includes('★') ||
    lower.includes('[esensial]') ||
    lower.includes('(esensial)') ||
    /\besensial\b/i.test(lower)
  ) {
    return true;
  }
  if (lower.includes('[pendukung]') || lower.includes('(pendukung)') || /\bpendukung\b/i.test(lower)) {
    return false;
  }
  if (hasExplicitTags) return false;
  if (totalCount <= 3) return true;
  // Untuk 4 TP standar per semester: 3 TP pertama Esensial (★), TP terakhir Pendukung
  // Untuk N > 4 TP: 75% pertama Esensial (★)
  const essentialCount = Math.max(1, Math.round(totalCount * 0.75));
  return indexZeroBased < essentialCount;
}

const MONTH_LABELS_SHORT = [
  '',
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Agu',
  'Sep',
  'Okt',
  'Nov',
  'Des',
];

function countEffectiveSchoolDaysInMonth(
  year: number,
  month1Based: number,
  kaldikHolidaySet: Set<string>,
  isFinalMonthOfTerm: boolean
): number {
  const daysInMonth = new Date(year, month1Based, 0).getDate();
  const maxDay = isFinalMonthOfTerm ? Math.min(daysInMonth, 20) : daysInMonth;
  let count = 0;
  for (let d = 1; d <= maxDay; d++) {
    const dt = new Date(year, month1Based - 1, d);
    const dow = dt.getDay();
    if (dow === 0 || dow === 6) continue;
    const mm = String(month1Based).padStart(2, '0');
    const dd = String(d).padStart(2, '0');
    const iso = `${year}-${mm}-${dd}`;
    if (kaldikHolidaySet.has(iso)) continue;
    count += 1;
  }
  return count;
}

function mapKokurikulerCodeToLevel(code: KokurikulerPredikatCode): MerdekaKokurikulerLevel {
  if (code === 'SAB') return 'Mahir';
  if (code === 'BSH') return 'Cakap';
  return 'Berkembang';
}

export function getStoredStudentAchievements(
  studentId: string,
  academicYear: string,
  semester: string
): MerdekaAchievementItem[] {
  const items: MerdekaAchievementItem[] = [];
  try {
    const termKey = `sekolahku_prestasi_rapor_v1_${academicYear}_${semester}`;
    const raw = localStorage.getItem(termKey);
    if (raw) {
      const parsed = JSON.parse(raw);
      const list = parsed?.[studentId];
      if (Array.isArray(list)) {
        list.forEach((it, idx) => {
          if (it && it.jenis) {
            items.push({
              id: String(it.id || `pres_${idx}`),
              jenis: String(it.jenis),
              tingkat: String(it.tingkat || '-'),
              keterangan: String(it.keterangan || '-'),
            });
          }
        });
      }
    }
  } catch {
    // ignore storage read errors
  }
  return items;
}

export function buildMerdekaRaporModel(params: {
  student: Student;
  idxInClass: number;
  profile: SchoolProfile;
  teachers: Teacher[];
  effectiveSubjects: Subject[];
  activeClass: string;
  activeYear: string;
  activeSemester: string;
  inklusiItems: InklusiCpTpItem[];
  inclusionKktpMap: InclusionKktpMap;
  kokurikulerConfig: KokurikulerTermConfig;
  attendanceRecords: Record<string, AttendanceRecord>;
  sumatifTpDocsBySubjectKey: Record<string, SumatifTpDocPayload | null>;
  kaldikDays?: KaldikDay[];
}): MerdekaRaporStudentModel {
  const {
    student,
    idxInClass,
    profile,
    teachers,
    effectiveSubjects,
    activeClass,
    activeYear,
    activeSemester,
    inklusiItems,
    inclusionKktpMap,
    kokurikulerConfig,
    attendanceRecords,
    sumatifTpDocsBySubjectKey,
    kaldikDays = [],
  } = params;

  const isSem1 = isSemesterOneLabel(activeSemester);
  const semesterLabelFull = isSem1 ? '1 (Ganjil)' : '2 (Genap)';
  const gradeNum = getGradeNumberFromClass(activeClass);
  const normalizedRel = normalizeAgama(student.agama) || 'Islam';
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

  const seniSubject = effectiveSubjects.find(
    (s) =>
      (s.code || '').toUpperCase().startsWith('SENI') ||
      (s.name || '').toLowerCase().includes('seni dan budaya')
  );
  const seniBranch = extractSeniBudayaBranch(seniSubject?.name);
  const seniPreset = getSeniBudayaPreset(gradeNum, seniBranch);
  const seniDisplayName = seniSubject?.name || seniPreset.name;

  const hasBahasaInggrisInGrade = effectiveSubjects.some(
    (s) => (s.code || '').toUpperCase().startsWith('BING') || (s.name || '').toLowerCase().includes('inggris')
  );
  const hasKkaInGrade =
    gradeNum >= 5 ||
    effectiveSubjects.some(
      (s) => (s.code || '').toUpperCase().startsWith('KKA') || (s.name || '').toLowerCase().includes('koding')
    );

  const specList: Array<{ name: string; group: MerdekaSubjectGroup; defaultCap: string }> = [
    {
      name: agamaLabel,
      group: 'Mata Pelajaran Wajib',
      defaultCap: 'Menunjukkan pemahaman yang baik dalam nilai keagamaan serta berakhlak mulia.',
    },
    {
      name: 'Pendidikan Pancasila',
      group: 'Mata Pelajaran Wajib',
      defaultCap: 'Memahami hak dan kewajiban sebagai warga negara serta bergotong royong.',
    },
    {
      name: 'Bahasa Indonesia',
      group: 'Mata Pelajaran Wajib',
      defaultCap: 'Mampu memahami teks bacaan dan mengekspresikan gagasan secara runtut.',
    },
    {
      name: 'Matematika',
      group: 'Mata Pelajaran Wajib',
      defaultCap: 'Menguasai konsep operasi bilangan serta pemecahan masalah matematis.',
    },
    ...(gradeNum >= 3
      ? [
          {
            name: 'Ilmu Pengetahuan Alam dan Sosial (IPAS)',
            group: 'Mata Pelajaran Wajib' as MerdekaSubjectGroup,
            defaultCap: 'Memahami fenomena alam dan interaksi sosial dalam kehidupan sehari-hari.',
          },
        ]
      : []),
    {
      name: 'Pendidikan Jasmani, Olahraga, dan Kesehatan (PJOK)',
      group: 'Mata Pelajaran Wajib',
      defaultCap: 'Mampu mempraktikkan gerak dasar dan pola hidup sehat secara sportif.',
    },
    {
      name: seniDisplayName,
      group: 'Mata Pelajaran Wajib',
      defaultCap: `Mengeksplorasi dan menyajikan karya ${seniBranch} dengan kreatif.`,
    },
    ...(gradeNum >= 5 || hasBahasaInggrisInGrade
      ? [
          {
            name: 'Bahasa Inggris',
            group: 'Mata Pelajaran Wajib' as MerdekaSubjectGroup,
            defaultCap: 'Mampu berkomunikasi menggunakan ungkapan bahasa Inggris sederhana.',
          },
        ]
      : []),
    ...(hasKkaInGrade
      ? [
          {
            name: 'Koding dan Kecerdasan Artifisial (KKA)',
            group: 'Mata Pelajaran Pilihan' as MerdekaSubjectGroup,
            defaultCap: 'Menerapkan berpikir komputasional dan etika pemanfaatan teknologi digital.',
          },
        ]
      : []),
    {
      name: 'Pendidikan Lingkungan dan Budaya Jakarta (PLBJ)',
      group: 'Muatan Lokal',
      defaultCap: 'Mengenal serta melestarikan budaya Betawi dan lingkungan kota Jakarta.',
    },
  ];

  const finalGradesMap = getStoredFinalGradesMap();
  const subjects: MerdekaSubjectEntry[] = [];
  const allScoredHighlights: MerdekaTpHighlight[] = [];
  const needInterventionTps: MerdekaTpHighlight[] = [];

  specList.forEach((spec, idx) => {
    const matched = effectiveSubjects.find((s) => {
      if (spec.name === agamaLabel) {
        return isReligionSubject(s) && matchesStudentReligion(student.agama, s);
      }
      if (isReligionSubject(s)) return false;
      return (
        areSubjectsEquivalent({ name: spec.name }, s) ||
        s.name.toLowerCase().includes(spec.name.toLowerCase()) ||
        spec.name.toLowerCase().includes(s.name.toLowerCase()) ||
        (spec.name.toLowerCase().includes('seni') &&
          ((s.code || '').toUpperCase().startsWith('SENI') ||
            s.name.toLowerCase().includes('seni'))) ||
        (spec.name.includes('PLBJ') &&
          ((s.code || '').toUpperCase().startsWith('PLBJ') ||
            s.name.toLowerCase().includes('plbj') ||
            s.name.toLowerCase().includes('budaya jakarta'))) ||
        (spec.name.includes('KKA') &&
          ((s.code || '').toUpperCase().startsWith('KKA') ||
            s.name.toLowerCase().includes('koding')))
      );
    });

    const adaptive = resolveAdaptiveCurriculumForStudent({
      student,
      subject: matched || { name: spec.name, kktp: 75 },
      className: activeClass,
      semester: activeSemester,
      inklusiItems,
      inclusionKktpMap,
      academicYear: activeYear,
    });

    const ambangKktp = adaptive.ambangKktp || matched?.kktp || 75;
    const rawTpTexts =
      adaptive.tps && adaptive.tps.length > 0
        ? adaptive.tps
        : [
            'Memahami konsep dasar materi dan mengaplikasikannya dalam kehidupan sehari-hari.',
            'Menyusun argumen logis, membaca pemahaman, serta menyelesaikan latihan soal secara mandiri.',
            'Melakukan praktik atau eksperimen terbimbing dengan ketelitian dan tanggung jawab.',
            'Menunjukkan kerja sama kelompok, kreativitas, dan kedisiplinan dalam menyelesaikan proyek belajar.',
          ];

    // Check sumatif_tp doc (by code or id)
    const candidateKeys = [matched?.code, matched?.id, spec.name].filter(Boolean) as string[];
    let sumatifDoc: SumatifTpDocPayload | null = null;
    for (const k of candidateKeys) {
      if (sumatifTpDocsBySubjectKey[k]) {
        sumatifDoc = sumatifTpDocsBySubjectKey[k];
        break;
      }
      const localDoc = readLocalSumatifTpByKey(activeYear, activeSemester, activeClass, k);
      if (localDoc) {
        sumatifDoc = localDoc;
        break;
      }
    }

    const studentSumatifRec = sumatifDoc?.itemsByStudentId?.[student.id];

    // Check legacy assessments store (sumatif[1..N])
    const assessKey = matched ? `${activeYear}_${activeSemester}_${activeClass}_${matched.id}` : '';
    const assessData = assessKey ? getStoredAssessments(assessKey)?.[student.id] : undefined;
    const assessCount = assessKey ? getAssessmentCount(assessKey) : 0;

    // Check final_grades store
    const fgDocId = matched
      ? getFinalGradeDocId(activeYear, activeSemester, activeClass, matched.id, student.id)
      : '';
    const fgItem = fgDocId ? finalGradesMap[fgDocId] : undefined;
    const effGrade = matched
      ? getEffectiveSubjectGrade(
          student.id,
          matched.id,
          activeClass,
          activeYear,
          activeSemester,
          matched,
          spec.defaultCap
        )
      : { finalScore: 0, description: spec.defaultCap, source: 'none' as const, hasGrade: false };

    const effectiveTpLabels =
      sumatifDoc?.activeTpLabels && sumatifDoc.activeTpLabels.length > 0
        ? sumatifDoc.activeTpLabels.map((l) => l.deskripsi)
        : rawTpTexts;

    const hasExplicitTags = effectiveTpLabels.some((t) => {
      const low = (t || '').toLowerCase();
      return (
        t.includes('★') ||
        low.includes('[esensial]') ||
        low.includes('(esensial)') ||
        low.includes('[pendukung]') ||
        low.includes('(pendukung)')
      );
    });

    // Determine whether real per-TP scores exist in penilaian_sumatif_tp or assessments
    let hasPerTpSource = false;
    const rawScorePerTpIndex: Array<number | null> = effectiveTpLabels.map((_, tIdx) => {
      const tpNum = tIdx + 1;
      const tpKey = `TP_${tpNum}`;
      const fromSumatif = studentSumatifRec?.tpScores?.[tpKey];
      if (fromSumatif !== undefined && fromSumatif !== '' && fromSumatif !== null) {
        const n = Number(fromSumatif);
        if (Number.isFinite(n)) {
          hasPerTpSource = true;
          return Math.max(0, Math.min(100, Math.round(n)));
        }
      }
      if (assessData && tpNum <= assessCount) {
        const pure = Number(assessData.sumatif?.[tpNum] ?? 0);
        const rem = Number(assessData.remedial?.[tpNum] ?? 0);
        if (pure > 0 || rem > 0) {
          hasPerTpSource = true;
          const eff = rem > 0 ? Math.max(pure, Math.min(rem, ambangKktp)) : pure;
          return Math.max(0, Math.min(100, Math.round(eff)));
        }
      }
      return null;
    });

    // Fallback when only Nilai Akhir (manual final_grade) is entered without per-TP breakdown:
    // Use stored nilaiAkhir for subject score & reflect TP highlights cleanly
    const manualFinalScore =
      fgItem && fgItem.nilaiAkhir !== '' && fgItem.nilaiAkhir !== null && fgItem.nilaiAkhir !== undefined
        ? Number(fgItem.nilaiAkhir)
        : effGrade.hasGrade && effGrade.finalScore > 0
        ? effGrade.finalScore
        : null;

    if (!hasPerTpSource && manualFinalScore !== null && Number.isFinite(manualFinalScore)) {
      const base = Math.max(0, Math.min(100, Math.round(manualFinalScore)));
      const catMap = fgItem?.tpKktpCategories || studentSumatifRec?.tpKktpCategories;
      const intervals = computeKktpIntervals(ambangKktp);
      const bestSet = new Set(fgItem?.tpTerbaik || []);
      const lowSet = new Set(fgItem?.tpKurang || []);
      for (let tIdx = 0; tIdx < effectiveTpLabels.length; tIdx++) {
        const tpNum = tIdx + 1;
        const catCode = catMap?.[`TP_${tpNum}`];
        if (catCode === 'PI') {
          rawScorePerTpIndex[tIdx] = Math.max(0, Math.min(intervals.ambang - 1, Math.round(intervals.ambang - 5)));
        } else if (catCode === 'C') {
          rawScorePerTpIndex[tIdx] = Math.round((intervals.brackets[1].min + intervals.brackets[1].max) / 2);
        } else if (catCode === 'B') {
          rawScorePerTpIndex[tIdx] = Math.round((intervals.brackets[2].min + intervals.brackets[2].max) / 2);
        } else if (catCode === 'SB') {
          rawScorePerTpIndex[tIdx] = Math.round((intervals.brackets[3].min + intervals.brackets[3].max) / 2);
        } else if (bestSet.has(tpNum)) {
          rawScorePerTpIndex[tIdx] = Math.min(100, base + 2);
        } else if (lowSet.has(tpNum)) {
          rawScorePerTpIndex[tIdx] = Math.max(0, base - 4);
        } else {
          rawScorePerTpIndex[tIdx] = base;
        }
      }
    }

    const tps: MerdekaTpEntry[] = effectiveTpLabels.map((rawDesc, tIdx) => {
      const tpNum = tIdx + 1;
      const isEsensial = isTpMarkedEsensial(rawDesc, tIdx, effectiveTpLabels.length, hasExplicitTags);
      const weight = isEsensial ? 2 : 1;
      const score = rawScorePerTpIndex[tIdx];
      const cls = classifyMerdekaTpScore(score, ambangKktp);

      return {
        index: tpNum,
        kode: `TP ${tpNum}`,
        deskripsi: cleanTpDescription(rawDesc) || `Tujuan Pembelajaran ${tpNum}`,
        isEsensial,
        weight,
        kktp: ambangKktp,
        score,
        kategori: cls.kategori,
        kategoriCode: cls.code,
        isTuntas: cls.isTuntas,
      };
    });

    // Hitung Nilai Akhir berbobot: (TP Esensial * 2 + TP Pendukung * 1) / totalWeight
    let weightedSum = 0;
    let totalWeight = 0;
    tps.forEach((tp) => {
      if (tp.score !== null && Number.isFinite(tp.score)) {
        weightedSum += tp.score * tp.weight;
        totalWeight += tp.weight;
      }
    });

    const computedNa =
      totalWeight > 0
        ? hasPerTpSource
          ? Math.round(weightedSum / totalWeight)
          : manualFinalScore !== null
          ? Math.round(manualFinalScore)
          : Math.round(weightedSum / totalWeight)
        : manualFinalScore !== null
        ? Math.round(manualFinalScore)
        : null;

    // Average KKTP across TPs
    const avgKktp =
      tps.length > 0
        ? Math.round((tps.reduce((acc, t) => acc + t.kktp, 0) / tps.length) * 10) / 10
        : ambangKktp;

    const subjCls = classifyMerdekaTpScore(computedNa, avgKktp);

    const counts = {
      sangatBaik: tps.filter((t) => t.kategoriCode === 'SB').length,
      baik: tps.filter((t) => t.kategoriCode === 'B').length,
      cukup: tps.filter((t) => t.kategoriCode === 'C').length,
      perluIntervensi: tps.filter((t) => t.kategoriCode === 'PI').length,
    };

    const scoredTps = tps.filter((t) => t.score !== null);
    const tpTercapaiCount = scoredTps.filter((t) => t.isTuntas).length;
    const semuaTpTercapai = scoredTps.length > 0 && tpTercapaiCount === tps.length;

    const shortName = shortenSubjectName(spec.name);
    tps.forEach((tp) => {
      if (tp.score === null) return;
      const highlight: MerdekaTpHighlight = {
        subjectName: spec.name,
        subjectShortName: shortName,
        tpKode: tp.kode,
        tpIndex: tp.index,
        deskripsi: tp.deskripsi,
        score: tp.score,
        kktp: tp.kktp,
        kategori: tp.kategori,
        kategoriCode: tp.kategoriCode,
      };
      allScoredHighlights.push(highlight);
      if (tp.kategoriCode === 'PI') {
        needInterventionTps.push(highlight);
      }
    });

    subjects.push({
      id: matched?.id || `sub_${idx}`,
      code: matched?.code || `M${idx + 1}`,
      name: spec.name,
      shortName,
      radarLabel: getRadarSubjectLabel(spec.name),
      group: spec.group,
      kktp: Math.round(avgKktp),
      nilaiAkhir: computedNa,
      kategori: subjCls.kategori,
      kategoriCode: subjCls.code,
      isTuntas: subjCls.isTuntas,
      tps,
      counts,
      semuaTpTercapai,
      tpTercapaiCount,
      isAdaptiveInklusi: adaptive.isInklusi,
      hasAdaptiveCpTp: adaptive.isInklusi && adaptive.matchedItems.length > 0,
      hasManualOrDerivedTpScores: hasPerTpSource,
      deskripsiSingkat: effGrade.description || spec.defaultCap,
    });
  });

  // Group subjects strictly by Wajib -> Pilihan -> Muatan Lokal
  const groupOrder: MerdekaSubjectGroup[] = [
    'Mata Pelajaran Wajib',
    'Mata Pelajaran Pilihan',
    'Muatan Lokal',
  ];
  const subjectsByGroup = groupOrder
    .map((group) => ({
      group,
      items: subjects.filter((s) => s.group === group),
    }))
    .filter((g) => g.items.length > 0);

  const subjectsWithGrades = subjects.filter((s) => s.nilaiAkhir !== null);
  const mapelTuntasCount = subjectsWithGrades.filter((s) => s.isTuntas).length;
  const tpEsensialAll = subjects.flatMap((s) => s.tps.filter((t) => t.isEsensial));
  const tpEsensialTercapaiCount = tpEsensialAll.filter((t) => t.isTuntas).length;

  const topBestTps = [...allScoredHighlights]
    .sort((a, b) => b.score - a.score || a.tpIndex - b.tpIndex)
    .slice(0, 5);

  const sortedInterventionTps = [...needInterventionTps].sort((a, b) => a.score - b.score);

  // Adaptive meta
  const adaptiveMeta = resolveAdaptiveCurriculumForStudent({
    student,
    subject: effectiveSubjects[0],
    className: activeClass,
    semester: activeSemester,
    inklusiItems,
    inclusionKktpMap,
    academicYear: activeYear,
  });

  // Kokurikuler dimensions
  const activeDimIds =
    kokurikulerConfig.selectedDimensionIds && kokurikulerConfig.selectedDimensionIds.length > 0
      ? kokurikulerConfig.selectedDimensionIds
      : ['dim_1', 'dim_5', 'dim_3'];

  const kokurikulerRows: MerdekaKokurikulerRow[] = activeDimIds
    .map((dimId) => KOKURIKULER_EIGHT_DIMENSIONS.find((d) => d.id === dimId))
    .filter((d): d is NonNullable<typeof d> => Boolean(d))
    .map((dim) => {
      const code = kokurikulerConfig.ratings[`${student.id}_${dim.id}`] || 'BSH';
      return {
        dimensionId: dim.id,
        dimensionName: dim.shortName,
        shortName: dim.tag,
        code,
        fullLabel: getPredikatLabel(code),
        level: mapKokurikulerCodeToLevel(code),
        kegiatan: kokurikulerConfig.namaProyek || kokurikulerConfig.temaProyek,
        deskripsi:
          kokurikulerConfig.studentNotes?.[student.id] ||
          dim.elemen ||
          kokurikulerConfig.deskripsiProyek,
      };
    });

  // Ekstrakurikuler
  const ekskulList: Array<{ nama: string; predikat: string; keterangan: string }> = [];
  try {
    const ekskulListRaw = localStorage.getItem('sekolahku_ekskul_list');
    const masterEkskul: Array<{ id: string; nama: string; anggotaIds?: string[] }> = ekskulListRaw
      ? JSON.parse(ekskulListRaw)
      : [];
    const store = getStoredPenilaianEkskul(activeYear, activeSemester);
    masterEkskul.forEach((ek) => {
      const ratings = store[ek.id] || [];
      const studentRating = ratings.find((r) => r.studentId === student.id);
      const isEnrolled = ek.anggotaIds && ek.anggotaIds.includes(student.id);
      if (studentRating && studentRating.predikat) {
        ekskulList.push({
          nama: ek.nama,
          predikat: studentRating.predikat,
          keterangan:
            studentRating.keterangan ||
            `Menunjukkan keaktifan dan penguasaan keterampilan yang baik pada kegiatan ${ek.nama}.`,
        });
      } else if (isEnrolled) {
        ekskulList.push({
          nama: ek.nama,
          predikat: 'Baik',
          keterangan: `Aktif mengikuti kegiatan ${ek.nama} dengan tertib dan berdisiplin.`,
        });
      }
    });
  } catch {
    // ignore
  }

  // Monthly attendance breakdown
  const yearParts = String(activeYear || '2026/2027').split('/');
  const startYear = Number(yearParts[0]) || 2026;
  const endYear = Number(yearParts[1]) || startYear + 1;
  const holidaySet = new Set(
    kaldikDays.filter((k) => k.isHoliday).map((k) => k.date)
  );

  const targetMonths: Array<{ monthIndex: number; year: number }> = isSem1
    ? [7, 8, 9, 10, 11, 12].map((m) => ({ monthIndex: m, year: startYear }))
    : [1, 2, 3, 4, 5, 6].map((m) => ({ monthIndex: m, year: endYear }));

  const monthlyMap = new Map<string, { S: number; I: number; A: number }>();
  targetMonths.forEach(({ monthIndex, year }) => {
    monthlyMap.set(`${year}-${monthIndex}`, { S: 0, I: 0, A: 0 });
  });

  Object.values(attendanceRecords).forEach((rec) => {
    if (rec.studentId !== student.id) return;
    if (!isDateInSemester(rec.date, activeYear, activeSemester)) return;
    const parts = rec.date.split('-');
    if (parts.length < 2) return;
    const y = Number(parts[0]);
    const m = Number(parts[1]);
    const bucket = monthlyMap.get(`${y}-${m}`);
    if (!bucket) return;
    if (rec.status === 'S') bucket.S += 1;
    else if (rec.status === 'I') bucket.I += 1;
    else if (rec.status === 'A') bucket.A += 1;
  });

  const manualMap = getStoredManualAttendanceForTerm(activeClass, activeYear, activeSemester);
  const manualItem = manualMap[student.id];

  // Reconcile manual totals if present
  if (manualItem) {
    const manS = Math.max(0, Number(manualItem.sakit) || 0);
    const manI = Math.max(0, Number(manualItem.izin) || 0);
    const manA = Math.max(0, Number(manualItem.alpa) || 0);

    let sumS = 0;
    let sumI = 0;
    let sumA = 0;
    monthlyMap.forEach((b) => {
      sumS += b.S;
      sumI += b.I;
      sumA += b.A;
    });

    if (manS !== sumS || manI !== sumI || manA !== sumA) {
      // Distribute proportionally / assign to middle-to-late months cleanly when manual totals override daily records
      monthlyMap.forEach((b) => {
        b.S = 0;
        b.I = 0;
        b.A = 0;
      });
      const assignCount = (total: number, field: 'S' | 'I' | 'A', offset: number) => {
        for (let k = 0; k < total; k++) {
          const m = targetMonths[(k + offset) % targetMonths.length];
          const b = monthlyMap.get(`${m.year}-${m.monthIndex}`);
          if (b) b[field] += 1;
        }
      };
      assignCount(manS, 'S', 1);
      assignCount(manI, 'I', 3);
      assignCount(manA, 'A', 4);
    }
  }

  const monthlyAttendance: MerdekaMonthlyAttendance[] = targetMonths.map(
    ({ monthIndex, year }, idx) => {
      const effDays = countEffectiveSchoolDaysInMonth(
        year,
        monthIndex,
        holidaySet,
        idx === targetMonths.length - 1
      );
      const bucket = monthlyMap.get(`${year}-${monthIndex}`) || { S: 0, I: 0, A: 0 };
      const absent = bucket.S + bucket.I + bucket.A;
      const hadir = Math.max(0, effDays - absent);
      return {
        monthIndex,
        year,
        label: MONTH_LABELS_SHORT[monthIndex] || String(monthIndex),
        hariEfektif: effDays,
        hadir,
        sakit: bucket.S,
        izin: bucket.I,
        alpa: bucket.A,
      };
    }
  );

  const totalHariEfektif = monthlyAttendance.reduce((a, b) => a + b.hariEfektif, 0);
  const totalS = monthlyAttendance.reduce((a, b) => a + b.sakit, 0);
  const totalI = monthlyAttendance.reduce((a, b) => a + b.izin, 0);
  const totalA = monthlyAttendance.reduce((a, b) => a + b.alpa, 0);
  const totalTidakHadir = totalS + totalI + totalA;
  const totalHadir = Math.max(0, totalHariEfektif - totalTidakHadir);
  const persentaseHadir =
    totalHariEfektif > 0 ? Math.round((totalHadir / totalHariEfektif) * 1000) / 10 : 100;
  const persentaseFormatted = `${persentaseHadir.toFixed(1).replace('.', ',')}%`;

  // Notes & Prestasi
  const notesMap = getStoredReportNotesForTerm(activeYear, activeSemester);
  const notes = notesMap[student.id] as (typeof notesMap[string] & { prestasi?: MerdekaAchievementItem[] }) | undefined;
  const hasAnyScore = subjectsWithGrades.length > 0;
  const catatanWali = notes?.catatanWali
    ? notes.catatanWali
    : hasAnyScore
    ? getCatatanWaliOtomatisByRank(idxInClass >= 0 ? idxInClass + 1 : 1)
    : 'Ananda menunjukkan perkembangan sikap belajar yang baik dan perlu terus menjaga semangat belajar serta kemandirian di semester berikutnya.';

  const defaultDecision =
    gradeNum >= 6
      ? 'Lulus dari Satuan Pendidikan'
      : `Naik ke Kelas ${gradeNum + 1}`;
  const rawDecision = notes?.keputusanKenaikan || defaultDecision;
  const keputusan = rawDecision.includes('VII') ? 'Lulus ke Jenjang SMP' : rawDecision;

  const prestasiList = Array.isArray(notes?.prestasi) && notes.prestasi.length > 0
    ? notes.prestasi
    : getStoredStudentAchievements(student.id, activeYear, activeSemester);

  const wali = resolveWaliKelas(teachers, student.kelas || activeClass);
  const kepsek = resolveKepalaSekolah(teachers, profile);

  // Tentukan KKTP dominan murid sebagai contoh tampilan kartu Arti Kategori Capaian
  const kktpFreq = new Map<number, number>();
  subjects.forEach((s) => {
    kktpFreq.set(s.kktp, (kktpFreq.get(s.kktp) || 0) + 1);
  });
  let effectiveSampleKktp = adaptiveMeta.ambangKktp || 75;
  let bestKktpCount = -1;
  kktpFreq.forEach((cnt, val) => {
    if (cnt > bestKktpCount) {
      bestKktpCount = cnt;
      effectiveSampleKktp = val;
    }
  });

  return {
    student,
    academicYear: activeYear,
    semester: activeSemester,
    semesterLabelFull,
    rombelShort: formatRombelShort(student.kelas || activeClass),
    fase: formatFaseShort(student.kelas || activeClass),
    isInklusi: adaptiveMeta.isInklusi,
    jenisInklusi: adaptiveMeta.jenisInklusi,
    effectiveSampleKktp,
    waliKelasNama: wali?.nama || '-',
    waliKelasNip: wali?.nip || '-',
    waliKelasStatus: wali?.statusPegawai || 'PNS',
    kepalaSekolahNama: kepsek.nama || 'Darti Isyanti, M.Pd',
    kepalaSekolahNip: kepsek.nip || '197710102017082001',
    kepalaSekolahStatus: kepsek.status || 'PNS',
    subjects,
    subjectsByGroup,
    mapelTuntasCount,
    totalMapelWithGrades: subjectsWithGrades.length,
    totalMapelCount: subjects.length,
    tpEsensialTercapaiCount,
    tpEsensialTotalCount: tpEsensialAll.length,
    topBestTps,
    needInterventionTps: sortedInterventionTps,
    kokurikulerProject: {
      tema: kokurikulerConfig.temaProyek || 'Gerakan 7 Kebiasaan Anak Indonesia Hebat',
      nama: kokurikulerConfig.namaProyek || 'Projek Penguatan Profil Lulusan',
      deskripsi: kokurikulerConfig.deskripsiProyek || '',
    },
    kokurikulerRows,
    ekskulList,
    prestasiList,
    monthlyAttendance,
    attendanceTotals: {
      sakit: totalS,
      izin: totalI,
      alpa: totalA,
      jumlahTidakHadir: totalTidakHadir,
      hariEfektif: totalHariEfektif,
      hadir: totalHadir,
      persentaseHadir,
      persentaseFormatted,
    },
    catatanWali,
    keputusan,
    hasAnyScore,
  };
}
