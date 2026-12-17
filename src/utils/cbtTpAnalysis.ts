import * as XLSX from 'xlsx';
import {
  CBTExam,
  CBTExamResult,
  CBTQuestion,
  SchoolProfile,
  Student,
  Subject,
  isNonTkaCbtExam,
  isSiswaInklusi,
} from '../types';
import { evaluateQuestionScore } from './answerChecker';
import {
  InklusiCpTpItem,
  resolveAdaptiveCurriculumForStudent,
} from './inklusiCurriculumFirestore';
import {
  InclusionKktpMap,
  getEffectiveInclusionKktpForSubject,
} from './kktpInklusiStorage';
import { doesRecordMatchTerm } from './semesterUtils';
import { isTkaResultEntry } from './storage';
import { areSubjectsEquivalent } from './subjectNormalization';
import { KktpCategoryCode, classifyKktpScore } from './kktpInterval';

export interface TpCatalogOption {
  key: string; // unique option value e.g. "reg::TP_1" or "ink::TP-BI-INK-1"
  kode_tp: string; // e.g. "TP_1" or "TP-BI-INK-1"
  legacyTpId: string; // e.g. "TP 1" or "TP-BI-INK-1"
  deskripsi_tp: string;
  cpId?: string;
  cpKode?: string;
  cpDeskripsi?: string;
  source: 'reguler' | 'inklusi';
  jenis_inklusi?: string;
  ambang_kktp?: number;
  nisn_siswa?: string;
}

export interface TpAnalysisSummaryRow {
  kode_tp: string;
  deskripsi_tp: string;
  tp_source: 'reguler' | 'inklusi' | 'campuran';
  jenis_inklusi?: string;
  questionNumbers: number[];
  questionNumberLabels: string[];
  questionCount: number;
  avgPercent: number;
  tuntasCount: number;
  belumTuntasCount: number;
  evaluatedStudentCount: number;
  statusDayaSerap: 'Tuntas/Baik' | 'Cukup' | 'Perlu Remedial';
  categoryCode: KktpCategoryCode | 'BELUM';
  countsByCategory: Record<KktpCategoryCode, number>;
  kurangStudents: Array<{
    studentId: string;
    nama: string;
    kelas: string;
    score: number;
    ambangKktp: number;
  }>;
}

export interface StudentTpMatrixRow {
  student: Student;
  isInklusi: boolean;
  jenisInklusi: string;
  ambangKktp: number;
  scoresByTpKode: Record<string, number | null>;
  avgScore: number | null;
  tuntasCount: number;
  evaluatedTpCount: number;
  matchedExamTitles: string[];
}

export interface CbtTpAnalysisResult {
  includedExams: CBTExam[];
  includedResults: CBTExamResult[];
  tpColumns: Array<{
    kode_tp: string;
    deskripsi_tp: string;
    tp_source: 'reguler' | 'inklusi' | 'campuran';
    jenis_inklusi?: string;
  }>;
  summaryRows: TpAnalysisSummaryRow[];
  matrixRows: StudentTpMatrixRow[];
  unmappedQuestionCount: number;
  totalEvaluatedQuestions: number;
}

export function normalizeTpCode(raw?: string | null): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  const m = s.match(/^tp\s*[-_ ]*\s*(\d+)$/i);
  if (m) return `TP_${m[1]}`;
  return s.replace(/\s+/g, '_').toUpperCase();
}

export function stripLeadingTpTag(raw?: string | null): string {
  return String(raw || '')
    .trim()
    .replace(/^\[[^\]]+\]\s*/i, '')
    .trim();
}

export function extractTpIndexNumber(rawCodeOrText?: string | null): number | null {
  const s = String(rawCodeOrText || '').trim();
  if (!s) return null;
  const m = s.match(/^tp[\s_-]*(\d+)\b/i);
  if (m) {
    const n = Number(m[1]);
    return Number.isFinite(n) && n > 0 ? n : null;
  }
  return null;
}

function getGradeNumberStr(className: string): string {
  const m = String(className || '').match(/[1-6]/);
  return m ? m[0] : '';
}

function getFaseLabelLower(gradeStr: string): string {
  const n = Number(gradeStr);
  if (!Number.isFinite(n) || n <= 0) return '';
  if (n <= 2) return 'fase a';
  if (n <= 4) return 'fase b';
  return 'fase c';
}

/**
 * Membangun daftar pilihan Tujuan Pembelajaran (TP) dari Master CP & TP Reguler + Master Inklusi/PDBK
 * sesuai Jenjang Kelas & Mata Pelajaran yang dipilih.
 */
export function buildMasterTpCatalog(params: {
  className: string;
  mapel: string;
  subjects: Subject[];
  inklusiItems: InklusiCpTpItem[];
  semester?: string;
  academicYear?: string;
}): TpCatalogOption[] {
  const { className, mapel, subjects, inklusiItems, semester, academicYear } = params;
  const options: TpCatalogOption[] = [];
  const mapelLower = String(mapel || '').trim().toLowerCase();

  const matchingSubjects = (subjects || []).filter((s) => {
    if (!mapelLower) return true;
    const sName = String(s.name || '').trim().toLowerCase();
    return (
      areSubjectsEquivalent(s, { name: mapel }) ||
      sName === mapelLower ||
      sName.includes(mapelLower) ||
      mapelLower.includes(sName)
    );
  });

  const targetSubjects = matchingSubjects.length > 0 ? matchingSubjects : subjects || [];
  targetSubjects.forEach((sub) => {
    const tps =
      Array.isArray(sub.tujuanPembelajaran) && sub.tujuanPembelajaran.length > 0
        ? sub.tujuanPembelajaran.filter((t) => String(t || '').trim() !== '')
        : [`Tujuan Pembelajaran 1 untuk ${sub.name || mapel}`];

    tps.forEach((rawTp, idx) => {
      const cleanDesc = stripLeadingTpTag(rawTp);
      const kode = `TP_${idx + 1}`;
      options.push({
        key: `reg::${sub.id}::${kode}`,
        kode_tp: kode,
        legacyTpId: `TP ${idx + 1}`,
        deskripsi_tp: cleanDesc || rawTp,
        cpId: sub.id,
        cpKode: sub.code || `CP-${idx + 1}`,
        cpDeskripsi: sub.description || `Capaian Pembelajaran ${sub.name}`,
        source: 'reguler',
      });
    });
  });

  // Tambahkan TP Adaptif Inklusi yang sesuai jenjang kelas / fase dan mapel
  const gradeStr = getGradeNumberStr(className);
  const faseLower = getFaseLabelLower(gradeStr);
  const semNum = semester ? (semester.toLowerCase().includes('2') ? '2' : '1') : '';
  const seenInklusiKey = new Set<string>();

  (inklusiItems || []).forEach((item, idx) => {
    const itemMapelLower = String(item.mata_pelajaran || '').trim().toLowerCase();
    const mapelOk =
      !mapelLower ||
      areSubjectsEquivalent({ name: item.mata_pelajaran }, { name: mapel }) ||
      itemMapelLower.includes(mapelLower) ||
      mapelLower.includes(itemMapelLower);
    if (!mapelOk) return;

    const kelasVal = String(item.kelas_fase || '').toLowerCase();
    const kelasOk =
      !kelasVal ||
      kelasVal.includes('semua') ||
      (gradeStr && kelasVal.includes(gradeStr)) ||
      (faseLower && kelasVal.includes(faseLower));
    if (!kelasOk) return;

    if (semNum) {
      const semVal = String(item.semester || '').toLowerCase();
      if (semVal && !semVal.includes('semua') && !semVal.includes(semNum)) return;
    }

    if (academicYear) {
      const yr = String(item.tahun_ajaran || '').trim();
      if (yr && yr !== 'Semua' && yr !== academicYear.trim()) return;
    }

    const cleanKode =
      normalizeTpCode(item.kode_tp) || `TP_INK_${idx + 1}`;
    const dedupSig = `${cleanKode}::${item.jenis_inklusi}::${item.deskripsi_tp}`.toLowerCase();
    if (seenInklusiKey.has(dedupSig)) return;
    seenInklusiKey.add(dedupSig);

    options.push({
      key: `ink::${item.id || idx}::${cleanKode}`,
      kode_tp: cleanKode,
      legacyTpId: item.kode_tp || cleanKode,
      deskripsi_tp: stripLeadingTpTag(item.deskripsi_tp),
      cpId: item.id,
      cpKode: item.kode_cp || 'CP-INK',
      cpDeskripsi: item.deskripsi_cp || item.deskripsi_tp,
      source: 'inklusi',
      jenis_inklusi: item.jenis_inklusi,
      ambang_kktp: item.ambang_kktp,
      nisn_siswa: item.nisn_siswa,
    });
  });

  return options;
}

export function resolveQuestionTpMeta(
  q: CBTQuestion,
  catalog: TpCatalogOption[]
): {
  kode_tp: string;
  deskripsi_tp: string;
  tp_source: 'reguler' | 'inklusi';
  jenis_inklusi?: string;
  isMapped: boolean;
} {
  const explicitKode = normalizeTpCode(q.kode_tp);
  const legacyKode = normalizeTpCode(q.tpId);
  const candidateKode = explicitKode || legacyKode;

  let matchedOpt: TpCatalogOption | undefined;
  if (candidateKode) {
    matchedOpt =
      catalog.find(
        (opt) =>
          (q.tp_source ? opt.source === q.tp_source : true) &&
          (opt.kode_tp === candidateKode ||
            normalizeTpCode(opt.legacyTpId) === candidateKode)
      ) ||
      catalog.find(
        (opt) =>
          opt.kode_tp === candidateKode ||
          normalizeTpCode(opt.legacyTpId) === candidateKode
      );
  }

  if (!matchedOpt && q.deskripsi_tp) {
    const targetDesc = stripLeadingTpTag(q.deskripsi_tp).toLowerCase();
    matchedOpt = catalog.find(
      (opt) => opt.deskripsi_tp.toLowerCase() === targetDesc
    );
  }

  const finalKode =
    explicitKode || matchedOpt?.kode_tp || legacyKode || 'TP_UMUM';
  const finalDesc =
    (q.deskripsi_tp && q.deskripsi_tp.trim()) ||
    matchedOpt?.deskripsi_tp ||
    (finalKode === 'TP_UMUM'
      ? 'Tujuan Pembelajaran Umum (Belum Dipetakan)'
      : `Tujuan Pembelajaran (${finalKode.replace(/_/g, ' ')})`);

  const finalSource: 'reguler' | 'inklusi' =
    q.tp_source ||
    matchedOpt?.source ||
    (finalKode.includes('INK') || finalKode.includes('PPI')
      ? 'inklusi'
      : 'reguler');

  return {
    kode_tp: finalKode,
    deskripsi_tp: finalDesc,
    tp_source: finalSource,
    jenis_inklusi: q.jenis_inklusi || matchedOpt?.jenis_inklusi,
    isMapped: Boolean(explicitKode || legacyKode || q.deskripsi_tp),
  };
}

function getResultStudentMatch(
  res: CBTExamResult,
  students: Student[]
): Student | undefined {
  const nisn = String(res.nisn || '').trim();
  if (nisn) {
    const byNisn = students.find((s) => String(s.nisn || '').trim() === nisn);
    if (byNisn) return byNisn;
  }
  const stId = String(res.studentId || '').trim();
  if (stId) {
    const byId = students.find((s) => s.id === stId);
    if (byId) return byId;
  }
  const stName = String(res.studentName || '').trim().toLowerCase();
  if (stName) {
    return students.find((s) => s.nama.trim().toLowerCase() === stName);
  }
  return undefined;
}

export function doesExamMatchMapelAndClass(
  exam: CBTExam,
  selectedMapel: string,
  selectedClass: string,
  selectedPaket: string
): boolean {
  if (!isNonTkaCbtExam(exam)) return false;

  const mapelLower = String(selectedMapel || '').trim().toLowerCase();
  if (mapelLower && mapelLower !== 'all') {
    const exMapelLower = String(exam.mapel || '').trim().toLowerCase();
    const mapelOk =
      areSubjectsEquivalent({ name: exam.mapel }, { name: selectedMapel }) ||
      exMapelLower === mapelLower ||
      exMapelLower.includes(mapelLower) ||
      mapelLower.includes(exMapelLower);
    if (!mapelOk) return false;
  }

  if (selectedClass && selectedClass !== 'all') {
    const exCls = String(exam.kelas || '').trim().toLowerCase();
    const selCls = selectedClass.trim().toLowerCase();
    const gradeNum = getGradeNumberStr(selectedClass);
    const clsOk =
      !exCls ||
      exCls.includes('semua') ||
      exCls === selCls ||
      (gradeNum !== '' &&
        exCls.includes(`kelas ${gradeNum}`) &&
        !exCls.match(/kelas\s*\d+[a-z]/i));
    if (!clsOk) return false;
  }

  if (selectedPaket && selectedPaket !== 'all') {
    const pLower = selectedPaket.trim().toLowerCase();
    const exPaket = String(exam.paketName || exam.subPaket || exam.judul || '')
      .trim()
      .toLowerCase();
    const paketOk =
      exPaket === pLower ||
      exPaket.includes(pLower) ||
      pLower.includes(exPaket) ||
      (pLower.includes('asts') && exPaket.includes('asts')) ||
      (pLower.includes('asas') && exPaket.includes('asas'));
    if (!paketOk) return false;
  }

  return true;
}

function compareTpCodes(a: string, b: string): number {
  if (a === 'TP_UMUM' && b !== 'TP_UMUM') return 1;
  if (b === 'TP_UMUM' && a !== 'TP_UMUM') return -1;
  const idxA = extractTpIndexNumber(a);
  const idxB = extractTpIndexNumber(b);
  if (idxA !== null && idxB !== null && idxA !== idxB) return idxA - idxB;
  if (idxA !== null && idxB === null) return -1;
  if (idxA === null && idxB !== null) return 1;
  return a.localeCompare(b, 'id');
}

/**
 * Menghitung Analisis Butir Soal & Ketercapaian per TP (khusus CBT Non-TKA).
 * Mendukung mode paket tunggal maupun gabungan seluruh CBT non-TKA pada semester aktif.
 */
export function computeCbtTpAnalysis(params: {
  exams: CBTExam[];
  results: CBTExamResult[];
  students: Student[];
  selectedClass: string;
  selectedMapel: string;
  selectedPaket: string; // 'all' untuk gabungan semester atau nama paket spesifik
  activeYear: string;
  activeSemester: string;
  regularKkm: number;
  subjects: Subject[];
  inklusiItems: InklusiCpTpItem[];
  inclusionKktpMap?: InclusionKktpMap;
}): CbtTpAnalysisResult {
  const {
    exams,
    results,
    students,
    selectedClass,
    selectedMapel,
    selectedPaket,
    activeYear,
    activeSemester,
    regularKkm,
    subjects,
    inklusiItems,
    inclusionKktpMap,
  } = params;

  const safeRegularKkm = Math.min(100, Math.max(0, Number(regularKkm) || 75));
  const catalog = buildMasterTpCatalog({
    className: selectedClass === 'all' ? 'Kelas 6A' : selectedClass,
    mapel: selectedMapel,
    subjects,
    inklusiItems,
    semester: activeSemester,
    academicYear: activeYear,
  });

  // 1. Saring hasil CBT non-TKA sesuai filter Semester, Kelas, Mapel, dan Paket
  const nonTkaResults = (results || []).filter((r) => {
    if (isTkaResultEntry(r) || !isNonTkaCbtExam(r)) return false;
    if (!doesRecordMatchTerm(r, activeYear, activeSemester)) return false;

    const linkedExam = exams.find((ex) => ex.id === r.examId);
    if (linkedExam && !isNonTkaCbtExam(linkedExam)) return false;

    const matchedStudent = getResultStudentMatch(r, students);
    const rCls = (matchedStudent?.kelas || r.kelas || linkedExam?.kelas || '').trim();
    if (selectedClass !== 'all' && rCls && rCls !== selectedClass) return false;

    const rMapel = String(r.mapel || linkedExam?.mapel || '').trim();
    if (selectedMapel && selectedMapel !== 'all' && rMapel) {
      const mLower = selectedMapel.trim().toLowerCase();
      const rmLower = rMapel.toLowerCase();
      const mapelOk =
        areSubjectsEquivalent({ name: rMapel }, { name: selectedMapel }) ||
        rmLower === mLower ||
        rmLower.includes(mLower) ||
        mLower.includes(rmLower);
      if (!mapelOk) return false;
    }

    if (selectedPaket && selectedPaket !== 'all') {
      const pLower = selectedPaket.trim().toLowerCase();
      const rPaket = String(
        r.paketName || linkedExam?.paketName || linkedExam?.subPaket || r.judul || ''
      )
        .trim()
        .toLowerCase();
      const paketOk =
        rPaket === pLower ||
        rPaket.includes(pLower) ||
        pLower.includes(rPaket) ||
        (pLower.includes('asts') && rPaket.includes('asts')) ||
        (pLower.includes('asas') && rPaket.includes('asas'));
      if (!paketOk) return false;
    }

    return true;
  });

  // 2. Kumpulkan daftar paket CBT Non-TKA yang relevan
  const examMap = new Map<string, CBTExam>();
  (exams || []).forEach((ex) => {
    if (!isNonTkaCbtExam(ex)) return;
    if (!doesRecordMatchTerm(ex, activeYear, activeSemester)) return;
    if (!Array.isArray(ex.soalList) || ex.soalList.length === 0) return;
    if (doesExamMatchMapelAndClass(ex, selectedMapel, selectedClass, selectedPaket)) {
      examMap.set(ex.id, ex);
    }
  });
  // Pastikan examId yang dirujuk oleh hasil siswa juga ikut dimasukkan (asalkan non-TKA)
  nonTkaResults.forEach((r) => {
    const linked = (exams || []).find((ex) => ex.id === r.examId);
    if (linked && isNonTkaCbtExam(linked) && Array.isArray(linked.soalList) && linked.soalList.length > 0) {
      examMap.set(linked.id, linked);
    }
  });

  const includedExams = Array.from(examMap.values());
  if (includedExams.length === 0) {
    return {
      includedExams: [],
      includedResults: nonTkaResults,
      tpColumns: [],
      summaryRows: [],
      matrixRows: [],
      unmappedQuestionCount: 0,
      totalEvaluatedQuestions: 0,
    };
  }

  // 3. Petakan tiap butir soal ke TP
  interface TaggedQuestionEntry {
    exam: CBTExam;
    question: CBTQuestion;
    questionNumber: number;
    kode_tp: string;
    deskripsi_tp: string;
    tp_source: 'reguler' | 'inklusi';
    jenis_inklusi?: string;
    isMapped: boolean;
    maxBobot: number;
  }

  const tpMetaMap = new Map<
    string,
    {
      kode_tp: string;
      deskripsi_tp: string;
      sources: Set<'reguler' | 'inklusi'>;
      jenisInklusiSet: Set<string>;
      questionEntries: TaggedQuestionEntry[];
    }
  >();

  let unmappedQuestionCount = 0;
  let totalEvaluatedQuestions = 0;

  includedExams.forEach((ex) => {
    (ex.soalList || []).forEach((q, idx) => {
      totalEvaluatedQuestions += 1;
      const resolved = resolveQuestionTpMeta(q, catalog);
      if (!resolved.isMapped) unmappedQuestionCount += 1;
      const maxBobot = Number(q.bobot) > 0 ? Number(q.bobot) : 10;

      const entry: TaggedQuestionEntry = {
        exam: ex,
        question: q,
        questionNumber: idx + 1,
        kode_tp: resolved.kode_tp,
        deskripsi_tp: resolved.deskripsi_tp,
        tp_source: resolved.tp_source,
        jenis_inklusi: resolved.jenis_inklusi,
        isMapped: resolved.isMapped,
        maxBobot,
      };

      const existing = tpMetaMap.get(resolved.kode_tp);
      if (existing) {
        existing.sources.add(resolved.tp_source);
        if (resolved.jenis_inklusi) existing.jenisInklusiSet.add(resolved.jenis_inklusi);
        existing.questionEntries.push(entry);
        if (
          existing.deskripsi_tp.startsWith('Tujuan Pembelajaran (') &&
          !resolved.deskripsi_tp.startsWith('Tujuan Pembelajaran (')
        ) {
          existing.deskripsi_tp = resolved.deskripsi_tp;
        }
      } else {
        tpMetaMap.set(resolved.kode_tp, {
          kode_tp: resolved.kode_tp,
          deskripsi_tp: resolved.deskripsi_tp,
          sources: new Set([resolved.tp_source]),
          jenisInklusiSet: new Set(resolved.jenis_inklusi ? [resolved.jenis_inklusi] : []),
          questionEntries: [entry],
        });
      }
    });
  });

  const sortedTpKodes = Array.from(tpMetaMap.keys()).sort(compareTpCodes);
  const tpColumns = sortedTpKodes.map((kode) => {
    const info = tpMetaMap.get(kode)!;
    const tp_source: 'reguler' | 'inklusi' | 'campuran' =
      info.sources.size > 1
        ? 'campuran'
        : info.sources.has('inklusi')
        ? 'inklusi'
        : 'reguler';
    return {
      kode_tp: kode,
      deskripsi_tp: info.deskripsi_tp,
      tp_source,
      jenis_inklusi: Array.from(info.jenisInklusiSet).join(', ') || undefined,
    };
  });

  // 4. Kelompokkan hasil pengerjaan per siswa unik
  const resultsByStudentKey = new Map<
    string,
    { student: Student; submissions: CBTExamResult[] }
  >();

  nonTkaResults.forEach((res, idx) => {
    const matchedStudent = getResultStudentMatch(res, students);
    const fallbackStudent: Student = matchedStudent || {
      id: res.studentId || `cbt_std_${idx}`,
      barcodeId: '',
      nama: res.studentName || 'Siswa',
      jenisKelamin: 'L',
      tempatLahir: '',
      tanggalLahir: '',
      nik: '',
      nisn: res.nisn || '',
      kebutuhanKhusus: 'Tidak Ada',
      namaAyah: '',
      namaIbu: '',
      alamat: '',
      agama: 'Islam',
      kelas: res.kelas || (selectedClass === 'all' ? '-' : selectedClass),
      tahunPelajaran: activeYear,
      username: '',
      password: '',
      fotoUrl: '',
    };
    const key = matchedStudent
      ? matchedStudent.id
      : `${(res.nisn || res.studentId || res.studentName || idx).toString().toLowerCase()}`;

    const bucket = resultsByStudentKey.get(key);
    if (bucket) {
      bucket.submissions.push(res);
    } else {
      resultsByStudentKey.set(key, { student: fallbackStudent, submissions: [res] });
    }
  });

  // Referensi subject reguler untuk menghitung ambang KKTP Inklusi bila perlu
  const matchedSubjectObj = (subjects || []).find((s) =>
    areSubjectsEquivalent(s, { name: selectedMapel }) ||
    (s.name || '').toLowerCase() === selectedMapel.toLowerCase()
  );

  // 5. Bangun Matriks Siswa x TP
  const matrixRows: StudentTpMatrixRow[] = [];
  resultsByStudentKey.forEach(({ student, submissions }) => {
    const isInklusi =
      student.learningStatus === 'inklusi' || isSiswaInklusi(student.kebutuhanKhusus);
    let ambangKktp = safeRegularKkm;
    if (isInklusi) {
      const adaptive = resolveAdaptiveCurriculumForStudent({
        student,
        subject: matchedSubjectObj || { name: selectedMapel, kktp: safeRegularKkm },
        className: student.kelas || (selectedClass === 'all' ? '' : selectedClass),
        semester: activeSemester,
        inklusiItems,
        inclusionKktpMap,
        academicYear: activeYear,
      });
      const explicitAmbang = getEffectiveInclusionKktpForSubject(
        student.kelas || selectedClass,
        matchedSubjectObj || { name: selectedMapel, kktp: safeRegularKkm },
        safeRegularKkm,
        inclusionKktpMap
      ).ambang;
      ambangKktp = adaptive.ambangKktp || explicitAmbang;
    }

    // Jika siswa mengerjakan examId yang sama >1x, ambil yang paling baru (recordedAt terbesar)
    const latestSubmissionByExamId = new Map<string, CBTExamResult>();
    submissions.forEach((sub) => {
      const prev = latestSubmissionByExamId.get(sub.examId);
      if (!prev || Number(sub.recordedAt || 0) >= Number(prev.recordedAt || 0)) {
        latestSubmissionByExamId.set(sub.examId, sub);
      }
    });

    const scoresByTpKode: Record<string, number | null> = {};
    const validScores: number[] = [];
    let tuntasCount = 0;

    sortedTpKodes.forEach((kode) => {
      const info = tpMetaMap.get(kode)!;
      let earnedSum = 0;
      let maxSum = 0;
      let hasExamSubmissionForTp = false;

      info.questionEntries.forEach((entry) => {
        const sub = latestSubmissionByExamId.get(entry.exam.id);
        if (!sub) return;
        hasExamSubmissionForTp = true;
        const ans = sub.jawabanSiswa ? sub.jawabanSiswa[entry.question.id] : undefined;
        const evalRes = evaluateQuestionScore(
          entry.question.tipe,
          ans,
          entry.question.kunciJawaban,
          entry.maxBobot,
          entry.question.opsi,
          entry.question
        );
        earnedSum += Number(evalRes.earnedScore) || 0;
        maxSum += entry.maxBobot;
      });

      if (hasExamSubmissionForTp && maxSum > 0) {
        const pct = Math.max(0, Math.min(100, Math.round((earnedSum / maxSum) * 100)));
        scoresByTpKode[kode] = pct;
        validScores.push(pct);
        if (pct >= ambangKktp) tuntasCount += 1;
      } else {
        scoresByTpKode[kode] = null;
      }
    });

    const avgScore =
      validScores.length > 0
        ? Math.round(validScores.reduce((a, b) => a + b, 0) / validScores.length)
        : null;

    const matchedExamTitles = Array.from(latestSubmissionByExamId.values()).map(
      (s) => s.paketName || s.judul || s.examId
    );

    matrixRows.push({
      student,
      isInklusi,
      jenisInklusi: isInklusi ? student.kebutuhanKhusus || 'Inklusi / PDBK' : 'Reguler',
      ambangKktp,
      scoresByTpKode,
      avgScore,
      tuntasCount,
      evaluatedTpCount: validScores.length,
      matchedExamTitles,
    });
  });

  matrixRows.sort((a, b) => a.student.nama.localeCompare(b.student.nama, 'id'));

  // 6. Bangun Tabel Ringkasan per TP
  const summaryRows: TpAnalysisSummaryRow[] = sortedTpKodes.map((kode) => {
    const info = tpMetaMap.get(kode)!;
    const colMeta = tpColumns.find((c) => c.kode_tp === kode)!;
    const qNums = info.questionEntries.map((e) => e.questionNumber);
    const qLabels = info.questionEntries.map((e) =>
      includedExams.length > 1
        ? `No.${e.questionNumber} (${e.exam.paketName || e.exam.judul})`
        : `No.${e.questionNumber}`
    );

    let sumPct = 0;
    let evalStudents = 0;
    let tuntasCount = 0;
    let belumTuntasCount = 0;
    const countsByCategory: Record<KktpCategoryCode, number> = {
      PI: 0,
      C: 0,
      B: 0,
      SB: 0,
    };
    const kurangStudents: Array<{
      studentId: string;
      nama: string;
      kelas: string;
      score: number;
      ambangKktp: number;
    }> = [];

    matrixRows.forEach((row) => {
      const val = row.scoresByTpKode[kode];
      if (val !== null && val !== undefined) {
        sumPct += val;
        evalStudents += 1;
        const cat = classifyKktpScore(val, row.ambangKktp).bracket.code;
        countsByCategory[cat] += 1;
        if (val >= row.ambangKktp) {
          tuntasCount += 1;
        } else {
          belumTuntasCount += 1;
          kurangStudents.push({
            studentId: row.student.id,
            nama: row.student.nama,
            kelas: row.student.kelas || '-',
            score: val,
            ambangKktp: row.ambangKktp,
          });
        }
      }
    });

    kurangStudents.sort((a, b) => a.score - b.score || a.nama.localeCompare(b.nama, 'id'));

    const avgPercent = evalStudents > 0 ? Math.round(sumPct / evalStudents) : 0;
    const categoryCode: KktpCategoryCode | 'BELUM' =
      evalStudents > 0 ? classifyKktpScore(avgPercent, safeRegularKkm).bracket.code : 'BELUM';
    const statusDayaSerap: TpAnalysisSummaryRow['statusDayaSerap'] =
      categoryCode === 'SB' || categoryCode === 'B'
        ? 'Tuntas/Baik'
        : categoryCode === 'C'
        ? 'Cukup'
        : 'Perlu Remedial';

    return {
      kode_tp: kode,
      deskripsi_tp: info.deskripsi_tp,
      tp_source: colMeta.tp_source,
      jenis_inklusi: colMeta.jenis_inklusi,
      questionNumbers: qNums,
      questionNumberLabels: qLabels,
      questionCount: info.questionEntries.length,
      avgPercent,
      tuntasCount,
      belumTuntasCount,
      evaluatedStudentCount: evalStudents,
      statusDayaSerap,
      categoryCode,
      countsByCategory,
      kurangStudents,
    };
  });

  return {
    includedExams,
    includedResults: nonTkaResults,
    tpColumns,
    summaryRows,
    matrixRows,
    unmappedQuestionCount,
    totalEvaluatedQuestions,
  };
}

/**
 * Ekspor Laporan Analisis Ketercapaian per TP (CBT Non-TKA) ke Excel (.xlsx)
 */
export function exportAnalisisTpToExcel(params: {
  analysis: CbtTpAnalysisResult;
  mapel: string;
  kelas: string;
  paketLabel: string;
  academicYear: string;
  semester: string;
  regularKkm: number;
}): void {
  const { analysis, mapel, kelas, paketLabel, academicYear, semester, regularKkm } = params;
  const wb = XLSX.utils.book_new();

  const summarySheetRows = analysis.summaryRows.map((row, idx) => ({
    No: idx + 1,
    'Kode TP': row.kode_tp,
    'Deskripsi Tujuan Pembelajaran (TP)': row.deskripsi_tp,
    'Kategori TP':
      row.tp_source === 'inklusi'
        ? `Adaptif Inklusi${row.jenis_inklusi ? ` (${row.jenis_inklusi})` : ''}`
        : row.tp_source === 'campuran'
        ? 'Reguler & Inklusi'
        : 'Reguler',
    'Nomor Soal Terkait': row.questionNumberLabels.join(', '),
    'Jumlah Butir': row.questionCount,
    'Rata-rata Skor Kelas (%)': row.avgPercent,
    'Siswa Tuntas': row.tuntasCount,
    'Siswa Belum Tuntas': row.belumTuntasCount,
    'Kategori KKTP':
      row.categoryCode === 'SB'
        ? 'Sangat Baik (Hijau)'
        : row.categoryCode === 'B'
        ? 'Baik (Biru)'
        : row.categoryCode === 'C'
        ? 'Cukup (Kuning)'
        : row.categoryCode === 'PI'
        ? 'Kurang (Merah)'
        : 'Belum Diuji',
    'Status Daya Serap': row.statusDayaSerap,
  }));

  const wsSummary = XLSX.utils.json_to_sheet(
    summarySheetRows.length > 0
      ? summarySheetRows
      : [{ Info: 'Belum ada data Analisis Soal per TP pada filter terpilih.' }]
  );
  XLSX.utils.book_append_sheet(wb, wsSummary, 'Ringkasan_per_TP');

  const matrixSheetRows = analysis.matrixRows.map((row, idx) => {
    const base: Record<string, any> = {
      No: idx + 1,
      'Nama Peserta Didik': row.student.nama,
      NISN: row.student.nisn || '-',
      Kelas: row.student.kelas || kelas,
      Status: row.isInklusi ? `Inklusi (${row.jenisInklusi})` : 'Reguler',
      'Ambang KKTP': row.ambangKktp || regularKkm,
    };
    analysis.tpColumns.forEach((col) => {
      const val = row.scoresByTpKode[col.kode_tp];
      base[col.kode_tp] = val !== null && val !== undefined ? val : '-';
    });
    base['Rata-rata TP'] = row.avgScore !== null ? row.avgScore : '-';
    base['TP Tuntas'] = `${row.tuntasCount}/${row.evaluatedTpCount}`;
    return base;
  });

  const wsMatrix = XLSX.utils.json_to_sheet(
    matrixSheetRows.length > 0
      ? matrixSheetRows
      : [{ Info: 'Belum ada data pengerjaan siswa pada filter terpilih.' }]
  );
  XLSX.utils.book_append_sheet(wb, wsMatrix, 'Matriks_Siswa_x_TP');

  const safeSlug = `${mapel}_${kelas}_${paketLabel}_${academicYear}_${semester}`
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  XLSX.writeFile(wb, `Analisis_Soal_Per_TP_${safeSlug}.xlsx`);
}

function escapeHtmlDoc(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Ekspor Laporan Analisis Ketercapaian per TP (CBT Non-TKA) ke Word (.doc)
 */
export function exportAnalisisTpToWord(params: {
  analysis: CbtTpAnalysisResult;
  profile?: SchoolProfile;
  mapel: string;
  kelas: string;
  paketLabel: string;
  academicYear: string;
  semester: string;
  regularKkm: number;
  teacherName?: string;
  teacherNip?: string;
  principalName?: string;
  principalNip?: string;
}): void {
  const {
    analysis,
    profile,
    mapel,
    kelas,
    paketLabel,
    academicYear,
    semester,
    regularKkm,
    teacherName = 'Guru Mata Pelajaran / Wali Kelas',
    teacherNip = '-',
    principalName = (typeof profile?.kepalaSekolah === 'string'
      ? profile.kepalaSekolah
      : profile?.kepalaSekolah?.nama) || 'Kepala Sekolah',
    principalNip = (typeof profile?.kepalaSekolah === 'object' &&
    profile?.kepalaSekolah
      ? profile.kepalaSekolah.nip
      : '') || '-',
  } = params;

  const schoolName = profile?.name || 'SDN Rawa Badak Utara 21';
  const schoolAddr = `${profile?.alamat || 'Jl. Rawa Badak Utara'} · ${profile?.kota || 'Jakarta Utara'}`;

  const summaryHtmlRows = analysis.summaryRows
    .map(
      (r, idx) => `
      <tr>
        <td style="text-align:center;">${idx + 1}</td>
        <td style="font-weight:bold;">${escapeHtmlDoc(r.kode_tp)}</td>
        <td>${escapeHtmlDoc(r.deskripsi_tp)}</td>
        <td style="text-align:center;">${escapeHtmlDoc(r.questionNumberLabels.join(', '))}</td>
        <td style="text-align:center;">${r.questionCount}</td>
        <td style="text-align:center;font-weight:bold;">${r.avgPercent}%</td>
        <td style="text-align:center;">${r.tuntasCount}</td>
        <td style="text-align:center;">${r.belumTuntasCount}</td>
        <td style="text-align:center;font-weight:bold;">${escapeHtmlDoc(r.statusDayaSerap)}</td>
      </tr>`
    )
    .join('');

  const tpHeaderCols = analysis.tpColumns
    .map(
      (c) =>
        `<th style="text-align:center;background:#e2e8f0;padding:4px;">${escapeHtmlDoc(
          c.kode_tp
        )}</th>`
    )
    .join('');

  const matrixHtmlRows = analysis.matrixRows
    .map((r, idx) => {
      const cells = analysis.tpColumns
        .map((c) => {
          const val = r.scoresByTpKode[c.kode_tp];
          const isPass = val !== null && val !== undefined && val >= r.ambangKktp;
          const color =
            val === null || val === undefined
              ? '#64748b'
              : isPass
              ? '#047857'
              : '#be123c';
          return `<td style="text-align:center;font-weight:bold;color:${color};">${
            val !== null && val !== undefined ? val : '-'
          }</td>`;
        })
        .join('');
      return `
        <tr>
          <td style="text-align:center;">${idx + 1}</td>
          <td>${escapeHtmlDoc(r.student.nama)}</td>
          <td style="text-align:center;">${escapeHtmlDoc(r.student.kelas || kelas)}</td>
          <td style="text-align:center;">${r.ambangKktp}</td>
          ${cells}
          <td style="text-align:center;font-weight:bold;">${r.avgScore !== null ? r.avgScore : '-'}</td>
        </tr>`;
    })
    .join('');

  const htmlDoc = `<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40">
<head>
  <meta charset="utf-8" />
  <title>Analisis Soal per TP CBT - ${escapeHtmlDoc(mapel)}</title>
  <style>
    @page { size: A4 landscape; margin: 1.5cm; }
    body { font-family: "Times New Roman", Times, serif; font-size: 10pt; color: #0f172a; }
    table { border-collapse: collapse; width: 100%; }
    th, td { border: 1px solid #475569; padding: 5px; font-size: 9.5pt; }
  </style>
</head>
<body>
  <div style="text-align:center;border-bottom:3px double #0f172a;padding-bottom:8px;margin-bottom:12px;">
    <div style="font-size:12pt;font-weight:bold;text-transform:uppercase;">${escapeHtmlDoc(schoolName)}</div>
    <div style="font-size:9.5pt;color:#334155;">${escapeHtmlDoc(schoolAddr)}</div>
    <div style="font-size:12pt;font-weight:bold;margin-top:6px;">LAPORAN ANALISIS BUTIR SOAL CBT NON-TKA PER TUJUAN PEMBELAJARAN (TP)</div>
    <div style="font-size:9.5pt;">Mapel: <strong>${escapeHtmlDoc(mapel)}</strong> | Kelas: <strong>${escapeHtmlDoc(
    kelas === 'all' ? 'Semua Kelas' : kelas
  )}</strong> | Paket: <strong>${escapeHtmlDoc(paketLabel)}</strong> | TA ${escapeHtmlDoc(
    academicYear
  )} (${escapeHtmlDoc(semester)}) | KKTP Reguler: ${regularKkm}</div>
  </div>

  <h4 style="margin:8px 0 4px 0;">A. Ringkasan Ketercapaian Daya Serap per TP</h4>
  <table>
    <thead>
      <tr style="background:#f1f5f9;">
        <th style="width:28px;">No</th>
        <th style="width:85px;">Kode TP</th>
        <th>Deskripsi Tujuan Pembelajaran (TP)</th>
        <th style="width:120px;">Nomor Soal</th>
        <th style="width:55px;">Jml Butir</th>
        <th style="width:70px;">Rata-rata (%)</th>
        <th style="width:60px;">Tuntas</th>
        <th style="width:70px;">Blm Tuntas</th>
        <th style="width:95px;">Status Daya Serap</th>
      </tr>
    </thead>
    <tbody>
      ${summaryHtmlRows || '<tr><td colspan="9" style="text-align:center;">Tidak ada data</td></tr>'}
    </tbody>
  </table>

  <h4 style="margin:14px 0 4px 0;">B. Matriks Nilai Siswa per Tujuan Pembelajaran (0–100)</h4>
  <table>
    <thead>
      <tr style="background:#f1f5f9;">
        <th style="width:28px;">No</th>
        <th>Nama Peserta Didik</th>
        <th style="width:70px;">Kelas</th>
        <th style="width:55px;">KKTP</th>
        ${tpHeaderCols}
        <th style="width:65px;">Rata-rata</th>
      </tr>
    </thead>
    <tbody>
      ${matrixHtmlRows || '<tr><td colspan="6" style="text-align:center;">Tidak ada data siswa</td></tr>'}
    </tbody>
  </table>

  <table style="border:none;margin-top:24px;">
    <tr>
      <td style="border:none;width:50%;text-align:center;">
        Mengetahui,<br/>Kepala Sekolah<br/><br/><br/><br/>
        <strong><u>${escapeHtmlDoc(principalName)}</u></strong><br/>
        NIP. ${escapeHtmlDoc(principalNip)}
      </td>
      <td style="border:none;width:50%;text-align:center;">
        Guru Kelas / Mata Pelajaran<br/><br/><br/><br/><br/>
        <strong><u>${escapeHtmlDoc(teacherName)}</u></strong><br/>
        NIP. ${escapeHtmlDoc(teacherNip)}
      </td>
    </tr>
  </table>
</body>
</html>`;

  const blob = new Blob(['\ufeff', htmlDoc], { type: 'application/msword;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const safeSlug = `${mapel}_${kelas}_${paketLabel}`
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  a.href = url;
  a.download = `Analisis_Soal_Per_TP_${safeSlug}.doc`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Menarik nilai per TP dari seluruh hasil ujian CBT Non-TKA pada semester aktif.
 * Jika dalam 1 semester ada beberapa ujian CBT (Sumatif Harian / ASTS / ASAS) yang menguji TP yang sama,
 * sistem otomatis menghitung rata-rata nilai TP siswa dari ujian-ujian tersebut.
 * Modul TKA dikecualikan secara ketat.
 */
export function pullTpScoresFromSemesterCbt(params: {
  academicYear: string;
  semester: string;
  className: string;
  subject: Subject;
  students: Student[];
  exams: CBTExam[];
  results: CBTExamResult[];
  inklusiItems: InklusiCpTpItem[];
  inclusionKktpMap?: InclusionKktpMap;
}): {
  matchedStudentCount: number;
  matchedExamCount: number;
  sourceExamLabels: string[];
  tpScoresByStudentId: Record<string, Record<string, number>>;
  matchedExamIdsByStudentId: Record<string, string[]>;
} {
  const {
    academicYear,
    semester,
    className,
    subject,
    students,
    exams,
    results,
    inklusiItems,
    inclusionKktpMap,
  } = params;

  const catalog = buildMasterTpCatalog({
    className,
    mapel: subject.name,
    subjects: [subject],
    inklusiItems,
    semester,
    academicYear,
  });

  const regulerTps =
    Array.isArray(subject.tujuanPembelajaran) && subject.tujuanPembelajaran.length > 0
      ? subject.tujuanPembelajaran
      : [
          'Memahami konsep dasar materi dan mengaplikasikannya dalam kehidupan sehari-hari.',
          'Menyusun argumen logis, membaca pemahaman, serta menyelesaikan latihan soal secara mandiri.',
          'Melakukan praktik atau eksperimen terbimbing dengan ketelitian dan tanggung jawab.',
          'Menunjukkan kerja sama kelompok, kreativitas, dan kedisiplinan dalam menyelesaikan proyek belajar.',
        ];

  const nonTkaSemesterResults = (results || []).filter((r) => {
    if (isTkaResultEntry(r) || !isNonTkaCbtExam(r)) return false;
    if (!doesRecordMatchTerm(r, academicYear, semester)) return false;
    const linkedExam = exams.find((ex) => ex.id === r.examId);
    if (linkedExam && !isNonTkaCbtExam(linkedExam)) return false;
    const rMapel = String(r.mapel || linkedExam?.mapel || '').trim();
    if (rMapel) {
      const mLower = subject.name.trim().toLowerCase();
      const rmLower = rMapel.toLowerCase();
      const mapelOk =
        areSubjectsEquivalent({ name: rMapel }, subject) ||
        rmLower === mLower ||
        rmLower.includes(mLower) ||
        mLower.includes(rmLower);
      if (!mapelOk) return false;
    }
    return true;
  });

  const tpScoresByStudentId: Record<string, Record<string, number>> = {};
  const matchedExamIdsByStudentId: Record<string, string[]> = {};
  const usedExamLabels = new Set<string>();
  const usedExamIds = new Set<string>();

  students.forEach((st) => {
    if (st.kelas !== className) return;

    const studentSubs = nonTkaSemesterResults.filter((r) => {
      const nisnMatch =
        st.nisn && r.nisn && st.nisn.trim() === String(r.nisn).trim();
      const idMatch = r.studentId === st.id;
      const nameMatch =
        r.studentName &&
        r.studentName.trim().toLowerCase() === st.nama.trim().toLowerCase();
      return Boolean(nisnMatch || idMatch || nameMatch);
    });

    if (studentSubs.length === 0) return;

    // Ambil submisi terbaru per examId
    const latestByExamId = new Map<string, CBTExamResult>();
    studentSubs.forEach((sub) => {
      const prev = latestByExamId.get(sub.examId);
      if (!prev || Number(sub.recordedAt || 0) >= Number(prev.recordedAt || 0)) {
        latestByExamId.set(sub.examId, sub);
      }
    });

    const adaptive = resolveAdaptiveCurriculumForStudent({
      student: st,
      subject,
      className,
      semester,
      inklusiItems,
      inclusionKktpMap,
      academicYear,
    });

    const studentTpSlots = adaptive.isInklusi
      ? adaptive.tps.map((tpText, idx) => {
          const matchedItem = adaptive.matchedItems[idx];
          return {
            slotKey: `TP_${idx + 1}`,
            explicitKode: normalizeTpCode(matchedItem?.kode_tp),
            cleanDesc: stripLeadingTpTag(tpText).toLowerCase(),
            indexNum: idx + 1,
          };
        })
      : regulerTps.map((tpText, idx) => ({
          slotKey: `TP_${idx + 1}`,
          explicitKode: `TP_${idx + 1}`,
          cleanDesc: stripLeadingTpTag(tpText).toLowerCase(),
          indexNum: idx + 1,
        }));

    // Simpan skor per ujian per slot TP agar multi-CBT dengan TP yang sama dirata-ratakan
    const examScoresPerSlot = new Map<string, number[]>();
    const studentMatchedExams = new Set<string>();

    latestByExamId.forEach((sub, examId) => {
      const linkedExam = exams.find((ex) => ex.id === examId);
      if (!linkedExam || !isNonTkaCbtExam(linkedExam) || !linkedExam.soalList?.length) {
        return;
      }

      // Akumulasi skor per slot dalam 1 ujian ini
      const perSlotExamTotals = new Map<string, { earned: number; max: number }>();

      linkedExam.soalList.forEach((q) => {
        const resolved = resolveQuestionTpMeta(q, catalog);
        const qKodeNorm = resolved.kode_tp;
        const qIdxNum = extractTpIndexNumber(qKodeNorm);
        const qDescLower = resolved.deskripsi_tp.toLowerCase();

        // Cocokkan ke slot TP murid (Reguler atau Adaptif Inklusi)
        let matchedSlot =
          studentTpSlots.find(
            (sl) => sl.explicitKode && sl.explicitKode === qKodeNorm
          ) ||
          studentTpSlots.find((sl) => sl.slotKey === qKodeNorm) ||
          studentTpSlots.find(
            (sl) => qDescLower.length > 6 && sl.cleanDesc === qDescLower
          ) ||
          (qIdxNum !== null
            ? studentTpSlots.find((sl) => sl.indexNum === qIdxNum)
            : undefined);

        if (!matchedSlot && qKodeNorm === 'TP_UMUM' && studentTpSlots.length > 0) {
          return;
        }
        if (!matchedSlot) return;

        const maxBobot = Number(q.bobot) > 0 ? Number(q.bobot) : 10;
        const ans = sub.jawabanSiswa ? sub.jawabanSiswa[q.id] : undefined;
        const evalRes = evaluateQuestionScore(
          q.tipe,
          ans,
          q.kunciJawaban,
          maxBobot,
          q.opsi,
          q
        );

        const prev = perSlotExamTotals.get(matchedSlot.slotKey) || { earned: 0, max: 0 };
        prev.earned += Number(evalRes.earnedScore) || 0;
        prev.max += maxBobot;
        perSlotExamTotals.set(matchedSlot.slotKey, prev);
      });

      if (perSlotExamTotals.size > 0) {
        studentMatchedExams.add(examId);
        usedExamIds.add(examId);
        usedExamLabels.add(
          linkedExam.paketName || linkedExam.judul || linkedExam.id
        );

        perSlotExamTotals.forEach((totals, slotKey) => {
          if (totals.max <= 0) return;
          const pct = Math.max(0, Math.min(100, Math.round((totals.earned / totals.max) * 100)));
          const arr = examScoresPerSlot.get(slotKey) || [];
          arr.push(pct);
          examScoresPerSlot.set(slotKey, arr);
        });
      }
    });

    if (examScoresPerSlot.size > 0) {
      const slotAverages: Record<string, number> = {};
      examScoresPerSlot.forEach((arr, slotKey) => {
        slotAverages[slotKey] = Math.round(arr.reduce((a, b) => a + b, 0) / arr.length);
      });
      tpScoresByStudentId[st.id] = slotAverages;
      matchedExamIdsByStudentId[st.id] = Array.from(studentMatchedExams);
    }
  });

  return {
    matchedStudentCount: Object.keys(tpScoresByStudentId).length,
    matchedExamCount: usedExamIds.size,
    sourceExamLabels: Array.from(usedExamLabels),
    tpScoresByStudentId,
    matchedExamIdsByStudentId,
  };
}
