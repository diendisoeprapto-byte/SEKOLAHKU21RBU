import { KebiasaanKey, KebiasaanReportItem, KaldikDay, Student } from '../types';
import { AttendanceRecordItem } from './storage';
import { countSemesterEffectiveDays, isDateInSemester } from './semesterUtils';
import { parseLocalDate } from './dateUtils';
import { ClassScheduleMap, getClassLateCutoffMinutes } from './attendanceSchedule';

export interface AttendanceEvaluationInput {
  id: string;
  nama: string;
  kelas: string;
  nisn?: string;
  barcodeId?: string;
  fotoUrl?: string;
  hadir: number;
  sakit: number;
  izin: number;
  alpa: number;
  terlambat: number;
  avgEarlyMinutes?: number | null;
}

export interface AttendanceEvaluationOptions {
  minRate?: number; // default 98
  maxLate?: number; // default 1
  evaluateByTime?: boolean; // default true (false = abaikan waktu scan/keterlambatan)
}

export interface AttendanceRankedStudent extends AttendanceEvaluationInput {
  effectiveDays: number;
  attendanceRate: number;
  isBestAttendance: boolean;
  statusLabel:
    | 'Memenuhi Kriteria'
    | 'Hampir Memenuhi — Perlu Catatan Keterlambatan/Alpa'
    | 'Hampir Memenuhi — Perlu Peningkatan Kehadiran/Alpa';
}

export interface SevenHabitsCounts {
  bangunPagi: number;
  beribadah: number;
  berolahraga: number;
  makanSehat: number;
  gemarBelajar: number;
  bermasyarakat: number;
  tidurCepat: number;
}

export interface SevenHabitsEvaluationInput {
  id: string;
  nama: string;
  kelas: string;
  nisn?: string;
  fotoUrl?: string;
  totalReports?: number;
  habits: SevenHabitsCounts;
}

export interface SevenHabitsEvaluationOptions {
  minAvg?: number; // default 85
  minVeryGoodCount?: number; // default 5
  minLowestHabit?: number; // default 60
}

export type HabitCategoryKey = 'sangat_baik' | 'baik' | 'perlu_peningkatan';

export interface SevenHabitsRankedStudent extends SevenHabitsEvaluationInput {
  effectiveDays: number;
  habitPercentages: SevenHabitsCounts;
  averageScore: number;
  veryGoodCount: number;
  lowestHabitScore: number;
  lowestHabitKey: keyof SevenHabitsCounts;
  lowestHabitLabel: string;
  habitCategory: HabitCategoryKey;
  habitCategoryLabel: 'Sangat Baik' | 'Baik' | 'Perlu Peningkatan';
  isBestSevenHabits: boolean;
  statusLabel: 'Memenuhi Kriteria' | 'Hampir Memenuhi — Perlu Penguatan Pembiasaan';
}

export const SEVEN_HABIT_LABELS: Record<keyof SevenHabitsCounts, string> = {
  bangunPagi: 'Bangun Pagi',
  beribadah: 'Beribadah',
  berolahraga: 'Berolahraga',
  makanSehat: 'Makan Sehat & Bergizi',
  gemarBelajar: 'Gemar Belajar',
  bermasyarakat: 'Bermasyarakat',
  tidurCepat: 'Tidur Cepat',
};

const roundOneDecimal = (num: number): number => Math.round(num * 10) / 10;

/**
 * 1. Fungsi Logika Perhitungan Otomatis: Siswa Absensi Terbaik
 */
export function evaluateAttendanceRanking(
  studentsData: AttendanceEvaluationInput[],
  effectiveDays: number,
  options?: AttendanceEvaluationOptions
): AttendanceRankedStudent[] {
  const safeEffectiveDays = Number.isFinite(effectiveDays) && effectiveDays > 0 ? effectiveDays : 0;
  const maxLate = options?.maxLate ?? 1;
  const minRate = options?.minRate ?? 98;
  const evaluateByTime = options?.evaluateByTime ?? true;

  const evaluated: AttendanceRankedStudent[] = studentsData.map((student) => {
    const alpa = Math.max(0, Number(student.alpa) || 0);
    const terlambat = Math.max(0, Number(student.terlambat) || 0);
    const hadir = Math.max(0, Number(student.hadir) || 0);
    const sakit = Math.max(0, Number(student.sakit) || 0);
    const izin = Math.max(0, Number(student.izin) || 0);

    const rawRate = safeEffectiveDays > 0 ? (hadir / safeEffectiveDays) * 100 : 0;
    const attendanceRate = Math.min(100, roundOneDecimal(rawRate));

    const passesTimeCheck = !evaluateByTime || terlambat <= maxLate;
    const isBestAttendance =
      safeEffectiveDays > 0 &&
      hadir > 0 &&
      alpa === 0 &&
      passesTimeCheck &&
      attendanceRate >= minRate;

    const statusLabel: AttendanceRankedStudent['statusLabel'] = isBestAttendance
      ? 'Memenuhi Kriteria'
      : evaluateByTime
      ? 'Hampir Memenuhi — Perlu Catatan Keterlambatan/Alpa'
      : 'Hampir Memenuhi — Perlu Peningkatan Kehadiran/Alpa';

    return {
      ...student,
      hadir,
      sakit,
      izin,
      alpa,
      terlambat,
      effectiveDays: safeEffectiveDays,
      attendanceRate,
      isBestAttendance,
      statusLabel,
    };
  });

  evaluated.sort((a, b) => {
    if (b.attendanceRate !== a.attendanceRate) return b.attendanceRate - a.attendanceRate;
    if (a.alpa !== b.alpa) return a.alpa - b.alpa;

    if (evaluateByTime) {
      if (a.terlambat !== b.terlambat) return a.terlambat - b.terlambat;
      const earlyA = typeof a.avgEarlyMinutes === 'number' ? a.avgEarlyMinutes : -Infinity;
      const earlyB = typeof b.avgEarlyMinutes === 'number' ? b.avgEarlyMinutes : -Infinity;
      if (earlyB !== earlyA) return earlyB - earlyA;
    }

    if (b.hadir !== a.hadir) return b.hadir - a.hadir;
    return (a.nama || '').localeCompare(b.nama || '', 'id');
  });

  return evaluated;
}

/**
 * 2. Fungsi Logika Perhitungan Otomatis: Siswa dengan 7 Kebiasaan Terbaik
 */
export function evaluateSevenHabitsRanking(
  studentsData: SevenHabitsEvaluationInput[],
  effectiveDays: number,
  options?: SevenHabitsEvaluationOptions
): SevenHabitsRankedStudent[] {
  const safeEffectiveDays = Number.isFinite(effectiveDays) && effectiveDays > 0 ? effectiveDays : 0;
  const minAvg = options?.minAvg ?? 85;
  const minVeryGoodCount = options?.minVeryGoodCount ?? 5;
  const minLowestHabit = options?.minLowestHabit ?? 60;

  const habitKeys = Object.keys(SEVEN_HABIT_LABELS) as Array<keyof SevenHabitsCounts>;

  const evaluated: SevenHabitsRankedStudent[] = studentsData.map((student) => {
    const percentages: SevenHabitsCounts = {
      bangunPagi: 0,
      beribadah: 0,
      berolahraga: 0,
      makanSehat: 0,
      gemarBelajar: 0,
      bermasyarakat: 0,
      tidurCepat: 0,
    };

    let sumPct = 0;
    let veryGoodCount = 0;
    let lowestHabitScore = 100;
    let lowestHabitKey: keyof SevenHabitsCounts = 'bangunPagi';
    let totalDoneCount = 0;

    habitKeys.forEach((key) => {
      const rawCount = Math.max(0, Number(student.habits?.[key]) || 0);
      totalDoneCount += rawCount;
      const pct =
        safeEffectiveDays > 0
          ? Math.min(100, roundOneDecimal((rawCount / safeEffectiveDays) * 100))
          : 0;

      percentages[key] = pct;
      sumPct += pct;
      if (pct >= 80) veryGoodCount += 1;
      if (pct < lowestHabitScore) {
        lowestHabitScore = pct;
        lowestHabitKey = key;
      }
    });

    if (safeEffectiveDays === 0) {
      lowestHabitScore = 0;
    }

    const averageScore = roundOneDecimal(sumPct / habitKeys.length);
    const hasReports = (student.totalReports ?? totalDoneCount) > 0;

    let habitCategory: HabitCategoryKey = 'perlu_peningkatan';
    let habitCategoryLabel: SevenHabitsRankedStudent['habitCategoryLabel'] = 'Perlu Peningkatan';
    if (averageScore >= 80) {
      habitCategory = 'sangat_baik';
      habitCategoryLabel = 'Sangat Baik';
    } else if (averageScore >= 60) {
      habitCategory = 'baik';
      habitCategoryLabel = 'Baik';
    }

    const isBestSevenHabits =
      safeEffectiveDays > 0 &&
      hasReports &&
      averageScore >= minAvg &&
      veryGoodCount >= minVeryGoodCount &&
      lowestHabitScore >= minLowestHabit;

    return {
      ...student,
      effectiveDays: safeEffectiveDays,
      habitPercentages: percentages,
      averageScore,
      veryGoodCount,
      lowestHabitScore,
      lowestHabitKey,
      lowestHabitLabel: SEVEN_HABIT_LABELS[lowestHabitKey],
      habitCategory,
      habitCategoryLabel,
      isBestSevenHabits,
      statusLabel: isBestSevenHabits
        ? 'Memenuhi Kriteria'
        : 'Hampir Memenuhi — Perlu Penguatan Pembiasaan',
    };
  });

  evaluated.sort((a, b) => {
    if (b.averageScore !== a.averageScore) return b.averageScore - a.averageScore;
    if (b.veryGoodCount !== a.veryGoodCount) return b.veryGoodCount - a.veryGoodCount;
    if (b.lowestHabitScore !== a.lowestHabitScore) return b.lowestHabitScore - a.lowestHabitScore;
    return (a.nama || '').localeCompare(b.nama || '', 'id');
  });

  return evaluated;
}

/**
 * Helper: hitung menit kedatangan terhadap batas masuk 07:00 (420 menit).
 * Nilai positif = datang lebih awal (menit), negatif = terlambat (menit).
 */
function parseTimeEarlyDeltaMinutes(timeStr?: string, cutoffMinutes: number = 420): number | null {
  if (!timeStr) return null;
  const match = String(timeStr).match(/(\d{1,2})[:.](\d{2})/);
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (!Number.isFinite(h) || !Number.isFinite(m) || h < 0 || h > 23 || m < 0 || m > 59) {
    return null;
  }
  return cutoffMinutes - (h * 60 + m);
}

/**
 * Helper: hitung jumlah hari efektif dalam rentang bulan (YYYY-MM) atau seluruh semester aktif.
 */
export function computeEffectiveDaysForScope(params: {
  activeYear: string;
  activeSemester: string;
  kaldikDays: KaldikDay[];
  todayStr: string;
  monthFilter?: string; // 'YYYY-MM' atau '' untuk semester
  specificDate?: string; // 'YYYY-MM-DD' jika filter tanggal spesifik aktif
}): number {
  const { activeYear, activeSemester, kaldikDays, todayStr, monthFilter, specificDate } = params;
  if (specificDate) return 1;

  const holidaySet = new Set(kaldikDays.filter((k) => k.isHoliday).map((k) => k.date));

  if (monthFilter && /^\d{4}-\d{2}$/.test(monthFilter)) {
    const [yrStr, moStr] = monthFilter.split('-');
    const yr = Number(yrStr);
    const mo = Number(moStr);
    const daysInMonth = new Date(yr, mo, 0).getDate();
    const endDate = `${monthFilter}-${String(daysInMonth).padStart(2, '0')}`;
    const limitDate = endDate < todayStr ? endDate : todayStr;
    if (limitDate < `${monthFilter}-01`) return 0;

    let count = 0;
    for (let d = 1; d <= daysInMonth; d++) {
      const ymd = `${monthFilter}-${String(d).padStart(2, '0')}`;
      if (ymd > limitDate) break;
      const dayOfWeek = parseLocalDate(ymd).getDay();
      if (dayOfWeek !== 0 && !holidaySet.has(ymd)) {
        count += 1;
      }
    }
    return count;
  }

  return countSemesterEffectiveDays(activeYear, activeSemester, holidaySet, todayStr);
}

/**
 * Agregasi data absensi dari AttendanceRecordItem[] sesuai daftar siswa dan filter aktif
 */
export function buildAttendanceEvaluationInputs(params: {
  students: Student[];
  attendanceRecords: Record<string, AttendanceRecordItem>;
  activeYear: string;
  activeSemester: string;
  classFilter?: string;
  monthFilter?: string;
  specificDate?: string;
  searchQuery?: string;
  classSchedule?: ClassScheduleMap;
}): AttendanceEvaluationInput[] {
  const {
    students,
    attendanceRecords,
    activeYear,
    activeSemester,
    classFilter = 'Semua Kelas',
    monthFilter = '',
    specificDate = '',
    searchQuery = '',
    classSchedule,
  } = params;

  const q = searchQuery.trim().toLowerCase();
  const targetStudents = students.filter((s) => {
    if (classFilter !== 'Semua Kelas' && s.kelas !== classFilter) return false;
    if (q) {
      const hitName = (s.nama || '').toLowerCase().includes(q);
      const hitClass = (s.kelas || '').toLowerCase().includes(q);
      if (!hitName && !hitClass) return false;
    }
    return true;
  });

  const statsMap: Record<
    string,
    AttendanceEvaluationInput & { earlyMinutesSum: number; earlyMinutesCount: number }
  > = {};

  targetStudents.forEach((s) => {
    statsMap[s.id] = {
      id: s.id,
      nama: s.nama,
      kelas: s.kelas,
      nisn: s.nisn,
      barcodeId: s.barcodeId,
      fotoUrl: s.fotoUrl,
      hadir: 0,
      sakit: 0,
      izin: 0,
      alpa: 0,
      terlambat: 0,
      avgEarlyMinutes: null,
      earlyMinutesSum: 0,
      earlyMinutesCount: 0,
    };
  });

  Object.values(attendanceRecords).forEach((rec) => {
    const entry = statsMap[rec.studentId];
    if (!entry) return;
    if (specificDate) {
      if (rec.date !== specificDate) return;
    } else if (monthFilter) {
      if (!rec.date.startsWith(monthFilter)) return;
    } else if (!isDateInSemester(rec.date, activeYear, activeSemester)) {
      return;
    }

    if (rec.status === 'H') {
      entry.hadir += 1;
      const cutoffMinutes = getClassLateCutoffMinutes(entry.kelas, classSchedule);
      const delta = parseTimeEarlyDeltaMinutes(rec.time, cutoffMinutes);
      if (delta !== null) {
        if (delta < 0) entry.terlambat += 1;
        entry.earlyMinutesSum += delta;
        entry.earlyMinutesCount += 1;
      }
    } else if (rec.status === 'S') {
      entry.sakit += 1;
    } else if (rec.status === 'I') {
      entry.izin += 1;
    } else if (rec.status === 'A') {
      entry.alpa += 1;
    }
  });

  return Object.values(statsMap).map((item) => ({
    id: item.id,
    nama: item.nama,
    kelas: item.kelas,
    nisn: item.nisn,
    barcodeId: item.barcodeId,
    fotoUrl: item.fotoUrl,
    hadir: item.hadir,
    sakit: item.sakit,
    izin: item.izin,
    alpa: item.alpa,
    terlambat: item.terlambat,
    avgEarlyMinutes:
      item.earlyMinutesCount > 0
        ? roundOneDecimal(item.earlyMinutesSum / item.earlyMinutesCount)
        : null,
  }));
}

/**
 * Agregasi data 7 Kebiasaan per siswa dari KebiasaanReportItem[] sesuai filter aktif.
 * Memetakan key Firestore (bangunPagi, ibadah, mandiGosokGigi, sarapanSehat, berpamitan, membacaBuku, membantuOrangTua)
 * ke key semantik (bangunPagi, beribadah, berolahraga, makanSehat, gemarBelajar, bermasyarakat, tidurCepat).
 */
export function buildSevenHabitsEvaluationInputs(params: {
  students: Student[];
  reports: KebiasaanReportItem[];
  classFilter?: string;
  searchQuery?: string;
}): SevenHabitsEvaluationInput[] {
  const { students, reports, classFilter = 'Semua Kelas', searchQuery = '' } = params;
  const q = searchQuery.trim().toLowerCase();

  const mapByKey: Record<
    string,
    SevenHabitsEvaluationInput & { seenDates: Set<string> }
  > = {};

  const makeEmptyHabits = (): SevenHabitsCounts => ({
    bangunPagi: 0,
    beribadah: 0,
    berolahraga: 0,
    makanSehat: 0,
    gemarBelajar: 0,
    bermasyarakat: 0,
    tidurCepat: 0,
  });

  students.forEach((s) => {
    if (classFilter !== 'Semua Kelas' && s.kelas !== classFilter) return;
    if (q) {
      const hitName = (s.nama || '').toLowerCase().includes(q);
      const hitClass = (s.kelas || '').toLowerCase().includes(q);
      if (!hitName && !hitClass) return;
    }
    const key = `${s.nama.toLowerCase()}__${s.kelas}`;
    mapByKey[key] = {
      id: s.id,
      nama: s.nama,
      kelas: s.kelas,
      nisn: s.nisn,
      fotoUrl: s.fotoUrl,
      totalReports: 0,
      habits: makeEmptyHabits(),
      seenDates: new Set<string>(),
    };
  });

  reports.forEach((r) => {
    if (classFilter !== 'Semua Kelas' && r.kelas !== classFilter) return;
    if (q) {
      const hitName = (r.namaSiswa || '').toLowerCase().includes(q);
      const hitClass = (r.kelas || '').toLowerCase().includes(q);
      if (!hitName && !hitClass) return;
    }

    // Cari kecocokan berdasarkan studentId atau nama + kelas
    let entry =
      Object.values(mapByKey).find((m) => r.studentId && m.id === r.studentId) ||
      mapByKey[`${r.namaSiswa.toLowerCase()}__${r.kelas}`] ||
      Object.values(mapByKey).find((m) => m.nama.toLowerCase() === r.namaSiswa.toLowerCase());

    if (!entry) {
      const key = `${r.namaSiswa.toLowerCase()}__${r.kelas}`;
      entry = {
        id: r.studentId || key,
        nama: r.namaSiswa,
        kelas: r.kelas,
        totalReports: 0,
        habits: makeEmptyHabits(),
        seenDates: new Set<string>(),
      };
      mapByKey[key] = entry;
    }

    // Jika siswa mengirim lebih dari 1 kali di tanggal yang sama, hitung unik per tanggal agar persentase tidak melebihi hari efektif
    const dateKey = r.tanggal || r.id || String(entry.totalReports);
    if (entry.seenDates.has(dateKey)) return;
    entry.seenDates.add(dateKey);

    entry.totalReports = (entry.totalReports || 0) + 1;

    const k: Partial<Record<KebiasaanKey, boolean>> = r.kebiasaan || {};
    if (k.bangunPagi) entry.habits.bangunPagi += 1;
    if (k.ibadah) entry.habits.beribadah += 1;
    if (k.mandiGosokGigi) entry.habits.berolahraga += 1;
    if (k.sarapanSehat) entry.habits.makanSehat += 1;
    if (k.berpamitan) entry.habits.gemarBelajar += 1;
    if (k.membacaBuku) entry.habits.bermasyarakat += 1;
    if (k.membantuOrangTua) entry.habits.tidurCepat += 1;
  });

  return Object.values(mapByKey).map(({ seenDates: _seen, ...rest }) => rest);
}
