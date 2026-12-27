import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  query,
  orderBy,
  limit,
  serverTimestamp,
  Unsubscribe,
} from 'firebase/firestore';
import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { AttendanceRecord, SchoolProfile, Student, Subject } from '../types';
import {
  db,
  enqueueOutboxWrite,
  guardReadOnlyFirestore,
  isFirestoreQuotaPaused,
  isQuotaExhaustedError,
  markFirestoreQuotaPaused,
  notifyCloudSyncState,
} from './firebase';
import { getActiveSchoolNpsn } from './examAnswerKeyFirestore';
import { getEffectiveSubjectGrade } from './finalGradeFirestore';
import { isDateInSemester } from './semesterUtils';
import { formatNipLabel } from './teacherSync';
import { isReligionSubject, matchesStudentReligion } from './religionUtils';
import {
  RaporWatermarkMode,
  drawPdfCenteredWatermark,
  getStoredRaporWatermarkMode,
  loadWatermarkDataUrlForPdf,
  resolveEffectiveWatermarkUrl,
} from './raporWatermark';
import {
  IMMUTABLE_BUNDLE_IDS,
  IMMUTABLE_LOCAL_KEYS,
  readLocalRawWithMigration,
  safeMergeBundledField,
  stripUndefinedDeep,
  subscribeToBundledDoc,
} from './immutableStorage';

export interface BukuIndukMutationInfo {
  sekolahAsal: string;
  alamatSekolahAsal: string;
  tanggalSuratPindah: string;
  nomorSuratPindah: string;
  diterimaDiKelas: string;
  tanggalDiterima: string;
}

export interface BukuIndukGraduationInfo {
  nomorPesertaAsaj: string;
  statusKelulusan: 'Aktif' | 'Lulus' | 'Tidak Lulus' | 'Pindah Sekolah';
  tahunAjaranLulus: string;
  nomorSeriIjazah: string;
  tanggalKelulusan: string;
  melanjutkanKe: string;
}

export interface BukuIndukSemesterSubjectGrade {
  subjectName: string;
  score: number;
  deskripsi?: string;
}

export interface BukuIndukSemesterEntry {
  slotKey: string; // e.g. "Kelas 1|Semester 1"
  gradeNumber: number; // 1..6
  semesterNumber: 1 | 2;
  className: string;
  academicYear: string;
  semesterLabel: string;
  subjectScores: BukuIndukSemesterSubjectGrade[];
  rataRata: number;
  sakit: number;
  izin: number;
  alpa: number;
  catatanKenaikan: string;
  updatedAt: string;
}

export interface BukuIndukRecord {
  id: string; // studentId
  studentId: string;
  npsn: string;
  nis: string;
  nisn: string;
  nik: string;
  nama: string;
  jenisKelamin: 'L' | 'P';
  tempatLahir: string;
  tanggalLahir: string;
  agama: string;
  kebutuhanKhusus: string;
  namaAyah: string;
  namaIbu: string;
  namaWali: string;
  noTelpOrtu: string;
  alamat: string;
  kelasSaatIni: string;
  statusAktif: 'Aktif' | 'Lulus' | 'Pindah Sekolah';
  mutasiMasuk: BukuIndukMutationInfo;
  kelulusan: BukuIndukGraduationInfo;
  semesters: Record<string, BukuIndukSemesterEntry>;
  updatedAt: string;
}

export interface CanonicalSemesterSlot {
  slotKey: string;
  gradeNumber: number;
  semesterNumber: 1 | 2;
  shortLabel: string;
  fullLabel: string;
}

export const BUKU_INDUK_SEMESTER_SLOTS: CanonicalSemesterSlot[] = [
  { slotKey: 'Kelas 1|Semester 1', gradeNumber: 1, semesterNumber: 1, shortLabel: 'K1 • S1', fullLabel: 'Kelas 1 Sem 1' },
  { slotKey: 'Kelas 1|Semester 2', gradeNumber: 1, semesterNumber: 2, shortLabel: 'K1 • S2', fullLabel: 'Kelas 1 Sem 2' },
  { slotKey: 'Kelas 2|Semester 1', gradeNumber: 2, semesterNumber: 1, shortLabel: 'K2 • S1', fullLabel: 'Kelas 2 Sem 1' },
  { slotKey: 'Kelas 2|Semester 2', gradeNumber: 2, semesterNumber: 2, shortLabel: 'K2 • S2', fullLabel: 'Kelas 2 Sem 2' },
  { slotKey: 'Kelas 3|Semester 1', gradeNumber: 3, semesterNumber: 1, shortLabel: 'K3 • S1', fullLabel: 'Kelas 3 Sem 1' },
  { slotKey: 'Kelas 3|Semester 2', gradeNumber: 3, semesterNumber: 2, shortLabel: 'K3 • S2', fullLabel: 'Kelas 3 Sem 2' },
  { slotKey: 'Kelas 4|Semester 1', gradeNumber: 4, semesterNumber: 1, shortLabel: 'K4 • S1', fullLabel: 'Kelas 4 Sem 1' },
  { slotKey: 'Kelas 4|Semester 2', gradeNumber: 4, semesterNumber: 2, shortLabel: 'K4 • S2', fullLabel: 'Kelas 4 Sem 2' },
  { slotKey: 'Kelas 5|Semester 1', gradeNumber: 5, semesterNumber: 1, shortLabel: 'K5 • S1', fullLabel: 'Kelas 5 Sem 1' },
  { slotKey: 'Kelas 5|Semester 2', gradeNumber: 5, semesterNumber: 2, shortLabel: 'K5 • S2', fullLabel: 'Kelas 5 Sem 2' },
  { slotKey: 'Kelas 6|Semester 1', gradeNumber: 6, semesterNumber: 1, shortLabel: 'K6 • S1', fullLabel: 'Kelas 6 Sem 1' },
  { slotKey: 'Kelas 6|Semester 2', gradeNumber: 6, semesterNumber: 2, shortLabel: 'K6 • S2', fullLabel: 'Kelas 6 Sem 2' },
];

const BUKU_INDUK_LOCAL_KEY = IMMUTABLE_LOCAL_KEYS.BUKU_INDUK;
const LEGACY_BUKU_INDUK_KEYS = ['sekolahku_buku_induk_v1'];

export function extractGradeNumber(className: string): number {
  const match = String(className || '').match(/[1-6]/);
  return match ? Number(match[0]) : 1;
}

export function normalizeSemesterNumber(semesterLabel: string): 1 | 2 {
  const s = String(semesterLabel || '').toLowerCase();
  if (s.includes('2') || s.includes('genap')) return 2;
  return 1;
}

export function buildSlotKey(className: string, semesterLabel: string): {
  slotKey: string;
  gradeNumber: number;
  semesterNumber: 1 | 2;
} {
  const gradeNumber = extractGradeNumber(className);
  const semesterNumber = normalizeSemesterNumber(semesterLabel);
  return {
    slotKey: `Kelas ${gradeNumber}|Semester ${semesterNumber}`,
    gradeNumber,
    semesterNumber,
  };
}

export function buildInitialBukuIndukFromStudent(
  student: Student,
  npsn = '20100673',
  existing?: Partial<BukuIndukRecord>
): BukuIndukRecord {
  const gradeNum = extractGradeNumber(student.kelas);
  const resolvedNis =
    (student.nis || '').trim() ||
    (existing?.nis && existing.nis !== '-' ? existing.nis.trim() : '') ||
    (student.nipd || '').trim() ||
    (student.barcodeId || '').trim() ||
    '-';
  return {
    id: student.id,
    studentId: student.id,
    npsn,
    nis: resolvedNis,
    nisn: student.nisn || existing?.nisn || '-',
    nik: student.nik || existing?.nik || '-',
    nama: student.nama || existing?.nama || '-',
    jenisKelamin: student.jenisKelamin || existing?.jenisKelamin || 'L',
    tempatLahir: student.tempatLahir || existing?.tempatLahir || 'Jakarta',
    tanggalLahir: student.tanggalLahir || existing?.tanggalLahir || '-',
    agama: student.agama || existing?.agama || 'Islam',
    kebutuhanKhusus: student.kebutuhanKhusus || existing?.kebutuhanKhusus || 'Tidak Ada (Reguler)',
    namaAyah: student.namaAyah || existing?.namaAyah || '-',
    namaIbu: student.namaIbu || existing?.namaIbu || '-',
    namaWali: student.namaWali || existing?.namaWali || '-',
    noTelpOrtu: student.noTelpOrtu || existing?.noTelpOrtu || '-',
    alamat: student.alamat || existing?.alamat || '-',
    kelasSaatIni: student.kelas || existing?.kelasSaatIni || 'Kelas 1A',
    statusAktif: existing?.statusAktif || 'Aktif',
    mutasiMasuk: {
      sekolahAsal: existing?.mutasiMasuk?.sekolahAsal || 'Masuk dari TK / Awal Kelas 1',
      alamatSekolahAsal: existing?.mutasiMasuk?.alamatSekolahAsal || '-',
      tanggalSuratPindah: existing?.mutasiMasuk?.tanggalSuratPindah || '-',
      nomorSuratPindah: existing?.mutasiMasuk?.nomorSuratPindah || '-',
      diterimaDiKelas: existing?.mutasiMasuk?.diterimaDiKelas || `Kelas ${gradeNum}`,
      tanggalDiterima: existing?.mutasiMasuk?.tanggalDiterima || 'Juli ' + (student.tahunPelajaran?.split('/')[0] || '2026'),
    },
    kelulusan: {
      nomorPesertaAsaj: existing?.kelulusan?.nomorPesertaAsaj || '',
      statusKelulusan: existing?.kelulusan?.statusKelulusan || 'Aktif',
      tahunAjaranLulus: existing?.kelulusan?.tahunAjaranLulus || '',
      nomorSeriIjazah: existing?.kelulusan?.nomorSeriIjazah || '',
      tanggalKelulusan: existing?.kelulusan?.tanggalKelulusan || '',
      melanjutkanKe: existing?.kelulusan?.melanjutkanKe || '',
    },
    semesters: existing?.semesters ? { ...existing.semesters } : {},
    updatedAt: existing?.updatedAt || new Date().toISOString(),
  };
}

export function getLocalBukuIndukMap(): Record<string, BukuIndukRecord> {
  try {
    const raw = readLocalRawWithMigration(BUKU_INDUK_LOCAL_KEY, LEGACY_BUKU_INDUK_KEYS);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function setLocalBukuIndukMap(map: Record<string, BukuIndukRecord>): void {
  try {
    localStorage.setItem(BUKU_INDUK_LOCAL_KEY, JSON.stringify(map));
  } catch {
    // ignore quota error
  }
}

export function subscribeToBukuIndukCollection(
  onChange: (records: Record<string, BukuIndukRecord>) => void,
  onError?: (err: Error) => void,
  npsn?: string
): Unsubscribe {
  const tenant = getActiveSchoolNpsn(npsn);
  const localMap = getLocalBukuIndukMap();
  if (Object.keys(localMap).length > 0) {
    onChange(localMap);
  }

  const colRef = collection(db, 'schools', tenant, 'buku_induk');
  const q = query(colRef, orderBy('nama'), limit(500));

  let cancelled = false;
  const unsubCol = () => {
    cancelled = true;
  };
  void getDocs(q)
    .then((snapshot) => {
      if (cancelled) return;
      const merged: Record<string, BukuIndukRecord> = { ...getLocalBukuIndukMap() };
      snapshot.forEach((d) => {
        const data = d.data() as BukuIndukRecord;
        if (data && (data.studentId || d.id)) {
          const id = data.studentId || d.id;
          merged[id] = {
            ...data,
            id,
            studentId: id,
            semesters: data.semesters || {},
          };
        }
      });
      setLocalBukuIndukMap(merged);
      onChange(merged);
    })
    .catch((err) => {
      if (!cancelled) {
        console.warn('Fetch Buku Induk Firestore:', err);
        onError?.(err);
      }
    });

  const unsubBundled = subscribeToBundledDoc<Record<string, any>>({
    bundleId: IMMUTABLE_BUNDLE_IDS.BUKU_INDUK,
    npsn: tenant,
    onData: (bundleData) => {
      const bucket = bundleData?.recordsById;
      if (!bucket || typeof bucket !== 'object') return;
      const merged: Record<string, BukuIndukRecord> = { ...getLocalBukuIndukMap() };
      let changed = false;
      Object.values(bucket).forEach((raw: any) => {
        if (!raw || typeof raw !== 'object') return;
        const id = raw.studentId || raw.id;
        if (!id) return;
        const existing = merged[id];
        if (!existing || String(raw.updatedAt || '') >= String(existing.updatedAt || '')) {
          merged[id] = {
            ...raw,
            id,
            studentId: id,
            semesters: { ...(existing?.semesters || {}), ...(raw.semesters || {}) },
          };
          changed = true;
        }
      });
      if (changed) {
        setLocalBukuIndukMap(merged);
        onChange(merged);
      }
    },
  });

  return () => {
    unsubCol();
    unsubBundled();
  };
}

export async function saveBukuIndukRecord(
  record: BukuIndukRecord,
  npsn?: string
): Promise<BukuIndukRecord> {
  guardReadOnlyFirestore('Simpan Data Buku Induk');
  const tenant = getActiveSchoolNpsn(npsn);
  const cleanRecord: BukuIndukRecord = stripUndefinedDeep({
    ...record,
    id: record.studentId,
    npsn: tenant,
    updatedAt: new Date().toISOString(),
  });

  const local = getLocalBukuIndukMap();
  local[cleanRecord.studentId] = cleanRecord;
  setLocalBukuIndukMap(local);

  if (isFirestoreQuotaPaused()) {
    enqueueOutboxWrite(['schools', tenant, 'buku_induk', cleanRecord.studentId], 'set', cleanRecord, true);
    await safeMergeBundledField({
      bundleId: IMMUTABLE_BUNDLE_IDS.BUKU_INDUK,
      npsn: tenant,
      rootField: 'recordsById',
      entryKey: cleanRecord.studentId,
      entryValue: cleanRecord,
    });
    notifyCloudSyncState('offline');
    return cleanRecord;
  }

  notifyCloudSyncState('syncing');
  try {
    await setDoc(
      doc(db, 'schools', tenant, 'buku_induk', cleanRecord.studentId),
      {
        ...cleanRecord,
        serverUpdatedAt: serverTimestamp(),
      },
      { merge: true }
    );
    await safeMergeBundledField({
      bundleId: IMMUTABLE_BUNDLE_IDS.BUKU_INDUK,
      npsn: tenant,
      rootField: 'recordsById',
      entryKey: cleanRecord.studentId,
      entryValue: cleanRecord,
    });
    notifyCloudSyncState('connected');
  } catch (err) {
    if (isQuotaExhaustedError(err)) {
      markFirestoreQuotaPaused(err);
      enqueueOutboxWrite(['schools', tenant, 'buku_induk', cleanRecord.studentId], 'set', cleanRecord, true);
      return cleanRecord;
    }
    notifyCloudSyncState('offline');
    console.warn('Gagal menyinkronkan Buku Induk ke Firestore:', err);
    throw err;
  }

  return cleanRecord;
}

/**
 * Merekam otomatis rekap nilai e-Rapor semester aktif ke dokumen Buku Induk siswa
 * di dalam blok try/catch tanpa menghapus riwayat semester-semester sebelumnya.
 */
export async function syncRaporSemesterToBukuInduk(params: {
  student: Student;
  academicYear: string;
  semester: string;
  className: string;
  subjects: Subject[];
  attendanceRecords?: Record<string, AttendanceRecord>;
  catatanKenaikan?: string;
  npsn?: string;
}): Promise<BukuIndukRecord | null> {
  try {
    guardReadOnlyFirestore('Sinkronkan Rapor ke Buku Induk');
    const tenant = getActiveSchoolNpsn(params.npsn);
    const { slotKey, gradeNumber, semesterNumber } = buildSlotKey(
      params.className || params.student.kelas,
      params.semester
    );

    const localMap = getLocalBukuIndukMap();
    let baseExisting: Partial<BukuIndukRecord> | undefined = localMap[params.student.id];

    try {
      const remoteSnap = await getDoc(doc(db, 'schools', tenant, 'buku_induk', params.student.id));
      if (remoteSnap.exists()) {
        baseExisting = {
          ...(baseExisting || {}),
          ...(remoteSnap.data() as Partial<BukuIndukRecord>),
          semesters: {
            ...(baseExisting?.semesters || {}),
            ...((remoteSnap.data() as Partial<BukuIndukRecord>).semesters || {}),
          },
        };
      }
    } catch {
      // gunakan cache lokal jika offline
    }

    const applicableSubjects = params.subjects.filter(
      (sub) => !isReligionSubject(sub) || matchesStudentReligion(params.student.agama, sub)
    );

    const subjectScores: BukuIndukSemesterSubjectGrade[] = applicableSubjects.map((sub) => {
      const eff = getEffectiveSubjectGrade(
        params.student.id,
        sub.id,
        params.className,
        params.academicYear,
        params.semester,
        sub
      );
      return {
        subjectName: sub.name,
        score: Number(eff.finalScore) || 0,
        deskripsi: eff.description || '',
      };
    });

    const scored = subjectScores.filter((s) => s.score > 0);
    const rataRata =
      scored.length > 0
        ? Number((scored.reduce((sum, s) => sum + s.score, 0) / scored.length).toFixed(2))
        : 0;

    let sakit = 0;
    let izin = 0;
    let alpa = 0;
    if (params.attendanceRecords) {
      Object.values(params.attendanceRecords).forEach((rec) => {
        if (
          rec.studentId === params.student.id &&
          isDateInSemester(rec.date, params.academicYear, params.semester)
        ) {
          if (rec.status === 'S') sakit += 1;
          else if (rec.status === 'I') izin += 1;
          else if (rec.status === 'A') alpa += 1;
        }
      });
    }

    const defaultNote =
      gradeNumber === 6 && semesterNumber === 2
        ? 'Lulus Sekolah Dasar'
        : semesterNumber === 2
        ? `Naik ke Kelas ${gradeNumber + 1}`
        : `Melanjutkan ke Semester 2 Kelas ${gradeNumber}`;

    const newSlotEntry: BukuIndukSemesterEntry = {
      slotKey,
      gradeNumber,
      semesterNumber,
      className: params.className || params.student.kelas,
      academicYear: params.academicYear,
      semesterLabel: params.semester,
      subjectScores,
      rataRata,
      sakit,
      izin,
      alpa,
      catatanKenaikan: params.catatanKenaikan || defaultNote,
      updatedAt: new Date().toISOString(),
    };

    const nextRecord = buildInitialBukuIndukFromStudent(params.student, tenant, {
      ...baseExisting,
      semesters: {
        ...(baseExisting?.semesters || {}),
        [slotKey]: newSlotEntry,
      },
    });

    return await saveBukuIndukRecord(nextRecord, tenant);
  } catch (err) {
    console.warn('Sync otomatis ke Buku Induk dilewati:', err);
    return null;
  }
}

export function exportBukuIndukExcel(
  records: BukuIndukRecord[],
  schoolProfile: SchoolProfile,
  fileName = `Buku_Induk_${schoolProfile.npsn || '20100673'}.xlsx`
): void {
  const wb = XLSX.utils.book_new();

  // Sheet 1: Bagian A - Identitas Induk & Mutasi/Kelulusan
  const sheetARows = records.map((rec, idx) => ({
    No: idx + 1,
    'NIS / NIPD': rec.nis,
    NISN: rec.nisn,
    NIK: rec.nik,
    'Nama Lengkap Siswa': rec.nama,
    'L/P': rec.jenisKelamin,
    'Tempat Lahir': rec.tempatLahir,
    'Tanggal Lahir': rec.tanggalLahir,
    Agama: rec.agama,
    'Kebutuhan Khusus': rec.kebutuhanKhusus,
    'Nama Ayah': rec.namaAyah,
    'Nama Ibu': rec.namaIbu,
    'Nama Wali': rec.namaWali,
    'No. Telp/WA Ortu': rec.noTelpOrtu,
    Alamat: rec.alamat,
    'Kelas Saat Ini': rec.kelasSaatIni,
    'Sekolah Asal': rec.mutasiMasuk.sekolahAsal,
    'Alamat Sekolah Asal': rec.mutasiMasuk.alamatSekolahAsal,
    'No. Surat Pindah Masuk': rec.mutasiMasuk.nomorSuratPindah,
    'Tgl Pindah Masuk': rec.mutasiMasuk.tanggalSuratPindah,
    'Diterima di Kelas': rec.mutasiMasuk.diterimaDiKelas,
    'No. Peserta Ujian/ASAJ': rec.kelulusan.nomorPesertaAsaj || '-',
    'Status Kelulusan': rec.kelulusan.statusKelulusan,
    'Tahun Ajaran Lulus': rec.kelulusan.tahunAjaranLulus || '-',
    'No. Seri Ijazah / SKL': rec.kelulusan.nomorSeriIjazah || '-',
  }));
  const wsA = XLSX.utils.json_to_sheet(sheetARows);
  XLSX.utils.book_append_sheet(wb, wsA, 'Bagian A Identitas Induk');

  // Sheet 2: Bagian B - Rekap Longitudinal Nilai Kelas 1 s.d 6 (Sem 1..12)
  const sheetBRows = records.map((rec, idx) => {
    const row: Record<string, string | number> = {
      No: idx + 1,
      NIS: rec.nis,
      NISN: rec.nisn,
      'Nama Siswa': rec.nama,
      Kelas: rec.kelasSaatIni,
    };
    BUKU_INDUK_SEMESTER_SLOTS.forEach((slot) => {
      const entry = rec.semesters[slot.slotKey];
      row[`${slot.fullLabel} (Rata2)`] = entry && entry.rataRata > 0 ? entry.rataRata : '-';
      row[`${slot.fullLabel} (S/I/A)`] = entry
        ? `${entry.sakit}/${entry.izin}/${entry.alpa}`
        : '-';
    });
    return row;
  });
  const wsB = XLSX.utils.json_to_sheet(sheetBRows);
  XLSX.utils.book_append_sheet(wb, wsB, 'Bagian B Rekap Longitudinal');

  // Sheet 3: Rincian Nilai Per Mata Pelajaran Semua Semester
  const detailRows: Record<string, string | number>[] = [];
  records.forEach((rec) => {
    BUKU_INDUK_SEMESTER_SLOTS.forEach((slot) => {
      const entry = rec.semesters[slot.slotKey];
      if (!entry) return;
      entry.subjectScores.forEach((sub) => {
        detailRows.push({
          NISN: rec.nisn,
          'Nama Siswa': rec.nama,
          Jenjang: slot.fullLabel,
          'Tahun Ajaran': entry.academicYear,
          Rombel: entry.className,
          'Mata Pelajaran': sub.subjectName,
          'Nilai Rapor': sub.score > 0 ? sub.score : '-',
          'Rata2 Semester': entry.rataRata || '-',
          'Keputusan/Catatan': entry.catatanKenaikan,
        });
      });
    });
  });
  if (detailRows.length > 0) {
    const wsDetail = XLSX.utils.json_to_sheet(detailRows);
    XLSX.utils.book_append_sheet(wb, wsDetail, 'Rincian Nilai Mapel');
  }

  XLSX.writeFile(wb, fileName);
}

export async function downloadBukuIndukPdf(params: {
  records: BukuIndukRecord[];
  profile: SchoolProfile;
  paperSize: 'A4' | 'F4';
  watermarkMode?: RaporWatermarkMode;
  watermarkUrl?: string;
}): Promise<void> {
  const {
    records,
    profile,
    paperSize,
    watermarkMode = getStoredRaporWatermarkMode(),
    watermarkUrl,
  } = params;
  const effectiveWatermarkUrl = resolveEffectiveWatermarkUrl(
    profile.logoSekolahUrl,
    watermarkUrl
  );
  const watermarkDataUrl = await loadWatermarkDataUrlForPdf(
    effectiveWatermarkUrl,
    watermarkMode
  );

  const format: [number, number] = paperSize === 'F4' ? [215, 330] : [210, 297];
  const docPdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format });
  const watermarkedPdfPages = new Set<number>();
  const ensureCurrentPageWatermark = () => {
    const pNo = docPdf.getNumberOfPages();
    if (watermarkedPdfPages.has(pNo)) return;
    watermarkedPdfPages.add(pNo);
    drawPdfCenteredWatermark(docPdf, watermarkDataUrl, paperSize);
  };

  const kepsekName = profile.kepalaSekolah?.nama || 'Darti Isyanti, M.Pd';
  const kepsekNip = profile.kepalaSekolah?.nip || '197710102017082001';
  const printDate = new Date().toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

  records.forEach((rec, idx) => {
    if (idx > 0) docPdf.addPage(format, 'portrait');
    ensureCurrentPageWatermark();
    const pageW = docPdf.internal.pageSize.getWidth();

    // Header Kop B&W Formal
    docPdf.setFont('helvetica', 'bold');
    docPdf.setFontSize(10);
    docPdf.text('PEMERINTAH PROVINSI DKI JAKARTA • DINAS PENDIDIKAN', pageW / 2, 14, { align: 'center' });
    docPdf.setFontSize(13);
    docPdf.text((profile.name || 'SDN RAWA BADAK UTARA 21').toUpperCase(), pageW / 2, 20, { align: 'center' });
    docPdf.setFont('helvetica', 'normal');
    docPdf.setFontSize(8.5);
    docPdf.text(
      `NPSN: ${profile.npsn || '20100673'} • ${profile.alamat || 'Jl. F. Gg. L. Rt.01/05 No.35, Koja, Jakarta Utara'}`,
      pageW / 2,
      25,
      { align: 'center' }
    );
    docPdf.setLineWidth(0.7);
    docPdf.line(14, 28, pageW - 14, 28);
    docPdf.setLineWidth(0.2);
    docPdf.line(14, 29.2, pageW - 14, 29.2);

    docPdf.setFont('helvetica', 'bold');
    docPdf.setFontSize(11);
    docPdf.text('LEMBAR BUKU INDUK PESERTA DIDIK BERKELANJUTAN', pageW / 2, 35, { align: 'center' });

    // Bagian A Table
    autoTable(docPdf, {
      startY: 39,
      margin: { left: 14, right: 14 },
      theme: 'grid',
      styles: { fontSize: 8, textColor: [15, 23, 42], lineColor: [30, 41, 59], lineWidth: 0.2, cellPadding: 1.8 },
      headStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42], fontStyle: 'bold' },
      head: [['BAGIAN A — IDENTITAS INDUK, MUTASI MASUK & KELULUSAN', 'KETERANGAN']],
      willDrawPage: () => {
        ensureCurrentPageWatermark();
      },
      body: [
        ['Nomor Induk (NIS) / NISN / NIK', `${rec.nis} / ${rec.nisn} / ${rec.nik}`],
        ['Nama Lengkap Peserta Didik', rec.nama],
        ['Jenis Kelamin / Agama', `${rec.jenisKelamin === 'P' ? 'Perempuan' : 'Laki-laki'} / ${rec.agama}`],
        ['Tempat, Tanggal Lahir', `${rec.tempatLahir}, ${rec.tanggalLahir}`],
        ['Kebutuhan Khusus / Layanan', rec.kebutuhanKhusus],
        ['Nama Ayah / Ibu / Wali', `Ayah: ${rec.namaAyah} | Ibu: ${rec.namaIbu} | Wali: ${rec.namaWali}`],
        ['Nomor Telepon Orang Tua / Alamat', `${rec.noTelpOrtu} — ${rec.alamat}`],
        [
          'Mutasi Masuk dari Sekolah Asal',
          `${rec.mutasiMasuk.sekolahAsal} (${rec.mutasiMasuk.alamatSekolahAsal}) • Surat: ${rec.mutasiMasuk.nomorSuratPindah} (${rec.mutasiMasuk.tanggalSuratPindah}) • Diterima: ${rec.mutasiMasuk.diterimaDiKelas}`,
        ],
        [
          'Catatan Akhir Kelas 6 / Kelulusan',
          `Status: ${rec.kelulusan.statusKelulusan} | No. Peserta ASAJ: ${rec.kelulusan.nomorPesertaAsaj || '-'} | TA Lulus: ${rec.kelulusan.tahunAjaranLulus || '-'} | No. Ijazah/SKL: ${rec.kelulusan.nomorSeriIjazah || '-'}`,
        ],
      ],
    });

    const afterA = (docPdf as any).lastAutoTable?.finalY || 120;

    // Bagian B Table (Semester 1..12)
    const semesterRows = BUKU_INDUK_SEMESTER_SLOTS.map((slot, sIdx) => {
      const entry = rec.semesters[slot.slotKey];
      const mapelSummary = entry?.subjectScores
        ?.filter((s) => s.score > 0)
        .map((s) => `${s.subjectName.split(' ')[0]}:${s.score}`)
        .join(', ');
      return [
        sIdx + 1,
        slot.fullLabel,
        entry?.className || '-',
        entry?.academicYear || '-',
        entry && entry.rataRata > 0 ? entry.rataRata.toFixed(1) : '-',
        entry ? `${entry.sakit}/${entry.izin}/${entry.alpa}` : '-',
        mapelSummary || 'Belum direkam',
        entry?.catatanKenaikan || '-',
      ];
    });

    autoTable(docPdf, {
      startY: afterA + 5,
      margin: { left: 14, right: 14 },
      theme: 'grid',
      styles: { fontSize: 7.2, textColor: [15, 23, 42], lineColor: [30, 41, 59], lineWidth: 0.2, cellPadding: 1.5 },
      headStyles: { fillColor: [226, 232, 240], textColor: [15, 23, 42], fontStyle: 'bold' },
      head: [['Sem', 'Jenjang / Semester', 'Rombel', 'TA', 'Rata2', 'S/I/A', 'Ringkasan Nilai Mapel', 'Kenaikan / Kelulusan']],
      willDrawPage: () => {
        ensureCurrentPageWatermark();
      },
      body: semesterRows,
    });

    const afterB = (docPdf as any).lastAutoTable?.finalY || 225;
    const sigY = Math.min(afterB + 10, docPdf.internal.pageSize.getHeight() - 38);

    docPdf.setFontSize(8.5);
    docPdf.setFont('helvetica', 'normal');
    docPdf.text(`Jakarta, ${printDate}`, pageW - 68, sigY);
    docPdf.text('Mengetahui,', pageW - 68, sigY + 4.5);
    docPdf.text(`Kepala ${profile.name || 'SDN Rawa Badak Utara 21'}`, pageW - 68, sigY + 9);
    docPdf.setFont('helvetica', 'bold');
    docPdf.text(kepsekName, pageW - 68, sigY + 26);
    docPdf.setFont('helvetica', 'normal');
    docPdf.text(formatNipLabel(profile.kepalaSekolah?.status || 'PNS', kepsekNip), pageW - 68, sigY + 30.5);
  });

  const safeTitle = records.length === 1 ? `Buku_Induk_${records[0].nama.replace(/\s+/g, '_')}` : `Buku_Induk_Rombel`;
  docPdf.save(`${safeTitle}_${paperSize}.pdf`);
}
