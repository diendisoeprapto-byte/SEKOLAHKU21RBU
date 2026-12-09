import * as XLSX from 'xlsx';
import { Student, Subject } from '../types';

export interface FinalGradeImportItem {
  studentId: string;
  nama: string;
  nisn: string;
  nilaiAkhir: number | '';
  tpTerbaik: number[];
  tpKurang: number[];
}

export interface FinalGradeImportResult {
  matchedCount: number;
  totalRows: number;
  unmatchedNames: string[];
  parsedEdits: Record<string, { nilaiAkhir: number | ''; tpTerbaik: number[]; tpKurang: number[] }>;
  summaryMessage: string;
}

/**
 * Unduh Template Excel untuk Input Nilai Akhir Rapor & Pilihan TP
 */
export function downloadFinalGradeTemplateXlsx(params: {
  students: Student[];
  subject: Subject;
  activeClass: string;
  activeYear: string;
  activeSemester: string;
  tpList: string[];
  adaptiveByStudentId?: Record<string, { isInklusi: boolean; jenisInklusi: string; ambangKktp: number; tps: string[] }>;
}): string {
  const { students, subject, activeClass, activeSemester, tpList, adaptiveByStudentId } = params;

  const rows = students.map((st, idx) => {
    const adapt = adaptiveByStudentId?.[st.id];
    const studentTps = adapt?.tps && adapt.tps.length > 0 ? adapt.tps : tpList;
    const statusKurikulum = adapt?.isInklusi
      ? `Inklusi (${adapt.jenisInklusi.split('(')[0].trim()}) • KKTP ${adapt.ambangKktp}`
      : `Reguler • KKTP ${subject.kktp || 75}`;

    return {
      No: idx + 1,
      NISN: st.nisn || '',
      Nama_Peserta_Didik: st.nama,
      Kelas: st.kelas || activeClass,
      Kurikulum_Siswa: statusKurikulum,
      Mata_Pelajaran: subject.name,
      Nilai_Akhir: '',
      Nomor_TP_Terbaik: '1, 2',
      Nomor_TP_Perlu_Bimbingan: '',
      Daftar_TP_Tersedia: studentTps.map((t, i) => `[TP ${i + 1}] ${t}`).join(' | '),
    };
  });

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(rows);

  ws['!cols'] = [
    { wch: 5 },  // No
    { wch: 14 }, // NISN
    { wch: 30 }, // Nama_Peserta_Didik
    { wch: 12 }, // Kelas
    { wch: 28 }, // Kurikulum_Siswa
    { wch: 32 }, // Mata_Pelajaran
    { wch: 14 }, // Nilai_Akhir
    { wch: 20 }, // Nomor_TP_Terbaik
    { wch: 26 }, // Nomor_TP_Perlu_Bimbingan
    { wch: 65 }, // Daftar_TP_Tersedia
  ];

  XLSX.utils.book_append_sheet(wb, ws, 'Nilai_Akhir_Rapor');

  // Petunjuk
  const petunjuk = [
    ['PETUNJUK IMPORT NILAI AKHIR RAPOR & PILIHAN TP (SERBU 21)'],
    ['1. Kolom "Nilai_Akhir" diisi angka rentang 0 s.d 100.'],
    ['2. Kolom "Nomor_TP_Terbaik" diisi nomor TP yang paling dikuasai (misal: "1", "1, 2", atau "2, 3").'],
    ['3. Kolom "Nomor_TP_Perlu_Bimbingan" diisi nomor TP yang membutuhkan bimbingan (misal: "3" atau dikosongkan jika semua tuntas).'],
    ['4. Siswa Inklusi (PDBK) memiliki daftar TP adaptif & ambang KKTP khusus pada kolom "Kurikulum_Siswa" & "Daftar_TP_Tersedia".'],
    ['5. Jangan mengubah atau menghapus kolom NISN dan Nama Peserta Didik agar data cocok dengan data siswa.'],
    ['6. Simpan file dalam format .xlsx lalu unggah kembali pada menu "Import Excel".'],
  ];
  const wsPetunjuk = XLSX.utils.aoa_to_sheet(petunjuk);
  XLSX.utils.book_append_sheet(wb, wsPetunjuk, 'Petunjuk');

  const safeSubject = subject.name.replace(/[\\/:*?"<>|]/g, '').slice(0, 20);
  const fileName = `Template_Nilai_Akhir_${activeClass.replace(/\s+/g, '_')}_${safeSubject}_${activeSemester.replace(/\s+/g, '_')}.xlsx`;
  XLSX.writeFile(wb, fileName);
  return fileName;
}

/**
 * Parsing berkas Excel Nilai Akhir dan mencocokkan ke daftar siswa rombel
 */
export async function parseFinalGradeExcel(params: {
  file: File;
  students: Student[];
  maxTpCount: number;
  adaptiveByStudentId?: Record<string, { ambangKktp: number; maxTpCount: number }>;
}): Promise<FinalGradeImportResult> {
  const { file, students, maxTpCount, adaptiveByStudentId } = params;
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array' });
  const sheetName = wb.SheetNames[0];
  const ws = wb.Sheets[sheetName];
  if (!ws) throw new Error('Berkas Excel kosong.');

  const rawRows = XLSX.utils.sheet_to_json<Record<string, any>>(ws, { defval: '' });
  if (rawRows.length === 0) throw new Error('Tidak ada data dalam lembar kerja.');

  const parsedEdits: Record<string, { nilaiAkhir: number | ''; tpTerbaik: number[]; tpKurang: number[] }> = {};
  const unmatchedNames: string[] = [];
  let matchedCount = 0;

  const parseNumberList = (raw: any, studentMaxTp: number): number[] => {
    if (!raw) return [];
    const str = String(raw).trim();
    if (!str) return [];
    // Mendukung pemisah koma, titik koma, spasi, atau strip
    const tokens = str.split(/[,;\s\/-]+/);
    const result: number[] = [];
    tokens.forEach((t) => {
      const num = parseInt(t.replace(/\D/g, ''), 10);
      if (num >= 1 && num <= Math.max(studentMaxTp, 12) && !result.includes(num)) {
        result.push(num);
      }
    });
    return result;
  };

  rawRows.forEach((row) => {
    const keys = Object.keys(row);
    const getVal = (pattern: RegExp): string => {
      const k = keys.find((key) => pattern.test(key.trim().toLowerCase()));
      return k ? String(row[k] || '').trim() : '';
    };

    const rowNisn = getVal(/nisn/);
    const rowNama = getVal(/nama/);
    const scoreStr = getVal(/nilai.*akhir|nilai|skor/);
    const tpBestStr = getVal(/tp.*terbaik|terbaik|tinggi/);
    const tpWorstStr = getVal(/tp.*kurang|kurang|bimbingan|perlu/);

    if (!rowNisn && !rowNama) return;

    // Cari siswa yang cocok
    const matched = students.find(
      (s) =>
        (rowNisn && s.nisn && s.nisn.trim() === rowNisn) ||
        (rowNama && s.nama.trim().toLowerCase() === rowNama.toLowerCase())
    );

    if (!matched) {
      if (rowNama) unmatchedNames.push(rowNama);
      return;
    }

    const stAdapt = adaptiveByStudentId?.[matched.id];
    const stMaxTp = stAdapt?.maxTpCount || maxTpCount;
    const stAmbang = stAdapt?.ambangKktp || 75;

    let nilaiAkhir: number | '' = '';
    if (scoreStr !== '') {
      const parsedNum = parseFloat(scoreStr.replace(',', '.'));
      if (!isNaN(parsedNum)) {
        nilaiAkhir = Math.max(0, Math.min(100, Math.round(parsedNum)));
      }
    }

    let tpTerbaik = parseNumberList(tpBestStr, stMaxTp);
    let tpKurang = parseNumberList(tpWorstStr, stMaxTp);

    // Otomatis bersihkan jika ada TP yang muncul di keduanya
    tpKurang = tpKurang.filter((n) => !tpTerbaik.includes(n));

    // Jika nilai sudah ada tetapi TP belum diisi, otomatis sarankan TP berdasarkan nilai & ambang KKTP siswa (Reguler/PDBK)
    if (nilaiAkhir !== '' && tpTerbaik.length === 0 && tpKurang.length === 0) {
      if (nilaiAkhir >= stAmbang + 10 || nilaiAkhir >= 88) {
        tpTerbaik = [1, 2].filter((n) => n <= stMaxTp);
      } else if (nilaiAkhir >= stAmbang) {
        tpTerbaik = [1].filter((n) => n <= stMaxTp);
        if (stMaxTp >= 3) tpKurang = [3];
      } else {
        tpTerbaik = [1].filter((n) => n <= stMaxTp);
        tpKurang = [2, 3].filter((n) => n <= stMaxTp);
      }
    }

    parsedEdits[matched.id] = {
      nilaiAkhir,
      tpTerbaik,
      tpKurang,
    };
    matchedCount += 1;
  });

  const summaryMessage = `Berhasil mengimpor ${matchedCount} dari ${students.length} siswa.${
    unmatchedNames.length > 0 ? ` (${unmatchedNames.length} baris tidak cocok dengan siswa rombel ini)` : ''
  }`;

  return {
    matchedCount,
    totalRows: rawRows.length,
    unmatchedNames,
    parsedEdits,
    summaryMessage,
  };
}
