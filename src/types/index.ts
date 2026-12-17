export interface SchoolProfile {
  name: string;
  npsn: string;
  kecamatan: string;
  kota: string;
  provinsi: string;
  alamat: string;
  schoolStatus?: 'negeri' | 'swasta'; // 'negeri' = Permendagri 47/2021 BMD, 'swasta' = Yayasan
  inventoryRooms?: string[]; // Daftar ruangan kustom untuk modul Inventaris & KIR
  kepalaSekolah: {
    nama: string;
    status: 'PNS' | 'PPPK' | 'KKI' | 'Honor';
    nip: string;
  };
  logoKemendikbudUrl: string;
  logoSekolahUrl: string;
  adminFotoUrl?: string;
  loginBackgroundUrl?: string;
  activeAcademicYear?: string;
  activeSemester?: string;
  academicYears?: string[];
  proctorPin?: string;
  examLockEnabled?: boolean;
  showStudentScoreImmediate?: boolean;
  isLearningAdminPublic?: boolean;
  raporTanggal?: string;
  raporTanggalSemester1?: string;
  raporTanggalSemester2?: string;
  reportDate?: string | null;
  dynamicTheme?: DynamicThemeConfig;
}

export type DynamicThemeMode = 'light' | 'dark';

export interface DynamicThemeScheme {
  bg: string;
  surface: string;
  primary: string;
  secondary: string;
  accent: string;
  text: string;
  muted: string;
  border: string;
  rationale: string;
}

export interface DynamicThemeConfig {
  enabled: boolean;
  mode: DynamicThemeMode;
  versionKey?: string; // 'V1.0' .. 'V26.0' atau 'custom'
  versionTitle?: string; // misal 'V1.0 Anoa Perintis'
  faunaElement?: string;
  lightingMood?: string;
  wallpaperUrl?: string;
  syncLoginWallpaper?: boolean;
  autoFollowAppVersion?: boolean;
  activeScheme: DynamicThemeScheme;
  lightScheme: DynamicThemeScheme;
  darkScheme: DynamicThemeScheme;
  contrastSummary?: {
    lightTextOnBg: number;
    lightTextOnSurface: number;
    lightOnPrimary: number;
    darkTextOnBg: number;
    darkTextOnSurface: number;
    darkOnPrimary: number;
  };
  updatedAt: string;
  updatedBy: string;
}

export interface InventoryItem {
  id: string;
  npsn: string;
  kodeBarang: string; // Permendagri 47/2021 code for Negeri (e.g. 1.3.2.10.01.02.001)
  nibar: string; // Nomor Identitas Barang
  nomorRegister: string; // e.g. 0001
  kodeYayasan?: string; // For Swasta
  namaBarang: string;
  merkTipe: string;
  ukuranBahan: string;
  tahunPerolehan: string;
  sumberDana: string; // BOS Reguler, BOP, Hibah, APBD, Yayasan, Komite
  hargaPerolehan: number; // Nilai Aset (Rp)
  lokasiRuangan: string; // Kelas 1A, Ruang Guru, Perpustakaan, Gudang, dll.
  keadaanBarang: 'Baik (B)' | 'Kurang Baik (KB)' | 'Rusak Berat (RB)' | 'Baik' | 'Kurang Baik / Rusak Ringan' | 'Rusak Berat';
  createdAt?: string;
  updatedAt?: string;
  importedBy?: string;
  schoolType?: 'negeri' | 'swasta';
}

export interface SharedKkgItem {
  id: string;
  npsn: string;
  schoolName: string;
  authorName: string;
  type: 'modul_ajar' | 'media_ajar';
  title: string;
  mapel: string;
  kelas: string;
  topik: string;
  contentData: any;
  createdAt: string;
}

export interface Teacher {
  id: string;
  nama: string;
  statusPegawai: 'PNS' | 'PPPK' | 'KKI' | 'Honor';
  nip: string;
  tempatLahir: string;
  tanggalLahir: string;
  tmtPertama: string;
  tmt?: string;
  statusPernikahan: 'Menikah' | 'Belum Menikah' | 'Janda' | 'Duda';
  penugasan: string; // e.g. "Kelas 6A", "Guru PAIBP", "Kepala Sekolah"
  username: string;
  password: string;
  fotoUrl: string;
  nuptk?: string;
  jenisPtk?: string;
  tugasTambahanKelas?: string; // e.g. "Kelas 6A" untuk Guru Mapel yang merangkap Wali Kelas
  teachingHistory?: Record<string, string>; // e.g. { "2026/2027": "Kelas 6A", "2027/2028": "Kelas 5A" }
}

export type ReligionType = 'Islam' | 'Kristen' | 'Katolik' | 'Buddha' | 'Hindu' | 'Konghucu';

export const KEBUTUHAN_KHUSUS_OPTIONS = [
  'Tidak Ada (Reguler)',
  'Tunanetra (Hambatan penglihatan)',
  'Tunarungu (Hambatan pendengaran)',
  'Tunawicara (Hambatan bicara)',
  'Tunagrahita (Hambatan intelektual)',
  'Tunadaksa (Hambatan fisik dan motorik)',
  'Tunalaras (Hambatan emosi dan perilaku)',
  'Tunaganda (Hambatan majemuk/lebih dari satu hambatan)',
  'Lamban Belajar (Slow Learner)',
  'Kesulitan Belajar Spesifik (Disleksia, Disgrafia, Diskalkulia)',
  'Autisme (Autism Spectrum Disorder / ASD)',
  'ADHD (Attention Deficit Hyperactivity Disorder / Gangguan Pemusatan Perhatian dan Hiperaktivitas)',
  'Cerdas Istimewa dan Bakat Istimewa (Gifted & Talented)',
] as const;

export type KebutuhanKhususType = typeof KEBUTUHAN_KHUSUS_OPTIONS[number];

/**
 * Memvalidasi apakah seorang siswa tergolong Siswa Inklusi / Berkebutuhan Khusus (ABK).
 * Siswa reguler ("Tidak Ada", "Reguler", "Tidak Ada (Reguler)", "Siswa Reguler", "-", dll)
 * secara mutlak TIDAK terhitung sebagai siswa inklusi.
 */
export const isSiswaInklusi = (val?: string | null): boolean => {
  if (!val) return false;
  const clean = val.trim().toLowerCase();
  if (
    clean === '' ||
    clean === '-' ||
    clean === 'none' ||
    clean === 'normal' ||
    clean === 'bukan abk' ||
    clean === 'tanpa kebutuhan khusus' ||
    clean.includes('tidak ada') ||
    clean.includes('reguler')
  ) {
    return false;
  }
  return true;
};

export const isAbkExcludedFromTka = (
  student?: Pick<Student, 'kebutuhanKhusus' | 'ikutTka'> | null
): boolean => {
  if (!student) return false;
  return isSiswaInklusi(student.kebutuhanKhusus) && student.ikutTka === false;
};

export const isTataUsahaUser = (
  user?: { role?: string; detail?: string; username?: string } | null
): boolean => {
  if (!user || user.role !== 'guru') return false;
  const detailLower = (user.detail || '').trim().toLowerCase();
  const usernameLower = (user.username || '').trim().toLowerCase();

  if (detailLower.includes('tata usaha')) return true;
  if (/(?:^|[\s._\-\/])tu(?:$|[\s._\-\/])/.test(detailLower)) return true;
  if (
    usernameLower.includes('tatausaha') ||
    usernameLower.includes('tata_usaha') ||
    usernameLower.includes('tata.usaha') ||
    /(?:^|[._\-])tu(?:$|[._\-])/.test(usernameLower)
  ) {
    return true;
  }
  return false;
};

export const hasAdminMenuAccess = (
  user?: { role?: string; detail?: string; username?: string } | null
): boolean => {
  if (!user) return false;
  return user.role === 'admin' || isTataUsahaUser(user);
};

export interface Student {
  id: string;
  barcodeId: string;
  nama: string;
  jenisKelamin: 'L' | 'P';
  tempatLahir: string;
  tanggalLahir: string; // YYYY-MM-DD
  nik: string; // 16 digit NIK
  nis?: string; // Nomor Induk Murid (NIS)
  nisn: string; // 10 digit NISN
  nipd?: string;
  kebutuhanKhusus: string;
  learningStatus?: 'reguler' | 'inklusi';
  inclusionNote?: string;
  ikutTka?: boolean; // Khusus siswa ABK/Inklusi: true/undefined = ikut TKA, false = tidak masuk TKA
  namaAyah: string;
  namaIbu: string;
  namaWali?: string;
  noTelpOrtu?: string; // Nomor Telepon / WhatsApp Orang Tua / Wali
  alamat: string;
  agama: ReligionType;
  kelas: string; // e.g. "Kelas 6A"
  tahunPelajaran: string; // e.g. "2026/2027"
  semester?: string;
  status?: 'active' | 'moved_out' | 'graduated';
  isAlumni?: boolean;
  isMBK?: boolean;
  mbkType?: string;
  stickerId?: string;
  tkaCompleted?: boolean;
  attendanceSummary?: {
    sakit: number;
    izin: number;
    alpa: number;
  };
  updatedAt?: string;
  username: string;
  password: string;
  fotoUrl: string;
}

export type AttendanceStatus = 'H' | 'S' | 'I' | 'A' | '-';

export interface AttendanceRecord {
  studentId: string;
  date: string; // YYYY-MM-DD
  status: AttendanceStatus;
  time: string; // HH:MM
}

export interface KaldikDay {
  date: string; // YYYY-MM-DD
  isHoliday: boolean;
  keterangan: string;
  isCustom?: boolean;
}

export interface Subject {
  id: string;
  code: string;
  name: string;
  kategori: 'umum' | 'agama' | 'muatan_lokal';
  agamaKhusus?: ReligionType; // If set, only applies to students of that religion
  kktp: number;
  description?: string;
  tujuanPembelajaran?: string[];
  kelas?: string;
  tahun_ajaran?: string;
  semester?: string;
}

export interface AssessmentData {
  // Key: studentId
  [studentId: string]: {
    sumatif: { [asIndex: number]: number }; // AS1: number, AS2: number, etc.
    remedial: { [asIndex: number]: number }; // Rem1: number, Rem2: number, etc.
    asts: number; // Asesmen Sumatif Tengah Semester
    asas: number; // Asesmen Sumatif Akhir Semester
    catatan?: string;
  };
}

export interface ExtracurricularGrade {
  nama: string;
  predikat: 'Sangat Baik' | 'Baik' | 'Cukup' | 'Kurang';
  keterangan: string;
}

export interface P5Score {
  dimensi: string;
  elemen: string;
  capaian: 'BB' | 'MB' | 'BSH' | 'SB'; // Belum Berkembang, Mulai Berkembang, Berkembang Sesuai Harapan, Sangat Berkembang
  catatan: string;
}

export interface StudentAchievementNote {
  id: string;
  jenis: string;
  tingkat: string;
  keterangan: string;
}

export interface StudentReportNotes {
  studentId: string;
  catatanWali: string;
  keputusanKenaikan: string; // e.g. "Naik ke Kelas VII" or "Naik ke Kelas 6"
  ekskul: ExtracurricularGrade[];
  p5: P5Score[];
  prestasi?: StudentAchievementNote[];
}

export interface BenarSalahItem {
  id: string;
  pernyataan: string;
  kunci: 'Benar' | 'Salah';
}

export interface MenjodohkanData {
  kolomKiri: string[];
  kolomKanan: string[];
  pasangan: Record<string, string>; // key: '1','2',... -> value: 'A','B',...
}

export interface CBTQuestion {
  id: string;
  tipe: 'pg' | 'pg_kompleks' | 'benar_salah' | 'menjodohkan' | 'isian' | 'uraian';
  pertanyaan: string;
  opsi?: string[]; // for pg, pg_kompleks
  benarSalahItems?: BenarSalahItem[]; // tabel pernyataan Benar / Salah
  menjodohkanData?: MenjodohkanData; // dua kolom menjodohkan (Kolom Kiri & Kolom Kanan)
  kunciJawaban: string | string[]; // string or array for multiselect
  bobot: number;
  rubrik?: string;
  pembahasan?: string;
  optionShuffleMap?: Record<string, string>; // runtime non-leaking map: newOptionLetter -> originalOptionLetter
  cpId?: string; // Capaian Pembelajaran referensi
  tpId?: string; // Tujuan Pembelajaran referensi
  kode_tp?: string; // Kode TP eksplisit dari Master CP & TP (Reguler / Inklusi)
  deskripsi_tp?: string; // Deskripsi lengkap TP dari Master CP & TP
  tp_source?: 'reguler' | 'inklusi'; // Sumber TP (Reguler atau Adaptif Inklusi)
  jenis_inklusi?: string; // Jenis PDBK jika dipetakan ke TP Adaptif Inklusi
  gambarUrl?: string;
  gambarUrl2?: string;
  posisiGambar?: 'bawah_judul' | 'bawah_pertanyaan' | 'kanan_teks';
  judulTeks?: string;
  opsiGambar?: { [key: string]: string };
  paket?: string;
  subPaket?: string;
  mapel?: string;
  kelas?: string;
  tingkatKesulitan?: 'Mudah' | 'Sedang' | 'Sulit' | 'Sukar';
}

export type TKAJenis =
  | 'Simulasi 1'
  | 'Simulasi 2'
  | 'Simulasi 3'
  | 'Simulasi 4'
  | 'Simulasi 5'
  | 'Simulasi 6'
  | 'Try Out 1'
  | 'Try Out 2'
  | 'Try Out 3'
  | 'Try Out 4'
  | 'Try Out 5'
  | 'Try Out 6'
  | 'Tryout TKA 1'
  | 'Tryout TKA 2'
  | 'Tryout TKA 3'
  | 'Tryout TKA 4'
  | 'Tryout TKA 5'
  | 'Tryout TKA 6';

export interface TKACpTp {
  id: string;
  kodeCp: string;
  judulCp: string;
  deskripsiCp: string;
  mapel: string;
  kompetensi?: string;
  subKompetensi?: string;
  mataPelajaran?: string;
  jenjangKelas?: string;
  tahunPelajaran?: string;
  semester?: string;
  tpList: {
    id: string;
    kodeTp: string;
    judulTp: string;
    subKompetensi?: string;
    mataPelajaran?: string;
    jenjangKelas?: string;
  }[];
}

export interface TKAQuestion extends CBTQuestion {
  jenisTka: TKAJenis;
  mapel: string;
  targetKelas?: string;
  kodeSubKompetensi?: string;
  subKompetensi?: string;
  levelKognitif?: string;
  kompetensiTka?: string;
  waktuMenit?: number;
  tahunPelajaran?: string;
  semester?: string;
  isPublished?: boolean;
  aktif?: boolean;
  completedBy?: string[];
  scores?: Record<string, any>;
}

export interface TKAExam {
  id: string;
  judul: string;
  jenisTka: TKAJenis;
  mapel: string;
  durasiMenit: number;
  aktif: boolean;
  isPublished?: boolean;
  completedBy?: string[];
  scores?: Record<string, any>;
  soalList: TKAQuestion[];
}

export interface CBTExam {
  id: string;
  judul: string;
  mapel: string;
  kelas: string;
  paketName?: string;
  subPaket?: string;
  durasiMenit: number;
  aktif: boolean;
  isPublished?: boolean;
  completedBy?: string[];
  scores?: Record<string, any>;
  soalList: CBTQuestion[];
  jenis_ujian?: string; // 'Sumatif Harian' | 'STS' | 'SAS' | 'Remedial' (strictly !== 'TKA')
  kategori_modul?: 'CBT_REGULER' | 'TKA' | string; // strictly !== 'TKA'
  tahunPelajaran?: string;
  semester?: string;
}

export interface CBTExamResult {
  examId: string;
  studentId: string;
  studentName: string;
  nisn?: string;
  kelas?: string;
  skor: number;
  nilai: number; // 0-100
  waktuSelesai: string;
  jawabanSiswa: Record<string, any>;
  category?: 'cbt' | 'tka';
  jenis_ujian?: string;
  kategori_modul?: 'CBT_REGULER' | 'TKA' | string;
  mapel?: string;
  judul?: string;
  paketName?: string;
  tanggal?: string;
  recordedAt?: number;
  tahunPelajaran?: string;
  semester?: string;
  benarHots?: number;
  totalHots?: number;
  durasiDetik?: number;
  jenjang?: string;
  statusPengerjaan?: 'sedang_mengerjakan' | 'selesai';
  updatedAt?: string;
  sumberNilai?: 'UJIAN_CBT' | 'INPUT_MANUAL';
  isLocked?: boolean;
  isScoreLocked?: boolean;
  isCompleted?: boolean;
  hasAttempted?: boolean;
  unlockedAndRecalculatedBy?: string;
  unlockedAt?: string;
  recalculatedAt?: string;
}

export interface ExamResultsResetMeta {
  cbtClearedAt?: number;
  tkaClearedAt?: number;
  paketClearedAt?: Record<string, number>;
  deletedTkaIds?: Record<string, number>;
  deletedCbtKeys?: Record<string, number>;
}

export interface ExamDeletionLogEntry {
  logId: string;
  category: 'tka' | 'cbt';
  actionType: 'single' | 'paket' | 'all';
  studentId: string;
  studentName: string;
  nisn?: string;
  kelas?: string;
  paket: string;
  mapel?: string;
  skorRingkas?: number;
  deletedAt: number;
  deletedAtIso: string;
  deletedBy?: string;
  targetKey: string;
  restoredAt?: number;
  restoredBy?: string;
  snapshotTkaSubmission?: Record<string, any>;
  snapshotTkaResults?: CBTExamResult[];
  snapshotCbtResult?: CBTExamResult;
}

export interface ActiveUser {
  role: 'admin' | 'guru' | 'siswa' | 'guest' | 'wali_murid';
  username: string;
  name: string;
  detail: string;
  fotoUrl: string;
  kelasDiampu?: string;
  tugasTambahanKelas?: string;
  studentData?: Student;
  isGuest?: boolean;
  readOnly?: boolean;
  canWrite?: boolean;
  canDelete?: boolean;
  canUseSarahAI?: boolean;
}

export const isReadOnlyRole = (role?: string): boolean => {
  return role === 'guest' || role === 'wali_murid';
};

export interface KebiasaanIndikatorItem {
  id: string;
  title: string;
  detail: string;
}

export const TUJUH_KEBIASAAN_LIST = [
  {
    id: 'bangunPagi',
    nomor: 1,
    kodePendek: 'BP',
    label: '1. Bangun Pagi',
    shortLabel: 'Bangun Pagi',
    icon: '🌅',
    deskripsi:
      'Melatih kedisiplinan waktu dan kesiapan anak memulai aktivitas pada rentang pukul 04.00–06.00 pagi.',
    placeholder: 'Catatan tambahan kegiatan bangun pagi (opsional)...',
    indikator: [
      {
        id: 'bp_1',
        title: 'Bangun mandiri tanpa dibangunkan',
        detail: 'Anak bangun tepat waktu menggunakan alarm atau kesadaran sendiri.',
      },
      {
        id: 'bp_2',
        title: 'Merapikan tempat tidur',
        detail: 'Anak melipat selimut dan menata bantal segera setelah bangun.',
      },
      {
        id: 'bp_3',
        title: 'Menyiapkan perlengkapan sekolah',
        detail: 'Anak memeriksa kembali buku pelajaran dan seragam sebelum berangkat.',
      },
      {
        id: 'bp_4',
        title: 'Mandi dan berpakaian rapi tepat waktu',
        detail: 'Anak menjaga kebersihan diri di pagi hari agar segar berangkat ke sekolah.',
      },
    ],
  },
  {
    id: 'ibadah',
    nomor: 2,
    kodePendek: 'IB',
    label: '2. Beribadah',
    shortLabel: 'Beribadah',
    icon: '🕌',
    deskripsi:
      'Memperkuat nilai spiritual, moral, dan kedekatan anak dengan Tuhan sesuai agama masing-masing.',
    placeholder: 'Catatan tambahan kegiatan beribadah (opsional)...',
    indikator: [
      {
        id: 'ib_1',
        title: 'Melaksanakan ibadah wajib tepat waktu',
        detail: 'Anak menjalankan salat lima waktu (bagi Muslim) atau ibadah harian sesuai keyakinannya.',
      },
      {
        id: 'ib_2',
        title: 'Membaca doa sebelum dan sesudah beraktivitas',
        detail: 'Anak terbiasa berdoa saat bangun tidur, sebelum makan, sebelum belajar, dan hendak tidur.',
      },
      {
        id: 'ib_3',
        title: 'Membaca kitab suci atau hafalan doa pendek',
        detail: 'Anak meluangkan waktu membaca Al-Qur\'an, Iqra, Alkitab, atau kitab suci lainnya.',
      },
      {
        id: 'ib_4',
        title: 'Mengikuti kegiatan keagamaan bersama keluarga atau di lingkungan',
        detail: 'Anak mengikuti salat berjamaah, sekolah minggu, atau kegiatan di tempat ibadah.',
      },
    ],
  },
  {
    id: 'mandiGosokGigi',
    nomor: 3,
    kodePendek: 'BO',
    label: '3. Berolahraga',
    shortLabel: 'Berolahraga',
    icon: '🏃',
    deskripsi:
      'Menjaga kebugaran fisik, kesehatan mental, dan sportivitas dengan target aktivitas fisik minimal 2 kali seminggu.',
    placeholder: 'Catatan tambahan kegiatan olahraga hari ini (opsional)...',
    indikator: [
      {
        id: 'bo_1',
        title: 'Mengikuti Senam Anak Indonesia Hebat',
        detail: 'Anak melakukan gerakan senam resmi program Kemendikdasmen di sekolah atau di rumah.',
      },
      {
        id: 'bo_2',
        title: 'Melakukan peregangan ringan di pagi hari',
        detail: 'Anak melakukan pemanasan otot selama 5–10 menit setelah bangun tidur.',
      },
      {
        id: 'bo_3',
        title: 'Bermain permainan tradisional yang aktif bergerak',
        detail: 'Anak bermain lompat tali, petak umpet, gobak sodor, atau kejar-kejaran bersama teman.',
      },
      {
        id: 'bo_4',
        title: 'Berolahraga bersama keluarga atau teman',
        detail: 'Anak bersepeda, jalan santai, lari pagi, berenang, atau bermain bola.',
      },
    ],
  },
  {
    id: 'sarapanSehat',
    nomor: 4,
    kodePendek: 'MS',
    label: '4. Makan Sehat dan Bergizi',
    shortLabel: 'Makan Sehat & Bergizi',
    icon: '🥗',
    deskripsi:
      'Membiasakan anak mengonsumsi nutrisi seimbang sesuai pedoman Isi Piringku dan menghindari jajanan sembarangan.',
    placeholder: 'Catatan tambahan menu makanan bergizi hari ini (opsional)...',
    indikator: [
      {
        id: 'ms_1',
        title: 'Sarapan pagi sebelum berangkat sekolah',
        detail: 'Anak makan pagi dengan menu bergizi agar fokus saat belajar di kelas.',
      },
      {
        id: 'ms_2',
        title: 'Mengkonsumsi makanan pokok, lauk pauk, sayur, dan buah',
        detail: 'Anak menghabiskan porsi makan seimbang dalam satu piring.',
      },
      {
        id: 'ms_3',
        title: 'Minum air putih yang cukup',
        detail: 'Anak membiasakan minum air putih minimal 6–8 gelas sehari dan mengurangi minuman manis kemasan.',
      },
      {
        id: 'ms_4',
        title: 'Membawa bekal sehat dari rumah',
        detail: 'Anak membawa makanan buatan orang tua ke sekolah untuk mengurangi konsumsi makanan instan.',
      },
    ],
  },
  {
    id: 'berpamitan',
    nomor: 5,
    kodePendek: 'GB',
    label: '5. Gemar Belajar',
    shortLabel: 'Gemar Belajar',
    icon: '📚',
    deskripsi:
      'Menumbuhkan rasa ingin tahu, kreativitas, dan kemandirian anak dalam mencari ilmu.',
    placeholder: 'Catatan tambahan kegiatan belajar atau hobi (opsional)...',
    indikator: [
      {
        id: 'gb_1',
        title: 'Mengulang pelajaran dan mengerjakan PR',
        detail: 'Anak meluangkan waktu khusus di sore atau malam hari untuk belajar mandiri.',
      },
      {
        id: 'gb_2',
        title: 'Membaca buku bacaan non-pelajaran',
        detail: 'Anak membaca buku cerita, ensiklopedia anak, atau majalah edukasi minimal 15 menit sehari.',
      },
      {
        id: 'gb_3',
        title: 'Berdiskusi atau bertanya tentang hal baru',
        detail: 'Anak aktif bertanya kepada orang tua atau guru mengenai fenomena di sekitarnya.',
      },
      {
        id: 'gb_4',
        title: 'Mengasah bakat atau hobi positif',
        detail: 'Anak berlatih menggambar, menulis cerita, bermain alat musik, atau membuat prakarya.',
      },
    ],
  },
  {
    id: 'membacaBuku',
    nomor: 6,
    kodePendek: 'BM',
    label: '6. Bermasyarakat',
    shortLabel: 'Bermasyarakat',
    icon: '🤝',
    deskripsi:
      'Membangun empati, gotong royong, toleransi, dan kepedulian anak terhadap lingkungan sekitar.',
    placeholder: 'Catatan tambahan kegiatan bermasyarakat & tolong-menolong (opsional)...',
    indikator: [
      {
        id: 'bm_1',
        title: 'Membantu pekerjaan rumah tangga orang tua',
        detail: 'Anak menyapu lantai, mencuci piring sendiri, atau menyiram tanaman di rumah.',
      },
      {
        id: 'bm_2',
        title: 'Melaksanakan piket kelas dan menjaga kebersihan sekolah',
        detail: 'Anak bekerja sama dengan teman membersihkan ruang kelas dan membuang sampah pada tempatnya.',
      },
      {
        id: 'bm_3',
        title: 'Berbagi dan bertutur kata santun',
        detail: 'Anak membiasakan mengucapkan kata tolong, maaf, terima kasih, serta berbagi dengan teman atau adik.',
      },
      {
        id: 'bm_4',
        title: 'Mengikuti kegiatan sosial di lingkungan rumah',
        detail: 'Anak ikut kerja bakti ringan di lingkungan RT atau menjenguk teman yang sakit.',
      },
    ],
  },
  {
    id: 'membantuOrangTua',
    nomor: 7,
    kodePendek: 'TC',
    label: '7. Tidur Cepat',
    shortLabel: 'Tidur Cepat',
    icon: '🌙',
    deskripsi:
      'Memastikan anak mendapatkan waktu istirahat cukup (sekitar 8–10 jam untuk usia SD) agar tubuh bugar dan siap bangun pagi.',
    placeholder: 'Catatan tambahan waktu & persiapan tidur malam (opsional)...',
    indikator: [
      {
        id: 'tc_1',
        title: 'Tidur malam maksimal pukul 21.00 WIB',
        detail: 'Anak sudah berada di tempat tidur sebelum jam 9 malam.',
      },
      {
        id: 'tc_2',
        title: 'Menerapkan prinsip 3S (Screen Time, Screen Break, Screen Zone)',
        detail: 'Anak berhenti menggunakan gawai atau menonton TV minimal 30–60 menit sebelum tidur.',
      },
      {
        id: 'tc_3',
        title: 'Membersihkan diri sebelum tidur',
        detail: 'Anak mencuci kaki, mencuci tangan, dan menggosok gigi sebelum naik ke tempat tidur.',
      },
      {
        id: 'tc_4',
        title: 'Menyiapkan jadwal dan seragam untuk esok hari',
        detail: 'Anak memastikan semua keperluan sekolah beres sebelum beristirahat.',
      },
    ],
  },
] as const;

export type KebiasaanKey = typeof TUJUH_KEBIASAAN_LIST[number]['id'];

export interface KebiasaanReportItem {
  id?: string;
  namaSiswa: string;
  studentId?: string;
  kelas: string;
  tanggal: string; // YYYY-MM-DD
  waktuKirim?: string; // e.g. 06:45:12 WIB
  kebiasaan: {
    bangunPagi: boolean;
    ibadah: boolean;
    mandiGosokGigi: boolean;
    sarapanSehat: boolean;
    berpamitan: boolean;
    membacaBuku: boolean;
    membantuOrangTua: boolean;
  };
  indikatorTerpilih?: {
    bangunPagi?: string[];
    ibadah?: string[];
    mandiGosokGigi?: string[];
    sarapanSehat?: string[];
    berpamitan?: string[];
    membacaBuku?: string[];
    membantuOrangTua?: string[];
  };
  catatan?: {
    bangunPagi?: string;
    ibadah?: string;
    mandiGosokGigi?: string;
    sarapanSehat?: string;
    berpamitan?: string;
    membacaBuku?: string;
    membantuOrangTua?: string;
  };
  skor: number; // 0 - 7
  catatanSiswa?: string;
  createdAt?: string;
}

export type PerpustakaanKategori =
  | 'Buku Pelajaran'
  | 'Buku Cerita/Literasi'
  | 'Modul Ajar Guru'
  | 'Buku Referensi';

export type PerpustakaanKelas = 'Semua' | '1' | '2' | '3' | '4' | '5' | '6';

export interface PerpustakaanBook {
  id: string;
  judul: string;
  penulis: string;
  kategori: PerpustakaanKategori;
  kelas: PerpustakaanKelas;
  cover_url: string;
  file_url: string;
  sumber: string;
  dibaca_count: number;
  createdAt?: any;
}

export interface LogLiterasiItem {
  id?: string;
  nisn: string;
  nama_siswa: string;
  kelas: string;
  buku_id: string;
  judul_buku: string;
  kategori_buku: string;
  waktu_baca?: any;
  tanggal: string; // YYYY-MM-DD
  bulan_tahun: string; // YYYY-MM
}

export interface PeminjamanPerpustakaanItem {
  id: string;
  student_id: string;
  barcode_id: string;
  nisn: string;
  nama_siswa: string;
  kelas: string;
  buku_id: string;
  judul_buku: string;
  kode_eksemplar?: string;
  tanggal_pinjam: string; // YYYY-MM-DD
  tanggal_kembali_rencana: string; // YYYY-MM-DD
  tanggal_dikembalikan?: string | null;
  status: 'Dipinjam' | 'Dikembalikan';
  petugas: string;
  catatan?: string;
  createdAt?: any;
  sourceCollection?: 'pinjaman' | 'peminjaman_perpustakaan';
}

export interface ActiveExamHeaderStatus {
  isRunning: boolean;
  timeLeft: number;
  currentQuestion: number;
  totalQuestions: number;
}

export type StudentIncidentCategory =
  | 'Kedisiplinan & Kehadiran'
  | 'Keterlibatan & Fokus Belajar'
  | 'Capaian Akademik & Kompetensi'
  | 'Interaksi Sosial & Regulasi Emosi'
  | '7 Kebiasaan Anak Indonesia Hebat & Kemandirian';

export type StudentIncidentStatus = 'Dalam Pemantauan' | 'Membaik' | 'Tuntas';

export interface StudentIncidentRecord {
  id: string;
  npsn: string;
  studentId: string;
  nisn?: string;
  studentName: string;
  className: string;
  academicYear: string;
  semester: string;
  date: string; // YYYY-MM-DD
  incidentTime?: string; // HH:MM
  category: StudentIncidentCategory;
  factDescription: string;
  triggerContext: string;
  followUpPlan: string;
  status: StudentIncidentStatus;
  visibleToParent: boolean;
  recordedBy: string;
  recordedByUsername?: string;
  recordedByRole?: string;
  createdAt: string;
  updatedAt: string;
}

export const isKepalaSekolahUser = (
  user?: { role?: string; detail?: string; username?: string; name?: string } | null
): boolean => {
  if (!user) return false;
  const roleLower = (user.role || '').trim().toLowerCase();
  if (roleLower === 'kepala_sekolah') return true;
  const detailLower = (user.detail || '').trim().toLowerCase();
  const usernameLower = (user.username || '').trim().toLowerCase();
  const nameLower = (user.name || '').trim().toLowerCase();
  if (
    detailLower.includes('wakil') ||
    usernameLower.includes('wakil') ||
    nameLower.includes('wakil')
  ) {
    return false;
  }
  return (
    detailLower.includes('kepala sekolah') ||
    detailLower.includes('kepsek') ||
    usernameLower.includes('kepsek') ||
    nameLower.includes('kepala sekolah') ||
    nameLower.includes('kepsek') ||
    nameLower.includes('darti isyanti')
  );
};

export const isWakilKepalaSekolahUser = (
  user?: { role?: string; detail?: string; username?: string; name?: string } | null
): boolean => {
  if (!user) return false;
  const detailLower = (user.detail || '').trim().toLowerCase();
  const usernameLower = (user.username || '').trim().toLowerCase();
  const nameLower = (user.name || '').trim().toLowerCase();
  return (
    detailLower.includes('wakil kepala sekolah') ||
    detailLower.includes('wakepsek') ||
    detailLower.startsWith('wakil') ||
    usernameLower.includes('wakepsek') ||
    usernameLower.includes('wakil') ||
    nameLower.includes('wakil kepala sekolah') ||
    nameLower.includes('wakepsek')
  );
};

export const isBlockedStudentIncidentRole = (
  user?: { role?: string; detail?: string; username?: string } | null
): boolean => {
  if (!user) return true;
  const roleLower = (user.role || '').trim().toLowerCase();
  const detailLower = (user.detail || '').trim().toLowerCase();
  const usernameLower = (user.username || '').trim().toLowerCase();

  if (
    roleLower === 'guest' ||
    roleLower === 'siswa' ||
    roleLower === 'asesor' ||
    roleLower === 'pengawas'
  ) {
    return true;
  }

  if (
    /\basesor\b/.test(detailLower) ||
    /\bpengawas\b/.test(detailLower) ||
    /\basesor\b/.test(usernameLower) ||
    /\bpengawas\b/.test(usernameLower)
  ) {
    return true;
  }

  return false;
};

export const canAccessStudentIncidents = (
  user?: { role?: string; detail?: string; username?: string } | null
): boolean => {
  if (!user || isBlockedStudentIncidentRole(user)) return false;
  const roleLower = (user.role || '').trim().toLowerCase();
  return (
    roleLower === 'admin' ||
    roleLower === 'kepala_sekolah' ||
    roleLower === 'guru' ||
    roleLower === 'wali_murid'
  );
};

export const canManageStudentIncidents = (
  user?: { role?: string; detail?: string; username?: string } | null
): boolean => {
  if (!user || isBlockedStudentIncidentRole(user)) return false;
  const roleLower = (user.role || '').trim().toLowerCase();
  if (roleLower === 'wali_murid') return false;
  return roleLower === 'admin' || roleLower === 'kepala_sekolah' || roleLower === 'guru';
};

export const canAccessSarahAssistant = (
  user?: {
    role?: string;
    detail?: string;
    username?: string;
    canUseSarahAI?: boolean;
  } | null
): boolean => {
  if (!user) return false;
  if (user.canUseSarahAI === false) return false;
  const roleLower = (user.role || '').trim().toLowerCase();
  const detailLower = (user.detail || '').trim().toLowerCase();
  const usernameLower = (user.username || '').trim().toLowerCase();

  if (
    roleLower === 'guest' ||
    roleLower === 'wali_murid' ||
    roleLower === 'asesor' ||
    roleLower === 'pengawas'
  ) {
    return false;
  }

  if (
    /\basesor\b/.test(detailLower) ||
    /\bpengawas\b/.test(detailLower) ||
    /\basesor\b/.test(usernameLower) ||
    /\bpengawas\b/.test(usernameLower)
  ) {
    return false;
  }

  return true;
};

export const canAccessWorkPerformance = (
  user?: { role?: string; username?: string; name?: string } | null
): boolean => {
  if (!user) return false;
  const roleLower = (user.role || '').trim().toLowerCase();
  if (roleLower === 'admin') return true;
  if (
    roleLower === 'siswa' ||
    roleLower === 'guest' ||
    roleLower === 'wali_murid' ||
    roleLower === 'asesor' ||
    roleLower === 'pengawas'
  ) {
    return false;
  }

  const normName = String(user.name || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const normUsername = String(user.username || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

  return (
    normName.includes('endi soeprapto') ||
    normUsername === 'endisoeprapto' ||
    (normUsername.includes('endi') && normUsername.includes('soeprapto'))
  );
};

/**
 * Validasi hak akses khusus untuk fungsi Mode Gelap dan Mode Terang:
 * hanya aktif bagi akun Admin dan user Endi Soeprapto.
 */
export const canUseDarkLightMode = (
  user?: { role?: string; username?: string; name?: string } | null
): boolean => {
  if (!user) return false;
  const roleLower = (user.role || '').trim().toLowerCase();
  if (roleLower === 'admin') return true;
  if (
    roleLower === 'siswa' ||
    roleLower === 'guest' ||
    roleLower === 'wali_murid' ||
    roleLower === 'asesor' ||
    roleLower === 'pengawas'
  ) {
    return false;
  }

  const normName = String(user.name || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const normUsername = String(user.username || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

  return (
    normName.includes('endi soeprapto') ||
    normUsername === 'endisoeprapto' ||
    normUsername === 'endi' ||
    (normUsername.includes('endi') && normUsername.includes('soeprapto'))
  );
};

export type WorkActivityKind = 'Utama' | 'Umum';
export type WorkActivityValidationStatus = 'Belum validasi' | 'Disetujui' | 'Ditolak';
export type RenkinRealizationMode = 'ABSOLUT' | 'AKUMULASI';
export type RenkinItem1213Mode = 'both' | 'item12_only' | 'item13_only';

export interface WorkActivityRecord {
  id: string;
  npsn: string;
  userId?: string;
  date: string; // YYYY-MM-DD
  jenis: WorkActivityKind;
  sectionType?: 'utama' | 'umum';
  jamMulai: string; // HH:MM
  jamSelesai: string; // HH:MM
  waktuEfektif: number; // minutes
  indikatorId?: string;
  indikatorKinerja: string;
  rawIndicator?: string;
  aktivitas: string;
  keterangan: string;
  volume: number;
  satuanVolume?: string;
  statusValidasi: WorkActivityValidationStatus;
  rawStatus?: string;
  normalizedStatus?: 'belum_validasi' | 'disetujui' | 'ditolak';
  kode: string;
  sourceCode?: string;
  pegawaiNama?: string;
  pegawaiNip?: string;
  createdBy?: string;
  createdAt: string;
  updatedAt: string;
}

export interface RenkinIndicatorItem {
  id: string;
  itemNumber: number;
  title: string;
  targetTahunan: number;
  targetBulanan: number[]; // 12 items (Jan..Dec)
  realizationMode: RenkinRealizationMode;
  satuan: string;
  selectableGroup?: 'item12' | 'item13';
  active: boolean;
  isDefault?: boolean;
  source?: 'default' | 'import_renkin' | 'import_activity' | 'manual';
  updatedAt?: string;
}

export interface RenkinYearConfigDoc {
  year: number;
  npsn: string;
  indicators: RenkinIndicatorItem[];
  item1213Mode: RenkinItem1213Mode;
  schemaVersion?: string;
  updatedAt: string;
  updatedBy: string;
}

export interface WorkPerformanceCustomHoliday {
  date: string; // YYYY-MM-DD
  keterangan: string;
  isHoliday: boolean;
}

export interface WorkPerformanceProfileSettings {
  pegawaiNama: string;
  pegawaiNip: string;
  pegawaiJabatan: string;
  pegawaiStatus: string;
  pegawaiGolongan: string;
  unitKerja: string;
  penilaiNama: string;
  penilaiNip: string;
  penilaiJabatan: string;
  dailyEffectiveMinutes: number;
  includeSaturday: boolean;
  item1213Mode: RenkinItem1213Mode;
  customHolidays: WorkPerformanceCustomHoliday[];
  behaviorIndicatorPointsByPeriod?: Record<string, number>;
  updatedAt?: string;
  updatedBy?: string;
}

export const canAccessBehaviorAssessment = (
  user?: { role?: string; detail?: string; username?: string; name?: string } | null
): boolean => {
  if (!user) return false;
  if (isBlockedStudentIncidentRole(user)) return false;
  if (canAccessWorkPerformance(user)) return true;
  return isKepalaSekolahUser(user);
};

export const canEditBehaviorAssessment = (
  user?: { role?: string; detail?: string; username?: string; name?: string } | null
): boolean => canAccessBehaviorAssessment(user);

export type BehaviorScoreValue = 1 | 2 | 3;

export type BehaviorCategoryLabel =
  | 'Di bawah ekspektasi'
  | 'Sesuai ekspektasi'
  | 'Di atas ekspektasi';

export type BehaviorAspectKey =
  | 'berorientasi_pelayanan'
  | 'akuntabel'
  | 'kompeten'
  | 'harmonis'
  | 'loyal'
  | 'adaptif'
  | 'kolaboratif';

export interface BehaviorAspectRating {
  aspectKey: BehaviorAspectKey;
  aspectName: string;
  uraian: string;
  nilai: BehaviorScoreValue;
  keterangan: string;
  pengkategorian: BehaviorCategoryLabel;
}

export interface BehaviorAssessmentRecord {
  id: string;
  npsn: string;
  year: number;
  month: number; // 1..12
  teacherId: string;
  nrk: string;
  teacherName: string;
  jabatan: string;
  unitKerja: string;
  ratings: BehaviorAspectRating[];
  totalNilai: number; // 7..21
  rataRataNilai: number; // 1..3
  predikatPerilaku: BehaviorCategoryLabel;
  catatanPenilai?: string;
  penilaiNama: string;
  penilaiNip?: string;
  updatedAt: string;
  updatedBy: string;
}

export interface IndicatorRealizationRecord {
  id: string;
  npsn: string;
  year: number;
  month: number; // 1..12
  teacherId?: string;
  teacherName?: string;
  indicatorId: string;
  indicatorTitle: string;
  targetBulan: number;
  realisasi: number;
  keterangan?: string;
  kepsekVerified?: boolean;
  kepsekRealisasi?: number;
  kepsekVerifiedAt?: string;
  kepsekVerifiedBy?: string;
  kepsekNote?: string;
  updatedAt: string;
  updatedBy: string;
}

export const isKelas6Assignment = (val?: string | null): boolean => {
  const clean = String(val || '').trim();
  if (!clean) return false;
  if (/^(?:kelas\s*)?6(?:\s*[-.]?\s*[a-z0-9]+)?$/i.test(clean)) return true;
  if (/(?:guru|wali)\s*(?:kelas\s*)?6(?:\s*[-.]?\s*[a-z0-9]+)?\b/i.test(clean)) return true;
  if (/\bkelas\s*6(?:\s*[-.]?\s*[a-z0-9]+)?\b/i.test(clean)) return true;
  if (/\b6\s*[a-z]\b/i.test(clean)) return true;
  return false;
};

export const isGuruKelas6User = (
  user?: {
    role?: string;
    detail?: string;
    username?: string;
    name?: string;
    kelasDiampu?: string;
    tugasTambahanKelas?: string;
  } | null,
  teachers?: Array<{ username?: string; nama?: string; penugasan?: string; tugasTambahanKelas?: string }>
): boolean => {
  if (!user) return false;
  if (isBlockedStudentIncidentRole(user)) return false;
  const roleLower = (user.role || '').trim().toLowerCase();
  if (roleLower !== 'guru') return false;

  if (
    isKelas6Assignment(user.kelasDiampu) ||
    isKelas6Assignment(user.tugasTambahanKelas) ||
    isKelas6Assignment(user.detail)
  ) {
    return true;
  }

  if (Array.isArray(teachers) && teachers.length > 0) {
    const uname = (user.username || '').trim().toLowerCase();
    const uName = (user.name || '').trim().toLowerCase();
    const matched = teachers.find(
      (t) =>
        (uname && (t.username || '').trim().toLowerCase() === uname) ||
        (uName && (t.nama || '').trim().toLowerCase() === uName)
    );
    if (
      matched &&
      (isKelas6Assignment(matched.penugasan) || isKelas6Assignment(matched.tugasTambahanKelas))
    ) {
      return true;
    }
  }

  return false;
};

export const canAccessSettingTka = (
  user?: {
    role?: string;
    detail?: string;
    username?: string;
    name?: string;
    kelasDiampu?: string;
    tugasTambahanKelas?: string;
  } | null,
  teachers?: Array<{ username?: string; nama?: string; penugasan?: string; tugasTambahanKelas?: string }>
): boolean => {
  if (!user) return false;
  if (isBlockedStudentIncidentRole(user)) return false;
  const roleLower = (user.role || '').trim().toLowerCase();
  if (roleLower === 'siswa' || roleLower === 'wali_murid' || roleLower === 'guest') {
    return false;
  }
  if (roleLower === 'admin') return true;
  return isGuruKelas6User(user, teachers);
};

export const resolveTeacherHomeroomClass = (
  user?: {
    role?: string;
    detail?: string;
    username?: string;
    name?: string;
    kelasDiampu?: string;
    tugasTambahanKelas?: string;
  } | null,
  teachers?: Array<{ username?: string; nama?: string; penugasan?: string; tugasTambahanKelas?: string }>
): string | null => {
  if (!user || user.role !== 'guru') return null;
  if (user.tugasTambahanKelas && /^Kelas\s*[1-6][A-Z]?/i.test(user.tugasTambahanKelas)) {
    return user.tugasTambahanKelas.trim();
  }
  if (user.kelasDiampu && /^Kelas\s*[1-6][A-Z]?/i.test(user.kelasDiampu)) {
    return user.kelasDiampu.trim();
  }
  if (Array.isArray(teachers)) {
    const uname = (user.username || '').trim().toLowerCase();
    const uName = (user.name || '').trim().toLowerCase();
    const matched = teachers.find(
      (t) =>
        (uname && (t.username || '').trim().toLowerCase() === uname) ||
        (uName && (t.nama || '').trim().toLowerCase() === uName)
    );
    if (matched?.tugasTambahanKelas) return matched.tugasTambahanKelas.trim();
    if (matched?.penugasan && /^Kelas\s*[1-6][A-Z]?/i.test(matched.penugasan)) {
      return matched.penugasan.trim();
    }
  }
  const m = (user.detail || '').match(/Kelas\s*[1-6][A-B]/i);
  return m ? m[0] : null;
};

export type TkaSessionFillMode = 'fill_max' | 'separate_by_class';

export interface TkaSessionScheduleConfig {
  id: string; // 'config'
  npsn: string;
  capacityPerSession: number;
  priorityStartClass: string; // default 'A'
  fillMode: TkaSessionFillMode;
  defaultDateKey?: string;
  sessionScheduleEnabled: boolean;
  session1StartTime: string; // HH:MM e.g. '07:30'
  durationMinutesPerSession: number; // default 90
  breakMinutesBetweenSessions: number; // default 30
  updatedAt: string;
  updatedBy: string;
}

export interface TkaSessionParticipant {
  studentId: string;
  nisn: string;
  nama: string;
  kelas: string;
  absenNumber: number;
  attendanceTime?: string;
  attendanceStatus: 'H';
}

export interface TkaSessionItem {
  sessionNumber: number;
  sessionName: string;
  capacity: number;
  participantCount: number;
  classesIncluded: string[];
  startTime: string; // HH:MM
  endTime: string; // HH:MM
  participants: TkaSessionParticipant[];
}

export interface TkaSessionsDateDoc {
  dateKey: string; // YYYY-MM-DD
  npsn: string;
  capacityPerSession: number;
  priorityStartClass: string;
  fillMode: TkaSessionFillMode;
  sessionScheduleEnabled: boolean;
  session1StartTime: string;
  durationMinutesPerSession: number;
  breakMinutesBetweenSessions: number;
  totalPresentEligible: number;
  sessions: TkaSessionItem[];
  generatedAt: string;
  generatedBy: string;
  updatedAt: string;
}

export const inferCbtJenisUjian = (
  raw?: string
): 'Sumatif Harian' | 'STS' | 'SAS' | 'Remedial' => {
  const s = String(raw || '').toLowerCase();
  if (s.includes('asts') || s.includes('tengah semester') || s.includes('sts')) return 'STS';
  if (s.includes('asas') || s.includes('akhir semester') || s.includes('sas')) return 'SAS';
  if (s.includes('remedial')) return 'Remedial';
  return 'Sumatif Harian';
};

export const isNonTkaCbtExam = (
  item?: {
    id?: string;
    judul?: string;
    paketName?: string;
    category?: string;
    jenis_ujian?: string;
    kategori_modul?: string;
    jenisTka?: string;
  } | null
): boolean => {
  if (!item) return false;
  const kategoriModul = String(item.kategori_modul || '').trim().toUpperCase();
  const jenisUjian = String(item.jenis_ujian || '').trim().toUpperCase();
  const category = String(item.category || '').trim().toLowerCase();
  if (kategoriModul === 'TKA' || jenisUjian === 'TKA' || category === 'tka') {
    return false;
  }
  if (item.jenisTka && String(item.jenisTka).trim() !== '') {
    return false;
  }
  const idLower = String(item.id || '').trim().toLowerCase();
  if (idLower.startsWith('tka_')) {
    return false;
  }
  const paketLower = String(item.paketName || '').trim().toLowerCase();
  const judulLower = String(item.judul || '').trim().toLowerCase();
  const isTkaTitle = (val: string) =>
    /^simulasi\s*\d/i.test(val) ||
    /^try\s*out\s*(?:tka\s*)?\d/i.test(val) ||
    /^tryout\s*tka/i.test(val) ||
    /\btka\b/i.test(val);
  if (paketLower && isTkaTitle(paketLower)) return false;
  if (judulLower && isTkaTitle(judulLower)) return false;
  return true;
};
