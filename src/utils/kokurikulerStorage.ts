import { doc, getDoc, setDoc } from 'firebase/firestore';
import {
  db,
  guardReadOnlyFirestore,
  isFirestoreQuotaPaused,
  isQuotaExhaustedError,
  markFirestoreQuotaPaused,
  notifyCloudSyncState,
  safeFirestoreWrite,
} from './firebase';
import { getActiveSchoolNpsn } from './examAnswerKeyFirestore';
import {
  IMMUTABLE_LOCAL_KEYS,
  getImmutableKokurikulerBundleId,
  readLocalRawWithMigration,
  safeMergeBundledField,
  sanitizeBundleSegment,
  stripUndefinedDeep,
  subscribeToBundledDoc,
} from './immutableStorage';

export interface KokurikulerDimensionDef {
  id: string;
  no: number;
  judul: string;
  shortName: string;
  tag: string;
  elemen: string;
}

export const MAX_KOKURIKULER_DIMENSIONS = 3;

export const KOKURIKULER_EIGHT_DIMENSIONS: KokurikulerDimensionDef[] = [
  {
    id: 'dim_1',
    no: 1,
    judul: '1. Keimanan dan Ketakwaan terhadap Tuhan YME',
    shortName: 'Keimanan & Ketakwaan terhadap Tuhan YME',
    tag: 'Keimanan & Ketakwaan',
    elemen: 'Mengamalkan nilai-nilai ajaran agama, akhlak beragama, dan kepedulian spiritual dalam kehidupan sehari-hari.',
  },
  {
    id: 'dim_2',
    no: 2,
    judul: '2. Kewargaan',
    shortName: 'Kewargaan',
    tag: 'Kewargaan',
    elemen: 'Menunjukkan sikap cinta tanah air, toleransi keberagaman budaya, dan partisipasi positif sebagai warga sekolah.',
  },
  {
    id: 'dim_5',
    no: 3,
    judul: '3. Penalaran Kritis',
    shortName: 'Penalaran Kritis',
    tag: 'Penalaran Kritis',
    elemen: 'Mampu memperoleh, memproses, menganalisis informasi/gagasan secara logis, serta mengambil keputusan secara objektif.',
  },
  {
    id: 'dim_6',
    no: 4,
    judul: '4. Kreativitas',
    shortName: 'Kreativitas',
    tag: 'Kreativitas',
    elemen: 'Menghasilkan gagasan dan karya yang orisinal, luwes dalam memecahkan masalah, dan berinovasi dalam proyek.',
  },
  {
    id: 'dim_3',
    no: 5,
    judul: '5. Kolaborasi',
    shortName: 'Kolaborasi',
    tag: 'Kolaborasi',
    elemen: 'Bekerja sama secara aktif, saling menghargai peran, dan berbagi tanggung jawab dalam tim untuk mencapai tujuan bersama.',
  },
  {
    id: 'dim_4',
    no: 6,
    judul: '6. Kemandirian',
    shortName: 'Kemandirian',
    tag: 'Kemandirian',
    elemen: 'Memiliki inisiatif, regulasi diri, kesadaran tanggung jawab atas proses belajar, dan ketekunan menyelesaikan tugas.',
  },
  {
    id: 'dim_7',
    no: 7,
    judul: '7. Kesehatan',
    shortName: 'Kesehatan',
    tag: 'Kesehatan',
    elemen: 'Menjaga kebugaran jasmani, kesehatan mental, pola makan bergizi, kebersihan diri/lingkungan, dan 7 Kebiasaan Hebat.',
  },
  {
    id: 'dim_8',
    no: 8,
    judul: '8. Komunikasi',
    shortName: 'Komunikasi',
    tag: 'Komunikasi',
    elemen: 'Menyampaikan gagasan secara lisan maupun tulisan dengan bahasa yang santun, runtut, jelas, dan menyimak aktif.',
  },
];

export const DEFAULT_THREE_DIMENSION_IDS = ['dim_1', 'dim_5', 'dim_3'];

export type KokurikulerPredikatCode = 'MB' | 'SB' | 'BSH' | 'SAB';

export interface KokurikulerTermConfig {
  id: string;
  academicYear: string;
  semester: string;
  className: string;
  temaProyek: string;
  namaProyek: string;
  deskripsiProyek: string;
  selectedDimensionIds: string[]; // Maksimal 3 dimensi
  ratings: Record<string, KokurikulerPredikatCode>; // key: `${studentId}_${dimId}`
  studentNotes: Record<string, string>;
  updatedAt: string;
  updatedBy?: string;
}

const LOCAL_PREFIX = IMMUTABLE_LOCAL_KEYS.KOKURIKULER_PREFIX;
const LEGACY_LOCAL_PREFIX = 'sekolahku_kokurikuler_v7_';

export const buildKokurikulerDocId = (
  academicYear: string,
  semester: string,
  className: string
): string => {
  const cleanYear = academicYear.replace(/[^a-zA-Z0-9_-]/g, '_');
  const cleanSem = semester.replace(/[^a-zA-Z0-9_-]/g, '_');
  const cleanCls = className.replace(/[^a-zA-Z0-9_-]/g, '_');
  return `kokurikuler_v7_${cleanYear}_${cleanSem}_${cleanCls}`;
};

export function clampSelectedDimensions(ids: string[]): string[] {
  const validSet = new Set(KOKURIKULER_EIGHT_DIMENSIONS.map((d) => d.id));
  const uniqueValid: string[] = [];
  ids.forEach((id) => {
    if (validSet.has(id) && !uniqueValid.includes(id)) {
      uniqueValid.push(id);
    }
  });
  return uniqueValid.slice(0, MAX_KOKURIKULER_DIMENSIONS);
}

export function createDefaultKokurikulerConfig(
  academicYear: string,
  semester: string,
  className: string
): KokurikulerTermConfig {
  return {
    id: buildKokurikulerDocId(academicYear, semester, className),
    academicYear,
    semester,
    className,
    temaProyek: 'Gerakan 7 Kebiasaan Anak Indonesia Hebat & Gaya Hidup Berkelanjutan',
    namaProyek: 'Napas Hijau: Tanam, Kompos, Lestari!',
    deskripsiProyek:
      'Peserta didik melaksanakan kegiatan penghijauan lingkungan sekolah, pengelolaan sampah organik menjadi kompos, serta pembiasaan karakter 7 Kebiasaan Anak Indonesia Hebat secara kolaboratif.',
    selectedDimensionIds: [...DEFAULT_THREE_DIMENSION_IDS],
    ratings: {},
    studentNotes: {},
    updatedAt: new Date().toISOString(),
  };
}

export function getStoredKokurikulerConfig(
  academicYear: string,
  semester: string,
  className: string
): KokurikulerTermConfig {
  const docId = buildKokurikulerDocId(academicYear, semester, className);
  const stableSuffix = `${sanitizeBundleSegment(academicYear)}_${sanitizeBundleSegment(semester)}_${sanitizeBundleSegment(className)}`;
  try {
    const raw = readLocalRawWithMigration(`${LOCAL_PREFIX}${stableSuffix}`, [
      `${LOCAL_PREFIX}${docId}`,
      `${LEGACY_LOCAL_PREFIX}${docId}`,
    ]);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<KokurikulerTermConfig>;
      const clampedIds = clampSelectedDimensions(
        Array.isArray(parsed.selectedDimensionIds)
          ? parsed.selectedDimensionIds
          : DEFAULT_THREE_DIMENSION_IDS
      );
      return {
        ...createDefaultKokurikulerConfig(academicYear, semester, className),
        ...parsed,
        selectedDimensionIds: clampedIds.length > 0 ? clampedIds : [...DEFAULT_THREE_DIMENSION_IDS],
        ratings: parsed.ratings || {},
        studentNotes: parsed.studentNotes || {},
      };
    }
  } catch {
    // ignore parse errors
  }
  return createDefaultKokurikulerConfig(academicYear, semester, className);
}

export async function loadKokurikulerConfigFromCloud(
  academicYear: string,
  semester: string,
  className: string,
  npsn?: string
): Promise<KokurikulerTermConfig> {
  const localConfig = getStoredKokurikulerConfig(academicYear, semester, className);
  const tenant = getActiveSchoolNpsn(npsn);
  const docId = buildKokurikulerDocId(academicYear, semester, className);
  const stableSuffix = `${sanitizeBundleSegment(academicYear)}_${sanitizeBundleSegment(semester)}_${sanitizeBundleSegment(className)}`;
  const bundleId = getImmutableKokurikulerBundleId(className, semester);
  const yearKey = sanitizeBundleSegment(academicYear);

  try {
    const bundleSnap = await getDoc(doc(db, 'schools', tenant, 'bundled', bundleId)).catch(() => null);
    let remote: Partial<KokurikulerTermConfig> | null = null;
    if (bundleSnap && bundleSnap.exists()) {
      const entry = bundleSnap.data()?.byAcademicYear?.[yearKey];
      if (entry && typeof entry === 'object') {
        remote = entry as Partial<KokurikulerTermConfig>;
      }
    }
    if (!remote) {
      let snap = await getDoc(doc(db, 'schools', tenant, 'kokurikuler', docId));
      if (!snap.exists()) {
        snap = await getDoc(doc(db, 'schools', tenant, 'settings', docId));
      }
      if (snap.exists()) {
        remote = snap.data() as Partial<KokurikulerTermConfig>;
      }
    }

    if (remote) {
      const clampedIds = clampSelectedDimensions(
        Array.isArray(remote.selectedDimensionIds)
          ? remote.selectedDimensionIds
          : localConfig.selectedDimensionIds
      );
      const merged: KokurikulerTermConfig = {
        ...localConfig,
        ...remote,
        selectedDimensionIds: clampedIds.length > 0 ? clampedIds : [...DEFAULT_THREE_DIMENSION_IDS],
        ratings: { ...(localConfig.ratings || {}), ...(remote.ratings || {}) },
        studentNotes: { ...(localConfig.studentNotes || {}), ...(remote.studentNotes || {}) },
      };
      try {
        localStorage.setItem(`${LOCAL_PREFIX}${stableSuffix}`, JSON.stringify(merged));
      } catch {
        // ignore quota
      }
      return merged;
    }
  } catch (err) {
    console.warn('Gagal memuat pengaturan Kokurikuler dari Firestore:', err);
  }
  return localConfig;
}

export async function saveKokurikulerConfig(
  config: KokurikulerTermConfig,
  npsn?: string
): Promise<KokurikulerTermConfig> {
  const docId = buildKokurikulerDocId(config.academicYear, config.semester, config.className);
  const stableSuffix = `${sanitizeBundleSegment(config.academicYear)}_${sanitizeBundleSegment(config.semester)}_${sanitizeBundleSegment(config.className)}`;
  const normalized: KokurikulerTermConfig = stripUndefinedDeep({
    ...config,
    id: docId,
    selectedDimensionIds: clampSelectedDimensions(config.selectedDimensionIds),
    updatedAt: new Date().toISOString(),
  });

  try {
    localStorage.setItem(`${LOCAL_PREFIX}${stableSuffix}`, JSON.stringify(normalized));
  } catch {
    // ignore localStorage quota
  }

  try {
    guardReadOnlyFirestore('Simpan Pengaturan Kokurikuler');
    notifyCloudSyncState('syncing');
    const tenant = getActiveSchoolNpsn(npsn);
    const bundleId = getImmutableKokurikulerBundleId(config.className, config.semester);
    const [res] = await Promise.all([
      safeFirestoreWrite(['schools', tenant, 'kokurikuler', docId], normalized, true),
      safeMergeBundledField({
        bundleId,
        npsn: tenant,
        rootField: 'byAcademicYear',
        entryKey: config.academicYear,
        entryValue: normalized,
        extraFields: {
          className: config.className,
          semester: config.semester,
        },
      }),
    ]);
    if (res.ok) {
      if (!isFirestoreQuotaPaused()) {
        void setDoc(doc(db, 'schools', tenant, 'settings', docId), normalized, { merge: true }).catch(
          (err) => {
            if (isQuotaExhaustedError(err)) markFirestoreQuotaPaused(err);
          }
        );
      }
      notifyCloudSyncState('connected');
    } else {
      notifyCloudSyncState('offline');
      throw new Error(res.error || '[firestore-error] Gagal menyimpan pengaturan Kokurikuler ke Firestore.');
    }
  } catch (err) {
    notifyCloudSyncState('offline');
    throw err;
  }

  return normalized;
}

export function subscribeToKokurikulerBundle(params: {
  academicYear: string;
  semester: string;
  className: string;
  npsn?: string;
  onUpdate: (config: KokurikulerTermConfig) => void;
}): () => void {
  const tenant = getActiveSchoolNpsn(params.npsn);
  const bundleId = getImmutableKokurikulerBundleId(params.className, params.semester);
  const yearKey = sanitizeBundleSegment(params.academicYear);
  const stableSuffix = `${sanitizeBundleSegment(params.academicYear)}_${sanitizeBundleSegment(params.semester)}_${sanitizeBundleSegment(params.className)}`;

  return subscribeToBundledDoc<Record<string, any>>({
    bundleId,
    npsn: tenant,
    onData: (bundleData) => {
      const entry = bundleData?.byAcademicYear?.[yearKey] as Partial<KokurikulerTermConfig> | undefined;
      if (!entry || typeof entry !== 'object') return;
      const base = createDefaultKokurikulerConfig(
        params.academicYear,
        params.semester,
        params.className
      );
      const clampedIds = clampSelectedDimensions(
        Array.isArray(entry.selectedDimensionIds)
          ? entry.selectedDimensionIds
          : base.selectedDimensionIds
      );
      const merged: KokurikulerTermConfig = {
        ...base,
        ...entry,
        selectedDimensionIds: clampedIds.length > 0 ? clampedIds : [...DEFAULT_THREE_DIMENSION_IDS],
        ratings: entry.ratings || {},
        studentNotes: entry.studentNotes || {},
      };
      try {
        localStorage.setItem(`${LOCAL_PREFIX}${stableSuffix}`, JSON.stringify(merged));
      } catch {}
      params.onUpdate(merged);
    },
  });
}

export function getPredikatLabel(code?: string): string {
  switch (code) {
    case 'SAB':
      return 'Sangat Berkembang';
    case 'BSH':
      return 'Berkembang Sesuai Harapan';
    case 'SB':
      return 'Sedang Berkembang';
    case 'MB':
      return 'Mulai Berkembang';
    default:
      return 'Berkembang Sesuai Harapan';
  }
}
