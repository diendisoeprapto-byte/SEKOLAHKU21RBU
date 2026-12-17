import * as XLSX from 'xlsx';
import { Student, TKACpTp, TKAQuestion } from '../types';
import { evaluateQuestionScore } from './answerChecker';
import { KktpCategoryCode, classifyKktpScore } from './kktpInterval';
import { TKASubmissionItem, normalizeTkaMapelKey } from './storage';
import { findLiveStudentForRecord } from './tkaFirestore';

export interface TkaSubkompetensiAnalysisItem {
  key: string;
  kode: string;
  deskripsi: string;
  kompetensiInduk?: string;
  mapel: string;
  questionNumbers: number[];
  questionNumberLabels: string[];
  questionCount: number;
  avgPercent: number;
  tuntasCount: number;
  belumTuntasCount: number;
  evaluatedStudentCount: number;
  categoryCode: KktpCategoryCode | 'BELUM';
  countsByCategory: Record<KktpCategoryCode, number>;
  kurangStudents: Array<{
    studentId: string;
    nama: string;
    kelas: string;
    score: number;
    ambangKktp: number;
  }>;
  isMapped: boolean;
}

export interface TkaSubkompetensiAnalysisResult {
  items: TkaSubkompetensiAnalysisItem[];
  totalEvaluatedQuestions: number;
  unmappedQuestionCount: number;
  evaluatedSubmissionCount: number;
}

function cleanTkaTagText(raw?: string | null): string {
  return String(raw || '')
    .trim()
    .replace(/^\[[^\]]+\]\s*/i, '')
    .trim();
}

function resolveTkaQuestionSubkompetensi(
  q: TKAQuestion,
  cpTpList: TKACpTp[]
): {
  kode: string;
  deskripsi: string;
  kompetensiInduk: string;
  mapel: string;
  isMapped: boolean;
} {
  const normMapel = normalizeTkaMapelKey(q.mapel);

  const matchedCp =
    (cpTpList || []).find((cp) => q.cpId && cp.id === q.cpId) ||
    (cpTpList || []).find(
      (cp) => normalizeTkaMapelKey(cp.mapel || cp.mataPelajaran || '') === normMapel
    );

  const candidateCode = cleanTkaTagText(q.kodeSubKompetensi || q.kode_tp || '');
  let matchedTp: TKACpTp['tpList'][number] | undefined;

  if (matchedCp?.tpList) {
    matchedTp =
      matchedCp.tpList.find((tp) => q.tpId && tp.id === q.tpId) ||
      matchedCp.tpList.find(
        (tp) =>
          candidateCode &&
          cleanTkaTagText(tp.kodeTp).toLowerCase() === candidateCode.toLowerCase()
      );
  }

  if (!matchedTp && (q.tpId || candidateCode)) {
    for (const cp of cpTpList || []) {
      const found = (cp.tpList || []).find(
        (tp) =>
          (q.tpId && tp.id === q.tpId) ||
          (candidateCode &&
            cleanTkaTagText(tp.kodeTp).toLowerCase() === candidateCode.toLowerCase())
      );
      if (found) {
        matchedTp = found;
        break;
      }
    }
  }

  const explicitKode =
    candidateCode ||
    cleanTkaTagText(matchedTp?.kodeTp) ||
    (q.tpId ? cleanTkaTagText(q.tpId).toUpperCase() : '');

  const finalDeskripsi =
    cleanTkaTagText(q.subKompetensi || q.deskripsi_tp) ||
    cleanTkaTagText(matchedTp?.subKompetensi || matchedTp?.judulTp) ||
    cleanTkaTagText(q.kompetensiTka) ||
    (!explicitKode
      ? `Subkompetensi Umum (${normMapel})`
      : `Subkompetensi ${explicitKode}`);

  const kompetensiInduk =
    cleanTkaTagText(q.kompetensiTka) ||
    cleanTkaTagText(matchedCp?.kompetensi || matchedCp?.judulCp) ||
    '';

  const isMapped = Boolean(
    candidateCode || q.subKompetensi || q.deskripsi_tp || matchedTp || q.tpId
  );

  const finalKode =
    explicitKode || (isMapped ? 'SUBKOMP' : 'SK_UMUM');

  return {
    kode: finalKode,
    deskripsi: finalDeskripsi,
    kompetensiInduk,
    mapel: normMapel,
    isMapped,
  };
}

/**
 * Menghitung analisis ketercapaian setiap Subkompetensi / TP pada menu Analisis Soal TKA
 * menggunakan 4 kategori KKTP (Kurang / Merah, Cukup / Kuning, Baik / Biru, Sangat Baik / Hijau).
 */
export function computeTkaSubkompetensiAnalysis(params: {
  questions: TKAQuestion[];
  submissions: TKASubmissionItem[];
  cpTpList: TKACpTp[];
  students: Student[];
  kkm: number;
}): TkaSubkompetensiAnalysisResult {
  const { questions, submissions, cpTpList, students, kkm } = params;
  const safeKkm = Math.min(100, Math.max(0, Number(kkm) || 75));

  interface GroupBucket {
    key: string;
    kode: string;
    deskripsi: string;
    kompetensiInduk: string;
    mapel: string;
    isMapped: boolean;
    entries: Array<{ question: TKAQuestion; questionNumber: number; maxBobot: number }>;
  }

  const groupMap = new Map<string, GroupBucket>();
  let unmappedQuestionCount = 0;

  (questions || []).forEach((q, idx) => {
    const resolved = resolveTkaQuestionSubkompetensi(q, cpTpList);
    if (!resolved.isMapped) unmappedQuestionCount += 1;

    const groupKey =
      resolved.kode !== 'SK_UMUM' && resolved.kode !== 'SUBKOMP'
        ? `${resolved.mapel}::${resolved.kode.toUpperCase()}`
        : resolved.kode === 'SUBKOMP'
        ? `${resolved.mapel}::TEXT::${resolved.deskripsi.toLowerCase()}`
        : `${resolved.mapel}::SK_UMUM`;

    const maxBobot = Number(q.bobot) > 0 ? Number(q.bobot) : 10;
    const existing = groupMap.get(groupKey);
    if (existing) {
      existing.entries.push({ question: q, questionNumber: idx + 1, maxBobot });
      if (
        existing.deskripsi.startsWith('Subkompetensi ') &&
        !resolved.deskripsi.startsWith('Subkompetensi ')
      ) {
        existing.deskripsi = resolved.deskripsi;
      }
      if (!existing.kompetensiInduk && resolved.kompetensiInduk) {
        existing.kompetensiInduk = resolved.kompetensiInduk;
      }
    } else {
      groupMap.set(groupKey, {
        key: groupKey,
        kode: resolved.kode,
        deskripsi: resolved.deskripsi,
        kompetensiInduk: resolved.kompetensiInduk,
        mapel: resolved.mapel,
        isMapped: resolved.isMapped,
        entries: [{ question: q, questionNumber: idx + 1, maxBobot }],
      });
    }
  });

  const evaluatedSubmissionIds = new Set<string>();
  const items: TkaSubkompetensiAnalysisItem[] = [];

  groupMap.forEach((bucket) => {
    const normMapel = bucket.mapel;
    let sumPct = 0;
    let evaluatedStudentCount = 0;
    let tuntasCount = 0;
    let belumTuntasCount = 0;
    const countsByCategory: Record<KktpCategoryCode, number> = {
      PI: 0,
      C: 0,
      B: 0,
      SB: 0,
    };
    const kurangStudents: TkaSubkompetensiAnalysisItem['kurangStudents'] = [];

    (submissions || []).forEach((sub) => {
      const answeredAnyEntry = bucket.entries.some(
        (e) => sub.answers && e.question.id in sub.answers
      );
      const completedThisMapel =
        !sub.completedMapels ||
        sub.completedMapels.length === 0 ||
        sub.completedMapels.some((m) => normalizeTkaMapelKey(m) === normMapel);

      if (!answeredAnyEntry && !completedThisMapel) return;
      if (!sub.answers || Object.keys(sub.answers).length === 0) return;

      let earnedSum = 0;
      let maxSum = 0;

      bucket.entries.forEach((entry) => {
        const hasSpecificAnswer = sub.answers && entry.question.id in sub.answers;
        if (!hasSpecificAnswer && !completedThisMapel) return;

        const ans = sub.answers ? sub.answers[entry.question.id] : undefined;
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

      if (maxSum <= 0) return;

      evaluatedSubmissionIds.add(sub.id);
      const studentPct = Math.max(0, Math.min(100, Math.round((earnedSum / maxSum) * 100)));
      sumPct += studentPct;
      evaluatedStudentCount += 1;

      const cat = classifyKktpScore(studentPct, safeKkm).bracket.code;
      countsByCategory[cat] += 1;

      if (studentPct >= safeKkm) {
        tuntasCount += 1;
      } else {
        belumTuntasCount += 1;
        const liveStudent = findLiveStudentForRecord(students, sub);
        kurangStudents.push({
          studentId: liveStudent?.id || sub.studentId || sub.id,
          nama: liveStudent?.nama || sub.studentName || 'Peserta Didik',
          kelas: liveStudent?.kelas || sub.kelas || '-',
          score: studentPct,
          ambangKktp: safeKkm,
        });
      }
    });

    kurangStudents.sort((a, b) => a.score - b.score || a.nama.localeCompare(b.nama, 'id'));

    const avgPercent =
      evaluatedStudentCount > 0 ? Math.round(sumPct / evaluatedStudentCount) : 0;
    const categoryCode: KktpCategoryCode | 'BELUM' =
      evaluatedStudentCount > 0
        ? classifyKktpScore(avgPercent, safeKkm).bracket.code
        : 'BELUM';

    items.push({
      key: bucket.key,
      kode: bucket.kode,
      deskripsi: bucket.deskripsi,
      kompetensiInduk: bucket.kompetensiInduk || undefined,
      mapel: bucket.mapel,
      questionNumbers: bucket.entries.map((e) => e.questionNumber),
      questionNumberLabels: bucket.entries.map((e) => `No.${e.questionNumber}`),
      questionCount: bucket.entries.length,
      avgPercent,
      tuntasCount,
      belumTuntasCount,
      evaluatedStudentCount,
      categoryCode,
      countsByCategory,
      kurangStudents,
      isMapped: bucket.isMapped,
    });
  });

  // Urutkan agar kategori Kurang (PI) tampil lebih dulu sebagai prioritas perbaikan, atau per mapel & kode
  items.sort((a, b) => {
    if (a.mapel !== b.mapel) return a.mapel.localeCompare(b.mapel, 'id');
    if (a.kode === 'SK_UMUM' && b.kode !== 'SK_UMUM') return 1;
    if (b.kode === 'SK_UMUM' && a.kode !== 'SK_UMUM') return -1;
    return a.kode.localeCompare(b.kode, 'id', { numeric: true });
  });

  return {
    items,
    totalEvaluatedQuestions: (questions || []).length,
    unmappedQuestionCount,
    evaluatedSubmissionCount: evaluatedSubmissionIds.size,
  };
}

export function exportTkaSubkompetensiToExcel(params: {
  analysis: TkaSubkompetensiAnalysisResult;
  paketLabel: string;
  mapelLabel: string;
  kelasLabel: string;
  kkm: number;
}): void {
  const { analysis, paketLabel, mapelLabel, kelasLabel, kkm } = params;
  const wb = XLSX.utils.book_new();

  const labelByCode = (code: KktpCategoryCode | 'BELUM') =>
    code === 'SB'
      ? 'Sangat Baik (Hijau)'
      : code === 'B'
      ? 'Baik (Biru)'
      : code === 'C'
      ? 'Cukup (Kuning)'
      : code === 'PI'
      ? 'Kurang (Merah)'
      : 'Belum Diuji';

  const summaryRows = analysis.items.map((item, idx) => ({
    No: idx + 1,
    'Mata Pelajaran': item.mapel,
    'Kode Subkompetensi / TP': item.kode,
    'Deskripsi Subkompetensi / TP': item.deskripsi,
    'Kompetensi Induk': item.kompetensiInduk || '-',
    'Nomor Soal': item.questionNumberLabels.join(', '),
    'Jumlah Butir': item.questionCount,
    'Rata-rata Penguasaan (%)': item.evaluatedStudentCount > 0 ? item.avgPercent : '-',
    'Kategori KKTP': labelByCode(item.categoryCode),
    'Siswa Kurang (Merah)': item.countsByCategory.PI,
    'Siswa Cukup (Kuning)': item.countsByCategory.C,
    'Siswa Baik (Biru)': item.countsByCategory.B,
    'Siswa Sangat Baik (Hijau)': item.countsByCategory.SB,
    'KKM / KKTP': kkm,
  }));

  const wsSummary = XLSX.utils.json_to_sheet(
    summaryRows.length > 0
      ? summaryRows
      : [{ Info: 'Belum ada data Subkompetensi / TP pada filter TKA terpilih.' }]
  );
  XLSX.utils.book_append_sheet(wb, wsSummary, 'Kategori_Subkompetensi');

  const remedialRows: Array<Record<string, string | number>> = [];
  analysis.items.forEach((item) => {
    item.kurangStudents.forEach((st) => {
      remedialRows.push({
        'Mata Pelajaran': item.mapel,
        'Kode Subkompetensi / TP': item.kode,
        'Deskripsi Subkompetensi / TP': item.deskripsi,
        'Nama Siswa': st.nama,
        Kelas: st.kelas,
        'Skor (%)': st.score,
        'KKM / KKTP': st.ambangKktp,
        Status: 'Kurang (Perlu Pendampingan)',
      });
    });
  });

  const wsRemedial = XLSX.utils.json_to_sheet(
    remedialRows.length > 0
      ? remedialRows
      : [{ Info: 'Tidak ada siswa pada kategori Kurang untuk filter TKA terpilih.' }]
  );
  XLSX.utils.book_append_sheet(wb, wsRemedial, 'Siswa_Kategori_Kurang');

  const slug = `${paketLabel}_${mapelLabel}_${kelasLabel}`
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  XLSX.writeFile(wb, `Kategori_Subkompetensi_TKA_${slug}.xlsx`);
}
