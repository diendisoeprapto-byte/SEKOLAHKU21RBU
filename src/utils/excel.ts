import * as XLSX from 'xlsx';
import { Student, Teacher, isSiswaInklusi } from '../types';
import { getLocalTodayStr } from './dateUtils';
import {
  cleanNomorKepegawaian,
  getTeacherTmtRaw,
  normalizeTmtToIso,
  sortByJabatanHierarchy,
} from './teacherSync';

/**
 * Otomatis menghasilkan username login unik berbasis nama lengkap
 * Contoh: 'Hj. Siti Aminah, S.Pd.' -> 'siti.aminah'
 *         'Daniel Christian Siregar' -> 'daniel.siregar'
 */
export const generateAccountUsername = (
  fullName: string,
  fallbackId?: string,
  existingUsernames?: Set<string>
): string => {
  if (!fullName || !fullName.trim()) {
    return fallbackId ? String(fallbackId).trim().toLowerCase() : `user_${Date.now().toString().slice(-4)}`;
  }

  // Bersihkan gelar akademik, keagamaan, dan kehormatan umum di Indonesia
  const clean = fullName
    .replace(/\b(Hj\.|H\.|Dr\.|Drs\.|Dra\.|Prof\.|K\.H\.|Ustadz|Ir\.)\b/gi, '')
    .replace(/\b(S\.Pd\.|M\.Pd\.|S\.Pd\.I|M\.Pd\.I|S\.Ag\.|M\.Ag\.|S\.T\.|M\.T\.|S\.Kom\.|M\.Kom\.|S\.Si\.|M\.Si\.|S\.Sos\.|M\.Sos\.|S\.E\.|M\.M\.|S\.H\.|M\.H\.|Gr\.)\b/gi, '')
    .replace(/[,\.]/g, ' ')
    .trim();

  const words = clean
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, '')
    .split(/\s+/)
    .filter(Boolean);

  let base = '';
  if (words.length === 0) {
    base = fallbackId ? String(fallbackId).trim().toLowerCase() : `user_${Date.now().toString().slice(-4)}`;
  } else if (words.length === 1) {
    base = words[0];
  } else {
    base = `${words[0]}.${words[words.length - 1]}`;
  }

  let candidate = base;
  if (existingUsernames && existingUsernames.has(candidate)) {
    if (fallbackId && String(fallbackId).trim().length >= 3) {
      candidate = `${base}.${String(fallbackId).trim().slice(-4)}`;
    }
    let counter = 1;
    while (existingUsernames.has(candidate)) {
      candidate = `${base}${counter}`;
      counter++;
    }
  }

  if (existingUsernames) {
    existingUsernames.add(candidate);
  }

  return candidate;
};

/**
 * Otomatis menghasilkan password default akun jika tidak diisi di Excel
 */
export const generateAccountPassword = (fallbackId?: string): string => {
  return '123';
};

/**
 * Menormalkan penamaan kelas dari berbagai format (misal '6A', '6 A', 'VI A', 'VI-A', 'Kelas 6A')
 * agar selalu cocok dengan standar kelas di sistem ('Kelas 1A' - 'Kelas 6B')
 */
export const normalizeClassName = (raw: any, defaultClass: string = 'Kelas 6A'): string => {
  if (!raw) return defaultClass;
  const str = String(raw).trim();
  if (!str) return defaultClass;

  const validClasses = [
    'Kelas 1A', 'Kelas 1B',
    'Kelas 2A', 'Kelas 2B',
    'Kelas 3A', 'Kelas 3B',
    'Kelas 4A', 'Kelas 4B',
    'Kelas 5A', 'Kelas 5B',
    'Kelas 6A', 'Kelas 6B', 'Kelas 6C', 'Kelas 6D', 'Kelas 6E', 'Kelas 6F',
  ];

  if (validClasses.includes(str)) return str;

  const upper = str.toUpperCase().replace(/\s+/g, ' ');

  // Roman numerals mapping
  const romanMap: Record<string, string> = {
    'VI': '6',
    'V': '5',
    'IV': '4',
    'III': '3',
    'II': '2',
    'I': '1'
  };

  const defaultSection = defaultClass.toUpperCase().includes('B') ? 'B' : 'A';

  // Strip prefixes like "KELAS", "KLS", "ROMBEL", "ROMBONGAN BELAJAR"
  const cleaned = upper.replace(/^(KELAS|KLS|ROMBEL|ROMBONGAN BELAJAR|TINGKAT)\s*/i, '').trim();

  // Pattern 1: Roman numeral with optional section, e.g. "VI A", "VI-C", "VID", "VI"
  const romanMatch = cleaned.match(/^(VI|V|IV|III|II|I)[\s\-_.]*([A-F])?$/i);
  if (romanMatch) {
    const grade = romanMap[romanMatch[1].toUpperCase()];
    const section = (romanMatch[2] || defaultSection).toUpperCase();
    return `Kelas ${grade}${section}`;
  }

  // Pattern 2: Digits with optional section, e.g. "6A", "6 C", "6-D", "6.B", "6"
  const digitMatch = cleaned.match(/^([1-6])[\s\-_.]*([A-F])?$/i);
  if (digitMatch) {
    const grade = digitMatch[1];
    const section = (digitMatch[2] || defaultSection).toUpperCase();
    return `Kelas ${grade}${section}`;
  }

  // Pattern 3: Any digit 1-6 found in string
  const anyDigit = upper.match(/[1-6]/);
  const anySection = upper.match(/\b([A-F])\b/) || upper.match(/([A-F])$/);
  if (anyDigit) {
    const grade = anyDigit[0];
    const section = anySection ? anySection[1] : defaultSection;
    return `Kelas ${grade}${section}`;
  }

  return defaultClass;
};

/**
 * Format tanggal lahir ke YYYY-MM-DD dari berbagai format (Excel serial number, DD/MM/YYYY, Date)
 */
export const formatDateValue = (rawDate: any): string => {
  if (!rawDate) return '2014-01-01';

  if (rawDate instanceof Date && !isNaN(rawDate.getTime())) {
    return rawDate.toISOString().split('T')[0];
  }

  // Excel serial number (e.g. 41771 -> 2014-05-12)
  if (typeof rawDate === 'number' && rawDate > 10000 && rawDate < 60000) {
    const jsDate = new Date(Math.round((rawDate - 25569) * 86400 * 1000));
    if (!isNaN(jsDate.getTime())) {
      return jsDate.toISOString().split('T')[0];
    }
  }

  const str = String(rawDate).trim();
  if (!str) return '2014-01-01';

  // YYYY-MM-DD
  if (/^\d{4}-\d{1,2}-\d{1,2}$/.test(str)) {
    const [y, m, d] = str.split('-');
    return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  }

  // DD/MM/YYYY or DD-MM-YYYY or DD.MM.YYYY
  const dmyMatch = str.match(/^(\d{1,2})[\/\-\.](\d{1,2})[\/\-\.](\d{4})$/);
  if (dmyMatch) {
    const [, d, m, y] = dmyMatch;
    return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  }

  const parsed = new Date(str);
  if (!isNaN(parsed.getTime()) && parsed.getFullYear() > 1990 && parsed.getFullYear() < 2035) {
    return parsed.toISOString().split('T')[0];
  }

  return '2014-01-01';
};

export interface ParsedStudentImportRow {
  nama: string;
  nis: string;
  nisn: string;
  kelas: string;
  hasExplicitKelas: boolean;
  agama?: Student['agama'];
  jenisKelamin?: 'L' | 'P';
  tempatLahir?: string;
  tanggalLahir?: string;
  nik?: string;
  kebutuhanKhusus?: string;
  learningStatus?: 'reguler' | 'inklusi';
  namaAyah?: string;
  namaIbu?: string;
  namaWali?: string;
  noTelpOrtu?: string;
  alamat?: string;
  tahunPelajaran?: string;
  username?: string;
  password?: string;
  barcodeId?: string;
  fotoUrl?: string;
}

export interface StudentImportUpsertResult {
  newStudents: Student[];
  affectedStudents: Student[];
  mergedStudents: Student[];
  count: number;
  updatedCount: number;
  insertedCount: number;
  importedClasses: string[];
}

const normalizePersonKey = (val?: string): string =>
  String(val || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');

const normalizeCodeKey = (val?: string): string => {
  const s = String(val || '').trim();
  if (!s || s === '-') return '';
  return s.toLowerCase();
};

const formatOptionalDateValue = (rawDate: any): string => {
  if (rawDate === undefined || rawDate === null || String(rawDate).trim() === '') return '';
  return formatDateValue(rawDate);
};

export const mergeImportedStudentsUpsert = (
  parsedRows: ParsedStudentImportRow[],
  currentStudents: Student[],
  defaultYear: string = '2026/2027'
): StudentImportUpsertResult => {
  const mergedList: Student[] = currentStudents.map((s) => ({ ...s }));
  const byNisn = new Map<string, number>();
  const byNis = new Map<string, number>();
  const byNameClass = new Map<string, number>();

  const registerStudentIndex = (student: Student, index: number) => {
    const nisnKey = normalizeCodeKey(student.nisn);
    if (nisnKey) byNisn.set(nisnKey, index);

    const nisKey = normalizeCodeKey(student.nis);
    if (nisKey) byNis.set(nisKey, index);

    const nipdKey = normalizeCodeKey(student.nipd);
    if (nipdKey) byNis.set(nipdKey, index);

    const nameKey = normalizePersonKey(student.nama);
    const classKey = normalizeClassName(student.kelas, student.kelas || 'Kelas 6A').toLowerCase();
    if (nameKey && classKey) {
      byNameClass.set(`${nameKey}|${classKey}`, index);
    }
  };

  mergedList.forEach((s, idx) => registerStudentIndex(s, idx));

  const existingUsernames = new Set<string>(
    mergedList.map((s) => (s.username || '').trim().toLowerCase()).filter(Boolean)
  );
  const affectedMap = new Map<string, Student>();
  const updatedIds = new Set<string>();
  const insertedIds = new Set<string>();
  const detectedClasses = new Set<string>();

  parsedRows.forEach((row, rowIdx) => {
    const nisnKey = normalizeCodeKey(row.nisn);
    const nisKey = normalizeCodeKey(row.nis);
    const nameClassKey = `${normalizePersonKey(row.nama)}|${row.kelas.toLowerCase()}`;

    let matchedIdx: number | undefined;
    if (nisnKey && byNisn.has(nisnKey)) {
      matchedIdx = byNisn.get(nisnKey);
    } else if (nisKey && byNis.has(nisKey)) {
      matchedIdx = byNis.get(nisKey);
    } else if (row.nama && byNameClass.has(nameClassKey)) {
      matchedIdx = byNameClass.get(nameClassKey);
    }

    if (matchedIdx !== undefined) {
      const existing = mergedList[matchedIdx];
      const nextKelas = row.hasExplicitKelas ? row.kelas : existing.kelas;
      const nextLearningStatus =
        row.learningStatus ??
        existing.learningStatus ??
        (row.kebutuhanKhusus &&
        !row.kebutuhanKhusus.toLowerCase().includes('tidak ada') &&
        row.kebutuhanKhusus.toLowerCase() !== 'reguler'
          ? 'inklusi'
          : 'reguler');

      const nextKebutuhanKhusus =
        row.kebutuhanKhusus !== undefined
          ? row.kebutuhanKhusus
          : nextLearningStatus === 'reguler'
          ? 'Tidak Ada (Reguler)'
          : existing.kebutuhanKhusus || 'Berkebutuhan Khusus (Inklusi / PDBK)';

      const nextNis = row.nis || existing.nis || existing.nipd || '';
      const nextNisn = row.nisn || existing.nisn || '';

      const updatedStudent: Student = {
        ...existing,
        id: existing.id,
        barcodeId: row.barcodeId || existing.barcodeId,
        nama: row.nama || existing.nama,
        nis: nextNis,
        nipd: row.nis ? row.nis : existing.nipd || nextNis,
        nisn: nextNisn,
        jenisKelamin: row.jenisKelamin || existing.jenisKelamin || 'L',
        tempatLahir: row.tempatLahir || existing.tempatLahir || 'Jakarta',
        tanggalLahir: row.tanggalLahir || existing.tanggalLahir || '2014-01-01',
        nik: row.nik || existing.nik || '',
        kebutuhanKhusus: nextKebutuhanKhusus,
        learningStatus: nextLearningStatus,
        namaAyah: row.namaAyah || existing.namaAyah || '-',
        namaIbu: row.namaIbu || existing.namaIbu || '-',
        namaWali: row.namaWali ?? existing.namaWali ?? '',
        noTelpOrtu: row.noTelpOrtu || existing.noTelpOrtu || '',
        alamat: row.alamat || existing.alamat || 'Jakarta Utara',
        agama: row.agama || existing.agama || 'Islam',
        kelas: nextKelas,
        tahunPelajaran: row.tahunPelajaran || existing.tahunPelajaran || defaultYear,
        username: row.username ? row.username.toLowerCase() : existing.username,
        password: row.password || existing.password,
        fotoUrl: row.fotoUrl || existing.fotoUrl,
      };

      mergedList[matchedIdx] = updatedStudent;
      registerStudentIndex(updatedStudent, matchedIdx);
      affectedMap.set(updatedStudent.id, updatedStudent);
      detectedClasses.add(nextKelas);

      if (!insertedIds.has(updatedStudent.id)) {
        updatedIds.add(updatedStudent.id);
      }
    } else {
      const insertOrder = insertedIds.size;
      const generatedNisn =
        row.nisn || `013${Date.now().toString().slice(-7)}${String(insertOrder).padStart(2, '0')}`;
      const generatedNik = row.nik || `317201${Date.now().toString().slice(-10)}`;
      const classCode = row.kelas.replace(/\s+/g, '').replace('Kelas', '');
      const seq = String(mergedList.length + 1).padStart(3, '0');
      const barcodeId = row.barcodeId || `RBU21-${classCode}-${seq}`;
      const username = row.username
        ? row.username.toLowerCase()
        : generateAccountUsername(row.nama, row.nis || generatedNisn, existingUsernames);
      const password = row.password || generateAccountPassword(generatedNisn);
      const nextLearningStatus = row.learningStatus || 'reguler';
      const nextKebutuhanKhusus =
        row.kebutuhanKhusus ||
        (nextLearningStatus === 'inklusi'
          ? 'Berkebutuhan Khusus (Inklusi / PDBK)'
          : 'Tidak Ada (Reguler)');

      const newStudent: Student = {
        id: `std_${Date.now()}_${rowIdx}_${Math.random().toString(36).slice(2, 6)}`,
        barcodeId,
        nama: row.nama,
        jenisKelamin: row.jenisKelamin || 'L',
        tempatLahir: row.tempatLahir || 'Jakarta',
        tanggalLahir: row.tanggalLahir || '2014-01-01',
        nik: generatedNik,
        nis: row.nis,
        nipd: row.nis || '',
        nisn: generatedNisn,
        kebutuhanKhusus: nextKebutuhanKhusus,
        learningStatus: nextLearningStatus,
        namaAyah: row.namaAyah || '-',
        namaIbu: row.namaIbu || '-',
        namaWali: row.namaWali || '',
        noTelpOrtu: row.noTelpOrtu || '',
        alamat: row.alamat || 'Jakarta Utara',
        agama: row.agama || 'Islam',
        kelas: row.kelas,
        tahunPelajaran: row.tahunPelajaran || defaultYear,
        username,
        password,
        fotoUrl:
          row.fotoUrl ||
          'https://images.unsplash.com/photo-1539571696357-5a69c17a67c6?w=150',
      };

      const newIdx = mergedList.length;
      mergedList.push(newStudent);
      registerStudentIndex(newStudent, newIdx);
      affectedMap.set(newStudent.id, newStudent);
      insertedIds.add(newStudent.id);
      detectedClasses.add(row.kelas);
    }
  });

  const affectedStudents = Array.from(affectedMap.values());
  return {
    newStudents: affectedStudents,
    affectedStudents,
    mergedStudents: mergedList,
    count: parsedRows.length,
    updatedCount: updatedIds.size,
    insertedCount: insertedIds.size,
    importedClasses: Array.from(detectedClasses),
  };
};

/**
 * Mengimpor dan mem-parsing berkas Excel Siswa dengan deteksi header dinamis,
 * pemisahan kolom NIS & NISN, normalisasi kelas, dan mode timpa (upsert) anti-duplikat
 */
export const parseImportStudentsXLSX = (
  file: File,
  currentStudents: Student[],
  defaultClass: string = 'Kelas 6A',
  defaultYear: string = '2026/2027'
): Promise<StudentImportUpsertResult> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const arrayBuffer = e.target?.result as ArrayBuffer;
        if (!arrayBuffer) {
          resolve(mergeImportedStudentsUpsert([], currentStudents, defaultYear));
          return;
        }

        const wb = XLSX.read(arrayBuffer, { type: 'array', cellDates: true });
        if (!wb.SheetNames || wb.SheetNames.length === 0) {
          resolve(mergeImportedStudentsUpsert([], currentStudents, defaultYear));
          return;
        }

        const ws = wb.Sheets[wb.SheetNames[0]];
        const rawRows: any[][] = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });

        if (!rawRows || rawRows.length === 0) {
          resolve(mergeImportedStudentsUpsert([], currentStudents, defaultYear));
          return;
        }

        let headerRowIdx = 0;
        let foundHeader = false;

        for (let r = 0; r < Math.min(15, rawRows.length); r++) {
          const rowCells = rawRows[r].map((c) => String(c || '').toLowerCase().trim());
          const hasNama = rowCells.some((c) =>
            c.includes('nama') || c.includes('siswa') || c.includes('peserta') || c.includes('murid')
          );
          const hasIdentifier = rowCells.some((c) =>
            c.includes('nisn') || c.includes('nis') || c.includes('nik') || c.includes('kelamin') || c.includes('jk') || c.includes('kelas') || c.includes('rombel')
          );

          if (hasNama && hasIdentifier) {
            headerRowIdx = r;
            foundHeader = true;
            break;
          }
        }

        if (!foundHeader) {
          for (let r = 0; r < Math.min(15, rawRows.length); r++) {
            const rowCells = rawRows[r].map((c) => String(c || '').toLowerCase().trim());
            if (rowCells.some((c) => c.includes('nama'))) {
              headerRowIdx = r;
              foundHeader = true;
              break;
            }
          }
        }

        const headerRow = rawRows[headerRowIdx] || [];
        const normalizedHeaders = headerRow.map((h) =>
          String(h || '').toLowerCase().replace(/[^a-z0-9]/g, '')
        );

        const getRowVal = (rowDict: Record<string, any>, possibleKeys: string[]): string => {
          for (const k of possibleKeys) {
            const cleanKey = k.toLowerCase().replace(/[^a-z0-9]/g, '');
            if (rowDict[cleanKey] !== undefined && rowDict[cleanKey] !== null) {
              const val = String(rowDict[cleanKey]).trim();
              if (val) return val;
            }
          }
          return '';
        };

        const parsedRows: ParsedStudentImportRow[] = [];

        for (let r = headerRowIdx + 1; r < rawRows.length; r++) {
          const row = rawRows[r];
          if (!row || row.length === 0) continue;

          const rowDict: Record<string, any> = {};
          normalizedHeaders.forEach((key, colIdx) => {
            if (key) {
              rowDict[key] = row[colIdx];
            }
          });

          const nama = getRowVal(rowDict, [
            'namasiswa',
            'namapesertadidik',
            'namalengkap',
            'nama',
            'pesertadidik',
            'murid',
            'namamurid',
            'namalengkapsiswa',
          ]);

          if (!nama || nama.toLowerCase().includes('total') || nama.toLowerCase().includes('rekapitulasi')) {
            continue;
          }

          // Pisahkan NIS (Nomor Induk Murid) dan NISN secara akurat
          let rawNis = getRowVal(rowDict, [
            'nis',
            'nonis',
            'nomorinduk',
            'nomorindukmurid',
            'nomorinduksiswa',
            'noinduk',
            'nipd',
            'nonipd',
          ]);
          let rawNisn = getRowVal(rowDict, [
            'nisn',
            'nonisn',
            'nomorinduksiswanasional',
          ]);

          if (!rawNis && !rawNisn && rowDict['nisnisn']) {
            const combined = String(rowDict['nisnisn']).trim();
            if (combined.includes('/')) {
              const [partNis, partNisn] = combined.split('/').map((p) => p.trim());
              if (partNis && partNis !== '-') rawNis = partNis;
              if (partNisn && partNisn !== '-') rawNisn = partNisn;
            } else if (combined && combined !== '-') {
              rawNisn = combined;
            }
          }

          if (rawNis === '-') rawNis = '';
          if (rawNisn === '-') rawNisn = '';

          const rawAgama = getRowVal(rowDict, ['agama', 'religion']);
          const validAgama = ['Islam', 'Kristen', 'Katolik', 'Buddha', 'Hindu', 'Konghucu'];
          const matchedAgama = rawAgama
            ? (validAgama.find((a) => a.toLowerCase() === rawAgama.toLowerCase()) as Student['agama'] | undefined)
            : undefined;

          const rawJk = getRowVal(rowDict, [
            'jeniskelamin',
            'jeniskelaminlp',
            'jk',
            'lp',
            'sex',
            'gender',
            'kelamin',
          ]).toUpperCase();
          const jenisKelamin: 'L' | 'P' | undefined = rawJk
            ? rawJk.startsWith('P') || rawJk === 'PEREMPUAN' || rawJk === 'WANITA' || rawJk === 'W'
              ? 'P'
              : 'L'
            : undefined;

          const tempatLahir = getRowVal(rowDict, [
            'tempatlahir',
            'tempat',
            'tmplahir',
            'kotallahir',
          ]);

          const rawTglLahir =
            rowDict['tanggallahir'] ??
            rowDict['tanggallahiryyyymmdd'] ??
            rowDict['tgllahir'] ??
            rowDict['tgl'] ??
            rowDict['birthdate'] ??
            rowDict['tgllahirddmmyyyy'];
          const tanggalLahir = formatOptionalDateValue(rawTglLahir);

          const rawNik = getRowVal(rowDict, [
            'nik',
            'nonik',
            'noktp',
            'nomorindukkependudukan',
          ]);

          const rawKebutuhan = getRowVal(rowDict, [
            'kebutuhankhusus',
            'inklusi',
            'abk',
            'disabilitas',
            'kategoriinklusi',
            'jeniskebutuhankhusus',
          ]);
          const rawStatusLayanan = getRowVal(rowDict, [
            'statuslayanan',
            'statuslayananbelajar',
            'layananbelajar',
            'layanan',
            'jenislayanan',
          ]).toLowerCase();

          let learningStatus: 'reguler' | 'inklusi' | undefined;
          let kebutuhanKhusus: string | undefined;

          if (
            rawStatusLayanan.includes('inklusi') ||
            rawStatusLayanan.includes('mbk') ||
            rawStatusLayanan.includes('pdbk') ||
            rawStatusLayanan.includes('abk') ||
            rawStatusLayanan.includes('adaptif')
          ) {
            learningStatus = 'inklusi';
          } else if (rawStatusLayanan.includes('reguler')) {
            learningStatus = 'reguler';
          }

          if (rawKebutuhan) {
            const lowerKeb = rawKebutuhan.toLowerCase();
            const isExplicitInklusi =
              lowerKeb !== '-' &&
              lowerKeb !== 'tidak' &&
              lowerKeb !== 'tidak ada' &&
              lowerKeb !== 'reguler' &&
              !lowerKeb.includes('tidak ada (reguler)');
            if (isExplicitInklusi) {
              learningStatus = 'inklusi';
              kebutuhanKhusus = rawKebutuhan;
            } else {
              learningStatus = learningStatus || 'reguler';
              kebutuhanKhusus = 'Tidak Ada (Reguler)';
            }
          } else if (learningStatus === 'inklusi') {
            kebutuhanKhusus = 'Berkebutuhan Khusus (Inklusi / PDBK)';
          } else if (learningStatus === 'reguler') {
            kebutuhanKhusus = 'Tidak Ada (Reguler)';
          }

          const rawNamaOrtu = getRowVal(rowDict, ['namaortu', 'namaorangtua', 'orangtua']);
          const namaAyah = getRowVal(rowDict, ['namaayah', 'ayah', 'bapak', 'namabapak']) || rawNamaOrtu;
          const namaIbu = getRowVal(rowDict, ['namaibu', 'ibu']);
          const namaWali = getRowVal(rowDict, ['namawali', 'wali']);

          const noTelpOrtu = getRowVal(rowDict, [
            'notelponortu',
            'notelportu',
            'notelponwaorangtua',
            'notelponwa',
            'notelponorangtua',
            'teleponorangtua',
            'telponorangtua',
            'nowaortu',
            'nowaorangtua',
            'nohportu',
            'nohporangtua',
            'nohp',
            'nowa',
            'whatsapp',
            'notelp',
            'notelpon',
            'telepon',
          ]);

          const alamat = getRowVal(rowDict, [
            'alamat',
            'alamatrumah',
            'alamattinggal',
            'domisili',
            'tempattinggal',
            'alamatsiswa',
          ]);

          const rawKelas = getRowVal(rowDict, [
            'kelas',
            'rombel',
            'rombonganbelajar',
            'tingkat',
            'kls',
            'ruang',
          ]);
          const kelas = normalizeClassName(rawKelas, defaultClass);

          const tahunPelajaran = getRowVal(rowDict, [
            'tahunpelajaran',
            'tapel',
            'thnpelajaran',
            'tahunajaran',
            'tp',
          ]);

          const rawUser = getRowVal(rowDict, [
            'username',
            'user',
            'namaakun',
            'usernameopsionalotomatis',
            'usernameakun',
          ]);

          const rawPass = getRowVal(rowDict, [
            'password',
            'katasandi',
            'pass',
            'passwordopsionaldefault123',
            'passwordakun',
          ]);

          const rawBarcode = getRowVal(rowDict, ['idbarcode', 'barcode', 'barcodeid']);
          const rawFoto = getRowVal(rowDict, ['foto', 'fotourl', 'linkfoto']);

          parsedRows.push({
            nama,
            nis: rawNis,
            nisn: rawNisn,
            kelas,
            hasExplicitKelas: Boolean(rawKelas),
            agama: matchedAgama,
            jenisKelamin,
            tempatLahir: tempatLahir || undefined,
            tanggalLahir: tanggalLahir || undefined,
            nik: rawNik && rawNik !== '-' ? rawNik : undefined,
            kebutuhanKhusus,
            learningStatus,
            namaAyah: namaAyah && namaAyah !== '-' ? namaAyah : undefined,
            namaIbu: namaIbu && namaIbu !== '-' ? namaIbu : undefined,
            namaWali: namaWali && namaWali !== '-' ? namaWali : undefined,
            noTelpOrtu: noTelpOrtu && noTelpOrtu !== '-' ? noTelpOrtu : undefined,
            alamat: alamat && alamat !== '-' ? alamat : undefined,
            tahunPelajaran: tahunPelajaran || undefined,
            username: rawUser || undefined,
            password: rawPass || undefined,
            barcodeId: rawBarcode || undefined,
            fotoUrl: rawFoto || undefined,
          });
        }

        resolve(mergeImportedStudentsUpsert(parsedRows, currentStudents, defaultYear));
      } catch (err) {
        reject(err);
      }
    };
    reader.onerror = (err) => reject(err);
    reader.readAsArrayBuffer(file);
  });
};

/**
 * Mengimpor dan mem-parsing berkas Excel Guru dengan username & password otomatis
 */
export const parseImportTeachersXLSX = (
  file: File,
  currentTeachers: Teacher[]
): Promise<{ newTeachers: Teacher[]; count: number }> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const bstr = e.target?.result;
        const wb = XLSX.read(bstr, { type: 'binary' });
        const ws = wb.Sheets[wb.SheetNames[0]];
        const data: any[] = XLSX.utils.sheet_to_json(ws);

        if (!data || data.length === 0) {
          resolve({ newTeachers: [], count: 0 });
          return;
        }

        const existingUsernames = new Set<string>(currentTeachers.map((t) => t.username.toLowerCase()));
        const newTeachers: Teacher[] = [];

        data.forEach((row, idx) => {
          const rawNama = row['Nama Lengkap & Gelar'] || row['Nama Guru'] || row['Nama'] || row['nama'];
          if (!rawNama || !String(rawNama).trim()) return;

          const nama = String(rawNama).trim();
          const rawNip = String(row['NIP / NI PPPK'] || row['NIP'] || row['nip'] || '-').trim();
          const cleanedNip = cleanNomorKepegawaian(rawNip);
          const nip = cleanedNip || (rawNip && rawNip !== '-' ? rawNip : '-');

          const rawStatus = String(row['Status Pegawai'] || row['statusPegawai'] || 'PNS').trim();
          const validStatus = ['PNS', 'PPPK', 'KKI', 'Honor'];
          const statusPegawai = validStatus.includes(rawStatus) ? (rawStatus as any) : 'PNS';

          const tempatLahir = String(row['Tempat Lahir'] || row['tempatLahir'] || 'Jakarta').trim();
          const tanggalLahir = String(row['Tanggal Lahir'] || row['tanggalLahir'] || '1985-01-01').trim();
          const rawTmt =
            row['TMT'] ??
            row['tmt'] ??
            row['TMT Pertama'] ??
            row['tmtPertama'] ??
            row['TMT (YYYY-MM-DD / DD-MM-YYYY)'] ??
            '';
          const normalizedTmt = normalizeTmtToIso(rawTmt);

          const rawNikah = String(row['Status Pernikahan'] || row['statusPernikahan'] || 'Menikah').trim();
          const validNikah = ['Menikah', 'Belum Menikah', 'Janda', 'Duda'];
          const statusPernikahan = validNikah.includes(rawNikah) ? (rawNikah as any) : 'Menikah';

          const penugasan = String(row['Penugasan'] || row['penugasan'] || 'Guru Mapel').trim();
          const rawTugasTambahan =
            row['Tugas Tambahan (Wali Kelas)'] ||
            row['Tugas Tambahan'] ||
            row['tugasTambahanKelas'] ||
            row['Wali Tambahan'];
          const tugasTambahanKelas = rawTugasTambahan && String(rawTugasTambahan).trim() && String(rawTugasTambahan).trim() !== '-'
            ? String(rawTugasTambahan).trim()
            : undefined;

          // Otomatis generate username jika kosong
          const providedUsername =
            row['Username'] ||
            row['username'] ||
            row['Username (Opsional, Otomatis)'] ||
            row['Username Akun'];
          const username = providedUsername && String(providedUsername).trim()
            ? String(providedUsername).trim().toLowerCase()
            : generateAccountUsername(nama, nip !== '-' ? nip : undefined, existingUsernames);

          // Otomatis generate password jika kosong (default '123')
          const providedPassword =
            row['Password'] ||
            row['password'] ||
            row['Password (Opsional, Default 123)'] ||
            row['Password Akun'];
          const password = providedPassword && String(providedPassword).trim()
            ? String(providedPassword).trim()
            : generateAccountPassword(nip);

          const fotoUrl = row['Foto'] || row['fotoUrl'] || 'https://images.unsplash.com/photo-1544005313-94ddf0286df2?w=150';

          newTeachers.push({
            id: `t_${Date.now()}_${idx}`,
            nama,
            statusPegawai,
            nip,
            tempatLahir,
            tanggalLahir,
            tmtPertama: normalizedTmt,
            tmt: normalizedTmt,
            statusPernikahan,
            penugasan,
            tugasTambahanKelas,
            username,
            password,
            fotoUrl,
          });
        });

        resolve({ newTeachers, count: newTeachers.length });
      } catch (err) {
        reject(err);
      }
    };
    reader.onerror = (err) => reject(err);
    reader.readAsBinaryString(file);
  });
};

export const downloadTemplateStudentsXLSX = () => {
  const templateData = [
    {
      'Nama Siswa': 'Muhammad Rizky Pratama',
      'Jenis Kelamin (L/P)': 'L',
      'Tempat Lahir': 'Jakarta',
      'Tanggal Lahir (YYYY-MM-DD)': '2014-05-12',
      'NIK': '3172011205140001',
      'NIS': '3339',
      'NISN': '0134567801',
      'Agama': 'Islam',
      'Kebutuhan Khusus': 'Tidak Ada (Reguler)',
      'Nama Ayah': 'Budi Pratama',
      'Nama Ibu': 'Siti Nurjanah',
      'No. Telpon / WA Orang Tua': '081234567890',
      'Alamat': 'Jl. Rawa Badak Utara No. 12, Koja, Jakarta Utara',
      'Kelas': 'Kelas 6A',
      'Tahun Pelajaran': '2026/2027',
      'Username (Opsional, Otomatis)': '',
      'Password (Opsional, Default 123)': '',
    },
    {
      'Nama Siswa': 'Aisyah Putri Azzahra',
      'Jenis Kelamin (L/P)': 'P',
      'Tempat Lahir': 'Jakarta',
      'Tanggal Lahir (YYYY-MM-DD)': '2014-08-20',
      'NIK': '3172016008140002',
      'NIS': '3340',
      'NISN': '0134567802',
      'Agama': 'Islam',
      'Kebutuhan Khusus': 'Tidak Ada (Reguler)',
      'Nama Ayah': 'Ahmad Zaki',
      'Nama Ibu': 'Fatimah Hanum',
      'No. Telpon / WA Orang Tua': '081298765432',
      'Alamat': 'Jl. Lorong 102 No. 5, Rawa Badak Utara, Koja',
      'Kelas': 'Kelas 6A',
      'Tahun Pelajaran': '2026/2027',
      'Username (Opsional, Otomatis)': '',
      'Password (Opsional, Default 123)': '',
    },
  ];

  const ws = XLSX.utils.json_to_sheet(templateData);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Template Siswa');
  XLSX.writeFile(wb, 'Template_Import_Siswa_SERBU_21.xlsx');
};

export const exportStudentsToXLSX = (students: Student[]) => {
  const data = students.map((s, idx) => ({
    'No': idx + 1,
    'ID Barcode': s.barcodeId,
    'NIK': s.nik || '-',
    'NIS': s.nis || s.nipd || '-',
    'NISN': s.nisn,
    'Nama Lengkap': s.nama,
    'Jenis Kelamin': s.jenisKelamin || 'L',
    'Tempat Lahir': s.tempatLahir || '-',
    'Tanggal Lahir': s.tanggalLahir || '-',
    'Agama': s.agama,
    'Status Layanan': isSiswaInklusi(s.kebutuhanKhusus) ? 'Inklusi' : 'Reguler',
    'Kebutuhan Khusus': s.kebutuhanKhusus || 'Tidak Ada (Reguler)',
    'Nama Ayah': s.namaAyah || '-',
    'Nama Ibu': s.namaIbu || '-',
    'No. Telpon / WA Orang Tua': s.noTelpOrtu || '-',
    'Alamat': s.alamat || '-',
    'Kelas': s.kelas,
    'Tahun Pelajaran': s.tahunPelajaran,
    'Username': s.username,
    'Password': s.password,
  }));

  const ws = XLSX.utils.json_to_sheet(data);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Data Siswa');
  XLSX.writeFile(wb, `Data_Siswa_SERBU_21_${getLocalTodayStr()}.xlsx`);
};

export const downloadTemplateTeachersXLSX = () => {
  const templateData = [
    {
      'Nama Lengkap & Gelar': 'Darti Isyanti, M.Pd',
      'Status Pegawai': 'PNS',
      'NIP': '197710102017082001',
      'Tempat Lahir': 'Jakarta',
      'Tanggal Lahir': '1977-10-10',
      'TMT': '2000-01-01',
      'Status Pernikahan': 'Menikah',
      'Penugasan': 'Kepala Sekolah',
      'Tugas Tambahan (Wali Kelas)': '',
      'Username (Opsional, Otomatis)': 'kepsek',
      'Password (Opsional, Default 123)': '123',
    },
    {
      'Nama Lengkap & Gelar': 'Drs. H. Mulyadi, M.Pd.',
      'Status Pegawai': 'PNS',
      'NIP': '198205152008011006',
      'Tempat Lahir': 'Jakarta',
      'Tanggal Lahir': '1982-05-15',
      'TMT': '2008-01-01',
      'Status Pernikahan': 'Menikah',
      'Penugasan': 'Wakil Kepala Sekolah',
      'Tugas Tambahan (Wali Kelas)': 'Kelas 6A',
      'Username (Opsional, Otomatis)': '',
      'Password (Opsional, Default 123)': '',
    },
    {
      'Nama Lengkap & Gelar': 'Rina Wulandari, S.Pd.',
      'Status Pegawai': 'PNS',
      'NIP': '198607112011012004',
      'Tempat Lahir': 'Jakarta',
      'Tanggal Lahir': '1986-07-11',
      'TMT': '01-03-2019',
      'Status Pernikahan': 'Menikah',
      'Penugasan': 'Bendahara Keuangan',
      'Tugas Tambahan (Wali Kelas)': 'Kelas 5B',
      'Username (Opsional, Otomatis)': '',
      'Password (Opsional, Default 123)': '',
    },
    {
      'Nama Lengkap & Gelar': 'Agus Prasetyo, S.Pd.',
      'Status Pegawai': 'PPPK',
      'NIP': '199104182022211009',
      'Tempat Lahir': 'Jakarta',
      'Tanggal Lahir': '1991-04-18',
      'TMT': '2022-01-01',
      'Status Pernikahan': 'Menikah',
      'Penugasan': 'Bendahara Barang',
      'Tugas Tambahan (Wali Kelas)': '',
      'Username (Opsional, Otomatis)': '',
      'Password (Opsional, Default 123)': '',
    },
    {
      'Nama Lengkap & Gelar': 'Hj. Siti Aminah, S.Pd.',
      'Status Pegawai': 'PNS',
      'NIP': '198504122010012008',
      'Tempat Lahir': 'Jakarta',
      'Tanggal Lahir': '1985-04-12',
      'TMT': '2010-01-01',
      'Status Pernikahan': 'Menikah',
      'Penugasan': 'Kelas 6A',
      'Tugas Tambahan (Wali Kelas)': '',
      'Username (Opsional, Otomatis)': '',
      'Password (Opsional, Default 123)': '',
    },
    {
      'Nama Lengkap & Gelar': 'Ahmad Fauzi, S.Pd.I.',
      'Status Pegawai': 'PPPK',
      'NIP': '199003252022211007',
      'Tempat Lahir': 'Bogor',
      'Tanggal Lahir': '1990-03-25',
      'TMT': '2022-02-01',
      'Status Pernikahan': 'Menikah',
      'Penugasan': 'Guru PAIBP',
      'Tugas Tambahan (Wali Kelas)': 'Kelas 6B',
      'Username (Opsional, Otomatis)': '',
      'Password (Opsional, Default 123)': '',
    },
    {
      'Nama Lengkap & Gelar': 'Fajar Hidayat, S.Kom.',
      'Status Pegawai': 'KKI',
      'NIP': '202108151234',
      'Tempat Lahir': 'Jakarta',
      'Tanggal Lahir': '1995-08-15',
      'TMT': '2021-08-01',
      'Status Pernikahan': 'Belum Menikah',
      'Penugasan': 'Operator Sekolah',
      'Tugas Tambahan (Wali Kelas)': '',
      'Username (Opsional, Otomatis)': '',
      'Password (Opsional, Default 123)': '',
    },
  ];

  const ws = XLSX.utils.json_to_sheet(templateData);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Template Guru');
  XLSX.writeFile(wb, 'Template_Import_Guru_SERBU_21.xlsx');
};

export const exportTeachersToXLSX = (teachers: Teacher[]) => {
  const ordered = sortByJabatanHierarchy(teachers);
  const data = ordered.map((t, idx) => {
    const cleanNip = cleanNomorKepegawaian(t.nip);
    const tmtIso = normalizeTmtToIso(getTeacherTmtRaw(t));
    return {
      'No': idx + 1,
      'Nama Guru': t.nama,
      'Status Pegawai': t.statusPegawai,
      'NIP': cleanNip || t.nip || '-',
      'Tempat Lahir': t.tempatLahir,
      'Tanggal Lahir': t.tanggalLahir,
      'TMT': tmtIso || '-',
      'Status Pernikahan': t.statusPernikahan,
      'Penugasan': t.penugasan,
      'Tugas Tambahan (Wali Kelas)': t.tugasTambahanKelas || '-',
      'Username': t.username,
      'Password': t.password,
    };
  });

  const ws = XLSX.utils.json_to_sheet(data);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Data Guru & DUK');
  XLSX.writeFile(wb, `Data_Guru_DUK_SERBU_21_${getLocalTodayStr()}.xlsx`);
};

export const exportMonthlyMatrixToXLSX = (
  monthName: string,
  year: number,
  daysInMonth: number,
  students: Student[],
  attendanceMap: Record<string, string>, // key: `${date}_${studentId}` -> status
  kaldikHolidaysMap: Record<string, boolean>
) => {
  const headers = ['No', 'ID Barcode', 'Nama Siswa'];
  for (let d = 1; d <= daysInMonth; d++) {
    headers.push(String(d));
  }
  headers.push('H', 'S', 'I', 'A', '% Hadir');

  const rows: any[] = [];

  students.forEach((s, idx) => {
    let hadir = 0;
    let sakit = 0;
    let izin = 0;
    let alfa = 0;
    let totalEfektif = 0;

    const row: Record<string, any> = {
      'No': idx + 1,
      'ID Barcode': s.barcodeId,
      'Nama Siswa': s.nama,
    };

    for (let d = 1; d <= daysInMonth; d++) {
      const dayStr = String(d).padStart(2, '0');
      const dateKey = `${year}-${monthName}-${dayStr}`;
      const isSunday = new Date(year, parseInt(monthName) - 1, d).getDay() === 0;
      const isHoliday = isSunday || !!kaldikHolidaysMap[dateKey];

      if (isHoliday) {
        row[String(d)] = 'L';
      } else {
        totalEfektif++;
        const st = attendanceMap[`${dateKey}_${s.id}`] || 'H';
        row[String(d)] = st;
        if (st === 'H') hadir++;
        else if (st === 'S') sakit++;
        else if (st === 'I') izin++;
        else if (st === 'A') alfa++;
      }
    }

    const pct = totalEfektif > 0 ? Math.round((hadir / totalEfektif) * 100) : 100;
    row['H'] = hadir;
    row['S'] = sakit;
    row['I'] = izin;
    row['A'] = alfa;
    row['% Hadir'] = `${pct}%`;

    rows.push(row);
  });

  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, `Absensi_${monthName}`);
  XLSX.writeFile(wb, `Matriks_Absensi_Bulanan_${monthName}_${year}.xlsx`);
};

export const exportLegerToXLSX = (
  schoolName: string,
  className: string,
  year: string,
  semester: string,
  data: any[]
) => {
  const ws = XLSX.utils.json_to_sheet(data);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Leger Nilai');
  XLSX.writeFile(wb, `Leger_Nilai_${className.replace(' ', '_')}_${year.replace('/', '-')}_${semester.replace(' ', '_')}.xlsx`);
};
