import {
  collection,
  doc,
  writeBatch,
  setDoc,
  deleteField,
  serverTimestamp,
  getDoc,
  getDocs,
  query,
  where,
  limit,
} from 'firebase/firestore';
import {
  db,
  guardReadOnlyFirestore,
  isCurrentSessionReadOnly,
  isFirestoreQuotaPaused,
  isQuotaExhaustedError,
  markFirestoreQuotaPaused,
  notifyCloudSyncState,
  tenantCollection,
  tenantDoc,
  resolveTenantNpsn,
} from './firebase';
import { recordFirestoreReads } from './firestoreQuotaTracker';
import { AttendanceRecordItem, saveStoredAttendance, safeSetLocalStorage } from './storage';
import { KaldikDay } from '../types';
import {
  IMMUTABLE_BUNDLE_IDS,
  isEmptyCorePayload,
  readBundledDocOnce,
  sanitizeBundleSegment,
  stripUndefinedDeep,
} from './immutableStorage';

export const ATTENDANCE_COLLECTION = 'attendance';
export const KALDIK_DOC_COLLECTION = 'settings';
export const KALDIK_DOC_ID = 'kaldik_days';

const ATTENDANCE_DAY_PREFIX = 'attendance_day_';
const PENDING_ATTENDANCE_UPSERTS_KEY = 'sekolahku_pending_attendance_upserts_v1';
const PENDING_ATTENDANCE_DELETES_KEY = 'sekolahku_pending_attendance_deletes_v1';
const ATTENDANCE_WRITE_TIMEOUT_MS = 6000;
const SINGLE_SCAN_COALESCE_MS = 800;

const legacyBundleDateKeys = new Set<string>();

function getAttendanceDayBundleId(dateStr: string): string {
  return `${ATTENDANCE_DAY_PREFIX}${sanitizeBundleSegment(dateStr)}`;
}

async function withAttendanceTimeout<T>(
  promise: Promise<T>,
  ms: number,
  fallback: T
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((resolve) => {
        timer = setTimeout(() => resolve(fallback), ms);
      }),
    ]);
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}

export function getPendingAttendanceUpsertsMap(): Record<string, AttendanceRecordItem> {
  try {
    const raw = localStorage.getItem(PENDING_ATTENDANCE_UPSERTS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

export function getPendingAttendanceDeleteIds(): string[] {
  try {
    const raw = localStorage.getItem(PENDING_ATTENDANCE_DELETES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((id) => typeof id === 'string' && id.length > 0) : [];
  } catch {
    return [];
  }
}

function savePendingAttendanceUpsertsMap(map: Record<string, AttendanceRecordItem>): void {
  try {
    if (Object.keys(map).length === 0) {
      localStorage.removeItem(PENDING_ATTENDANCE_UPSERTS_KEY);
    } else {
      safeSetLocalStorage(PENDING_ATTENDANCE_UPSERTS_KEY, JSON.stringify(map));
    }
  } catch {
    // Ignore localStorage quota errors
  }
}

function savePendingAttendanceDeleteIds(ids: string[]): void {
  try {
    const unique = Array.from(new Set(ids.filter(Boolean)));
    if (unique.length === 0) {
      localStorage.removeItem(PENDING_ATTENDANCE_DELETES_KEY);
    } else {
      safeSetLocalStorage(PENDING_ATTENDANCE_DELETES_KEY, JSON.stringify(unique));
    }
  } catch {
    // Ignore localStorage quota errors
  }
}

export function enqueuePendingAttendanceUpserts(records: AttendanceRecordItem[]): void {
  if (!records || records.length === 0) return;
  const upserts = getPendingAttendanceUpsertsMap();
  const deleteSet = new Set(getPendingAttendanceDeleteIds());
  const nowIso = new Date().toISOString();

  records.forEach((rec) => {
    const key = rec.date && rec.studentId ? `${rec.date}_${rec.studentId}` : rec.id;
    const docId = rec.id || key;
    if (!key) return;
    upserts[key] = {
      ...rec,
      id: docId,
      updatedAt: rec.updatedAt || nowIso,
    };
    deleteSet.delete(docId);
    deleteSet.delete(key);
  });

  savePendingAttendanceUpsertsMap(upserts);
  savePendingAttendanceDeleteIds(Array.from(deleteSet));
}

export function removePendingAttendanceUpserts(keysOrIds: string[]): void {
  if (!keysOrIds || keysOrIds.length === 0) return;
  const upserts = getPendingAttendanceUpsertsMap();
  const idSet = new Set(keysOrIds);
  let changed = false;
  Object.keys(upserts).forEach((k) => {
    const rec = upserts[k];
    if (idSet.has(k) || (rec?.id && idSet.has(rec.id))) {
      delete upserts[k];
      changed = true;
    }
  });
  if (changed) savePendingAttendanceUpsertsMap(upserts);
}

export function enqueuePendingAttendanceDeletes(ids: string[]): void {
  if (!ids || ids.length === 0) return;
  const deleteSet = new Set(getPendingAttendanceDeleteIds());
  const upserts = getPendingAttendanceUpsertsMap();
  let upsertsChanged = false;

  ids.forEach((id) => {
    if (!id) return;
    deleteSet.add(id);
    if (upserts[id]) {
      delete upserts[id];
      upsertsChanged = true;
    }
  });

  if (upsertsChanged) savePendingAttendanceUpsertsMap(upserts);
  savePendingAttendanceDeleteIds(Array.from(deleteSet));
}

export function removePendingAttendanceDeletes(ids: string[]): void {
  if (!ids || ids.length === 0) return;
  const removeSet = new Set(ids);
  const current = getPendingAttendanceDeleteIds();
  const next = current.filter((id) => !removeSet.has(id));
  if (next.length !== current.length) {
    savePendingAttendanceDeleteIds(next);
  }
}

export function hasPendingAttendanceChanges(): boolean {
  return (
    Object.keys(getPendingAttendanceUpsertsMap()).length > 0 ||
    getPendingAttendanceDeleteIds().length > 0
  );
}

export function applyPendingAttendanceOverlay(
  baseMap: Record<string, AttendanceRecordItem>
): Record<string, AttendanceRecordItem> {
  const merged: Record<string, AttendanceRecordItem> = { ...(baseMap || {}) };
  const pendingDeletes = new Set(getPendingAttendanceDeleteIds());
  if (pendingDeletes.size > 0) {
    Object.keys(merged).forEach((k) => {
      const rec = merged[k];
      if (pendingDeletes.has(k) || (rec?.id && pendingDeletes.has(rec.id))) {
        delete merged[k];
      }
    });
  }
  const pendingUpserts = getPendingAttendanceUpsertsMap();
  Object.entries(pendingUpserts).forEach(([k, rec]) => {
    const key = rec.date && rec.studentId ? `${rec.date}_${rec.studentId}` : k;
    if (!pendingDeletes.has(key) && (!rec.id || !pendingDeletes.has(rec.id))) {
      merged[key] = rec;
    }
  });
  return merged;
}

type PackedScanValue = { s: string; t: string; u?: string } | string;

function groupPackedScansByDate(
  records: AttendanceRecordItem[]
): Record<string, Record<string, PackedScanValue>> {
  const byDate: Record<string, Record<string, PackedScanValue>> = {};
  records.forEach((rec) => {
    if (!rec.date || !rec.studentId) return;
    const dk = sanitizeBundleSegment(rec.date);
    const sk = sanitizeBundleSegment(rec.studentId);
    if (!byDate[dk]) byDate[dk] = {};
    byDate[dk][sk] = {
      s: rec.status,
      t: rec.time || '07:00',
      ...(rec.updatedAt ? { u: rec.updatedAt } : {}),
    };
  });
  return byDate;
}

function extractAttendanceMapFromStudentsBucket(
  dateKey: string,
  studentsMap: Record<string, any> | undefined | null
): Record<string, AttendanceRecordItem> {
  const map: Record<string, AttendanceRecordItem> = {};
  if (!dateKey || !studentsMap || typeof studentsMap !== 'object' || Array.isArray(studentsMap)) {
    return map;
  }
  Object.entries(studentsMap).forEach(([studentId, rawVal]) => {
    if (!rawVal) return;
    let status = 'Hadir';
    let time = '07:00';
    let updatedAt: string | undefined;
    if (typeof rawVal === 'string') {
      const [s, t] = rawVal.split('|');
      if (s) status = s;
      if (t) time = t;
    } else if (typeof rawVal === 'object') {
      status = rawVal.s || rawVal.status || 'Hadir';
      time = rawVal.t || rawVal.time || '07:00';
      updatedAt = rawVal.u || rawVal.updatedAt;
    }
    const key = `${dateKey}_${studentId}`;
    map[key] = {
      id: key,
      studentId,
      date: dateKey,
      status: status as AttendanceRecordItem['status'],
      time,
      ...(updatedAt ? { updatedAt } : {}),
    };
  });
  return map;
}

function extractAttendanceMapFromScanByDate(
  scanByDate: Record<string, Record<string, any>> | undefined | null
): Record<string, AttendanceRecordItem> {
  const map: Record<string, AttendanceRecordItem> = {};
  if (!scanByDate || typeof scanByDate !== 'object') return map;

  Object.entries(scanByDate).forEach(([dateKey, studentsMap]) => {
    legacyBundleDateKeys.add(dateKey);
    Object.assign(map, extractAttendanceMapFromStudentsBucket(dateKey, studentsMap));
  });

  return map;
}

function parseRecordIdToDateAndStudent(recordId: string): { date?: string; studentId?: string } {
  const match = String(recordId || '').match(/^(\d{4}-\d{2}-\d{2})_(.+)$/);
  if (match) {
    return { date: match[1], studentId: match[2] };
  }
  return {};
}

/**
 * Menyimpan absensi per tanggal ke dokumen kompak `schools/{npsn}/bundled/attendance_day_{dateKey}`
 * (~1-20 KiB per hari) agar tidak pernah menulis ulang dokumen riwayat 600 KiB saat scan berlangsung.
 */
async function commitAttendanceUpsertToBundle(records: AttendanceRecordItem[]): Promise<boolean> {
  if (!records || records.length === 0) return true;
  if (isFirestoreQuotaPaused()) return false;
  const npsn = resolveTenantNpsn();
  const byDate = groupPackedScansByDate(records);
  const dateEntries = Object.entries(byDate);
  if (dateEntries.length === 0) return true;

  const nowTs = Date.now();
  const writeOneDay = async (dateKey: string, studentsMap: Record<string, PackedScanValue>) => {
    const bundleId = getAttendanceDayBundleId(dateKey);
    const docRef = doc(db, 'schools', npsn, 'bundled', bundleId);
    return withAttendanceTimeout(
      setDoc(
        docRef,
        stripUndefinedDeep({
          bundleId,
          bundleType: 'attendance_day',
          dateKey,
          npsn,
          students: studentsMap,
          updatedAt: nowTs,
          serverTime: serverTimestamp(),
        }),
        { merge: true }
      )
        .then(() => true)
        .catch((err) => {
          if (isQuotaExhaustedError(err)) markFirestoreQuotaPaused(err);
          console.warn(`Attendance day (${dateKey}) commit warning:`, err);
          return false;
        }),
      ATTENDANCE_WRITE_TIMEOUT_MS,
      false
    );
  };

  let allOk = true;
  if (dateEntries.length === 1) {
    const [dateKey, studentsMap] = dateEntries[0];
    allOk = await writeOneDay(dateKey, studentsMap);
  } else {
    const CHUNK = 5;
    for (let i = 0; i < dateEntries.length; i += CHUNK) {
      if (isFirestoreQuotaPaused()) {
        allOk = false;
        break;
      }
      const results = await Promise.all(
        dateEntries.slice(i, i + CHUNK).map(([dk, sm]) => writeOneDay(dk, sm))
      );
      if (results.some((r) => !r)) allOk = false;
    }
  }

  if (allOk) {
    removePendingAttendanceUpserts(
      records.flatMap((r) => [r.id || `${r.date}_${r.studentId}`, `${r.date}_${r.studentId}`])
    );
  }
  return allOk;
}

async function commitAttendanceDeleteToBundle(recordIds: string[]): Promise<boolean> {
  if (!recordIds || recordIds.length === 0) return true;
  if (isFirestoreQuotaPaused()) return false;
  const npsn = resolveTenantNpsn();
  const uniqueIds = Array.from(new Set(recordIds.filter(Boolean)));
  const dailyDeletesByDate: Record<string, Record<string, any>> = {};
  const legacyScanDeletes: Record<string, Record<string, any>> = {};

  uniqueIds.forEach((id) => {
    const parsed = parseRecordIdToDateAndStudent(id);
    if (parsed.date && parsed.studentId) {
      const dk = sanitizeBundleSegment(parsed.date);
      const sk = sanitizeBundleSegment(parsed.studentId);
      if (!dailyDeletesByDate[dk]) dailyDeletesByDate[dk] = {};
      dailyDeletesByDate[dk][sk] = deleteField();
      if (legacyBundleDateKeys.has(dk)) {
        if (!legacyScanDeletes[dk]) legacyScanDeletes[dk] = {};
        legacyScanDeletes[dk][sk] = deleteField();
      }
    }
  });

  const tasks: Promise<boolean>[] = Object.entries(dailyDeletesByDate).map(([dk, delMap]) => {
    const bundleId = getAttendanceDayBundleId(dk);
    const dayRef = doc(db, 'schools', npsn, 'bundled', bundleId);
    return withAttendanceTimeout(
      setDoc(
        dayRef,
        {
          bundleId,
          bundleType: 'attendance_day',
          dateKey: dk,
          npsn,
          students: delMap,
          updatedAt: Date.now(),
          serverTime: serverTimestamp(),
        },
        { merge: true }
      )
        .then(() => true)
        .catch((err) => {
          if (isQuotaExhaustedError(err)) markFirestoreQuotaPaused(err);
          console.warn(`Attendance day delete (${dk}) warning:`, err);
          return false;
        }),
      ATTENDANCE_WRITE_TIMEOUT_MS,
      false
    );
  });

  if (Object.keys(legacyScanDeletes).length > 0) {
    const legacyDocRef = doc(db, 'schools', npsn, 'bundled', IMMUTABLE_BUNDLE_IDS.ATTENDANCE);
    tasks.push(
      withAttendanceTimeout(
        setDoc(
          legacyDocRef,
          {
            bundleId: IMMUTABLE_BUNDLE_IDS.ATTENDANCE,
            npsn,
            scanByDate: legacyScanDeletes,
            scanUpdatedAt: Date.now(),
            updatedAt: Date.now(),
            serverTime: serverTimestamp(),
          },
          { merge: true }
        )
          .then(() => true)
          .catch((err) => {
            if (isQuotaExhaustedError(err)) markFirestoreQuotaPaused(err);
            return false;
          }),
        ATTENDANCE_WRITE_TIMEOUT_MS,
        false
      )
    );
  }

  const results = await Promise.all(tasks);
  const ok = results.every(Boolean);
  if (ok) {
    removePendingAttendanceDeletes(uniqueIds);
  }
  return ok;
}

// Coalesce rapid sequential QR / face scans into 1 compact Firestore write
let singleScanBuffer: AttendanceRecordItem[] = [];
let singleScanTimer: ReturnType<typeof setTimeout> | null = null;
let singleScanWaiters: Array<(ok: boolean) => void> = [];

async function flushCoalescedSingleScans(): Promise<void> {
  const batchToWrite = singleScanBuffer;
  const waiters = singleScanWaiters;
  singleScanBuffer = [];
  singleScanWaiters = [];
  singleScanTimer = null;

  if (batchToWrite.length === 0) {
    waiters.forEach((resolve) => resolve(true));
    return;
  }

  let ok = false;
  try {
    ok = await commitAttendanceUpsertToBundle(batchToWrite);
    notifyCloudSyncState(ok ? 'connected' : 'offline');
  } catch (err) {
    if (isQuotaExhaustedError(err)) markFirestoreQuotaPaused(err);
    else notifyCloudSyncState('offline');
    ok = false;
  }
  waiters.forEach((resolve) => resolve(ok));
}

/**
 * Menyimpan satu catatan kehadiran siswa ke dokumen harian kompak (`bundled/attendance_day_{date}`)
 * dengan penggabungan singkat (800ms) agar antrean scan berurutan hemat kuota dan sinkron lintas perangkat.
 */
export async function saveSingleAttendanceToFirestore(
  record: AttendanceRecordItem
): Promise<boolean> {
  guardReadOnlyFirestore('Simpan Kehadiran');
  const docId = record.id || `${record.date}_${record.studentId}`;
  const cleanRecord: AttendanceRecordItem = {
    ...record,
    id: docId,
    updatedAt: record.updatedAt || new Date().toISOString(),
  };

  safeSetLocalStorage('sekolahku_attendance_seeded', 'true');
  enqueuePendingAttendanceUpserts([cleanRecord]);
  if (isFirestoreQuotaPaused()) {
    notifyCloudSyncState('offline');
    return false;
  }
  notifyCloudSyncState('syncing');

  return new Promise<boolean>((resolve) => {
    const idx = singleScanBuffer.findIndex((r) => (r.id || `${r.date}_${r.studentId}`) === docId);
    if (idx >= 0) {
      singleScanBuffer[idx] = cleanRecord;
    } else {
      singleScanBuffer.push(cleanRecord);
    }
    singleScanWaiters.push(resolve);
    if (singleScanTimer) {
      clearTimeout(singleScanTimer);
    }
    singleScanTimer = setTimeout(() => {
      void flushCoalescedSingleScans();
    }, SINGLE_SCAN_COALESCE_MS);
  });
}

/**
 * Menyimpan banyak catatan kehadiran sekaligus ke dokumen harian kompak (1 write per tanggal)
 */
export async function saveBatchAttendanceToFirestore(
  records: AttendanceRecordItem[]
): Promise<boolean> {
  guardReadOnlyFirestore('Simpan Batch Kehadiran');
  safeSetLocalStorage('sekolahku_attendance_seeded', 'true');
  if (isEmptyCorePayload(records)) {
    console.warn('[Write-Guard] saveBatchAttendanceToFirestore diblokir karena daftar kehadiran kosong.');
    return false;
  }

  const nowIso = new Date().toISOString();
  const normalized = records.map((rec) => {
    const docId = rec.id || `${rec.date}_${rec.studentId}`;
    return {
      ...rec,
      id: docId,
      updatedAt: rec.updatedAt || nowIso,
    };
  });

  enqueuePendingAttendanceUpserts(normalized);
  notifyCloudSyncState('syncing');

  try {
    const ok = await commitAttendanceUpsertToBundle(normalized);
    if (ok) {
      notifyCloudSyncState('connected');
    } else {
      notifyCloudSyncState('offline');
    }
    return ok;
  } catch (error) {
    notifyCloudSyncState('offline');
    console.warn('Gagal menyimpan batch kehadiran ke Firestore:', error);
    return false;
  }
}

/**
 * Menghapus beberapa catatan kehadiran dari dokumen harian (dan arsip lama bila ada)
 */
export async function deleteAttendanceRecordsFromFirestore(
  recordIds: string[]
): Promise<boolean> {
  guardReadOnlyFirestore('Hapus Data Kehadiran');
  safeSetLocalStorage('sekolahku_attendance_seeded', 'true');
  if (!recordIds || recordIds.length === 0) return true;

  enqueuePendingAttendanceDeletes(recordIds);
  try {
    return await commitAttendanceDeleteToBundle(recordIds);
  } catch (error) {
    console.warn('Gagal menghapus data kehadiran dari Firestore:', error);
    return false;
  }
}

let isFlushingAttendance = false;
export async function flushPendingAttendanceToFirestore(): Promise<number> {
  if (isCurrentSessionReadOnly() || isFlushingAttendance || isFirestoreQuotaPaused()) return 0;
  const upserts = Object.values(getPendingAttendanceUpsertsMap());
  const deletes = getPendingAttendanceDeleteIds();
  if (upserts.length === 0 && deletes.length === 0) return 0;

  isFlushingAttendance = true;
  let flushedCount = 0;
  try {
    if (deletes.length > 0) {
      const delOk = await commitAttendanceDeleteToBundle(deletes);
      if (delOk) flushedCount += deletes.length;
    }
    if (upserts.length > 0) {
      const upOk = await commitAttendanceUpsertToBundle(upserts);
      if (upOk) flushedCount += upserts.length;
    }
  } finally {
    isFlushingAttendance = false;
  }
  return flushedCount;
}

/**
 * Mengganti riwayat kehadiran saat Restore Backup (menulis ke dokumen harian kompak, menjaga manualByTerm)
 */
export async function replaceAttendanceInFirestore(
  records: AttendanceRecordItem[]
): Promise<boolean> {
  guardReadOnlyFirestore('Sinkronisasi Koleksi Kehadiran');
  if (isEmptyCorePayload(records)) {
    console.warn('[Write-Guard] replaceAttendanceInFirestore diblokir agar tidak menghapus seluruh riwayat kehadiran di Cloud.');
    return false;
  }
  if (isFirestoreQuotaPaused()) {
    notifyCloudSyncState('offline');
    return false;
  }
  notifyCloudSyncState('syncing');
  try {
    const npsn = resolveTenantNpsn();
    localStorage.removeItem(PENDING_ATTENDANCE_UPSERTS_KEY);
    localStorage.removeItem(PENDING_ATTENDANCE_DELETES_KEY);

    const normalized = records.map((rec) => ({
      ...rec,
      id: rec.id || `${rec.date}_${rec.studentId}`,
      updatedAt: rec.updatedAt || new Date().toISOString(),
    }));

    const existingDaysSnap = await getDocs(
      query(
        collection(db, 'schools', npsn, 'bundled'),
        where('bundleType', '==', 'attendance_day'),
        limit(400)
      )
    );
    const byDate = groupPackedScansByDate(normalized);
    const targetBundleIds = new Set(Object.keys(byDate).map((dk) => getAttendanceDayBundleId(dk)));

    const staleIds: string[] = [];
    existingDaysSnap.forEach((d) => {
      if (!targetBundleIds.has(d.id)) {
        staleIds.push(d.id);
      }
    });
    if (staleIds.length > 0) {
      for (let i = 0; i < staleIds.length; i += 350) {
        if (isFirestoreQuotaPaused()) return false;
        const batch = writeBatch(db);
        staleIds.slice(i, i + 350).forEach((id) => {
          batch.delete(doc(db, 'schools', npsn, 'bundled', id));
        });
        await batch.commit();
      }
    }

    const ok = await commitAttendanceUpsertToBundle(normalized);

    // Kosongkan scanByDate lama pada bundled/attendance (sambil tetap menjaga manualByTerm!)
    if (legacyBundleDateKeys.size > 0) {
      const existingBundle = await readBundledDocOnce<Record<string, any>>(
        IMMUTABLE_BUNDLE_IDS.ATTENDANCE,
        npsn
      );
      if (existingBundle?.scanByDate) {
        const preservedManualByTerm =
          existingBundle?.manualByTerm && typeof existingBundle.manualByTerm === 'object'
            ? existingBundle.manualByTerm
            : undefined;
        await setDoc(
          doc(db, 'schools', npsn, 'bundled', IMMUTABLE_BUNDLE_IDS.ATTENDANCE),
          stripUndefinedDeep({
            bundleId: IMMUTABLE_BUNDLE_IDS.ATTENDANCE,
            npsn,
            scanByDate: {},
            ...(preservedManualByTerm ? { manualByTerm: preservedManualByTerm } : {}),
            scanUpdatedAt: Date.now(),
            updatedAt: Date.now(),
            serverTime: serverTimestamp(),
          }),
          { merge: false }
        );
        legacyBundleDateKeys.clear();
      }
    }

    safeSetLocalStorage('sekolahku_attendance_seeded', 'true');
    notifyCloudSyncState(ok ? 'connected' : 'offline');
    return ok;
  } catch (error) {
    if (isQuotaExhaustedError(error)) {
      markFirestoreQuotaPaused(error);
      return false;
    }
    notifyCloudSyncState('offline');
    console.error('Gagal mengganti koleksi kehadiran di Firestore:', error);
    throw error;
  }
}

export async function fetchAttendanceFromFirestore(): Promise<Record<string, AttendanceRecordItem>> {
  const npsn = resolveTenantNpsn();
  try {
    const [bundled, dailySnap] = await Promise.all([
      readBundledDocOnce<Record<string, any>>(IMMUTABLE_BUNDLE_IDS.ATTENDANCE, npsn),
      getDocs(
        query(
          collection(db, 'schools', npsn, 'bundled'),
          where('bundleType', '==', 'attendance_day'),
          limit(400)
        )
      ).catch(() => null),
    ]);

    const combinedMap: Record<string, AttendanceRecordItem> = {};
    let hasBundledOrDaily = false;

    if (bundled && bundled.scanByDate && typeof bundled.scanByDate === 'object') {
      hasBundledOrDaily = true;
      Object.assign(combinedMap, extractAttendanceMapFromScanByDate(bundled.scanByDate));
    }

    if (dailySnap && !dailySnap.empty) {
      hasBundledOrDaily = true;
      dailySnap.forEach((docSnap) => {
        const d = docSnap.data() as Record<string, any>;
        const dk = String(d?.dateKey || docSnap.id.replace(ATTENDANCE_DAY_PREFIX, '')).trim();
        if (dk && d?.students && typeof d.students === 'object') {
          Object.assign(combinedMap, extractAttendanceMapFromStudentsBucket(dk, d.students));
        }
      });
    }

    if (hasBundledOrDaily) {
      return applyPendingAttendanceOverlay(combinedMap);
    }

    // Migrasi sekali pakai hanya jika belum ada bundled/attendance maupun attendance_day_*
    const colRef = tenantCollection(ATTENDANCE_COLLECTION, npsn);
    const snapshot = await getDocs(query(colRef, limit(1200)));
    const map: Record<string, AttendanceRecordItem> = {};
    const list: AttendanceRecordItem[] = [];
    snapshot.forEach((docSnap) => {
      const data = docSnap.data() as AttendanceRecordItem;
      const key = data.date && data.studentId ? `${data.date}_${data.studentId}` : docSnap.id;
      const item: AttendanceRecordItem = {
        id: docSnap.id,
        studentId: data.studentId,
        date: data.date,
        status: data.status,
        time: data.time || '07:00',
        ...(data.updatedAt ? { updatedAt: data.updatedAt } : {}),
      };
      map[key] = item;
      list.push(item);
    });

    if (list.length > 0 && !isCurrentSessionReadOnly()) {
      void commitAttendanceUpsertToBundle(list);
    }
    return applyPendingAttendanceOverlay(map);
  } catch (error) {
    console.error('Gagal mengambil data kehadiran dari Firestore:', error);
    return applyPendingAttendanceOverlay({});
  }
}

/**
 * Realtime listener gabungan untuk arsip lama (`bundled/attendance`) + dokumen harian kompak (`attendance_day_*`)
 * sehingga scan antarperangkat langsung sinkron real-time dengan biaya tulis ~1-20 unit saja.
 */
export function subscribeToAttendanceCollection(
  onUpdate: (
    records: Record<string, AttendanceRecordItem>,
    meta?: { empty: boolean; fromCache: boolean }
  ) => void,
  onError?: (err: any) => void
): () => void {
  const npsn = resolveTenantNpsn();
  let checkedLegacy = false;
  let legacyMap: Record<string, AttendanceRecordItem> = {};
  let dailyMap: Record<string, AttendanceRecordItem> = {};
  let hasLegacyScanBucket = false;
  let hasDailyDocs = false;
  let lastFromCache = false;

  const emitCombined = (fromCache: boolean) => {
    lastFromCache = fromCache;
    if (!hasLegacyScanBucket && !hasDailyDocs) return;
    const baseMap = { ...legacyMap, ...dailyMap };
    const overlaid = applyPendingAttendanceOverlay(baseMap);
    const isEmpty = Object.keys(overlaid).length === 0;
    if (!isEmpty || !fromCache) {
      saveStoredAttendance(overlaid);
    }
    onUpdate(overlaid, { empty: isEmpty, fromCache });
  };

  let cancelled = false;
  if (isFirestoreQuotaPaused()) return () => {};

  const bundleRef = doc(db, 'schools', npsn, 'bundled', IMMUTABLE_BUNDLE_IDS.ATTENDANCE);
  const dailyQuery = query(
    collection(db, 'schools', npsn, 'bundled'),
    where('bundleType', '==', 'attendance_day'),
    limit(400)
  );

  void Promise.all([
    getDoc(bundleRef).catch((error) => {
      if (isQuotaExhaustedError(error)) markFirestoreQuotaPaused(error);
      const msg = String((error as any)?.message || error).toLowerCase();
      if (msg.includes('offline') || msg.includes('client is offline')) {
        notifyCloudSyncState('offline');
      } else {
        console.warn('Fetch bundled attendance info:', error);
      }
      if (onError) onError(error);
      return null;
    }),
    getDocs(dailyQuery).catch((error) => {
      console.warn('Attendance daily fetch warning:', error);
      return null;
    }),
  ]).then(async ([bundleSnap, dailySnap]) => {
    if (cancelled) return;
    let combinedFromCache = true;

    if (bundleSnap) {
      const fromCache = Boolean(bundleSnap.metadata?.fromCache);
      combinedFromCache = combinedFromCache && fromCache;
      if (!fromCache && bundleSnap.exists()) recordFirestoreReads(1);
      const data = bundleSnap.exists() ? (bundleSnap.data() as Record<string, any>) : null;
      if (data && data.scanByDate && typeof data.scanByDate === 'object') {
        hasLegacyScanBucket = true;
        legacyBundleDateKeys.clear();
        legacyMap = extractAttendanceMapFromScanByDate(data.scanByDate);
      }
    }

    if (dailySnap) {
      const fromCache = Boolean(dailySnap.metadata?.fromCache);
      combinedFromCache = combinedFromCache && fromCache;
      if (!fromCache && dailySnap.size > 0) recordFirestoreReads(dailySnap.size);
      const nextDaily: Record<string, AttendanceRecordItem> = {};
      dailySnap.forEach((docSnap) => {
        const d = docSnap.data() as Record<string, any>;
        const dk = String(d?.dateKey || docSnap.id.replace(ATTENDANCE_DAY_PREFIX, '')).trim();
        if (dk && d?.students && typeof d.students === 'object') {
          Object.assign(nextDaily, extractAttendanceMapFromStudentsBucket(dk, d.students));
        }
      });
      dailyMap = nextDaily;
      if (!dailySnap.empty) hasDailyDocs = true;
    }

    if (!hasDailyDocs && !hasLegacyScanBucket && !checkedLegacy && !combinedFromCache) {
      checkedLegacy = true;
      try {
        const legacySnap = await getDocs(query(tenantCollection(ATTENDANCE_COLLECTION, npsn), limit(1200)));
        if (cancelled) return;
        if (!legacySnap.empty) {
          const colMap: Record<string, AttendanceRecordItem> = {};
          const colArr: AttendanceRecordItem[] = [];
          legacySnap.forEach((docSnap) => {
            const d = docSnap.data() as AttendanceRecordItem;
            const key = d.date && d.studentId ? `${d.date}_${d.studentId}` : docSnap.id;
            const rec: AttendanceRecordItem = {
              id: docSnap.id,
              studentId: d.studentId,
              date: d.date,
              status: d.status,
              time: d.time || '07:00',
              ...(d.updatedAt ? { updatedAt: d.updatedAt } : {}),
            };
            colMap[key] = rec;
            colArr.push(rec);
          });
          legacyMap = colMap;
          hasLegacyScanBucket = true;
          if (colArr.length > 0 && !isCurrentSessionReadOnly()) {
            void commitAttendanceUpsertToBundle(colArr);
          }
        }
      } catch {
        // ignore fallback read error
      }
    }

    emitCombined(combinedFromCache);
  });

  return () => {
    cancelled = true;
  };
}

/**
 * Mengambil absensi 1 tanggal spesifik (hemat kuota read untuk Smart Polling layar Absensi).
 */
export async function fetchAttendanceByDate(
  dateKey: string
): Promise<Record<string, AttendanceRecordItem>> {
  const cleanDate = String(dateKey || '').trim();
  if (!cleanDate || isFirestoreQuotaPaused()) return {};
  const npsn = resolveTenantNpsn();
  try {
    const dayRef = doc(db, 'schools', npsn, 'bundled', `${ATTENDANCE_DAY_PREFIX}${cleanDate}`);
    const snap = await getDoc(dayRef);
    if (!snap.metadata?.fromCache && snap.exists()) {
      recordFirestoreReads(1);
    }
    if (snap.exists()) {
      const d = snap.data() as Record<string, any>;
      if (d?.students && typeof d.students === 'object') {
        return extractAttendanceMapFromStudentsBucket(cleanDate, d.students);
      }
    }
    // Fallback query ketat where('date', '==', cleanDate)
    const legacySnap = await getDocs(
      query(tenantCollection(ATTENDANCE_COLLECTION, npsn), where('date', '==', cleanDate))
    );
    if (!legacySnap.metadata?.fromCache && legacySnap.size > 0) {
      recordFirestoreReads(legacySnap.size);
    }
    const result: Record<string, AttendanceRecordItem> = {};
    legacySnap.forEach((docSnap) => {
      const d = docSnap.data() as AttendanceRecordItem;
      const key = d.date && d.studentId ? `${d.date}_${d.studentId}` : docSnap.id;
      result[key] = {
        id: docSnap.id,
        studentId: d.studentId,
        date: d.date || cleanDate,
        status: d.status,
        time: d.time || '07:00',
        ...(d.updatedAt ? { updatedAt: d.updatedAt } : {}),
      };
    });
    return result;
  } catch (err) {
    if (isQuotaExhaustedError(err)) markFirestoreQuotaPaused(err);
    console.warn('fetchAttendanceByDate warning:', err);
    return {};
  }
}

/**
 * Menyimpan Kaldik langsung ke dokumen dedicated schools/{npsn}/settings/kaldik_days
 */
export async function saveKaldikToFirestore(days: KaldikDay[]): Promise<boolean> {
  guardReadOnlyFirestore('Simpan Kalender Pendidikan');
  if (isFirestoreQuotaPaused()) return false;
  try {
    const docRef = tenantDoc(KALDIK_DOC_COLLECTION, KALDIK_DOC_ID);
    await setDoc(
      docRef,
      {
        days,
        updatedAt: new Date().toISOString(),
        serverTime: serverTimestamp(),
      },
      { merge: true }
    );
    return true;
  } catch (error) {
    if (isQuotaExhaustedError(error)) markFirestoreQuotaPaused(error);
    console.error('Gagal menyimpan kaldik ke Firestore:', error);
    return false;
  }
}

export async function fetchKaldikFromFirestore(): Promise<KaldikDay[] | null> {
  try {
    const docRef = tenantDoc(KALDIK_DOC_COLLECTION, KALDIK_DOC_ID);
    const snap = await getDoc(docRef);
    if (!snap.metadata?.fromCache) recordFirestoreReads(1);
    if (snap.exists()) {
      const data = snap.data() as { days?: KaldikDay[] };
      if (Array.isArray(data.days)) return data.days;
    }
    const legacySnap = await getDoc(doc(db, KALDIK_DOC_COLLECTION, KALDIK_DOC_ID));
    if (!legacySnap.metadata?.fromCache) recordFirestoreReads(1);
    if (legacySnap.exists()) {
      const data = legacySnap.data() as { days?: KaldikDay[] };
      if (Array.isArray(data.days)) return data.days;
    }
    return null;
  } catch {
    return null;
  }
}

export function subscribeToKaldikDoc(
  onUpdate: (days: KaldikDay[]) => void
): () => void {
  let cancelled = false;
  if (isFirestoreQuotaPaused()) return () => {};
  void getDoc(tenantDoc(KALDIK_DOC_COLLECTION, KALDIK_DOC_ID))
    .then((snap) => {
      if (cancelled) return;
      if (!snap.metadata?.fromCache && snap.exists()) recordFirestoreReads(1);
      if (snap.exists()) {
        const data = snap.data() as { days?: KaldikDay[] };
        if (Array.isArray(data.days)) {
          onUpdate(data.days);
        }
      }
    })
    .catch((err) => {
      if (!cancelled) console.warn('Kaldik fetch warning:', err);
    });
  return () => {
    cancelled = true;
  };
}
