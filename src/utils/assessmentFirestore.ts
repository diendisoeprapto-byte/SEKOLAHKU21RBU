import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import { AssessmentData } from '../types';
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
  tenantDoc,
  withFirestoreWriteTimeout,
} from './firebase';
import {
  getStoredAssessments,
  getAssessmentCount,
  runWithoutStorageSync,
  safeSetLocalStorage,
  saveStoredAssessments,
  setAssessmentCount,
} from './storage';
import {
  getImmutableAssessmentsBundleId,
  makeSafeDocKey,
  sanitizeBundleSegment,
} from './immutableStorage';

export const ASSESSMENTS_COLLECTION = 'assessments';
const PENDING_ASSESSMENTS_KEY = 'sekolahku_pending_assessments_v1';
const ASSESSMENT_WRITE_TIMEOUT_MS = 8000;

interface PendingAssessmentEntry {
  assessKey: string;
  data: AssessmentData;
  updatedAt: string;
  updatedBy: string;
}

export interface ParsedAssessmentKey {
  academicYear: string;
  semester: string;
  className: string;
  subjectId: string;
}

export function parseAssessmentKey(assessKey: string): ParsedAssessmentKey | null {
  const raw = String(assessKey || '').trim();
  const semMatch = raw.match(/^(.+?)_(Semester\s*[12]|Ganjil|Genap)_(.+)$/i);
  if (!semMatch) return null;
  const academicYear = semMatch[1];
  const semester = semMatch[2];
  const rest = semMatch[3];
  const classMatch = rest.match(/^(Kelas\s+\d+[A-Za-z]*|\d+[A-Za-z])_(.+)$/i);
  if (!classMatch) return null;
  return {
    academicYear,
    semester,
    className: classMatch[1],
    subjectId: classMatch[2],
  };
}

function makeSubjectEntryKey(academicYear: string, subjectId: string): string {
  return `${sanitizeBundleSegment(academicYear)}__${sanitizeBundleSegment(subjectId)}`;
}

/**
 * Menghasilkan kunci dokumen terpisah per `[tahun_ajaran]_[semester]_[kelas]_[mapel]`.
 */
export function getAssessmentSubjectDocId(
  academicYear: string,
  semester: string,
  className: string,
  subjectId: string
): string {
  return makeSafeDocKey(`${academicYear}_${semester}_${className}_${subjectId}`, 180);
}

export function makeAssessmentDocId(assessKey: string): string {
  const parsed = parseAssessmentKey(assessKey);
  if (parsed) {
    return getAssessmentSubjectDocId(
      parsed.academicYear,
      parsed.semester,
      parsed.className,
      parsed.subjectId
    );
  }
  return makeSafeDocKey(String(assessKey || 'assessment'), 180);
}

async function withAssessmentTimeout<T>(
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

export function getPendingAssessmentsMap(): Record<string, PendingAssessmentEntry> {
  try {
    const raw = localStorage.getItem(PENDING_ASSESSMENTS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function savePendingAssessmentsMap(map: Record<string, PendingAssessmentEntry>): void {
  try {
    if (Object.keys(map).length === 0) {
      localStorage.removeItem(PENDING_ASSESSMENTS_KEY);
    } else {
      safeSetLocalStorage(PENDING_ASSESSMENTS_KEY, JSON.stringify(map));
    }
  } catch {
    // Ignore localStorage quota error
  }
}

export function enqueuePendingAssessment(entry: PendingAssessmentEntry): void {
  const map = getPendingAssessmentsMap();
  map[entry.assessKey] = entry;
  savePendingAssessmentsMap(map);
}

export function removePendingAssessment(assessKey: string): void {
  const map = getPendingAssessmentsMap();
  if (map[assessKey]) {
    delete map[assessKey];
    savePendingAssessmentsMap(map);
  }
}

export function mergeAssessmentData(
  base: AssessmentData,
  incoming: AssessmentData
): AssessmentData {
  const merged: AssessmentData = { ...(base || {}) };
  Object.entries(incoming || {}).forEach(([studentId, incGrade]) => {
    if (!incGrade || typeof incGrade !== 'object') return;
    const prevGrade = merged[studentId] || { sumatif: {}, remedial: {}, asts: 0, asas: 0 };
    merged[studentId] = {
      ...prevGrade,
      ...incGrade,
      sumatif: { ...(prevGrade.sumatif || {}), ...(incGrade.sumatif || {}) },
      remedial: { ...(prevGrade.remedial || {}), ...(incGrade.remedial || {}) },
      asts: incGrade.asts !== undefined && incGrade.asts !== null ? incGrade.asts : prevGrade.asts || 0,
      asas: incGrade.asas !== undefined && incGrade.asas !== null ? incGrade.asas : prevGrade.asas || 0,
    };
  });
  return merged;
}

function createAssessmentTechnicalError(err: unknown): Error & { code?: string } {
  const tech = formatFirebaseTechnicalError(err);
  const e = new Error(tech.display) as Error & { code?: string };
  e.code = tech.code;
  return e;
}

/**
 * Menyimpan nilai asesmen langsung ke dokumen terpisah Firestore
 * `schools/{npsn}/assessments/[tahun_ajaran]_[semester]_[kelas]_[mapel]`
 * dan MELEMPAR error teknis asli (`[err.code] err.message`) bila penulisan gagal.
 */
export async function saveAssessmentToFirestoreStrict(
  assessKey: string,
  data: AssessmentData,
  updatedBy: string = 'guru'
): Promise<void> {
  if (!assessKey) return;
  if (isCurrentSessionReadOnly()) {
    throw createAssessmentTechnicalError({
      code: 'read-only-session',
      message: 'Sesi aktif adalah mode Lihat Saja.',
    });
  }
  guardReadOnlyFirestore('Simpan Nilai Asesmen');

  const nowIso = new Date().toISOString();
  const cleanData = sanitizeForFirestore(data || {});
  const entry: PendingAssessmentEntry = {
    assessKey,
    data: cleanData,
    updatedAt: nowIso,
    updatedBy,
  };
  enqueuePendingAssessment(entry);

  const npsn = resolveTenantNpsn();
  const parsed = parseAssessmentKey(assessKey);
  const docId = makeAssessmentDocId(assessKey);
  const currentCount = getAssessmentCount(assessKey);

  const outboxPayload = sanitizeForFirestore({
    id: docId,
    npsn,
    assessKey,
    ...(parsed
      ? {
          academicYear: parsed.academicYear,
          semester: parsed.semester,
          className: parsed.className,
          subjectId: parsed.subjectId,
        }
      : {}),
    count: currentCount,
    data: cleanData,
    updatedAt: nowIso,
    updatedBy,
  });

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    enqueueOutboxWrite(['schools', npsn, ASSESSMENTS_COLLECTION, docId], 'set', outboxPayload, true);
    notifyCloudSyncState('offline');
    throw createAssessmentTechnicalError({
      code: 'offline',
      message: 'Perangkat sedang offline. Nilai asesmen gagal dikirim ke Cloud dan disimpan ke antrean.',
    });
  }

  if (isFirestoreQuotaPaused()) {
    enqueueOutboxWrite(['schools', npsn, ASSESSMENTS_COLLECTION, docId], 'set', outboxPayload, true);
    notifyCloudSyncState('offline');
    throw createAssessmentTechnicalError({
      code: 'resource-exhausted',
      message: 'Kuota tulis harian Firestore sedang terjeda sementara.',
    });
  }

  notifyCloudSyncState('syncing');
  try {
    await withFirestoreWriteTimeout(
      setDoc(
        tenantDoc(ASSESSMENTS_COLLECTION, docId, npsn),
        sanitizeForFirestore({
          ...outboxPayload,
          serverTime: serverTimestamp(),
        }),
        { merge: true }
      ),
      `${ASSESSMENTS_COLLECTION}/${docId}`,
      ASSESSMENT_WRITE_TIMEOUT_MS
    );

    removePendingAssessment(assessKey);
    notifyCloudSyncState('connected');
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('sekolahku-cloud-sync-updated'));
    }
  } catch (err) {
    const tech = formatFirebaseTechnicalError(err);
    if (isQuotaExhaustedError(err)) {
      markFirestoreQuotaPaused(err);
      enqueueOutboxWrite(['schools', npsn, ASSESSMENTS_COLLECTION, docId], 'set', outboxPayload, true);
    } else if (!isPermissionDeniedError(err) && tech.code !== 'invalid-argument') {
      enqueueOutboxWrite(['schools', npsn, ASSESSMENTS_COLLECTION, docId], 'set', outboxPayload, true);
    }
    notifyCloudSyncState('offline');
    console.error(`[Firestore Error ${ASSESSMENTS_COLLECTION}/${docId}]`, tech.display, err);
    throw createAssessmentTechnicalError(err);
  }
}

export async function saveAssessmentToFirestore(
  assessKey: string,
  data: AssessmentData,
  updatedBy: string = 'guru'
): Promise<boolean> {
  if (!assessKey || isCurrentSessionReadOnly()) return false;
  try {
    await saveAssessmentToFirestoreStrict(assessKey, data, updatedBy);
    return true;
  } catch (err) {
    console.warn('Simpan nilai asesmen ke Firestore gagal:', err);
    return false;
  }
}

export async function saveAssessmentCountToBundle(
  assessKey: string,
  count: number,
  npsnInput?: string
): Promise<boolean> {
  if (!assessKey || isCurrentSessionReadOnly()) return false;
  const parsed = parseAssessmentKey(assessKey);
  if (!parsed) return false;
  const npsn = resolveTenantNpsn(npsnInput);
  const docId = makeAssessmentDocId(assessKey);
  const safeCount = Math.max(1, Number(count) || 4);
  const nowIso = new Date().toISOString();

  const splitPayload = sanitizeForFirestore({
    id: docId,
    npsn,
    assessKey,
    academicYear: parsed.academicYear,
    semester: parsed.semester,
    className: parsed.className,
    subjectId: parsed.subjectId,
    count: safeCount,
    updatedAt: nowIso,
  });

  if (isFirestoreQuotaPaused() || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
    enqueueOutboxWrite(['schools', npsn, ASSESSMENTS_COLLECTION, docId], 'set', splitPayload, true);
    return false;
  }

  try {
    await withFirestoreWriteTimeout(
      setDoc(
        tenantDoc(ASSESSMENTS_COLLECTION, docId, npsn),
        sanitizeForFirestore({
          ...splitPayload,
          serverTime: serverTimestamp(),
        }),
        { merge: true }
      ),
      `${ASSESSMENTS_COLLECTION}/${docId}/count`,
      6000
    );
    return true;
  } catch (err) {
    if (isQuotaExhaustedError(err)) {
      markFirestoreQuotaPaused(err);
      enqueueOutboxWrite(['schools', npsn, ASSESSMENTS_COLLECTION, docId], 'set', splitPayload, true);
    } else if (!isPermissionDeniedError(err)) {
      enqueueOutboxWrite(['schools', npsn, ASSESSMENTS_COLLECTION, docId], 'set', splitPayload, true);
    }
    return false;
  }
}

export async function fetchAssessmentFromFirestore(
  assessKey: string
): Promise<AssessmentData | null> {
  if (!assessKey) return null;
  const npsn = resolveTenantNpsn();
  const parsed = parseAssessmentKey(assessKey);
  const docId = makeAssessmentDocId(assessKey);

  try {
    // 1. Prioritaskan dokumen terpecah per [tahun_ajaran]_[semester]_[kelas]_[mapel]
    const splitSnap = await withAssessmentTimeout(
      getDoc(tenantDoc(ASSESSMENTS_COLLECTION, docId, npsn)),
      4000,
      null as any
    );
    if (splitSnap && splitSnap.exists()) {
      const payload = splitSnap.data() as { data?: AssessmentData; count?: number };
      if (typeof payload?.count === 'number') {
        runWithoutStorageSync(() => {
          setAssessmentCount(assessKey, payload.count as number);
        });
      }
      if (payload?.data && typeof payload.data === 'object') {
        return payload.data;
      }
    }

    // 2. Fallback baca format legacy `makeAssessmentDocId` tanpa hash / atau bundled lama
    const rawLegacyDocId = String(assessKey || '')
      .trim()
      .replace(/\//g, '_')
      .replace(/[^a-zA-Z0-9._-]/g, '_');
    if (rawLegacyDocId && rawLegacyDocId !== docId) {
      const legacySnap = await withAssessmentTimeout(
        getDoc(tenantDoc(ASSESSMENTS_COLLECTION, rawLegacyDocId, npsn)),
        3500,
        null as any
      );
      if (legacySnap && legacySnap.exists()) {
        const payload = legacySnap.data() as { data?: AssessmentData };
        if (payload?.data && typeof payload.data === 'object') {
          return payload.data;
        }
      }
    }

    if (parsed) {
      const bundleId = getImmutableAssessmentsBundleId(parsed.className, parsed.semester);
      const subEntryKey = makeSubjectEntryKey(parsed.academicYear, parsed.subjectId);
      const bundleSnap = await withAssessmentTimeout(
        getDoc(doc(db, 'schools', npsn, 'bundled', bundleId)),
        3500,
        null as any
      );
      if (bundleSnap && bundleSnap.exists()) {
        const bData = bundleSnap.data() as Record<string, any>;
        const countEntry = bData?.counts?.[subEntryKey];
        if (countEntry && typeof countEntry.count === 'number') {
          runWithoutStorageSync(() => {
            setAssessmentCount(assessKey, countEntry.count);
          });
        }
        const subjectEntry = bData?.subjects?.[subEntryKey];
        if (subjectEntry?.data && typeof subjectEntry.data === 'object') {
          return subjectEntry.data as AssessmentData;
        }
      }
    }

    return null;
  } catch {
    return null;
  }
}

function applySplitAssessmentDoc(
  entry: Record<string, any> | undefined,
  filter: { academicYear: string; semester: string; className: string }
): { updated: boolean; key?: string } {
  if (!entry || typeof entry !== 'object') return { updated: false };
  const key = String(entry.assessKey || '');
  const parsed = key ? parseAssessmentKey(key) : null;
  const academicYear = String(entry.academicYear || parsed?.academicYear || '');
  const semester = String(entry.semester || parsed?.semester || '');
  const className = String(entry.className || parsed?.className || '');

  if (
    !key ||
    academicYear !== filter.academicYear ||
    semester !== filter.semester ||
    className !== filter.className
  ) {
    return { updated: false };
  }

  let updated = false;
  if (typeof entry.count === 'number') {
    const existingCount = getAssessmentCount(key);
    if (existingCount !== Math.max(1, entry.count)) {
      runWithoutStorageSync(() => {
        setAssessmentCount(key, entry.count);
      });
      updated = true;
    }
  }

  if (entry.data && typeof entry.data === 'object') {
    const pending = getPendingAssessmentsMap()[key];
    const baseLocal = getStoredAssessments(key);
    const remote = entry.data as AssessmentData;
    const merged = pending
      ? mergeAssessmentData(remote, pending.data)
      : mergeAssessmentData(baseLocal, remote);
    runWithoutStorageSync(() => {
      saveStoredAssessments(key, merged);
    });
    updated = true;
  }

  return { updated, key };
}

function applyClassAssessmentBundleData(
  bundleData: Record<string, any> | undefined,
  filter: { academicYear: string; semester: string; className: string }
): { subjectsUpdated: boolean; updatedKeys: string[] } {
  if (!bundleData || typeof bundleData !== 'object') {
    return { subjectsUpdated: false, updatedKeys: [] };
  }
  const pendingMap = getPendingAssessmentsMap();
  const updatedKeys: string[] = [];

  if (bundleData.counts && typeof bundleData.counts === 'object') {
    Object.values(bundleData.counts).forEach((entry: any) => {
      if (!entry || typeof entry !== 'object') return;
      const key = String(entry.assessKey || '');
      const parsed = parseAssessmentKey(key);
      if (
        parsed &&
        parsed.academicYear === filter.academicYear &&
        parsed.semester === filter.semester &&
        parsed.className === filter.className &&
        typeof entry.count === 'number'
      ) {
        const existing = getAssessmentCount(key);
        if (existing !== Math.max(1, entry.count)) {
          runWithoutStorageSync(() => {
            setAssessmentCount(key, entry.count);
          });
          updatedKeys.push(key);
        }
      }
    });
  }

  if (bundleData.subjects && typeof bundleData.subjects === 'object') {
    Object.values(bundleData.subjects).forEach((entry: any) => {
      if (!entry || typeof entry !== 'object' || !entry.data) return;
      const key = String(entry.assessKey || '');
      if (
        entry.academicYear === filter.academicYear &&
        entry.semester === filter.semester &&
        entry.className === filter.className &&
        key
      ) {
        const pending = pendingMap[key];
        const baseLocal = getStoredAssessments(key);
        const remote = entry.data as AssessmentData;
        const merged = pending
          ? mergeAssessmentData(remote, pending.data)
          : mergeAssessmentData(baseLocal, remote);
        runWithoutStorageSync(() => {
          saveStoredAssessments(key, merged);
        });
        updatedKeys.push(key);
      }
    });
  }

  return { subjectsUpdated: updatedKeys.length > 0, updatedKeys };
}

export async function loadAllAssessmentsForClassFromCloud(
  academicYear: string,
  semester: string,
  className: string,
  npsnInput?: string
): Promise<boolean> {
  if (!className || !semester) return false;
  const npsn = resolveTenantNpsn(npsnInput);
  let anyUpdated = false;

  try {
    // 1. Baca seluruh dokumen terpisah pada koleksi assessments untuk kelas ini
    const splitQ = query(
      collection(db, 'schools', npsn, ASSESSMENTS_COLLECTION),
      where('className', '==', className),
      limit(150)
    );
    const splitSnap = await withAssessmentTimeout(getDocs(splitQ), 4500, null as any);
    if (splitSnap) {
      splitSnap.forEach((d: any) => {
        const { updated } = applySplitAssessmentDoc(d.data(), {
          academicYear,
          semester,
          className,
        });
        if (updated) anyUpdated = true;
      });
    }

    // 2. Gabungkan data lama dari bundled/assess_{kelas}_{semester} jika ada
    const bundleId = getImmutableAssessmentsBundleId(className, semester);
    const bundleSnap = await withAssessmentTimeout(
      getDoc(doc(db, 'schools', npsn, 'bundled', bundleId)),
      3500,
      null as any
    );
    if (bundleSnap && bundleSnap.exists()) {
      const { subjectsUpdated } = applyClassAssessmentBundleData(bundleSnap.data(), {
        academicYear,
        semester,
        className,
      });
      if (subjectsUpdated) anyUpdated = true;
    }

    return anyUpdated;
  } catch {
    return anyUpdated;
  }
}

export function subscribeToClassAssessmentsBundle(params: {
  academicYear: string;
  semester: string;
  className: string;
  npsn?: string;
  onUpdate: () => void;
}): () => void {
  if (!params.className || !params.semester) return () => {};
  const npsn = resolveTenantNpsn(params.npsn);
  const unsubs: Array<() => void> = [];

  try {
    const splitQ = query(
      collection(db, 'schools', npsn, ASSESSMENTS_COLLECTION),
      where('className', '==', params.className),
      limit(150)
    );
    unsubs.push(
      onSnapshot(
        splitQ,
        (snap) => {
          let changed = false;
          snap.forEach((d) => {
            const { updated } = applySplitAssessmentDoc(d.data(), {
              academicYear: params.academicYear,
              semester: params.semester,
              className: params.className,
            });
            if (updated) changed = true;
          });
          if (changed) params.onUpdate();
        },
        (err) => {
          console.warn('Class split assessments listener warning:', err);
        }
      )
    );

    const bundleId = getImmutableAssessmentsBundleId(params.className, params.semester);
    unsubs.push(
      onSnapshot(
        doc(db, 'schools', npsn, 'bundled', bundleId),
        (snap) => {
          if (!snap.exists()) return;
          const { subjectsUpdated } = applyClassAssessmentBundleData(snap.data(), {
            academicYear: params.academicYear,
            semester: params.semester,
            className: params.className,
          });
          if (subjectsUpdated) params.onUpdate();
        },
        (err) => {
          console.warn('Class assessments bundle listener warning:', err);
        }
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

export function subscribeToAssessmentDoc(
  assessKey: string,
  onUpdate: (data: AssessmentData) => void
): () => void {
  if (!assessKey) return () => {};
  const npsn = resolveTenantNpsn();
  const parsed = parseAssessmentKey(assessKey);
  const docId = makeAssessmentDocId(assessKey);
  const unsubs: Array<() => void> = [];

  try {
    // Dengarkan dokumen terpisah `[tahun_ajaran]_[semester]_[kelas]_[mapel]`
    unsubs.push(
      onSnapshot(
        tenantDoc(ASSESSMENTS_COLLECTION, docId, npsn),
        (snap) => {
          if (!snap.exists()) return;
          const payload = snap.data() as { data?: AssessmentData; count?: number };
          if (typeof payload?.count === 'number') {
            runWithoutStorageSync(() => {
              setAssessmentCount(assessKey, payload.count as number);
            });
          }
          if (!payload?.data || typeof payload.data !== 'object') return;
          const pending = getPendingAssessmentsMap()[assessKey];
          const localCurrent = getStoredAssessments(assessKey);
          const merged = pending
            ? mergeAssessmentData(payload.data, pending.data)
            : mergeAssessmentData(localCurrent, payload.data);
          runWithoutStorageSync(() => {
            saveStoredAssessments(assessKey, merged);
          });
          onUpdate(merged);
        },
        (err) => {
          console.warn('Assessment split doc listener warning:', err);
        }
      )
    );

    // Tetap dengarkan dokumen bundled lama untuk kompatibilitas migrasi satu arah
    if (parsed) {
      const bundleId = getImmutableAssessmentsBundleId(parsed.className, parsed.semester);
      const subEntryKey = makeSubjectEntryKey(parsed.academicYear, parsed.subjectId);
      unsubs.push(
        onSnapshot(
          doc(db, 'schools', npsn, 'bundled', bundleId),
          (snap) => {
            if (!snap.exists()) return;
            const data = snap.data() as Record<string, any>;
            const countEntry = data?.counts?.[subEntryKey];
            if (countEntry && typeof countEntry.count === 'number') {
              runWithoutStorageSync(() => {
                setAssessmentCount(assessKey, countEntry.count);
              });
            }
            const subjectEntry = data?.subjects?.[subEntryKey];
            if (subjectEntry?.data && typeof subjectEntry.data === 'object') {
              const pending = getPendingAssessmentsMap()[assessKey];
              const remoteData = subjectEntry.data as AssessmentData;
              const localCurrent = getStoredAssessments(assessKey);
              const merged = pending
                ? mergeAssessmentData(remoteData, pending.data)
                : mergeAssessmentData(localCurrent, remoteData);
              runWithoutStorageSync(() => {
                saveStoredAssessments(assessKey, merged);
              });
              onUpdate(merged);
            }
          },
          () => {}
        )
      );
    }
  } catch {
    // ignore listener setup error
  }

  return () => {
    unsubs.forEach((u) => {
      try {
        u();
      } catch {}
    });
  };
}

let isFlushingAssessments = false;
export async function flushPendingAssessmentsToFirestore(): Promise<number> {
  if (isCurrentSessionReadOnly() || isFlushingAssessments || isFirestoreQuotaPaused()) return 0;
  const entries = Object.values(getPendingAssessmentsMap());
  if (entries.length === 0) return 0;

  isFlushingAssessments = true;
  let count = 0;
  try {
    for (const entry of entries) {
      if (isFirestoreQuotaPaused()) break;
      const ok = await saveAssessmentToFirestore(
        entry.assessKey,
        entry.data,
        entry.updatedBy
      );
      if (ok) count++;
    }
  } finally {
    isFlushingAssessments = false;
  }
  return count;
}
