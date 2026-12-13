import {
  doc,
  writeBatch,
  onSnapshot,
  setDoc,
  deleteField,
  serverTimestamp,
  getDoc,
  getDocs,
  query,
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

const PENDING_ATTENDANCE_UPSERTS_KEY = 'sekolahku_pending_attendance_upserts_v1';
const PENDING_ATTENDANCE_DELETES_KEY = 'sekolahku_pending_attendance_deletes_v1';
const ATTENDANCE_WRITE_TIMEOUT_MS = 6000;
const MAX_SCAN_BY_DATE_BYTES = 620 * 1024;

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

function buildSizeSafeScanByDate(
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

  const sortedDatesDesc = Object.keys(byDate).sort((a, b) => b.localeCompare(a));
  const bounded: Record<string, Record<string, PackedScanValue>> = {};
  let approxBytes = 64;
  for (const dk of sortedDatesDesc) {
    const dayStrLen = JSON.stringify(byDate[dk]).length + dk.length + 12;
    if (approxBytes + dayStrLen > MAX_SCAN_BY_DATE_BYTES && Object.keys(bounded).length > 0) {
      break;
    }
    bounded[dk] = byDate[dk];
    approxBytes += dayStrLen;
  }
  return bounded;
}

function extractAttendanceMapFromScanByDate(
  scanByDate: Record<string, Record<string, any>> | undefined | null
): Record<string, AttendanceRecordItem> {
  const map: Record<string, AttendanceRecordItem> = {};
  if (!scanByDate || typeof scanByDate !== 'object') return map;

  Object.entries(scanByDate).forEach(([dateKey, studentsMap]) => {
    if (!studentsMap || typeof studentsMap !== 'object' || Array.isArray(studentsMap)) return;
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

async function commitAttendanceUpsertToBundle(records: AttendanceRecordItem[]): Promise<boolean> {
  if (!records || records.length === 0) return true;
  if (isFirestoreQuotaPaused()) return false;
  const npsn = resolveTenantNpsn();
  const scanByDate = buildSizeSafeScanByDate(records);
  if (Object.keys(scanByDate).length === 0) return true;

  const docRef = doc(db, 'schools', npsn, 'bundled', IMMUTABLE_BUNDLE_IDS.ATTENDANCE);
  const ok = await withAttendanceTimeout(
    setDoc(
      docRef,
      stripUndefinedDeep({
        bundleId: IMMUTABLE_BUNDLE_IDS.ATTENDANCE,
        npsn,
        scanByDate,
        scanUpdatedAt: Date.now(),
        updatedAt: Date.now(),
        serverTime: serverTimestamp(),
      }),
      { merge: true }
    )
      .then(() => true)
      .catch((err) => {
        if (isQuotaExhaustedError(err)) markFirestoreQuotaPaused(err);
        console.warn('Attendance bundle commit warning:', err);
        return false;
      }),
    ATTENDANCE_WRITE_TIMEOUT_MS,
    false
  );

  if (ok) {
    removePendingAttendanceUpserts(
      records.flatMap((r) => [r.id || `${r.date}_${r.studentId}`, `${r.date}_${r.studentId}`])
    );
  }
  return ok;
}

async function commitAttendanceDeleteToBundle(recordIds: string[]): Promise<boolean> {
  if (!recordIds || recordIds.length === 0) return true;
  if (isFirestoreQuotaPaused()) return false;
  const npsn = resolveTenantNpsn();
  const uniqueIds = Array.from(new Set(recordIds.filter(Boolean)));
  const scanDeletes: Record<string, Record<string, any>> = {};
  uniqueIds.forEach((id) => {
    const parsed = parseRecordIdToDateAndStudent(id);
    if (parsed.date && parsed.studentId) {
      const dk = sanitizeBundleSegment(parsed.date);
      const sk = sanitizeBundleSegment(parsed.studentId);
      if (!scanDeletes[dk]) scanDeletes[dk] = {};
      scanDeletes[dk][sk] = deleteField();
    }
  });

  const docRef = doc(db, 'schools', npsn, 'bundled', IMMUTABLE_BUNDLE_IDS.ATTENDANCE);
  const ok = await withAttendanceTimeout(
    setDoc(
      docRef,
      {
        bundleId: IMMUTABLE_BUNDLE_IDS.ATTENDANCE,
        npsn,
        ...(Object.keys(scanDeletes).length > 0 ? { scanByDate: scanDeletes } : {}),
        scanUpdatedAt: Date.now(),
        updatedAt: Date.now(),
        serverTime: serverTimestamp(),
      },
      { merge: true }
    )
      .then(() => true)
      .catch((err) => {
        if (isQuotaExhaustedError(err)) markFirestoreQuotaPaused(err);
        console.warn('Attendance bundle delete warning:', err);
        return false;
      }),
    ATTENDANCE_WRITE_TIMEOUT_MS,
    false
  );

  if (ok) {
    removePendingAttendanceDeletes(uniqueIds);
  }
  return ok;
}

/**
 * Menyimpan satu catatan kehadiran siswa langsung ke dokumen bundled/attendance
 * dengan pengaman antrean lokal agar sinkron realtime hemat kuota di seluruh perangkat.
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

  try {
    const ok = await commitAttendanceUpsertToBundle([cleanRecord]);
    if (ok) {
      notifyCloudSyncState('connected');
    } else {
      notifyCloudSyncState('offline');
    }
    return ok;
  } catch (error) {
    if (isQuotaExhaustedError(error)) markFirestoreQuotaPaused(error);
    else notifyCloudSyncState('offline');
    console.warn('Gagal menyimpan kehadiran siswa ke Firestore:', error);
    return false;
  }
}

/**
 * Menyimpan banyak catatan kehadiran sekaligus ke dokumen bundled/attendance (1 write saja)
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
 * Menghapus beberapa catatan kehadiran dari dokumen bundled/attendance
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
 * Mengganti riwayat kehadiran di bundled/attendance (tetap menjaga manualByTerm!)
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

    const existingBundle = await readBundledDocOnce<Record<string, any>>(
      IMMUTABLE_BUNDLE_IDS.ATTENDANCE,
      npsn
    );
    const preservedManualByTerm =
      existingBundle?.manualByTerm && typeof existingBundle.manualByTerm === 'object'
        ? existingBundle.manualByTerm
        : undefined;

    const scanByDate = buildSizeSafeScanByDate(normalized);
    await setDoc(
      doc(db, 'schools', npsn, 'bundled', IMMUTABLE_BUNDLE_IDS.ATTENDANCE),
      stripUndefinedDeep({
        bundleId: IMMUTABLE_BUNDLE_IDS.ATTENDANCE,
        npsn,
        scanByDate,
        ...(preservedManualByTerm ? { manualByTerm: preservedManualByTerm } : {}),
        scanUpdatedAt: Date.now(),
        updatedAt: Date.now(),
        serverTime: serverTimestamp(),
      }),
      { merge: false }
    );

    safeSetLocalStorage('sekolahku_attendance_seeded', 'true');
    notifyCloudSyncState('connected');
    return true;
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
    // 1. Hemat kuota: baca 1 dokumen bundled/attendance terlebih dahulu
    const bundled = await readBundledDocOnce<Record<string, any>>(
      IMMUTABLE_BUNDLE_IDS.ATTENDANCE,
      npsn
    );
    if (bundled && bundled.scanByDate && typeof bundled.scanByDate === 'object') {
      const map = extractAttendanceMapFromScanByDate(bundled.scanByDate);
      return applyPendingAttendanceOverlay(map);
    }

    // 2. Migrasi sekali pakai hanya jika bundled/attendance.scanByDate belum tersedia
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

    if (list.length > 0) {
      void commitAttendanceUpsertToBundle(list);
    }
    return applyPendingAttendanceOverlay(map);
  } catch (error) {
    console.error('Gagal mengambil data kehadiran dari Firestore:', error);
    return applyPendingAttendanceOverlay({});
  }
}

/**
 * Realtime listener onSnapshot untuk 1 dokumen tunggal schools/{npsn}/bundled/attendance
 * sehingga seluruh perangkat menerima perubahan presensi instan tanpa memindai koleksi attendance.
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

  try {
    const bundleRef = doc(db, 'schools', npsn, 'bundled', IMMUTABLE_BUNDLE_IDS.ATTENDANCE);
    const unsubscribe = onSnapshot(
      bundleRef,
      (snap) => {
        const fromCache = Boolean(snap.metadata?.fromCache);
        const data = snap.exists() ? (snap.data() as Record<string, any>) : null;
        const hasScanBucket =
          Boolean(data) && data!.scanByDate && typeof data!.scanByDate === 'object';

        if (!hasScanBucket && !fromCache && !checkedLegacy) {
          checkedLegacy = true;
          void getDocs(query(tenantCollection(ATTENDANCE_COLLECTION, npsn), limit(1200)))
            .then((legacySnap) => {
              if (legacySnap.empty) {
                const overlaid = applyPendingAttendanceOverlay({});
                onUpdate(overlaid, { empty: Object.keys(overlaid).length === 0, fromCache: false });
                return;
              }
              const legacyMap: Record<string, AttendanceRecordItem> = {};
              const legacyArr: AttendanceRecordItem[] = [];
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
                legacyMap[key] = rec;
                legacyArr.push(rec);
              });
              const overlaid = applyPendingAttendanceOverlay(legacyMap);
              saveStoredAttendance(overlaid);
              onUpdate(overlaid, { empty: Object.keys(overlaid).length === 0, fromCache: false });
              if (legacyArr.length > 0) {
                void commitAttendanceUpsertToBundle(legacyArr);
              }
            })
            .catch(() => {});
          return;
        }

        if (!hasScanBucket) {
          // Dokumen hanya berisi manualByTerm (atau masih cache kosong), jangan hapus data scan lokal
          return;
        }

        const baseMap = extractAttendanceMapFromScanByDate(data!.scanByDate);
        const overlaid = applyPendingAttendanceOverlay(baseMap);
        const isEmpty = Object.keys(overlaid).length === 0;
        if (!isEmpty || !fromCache) {
          saveStoredAttendance(overlaid);
        }
        onUpdate(overlaid, { empty: isEmpty, fromCache });
      },
      (error) => {
        console.error('Error listener onSnapshot bundled attendance:', error);
        if (onError) onError(error);
      }
    );
    return unsubscribe;
  } catch (e) {
    console.error('Gagal mendaftarkan listener attendance:', e);
    return () => {};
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
    if (snap.exists()) {
      const data = snap.data() as { days?: KaldikDay[] };
      if (Array.isArray(data.days)) return data.days;
    }
    const legacySnap = await getDoc(doc(db, KALDIK_DOC_COLLECTION, KALDIK_DOC_ID));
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
  try {
    const docRef = tenantDoc(KALDIK_DOC_COLLECTION, KALDIK_DOC_ID);
    return onSnapshot(
      docRef,
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as { days?: KaldikDay[] };
          if (Array.isArray(data.days)) {
            onUpdate(data.days);
          }
        }
      },
      (err) => {
        console.warn('Kaldik listener warning:', err);
      }
    );
  } catch {
    return () => {};
  }
}
