import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  db,
  enqueueOutboxWrite,
  formatFirebaseTechnicalError,
  guardReadOnlyFirestore,
  isFirestoreQuotaPaused,
  isPermissionDeniedError,
  isQuotaExhaustedError,
  logFirestoreError,
  markFirestoreQuotaPaused,
  notifyCloudSyncState,
  OperationType,
  resolveTenantNpsn,
  sanitizeForFirestore,
  tenantCollection,
  withFirestoreWriteTimeout,
} from './firebase';
import { recordFirestoreReads } from './firestoreQuotaTracker';
import {
  DEFAULT_MASTER_CACHE_TTL_MS,
  isCloudFetchFresh,
  markCloudFetchFresh,
} from './firestoreCacheTtl';
import { Student } from '../types';
import { getStoredStudents, saveStoredStudents } from './storage';
import {
  IMMUTABLE_BUNDLE_IDS,
  IMMUTABLE_LOCAL_KEYS,
  isDeletingRef,
  isEmptyCorePayload,
  makeSafeDocKey,
  readBundledDocOnce,
  readLocalJsonWithMigration,
  safeWriteBundledDoc,
  sanitizeBundleSegment,
  writeImmutableLocalJson,
} from './immutableStorage';

export const STUDENTS_COLLECTION = 'students';
const MAX_STUDENT_DOC_BYTES = 850_000;

function parseStudentUpdatedAt(student: Partial<Student> & { updatedAt?: string | number }): number {
  const raw = student?.updatedAt;
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw === 'string' && raw.trim()) {
    const parsed = Date.parse(raw);
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
}

export function dedupeStudentsById(list: Student[]): Student[] {
  if (!Array.isArray(list) || list.length <= 1) return Array.isArray(list) ? list : [];
  const byId = new Map<string, Student>();
  const withoutId: Student[] = [];

  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const id = String(item.id || '').trim();
    if (!id) {
      withoutId.push(item);
      continue;
    }
    const prev = byId.get(id);
    if (!prev) {
      byId.set(id, item);
      continue;
    }
    const prevTs = parseStudentUpdatedAt(prev);
    const nextTs = parseStudentUpdatedAt(item);
    const winner = nextTs >= prevTs ? item : prev;
    const loser = nextTs >= prevTs ? prev : item;
    byId.set(id, {
      ...loser,
      ...winner,
      fotoUrl: winner.fotoUrl || loser.fotoUrl || '',
    });
  }

  return [...byId.values(), ...withoutId];
}

export function sortStudentsAlphabetically(list: Student[]): Student[] {
  return dedupeStudentsById(list).sort((a, b) =>
    (a.nama || '').localeCompare(b.nama || '', 'id', { sensitivity: 'base' })
  );
}

/**
 * Kunci dokumen Data Siswa terpisah per `nisn` (atau `id` siswa jika `nisn` kosong)
 * agar tidak pernah menumpuk ratusan siswa & foto base64 dalam satu dokumen 1 MiB.
 */
export function makeStudentDocId(student: Pick<Student, 'id' | 'nisn'>): string {
  const rawNisn = String(student.nisn || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '');
  if (rawNisn.length >= 4) {
    return makeSafeDocKey(`nisn_${rawNisn}`, 180);
  }
  const rawId = String(student.id || `std_${Date.now()}`).trim();
  return makeSafeDocKey(rawId, 180);
}

function createStudentTechnicalError(err: unknown): Error & { code?: string } {
  const tech = formatFirebaseTechnicalError(err);
  const e = new Error(tech.display) as Error & { code?: string };
  e.code = tech.code;
  return e;
}

function buildSanitizedStudentDocPayload(
  student: Student,
  npsn: string,
  nowIso: string
): { docId: string; payload: Record<string, any> } {
  const studentId =
    student.id ||
    (student.nisn ? `std_${student.nisn.trim()}` : `std_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`);
  const docId = makeStudentDocId({ id: studentId, nisn: student.nisn });
  let candidate = sanitizeForFirestore({
    ...student,
    id: studentId,
    docKey: docId,
    npsn,
    updatedAt: nowIso,
  });

  try {
    if (
      candidate.fotoUrl &&
      typeof candidate.fotoUrl === 'string' &&
      candidate.fotoUrl.startsWith('data:image/') &&
      JSON.stringify(candidate).length > MAX_STUDENT_DOC_BYTES
    ) {
      candidate = { ...candidate, fotoUrl: '' };
    }
  } catch {
    // ignore size check failure
  }

  return { docId, payload: candidate };
}

function extractStudentsFromBundledDoc(bundleData: Record<string, any> | null | undefined): Student[] {
  if (!bundleData || typeof bundleData !== 'object') return [];
  const deletedIds =
    bundleData.deletedIds && typeof bundleData.deletedIds === 'object'
      ? (bundleData.deletedIds as Record<string, number | string>)
      : {};
  const map = new Map<string, Student>();

  const applyRecord = (raw: any) => {
    if (!raw || typeof raw !== 'object' || (!raw.nama && !raw.id)) return;
    const id = String(raw.id || '').trim();
    if (!id) return;
    const delVal = deletedIds[sanitizeBundleSegment(id)] ?? deletedIds[id];
    const delTs = typeof delVal === 'number' ? delVal : delVal ? Date.parse(String(delVal)) : 0;
    const itemTs = raw.updatedAt
      ? typeof raw.updatedAt === 'number'
        ? raw.updatedAt
        : Date.parse(String(raw.updatedAt)) || 0
      : 0;
    if (delTs > 0 && itemTs <= delTs) {
      map.delete(id);
      return;
    }
    const prev = map.get(id);
    if (!prev) {
      map.set(id, raw as Student);
      return;
    }
    const prevTs = (prev as any).updatedAt
      ? typeof (prev as any).updatedAt === 'number'
        ? (prev as any).updatedAt
        : Date.parse(String((prev as any).updatedAt)) || 0
      : 0;
    if (itemTs >= prevTs) {
      map.set(id, {
        ...prev,
        ...(raw as Student),
        fotoUrl: (raw as Student).fotoUrl || prev.fotoUrl || '',
      });
    }
  };

  if (Array.isArray(bundleData.list)) {
    bundleData.list.forEach(applyRecord);
  }
  const bucket = bundleData.itemsById;
  if (bucket && typeof bucket === 'object' && !Array.isArray(bucket)) {
    Object.values(bucket).forEach(applyRecord);
  }
  return Array.from(map.values());
}

async function commitSplitStudentsBatch(
  students: Student[],
  npsn: string
): Promise<boolean> {
  const nowIso = new Date().toISOString();
  const entries = students.map((s) => buildSanitizedStudentDocPayload(s, npsn, nowIso));

  const enqueueAll = () => {
    entries.forEach(({ docId, payload }) => {
      enqueueOutboxWrite(['schools', npsn, STUDENTS_COLLECTION, docId], 'set', payload, true);
    });
  };

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    enqueueAll();
    notifyCloudSyncState('offline');
    throw createStudentTechnicalError({
      code: 'offline',
      message: 'Perangkat sedang offline. Data siswa gagal dikirim ke Cloud.',
    });
  }

  if (isFirestoreQuotaPaused()) {
    enqueueAll();
    notifyCloudSyncState('offline');
    throw createStudentTechnicalError({
      code: 'resource-exhausted',
      message: 'Kuota tulis harian Firestore sedang terjeda sementara.',
    });
  }

  notifyCloudSyncState('syncing');
  try {
    const CHUNK_SIZE = 150;
    for (let i = 0; i < entries.length; i += CHUNK_SIZE) {
      const chunk = entries.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);
      chunk.forEach(({ docId, payload }) => {
        batch.set(
          doc(db, 'schools', npsn, STUDENTS_COLLECTION, docId),
          sanitizeForFirestore({
            ...payload,
            serverTime: serverTimestamp(),
          }),
          { merge: true }
        );
      });
      await withFirestoreWriteTimeout(
        batch.commit(),
        `students_batch_${i}`,
        12000
      );
    }

    notifyCloudSyncState('connected');
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('sekolahku-cloud-sync-updated'));
    }
    return true;
  } catch (err) {
    const tech = formatFirebaseTechnicalError(err);
    if (isQuotaExhaustedError(err)) {
      markFirestoreQuotaPaused(err);
      enqueueAll();
    } else if (!isPermissionDeniedError(err) && tech.code !== 'invalid-argument') {
      enqueueAll();
    }
    notifyCloudSyncState('offline');
    console.error(`[Firestore Error ${STUDENTS_COLLECTION} batch]`, tech.display, err);
    throw createStudentTechnicalError(err);
  }
}

export async function saveStudentsToFirestoreBatch(
  students: Student[],
  _updatedBy: string = 'admin'
): Promise<boolean> {
  guardReadOnlyFirestore('Simpan Batch Data Siswa');
  if (isEmptyCorePayload(students)) {
    console.warn('[Write-Guard] saveStudentsToFirestoreBatch diblokir karena daftar siswa kosong.');
    return false;
  }

  const npsn = resolveTenantNpsn();
  const sorted = sortStudentsAlphabetically(students);
  try {
    localStorage.setItem('sekolahku_students_seeded', 'true');
  } catch {}
  saveStoredStudents(sorted);

  return commitSplitStudentsBatch(sorted, npsn);
}

export async function upsertStudentsToFirestore(
  affectedStudents: Student[],
  mergedAllStudents: Student[],
  _updatedBy: string = 'admin'
): Promise<boolean> {
  guardReadOnlyFirestore('Sinkronisasi Impor Data Siswa');
  if (isEmptyCorePayload(affectedStudents) && isEmptyCorePayload(mergedAllStudents)) {
    console.warn('[Write-Guard] upsertStudentsToFirestore diblokir karena payload kosong.');
    return false;
  }

  const npsn = resolveTenantNpsn();
  const sorted = sortStudentsAlphabetically(mergedAllStudents || []);
  try {
    localStorage.setItem('sekolahku_students_seeded', 'true');
  } catch {}
  if (sorted.length > 0) {
    saveStoredStudents(sorted);
  }

  const targetWrite =
    affectedStudents && affectedStudents.length > 0 ? affectedStudents : sorted;
  return commitSplitStudentsBatch(targetWrite, npsn);
}

export async function replaceStudentsInFirestore(
  students: Student[],
  _updatedBy: string = 'admin'
): Promise<boolean> {
  guardReadOnlyFirestore('Sinkronisasi Koleksi Siswa');
  if (isEmptyCorePayload(students)) {
    console.warn('[Write-Guard] replaceStudentsInFirestore diblokir agar tidak menghapus seluruh siswa di Cloud.');
    return false;
  }

  const npsn = resolveTenantNpsn();
  const normalizedStudents = students.map((student, idx) => {
    const studentId =
      student.id ||
      (student.nisn ? `std_${student.nisn.trim()}` : `std_${Date.now()}_${idx}`);
    return { ...student, id: studentId };
  });
  const sorted = sortStudentsAlphabetically(normalizedStudents);
  try {
    localStorage.setItem('sekolahku_students_seeded', 'true');
  } catch {}
  saveStoredStudents(sorted);

  return commitSplitStudentsBatch(sorted, npsn);
}

export async function saveSingleStudentToFirestore(
  student: Student,
  remainingStudents?: Student[],
  _updatedBy: string = 'admin'
): Promise<boolean> {
  guardReadOnlyFirestore('Simpan Data Siswa');
  const npsn = resolveTenantNpsn();
  const nowIso = new Date().toISOString();
  const { docId, payload } = buildSanitizedStudentDocPayload(student, npsn, nowIso);

  if (remainingStudents) {
    const sorted = sortStudentsAlphabetically(remainingStudents);
    saveStoredStudents(sorted);
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    enqueueOutboxWrite(['schools', npsn, STUDENTS_COLLECTION, docId], 'set', payload, true);
    notifyCloudSyncState('offline');
    throw createStudentTechnicalError({
      code: 'offline',
      message: `Perangkat sedang offline. Data ${student.nama || 'siswa'} gagal dikirim ke Firestore.`,
    });
  }

  if (isFirestoreQuotaPaused()) {
    enqueueOutboxWrite(['schools', npsn, STUDENTS_COLLECTION, docId], 'set', payload, true);
    notifyCloudSyncState('offline');
    throw createStudentTechnicalError({
      code: 'resource-exhausted',
      message: 'Kuota tulis harian Firestore sedang terjeda sementara.',
    });
  }

  notifyCloudSyncState('syncing');
  try {
    await withFirestoreWriteTimeout(
      setDoc(
        doc(db, 'schools', npsn, STUDENTS_COLLECTION, docId),
        sanitizeForFirestore({
          ...payload,
          serverTime: serverTimestamp(),
        }),
        { merge: true }
      ),
      `${STUDENTS_COLLECTION}/${docId}`,
      8000
    );

    notifyCloudSyncState('connected');
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('sekolahku-cloud-sync-updated'));
    }
    return true;
  } catch (error) {
    const tech = formatFirebaseTechnicalError(error);
    if (isQuotaExhaustedError(error)) {
      markFirestoreQuotaPaused(error);
      enqueueOutboxWrite(['schools', npsn, STUDENTS_COLLECTION, docId], 'set', payload, true);
    } else if (!isPermissionDeniedError(error) && tech.code !== 'invalid-argument') {
      enqueueOutboxWrite(['schools', npsn, STUDENTS_COLLECTION, docId], 'set', payload, true);
    }
    notifyCloudSyncState('offline');
    console.error(`[Firestore Error ${STUDENTS_COLLECTION}/${docId}]`, tech.display, error);
    throw createStudentTechnicalError(error);
  }
}

export async function deleteStudentFromFirestore(
  studentId: string,
  remainingStudents?: Student[],
  _updatedBy: string = 'admin'
): Promise<boolean> {
  guardReadOnlyFirestore('Hapus Data Siswa');
  if (!studentId) return false;
  const npsn = resolveTenantNpsn();
  const prevStored = readLocalJsonWithMigration<Student[]>(IMMUTABLE_LOCAL_KEYS.STUDENTS, ['sekolahku_students'], []);
  const matchedPrev = Array.isArray(prevStored)
    ? prevStored.find((s) => s.id === studentId || s.nisn === studentId)
    : undefined;

  isDeletingRef.current = true;
  try {
    localStorage.setItem('sekolahku_students_seeded', 'true');
  } catch {}
  if (remainingStudents) {
    const sorted = sortStudentsAlphabetically(remainingStudents);
    saveStoredStudents(sorted);
  }

  const candidateDocIds = new Set<string>([makeSafeDocKey(studentId, 180)]);
  if (matchedPrev) {
    candidateDocIds.add(makeStudentDocId(matchedPrev));
    if (matchedPrev.id) candidateDocIds.add(makeSafeDocKey(matchedPrev.id, 180));
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    isDeletingRef.current = false;
    throw createStudentTechnicalError({
      code: 'offline',
      message: 'Perangkat sedang offline. Gagal menghapus data siswa dari Firestore.',
    });
  }
  if (isFirestoreQuotaPaused()) {
    isDeletingRef.current = false;
    throw createStudentTechnicalError({
      code: 'resource-exhausted',
      message: 'Kuota tulis harian Firestore sedang terjeda sementara.',
    });
  }

  notifyCloudSyncState('syncing');
  try {
    await withFirestoreWriteTimeout(
      Promise.all(
        Array.from(candidateDocIds).map((docId) =>
          deleteDoc(doc(db, 'schools', npsn, STUDENTS_COLLECTION, docId))
        )
      ),
      `delete_${STUDENTS_COLLECTION}/${studentId}`,
      8000
    );

    // Clean up student account from users bundle only if matched
    try {
      const rawUsers = readLocalJsonWithMigration<any>(
        IMMUTABLE_LOCAL_KEYS.USERS,
        ['sekolahku_users'],
        {}
      );
      if (rawUsers && typeof rawUsers === 'object') {
        const usersMap = { ...rawUsers };
        let userDeleted = false;
        Object.entries(usersMap).forEach(([k, u]: [string, any]) => {
          if (u && (u.id === studentId || u.studentId === studentId || u.nisn === studentId)) {
            delete usersMap[k];
            userDeleted = true;
          }
        });
        if (userDeleted) {
          writeImmutableLocalJson(IMMUTABLE_LOCAL_KEYS.USERS, usersMap);
          const usersList = Object.values(usersMap);
          await safeWriteBundledDoc({
            bundleId: IMMUTABLE_BUNDLE_IDS.USERS,
            npsn,
            allowEmptyWrite: true,
            payload: {
              list: usersList,
              usersById: usersMap,
              count: usersList.length,
              updatedAt: Date.now(),
            },
            merge: false,
          });
        }
      }
    } catch (uErr) {
      if (isQuotaExhaustedError(uErr)) markFirestoreQuotaPaused(uErr);
      console.warn('Sync student account deletion warning:', uErr);
    }

    notifyCloudSyncState('connected');
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('sekolahku-cloud-sync-updated'));
    }
    return true;
  } catch (error) {
    if (isQuotaExhaustedError(error)) {
      markFirestoreQuotaPaused(error);
    }
    notifyCloudSyncState('offline');
    throw createStudentTechnicalError(error);
  } finally {
    isDeletingRef.current = false;
  }
}

export async function deleteMultipleStudentsFromFirestore(
  studentIds: string[],
  remainingStudents: Student[],
  _updatedBy: string = 'admin'
): Promise<boolean> {
  guardReadOnlyFirestore('Hapus Banyak Data Siswa');
  const npsn = resolveTenantNpsn();
  const prevStored = readLocalJsonWithMigration<Student[]>(IMMUTABLE_LOCAL_KEYS.STUDENTS, ['sekolahku_students'], []);
  const sorted = sortStudentsAlphabetically(remainingStudents);
  isDeletingRef.current = true;
  try {
    localStorage.setItem('sekolahku_students_seeded', 'true');
  } catch {}
  saveStoredStudents(sorted);

  const targetIds = new Set<string>();
  studentIds.forEach((id) => {
    if (!id) return;
    targetIds.add(makeSafeDocKey(id, 180));
    if (Array.isArray(prevStored)) {
      const m = prevStored.find((s) => s.id === id || s.nisn === id);
      if (m) {
        targetIds.add(makeStudentDocId(m));
      }
    }
  });

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    isDeletingRef.current = false;
    throw createStudentTechnicalError({
      code: 'offline',
      message: 'Perangkat sedang offline. Gagal menghapus daftar siswa dari Firestore.',
    });
  }
  if (isFirestoreQuotaPaused()) {
    isDeletingRef.current = false;
    throw createStudentTechnicalError({
      code: 'resource-exhausted',
      message: 'Kuota tulis harian Firestore sedang terjeda sementara.',
    });
  }

  notifyCloudSyncState('syncing');
  try {
    const idList = Array.from(targetIds);
    for (let i = 0; i < idList.length; i += 150) {
      const batch = writeBatch(db);
      idList.slice(i, i + 150).forEach((docId) => {
        batch.delete(doc(db, 'schools', npsn, STUDENTS_COLLECTION, docId));
      });
      await withFirestoreWriteTimeout(batch.commit(), `delete_students_batch_${i}`, 10000);
    }

    notifyCloudSyncState('connected');
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('sekolahku-cloud-sync-updated'));
    }
    return true;
  } catch (error) {
    if (isQuotaExhaustedError(error)) {
      markFirestoreQuotaPaused(error);
    }
    notifyCloudSyncState('offline');
    throw createStudentTechnicalError(error);
  } finally {
    isDeletingRef.current = false;
  }
}

export async function fetchStudentsFromFirestore(options?: {
  force?: boolean;
  ttlMs?: number;
}): Promise<Student[]> {
  const npsn = resolveTenantNpsn();
  const ttlKey = `students_${npsn}`;
  const ttlMs = options?.ttlMs ?? DEFAULT_MASTER_CACHE_TTL_MS;

  if (!options?.force && isCloudFetchFresh(ttlKey, ttlMs)) {
    const cached = getStoredStudents();
    if (cached.length > 0) {
      return sortStudentsAlphabetically(cached);
    }
  }

  const tenantPath = `schools/${npsn}/${STUDENTS_COLLECTION}`;
  try {
    // 1. Prioritaskan koleksi dokumen siswa terpecah `schools/{npsn}/students`
    const colRef = tenantCollection(STUDENTS_COLLECTION, npsn);
    const snapshot = await getDocs(query(colRef, limit(1000)));
    if (!snapshot.metadata?.fromCache) {
      recordFirestoreReads(snapshot.size || 1);
    }
    const students: Student[] = [];
    snapshot.forEach((docSnap) => {
      const raw = docSnap.data() as Student;
      if (raw && (raw.nama || raw.id)) {
        students.push({ ...raw, id: raw.id || docSnap.id });
      }
    });
    if (students.length > 0) {
      markCloudFetchFresh(ttlKey);
      return sortStudentsAlphabetically(students);
    }

    // 2. Fallback dokumen bundled/students lama bila koleksi siswa terpisah belum ada
    const bundledData = await readBundledDocOnce<Record<string, any>>(IMMUTABLE_BUNDLE_IDS.STUDENTS, npsn);
    const bundledList = extractStudentsFromBundledDoc(bundledData);
    if (bundledList.length > 0 || (bundledData && (Array.isArray(bundledData.list) || bundledData.itemsById))) {
      markCloudFetchFresh(ttlKey);
      return sortStudentsAlphabetically(bundledList);
    }

    // 3. Fallback koleksi root lama jika ada
    const legacySnap = await getDocs(query(collection(db, STUDENTS_COLLECTION), limit(1000)));
    legacySnap.forEach((docSnap) => {
      const raw = docSnap.data() as Student;
      if (raw && (raw.nama || raw.id)) {
        students.push({ ...raw, id: raw.id || docSnap.id });
      }
    });
    if (students.length > 0) {
      markCloudFetchFresh(ttlKey);
    }
    return sortStudentsAlphabetically(students);
  } catch (error) {
    logFirestoreError(error, OperationType.LIST, tenantPath);
    return [];
  }
}

export function subscribeToStudentsCollection(
  onUpdate: (students: Student[]) => void,
  onError?: (err: any) => void
): () => void {
  const npsn = resolveTenantNpsn();
  const tenantPath = `schools/${npsn}/${STUDENTS_COLLECTION}`;
  let cancelled = false;
  if (isFirestoreQuotaPaused()) return () => {};

  void getDocs(query(tenantCollection(STUDENTS_COLLECTION, npsn), limit(1000)))
    .then(async (snapshot) => {
      if (cancelled || isDeletingRef.current) return;
      const list: Student[] = [];
      snapshot.forEach((docSnap) => {
        const raw = docSnap.data() as Student;
        if (raw && (raw.nama || raw.id)) {
          list.push({ ...raw, id: raw.id || docSnap.id });
        }
      });

      if (list.length > 0) {
        const sorted = sortStudentsAlphabetically(list);
        saveStoredStudents(sorted);
        try {
          localStorage.setItem('sekolahku_students_seeded', 'true');
        } catch {}
        onUpdate(sorted);
        return;
      }

      if (!snapshot.metadata?.fromCache) {
        const bundledData = await readBundledDocOnce<Record<string, any>>(IMMUTABLE_BUNDLE_IDS.STUDENTS, npsn);
        if (cancelled || isDeletingRef.current) return;
        const bundledList = extractStudentsFromBundledDoc(bundledData);
        if (bundledList.length > 0) {
          const sorted = sortStudentsAlphabetically(bundledList);
          saveStoredStudents(sorted);
          onUpdate(sorted);
          return;
        }
        const legacySnap = await getDocs(query(collection(db, STUDENTS_COLLECTION), limit(1000)));
        if (cancelled || isDeletingRef.current) return;
        const legacyList: Student[] = [];
        legacySnap.forEach((d) => {
          const raw = d.data() as Student;
          if (raw && (raw.nama || raw.id)) {
            legacyList.push({ ...raw, id: raw.id || d.id });
          }
        });
        if (legacyList.length > 0) {
          const sorted = sortStudentsAlphabetically(legacyList);
          saveStoredStudents(sorted);
          onUpdate(sorted);
        }
      }
    })
    .catch((error) => {
      if (cancelled) return;
      logFirestoreError(error, OperationType.LIST, tenantPath);
      if (onError) onError(error);
    });

  return () => {
    cancelled = true;
  };
}
