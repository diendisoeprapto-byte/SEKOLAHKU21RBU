import * as XLSX from 'xlsx';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  BehaviorAspectKey,
  BehaviorAspectRating,
  BehaviorAssessmentRecord,
  BehaviorCategoryLabel,
  BehaviorScoreValue,
  IndicatorRealizationRecord,
  KaldikDay,
  RenkinIndicatorItem,
  RenkinItem1213Mode,
  RenkinRealizationMode,
  RenkinYearConfigDoc,
  SchoolProfile,
  Teacher,
  WorkActivityKind,
  WorkActivityRecord,
  WorkActivityValidationStatus,
  WorkPerformanceCustomHoliday,
  WorkPerformanceProfileSettings,
} from '../types';
import {
  db,
  guardReadOnlyFirestore,
  isCurrentSessionReadOnly,
  isFirestoreQuotaPaused,
  isQuotaExhaustedError,
  markFirestoreQuotaPaused,
} from './firebase';
import { DEFAULT_NPSN } from './attendanceSettings';
import { cleanTenantId, SCHOOLS_COLLECTION } from './examAnswerKeyFirestore';
import { safeSetLocalStorage } from './storage';

export const LATEST_GURU_RENKIN_SCHEMA_VERSION = 'renkin_2026_final_pdf_v1';

export const WORK_ACTIVITIES_SUBCOLLECTION = 'work_activities';
export const RENKIN_INDICATORS_SUBCOLLECTION = 'renkin_indicators';
export const BEHAVIOR_ASSESSMENTS_SUBCOLLECTION = 'behavior_assessments';
export const INDICATOR_REALIZATIONS_SUBCOLLECTION = 'indicator_realizations';
export const EKINERJA_PROFILE_SETTING_DOC_ID = 'ekinerja_profile';

const LOCAL_WORK_ACTIVITIES_KEY = 'serbu21_work_activities_v1';
const LOCAL_RENKIN_CONFIG_PREFIX = 'serbu21_renkin_indicators_v1_';
const LOCAL_EKINERJA_PROFILE_KEY = 'serbu21_ekinerja_profile_v1';
const LOCAL_BEHAVIOR_ASSESSMENTS_KEY = 'serbu21_behavior_assessments_v1';
const LOCAL_INDICATOR_REALIZATIONS_KEY = 'serbu21_indicator_realizations_v1';

export const INDONESIAN_MONTH_NAMES = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

export const DEFAULT_WORK_PERFORMANCE_PROFILE: WorkPerformanceProfileSettings = {
  pegawaiNama: 'Endi Soeprapto, S.Pd., Gr.',
  pegawaiNip: '',
  pegawaiJabatan: 'Guru Kelas',
  pegawaiStatus: 'PPPK',
  pegawaiGolongan: 'IX',
  unitKerja: 'SDN Rawa Badak Utara 21',
  penilaiNama: 'Darti Isyanti, M.Pd',
  penilaiNip: '',
  penilaiJabatan: 'Kepala Sekolah SDN Rawa Badak Utara 21',
  dailyEffectiveMinutes: 300,
  includeSaturday: false,
  item1213Mode: 'both',
  customHolidays: [],
};

export function buildInitialWorkPerformanceProfile(
  schoolProfile?: SchoolProfile,
  teachers: Teacher[] = []
): WorkPerformanceProfileSettings {
  const endiTeacher = teachers.find((t) => {
    const n = (t.nama || '').toLowerCase();
    const u = (t.username || '').toLowerCase();
    return n.includes('endi soeprapto') || (u.includes('endi') && u.includes('soeprapto'));
  });

  const kepsekTeacher = teachers.find((t) => {
    const p = (t.penugasan || '').toLowerCase();
    const n = (t.nama || '').toLowerCase();
    return p.includes('kepala sekolah') || n.includes('darti isyanti');
  });

  return {
    ...DEFAULT_WORK_PERFORMANCE_PROFILE,
    pegawaiNama: endiTeacher?.nama || DEFAULT_WORK_PERFORMANCE_PROFILE.pegawaiNama,
    pegawaiNip: endiTeacher?.nip || '',
    pegawaiJabatan: endiTeacher?.penugasan
      ? `Guru Kelas (${endiTeacher.penugasan})`
      : DEFAULT_WORK_PERFORMANCE_PROFILE.pegawaiJabatan,
    pegawaiStatus: endiTeacher?.statusPegawai || 'PPPK',
    unitKerja: schoolProfile?.name || DEFAULT_WORK_PERFORMANCE_PROFILE.unitKerja,
    penilaiNama:
      schoolProfile?.kepalaSekolah?.nama ||
      kepsekTeacher?.nama ||
      DEFAULT_WORK_PERFORMANCE_PROFILE.penilaiNama,
    penilaiNip:
      schoolProfile?.kepalaSekolah?.nip || kepsekTeacher?.nip || '',
    penilaiJabatan: `Kepala Sekolah ${
      schoolProfile?.name || 'SDN Rawa Badak Utara 21'
    }`,
  };
}

// ============================================================================
// DEFAULT RENKIN 2026 INDICATORS (1-Renkin Bulanan Guru Kelas SD)
// ============================================================================

const fillMonthlyTargets = (val: number, activeMonths?: number[]): number[] => {
  if (!activeMonths) return Array(12).fill(val);
  return Array.from({ length: 12 }, (_, idx) =>
    activeMonths.includes(idx + 1) ? val : 0
  );
};

export function getDefaultRenkinIndicators(year = 2026, roleOrPosition = ''): RenkinIndicatorItem[] {
  const nowIso = new Date().toISOString();
  const role = (roleOrPosition || '').toLowerCase();
  let base: Array<Omit<RenkinIndicatorItem, 'updatedAt'>> = [];

  if (role.includes('kepala sekolah') || role.includes('kepsek')) {
    base = [
      {
        id: `renkin_${year}_ks_1`,
        itemNumber: 1,
        title: 'Laporan Perencanaan dan Pengelolaan Program Kerja Sekolah (RKS / RKAS)',
        targetTahunan: 2,
        targetBulanan: fillMonthlyTargets(1, [1, 7]),
        realizationMode: 'ABSOLUT',
        satuan: 'Dokumen',
        active: true,
        isDefault: true,
        source: 'default',
      },
      {
        id: `renkin_${year}_ks_2`,
        itemNumber: 2,
        title: 'Laporan Pelaksanaan Supervisi Akademik Guru & Tenaga Kependidikan',
        targetTahunan: 2,
        targetBulanan: fillMonthlyTargets(1, [6, 12]),
        realizationMode: 'ABSOLUT',
        satuan: 'Laporan',
        active: true,
        isDefault: true,
        source: 'default',
      },
      {
        id: `renkin_${year}_ks_3`,
        itemNumber: 3,
        title: 'Laporan Penilaian Kinerja Guru (PKG) dan Kepala Sekolah (PKKS)',
        targetTahunan: 1,
        targetBulanan: fillMonthlyTargets(1, [12]),
        realizationMode: 'ABSOLUT',
        satuan: 'Laporan',
        active: true,
        isDefault: true,
        source: 'default',
      },
      {
        id: `renkin_${year}_ks_4`,
        itemNumber: 4,
        title: 'Laporan Pengelolaan Keuangan Sekolah (BOS Reguler & Dana Operasional)',
        targetTahunan: 12,
        targetBulanan: fillMonthlyTargets(1),
        realizationMode: 'AKUMULASI',
        satuan: 'Laporan',
        active: true,
        isDefault: true,
        source: 'default',
      },
      {
        id: `renkin_${year}_ks_5`,
        itemNumber: 5,
        title: 'Laporan Pengelolaan Sarana dan Prasarana Sekolah serta Pemeliharaan Aset',
        targetTahunan: 12,
        targetBulanan: fillMonthlyTargets(1),
        realizationMode: 'AKUMULASI',
        satuan: 'Laporan',
        active: true,
        isDefault: true,
        source: 'default',
      },
      {
        id: `renkin_${year}_ks_6`,
        itemNumber: 6,
        title: 'Laporan Pembinaan Kesiswaan, Disiplin, dan Prestasi Ekstrakurikuler',
        targetTahunan: 12,
        targetBulanan: fillMonthlyTargets(1),
        realizationMode: 'AKUMULASI',
        satuan: 'Laporan',
        active: true,
        isDefault: true,
        source: 'default',
      },
      {
        id: `renkin_${year}_ks_7`,
        itemNumber: 7,
        title: 'Laporan Hubungan Masyarakat, Komite Sekolah, dan Akuntabilitas Publik',
        targetTahunan: 4,
        targetBulanan: fillMonthlyTargets(1, [3, 6, 9, 12]),
        realizationMode: 'ABSOLUT',
        satuan: 'Laporan',
        active: true,
        isDefault: true,
        source: 'default',
      },
      {
        id: `renkin_${year}_ks_8`,
        itemNumber: 8,
        title: 'Laporan Evaluasi Diri Sekolah (EDS), Rapor Pendidikan, dan Perencanaan Berbasis Data (PBD)',
        targetTahunan: 2,
        targetBulanan: fillMonthlyTargets(1, [6, 12]),
        realizationMode: 'ABSOLUT',
        satuan: 'Laporan',
        active: true,
        isDefault: true,
        source: 'default',
      },
    ];
  } else if (role.includes('tata usaha') || role.includes('tu') || role.includes('administrasi') || role.includes('tenaga kependidikan')) {
    base = [
      {
        id: `renkin_${year}_tu_1`,
        itemNumber: 1,
        title: 'Laporan Pengelolaan Administrasi Persuratan (Surat Masuk & Surat Keluar)',
        targetTahunan: 12,
        targetBulanan: fillMonthlyTargets(1),
        realizationMode: 'AKUMULASI',
        satuan: 'Laporan',
        active: true,
        isDefault: true,
        source: 'default',
      },
      {
        id: `renkin_${year}_tu_2`,
        itemNumber: 2,
        title: 'Laporan Pengelolaan Data Pokok Pendidikan (Dapodik / Mutasi Siswa / NISN / Verval)',
        targetTahunan: 12,
        targetBulanan: fillMonthlyTargets(1),
        realizationMode: 'AKUMULASI',
        satuan: 'Laporan',
        active: true,
        isDefault: true,
        source: 'default',
      },
      {
        id: `renkin_${year}_tu_3`,
        itemNumber: 3,
        title: 'Laporan Pengelolaan Administrasi Kepegawaian (Kenaikan Pangkat, KGB, Cuti, & Absensi GTK)',
        targetTahunan: 12,
        targetBulanan: fillMonthlyTargets(1),
        realizationMode: 'AKUMULASI',
        satuan: 'Laporan',
        active: true,
        isDefault: true,
        source: 'default',
      },
      {
        id: `renkin_${year}_tu_4`,
        itemNumber: 4,
        title: 'Laporan Pengelolaan Keuangan & SPJ BOS / Bantuan Operasional Sekolah',
        targetTahunan: 12,
        targetBulanan: fillMonthlyTargets(1),
        realizationMode: 'AKUMULASI',
        satuan: 'Laporan',
        active: true,
        isDefault: true,
        source: 'default',
      },
      {
        id: `renkin_${year}_tu_5`,
        itemNumber: 5,
        title: 'Laporan Pengelolaan Kearsipan Dokumen Sekolah, Buku Induk, & Ijazah',
        targetTahunan: 12,
        targetBulanan: fillMonthlyTargets(1),
        realizationMode: 'AKUMULASI',
        satuan: 'Laporan',
        active: true,
        isDefault: true,
        source: 'default',
      },
      {
        id: `renkin_${year}_tu_6`,
        itemNumber: 6,
        title: 'Laporan Pelayanan Administrasi Tamu, Legalisir, & Layanan Publik Terpadu',
        targetTahunan: 12,
        targetBulanan: fillMonthlyTargets(1),
        realizationMode: 'AKUMULASI',
        satuan: 'Laporan',
        active: true,
        isDefault: true,
        source: 'default',
      },
      {
        id: `renkin_${year}_tu_7`,
        itemNumber: 7,
        title: 'Laporan Pengelolaan Inventaris Barang & Sarpras Sekolah',
        targetTahunan: 12,
        targetBulanan: fillMonthlyTargets(1),
        realizationMode: 'AKUMULASI',
        satuan: 'Laporan',
        active: true,
        isDefault: true,
        source: 'default',
      },
      {
        id: `renkin_${year}_tu_8`,
        itemNumber: 8,
        title: 'Laporan Pelaksanaan Tugas Lain yang Relevan dengan Fungsi Ketatausahaan',
        targetTahunan: 12,
        targetBulanan: fillMonthlyTargets(1),
        realizationMode: 'AKUMULASI',
        satuan: 'Laporan',
        active: true,
        isDefault: true,
        source: 'default',
      },
    ];
  } else {
    base = [
      {
        id: `renkin_${year}_item_1`,
        itemNumber: 1,
        title: 'Alur Tujuan Pembelajaran',
        targetTahunan: 1,
        targetBulanan: fillMonthlyTargets(1, [7]),
        realizationMode: 'ABSOLUT',
        satuan: 'Dokumen',
        active: true,
        isDefault: true,
        source: 'default',
      },
      {
        id: `renkin_${year}_item_2`,
        itemNumber: 2,
        title: 'Program Tahunan',
        targetTahunan: 1,
        targetBulanan: fillMonthlyTargets(1, [7]),
        realizationMode: 'ABSOLUT',
        satuan: 'Dokumen',
        active: true,
        isDefault: true,
        source: 'default',
      },
      {
        id: `renkin_${year}_item_3`,
        itemNumber: 3,
        title: 'Program Semester',
        targetTahunan: 2,
        targetBulanan: fillMonthlyTargets(1, [1, 7]),
        realizationMode: 'AKUMULASI',
        satuan: 'Dokumen',
        active: true,
        isDefault: true,
        source: 'default',
      },
      {
        id: `renkin_${year}_item_4`,
        itemNumber: 4,
        title: 'Modul Ajar',
        targetTahunan: 12,
        targetBulanan: fillMonthlyTargets(1),
        realizationMode: 'AKUMULASI',
        satuan: 'Dokumen',
        active: true,
        isDefault: true,
        source: 'default',
      },
      {
        id: `renkin_${year}_item_5`,
        itemNumber: 5,
        title: 'Kriteria Ketercapaian Tujuan Pembelajaran',
        targetTahunan: 1,
        targetBulanan: fillMonthlyTargets(1, [7]),
        realizationMode: 'ABSOLUT',
        satuan: 'Dokumen',
        active: true,
        isDefault: true,
        source: 'default',
      },
      {
        id: `renkin_${year}_item_6`,
        itemNumber: 6,
        title: 'Himpunan Materi/Bahan Ajar',
        targetTahunan: 12,
        targetBulanan: fillMonthlyTargets(1),
        realizationMode: 'AKUMULASI',
        satuan: 'Dokumen',
        active: true,
        isDefault: true,
        source: 'default',
      },
      {
        id: `renkin_${year}_item_7`,
        itemNumber: 7,
        title: 'Daftar Hadir Peserta Didik Bulanan',
        targetTahunan: 12,
        targetBulanan: fillMonthlyTargets(1),
        realizationMode: 'AKUMULASI',
        satuan: 'Dokumen',
        active: true,
        isDefault: true,
        source: 'default',
      },
      {
        id: `renkin_${year}_item_8`,
        itemNumber: 8,
        title:
          'Laporan Sumatif Tengah Semester (1. Kisi-Kisi Soal Sumatif Tengah Semester, 2. Soal Sumatif Tengah Semester, 3. Daftar Nilai Sumatif Tengah Semester, 4. Analisis Sumatif Tengah Semester)',
        targetTahunan: 2,
        targetBulanan: fillMonthlyTargets(1, [3, 9]),
        realizationMode: 'AKUMULASI',
        satuan: 'Dokumen',
        active: true,
        isDefault: true,
        source: 'default',
      },
      {
        id: `renkin_${year}_item_9`,
        itemNumber: 9,
        title:
          'Laporan Sumatif Akhir Semester (1. Kisi-Kisi Soal Sumatif Akhir Semester, 2. Soal Sumatif Akhir Semester, 3. Daftar Nilai Sumatif Akhir Semester, 4. Analisis Sumatif Akhir Semester)',
        targetTahunan: 2,
        targetBulanan: fillMonthlyTargets(1, [6, 12]),
        realizationMode: 'AKUMULASI',
        satuan: 'Dokumen',
        active: true,
        isDefault: true,
        source: 'default',
      },
      {
        id: `renkin_${year}_item_10`,
        itemNumber: 10,
        title:
          'Laporan Program Tindak Lanjut Hasil Pembelajaran Tengah Semester (1. Program Remedial, 2. Program Pengayaan Sumatif Tengah Semester)',
        targetTahunan: 2,
        targetBulanan: fillMonthlyTargets(1, [3, 9]),
        realizationMode: 'AKUMULASI',
        satuan: 'Dokumen',
        active: true,
        isDefault: true,
        source: 'default',
      },
      {
        id: `renkin_${year}_item_11`,
        itemNumber: 11,
        title:
          'Laporan Program Tindak Lanjut Hasil Pembelajaran Akhir Semester (1. Program Remedial, 2. Program Pengayaan Sumatif Akhir Semester)',
        targetTahunan: 2,
        targetBulanan: fillMonthlyTargets(1, [6, 12]),
        realizationMode: 'AKUMULASI',
        satuan: 'Dokumen',
        active: true,
        isDefault: true,
        source: 'default',
      },
      {
        id: `renkin_${year}_item_12`,
        itemNumber: 12,
        title: 'Laporan Hasil Pembimbingan dan Pelatihan Kegiatan Kokurikuler',
        targetTahunan: 1,
        targetBulanan: fillMonthlyTargets(1, [6]),
        realizationMode: 'ABSOLUT',
        satuan: 'Dokumen',
        selectableGroup: 'item12',
        active: true,
        isDefault: true,
        source: 'default',
      },
      {
        id: `renkin_${year}_item_13`,
        itemNumber: 13,
        title: 'Laporan Hasil Pembimbingan dan Pelatihan Kegiatan Ekstrakurikuler',
        targetTahunan: 1,
        targetBulanan: fillMonthlyTargets(1, [6]),
        realizationMode: 'ABSOLUT',
        satuan: 'Dokumen',
        selectableGroup: 'item13',
        active: true,
        isDefault: true,
        source: 'default',
      },
      {
        id: `renkin_${year}_item_14`,
        itemNumber: 14,
        title: 'Laporan Pelaksanaan Tugas Lain yang Relevan dengan Fungsi Sekolah Per Semester',
        targetTahunan: 2,
        targetBulanan: fillMonthlyTargets(1, [6, 12]),
        realizationMode: 'AKUMULASI',
        satuan: 'Dokumen',
        active: true,
        isDefault: true,
        source: 'default',
      },
    ];
  }
  return base.map((item) => ({ ...item, updatedAt: nowIso }));
}

export function filterActiveRenkinIndicators(
  indicators: RenkinIndicatorItem[],
  mode: RenkinItem1213Mode
): RenkinIndicatorItem[] {
  return indicators
    .filter((ind) => {
      if (!ind.active) return false;
      if (mode === 'item12_only' && ind.selectableGroup === 'item13') return false;
      if (mode === 'item13_only' && ind.selectableGroup === 'item12') return false;
      return true;
    })
    .sort((a, b) => a.itemNumber - b.itemNumber || a.title.localeCompare(b.title, 'id'));
}

// ============================================================================
// INDONESIAN NATIONAL HOLIDAYS & KALDIK CALENDAR ENGINE
// ============================================================================

const NATIONAL_HOLIDAYS_BY_YEAR: Record<number, Array<{ date: string; keterangan: string }>> = {
  2025: [
    { date: '2025-01-01', keterangan: 'Tahun Baru 2025 Masehi' },
    { date: '2025-01-27', keterangan: 'Isra Mikraj Nabi Muhammad SAW' },
    { date: '2025-01-28', keterangan: 'Cuti Bersama Tahun Baru Imlek' },
    { date: '2025-01-29', keterangan: 'Tahun Baru Imlek 2576 Kongzili' },
    { date: '2025-03-28', keterangan: 'Cuti Bersama Hari Suci Nyepi' },
    { date: '2025-03-29', keterangan: 'Hari Suci Nyepi Tahun Baru Saka 1947' },
    { date: '2025-03-31', keterangan: 'Hari Raya Idul Fitri 1446 H' },
    { date: '2025-04-01', keterangan: 'Hari Raya Idul Fitri 1446 H' },
    { date: '2025-04-02', keterangan: 'Cuti Bersama Idul Fitri 1446 H' },
    { date: '2025-04-03', keterangan: 'Cuti Bersama Idul Fitri 1446 H' },
    { date: '2025-04-04', keterangan: 'Cuti Bersama Idul Fitri 1446 H' },
    { date: '2025-04-07', keterangan: 'Cuti Bersama Idul Fitri 1446 H' },
    { date: '2025-04-18', keterangan: 'Wafat Yesus Kristus' },
    { date: '2025-04-20', keterangan: 'Kebangkitan Yesus Kristus (Paskah)' },
    { date: '2025-05-01', keterangan: 'Hari Buruh Internasional' },
    { date: '2025-05-12', keterangan: 'Hari Raya Waisak 2569 BE' },
    { date: '2025-05-13', keterangan: 'Cuti Bersama Hari Raya Waisak' },
    { date: '2025-05-29', keterangan: 'Kenaikan Yesus Kristus' },
    { date: '2025-05-30', keterangan: 'Cuti Bersama Kenaikan Yesus Kristus' },
    { date: '2025-06-01', keterangan: 'Hari Lahir Pancasila' },
    { date: '2025-06-06', keterangan: 'Hari Raya Idul Adha 1446 H' },
    { date: '2025-06-09', keterangan: 'Cuti Bersama Idul Adha 1446 H' },
    { date: '2025-06-27', keterangan: 'Tahun Baru Islam 1447 H' },
    { date: '2025-08-17', keterangan: 'Hari Kemerdekaan Republik Indonesia' },
    { date: '2025-09-05', keterangan: 'Maulid Nabi Muhammad SAW' },
    { date: '2025-12-25', keterangan: 'Kelahiran Yesus Kristus (Natal)' },
    { date: '2025-12-26', keterangan: 'Cuti Bersama Natal' },
  ],
  2026: [
    { date: '2026-01-01', keterangan: 'Tahun Baru 2026 Masehi' },
    { date: '2026-01-16', keterangan: 'Isra Mikraj Nabi Muhammad SAW' },
    { date: '2026-02-16', keterangan: 'Cuti Bersama Tahun Baru Imlek' },
    { date: '2026-02-17', keterangan: 'Tahun Baru Imlek 2577 Kongzili' },
    { date: '2026-03-18', keterangan: 'Cuti Bersama Hari Suci Nyepi' },
    { date: '2026-03-19', keterangan: 'Hari Suci Nyepi Tahun Baru Saka 1948' },
    { date: '2026-03-20', keterangan: 'Cuti Bersama Idul Fitri 1447 H' },
    { date: '2026-03-21', keterangan: 'Hari Raya Idul Fitri 1447 H' },
    { date: '2026-03-22', keterangan: 'Hari Raya Idul Fitri 1447 H' },
    { date: '2026-03-23', keterangan: 'Cuti Bersama Idul Fitri 1447 H' },
    { date: '2026-03-24', keterangan: 'Cuti Bersama Idul Fitri 1447 H' },
    { date: '2026-04-03', keterangan: 'Wafat Yesus Kristus' },
    { date: '2026-04-05', keterangan: 'Kebangkitan Yesus Kristus (Paskah)' },
    { date: '2026-05-01', keterangan: 'Hari Buruh Internasional' },
    { date: '2026-05-14', keterangan: 'Kenaikan Yesus Kristus' },
    { date: '2026-05-15', keterangan: 'Cuti Bersama Kenaikan Yesus Kristus' },
    { date: '2026-05-27', keterangan: 'Hari Raya Idul Adha 1447 H' },
    { date: '2026-05-28', keterangan: 'Cuti Bersama Idul Adha 1447 H' },
    { date: '2026-05-31', keterangan: 'Hari Raya Waisak 2570 BE' },
    { date: '2026-06-01', keterangan: 'Hari Lahir Pancasila' },
    { date: '2026-06-16', keterangan: 'Tahun Baru Islam 1448 H' },
    { date: '2026-08-17', keterangan: 'Hari Kemerdekaan Republik Indonesia Ke-81' },
    { date: '2026-08-25', keterangan: 'Maulid Nabi Muhammad SAW' },
    { date: '2026-12-24', keterangan: 'Cuti Bersama Hari Raya Natal' },
    { date: '2026-12-25', keterangan: 'Kelahiran Yesus Kristus (Natal)' },
  ],
  2027: [
    { date: '2027-01-01', keterangan: 'Tahun Baru 2027 Masehi' },
    { date: '2027-01-05', keterangan: 'Isra Mikraj Nabi Muhammad SAW' },
    { date: '2027-02-06', keterangan: 'Tahun Baru Imlek 2578 Kongzili' },
    { date: '2027-03-09', keterangan: 'Hari Suci Nyepi Tahun Baru Saka 1949' },
    { date: '2027-03-10', keterangan: 'Hari Raya Idul Fitri 1448 H' },
    { date: '2027-03-11', keterangan: 'Hari Raya Idul Fitri 1448 H' },
    { date: '2027-03-26', keterangan: 'Wafat Yesus Kristus' },
    { date: '2027-05-01', keterangan: 'Hari Buruh Internasional' },
    { date: '2027-05-06', keterangan: 'Kenaikan Yesus Kristus' },
    { date: '2027-05-17', keterangan: 'Hari Raya Idul Adha 1448 H' },
    { date: '2027-05-20', keterangan: 'Hari Raya Waisak 2571 BE' },
    { date: '2027-06-01', keterangan: 'Hari Lahir Pancasila' },
    { date: '2027-06-06', keterangan: 'Tahun Baru Islam 1449 H' },
    { date: '2027-08-15', keterangan: 'Maulid Nabi Muhammad SAW' },
    { date: '2027-08-17', keterangan: 'Hari Kemerdekaan Republik Indonesia' },
    { date: '2027-12-25', keterangan: 'Kelahiran Yesus Kristus (Natal)' },
  ],
  2028: [
    { date: '2028-01-01', keterangan: 'Tahun Baru 2028 Masehi' },
    { date: '2028-05-01', keterangan: 'Hari Buruh Internasional' },
    { date: '2028-06-01', keterangan: 'Hari Lahir Pancasila' },
    { date: '2028-08-17', keterangan: 'Hari Kemerdekaan Republik Indonesia' },
    { date: '2028-12-25', keterangan: 'Kelahiran Yesus Kristus (Natal)' },
  ],
};

export function getIndonesianNationalHolidaysForYear(
  year: number
): Array<{ date: string; keterangan: string }> {
  const known = NATIONAL_HOLIDAYS_BY_YEAR[year];
  if (known) return known;
  return [
    { date: `${year}-01-01`, keterangan: `Tahun Baru ${year} Masehi` },
    { date: `${year}-05-01`, keterangan: 'Hari Buruh Internasional' },
    { date: `${year}-06-01`, keterangan: 'Hari Lahir Pancasila' },
    { date: `${year}-08-17`, keterangan: 'Hari Kemerdekaan Republik Indonesia' },
    { date: `${year}-12-25`, keterangan: 'Kelahiran Yesus Kristus (Natal)' },
  ];
}

export interface MonthCalendarDayMeta {
  date: string; // YYYY-MM-DD
  dayOfMonth: number;
  dayOfWeek: number; // 0 = Sun .. 6 = Sat
  isSunday: boolean;
  isSaturday: boolean;
  isHoliday: boolean;
  isEffectiveWorkday: boolean;
  holidayLabel: string;
  holidaySource?: 'weekend' | 'national' | 'kaldik' | 'custom';
}

export interface MonthWorkCalendarStats {
  year: number;
  month: number; // 1..12
  days: MonthCalendarDayMeta[];
  effectiveWorkDays: number;
  holidayDays: number;
  dailyEffectiveMinutes: number;
  monthlyTargetMinutes: number;
}

export function getMonthWorkCalendarStats(params: {
  year: number;
  month: number; // 1..12
  kaldikDays?: KaldikDay[];
  customHolidays?: WorkPerformanceCustomHoliday[];
  dailyEffectiveMinutes?: number;
  includeSaturday?: boolean;
}): MonthWorkCalendarStats {
  const {
    year,
    month,
    kaldikDays = [],
    customHolidays = [],
    dailyEffectiveMinutes = 300,
    includeSaturday = false,
  } = params;

  const natMap = new Map<string, string>();
  getIndonesianNationalHolidaysForYear(year).forEach((h) => {
    natMap.set(h.date, h.keterangan);
  });

  const kaldikMap = new Map<string, KaldikDay>();
  kaldikDays.forEach((k) => {
    if (k?.date) kaldikMap.set(k.date, k);
  });

  const customMap = new Map<string, WorkPerformanceCustomHoliday>();
  customHolidays.forEach((c) => {
    if (c?.date) customMap.set(c.date, c);
  });

  const daysInMonth = new Date(year, month, 0).getDate();
  const days: MonthCalendarDayMeta[] = [];
  let effectiveWorkDays = 0;
  let holidayDays = 0;

  for (let d = 1; d <= daysInMonth; d++) {
    const dateStr = `${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const dt = new Date(year, month - 1, d);
    const dow = dt.getDay();
    const isSunday = dow === 0;
    const isSaturday = dow === 6;

    const custom = customMap.get(dateStr);
    const kaldik = kaldikMap.get(dateStr);
    const natNote = natMap.get(dateStr);

    let isHoliday = false;
    let holidayLabel = '';
    let holidaySource: MonthCalendarDayMeta['holidaySource'];

    if (custom) {
      isHoliday = custom.isHoliday;
      holidayLabel = custom.keterangan || (custom.isHoliday ? 'Libur Sekolah / Kaldik' : '');
      holidaySource = custom.isHoliday ? 'custom' : undefined;
    } else if (isSunday) {
      isHoliday = true;
      holidayLabel = 'Hari Minggu (Libur)';
      holidaySource = 'weekend';
    } else if (isSaturday && !includeSaturday) {
      isHoliday = true;
      holidayLabel = 'Sabtu (Non-Hari Kerja 5 Hari)';
      holidaySource = 'weekend';
    } else if (natNote) {
      isHoliday = true;
      holidayLabel = natNote;
      holidaySource = 'national';
    } else if (kaldik && kaldik.isHoliday) {
      isHoliday = true;
      holidayLabel = kaldik.keterangan || 'Libur Kalender Pendidikan';
      holidaySource = 'kaldik';
    }

    const isEffectiveWorkday = !isHoliday;
    if (isEffectiveWorkday) effectiveWorkDays++;
    else holidayDays++;

    days.push({
      date: dateStr,
      dayOfMonth: d,
      dayOfWeek: dow,
      isSunday,
      isSaturday,
      isHoliday,
      isEffectiveWorkday,
      holidayLabel,
      holidaySource,
    });
  }

  return {
    year,
    month,
    days,
    effectiveWorkDays,
    holidayDays,
    dailyEffectiveMinutes,
    monthlyTargetMinutes: effectiveWorkDays * Math.max(1, dailyEffectiveMinutes),
  };
}

// ============================================================================
// TIME & PROGRESS CALCULATIONS
// ============================================================================

export function parseTimeToMinutes(hhmm?: string): number | null {
  const m = String(hhmm || '')
    .trim()
    .match(/^(\d{1,2})[:.](\d{2})$/);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (!Number.isFinite(h) || !Number.isFinite(min) || h < 0 || h > 23 || min < 0 || min > 59) {
    return null;
  }
  return h * 60 + min;
}

export function calculateEffectiveMinutes(jamMulai: string, jamSelesai: string): number {
  const start = parseTimeToMinutes(jamMulai);
  const end = parseTimeToMinutes(jamSelesai);
  if (start === null || end === null) return 0;
  if (end <= start) return 0;
  return end - start;
}

export function formatIndonesianFullDate(ymd: string): string {
  const m = String(ymd || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return ymd;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const monthName = INDONESIAN_MONTH_NAMES[mo - 1] || m[2];
  return `${d} ${monthName} ${y}`;
}

export interface RenkinIndicatorProgress {
  indicator: RenkinIndicatorItem;
  targetBulan: number;
  targetTahunan: number;
  realisasiBulan: number;
  realisasiTahunan: number;
  percentBulan: number;
  percentTahunan: number;
  totalMinutesBulan: number;
  totalMinutesTahunan: number;
  activityCountBulan: number;
  activityCountTahunan: number;
}

function normalizeIndicatorMatchBase(text: string): string {
  return String(text || '')
    .trim()
    .toLowerCase()
    .replace(/^jumlah\s+/i, '')
    .split(/\s*[:(]\s*/)[0]
    .replace(/\s+/g, ' ')
    .trim();
}

function doesActivityMatchIndicator(
  act: WorkActivityRecord,
  ind: RenkinIndicatorItem
): boolean {
  if (act.indikatorId && act.indikatorId === ind.id) return true;
  const aTitle = String(act.indikatorKinerja || '').trim().toLowerCase().replace(/^jumlah\s+/i, '');
  const iTitle = String(ind.title || '').trim().toLowerCase().replace(/^jumlah\s+/i, '');
  if (!aTitle || !iTitle) return false;
  if (aTitle === iTitle) return true;
  if (aTitle.includes(iTitle) || iTitle.includes(aTitle)) return true;
  const aBase = normalizeIndicatorMatchBase(aTitle);
  const iBase = normalizeIndicatorMatchBase(iTitle);
  return Boolean(aBase && iBase && (aBase === iBase || aBase.includes(iBase) || iBase.includes(aBase)));
}

export function doesIndicatorRealizationMatch(
  rec: IndicatorRealizationRecord,
  ind: RenkinIndicatorItem
): boolean {
  if (rec.indicatorId && rec.indicatorId === ind.id) return true;
  const rBase = normalizeIndicatorMatchBase(rec.indicatorTitle);
  const iBase = normalizeIndicatorMatchBase(ind.title);
  return Boolean(rBase && iBase && (rBase === iBase || rBase.includes(iBase) || iBase.includes(rBase)));
}

export function computeRenkinProgress(params: {
  indicators: RenkinIndicatorItem[];
  activities: WorkActivityRecord[];
  year: number;
  month: number; // 1..12
  item1213Mode: RenkinItem1213Mode;
  realizations?: IndicatorRealizationRecord[];
}): RenkinIndicatorProgress[] {
  const { indicators, activities, year, month, item1213Mode, realizations = [] } = params;
  const activeIndicators = filterActiveRenkinIndicators(indicators, item1213Mode);
  const yearPrefix = `${year}-`;
  const monthPrefix = `${year}-${String(month).padStart(2, '0')}-`;

  return activeIndicators.map((ind) => {
    const yearActs = activities.filter(
      (a) =>
        a.date.startsWith(yearPrefix) &&
        a.statusValidasi !== 'Ditolak' &&
        doesActivityMatchIndicator(a, ind)
    );
    const monthActs = yearActs.filter((a) => a.date.startsWith(monthPrefix));

    const matchingRealizations = realizations.filter(
      (r) => r.year === year && doesIndicatorRealizationMatch(r, ind)
    );
    const savedMonthReal = matchingRealizations.find((r) => r.month === month);

    const sumVolumes = (list: WorkActivityRecord[]) =>
      list.reduce((acc, item) => acc + (Number(item.volume) > 0 ? Number(item.volume) : 1), 0);
    const sumMinutes = (list: WorkActivityRecord[]) =>
      list.reduce((acc, item) => acc + (Number(item.waktuEfektif) || 0), 0);

    const hasMonthlyArray = Array.isArray(ind.targetBulanan) && ind.targetBulanan.length === 12;
    const targetBulanRaw = Number(ind.targetBulanan?.[month - 1] ?? 0);
    const targetBulan = hasMonthlyArray
      ? Math.max(0, targetBulanRaw)
      : ind.realizationMode === 'AKUMULASI'
      ? 1
      : 0;
    const targetTahunan = Math.max(1, Number(ind.targetTahunan || 1));

    const activityMonthReal =
      ind.realizationMode === 'ABSOLUT'
        ? monthActs.length > 0
          ? Math.max(1, ...monthActs.map((a) => Number(a.volume) || 1))
          : 0
        : sumVolumes(monthActs);

    const savedMonthRealValue = savedMonthReal
      ? Math.max(
          0,
          Number(
            savedMonthReal.kepsekVerified && savedMonthReal.kepsekRealisasi !== undefined
              ? savedMonthReal.kepsekRealisasi
              : savedMonthReal.realisasi
          ) || 0
        )
      : 0;

    const realisasiBulan = savedMonthReal
      ? savedMonthReal.kepsekVerified
        ? savedMonthRealValue
        : activityMonthReal > 0
        ? Math.max(savedMonthRealValue, activityMonthReal)
        : savedMonthRealValue
      : activityMonthReal;

    const monthlyValues = Array.from({ length: 12 }, (_, mIdx) => {
      const mNum = mIdx + 1;
      const mPrefix = `${year}-${String(mNum).padStart(2, '0')}-`;
      const mActs = yearActs.filter((a) => a.date.startsWith(mPrefix));
      const mActVal =
        ind.realizationMode === 'ABSOLUT'
          ? mActs.length > 0
            ? Math.max(1, ...mActs.map((a) => Number(a.volume) || 1))
            : 0
          : sumVolumes(mActs);
      const mSaved = matchingRealizations.find((r) => r.month === mNum);
      if (!mSaved) return mActVal;
      const savedVal = Math.max(
        0,
        Number(
          mSaved.kepsekVerified && mSaved.kepsekRealisasi !== undefined
            ? mSaved.kepsekRealisasi
            : mSaved.realisasi
        ) || 0
      );
      if (mSaved.kepsekVerified) return savedVal;
      return mActVal > 0 ? Math.max(savedVal, mActVal) : savedVal;
    });

    const realisasiTahunan =
      ind.realizationMode === 'ABSOLUT'
        ? Math.max(0, ...monthlyValues)
        : monthlyValues.reduce((acc, v) => acc + v, 0);

    const percentBulan =
      targetBulan > 0
        ? Math.min(100, Math.round((realisasiBulan / targetBulan) * 100))
        : realisasiBulan > 0
        ? 100
        : 0;
    const percentTahunan = Math.min(100, Math.round((realisasiTahunan / targetTahunan) * 100));

    return {
      indicator: ind,
      targetBulan,
      targetTahunan,
      realisasiBulan,
      realisasiTahunan,
      percentBulan,
      percentTahunan,
      totalMinutesBulan: sumMinutes(monthActs),
      totalMinutesTahunan: sumMinutes(yearActs),
      activityCountBulan: monthActs.length,
      activityCountTahunan: yearActs.length,
    };
  });
}

// ============================================================================
// EXCEL IMPORTER (Ekinerja_204043 & renkin 2026.xlsx) WITH ANTI-DUPLICATE
// ============================================================================

export interface ImportedActivityPreview {
  tempId: string;
  userId: string;
  date: string;
  jenis: WorkActivityKind;
  sectionType: 'utama' | 'umum';
  jamMulai: string;
  jamSelesai: string;
  startTime: string;
  endTime: string;
  waktuEfektif: number;
  durationMinutes: number;
  indikatorKinerja: string;
  rawIndicator: string;
  aktivitas: string;
  activityName: string;
  keterangan: string;
  description: string;
  volume: number;
  satuanVolume: string;
  statusValidasi: WorkActivityValidationStatus;
  rawStatus: string;
  normalizedStatus: 'belum_validasi' | 'disetujui' | 'ditolak';
  kode: string;
  sourceCode: string;
  matchedIndicatorId?: string;
  isMatchedRenkin: boolean;
  isDuplicate: boolean;
  duplicateReason?: string;
  selected: boolean;
}

export interface ImportedRenkinPreview {
  tempId: string;
  itemNumber: number;
  title: string;
  targetTahunan: number;
  targetBulanan: number[];
  realizationMode: RenkinRealizationMode;
  satuan: string;
  status: 'new' | 'update' | 'unchanged';
  source: 'import_renkin' | 'import_activity';
  selected: boolean;
}

export type WorkPerformanceRoleType = 'guru' | 'kepsek' | 'tata_usaha';

export interface ExcelImportSummaryStats {
  totalRows: number;
  utamaCount: number;
  umumCount: number;
  readyCount: number;
  duplicateCount: number;
  totalDurationMinutes: number;
  readyDurationMinutes: number;
  totalVolume: number;
  readyVolume: number;
  dateRange: { start: string; end: string } | null;
  matchedIndicatorCount: number;
  unmatchedIndicatorCount: number;
  sheetUsed?: string;
}

export interface ExcelImportParseResult {
  fileName: string;
  detectedType: 'ekinerja_activities' | 'renkin_template' | 'mixed';
  activities: ImportedActivityPreview[];
  duplicateCount: number;
  newActivitiesCount: number;
  renkinPreviews: ImportedRenkinPreview[];
  summary: ExcelImportSummaryStats;
  detectedMetadata?: {
    pegawaiNama?: string;
    pegawaiNip?: string;
    pegawaiJabatan?: string;
    lokasi?: string;
    penilaiNama?: string;
    penilaiNip?: string;
    targetRole?: WorkPerformanceRoleType;
    roleLabel?: string;
    detectionReason?: string;
  };
  warnings: string[];
}

function normalizeTextKey(val: unknown): string {
  return String(val ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function extractMetaCellValue(row: any[], colIdx: number): string {
  const cellText = String(row[colIdx] ?? '').trim();
  const colonIdx = cellText.indexOf(':');
  if (colonIdx >= 0) {
    const afterColon = cellText.slice(colonIdx + 1).trim();
    if (afterColon && afterColon !== '-') return afterColon;
  }
  for (let offset = 1; offset <= 6; offset++) {
    if (colIdx + offset >= row.length) break;
    const candidate = String(row[colIdx + offset] ?? '').trim();
    if (!candidate) continue;
    const cleaned = candidate.replace(/^[:\s]+/, '').trim();
    if (cleaned && cleaned !== '-' && cleaned !== ':') {
      return cleaned;
    }
  }
  return '';
}

function parseExcelDateCell(cell: unknown, fallbackYear: number): string | null {
  if (cell === undefined || cell === null || cell === '') return null;
  if (cell instanceof Date && !Number.isNaN(cell.getTime())) {
    const y = cell.getFullYear();
    const m = String(cell.getMonth() + 1).padStart(2, '0');
    const d = String(cell.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  if (typeof cell === 'number' && cell > 20000 && cell < 90000) {
    const parsed = XLSX.SSF.parse_date_code(cell);
    if (parsed && parsed.y && parsed.m && parsed.d) {
      return `${parsed.y}-${String(parsed.m).padStart(2, '0')}-${String(parsed.d).padStart(2, '0')}`;
    }
  }
  const str = String(cell).trim();
  const iso = str.match(/(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (iso) {
    return `${iso[1]}-${iso[2].padStart(2, '0')}-${iso[3].padStart(2, '0')}`;
  }
  const dmy = str.match(/(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/);
  if (dmy) {
    return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
  }
  const shortMonthNames = INDONESIAN_MONTH_NAMES.map((m) => m.slice(0, 3).toLowerCase());
  const englishMonths = [
    'january', 'february', 'march', 'april', 'may', 'june',
    'july', 'august', 'september', 'october', 'november', 'december',
  ];
  const monthIdxFull = INDONESIAN_MONTH_NAMES.findIndex((mName) =>
    str.toLowerCase().includes(mName.toLowerCase())
  );
  const monthIdxShort =
    monthIdxFull >= 0
      ? monthIdxFull
      : shortMonthNames.findIndex((sName) => new RegExp(`\\b${sName}\\b`, 'i').test(str));
  const monthIdxEng =
    monthIdxShort >= 0
      ? monthIdxShort
      : englishMonths.findIndex((eName) => str.toLowerCase().includes(eName));
  const monthIdx = monthIdxEng;
  if (monthIdx >= 0) {
    const indo = str.match(/(\d{1,2})\s+[a-zA-Z]+\s*(\d{4})?/);
    if (indo) {
      const y = indo[2] ? Number(indo[2]) : fallbackYear;
      const d = indo[1].padStart(2, '0');
      return `${y}-${String(monthIdx + 1).padStart(2, '0')}-${d}`;
    }
  }
  return null;
}

function parseTimeRangeCell(raw: unknown): {
  jamMulai: string;
  jamSelesai: string;
  durationMinutes: number;
} {
  const s = String(raw || '')
    .replace(/tgl\s*[:\-]?\s*\d{1,4}[-/.]\d{1,2}[-/.]\d{1,4}/gi, ' ')
    .replace(/tgl\s*[:\-]?\s*\d{1,2}\s+[a-zA-Z]+\s*\d{0,4}/gi, ' ')
    .trim();

  const match = s.match(
    /(\d{1,2})[:.](\d{2})(?:\s*wib)?\s*(?:-|–|—|s\/d|sd|sampai|to)\s*(\d{1,2})[:.](\d{2})/i
  );
  if (match) {
    const sh = Math.min(23, Math.max(0, Number(match[1])));
    const sm = Math.min(59, Math.max(0, Number(match[2])));
    const eh = Math.min(23, Math.max(0, Number(match[3])));
    const em = Math.min(59, Math.max(0, Number(match[4])));
    const jamMulai = `${String(sh).padStart(2, '0')}:${String(sm).padStart(2, '0')}`;
    const jamSelesai = `${String(eh).padStart(2, '0')}:${String(em).padStart(2, '0')}`;
    const durationMinutes = eh * 60 + em - (sh * 60 + sm);
    return {
      jamMulai,
      jamSelesai,
      durationMinutes: durationMinutes > 0 ? durationMinutes : 0,
    };
  }
  const single = s.match(/(\d{1,2})[:.](\d{2})/);
  if (single) {
    const sh = Math.min(23, Math.max(0, Number(single[1])));
    const sm = Math.min(59, Math.max(0, Number(single[2])));
    const t = `${String(sh).padStart(2, '0')}:${String(sm).padStart(2, '0')}`;
    return { jamMulai: t, jamSelesai: t, durationMinutes: 0 };
  }
  return { jamMulai: '07:00', jamSelesai: '08:00', durationMinutes: 60 };
}

function parseETppWaktuCell(
  rawWaktu: unknown,
  rawTanggal: unknown,
  currentSectionDate: string | null,
  fallbackDate: string,
  defaultYear: number
): {
  date: string;
  startTime: string;
  endTime: string;
  durationMinutes: number;
  hasTglPrefix: boolean;
} {
  const waktuText = String(rawWaktu ?? '').trim();
  const hasTglPrefix = /^\s*tgl\s*[:.\-]/i.test(waktuText) || /\btgl\s*:/i.test(waktuText);

  const dateFromWaktu = parseExcelDateCell(waktuText, defaultYear);
  const dateFromCol = parseExcelDateCell(rawTanggal, defaultYear);
  const date = dateFromWaktu || dateFromCol || currentSectionDate || fallbackDate;

  const { jamMulai, jamSelesai, durationMinutes } = parseTimeRangeCell(waktuText);

  return {
    date,
    startTime: jamMulai,
    endTime: jamSelesai,
    durationMinutes: durationMinutes > 0 ? durationMinutes : calculateEffectiveMinutes(jamMulai, jamSelesai),
    hasTglPrefix,
  };
}

function parseVolumeCell(raw: unknown): { volume: number; satuanVolume: string } {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return { volume: raw > 0 ? Math.round(raw) : 1, satuanVolume: 'Dokumen' };
  }
  const s = String(raw || '').trim();
  if (!s) return { volume: 1, satuanVolume: 'Dokumen' };
  const m = s.match(/^(\d+(?:[.,]\d+)?)\s*(.*)$/);
  if (m) {
    const num = Number(m[1].replace(',', '.'));
    return {
      volume: Number.isFinite(num) && num > 0 ? num : 1,
      satuanVolume: (m[2] || '').trim() || 'Dokumen',
    };
  }
  return { volume: 1, satuanVolume: 'Dokumen' };
}

function normalizeValidationStatusDetailed(raw: unknown): {
  statusValidasi: WorkActivityValidationStatus;
  rawStatus: string;
  normalizedStatus: 'belum_validasi' | 'disetujui' | 'ditolak';
} {
  const rawStatus = String(raw ?? '').trim();
  const s = normalizeTextKey(rawStatus);
  if (!s || s.includes('belum')) {
    return {
      statusValidasi: 'Belum validasi',
      rawStatus: rawStatus || 'Belum divalidasi',
      normalizedStatus: 'belum_validasi',
    };
  }
  if (
    s.includes('setuju') ||
    s.includes('validasi oke') ||
    s === 'disetujui' ||
    s === 'tervalidasi' ||
    s === 'sudah divalidasi'
  ) {
    return {
      statusValidasi: 'Disetujui',
      rawStatus,
      normalizedStatus: 'disetujui',
    };
  }
  if (s.includes('tolak')) {
    return {
      statusValidasi: 'Ditolak',
      rawStatus,
      normalizedStatus: 'ditolak',
    };
  }
  return {
    statusValidasi: 'Belum validasi',
    rawStatus: rawStatus || 'Belum divalidasi',
    normalizedStatus: 'belum_validasi',
  };
}

export function buildStrictActivityFingerprint(act: {
  userId?: string;
  date: string;
  jamMulai?: string;
  startTime?: string;
  jamSelesai?: string;
  endTime?: string;
  aktivitas?: string;
  activityName?: string;
  keterangan?: string;
  description?: string;
}): string {
  return [
    normalizeTextKey(act.userId || ''),
    String(act.date || '').trim(),
    String(act.startTime || act.jamMulai || '').trim(),
    String(act.endTime || act.jamSelesai || '').trim(),
    normalizeTextKey(act.activityName || act.aktivitas || ''),
    normalizeTextKey(act.description || act.keterangan || ''),
  ].join('|');
}

function buildLegacyNoUserFingerprint(act: {
  date: string;
  jamMulai?: string;
  startTime?: string;
  jamSelesai?: string;
  endTime?: string;
  aktivitas?: string;
  activityName?: string;
  keterangan?: string;
  description?: string;
}): string {
  return [
    String(act.date || '').trim(),
    String(act.startTime || act.jamMulai || '').trim(),
    String(act.endTime || act.jamSelesai || '').trim(),
    normalizeTextKey(act.activityName || act.aktivitas || ''),
    normalizeTextKey(act.description || act.keterangan || ''),
  ].join('|');
}

export function matchEkinerjaIndicatorToFinalRenkin(params: {
  rawIndicator: string;
  activityName: string;
  sectionType: 'utama' | 'umum';
  indicators: RenkinIndicatorItem[];
  role?: WorkPerformanceRoleType;
}): {
  matchedTitle: string;
  matchedIndicatorId?: string;
  isMatchedRenkin: boolean;
} {
  const { rawIndicator, activityName, sectionType, indicators, role } = params;
  const cleanRaw = String(rawIndicator || '').trim();
  const isEmptyRaw = !cleanRaw || cleanRaw === '-' || cleanRaw.toLowerCase() === 'umum';

  if (sectionType === 'umum' && isEmptyRaw) {
    return { matchedTitle: '', isMatchedRenkin: false };
  }

  if (role === 'kepsek' || role === 'tata_usaha') {
    const matchedRoleTitle = matchActivityToRoleIndicator(
      activityName,
      cleanRaw,
      role,
      indicators
    );
    const matchedObj = indicators.find(
      (i) => i.title.trim().toLowerCase() === matchedRoleTitle.trim().toLowerCase()
    );
    return {
      matchedTitle: matchedObj ? matchedObj.title : matchedRoleTitle,
      matchedIndicatorId: matchedObj?.id,
      isMatchedRenkin: Boolean(matchedObj),
    };
  }

  // Try matching directly or via base normalization against existingIndicators (Renkin 2026 Final)
  const rawNorm = normalizeTextKey(cleanRaw).replace(/^jumlah\s+/i, '');
  const rawBase = normalizeIndicatorMatchBase(cleanRaw);

  if (rawNorm) {
    const exact = indicators.find(
      (i) => normalizeTextKey(i.title).replace(/^jumlah\s+/i, '') === rawNorm
    );
    if (exact) {
      return { matchedTitle: exact.title, matchedIndicatorId: exact.id, isMatchedRenkin: true };
    }

    const baseMatched = indicators.find((i) => {
      const iTitle = normalizeTextKey(i.title).replace(/^jumlah\s+/i, '');
      const iBase = normalizeIndicatorMatchBase(i.title);
      return (
        iTitle.includes(rawNorm) ||
        rawNorm.includes(iTitle) ||
        (Boolean(rawBase) && Boolean(iBase) && (iBase === rawBase || iBase.includes(rawBase) || rawBase.includes(iBase)))
      );
    });
    if (baseMatched) {
      return {
        matchedTitle: baseMatched.title,
        matchedIndicatorId: baseMatched.id,
        isMatchedRenkin: true,
      };
    }
  }

  // Keyword heuristics for Guru Kelas SD (renkin 2026 final)
  const combined = `${cleanRaw} ${activityName}`.toLowerCase();
  const keywordRules: Array<{ keywords: string[]; targetSubstr: string }> = [
    { keywords: ['alur tujuan pembelajaran', 'atp'], targetSubstr: 'alur tujuan pembelajaran' },
    { keywords: ['program tahunan', 'prota'], targetSubstr: 'program tahunan' },
    { keywords: ['program semester', 'promes', 'prosem'], targetSubstr: 'program semester' },
    { keywords: ['modul ajar', 'rpp', 'lkpd', 'skenario pembelajaran'], targetSubstr: 'modul ajar' },
    { keywords: ['kriteria ketercapaian', 'kktp'], targetSubstr: 'kriteria ketercapaian' },
    { keywords: ['bahan ajar', 'materi ajar', 'himpunan materi'], targetSubstr: 'himpunan materi' },
    { keywords: ['daftar hadir', 'absensi siswa', 'kehadiran peserta didik'], targetSubstr: 'daftar hadir' },
    { keywords: ['sumatif tengah semester', 'sts', 'uts', 'pts'], targetSubstr: 'laporan sumatif tengah semester' },
    { keywords: ['sumatif akhir semester', 'sas', 'uas', 'pas'], targetSubstr: 'laporan sumatif akhir semester' },
    { keywords: ['tindak lanjut', 'remedial', 'pengayaan'], targetSubstr: combined.includes('akhir') ? 'tindak lanjut hasil pembelajaran akhir semester' : 'tindak lanjut hasil pembelajaran tengah semester' },
    { keywords: ['kokurikuler', 'p5', 'projek penguatan'], targetSubstr: 'kokurikuler' },
    { keywords: ['ekstrakurikuler', 'pramuka', 'ekskul'], targetSubstr: 'ekstrakurikuler' },
    { keywords: ['tugas lain', 'piket', 'rapat', 'upacara', 'koordinasi'], targetSubstr: 'tugas lain yang relevan' },
  ];

  for (const rule of keywordRules) {
    if (rule.keywords.some((kw) => combined.includes(kw))) {
      const found = indicators.find((i) => i.title.toLowerCase().includes(rule.targetSubstr));
      if (found) {
        return { matchedTitle: found.title, matchedIndicatorId: found.id, isMatchedRenkin: true };
      }
    }
  }

  if (sectionType === 'umum') {
    return { matchedTitle: cleanRaw, isMatchedRenkin: false };
  }

  return {
    matchedTitle: cleanRaw,
    isMatchedRenkin: false,
  };
}

export function detectRoleFromImportContext(context: {
  fileName?: string;
  sheetNames?: string[];
  jabatan?: string;
  nama?: string;
  activityTexts?: string[];
  indicatorTitles?: string[];
}): { role: WorkPerformanceRoleType; label: string; reason: string } {
  const combined = [
    context.fileName || '',
    (context.sheetNames || []).join(' '),
    context.jabatan || '',
    context.nama || '',
    (context.activityTexts || []).slice(0, 40).join(' '),
    (context.indicatorTitles || []).slice(0, 25).join(' '),
  ]
    .join(' ')
    .toLowerCase();

  // 1. Cek Kepala Sekolah
  if (
    combined.includes('kepala sekolah') ||
    combined.includes('kepsek') ||
    combined.includes('darti isyanti') ||
    combined.includes('supervisi akademik') ||
    combined.includes('rkas') ||
    combined.includes('pkks') ||
    combined.includes('rapor pendidikan') ||
    combined.includes('perencanaan berbasis data')
  ) {
    return {
      role: 'kepsek',
      label: 'Kepala Sekolah',
      reason: 'Terdeteksi tugas manajerial / supervisi / jabatan Kepala Sekolah',
    };
  }

  // 2. Cek Tata Usaha
  if (
    combined.includes('tata usaha') ||
    combined.includes('administrasi') ||
    combined.includes('tenaga kependidikan') ||
    combined.includes('pengadministrasi') ||
    combined.includes('pelaksana') ||
    combined.includes('persuratan') ||
    combined.includes('surat masuk') ||
    combined.includes('surat keluar') ||
    combined.includes('dapodik') ||
    combined.includes('buku induk') ||
    combined.includes('kearsipan') ||
    combined.includes('legalisir')
  ) {
    return {
      role: 'tata_usaha',
      label: 'Tata Usaha (TU)',
      reason: 'Terdeteksi tugas administrasi / persuratan / kearsipan Tata Usaha',
    };
  }

  return {
    role: 'guru',
    label: 'Guru Kelas SD',
    reason: 'Format tugas pembelajaran & asesmen Guru Kelas SD',
  };
}

export function matchActivityToRoleIndicator(
  activityTitle: string,
  rawIndicator: string,
  role: WorkPerformanceRoleType,
  indicators: RenkinIndicatorItem[]
): string {
  const combined = `${rawIndicator} ${activityTitle}`.toLowerCase();

  if (role === 'kepsek') {
    if (combined.includes('supervisi') || combined.includes('observasi kelas')) {
      const found = indicators.find((i) => i.title.toLowerCase().includes('supervisi'));
      if (found) return found.title;
    }
    if (
      combined.includes('rkas') ||
      combined.includes('rks') ||
      combined.includes('program kerja') ||
      combined.includes('rencana kerja')
    ) {
      const found = indicators.find((i) => i.title.toLowerCase().includes('perencanaan'));
      if (found) return found.title;
    }
    if (
      combined.includes('pkg') ||
      combined.includes('pkks') ||
      combined.includes('penilaian kinerja') ||
      combined.includes('kinerja guru')
    ) {
      const found = indicators.find((i) => i.title.toLowerCase().includes('penilaian kinerja'));
      if (found) return found.title;
    }
    if (
      combined.includes('bos') ||
      combined.includes('keuangan') ||
      combined.includes('dana operasional') ||
      combined.includes('anggaran')
    ) {
      const found = indicators.find((i) => i.title.toLowerCase().includes('keuangan'));
      if (found) return found.title;
    }
    if (
      combined.includes('sarpras') ||
      combined.includes('sarana') ||
      combined.includes('prasarana') ||
      combined.includes('aset')
    ) {
      const found = indicators.find((i) => i.title.toLowerCase().includes('sarana'));
      if (found) return found.title;
    }
    if (
      combined.includes('kesiswaan') ||
      combined.includes('ekskul') ||
      combined.includes('ekstrakurikuler') ||
      combined.includes('disiplin')
    ) {
      const found = indicators.find((i) => i.title.toLowerCase().includes('kesiswaan'));
      if (found) return found.title;
    }
    if (
      combined.includes('komite') ||
      combined.includes('humas') ||
      combined.includes('masyarakat') ||
      combined.includes('publik')
    ) {
      const found = indicators.find((i) => i.title.toLowerCase().includes('masyarakat'));
      if (found) return found.title;
    }
    if (
      combined.includes('rapor pendidikan') ||
      combined.includes('pbd') ||
      combined.includes('eds') ||
      combined.includes('evaluasi diri')
    ) {
      const found = indicators.find(
        (i) =>
          i.title.toLowerCase().includes('rapor pendidikan') ||
          i.title.toLowerCase().includes('evaluasi diri')
      );
      if (found) return found.title;
    }
  } else if (role === 'tata_usaha') {
    if (
      combined.includes('surat') ||
      combined.includes('persuratan') ||
      combined.includes('agenda') ||
      combined.includes('ekspedisi')
    ) {
      const found = indicators.find((i) => i.title.toLowerCase().includes('persuratan'));
      if (found) return found.title;
    }
    if (
      combined.includes('dapodik') ||
      combined.includes('nisn') ||
      combined.includes('mutasi') ||
      combined.includes('verval') ||
      combined.includes('peserta didik')
    ) {
      const found = indicators.find(
        (i) => i.title.toLowerCase().includes('data pokok') || i.title.toLowerCase().includes('dapodik')
      );
      if (found) return found.title;
    }
    if (
      combined.includes('kepegawaian') ||
      combined.includes('kenaikan pangkat') ||
      combined.includes('kgb') ||
      combined.includes('cuti') ||
      combined.includes('absensi') ||
      combined.includes('gtk')
    ) {
      const found = indicators.find((i) => i.title.toLowerCase().includes('kepegawaian'));
      if (found) return found.title;
    }
    if (
      combined.includes('spj') ||
      combined.includes('bos') ||
      combined.includes('bku') ||
      combined.includes('lpj') ||
      combined.includes('keuangan')
    ) {
      const found = indicators.find(
        (i) => i.title.toLowerCase().includes('keuangan') || i.title.toLowerCase().includes('spj')
      );
      if (found) return found.title;
    }
    if (
      combined.includes('arsip') ||
      combined.includes('buku induk') ||
      combined.includes('ijazah') ||
      combined.includes('kearsipan') ||
      combined.includes('skhu')
    ) {
      const found = indicators.find(
        (i) => i.title.toLowerCase().includes('kearsipan') || i.title.toLowerCase().includes('buku induk')
      );
      if (found) return found.title;
    }
    if (
      combined.includes('legalisir') ||
      combined.includes('layanan') ||
      combined.includes('tamu') ||
      combined.includes('pelayanan')
    ) {
      const found = indicators.find(
        (i) => i.title.toLowerCase().includes('pelayanan') || i.title.toLowerCase().includes('legalisir')
      );
      if (found) return found.title;
    }
    if (
      combined.includes('inventaris') ||
      combined.includes('sarpras') ||
      combined.includes('barang') ||
      combined.includes('kib')
    ) {
      const found = indicators.find(
        (i) => i.title.toLowerCase().includes('inventaris') || i.title.toLowerCase().includes('sarpras')
      );
      if (found) return found.title;
    }
  }

  // Direct match with existing indicators
  const directMatch = indicators.find(
    (i) => i.title.toLowerCase() === rawIndicator.trim().toLowerCase()
  );
  if (directMatch) return directMatch.title;

  return rawIndicator.trim() || indicators[0]?.title || 'Tugas Pokok';
}

export async function parseEkinerjaOrRenkinExcel(params: {
  file: File;
  existingActivities: WorkActivityRecord[];
  existingIndicators: RenkinIndicatorItem[];
  defaultYear: number;
  defaultMonth: number;
  targetRole?: 'auto' | WorkPerformanceRoleType;
  currentUserId?: string;
}): Promise<ExcelImportParseResult> {
  const {
    file,
    existingActivities,
    existingIndicators,
    defaultYear,
    defaultMonth,
    targetRole,
    currentUserId,
  } = params;
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array', cellDates: true });

  const existingCodeSet = new Set(
    existingActivities
      .flatMap((a) => [a.sourceCode, a.kode])
      .map((c) => String(c || '').trim().toLowerCase())
      .filter(Boolean)
  );
  const existingStrictFingerprintSet = new Set(
    existingActivities.map((a) =>
      buildStrictActivityFingerprint({
        userId: a.userId || a.pegawaiNip || a.createdBy || currentUserId || '',
        date: a.date,
        jamMulai: a.jamMulai,
        jamSelesai: a.jamSelesai,
        aktivitas: a.aktivitas,
        keterangan: a.keterangan,
      })
    )
  );
  const existingLegacyFingerprintSet = new Set(
    existingActivities.map((a) => buildLegacyNoUserFingerprint(a))
  );
  const seenFileCodeSet = new Set<string>();
  const seenFileFingerprintSet = new Set<string>();

  const existingByTitle = new Map<string, RenkinIndicatorItem>();
  existingIndicators.forEach((ind) => {
    existingByTitle.set(normalizeTextKey(ind.title).replace(/^jumlah\s+/i, ''), ind);
  });

  const activities: ImportedActivityPreview[] = [];
  const renkinMap = new Map<string, ImportedRenkinPreview>();
  const warnings: string[] = [];
  let detectedMetadata: ExcelImportParseResult['detectedMetadata'] = {};
  let hasActivitySheet = false;
  let hasRenkinSheet = false;
  let sheetUsed: string | undefined;

  const fallbackDate = `${defaultYear}-${String(defaultMonth).padStart(2, '0')}-01`;

  // Prioritize sheet "Ekinerja_204043" or first sheet containing "WAKTU" & "KODE (jangan diubah)"
  const findSheetHeaderType = (rows: any[][]) => {
    let hasWaktuAndKode = false;
    let hasRenkinCols = false;
    for (let r = 0; r < Math.min(60, rows.length); r++) {
      const rowNorm = (rows[r] || []).map((v) => normalizeTextKey(v));
      const hasWaktu = rowNorm.some((c) => c === 'waktu' || c.includes('jam'));
      const hasKode = rowNorm.some((c) => c.includes('kode'));
      const hasAkt = rowNorm.some((c) => c === 'aktivitas' || c.includes('nama aktivitas'));
      if (hasWaktu && (hasKode || hasAkt)) {
        hasWaktuAndKode = true;
      }
      if (
        rowNorm.some(
          (c) =>
            c.includes('indikator kinerja individu') ||
            c === 'indikator kinerja' ||
            c.includes('rencana hasil kerja')
        )
      ) {
        hasRenkinCols = true;
      }
    }
    return { hasWaktuAndKode, hasRenkinCols };
  };

  const sheetEntries = workbook.SheetNames.map((name) => {
    const sheet = workbook.Sheets[name];
    const rows = sheet ? XLSX.utils.sheet_to_json<any[]>(sheet, { header: 1, defval: '' }) : [];
    const headerInfo = findSheetHeaderType(rows);
    return { name, rows, ...headerInfo };
  }).filter((s) => s.rows.length > 0);

  const exactETppSheet = sheetEntries.find(
    (s) => s.name.trim().toLowerCase() === 'ekinerja_204043'
  );
  const firstWaktuKodeSheet =
    exactETppSheet || sheetEntries.find((s) => s.hasWaktuAndKode);

  const sheetsToProcess = firstWaktuKodeSheet
    ? [
        firstWaktuKodeSheet,
        ...sheetEntries.filter((s) => s.name !== firstWaktuKodeSheet.name && s.hasRenkinCols && !s.hasWaktuAndKode),
      ]
    : sheetEntries;

  for (const entry of sheetsToProcess) {
    const { name: sheetName, rows } = entry;
    if (!sheetUsed && entry.hasWaktuAndKode) {
      sheetUsed = sheetName;
    }

    // Extract header metadata: NAMA, NIP/NRK, JABATAN, LOKASI, PENILAI
    for (let r = 0; r < Math.min(30, rows.length); r++) {
      const row = rows[r] || [];
      for (let c = 0; c < row.length; c++) {
        const cellText = String(row[c] ?? '').trim();
        if (!cellText) continue;
        const lower = cellText.toLowerCase().replace(/[:]/g, '').trim();
        const extracted = extractMetaCellValue(row, c);
        if (!extracted) continue;

        if (
          (lower === 'nama' ||
            lower.includes('nama pegawai') ||
            lower.includes('pegawai yang dinilai')) &&
          !detectedMetadata.pegawaiNama
        ) {
          detectedMetadata.pegawaiNama = extracted;
        } else if (
          (lower.includes('nip/nrk') ||
            lower.includes('nip / nrk') ||
            lower === 'nip' ||
            lower === 'nrk' ||
            lower.includes('ni pppk')) &&
          !detectedMetadata.pegawaiNip
        ) {
          detectedMetadata.pegawaiNip = extracted;
        } else if (
          (lower === 'jabatan' ||
            lower.includes('jabatan') ||
            lower.includes('penugasan') ||
            lower.includes('jenis ptk')) &&
          !detectedMetadata.pegawaiJabatan
        ) {
          detectedMetadata.pegawaiJabatan = extracted;
        } else if (
          (lower === 'lokasi' ||
            lower.includes('lokasi') ||
            lower.includes('unit kerja') ||
            lower.includes('instansi')) &&
          !detectedMetadata.lokasi
        ) {
          detectedMetadata.lokasi = extracted;
        } else if (
          (lower.includes('pejabat penilai') ||
            lower.includes('atasan langsung') ||
            lower === 'penilai') &&
          !detectedMetadata.penilaiNama
        ) {
          detectedMetadata.penilaiNama = extracted;
        }
      }
    }

    // Detect Renkin indicator template table vs e-TPP activity table
    let renkinHeaderRow = -1;
    const renkinCols = {
      no: -1,
      title: -1,
      targetTahunan: -1,
      satuan: -1,
      realization: -1,
      months: new Map<number, number>(),
    };

    let activityHeaderRow = -1;
    const activityCols = {
      tanggal: -1,
      waktu: -1,
      indikator: -1,
      aktivitas: -1,
      keterangan: -1,
      volume: -1,
      status: -1,
      kode: -1,
      jenis: -1,
    };

    for (let r = 0; r < Math.min(60, rows.length); r++) {
      const row = rows[r] || [];
      const rowNorm = row.map((v) => normalizeTextKey(v));

      const indCol = rowNorm.findIndex(
        (c) =>
          c.includes('indikator kinerja individu') ||
          c === 'indikator kinerja' ||
          c.includes('rencana hasil kerja')
      );
      if (indCol >= 0 && renkinHeaderRow === -1) {
        renkinHeaderRow = r;
        renkinCols.title = indCol;
        rowNorm.forEach((colTxt, idx) => {
          if (colTxt === 'no' || colTxt === 'no.') renkinCols.no = idx;
          if (colTxt.includes('target tahunan') || colTxt === 'target') {
            renkinCols.targetTahunan = idx;
          }
          if (colTxt.includes('satuan')) renkinCols.satuan = idx;
          if (
            colTxt.includes('realisasi') ||
            colTxt.includes('sifat') ||
            colTxt.includes('jenis target')
          ) {
            renkinCols.realization = idx;
          }
          const bMatch = colTxt.match(/(?:bulan|bln)?\s*(\d{1,2})$/);
          if (bMatch) {
            const mNum = Number(bMatch[1]);
            if (mNum >= 1 && mNum <= 12) renkinCols.months.set(mNum, idx);
          }
          INDONESIAN_MONTH_NAMES.forEach((mName, mIdx) => {
            const shortM = mName.slice(0, 3).toLowerCase();
            if (colTxt === mName.toLowerCase() || colTxt === shortM) {
              renkinCols.months.set(mIdx + 1, idx);
            }
          });
        });

        const nextRow = rows[r + 1];
        if (nextRow && renkinCols.months.size === 0) {
          nextRow.forEach((subVal, idx) => {
            const subNorm = normalizeTextKey(subVal);
            const subMatch = subNorm.match(/^(?:bulan|bln)?\s*(\d{1,2})$/);
            if (subMatch) {
              const mNum = Number(subMatch[1]);
              if (mNum >= 1 && mNum <= 12) renkinCols.months.set(mNum, idx);
            }
            INDONESIAN_MONTH_NAMES.forEach((mName, mIdx) => {
              if (subNorm === mName.toLowerCase() || subNorm === mName.slice(0, 3).toLowerCase()) {
                renkinCols.months.set(mIdx + 1, idx);
              }
            });
          });
        }
      }

      const aktCol = rowNorm.findIndex((c) => c === 'aktivitas' || c.includes('nama aktivitas'));
      const wktCol = rowNorm.findIndex((c) => c === 'waktu' || c.includes('jam'));
      const kodeCol = rowNorm.findIndex((c) => c.includes('kode'));
      if (
        (aktCol >= 0 || kodeCol >= 0) &&
        (wktCol >= 0 || rowNorm.some((c) => c.includes('indikator'))) &&
        activityHeaderRow === -1
      ) {
        activityHeaderRow = r;
        activityCols.aktivitas = aktCol;
        rowNorm.forEach((colTxt, idx) => {
          if (colTxt.includes('tanggal') || colTxt === 'tgl') activityCols.tanggal = idx;
          if (colTxt === 'waktu' || colTxt.includes('jam')) activityCols.waktu = idx;
          if (colTxt.includes('indikator')) activityCols.indikator = idx;
          if (colTxt.includes('keterangan') || colTxt.includes('laporan')) {
            activityCols.keterangan = idx;
          }
          if (colTxt.includes('volume') || colTxt === 'vol') activityCols.volume = idx;
          if (colTxt.includes('status')) activityCols.status = idx;
          if (colTxt.includes('kode')) activityCols.kode = idx;
          if (colTxt === 'jenis') activityCols.jenis = idx;
        });
      }
    }

    // Parse Renkin indicators if detected
    if (renkinHeaderRow >= 0 && renkinCols.title >= 0) {
      hasRenkinSheet = true;
      let autoNum = existingIndicators.length + 1;
      for (let r = renkinHeaderRow + 1; r < rows.length; r++) {
        const row = rows[r] || [];
        const rawTitle = String(row[renkinCols.title] ?? '').trim();
        if (!rawTitle || rawTitle.length < 3) continue;
        const lowerTitle = rawTitle.toLowerCase();
        if (
          lowerTitle === 'indikator kinerja individu' ||
          lowerTitle.startsWith('total') ||
          lowerTitle.startsWith('jumlah') ||
          /^\d+$/.test(rawTitle)
        ) {
          continue;
        }

        const rawNo = renkinCols.no >= 0 ? Number(row[renkinCols.no]) : NaN;
        const itemNumber = Number.isFinite(rawNo) && rawNo > 0 ? Math.round(rawNo) : autoNum++;
        const rawTargetYear =
          renkinCols.targetTahunan >= 0
            ? Number(String(row[renkinCols.targetTahunan]).replace(/[^\d.]/g, ''))
            : NaN;

        const monthlyTargets = Array.from({ length: 12 }, (_, idx) => {
          const colIdx = renkinCols.months.get(idx + 1);
          if (colIdx === undefined) return 0;
          const n = Number(String(row[colIdx] ?? '').replace(/[^\d.]/g, ''));
          return Number.isFinite(n) && n >= 0 ? n : 0;
        });

        const monthSum = monthlyTargets.reduce((a, b) => a + b, 0);
        const targetTahunan =
          Number.isFinite(rawTargetYear) && rawTargetYear > 0
            ? rawTargetYear
            : monthSum > 0
            ? monthSum
            : 12;

        if (monthSum === 0) {
          const perMonth = targetTahunan >= 12 ? Math.max(1, Math.round(targetTahunan / 12)) : 1;
          for (let i = 0; i < 12; i++) monthlyTargets[i] = perMonth;
        }

        const rawMode =
          renkinCols.realization >= 0
            ? String(row[renkinCols.realization] ?? '').toUpperCase()
            : '';
        const realizationMode: RenkinRealizationMode = rawMode.includes('ABSOLUT')
          ? 'ABSOLUT'
          : rawMode.includes('AKUMULASI')
          ? 'AKUMULASI'
          : targetTahunan <= 4
          ? 'ABSOLUT'
          : 'AKUMULASI';

        const satuan =
          renkinCols.satuan >= 0 && String(row[renkinCols.satuan] ?? '').trim()
            ? String(row[renkinCols.satuan]).trim()
            : 'Dokumen';

        const key = normalizeTextKey(rawTitle).replace(/^jumlah\s+/i, '');
        const existing = existingByTitle.get(key);
        const status: ImportedRenkinPreview['status'] = !existing
          ? 'new'
          : existing.targetTahunan !== targetTahunan ||
            existing.realizationMode !== realizationMode
          ? 'update'
          : 'unchanged';

        renkinMap.set(key, {
          tempId: `rk_imp_${r}_${Math.random().toString(36).slice(2, 7)}`,
          itemNumber,
          title: rawTitle,
          targetTahunan,
          targetBulanan: monthlyTargets,
          realizationMode,
          satuan,
          status,
          source: 'import_renkin',
          selected: status !== 'unchanged',
        });
      }
    }

    // Parse e-TPP / Ekinerja activity rows (A. AKTIVITAS UTAMA & B. AKTIVITAS UMUM)
    let currentSectionType: 'utama' | 'umum' = 'utama';
    let currentJenis: WorkActivityKind = 'Utama';
    let currentSectionDate: string | null = null;

    for (let r = 0; r < Math.min(12, rows.length); r++) {
      const joined = (rows[r] || []).join(' ');
      if (/tgl\s*:/i.test(joined)) break;
      const parsedDt = parseExcelDateCell(joined, defaultYear);
      if (parsedDt) {
        currentSectionDate = parsedDt;
        break;
      }
    }

    const effectiveUserId =
      String(currentUserId || detectedMetadata.pegawaiNip || detectedMetadata.pegawaiNama || 'endi_soeprapto').trim();

    const scanStartRow = activityHeaderRow >= 0 ? Math.max(0, activityHeaderRow - 5) : 0;
    for (let r = scanStartRow; r < rows.length; r++) {
      const row = rows[r] || [];
      const rowJoined = row.map((v) => String(v ?? '').trim()).filter(Boolean).join(' ');
      const rowJoinedLower = rowJoined.toLowerCase();

      if (!rowJoined) continue;

      // Detect section transitions A. AKTIVITAS UTAMA / B. AKTIVITAS UMUM
      if (
        /^\s*(?:a\.?\s*)?aktivitas\s+utama\b/i.test(rowJoined) ||
        rowJoinedLower.includes('a. aktivitas utama')
      ) {
        currentSectionType = 'utama';
        currentJenis = 'Utama';
        hasActivitySheet = true;
        if (!sheetUsed) sheetUsed = sheetName;
        continue;
      }
      if (
        /^\s*(?:b\.?\s*)?aktivitas\s+umum\b/i.test(rowJoined) ||
        rowJoinedLower.includes('b. aktivitas umum')
      ) {
        currentSectionType = 'umum';
        currentJenis = 'Umum';
        hasActivitySheet = true;
        if (!sheetUsed) sheetUsed = sheetName;
        continue;
      }

      // Detect table header row (or repeated header row after B. AKTIVITAS UMUM)
      const rowNorm = row.map((v) => normalizeTextKey(v));
      if (
        rowNorm.some((c) => c === 'aktivitas' || c.includes('nama aktivitas')) &&
        rowNorm.some((c) => c === 'waktu' || c.includes('indikator') || c.includes('kode'))
      ) {
        activityCols.aktivitas = rowNorm.findIndex(
          (c) => c === 'aktivitas' || c.includes('nama aktivitas')
        );
        rowNorm.forEach((colTxt, idx) => {
          if (colTxt.includes('tanggal') || colTxt === 'tgl') activityCols.tanggal = idx;
          if (colTxt === 'waktu' || colTxt.includes('jam')) activityCols.waktu = idx;
          if (colTxt.includes('indikator')) activityCols.indikator = idx;
          if (colTxt.includes('keterangan') || colTxt.includes('laporan')) {
            activityCols.keterangan = idx;
          }
          if (colTxt.includes('volume') || colTxt === 'vol') activityCols.volume = idx;
          if (colTxt.includes('status')) activityCols.status = idx;
          if (colTxt.includes('kode')) activityCols.kode = idx;
          if (colTxt === 'jenis') activityCols.jenis = idx;
        });
        continue;
      }

      // Check standalone date heading
      if (row.filter((v) => String(v ?? '').trim() !== '').length <= 2 && !/tgl\s*:/i.test(rowJoined)) {
        const maybeDt = parseExcelDateCell(rowJoined, defaultYear);
        if (maybeDt) {
          currentSectionDate = maybeDt;
          continue;
        }
      }

      if (activityCols.aktivitas < 0) continue;

      const activityName = String(row[activityCols.aktivitas] ?? '').trim();
      const rawWaktu = activityCols.waktu >= 0 ? row[activityCols.waktu] : '';
      const rawTanggal = activityCols.tanggal >= 0 ? row[activityCols.tanggal] : '';
      const waktuMeta = parseETppWaktuCell(
        rawWaktu,
        rawTanggal,
        currentSectionDate,
        fallbackDate,
        defaultYear
      );

      // Skip summary/blank rows that neither start with Tgl: nor carry an activity name
      if (!activityName || activityName.toLowerCase() === 'aktivitas') continue;
      if (activityName.toLowerCase().startsWith('total') && !waktuMeta.hasTglPrefix) continue;

      hasActivitySheet = true;
      if (!sheetUsed) sheetUsed = sheetName;

      const durationMinutes =
        waktuMeta.durationMinutes > 0 ? waktuMeta.durationMinutes : 60;

      const rawIndicator =
        activityCols.indikator >= 0 ? String(row[activityCols.indikator] ?? '').trim() : '';
      const description =
        activityCols.keterangan >= 0 ? String(row[activityCols.keterangan] ?? '').trim() : '';
      const { volume, satuanVolume } =
        activityCols.volume >= 0
          ? parseVolumeCell(row[activityCols.volume])
          : { volume: 1, satuanVolume: 'Dokumen' };
      const { statusValidasi, rawStatus, normalizedStatus } =
        activityCols.status >= 0
          ? normalizeValidationStatusDetailed(row[activityCols.status])
          : {
              statusValidasi: 'Belum validasi' as WorkActivityValidationStatus,
              rawStatus: 'Belum divalidasi',
              normalizedStatus: 'belum_validasi' as const,
            };
      const sourceCode =
        activityCols.kode >= 0 ? String(row[activityCols.kode] ?? '').trim() : '';

      const rawJenis =
        activityCols.jenis >= 0 ? normalizeTextKey(row[activityCols.jenis]) : '';
      const sectionType: 'utama' | 'umum' = rawJenis.includes('umum')
        ? 'umum'
        : rawJenis.includes('utama')
        ? 'utama'
        : currentSectionType;
      const jenis: WorkActivityKind = sectionType === 'umum' ? 'Umum' : 'Utama';

      const kode =
        sourceCode ||
        `IMP-${waktuMeta.date.replace(/-/g, '')}-${waktuMeta.startTime.replace(':', '')}-${Math.abs(
          activityName.split('').reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) | 0, 7)
        )}`;

      const strictFp = buildStrictActivityFingerprint({
        userId: effectiveUserId,
        date: waktuMeta.date,
        startTime: waktuMeta.startTime,
        endTime: waktuMeta.endTime,
        activityName,
        description,
      });
      const legacyFp = buildLegacyNoUserFingerprint({
        date: waktuMeta.date,
        startTime: waktuMeta.startTime,
        endTime: waktuMeta.endTime,
        activityName,
        description,
      });
      const normKode = (sourceCode || kode).toLowerCase();

      let isDuplicate = false;
      let duplicateReason = '';
      if (sourceCode && existingCodeSet.has(sourceCode.toLowerCase())) {
        isDuplicate = true;
        duplicateReason = `Kode "${sourceCode}" sudah tersimpan`;
      } else if (!sourceCode && existingCodeSet.has(normKode)) {
        isDuplicate = true;
        duplicateReason = `Kode "${kode}" sudah tersimpan`;
      } else if (
        existingStrictFingerprintSet.has(strictFp) ||
        existingLegacyFingerprintSet.has(legacyFp)
      ) {
        isDuplicate = true;
        duplicateReason = 'Kombinasi user + tanggal + jam + aktivitas + keterangan sudah ada';
      } else if (
        (sourceCode && seenFileCodeSet.has(sourceCode.toLowerCase())) ||
        seenFileCodeSet.has(normKode) ||
        seenFileFingerprintSet.has(strictFp)
      ) {
        isDuplicate = true;
        duplicateReason = 'Baris duplikat di dalam file';
      }

      if (sourceCode) seenFileCodeSet.add(sourceCode.toLowerCase());
      seenFileCodeSet.add(normKode);
      seenFileFingerprintSet.add(strictFp);

      const detRoleForMatch: WorkPerformanceRoleType | undefined =
        targetRole && targetRole !== 'auto' ? targetRole : undefined;

      const indMatch = matchEkinerjaIndicatorToFinalRenkin({
        rawIndicator,
        activityName,
        sectionType,
        indicators: existingIndicators,
        role: detRoleForMatch,
      });

      activities.push({
        tempId: `act_imp_${r}_${Math.random().toString(36).slice(2, 7)}`,
        userId: effectiveUserId,
        date: waktuMeta.date,
        jenis,
        sectionType,
        jamMulai: waktuMeta.startTime,
        jamSelesai: waktuMeta.endTime,
        startTime: waktuMeta.startTime,
        endTime: waktuMeta.endTime,
        waktuEfektif: durationMinutes,
        durationMinutes,
        indikatorKinerja: indMatch.matchedTitle,
        rawIndicator,
        aktivitas: activityName,
        activityName,
        keterangan: description,
        description,
        volume,
        satuanVolume,
        statusValidasi,
        rawStatus,
        normalizedStatus,
        kode,
        sourceCode: sourceCode || kode,
        matchedIndicatorId: indMatch.matchedIndicatorId,
        isMatchedRenkin: indMatch.isMatchedRenkin,
        isDuplicate,
        duplicateReason: isDuplicate ? duplicateReason : undefined,
        selected: !isDuplicate,
      });
    }
  }

  const sampleActivityTexts = activities.slice(0, 40).map((a) => a.aktivitas);
  const sampleIndicatorTitles = Array.from(renkinMap.values()).map((r) => r.title);
  const roleDetection = detectRoleFromImportContext({
    fileName: file.name,
    sheetNames: workbook.SheetNames,
    jabatan: detectedMetadata.pegawaiJabatan,
    nama: detectedMetadata.pegawaiNama,
    activityTexts: sampleActivityTexts,
    indicatorTitles: sampleIndicatorTitles,
  });

  const effectiveRole: WorkPerformanceRoleType =
    targetRole && targetRole !== 'auto' ? targetRole : roleDetection.role;

  detectedMetadata.targetRole = effectiveRole;
  detectedMetadata.roleLabel =
    effectiveRole === 'kepsek'
      ? 'Kepala Sekolah'
      : effectiveRole === 'tata_usaha'
      ? 'Tata Usaha (TU)'
      : 'Guru Kelas SD';
  detectedMetadata.detectionReason = roleDetection.reason;

  if (!detectedMetadata.pegawaiJabatan) {
    detectedMetadata.pegawaiJabatan =
      effectiveRole === 'kepsek'
        ? 'Kepala Sekolah'
        : effectiveRole === 'tata_usaha'
        ? 'Pelaksana Tata Usaha'
        : 'Guru Kelas';
  }

  const standardRoleIndicators = getDefaultRenkinIndicators(defaultYear, effectiveRole);

  if (effectiveRole === 'kepsek' || effectiveRole === 'tata_usaha') {
    standardRoleIndicators.forEach((std) => {
      const key = normalizeTextKey(std.title);
      if (!renkinMap.has(key)) {
        renkinMap.set(key, {
          tempId: `rk_${effectiveRole}_${std.itemNumber}_${Math.random().toString(36).slice(2, 6)}`,
          itemNumber: std.itemNumber,
          title: std.title,
          targetTahunan: std.targetTahunan,
          targetBulanan: std.targetBulanan,
          realizationMode: std.realizationMode,
          satuan: std.satuan,
          status: 'new',
          source: 'import_renkin',
          selected: true,
        });
      }
    });

    activities.forEach((act) => {
      if (act.sectionType === 'umum' && !act.rawIndicator) {
        act.indikatorKinerja = '';
        act.isMatchedRenkin = false;
        return;
      }
      const mapped = matchActivityToRoleIndicator(
        act.aktivitas,
        act.rawIndicator || act.indikatorKinerja,
        effectiveRole,
        standardRoleIndicators
      );
      act.indikatorKinerja = mapped;
      const found = standardRoleIndicators.find(
        (i) => i.title.trim().toLowerCase() === mapped.trim().toLowerCase()
      );
      act.matchedIndicatorId = found?.id;
      act.isMatchedRenkin = Boolean(found);
    });
  } else {
    // Re-run matching against final Guru indicators if existingIndicators was empty or custom
    const targetIndicators =
      existingIndicators.length > 0 ? existingIndicators : standardRoleIndicators;
    activities.forEach((act) => {
      if (!act.isMatchedRenkin) {
        const rematch = matchEkinerjaIndicatorToFinalRenkin({
          rawIndicator: act.rawIndicator || act.indikatorKinerja,
          activityName: act.activityName,
          sectionType: act.sectionType,
          indicators: targetIndicators,
          role: 'guru',
        });
        act.indikatorKinerja = rematch.matchedTitle;
        act.matchedIndicatorId = rematch.matchedIndicatorId;
        act.isMatchedRenkin = rematch.isMatchedRenkin;
      }
    });
  }

  if (activities.length === 0 && renkinMap.size === 0) {
    warnings.push(
      'Tidak ditemukan tabel aktivitas e-TPP (kolom WAKTU & KODE) maupun tabel Indikator Renkin yang dikenali pada file ini. Pastikan format kolom sesuai (.xls / .xlsx).'
    );
  }

  const detectedType: ExcelImportParseResult['detectedType'] =
    hasActivitySheet && hasRenkinSheet
      ? 'mixed'
      : hasRenkinSheet
      ? 'renkin_template'
      : 'ekinerja_activities';

  const duplicateCount = activities.filter((a) => a.isDuplicate).length;
  const newActivitiesCount = activities.length - duplicateCount;
  const utamaCount = activities.filter((a) => a.sectionType === 'utama').length;
  const umumCount = activities.filter((a) => a.sectionType === 'umum').length;
  const totalDurationMinutes = activities.reduce((acc, a) => acc + (a.durationMinutes || 0), 0);
  const readyDurationMinutes = activities
    .filter((a) => !a.isDuplicate)
    .reduce((acc, a) => acc + (a.durationMinutes || 0), 0);
  const totalVolume = activities.reduce((acc, a) => acc + (Number(a.volume) || 0), 0);
  const readyVolume = activities
    .filter((a) => !a.isDuplicate)
    .reduce((acc, a) => acc + (Number(a.volume) || 0), 0);

  const sortedDates = activities
    .map((a) => a.date)
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
    .sort();
  const dateRange =
    sortedDates.length > 0
      ? { start: sortedDates[0], end: sortedDates[sortedDates.length - 1] }
      : null;

  const matchedIndicatorCount = activities.filter((a) => a.isMatchedRenkin).length;
  const unmatchedIndicatorCount = activities.length - matchedIndicatorCount;

  return {
    fileName: file.name,
    detectedType,
    activities,
    duplicateCount,
    newActivitiesCount,
    renkinPreviews: Array.from(renkinMap.values()).sort((a, b) => a.itemNumber - b.itemNumber),
    summary: {
      totalRows: activities.length,
      utamaCount,
      umumCount,
      readyCount: newActivitiesCount,
      duplicateCount,
      totalDurationMinutes,
      readyDurationMinutes,
      totalVolume,
      readyVolume,
      dateRange,
      matchedIndicatorCount,
      unmatchedIndicatorCount,
      sheetUsed,
    },
    detectedMetadata,
    warnings,
  };
}

export function exportWorkActivitiesToExcel(params: {
  activities: WorkActivityRecord[];
  profileSettings: WorkPerformanceProfileSettings;
  year: number;
  month: number;
}): void {
  const { activities, profileSettings, year, month } = params;
  const monthName = INDONESIAN_MONTH_NAMES[month - 1] || String(month);
  const utama = activities.filter((a) => a.jenis === 'Utama');
  const umum = activities.filter((a) => a.jenis === 'Umum');

  const sheetRows: any[][] = [
    ['LAPORAN AKTIVITAS HARIAN & KINERJA PEGAWAI (SERBU 21)'],
    [`Pegawai yang Dinilai: ${profileSettings.pegawaiNama}`, '', `NI PPPK / NIP: ${profileSettings.pegawaiNip || '-'}`],
    [`Pejabat Penilai Kinerja: ${profileSettings.penilaiNama}`, '', `Periode: ${monthName} ${year}`],
    [],
    ['A. AKTIVITAS UTAMA'],
    ['NO', 'TANGGAL', 'WAKTU', 'INDIKATOR RENCANA KINERJA', 'AKTIVITAS', 'KETERANGAN', 'VOLUME', 'STATUS', 'KODE (jangan diubah)'],
    ...utama.map((a, idx) => [
      idx + 1,
      a.date,
      `${a.jamMulai} - ${a.jamSelesai}`,
      a.indikatorKinerja,
      a.aktivitas,
      a.keterangan,
      `${a.volume} ${a.satuanVolume || 'Dokumen'}`.trim(),
      a.statusValidasi,
      a.kode,
    ]),
    [],
    ['B. AKTIVITAS UMUM'],
    ['NO', 'TANGGAL', 'WAKTU', 'INDIKATOR RENCANA KINERJA', 'AKTIVITAS', 'KETERANGAN', 'VOLUME', 'STATUS', 'KODE (jangan diubah)'],
    ...umum.map((a, idx) => [
      idx + 1,
      a.date,
      `${a.jamMulai} - ${a.jamSelesai}`,
      a.indikatorKinerja,
      a.aktivitas,
      a.keterangan,
      `${a.volume} ${a.satuanVolume || 'Dokumen'}`.trim(),
      a.statusValidasi,
      a.kode,
    ]),
  ];

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet(sheetRows);
  ws['!cols'] = [
    { wch: 5 },
    { wch: 13 },
    { wch: 16 },
    { wch: 38 },
    { wch: 36 },
    { wch: 36 },
    { wch: 14 },
    { wch: 16 },
    { wch: 24 },
  ];
  XLSX.utils.book_append_sheet(wb, ws, `Ekinerja_${monthName}_${year}`);
  XLSX.writeFile(
    wb,
    `Ekinerja_${profileSettings.pegawaiNama.replace(/[^a-zA-Z0-9]+/g, '_')}_${year}_${String(month).padStart(2, '0')}.xlsx`
  );
}

// ============================================================================
// FIRESTORE PERSISTENCE + LOCAL CACHE (schools/{npsn}/work_activities & renkin_indicators)
// ============================================================================

export function getStoredWorkActivitiesLocal(): WorkActivityRecord[] {
  try {
    const raw = localStorage.getItem(LOCAL_WORK_ACTIVITIES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveStoredWorkActivitiesLocal(items: WorkActivityRecord[]): void {
  try {
    safeSetLocalStorage(LOCAL_WORK_ACTIVITIES_KEY, JSON.stringify(items));
  } catch {
    // Ignore storage quota warning
  }
}

export function subscribeWorkActivities(
  npsn: string | undefined,
  onData: (items: WorkActivityRecord[]) => void
): () => void {
  const safeNpsn = cleanTenantId(npsn || DEFAULT_NPSN) || DEFAULT_NPSN;
  const cached = getStoredWorkActivitiesLocal();
  if (cached.length > 0) {
    onData(cached);
  }

  const colRef = collection(db, SCHOOLS_COLLECTION, safeNpsn, WORK_ACTIVITIES_SUBCOLLECTION);
  const q = query(colRef);
  let cancelled = false;

  if (!isFirestoreQuotaPaused()) {
    void getDocs(q)
      .then((snapshot) => {
        if (cancelled) return;
        const list: WorkActivityRecord[] = [];
        snapshot.forEach((d) => {
          const data = d.data() as Partial<WorkActivityRecord>;
          if (!data || !data.date || !data.aktivitas) return;
          list.push({
            id: data.id || d.id,
            npsn: data.npsn || safeNpsn,
            userId: data.userId,
            date: data.date,
            jenis: data.jenis === 'Umum' ? 'Umum' : 'Utama',
            sectionType: data.sectionType,
            jamMulai: data.jamMulai || '07:00',
            jamSelesai: data.jamSelesai || '08:00',
            waktuEfektif: Number(data.waktuEfektif) || 0,
            indikatorId: data.indikatorId,
            indikatorKinerja: data.indikatorKinerja || '',
            rawIndicator: data.rawIndicator,
            aktivitas: data.aktivitas,
            keterangan: data.keterangan || '',
            volume: Number(data.volume) || 1,
            satuanVolume: data.satuanVolume || 'Dokumen',
            statusValidasi:
              data.statusValidasi === 'Disetujui' || data.statusValidasi === 'Ditolak'
                ? data.statusValidasi
                : 'Belum validasi',
            rawStatus: data.rawStatus,
            normalizedStatus: data.normalizedStatus,
            kode: data.kode || d.id,
            sourceCode: data.sourceCode || data.kode || d.id,
            pegawaiNama: data.pegawaiNama,
            pegawaiNip: data.pegawaiNip,
            createdBy: data.createdBy,
            createdAt: data.createdAt || new Date().toISOString(),
            updatedAt: data.updatedAt || new Date().toISOString(),
          });
        });
        list.sort((a, b) => b.date.localeCompare(a.date) || a.jamMulai.localeCompare(b.jamMulai));
        saveStoredWorkActivitiesLocal(list);
        onData(list);
      })
      .catch((err) => {
        if (isQuotaExhaustedError(err)) markFirestoreQuotaPaused(err);
        console.warn('[workPerformance] Fetch work_activities warning:', err);
      });
  }

  return () => {
    cancelled = true;
  };
}

function stripUndefinedFields<T extends Record<string, any>>(obj: T): Partial<T> {
  const out: Partial<T> = {};
  Object.keys(obj).forEach((k) => {
    if (obj[k] !== undefined) {
      out[k as keyof T] = obj[k];
    }
  });
  return out;
}

export async function saveWorkActivity(
  npsn: string | undefined,
  record: WorkActivityRecord
): Promise<void> {
  guardReadOnlyFirestore('Simpan Aktivitas Kinerja');
  if (isFirestoreQuotaPaused()) return;
  const safeNpsn = cleanTenantId(npsn || DEFAULT_NPSN) || DEFAULT_NPSN;
  const docId = cleanTenantId(record.id) || `act_${Date.now()}`;
  const cleanRecord = stripUndefinedFields({
    ...record,
    id: docId,
    npsn: safeNpsn,
    updatedAt: new Date().toISOString(),
  });

  try {
    await setDoc(
      doc(db, SCHOOLS_COLLECTION, safeNpsn, WORK_ACTIVITIES_SUBCOLLECTION, docId),
      {
        ...cleanRecord,
        serverUpdatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch (err) {
    if (isQuotaExhaustedError(err)) {
      markFirestoreQuotaPaused(err);
      return;
    }
    throw err;
  }
}

export async function saveWorkActivitiesBatch(
  npsn: string | undefined,
  records: WorkActivityRecord[]
): Promise<number> {
  guardReadOnlyFirestore('Impor Batch Aktivitas Kinerja');
  if (records.length === 0 || isFirestoreQuotaPaused()) return 0;
  const safeNpsn = cleanTenantId(npsn || DEFAULT_NPSN) || DEFAULT_NPSN;
  let savedCount = 0;

  try {
    for (let i = 0; i < records.length; i += 300) {
      if (isFirestoreQuotaPaused()) break;
      const chunk = records.slice(i, i + 300);
      const batch = writeBatch(db);
      chunk.forEach((rec) => {
        const docId = cleanTenantId(rec.id) || `act_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        const cleanRec = stripUndefinedFields({
          ...rec,
          id: docId,
          npsn: safeNpsn,
        });
        batch.set(
          doc(db, SCHOOLS_COLLECTION, safeNpsn, WORK_ACTIVITIES_SUBCOLLECTION, docId),
          {
            ...cleanRec,
            serverUpdatedAt: serverTimestamp(),
          },
          { merge: true }
        );
      });
      await batch.commit();
      savedCount += chunk.length;
    }
  } catch (err) {
    if (isQuotaExhaustedError(err)) {
      markFirestoreQuotaPaused(err);
      return savedCount;
    }
    throw err;
  }

  return savedCount;
}

export async function deleteWorkActivity(
  npsn: string | undefined,
  activityId: string
): Promise<void> {
  guardReadOnlyFirestore('Hapus Aktivitas Kinerja');
  if (isFirestoreQuotaPaused()) return;
  const safeNpsn = cleanTenantId(npsn || DEFAULT_NPSN) || DEFAULT_NPSN;
  const docId = cleanTenantId(activityId);
  if (!docId) return;
  try {
    await deleteDoc(doc(db, SCHOOLS_COLLECTION, safeNpsn, WORK_ACTIVITIES_SUBCOLLECTION, docId));
  } catch (err) {
    if (isQuotaExhaustedError(err)) {
      markFirestoreQuotaPaused(err);
      return;
    }
    throw err;
  }
}

function shouldReplaceWithUploadedFinalIndicators(
  indicators: RenkinIndicatorItem[],
  schemaVersion?: string
): boolean {
  if (schemaVersion === LATEST_GURU_RENKIN_SCHEMA_VERSION) return false;
  if (!Array.isArray(indicators) || indicators.length === 0) return true;
  const isKepsekOrTu = indicators.some(
    (i) =>
      String(i.id || '').includes('_ks_') ||
      String(i.id || '').includes('_tu_') ||
      String(i.title || '').toLowerCase().includes('persuratan') ||
      String(i.title || '').toLowerCase().includes('supervisi akademik')
  );
  if (isKepsekOrTu) return false;
  return true;
}

export function getStoredRenkinIndicatorsLocal(year: number): RenkinYearConfigDoc {
  try {
    const raw = localStorage.getItem(`${LOCAL_RENKIN_CONFIG_PREFIX}${year}`);
    if (raw) {
      const parsed = JSON.parse(raw) as RenkinYearConfigDoc;
      if (parsed && Array.isArray(parsed.indicators) && parsed.indicators.length > 0) {
        if (!shouldReplaceWithUploadedFinalIndicators(parsed.indicators, parsed.schemaVersion)) {
          return parsed;
        }
        const migrated: RenkinYearConfigDoc = {
          ...parsed,
          indicators: getDefaultRenkinIndicators(year),
          schemaVersion: LATEST_GURU_RENKIN_SCHEMA_VERSION,
          updatedAt: new Date().toISOString(),
        };
        try {
          safeSetLocalStorage(`${LOCAL_RENKIN_CONFIG_PREFIX}${year}`, JSON.stringify(migrated));
        } catch {
          // Ignore storage error
        }
        return migrated;
      }
    }
  } catch {
    // Ignore storage error
  }
  return {
    year,
    npsn: DEFAULT_NPSN,
    indicators: getDefaultRenkinIndicators(year),
    item1213Mode: 'both',
    schemaVersion: LATEST_GURU_RENKIN_SCHEMA_VERSION,
    updatedAt: new Date().toISOString(),
    updatedBy: 'system',
  };
}

export function subscribeRenkinIndicators(
  npsn: string | undefined,
  year: number,
  onData: (docData: RenkinYearConfigDoc) => void
): () => void {
  const safeNpsn = cleanTenantId(npsn || DEFAULT_NPSN) || DEFAULT_NPSN;
  const local = getStoredRenkinIndicatorsLocal(year);
  onData(local);

  const docRef = doc(
    db,
    SCHOOLS_COLLECTION,
    safeNpsn,
    RENKIN_INDICATORS_SUBCOLLECTION,
    String(year)
  );
  let cancelled = false;

  if (!isFirestoreQuotaPaused()) {
    void getDoc(docRef)
      .then((snap) => {
        if (cancelled) return;
        if (!snap.exists()) {
          onData(getStoredRenkinIndicatorsLocal(year));
          return;
        }
        const data = snap.data() as Partial<RenkinYearConfigDoc>;
        const rawIndicators =
          Array.isArray(data.indicators) && data.indicators.length > 0
            ? data.indicators
            : getDefaultRenkinIndicators(year);

        const needsMigration = shouldReplaceWithUploadedFinalIndicators(
          rawIndicators,
          data.schemaVersion
        );
        const indicators = needsMigration
          ? getDefaultRenkinIndicators(year)
          : rawIndicators;

        const normalized: RenkinYearConfigDoc = {
          year,
          npsn: safeNpsn,
          indicators,
          item1213Mode:
            data.item1213Mode === 'item12_only' || data.item1213Mode === 'item13_only'
              ? data.item1213Mode
              : 'both',
          schemaVersion: needsMigration
            ? LATEST_GURU_RENKIN_SCHEMA_VERSION
            : data.schemaVersion || LATEST_GURU_RENKIN_SCHEMA_VERSION,
          updatedAt: needsMigration
            ? new Date().toISOString()
            : data.updatedAt || new Date().toISOString(),
          updatedBy: data.updatedBy || 'admin',
        };
        try {
          safeSetLocalStorage(`${LOCAL_RENKIN_CONFIG_PREFIX}${year}`, JSON.stringify(normalized));
        } catch {
          // Ignore storage error
        }
        onData(normalized);
      })
      .catch((err) => {
        if (isQuotaExhaustedError(err)) markFirestoreQuotaPaused(err);
        console.warn('[workPerformance] Fetch renkin_indicators warning:', err);
      });
  }

  return () => {
    cancelled = true;
  };
}

export async function saveRenkinIndicatorsForYear(params: {
  npsn?: string;
  year: number;
  indicators: RenkinIndicatorItem[];
  item1213Mode: RenkinItem1213Mode;
  updatedBy: string;
}): Promise<RenkinYearConfigDoc> {
  guardReadOnlyFirestore('Simpan Indikator Renkin');
  const safeNpsn = cleanTenantId(params.npsn || DEFAULT_NPSN) || DEFAULT_NPSN;
  const payload: RenkinYearConfigDoc = {
    year: params.year,
    npsn: safeNpsn,
    indicators: params.indicators,
    item1213Mode: params.item1213Mode,
    schemaVersion: LATEST_GURU_RENKIN_SCHEMA_VERSION,
    updatedAt: new Date().toISOString(),
    updatedBy: params.updatedBy,
  };
  try {
    safeSetLocalStorage(`${LOCAL_RENKIN_CONFIG_PREFIX}${params.year}`, JSON.stringify(payload));
  } catch {
    // Ignore storage error
  }
  if (!isFirestoreQuotaPaused()) {
    try {
      await setDoc(
        doc(db, SCHOOLS_COLLECTION, safeNpsn, RENKIN_INDICATORS_SUBCOLLECTION, String(params.year)),
        {
          ...payload,
          serverUpdatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    } catch (err) {
      if (isQuotaExhaustedError(err)) {
        markFirestoreQuotaPaused(err);
        return payload;
      }
      throw err;
    }
  }
  return payload;
}

export function getStoredWorkPerformanceProfileLocal(
  schoolProfile?: SchoolProfile,
  teachers: Teacher[] = []
): WorkPerformanceProfileSettings {
  const base = buildInitialWorkPerformanceProfile(schoolProfile, teachers);
  try {
    const raw = localStorage.getItem(LOCAL_EKINERJA_PROFILE_KEY);
    if (!raw) return base;
    const parsed = JSON.parse(raw) as Partial<WorkPerformanceProfileSettings>;
    return {
      ...base,
      ...parsed,
      pegawaiNama: parsed.pegawaiNama || base.pegawaiNama,
      penilaiNama: parsed.penilaiNama || base.penilaiNama,
      unitKerja: parsed.unitKerja || base.unitKerja,
      dailyEffectiveMinutes: Number(parsed.dailyEffectiveMinutes) || 300,
      includeSaturday: Boolean(parsed.includeSaturday),
      item1213Mode:
        parsed.item1213Mode === 'item12_only' || parsed.item1213Mode === 'item13_only'
          ? parsed.item1213Mode
          : 'both',
      customHolidays: Array.isArray(parsed.customHolidays) ? parsed.customHolidays : [],
    };
  } catch {
    return base;
  }
}

export function subscribeWorkPerformanceProfile(
  npsn: string | undefined,
  schoolProfile: SchoolProfile | undefined,
  teachers: Teacher[],
  onData: (settings: WorkPerformanceProfileSettings) => void
): () => void {
  const safeNpsn = cleanTenantId(npsn || DEFAULT_NPSN) || DEFAULT_NPSN;
  onData(getStoredWorkPerformanceProfileLocal(schoolProfile, teachers));

  const docRef = doc(db, SCHOOLS_COLLECTION, safeNpsn, 'settings', EKINERJA_PROFILE_SETTING_DOC_ID);
  let cancelled = false;

  if (!isFirestoreQuotaPaused()) {
    void getDoc(docRef)
      .then((snap) => {
        if (cancelled || !snap.exists()) return;
        const base = buildInitialWorkPerformanceProfile(schoolProfile, teachers);
        const data = snap.data() as Partial<WorkPerformanceProfileSettings>;
        const merged: WorkPerformanceProfileSettings = {
          ...base,
          ...data,
          pegawaiNama: data.pegawaiNama || base.pegawaiNama,
          penilaiNama: data.penilaiNama || base.penilaiNama,
          unitKerja: data.unitKerja || base.unitKerja,
          dailyEffectiveMinutes: Number(data.dailyEffectiveMinutes) || 300,
          includeSaturday: Boolean(data.includeSaturday),
          item1213Mode:
            data.item1213Mode === 'item12_only' || data.item1213Mode === 'item13_only'
              ? data.item1213Mode
              : 'both',
          customHolidays: Array.isArray(data.customHolidays) ? data.customHolidays : [],
        };
        try {
          safeSetLocalStorage(LOCAL_EKINERJA_PROFILE_KEY, JSON.stringify(merged));
        } catch {
          // Ignore storage error
        }
        onData(merged);
      })
      .catch((err) => {
        if (isQuotaExhaustedError(err)) markFirestoreQuotaPaused(err);
        console.warn('[workPerformance] Fetch ekinerja_profile warning:', err);
      });
  }

  return () => {
    cancelled = true;
  };
}

export async function saveWorkPerformanceProfile(
  npsn: string | undefined,
  settings: WorkPerformanceProfileSettings,
  updatedBy: string
): Promise<WorkPerformanceProfileSettings> {
  guardReadOnlyFirestore('Simpan Profil Kinerja Pegawai');
  const safeNpsn = cleanTenantId(npsn || DEFAULT_NPSN) || DEFAULT_NPSN;
  const normalized: WorkPerformanceProfileSettings = {
    ...settings,
    dailyEffectiveMinutes: Math.max(60, Math.min(600, Number(settings.dailyEffectiveMinutes) || 300)),
    updatedAt: new Date().toISOString(),
    updatedBy,
  };
  try {
    safeSetLocalStorage(LOCAL_EKINERJA_PROFILE_KEY, JSON.stringify(normalized));
  } catch {
    // Ignore storage error
  }
  if (!isFirestoreQuotaPaused()) {
    try {
      await setDoc(
        doc(db, SCHOOLS_COLLECTION, safeNpsn, 'settings', EKINERJA_PROFILE_SETTING_DOC_ID),
        {
          ...normalized,
          serverUpdatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    } catch (err) {
      if (isQuotaExhaustedError(err)) {
        markFirestoreQuotaPaused(err);
        return normalized;
      }
      throw err;
    }
  }
  return normalized;
}

// ============================================================================
// PENILAIAN PERILAKU ASN (BerAKHLAK — KEPALA SEKOLAH) & CAPAIAN BULANAN
// ============================================================================

export const BEHAVIOR_SCORE_CRITERIA: Record<
  BehaviorScoreValue,
  { nilai: BehaviorScoreValue; keterangan: string; pengkategorian: BehaviorCategoryLabel }
> = {
  1: {
    nilai: 1,
    keterangan: 'belum secara konsisten menjalankan nilai dasar ASN',
    pengkategorian: 'Di bawah ekspektasi',
  },
  2: {
    nilai: 2,
    keterangan: 'secara konsisten telah menjalankan nilai dasar ASN',
    pengkategorian: 'Sesuai ekspektasi',
  },
  3: {
    nilai: 3,
    keterangan: 'konsisten menjalankan nilai dasar ASN dan menjadi teladan melampaui harapan',
    pengkategorian: 'Di atas ekspektasi',
  },
};

export const BEHAVIOR_ASPECT_TEMPLATES: Array<{
  aspectKey: BehaviorAspectKey;
  aspectName: string;
  uraian: string;
}> = [
  {
    aspectKey: 'berorientasi_pelayanan',
    aspectName: 'Berorientasi Pelayanan',
    uraian:
      'Memahami dan memenuhi kebutuhan masyarakat, ramah, cekatan, solutif, dan dapat diandalkan serta melakukan perbaikan tiada henti',
  },
  {
    aspectKey: 'akuntabel',
    aspectName: 'Akuntabel',
    uraian:
      'Melaksanakan tugas dengan jujur, bertanggung jawab, cermat, disiplin, dan berintegritas tinggi, menggunakan kekayaan dan barang milik negara secara bertanggung jawab, efektif, dan efisien serta tidak menyalahgunakan kewenangan jabatan',
  },
  {
    aspectKey: 'kompeten',
    aspectName: 'Kompeten',
    uraian:
      'Meningkatkan kompetensi diri untuk menjawab tantangan yang selalu berubah, membantu orang lain belajar serta melaksanakan tugas dengan kualitas terbaik',
  },
  {
    aspectKey: 'harmonis',
    aspectName: 'Harmonis',
    uraian:
      'Menghargai setiap orang apapun latar belakangnya, suka menolong orang lain serta membangun lingkungan kerja yang kondusif',
  },
  {
    aspectKey: 'loyal',
    aspectName: 'Loyal',
    uraian:
      'Memegang teguh ideologi Pancasila, Undang-Undang Dasar Negara Republik Indonesia tahun 1945, setia kepada NKRI serta pemerintahan yang sah, menjaga nama baik sesama ASN, Pimpinan, Instansi, dan Negara serta menjaga rahasia jabatan dan negara',
  },
  {
    aspectKey: 'adaptif',
    aspectName: 'Adaptif',
    uraian:
      'Cepat menyesuaikan diri menghadapi perubahan, terus berinovasi dan mengembangkan kreativitas serta bertindak proaktif',
  },
  {
    aspectKey: 'kolaboratif',
    aspectName: 'Kolaboratif',
    uraian:
      'Memberi kesempatan kepada berbagai pihak untuk berkontribusi, terbuka dalam bekerja sama untuk menghasilkan nilai tambah serta menggerakkan pemanfaatan berbagai sumber daya untuk tujuan bersama',
  },
];

export function getBehaviorCriterion(nilai: number): {
  nilai: BehaviorScoreValue;
  keterangan: string;
  pengkategorian: BehaviorCategoryLabel;
} {
  if (nilai === 3) return BEHAVIOR_SCORE_CRITERIA[3];
  if (nilai === 2) return BEHAVIOR_SCORE_CRITERIA[2];
  return BEHAVIOR_SCORE_CRITERIA[1];
}

export function createDefaultBehaviorRatings(defaultScore: BehaviorScoreValue = 2): BehaviorAspectRating[] {
  const criterion = getBehaviorCriterion(defaultScore);
  return BEHAVIOR_ASPECT_TEMPLATES.map((tpl) => ({
    aspectKey: tpl.aspectKey,
    aspectName: tpl.aspectName,
    uraian: tpl.uraian,
    nilai: criterion.nilai,
    keterangan: criterion.keterangan,
    pengkategorian: criterion.pengkategorian,
  }));
}

export function computeBehaviorSummary(ratings: BehaviorAspectRating[]): {
  totalNilai: number;
  rataRataNilai: number;
  predikatPerilaku: BehaviorCategoryLabel;
} {
  if (!ratings || ratings.length === 0) {
    return { totalNilai: 0, rataRataNilai: 0, predikatPerilaku: 'Di bawah ekspektasi' };
  }
  const totalNilai = ratings.reduce((acc, r) => acc + (Number(r.nilai) || 1), 0);
  const rataRataNilai = Math.round((totalNilai / ratings.length) * 100) / 100;
  let predikatPerilaku: BehaviorCategoryLabel = 'Sesuai ekspektasi';
  if (rataRataNilai >= 2.5) {
    predikatPerilaku = 'Di atas ekspektasi';
  } else if (rataRataNilai < 1.75) {
    predikatPerilaku = 'Di bawah ekspektasi';
  }
  return { totalNilai, rataRataNilai, predikatPerilaku };
}

export function classifyWorkResultCategory(
  minutesPercent: number,
  indicatorPercent: number
): BehaviorCategoryLabel {
  const combined = Math.round(minutesPercent * 0.6 + indicatorPercent * 0.4);
  if (combined >= 95) return 'Di atas ekspektasi';
  if (combined >= 75) return 'Sesuai ekspektasi';
  return 'Di bawah ekspektasi';
}

export type PeriodicPerformancePredicate =
  | 'Sangat Baik'
  | 'Baik'
  | 'Butuh Perbaikan'
  | 'Kurang / Misconduct'
  | 'Sangat Kurang';

export function computeMonthlyPerformancePredicate(
  hasilKerja: BehaviorCategoryLabel,
  perilakuKerja: BehaviorCategoryLabel
): PeriodicPerformancePredicate {
  if (hasilKerja === 'Di atas ekspektasi' && perilakuKerja === 'Di atas ekspektasi') {
    return 'Sangat Baik';
  }
  if (hasilKerja !== 'Di bawah ekspektasi' && perilakuKerja !== 'Di bawah ekspektasi') {
    return 'Baik';
  }
  if (hasilKerja === 'Di bawah ekspektasi' && perilakuKerja !== 'Di bawah ekspektasi') {
    return 'Butuh Perbaikan';
  }
  if (hasilKerja !== 'Di bawah ekspektasi' && perilakuKerja === 'Di bawah ekspektasi') {
    return 'Kurang / Misconduct';
  }
  return 'Sangat Kurang';
}

const PREDICATE_ORDINAL_SCORE: Record<PeriodicPerformancePredicate, number> = {
  'Sangat Baik': 5,
  Baik: 4,
  'Butuh Perbaikan': 3,
  'Kurang / Misconduct': 2,
  'Sangat Kurang': 1,
};

export function computeAnnualPredicateFromMonthlyPredicates(
  predicates: PeriodicPerformancePredicate[]
): {
  predicate?: PeriodicPerformancePredicate;
  averageScore: number;
  count: number;
} {
  if (!predicates || predicates.length === 0) {
    return { predicate: undefined, averageScore: 0, count: 0 };
  }
  const sum = predicates.reduce((acc, p) => acc + (PREDICATE_ORDINAL_SCORE[p] || 0), 0);
  const avg = sum / predicates.length;
  let predicate: PeriodicPerformancePredicate = 'Sangat Kurang';
  if (avg >= 4.5) predicate = 'Sangat Baik';
  else if (avg >= 3.5) predicate = 'Baik';
  else if (avg >= 2.5) predicate = 'Butuh Perbaikan';
  else if (avg >= 1.5) predicate = 'Kurang / Misconduct';
  return {
    predicate,
    averageScore: Math.round(avg * 100) / 100,
    count: predicates.length,
  };
}

export interface MonthlyAchievementRow {
  month: number;
  monthName: string;
  effectiveWorkDays: number;
  targetMinutes: number;
  realizedMinutes: number;
  minutesPercent: number;
  activityCount: number;
  approvedCount: number;
  scheduledIndicatorsCount: number;
  completedIndicatorsCount: number;
  indicatorPercent: number;
  hasilKerjaCategory: BehaviorCategoryLabel;
  behaviorRecord?: BehaviorAssessmentRecord;
  periodicPredicate?: PeriodicPerformancePredicate;
}

export function computeYearlyMonthlyTrend(params: {
  year: number;
  activities: WorkActivityRecord[];
  indicators: RenkinIndicatorItem[];
  item1213Mode: RenkinItem1213Mode;
  kaldikDays: KaldikDay[];
  profileSettings: WorkPerformanceProfileSettings;
  behaviorRecords: BehaviorAssessmentRecord[];
  targetTeacherName: string;
  realizations?: IndicatorRealizationRecord[];
}): MonthlyAchievementRow[] {
  const {
    year,
    activities,
    indicators,
    item1213Mode,
    kaldikDays,
    profileSettings,
    behaviorRecords,
    targetTeacherName,
    realizations = [],
  } = params;
  const normTarget = normalizeTextKey(targetTeacherName);

  return Array.from({ length: 12 }, (_, idx) => {
    const month = idx + 1;
    const prefix = `${year}-${String(month).padStart(2, '0')}`;
    const cal = getMonthWorkCalendarStats({
      year,
      month,
      kaldikDays,
      customHolidays: profileSettings.customHolidays,
      dailyEffectiveMinutes: profileSettings.dailyEffectiveMinutes || 300,
      includeSaturday: profileSettings.includeSaturday,
    });
    const mActs = activities.filter((a) => a.date.startsWith(prefix));
    const realizedMinutes = mActs
      .filter((a) => a.statusValidasi !== 'Ditolak')
      .reduce((acc, a) => acc + (Number(a.waktuEfektif) || 0), 0);
    const approvedCount = mActs.filter((a) => a.statusValidasi === 'Disetujui').length;
    const countedMinutes =
      cal.monthlyTargetMinutes > 0
        ? Math.min(realizedMinutes, cal.monthlyTargetMinutes)
        : 0;
    const minutesPercent =
      cal.monthlyTargetMinutes > 0
        ? Math.min(100, Math.round((countedMinutes / cal.monthlyTargetMinutes) * 100))
        : 0;

    const indProg = computeRenkinProgress({
      indicators,
      activities,
      year,
      month,
      item1213Mode,
      realizations,
    });
    const scheduled = indProg.filter((p) => p.targetBulan > 0);
    const completed = scheduled.filter((p) => p.realisasiBulan >= p.targetBulan);
    const indicatorPercent =
      scheduled.length > 0
        ? Math.round(
            scheduled.reduce((acc, p) => acc + p.percentBulan, 0) / scheduled.length
          )
        : 100;

    const hasilKerjaCategory = classifyWorkResultCategory(minutesPercent, indicatorPercent);

    const behaviorRecord = behaviorRecords.find(
      (b) =>
        b.year === year &&
        b.month === month &&
        (normalizeTextKey(b.teacherName) === normTarget ||
          (normTarget.includes('endi') && normalizeTextKey(b.teacherName).includes('endi')))
    );

    const periodicPredicate = behaviorRecord
      ? computeMonthlyPerformancePredicate(hasilKerjaCategory, behaviorRecord.predikatPerilaku)
      : undefined;

    return {
      month,
      monthName: INDONESIAN_MONTH_NAMES[idx],
      effectiveWorkDays: cal.effectiveWorkDays,
      targetMinutes: cal.monthlyTargetMinutes,
      realizedMinutes,
      minutesPercent,
      activityCount: mActs.length,
      approvedCount,
      scheduledIndicatorsCount: scheduled.length,
      completedIndicatorsCount: completed.length,
      indicatorPercent,
      hasilKerjaCategory,
      behaviorRecord,
      periodicPredicate,
    };
  });
}

export function getStoredBehaviorAssessmentsLocal(): BehaviorAssessmentRecord[] {
  try {
    const raw = localStorage.getItem(LOCAL_BEHAVIOR_ASSESSMENTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveStoredBehaviorAssessmentsLocal(items: BehaviorAssessmentRecord[]): void {
  try {
    safeSetLocalStorage(LOCAL_BEHAVIOR_ASSESSMENTS_KEY, JSON.stringify(items));
  } catch {
    // Ignore storage error
  }
}

export function subscribeBehaviorAssessments(
  npsn: string | undefined,
  onData: (items: BehaviorAssessmentRecord[]) => void
): () => void {
  const safeNpsn = cleanTenantId(npsn || DEFAULT_NPSN) || DEFAULT_NPSN;
  const cached = getStoredBehaviorAssessmentsLocal();
  if (cached.length > 0) {
    onData(cached);
  }

  const colRef = collection(db, SCHOOLS_COLLECTION, safeNpsn, BEHAVIOR_ASSESSMENTS_SUBCOLLECTION);
  const q = query(colRef);
  let cancelled = false;

  if (!isFirestoreQuotaPaused()) {
    void getDocs(q)
      .then((snapshot) => {
        if (cancelled) return;
        const list: BehaviorAssessmentRecord[] = [];
        snapshot.forEach((d) => {
          const data = d.data() as Partial<BehaviorAssessmentRecord>;
          if (!data || !data.teacherName || !data.year || !data.month) return;
          list.push({
            id: data.id || d.id,
            npsn: data.npsn || safeNpsn,
            year: Number(data.year),
            month: Number(data.month),
            teacherId: data.teacherId || d.id,
            nrk: data.nrk || '',
            teacherName: data.teacherName,
            jabatan: data.jabatan || 'GURU AHLI PERTAMA',
            unitKerja: data.unitKerja || 'SDN RAWA BADAK UTARA 21',
            ratings: Array.isArray(data.ratings) ? data.ratings : createDefaultBehaviorRatings(2),
            totalNilai: Number(data.totalNilai) || 0,
            rataRataNilai: Number(data.rataRataNilai) || 0,
            predikatPerilaku:
              data.predikatPerilaku === 'Di atas ekspektasi' ||
              data.predikatPerilaku === 'Di bawah ekspektasi'
                ? data.predikatPerilaku
                : 'Sesuai ekspektasi',
            catatanPenilai: data.catatanPenilai || '',
            penilaiNama: data.penilaiNama || 'Darti Isyanti, M.Pd',
            penilaiNip: data.penilaiNip || '',
            updatedAt: data.updatedAt || new Date().toISOString(),
            updatedBy: data.updatedBy || 'Kepala Sekolah',
          });
        });
        saveStoredBehaviorAssessmentsLocal(list);
        onData(list);
      })
      .catch((err) => {
        if (isQuotaExhaustedError(err)) markFirestoreQuotaPaused(err);
        console.warn('[workPerformance] Fetch behavior_assessments warning:', err);
      });
  }

  return () => {
    cancelled = true;
  };
}

export async function saveBehaviorAssessment(
  npsn: string | undefined,
  record: BehaviorAssessmentRecord
): Promise<void> {
  guardReadOnlyFirestore('Simpan Penilaian Perilaku Pegawai');
  const safeNpsn = cleanTenantId(npsn || DEFAULT_NPSN) || DEFAULT_NPSN;
  const docId = cleanTenantId(record.id) || `${record.year}_${String(record.month).padStart(2, '0')}_pegawai`;
  const cleanRecord: BehaviorAssessmentRecord = {
    ...record,
    id: docId,
    npsn: safeNpsn,
    updatedAt: new Date().toISOString(),
  };

  const existingLocal = getStoredBehaviorAssessmentsLocal().filter((x) => x.id !== docId);
  saveStoredBehaviorAssessmentsLocal([cleanRecord, ...existingLocal]);

  if (isFirestoreQuotaPaused()) return;
  try {
    await setDoc(
      doc(db, SCHOOLS_COLLECTION, safeNpsn, BEHAVIOR_ASSESSMENTS_SUBCOLLECTION, docId),
      {
        ...cleanRecord,
        serverUpdatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch (err) {
    if (isQuotaExhaustedError(err)) {
      markFirestoreQuotaPaused(err);
      return;
    }
    throw err;
  }
}

// ============================================================================
// REALISASI INDIKATOR KINERJA (indicator_realizations) & 3 RUMUS PERSENTASE
// ============================================================================

export function getStoredIndicatorRealizationsLocal(): IndicatorRealizationRecord[] {
  try {
    const raw = localStorage.getItem(LOCAL_INDICATOR_REALIZATIONS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveStoredIndicatorRealizationsLocal(items: IndicatorRealizationRecord[]): void {
  try {
    safeSetLocalStorage(LOCAL_INDICATOR_REALIZATIONS_KEY, JSON.stringify(items));
  } catch {
    // Ignore storage error
  }
}

export function buildIndicatorRealizationDocId(
  year: number,
  month: number,
  indicatorId: string,
  teacherId?: string
): string {
  const safeInd = cleanTenantId(indicatorId) || `ind_${Date.now()}`;
  const cleanT = cleanTenantId(teacherId || '');
  const isPrimaryEndi =
    !cleanT || cleanT === 'endi_soeprapto' || cleanT.toLowerCase().includes('endi');
  if (!isPrimaryEndi) {
    return `${year}_${String(month).padStart(2, '0')}_${cleanT}_${safeInd}`.slice(0, 150);
  }
  return `${year}_${String(month).padStart(2, '0')}_${safeInd}`.slice(0, 150);
}

export function doesIndicatorRealizationBelongToTeacher(
  rec: IndicatorRealizationRecord,
  teacherId?: string,
  teacherName?: string
): boolean {
  const tId = (teacherId || '').trim().toLowerCase();
  const tName = (teacherName || '').trim().toLowerCase();
  const isPrimaryEndi =
    !tId ||
    tId === 'endi_soeprapto' ||
    tId.includes('endi') ||
    tName.includes('endi soeprapto');

  if (isPrimaryEndi) {
    if (!rec.teacherId && !rec.teacherName) return true;
    const rId = (rec.teacherId || '').trim().toLowerCase();
    const rName = (rec.teacherName || '').trim().toLowerCase();
    return (
      rId === 'endi_soeprapto' ||
      rId.includes('endi') ||
      (tId !== '' && rId === tId) ||
      rName.includes('endi')
    );
  }

  const rId = (rec.teacherId || '').trim().toLowerCase();
  const rName = (rec.teacherName || '').trim().toLowerCase();
  if (tId && rId && rId === tId) return true;
  if (tName && rName && rName === tName) return true;
  return false;
}

export function subscribeIndicatorRealizations(
  npsn: string | undefined,
  onData: (items: IndicatorRealizationRecord[]) => void
): () => void {
  const safeNpsn = cleanTenantId(npsn || DEFAULT_NPSN) || DEFAULT_NPSN;
  const cached = getStoredIndicatorRealizationsLocal();
  if (cached.length > 0) {
    onData(cached);
  }

  const colRef = collection(db, SCHOOLS_COLLECTION, safeNpsn, INDICATOR_REALIZATIONS_SUBCOLLECTION);
  const q = query(colRef);
  let cancelled = false;

  if (!isFirestoreQuotaPaused()) {
    void getDocs(q)
      .then((snapshot) => {
        if (cancelled) return;
        const list: IndicatorRealizationRecord[] = [];
        snapshot.forEach((d) => {
          const data = d.data() as Partial<IndicatorRealizationRecord>;
          if (!data || !data.indicatorId || !data.year || !data.month) return;
          list.push({
            id: data.id || d.id,
            npsn: data.npsn || safeNpsn,
            year: Number(data.year),
            month: Number(data.month),
            ...(data.teacherId ? { teacherId: String(data.teacherId) } : {}),
            ...(data.teacherName ? { teacherName: String(data.teacherName) } : {}),
            indicatorId: String(data.indicatorId),
            indicatorTitle: String(data.indicatorTitle || ''),
            targetBulan: Math.max(0, Number(data.targetBulan) || 0),
            realisasi: Math.max(0, Number(data.realisasi) || 0),
            keterangan: data.keterangan || '',
            ...(data.kepsekVerified !== undefined ? { kepsekVerified: Boolean(data.kepsekVerified) } : {}),
            ...(data.kepsekRealisasi !== undefined
              ? { kepsekRealisasi: Math.max(0, Number(data.kepsekRealisasi) || 0) }
              : {}),
            ...(data.kepsekVerifiedAt ? { kepsekVerifiedAt: String(data.kepsekVerifiedAt) } : {}),
            ...(data.kepsekVerifiedBy ? { kepsekVerifiedBy: String(data.kepsekVerifiedBy) } : {}),
            ...(data.kepsekNote ? { kepsekNote: String(data.kepsekNote) } : {}),
            updatedAt: data.updatedAt || new Date().toISOString(),
            updatedBy: data.updatedBy || 'Pegawai',
          });
        });
        saveStoredIndicatorRealizationsLocal(list);
        onData(list);
      })
      .catch((err) => {
        if (isQuotaExhaustedError(err)) markFirestoreQuotaPaused(err);
        console.warn('[workPerformance] Fetch indicator_realizations warning:', err);
      });
  }

  return () => {
    cancelled = true;
  };
}

export async function saveIndicatorRealization(
  npsn: string | undefined,
  record: IndicatorRealizationRecord
): Promise<IndicatorRealizationRecord> {
  guardReadOnlyFirestore('Simpan Realisasi Indikator Kinerja');
  const safeNpsn = cleanTenantId(npsn || DEFAULT_NPSN) || DEFAULT_NPSN;
  const docId =
    cleanTenantId(record.id) ||
    buildIndicatorRealizationDocId(record.year, record.month, record.indicatorId, record.teacherId);
  const cleanRecord: IndicatorRealizationRecord = {
    id: docId,
    npsn: safeNpsn,
    year: Number(record.year),
    month: Number(record.month),
    ...(record.teacherId ? { teacherId: String(record.teacherId).slice(0, 160) } : {}),
    ...(record.teacherName ? { teacherName: String(record.teacherName).slice(0, 200) } : {}),
    indicatorId: String(record.indicatorId).slice(0, 160),
    indicatorTitle: String(record.indicatorTitle || '').slice(0, 500),
    targetBulan: Math.max(0, Number(record.targetBulan) || 0),
    realisasi: Math.max(0, Number(record.realisasi) || 0),
    keterangan: String(record.keterangan || '').slice(0, 2000),
    ...(record.kepsekVerified !== undefined
      ? { kepsekVerified: Boolean(record.kepsekVerified) }
      : {}),
    ...(record.kepsekRealisasi !== undefined
      ? { kepsekRealisasi: Math.max(0, Number(record.kepsekRealisasi) || 0) }
      : {}),
    ...(record.kepsekVerifiedAt
      ? { kepsekVerifiedAt: String(record.kepsekVerifiedAt).slice(0, 60) }
      : {}),
    ...(record.kepsekVerifiedBy
      ? { kepsekVerifiedBy: String(record.kepsekVerifiedBy).slice(0, 200) }
      : {}),
    ...(record.kepsekNote ? { kepsekNote: String(record.kepsekNote).slice(0, 2000) } : {}),
    updatedAt: new Date().toISOString(),
    updatedBy: String(record.updatedBy || 'Pegawai').slice(0, 200),
  };

  const existingLocal = getStoredIndicatorRealizationsLocal().filter((x) => x.id !== docId);
  saveStoredIndicatorRealizationsLocal([cleanRecord, ...existingLocal]);

  if (!isFirestoreQuotaPaused()) {
    try {
      await setDoc(
        doc(db, SCHOOLS_COLLECTION, safeNpsn, INDICATOR_REALIZATIONS_SUBCOLLECTION, docId),
        {
          ...cleanRecord,
          serverUpdatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    } catch (err) {
      if (isQuotaExhaustedError(err)) {
        markFirestoreQuotaPaused(err);
        return cleanRecord;
      }
      throw err;
    }
  }

  return cleanRecord;
}

export async function deleteIndicatorRealization(
  npsn: string | undefined,
  docId: string
): Promise<void> {
  guardReadOnlyFirestore('Hapus Realisasi Indikator Kinerja');
  const safeNpsn = cleanTenantId(npsn || DEFAULT_NPSN) || DEFAULT_NPSN;
  const cleanId = cleanTenantId(docId);
  if (!cleanId) return;

  const existingLocal = getStoredIndicatorRealizationsLocal().filter((x) => x.id !== cleanId);
  saveStoredIndicatorRealizationsLocal(existingLocal);

  if (isFirestoreQuotaPaused()) return;
  try {
    await deleteDoc(
      doc(db, SCHOOLS_COLLECTION, safeNpsn, INDICATOR_REALIZATIONS_SUBCOLLECTION, cleanId)
    );
  } catch (err) {
    if (isQuotaExhaustedError(err)) {
      markFirestoreQuotaPaused(err);
      return;
    }
    throw err;
  }
}

export interface ThreePerformancePercentagesSummary {
  jumlahNilaiPerilaku: number;
  countedNilaiPerilaku: number;
  perilakuDenominator: number;
  perilakuPenilaianPercent: number;
  perilakuPercent: number;
  totalNilaiIndikator: number;
  jumlahIndikator: number;
  realisasiIndikatorTahunanPercent: number;
  scheduledTotalNilaiBulan: number;
  scheduledCountBulan: number;
  realisasiIndikatorBulanPercent: number;
  realisasiIndikatorPercent: number;
  totalWaktuAktivitasMenit: number;
  targetWaktuKinerjaBulanMenit: number;
  countedWaktuAktivitasMenit: number;
  aktivitasPercent: number;
}

const trunc2Pct = (val: number): number => Math.floor((val + 1e-9) * 100) / 100;

export function computeThreePerformancePercentages(params: {
  jumlahNilaiPerilaku: number;
  renkinProgress: RenkinIndicatorProgress[];
  totalWaktuAktivitasMenit: number;
  targetWaktuKinerjaBulanMenit: number;
}): ThreePerformancePercentagesSummary {
  const {
    jumlahNilaiPerilaku,
    renkinProgress,
    totalWaktuAktivitasMenit,
    targetWaktuKinerjaBulanMenit,
  } = params;

  // 1a. Perhitungan Penilaian Perilaku: (jumlah nilai perilaku / 14) * 100%
  //     Contoh: 17 / 14 * 100 = 121,42%
  // 1b. Persentase Perilaku (Cap 14): (min(jumlah nilai perilaku, 14) / 14) * 100%
  //     Contoh: 18 -> tetap dihitung 14 -> 14 / 14 * 100 = 100%
  const safePerilakuNilai = Math.max(0, Number(jumlahNilaiPerilaku) || 0);
  const perilakuDenominator = 14;
  const countedNilaiPerilaku = Math.min(safePerilakuNilai, perilakuDenominator);
  const perilakuPenilaianPercent = trunc2Pct((safePerilakuNilai / perilakuDenominator) * 100);
  const perilakuPercent = trunc2Pct((countedNilaiPerilaku / perilakuDenominator) * 100);

  // 2. Persentase Realisasi Indikator (Bulan Terpilih):
  //    (jumlah nilai indikator di bulan terpilih / jumlah indikator yang ada di bulan terpilih) * 100%
  const scheduledMonthRows = renkinProgress.filter((r) => r.targetBulan > 0);
  const scheduledCountBulan = scheduledMonthRows.length;
  const scheduledTotalNilaiBulan = trunc2Pct(
    scheduledMonthRows.reduce((acc, row) => {
      const target = Math.max(1, row.targetBulan);
      const score = Math.min(1, Math.max(0, row.realisasiBulan) / target);
      return acc + score;
    }, 0)
  );
  const realisasiIndikatorBulanPercent =
    scheduledCountBulan > 0
      ? trunc2Pct((scheduledTotalNilaiBulan / scheduledCountBulan) * 100)
      : 0;

  // Tahunan (sebagai informasi pelengkap)
  const jumlahIndikator = renkinProgress.length;
  const totalNilaiIndikator = trunc2Pct(
    renkinProgress.reduce((acc, row) => {
      const target = Math.max(1, row.targetTahunan);
      const score = Math.min(1, Math.max(0, row.realisasiTahunan) / target);
      return acc + score;
    }, 0)
  );
  const realisasiIndikatorTahunanPercent =
    jumlahIndikator > 0 ? trunc2Pct((totalNilaiIndikator / jumlahIndikator) * 100) : 0;

  // 3. Persentase Aktivitas (Dibatasi Maksimum Target Bulanan):
  // (min(total waktu aktivitas yang dibuat, target waktu kinerja per bulan) / target waktu kinerja per bulan) * 100%
  const safeRawMinutes = Math.max(0, Number(totalWaktuAktivitasMenit) || 0);
  const safeTargetMinutes = Math.max(0, Number(targetWaktuKinerjaBulanMenit) || 0);
  const countedWaktuAktivitasMenit =
    safeTargetMinutes > 0 ? Math.min(safeRawMinutes, safeTargetMinutes) : 0;
  const aktivitasPercent =
    safeTargetMinutes > 0
      ? trunc2Pct((countedWaktuAktivitasMenit / safeTargetMinutes) * 100)
      : 0;

  return {
    jumlahNilaiPerilaku: safePerilakuNilai,
    countedNilaiPerilaku,
    perilakuDenominator,
    perilakuPenilaianPercent,
    perilakuPercent,
    totalNilaiIndikator,
    jumlahIndikator,
    realisasiIndikatorTahunanPercent,
    scheduledTotalNilaiBulan,
    scheduledCountBulan,
    realisasiIndikatorBulanPercent,
    realisasiIndikatorPercent: realisasiIndikatorBulanPercent,
    totalWaktuAktivitasMenit: safeRawMinutes,
    targetWaktuKinerjaBulanMenit: safeTargetMinutes,
    countedWaktuAktivitasMenit,
    aktivitasPercent,
  };
}

export function exportMonthlyPerformanceToExcel(params: {
  year: number;
  month: number;
  profileSettings: WorkPerformanceProfileSettings;
  trend: MonthlyAchievementRow[];
  renkinProgress: RenkinIndicatorProgress[];
  behaviorRecord?: BehaviorAssessmentRecord;
}): void {
  const { year, month, profileSettings, trend, renkinProgress, behaviorRecord } = params;
  const monthName = INDONESIAN_MONTH_NAMES[month - 1] || String(month);
  const currentRow = trend.find((r) => r.month === month);

  const wb = XLSX.utils.book_new();

  const summaryRows: any[][] = [
    [`CAPAIAN KINERJA BULANAN — ${monthName.toUpperCase()} ${year}`],
    [`Pegawai yang Dinilai: ${profileSettings.pegawaiNama}`, `NI PPPK / NIP: ${profileSettings.pegawaiNip || '-'}`],
    [`Pejabat Penilai Kinerja: ${profileSettings.penilaiNama}`, `Unit Kerja: ${profileSettings.unitKerja}`],
    [],
    ['RINGKASAN BULAN BERJALAN'],
    ['Hari Kerja Efektif', currentRow?.effectiveWorkDays ?? 0],
    ['Target Menit Efektif', currentRow?.targetMinutes ?? 0],
    ['Realisasi Menit Efektif', currentRow?.realizedMinutes ?? 0],
    ['Capaian Menit (%)', `${currentRow?.minutesPercent ?? 0}%`],
    ['Indikator Dijadwalkan Bulan Ini', currentRow?.scheduledIndicatorsCount ?? 0],
    ['Indikator Tercapai Bulan Ini', currentRow?.completedIndicatorsCount ?? 0],
    ['Capaian Indikator (%)', `${currentRow?.indicatorPercent ?? 0}%`],
    ['Predikat Hasil Kerja', currentRow?.hasilKerjaCategory ?? '-'],
    ['Predikat Perilaku Kerja (Kepsek)', behaviorRecord?.predikatPerilaku ?? 'Belum Dinilai'],
    ['Rata-Rata Skor Perilaku (1-3)', behaviorRecord?.rataRataNilai ?? '-'],
    ['Predikat Kinerja Periodik Bulanan', currentRow?.periodicPredicate ?? '-'],
    [],
    ['REKAPITULASI CAPAIAN BULANAN (JANUARI - DESEMBER)'],
    [
      'Bulan',
      'Hari Efektif',
      'Target Menit',
      'Realisasi Menit',
      'Capaian Menit (%)',
      'Indikator Terjadwal',
      'Indikator Tercapai',
      'Capaian Indikator (%)',
      'Hasil Kerja',
      'Perilaku Kerja',
      'Predikat Bulanan',
    ],
    ...trend.map((r) => [
      r.monthName,
      r.effectiveWorkDays,
      r.targetMinutes,
      r.realizedMinutes,
      `${r.minutesPercent}%`,
      r.scheduledIndicatorsCount,
      r.completedIndicatorsCount,
      `${r.indicatorPercent}%`,
      r.hasilKerjaCategory,
      r.behaviorRecord ? `${r.behaviorRecord.predikatPerilaku} (${r.behaviorRecord.rataRataNilai})` : 'Belum Dinilai',
      r.periodicPredicate || '-',
    ]),
  ];

  const wsSummary = XLSX.utils.aoa_to_sheet(summaryRows);
  wsSummary['!cols'] = [
    { wch: 28 },
    { wch: 14 },
    { wch: 14 },
    { wch: 15 },
    { wch: 16 },
    { wch: 18 },
    { wch: 18 },
    { wch: 18 },
    { wch: 20 },
    { wch: 24 },
    { wch: 18 },
  ];
  XLSX.utils.book_append_sheet(wb, wsSummary, 'Capaian_Bulanan');

  const scheduledRenkinProgress = renkinProgress.filter((p) => p.targetBulan > 0);
  const renkinRows: any[][] = [
    ['NO', 'INDIKATOR RENCANA KINERJA', 'MODE', 'TARGET BULAN INI', 'REALISASI BULAN INI', 'CAPAIAN BULAN (%)', 'TARGET TAHUNAN', 'REALISASI TAHUNAN', 'CAPAIAN TAHUNAN (%)'],
    ...scheduledRenkinProgress.map((p) => [
      p.indicator.itemNumber,
      p.indicator.title,
      p.indicator.realizationMode,
      p.targetBulan,
      p.realisasiBulan,
      `${p.percentBulan}%`,
      p.targetTahunan,
      p.realisasiTahunan,
      `${p.percentTahunan}%`,
    ]),
  ];
  const wsRenkin = XLSX.utils.aoa_to_sheet(renkinRows);
  wsRenkin['!cols'] = [
    { wch: 6 },
    { wch: 48 },
    { wch: 12 },
    { wch: 16 },
    { wch: 18 },
    { wch: 18 },
    { wch: 16 },
    { wch: 18 },
    { wch: 18 },
  ];
  XLSX.utils.book_append_sheet(wb, wsRenkin, 'Realisasi_Indikator_Bulan');

  if (behaviorRecord) {
    const behRows: any[][] = [
      [`PENILAIAN PERILAKU ASN — ${behaviorRecord.teacherName} (${monthName} ${year})`],
      [`Pejabat Penilai: ${behaviorRecord.penilaiNama}`, `Predikat: ${behaviorRecord.predikatPerilaku}`],
      [],
      ['NO', 'ASPEK YANG DINILAI', 'URAIAN', 'NILAI (1-3)', 'KETERANGAN', 'PENGKATEGORIAN'],
      ...behaviorRecord.ratings.map((rt, idx) => [
        idx + 1,
        rt.aspectName,
        rt.uraian,
        rt.nilai,
        rt.keterangan,
        rt.pengkategorian,
      ]),
    ];
    const wsBeh = XLSX.utils.aoa_to_sheet(behRows);
    wsBeh['!cols'] = [
      { wch: 5 },
      { wch: 24 },
      { wch: 54 },
      { wch: 12 },
      { wch: 40 },
      { wch: 22 },
    ];
    XLSX.utils.book_append_sheet(wb, wsBeh, 'Penilaian_Perilaku');
  }

  XLSX.writeFile(
    wb,
    `Capaian_Kinerja_${profileSettings.pegawaiNama.replace(/[^a-zA-Z0-9]+/g, '_')}_${monthName}_${year}.xlsx`
  );
}

export function exportYearlyPerformanceToExcel(params: {
  year: number;
  profileSettings: WorkPerformanceProfileSettings;
  trend: MonthlyAchievementRow[];
  renkinProgress: RenkinIndicatorProgress[];
}): void {
  const { year, profileSettings, trend, renkinProgress } = params;
  const wb = XLSX.utils.book_new();

  const totalWorkDays = trend.reduce((a, r) => a + r.effectiveWorkDays, 0);
  const totalTargetMinutes = trend.reduce((a, r) => a + r.targetMinutes, 0);
  const totalRealizedMinutes = trend.reduce((a, r) => a + r.realizedMinutes, 0);

  const summaryRows: any[][] = [
    [`REKAPITULASI CAPAIAN KINERJA TAHUNAN — TAHUN ${year}`],
    [`Pegawai yang Dinilai: ${profileSettings.pegawaiNama}`, `NI PPPK / NIP: ${profileSettings.pegawaiNip || '-'}`],
    [`Pejabat Penilai Kinerja: ${profileSettings.penilaiNama}`, `Unit Kerja: ${profileSettings.unitKerja}`],
    [],
    [
      'Bulan',
      'Hari Efektif',
      'Target Menit',
      'Realisasi Menit',
      'Capaian Menit (%)',
      'Indikator Terjadwal',
      'Indikator Tercapai',
      'Capaian Indikator (%)',
      'Hasil Kerja',
      'Perilaku Kerja',
      'Predikat Bulanan',
    ],
    ...trend.map((r) => [
      r.monthName,
      r.effectiveWorkDays,
      r.targetMinutes,
      r.realizedMinutes,
      `${r.minutesPercent}%`,
      r.scheduledIndicatorsCount,
      r.completedIndicatorsCount,
      `${r.indicatorPercent}%`,
      r.hasilKerjaCategory,
      r.behaviorRecord ? `${r.behaviorRecord.predikatPerilaku} (${r.behaviorRecord.rataRataNilai})` : 'Belum Dinilai',
      r.periodicPredicate || '-',
    ]),
    [],
    [
      'TOTAL TAHUNAN',
      totalWorkDays,
      totalTargetMinutes,
      totalRealizedMinutes,
      `${totalTargetMinutes > 0 ? Math.min(100, Math.round((totalRealizedMinutes / totalTargetMinutes) * 100)) : 0}%`,
    ],
  ];

  const wsSummary = XLSX.utils.aoa_to_sheet(summaryRows);
  wsSummary['!cols'] = [
    { wch: 22 },
    { wch: 13 },
    { wch: 14 },
    { wch: 15 },
    { wch: 16 },
    { wch: 18 },
    { wch: 18 },
    { wch: 18 },
    { wch: 22 },
    { wch: 26 },
    { wch: 20 },
  ];
  XLSX.utils.book_append_sheet(wb, wsSummary, `Rekap_Tahunan_${year}`);

  const renkinRows: any[][] = [
    ['NO', 'INDIKATOR RENCANA KINERJA', 'MODE', 'TARGET TAHUNAN', 'REALISASI TAHUNAN', 'TOTAL MENIT TAHUNAN', 'CAPAIAN TAHUNAN (%)'],
    ...renkinProgress.map((p) => [
      p.indicator.itemNumber,
      p.indicator.title,
      p.indicator.realizationMode,
      p.targetTahunan,
      p.realisasiTahunan,
      p.totalMinutesTahunan,
      `${p.percentTahunan}%`,
    ]),
  ];
  const wsRenkin = XLSX.utils.aoa_to_sheet(renkinRows);
  wsRenkin['!cols'] = [
    { wch: 6 },
    { wch: 52 },
    { wch: 12 },
    { wch: 16 },
    { wch: 18 },
    { wch: 20 },
    { wch: 18 },
  ];
  XLSX.utils.book_append_sheet(wb, wsRenkin, `Realisasi_Tahunan_${year}`);

  XLSX.writeFile(
    wb,
    `Rekap_Capaian_Kinerja_Tahunan_${profileSettings.pegawaiNama.replace(/[^a-zA-Z0-9]+/g, '_')}_${year}.xlsx`
  );
}

