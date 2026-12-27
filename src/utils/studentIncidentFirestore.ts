import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  ActiveUser,
  StudentIncidentCategory,
  StudentIncidentRecord,
  StudentIncidentStatus,
  canAccessStudentIncidents,
  canManageStudentIncidents,
  isBlockedStudentIncidentRole,
} from '../types';
import { getActiveSchoolNpsn } from './examAnswerKeyFirestore';
import {
  OperationType,
  db,
  guardReadOnlyFirestore,
  handleFirestoreError,
  isFirestoreQuotaPaused,
  isQuotaExhaustedError,
  markFirestoreQuotaPaused,
} from './firebase';

export const STUDENT_INCIDENT_CATEGORIES: StudentIncidentCategory[] = [
  'Kedisiplinan & Kehadiran',
  'Keterlibatan & Fokus Belajar',
  'Capaian Akademik & Kompetensi',
  'Interaksi Sosial & Regulasi Emosi',
  '7 Kebiasaan Anak Indonesia Hebat & Kemandirian',
];

export const STUDENT_INCIDENT_STATUSES: StudentIncidentStatus[] = [
  'Dalam Pemantauan',
  'Membaik',
  'Tuntas',
];

export const PARENT_CATEGORY_BADGE_MAP: Record<StudentIncidentCategory, string> = {
  'Kedisiplinan & Kehadiran': 'Kedisiplinan',
  'Keterlibatan & Fokus Belajar': 'Fokus Belajar',
  'Capaian Akademik & Kompetensi': 'Akademik',
  'Interaksi Sosial & Regulasi Emosi': 'Sosial & Emosi',
  '7 Kebiasaan Anak Indonesia Hebat & Kemandirian': '7 Kebiasaan',
};

export interface PositiveIncidentTemplate {
  id: string;
  category: StudentIncidentCategory;
  label: string;
  factDescription: string;
  triggerContext: string;
  followUpPlan: string;
}

export const POSITIVE_INCIDENT_TEMPLATES: PositiveIncidentTemplate[] = [
  // 1. Kedisiplinan & Kehadiran
  {
    id: 'kd_1',
    category: 'Kedisiplinan & Kehadiran',
    label: 'Datang lebih siang dari jadwal bel masuk',
    factDescription:
      'Ananda tiba di kelas melewati pukul 06.45 WIB saat kegiatan pembiasaan pagi sudah berjalan, namun segera mengikuti barisan dengan tertib.',
    triggerContext:
      'Ananda menyampaikan bangun agak terlambat sehingga persiapan berangkat di rumah sedikit terburu-buru.',
    followUpPlan:
      'Guru memberikan penguatan positif tentang pengaturan waktu malam hari serta menjalin komunikasi santun dengan orang tua terkait jadwal tidur cepat.',
  },
  {
    id: 'kd_2',
    category: 'Kedisiplinan & Kehadiran',
    label: 'Perlengkapan belajar belum lengkap',
    factDescription:
      'Ananda belum membawa buku catatan dan alat tulis utama pada jam pelajaran pertama sehingga memerlukan pinjaman sementara.',
    triggerContext:
      'Ananda belum memeriksa isi tas pada malam sebelumnya dan langsung beristirahat.',
    followUpPlan:
      'Membiasakan ananda membuat daftar periksa perlengkapan sekolah sebelum tidur dan mengonfirmasi kesiapan di pagi hari bersama wali kelas.',
  },
  {
    id: 'kd_3',
    category: 'Kedisiplinan & Kehadiran',
    label: 'Kerapian seragam & jadwal piket kelas',
    factDescription:
      'Ananda memerlukan pengingat ringan untuk merapikan atribut seragam dan menuntaskan giliran piket kebersihan meja belajarnya.',
    triggerContext:
      'Ananda terburu-buru mengikuti kegiatan teman setelah bel istirahat berbunyi.',
    followUpPlan:
      'Guru mengajak ananda melakukan refleksi singkat bersama regu piket dan memberi apresiasi ketika kerapian terjaga.',
  },

  // 2. Keterlibatan & Fokus Belajar
  {
    id: 'kf_1',
    category: 'Keterlibatan & Fokus Belajar',
    label: 'Perlu pendampingan menjaga fokus menyimak',
    factDescription:
      'Selama penjelasan materi berlangsung, ananda beberapa kali tampak melamun dan mengalihkan pandangan ke luar kelas sehingga tertinggal langkah tugas.',
    triggerContext:
      'Ananda terlihat kurang bertenaga karena belum sempat sarapan pagi sebelum berangkat ke sekolah.',
    followUpPlan:
      'Guru memberikan posisi duduk yang kondusif, jeda peregangan ringan, serta mengingatkan pentingnya sarapan bergizi sebelum belajar.',
  },
  {
    id: 'kf_2',
    category: 'Keterlibatan & Fokus Belajar',
    label: 'Memerlukan arahan bertahap saat tugas mandiri',
    factDescription:
      'Ananda membutuhkan pengulangan instruksi secara bertahap sebelum memulai pengerjaan lembar aktivitas mandiri di kelas.',
    triggerContext:
      'Langkah instruksi gabungan dirasa cukup panjang oleh ananda sehingga sempat ragu memulai.',
    followUpPlan:
      'Guru memecah instruksi menjadi langkah singkat per bagian dan mendampingi pengecekan awal agar ananda lebih percaya diri.',
  },
  {
    id: 'kf_3',
    category: 'Keterlibatan & Fokus Belajar',
    label: 'Menjaga keterlibatan aktif saat diskusi kelompok',
    factDescription:
      'Ananda cenderung diam dan menunggu teman kelompok menyelesaikan bagian tugas sebelum mencoba berkontribusi.',
    triggerContext:
      'Ananda masih merasa sungkan menyampaikan pendapatnya di hadapan teman sebaya.',
    followUpPlan:
      'Guru memberi peran spesifik yang sesuai minat ananda dalam kelompok kecil dan memberi penguatan positif atas setiap gagasannya.',
  },

  // 3. Capaian Akademik & Kompetensi
  {
    id: 'ak_1',
    category: 'Capaian Akademik & Kompetensi',
    label: 'Pendampingan konsep numerasi / operasi hitung',
    factDescription:
      'Ananda masih memerlukan latihan terbimbing pada langkah penyelesaian soal cerita matematika bertahap dua operasi.',
    triggerContext:
      'Ananda cepat menyelesaikan soal hitungan langsung, namun masih perlu ketelitian dalam memahami kalimat soal cerita.',
    followUpPlan:
      'Menyediakan sesi bimbingan terbimbing 15 menit dengan alat peraga visual serta latihan membaca kata kunci soal secara perlahan.',
  },
  {
    id: 'ak_2',
    category: 'Capaian Akademik & Kompetensi',
    label: 'Penguatan kelancaran membaca & pemahaman teks',
    factDescription:
      'Ananda sudah mampu membaca kata demi kata, namun masih perlu latihan memahami isi paragraf bacaan dan menyimpulkan informasi utama.',
    triggerContext:
      'Teks bacaan yang cukup padat membuat ananda membutuhkan waktu lebih lama untuk menangkap maknanya.',
    followUpPlan:
      'Guru memberikan bacaan bertahap dengan ilustrasi pendukung dan mengajak orang tua menemani kebiasaan membaca 15 menit di rumah.',
  },
  {
    id: 'ak_3',
    category: 'Capaian Akademik & Kompetensi',
    label: 'Ketuntasan tugas proyek & ketelitian menulis',
    factDescription:
      'Ananda mampu memahami materi secara lisan dengan baik, namun hasil tulisan tugas masih belum tuntas hingga akhir waktu belajar.',
    triggerContext:
      'Ananda membutuhkan ritme waktu yang lebih terarah agar mampu membagi waktu antara berpikir dan menulis.',
    followUpPlan:
      'Guru menggunakan penanda waktu visual per bagian dan memberikan umpan balik bertahap pada setiap halaman kerja.',
  },

  // 4. Interaksi Sosial & Regulasi Emosi
  {
    id: 'se_1',
    category: 'Interaksi Sosial & Regulasi Emosi',
    label: 'Menenangkan diri saat terjadi perbedaan pendapat',
    factDescription:
      'Ananda sempat terlihat kesal dan meninggikan suara saat terjadi kesalahpahaman giliran bermain bersama teman saat istirahat.',
    triggerContext:
      'Ananda merasa lelah dan belum terbiasa mengungkapkan rasa kecewa dengan kalimat tenang.',
    followUpPlan:
      'Guru memfasilitasi mediasi sejuk, melatih teknik tarik napas tenang, dan membimbing kedua siswa saling meminta maaf dan bersepakat.',
  },
  {
    id: 'se_2',
    category: 'Interaksi Sosial & Regulasi Emosi',
    label: 'Mengelola kecemasan saat tampil atau evaluasi',
    factDescription:
      'Ananda tampak canggung dan menunduk ketika diminta mempresentasikan hasil karya di depan teman sekelas.',
    triggerContext:
      'Ananda khawatir melakukan kesalahan pengucapan di depan banyak teman.',
    followUpPlan:
      'Guru memberikan kesempatan presentasi berpasangan terlebih dahulu dan memberi apresiasi hangat atas keberanian ananda.',
  },
  {
    id: 'se_3',
    category: 'Interaksi Sosial & Regulasi Emosi',
    label: 'Berbagi peran & bertutur kata santun',
    factDescription:
      'Ananda perlu pendampingan untuk bergantian menggunakan alat praktik kelas dan membiasakan ucapan tolong serta terima kasih.',
    triggerContext:
      'Ananda sangat antusias mencoba alat praktik sehingga kurang memperhatikan giliran teman.',
    followUpPlan:
      'Guru membuat kesepakatan giliran kelompok secara adil dan memuji sikap kooperatif ananda saat berbagi peran.',
  },

  // 5. 7 Kebiasaan Anak Indonesia Hebat & Kemandirian
  {
    id: 'kh_1',
    category: '7 Kebiasaan Anak Indonesia Hebat & Kemandirian',
    label: 'Penguatan kebiasaan Tidur Cepat & Bangun Pagi',
    factDescription:
      'Ananda tampak mengantuk di sesi belajar pagi dan menyampaikan baru beristirahat larut malam setelah menggunakan gawai.',
    triggerContext:
      'Belum terbentuknya kesepakatan batas waktu layar (screen break) menjelang pukul 21.00 WIB di rumah.',
    followUpPlan:
      'Guru dan orang tua bersinergi menerapkan kebiasaan Tidur Cepat maksimal pukul 21.00 WIB serta memantau catatan 7 Kebiasaan harian.',
  },
  {
    id: 'kh_2',
    category: '7 Kebiasaan Anak Indonesia Hebat & Kemandirian',
    label: 'Pembiasaan Makan Sehat & Bergizi (Bekal/Sarapan)',
    factDescription:
      'Ananda belum terbiasa sarapan sebelum berangkat dan lebih memilih jajanan manis saat jam istirahat pertama.',
    triggerContext:
      'Keterbatasan waktu sarapan di pagi hari dan kebiasaan jajan tanpa memilih menu bergizi seimbang.',
    followUpPlan:
      'Mengedukasi ananda tentang Isi Piringku, mendorong membawa bekal sehat serta air putih cukup dari rumah.',
  },
  {
    id: 'kh_3',
    category: '7 Kebiasaan Anak Indonesia Hebat & Kemandirian',
    label: 'Kemandirian merapikan barang & tanggung jawab diri',
    factDescription:
      'Ananda masih perlu diingatkan untuk merapikan perlengkapan pribadi, tempat bekal, dan kursi kelas sebelum pulang sekolah.',
    triggerContext:
      'Ananda langsung bergegas keluar kelas ketika bel pulang berbunyi tanpa memeriksa barang pribadi.',
    followUpPlan:
      'Membiasakan jeda 2 menit periksa meja sebelum doa pulang sebagai bagian dari latihan kemandirian harian.',
  },
];

const LOCAL_STORAGE_KEY_PREFIX = 'serbu21_student_incidents_';

function getLocalCacheKey(npsn?: string): string {
  return `${LOCAL_STORAGE_KEY_PREFIX}${getActiveSchoolNpsn(npsn)}`;
}

function getCurrentSessionUserFromStorage(): ActiveUser | null {
  try {
    const raw = localStorage.getItem('sekolahku_active_user');
    if (raw) {
      return JSON.parse(raw) as ActiveUser;
    }
  } catch {
    // ignore
  }
  return null;
}

function assertStaffWritePermission(actionLabel: string, explicitUser?: ActiveUser | null): void {
  guardReadOnlyFirestore(actionLabel);
  const currentUser = explicitUser || getCurrentSessionUserFromStorage();
  if (!currentUser || !canManageStudentIncidents(currentUser)) {
    const msg = `[Akses Ditolak] ${actionLabel} hanya diizinkan untuk Admin, Kepala Sekolah, dan Guru pembimbing.`;
    console.warn(msg);
    throw new Error(msg);
  }
}

export function cleanIncidentDocId(id: string): string {
  const cleaned = String(id || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 128);
  return cleaned || `inc_${Date.now()}`;
}

function readLocalIncidents(npsn?: string): StudentIncidentRecord[] {
  try {
    const raw = localStorage.getItem(getLocalCacheKey(npsn));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocalIncidents(npsn: string | undefined, items: StudentIncidentRecord[]): void {
  try {
    localStorage.setItem(getLocalCacheKey(npsn), JSON.stringify(items));
  } catch {
    // ignore quota error
  }
}

function sortIncidentsDesc(items: StudentIncidentRecord[]): StudentIncidentRecord[] {
  return [...items].sort((a, b) => {
    const dateCompare = String(b.date || '').localeCompare(String(a.date || ''));
    if (dateCompare !== 0) return dateCompare;
    const timeCompare = String(b.incidentTime || '').localeCompare(String(a.incidentTime || ''));
    if (timeCompare !== 0) return timeCompare;
    return String(b.updatedAt || b.createdAt || '').localeCompare(
      String(a.updatedAt || a.createdAt || '')
    );
  });
}

function filterParentVisibleRecords(
  items: StudentIncidentRecord[],
  studentId?: string,
  nisn?: string
): StudentIncidentRecord[] {
  const cleanNisn = String(nisn || '').trim();
  const cleanId = String(studentId || '').trim();
  return items.filter((item) => {
    if (item.visibleToParent !== true) return false;
    if (cleanId && item.studentId === cleanId) return true;
    if (cleanNisn && item.nisn && String(item.nisn).trim() === cleanNisn) return true;
    return false;
  });
}

export function subscribeStudentIncidents(
  npsn: string | undefined,
  onChange: (records: StudentIncidentRecord[]) => void,
  options?: {
    activeUser?: ActiveUser | null;
    onError?: (err: unknown) => void;
  }
): () => void {
  const currentUser = options?.activeUser || getCurrentSessionUserFromStorage();
  if (!currentUser || isBlockedStudentIncidentRole(currentUser) || !canAccessStudentIncidents(currentUser)) {
    onChange([]);
    return () => {};
  }

  const tenant = getActiveSchoolNpsn(npsn);
  const isParent = currentUser.role === 'wali_murid';
  const childId = currentUser.studentData?.id;
  const childNisn = currentUser.studentData?.nisn;

  // Immediate local cache hydration (strictly scoped for wali_murid)
  const localInitial = readLocalIncidents(tenant);
  const initialScoped = isParent
    ? filterParentVisibleRecords(localInitial, childId, childNisn)
    : localInitial;
  onChange(sortIncidentsDesc(initialScoped));

  const path = `schools/${tenant}/student_incidents`;
  const colRef = collection(db, 'schools', tenant, 'student_incidents');
  const targetQuery = isParent ? query(colRef, where('visibleToParent', '==', true)) : colRef;

  let cancelled = false;
  if (!isFirestoreQuotaPaused()) {
    void getDocs(targetQuery)
      .then((snapshot) => {
        if (cancelled) return;
        const cloudItems: StudentIncidentRecord[] = [];
        snapshot.forEach((docSnap) => {
          const data = docSnap.data() as StudentIncidentRecord;
          if (data && data.id) {
            cloudItems.push({
              ...data,
              id: docSnap.id,
              npsn: data.npsn || tenant,
              visibleToParent: Boolean(data.visibleToParent),
            });
          }
        });

        if (!isParent) {
          writeLocalIncidents(tenant, cloudItems);
          onChange(sortIncidentsDesc(cloudItems));
        } else {
          const scoped = filterParentVisibleRecords(cloudItems, childId, childNisn);
          onChange(sortIncidentsDesc(scoped));
        }
      })
      .catch((error) => {
        if (isQuotaExhaustedError(error)) markFirestoreQuotaPaused(error);
        if (cancelled) return;
        console.error(
          'Firestore Fetch Error (student_incidents):',
          JSON.stringify({
            path,
            operationType: OperationType.LIST,
            error: error instanceof Error ? error.message : String(error),
          })
        );
        if (options?.onError) {
          options.onError(error);
        }
      });
  }

  return () => {
    cancelled = true;
  };
}

export async function saveStudentIncident(
  npsn: string | undefined,
  record: StudentIncidentRecord,
  activeUser?: ActiveUser | null
): Promise<StudentIncidentRecord> {
  assertStaffWritePermission('Menyimpan catatan bimbingan siswa', activeUser);

  const tenant = getActiveSchoolNpsn(npsn);
  const id = cleanIncidentDocId(record.id);
  const nowIso = new Date().toISOString();

  const normalized: StudentIncidentRecord = {
    id,
    npsn: tenant,
    studentId: String(record.studentId || '').slice(0, 160),
    nisn: String(record.nisn || '').slice(0, 40),
    studentName: String(record.studentName || '').trim().slice(0, 200),
    className: String(record.className || '').trim().slice(0, 60),
    academicYear: String(record.academicYear || '').trim().slice(0, 40),
    semester: String(record.semester || '').trim().slice(0, 40),
    date: String(record.date || '').trim().slice(0, 30),
    incidentTime: String(record.incidentTime || '').trim().slice(0, 20),
    category: record.category,
    factDescription: String(record.factDescription || '').trim().slice(0, 3000),
    triggerContext: String(record.triggerContext || '').trim().slice(0, 2000),
    followUpPlan: String(record.followUpPlan || '').trim().slice(0, 3000),
    status: record.status,
    visibleToParent: Boolean(record.visibleToParent),
    recordedBy: String(record.recordedBy || activeUser?.name || 'Guru').trim().slice(0, 200),
    recordedByUsername: String(
      record.recordedByUsername || activeUser?.username || ''
    ).trim().slice(0, 160),
    recordedByRole: String(record.recordedByRole || activeUser?.detail || activeUser?.role || '')
      .trim()
      .slice(0, 120),
    createdAt: record.createdAt || nowIso,
    updatedAt: nowIso,
  };

  // Update local cache optimistically
  const currentLocal = readLocalIncidents(tenant);
  const idx = currentLocal.findIndex((item) => item.id === id);
  const nextLocal =
    idx >= 0
      ? currentLocal.map((item) => (item.id === id ? normalized : item))
      : [normalized, ...currentLocal];
  writeLocalIncidents(tenant, nextLocal);

  const path = `schools/${tenant}/student_incidents/${id}`;
  if (isFirestoreQuotaPaused()) {
    return normalized;
  }
  try {
    await setDoc(
      doc(db, 'schools', tenant, 'student_incidents', id),
      {
        ...normalized,
        serverUpdatedAt: serverTimestamp(),
      },
      { merge: true }
    );
    return normalized;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateStudentIncidentStatus(
  npsn: string | undefined,
  id: string,
  status: StudentIncidentStatus,
  activeUser?: ActiveUser | null
): Promise<void> {
  assertStaffWritePermission('Memperbarui status tindak lanjut bimbingan', activeUser);

  const tenant = getActiveSchoolNpsn(npsn);
  const cleanId = cleanIncidentDocId(id);
  const updatedAt = new Date().toISOString();

  const currentLocal = readLocalIncidents(tenant);
  writeLocalIncidents(
    tenant,
    currentLocal.map((item) => (item.id === cleanId ? { ...item, status, updatedAt } : item))
  );

  const path = `schools/${tenant}/student_incidents/${cleanId}`;
  if (isFirestoreQuotaPaused()) return;
  try {
    await updateDoc(doc(db, 'schools', tenant, 'student_incidents', cleanId), {
      status,
      updatedAt,
      serverUpdatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function toggleStudentIncidentVisibility(
  npsn: string | undefined,
  id: string,
  visibleToParent: boolean,
  activeUser?: ActiveUser | null
): Promise<void> {
  assertStaffWritePermission('Mengubah visibilitas catatan untuk orang tua', activeUser);

  const tenant = getActiveSchoolNpsn(npsn);
  const cleanId = cleanIncidentDocId(id);
  const updatedAt = new Date().toISOString();

  const currentLocal = readLocalIncidents(tenant);
  writeLocalIncidents(
    tenant,
    currentLocal.map((item) =>
      item.id === cleanId ? { ...item, visibleToParent, updatedAt } : item
    )
  );

  const path = `schools/${tenant}/student_incidents/${cleanId}`;
  if (isFirestoreQuotaPaused()) return;
  try {
    await updateDoc(doc(db, 'schools', tenant, 'student_incidents', cleanId), {
      visibleToParent,
      updatedAt,
      serverUpdatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteStudentIncident(
  npsn: string | undefined,
  id: string,
  activeUser?: ActiveUser | null
): Promise<void> {
  assertStaffWritePermission('Menghapus catatan bimbingan siswa', activeUser);

  const tenant = getActiveSchoolNpsn(npsn);
  const cleanId = cleanIncidentDocId(id);

  const currentLocal = readLocalIncidents(tenant);
  writeLocalIncidents(
    tenant,
    currentLocal.filter((item) => item.id !== cleanId)
  );

  const path = `schools/${tenant}/student_incidents/${cleanId}`;
  if (isFirestoreQuotaPaused()) return;
  try {
    await deleteDoc(doc(db, 'schools', tenant, 'student_incidents', cleanId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
