import { Subject } from '../types';
import {
  IMMUTABLE_BUNDLE_IDS,
  IMMUTABLE_LOCAL_KEYS,
  readLocalJsonWithMigration,
  safeWriteBundledDoc,
  sanitizeBundleSegment,
  writeImmutableLocalJson,
} from './immutableStorage';
import { clampKktpAmbang } from './kktpInterval';
import {
  getActiveFilters,
  getSiblingClassesForGrade,
  getStoredSubjectsForClass,
} from './storage';
import {
  isDefaultInitialTerm,
  makeTermSegment,
  normalizeSemesterLabel,
} from './semesterUtils';

export const DEFAULT_INKLUSI_KKTP = 60;
export const KKTP_INKLUSI_UPDATED_EVENT = 'serbu21-kktp-inklusi-updated';

export interface InclusionKktpEntry {
  kelas: string;
  subjectId: string;
  subjectName: string;
  kktp: number;
  updatedAt: string;
  updatedBy?: string;
}

export type InclusionKktpMap = Record<string, InclusionKktpEntry>;

export function getInclusionKktpStorageKeyForTerm(year?: string, semester?: string): string {
  const filters = getActiveFilters();
  const y = year || filters.year;
  const sem = normalizeSemesterLabel(semester || filters.semester);
  if (isDefaultInitialTerm(y, sem)) {
    return IMMUTABLE_LOCAL_KEYS.KKTP_INKLUSI_SETTINGS;
  }
  return `${IMMUTABLE_LOCAL_KEYS.KKTP_INKLUSI_SETTINGS}__${makeTermSegment(y, sem)}`;
}

function normalizeSubjectKeyPart(subject?: Partial<Pick<Subject, 'id' | 'name' | 'code'>> | null): string {
  if (!subject) return '';
  if (subject.name) {
    return subject.name
      .toLowerCase()
      .replace(/\(.*?\)/g, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  }
  return (subject.id || '').toLowerCase().trim();
}

function getSubjectSuffix(subjectId?: string): string {
  const raw = String(subjectId || '').trim().toLowerCase();
  const m = raw.match(/^s_[0-9a-z]+_(.+)$/);
  return m ? m[1] : raw;
}

export function isSameSubjectAcrossClasses(
  a?: Partial<Pick<Subject, 'id' | 'name' | 'code'>> | null,
  b?: Partial<Pick<Subject, 'id' | 'name' | 'code'>> | null
): boolean {
  if (!a || !b) return false;
  if (a.id && b.id && a.id === b.id) return true;
  const sufA = getSubjectSuffix(a.id);
  const sufB = getSubjectSuffix(b.id);
  if (sufA && sufB && sufA === sufB) return true;
  const nameA = normalizeSubjectKeyPart(a);
  const nameB = normalizeSubjectKeyPart(b);
  return Boolean(nameA && nameB && nameA === nameB);
}

export function normalizeInclusionKktpMap(raw: unknown): InclusionKktpMap {
  if (!raw || typeof raw !== 'object') return {};
  const result: InclusionKktpMap = {};
  Object.values(raw as Record<string, any>).forEach((entry) => {
    if (!entry || typeof entry !== 'object') return;
    if (!entry.kelas || !entry.subjectId || typeof entry.kktp !== 'number') return;
    const key = `${entry.kelas}__${entry.subjectId}`;
    const existing = result[key];
    if (!existing || String(entry.updatedAt || '') >= String(existing.updatedAt || '')) {
      result[key] = {
        kelas: String(entry.kelas),
        subjectId: String(entry.subjectId),
        subjectName: String(entry.subjectName || ''),
        kktp: clampKktpAmbang(entry.kktp),
        updatedAt: String(entry.updatedAt || new Date().toISOString()),
        updatedBy: entry.updatedBy ? String(entry.updatedBy) : undefined,
      };
    }
  });
  return result;
}

export function getStoredInclusionKktpMap(year?: string, semester?: string): InclusionKktpMap {
  const filters = getActiveFilters();
  const y = year || filters.year;
  const sem = normalizeSemesterLabel(semester || filters.semester);
  const key = getInclusionKktpStorageKeyForTerm(y, sem);
  if (isDefaultInitialTerm(y, sem)) {
    const raw = readLocalJsonWithMigration<Record<string, any>>(key, [], {});
    return normalizeInclusionKktpMap(raw);
  }
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return {};
    return normalizeInclusionKktpMap(JSON.parse(raw));
  } catch {
    return {};
  }
}

export function findExplicitInclusionKktpEntry(
  kelas: string,
  subject?: Partial<Pick<Subject, 'id' | 'name' | 'code'>> | null,
  mapOverride?: InclusionKktpMap,
  year?: string,
  semester?: string
): InclusionKktpEntry | null {
  if (!kelas || !subject) return null;
  const map = mapOverride || getStoredInclusionKktpMap(year, semester);

  if (subject.id) {
    const direct = map[`${kelas}__${subject.id}`];
    if (direct && typeof direct.kktp === 'number') return direct;
  }

  const targetNameNorm = normalizeSubjectKeyPart(subject);
  const targetSuffix = getSubjectSuffix(subject.id);

  // 1. Cari di kelas yang sama berdasarkan nama mapel atau suffix ID
  const entries = Object.values(map);
  const sameClassMatch = entries.find((e) => {
    if (e.kelas !== kelas) return false;
    if (subject.id && e.subjectId === subject.id) return true;
    const eSuffix = getSubjectSuffix(e.subjectId);
    if (targetSuffix && eSuffix && targetSuffix === eSuffix) return true;
    const eNameNorm = normalizeSubjectKeyPart({ id: e.subjectId, name: e.subjectName });
    return Boolean(targetNameNorm && eNameNorm && targetNameNorm === eNameNorm);
  });
  if (sameClassMatch) return sameClassMatch;

  // 2. Fallback: cek rombel paralel di jenjang yang sama
  const siblings = getSiblingClassesForGrade(kelas);
  const siblingMatch = entries.find((e) => {
    if (!siblings.includes(e.kelas)) return false;
    const eSuffix = getSubjectSuffix(e.subjectId);
    if (targetSuffix && eSuffix && targetSuffix === eSuffix) return true;
    const eNameNorm = normalizeSubjectKeyPart({ id: e.subjectId, name: e.subjectName });
    return Boolean(targetNameNorm && eNameNorm && targetNameNorm === eNameNorm);
  });
  return siblingMatch || null;
}

export function getExplicitInclusionKktpForSubject(
  kelas: string,
  subject?: Partial<Pick<Subject, 'id' | 'name' | 'code'>> | null,
  mapOverride?: InclusionKktpMap,
  year?: string,
  semester?: string
): number | null {
  const entry = findExplicitInclusionKktpEntry(kelas, subject, mapOverride, year, semester);
  return entry ? clampKktpAmbang(entry.kktp) : null;
}

export function getEffectiveInclusionKktpForSubject(
  kelas: string,
  subject?: Partial<Pick<Subject, 'id' | 'name' | 'code' | 'kktp'>> | null,
  regularFallback = 75,
  mapOverride?: InclusionKktpMap,
  year?: string,
  semester?: string
): { ambang: number; isExplicit: boolean } {
  const explicit = getExplicitInclusionKktpForSubject(
    kelas,
    subject,
    mapOverride,
    year,
    semester
  );
  if (explicit !== null) {
    return { ambang: explicit, isExplicit: true };
  }
  const reg = typeof subject?.kktp === 'number' ? subject.kktp : regularFallback;
  return {
    ambang: clampKktpAmbang(Math.min(reg || 75, DEFAULT_INKLUSI_KKTP)),
    isExplicit: false,
  };
}

function dispatchInclusionKktpUpdated(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(KKTP_INKLUSI_UPDATED_EVENT));
  }
}

export function saveInclusionKktpMapForTerm(params: {
  map: InclusionKktpMap;
  year?: string;
  semester?: string;
  npsn?: string | null;
}): InclusionKktpMap {
  const filters = getActiveFilters();
  const y = params.year || filters.year;
  const sem = normalizeSemesterLabel(params.semester || filters.semester);
  const key = getInclusionKktpStorageKeyForTerm(y, sem);
  const normalized = normalizeInclusionKktpMap(params.map);
  writeImmutableLocalJson(key, normalized);
  dispatchInclusionKktpUpdated();

  const cloudPatch: Record<string, InclusionKktpEntry> = {};
  Object.entries(normalized).forEach(([k, v]) => {
    cloudPatch[sanitizeBundleSegment(k)] = v;
  });

  if (isDefaultInitialTerm(y, sem)) {
    void safeWriteBundledDoc({
      bundleId: IMMUTABLE_BUNDLE_IDS.KKTP_SETTINGS,
      npsn: params.npsn,
      payload: {
        inklusiByClassAndSubject: cloudPatch,
      },
      merge: true,
    });
  } else {
    const termSeg = makeTermSegment(y, sem);
    void safeWriteBundledDoc({
      bundleId: IMMUTABLE_BUNDLE_IDS.KKTP_SETTINGS,
      npsn: params.npsn,
      payload: {
        byTerm: {
          [termSeg]: cloudPatch,
        },
      },
      merge: true,
    });
  }
  return normalized;
}

export function saveInclusionKktpForClassSubject(params: {
  kelas: string;
  subject: Pick<Subject, 'id' | 'name' | 'code'>;
  kktp: number;
  npsn?: string | null;
  updatedBy?: string;
  year?: string;
  semester?: string;
}): InclusionKktpMap {
  const filters = getActiveFilters();
  const y = params.year || filters.year;
  const sem = normalizeSemesterLabel(params.semester || filters.semester);
  const clamped = clampKktpAmbang(params.kktp);
  const now = new Date().toISOString();
  const existingMap = getStoredInclusionKktpMap(y, sem);
  const nextMap: InclusionKktpMap = { ...existingMap };
  const cloudPatch: Record<string, InclusionKktpEntry> = {};

  const siblings = getSiblingClassesForGrade(params.kelas);
  const targets = siblings.length > 0 ? siblings : [params.kelas];

  targets.forEach((sibClass) => {
    const sibSubjects = getStoredSubjectsForClass(sibClass, y, sem);
    const matchedSub =
      sibSubjects.find((s) => isSameSubjectAcrossClasses(s, params.subject)) ||
      (sibClass === params.kelas ? params.subject : null);

    if (!matchedSub?.id) return;

    const entry: InclusionKktpEntry = {
      kelas: sibClass,
      subjectId: matchedSub.id,
      subjectName: matchedSub.name || params.subject.name,
      kktp: clamped,
      updatedAt: now,
      updatedBy: params.updatedBy || 'guru',
    };
    const localKey = `${sibClass}__${matchedSub.id}`;
    nextMap[localKey] = entry;
    cloudPatch[sanitizeBundleSegment(localKey)] = entry;
  });

  writeImmutableLocalJson(getInclusionKktpStorageKeyForTerm(y, sem), nextMap);
  dispatchInclusionKktpUpdated();

  void safeWriteBundledDoc({
    bundleId: IMMUTABLE_BUNDLE_IDS.KKTP_SETTINGS,
    npsn: params.npsn,
    payload: isDefaultInitialTerm(y, sem)
      ? { inklusiByClassAndSubject: cloudPatch }
      : { byTerm: { [makeTermSegment(y, sem)]: cloudPatch } },
    merge: true,
  });

  return nextMap;
}

export function saveInclusionKktpForAllSubjectsInClass(params: {
  kelas: string;
  subjects: Array<Pick<Subject, 'id' | 'name' | 'code'>>;
  kktp: number;
  npsn?: string | null;
  updatedBy?: string;
  year?: string;
  semester?: string;
}): InclusionKktpMap {
  const filters = getActiveFilters();
  const y = params.year || filters.year;
  const sem = normalizeSemesterLabel(params.semester || filters.semester);
  const clamped = clampKktpAmbang(params.kktp);
  const now = new Date().toISOString();
  const existingMap = getStoredInclusionKktpMap(y, sem);
  const nextMap: InclusionKktpMap = { ...existingMap };
  const cloudPatch: Record<string, InclusionKktpEntry> = {};

  const siblings = getSiblingClassesForGrade(params.kelas);
  const targets = siblings.length > 0 ? siblings : [params.kelas];

  targets.forEach((sibClass) => {
    const sibSubjects = getStoredSubjectsForClass(sibClass, y, sem);
    const listToUse = sibSubjects.length > 0 ? sibSubjects : params.subjects;
    listToUse.forEach((sub) => {
      if (!sub?.id) return;
      const entry: InclusionKktpEntry = {
        kelas: sibClass,
        subjectId: sub.id,
        subjectName: sub.name,
        kktp: clamped,
        updatedAt: now,
        updatedBy: params.updatedBy || 'guru',
      };
      const localKey = `${sibClass}__${sub.id}`;
      nextMap[localKey] = entry;
      cloudPatch[sanitizeBundleSegment(localKey)] = entry;
    });
  });

  writeImmutableLocalJson(getInclusionKktpStorageKeyForTerm(y, sem), nextMap);
  dispatchInclusionKktpUpdated();

  void safeWriteBundledDoc({
    bundleId: IMMUTABLE_BUNDLE_IDS.KKTP_SETTINGS,
    npsn: params.npsn,
    payload: isDefaultInitialTerm(y, sem)
      ? { inklusiByClassAndSubject: cloudPatch }
      : { byTerm: { [makeTermSegment(y, sem)]: cloudPatch } },
    merge: true,
  });

  return nextMap;
}
