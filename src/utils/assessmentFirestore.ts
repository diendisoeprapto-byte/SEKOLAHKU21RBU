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
  runWithoutStorageSync,
  safeSetLocalStorage,
  saveStoredAssessments,
} from './storage';

export const ASSESSMENTS_COLLECTION = 'assessments';
const PENDING_ASSESSMENTS_KEY = 'sekolahku_pending_assessments_v1';
const ASSESSMENT_WRITE_TIMEOUT_MS = 5000;

interface PendingAssessmentEntry {
  assessKey: string;
  data: AssessmentData;
  updatedAt: string;
  updatedBy: string;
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
  const entry: PendingAssessmentEntry = {
    assessKey,
    data,
    updatedAt: nowIso,
    updatedBy,
  };
  enqueuePendingAssessment(entry);

  const npsn = resolveTenantNpsn();
  const docId = makeAssessmentDocId(assessKey);
  const payload = {
    assessKey,
    data,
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

export async function fetchAssessmentFromFirestore(
  assessKey: string
): Promise<AssessmentData | null> {
  if (!assessKey) return null;
  const npsn = resolveTenantNpsn();
  const docId = makeAssessmentDocId(assessKey);
  try {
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

    // Fallback read from legacy root collection if tenant doc doesn't exist yet
    const legacySnap = await withAssessmentTimeout(
      getDoc(doc(db, ASSESSMENTS_COLLECTION, docId)),
      3500,
      null as any
    );
    if (legacySnap && legacySnap.exists()) {
      const payload = legacySnap.data() as { data?: AssessmentData };
      if (payload?.data && typeof payload.data === 'object') {
        return payload.data;
      }
    }
    return null;
  } catch {
    return null;
  }
}

export function subscribeToAssessmentDoc(
  assessKey: string,
  onUpdate: (data: AssessmentData) => void
): () => void {
  if (!assessKey) return () => {};
  const npsn = resolveTenantNpsn();
  let checkedLegacy = false;
  try {
    const docId = makeAssessmentDocId(assessKey);
    return onSnapshot(
      tenantDoc(ASSESSMENTS_COLLECTION, docId, npsn),
      (snap) => {
        if (!snap.exists()) {
          if (!checkedLegacy && !snap.metadata?.fromCache) {
            checkedLegacy = true;
            void getDoc(doc(db, ASSESSMENTS_COLLECTION, docId))
              .then((legacySnap) => {
                if (legacySnap.exists()) {
                  const payload = legacySnap.data() as { data?: AssessmentData };
                  if (payload?.data && typeof payload.data === 'object') {
                    const localCurrent = getStoredAssessments(assessKey);
                    const merged = mergeAssessmentData(localCurrent, payload.data);
                    runWithoutStorageSync(() => {
                      saveStoredAssessments(assessKey, merged);
                    });
                    onUpdate(merged);
                  }
                }
              })
              .catch(() => {});
          }
          return;
        }
        const payload = snap.data() as { data?: AssessmentData };
        if (!payload?.data || typeof payload.data !== 'object') return;
        const pending = getPendingAssessmentsMap()[assessKey];
        if (pending) {
          const merged = mergeAssessmentData(payload.data, pending.data);
          runWithoutStorageSync(() => {
            saveStoredAssessments(assessKey, merged);
          });
          onUpdate(merged);
        } else {
          const localCurrent = getStoredAssessments(assessKey);
          const merged = mergeAssessmentData(localCurrent, payload.data);
          runWithoutStorageSync(() => {
            saveStoredAssessments(assessKey, merged);
          });
          onUpdate(merged);
        }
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
