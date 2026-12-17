import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Unsubscribe,
  writeBatch,
} from 'firebase/firestore';
import { Subject } from '../types';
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
  withFirestoreWriteTimeout,
} from './firebase';
import { getBlankSubjectsForGrade, getDefaultSubjectsForGrade, getGradeNumberFromClass } from '../data/classCurriculumData';
import {
  CLASSES_LIST,
  getActiveFilters,
  getStoredSubjectsByClass,
  runWithoutStorageSync,
  saveStoredSubjectsByClassForTerm,
  syncSubjectsByClassPerGrade,
} from './storage';
import {
  IMMUTABLE_BUNDLE_IDS,
  makeSafeDocKey,
} from './immutableStorage';
import {
  deduplicateAndNormalizeSubjectList,
  findMatchingSubjectIndex,
} from './subjectNormalization';
import {
  isDefaultInitialTerm,
  isSemesterOneLabel,
  makeTermSegment,
  normalizeSemesterLabel,
} from './semesterUtils';

export const CP_TP_REGULER_COLLECTION = 'cp_tp_reguler';

export interface CpTpRegulerDocPayload {
  id: string;
  npsn: string;
  grade: number;
  jenjang_kelas: string;
  kode_mapel: string;
  nama_mapel: string;
  tahunPelajaran?: string;
  semester?: string;
  subject: Subject;
  updatedAt: string;
  updatedBy?: string;
}

/**
 * Kunci dokumen CP & TP Reguler terpisah per `[jenjang_kelas]_[kode_mapel]`
 * untuk term awal default (`2026/2027 Semester 1`), dan berprefiks term untuk semester/tahun lainnya.
 */
export function getCpTpRegulerDocId(
  jenjangKelasOrGrade: string | number,
  kodeMapel: string,
  year?: string,
  semester?: string
): string {
  const filters = getActiveFilters();
  const y = year || filters.year;
  const sem = normalizeSemesterLabel(semester || filters.semester);
  const jenjangStr =
    typeof jenjangKelasOrGrade === 'number'
      ? `Kelas_${jenjangKelasOrGrade}`
      : String(jenjangKelasOrGrade || 'Kelas_6').trim();
  const safeKode = String(kodeMapel || 'MAPEL').trim();
  if (isDefaultInitialTerm(y, sem)) {
    return makeSafeDocKey(`${jenjangStr}_${safeKode}`, 180);
  }
  return makeSafeDocKey(`${makeTermSegment(y, sem)}__${jenjangStr}_${safeKode}`, 180);
}

function createCpTpTechnicalError(err: unknown): Error & { code?: string } {
  const tech = formatFirebaseTechnicalError(err);
  const e = new Error(tech.display) as Error & { code?: string };
  e.code = tech.code;
  return e;
}

function buildRegulerDocPayload(params: {
  npsn: string;
  grade: number;
  subject: Subject;
  year?: string;
  semester?: string;
  updatedBy?: string;
  updatedAt?: string;
}): CpTpRegulerDocPayload {
  const filters = getActiveFilters();
  const y = params.year || params.subject.tahun_ajaran || filters.year;
  const sem = normalizeSemesterLabel(params.semester || params.subject.semester || filters.semester);
  const grade = Number.isFinite(params.grade) && params.grade >= 1 && params.grade <= 6 ? params.grade : 6;
  const jenjangKelas = `Kelas ${grade}`;
  const kodeMapel = String(params.subject.code || params.subject.id || params.subject.name || 'MAPEL').trim();
  const docId = getCpTpRegulerDocId(jenjangKelas, kodeMapel, y, sem);
  const nowIso = params.updatedAt || new Date().toISOString();

  return sanitizeForFirestore({
    id: docId,
    npsn: params.npsn,
    grade,
    jenjang_kelas: jenjangKelas,
    kode_mapel: kodeMapel,
    nama_mapel: params.subject.name || kodeMapel,
    tahunPelajaran: y,
    semester: sem,
    subject: sanitizeForFirestore({
      ...params.subject,
      code: kodeMapel,
      tahun_ajaran: y,
      semester: sem,
      tujuanPembelajaran: Array.isArray(params.subject.tujuanPembelajaran)
        ? params.subject.tujuanPembelajaran
        : [],
    }),
    updatedAt: nowIso,
    updatedBy: params.updatedBy || 'guru',
  });
}

function doesCpTpDocMatchTerm(
  d: CpTpRegulerDocPayload,
  targetYear: string,
  targetSemester: string
): boolean {
  const docYear = String(d.tahunPelajaran || d.subject?.tahun_ajaran || '2026/2027').trim();
  const docSem = String(d.semester || d.subject?.semester || 'Semester 1').trim();
  return (
    docYear === targetYear.trim() &&
    isSemesterOneLabel(docSem) === isSemesterOneLabel(targetSemester)
  );
}

/**
 * Menyimpan 1 mata pelajaran CP & TP Reguler langsung ke dokumen terpisah
 * `schools/{npsn}/cp_tp_reguler/[term__][jenjang_kelas]_[kode_mapel]` dengan `{ merge: true }`.
 */
export async function saveSingleSubjectCpTpRegulerToCloud(params: {
  className: string;
  subject: Subject;
  year?: string;
  semester?: string;
  updatedBy?: string;
  npsn?: string | null;
}): Promise<CpTpRegulerDocPayload> {
  guardReadOnlyFirestore('Simpan CP & TP Reguler');
  const npsn = resolveTenantNpsn(params.npsn);
  const grade = getGradeNumberFromClass(params.className || params.subject.kelas || 'Kelas 6A');
  const payload = buildRegulerDocPayload({
    npsn,
    grade,
    subject: params.subject,
    year: params.year,
    semester: params.semester,
    updatedBy: params.updatedBy,
  });

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    enqueueOutboxWrite(['schools', npsn, CP_TP_REGULER_COLLECTION, payload.id], 'set', payload, true);
    notifyCloudSyncState('offline');
    throw createCpTpTechnicalError({
      code: 'offline',
      message: 'Perangkat sedang offline. Perubahan CP & TP disimpan ke antrean lokal.',
    });
  }

  if (isFirestoreQuotaPaused()) {
    enqueueOutboxWrite(['schools', npsn, CP_TP_REGULER_COLLECTION, payload.id], 'set', payload, true);
    notifyCloudSyncState('offline');
    throw createCpTpTechnicalError({
      code: 'resource-exhausted',
      message: 'Kuota tulis harian Firestore sedang terjeda sementara.',
    });
  }

  notifyCloudSyncState('syncing');
  try {
    await withFirestoreWriteTimeout(
      setDoc(
        doc(db, 'schools', npsn, CP_TP_REGULER_COLLECTION, payload.id),
        sanitizeForFirestore({
          ...payload,
          serverTime: serverTimestamp(),
        }),
        { merge: true }
      ),
      `${CP_TP_REGULER_COLLECTION}/${payload.id}`,
      8000
    );
    notifyCloudSyncState('connected');
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('sekolahku-cloud-sync-updated'));
    }
    return payload;
  } catch (err) {
    const tech = formatFirebaseTechnicalError(err);
    if (isQuotaExhaustedError(err)) {
      markFirestoreQuotaPaused(err);
      enqueueOutboxWrite(['schools', npsn, CP_TP_REGULER_COLLECTION, payload.id], 'set', payload, true);
    } else if (!isPermissionDeniedError(err) && tech.code !== 'invalid-argument') {
      enqueueOutboxWrite(['schools', npsn, CP_TP_REGULER_COLLECTION, payload.id], 'set', payload, true);
    }
    notifyCloudSyncState('offline');
    console.error(`[Firestore Error ${CP_TP_REGULER_COLLECTION}/${payload.id}]`, tech.display, err);
    throw createCpTpTechnicalError(err);
  }
}

/**
 * Menyimpan batch CP & TP Reguler secara terpisah per dokumen `[term__][jenjang_kelas]_[kode_mapel]`.
 */
export async function saveBatchCpTpRegulerToCloud(params: {
  subjectsByClass: Record<string, Subject[]>;
  affectedGrades?: number[];
  year?: string;
  semester?: string;
  updatedBy?: string;
  npsn?: string | null;
}): Promise<number> {
  guardReadOnlyFirestore('Simpan Massal CP & TP Reguler');
  const npsn = resolveTenantNpsn(params.npsn);
  const filters = getActiveFilters();
  const targetYear = params.year || filters.year;
  const targetSemester = normalizeSemesterLabel(params.semester || filters.semester);
  const nowIso = new Date().toISOString();
  const gradeFilter =
    params.affectedGrades && params.affectedGrades.length > 0
      ? new Set(params.affectedGrades)
      : null;

  const docsById = new Map<string, CpTpRegulerDocPayload>();
  Object.entries(params.subjectsByClass || {}).forEach(([clsName, subList]) => {
    if (!Array.isArray(subList)) return;
    const grade = getGradeNumberFromClass(clsName);
    if (gradeFilter && !gradeFilter.has(grade)) return;

    subList.forEach((sub) => {
      if (!sub || !sub.name) return;
      const docPayload = buildRegulerDocPayload({
        npsn,
        grade,
        subject: sub,
        year: targetYear,
        semester: targetSemester,
        updatedBy: params.updatedBy,
        updatedAt: nowIso,
      });
      const prev = docsById.get(docPayload.id);
      if (!prev) {
        docsById.set(docPayload.id, docPayload);
      } else {
        const prevScore =
          (prev.subject.tujuanPembelajaran?.length || 0) + (prev.subject.description ? 1 : 0);
        const curScore =
          (docPayload.subject.tujuanPembelajaran?.length || 0) +
          (docPayload.subject.description ? 1 : 0);
        if (curScore >= prevScore) {
          docsById.set(docPayload.id, docPayload);
        }
      }
    });
  });

  const payloadList = Array.from(docsById.values());
  if (payloadList.length === 0) return 0;

  const enqueueAll = () => {
    payloadList.forEach((p) => {
      enqueueOutboxWrite(['schools', npsn, CP_TP_REGULER_COLLECTION, p.id], 'set', p, true);
    });
  };

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    enqueueAll();
    notifyCloudSyncState('offline');
    throw createCpTpTechnicalError({
      code: 'offline',
      message: 'Perangkat sedang offline. CP & TP gagal dikirim ke Firestore.',
    });
  }

  if (isFirestoreQuotaPaused()) {
    enqueueAll();
    notifyCloudSyncState('offline');
    throw createCpTpTechnicalError({
      code: 'resource-exhausted',
      message: 'Kuota tulis harian Firestore sedang terjeda sementara.',
    });
  }

  notifyCloudSyncState('syncing');
  try {
    const CHUNK_SIZE = 150;
    for (let i = 0; i < payloadList.length; i += CHUNK_SIZE) {
      const chunk = payloadList.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);
      chunk.forEach((item) => {
        const ref = doc(db, 'schools', npsn, CP_TP_REGULER_COLLECTION, item.id);
        batch.set(
          ref,
          sanitizeForFirestore({
            ...item,
            serverTime: serverTimestamp(),
          }),
          { merge: true }
        );
      });
      await withFirestoreWriteTimeout(
        batch.commit(),
        `${CP_TP_REGULER_COLLECTION}_batch_${i}`,
        12000
      );
    }

    notifyCloudSyncState('connected');
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('sekolahku-cloud-sync-updated'));
    }
    return payloadList.length;
  } catch (err) {
    const tech = formatFirebaseTechnicalError(err);
    if (isQuotaExhaustedError(err)) {
      markFirestoreQuotaPaused(err);
      enqueueAll();
    } else if (!isPermissionDeniedError(err) && tech.code !== 'invalid-argument') {
      enqueueAll();
    }
    notifyCloudSyncState('offline');
    console.error(`[Firestore Error ${CP_TP_REGULER_COLLECTION} batch]`, tech.display, err);
    throw createCpTpTechnicalError(err);
  }
}

/**
 * Listener real-time ke koleksi `schools/{npsn}/cp_tp_reguler`, tersaring ketat berdasarkan
 * Tahun Ajaran dan Semester aktif agar data antar semester/tahun tidak pernah bercampur.
 */
export function subscribeToCpTpRegulerCollection(
  npsnInput: string | undefined,
  onSubjectsByClass: (subjectsByClass: Record<string, Subject[]>) => void,
  activeYear?: string,
  activeSemester?: string
): Unsubscribe {
  const npsn = resolveTenantNpsn(npsnInput);
  const filters = getActiveFilters();
  const targetYear = activeYear || filters.year;
  const targetSemester = normalizeSemesterLabel(activeSemester || filters.semester);
  const isDefaultTerm = isDefaultInitialTerm(targetYear, targetSemester);
  let checkedLegacyBundled = false;

  const applySplitDocs = (docs: CpTpRegulerDocPayload[]) => {
    if (docs.length === 0) return;
    const byGrade = new Map<number, CpTpRegulerDocPayload[]>();
    docs.forEach((d) => {
      const g = Number(d.grade) || getGradeNumberFromClass(d.jenjang_kelas || d.subject?.kelas || 'Kelas 6');
      const arr = byGrade.get(g) || [];
      arr.push(d);
      byGrade.set(g, arr);
    });

    const currentByClass = getStoredSubjectsByClass(targetYear, targetSemester);
    byGrade.forEach((gradeDocs, grade) => {
      const sampleClass = `Kelas ${grade}A`;
      const defaultList = isDefaultTerm
        ? getDefaultSubjectsForGrade(grade, sampleClass)
        : getBlankSubjectsForGrade(grade, sampleClass, targetYear, targetSemester);
      const baseList =
        Array.isArray(currentByClass[sampleClass]) && currentByClass[sampleClass].length > 0
          ? [...currentByClass[sampleClass]]
          : [...defaultList];

      const clearedTs = Math.max(0, ...gradeDocs.map((gd: any) => Number(gd.clearedAt || 0)));

      gradeDocs.forEach((gd) => {
        const sub = gd.subject;
        if (!sub || !sub.name) return;
        const docTs = Date.parse(String(gd.updatedAt || '')) || 0;
        const effectiveSub: Subject =
          clearedTs > 0 && docTs <= clearedTs
            ? { ...sub, description: '', tujuanPembelajaran: [] }
            : sub;

        const matchIdx = findMatchingSubjectIndex(
          baseList,
          effectiveSub.name,
          effectiveSub.code || gd.kode_mapel
        );
        if (matchIdx >= 0) {
          baseList[matchIdx] = {
            ...baseList[matchIdx],
            ...effectiveSub,
            kelas: sampleClass,
            tahun_ajaran: targetYear,
            semester: targetSemester,
          };
        } else {
          baseList.push({
            ...effectiveSub,
            kelas: sampleClass,
            tahun_ajaran: targetYear,
            semester: targetSemester,
          });
        }
      });

      const cleaned = deduplicateAndNormalizeSubjectList(baseList, grade, defaultList);
      CLASSES_LIST.filter((c) => getGradeNumberFromClass(c) === grade).forEach((cls) => {
        currentByClass[cls] = cleaned.map((s) => ({
          ...s,
          kelas: cls,
          tahun_ajaran: targetYear,
          semester: targetSemester,
        }));
      });
    });

    const synced = syncSubjectsByClassPerGrade(currentByClass, targetYear, targetSemester);
    runWithoutStorageSync(() => {
      saveStoredSubjectsByClassForTerm(synced, targetYear, targetSemester);
    });
    onSubjectsByClass(synced);
  };

  try {
    const colRef = collection(db, 'schools', npsn, CP_TP_REGULER_COLLECTION);
    return onSnapshot(
      query(colRef, limit(800)),
      (snap) => {
        const matchingDocs: CpTpRegulerDocPayload[] = [];
        if (!snap.empty) {
          snap.forEach((d) => {
            const data = d.data() as CpTpRegulerDocPayload;
            if (data && data.subject && doesCpTpDocMatchTerm(data, targetYear, targetSemester)) {
              matchingDocs.push({ ...data, id: d.id });
            }
          });
        }

        if (matchingDocs.length > 0) {
          applySplitDocs(matchingDocs);
          return;
        }

        if (!snap.metadata?.fromCache && !checkedLegacyBundled && !isCurrentSessionReadOnly()) {
          checkedLegacyBundled = true;
          void getDoc(doc(db, 'schools', npsn, 'bundled', IMMUTABLE_BUNDLE_IDS.CP_TP))
            .then((bundleSnap) => {
              if (!bundleSnap.exists()) return;
              const bundleData = bundleSnap.data() as Record<string, any>;
              const termSeg = makeTermSegment(targetYear, targetSemester);
              const subjectsByClass = isDefaultTerm
                ? bundleData?.subjectsByClass
                : bundleData?.subjectsByTerm?.[termSeg];
              if (
                subjectsByClass &&
                typeof subjectsByClass === 'object' &&
                Object.keys(subjectsByClass).length > 0
              ) {
                const synced = syncSubjectsByClassPerGrade(
                  subjectsByClass,
                  targetYear,
                  targetSemester
                );
                runWithoutStorageSync(() => {
                  saveStoredSubjectsByClassForTerm(synced, targetYear, targetSemester);
                });
                onSubjectsByClass(synced);
              }
            })
            .catch(() => {});
        }
      },
      (err) => {
        console.warn('CP & TP Reguler collection listener warning:', err);
      }
    );
  } catch {
    return () => {};
  }
}
