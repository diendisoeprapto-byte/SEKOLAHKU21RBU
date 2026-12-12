import {
  doc,
  getDoc,
  setDoc,
  onSnapshot,
  serverTimestamp,
  collection,
  getDocs,
  deleteDoc,
  deleteField,
} from 'firebase/firestore';
import {
  db,
  guardReadOnlyFirestore,
  enqueueOutboxWrite,
  notifyCloudSyncState,
  isFirestoreQuotaPaused,
  isQuotaExhaustedError,
  markFirestoreQuotaPaused,
} from './firebase';
import { getActiveSchoolNpsn } from './examAnswerKeyFirestore';
import { Subject } from '../types';
import { getStoredAssessments, getAssessmentCount } from './storage';
import {
  IMMUTABLE_LOCAL_KEYS,
  isEmptyCorePayload,
  readLocalRawWithMigration,
  stripUndefinedDeep,
} from './immutableStorage';

export interface FinalGradeItem {
  id: string; // docId: {academicYear}_{semester}_{className}_{subjectId}_{studentId}
  studentId: string;
  className: string;
  subjectId: string;
  academicYear: string;
  semester: string;
  nilaiAkhir: number | '';
  tpTerbaik: number[]; // e.g. [1, 2]
  tpKurang: number[]; // e.g. [3]
  deskripsiOtomatis: string;
  deskripsiManual?: string;
  inputMode: 'manual_final';
  updatedAt: string;
  updatedBy?: string;
}

export interface FinalGradeLockDoc {
  isLocked: boolean;
  updatedBy: string;
  updatedAt: string;
}

const FINAL_GRADES_LOCAL_KEY = IMMUTABLE_LOCAL_KEYS.FINAL_GRADES;
const FINAL_GRADE_LOCK_LOCAL_KEY = IMMUTABLE_LOCAL_KEYS.FINAL_GRADE_LOCK;
const LEGACY_FINAL_GRADES_KEYS = ['sekolahku_final_grades_v1'];
const LEGACY_FINAL_GRADE_LOCK_KEYS = ['sekolahku_final_grade_lock_v1'];

const sanitizeFieldSegment = (raw: string): string =>
  String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '') || 'default';

export const getFinalGradeDocId = (
  academicYear: string,
  semester: string,
  className: string,
  subjectId: string,
  studentId: string
): string => {
  const safeYear = academicYear.replace(/[/\\?%*:|"<>]/g, '_');
  const safeSem = semester.replace(/[/\\?%*:|"<>]/g, '_');
  const safeClass = className.replace(/[^a-zA-Z0-9._-]/g, '_');
  const safeSub = subjectId.replace(/[^a-zA-Z0-9._-]/g, '_');
  const safeStu = studentId.replace(/[^a-zA-Z0-9._-]/g, '_');
  return `${safeYear}_${safeSem}_${safeClass}_${safeSub}_${safeStu}`;
};

export const getFinalGradeBundleDocId = (
  className: string,
  semester: string
): string => {
  const safeClass = sanitizeFieldSegment(className);
  const safeSem = sanitizeFieldSegment(semester);
  return `grades_${safeClass}_${safeSem}`;
};

export const getFinalGradeLockDocId = (npsn?: string): string => {
  return `final_grade_lock_${getActiveSchoolNpsn(npsn)}`;
};

/**
 * Muat opsional master dokumen bundled/cp_tp dari Firestore bila tersedia.
 */
export async function loadBundledCpTpFromCloud(
  npsn?: string
): Promise<Record<string, any> | null> {
  const tenant = getActiveSchoolNpsn(npsn);
  try {
    const snap = await getDoc(doc(db, 'schools', tenant, 'bundled', 'cp_tp'));
    if (snap.exists()) {
      const data = snap.data();
      return data && typeof data === 'object' ? data : null;
    }
  } catch {
    // non-blocking fallback to localStorage/subjects state
  }
  return null;
}

function extractBundledGradesIntoMap(
  bundleData: any,
  filter: {
    academicYear: string;
    semester: string;
    className: string;
    subjectId?: string;
  },
  target: Record<string, FinalGradeItem>,
  localAll: Record<string, FinalGradeItem>
): boolean {
  if (!bundleData || typeof bundleData !== 'object') return false;
  const gradesRoot = bundleData.grades;
  if (!gradesRoot || typeof gradesRoot !== 'object') return false;

  let changed = false;
  Object.values(gradesRoot).forEach((subjectBucket: any) => {
    if (!subjectBucket || typeof subjectBucket !== 'object') return;
    Object.values(subjectBucket).forEach((rawItem: any) => {
      if (!rawItem || typeof rawItem !== 'object' || !rawItem.studentId) return;
      const item = rawItem as FinalGradeItem;
      if (
        item.academicYear === filter.academicYear &&
        item.semester === filter.semester &&
        item.className === filter.className &&
        (!filter.subjectId || item.subjectId === filter.subjectId)
      ) {
        const docId =
          item.id ||
          getFinalGradeDocId(
            item.academicYear,
            item.semester,
            item.className,
            item.subjectId,
            item.studentId
          );
        const existing = target[docId];
        if (!existing || String(item.updatedAt || '') >= String(existing.updatedAt || '')) {
          target[docId] = { ...item, id: docId };
          localAll[docId] = { ...item, id: docId };
          changed = true;
        }
      }
    });
  });

  return changed;
}

export async function loadFinalGradesFromCloud(
  academicYear: string,
  semester: string,
  className: string,
  subjectId: string,
  npsn?: string
): Promise<Record<string, FinalGradeItem>> {
  const tenant = getActiveSchoolNpsn(npsn);
  const result: Record<string, FinalGradeItem> = {};

  try {
    const rawLocal = readLocalRawWithMigration(FINAL_GRADES_LOCAL_KEY, LEGACY_FINAL_GRADES_KEYS);
    if (rawLocal) {
      const parsed = JSON.parse(rawLocal);
      if (parsed && typeof parsed === 'object') {
        Object.entries(parsed).forEach(([id, item]: [string, any]) => {
          if (
            item &&
            item.academicYear === academicYear &&
            item.semester === semester &&
            item.className === className &&
            item.subjectId === subjectId
          ) {
            result[id] = item;
          }
        });
      }
    }
  } catch {
    // ignore
  }

  try {
    const bundleDocId = getFinalGradeBundleDocId(className, semester);
    const [snapFinal, snapGrades, snapBundle] = await Promise.all([
      getDocs(collection(db, 'schools', tenant, 'final_grades')),
      getDocs(collection(db, 'schools', tenant, 'grades')).catch(() => null),
      getDoc(doc(db, 'schools', tenant, 'bundled', bundleDocId)).catch(() => null),
    ]);
    let localAll: Record<string, FinalGradeItem> = {};
    try {
      const raw = readLocalRawWithMigration(FINAL_GRADES_LOCAL_KEY, LEGACY_FINAL_GRADES_KEYS);
      if (raw) localAll = JSON.parse(raw) || {};
    } catch {
      localAll = {};
    }
    let changed = false;
    const processSnap = (snap: any) => {
      if (!snap) return;
      snap.forEach((d: any) => {
        const data = d.data() as FinalGradeItem;
        if (
          data &&
          data.academicYear === academicYear &&
          data.semester === semester &&
          data.className === className &&
          data.subjectId === subjectId
        ) {
          const existing = result[d.id];
          if (!existing || String(data.updatedAt || '') >= String(existing.updatedAt || '')) {
            result[d.id] = data;
            localAll[d.id] = data;
            changed = true;
          }
        }
      });
    };
    processSnap(snapGrades);
    processSnap(snapFinal);
    if (snapBundle && snapBundle.exists()) {
      if (
        extractBundledGradesIntoMap(
          snapBundle.data(),
          { academicYear, semester, className, subjectId },
          result,
          localAll
        )
      ) {
        changed = true;
      }
    }
    if (changed) {
      try {
        localStorage.setItem(FINAL_GRADES_LOCAL_KEY, JSON.stringify(localAll));
      } catch {
        // ignore quota
      }
    }
  } catch (err) {
    console.warn('Gagal memuat nilai akhir rapor dari cloud:', err);
  }

  return result;
}

export async function loadAllFinalGradesForClassFromCloud(
  academicYear: string,
  semester: string,
  className: string,
  npsn?: string
): Promise<Record<string, FinalGradeItem>> {
  const tenant = getActiveSchoolNpsn(npsn);
  const result: Record<string, FinalGradeItem> = {};

  let localAll: Record<string, FinalGradeItem> = {};
  try {
    const rawLocal = readLocalRawWithMigration(FINAL_GRADES_LOCAL_KEY, LEGACY_FINAL_GRADES_KEYS);
    if (rawLocal) {
      const parsed = JSON.parse(rawLocal);
      if (parsed && typeof parsed === 'object') {
        localAll = parsed;
        Object.entries(parsed).forEach(([id, item]: [string, any]) => {
          if (
            item &&
            item.academicYear === academicYear &&
            item.semester === semester &&
            item.className === className
          ) {
            result[id] = item;
          }
        });
      }
    }
  } catch {
    // ignore
  }

  try {
    const bundleDocId = getFinalGradeBundleDocId(className, semester);
    const [snapFinal, snapGrades, snapBundle] = await Promise.all([
      getDocs(collection(db, 'schools', tenant, 'final_grades')),
      getDocs(collection(db, 'schools', tenant, 'grades')).catch(() => null),
      getDoc(doc(db, 'schools', tenant, 'bundled', bundleDocId)).catch(() => null),
    ]);
    let changed = false;
    const processSnap = (snap: any) => {
      if (!snap) return;
      snap.forEach((d: any) => {
        const data = d.data() as FinalGradeItem;
        if (
          data &&
          data.academicYear === academicYear &&
          data.semester === semester &&
          data.className === className
        ) {
          const existing = result[d.id];
          if (!existing || String(data.updatedAt || '') >= String(existing.updatedAt || '')) {
            result[d.id] = data;
            localAll[d.id] = data;
            changed = true;
          }
        }
      });
    };
    processSnap(snapGrades);
    processSnap(snapFinal);
    if (snapBundle && snapBundle.exists()) {
      if (
        extractBundledGradesIntoMap(
          snapBundle.data(),
          { academicYear, semester, className },
          result,
          localAll
        )
      ) {
        changed = true;
      }
    }
    if (changed) {
      try {
        localStorage.setItem(FINAL_GRADES_LOCAL_KEY, JSON.stringify(localAll));
      } catch {
        // ignore quota
      }
    }
  } catch (err) {
    console.warn('Gagal memuat seluruh nilai akhir kelas dari cloud:', err);
  }

  return result;
}

function buildBundledNestedPayload(items: FinalGradeItem[]): Record<string, any> {
  const first = items[0];
  const bundleDocId = getFinalGradeBundleDocId(first.className, first.semester);
  const gradesTree: Record<string, Record<string, FinalGradeItem>> = {};

  items.forEach((item) => {
    const subKey = sanitizeFieldSegment(item.subjectId);
    const yearKey = sanitizeFieldSegment(item.academicYear);
    const stuKey = sanitizeFieldSegment(item.studentId);
    const entryKey = `${yearKey}__${stuKey}`;
    if (!gradesTree[subKey]) gradesTree[subKey] = {};
    gradesTree[subKey][entryKey] = {
      ...item,
      updatedAt: item.updatedAt || new Date().toISOString(),
    };
  });

  return {
    id: bundleDocId,
    className: first.className,
    semester: first.semester,
    updatedAt: new Date().toISOString(),
    serverTime: serverTimestamp(),
    grades: gradesTree,
  };
}

export async function saveFinalGradeItem(
  item: FinalGradeItem,
  npsn?: string
): Promise<void> {
  await saveFinalGradesBatchWithNestedMerge([item], npsn);
}

/**
 * Menyimpan daftar nilai akhir rapor sekaligus dengan Nested Field Merge pada
 * `schools/{npsn}/bundled/grades_{kelas}_{semester}` serta menjaga kompatibilitas
 * koleksi `final_grades` dan `grades`.
 */
export async function saveFinalGradesBatchWithNestedMerge(
  items: FinalGradeItem[],
  npsn?: string
): Promise<void> {
  if (isEmptyCorePayload(items)) {
    console.warn('[Write-Guard] saveFinalGradesBatchWithNestedMerge diblokir karena daftar nilai kosong.');
    return;
  }
  guardReadOnlyFirestore('Simpan Nilai Akhir Rapor');
  const tenant = getActiveSchoolNpsn(npsn);

  // 1. Update localStorage cache atomik
  try {
    const rawLocal = readLocalRawWithMigration(FINAL_GRADES_LOCAL_KEY, LEGACY_FINAL_GRADES_KEYS);
    const parsed = rawLocal ? JSON.parse(rawLocal) : {};
    items.forEach((item) => {
      const docId = getFinalGradeDocId(
        item.academicYear,
        item.semester,
        item.className,
        item.subjectId,
        item.studentId
      );
      parsed[docId] = stripUndefinedDeep({ ...item, id: docId });
    });
    localStorage.setItem(FINAL_GRADES_LOCAL_KEY, JSON.stringify(parsed));
  } catch (e) {
    console.warn('Gagal simpan lokal final grade:', e);
  }

  // 2. Kelompokkan per dokumen bundle (kelas + semester) untuk Nested Field Merge anti-tabrakan
  const byBundleId: Record<string, FinalGradeItem[]> = {};
  items.forEach((item) => {
    const bId = getFinalGradeBundleDocId(item.className, item.semester);
    if (!byBundleId[bId]) byBundleId[bId] = [];
    byBundleId[bId].push(stripUndefinedDeep(item));
  });

  const enqueueAllToOutbox = () => {
    Object.entries(byBundleId).forEach(([bundleDocId, groupItems]) => {
      const outboxBundle = stripUndefinedDeep(buildBundledNestedPayload(groupItems));
      delete outboxBundle.serverTime;
      enqueueOutboxWrite(['schools', tenant, 'bundled', bundleDocId], 'set', outboxBundle, true);
    });
    items.forEach((item) => {
      const docId = getFinalGradeDocId(
        item.academicYear,
        item.semester,
        item.className,
        item.subjectId,
        item.studentId
      );
      const payload = stripUndefinedDeep({
        ...item,
        id: docId,
        updatedAt: item.updatedAt || new Date().toISOString(),
      });
      enqueueOutboxWrite(['schools', tenant, 'final_grades', docId], 'set', payload, true);
      enqueueOutboxWrite(['schools', tenant, 'grades', docId], 'set', payload, true);
    });
  };

  if (isFirestoreQuotaPaused()) {
    enqueueAllToOutbox();
    notifyCloudSyncState('offline');
    return;
  }

  const writeTasks: Array<Promise<void>> = [];

  Object.entries(byBundleId).forEach(([bundleDocId, groupItems]) => {
    const bundlePayload = stripUndefinedDeep(buildBundledNestedPayload(groupItems));
    writeTasks.push(
      setDoc(
        doc(db, 'schools', tenant, 'bundled', bundleDocId),
        bundlePayload,
        { merge: true }
      )
    );
  });

  items.forEach((item) => {
    const docId = getFinalGradeDocId(
      item.academicYear,
      item.semester,
      item.className,
      item.subjectId,
      item.studentId
    );
    const payload = stripUndefinedDeep({
      ...item,
      id: docId,
      updatedAt: item.updatedAt || new Date().toISOString(),
    });
    writeTasks.push(
      setDoc(
        doc(db, 'schools', tenant, 'final_grades', docId),
        { ...payload, serverTime: serverTimestamp() },
        { merge: true }
      ),
      setDoc(
        doc(db, 'schools', tenant, 'grades', docId),
        { ...payload, serverTime: serverTimestamp() },
        { merge: true }
      )
    );
  });

  notifyCloudSyncState('syncing');
  try {
    let firstWriteError: unknown = null;
    const ok = await Promise.race([
      Promise.all(writeTasks)
        .then(() => true)
        .catch((writeErr) => {
          firstWriteError = writeErr;
          return false;
        }),
      new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 6000)),
    ]);

    if (ok) {
      notifyCloudSyncState('connected');
    } else {
      if (isQuotaExhaustedError(firstWriteError)) {
        markFirestoreQuotaPaused(firstWriteError);
      }
      notifyCloudSyncState('offline');
      enqueueAllToOutbox();
    }
  } catch (err) {
    if (isQuotaExhaustedError(err)) {
      markFirestoreQuotaPaused(err);
    }
    notifyCloudSyncState('offline');
    enqueueAllToOutbox();
    console.warn('Simpan final grade ke cloud tertunda:', err);
  }
}

export async function clearFinalGradesForSubjectClass(
  academicYear: string,
  semester: string,
  className: string,
  subjectId: string,
  npsn?: string
): Promise<void> {
  guardReadOnlyFirestore('Kosongkan Nilai Akhir Rapor');
  const tenant = getActiveSchoolNpsn(npsn);
  try {
    const rawLocal = readLocalRawWithMigration(FINAL_GRADES_LOCAL_KEY, LEGACY_FINAL_GRADES_KEYS);
    if (rawLocal) {
      const parsed = JSON.parse(rawLocal);
      Object.keys(parsed).forEach((k) => {
        const item = parsed[k];
        if (
          item &&
          item.academicYear === academicYear &&
          item.semester === semester &&
          item.className === className &&
          item.subjectId === subjectId
        ) {
          delete parsed[k];
        }
      });
      localStorage.setItem(FINAL_GRADES_LOCAL_KEY, JSON.stringify(parsed));
    }
  } catch {
    // ignore
  }

  if (isFirestoreQuotaPaused()) {
    return;
  }

  try {
    const bundleDocId = getFinalGradeBundleDocId(className, semester);
    const bundleRef = doc(db, 'schools', tenant, 'bundled', bundleDocId);
    const [snapFinal, snapGrades, snapBundle] = await Promise.all([
      getDocs(collection(db, 'schools', tenant, 'final_grades')),
      getDocs(collection(db, 'schools', tenant, 'grades')).catch(() => null),
      getDoc(bundleRef).catch(() => null),
    ]);
    const batchDeletes: Array<Promise<void>> = [];
    snapFinal.forEach((d) => {
      const data = d.data() as FinalGradeItem;
      if (
        data &&
        data.academicYear === academicYear &&
        data.semester === semester &&
        data.className === className &&
        data.subjectId === subjectId
      ) {
        batchDeletes.push(deleteDoc(doc(db, 'schools', tenant, 'final_grades', d.id)));
      }
    });
    if (snapGrades) {
      snapGrades.forEach((d) => {
        const data = d.data() as FinalGradeItem;
        if (
          data &&
          data.academicYear === academicYear &&
          data.semester === semester &&
          data.className === className &&
          data.subjectId === subjectId
        ) {
          batchDeletes.push(deleteDoc(doc(db, 'schools', tenant, 'grades', d.id)));
        }
      });
    }
    if (snapBundle && snapBundle.exists()) {
      const subKey = sanitizeFieldSegment(subjectId);
      const yearPrefix = `${sanitizeFieldSegment(academicYear)}__`;
      const bucket = snapBundle.data()?.grades?.[subKey];
      if (bucket && typeof bucket === 'object') {
        const deleteMap: Record<string, any> = {};
        Object.keys(bucket).forEach((entryKey) => {
          const entry = bucket[entryKey];
          if (entryKey.startsWith(yearPrefix) || entry?.academicYear === academicYear) {
            deleteMap[entryKey] = deleteField();
          }
        });
        if (Object.keys(deleteMap).length > 0) {
          batchDeletes.push(
            setDoc(
              bundleRef,
              {
                updatedAt: new Date().toISOString(),
                grades: { [subKey]: deleteMap },
              },
              { merge: true }
            )
          );
        }
      }
    }
    await Promise.all(batchDeletes);
  } catch (err) {
    if (isQuotaExhaustedError(err)) {
      markFirestoreQuotaPaused(err);
    }
    console.warn('Gagal menghapus nilai akhir rapor di cloud:', err);
  }
}

export async function loadFinalGradeLockStatus(npsn?: string): Promise<FinalGradeLockDoc> {
  const tenant = getActiveSchoolNpsn(npsn);
  try {
    const local = readLocalRawWithMigration(FINAL_GRADE_LOCK_LOCAL_KEY, LEGACY_FINAL_GRADE_LOCK_KEYS);
    if (local) {
      const parsed = JSON.parse(local);
      if (typeof parsed?.isLocked === 'boolean') {
        return parsed;
      }
    }
  } catch {
    // ignore
  }

  try {
    const ref = doc(db, 'schools', tenant, 'settings', getFinalGradeLockDocId(tenant));
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const data = snap.data() as FinalGradeLockDoc;
      return {
        isLocked: Boolean(data.isLocked),
        updatedBy: data.updatedBy || '',
        updatedAt: data.updatedAt || new Date().toISOString(),
      };
    }
  } catch (err) {
    console.warn('Gagal memuat status kunci nilai akhir dari cloud:', err);
  }

  return { isLocked: false, updatedBy: '', updatedAt: new Date().toISOString() };
}

export async function saveFinalGradeLockStatus(
  isLocked: boolean,
  updatedBy: string,
  npsn?: string
): Promise<void> {
  guardReadOnlyFirestore('Kunci/Buka Kunci Nilai Akhir');
  const tenant = getActiveSchoolNpsn(npsn);
  const payload: FinalGradeLockDoc = {
    isLocked,
    updatedBy,
    updatedAt: new Date().toISOString(),
  };

  try {
    localStorage.setItem(FINAL_GRADE_LOCK_LOCAL_KEY, JSON.stringify(payload));
  } catch {
    // ignore
  }

  if (isFirestoreQuotaPaused()) {
    enqueueOutboxWrite(['schools', tenant, 'settings', getFinalGradeLockDocId(tenant)], 'set', payload, true);
    return;
  }

  try {
    await setDoc(
      doc(db, 'schools', tenant, 'settings', getFinalGradeLockDocId(tenant)),
      {
        ...payload,
        serverTime: serverTimestamp(),
      },
      { merge: true }
    );
  } catch (err) {
    if (isQuotaExhaustedError(err)) {
      markFirestoreQuotaPaused(err);
      enqueueOutboxWrite(['schools', tenant, 'settings', getFinalGradeLockDocId(tenant)], 'set', payload, true);
    }
    console.warn('Gagal menyimpan status kunci nilai akhir ke cloud:', err);
  }
}

export function subscribeFinalGradeLock(
  npsn: string | undefined,
  onChange: (lock: FinalGradeLockDoc) => void
): () => void {
  const tenant = getActiveSchoolNpsn(npsn);
  try {
    const ref = doc(db, 'schools', tenant, 'settings', getFinalGradeLockDocId(tenant));
    const unsub = onSnapshot(
      ref,
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as FinalGradeLockDoc;
          onChange({
            isLocked: Boolean(data.isLocked),
            updatedBy: data.updatedBy || '',
            updatedAt: data.updatedAt || '',
          });
        }
      },
      (err) => {
        console.warn('Final grade lock snapshot warning:', err);
      }
    );
    return unsub;
  } catch {
    return () => {};
  }
}

export function subscribeToFinalGradeBundle(params: {
  academicYear: string;
  semester: string;
  className: string;
  subjectId?: string;
  npsn?: string;
  onUpdate: (items: Record<string, FinalGradeItem>) => void;
}): () => void {
  const tenant = getActiveSchoolNpsn(params.npsn);
  const bundleDocId = getFinalGradeBundleDocId(params.className, params.semester);
  try {
    return onSnapshot(
      doc(db, 'schools', tenant, 'bundled', bundleDocId),
      (snap) => {
        if (!snap.exists()) return;
        const result: Record<string, FinalGradeItem> = {};
        let localAll: Record<string, FinalGradeItem> = {};
        try {
          const raw = readLocalRawWithMigration(FINAL_GRADES_LOCAL_KEY, LEGACY_FINAL_GRADES_KEYS);
          if (raw) localAll = JSON.parse(raw) || {};
        } catch {
          localAll = {};
        }
        const changed = extractBundledGradesIntoMap(
          snap.data(),
          {
            academicYear: params.academicYear,
            semester: params.semester,
            className: params.className,
            subjectId: params.subjectId,
          },
          result,
          localAll
        );
        if (changed) {
          try {
            localStorage.setItem(FINAL_GRADES_LOCAL_KEY, JSON.stringify(localAll));
          } catch {}
          params.onUpdate(result);
        }
      },
      () => {}
    );
  } catch {
    return () => {};
  }
}

export const getStoredFinalGradesMap = (): Record<string, FinalGradeItem> => {
  try {
    const raw = readLocalRawWithMigration(FINAL_GRADES_LOCAL_KEY, LEGACY_FINAL_GRADES_KEYS);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') return parsed;
    }
  } catch {}
  return {};
};

export interface EffectiveGradeResult {
  finalScore: number;
  description: string;
  source: 'final_grade' | 'regular' | 'none';
  hasGrade: boolean;
}

export function getEffectiveSubjectGrade(
  studentId: string,
  subjectId: string,
  className: string,
  academicYear: string,
  semester: string,
  matchedSubject?: Subject,
  defaultDescription?: string
): EffectiveGradeResult {
  // 1. Priority 1: Check final_grades in localStorage
  const finalGradesMap = getStoredFinalGradesMap();
  const docId = getFinalGradeDocId(academicYear, semester, className, subjectId, studentId);
  const fgItem = finalGradesMap[docId];

  if (fgItem && fgItem.nilaiAkhir !== '' && fgItem.nilaiAkhir !== undefined && fgItem.nilaiAkhir !== null) {
    const manualDesc = String(fgItem.deskripsiManual || '').trim();
    return {
      finalScore: Number(fgItem.nilaiAkhir),
      description: manualDesc || fgItem.deskripsiOtomatis || defaultDescription || '',
      source: 'final_grade',
      hasGrade: true,
    };
  }

  // 2. Fallback: Regular calculation from Sumatif, PTS, PAS
  const key = `${academicYear}_${semester}_${className}_${subjectId}`;
  const assessmentData = getStoredAssessments(key);
  const count = getAssessmentCount(key);
  const grade = assessmentData[studentId];

  if (grade) {
    let totalAs = 0;
    const kktp = matchedSubject?.kktp || 75;
    let highestScore = -1;
    let highestTpText = '';
    let lowestScore = 999;
    let lowestTpText = '';

    for (let i = 1; i <= count; i++) {
      const pure = grade.sumatif?.[i] ?? 0;
      const rem = grade.remedial?.[i] ?? 0;
      const effective = rem > 0 ? Math.max(pure, Math.min(rem, kktp)) : pure;
      totalAs += effective;

      const tpText = matchedSubject?.tujuanPembelajaran?.[i - 1] || `tujuan pembelajaran ke-${i}`;
      if (effective > highestScore) {
        highestScore = effective;
        highestTpText = tpText;
      }
      if (effective > 0 && effective < lowestScore) {
        lowestScore = effective;
        lowestTpText = tpText;
      }
    }
    const avgAs = count > 0 ? totalAs / count : 0;
    const asts = grade.asts || 0;
    const asas = grade.asas || 0;
    if (avgAs > 0 || asts > 0 || asas > 0) {
      const finalScore = Math.round((2 * avgAs + asts + asas) / 4);
      let desc = defaultDescription || '';

      if (highestScore >= 80 && lowestScore > 0 && lowestScore < kktp && highestTpText && lowestTpText) {
        desc = `Menunjukkan penguasaan yang sangat baik dalam ${highestTpText}. Perlu bimbingan dan peningkatan dalam ${lowestTpText}.`;
      } else if (highestScore >= 75 && highestTpText) {
        desc = `Menunjukkan penguasaan yang sangat baik dalam ${highestTpText}, serta mampu menyelesaikan tugas dengan disiplin.`;
      } else if (lowestScore > 0 && lowestScore < kktp && lowestTpText) {
        desc = `Cukup menguasai materi pembelajaran, namun perlu bimbingan lebih lanjut dalam ${lowestTpText}.`;
      } else if (matchedSubject?.tujuanPembelajaran && matchedSubject.tujuanPembelajaran.length > 0) {
        desc = `Menunjukkan penguasaan yang baik dalam ${matchedSubject.tujuanPembelajaran[0]}.`;
      } else if (matchedSubject?.description) {
        desc = `Menunjukkan pemahaman yang baik sesuai Capaian Pembelajaran: ${matchedSubject.description}`;
      }

      return {
        finalScore,
        description: desc,
        source: 'regular',
        hasGrade: true,
      };
    }
  }

  return {
    finalScore: 0,
    description: defaultDescription || 'Belum ada nilai dan deskripsi capaian kompetensi untuk semester ini.',
    source: 'none',
    hasGrade: false,
  };
}
