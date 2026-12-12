import {
  collection,
  doc,
  writeBatch,
  onSnapshot,
  setDoc,
  serverTimestamp,
  getDoc,
  getDocs,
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
  safeMergeBundledField,
  safeWriteBundledDoc,
  sanitizeBundleSegment,
} from './immutableStorage';

export const ATTENDANCE_COLLECTION = 'attendance';
export const KALDIK_DOC_COLLECTION = 'settings';
export const KALDIK_DOC_ID = 'kaldik_days';

const PENDING_ATTENDANCE_UPSERTS_KEY = 'sekolahku_pending_attendance_upserts_v1';
const PENDING_ATTENDANCE_DELETES_KEY = 'sekolahku_pending_attendance_deletes_v1';
const ATTENDANCE_WRITE_TIMEOUT_MS = 5000;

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

async function commitAttendanceUpsertChunks(records: AttendanceRecordItem[]): Promise<boolean> {
  if (!records || records.length === 0) return true;
  if (isFirestoreQuotaPaused()) return false;
  const CHUNK_SIZE = 350;
  const chunks: AttendanceRecordItem[][] = [];
  for (let i = 0; i < records.length; i += CHUNK_SIZE) {
    chunks.push(records.slice(i, i + CHUNK_SIZE));
  }

  let allSucceeded = true;
  const nowIso = new Date().toISOString();

  for (let i = 0; i < chunks.length; i += 3) {
    if (isFirestoreQuotaPaused()) {
      allSucceeded = false;
      break;
    }
    const group = chunks.slice(i, i + 3);
    const results = await Promise.all(
      group.map(async (chunk) => {
        const batch = writeBatch(db);
        chunk.forEach((rec) => {
          const docId = rec.id || `${rec.date}_${rec.studentId}`;
          const docRef = tenantDoc(ATTENDANCE_COLLECTION, docId);
          batch.set(
            docRef,
            {
              ...rec,
              id: docId,
              updatedAt: rec.updatedAt || nowIso,
              serverTime: serverTimestamp(),
            },
            { merge: true }
          );
        });
        const ok = await withAttendanceTimeout(
          batch.commit().then(() => true).catch((err) => {
            if (isQuotaExhaustedError(err)) markFirestoreQuotaPaused(err);
            console.warn('Attendance batch commit warning:', err);
            return false;
          }),
          ATTENDANCE_WRITE_TIMEOUT_MS,
          false
        );
        if (ok) {
          removePendingAttendanceUpserts(
            chunk.flatMap((r) => [r.id || `${r.date}_${r.studentId}`, `${r.date}_${r.studentId}`])
          );
        }
        return ok;
      })
    );
    if (results.some((r) => !r)) {
      allSucceeded = false;
    }
  }
  return allSucceeded;
}

async function commitAttendanceDeleteChunks(recordIds: string[]): Promise<boolean> {
  if (!recordIds || recordIds.length === 0) return true;
  if (isFirestoreQuotaPaused()) return false;
  const uniqueIds = Array.from(new Set(recordIds.filter(Boolean)));
  const CHUNK_SIZE = 350;
  const chunks: string[][] = [];
  for (let i = 0; i < uniqueIds.length; i += CHUNK_SIZE) {
    chunks.push(uniqueIds.slice(i, i + CHUNK_SIZE));
  }

  let allSucceeded = true;
  for (let i = 0; i < chunks.length; i += 3) {
    if (isFirestoreQuotaPaused()) {
      allSucceeded = false;
      break;
    }
    const group = chunks.slice(i, i + 3);
    const results = await Promise.all(
      group.map(async (chunk) => {
        const batch = writeBatch(db);
        chunk.forEach((id) => batch.delete(tenantDoc(ATTENDANCE_COLLECTION, id)));
        const ok = await withAttendanceTimeout(
          batch.commit().then(() => true).catch((err) => {
            if (isQuotaExhaustedError(err)) markFirestoreQuotaPaused(err);
            console.warn('Attendance batch delete warning:', err);
            return false;
          }),
          ATTENDANCE_WRITE_TIMEOUT_MS,
          false
        );
        if (ok) {
          removePendingAttendanceDeletes(chunk);
        }
        return ok;
      })
    );
    if (results.some((r) => !r)) {
      allSucceeded = false;
    }
  }
  return allSucceeded;
}

/**
 * Menyimpan satu catatan kehadiran siswa secara langsung ke koleksi 'attendance' di Firestore
 * dengan pengaman antrean lokal agar tidak hilang jika koneksi melambat / offline.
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
    const docRef = tenantDoc(ATTENDANCE_COLLECTION, docId);
    const ok = await withAttendanceTimeout(
      setDoc(
        docRef,
        {
          ...cleanRecord,
          serverTime: serverTimestamp(),
        },
        { merge: true }
      )
        .then(() => true)
        .catch((err) => {
          if (isQuotaExhaustedError(err)) markFirestoreQuotaPaused(err);
          console.warn('Gagal menyimpan kehadiran siswa ke Firestore:', err);
          return false;
        }),
      ATTENDANCE_WRITE_TIMEOUT_MS,
      false
    );
    if (ok) {
      removePendingAttendanceUpserts([docId, `${cleanRecord.date}_${cleanRecord.studentId}`]);
      if (cleanRecord.date && cleanRecord.studentId && !isFirestoreQuotaPaused()) {
        void safeMergeBundledField({
          bundleId: IMMUTABLE_BUNDLE_IDS.ATTENDANCE,
          rootField: 'scanByDate',
          entryKey: cleanRecord.date,
          entryValue: {
            [sanitizeBundleSegment(cleanRecord.studentId)]: {
              s: cleanRecord.status,
              t: cleanRecord.time || '07:00',
            },
          },
        });
      }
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
 * Menyimpan banyak catatan kehadiran sekaligus menggunakan writeBatch (Tandai Semua Hadir / seed)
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
    const ok = await commitAttendanceUpsertChunks(normalized);
    if (ok) {
      const scanByDate: Record<string, Record<string, { s: string; t: string }>> = {};
      normalized.slice(-150).forEach((rec) => {
        if (!rec.date || !rec.studentId) return;
        const dk = sanitizeBundleSegment(rec.date);
        const sk = sanitizeBundleSegment(rec.studentId);
        if (!scanByDate[dk]) scanByDate[dk] = {};
        scanByDate[dk][sk] = { s: rec.status, t: rec.time || '07:00' };
      });
      if (Object.keys(scanByDate).length > 0) {
        void safeWriteBundledDoc({
          bundleId: IMMUTABLE_BUNDLE_IDS.ATTENDANCE,
          payload: { scanByDate },
          merge: true,
        });
      }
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
 * Menghapus beberapa catatan kehadiran dari Firestore (reset harian / reset bulanan)
 */
export async function deleteAttendanceRecordsFromFirestore(
  recordIds: string[]
): Promise<boolean> {
  guardReadOnlyFirestore('Hapus Data Kehadiran');
  safeSetLocalStorage('sekolahku_attendance_seeded', 'true');
  if (!recordIds || recordIds.length === 0) return true;

  enqueuePendingAttendanceDeletes(recordIds);
  try {
    return await commitAttendanceDeleteChunks(recordIds);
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
      const delOk = await commitAttendanceDeleteChunks(deletes);
      if (delOk) flushedCount += deletes.length;
    }
    if (upserts.length > 0) {
      const upOk = await commitAttendanceUpsertChunks(upserts);
      if (upOk) flushedCount += upserts.length;
    }
  } finally {
    isFlushingAttendance = false;
  }
  return flushedCount;
}

/**
 * Mengganti seluruh koleksi 'attendance' di Firestore agar persis sama dengan cadangan
 * (menghapus dokumen kehadiran usang lalu menulis ulang data cadangan).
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
    localStorage.removeItem(PENDING_ATTENDANCE_UPSERTS_KEY);
    localStorage.removeItem(PENDING_ATTENDANCE_DELETES_KEY);
    const colRef = tenantCollection(ATTENDANCE_COLLECTION);
    const normalized = records.map((rec) => ({
      ...rec,
      id: rec.id || `${rec.date}_${rec.studentId}`,
    }));
    const targetIds = new Set(normalized.map((r) => r.id));

    const existingSnap = await getDocs(colRef);
    const staleIds: string[] = [];
    existingSnap.forEach((docSnap) => {
      if (!targetIds.has(docSnap.id)) {
        staleIds.push(docSnap.id);
      }
    });

    if (staleIds.length > 0) {
      const CHUNK_SIZE = 350;
      for (let i = 0; i < staleIds.length; i += CHUNK_SIZE) {
        if (isFirestoreQuotaPaused()) return false;
        const chunk = staleIds.slice(i, i + CHUNK_SIZE);
        const batch = writeBatch(db);
        chunk.forEach((id) => batch.delete(tenantDoc(ATTENDANCE_COLLECTION, id)));
        await batch.commit();
      }
    }

    const CHUNK_SIZE = 350;
    for (let i = 0; i < normalized.length; i += CHUNK_SIZE) {
      if (isFirestoreQuotaPaused()) return false;
      const chunk = normalized.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);
      chunk.forEach((rec) => {
        const docRef = tenantDoc(ATTENDANCE_COLLECTION, rec.id);
        batch.set(docRef, {
          ...rec,
          updatedAt: rec.updatedAt || new Date().toISOString(),
          serverTime: serverTimestamp(),
        });
      });
      await batch.commit();
    }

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
  try {
    const colRef = tenantCollection(ATTENDANCE_COLLECTION);
    let snapshot = await getDocs(colRef);
    if (snapshot.empty) {
      snapshot = await getDocs(collection(db, ATTENDANCE_COLLECTION));
    }
    const map: Record<string, AttendanceRecordItem> = {};
    snapshot.forEach((docSnap) => {
      const data = docSnap.data() as AttendanceRecordItem;
      const key = data.date && data.studentId ? `${data.date}_${data.studentId}` : docSnap.id;
      map[key] = {
        id: docSnap.id,
        studentId: data.studentId,
        date: data.date,
        status: data.status,
        time: data.time || '07:00',
        ...(data.updatedAt ? { updatedAt: data.updatedAt } : {}),
      };
    });
    return applyPendingAttendanceOverlay(map);
  } catch (error) {
    console.error('Gagal mengambil data kehadiran dari Firestore:', error);
    return applyPendingAttendanceOverlay({});
  }
}

/**
 * Realtime listener onSnapshot untuk koleksi 'attendance' di Firestore (schools/{npsn}/attendance)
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
    const colRef = tenantCollection(ATTENDANCE_COLLECTION, npsn);
    const unsubscribe = onSnapshot(
      colRef,
      (snapshot) => {
        const map: Record<string, AttendanceRecordItem> = {};
        snapshot.forEach((docSnap) => {
          const data = docSnap.data() as AttendanceRecordItem;
          const key = data.date && data.studentId ? `${data.date}_${data.studentId}` : docSnap.id;
          map[key] = {
            id: docSnap.id,
            studentId: data.studentId,
            date: data.date,
            status: data.status,
            time: data.time || '07:00',
            ...(data.updatedAt ? { updatedAt: data.updatedAt } : {}),
          };
        });

        if (Object.keys(map).length === 0 && !checkedLegacy && !snapshot.metadata?.fromCache) {
          checkedLegacy = true;
          void getDocs(collection(db, ATTENDANCE_COLLECTION))
            .then((legacySnap) => {
              if (legacySnap.empty) {
                const overlaid = applyPendingAttendanceOverlay({});
                onUpdate(overlaid, { empty: Object.keys(overlaid).length === 0, fromCache: false });
                return;
              }
              const legacyMap: Record<string, AttendanceRecordItem> = {};
              const legacyArr: AttendanceRecordItem[] = [];
              legacySnap.forEach((docSnap) => {
                const data = docSnap.data() as AttendanceRecordItem;
                const key = data.date && data.studentId ? `${data.date}_${data.studentId}` : docSnap.id;
                const rec: AttendanceRecordItem = {
                  id: docSnap.id,
                  studentId: data.studentId,
                  date: data.date,
                  status: data.status,
                  time: data.time || '07:00',
                  ...(data.updatedAt ? { updatedAt: data.updatedAt } : {}),
                };
                legacyMap[key] = rec;
                legacyArr.push(rec);
              });
              const overlaid = applyPendingAttendanceOverlay(legacyMap);
              saveStoredAttendance(overlaid);
              onUpdate(overlaid, { empty: Object.keys(overlaid).length === 0, fromCache: false });
            })
            .catch(() => {});
          return;
        }

        const overlaid = applyPendingAttendanceOverlay(map);
        const isEmpty = Object.keys(overlaid).length === 0;
        const fromCache = Boolean(snapshot.metadata?.fromCache);
        if (!isEmpty || !fromCache) {
          saveStoredAttendance(overlaid);
        }
        onUpdate(overlaid, { empty: isEmpty, fromCache });
      },
      (error) => {
        console.error('Error listener onSnapshot attendance:', error);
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
