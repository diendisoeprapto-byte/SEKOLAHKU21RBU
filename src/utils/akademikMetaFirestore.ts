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
  stripUndefinedDeep,
  subscribeToBundledDoc,
} from './immutableStorage';
import {
  STORAGE_KEYS,
  getActiveFilters,
  getStoredReportNotesForTerm,
  saveStoredReportNotesForTerm,
  runWithoutStorageSync,
  safeSetLocalStorage,
  saveStoredTKACpTp,
  saveStoredEkskulListForTerm,
  saveStoredCBTDurations,
  saveStoredCBTActivePackages,
  saveStoredTKADurations,
  saveStoredTKAActivePackages,
} from './storage';
import {
  isDefaultInitialTerm,
  isSemesterOneLabel,
  makeTermSegment,
  normalizeSemesterLabel,
} from './semesterUtils';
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
  ekskulListByTerm?: Record<
    string,
    {
      year: string;
      semester: string;
      list: EkskulItem[];
      updatedAt: number;
    }
  >;
  assessmentCounts?: Record<string, number>;
  tkaCpTp?: TKACpTp[];
  tkaCpTpUpdatedAt?: number;
  tkaCpTpByTerm?: Record<
    string,
    {
      year: string;
      semester: string;
      list: TKACpTp[];
      updatedAt: number;
    }
  >;
  cbtDurationsByTerm?: Record<
    string,
    {
      year: string;
      semester: string;
      durations: Record<string, number>;
      updatedAt: number;
    }
  >;
  cbtActivePackagesByTerm?: Record<
    string,
    {
      year: string;
      semester: string;
      activePackages: Record<string, boolean>;
      updatedAt: number;
    }
  >;
  tkaDurationsByTerm?: Record<
    string,
    {
      year: string;
      semester: string;
      durations: Record<string, number>;
      updatedAt: number;
    }
  >;
  tkaActivePackagesByTerm?: Record<
    string,
    {
      year: string;
      semester: string;
      activePackages: Record<string, boolean>;
      updatedAt: number;
    }
  >;
  updatedAt?: number;
}

function emitAkademikMetaUpdated(detail?: Record<string, any>): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('sekolahku-akademik-meta-updated', { detail }));
  window.dispatchEvent(new Event('sekolahku-cloud-sync-updated'));
}

async function writeAkademikMetaPatch(
  payload: Record<string, any>,
  actionLabel: string,
  npsnInput?: string,
  throwOnError = false
): Promise<boolean> {
  if (isCurrentSessionReadOnly()) return false;
  guardReadOnlyFirestore(actionLabel);
  const npsn = resolveTenantNpsn(npsnInput);

  if (isFirestoreQuotaPaused()) {
    enqueueOutboxWrite(
      ['schools', npsn, 'bundled', IMMUTABLE_BUNDLE_IDS.AKADEMIK_META],
      'set',
      payload,
      true
    );
    notifyCloudSyncState('offline');
    if (throwOnError) {
      throw new Error('[resource-exhausted] Kuota tulis harian Firestore sedang terjeda sementara.');
    }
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
    const tech = formatFirebaseTechnicalError(err);
    console.warn(`${actionLabel} cloud error:`, tech.display);
    if (throwOnError) {
      const e = new Error(tech.display) as Error & { code?: string };
      e.code = tech.code;
      throw e;
    }
    return false;
  }
}

export async function saveReportNotesForTermToCloud(
  year: string,
  semester: string,
  notes: Record<string, StudentReportNotes>,
  npsnInput?: string
): Promise<boolean> {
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

  return writeAkademikMetaPatch(payload, 'Simpan Catatan Wali Kelas', npsnInput, false);
}

export async function savePenilaianEkskulForTermToCloud(
  year: string,
  semester: string,
  data: Record<string, any[]>,
  npsnInput?: string
): Promise<boolean> {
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

  return writeAkademikMetaPatch(payload, 'Simpan Penilaian Ekskul', npsnInput, false);
}

export async function saveEkskulListToCloud(
  ekskulList: EkskulItem[],
  npsnInput?: string,
  year?: string,
  semester?: string
): Promise<boolean> {
  const filters = getActiveFilters();
  const targetYear = year || filters.year;
  const targetSem = normalizeSemesterLabel(semester || filters.semester);
  const npsn = resolveTenantNpsn(npsnInput);
  const termSeg = makeTermSegment(targetYear, targetSem);
  const nowTs = Date.now();
  const cleanList = sanitizeForFirestore(ekskulList || []);

  const payload = sanitizeForFirestore({
    bundleId: IMMUTABLE_BUNDLE_IDS.AKADEMIK_META,
    npsn,
    ...(isDefaultInitialTerm(targetYear, targetSem)
      ? {
          ekskulList: cleanList,
          ekskulListUpdatedAt: nowTs,
        }
      : {}),
    ekskulListByTerm: {
      [termSeg]: {
        year: targetYear,
        semester: targetSem,
        list: cleanList,
        updatedAt: nowTs,
      },
    },
    updatedAt: nowTs,
  });

  return writeAkademikMetaPatch(payload, 'Simpan Daftar Ekstrakurikuler', npsnInput, true);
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

  return writeAkademikMetaPatch(payload, 'Simpan Kolom Asesmen', npsnInput, false);
}

export async function saveTkaCpTpToCloud(
  cpList: any[],
  npsnInput?: string,
  year?: string,
  semester?: string
): Promise<boolean> {
  const filters = getActiveFilters();
  const targetYear = year || filters.year;
  const targetSem = normalizeSemesterLabel(semester || filters.semester);
  const npsn = resolveTenantNpsn(npsnInput);
  const termSeg = makeTermSegment(targetYear, targetSem);
  const nowTs = Date.now();
  const cleanList = sanitizeForFirestore(cpList || []);

  const payload = sanitizeForFirestore({
    bundleId: IMMUTABLE_BUNDLE_IDS.AKADEMIK_META,
    npsn,
    ...(isDefaultInitialTerm(targetYear, targetSem)
      ? {
          tkaCpTp: cleanList,
          tkaCpTpUpdatedAt: nowTs,
        }
      : {}),
    tkaCpTpByTerm: {
      [termSeg]: {
        year: targetYear,
        semester: targetSem,
        list: cleanList,
        updatedAt: nowTs,
      },
    },
    updatedAt: nowTs,
  });

  return writeAkademikMetaPatch(payload, 'Simpan CP & TP TKA', npsnInput, false);
}

export async function saveCbtDurationsForTermToCloud(
  year: string,
  semester: string,
  durations: Record<string, number>,
  npsnInput?: string
): Promise<boolean> {
  const npsn = resolveTenantNpsn(npsnInput);
  const termSeg = makeTermSegment(year, semester);
  const nowTs = Date.now();
  const payload = sanitizeForFirestore({
    bundleId: IMMUTABLE_BUNDLE_IDS.AKADEMIK_META,
    npsn,
    cbtDurationsByTerm: {
      [termSeg]: {
        year,
        semester: normalizeSemesterLabel(semester),
        durations: sanitizeForFirestore(durations || {}),
        updatedAt: nowTs,
      },
    },
    updatedAt: nowTs,
  });
  return writeAkademikMetaPatch(payload, 'Simpan Durasi CBT', npsnInput, false);
}

export async function saveCbtActivePackagesForTermToCloud(
  year: string,
  semester: string,
  activePackages: Record<string, boolean>,
  npsnInput?: string
): Promise<boolean> {
  const npsn = resolveTenantNpsn(npsnInput);
  const termSeg = makeTermSegment(year, semester);
  const nowTs = Date.now();
  const payload = sanitizeForFirestore({
    bundleId: IMMUTABLE_BUNDLE_IDS.AKADEMIK_META,
    npsn,
    cbtActivePackagesByTerm: {
      [termSeg]: {
        year,
        semester: normalizeSemesterLabel(semester),
        activePackages: sanitizeForFirestore(activePackages || {}),
        updatedAt: nowTs,
      },
    },
    updatedAt: nowTs,
  });
  return writeAkademikMetaPatch(payload, 'Simpan Status Aktif CBT', npsnInput, false);
}

export async function saveTkaDurationsForTermToCloud(
  year: string,
  semester: string,
  durations: Record<string, number>,
  npsnInput?: string
): Promise<boolean> {
  const npsn = resolveTenantNpsn(npsnInput);
  const termSeg = makeTermSegment(year, semester);
  const nowTs = Date.now();
  const payload = sanitizeForFirestore({
    bundleId: IMMUTABLE_BUNDLE_IDS.AKADEMIK_META,
    npsn,
    tkaDurationsByTerm: {
      [termSeg]: {
        year,
        semester: normalizeSemesterLabel(semester),
        durations: sanitizeForFirestore(durations || {}),
        updatedAt: nowTs,
      },
    },
    updatedAt: nowTs,
  });
  return writeAkademikMetaPatch(payload, 'Simpan Durasi TKA', npsnInput, false);
}

export async function saveTkaActivePackagesForTermToCloud(
  year: string,
  semester: string,
  activePackages: Record<string, boolean>,
  npsnInput?: string
): Promise<boolean> {
  const npsn = resolveTenantNpsn(npsnInput);
  const termSeg = makeTermSegment(year, semester);
  const nowTs = Date.now();
  const payload = sanitizeForFirestore({
    bundleId: IMMUTABLE_BUNDLE_IDS.AKADEMIK_META,
    npsn,
    tkaActivePackagesByTerm: {
      [termSeg]: {
        year,
        semester: normalizeSemesterLabel(semester),
        activePackages: sanitizeForFirestore(activePackages || {}),
        updatedAt: nowTs,
      },
    },
    updatedAt: nowTs,
  });
  return writeAkademikMetaPatch(payload, 'Simpan Status Aktif TKA', npsnInput, false);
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

      if (bundleData.ekskulListByTerm && typeof bundleData.ekskulListByTerm === 'object') {
        Object.values(bundleData.ekskulListByTerm).forEach((entry) => {
          if (!entry || !entry.year || !entry.semester || !Array.isArray(entry.list)) return;
          runWithoutStorageSync(() => {
            saveStoredEkskulListForTerm(entry.list as any, entry.year, entry.semester);
          });
          changed = true;
        });
      } else if (Array.isArray(bundleData.ekskulList)) {
        runWithoutStorageSync(() => {
          saveStoredEkskulListForTerm(bundleData.ekskulList as any, '2026/2027', 'Semester 1');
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

      if (bundleData.tkaCpTpByTerm && typeof bundleData.tkaCpTpByTerm === 'object') {
        Object.values(bundleData.tkaCpTpByTerm).forEach((entry) => {
          if (!entry || !entry.year || !entry.semester || !Array.isArray(entry.list)) return;
          runWithoutStorageSync(() => {
            saveStoredTKACpTp(entry.list, entry.year, entry.semester);
          });
          changed = true;
        });
      }
      if (Array.isArray(bundleData.tkaCpTp)) {
        const nextTkaCpTp = bundleData.tkaCpTp;
        runWithoutStorageSync(() => {
          saveStoredTKACpTp(nextTkaCpTp, '2026/2027', 'Semester 1');
        });
        changed = true;
      }

      if (bundleData.cbtDurationsByTerm && typeof bundleData.cbtDurationsByTerm === 'object') {
        Object.values(bundleData.cbtDurationsByTerm).forEach((entry) => {
          if (!entry || !entry.year || !entry.semester || !entry.durations) return;
          runWithoutStorageSync(() => {
            saveStoredCBTDurations(entry.durations, entry.year, entry.semester);
          });
          changed = true;
        });
      }

      if (bundleData.cbtActivePackagesByTerm && typeof bundleData.cbtActivePackagesByTerm === 'object') {
        Object.values(bundleData.cbtActivePackagesByTerm).forEach((entry) => {
          if (!entry || !entry.year || !entry.semester || !entry.activePackages) return;
          runWithoutStorageSync(() => {
            saveStoredCBTActivePackages(entry.activePackages, entry.year, entry.semester);
          });
          changed = true;
        });
      }

      if (bundleData.tkaDurationsByTerm && typeof bundleData.tkaDurationsByTerm === 'object') {
        Object.values(bundleData.tkaDurationsByTerm).forEach((entry) => {
          if (!entry || !entry.year || !entry.semester || !entry.durations) return;
          runWithoutStorageSync(() => {
            saveStoredTKADurations(entry.durations, entry.year, entry.semester);
          });
          changed = true;
        });
      }

      if (bundleData.tkaActivePackagesByTerm && typeof bundleData.tkaActivePackagesByTerm === 'object') {
        Object.values(bundleData.tkaActivePackagesByTerm).forEach((entry) => {
          if (!entry || !entry.year || !entry.semester || !entry.activePackages) return;
          runWithoutStorageSync(() => {
            saveStoredTKAActivePackages(entry.activePackages, entry.year, entry.semester);
          });
          changed = true;
        });
      }

      if (changed) {
        onUpdate?.(bundleData);
        emitAkademikMetaUpdated(bundleData);
      }
    },
  });
}
