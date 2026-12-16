import { doc, setDoc, serverTimestamp } from 'firebase/firestore';
import {
  db,
  enqueueOutboxWrite,
  formatFirebaseTechnicalError,
  guardReadOnlyFirestore,
  isCurrentSessionReadOnly,
  isFirestoreQuotaPaused,
  isPermissionDeniedError,
  isQuotaExhaustedError,
  markFirestoreQuotaPaused,
  notifyCloudSyncState,
  resolveTenantNpsn,
  sanitizeForFirestore,
} from './firebase';
import {
  IMMUTABLE_BUNDLE_IDS,
  sanitizeBundleSegment,
  stripUndefinedDeep,
  subscribeToBundledDoc,
} from './immutableStorage';
import {
  STORAGE_KEYS,
  getStoredReportNotesForTerm,
  saveStoredReportNotesForTerm,
  runWithoutStorageSync,
  safeSetLocalStorage,
  saveStoredTKACpTp,
} from './storage';
import { isSemesterOneLabel } from './semesterUtils';
import { StudentReportNotes, TKACpTp } from '../types';

export interface EkskulItem {
  id?: string;
  nama: string;
  pembina: string;
  hari: string;
  waktu: string;
  anggotaIds?: string[];
}

export interface AkademikMetaBundlePayload {
  bundleId?: string;
  npsn?: string;
  reportNotesByTerm?: Record<
    string,
    {
      year: string;
      semester: string;
      notes: Record<string, StudentReportNotes>;
      updatedAt: number;
    }
  >;
  penilaianEkskulByTerm?: Record<
    string,
    {
      year: string;
      semester: string;
      data: Record<string, any[]>;
      updatedAt: number;
    }
  >;
  ekskulList?: EkskulItem[];
  ekskulListUpdatedAt?: number;
  assessmentCounts?: Record<string, number>;
  tkaCpTp?: TKACpTp[];
  tkaCpTpUpdatedAt?: number;
  updatedAt?: number;
}

const makeTermSegment = (year: string, semester: string): string =>
  `${sanitizeBundleSegment(year)}__${sanitizeBundleSegment(semester)}`;

function emitAkademikMetaUpdated(detail?: Record<string, any>): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('sekolahku-akademik-meta-updated', { detail }));
  window.dispatchEvent(new Event('sekolahku-cloud-sync-updated'));
}

export async function saveReportNotesForTermToCloud(
  year: string,
  semester: string,
  notes: Record<string, StudentReportNotes>,
  npsnInput?: string
): Promise<boolean> {
  if (isCurrentSessionReadOnly()) return false;
  guardReadOnlyFirestore('Simpan Catatan Wali Kelas');
  const npsn = resolveTenantNpsn(npsnInput);
  const termSeg = makeTermSegment(year, semester);
  const nowTs = Date.now();
  const cleanNotes = stripUndefinedDeep(notes || {});

  const payload = {
    bundleId: IMMUTABLE_BUNDLE_IDS.AKADEMIK_META,
    npsn,
    reportNotesByTerm: {
      [termSeg]: {
        year,
        semester,
        notes: cleanNotes,
        updatedAt: nowTs,
      },
    },
    updatedAt: nowTs,
  };

  if (isFirestoreQuotaPaused()) {
    enqueueOutboxWrite(
      ['schools', npsn, 'bundled', IMMUTABLE_BUNDLE_IDS.AKADEMIK_META],
      'set',
      payload,
      true
    );
    notifyCloudSyncState('offline');
    return false;
  }

  try {
    await setDoc(
      doc(db, 'schools', npsn, 'bundled', IMMUTABLE_BUNDLE_IDS.AKADEMIK_META),
      sanitizeForFirestore({ ...payload, serverTime: serverTimestamp() }),
      { merge: true }
    );
    notifyCloudSyncState('connected');
    return true;
  } catch (err) {
    if (isQuotaExhaustedError(err)) markFirestoreQuotaPaused(err);
    if (!isPermissionDeniedError(err)) {
      enqueueOutboxWrite(
        ['schools', npsn, 'bundled', IMMUTABLE_BUNDLE_IDS.AKADEMIK_META],
        'set',
        payload,
        true
      );
    }
    console.warn('Simpan report notes cloud error:', formatFirebaseTechnicalError(err).display);
    return false;
  }
}

export async function savePenilaianEkskulForTermToCloud(
  year: string,
  semester: string,
  data: Record<string, any[]>,
  npsnInput?: string
): Promise<boolean> {
  if (isCurrentSessionReadOnly()) return false;
  guardReadOnlyFirestore('Simpan Penilaian Ekskul');
  const npsn = resolveTenantNpsn(npsnInput);
  const termSeg = makeTermSegment(year, semester);
  const nowTs = Date.now();
  const cleanData = sanitizeForFirestore(data || {});

  const payload = sanitizeForFirestore({
    bundleId: IMMUTABLE_BUNDLE_IDS.AKADEMIK_META,
    npsn,
    penilaianEkskulByTerm: {
      [termSeg]: {
        year,
        semester,
        data: cleanData,
        updatedAt: nowTs,
      },
    },
    updatedAt: nowTs,
  });

  if (isFirestoreQuotaPaused()) {
    enqueueOutboxWrite(
      ['schools', npsn, 'bundled', IMMUTABLE_BUNDLE_IDS.AKADEMIK_META],
      'set',
      payload,
      true
    );
    notifyCloudSyncState('offline');
    return false;
  }

  try {
    await setDoc(
      doc(db, 'schools', npsn, 'bundled', IMMUTABLE_BUNDLE_IDS.AKADEMIK_META),
      sanitizeForFirestore({ ...payload, serverTime: serverTimestamp() }),
      { merge: true }
    );
    notifyCloudSyncState('connected');
    return true;
  } catch (err) {
    if (isQuotaExhaustedError(err)) markFirestoreQuotaPaused(err);
    if (!isPermissionDeniedError(err)) {
      enqueueOutboxWrite(
        ['schools', npsn, 'bundled', IMMUTABLE_BUNDLE_IDS.AKADEMIK_META],
        'set',
        payload,
        true
      );
    }
    console.warn('Simpan penilaian ekskul cloud error:', formatFirebaseTechnicalError(err).display);
    return false;
  }
}

export async function saveEkskulListToCloud(
  ekskulList: EkskulItem[],
  npsnInput?: string
): Promise<boolean> {
  if (isCurrentSessionReadOnly()) return false;
  guardReadOnlyFirestore('Simpan Daftar Ekstrakurikuler');
  const npsn = resolveTenantNpsn(npsnInput);
  const nowTs = Date.now();
  const cleanList = sanitizeForFirestore(ekskulList || []);

  const payload = sanitizeForFirestore({
    bundleId: IMMUTABLE_BUNDLE_IDS.AKADEMIK_META,
    npsn,
    ekskulList: cleanList,
    ekskulListUpdatedAt: nowTs,
    updatedAt: nowTs,
  });

  if (isFirestoreQuotaPaused()) {
    enqueueOutboxWrite(
      ['schools', npsn, 'bundled', IMMUTABLE_BUNDLE_IDS.AKADEMIK_META],
      'set',
      payload,
      true
    );
    notifyCloudSyncState('offline');
    throw new Error('[resource-exhausted] Kuota tulis harian Firestore sedang terjeda sementara.');
  }

  try {
    await setDoc(
      doc(db, 'schools', npsn, 'bundled', IMMUTABLE_BUNDLE_IDS.AKADEMIK_META),
      sanitizeForFirestore({ ...payload, serverTime: serverTimestamp() }),
      { merge: true }
    );
    notifyCloudSyncState('connected');
    return true;
  } catch (err) {
    if (isQuotaExhaustedError(err)) markFirestoreQuotaPaused(err);
    if (!isPermissionDeniedError(err)) {
      enqueueOutboxWrite(
        ['schools', npsn, 'bundled', IMMUTABLE_BUNDLE_IDS.AKADEMIK_META],
        'set',
        payload,
        true
      );
    }
    const tech = formatFirebaseTechnicalError(err);
    const e = new Error(tech.display) as Error & { code?: string };
    e.code = tech.code;
    throw e;
  }
}

export async function saveAssessmentCountsMapToCloud(
  assessKey: string,
  count: number,
  npsnInput?: string
): Promise<boolean> {
  if (isCurrentSessionReadOnly() || !assessKey) return false;
  const npsn = resolveTenantNpsn(npsnInput);
  const nowTs = Date.now();
  const payload = sanitizeForFirestore({
    bundleId: IMMUTABLE_BUNDLE_IDS.AKADEMIK_META,
    npsn,
    assessmentCounts: {
      [assessKey]: Math.max(1, Number(count) || 4),
    },
    updatedAt: nowTs,
  });

  if (isFirestoreQuotaPaused()) {
    enqueueOutboxWrite(
      ['schools', npsn, 'bundled', IMMUTABLE_BUNDLE_IDS.AKADEMIK_META],
      'set',
      payload,
      true
    );
    return false;
  }

  try {
    await setDoc(
      doc(db, 'schools', npsn, 'bundled', IMMUTABLE_BUNDLE_IDS.AKADEMIK_META),
      sanitizeForFirestore({ ...payload, serverTime: serverTimestamp() }),
      { merge: true }
    );
    return true;
  } catch (err) {
    if (isQuotaExhaustedError(err)) markFirestoreQuotaPaused(err);
    return false;
  }
}

export async function saveTkaCpTpToCloud(
  cpList: any[],
  npsnInput?: string
): Promise<boolean> {
  if (isCurrentSessionReadOnly()) return false;
  guardReadOnlyFirestore('Simpan CP & TP TKA');
  const npsn = resolveTenantNpsn(npsnInput);
  const nowTs = Date.now();
  const payload = sanitizeForFirestore({
    bundleId: IMMUTABLE_BUNDLE_IDS.AKADEMIK_META,
    npsn,
    tkaCpTp: sanitizeForFirestore(cpList || []),
    tkaCpTpUpdatedAt: nowTs,
    updatedAt: nowTs,
  });

  if (isFirestoreQuotaPaused()) {
    enqueueOutboxWrite(
      ['schools', npsn, 'bundled', IMMUTABLE_BUNDLE_IDS.AKADEMIK_META],
      'set',
      payload,
      true
    );
    return false;
  }

  try {
    await setDoc(
      doc(db, 'schools', npsn, 'bundled', IMMUTABLE_BUNDLE_IDS.AKADEMIK_META),
      sanitizeForFirestore({ ...payload, serverTime: serverTimestamp() }),
      { merge: true }
    );
    return true;
  } catch (err) {
    if (isQuotaExhaustedError(err)) markFirestoreQuotaPaused(err);
    return false;
  }
}

export function subscribeToAkademikMetaBundle(
  npsnInput?: string,
  onUpdate?: (data: AkademikMetaBundlePayload) => void
): () => void {
  const npsn = resolveTenantNpsn(npsnInput);
  return subscribeToBundledDoc<AkademikMetaBundlePayload>({
    bundleId: IMMUTABLE_BUNDLE_IDS.AKADEMIK_META,
    npsn,
    onData: (bundleData) => {
      if (!bundleData || typeof bundleData !== 'object') return;
      let changed = false;

      if (bundleData.reportNotesByTerm && typeof bundleData.reportNotesByTerm === 'object') {
        Object.values(bundleData.reportNotesByTerm).forEach((entry) => {
          if (!entry || !entry.year || !entry.semester || !entry.notes) return;
          const currentLocal = getStoredReportNotesForTerm(entry.year, entry.semester);
          const mergedNotes = { ...currentLocal, ...entry.notes };
          runWithoutStorageSync(() => {
            saveStoredReportNotesForTerm(entry.year, entry.semester, mergedNotes);
          });
          changed = true;
        });
      }

      if (bundleData.penilaianEkskulByTerm && typeof bundleData.penilaianEkskulByTerm === 'object') {
        Object.values(bundleData.penilaianEkskulByTerm).forEach((entry) => {
          if (!entry || !entry.year || !entry.semester || !entry.data) return;
          const termKey = `sekolahku_penilaian_ekskul_${entry.year}_${entry.semester}`;
          runWithoutStorageSync(() => {
            safeSetLocalStorage(termKey, JSON.stringify(entry.data));
            if (entry.year === '2026/2027' && isSemesterOneLabel(entry.semester)) {
              safeSetLocalStorage('sekolahku_penilaian_ekskul', JSON.stringify(entry.data));
            }
          });
          changed = true;
        });
      }

      if (Array.isArray(bundleData.ekskulList)) {
        runWithoutStorageSync(() => {
          safeSetLocalStorage('sekolahku_ekskul_list', JSON.stringify(bundleData.ekskulList));
        });
        changed = true;
      }

      if (bundleData.assessmentCounts && typeof bundleData.assessmentCounts === 'object') {
        try {
          const raw = localStorage.getItem(STORAGE_KEYS.AS_COUNT);
          const parsed = raw ? JSON.parse(raw) : {};
          const mergedCounts = { ...parsed, ...bundleData.assessmentCounts };
          runWithoutStorageSync(() => {
            safeSetLocalStorage(STORAGE_KEYS.AS_COUNT, JSON.stringify(mergedCounts));
          });
          changed = true;
        } catch {}
      }

      if (Array.isArray(bundleData.tkaCpTp)) {
        const nextTkaCpTp = bundleData.tkaCpTp;
        runWithoutStorageSync(() => {
          saveStoredTKACpTp(nextTkaCpTp);
        });
        changed = true;
      }

      if (changed) {
        onUpdate?.(bundleData);
        emitAkademikMetaUpdated(bundleData);
      }
    },
  });
}
