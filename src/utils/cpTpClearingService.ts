import {
  collection,
  deleteDoc,
  deleteField,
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
  formatFirebaseTechnicalError,
  guardReadOnlyFirestore,
  isFirestoreQuotaPaused,
  isQuotaExhaustedError,
  markFirestoreQuotaPaused,
  sanitizeForFirestore,
  withFirestoreWriteTimeout,
} from './firebase';
import { getActiveSchoolNpsn } from './examAnswerKeyFirestore';
import { IMMUTABLE_BUNDLE_IDS } from './immutableStorage';
import { CP_TP_REGULER_COLLECTION } from './cpTpRegulerFirestore';
import { INKLUSI_CP_TP_COLLECTION, getInklusiGroupDocId } from './inklusiCurriculumFirestore';
import {
  getActiveFilters,
  getStoredSubjectsByClass,
  saveStoredSubjectsByClassForTerm,
  STORAGE_KEYS,
} from './storage';
import {
  isDefaultInitialTerm,
  isSemesterOneLabel,
  makeTermSegment,
  normalizeSemesterLabel,
} from './semesterUtils';

export async function clearAllCpTpRegulerStorageAndCloud(
  npsn?: string,
  academicYear?: string,
  semester?: string
): Promise<number> {
  guardReadOnlyFirestore('Kosongkan CP & TP Reguler');
  const tenant = getActiveSchoolNpsn(npsn);
  const filters = getActiveFilters();
  const targetYear = academicYear || filters.year;
  const targetSem = normalizeSemesterLabel(semester || filters.semester);
  const isDefaultTerm = isDefaultInitialTerm(targetYear, targetSem);
  let deletedCount = 0;
  let clearedByClass: Record<string, any[]> = {};

  // 1. Bersihkan localStorage terkait subjek / CP TP reguler pada term aktif saja
  try {
    const parsed = getStoredSubjectsByClass(targetYear, targetSem);
    if (parsed && typeof parsed === 'object' && Object.keys(parsed).length > 0) {
      Object.keys(parsed).forEach((cls) => {
        if (Array.isArray(parsed[cls])) {
          parsed[cls] = parsed[cls].map((sub: any) => ({
            ...sub,
            description: '',
            tujuanPembelajaran: [],
          }));
          deletedCount += 1;
        }
      });
      clearedByClass = parsed;
      saveStoredSubjectsByClassForTerm(parsed, targetYear, targetSem);
    }
    if (isDefaultTerm) {
      const rawSubjects = localStorage.getItem(STORAGE_KEYS.SUBJECTS);
      if (rawSubjects) {
        const parsedSubs = JSON.parse(rawSubjects);
        if (Array.isArray(parsedSubs)) {
          const cleared = parsedSubs.map((sub: any) => ({
            ...sub,
            description: '',
            tujuanPembelajaran: [],
          }));
          localStorage.setItem(STORAGE_KEYS.SUBJECTS, JSON.stringify(cleared));
        }
      }
    }
  } catch {}

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error('[offline] Perangkat sedang offline saat mengosongkan CP & TP Reguler di Cloud.');
  }
  if (isFirestoreQuotaPaused()) {
    throw new Error('[resource-exhausted] Kuota tulis harian Firestore sedang terjeda sementara.');
  }

  try {
    const nowTs = Date.now();
    // 2. Kosongkan dokumen pada `cp_tp_reguler` yang sesuai dengan term aktif
    const colSnap = await getDocs(query(collection(db, 'schools', tenant, CP_TP_REGULER_COLLECTION), limit(800)));
    if (!colSnap.empty) {
      const matchingDocs = colSnap.docs.filter((d) => {
        const data = d.data() || {};
        const docYear = String(data.tahunPelajaran || data.subject?.tahun_ajaran || '2026/2027').trim();
        const docSem = String(data.semester || data.subject?.semester || 'Semester 1').trim();
        return (
          docYear === targetYear.trim() &&
          isSemesterOneLabel(docSem) === isSemesterOneLabel(targetSem)
        );
      });
      for (let i = 0; i < matchingDocs.length; i += 150) {
        const batch = writeBatch(db);
        matchingDocs.slice(i, i + 150).forEach((d) => {
          const data = d.data() || {};
          const prevSub = data.subject && typeof data.subject === 'object' ? data.subject : {};
          batch.set(
            d.ref,
            sanitizeForFirestore({
              subject: {
                ...prevSub,
                description: '',
                tujuanPembelajaran: [],
              },
              clearedAt: nowTs,
              updatedAt: new Date(nowTs).toISOString(),
              serverTime: serverTimestamp(),
            }),
            { merge: true }
          );
        });
        await withFirestoreWriteTimeout(batch.commit(), `clear_cp_tp_reguler_${i}`, 10000);
      }
    }

    // 3. Sinkronkan ke bundled/cp_tp sesuai term
    const ref = doc(db, 'schools', tenant, 'bundled', IMMUTABLE_BUNDLE_IDS.CP_TP);
    if (isDefaultTerm) {
      await withFirestoreWriteTimeout(
        setDoc(
          ref,
          sanitizeForFirestore({
            bundleId: IMMUTABLE_BUNDLE_IDS.CP_TP,
            npsn: tenant,
            subjectsByClass: clearedByClass,
            cpClearedAt: nowTs,
            updatedAt: nowTs,
            serverTime: serverTimestamp(),
          }),
          { merge: true }
        ),
        'clear_bundled_cp_tp_reguler',
        8000
      );
    } else {
      const termSeg = makeTermSegment(targetYear, targetSem);
      await withFirestoreWriteTimeout(
        setDoc(
          ref,
          sanitizeForFirestore({
            bundleId: IMMUTABLE_BUNDLE_IDS.CP_TP,
            npsn: tenant,
            subjectsByTerm: {
              [termSeg]: clearedByClass,
            },
            updatedAt: nowTs,
            serverTime: serverTimestamp(),
          }),
          { merge: true }
        ),
        'clear_bundled_cp_tp_reguler_term',
        8000
      );
    }
  } catch (err) {
    if (isQuotaExhaustedError(err)) markFirestoreQuotaPaused(err);
    const tech = formatFirebaseTechnicalError(err);
    const e = new Error(tech.display) as Error & { code?: string };
    e.code = tech.code;
    throw e;
  }

  return Math.max(1, deletedCount);
}

export async function clearAllCpTpInklusiStorageAndCloud(
  npsn?: string,
  academicYear?: string,
  semester?: string
): Promise<number> {
  guardReadOnlyFirestore('Kosongkan CP & TP Inklusi');
  const tenant = getActiveSchoolNpsn(npsn);
  let count = 0;
  let remainingList: any[] = [];

  const matchesTargetTerm = (it: any): boolean => {
    if (academicYear && academicYear !== 'ALL') {
      const itYear = String(it?.tahun_ajaran || '2026/2027').trim();
      if (itYear !== academicYear.trim()) return false;
    }
    if (semester && semester !== 'ALL') {
      const itSem = String(it?.semester || '1').trim();
      if (!itSem.toLowerCase().includes('semua') && isSemesterOneLabel(itSem) !== isSemesterOneLabel(semester)) {
        return false;
      }
    }
    return true;
  };

  try {
    const raw = localStorage.getItem('serbu21_data_inklusi_cp_tp');
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        if ((academicYear && academicYear !== 'ALL') || (semester && semester !== 'ALL')) {
          remainingList = parsed.filter((it: any) => !matchesTargetTerm(it));
          count = parsed.length - remainingList.length;
          localStorage.setItem('serbu21_data_inklusi_cp_tp', JSON.stringify(remainingList));
        } else {
          count = parsed.length;
          localStorage.setItem('serbu21_data_inklusi_cp_tp', JSON.stringify([]));
        }
      }
    }
  } catch {}

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error('[offline] Perangkat sedang offline saat mengosongkan CP & TP Inklusi di Cloud.');
  }
  if (isFirestoreQuotaPaused()) {
    throw new Error('[resource-exhausted] Kuota tulis harian Firestore sedang terjeda sementara.');
  }

  try {
    const nowTs = Date.now();
    const nowIso = new Date(nowTs).toISOString();
    const colSnap = await getDocs(
      query(collection(db, 'schools', tenant, INKLUSI_CP_TP_COLLECTION), limit(500))
    );

    const hasTermFilter =
      (academicYear && academicYear !== 'ALL') || (semester && semester !== 'ALL');

    if (!colSnap.empty) {
      if (hasTermFilter) {
        const remainingByDoc = new Map<string, Record<string, any>>();
        remainingList.forEach((it) => {
          const dId = getInklusiGroupDocId(it.jenis_inklusi, it.kelas_fase, it.mata_pelajaran);
          const map = remainingByDoc.get(dId) || {};
          map[it.id] = sanitizeForFirestore(it);
          remainingByDoc.set(dId, map);
        });

        const docsList = colSnap.docs;
        for (let i = 0; i < docsList.length; i += 150) {
          const batch = writeBatch(db);
          docsList.slice(i, i + 150).forEach((d) => {
            const data = d.data() as Record<string, any>;
            if (data?.itemsById && typeof data.itemsById === 'object') {
              const filtered: Record<string, any> = {};
              let removed = false;
              Object.entries(data.itemsById).forEach(([k, val]: [string, any]) => {
                if (matchesTargetTerm(val)) {
                  removed = true;
                } else {
                  filtered[k] = val;
                }
              });
              if (removed) {
                if (Object.keys(filtered).length === 0) {
                  batch.delete(d.ref);
                } else {
                  batch.set(
                    d.ref,
                    sanitizeForFirestore({
                      itemsById: filtered,
                      updatedAt: nowIso,
                      serverTime: serverTimestamp(),
                    })
                  );
                }
              }
            } else if (matchesTargetTerm(data)) {
              batch.delete(d.ref);
            }
          });
          await withFirestoreWriteTimeout(batch.commit(), `clear_inklusi_yr_${i}`, 10000);
        }
      } else {
        const docsList = colSnap.docs;
        for (let i = 0; i < docsList.length; i += 150) {
          const batch = writeBatch(db);
          docsList.slice(i, i + 150).forEach((d) => batch.delete(d.ref));
          await withFirestoreWriteTimeout(batch.commit(), `clear_inklusi_all_${i}`, 10000);
        }
      }
    }

    // Sinkronkan juga ke bundled/cp_tp lama
    const ref = doc(db, 'schools', tenant, 'bundled', IMMUTABLE_BUNDLE_IDS.CP_TP);
    if (hasTermFilter) {
      const inklusiById: Record<string, any> = {};
      remainingList.forEach((it: any) => {
        inklusiById[it.id] = sanitizeForFirestore(it);
      });
      await withFirestoreWriteTimeout(
        setDoc(
          ref,
          sanitizeForFirestore({
            bundleId: IMMUTABLE_BUNDLE_IDS.CP_TP,
            npsn: tenant,
            inklusiById,
            updatedAt: nowTs,
            serverTime: serverTimestamp(),
          }),
          { merge: true }
        ),
        'clear_bundled_inklusi_yr',
        8000
      );
    } else {
      await withFirestoreWriteTimeout(
        setDoc(
          ref,
          sanitizeForFirestore({
            bundleId: IMMUTABLE_BUNDLE_IDS.CP_TP,
            npsn: tenant,
            inklusiById: deleteField(),
            inklusiClearedAt: nowTs,
            updatedAt: nowTs,
            serverTime: serverTimestamp(),
          }),
          { merge: true }
        ),
        'clear_bundled_inklusi_all',
        8000
      );
    }
  } catch (err) {
    if (isQuotaExhaustedError(err)) markFirestoreQuotaPaused(err);
    const tech = formatFirebaseTechnicalError(err);
    const e = new Error(tech.display) as Error & { code?: string };
    e.code = tech.code;
    throw e;
  }

  return Math.max(1, count);
}

export async function clearAllCpTpGlobalStorageAndCloud(
  npsn?: string,
  academicYear?: string,
  semester?: string
): Promise<number> {
  const cReg = await clearAllCpTpRegulerStorageAndCloud(npsn, academicYear, semester);
  const cInk = await clearAllCpTpInklusiStorageAndCloud(npsn, academicYear, semester);
  return cReg + cInk;
}
