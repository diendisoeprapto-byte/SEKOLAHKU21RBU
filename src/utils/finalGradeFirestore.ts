import {
  doc,
  getDoc,
  setDoc,
  onSnapshot,
  serverTimestamp,
  collection,
  getDocs,
  deleteField,
  query,
  where,
  limit,
} from 'firebase/firestore';
import {
  db,
  guardReadOnlyFirestore,
  enqueueOutboxWrite,
  notifyCloudSyncState,
  isFirestoreQuotaPaused,
  isPermissionDeniedError,
  isQuotaExhaustedError,
  markFirestoreQuotaPaused,
  sanitizeForFirestore,
  formatFirebaseTechnicalError,
  withFirestoreWriteTimeout,
} from './firebase';
import { getActiveSchoolNpsn } from './examAnswerKeyFirestore';
import { Subject } from '../types';
import { KktpCategoryCode } from './kktpInterval';
import { getStoredAssessments, getAssessmentCount, runWithoutStorageSync } from './storage';
import {
  IMMUTABLE_LOCAL_KEYS,
  isEmptyCorePayload,
  makeSafeDocKey,
  readLocalRawWithMigration,
  sanitizeBundleSegment,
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
  tpKktpCategories?: Record<string, KktpCategoryCode>; // e.g. { TP_1: 'SB', TP_2: 'B', TP_3: 'C', TP_4: 'PI' }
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

const sanitizeFieldSegment = (raw: string): string => sanitizeBundleSegment(raw);

const makeClearedSubjectKey = (subjectId: string, academicYear: string): string =>
  `${sanitizeFieldSegment(subjectId)}__${sanitizeFieldSegment(academicYear)}`;

/**
 * Kunci dokumen per siswa (internal map key & localStorage index).
 */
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

/**
 * Kunci dokumen Firestore Nilai Rapor terpisah per `[tahun_ajaran]_[semester]_[kelas]_[mapel]`.
 * Menjaga ukuran tiap dokumen tetap ringan (< 1 MiB) dan bebas tabrakan lintas mapel/kelas.
 */
export const getFinalGradeSubjectDocId = (
  academicYear: string,
  semester: string,
  className: string,
  subjectId: string
): string => {
  return makeSafeDocKey(`${academicYear}_${semester}_${className}_${subjectId}`, 180);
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

function createTechnicalError(err: unknown, fallbackCode = 'firestore-error'): Error & { code?: string } {
  const tech = formatFirebaseTechnicalError(err);
  const code = tech.code || fallbackCode;
  const e = new Error(tech.display) as Error & { code?: string };
  e.code = code;
  return e;
}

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

function applyClearedSubjectsTombstones(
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
  const clearedMap = bundleData.clearedSubjects;
  if (!clearedMap || typeof clearedMap !== 'object') return false;

  let removedAny = false;
  const checkCleared = (item: FinalGradeItem | undefined): boolean => {
    if (!item) return false;
    if (
      item.academicYear !== filter.academicYear ||
      item.semester !== filter.semester ||
      item.className !== filter.className
    ) {
      return false;
    }
    if (filter.subjectId && item.subjectId !== filter.subjectId) return false;
    const key = makeClearedSubjectKey(item.subjectId, item.academicYear);
    const clearedTs = Number(clearedMap[key] || 0);
    if (!clearedTs) return false;
    const itemTs = Date.parse(String(item.updatedAt || '')) || 0;
    return itemTs <= clearedTs;
  };

  Object.keys(target).forEach((k) => {
    if (checkCleared(target[k])) {
      delete target[k];
      removedAny = true;
    }
  });
  Object.keys(localAll).forEach((k) => {
    if (checkCleared(localAll[k])) {
      delete localAll[k];
      removedAny = true;
    }
  });

  return removedAny;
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
  const clearedMap =
    bundleData.clearedSubjects && typeof bundleData.clearedSubjects === 'object'
      ? bundleData.clearedSubjects
      : {};
  const gradesRoot = bundleData.grades;

  let changed = applyClearedSubjectsTombstones(bundleData, filter, target, localAll);
  if (!gradesRoot || typeof gradesRoot !== 'object') return changed;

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
        const clearedTs = Number(
          clearedMap[makeClearedSubjectKey(item.subjectId, item.academicYear)] || 0
        );
        const itemTs = Date.parse(String(item.updatedAt || '')) || 0;
        if (clearedTs && itemTs <= clearedTs) {
          return;
        }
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

/**
 * Mengekstrak dokumen `schools/{npsn}/final_grades/{docId}` baik format dokumen per-mapel (`itemsByStudentId`)
 * maupun dokumen lama per-siswa (`studentId` di root).
 */
function extractSplitFinalGradeDocIntoMap(
  rawDoc: any,
  docIdFromFirestore: string,
  filter: {
    academicYear: string;
    semester: string;
    className: string;
    subjectId?: string;
  },
  target: Record<string, FinalGradeItem>,
  localAll: Record<string, FinalGradeItem>
): boolean {
  if (!rawDoc || typeof rawDoc !== 'object') return false;
  let changed = false;

  // Format baru: dokumen per `[tahun_ajaran]_[semester]_[kelas]_[mapel]`
  if (rawDoc.itemsByStudentId && typeof rawDoc.itemsByStudentId === 'object') {
    const docYear = String(rawDoc.academicYear || '');
    const docSem = String(rawDoc.semester || '');
    const docClass = String(rawDoc.className || '');
    const docSub = String(rawDoc.subjectId || '');
    const clearedTs = Number(rawDoc.clearedAt || 0);

    if (
      docYear === filter.academicYear &&
      docSem === filter.semester &&
      docClass === filter.className &&
      (!filter.subjectId || docSub === filter.subjectId)
    ) {
      if (clearedTs > 0) {
        Object.keys(target).forEach((k) => {
          const cur = target[k];
          if (
            cur &&
            cur.academicYear === docYear &&
            cur.semester === docSem &&
            cur.className === docClass &&
            cur.subjectId === docSub &&
            (Date.parse(String(cur.updatedAt || '')) || 0) <= clearedTs
          ) {
            delete target[k];
            changed = true;
          }
        });
        Object.keys(localAll).forEach((k) => {
          const cur = localAll[k];
          if (
            cur &&
            cur.academicYear === docYear &&
            cur.semester === docSem &&
            cur.className === docClass &&
            cur.subjectId === docSub &&
            (Date.parse(String(cur.updatedAt || '')) || 0) <= clearedTs
          ) {
            delete localAll[k];
            changed = true;
          }
        });
      }

      Object.values(rawDoc.itemsByStudentId).forEach((rawItem: any) => {
        if (!rawItem || typeof rawItem !== 'object' || !rawItem.studentId) return;
        const item = rawItem as FinalGradeItem;
        const itemTs = Date.parse(String(item.updatedAt || '')) || 0;
        if (clearedTs > 0 && itemTs <= clearedTs) return;
        const itemId =
          item.id ||
          getFinalGradeDocId(
            item.academicYear || docYear,
            item.semester || docSem,
            item.className || docClass,
            item.subjectId || docSub,
            item.studentId
          );
        const existing = target[itemId];
        if (!existing || String(item.updatedAt || '') >= String(existing.updatedAt || '')) {
          target[itemId] = { ...item, id: itemId };
          localAll[itemId] = { ...item, id: itemId };
          changed = true;
        }
      });
    }
    return changed;
  }

  // Format lama: dokumen per siswa langsung di `final_grades/{studentGradeId}`
  if (rawDoc.studentId) {
    const item = rawDoc as FinalGradeItem;
    if (
      item.academicYear === filter.academicYear &&
      item.semester === filter.semester &&
      item.className === filter.className &&
      (!filter.subjectId || item.subjectId === filter.subjectId)
    ) {
      const itemId =
        item.id ||
        docIdFromFirestore ||
        getFinalGradeDocId(
          item.academicYear,
          item.semester,
          item.className,
          item.subjectId,
          item.studentId
        );
      const existing = target[itemId];
      if (!existing || String(item.updatedAt || '') >= String(existing.updatedAt || '')) {
        target[itemId] = { ...item, id: itemId };
        localAll[itemId] = { ...item, id: itemId };
        changed = true;
      }
    }
  }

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
    let changed = false;
    // 1. Prioritaskan dokumen terpecah per [tahun_ajaran]_[semester]_[kelas]_[mapel]
    const subjectDocId = getFinalGradeSubjectDocId(academicYear, semester, className, subjectId);
    const snapSplit = await getDoc(doc(db, 'schools', tenant, 'final_grades', subjectDocId));
    if (snapSplit.exists()) {
      changed = extractSplitFinalGradeDocIntoMap(
        snapSplit.data(),
        snapSplit.id,
        { academicYear, semester, className, subjectId },
        result,
        localAll
      );
    }

    // 2. Fallback baca dokumen bundled lama atau koleksi final_grades jika belum termigrasi
    if (!snapSplit.exists() || Object.keys(result).length === 0) {
      const bundleDocId = getFinalGradeBundleDocId(className, semester);
      const snapBundle = await getDoc(doc(db, 'schools', tenant, 'bundled', bundleDocId)).catch(() => null);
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

      if (Object.keys(result).length === 0) {
        const legacyQ = query(
          collection(db, 'schools', tenant, 'final_grades'),
          where('className', '==', className),
          limit(400)
        );
        const legacySnap = await getDocs(legacyQ);
        legacySnap.forEach((d) => {
          if (
            extractSplitFinalGradeDocIntoMap(
              d.data(),
              d.id,
              { academicYear, semester, className, subjectId },
              result,
              localAll
            )
          ) {
            changed = true;
          }
        });
      }
    }

    if (changed) {
      try {
        runWithoutStorageSync(() => {
          localStorage.setItem(FINAL_GRADES_LOCAL_KEY, JSON.stringify(localAll));
        });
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
    let changed = false;
    // 1. Baca semua dokumen terpisah di koleksi final_grades untuk kelas ini
    const splitQ = query(
      collection(db, 'schools', tenant, 'final_grades'),
      where('className', '==', className),
      limit(250)
    );
    const splitSnap = await getDocs(splitQ);
    splitSnap.forEach((d) => {
      if (
        extractSplitFinalGradeDocIntoMap(
          d.data(),
          d.id,
          { academicYear, semester, className },
          result,
          localAll
        )
      ) {
        changed = true;
      }
    });

    // 2. Gabungkan data dari dokumen bundled lama bila ada mapel yang belum tersimpan ke dokumen terpisah
    const bundleDocId = getFinalGradeBundleDocId(className, semester);
    const snapBundle = await getDoc(doc(db, 'schools', tenant, 'bundled', bundleDocId)).catch(() => null);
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
        runWithoutStorageSync(() => {
          localStorage.setItem(FINAL_GRADES_LOCAL_KEY, JSON.stringify(localAll));
        });
      } catch {
        // ignore quota
      }
    }
  } catch (err) {
    console.warn('Gagal memuat seluruh nilai akhir kelas dari cloud:', err);
  }

  return result;
}

export async function saveFinalGradeItem(
  item: FinalGradeItem,
  npsn?: string
): Promise<void> {
  await saveFinalGradesBatchWithNestedMerge([item], npsn);
}

/**
 * Menyimpan nilai akhir rapor langsung ke dokumen terpisah di Firestore
 * `schools/{npsn}/final_grades/[tahun_ajaran]_[semester]_[kelas]_[mapel]`.
 * Seluruh field `undefined` disanitasi menjadi `null` dan kegagalan menulis
 * dilempar beserta `[err.code] err.message` asli agar tampil jelas di UI.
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
  const nowIso = new Date().toISOString();

  // 1. Update localStorage cache secara aman (tidak memblokir simpan Firestore jika kuota lokal penuh)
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
      parsed[docId] = sanitizeForFirestore({ ...item, id: docId, updatedAt: item.updatedAt || nowIso });
    });
    runWithoutStorageSync(() => {
      localStorage.setItem(FINAL_GRADES_LOCAL_KEY, JSON.stringify(parsed));
    });
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('sekolahku-cloud-sync-updated'));
    }
  } catch (e) {
    console.warn('Peringatan cache lokal final grade:', e);
  }

  // 2. Kelompokkan per dokumen spesifik `[tahun_ajaran]_[semester]_[kelas]_[mapel]`
  const bySubjectDocId: Record<string, FinalGradeItem[]> = {};
  items.forEach((rawItem) => {
    const cleanItem = sanitizeForFirestore({
      ...rawItem,
      id:
        rawItem.id ||
        getFinalGradeDocId(
          rawItem.academicYear,
          rawItem.semester,
          rawItem.className,
          rawItem.subjectId,
          rawItem.studentId
        ),
      updatedAt: rawItem.updatedAt || nowIso,
    });
    const subjectDocId = getFinalGradeSubjectDocId(
      cleanItem.academicYear,
      cleanItem.semester,
      cleanItem.className,
      cleanItem.subjectId
    );
    if (!bySubjectDocId[subjectDocId]) bySubjectDocId[subjectDocId] = [];
    bySubjectDocId[subjectDocId].push(cleanItem);
  });

  const buildSplitOutboxPayload = (subjectDocId: string, groupItems: FinalGradeItem[]) => {
    const first = groupItems[0];
    const itemsByStudentId: Record<string, FinalGradeItem> = {};
    groupItems.forEach((it) => {
      itemsByStudentId[sanitizeFieldSegment(it.studentId)] = it;
    });
    return sanitizeForFirestore({
      id: subjectDocId,
      npsn: tenant,
      academicYear: first.academicYear,
      semester: first.semester,
      className: first.className,
      subjectId: first.subjectId,
      itemsByStudentId,
      updatedAt: nowIso,
    });
  };

  const enqueueAllSplitOutbox = () => {
    Object.entries(bySubjectDocId).forEach(([subjectDocId, groupItems]) => {
      const payload = buildSplitOutboxPayload(subjectDocId, groupItems);
      enqueueOutboxWrite(['schools', tenant, 'final_grades', subjectDocId], 'set', payload, true);
    });
  };

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    enqueueAllSplitOutbox();
    notifyCloudSyncState('offline');
    throw createTechnicalError({
      code: 'offline',
      message: 'Perangkat sedang offline. Perubahan nilai disimpan ke antrean lokal dan gagal dikirim ke Cloud.',
    });
  }

  if (isFirestoreQuotaPaused()) {
    enqueueAllSplitOutbox();
    notifyCloudSyncState('offline');
    throw createTechnicalError({
      code: 'resource-exhausted',
      message: 'Kuota tulis harian Firebase Firestore sedang terjeda sementara. Tekan "Kirim Sekarang" untuk mencoba ulang.',
    });
  }

  notifyCloudSyncState('syncing');
  try {
    const writeTasks = Object.entries(bySubjectDocId).map(([subjectDocId, groupItems]) => {
      const basePayload = buildSplitOutboxPayload(subjectDocId, groupItems);
      const docPayload = sanitizeForFirestore({
        ...basePayload,
        clearedAt: deleteField(),
        serverTime: serverTimestamp(),
      });
      return withFirestoreWriteTimeout(
        setDoc(doc(db, 'schools', tenant, 'final_grades', subjectDocId), docPayload, { merge: true }),
        `final_grades/${subjectDocId}`,
        8000
      );
    });

    await Promise.all(writeTasks);
    notifyCloudSyncState('connected');
  } catch (err) {
    const tech = formatFirebaseTechnicalError(err);
    if (isQuotaExhaustedError(err)) {
      markFirestoreQuotaPaused(err);
      enqueueAllSplitOutbox();
    } else if (!isPermissionDeniedError(err) && tech.code !== 'invalid-argument') {
      enqueueAllSplitOutbox();
    }
    notifyCloudSyncState('offline');
    console.error('[Firestore Error final_grades]', tech.display, err);
    throw createTechnicalError(err);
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
  const removedStudentIds: string[] = [];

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
          if (item.studentId) removedStudentIds.push(item.studentId);
          delete parsed[k];
        }
      });
      runWithoutStorageSync(() => {
        localStorage.setItem(FINAL_GRADES_LOCAL_KEY, JSON.stringify(parsed));
      });
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new Event('sekolahku-cloud-sync-updated'));
      }
    }
  } catch {
    // ignore
  }

  const subjectDocId = getFinalGradeSubjectDocId(academicYear, semester, className, subjectId);
  const clearedAt = Date.now();
  const clearDocPayload = sanitizeForFirestore({
    id: subjectDocId,
    npsn: tenant,
    academicYear,
    semester,
    className,
    subjectId,
    itemsByStudentId: {},
    clearedAt,
    updatedAt: new Date(clearedAt).toISOString(),
  });

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    enqueueOutboxWrite(['schools', tenant, 'final_grades', subjectDocId], 'set', clearDocPayload, true);
    throw createTechnicalError({ code: 'offline', message: 'Perangkat sedang offline saat mereset nilai di Firestore.' });
  }

  if (isFirestoreQuotaPaused()) {
    enqueueOutboxWrite(['schools', tenant, 'final_grades', subjectDocId], 'set', clearDocPayload, true);
    throw createTechnicalError({ code: 'resource-exhausted', message: 'Kuota harian Firestore sedang terjeda sementara.' });
  }

  notifyCloudSyncState('syncing');
  try {
    await withFirestoreWriteTimeout(
      setDoc(
        doc(db, 'schools', tenant, 'final_grades', subjectDocId),
        sanitizeForFirestore({
          ...clearDocPayload,
          serverTime: serverTimestamp(),
        }),
        { merge: true }
      ),
      `clear final_grades/${subjectDocId}`,
      8000
    );

    // Best-effort bersih tombstone di dokumen bundled lama jika masih ada
    const bundleDocId = getFinalGradeBundleDocId(className, semester);
    const subKey = sanitizeFieldSegment(subjectId);
    const yearKey = sanitizeFieldSegment(academicYear);
    const clearedKey = makeClearedSubjectKey(subjectId, academicYear);
    const deleteMap: Record<string, any> = {};
    removedStudentIds.forEach((stuId) => {
      deleteMap[`${yearKey}__${sanitizeFieldSegment(stuId)}`] = deleteField();
    });
    void setDoc(
      doc(db, 'schools', tenant, 'bundled', bundleDocId),
      sanitizeForFirestore({
        updatedAt: new Date(clearedAt).toISOString(),
        serverTime: serverTimestamp(),
        clearedSubjects: { [clearedKey]: clearedAt },
        ...(Object.keys(deleteMap).length > 0 ? { grades: { [subKey]: deleteMap } } : {}),
      }),
      { merge: true }
    ).catch(() => {});

    notifyCloudSyncState('connected');
  } catch (err) {
    if (isQuotaExhaustedError(err)) {
      markFirestoreQuotaPaused(err);
      enqueueOutboxWrite(['schools', tenant, 'final_grades', subjectDocId], 'set', clearDocPayload, true);
    } else if (!isPermissionDeniedError(err)) {
      enqueueOutboxWrite(['schools', tenant, 'final_grades', subjectDocId], 'set', clearDocPayload, true);
    }
    notifyCloudSyncState('offline');
    throw createTechnicalError(err);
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
  const payload: FinalGradeLockDoc = sanitizeForFirestore({
    isLocked: Boolean(isLocked),
    updatedBy: updatedBy || 'Guru',
    updatedAt: new Date().toISOString(),
  });

  try {
    localStorage.setItem(FINAL_GRADE_LOCK_LOCAL_KEY, JSON.stringify(payload));
  } catch {
    // ignore
  }

  const lockDocId = getFinalGradeLockDocId(tenant);
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    enqueueOutboxWrite(['schools', tenant, 'settings', lockDocId], 'set', payload, true);
    throw createTechnicalError({ code: 'offline', message: 'Perangkat offline. Status kunci nilai gagal dikirim ke Cloud.' });
  }
  if (isFirestoreQuotaPaused()) {
    enqueueOutboxWrite(['schools', tenant, 'settings', lockDocId], 'set', payload, true);
    throw createTechnicalError({ code: 'resource-exhausted', message: 'Kuota harian Firestore sedang terjeda sementara.' });
  }

  try {
    await withFirestoreWriteTimeout(
      setDoc(
        doc(db, 'schools', tenant, 'settings', lockDocId),
        sanitizeForFirestore({
          ...payload,
          serverTime: serverTimestamp(),
        }),
        { merge: true }
      ),
      `settings/${lockDocId}`,
      8000
    );
  } catch (err) {
    if (isQuotaExhaustedError(err)) {
      markFirestoreQuotaPaused(err);
      enqueueOutboxWrite(['schools', tenant, 'settings', lockDocId], 'set', payload, true);
    } else if (!isPermissionDeniedError(err)) {
      enqueueOutboxWrite(['schools', tenant, 'settings', lockDocId], 'set', payload, true);
    }
    throw createTechnicalError(err);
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
  const readLocalFiltered = () => {
    const result: Record<string, FinalGradeItem> = {};
    let localAll: Record<string, FinalGradeItem> = {};
    try {
      const raw = readLocalRawWithMigration(FINAL_GRADES_LOCAL_KEY, LEGACY_FINAL_GRADES_KEYS);
      if (raw) {
        localAll = JSON.parse(raw) || {};
        Object.entries(localAll).forEach(([id, item]: [string, any]) => {
          if (
            item &&
            item.academicYear === params.academicYear &&
            item.semester === params.semester &&
            item.className === params.className &&
            (!params.subjectId || item.subjectId === params.subjectId)
          ) {
            result[id] = item;
          }
        });
      }
    } catch {
      localAll = {};
    }
    return { result, localAll };
  };

  const persistLocalAndEmit = (localAll: Record<string, FinalGradeItem>, result: Record<string, FinalGradeItem>) => {
    try {
      runWithoutStorageSync(() => {
        localStorage.setItem(FINAL_GRADES_LOCAL_KEY, JSON.stringify(localAll));
      });
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new Event('sekolahku-cloud-sync-updated'));
      }
    } catch {
      // ignore localStorage quota
    }
    params.onUpdate(result);
  };

  const unsubs: Array<() => void> = [];

  try {
    if (params.subjectId) {
      const subjectDocId = getFinalGradeSubjectDocId(
        params.academicYear,
        params.semester,
        params.className,
        params.subjectId
      );
      unsubs.push(
        onSnapshot(
          doc(db, 'schools', tenant, 'final_grades', subjectDocId),
          (snap) => {
            if (!snap.exists()) return;
            const { result, localAll } = readLocalFiltered();
            const changed = extractSplitFinalGradeDocIntoMap(
              snap.data(),
              snap.id,
              {
                academicYear: params.academicYear,
                semester: params.semester,
                className: params.className,
                subjectId: params.subjectId,
              },
              result,
              localAll
            );
            if (changed) persistLocalAndEmit(localAll, result);
          },
          () => {}
        )
      );
    } else {
      const splitQ = query(
        collection(db, 'schools', tenant, 'final_grades'),
        where('className', '==', params.className),
        limit(250)
      );
      unsubs.push(
        onSnapshot(
          splitQ,
          (snap) => {
            if (snap.empty) return;
            const { result, localAll } = readLocalFiltered();
            let changed = false;
            snap.forEach((d) => {
              if (
                extractSplitFinalGradeDocIntoMap(
                  d.data(),
                  d.id,
                  {
                    academicYear: params.academicYear,
                    semester: params.semester,
                    className: params.className,
                  },
                  result,
                  localAll
                )
              ) {
                changed = true;
              }
            });
            if (changed) persistLocalAndEmit(localAll, result);
          },
          () => {}
        )
      );
    }

    // Tetap dengarkan dokumen bundled lama untuk kompatibilitas migrasi satu arah
    const bundleDocId = getFinalGradeBundleDocId(params.className, params.semester);
    unsubs.push(
      onSnapshot(
        doc(db, 'schools', tenant, 'bundled', bundleDocId),
        (snap) => {
          if (!snap.exists()) return;
          const { result, localAll } = readLocalFiltered();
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
          if (changed) persistLocalAndEmit(localAll, result);
        },
        () => {}
      )
    );
  } catch {
    // ignore listener errors
  }

  return () => {
    unsubs.forEach((u) => {
      try {
        u();
      } catch {}
    });
  };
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
