import { deleteDoc, doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import {
  DynamicThemeConfig,
  DynamicThemeMode,
  DynamicThemeScheme,
} from '../types';
import {
  db,
  guardReadOnlyFirestore,
  isFirestoreQuotaPaused,
  isQuotaExhaustedError,
  markFirestoreQuotaPaused,
} from './firebase';
import { recordFirestoreReads, recordFirestoreWrites } from './firestoreQuotaTracker';
import { getActiveSchoolNpsn, SCHOOLS_COLLECTION } from './examAnswerKeyFirestore';
import { idbGet, idbSet } from './idbStorage';
import { APP_VERSION, getMajorVersionNumber } from './appVersion';
import { setCachedLoginAppearanceUrl } from './authSession';

export interface VersionWallpaperPreset {
  versionKey: string; // 'V1.0' .. 'V26.0'
  major: number;
  title: string; // e.g. 'Anoa Perintis'
  fullLabel: string; // e.g. 'V1.0 Anoa Perintis'
  faunaName: string;
  visualElements: string;
  lightingMood: string;
  characterPendidikan?: string;
  fiturPendidikan?: string;
  phase?: string;
  skyTop: string;
  skyBottom: string;
  horizonGlow: string;
  silhouettePrimary: string;
  silhouetteSecondary: string;
  emblemAccent: string;
  baseHueHint: number;
  secondaryHueHint: number;
}

export const VERSION_WALLPAPER_PRESETS: VersionWallpaperPreset[] = [
  {
    versionKey: 'V1.0',
    major: 1,
    title: 'Anoa Perintis',
    fullLabel: 'V1.0 Anoa Perintis',
    faunaName: 'Semangat Perintis & Gotong Royong',
    visualElements: 'Ketangguhan Anoa sebagai fondasi awal autentikasi multi-peran, basis data sekolah terpadu, dan CBT dasar.',
    lightingMood: 'Cahaya fajar keemasan menembus kabut rimba Sulawesi yang tangguh',
    characterPendidikan: 'Semangat Perintis & Gotong Royong',
    fiturPendidikan: 'Ketangguhan Anoa sebagai fondasi awal autentikasi multi-peran, basis data sekolah terpadu, dan CBT dasar.',
    phase: 'Fase 1: Fondasi Karakter & Ekosistem Terpadu (v1.0 – v5.0)',
    skyTop: '#0F2E28',
    skyBottom: '#1F5C4A',
    horizonGlow: '#F5B041',
    silhouettePrimary: '#133A31',
    silhouetteSecondary: '#2C7A63',
    emblemAccent: '#F59E0B',
    baseHueHint: 162,
    secondaryHueHint: 38,
  },
  {
    versionKey: 'V2.0',
    major: 2,
    title: 'Beruang Tekun',
    fullLabel: 'V2.0 Beruang Tekun',
    faunaName: 'Disiplin & Pembiasaan Positif',
    visualElements: 'Ketekunan dalam menjalankan 7 Kebiasaan Anak Indonesia Hebat, ketertiban presensi QR Code, e-Rapor, dan Perpustakaan Digital.',
    lightingMood: 'Cahaya pagi teduh rimba hijau zamrud yang tekun dan tertib',
    characterPendidikan: 'Disiplin & Pembiasaan Positif',
    fiturPendidikan: 'Ketekunan dalam menjalankan 7 Kebiasaan Anak Indonesia Hebat, ketertiban presensi QR Code, e-Rapor, dan Perpustakaan Digital.',
    phase: 'Fase 1: Fondasi Karakter & Ekosistem Terpadu (v1.0 – v5.0)',
    skyTop: '#16302B',
    skyBottom: '#2F5D50',
    horizonGlow: '#A3E635',
    silhouettePrimary: '#1B3B35',
    silhouetteSecondary: '#4D7C0F',
    emblemAccent: '#84CC16',
    baseHueHint: 145,
    secondaryHueHint: 84,
  },
  {
    versionKey: 'V3.0',
    major: 3,
    title: 'Cenderawasih Cendekia',
    fullLabel: 'V3.0 Cenderawasih Cendekia',
    faunaName: 'Religius & Bernalar Kritis',
    visualElements: 'Kecerdasan Asisten AI SARAH dalam membantu perangkat ajar, analitik Tryout/TKA, serta fitur pengingat ibadah.',
    lightingMood: 'Bias sinar fajar keemasan dan jingga hangat cendekia Papua',
    characterPendidikan: 'Religius & Bernalar Kritis',
    fiturPendidikan: 'Kecerdasan Asisten AI SARAH dalam membantu perangkat ajar, analitik Tryout/TKA, serta fitur pengingat ibadah.',
    phase: 'Fase 1: Fondasi Karakter & Ekosistem Terpadu (v1.0 – v5.0)',
    skyTop: '#4A1D1F',
    skyBottom: '#B45309',
    horizonGlow: '#FDE047',
    silhouettePrimary: '#7C2D12',
    silhouetteSecondary: '#D97706',
    emblemAccent: '#FACC15',
    baseHueHint: 28,
    secondaryHueHint: 350,
  },
  {
    versionKey: 'V4.0',
    major: 4,
    title: 'Duyung Inklusi',
    fullLabel: 'V4.0 Duyung Inklusi',
    faunaName: 'Toleransi & Kebinekaan Global',
    visualElements: 'Layanan ramah semua karakter anak (Reguler, Inklusi, Kombinasi), ekspansi multi-tenant, Jurnal Mengajar, dan Exam Lock.',
    lightingMood: 'Cahaya matahari menembus permukaan laut biru jernih penuh toleransi',
    characterPendidikan: 'Toleransi & Kebinekaan Global',
    fiturPendidikan: 'Layanan ramah semua karakter anak (Reguler, Inklusi, Kombinasi), ekspansi multi-tenant, Jurnal Mengajar, dan Exam Lock.',
    phase: 'Fase 1: Fondasi Karakter & Ekosistem Terpadu (v1.0 – v5.0)',
    skyTop: '#082F49',
    skyBottom: '#0284C7',
    horizonGlow: '#67E8F9',
    silhouettePrimary: '#0C4A6E',
    silhouetteSecondary: '#0D9488',
    emblemAccent: '#22D3EE',
    baseHueHint: 198,
    secondaryHueHint: 172,
  },
  {
    versionKey: 'V5.0',
    major: 5,
    title: 'Elang Merdeka',
    fullLabel: 'V5.0 Elang Merdeka',
    faunaName: 'Kemandirian & Integritas',
    visualElements: 'Semangat Kurikulum Merdeka melalui PWA Offline-First, keamanan ujian anti-intip, Portal Wali Murid, dan sinkronisasi Dapodik.',
    lightingMood: 'Cahaya pagi cerah bercampur hangat terakota merah kebangsaan Nusantara',
    characterPendidikan: 'Kemandirian & Integritas',
    fiturPendidikan: 'Semangat Kurikulum Merdeka melalui PWA Offline-First, keamanan ujian anti-intip, Portal Wali Murid, dan sinkronisasi Dapodik.',
    phase: 'Fase 1: Fondasi Karakter & Ekosistem Terpadu (v1.0 – v5.0)',
    skyTop: '#7F1D1D',
    skyBottom: '#E11D48',
    horizonGlow: '#FDE68A',
    silhouettePrimary: '#9F1239',
    silhouetteSecondary: '#D97706',
    emblemAccent: '#F59E0B',
    baseHueHint: 348,
    secondaryHueHint: 36,
  },
  {
    versionKey: 'V6.0',
    major: 6,
    title: 'Fregat Literat',
    fullLabel: 'V6.0 Fregat Literat',
    faunaName: 'Gemar Membaca & Literasi Numerasi',
    visualElements: 'Ketajaman penglihatan Fregat dalam memetakan capaian AKM Kelas dan rekomendasi bacaan Perpustakaan Digital.',
    lightingMood: 'Sinar senja koral merah muda berpadu ungu cakrawala literasi',
    characterPendidikan: 'Gemar Membaca & Literasi Numerasi',
    fiturPendidikan: 'Ketajaman penglihatan Fregat dalam memetakan capaian AKM Kelas dan rekomendasi bacaan Perpustakaan Digital.',
    phase: 'Fase 2: Kecerdasan Pedagogi & Kolaborasi Antar-Sekolah (v6.0 – v10.0)',
    skyTop: '#4C1D95',
    skyBottom: '#EC4899',
    horizonGlow: '#FDBA74',
    silhouettePrimary: '#831843',
    silhouetteSecondary: '#7C3AED',
    emblemAccent: '#FB7185',
    baseHueHint: 330,
    secondaryHueHint: 265,
  },
  {
    versionKey: 'V7.0',
    major: 7,
    title: 'Gajah Empati',
    fullLabel: 'V7.0 Gajah Empati',
    faunaName: 'Welas Asih & Anti-Perundungan',
    visualElements: 'Kepekaan sosial Gajah Sumatera untuk deteksi dini perundungan (anti-bullying) serta pendampingan motivasi belajar siswa.',
    lightingMood: 'Pencahayaan hangat keemasan dan perunggu penuh welas asih',
    characterPendidikan: 'Welas Asih & Anti-Perundungan',
    fiturPendidikan: 'Kepekaan sosial Gajah Sumatera untuk deteksi dini perundungan (anti-bullying) serta pendampingan motivasi belajar siswa.',
    phase: 'Fase 2: Kecerdasan Pedagogi & Kolaborasi Antar-Sekolah (v6.0 – v10.0)',
    skyTop: '#451A03',
    skyBottom: '#B45309',
    horizonGlow: '#FEF08A',
    silhouettePrimary: '#78350F',
    silhouetteSecondary: '#0F766E',
    emblemAccent: '#F59E0B',
    baseHueHint: 34,
    secondaryHueHint: 174,
  },
  {
    versionKey: 'V8.0',
    major: 8,
    title: 'Harimau Tangguh',
    fullLabel: 'V8.0 Harimau Tangguh',
    faunaName: 'Tangguh, Terstruktur & Anti-Tabrakan',
    visualElements: 'Ketangguhan Harimau Sumatera dalam menjaga keandalan sistem Bundled anti-tabrakan, hierarki TMT kepegawaian, jadwal shift, dan standar e-Rapor.',
    lightingMood: 'Cahaya dramatis jingga tua berpadu sorot ketangguhan dan keadilan akses',
    characterPendidikan: 'Tangguh, Terstruktur & Anti-Tabrakan',
    fiturPendidikan: 'Arsitektur mesin Bundled anti-tabrakan 12 guru serentak, hierarki TMT pegawai, jadwal shift Pagi/Siang, serta watermark kertas e-Rapor A4/F4.',
    phase: 'Fase 2: Kecerdasan Pedagogi & Kolaborasi Antar-Sekolah (v6.0 – v10.0)',
    skyTop: '#1C1917',
    skyBottom: '#C2410C',
    horizonGlow: '#FBBF24',
    silhouettePrimary: '#9A3412',
    silhouetteSecondary: '#3F6212',
    emblemAccent: '#FB923C',
    baseHueHint: 22,
    secondaryHueHint: 88,
  },
  {
    versionKey: 'V9.0',
    major: 9,
    title: 'Ikan Belida Bestari',
    fullLabel: 'V9.0 Ikan Belida Bestari',
    faunaName: 'Ing Ngarsa Sung Tuladha (Keteladanan)',
    visualElements: 'Kearifan supervisi klinis Kepala Sekolah dan Pengawas berbasis data jurnal serta ketuntasan belajar.',
    lightingMood: 'Cahaya pantulan air jernih biru safir keteladanan bestari',
    characterPendidikan: 'Ing Ngarsa Sung Tuladha (Keteladanan)',
    fiturPendidikan: 'Kearifan supervisi klinis Kepala Sekolah dan Pengawas berbasis data jurnal serta ketuntasan belajar.',
    phase: 'Fase 2: Kecerdasan Pedagogi & Kolaborasi Antar-Sekolah (v6.0 – v10.0)',
    skyTop: '#0F172A',
    skyBottom: '#1D4ED8',
    horizonGlow: '#BAE6FD',
    silhouettePrimary: '#1E3A8A',
    silhouetteSecondary: '#0284C7',
    emblemAccent: '#38BDF8',
    baseHueHint: 220,
    secondaryHueHint: 195,
  },
  {
    versionKey: 'V10.0',
    major: 10,
    title: 'Jalak Berkarya',
    fullLabel: 'V10.0 Jalak Berkarya',
    faunaName: 'Kreativitas & Rekam Jejak P5',
    visualElements: 'Portofolio digital lintas jenjang (SD–SMP) yang mengabadikan karya proyek P5, lencana karakter, dan riwayat layanan inklusi.',
    lightingMood: 'Cahaya pagi jernih beraksen biru langit dan putih gading kreativitas',
    characterPendidikan: 'Kreativitas & Rekam Jejak P5',
    fiturPendidikan: 'Portofolio digital lintas jenjang (SD–SMP) yang mengabadikan karya proyek P5, lencana karakter, dan riwayat layanan inklusi.',
    phase: 'Fase 2: Kecerdasan Pedagogi & Kolaborasi Antar-Sekolah (v6.0 – v10.0)',
    skyTop: '#0C4A6E',
    skyBottom: '#38BDF8',
    horizonGlow: '#F8FAFC',
    silhouettePrimary: '#0369A1',
    silhouetteSecondary: '#0F766E',
    emblemAccent: '#0EA5E9',
    baseHueHint: 202,
    secondaryHueHint: 168,
  },
  {
    versionKey: 'V11.0',
    major: 11,
    title: 'Komodo Adaptif',
    fullLabel: 'V11.0 Komodo Adaptif',
    faunaName: 'Mandiri & Tangguh',
    visualElements: 'Kemampuan menyesuaikan diri lewat jalur belajar mandiri (Personalized Learning Path) dan latihan remedial otomatis pasca-ujian.',
    lightingMood: 'Sinar matahari sabana hangat bernuansa terakota dan oker tangguh',
    characterPendidikan: 'Mandiri & Tangguh',
    fiturPendidikan: 'Kemampuan menyesuaikan diri lewat jalur belajar mandiri (Personalized Learning Path) dan latihan remedial otomatis pasca-ujian.',
    phase: 'Fase 3: Kemandirian Belajar & Personalisasi Mendalam (v11.0 – v15.0)',
    skyTop: '#431407',
    skyBottom: '#C2410C',
    horizonGlow: '#FDE68A',
    silhouettePrimary: '#7C2D12',
    silhouetteSecondary: '#0369A1',
    emblemAccent: '#EA580C',
    baseHueHint: 20,
    secondaryHueHint: 204,
  },
  {
    versionKey: 'V12.0',
    major: 12,
    title: 'Lutung Kreatif',
    fullLabel: 'V12.0 Lutung Kreatif',
    faunaName: 'Inovatif & Gemar Bereksplorasi',
    visualElements: 'Pembelajaran aktif dan menyenangkan melalui generator simulasi serta gim edukasi AI di Papan Interaktif Digital (PID).',
    lightingMood: 'Cahaya teduh rimba pegunungan zaitun yang inovatif dan eksploratif',
    characterPendidikan: 'Inovatif & Gemar Bereksplorasi',
    fiturPendidikan: 'Pembelajaran aktif dan menyenangkan melalui generator simulasi serta gim edukasi AI di Papan Interaktif Digital (PID).',
    phase: 'Fase 3: Kemandirian Belajar & Personalisasi Mendalam (v11.0 – v15.0)',
    skyTop: '#1A2E05',
    skyBottom: '#3F6212',
    horizonGlow: '#FEF08A',
    silhouettePrimary: '#365314',
    silhouetteSecondary: '#A16207',
    emblemAccent: '#CA8A04',
    baseHueHint: 85,
    secondaryHueHint: 44,
  },
  {
    versionKey: 'V13.0',
    major: 13,
    title: 'Maleo Mandiri',
    fullLabel: 'V13.0 Maleo Mandiri',
    faunaName: 'Tanggung Jawab & Kemandirian',
    visualElements: 'Penyusunan Program Pembelajaran Individual (PPI) dinamis bagi peserta didik berkebutuhan khusus sesuai ritme progres harian.',
    lightingMood: 'Cahaya sore hangat lembayung dan pasir vulkanik kemandirian',
    characterPendidikan: 'Tanggung Jawab & Kemandirian',
    fiturPendidikan: 'Penyusunan Program Pembelajaran Individual (PPI) dinamis bagi peserta didik berkebutuhan khusus sesuai ritme progres harian.',
    phase: 'Fase 3: Kemandirian Belajar & Personalisasi Mendalam (v11.0 – v15.0)',
    skyTop: '#31102F',
    skyBottom: '#BE185D',
    horizonGlow: '#FDBA74',
    silhouettePrimary: '#831843',
    silhouetteSecondary: '#EA580C',
    emblemAccent: '#F43F5E',
    baseHueHint: 334,
    secondaryHueHint: 24,
  },
  {
    versionKey: 'V14.0',
    major: 14,
    title: 'Nuri Kritis',
    fullLabel: 'V14.0 Nuri Kritis',
    faunaName: 'Bernalar Kritis & Objektif',
    visualElements: 'Evaluasi jawaban esai berbantuan rubrik AI yang melatih kedalaman argumentasi siswa tanpa menggantikan peran guru.',
    lightingMood: 'Cahaya tropis kepulauan Maluku yang cerah bernalar kritis',
    characterPendidikan: 'Bernalar Kritis & Objektif',
    fiturPendidikan: 'Evaluasi jawaban esai berbantuan rubrik AI yang melatih kedalaman argumentasi siswa tanpa menggantikan peran guru.',
    phase: 'Fase 3: Kemandirian Belajar & Personalisasi Mendalam (v11.0 – v15.0)',
    skyTop: '#7F1D1D',
    skyBottom: '#DC2626',
    horizonGlow: '#4ADE80',
    silhouettePrimary: '#991B1B',
    silhouetteSecondary: '#15803D',
    emblemAccent: '#16A34A',
    baseHueHint: 2,
    secondaryHueHint: 142,
  },
  {
    versionKey: 'V15.0',
    major: 15,
    title: 'Orangutan Berbudaya',
    fullLabel: 'V15.0 Orangutan Berbudaya',
    faunaName: 'Cinta Tanah Air & Kearifan Lokal',
    visualElements: 'Ekspresi budaya Nusantara lewat studio kreasi seni, musik edukatif, dan muatan lokal daerah.',
    lightingMood: 'Cahaya menembus kanopi tinggi antara tembaga budaya dan hijau tua',
    characterPendidikan: 'Cinta Tanah Air & Kearifan Lokal',
    fiturPendidikan: 'Ekspresi budaya Nusantara lewat studio kreasi seni, musik edukatif, dan muatan lokal daerah.',
    phase: 'Fase 3: Kemandirian Belajar & Personalisasi Mendalam (v11.0 – v15.0)',
    skyTop: '#14532D',
    skyBottom: '#15803D',
    horizonGlow: '#FB923C',
    silhouettePrimary: '#C2410C',
    silhouetteSecondary: '#166534',
    emblemAccent: '#F97316',
    baseHueHint: 24,
    secondaryHueHint: 142,
  },
  {
    versionKey: 'V16.0',
    major: 16,
    title: 'Pesut Pamong',
    fullLabel: 'V16.0 Pesut Pamong',
    faunaName: 'Tut Wuri Handayani (Pamong Sejati)',
    visualElements: 'Mengembalikan marwah guru sebagai pamong dengan otomatisasi bukti dukung kinerja (jurnal, perangkat ajar, presensi).',
    lightingMood: 'Cahaya kebiruan-toska sungai Mahakam yang tenang mengayomi',
    characterPendidikan: 'Tut Wuri Handayani (Pamong Sejati)',
    fiturPendidikan: 'Mengembalikan marwah guru sebagai pamong dengan otomatisasi bukti dukung kinerja (jurnal, perangkat ajar, presensi).',
    phase: 'Fase 4: Ekosistem Komunitas & Standar Mutu Wilayah (v16.0 – v20.0)',
    skyTop: '#042F2E',
    skyBottom: '#0F766E',
    horizonGlow: '#5EEAD4',
    silhouettePrimary: '#115E59',
    silhouetteSecondary: '#0284C7',
    emblemAccent: '#14B8A6',
    baseHueHint: 174,
    secondaryHueHint: 202,
  },
  {
    versionKey: 'V17.0',
    major: 17,
    title: 'Quoll Pengasuh',
    fullLabel: 'V17.0 Quoll Pengasuh',
    faunaName: 'Tri Sentra Pendidikan (Keluarga)',
    visualElements: 'Sinergi sekolah dan keluarga melalui Parenting Co-Pilot yang membimbing pola asuh belajar anak di rumah.',
    lightingMood: 'Sinar hijau zamrud hangat penuh keharmonisan sekolah & keluarga',
    characterPendidikan: 'Tri Sentra Pendidikan (Keluarga)',
    fiturPendidikan: 'Sinergi sekolah dan keluarga melalui Parenting Co-Pilot yang membimbing pola asuh belajar anak di rumah.',
    phase: 'Fase 4: Ekosistem Komunitas & Standar Mutu Wilayah (v16.0 – v20.0)',
    skyTop: '#022C22',
    skyBottom: '#059669',
    horizonGlow: '#FDA4AF',
    silhouettePrimary: '#065F46',
    silhouetteSecondary: '#BE123C',
    emblemAccent: '#10B981',
    baseHueHint: 160,
    secondaryHueHint: 345,
  },
  {
    versionKey: 'V18.0',
    major: 18,
    title: 'Rangkong Sejahtera',
    fullLabel: 'V18.0 Rangkong Sejahtera',
    faunaName: 'Sehat Jasmani & Rohani',
    visualElements: 'Keseimbangan kesejahteraan belajar (student well-being), pengingat peregangan ergonomis, dan aksesibilitas disabilitas sensorik.',
    lightingMood: 'Kontras cahaya emas gading hangat pada kesejahteraan jasmani rohani',
    characterPendidikan: 'Sehat Jasmani & Rohani',
    fiturPendidikan: 'Keseimbangan kesejahteraan belajar (student well-being), pengingat peregangan ergonomis, dan aksesibilitas disabilitas sensorik.',
    phase: 'Fase 4: Ekosistem Komunitas & Standar Mutu Wilayah (v16.0 – v20.0)',
    skyTop: '#1E1B4B',
    skyBottom: '#4338CA',
    horizonGlow: '#FDE047',
    silhouettePrimary: '#1E293B',
    silhouetteSecondary: '#D97706',
    emblemAccent: '#EAB308',
    baseHueHint: 45,
    secondaryHueHint: 238,
  },
  {
    versionKey: 'V19.0',
    major: 19,
    title: 'Siamang Sinergi',
    fullLabel: 'V19.0 Siamang Sinergi',
    faunaName: 'Gotong Royong & Berbagi Praktik Baik',
    visualElements: 'Kolaborasi guru lintas sekolah dalam wadah KKG/MGMP untuk berbagi perangkat ajar dan bank soal terstandar.',
    lightingMood: 'Cahaya pagi sejuk kebiruan dan hijau rimba sinergi guru Nusantara',
    characterPendidikan: 'Gotong Royong & Berbagi Praktik Baik',
    fiturPendidikan: 'Kolaborasi guru lintas sekolah dalam wadah KKG/MGMP untuk berbagi perangkat ajar dan bank soal terstandar.',
    phase: 'Fase 4: Ekosistem Komunitas & Standar Mutu Wilayah (v16.0 – v20.0)',
    skyTop: '#0F172A',
    skyBottom: '#334155',
    horizonGlow: '#6EE7B7',
    silhouettePrimary: '#0F766E',
    silhouetteSecondary: '#4F46E5',
    emblemAccent: '#34D399',
    baseHueHint: 168,
    secondaryHueHint: 242,
  },
  {
    versionKey: 'V20.0',
    major: 20,
    title: 'Tarsius Kolaboratif',
    fullLabel: 'V20.0 Tarsius Kolaboratif',
    faunaName: 'Ing Madya Mangun Karsa (Kolaborasi)',
    visualElements: 'Ruang kelas hibrida kolaboratif (real-time interactive canvas) untuk proyek kelompok lintas kelas dan sekolah.',
    lightingMood: 'Nuansa cahaya rembulan indigo lembut berpadu aksen kolaborasi amber',
    characterPendidikan: 'Ing Madya Mangun Karsa (Kolaborasi)',
    fiturPendidikan: 'Ruang kelas hibrida kolaboratif (real-time interactive canvas) untuk proyek kelompok lintas kelas dan sekolah.',
    phase: 'Fase 4: Ekosistem Komunitas & Standar Mutu Wilayah (v16.0 – v20.0)',
    skyTop: '#090D16',
    skyBottom: '#312E81',
    horizonGlow: '#FBBF24',
    silhouettePrimary: '#3730A3',
    silhouetteSecondary: '#D97706',
    emblemAccent: '#F59E0B',
    baseHueHint: 244,
    secondaryHueHint: 38,
  },
  {
    versionKey: 'V21.0',
    major: 21,
    title: 'Uwok Bertalenta',
    fullLabel: 'V21.0 Uwok Bertalenta',
    faunaName: 'Menghargai Kodrat Alam Anak',
    visualElements: 'Pemetaan bakat unik dan kecerdasan majemuk siswa selama 6 tahun masa SD menuju jenjang pendidikan berikutnya.',
    lightingMood: 'Cahaya pagi segar bernuansa hijau daun muda dan jade penuh talenta',
    characterPendidikan: 'Menghargai Kodrat Alam Anak',
    fiturPendidikan: 'Pemetaan bakat unik dan kecerdasan majemuk siswa selama 6 tahun masa SD menuju jenjang pendidikan berikutnya.',
    phase: 'Fase 5: Peradaban Pendidikan Masa Depan (v21.0 – v26.0)',
    skyTop: '#052E16',
    skyBottom: '#16A34A',
    horizonGlow: '#BEF264',
    silhouettePrimary: '#15803D',
    silhouetteSecondary: '#0D9488',
    emblemAccent: '#84CC16',
    baseHueHint: 140,
    secondaryHueHint: 170,
  },
  {
    versionKey: 'V22.0',
    major: 22,
    title: 'Varanus Tangguh',
    fullLabel: 'V22.0 Varanus Tangguh',
    faunaName: 'Kedaulatan Teknologi Sekolah',
    visualElements: 'Arsitektur Cloud Hibrida & Edge AI di peladen lokal sekolah agar tetap berdaya meski berada di wilayah minim jaringan.',
    lightingMood: 'Pencahayaan kontras tinggi antara zamrud dan batu vulkanik tangguh',
    characterPendidikan: 'Kedaulatan Teknologi Sekolah',
    fiturPendidikan: 'Arsitektur Cloud Hibrida & Edge AI di peladen lokal sekolah agar tetap berdaya meski berada di wilayah minim jaringan.',
    phase: 'Fase 5: Peradaban Pendidikan Masa Depan (v21.0 – v26.0)',
    skyTop: '#042F2E',
    skyBottom: '#047857',
    horizonGlow: '#FDE047',
    silhouettePrimary: '#065F46',
    silhouetteSecondary: '#475569',
    emblemAccent: '#10B981',
    baseHueHint: 162,
    secondaryHueHint: 48,
  },
  {
    versionKey: 'V23.0',
    major: 23,
    title: 'Wallaby Nusantara',
    fullLabel: 'V23.0 Wallaby Nusantara',
    faunaName: 'Bhinneka Tunggal Ika',
    visualElements: 'Repositori sejarah wilayah, bahasa daerah, dan budaya lokal berbasis geolokasi sekolah sebagai sumber belajar kontekstual.',
    lightingMood: 'Cahaya langit Nusantara lapang, bersih, dan bercahaya biru cakrawala',
    characterPendidikan: 'Bhinneka Tunggal Ika',
    fiturPendidikan: 'Repositori sejarah wilayah, bahasa daerah, dan budaya lokal berbasis geolokasi sekolah sebagai sumber belajar kontekstual.',
    phase: 'Fase 5: Peradaban Pendidikan Masa Depan (v21.0 – v26.0)',
    skyTop: '#1E3A8A',
    skyBottom: '#60A5FA',
    horizonGlow: '#E0F2FE',
    silhouettePrimary: '#1D4ED8',
    silhouetteSecondary: '#6366F1',
    emblemAccent: '#0EA5E9',
    baseHueHint: 215,
    secondaryHueHint: 238,
  },
  {
    versionKey: 'V24.0',
    major: 24,
    title: 'Xanthotis Harmoni',
    fullLabel: 'V24.0 Xanthotis Harmoni',
    faunaName: 'Ekosistem Sehat & Berkelanjutan',
    visualElements: 'Keterhubungan terbuka dengan UKS/Puskesmas, perpustakaan daerah, dan tata kelola koperasi/kantin sehat sekolah.',
    lightingMood: 'Cahaya hangat bernuansa kayu manis, tembaga lembut, dan harmoni alam',
    characterPendidikan: 'Ekosistem Sehat & Berkelanjutan',
    fiturPendidikan: 'Keterhubungan terbuka dengan UKS/Puskesmas, perpustakaan daerah, dan tata kelola koperasi/kantin sehat sekolah.',
    phase: 'Fase 5: Peradaban Pendidikan Masa Depan (v21.0 – v26.0)',
    skyTop: '#292524',
    skyBottom: '#92400E',
    horizonGlow: '#FCD34D',
    silhouettePrimary: '#78350F',
    silhouetteSecondary: '#4D7C0F',
    emblemAccent: '#D97706',
    baseHueHint: 30,
    secondaryHueHint: 82,
  },
  {
    versionKey: 'V25.0',
    major: 25,
    title: 'Yaki Visioner',
    fullLabel: 'V25.0 Yaki Visioner',
    faunaName: 'Tata Kelola Akuntabel & Visioner',
    visualElements: 'Analitik prediktif mutu sekolah untuk perencanaan program kerja dan pemeliharaan sarana prasarana pendidikan.',
    lightingMood: 'Cahaya senja dramatis violet tua dengan sorot magenta visioner',
    characterPendidikan: 'Tata Kelola Akuntabel & Visioner',
    fiturPendidikan: 'Analitik prediktif mutu sekolah untuk perencanaan program kerja dan pemeliharaan sarana prasarana pendidikan.',
    phase: 'Fase 5: Peradaban Pendidikan Masa Depan (v21.0 – v26.0)',
    skyTop: '#1E1B4B',
    skyBottom: '#7E22CE',
    horizonGlow: '#F472B6',
    silhouettePrimary: '#581C87',
    silhouetteSecondary: '#DB2777',
    emblemAccent: '#A855F7',
    baseHueHint: 274,
    secondaryHueHint: 330,
  },
  {
    versionKey: 'V26.0',
    major: 26,
    title: 'Zosterops Gemilang',
    fullLabel: 'V26.0 Zosterops Gemilang',
    faunaName: 'Pendidikan yang Memanusiakan Manusia',
    visualElements: 'Puncak kematangan ekosistem digital di mana administrasi terotomatisasi penuh sehingga guru fokus menuntun budi pekerti peserta didik.',
    lightingMood: 'Cahaya pagi gemilang kuning limau-emas dan biru langit cerah',
    characterPendidikan: 'Pendidikan yang Memanusiakan Manusia',
    fiturPendidikan: 'Puncak kematangan ekosistem digital di mana administrasi terotomatisasi penuh sehingga guru fokus menuntun budi pekerti peserta didik.',
    phase: 'Fase 5: Peradaban Pendidikan Masa Depan (v21.0 – v26.0)',
    skyTop: '#065F46',
    skyBottom: '#0284C7',
    horizonGlow: '#FEF08A',
    silhouettePrimary: '#0F766E',
    silhouetteSecondary: '#CA8A04',
    emblemAccent: '#EAB308',
    baseHueHint: 176,
    secondaryHueHint: 48,
  },
];

// Generate crisp SVG wallpaper data URL for each version preset so Canvas sampling & preview work 100% offline
export function generateVersionWallpaperDataUrl(preset: VersionWallpaperPreset): string {
  const safeTitle = preset.fullLabel.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const safeFauna = preset.faunaName.replace(/&/g, '&amp;').replace(/</g, '&lt;');

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 720" width="1280" height="720">
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${preset.skyTop}"/>
      <stop offset="65%" stop-color="${preset.skyBottom}"/>
      <stop offset="100%" stop-color="${preset.horizonGlow}" stop-opacity="0.88"/>
    </linearGradient>
    <radialGradient id="glow" cx="74%" cy="32%" r="48%">
      <stop offset="0%" stop-color="${preset.horizonGlow}" stop-opacity="0.92"/>
      <stop offset="55%" stop-color="${preset.emblemAccent}" stop-opacity="0.34"/>
      <stop offset="100%" stop-color="${preset.skyBottom}" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="ridge1" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="${preset.silhouetteSecondary}" stop-opacity="0.92"/>
      <stop offset="100%" stop-color="${preset.silhouettePrimary}" stop-opacity="0.96"/>
    </linearGradient>
  </defs>
  <rect width="1280" height="720" fill="url(#sky)"/>
  <rect width="1280" height="720" fill="url(#glow)"/>
  <circle cx="945" cy="228" r="96" fill="${preset.horizonGlow}" opacity="0.82"/>
  <circle cx="945" cy="228" r="150" fill="${preset.horizonGlow}" opacity="0.22"/>
  <path d="M0 495 Q240 415 480 470 T980 435 T1280 480 L1280 720 L0 720 Z" fill="${preset.silhouetteSecondary}" opacity="0.62"/>
  <path d="M0 555 Q310 475 640 545 T1280 510 L1280 720 L0 720 Z" fill="url(#ridge1)"/>
  <path d="M0 620 Q360 580 740 635 T1280 605 L1280 720 L0 720 Z" fill="${preset.skyTop}" opacity="0.9"/>
  <g transform="translate(880,175)">
    <path d="M0 58 C24 22 68 8 112 24 C86 38 66 54 52 80 C44 58 24 54 0 58 Z" fill="${preset.skyTop}" opacity="0.65"/>
    <path d="M44 48 C68 18 118 6 156 26 C126 40 100 56 86 78 Z" fill="${preset.emblemAccent}" opacity="0.88"/>
  </g>
  <rect x="44" y="42" rx="14" width="230" height="36" fill="${preset.skyTop}" fill-opacity="0.58" stroke="${preset.horizonGlow}" stroke-opacity="0.45"/>
  <text x="64" y="65" fill="#FFFFFF" font-family="Plus Jakarta Sans, Arial, sans-serif" font-size="16" font-weight="800" letter-spacing="0.6">${safeTitle}</text>
  <text x="48" y="678" fill="#FFFFFF" fill-opacity="0.85" font-family="Plus Jakarta Sans, Arial, sans-serif" font-size="18" font-weight="700">${safeFauna}</text>
</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

// ---------- Color & WCAG 2.1 Math Helpers ----------

export interface RgbColor {
  r: number;
  g: number;
  b: number;
}

export interface HslColor {
  h: number; // 0..360
  s: number; // 0..100
  l: number; // 0..100
}

export function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function hexToRgb(hex: string): RgbColor {
  const clean = (hex || '#000000').replace('#', '').trim();
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.padEnd(6, '0').slice(0, 6);
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) return { r: 0, g: 0, b: 0 };
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255,
  };
}

export function rgbToHex({ r, g, b }: RgbColor): string {
  const toHex = (n: number) => clamp(Math.round(n), 0, 255).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`.toUpperCase();
}

export function rgbToHsl({ r, g, b }: RgbColor): HslColor {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case rn:
        h = (gn - bn) / d + (gn < bn ? 6 : 0);
        break;
      case gn:
        h = (bn - rn) / d + 2;
        break;
      default:
        h = (rn - gn) / d + 4;
        break;
    }
    h *= 60;
  }

  return {
    h: Math.round((h + 360) % 360),
    s: Math.round(s * 100),
    l: Math.round(l * 100),
  };
}

export function hslToHex({ h, s, l }: HslColor): string {
  const hn = ((h % 360) + 360) % 360;
  const sn = clamp(s, 0, 100) / 100;
  const ln = clamp(l, 0, 100) / 100;
  const k = (n: number) => (n + hn / 30) % 12;
  const a = sn * Math.min(ln, 1 - ln);
  const f = (n: number) => ln - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return rgbToHex({
    r: f(0) * 255,
    g: f(8) * 255,
    b: f(4) * 255,
  });
}

export function getRelativeLuminance(hex: string): number {
  const { r, g, b } = hexToRgb(hex);
  const srgb = [r, g, b].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * srgb[0] + 0.7152 * srgb[1] + 0.0722 * srgb[2];
}

export function getContrastRatio(hex1: string, hex2: string): number {
  const l1 = getRelativeLuminance(hex1);
  const l2 = getRelativeLuminance(hex2);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return Number(((lighter + 0.05) / (darker + 0.05)).toFixed(2));
}

export function getBestTextOnColor(bgHex: string): string {
  const whiteContrast = getContrastRatio('#FFFFFF', bgHex);
  const darkContrast = getContrastRatio('#0F172A', bgHex);
  return whiteContrast >= darkContrast ? '#FFFFFF' : '#0F172A';
}

function adjustHexForContrast(
  hex: string,
  againstHex: string,
  minRatio: number,
  direction: 'darker' | 'lighter' | 'auto' = 'auto'
): string {
  if (getContrastRatio(hex, againstHex) >= minRatio) return hex.toUpperCase();
  const hsl = rgbToHsl(hexToRgb(hex));
  const targetLum = getRelativeLuminance(againstHex);
  const goDarker =
    direction === 'darker' || (direction === 'auto' && targetLum > 0.45);

  let stepL = hsl.l;
  for (let i = 0; i < 45; i++) {
    stepL = goDarker ? Math.max(4, stepL - 2) : Math.min(97, stepL + 2);
    const candidate = hslToHex({ h: hsl.h, s: hsl.s, l: stepL });
    if (getContrastRatio(candidate, againstHex) >= minRatio) {
      return candidate;
    }
  }
  return goDarker ? '#0F172A' : '#F8FAFC';
}

function ensureReadableButtonFill(hex: string, mode: DynamicThemeMode): string {
  const hsl = rgbToHsl(hexToRgb(hex));
  if (mode === 'light') {
    // Pastikan warna primer/sekunder cukup dalam agar teks putih mencapai >= 4.5:1
    const base = hslToHex({
      h: hsl.h,
      s: clamp(hsl.s, 48, 86),
      l: clamp(hsl.l, 26, 44),
    });
    return adjustHexForContrast(base, '#FFFFFF', 4.6, 'darker');
  }
  // Mode dark: jaga kejelasan di permukaan gelap, pilih teks putih atau gelap sesuai kontras terbaik >= 4.5:1
  const bright = hslToHex({
    h: hsl.h,
    s: clamp(hsl.s, 58, 90),
    l: clamp(hsl.l, 52, 66),
  });
  const bestText = getBestTextOnColor(bright);
  return adjustHexForContrast(bright, bestText, 4.6, bestText === '#FFFFFF' ? 'darker' : 'lighter');
}

function hueDistance(h1: number, h2: number): number {
  const diff = Math.abs(h1 - h2) % 360;
  return diff > 180 ? 360 - diff : diff;
}

export interface WallpaperColorAnalysisResult {
  lightingMood: string;
  dominantHex: string;
  secondaryHex: string;
  accentHex: string;
  avgLuminance: number;
  warmthScore: number;
  lightScheme: DynamicThemeScheme;
  darkScheme: DynamicThemeScheme;
  contrastSummary: {
    lightTextOnBg: number;
    lightTextOnSurface: number;
    lightOnPrimary: number;
    darkTextOnBg: number;
    darkTextOnSurface: number;
    darkOnPrimary: number;
  };
}

function describeLightingFromStats(avgLum: number, warmth: number, primaryHue: number): string {
  if (avgLum < 0.28) {
    return warmth > 12
      ? 'Pencahayaan senja temaram hangat dengan sorot kontras dramatis'
      : 'Pencahayaan malam tenang bernuansa sejuk dan mendalam';
  }
  if (avgLum > 0.62) {
    return warmth > 8
      ? 'Pencahayaan pagi terang keemasan yang lapang dan ramah baca'
      : 'Pencahayaan siang jernih bercahaya sejuk dan bersih';
  }
  if (warmth > 15 || (primaryHue >= 10 && primaryHue <= 55)) {
    return 'Nuansa cahaya keemasan tropis yang hangat dan berenergi';
  }
  if (primaryHue >= 140 && primaryHue <= 225) {
    return 'Nuansa cahaya alami sejuk dari rimba dan perairan Nusantara';
  }
  return 'Nuansa cahaya seimbang bernuansa cerah dan harmonis';
}

export async function analyzeWallpaperImageColors(
  imageSrc: string,
  meta?: {
    versionTitle?: string;
    faunaName?: string;
    visualElements?: string;
    lightingMood?: string;
    baseHueHint?: number;
    secondaryHueHint?: number;
  }
): Promise<WallpaperColorAnalysisResult> {
  let primaryHue = meta?.baseHueHint ?? 348;
  let primarySat = 74;
  let primaryLit = 44;
  let secondaryHue = meta?.secondaryHueHint ?? 38;
  let secondarySat = 72;
  let secondaryLit = 46;
  let accentHue = (primaryHue + 45) % 360;
  let avgLuminance = 0.42;
  let warmthScore = 10;

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      if (!imageSrc.startsWith('data:') && !imageSrc.startsWith('blob:') && !imageSrc.startsWith('/')) {
        el.crossOrigin = 'anonymous';
      }
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Gagal memuat gambar wallpaper untuk ekstraksi warna.'));
      el.src = imageSrc;
    });

    const w = 96;
    const h = 64;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (ctx) {
      ctx.drawImage(img, 0, 0, w, h);
      const { data } = ctx.getImageData(0, 0, w, h);

      // 24 hue buckets (15 degrees each)
      const buckets = Array.from({ length: 24 }, () => ({
        weight: 0,
        rSum: 0,
        gSum: 0,
        bSum: 0,
        count: 0,
      }));

      let totalLum = 0;
      let totalWarmth = 0;
      let totalPixels = 0;

      for (let i = 0; i < data.length; i += 4) {
        const a = data[i + 3];
        if (a < 128) continue;
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];

        const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
        totalLum += lum;
        totalWarmth += r - b;
        totalPixels++;

        const hsl = rgbToHsl({ r, g, b });
        // Ignore pure neutral whites/blacks for chromatic extraction
        if (hsl.s < 14 || hsl.l < 8 || hsl.l > 94) continue;

        const bucketIdx = Math.floor(hsl.h / 15) % 24;
        // Weight vibrant midtones higher so lighting + subject colors lead
        const vibrancy = (hsl.s / 100) * (1 - Math.abs(hsl.l - 50) / 55);
        const weight = Math.max(0.15, vibrancy);

        buckets[bucketIdx].weight += weight;
        buckets[bucketIdx].rSum += r * weight;
        buckets[bucketIdx].gSum += g * weight;
        buckets[bucketIdx].bSum += b * weight;
        buckets[bucketIdx].count++;
      }

      if (totalPixels > 0) {
        avgLuminance = totalLum / totalPixels;
        warmthScore = totalWarmth / totalPixels;
      }

      const ranked = buckets
        .map((bk, idx) => ({
          idx,
          weight: bk.weight,
          avgColor:
            bk.weight > 0
              ? {
                  r: bk.rSum / bk.weight,
                  g: bk.gSum / bk.weight,
                  b: bk.bSum / bk.weight,
                }
              : null,
        }))
        .filter((item) => item.weight > 0 && item.avgColor)
        .sort((a, b) => b.weight - a.weight);

      if (ranked.length > 0 && ranked[0].avgColor) {
        const pHsl = rgbToHsl(ranked[0].avgColor);
        primaryHue = pHsl.h;
        primarySat = clamp(pHsl.s, 46, 86);
        primaryLit = clamp(pHsl.l, 28, 52);

        // Pick secondary with >= 35 deg hue separation
        const secondaryCandidate =
          ranked.find((item) => {
            if (!item.avgColor) return false;
            const cHsl = rgbToHsl(item.avgColor);
            return hueDistance(cHsl.h, primaryHue) >= 35;
          }) || ranked[1];

        if (secondaryCandidate?.avgColor) {
          const sHsl = rgbToHsl(secondaryCandidate.avgColor);
          secondaryHue = sHsl.h;
          secondarySat = clamp(sHsl.s, 42, 82);
          secondaryLit = clamp(sHsl.l, 30, 52);
        } else {
          secondaryHue = (primaryHue + 150) % 360;
        }

        // Accent: brightest high-vibrancy cluster or warm complementary
        const accentCandidate =
          ranked.find((item) => {
            if (!item.avgColor) return false;
            const cHsl = rgbToHsl(item.avgColor);
            return hueDistance(cHsl.h, primaryHue) >= 25 && cHsl.s >= 55;
          }) || ranked[0];

        if (accentCandidate?.avgColor) {
          accentHue = rgbToHsl(accentCandidate.avgColor).h;
        } else {
          accentHue = (primaryHue + 42) % 360;
        }
      }
    }
  } catch {
    // Fallback cleanly using preset metadata hues when image cannot be sampled
  }

  const lightingMood =
    meta?.lightingMood || describeLightingFromStats(avgLuminance, warmthScore, primaryHue);

  const rawPrimaryHex = hslToHex({ h: primaryHue, s: primarySat, l: primaryLit });
  const rawSecondaryHex = hslToHex({ h: secondaryHue, s: secondarySat, l: secondaryLit });
  const rawAccentHex = hslToHex({ h: accentHue, s: 82, l: 50 });

  // ----- BUILD LIGHT SCHEME (High Readability Contrast) -----
  const lightBg = hslToHex({
    h: warmthScore > 10 ? primaryHue : secondaryHue,
    s: clamp(Math.round(primarySat * 0.25), 10, 22),
    l: 97,
  });
  const lightSurface = '#FFFFFF';
  const lightPrimary = ensureReadableButtonFill(rawPrimaryHex, 'light');
  const lightSecondary = ensureReadableButtonFill(rawSecondaryHex, 'light');
  const lightAccent = adjustHexForContrast(
    hslToHex({ h: accentHue, s: 84, l: 43 }),
    lightSurface,
    4.5,
    'darker'
  );
  const lightText = adjustHexForContrast(
    hslToHex({ h: primaryHue, s: 24, l: 11 }),
    lightBg,
    11.5,
    'darker'
  );
  const lightMuted = adjustHexForContrast(
    hslToHex({ h: primaryHue, s: 14, l: 38 }),
    lightSurface,
    5.0,
    'darker'
  );
  const lightBorder = hslToHex({
    h: primaryHue,
    s: clamp(Math.round(primarySat * 0.28), 12, 26),
    l: 87,
  });

  // ----- BUILD DARK SCHEME (High Readability Contrast) -----
  const darkBg = hslToHex({
    h: primaryHue,
    s: clamp(Math.round(primarySat * 0.36), 16, 30),
    l: 8,
  });
  const darkSurface = hslToHex({
    h: primaryHue,
    s: clamp(Math.round(primarySat * 0.30), 14, 26),
    l: 13,
  });
  const darkPrimary = ensureReadableButtonFill(rawPrimaryHex, 'dark');
  const darkSecondary = ensureReadableButtonFill(rawSecondaryHex, 'dark');
  const darkAccent = adjustHexForContrast(
    hslToHex({ h: accentHue, s: 86, l: 64 }),
    darkSurface,
    4.8,
    'lighter'
  );
  const darkText = adjustHexForContrast(
    hslToHex({ h: primaryHue, s: 18, l: 95 }),
    darkSurface,
    12.0,
    'lighter'
  );
  const darkMuted = adjustHexForContrast(
    hslToHex({ h: primaryHue, s: 16, l: 72 }),
    darkSurface,
    5.2,
    'lighter'
  );
  const darkBorder = hslToHex({
    h: primaryHue,
    s: clamp(Math.round(primarySat * 0.26), 14, 24),
    l: 23,
  });

  const lightTextOnBg = getContrastRatio(lightText, lightBg);
  const lightTextOnSurface = getContrastRatio(lightText, lightSurface);
  const lightOnPrimary = getContrastRatio(getBestTextOnColor(lightPrimary), lightPrimary);

  const darkTextOnBg = getContrastRatio(darkText, darkBg);
  const darkTextOnSurface = getContrastRatio(darkText, darkSurface);
  const darkOnPrimary = getContrastRatio(getBestTextOnColor(darkPrimary), darkPrimary);

  const labelStr = meta?.versionTitle || 'Wallpaper Kustom';
  const faunaStr = meta?.faunaName
    ? `${meta.faunaName} (${meta.visualElements || 'elemen visual alami'})`
    : 'komposisi warna utama & aksen gambar';

  const lightRationale = `Tema terang ${labelStr} memadukan warna utama ${lightPrimary} dan sekunder ${lightSecondary} yang merefleksikan ${faunaStr} serta ${lightingMood.toLowerCase()}. Kanvas terang (${lightBg}) menjaga kontras teks ${lightTextOnBg}:1 di latar dan ${lightTextOnSurface}:1 di kartu serta ${lightOnPrimary}:1 pada tombol aksi.`;

  const darkRationale = `Tema gelap ${labelStr} mempertahankan atmosfer ${lightingMood.toLowerCase()} dengan dasar gelap ${darkBg}, permukaan ${darkSurface}, serta sorot utama ${darkPrimary} dan sekunder ${darkSecondary} dari ${faunaStr}. Keterbacaan tetap tinggi dengan rasio kontras teks ${darkTextOnBg}:1 (latar) dan ${darkTextOnSurface}:1 (kartu).`;

  return {
    lightingMood,
    dominantHex: rawPrimaryHex,
    secondaryHex: rawSecondaryHex,
    accentHex: rawAccentHex,
    avgLuminance,
    warmthScore,
    lightScheme: {
      bg: lightBg,
      surface: lightSurface,
      primary: lightPrimary,
      secondary: lightSecondary,
      accent: lightAccent,
      text: lightText,
      muted: lightMuted,
      border: lightBorder,
      rationale: lightRationale,
    },
    darkScheme: {
      bg: darkBg,
      surface: darkSurface,
      primary: darkPrimary,
      secondary: darkSecondary,
      accent: darkAccent,
      text: darkText,
      muted: darkMuted,
      border: darkBorder,
      rationale: darkRationale,
    },
    contrastSummary: {
      lightTextOnBg,
      lightTextOnSurface,
      lightOnPrimary,
      darkTextOnBg,
      darkTextOnSurface,
      darkOnPrimary,
    },
  };
}

// Kompres gambar unggahan/tempelan wallpaper agar ringan (< 360 KB) untuk localStorage & Firestore schools/{npsn}
export async function compressWallpaperFile(file: File): Promise<{
  dataUrl: string;
  width: number;
  height: number;
  sizeKb: number;
}> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('File wallpaper tidak dapat dibaca.'));
      el.src = objectUrl;
    });

    const maxW = 1280;
    const scale = img.naturalWidth > maxW ? maxW / img.naturalWidth : 1;
    const targetW = Math.max(1, Math.round(img.naturalWidth * scale));
    const targetH = Math.max(1, Math.round(img.naturalHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Kanvas HTML5 tidak tersedia.');
    ctx.drawImage(img, 0, 0, targetW, targetH);

    const attempts = [
      { mime: 'image/webp', q: 0.78 },
      { mime: 'image/jpeg', q: 0.76 },
      { mime: 'image/jpeg', q: 0.62 },
      { mime: 'image/jpeg', q: 0.48 },
    ];
    let bestUrl = '';
    let bestBytes = Number.POSITIVE_INFINITY;
    for (const attempt of attempts) {
      const url = canvas.toDataURL(attempt.mime, attempt.q);
      const bytes = Math.round(((url.split(',')[1] || '').length * 3) / 4);
      if (bytes < bestBytes) {
        bestBytes = bytes;
        bestUrl = url;
      }
      if (bytes <= 350 * 1024) {
        return {
          dataUrl: url,
          width: targetW,
          height: targetH,
          sizeKb: Math.max(1, Math.round(bytes / 1024)),
        };
      }
    }
    return {
      dataUrl: bestUrl,
      width: targetW,
      height: targetH,
      sizeKb: Math.max(1, Math.round(bestBytes / 1024)),
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

// ---------- Persistence (localStorage + Firestore schools/{npsn}) ----------

const DYNAMIC_THEME_GLOBAL_KEY = 'serbu21_dynamic_theme_active_v1';
const getTenantThemeKey = (npsn?: string) => `serbu21_dynamic_theme_${getActiveSchoolNpsn(npsn)}`;

export function getDynamicThemeLocal(npsn?: string): DynamicThemeConfig | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const rawTenant = window.localStorage.getItem(getTenantThemeKey(npsn));
    const rawGlobal = window.localStorage.getItem(DYNAMIC_THEME_GLOBAL_KEY);
    const raw = rawTenant || rawGlobal;
    if (!raw) return null;
    const parsed = JSON.parse(raw) as DynamicThemeConfig;
    if (!parsed || typeof parsed !== 'object' || !parsed.activeScheme) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveDynamicThemeLocal(config: DynamicThemeConfig | null, npsn?: string): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const key = getTenantThemeKey(npsn);
    if (!config || !config.enabled) {
      window.localStorage.removeItem(key);
      window.localStorage.removeItem(DYNAMIC_THEME_GLOBAL_KEY);
    } else {
      const serialized = JSON.stringify(config);
      window.localStorage.setItem(key, serialized);
      window.localStorage.setItem(DYNAMIC_THEME_GLOBAL_KEY, serialized);
    }
  } catch (e) {
    console.warn('Gagal menyimpan tema dinamis ke localStorage:', e);
  }
}

export async function saveDynamicThemeToSchoolFirestore(
  config: DynamicThemeConfig | null,
  npsn?: string
): Promise<void> {
  guardReadOnlyFirestore('Simpan Tema Sekolah');
  if (isFirestoreQuotaPaused()) return;
  const tenant = getActiveSchoolNpsn(npsn);
  const schoolRef = doc(db, SCHOOLS_COLLECTION, tenant);
  // Pangkas wallpaper base64 raksasa agar dokumen utama sekolah tetap ringkas & hemat unit read/write/push
  const sizeSafeConfig =
    config &&
    typeof config.wallpaperUrl === 'string' &&
    config.wallpaperUrl.startsWith('data:image/') &&
    config.wallpaperUrl.length > 80_000
      ? { ...config, wallpaperUrl: '' }
      : config;
  try {
    await setDoc(
      schoolRef,
      {
        npsn: tenant,
        dynamicTheme: sizeSafeConfig,
        dynamicThemeUpdatedAt: new Date().toISOString(),
        serverTime: serverTimestamp(),
      },
      { merge: true }
    );
    recordFirestoreWrites(1);
  } catch (err) {
    if (isQuotaExhaustedError(err)) {
      markFirestoreQuotaPaused(err);
      return;
    }
    throw err;
  }
}

export async function fetchSchoolDynamicTheme(
  npsn?: string
): Promise<DynamicThemeConfig | null> {
  const tenant = getActiveSchoolNpsn(npsn);
  try {
    const schoolRef = doc(db, SCHOOLS_COLLECTION, tenant);
    const snap = await getDoc(schoolRef);
    if (!snap.metadata?.fromCache) {
      recordFirestoreReads(1);
    }
    if (!snap.exists()) return null;
    const data = snap.data() as { dynamicTheme?: DynamicThemeConfig | null } | undefined;
    return data && data.dynamicTheme ? data.dynamicTheme : null;
  } catch (err) {
    console.warn('Fetch dynamic theme warning:', err);
    return null;
  }
}

export function subscribeToSchoolDynamicTheme(
  npsn: string | undefined,
  onThemeChange: (config: DynamicThemeConfig | null) => void
): () => void {
  const tenant = getActiveSchoolNpsn(npsn);
  let cancelled = false;
  void getDoc(doc(db, SCHOOLS_COLLECTION, tenant))
    .then((snap) => {
      if (cancelled || !snap.exists()) return;
      const data = snap.data() as { dynamicTheme?: DynamicThemeConfig | null } | undefined;
      if (data && 'dynamicTheme' in data) {
        onThemeChange(data.dynamicTheme || null);
      }
    })
    .catch((err) => {
      if (!cancelled) console.warn('Dynamic theme fetch warning:', err);
    });
  return () => {
    cancelled = true;
  };
}

export const DEFAULT_SERBU_THEME_CONFIG: DynamicThemeConfig = {
  enabled: true,
  mode: 'light',
  versionKey: 'V5.0',
  versionTitle: 'V5.0 Elang Merdeka (Tema Resmi)',
  faunaElement: 'Kemandirian & Integritas — Kurikulum Merdeka & PWA Offline-First',
  lightingMood: 'Cahaya pagi cerah bercampur hangat terakota merah kebangsaan Nusantara',
  autoFollowAppVersion: true,
  activeScheme: {
    bg: '#FFFDF9',
    surface: '#FFFFFF',
    primary: '#E11D48',
    secondary: '#BE123C',
    accent: '#F59E0B',
    text: '#0F172A',
    muted: '#64748B',
    border: '#E2E8F0',
    rationale: 'Tema resmi SERBU 21 (SDN Rawa Badak Utara 21) berkarakter V5.0 Elang Merdeka dengan kontras tinggi WCAG AA.',
  },
  lightScheme: {
    bg: '#FFFDF9',
    surface: '#FFFFFF',
    primary: '#E11D48',
    secondary: '#BE123C',
    accent: '#F59E0B',
    text: '#0F172A',
    muted: '#64748B',
    border: '#E2E8F0',
    rationale: 'Tema resmi terang SERBU 21 dengan permukaan bersih dan teks kontras tinggi.',
  },
  darkScheme: {
    bg: '#090D16',
    surface: '#111827',
    primary: '#FB7185',
    secondary: '#FDA4AF',
    accent: '#FCD34D',
    text: '#F8FAFC',
    muted: '#94A3B8',
    border: '#243048',
    rationale: 'Tema resmi gelap SERBU 21 dengan permukaan slate pekat dan teks kontras tinggi bebas silau.',
  },
  contrastSummary: {
    lightTextOnBg: 12.8,
    lightTextOnSurface: 13.5,
    lightOnPrimary: 4.8,
    darkTextOnBg: 13.2,
    darkTextOnSurface: 12.5,
    darkOnPrimary: 4.9,
  },
  updatedAt: new Date().toISOString(),
  updatedBy: 'Sistem SERBU 21',
};

export const THEME_MODE_STORAGE_KEY = 'serbu21_theme_mode';

export function getStoredThemeMode(npsn?: string): DynamicThemeMode {
  if (typeof window === 'undefined') return 'light';
  try {
    const rawMode = window.localStorage.getItem(THEME_MODE_STORAGE_KEY);
    if (rawMode === 'dark' || rawMode === 'light') return rawMode;
    const localConfig = getDynamicThemeLocal(npsn);
    if (localConfig?.mode) return localConfig.mode;
    const rootMode = document.documentElement.getAttribute('data-serbu-theme-mode');
    if (rootMode === 'dark' || rootMode === 'light') return rootMode;
    return 'light';
  } catch {
    return 'light';
  }
}

export function setStoredThemeMode(mode: DynamicThemeMode): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(THEME_MODE_STORAGE_KEY, mode);
  } catch {
    // Ignore storage quota / incognito restrictions
  }
}

export function toggleThemeMode(
  currentConfig?: DynamicThemeConfig | null,
  npsn?: string
): { nextMode: DynamicThemeMode; updatedConfig: DynamicThemeConfig } {
  const effectiveConfig =
    currentConfig && currentConfig.enabled
      ? currentConfig
      : getDynamicThemeLocal(npsn) || DEFAULT_SERBU_THEME_CONFIG;

  const currentMode = effectiveConfig.mode || getStoredThemeMode(npsn);
  const nextMode: DynamicThemeMode = currentMode === 'dark' ? 'light' : 'dark';

  const nextScheme = nextMode === 'dark' ? effectiveConfig.darkScheme : effectiveConfig.lightScheme;
  const updatedConfig: DynamicThemeConfig = {
    ...effectiveConfig,
    enabled: true,
    mode: nextMode,
    activeScheme: nextScheme,
    updatedAt: new Date().toISOString(),
  };

  setStoredThemeMode(nextMode);
  saveDynamicThemeLocal(updatedConfig, npsn);
  applyDynamicThemeToDocument(updatedConfig, nextMode);

  return { nextMode, updatedConfig };
}

function mixHex(hexA: string, hexB: string, ratioB: number): string {
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  return rgbToHex({
    r: a.r + (b.r - a.r) * ratioB,
    g: a.g + (b.g - a.g) * ratioB,
    b: a.b + (b.b - a.b) * ratioB,
  });
}

export function applyDynamicThemeToDocument(
  config: DynamicThemeConfig | null,
  explicitMode?: DynamicThemeMode,
  options?: { persistMode?: boolean }
): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const shouldPersistMode = options?.persistMode !== false;

  const storedMode = getStoredThemeMode();
  const effectiveConfig =
    config && config.enabled ? config : DEFAULT_SERBU_THEME_CONFIG;
  // Jangan otomatis melompat ke layar gelap dari cloud config; gunakan tema terang kecuali user secara eksplisit memilih mode gelap di perangkat ini.
  const mode: DynamicThemeMode = explicitMode || storedMode || 'light';

  const scheme =
    mode === 'dark'
      ? effectiveConfig.darkScheme || effectiveConfig.activeScheme
      : effectiveConfig.lightScheme || effectiveConfig.activeScheme;

  const primaryHover =
    mode === 'light'
      ? mixHex(scheme.primary, '#000000', 0.14)
      : mixHex(scheme.primary, '#FFFFFF', 0.14);
  const primaryContrast = getBestTextOnColor(scheme.primary);
  const secondaryContrast = getBestTextOnColor(scheme.secondary);
  const accentContrast = getBestTextOnColor(scheme.accent);
  const primarySoft =
    mode === 'light'
      ? mixHex(scheme.primary, '#FFFFFF', 0.9)
      : mixHex(scheme.primary, scheme.surface, 0.8);
  const secondarySoft =
    mode === 'light'
      ? mixHex(scheme.secondary, '#FFFFFF', 0.9)
      : mixHex(scheme.secondary, scheme.surface, 0.8);
  const surfaceSoft =
    mode === 'light'
      ? mixHex(scheme.bg, scheme.surface, 0.5)
      : mixHex(scheme.bg, scheme.surface, 0.65);

  // Header gradient keeps deep saturated brand presence with guaranteed readable text
  const headerFrom =
    mode === 'light'
      ? scheme.primary
      : mixHex(scheme.primary, '#090D16', 0.42);
  const headerVia =
    mode === 'light'
      ? mixHex(scheme.primary, scheme.secondary, 0.35)
      : mixHex(scheme.secondary, '#090D16', 0.48);
  const headerTo =
    mode === 'light'
      ? mixHex(scheme.primary, '#0F172A', 0.22)
      : mixHex(scheme.bg, scheme.primary, 0.32);
  const headerText = getBestTextOnColor(headerFrom);

  root.setAttribute('data-serbu-theme', 'custom');
  root.setAttribute('data-serbu-theme-mode', mode);
  if (mode === 'dark') {
    root.classList.add('dark');
  } else {
    root.classList.remove('dark');
  }

  if (shouldPersistMode) {
    setStoredThemeMode(mode);
  }

  root.style.setProperty('--serbu-bg', scheme.bg);
  root.style.setProperty('--serbu-surface', scheme.surface);
  root.style.setProperty('--serbu-surface-soft', surfaceSoft);
  root.style.setProperty('--serbu-primary', scheme.primary);
  root.style.setProperty('--serbu-primary-hover', primaryHover);
  root.style.setProperty('--serbu-primary-contrast', primaryContrast);
  root.style.setProperty('--serbu-primary-soft', primarySoft);
  root.style.setProperty('--serbu-secondary', scheme.secondary);
  root.style.setProperty('--serbu-secondary-contrast', secondaryContrast);
  root.style.setProperty('--serbu-secondary-soft', secondarySoft);
  root.style.setProperty('--serbu-accent', scheme.accent);
  root.style.setProperty('--serbu-accent-contrast', accentContrast);
  root.style.setProperty('--serbu-text', scheme.text);
  root.style.setProperty('--serbu-muted', scheme.muted);
  root.style.setProperty('--serbu-border', scheme.border);
  root.style.setProperty('--serbu-header-from', headerFrom);
  root.style.setProperty('--serbu-header-via', headerVia);
  root.style.setProperty('--serbu-header-to', headerTo);
  root.style.setProperty('--serbu-header-text', headerText);

  window.dispatchEvent(new CustomEvent('serbu21-dynamic-theme-updated', { detail: effectiveConfig }));
  window.dispatchEvent(new CustomEvent('serbu21-theme-mode-changed', { detail: { mode, config: effectiveConfig } }));
}

// ---------- Per-Version Custom Wallpapers Storage (IndexedDB + Firestore settings) ----------

export interface VersionWallpaperEntry {
  versionKey: string; // 'V1.0' .. 'V26.0'
  imageDataUrl: string;
  title?: string;
  updatedAt: string;
  updatedBy?: string;
}

export type VersionWallpaperMap = Record<string, VersionWallpaperEntry>;

const VERSION_WALLPAPERS_UPDATED_EVENT = 'serbu21-version-wallpapers-updated';

export function getActiveAppReleaseVersionKey(): string {
  const major = Math.min(26, Math.max(1, getMajorVersionNumber(APP_VERSION)));
  return `V${major}.0`;
}

export function getVersionWallpapersIdbKey(npsn?: string): string {
  return `serbu21_version_wallpapers_${getActiveSchoolNpsn(npsn)}`;
}

function getLastSyncedVersionMajorKey(npsn?: string): string {
  return `serbu21_last_synced_version_major_${getActiveSchoolNpsn(npsn)}`;
}

function getVersionWallpaperDocId(npsn: string, versionKey: string): string {
  const safeKey = versionKey.replace(/[^a-zA-Z0-9._-]/g, '_');
  return `version_wallpaper_${npsn}_${safeKey}`;
}

function getVersionWallpapersIndexDocId(npsn: string): string {
  return `version_wallpapers_index_${npsn}`;
}

export async function loadLocalVersionWallpapers(npsn?: string): Promise<VersionWallpaperMap> {
  try {
    const data = await idbGet<VersionWallpaperMap>(getVersionWallpapersIdbKey(npsn));
    if (data && typeof data === 'object') {
      return data;
    }
    return {};
  } catch {
    return {};
  }
}

export async function loadAllVersionWallpapers(npsn?: string): Promise<VersionWallpaperMap> {
  const tenant = getActiveSchoolNpsn(npsn);
  const localMap = await loadLocalVersionWallpapers(tenant);
  const merged: VersionWallpaperMap = { ...localMap };

  try {
    const indexRef = doc(db, 'settings', getVersionWallpapersIndexDocId(tenant));
    const indexSnap = await getDoc(indexRef);
    if (!indexSnap.exists()) {
      return merged;
    }

    const indexData = indexSnap.data() as {
      versions?: Record<string, { updatedAt?: string; title?: string; hasCustom?: boolean }>;
    };
    const versionsMeta = indexData?.versions || {};
    const keysToFetch: string[] = [];

    for (const [verKey, meta] of Object.entries(versionsMeta)) {
      if (!meta || meta.hasCustom === false) {
        if (merged[verKey]) {
          delete merged[verKey];
        }
        continue;
      }
      const localEntry = merged[verKey];
      const remoteTs = meta.updatedAt ? new Date(meta.updatedAt).getTime() : 0;
      const localTs = localEntry?.updatedAt ? new Date(localEntry.updatedAt).getTime() : 0;
      if (!localEntry?.imageDataUrl || remoteTs > localTs) {
        keysToFetch.push(verKey);
      }
    }

    if (keysToFetch.length > 0) {
      await Promise.all(
        keysToFetch.map(async (verKey) => {
          try {
            const itemSnap = await getDoc(doc(db, 'settings', getVersionWallpaperDocId(tenant, verKey)));
            if (itemSnap.exists()) {
              const itemData = itemSnap.data() as VersionWallpaperEntry;
              if (itemData?.imageDataUrl) {
                merged[verKey] = {
                  versionKey: verKey,
                  imageDataUrl: itemData.imageDataUrl,
                  title: itemData.title,
                  updatedAt: itemData.updatedAt || new Date().toISOString(),
                  updatedBy: itemData.updatedBy,
                };
              }
            }
          } catch (err) {
            console.warn(`Gagal memuat wallpaper versi ${verKey} dari cloud:`, err);
          }
        })
      );
    }

    await idbSet(getVersionWallpapersIdbKey(tenant), merged);
  } catch (err) {
    console.warn('Gagal menyinkronkan indeks wallpaper versi dari cloud:', err);
  }

  return merged;
}

export async function saveCustomVersionWallpaper(
  versionKey: string,
  imageDataUrl: string,
  npsn?: string,
  title?: string,
  updatedBy?: string
): Promise<VersionWallpaperMap> {
  guardReadOnlyFirestore('Simpan Wallpaper Versi');
  const tenant = getActiveSchoolNpsn(npsn);
  const nowIso = new Date().toISOString();
  const entry: VersionWallpaperEntry = {
    versionKey,
    imageDataUrl,
    title: title || undefined,
    updatedAt: nowIso,
    updatedBy: updatedBy || undefined,
  };

  const currentMap = await loadLocalVersionWallpapers(tenant);
  const nextMap: VersionWallpaperMap = {
    ...currentMap,
    [versionKey]: entry,
  };

  await idbSet(getVersionWallpapersIdbKey(tenant), nextMap);

  if (!isFirestoreQuotaPaused()) {
    try {
      await setDoc(doc(db, 'settings', getVersionWallpaperDocId(tenant, versionKey)), {
        npsn: tenant,
        versionKey,
        imageDataUrl,
        title: title || '',
        updatedAt: nowIso,
        updatedBy: updatedBy || '',
        serverTime: serverTimestamp(),
      });

      await setDoc(
        doc(db, 'settings', getVersionWallpapersIndexDocId(tenant)),
        {
          npsn: tenant,
          updatedAt: nowIso,
          versions: {
            [versionKey]: {
              updatedAt: nowIso,
              title: title || '',
              hasCustom: true,
            },
          },
        },
        { merge: true }
      );
    } catch (err) {
      if (isQuotaExhaustedError(err)) markFirestoreQuotaPaused(err);
      console.warn(`Wallpaper versi ${versionKey} tersimpan lokal (cloud tertunda):`, err);
    }
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent(VERSION_WALLPAPERS_UPDATED_EVENT, {
        detail: { npsn: tenant, versionKey, map: nextMap },
      })
    );
  }

  return nextMap;
}

export async function removeCustomVersionWallpaper(
  versionKey: string,
  npsn?: string
): Promise<VersionWallpaperMap> {
  guardReadOnlyFirestore('Hapus Wallpaper Versi');
  const tenant = getActiveSchoolNpsn(npsn);
  const nowIso = new Date().toISOString();
  const currentMap = await loadLocalVersionWallpapers(tenant);
  const nextMap: VersionWallpaperMap = { ...currentMap };
  delete nextMap[versionKey];

  await idbSet(getVersionWallpapersIdbKey(tenant), nextMap);

  if (!isFirestoreQuotaPaused()) {
    try {
      await deleteDoc(doc(db, 'settings', getVersionWallpaperDocId(tenant, versionKey)));
      await setDoc(
        doc(db, 'settings', getVersionWallpapersIndexDocId(tenant)),
        {
          npsn: tenant,
          updatedAt: nowIso,
          versions: {
            [versionKey]: {
              updatedAt: nowIso,
              title: '',
              hasCustom: false,
            },
          },
        },
        { merge: true }
      );
    } catch (err) {
      if (isQuotaExhaustedError(err)) markFirestoreQuotaPaused(err);
      console.warn(`Gagal menghapus wallpaper kustom ${versionKey} di cloud:`, err);
    }
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent(VERSION_WALLPAPERS_UPDATED_EVENT, {
        detail: { npsn: tenant, versionKey, map: nextMap },
      })
    );
  }

  return nextMap;
}

export function subscribeToVersionWallpapersIndex(
  npsn: string | undefined,
  onChange: (map: VersionWallpaperMap) => void
): () => void {
  const tenant = getActiveSchoolNpsn(npsn);
  const indexRef = doc(db, 'settings', getVersionWallpapersIndexDocId(tenant));

  let cancelled = false;
  const unsubFirestore = () => {
    cancelled = true;
  };
  void getDoc(indexRef)
    .then(() => {
      if (!cancelled) {
        void loadAllVersionWallpapers(tenant).then(onChange).catch(() => {});
      }
    })
    .catch((err) => {
      if (!cancelled) console.warn('Version wallpapers index fetch warning:', err);
    });

  const handleLocalEvent = (e: Event) => {
    const custom = e as CustomEvent<{ npsn?: string; map?: VersionWallpaperMap }>;
    if (!custom.detail || custom.detail.npsn === tenant) {
      if (custom.detail?.map) {
        onChange(custom.detail.map);
      } else {
        void loadAllVersionWallpapers(tenant).then(onChange).catch(() => {});
      }
    }
  };

  if (typeof window !== 'undefined') {
    window.addEventListener(VERSION_WALLPAPERS_UPDATED_EVENT, handleLocalEvent);
  }

  return () => {
    unsubFirestore();
    if (typeof window !== 'undefined') {
      window.removeEventListener(VERSION_WALLPAPERS_UPDATED_EVENT, handleLocalEvent);
    }
  };
}

export async function syncThemeWithAppReleaseVersion(
  npsn: string | undefined,
  currentConfig?: DynamicThemeConfig | null,
  options?: { force?: boolean; allowCloudWrite?: boolean; currentUserName?: string; allowDarkMode?: boolean }
): Promise<DynamicThemeConfig | null> {
  const tenant = getActiveSchoolNpsn(npsn);
  const currentMajor = Math.min(26, Math.max(1, getMajorVersionNumber(APP_VERSION)));
  const targetKey = getActiveAppReleaseVersionKey();
  const preset =
    VERSION_WALLPAPER_PRESETS.find((p) => p.versionKey === targetKey) ||
    VERSION_WALLPAPER_PRESETS[4];

  const existing = currentConfig?.enabled ? currentConfig : getDynamicThemeLocal(tenant);
  const autoFollow = existing?.autoFollowAppVersion !== false;
  if (!options?.force && !autoFollow) {
    return null;
  }

  let lastSyncedMajor = '';
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      lastSyncedMajor = window.localStorage.getItem(getLastSyncedVersionMajorKey(tenant)) || '';
    }
  } catch {
    // ignore storage restriction
  }

  const versionMismatch = !existing || existing.versionKey !== targetKey;
  const majorChanged = lastSyncedMajor !== String(currentMajor);

  if (!options?.force && !versionMismatch && !majorChanged) {
    return null;
  }

  const wallpapers = await loadAllVersionWallpapers(tenant);
  const customEntry = wallpapers[targetKey];
  const targetImage = customEntry?.imageDataUrl || generateVersionWallpaperDataUrl(preset);

  const analysis = await analyzeWallpaperImageColors(targetImage, {
    versionTitle: preset.fullLabel,
    faunaName: preset.faunaName,
    visualElements: preset.visualElements,
    lightingMood: preset.lightingMood,
    baseHueHint: preset.baseHueHint,
    secondaryHueHint: preset.secondaryHueHint,
  });

  const activeMode: DynamicThemeMode = existing?.mode || getStoredThemeMode(tenant) || 'light';
  const activeScheme = activeMode === 'dark' ? analysis.darkScheme : analysis.lightScheme;
  const syncLogin = existing?.syncLoginWallpaper ?? true;

  const nextConfig: DynamicThemeConfig = {
    enabled: true,
    mode: activeMode,
    versionKey: targetKey,
    versionTitle: customEntry?.title ? `${preset.fullLabel} (${customEntry.title})` : preset.fullLabel,
    faunaElement: `${preset.faunaName} — ${preset.visualElements}`,
    lightingMood: analysis.lightingMood,
    wallpaperUrl: targetImage,
    syncLoginWallpaper: syncLogin,
    autoFollowAppVersion: true,
    activeScheme,
    lightScheme: analysis.lightScheme,
    darkScheme: analysis.darkScheme,
    contrastSummary: analysis.contrastSummary,
    updatedAt: new Date().toISOString(),
    updatedBy: options?.currentUserName || existing?.updatedBy || `Auto-Sync ${APP_VERSION}`,
  };

  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(getLastSyncedVersionMajorKey(tenant), String(currentMajor));
    }
  } catch {
    // ignore
  }

  saveDynamicThemeLocal(nextConfig, tenant);
  const canDark = options?.allowDarkMode !== false;
  applyDynamicThemeToDocument(nextConfig, canDark ? activeMode : 'light', { persistMode: canDark });
  if (syncLogin && targetImage) {
    setCachedLoginAppearanceUrl(targetImage);
  }

  if ((options?.allowCloudWrite || options?.force) && !isFirestoreQuotaPaused()) {
    try {
      await saveDynamicThemeToSchoolFirestore(nextConfig, tenant);
    } catch (err) {
      if (isQuotaExhaustedError(err)) {
        markFirestoreQuotaPaused(err);
      } else {
        console.warn('Auto-sync tema versi aktif ke cloud tertunda:', err);
      }
    }
  }

  return nextConfig;
}

