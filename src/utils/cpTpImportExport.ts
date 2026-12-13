import * as XLSX from 'xlsx';
import { Subject } from '../types';
import {
  CLASSES_LIST,
  getStoredSubjectsByClass,
  saveStoredSubjectsForClass,
  syncSubjectsByClassPerGrade,
} from './storage';
import { getGradeNumberFromClass } from '../data/classCurriculumData';
import { pushAllDataToCloud } from './cloudSync';
import { IMMUTABLE_BUNDLE_IDS, safeWriteBundledDoc } from './immutableStorage';

export interface CpTpImportResult {
  totalRows: number;
  importedSubjectsCount: number;
  importedTpCount: number;
  affectedGrades: number[];
  summaryMessage: string;
}

/**
 * Mengunduh file Excel template CP dan TP resmi SERBU 21
 * Lengkap dengan data terisi saat ini sehingga guru/operator tinggal menyunting atau menambah TP.
 */
export function downloadCpTpTemplateXlsx(
  specificGrade?: number
): string {
  const allByClass = getStoredSubjectsByClass();
  const rows: Array<Record<string, any>> = [];

  const gradesToExport = specificGrade ? [specificGrade] : [1, 2, 3, 4, 5, 6];

  gradesToExport.forEach((grade) => {
    const sampleClass = `Kelas ${grade}A`;
    // Ambil daftar mapel untuk jenjang ini
    const candidateClass =
      CLASSES_LIST.find((c) => getGradeNumberFromClass(c) === grade && allByClass[c]) ||
      sampleClass;
    const subjects: Subject[] = allByClass[candidateClass] || [];

    subjects.forEach((sub, sIdx) => {
      const row: Record<string, any> = {
        'No': rows.length + 1,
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

  // Set lebar kolom agar mudah dibaca di Microsoft Excel
  ws['!cols'] = [
    { wch: 5 },  // No
    { wch: 14 }, // Jenjang_Kelas
    { wch: 14 }, // Kode_Mapel
    { wch: 32 }, // Nama_Mata_Pelajaran
    { wch: 12 }, // Kategori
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

  // Sheet Petunjuk
  const petunjukRows = [
    ['PETUNJUK PENGISIAN IMPORT CP DAN TP SERBU 21 (SDN RAWA BADAK UTARA 21)'],
    ['1. Kolom "Jenjang_Kelas" wajib diisi dengan format Kelas 1 s.d. Kelas 6 (misal: "Kelas 1", "Kelas 2", dst).'],
    ['2. Data CP & TP yang diimpor akan disinkronkan otomatis ke seluruh rombel paralel pada jenjang yang sama (misal 1A & 1B).'],
    ['3. Kolom "Capaian_Pembelajaran_CP" memuat narasi Capaian Pembelajaran Fase Kurikulum Merdeka.'],
    ['4. Kolom "TP_1" s.d. "TP_8" memuat butir Tujuan Pembelajaran yang akan tampil di Bank Soal, Penilaian Sumatif, dan e-Rapor.'],
    ['5. Untuk Seni dan Budaya, Anda dapat menentukan cabang spesifik pada Nama Mapel: Seni Musik, Seni Rupa, Seni Tari, atau Seni Teater.'],
    ['6. Simpan file dalam format .xlsx lalu unggah kembali melalui tombol "Import CP & TP".'],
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
 * Membaca dan mengurai berkas Excel (.xlsx / .xls) untuk import CP & TP
 */
export async function parseAndApplyCpTpExcel(
  file: File,
  currentNpsn?: string
): Promise<CpTpImportResult> {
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

  const allByClass = getStoredSubjectsByClass();
  const affectedGradesSet = new Set<number>();
  let importedSubjectsCount = 0;
  let importedTpCount = 0;

  // Kelompokkan per jenjang
  const groupedByGrade: Record<number, Array<{
    code: string;
    name: string;
    kategori: 'umum' | 'agama' | 'muatan_lokal';
    kktp: number;
    description: string;
    tujuanPembelajaran: string[];
  }>> = {};

  rawRows.forEach((row) => {
    // Normalisasi kunci kolom
    const keys = Object.keys(row);
    const getVal = (pattern: RegExp): string => {
      const k = keys.find((key) => pattern.test(key.trim().toLowerCase()));
      return k ? String(row[k] || '').trim() : '';
    };

    const kelasStr = getVal(/kelas|jenjang|tingkat|rombel/);
    const gradeNum = getGradeNumberFromClass(kelasStr || 'Kelas 6');
    const namaMapel = getVal(/nama.*mapel|mata.*pelajaran|mapel/);
    const kodeMapel = getVal(/kode.*mapel|kode/);
    const cpText = getVal(/capaian|deskripsi.*cp|cp/);
    const kktpVal = parseInt(getVal(/kktp|kkm|ambang/), 10) || 75;
    const kategoriStr = getVal(/kategori/).toLowerCase();
    const kategori: 'umum' | 'agama' | 'muatan_lokal' =
      kategoriStr.includes('agama')
        ? 'agama'
        : kategoriStr.includes('lokal') || kategoriStr.includes('plbj')
        ? 'muatan_lokal'
        : 'umum';

    if (!namaMapel) return;

    // Kumpulkan TP 1 s.d. TP 12
    const tps: string[] = [];
    keys.forEach((k) => {
      const kLow = k.trim().toLowerCase();
      if (/^tp[_\s\-]?\d+/.test(kLow) || /tujuan[_\s\-]?pembelajaran[_\s\-]?\d+/.test(kLow)) {
        const text = String(row[k] || '').trim();
        if (text) tps.push(text);
      }
    });

    if (!groupedByGrade[gradeNum]) {
      groupedByGrade[gradeNum] = [];
    }

    groupedByGrade[gradeNum].push({
      code: kodeMapel || namaMapel.slice(0, 4).toUpperCase(),
      name: namaMapel,
      kategori,
      kktp: kktpVal,
      description: cpText,
      tujuanPembelajaran: tps,
    });

    affectedGradesSet.add(gradeNum);
    importedSubjectsCount += 1;
    importedTpCount += tps.length;
  });

  if (importedSubjectsCount === 0) {
    throw new Error('Tidak ditemukan kolom Nama Mata Pelajaran / Jenjang Kelas yang valid pada Excel.');
  }

  // Terapkan ke state penyimpanan dan rombel paralel
  Object.entries(groupedByGrade).forEach(([gradeStr, importedList]) => {
    const grade = parseInt(gradeStr, 10);
    const sampleClass = `Kelas ${grade}A`;

    // Ambil mapel yang sudah ada untuk jenjang ini jika ada
    const existingList: Subject[] = allByClass[sampleClass] || [];
    const mergedList: Subject[] = [...existingList];

    importedList.forEach((imp, impIdx) => {
      const existingIdx = mergedList.findIndex(
        (s) =>
          s.name.toLowerCase() === imp.name.toLowerCase() ||
          (s.code && imp.code && s.code.toLowerCase() === imp.code.toLowerCase()) ||
          (s.name.includes('Seni dan Budaya') && imp.name.includes('Seni dan Budaya'))
      );

      if (existingIdx >= 0) {
        // Perbarui CP & TP mata pelajaran yang cocok
        const prev = mergedList[existingIdx];
        mergedList[existingIdx] = {
          ...prev,
          name: imp.name || prev.name,
          code: imp.code || prev.code,
          kktp: imp.kktp || prev.kktp,
          description: imp.description || prev.description,
          tujuanPembelajaran:
            imp.tujuanPembelajaran.length > 0 ? imp.tujuanPembelajaran : prev.tujuanPembelajaran,
        };
      } else {
        // Tambahkan sebagai mapel baru
        mergedList.push({
          id: `s_k${grade}_imp_${Date.now()}_${impIdx}`,
          code: imp.code,
          name: imp.name,
          kategori: imp.kategori,
          kktp: imp.kktp,
          kelas: sampleClass,
          description: imp.description,
          tujuanPembelajaran: imp.tujuanPembelajaran,
        });
      }
    });

    // Simpan untuk rombel ini dan sinkronkan ke rombel saudara
    saveStoredSubjectsForClass(sampleClass, mergedList);
  });

  const syncedByClass = syncSubjectsByClassPerGrade();
  try {
    void safeWriteBundledDoc({
      bundleId: IMMUTABLE_BUNDLE_IDS.CP_TP,
      npsn: currentNpsn,
      guardNonEmptyTarget: syncedByClass,
      payload: {
        subjectsByClass: syncedByClass,
        updatedAt: new Date().toISOString(),
      },
      merge: true,
    });
    pushAllDataToCloud({ subjectsByClass: syncedByClass });
  } catch {
    // Non-blocking cloud push
  }

  const affectedGrades = Array.from(affectedGradesSet).sort((a, b) => a - b);
  const summaryMessage = `Berhasil mengimpor ${importedSubjectsCount} mata pelajaran & ${importedTpCount} butir TP pada Jenjang: Kelas ${affectedGrades.join(', ')}! Tersinkron otomatis ke seluruh rombel paralel.`;

  return {
    totalRows: rawRows.length,
    importedSubjectsCount,
    importedTpCount,
    affectedGrades,
    summaryMessage,
  };
}
