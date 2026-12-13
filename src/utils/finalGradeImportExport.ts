import ExcelJS from 'exceljs';
import * as XLSX from 'xlsx';
import { Student, Subject, isSiswaInklusi } from '../types';
import { InklusiCpTpItem } from './inklusiCurriculumFirestore';
import { isReligionSubject, matchesStudentReligion } from './religionUtils';
import { areSubjectsEquivalent } from './subjectNormalization';

export interface FinalGradeImportEdit {
  nilaiAkhir: number | '';
  tpTerbaik: number[];
  tpKurang: number[];
  deskripsiManual?: string;
}

export interface FinalGradeImportItem {
  studentId: string;
  nama: string;
  nisn: string;
  nilaiAkhir: number | '';
  tpTerbaik: number[];
  tpKurang: number[];
  deskripsiManual?: string;
}

export interface FinalGradeImportResult {
  matchedCount: number;
  totalRows: number;
  unmatchedNames: string[];
  parsedEdits: Record<string, FinalGradeImportEdit>;
  summaryMessage: string;
}

const DEFAULT_FALLBACK_TPS = [
  'Memahami konsep dasar materi dan mengaplikasikannya dalam kehidupan sehari-hari.',
  'Menyusun argumen logis, membaca pemahaman, serta menyelesaikan latihan soal secara mandiri.',
  'Melakukan praktik atau eksperimen terbimbing dengan ketelitian dan tanggung jawab.',
  'Menunjukkan kerja sama kelompok, kreativitas, dan kedisiplinan dalam menyelesaikan proyek belajar.',
];

/**
 * Mengambil Nama Depan / Nama Panggilan siswa agar narasi deskripsi e-Rapor lebih personal.
 */
export function getStudentNickname(
  student?: (Pick<Student, 'nama'> & { namaPanggilan?: string }) | null
): string {
  if (!student) return '';
  const explicit = String(student.namaPanggilan || '').trim();
  if (explicit) return explicit;
  const full = String(student.nama || '').trim();
  if (!full) return '';
  const words = full.split(/\s+/).filter(Boolean);
  if (words.length === 0) return '';
  const toTitle = (w: string) =>
    w.length <= 1 ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
  const firstClean = words[0].replace(/\./g, '').toLowerCase();
  if ((firstClean === 'm' || firstClean === 'muh' || firstClean === 'moh') && words.length > 1) {
    return toTitle(words[1]);
  }
  return toTitle(words[0]);
}

export function stripTpPrefix(rawTp: string): string {
  return String(rawTp || '')
    .trim()
    .replace(/^\[(?:TP[^\]]*)\]\s*/i, '')
    .trim();
}

/**
 * Menyusun deskripsi capaian otomatis (atau mengembalikan deskripsi manual jika diisi)
 * menggunakan sapaan Nama Depan / Nama Panggilan siswa: "Ananda [Nama Panggilan]..."
 */
export function formatAutoRaporDescription(params: {
  student?: (Pick<Student, 'nama'> & { namaPanggilan?: string }) | null;
  tpTerbaik: number[];
  tpKurang: number[];
  tpList: string[];
  deskripsiManual?: string;
}): string {
  const { student, tpTerbaik, tpKurang, tpList, deskripsiManual } = params;
  const manualClean = String(deskripsiManual || '').trim();
  if (manualClean) return manualClean;

  const nickname = getStudentNickname(student);
  const subjectPrefix = nickname ? `Ananda ${nickname}` : 'Ananda';

  const bestTexts = tpTerbaik
    .map((idx) => stripTpPrefix(tpList[idx - 1] || ''))
    .filter(Boolean);
  const worstTexts = tpKurang
    .map((idx) => stripTpPrefix(tpList[idx - 1] || ''))
    .filter(Boolean);

  const parts: string[] = [];
  if (bestTexts.length > 0) {
    parts.push(`${subjectPrefix} menunjukkan penguasaan yang sangat baik dalam ${bestTexts.join(', ')}.`);
  }
  if (worstTexts.length > 0) {
    if (parts.length > 0) {
      parts.push(`Perlu bimbingan dan penguatan lebih lanjut dalam ${worstTexts.join(', ')}.`);
    } else {
      parts.push(`${subjectPrefix} perlu bimbingan dan penguatan lebih lanjut dalam ${worstTexts.join(', ')}.`);
    }
  }
  if (parts.length === 0) {
    parts.push(
      `${subjectPrefix} menunjukkan keaktifan dan pemahaman yang baik dalam pencapaian kompetensi semester ini.`
    );
  }

  return parts.join(' ');
}

function normalizeMatchText(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function buildRegulerTpReferenceList(params: {
  subject: Subject;
  allClassSubjects?: Subject[];
  students: Student[];
  tpList: string[];
}): string[] {
  const { subject, allClassSubjects = [], students, tpList } = params;

  // Jika mapel Agama bersifat umum tanpa agamaKhusus dan kelas memiliki beragam agama,
  // kelompokkan butir TP sesuai agama siswa di rombel aktif.
  if (isReligionSubject(subject) && !subject.agamaKhusus && allClassSubjects.length > 0) {
    const religionsInClass = Array.from(
      new Set(students.map((s) => String(s.agama || '').trim()).filter(Boolean))
    );
    const grouped: string[] = [];
    religionsInClass.forEach((rel) => {
      const matchedRelSub = allClassSubjects.find(
        (s) => isReligionSubject(s) && matchesStudentReligion(rel, s)
      );
      const tps =
        matchedRelSub?.tujuanPembelajaran && matchedRelSub.tujuanPembelajaran.length > 0
          ? matchedRelSub.tujuanPembelajaran
          : tpList;
      tps.forEach((tp, idx) => {
        const clean = stripTpPrefix(tp);
        if (clean) {
          grouped.push(`[TP ${idx + 1} - ${rel}] ${clean}`);
        }
      });
    });
    if (grouped.length > 0) return grouped;
  }

  const base = tpList.length > 0 ? tpList : DEFAULT_FALLBACK_TPS;
  return base
    .map((tp, idx) => `[TP ${idx + 1}] ${stripTpPrefix(tp)}`)
    .filter((line) => line.length > 6);
}

function buildInklusiTpReferenceList(params: {
  subject: Subject;
  activeClass: string;
  activeSemester: string;
  inklusiItems: InklusiCpTpItem[];
  regulerBaseTps: string[];
  adaptiveByStudentId?: Record<
    string,
    { isInklusi: boolean; jenisInklusi: string; ambangKktp: number; tps: string[] }
  >;
}): string[] {
  const {
    subject,
    activeClass,
    activeSemester,
    inklusiItems,
    regulerBaseTps,
    adaptiveByStudentId,
  } = params;

  const subjectLower = (subject?.name || '').toLowerCase();
  const gradeMatch = (activeClass || '').match(/[1-6]/);
  const gradeStr = gradeMatch ? gradeMatch[0] : '';
  const faseStr = gradeStr
    ? Number(gradeStr) <= 2
      ? 'fase a'
      : Number(gradeStr) <= 4
      ? 'fase b'
      : 'fase c'
    : '';
  const semNum = activeSemester.toLowerCase().includes('2') ? '2' : '1';

  const seenBodies = new Set<string>();
  const rawBodies: string[] = [];

  const pushUniqueBody = (rawText: string) => {
    const clean = stripTpPrefix(rawText);
    if (!clean) return;
    const norm = normalizeMatchText(clean);
    if (seenBodies.has(norm)) return;
    seenBodies.add(norm);
    rawBodies.push(clean);
  };

  // 1. Prioritaskan TP Adaptif yang sudah terpetakan ke murid inklusi pada mapel/kelas aktif
  if (adaptiveByStudentId) {
    Object.values(adaptiveByStudentId).forEach((info) => {
      if (info?.isInklusi && Array.isArray(info.tps)) {
        // Pastikan hanya menambahkan TP adaptif (atau nanti fallback jika kosong)
        info.tps.forEach((tp) => {
          const isFromInklusiCode = /^\[TP[^\]]*\]/i.test(String(tp || '').trim());
          if (isFromInklusiCode) pushUniqueBody(tp);
        });
      }
    });
  }

  // 2. Tarik seluruh TP Adaptif dari master kktp_cp_tp_inklusi yang cocok mapel + kelas/fase + semester
  inklusiItems.forEach((item) => {
    const mapelVal = (item.mata_pelajaran || '').toLowerCase();
    const mapelOk =
      !subjectLower ||
      areSubjectsEquivalent(
        { name: item.mata_pelajaran },
        { name: subject?.name, code: subject?.code }
      ) ||
      mapelVal.includes(subjectLower) ||
      subjectLower.includes(mapelVal);
    const kelasVal = (item.kelas_fase || '').toLowerCase();
    const kelasOk =
      !kelasVal ||
      kelasVal.includes('semua') ||
      (gradeStr && kelasVal.includes(gradeStr)) ||
      (faseStr && kelasVal.includes(faseStr));
    const semVal = (item.semester || '').toLowerCase();
    const semOk = !semVal || semVal.includes('semua') || semVal.includes(semNum);
    if (mapelOk && kelasOk && semOk && item.deskripsi_tp) {
      pushUniqueBody(item.deskripsi_tp);
    }
  });

  // 3. Fallback: bila TP khusus inklusi pada mapel ini belum diisi, gabungkan TP Reguler + TP-Ad lain yang tersedia
  if (rawBodies.length === 0) {
    const baseReg = regulerBaseTps.length > 0 ? regulerBaseTps : DEFAULT_FALLBACK_TPS;
    baseReg.forEach((tp) => pushUniqueBody(tp));

    inklusiItems.forEach((item) => {
      const kelasVal = (item.kelas_fase || '').toLowerCase();
      const kelasOk =
        !kelasVal ||
        kelasVal.includes('semua') ||
        (gradeStr && kelasVal.includes(gradeStr)) ||
        (faseStr && kelasVal.includes(faseStr));
      if (kelasOk && item.deskripsi_tp) {
        pushUniqueBody(item.deskripsi_tp);
      }
    });
  }

  return rawBodies.map((body, idx) => `[TP-Ad ${idx + 1}] ${body}`);
}

/**
 * Mengunduh Template Excel Nilai Akhir Rapor (.xlsx) menggunakan ExcelJS
 * dengan Sheet 1 `Input_Nilai_Rapor` & Sheet 2 `Referensi_TP` (Data Validation dinamis Reguler vs Inklusi).
 */
export async function downloadFinalGradeTemplateXlsx(params: {
  students: Student[];
  subject: Subject;
  allClassSubjects?: Subject[];
  activeClass: string;
  activeYear: string;
  activeSemester: string;
  tpList: string[];
  inklusiItems?: InklusiCpTpItem[];
  adaptiveByStudentId?: Record<
    string,
    { isInklusi: boolean; jenisInklusi: string; ambangKktp: number; tps: string[] }
  >;
  existingEdits?: Record<
    string,
    { nilaiAkhir: number | ''; tpTerbaik: number[]; tpKurang: number[]; deskripsiManual?: string }
  >;
}): Promise<string> {
  const {
    students,
    subject,
    allClassSubjects = [],
    activeClass,
    activeSemester,
    tpList,
    inklusiItems = [],
    adaptiveByStudentId,
    existingEdits,
  } = params;

  const regulerOptions = buildRegulerTpReferenceList({
    subject,
    allClassSubjects,
    students,
    tpList,
  });

  const inklusiOptions = buildInklusiTpReferenceList({
    subject,
    activeClass,
    activeSemester,
    inklusiItems,
    regulerBaseTps: tpList,
    adaptiveByStudentId,
  });

  const wb = new ExcelJS.Workbook();
  wb.creator = 'SERBU 21 — SDN Rawa Badak Utara 21';
  wb.created = new Date();

  // ===================================================================
  // SHEET 1: Input_Nilai_Rapor
  // ===================================================================
  const wsInput = wb.addWorksheet('Input_Nilai_Rapor', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });

  const headers = [
    'No',
    'NIS',
    'NISN',
    'Nama Lengkap Murid',
    'Kategori Murid',
    'Agama',
    'Nilai Akhir',
    'TP Terbaik 1',
    'TP Terbaik 2',
    'TP Kurang 1',
    'TP Kurang 2',
    'Deskripsi Manual (Opsional)',
  ];

  const colWidths = [6, 14, 16, 32, 16, 14, 13, 48, 48, 48, 48, 52];
  headers.forEach((h, idx) => {
    wsInput.getColumn(idx + 1).width = colWidths[idx];
  });

  const headerRow = wsInput.addRow(headers);
  headerRow.height = 30;
  headerRow.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF312E81' },
    };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FF1E1B4B' } },
      bottom: { style: 'thin', color: { argb: 'FF1E1B4B' } },
      left: { style: 'thin', color: { argb: 'FF4338CA' } },
      right: { style: 'thin', color: { argb: 'FF4338CA' } },
    };
  });

  // ===================================================================
  // SHEET 2: Referensi_TP (Kolom A: TP_Reguler, Kolom B: TP_Inklusi)
  // ===================================================================
  const wsRef = wb.addWorksheet('Referensi_TP', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });
  wsRef.getColumn(1).width = 72;
  wsRef.getColumn(2).width = 72;

  const refHeader = wsRef.addRow(['TP_Reguler', 'TP_Inklusi']);
  refHeader.height = 26;
  refHeader.getCell(1).font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
  refHeader.getCell(1).fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF312E81' },
  };
  refHeader.getCell(1).alignment = { vertical: 'middle', horizontal: 'left' };

  refHeader.getCell(2).font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
  refHeader.getCell(2).fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FFB45309' },
  };
  refHeader.getCell(2).alignment = { vertical: 'middle', horizontal: 'left' };

  // Baris ke-2 diisi "-" agar guru bisa mengosongkan pilihan TP
  const maxRefItems = Math.max(regulerOptions.length, inklusiOptions.length);
  const clearRow = wsRef.addRow(['-', '-']);
  clearRow.height = 22;
  clearRow.eachCell((cell) => {
    cell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
  });

  for (let i = 0; i < maxRefItems; i++) {
    const r = wsRef.addRow([regulerOptions[i] || '', inklusiOptions[i] || '']);
    r.height = 34;
    r.eachCell((cell) => {
      cell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
      cell.font = { size: 10 };
    });
  }

  const akhirReguler = 2 + regulerOptions.length;
  const akhirInklusi = 2 + inklusiOptions.length;

  const pickDropdownLabel = (
    tpNum: number | undefined,
    optionsList: string[],
    studentTps: string[]
  ): string => {
    if (!tpNum || tpNum < 1) return '';
    const targetText = normalizeMatchText(stripTpPrefix(studentTps[tpNum - 1] || ''));
    if (targetText) {
      const byText = optionsList.find(
        (opt) => normalizeMatchText(stripTpPrefix(opt)) === targetText
      );
      if (byText) return byText;
    }
    return optionsList[tpNum - 1] || '';
  };

  // Isi daftar murid & pasang Excel Data Validation dinamis per baris kategori
  students.forEach((st, idx) => {
    const adapt = adaptiveByStudentId?.[st.id];
    const isInklusi = Boolean(
      adapt?.isInklusi ||
        st.learningStatus === 'inklusi' ||
        isSiswaInklusi(st.kebutuhanKhusus)
    );
    const kategoriLabel = isInklusi ? 'Inklusi' : 'Reguler';
    const studentTps = adapt?.tps && adapt.tps.length > 0 ? adapt.tps : tpList;
    const refListForRow = isInklusi ? inklusiOptions : regulerOptions;

    const existing = existingEdits?.[st.id];
    const existingScore =
      existing && existing.nilaiAkhir !== '' && existing.nilaiAkhir !== undefined
        ? Number(existing.nilaiAkhir)
        : '';

    const tpBest1 = pickDropdownLabel(existing?.tpTerbaik?.[0], refListForRow, studentTps);
    const tpBest2 = pickDropdownLabel(existing?.tpTerbaik?.[1], refListForRow, studentTps);
    const tpWorst1 = pickDropdownLabel(existing?.tpKurang?.[0], refListForRow, studentTps);
    const tpWorst2 = pickDropdownLabel(existing?.tpKurang?.[1], refListForRow, studentTps);
    const manualDesc = existing?.deskripsiManual || '';

    const dataRow = wsInput.addRow([
      idx + 1,
      st.nis || st.nipd || '',
      st.nisn || '',
      st.nama,
      kategoriLabel,
      st.agama || 'Islam',
      existingScore,
      tpBest1,
      tpBest2,
      tpWorst1,
      tpWorst2,
      manualDesc,
    ]);

    dataRow.height = 34;

    const validationFormula = isInklusi
      ? `=Referensi_TP!$B$2:$B$${akhirInklusi}`
      : `=Referensi_TP!$A$2:$A$${akhirReguler}`;

    // Border & alignment dasar seluruh sel baris
    dataRow.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      cell.border = {
        top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
      };

      if (isInklusi) {
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: 'FFFFFBEB' },
        };
      }

      if (colNumber === 1 || colNumber === 5 || colNumber === 6 || colNumber === 7) {
        cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
      } else if (colNumber >= 8 && colNumber <= 12) {
        cell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
      } else {
        cell.alignment = { vertical: 'middle', horizontal: 'left' };
      }

      if (colNumber === 5) {
        cell.font = {
          bold: true,
          size: 10,
          color: { argb: isInklusi ? 'FFB45309' : 'FF3730A3' },
        };
      } else if (colNumber === 7) {
        cell.font = { bold: true, size: 11, color: { argb: 'FF0F172A' } };
      } else {
        cell.font = { size: 10, color: { argb: 'FF0F172A' } };
      }
    });

    // Validasi rentang nilai 0-100 pada kolom G (Nilai Akhir)
    dataRow.getCell(7).dataValidation = {
      type: 'whole',
      operator: 'between',
      allowBlank: true,
      formulae: [0, 100],
      showErrorMessage: true,
      errorStyle: 'warning',
      errorTitle: 'Rentang Nilai 0–100',
      error: 'Masukkan angka nilai akhir antara 0 sampai 100.',
    };

    // Dropdown Excel Data Validation pada TP Terbaik 1, TP Terbaik 2, TP Kurang 1, TP Kurang 2 (kolom H–K)
    [8, 9, 10, 11].forEach((colIdx) => {
      dataRow.getCell(colIdx).dataValidation = {
        type: 'list',
        allowBlank: true,
        formulae: [validationFormula],
        showErrorMessage: true,
        errorStyle: 'warning',
        errorTitle: `Pilihan ${kategoriLabel} Tidak Sesuai Referensi`,
        error: `Silakan pilih butir TP ${kategoriLabel} dari dropdown atau pilih "-" untuk mengosongkan.`,
      };
    });
  });

  // ===================================================================
  // SHEET 3: Petunjuk_Pengisian
  // ===================================================================
  const wsGuide = wb.addWorksheet('Petunjuk_Pengisian');
  wsGuide.getColumn(1).width = 96;
  const guideLines = [
    'PETUNJUK PENGISIAN TEMPLATE NILAI AKHIR RAPOR & DROPDOWN TP (SERBU 21 — VERSI 8.0)',
    `Kelas / Rombel: ${activeClass} • Semester: ${activeSemester} • Mata Pelajaran: ${subject.name}`,
    '1. Gunakan dropdown pada kolom "TP Terbaik 1", "TP Terbaik 2", "TP Kurang 1", dan "TP Kurang 2" untuk memilih butir TP secara langsung.',
    '2. Murid dengan kategori "Reguler" otomatis terhubung ke daftar Referensi_TP Kolom A (TP_Reguler), sedangkan murid "Inklusi" otomatis terhubung ke Kolom B (TP_Inklusi).',
    '3. Pilih opsi "-" atau biarkan sel kosong apabila tidak ingin memilih TP pada kolom tersebut.',
    '4. Kolom "Nilai Akhir" diisi bilangan bulat 0 s.d. 100.',
    '5. Kolom "Deskripsi Manual (Opsional)" hanya perlu diisi jika Bapak/Ibu ingin menulis deskripsi kustom khusus; bila dikosongkan, sistem otomatis menyusun narasi dengan Nama Panggilan murid.',
    '6. Jangan mengubah NIS, NISN, atau Nama Lengkap Murid agar pencocokan saat Impor Excel berlangsung akurat.',
  ];
  guideLines.forEach((line, idx) => {
    const r = wsGuide.addRow([line]);
    r.height = idx === 0 ? 28 : 22;
    r.getCell(1).font = idx === 0 ? { bold: true, size: 12, color: { argb: 'FF312E81' } } : { size: 10.5 };
    r.getCell(1).alignment = { vertical: 'middle', wrapText: true };
  });

  const safeSubject = subject.name.replace(/[\\/:*?"<>|]/g, '').slice(0, 24);
  const fileName = `Template_Nilai_Akhir_${activeClass.replace(/\s+/g, '_')}_${safeSubject}_${activeSemester.replace(/\s+/g, '_')}.xlsx`;

  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 1500);

  return fileName;
}

function extractExcelJsCellText(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return String(value).trim();
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (typeof value === 'object') {
    if ('richText' in value && Array.isArray(value.richText)) {
      return value.richText.map((part) => part.text || '').join('').trim();
    }
    if ('result' in value && value.result !== undefined) {
      return String(value.result).trim();
    }
    if ('text' in value && value.text !== undefined) {
      return String(value.text).trim();
    }
  }
  return String(value).trim();
}

/**
 * Mencocokkan nilai sel dropdown TP (`[TP 1] ...`, `[TP-Ad 2] ...`, nomor, atau teks TP)
 * menjadi daftar indeks TP (1-based) terhadap daftar TP milik murid tersebut.
 */
function resolveTpIndicesFromCell(
  rawCellText: string,
  studentTps: string[],
  maxTpFallback: number
): number[] {
  const clean = String(rawCellText || '').trim();
  if (
    !clean ||
    clean === '-' ||
    clean === '—' ||
    clean.toLowerCase() === 'kosong' ||
    clean.toLowerCase() === 'tidak ada'
  ) {
    return [];
  }

  const effectiveMax = Math.max(studentTps.length, maxTpFallback, 1);

  // 1. Jika format dropdown `[TP 1] ...` atau `[TP-Ad 2] ...` atau teks lengkap TP
  const bodyNorm = normalizeMatchText(stripTpPrefix(clean));
  if (bodyNorm && studentTps.length > 0) {
    const exactIdx = studentTps.findIndex(
      (tp) => normalizeMatchText(stripTpPrefix(tp)) === bodyNorm
    );
    if (exactIdx >= 0) return [exactIdx + 1];

    // Substring match apabila teks terpotong atau memiliki spasi sedikit berbeda
    if (bodyNorm.length >= 12) {
      const partialIdx = studentTps.findIndex((tp) => {
        const tpNorm = normalizeMatchText(stripTpPrefix(tp));
        return tpNorm.includes(bodyNorm) || bodyNorm.includes(tpNorm);
      });
      if (partialIdx >= 0) return [partialIdx + 1];
    }
  }

  // 2. Cocokkan kode awalan eksplisit `[TP 2]`, `[TP-Ad 2]`, `TP 2`, `TP-Ad 2`
  const prefixMatch = clean.match(/^\[?(?:tp(?:-?ad|-?ink)?)\s*[-:]?\s*(\d+)\]?/i);
  if (prefixMatch) {
    const num = parseInt(prefixMatch[1], 10);
    if (num >= 1 && num <= effectiveMax) return [num];
  }

  // 3. Fallback format lama multi-nomor ("1, 2" atau "1; 3")
  const tokens = clean.split(/[,;\s\/|]+/).filter(Boolean);
  const nums: number[] = [];
  tokens.forEach((tok) => {
    if (/^\d+$/.test(tok)) {
      const n = parseInt(tok, 10);
      if (n >= 1 && n <= Math.max(effectiveMax, 12) && !nums.includes(n)) {
        nums.push(n);
      }
    }
  });
  return nums;
}

/**
 * Parsing berkas Excel Nilai Akhir (.xlsx via ExcelJS / fallback .xls via XLSX)
 * serta mencocokkan murid (NISN/NIS/Nama) dan TP Reguler maupun TP Adaptif Inklusi secara otomatis.
 */
export async function parseFinalGradeExcel(params: {
  file: File;
  students: Student[];
  tpList?: string[];
  maxTpCount: number;
  adaptiveByStudentId?: Record<
    string,
    { isInklusi?: boolean; ambangKktp: number; maxTpCount: number; tps?: string[] }
  >;
}): Promise<FinalGradeImportResult> {
  const { file, students, tpList = [], maxTpCount, adaptiveByStudentId } = params;
  const buf = await file.arrayBuffer();

  let rawRows: Array<Record<string, string>> = [];

  const isLegacyXls = file.name.toLowerCase().endsWith('.xls') && !file.name.toLowerCase().endsWith('.xlsx');

  if (!isLegacyXls) {
    try {
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(buf);
      const ws =
        wb.getWorksheet('Input_Nilai_Rapor') ||
        wb.getWorksheet('Nilai_Akhir_Rapor') ||
        wb.worksheets[0];
      if (!ws) throw new Error('Lembar kerja Excel kosong.');

      const headerMap: Record<number, string> = {};
      ws.eachRow((row, rowNumber) => {
        if (rowNumber === 1) {
          row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
            const hText = extractExcelJsCellText(cell.value);
            if (hText) headerMap[colNumber] = hText;
          });
          return;
        }
        const rowObj: Record<string, string> = {};
        let hasAny = false;
        Object.entries(headerMap).forEach(([colStr, hName]) => {
          const colNum = Number(colStr);
          const val = extractExcelJsCellText(row.getCell(colNum).value);
          if (val !== '') hasAny = true;
          rowObj[hName] = val;
        });
        if (hasAny) rawRows.push(rowObj);
      });
    } catch {
      rawRows = [];
    }
  }

  // Fallback SheetJS jika berkas berformat .xls lama atau tidak terbaca ExcelJS
  if (rawRows.length === 0) {
    const wb = XLSX.read(buf, { type: 'array' });
    const sheetName =
      wb.SheetNames.find((n) => n === 'Input_Nilai_Rapor' || n === 'Nilai_Akhir_Rapor') ||
      wb.SheetNames[0];
    const ws = wb.Sheets[sheetName];
    if (!ws) throw new Error('Berkas Excel kosong atau tidak terbaca.');
    const jsonRows = XLSX.utils.sheet_to_json<Record<string, any>>(ws, { defval: '' });
    rawRows = jsonRows.map((r) => {
      const converted: Record<string, string> = {};
      Object.entries(r).forEach(([k, v]) => {
        converted[k] = String(v ?? '').trim();
      });
      return converted;
    });
  }

  if (rawRows.length === 0) {
    throw new Error('Tidak ada baris data murid yang ditemukan dalam lembar kerja Excel.');
  }

  const parsedEdits: Record<string, FinalGradeImportEdit> = {};
  const unmatchedNames: string[] = [];
  let matchedCount = 0;

  rawRows.forEach((row) => {
    const keys = Object.keys(row);
    const getVal = (pattern: RegExp): string => {
      const k = keys.find((key) => pattern.test(key.trim().toLowerCase()));
      return k ? String(row[k] || '').replace(/^'/, '').trim() : '';
    };

    const rowNisn = getVal(/^nisn$/);
    const rowNis = getVal(/^nis$|^nipd$/);
    const rowNama = getVal(/nama.*murid|nama.*peserta|nama.*siswa|^nama$/);
    const scoreStr = getVal(/nilai.*akhir|^nilai$|^skor$/);
    const tpBest1Str = getVal(/tp[_\s]*terbaik[_\s]*1/);
    const tpBest2Str = getVal(/tp[_\s]*terbaik[_\s]*2/);
    const tpWorst1Str = getVal(/tp[_\s]*kurang[_\s]*1/);
    const tpWorst2Str = getVal(/tp[_\s]*kurang[_\s]*2/);
    const legacyBestStr = getVal(/nomor[_\s]*tp[_\s]*terbaik|^tp.*terbaik$/);
    const legacyWorstStr = getVal(/nomor[_\s]*tp[_\s]*perlu|tp.*bimbingan|^tp.*kurang$/);
    const manualDescRaw = getVal(/deskripsi[_\s]*manual/);

    if (!rowNisn && !rowNis && !rowNama) return;

    const cleanNameNorm = normalizeMatchText(rowNama);
    const matched = students.find(
      (s) =>
        (rowNisn && s.nisn && s.nisn.trim() === rowNisn) ||
        (rowNis &&
          ((s.nis && s.nis.trim() === rowNis) || (s.nipd && s.nipd.trim() === rowNis))) ||
        (cleanNameNorm && normalizeMatchText(s.nama) === cleanNameNorm)
    );

    if (!matched) {
      if (rowNama) unmatchedNames.push(rowNama);
      return;
    }

    const stAdapt = adaptiveByStudentId?.[matched.id];
    const studentTps =
      stAdapt?.tps && stAdapt.tps.length > 0 ? stAdapt.tps : tpList;
    const stMaxTp = stAdapt?.maxTpCount || Math.max(studentTps.length, maxTpCount);
    const stAmbang = stAdapt?.ambangKktp || 75;

    let nilaiAkhir: number | '' = '';
    if (scoreStr !== '') {
      const parsedNum = parseFloat(scoreStr.replace(',', '.'));
      if (!isNaN(parsedNum)) {
        nilaiAkhir = Math.max(0, Math.min(100, Math.round(parsedNum)));
      }
    }

    const tpTerbaik: number[] = [];
    const pushUniqueTp = (target: number[], nums: number[]) => {
      nums.forEach((n) => {
        if (!target.includes(n)) target.push(n);
      });
    };

    pushUniqueTp(tpTerbaik, resolveTpIndicesFromCell(tpBest1Str, studentTps, stMaxTp));
    pushUniqueTp(tpTerbaik, resolveTpIndicesFromCell(tpBest2Str, studentTps, stMaxTp));
    if (tpTerbaik.length === 0 && legacyBestStr) {
      pushUniqueTp(tpTerbaik, resolveTpIndicesFromCell(legacyBestStr, studentTps, stMaxTp));
    }

    let tpKurang: number[] = [];
    pushUniqueTp(tpKurang, resolveTpIndicesFromCell(tpWorst1Str, studentTps, stMaxTp));
    pushUniqueTp(tpKurang, resolveTpIndicesFromCell(tpWorst2Str, studentTps, stMaxTp));
    if (tpKurang.length === 0 && legacyWorstStr) {
      pushUniqueTp(tpKurang, resolveTpIndicesFromCell(legacyWorstStr, studentTps, stMaxTp));
    }

    // Pastikan tidak ada TP ganda antara Terbaik & Kurang
    tpKurang = tpKurang.filter((n) => !tpTerbaik.includes(n));

    const deskripsiManual =
      manualDescRaw && manualDescRaw !== '-' ? manualDescRaw : undefined;

    // Jika nilai diisi tetapi semua kolom TP & deskripsi manual masih kosong, beri saran TP otomatis sesuai KKTP
    if (
      nilaiAkhir !== '' &&
      tpTerbaik.length === 0 &&
      tpKurang.length === 0 &&
      !deskripsiManual &&
      !tpBest1Str &&
      !tpBest2Str &&
      !tpWorst1Str &&
      !tpWorst2Str
    ) {
      if (nilaiAkhir >= stAmbang + 10 || nilaiAkhir >= 88) {
        pushUniqueTp(
          tpTerbaik,
          [1, 2].filter((n) => n <= stMaxTp)
        );
      } else if (nilaiAkhir >= stAmbang) {
        pushUniqueTp(
          tpTerbaik,
          [1].filter((n) => n <= stMaxTp)
        );
        if (stMaxTp >= 3) tpKurang.push(3);
      } else {
        pushUniqueTp(
          tpTerbaik,
          [1].filter((n) => n <= stMaxTp)
        );
        pushUniqueTp(
          tpKurang,
          [2, 3].filter((n) => n <= stMaxTp)
        );
      }
    }

    parsedEdits[matched.id] = {
      nilaiAkhir,
      tpTerbaik,
      tpKurang,
      ...(deskripsiManual ? { deskripsiManual } : {}),
    };
    matchedCount += 1;
  });

  const summaryMessage = `Berhasil mengimpor ${matchedCount} dari ${students.length} murid.${
    unmatchedNames.length > 0
      ? ` (${unmatchedNames.length} baris tidak cocok dengan rombel ini)`
      : ''
  }`;

  return {
    matchedCount,
    totalRows: rawRows.length,
    unmatchedNames,
    parsedEdits,
    summaryMessage,
  };
}
