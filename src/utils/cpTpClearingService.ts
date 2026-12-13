import { doc, setDoc, deleteField, serverTimestamp } from 'firebase/firestore';
import { db, guardReadOnlyFirestore, isFirestoreQuotaPaused, isQuotaExhaustedError, markFirestoreQuotaPaused } from './firebase';
import { getActiveSchoolNpsn } from './examAnswerKeyFirestore';
import { IMMUTABLE_BUNDLE_IDS, stripUndefinedDeep } from './immutableStorage';

export async function clearAllCpTpRegulerStorageAndCloud(npsn?: string): Promise<number> {
  guardReadOnlyFirestore('Kosongkan CP & TP Reguler');
  const tenant = getActiveSchoolNpsn(npsn);
  let deletedCount = 0;
  let clearedByClass: Record<string, any[]> = {};

  // 1. Bersihkan localStorage terkait subjek / CP TP reguler
  try {
    const rawSubjectsByClass = localStorage.getItem('serbu21_data_subjects_by_class');
    if (rawSubjectsByClass) {
      const parsed = JSON.parse(rawSubjectsByClass);
      if (parsed && typeof parsed === 'object') {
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
        localStorage.setItem('serbu21_data_subjects_by_class', JSON.stringify(parsed));
      }
    }
    const rawSubjects = localStorage.getItem('serbu21_data_subjects');
    if (rawSubjects) {
      const parsed = JSON.parse(rawSubjects);
      if (Array.isArray(parsed)) {
        const cleared = parsed.map((sub: any) => ({
          ...sub,
          description: '',
          tujuanPembelajaran: [],
        }));
        localStorage.setItem('serbu21_data_subjects', JSON.stringify(cleared));
      }
    }
  } catch {}

  // 2. Kosongkan secara eksplisit di Cloud Firestore bundled/cp_tp agar perangkat lain menerima perubahan
  if (!isFirestoreQuotaPaused()) {
    try {
      const ref = doc(db, 'schools', tenant, 'bundled', IMMUTABLE_BUNDLE_IDS.CP_TP);
      await setDoc(
        ref,
        stripUndefinedDeep({
          bundleId: IMMUTABLE_BUNDLE_IDS.CP_TP,
          npsn: tenant,
          subjectsByClass: clearedByClass,
          cpClearedAt: Date.now(),
          updatedAt: Date.now(),
          serverTime: serverTimestamp(),
        }),
        { merge: true }
      );
    } catch (err) {
      if (isQuotaExhaustedError(err)) markFirestoreQuotaPaused(err);
    }
  }

  return Math.max(1, deletedCount);
}

export async function clearAllCpTpInklusiStorageAndCloud(
  npsn?: string,
  academicYear?: string
): Promise<number> {
  guardReadOnlyFirestore('Kosongkan CP & TP Inklusi');
  const tenant = getActiveSchoolNpsn(npsn);
  let count = 0;
  let remainingList: any[] = [];

  // 1. Kosongkan localStorage inklusi CP TP
  try {
    const raw = localStorage.getItem('serbu21_data_inklusi_cp_tp');
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        if (academicYear && academicYear !== 'ALL') {
          remainingList = parsed.filter(
            (it: any) => String(it.tahun_ajaran || '2026/2027').trim() !== academicYear.trim()
          );
          count = parsed.length - remainingList.length;
          localStorage.setItem('serbu21_data_inklusi_cp_tp', JSON.stringify(remainingList));
        } else {
          count = parsed.length;
          localStorage.setItem('serbu21_data_inklusi_cp_tp', JSON.stringify([]));
        }
      }
    }
  } catch {}

  // 2. Kosongkan di bundled/cp_tp
  if (!isFirestoreQuotaPaused()) {
    try {
      const ref = doc(db, 'schools', tenant, 'bundled', IMMUTABLE_BUNDLE_IDS.CP_TP);
      if (academicYear && academicYear !== 'ALL') {
        const inklusiById: Record<string, any> = {};
        remainingList.forEach((it: any) => {
          inklusiById[it.id] = it;
        });
        await setDoc(
          ref,
          {
            bundleId: IMMUTABLE_BUNDLE_IDS.CP_TP,
            npsn: tenant,
            inklusiById,
            updatedAt: Date.now(),
            serverTime: serverTimestamp(),
          },
          { merge: true }
        );
      } else {
        await setDoc(
          ref,
          {
            bundleId: IMMUTABLE_BUNDLE_IDS.CP_TP,
            npsn: tenant,
            inklusiById: deleteField(),
            inklusiClearedAt: Date.now(),
            updatedAt: Date.now(),
            serverTime: serverTimestamp(),
          },
          { merge: true }
        );
      }
    } catch (err) {
      if (isQuotaExhaustedError(err)) markFirestoreQuotaPaused(err);
    }
  }

  return Math.max(1, count);
}

export async function clearAllCpTpGlobalStorageAndCloud(npsn?: string): Promise<number> {
  const cReg = await clearAllCpTpRegulerStorageAndCloud(npsn);
  const cInk = await clearAllCpTpInklusiStorageAndCloud(npsn);
  return cReg + cInk;
}
