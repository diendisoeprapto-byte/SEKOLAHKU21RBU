import * as XLSX from 'xlsx';
import { Subject } from '../types';
import {
  CLASSES_LIST,
  getActiveFilters,
  getStoredSubjectsByClass,
  getStoredSubjectsForClass,
  saveStoredSubjectsForClass,
  syncSubjectsByClassPerGrade,
} from './storage';
import { getBlankSubjectsForGrade, getDefaultSubjectsForGrade, getGradeNumberFromClass } from '../data/classCurriculumData';
import { saveBatchCpTpRegulerToCloud } from './cpTpRegulerFirestore';
import { isDefaultInitialTerm, normalizeSemesterLabel } from './semesterUtils';
import {
  deduplicateAndNormalizeSubjectList,
  findCanonicalSubjectMeta,
  findMatchingSubjectIndex,
  isShortCodeLikeSubjectName,
  normalizeSubjectName,
} from './subjectNormalization';

export interface CpTpImportResult {
  totalRows: number;
  importedSubjectsCount: number;
  importedTpCount: number;
  affectedGrades: number[];
  summaryMessage: string;
}

function cleanExcelHeader(key: string): string {
  return String(key || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function getRowField(
  row: Record<string, any>,
  exactKeys: string[],
  includePatterns: RegExp[],
  excludePatterns: RegExp[] = []
): string {
  const keys = Object.keys(row);
  for (const exact of exactKeys) {
    const found = keys.find((k) => cleanExcelHeader(k) === exact);
    if (found && String(row[found] ?? '').trim() !== '') {
      return String(row[found]).trim();
    }
  }
  for (const pattern of includePatterns) {
    const found = keys.find((k) => {
      const cleaned = cleanExcelHeader(k);
      if (excludePatterns.some((ex) => ex.test(cleaned))) return false;
      return pattern.test(cleaned);
    });
    if (found && String(row[found] ?? '').trim() !== '') {
      return String(row[found]).trim();
    }
  }
  return '';
}

/**
 * Mengunduh file Excel template CP dan TP resmi SERBU 21
 * Lengkap dengan data terisi saat ini sehingga guru/operator tinggal menyunting atau menambah TP.
 */
export function downloadCpTpTemplateXlsx(
  specificGrade?: number,
  activeYear?: string,
  activeSemester?: string
): string {
  const filters = getActiveFilters();
  const targetYear = activeYear || filters.year;
  const targetSem = normalizeSemesterLabel(activeSemester || filters.semester);
  const allByClass = getStoredSubjectsByClass(targetYear, targetSem);
  const rows: Array<Record<string, any>> = [];

  const gradesToExport = specificGrade ? [specificGrade] : [1, 2, 3, 4, 5, 6];

  gradesToExport.forEach((grade) => {
    const sampleClass = `Kelas ${grade}A`;
    const candidateClass =
      CLASSES_LIST.find((c) => getGradeNumberFromClass(c) === grade && allByClass[c]) ||
      sampleClass;
    const subjects: Subject[] = getStoredSubjectsForClass(candidateClass, targetYear, targetSem);

    subjects.forEach((sub, sIdx) => {
      const row: Record<string, any> = {
        'No': rows.length + 1,
        'Tahun_Ajaran': sub.tahun_ajaran || targetYear || '2026/2027',
        'Semester': sub.semester || targetSem,
        'Jenjang_Kelas': `Kelas ${grade}`,
        'Kode_Mapel': sub.code || `MAPEL-${grade}-${sIdx + 1}`,
        'Nama_Mata_Pelajaran': sub.name,
        'Kategori': sub.kategori || 'umum',
        'KKTP': sub.kktp || 75,
        'Capaian_Pembelajaran_CP': sub.description || '',
      };

      const tps = Array.isArray(sub.tujuanPembelajaran) ? sub.tujuanPembelajaran : [];
      const maxTpExport = Math.max(tps.length, 6);
      for (let i = 0; i < maxTpExport; i++) {
        row[`TP_${i + 1}`] = tps[i] || '';
      }

      rows.push(row);
    });
  });

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(rows);

  ws['!cols'] = [
    { wch: 5 },  // No
    { wch: 14 }, // Tahun_Ajaran
    { wch: 14 }, // Jenjang_Kelas
    { wch: 14 }, // Kode_Mapel
    { wch: 38 }, // Nama_Mata_Pelajaran
    { wch: 14 }, // Kategori
    { wch: 8 },  // KKTP
    { wch: 55 }, // Capaian_Pembelajaran_CP
    { wch: 38 }, // TP_1
    { wch: 38 }, // TP_2
    { wch: 38 }, // TP_3
    { wch: 38 }, // TP_4
    { wch: 38 }, // TP_5
    { wch: 38 }, // TP_6
  ];

  XLSX.utils.book_append_sheet(wb, ws, 'Template_CP_TP');

  const petunjukRows = [
    ['PETUNJUK PENGISIAN IMPORT CP DAN TP SERBU 21 (SDN RAWA BADAK UTARA 21)'],
    ['1. Kolom "Tahun_Ajaran" memuat tahun ajaran aktif (misal: "2026/2027"). Kapasitas hingga 500 CP & TP per tahun ajaran.'],
    ['2. Kolom "Jenjang_Kelas" wajib diisi dengan format Kelas 1 s.d. Kelas 6 (misal: "Kelas 1", "Kelas 2", dst).'],
    ['3. Kolom "Nama_Mata_Pelajaran" adalah identitas utama mata pelajaran; "Kode_Mapel" hanya disimpan sebagai metadata kode.'],
    ['4. Data CP & TP yang diimpor akan dipetakan ke Master Mapel SERBU 21 dan disinkronkan ke seluruh rombel paralel pada jenjang yang sama (misal 1A & 1B).'],
    ['5. Kolom "Capaian_Pembelajaran_CP" memuat narasi Capaian Pembelajaran Fase Kurikulum Merdeka.'],
    ['6. Kolom "TP_1" s.d. "TP_12" memuat butir Tujuan Pembelajaran yang akan tampil di Bank Soal, Penilaian Sumatif, dan e-Rapor.'],
    ['7. Untuk Seni dan Budaya, Anda dapat menentukan cabang spesifik pada Nama Mapel: Seni Musik, Seni Rupa, Seni Tari, atau Seni Teater.'],
    ['8. Simpan file dalam format .xlsx lalu unggah kembali melalui tombol "Import CP & TP".'],
  ];
  const wsPetunjuk = XLSX.utils.aoa_to_sheet(petunjukRows);
  XLSX.utils.book_append_sheet(wb, wsPetunjuk, 'Petunjuk');

  const fileName = specificGrade
    ? `Template_CP_TP_Kelas_${specificGrade}_SERBU21.xlsx`
    : `Template_Import_CP_TP_Semua_Jenjang_SERBU21.xlsx`;
  XLSX.writeFile(wb, fileName);
  return fileName;
}

/**
 * Membaca dan mengurai berkas Excel (.xlsx / .xls) untuk import CP & TP Reguler
 * Memetakan baris ke Master Mata Pelajaran resmi SERBU 21 via upsert tanpa membuat mapel baru dari Kode_Mapel.
 */
export async function parseAndApplyCpTpExcel(
  file: File,
  currentNpsn?: string,
  activeYear?: string,
  activeSemester?: string
): Promise<CpTpImportResult> {
  const filters = getActiveFilters();
  const targetYear = activeYear || filters.year || '2026/2027';
  const targetSem = normalizeSemesterLabel(activeSemester || filters.semester);

  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array' });
  const sheetName = wb.SheetNames[0];
  const ws = wb.Sheets[sheetName];
  if (!ws) {
    throw new Error('Lembar kerja Excel kosong atau tidak terbaca.');
  }

  const rawRows = XLSX.utils.sheet_to_json<Record<string, any>>(ws, { defval: '' });
  if (rawRows.length === 0) {
    throw new Error('Tidak ada baris data yang ditemukan pada file Excel.');
  }

  const allByClass = getStoredSubjectsByClass(targetYear, targetSem);
  const affectedGradesSet = new Set<number>();
  let importedSubjectsCount = 0;
  let importedTpCount = 0;

  const groupedByGrade: Record<number, Array<{
    code: string;
    name: string;
    kategori: 'umum' | 'agama' | 'muatan_lokal';
    kktp: number;
    description: string;
    tujuanPembelajaran: string[];
    tahun_ajaran: string;
  }>> = {};

  rawRows.forEach((row) => {
    const keys = Object.keys(row);

    const rawTahun = getRowField(
      row,
      ['tahun_ajaran', 'tahun_pelajaran', 'thn_ajaran', 'tahun', 'ta'],
      [/tahun.*ajaran|tahun.*pelajaran/]
    );
    const tahunAjaran = rawTahun || targetYear;

    const kelasStr = getRowField(
      row,
      ['jenjang_kelas', 'kelas', 'tingkat', 'rombel', 'kelas_fase'],
      [/jenjang_kelas|kelas|tingkat|rombel/]
    );
    const gradeNum = getGradeNumberFromClass(kelasStr || 'Kelas 6');

    // Prioritaskan Nama_Mata_Pelajaran dan JANGAN pernah mengambil kolom Kode_Mapel sebagai nama
    const rawNamaMapel = getRowField(
      row,
      ['nama_mata_pelajaran', 'nama_mapel', 'mata_pelajaran', 'nama_pelajaran', 'mapel'],
      [/nama.*mapel|mata.*pelajaran/, /^mapel$/],
      [/^kode/]
    );
    const rawKodeMapel = getRowField(
      row,
      ['kode_mapel', 'kode_mata_pelajaran', 'kode'],
      [/kode.*mapel|kode.*mata.*pelajaran/],
      [/kode_cp|kode_tp/]
    );

    const sampleClass = `Kelas ${gradeNum}A`;
    const activeGradeSubjects = getStoredSubjectsForClass(sampleClass, targetYear, targetSem);

    let resolvedName = '';
    if (rawNamaMapel) {
      const normalized = normalizeSubjectName(rawNamaMapel, rawKodeMapel, activeGradeSubjects);
      if (isShortCodeLikeSubjectName(normalized) && !findCanonicalSubjectMeta(rawNamaMapel, rawKodeMapel)) {
        return;
      }
      resolvedName = normalized;
    } else if (rawKodeMapel) {
      const metaFromCode = findCanonicalSubjectMeta(undefined, rawKodeMapel);
      if (!metaFromCode) return;
      resolvedName = normalizeSubjectName(metaFromCode.canonicalName, rawKodeMapel, activeGradeSubjects);
    }

    if (!resolvedName) return;

    const cpText = getRowField(
      row,
      ['capaian_pembelajaran_cp', 'capaian_pembelajaran', 'deskripsi_cp', 'cp'],
      [/capaian|deskripsi_cp/],
      [/kode_cp/]
    );
    const kktpRaw = parseInt(
      getRowField(row, ['kktp', 'ambang_kktp', 'kkm'], [/kktp|kkm|ambang/]),
      10
    );
    const kktpVal = Number.isFinite(kktpRaw) && kktpRaw >= 40 && kktpRaw <= 100 ? kktpRaw : 75;

    const canonicalMeta = findCanonicalSubjectMeta(resolvedName, rawKodeMapel);
    const kategoriStr = getRowField(row, ['kategori'], [/kategori/]).toLowerCase();
    const kategori: 'umum' | 'agama' | 'muatan_lokal' =
      canonicalMeta?.kategori ||
      (kategoriStr.includes('agama')
        ? 'agama'
        : kategoriStr.includes('lokal') || kategoriStr.includes('plbj')
        ? 'muatan_lokal'
        : 'umum');

    // Kumpulkan TP 1 s.d. TP N secara berurutan
    const tpEntries: Array<{ idx: number; text: string }> = [];
    keys.forEach((k) => {
      const kClean = cleanExcelHeader(k);
      const match =
        kClean.match(/^tp_?(\d+)$/) ||
        kClean.match(/^tujuan_pembelajaran_?(\d+)$/);
      if (match) {
        const text = String(row[k] || '').trim();
        if (text) {
          tpEntries.push({ idx: parseInt(match[1], 10) || 0, text });
        }
      }
    });
    tpEntries.sort((a, b) => a.idx - b.idx);
    const tps = tpEntries.map((item) => item.text);

    if (!groupedByGrade[gradeNum]) {
      groupedByGrade[gradeNum] = [];
    }

    groupedByGrade[gradeNum].push({
      code: rawKodeMapel || (canonicalMeta ? `${canonicalMeta.baseCode}-${gradeNum}` : ''),
      name: resolvedName,
      kategori,
      kktp: kktpVal,
      description: cpText,
      tujuanPembelajaran: tps,
      tahun_ajaran: tahunAjaran,
    });

    affectedGradesSet.add(gradeNum);
    importedSubjectsCount += 1;
    importedTpCount += tps.length;
  });

  if (importedSubjectsCount === 0) {
    throw new Error('Tidak ditemukan kolom Nama_Mata_Pelajaran / Jenjang_Kelas yang valid pada Excel.');
  }

  // Terapkan upsert ke Master Mapel per jenjang dan bersihkan duplikat kode mapel
  Object.entries(groupedByGrade).forEach(([gradeStr, importedList]) => {
    const grade = parseInt(gradeStr, 10);
    const sampleClass = `Kelas ${grade}A`;
    const defaultList = isDefaultInitialTerm(targetYear, targetSem)
      ? getDefaultSubjectsForGrade(grade, sampleClass)
      : getBlankSubjectsForGrade(grade, sampleClass, targetYear, targetSem);
    const rawExisting: Subject[] =
      Array.isArray(allByClass[sampleClass]) && allByClass[sampleClass].length > 0
        ? allByClass[sampleClass]
        : defaultList;

    const mergedList: Subject[] = deduplicateAndNormalizeSubjectList(
      rawExisting,
      grade,
      defaultList
    );

    importedList.forEach((imp, impIdx) => {
      const existingIdx = findMatchingSubjectIndex(mergedList, imp.name, imp.code);

      if (existingIdx >= 0) {
        const prev = mergedList[existingIdx];
        const canonicalName = normalizeSubjectName(imp.name, imp.code, mergedList);
        mergedList[existingIdx] = {
          ...prev,
          tahun_ajaran: targetYear,
          semester: targetSem,
          name: canonicalName || prev.name,
          // Kode_Mapel hanya metadata kode, tidak mengubah nama mapel
          code: imp.code || prev.code,
          kktp: imp.kktp || prev.kktp,
          description: imp.description || prev.description,
          tujuanPembelajaran:
            imp.tujuanPembelajaran.length > 0 ? imp.tujuanPembelajaran : prev.tujuanPembelajaran,
        };
      } else {
        // Jangan buat mapel baru apabila namanya masih berbentuk kode singkat
        if (isShortCodeLikeSubjectName(imp.name) && !findCanonicalSubjectMeta(imp.name, imp.code)) {
          return;
        }
        const canonicalMeta = findCanonicalSubjectMeta(imp.name, imp.code);
        mergedList.push({
          id: `s_k${grade}_imp_${Date.now()}_${impIdx}`,
          code: imp.code || (canonicalMeta ? `${canonicalMeta.baseCode}-${grade}` : `MAPEL-${grade}`),
          name: normalizeSubjectName(imp.name, imp.code, mergedList),
          kategori: imp.kategori,
          ...(canonicalMeta?.agamaKhusus ? { agamaKhusus: canonicalMeta.agamaKhusus } : {}),
          kktp: imp.kktp,
          kelas: sampleClass,
          description: imp.description,
          tujuanPembelajaran: imp.tujuanPembelajaran,
          tahun_ajaran: targetYear,
          semester: targetSem,
        });
      }
    });

    const finalCleanList = deduplicateAndNormalizeSubjectList(mergedList, grade, defaultList);
    saveStoredSubjectsForClass(sampleClass, finalCleanList, targetYear, targetSem);
  });

  const affectedGrades = Array.from(affectedGradesSet).sort((a, b) => a - b);
  const syncedByClass = syncSubjectsByClassPerGrade(undefined, targetYear, targetSem);
  await saveBatchCpTpRegulerToCloud({
    subjectsByClass: syncedByClass,
    affectedGrades,
    year: targetYear,
    semester: targetSem,
    updatedBy: 'Impor Excel CP & TP',
    npsn: currentNpsn,
  });

  const summaryMessage = `Berhasil mengimpor & memetakan ${importedSubjectsCount} mata pelajaran (${importedTpCount} butir TP) pada Jenjang: Kelas ${affectedGrades.join(', ')} ke Master Mapel SERBU 21!`;

  return {
    totalRows: rawRows.length,
    importedSubjectsCount,
    importedTpCount,
    affectedGrades,
    summaryMessage,
  };
}
