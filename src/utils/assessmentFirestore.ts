import {
  doc,
  getDoc,
  setDoc,
  onSnapshot,
  serverTimestamp,
} from 'firebase/firestore';
import { AssessmentData } from '../types';
import {
  db,
  guardReadOnlyFirestore,
  isCurrentSessionReadOnly,
  isFirestoreQuotaPaused,
  isQuotaExhaustedError,
  markFirestoreQuotaPaused,
  tenantDoc,
  resolveTenantNpsn,
  enqueueOutboxWrite,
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
  sanitizeBundleSegment,
  stripUndefinedDeep,
} from './immutableStorage';

export const ASSESSMENTS_COLLECTION = 'assessments';
const PENDING_ASSESSMENTS_KEY = 'sekolahku_pending_assessments_v1';
const ASSESSMENT_WRITE_TIMEOUT_MS = 5000;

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

export function makeAssessmentDocId(assessKey: string): string {
  return String(assessKey || '')
    .trim()
    .replace(/\//g, '_')
    .replace(/[^a-zA-Z0-9._-]/g, '_');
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
      asts:
        incGrade.asts !== undefined ? incGrade.asts : prevGrade.asts || 0,
      asas:
        incGrade.asas !== undefined ? incGrade.asas : prevGrade.asas || 0,
    };
  });
  return merged;
}

export async function saveAssessmentToFirestore(
  assessKey: string,
  data: AssessmentData,
  updatedBy: string = 'guru'
): Promise<boolean> {
  if (!assessKey || isCurrentSessionReadOnly()) return false;
  guardReadOnlyFirestore('Simpan Nilai Asesmen');
  const nowIso = new Date().toISOString();
  const cleanData = stripUndefinedDeep(data);
  const entry: PendingAssessmentEntry = {
    assessKey,
    data: cleanData,
    updatedAt: nowIso,
    updatedBy,
  };
  enqueuePendingAssessment(entry);

  const npsn = resolveTenantNpsn();
  const parsed = parseAssessmentKey(assessKey);

  if (parsed) {
    const bundleId = getImmutableAssessmentsBundleId(parsed.className, parsed.semester);
    const subEntryKey = makeSubjectEntryKey(parsed.academicYear, parsed.subjectId);
    const currentCount = getAssessmentCount(assessKey);
    const bundlePayload = stripUndefinedDeep({
      bundleId,
      npsn,
      className: parsed.className,
      semester: parsed.semester,
      subjects: {
        [subEntryKey]: {
          assessKey,
          academicYear: parsed.academicYear,
          semester: parsed.semester,
          className: parsed.className,
          subjectId: parsed.subjectId,
          data: cleanData,
          updatedAt: nowIso,
          updatedBy,
        },
      },
      counts: {
        [subEntryKey]: {
          assessKey,
          count: currentCount,
          updatedAt: nowIso,
        },
      },
      updatedAt: Date.now(),
    });

    if (isFirestoreQuotaPaused()) {
      enqueueOutboxWrite(['schools', npsn, 'bundled', bundleId], 'set', bundlePayload, true);
      return false;
    }

    const ok = await withAssessmentTimeout(
      setDoc(
        doc(db, 'schools', npsn, 'bundled', bundleId),
        {
          ...bundlePayload,
          serverTime: serverTimestamp(),
        },
        { merge: true }
      )
        .then(() => true)
        .catch((err) => {
          if (isQuotaExhaustedError(err)) {
            markFirestoreQuotaPaused(err);
          } else {
            console.warn('Simpan nilai asesmen ke bundled Firestore warning:', err);
          }
          return false;
        }),
      ASSESSMENT_WRITE_TIMEOUT_MS,
      false
    );

    if (ok) {
      removePendingAssessment(assessKey);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new Event('sekolahku-cloud-sync-updated'));
      }
    } else {
      enqueueOutboxWrite(['schools', npsn, 'bundled', bundleId], 'set', bundlePayload, true);
    }
    return ok;
  }

  // Fallback jika key tidak mengikuti format standar kelas/semester
  const docId = makeAssessmentDocId(assessKey);
  const payload = {
    assessKey,
    data: cleanData,
    updatedAt: nowIso,
    updatedBy,
  };

  if (isFirestoreQuotaPaused()) {
    enqueueOutboxWrite(['schools', npsn, ASSESSMENTS_COLLECTION, docId], 'set', payload, true);
    return false;
  }

  const ok = await withAssessmentTimeout(
    setDoc(
      tenantDoc(ASSESSMENTS_COLLECTION, docId, npsn),
      {
        ...payload,
        serverTime: serverTimestamp(),
      },
      { merge: true }
    )
      .then(() => true)
      .catch((err) => {
        if (isQuotaExhaustedError(err)) {
          markFirestoreQuotaPaused(err);
        } else {
          console.warn('Simpan nilai asesmen ke Firestore warning:', err);
        }
        return false;
      }),
    ASSESSMENT_WRITE_TIMEOUT_MS,
    false
  );

  if (ok) {
    removePendingAssessment(assessKey);
  } else {
    enqueueOutboxWrite(['schools', npsn, ASSESSMENTS_COLLECTION, docId], 'set', payload, true);
  }
  return ok;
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
  const bundleId = getImmutableAssessmentsBundleId(parsed.className, parsed.semester);
  const subEntryKey = makeSubjectEntryKey(parsed.academicYear, parsed.subjectId);
  const safeCount = Math.max(1, Number(count) || 4);
  const payload = {
    bundleId,
    npsn,
    className: parsed.className,
    semester: parsed.semester,
    counts: {
      [subEntryKey]: {
        assessKey,
        count: safeCount,
        updatedAt: new Date().toISOString(),
      },
    },
    updatedAt: Date.now(),
  };

  if (isFirestoreQuotaPaused()) {
    enqueueOutboxWrite(['schools', npsn, 'bundled', bundleId], 'set', payload, true);
    return false;
  }

  try {
    await setDoc(
      doc(db, 'schools', npsn, 'bundled', bundleId),
      {
        ...payload,
        serverTime: serverTimestamp(),
      },
      { merge: true }
    );
    return true;
  } catch (err) {
    if (isQuotaExhaustedError(err)) markFirestoreQuotaPaused(err);
    enqueueOutboxWrite(['schools', npsn, 'bundled', bundleId], 'set', payload, true);
    return false;
  }
}

export async function fetchAssessmentFromFirestore(
  assessKey: string
): Promise<AssessmentData | null> {
  if (!assessKey) return null;
  const npsn = resolveTenantNpsn();
  const parsed = parseAssessmentKey(assessKey);

  try {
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

    const docId = makeAssessmentDocId(assessKey);
    const snap = await withAssessmentTimeout(
      getDoc(tenantDoc(ASSESSMENTS_COLLECTION, docId, npsn)),
      3500,
      null as any
    );
    if (snap && snap.exists()) {
      const payload = snap.data() as { data?: AssessmentData };
      if (payload?.data && typeof payload.data === 'object') {
        return payload.data;
      }
    }

    return null;
  } catch {
    return null;
  }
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
  const bundleId = getImmutableAssessmentsBundleId(className, semester);
  try {
    const snap = await withAssessmentTimeout(
      getDoc(doc(db, 'schools', npsn, 'bundled', bundleId)),
      4000,
      null as any
    );
    if (!snap || !snap.exists()) return false;
    const { subjectsUpdated } = applyClassAssessmentBundleData(snap.data(), {
      academicYear,
      semester,
      className,
    });
    return subjectsUpdated;
  } catch {
    return false;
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
  const bundleId = getImmutableAssessmentsBundleId(params.className, params.semester);
  try {
    return onSnapshot(
      doc(db, 'schools', npsn, 'bundled', bundleId),
      (snap) => {
        if (!snap.exists()) return;
        const { subjectsUpdated } = applyClassAssessmentBundleData(snap.data(), {
          academicYear: params.academicYear,
          semester: params.semester,
          className: params.className,
        });
        if (subjectsUpdated) {
          params.onUpdate();
        }
      },
      (err) => {
        console.warn('Class assessments bundle listener warning:', err);
      }
    );
  } catch {
    return () => {};
  }
}

export function subscribeToAssessmentDoc(
  assessKey: string,
  onUpdate: (data: AssessmentData) => void
): () => void {
  if (!assessKey) return () => {};
  const npsn = resolveTenantNpsn();
  const parsed = parseAssessmentKey(assessKey);
  const docId = makeAssessmentDocId(assessKey);
  let checkedLegacyDoc = false;

  if (parsed) {
    const bundleId = getImmutableAssessmentsBundleId(parsed.className, parsed.semester);
    const subEntryKey = makeSubjectEntryKey(parsed.academicYear, parsed.subjectId);
    try {
      return onSnapshot(
        doc(db, 'schools', npsn, 'bundled', bundleId),
        (snap) => {
          const data = snap.exists() ? (snap.data() as Record<string, any>) : null;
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
            return;
          }

          // Migrasi satu kali jika data mapel belum masuk ke bundled/assess_{kelas}_{semester}
          if (!checkedLegacyDoc && !snap.metadata?.fromCache) {
            checkedLegacyDoc = true;
            void getDoc(tenantDoc(ASSESSMENTS_COLLECTION, docId, npsn))
              .then((legacySnap) => {
                if (!legacySnap.exists()) return;
                const payload = legacySnap.data() as { data?: AssessmentData };
                if (payload?.data && typeof payload.data === 'object') {
                  const localCurrent = getStoredAssessments(assessKey);
                  const merged = mergeAssessmentData(localCurrent, payload.data);
                  runWithoutStorageSync(() => {
                    saveStoredAssessments(assessKey, merged);
                  });
                  onUpdate(merged);
                  void saveAssessmentToFirestore(assessKey, merged, 'migrasi');
                }
              })
              .catch(() => {});
          }
        },
        (err) => {
          console.warn('Assessment bundled listener warning:', err);
        }
      );
    } catch {
      return () => {};
    }
  }

  try {
    return onSnapshot(
      tenantDoc(ASSESSMENTS_COLLECTION, docId, npsn),
      (snap) => {
        if (!snap.exists()) return;
        const payload = snap.data() as { data?: AssessmentData };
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
        console.warn('Assessment doc listener warning:', err);
      }
    );
  } catch {
    return () => {};
  }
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
