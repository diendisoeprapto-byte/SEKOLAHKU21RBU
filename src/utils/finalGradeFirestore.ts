import { doc, getDoc, setDoc, onSnapshot, serverTimestamp, collection, getDocs, deleteDoc } from 'firebase/firestore';
import { db, guardReadOnlyFirestore, enqueueOutboxWrite } from './firebase';
import { getActiveSchoolNpsn } from './examAnswerKeyFirestore';
import { Subject } from '../types';
import { getStoredAssessments, getAssessmentCount } from './storage';

export interface FinalGradeItem {
  id: string; // docId: {academicYear}_{semester}_{className}_{subjectId}_{studentId}
  studentId: string;
  className: string;
  subjectId: string;
  academicYear: string;
  semester: string;
  nilaiAkhir: number | '';
  tpTerbaik: number[]; // e.g. [1, 2]
  tpKurang: number[]; // e.g. [3]
  deskripsiOtomatis: string;
  inputMode: 'manual_final';
  updatedAt: string;
  updatedBy?: string;
}

export interface FinalGradeLockDoc {
  isLocked: boolean;
  updatedBy: string;
  updatedAt: string;
}

const FINAL_GRADES_LOCAL_KEY = 'sekolahku_final_grades_v1';
const FINAL_GRADE_LOCK_LOCAL_KEY = 'sekolahku_final_grade_lock_v1';

export const getFinalGradeDocId = (
  academicYear: string,
  semester: string,
  className: string,
  subjectId: string,
  studentId: string
): string => {
  const safeYear = academicYear.replace(/[/\\?%*:|"<>]/g, '_');
  const safeSem = semester.replace(/[/\\?%*:|"<>]/g, '_');
  const safeClass = className.replace(/[^a-zA-Z0-9._-]/g, '_');
  const safeSub = subjectId.replace(/[^a-zA-Z0-9._-]/g, '_');
  const safeStu = studentId.replace(/[^a-zA-Z0-9._-]/g, '_');
  return `${safeYear}_${safeSem}_${safeClass}_${safeSub}_${safeStu}`;
};

export const getFinalGradeLockDocId = (npsn?: string): string => {
  return `final_grade_lock_${getActiveSchoolNpsn(npsn)}`;
};

export async function loadFinalGradesFromCloud(
  academicYear: string,
  semester: string,
  className: string,
  subjectId: string,
  npsn?: string
): Promise<Record<string, FinalGradeItem>> {
  const tenant = getActiveSchoolNpsn(npsn);
  const result: Record<string, FinalGradeItem> = {};

  try {
    const rawLocal = localStorage.getItem(FINAL_GRADES_LOCAL_KEY);
    if (rawLocal) {
      const parsed = JSON.parse(rawLocal);
      if (parsed && typeof parsed === 'object') {
        Object.entries(parsed).forEach(([id, item]: [string, any]) => {
          if (
            item &&
            item.academicYear === academicYear &&
            item.semester === semester &&
            item.className === className &&
            item.subjectId === subjectId
          ) {
            result[id] = item;
          }
        });
      }
    }
  } catch {
    // ignore
  }

  try {
    const [snapFinal, snapGrades] = await Promise.all([
      getDocs(collection(db, 'schools', tenant, 'final_grades')),
      getDocs(collection(db, 'schools', tenant, 'grades')).catch(() => null),
    ]);
    let localAll: Record<string, FinalGradeItem> = {};
    try {
      const raw = localStorage.getItem(FINAL_GRADES_LOCAL_KEY);
      if (raw) localAll = JSON.parse(raw) || {};
    } catch {
      localAll = {};
    }
    let changed = false;
    const processSnap = (snap: any) => {
      if (!snap) return;
      snap.forEach((d: any) => {
        const data = d.data() as FinalGradeItem;
        if (
          data &&
          data.academicYear === academicYear &&
          data.semester === semester &&
          data.className === className &&
          data.subjectId === subjectId
        ) {
          result[d.id] = data;
          localAll[d.id] = data;
          changed = true;
        }
      });
    };
    processSnap(snapGrades);
    processSnap(snapFinal);
    if (changed) {
      try {
        localStorage.setItem(FINAL_GRADES_LOCAL_KEY, JSON.stringify(localAll));
      } catch {
        // ignore quota
      }
    }
  } catch (err) {
    console.warn('Gagal memuat nilai akhir rapor dari cloud:', err);
  }

  return result;
}

export async function loadAllFinalGradesForClassFromCloud(
  academicYear: string,
  semester: string,
  className: string,
  npsn?: string
): Promise<Record<string, FinalGradeItem>> {
  const tenant = getActiveSchoolNpsn(npsn);
  const result: Record<string, FinalGradeItem> = {};

  let localAll: Record<string, FinalGradeItem> = {};
  try {
    const rawLocal = localStorage.getItem(FINAL_GRADES_LOCAL_KEY);
    if (rawLocal) {
      const parsed = JSON.parse(rawLocal);
      if (parsed && typeof parsed === 'object') {
        localAll = parsed;
        Object.entries(parsed).forEach(([id, item]: [string, any]) => {
          if (
            item &&
            item.academicYear === academicYear &&
            item.semester === semester &&
            item.className === className
          ) {
            result[id] = item;
          }
        });
      }
    }
  } catch {
    // ignore
  }

  try {
    const [snapFinal, snapGrades] = await Promise.all([
      getDocs(collection(db, 'schools', tenant, 'final_grades')),
      getDocs(collection(db, 'schools', tenant, 'grades')).catch(() => null),
    ]);
    let changed = false;
    const processSnap = (snap: any) => {
      if (!snap) return;
      snap.forEach((d: any) => {
        const data = d.data() as FinalGradeItem;
        if (
          data &&
          data.academicYear === academicYear &&
          data.semester === semester &&
          data.className === className
        ) {
          result[d.id] = data;
          localAll[d.id] = data;
          changed = true;
        }
      });
    };
    processSnap(snapGrades);
    processSnap(snapFinal);
    if (changed) {
      try {
        localStorage.setItem(FINAL_GRADES_LOCAL_KEY, JSON.stringify(localAll));
      } catch {
        // ignore quota
      }
    }
  } catch (err) {
    console.warn('Gagal memuat seluruh nilai akhir kelas dari cloud:', err);
  }

  return result;
}

export async function saveFinalGradeItem(
  item: FinalGradeItem,
  npsn?: string
): Promise<void> {
  guardReadOnlyFirestore('Simpan Nilai Akhir Rapor');
  const tenant = getActiveSchoolNpsn(npsn);
  const docId = getFinalGradeDocId(
    item.academicYear,
    item.semester,
    item.className,
    item.subjectId,
    item.studentId
  );

  try {
    const rawLocal = localStorage.getItem(FINAL_GRADES_LOCAL_KEY);
    const parsed = rawLocal ? JSON.parse(rawLocal) : {};
    parsed[docId] = item;
    localStorage.setItem(FINAL_GRADES_LOCAL_KEY, JSON.stringify(parsed));
  } catch (e) {
    console.warn('Gagal simpan lokal final grade:', e);
  }

  const payload = {
    ...item,
    updatedAt: item.updatedAt || new Date().toISOString(),
  };

  try {
    const ok = await Promise.race([
      Promise.all([
        setDoc(
          doc(db, 'schools', tenant, 'final_grades', docId),
          { ...payload, serverTime: serverTimestamp() },
          { merge: true }
        ),
        setDoc(
          doc(db, 'schools', tenant, 'grades', docId),
          { ...payload, serverTime: serverTimestamp() },
          { merge: true }
        ),
      ])
        .then(() => true)
        .catch(() => false),
      new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 5000)),
    ]);
    if (!ok) {
      enqueueOutboxWrite(['schools', tenant, 'final_grades', docId], 'set', payload, true);
      enqueueOutboxWrite(['schools', tenant, 'grades', docId], 'set', payload, true);
    }
  } catch (err) {
    enqueueOutboxWrite(['schools', tenant, 'final_grades', docId], 'set', payload, true);
    enqueueOutboxWrite(['schools', tenant, 'grades', docId], 'set', payload, true);
    console.warn('Simpan final grade ke cloud tertunda:', err);
  }
}

export async function clearFinalGradesForSubjectClass(
  academicYear: string,
  semester: string,
  className: string,
  subjectId: string,
  npsn?: string
): Promise<void> {
  guardReadOnlyFirestore('Kosongkan Nilai Akhir Rapor');
  const tenant = getActiveSchoolNpsn(npsn);
  try {
    const rawLocal = localStorage.getItem(FINAL_GRADES_LOCAL_KEY);
    if (rawLocal) {
      const parsed = JSON.parse(rawLocal);
      Object.keys(parsed).forEach((k) => {
        const item = parsed[k];
        if (
          item &&
          item.academicYear === academicYear &&
          item.semester === semester &&
          item.className === className &&
          item.subjectId === subjectId
        ) {
          delete parsed[k];
        }
      });
      localStorage.setItem(FINAL_GRADES_LOCAL_KEY, JSON.stringify(parsed));
    }
  } catch {
    // ignore
  }

  try {
    const [snapFinal, snapGrades] = await Promise.all([
      getDocs(collection(db, 'schools', tenant, 'final_grades')),
      getDocs(collection(db, 'schools', tenant, 'grades')).catch(() => null),
    ]);
    const batchDeletes: Array<Promise<void>> = [];
    snapFinal.forEach((d) => {
      const data = d.data() as FinalGradeItem;
      if (
        data &&
        data.academicYear === academicYear &&
        data.semester === semester &&
        data.className === className &&
        data.subjectId === subjectId
      ) {
        batchDeletes.push(deleteDoc(doc(db, 'schools', tenant, 'final_grades', d.id)));
      }
    });
    if (snapGrades) {
      snapGrades.forEach((d) => {
        const data = d.data() as FinalGradeItem;
        if (
          data &&
          data.academicYear === academicYear &&
          data.semester === semester &&
          data.className === className &&
          data.subjectId === subjectId
        ) {
          batchDeletes.push(deleteDoc(doc(db, 'schools', tenant, 'grades', d.id)));
        }
      });
    }
    await Promise.all(batchDeletes);
  } catch (err) {
    console.warn('Gagal menghapus nilai akhir rapor di cloud:', err);
  }
}

export async function loadFinalGradeLockStatus(npsn?: string): Promise<FinalGradeLockDoc> {
  const tenant = getActiveSchoolNpsn(npsn);
  try {
    const local = localStorage.getItem(FINAL_GRADE_LOCK_LOCAL_KEY);
    if (local) {
      const parsed = JSON.parse(local);
      if (typeof parsed?.isLocked === 'boolean') {
        return parsed;
      }
    }
  } catch {
    // ignore
  }

  try {
    const ref = doc(db, 'schools', tenant, 'settings', getFinalGradeLockDocId(tenant));
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const data = snap.data() as FinalGradeLockDoc;
      return {
        isLocked: Boolean(data.isLocked),
        updatedBy: data.updatedBy || '',
        updatedAt: data.updatedAt || new Date().toISOString(),
      };
    }
  } catch (err) {
    console.warn('Gagal memuat status kunci nilai akhir dari cloud:', err);
  }

  return { isLocked: false, updatedBy: '', updatedAt: new Date().toISOString() };
}

export async function saveFinalGradeLockStatus(
  isLocked: boolean,
  updatedBy: string,
  npsn?: string
): Promise<void> {
  guardReadOnlyFirestore('Kunci/Buka Kunci Nilai Akhir');
  const tenant = getActiveSchoolNpsn(npsn);
  const payload: FinalGradeLockDoc = {
    isLocked,
    updatedBy,
    updatedAt: new Date().toISOString(),
  };

  try {
    localStorage.setItem(FINAL_GRADE_LOCK_LOCAL_KEY, JSON.stringify(payload));
  } catch {
    // ignore
  }

  try {
    await setDoc(
      doc(db, 'schools', tenant, 'settings', getFinalGradeLockDocId(tenant)),
      {
        ...payload,
        serverTime: serverTimestamp(),
      },
      { merge: true }
    );
  } catch (err) {
    console.warn('Gagal menyimpan status kunci nilai akhir ke cloud:', err);
  }
}

export function subscribeFinalGradeLock(
  npsn: string | undefined,
  onChange: (lock: FinalGradeLockDoc) => void
): () => void {
  const tenant = getActiveSchoolNpsn(npsn);
  try {
    const ref = doc(db, 'schools', tenant, 'settings', getFinalGradeLockDocId(tenant));
    const unsub = onSnapshot(
      ref,
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as FinalGradeLockDoc;
          onChange({
            isLocked: Boolean(data.isLocked),
            updatedBy: data.updatedBy || '',
            updatedAt: data.updatedAt || '',
          });
        }
      },
      (err) => {
        console.warn('Final grade lock snapshot warning:', err);
      }
    );
    return unsub;
  } catch {
    return () => {};
  }
}

export const getStoredFinalGradesMap = (): Record<string, FinalGradeItem> => {
  try {
    const raw = localStorage.getItem(FINAL_GRADES_LOCAL_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') return parsed;
    }
  } catch {}
  return {};
};

export interface EffectiveGradeResult {
  finalScore: number;
  description: string;
  source: 'final_grade' | 'regular' | 'none';
  hasGrade: boolean;
}

export function getEffectiveSubjectGrade(
  studentId: string,
  subjectId: string,
  className: string,
  academicYear: string,
  semester: string,
  matchedSubject?: Subject,
  defaultDescription?: string
): EffectiveGradeResult {
  // 1. Priority 1: Check final_grades in localStorage
  const finalGradesMap = getStoredFinalGradesMap();
  const docId = getFinalGradeDocId(academicYear, semester, className, subjectId, studentId);
  const fgItem = finalGradesMap[docId];

  if (fgItem && fgItem.nilaiAkhir !== '' && fgItem.nilaiAkhir !== undefined && fgItem.nilaiAkhir !== null) {
    return {
      finalScore: Number(fgItem.nilaiAkhir),
      description: fgItem.deskripsiOtomatis || defaultDescription || '',
      source: 'final_grade',
      hasGrade: true,
    };
  }

  // 2. Fallback: Regular calculation from Sumatif, PTS, PAS
  const key = `${academicYear}_${semester}_${className}_${subjectId}`;
  const assessmentData = getStoredAssessments(key);
  const count = getAssessmentCount(key);
  const grade = assessmentData[studentId];

  if (grade) {
    let totalAs = 0;
    const kktp = matchedSubject?.kktp || 75;
    let highestScore = -1;
    let highestTpText = '';
    let lowestScore = 999;
    let lowestTpText = '';

    for (let i = 1; i <= count; i++) {
      const pure = grade.sumatif?.[i] ?? 0;
      const rem = grade.remedial?.[i] ?? 0;
      const effective = rem > 0 ? Math.max(pure, Math.min(rem, kktp)) : pure;
      totalAs += effective;

      const tpText = matchedSubject?.tujuanPembelajaran?.[i - 1] || `tujuan pembelajaran ke-${i}`;
      if (effective > highestScore) {
        highestScore = effective;
        highestTpText = tpText;
      }
      if (effective > 0 && effective < lowestScore) {
        lowestScore = effective;
        lowestTpText = tpText;
      }
    }
    const avgAs = count > 0 ? totalAs / count : 0;
    const asts = grade.asts || 0;
    const asas = grade.asas || 0;
    if (avgAs > 0 || asts > 0 || asas > 0) {
      const finalScore = Math.round((2 * avgAs + asts + asas) / 4);
      let desc = defaultDescription || '';

      if (highestScore >= 80 && lowestScore > 0 && lowestScore < kktp && highestTpText && lowestTpText) {
        desc = `Menunjukkan penguasaan yang sangat baik dalam ${highestTpText}. Perlu bimbingan dan peningkatan dalam ${lowestTpText}.`;
      } else if (highestScore >= 75 && highestTpText) {
        desc = `Menunjukkan penguasaan yang sangat baik dalam ${highestTpText}, serta mampu menyelesaikan tugas dengan disiplin.`;
      } else if (lowestScore > 0 && lowestScore < kktp && lowestTpText) {
        desc = `Cukup menguasai materi pembelajaran, namun perlu bimbingan lebih lanjut dalam ${lowestTpText}.`;
      } else if (matchedSubject?.tujuanPembelajaran && matchedSubject.tujuanPembelajaran.length > 0) {
        desc = `Menunjukkan penguasaan yang baik dalam ${matchedSubject.tujuanPembelajaran[0]}.`;
      } else if (matchedSubject?.description) {
        desc = `Menunjukkan pemahaman yang baik sesuai Capaian Pembelajaran: ${matchedSubject.description}`;
      }

      return {
        finalScore,
        description: desc,
        source: 'regular',
        hasGrade: true,
      };
    }
  }

  return {
    finalScore: 0,
    description: defaultDescription || 'Belum ada nilai dan deskripsi capaian kompetensi untuk semester ini.',
    source: 'none',
    hasGrade: false,
  };
}
