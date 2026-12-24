import React, { useState, useEffect, useMemo } from 'react';
import {
  Users,
  QrCode,
  GraduationCap,
  Award,
  Cloud,
  CheckCircle2,
  Clock,
  Sparkles,
  RefreshCw,
  HardDrive,
  ShieldCheck,
  Heart,
  PieChart,
  Calendar,
  Layers,
  Activity,
  Smile,
  Server,
  Sliders,
} from 'lucide-react';
import { ActiveUser, SchoolProfile, Student, Teacher, KaldikDay, canAccessSettingTka, isSiswaInklusi } from '../../types';
import { AttendanceRecordItem, CLASSES_LIST } from '../../utils/storage';
import { TabId } from '../Sidebar';
import { getStorageStats, syncAllLocalToCloud } from '../../utils/cloudSync';
import { parseLocalDate } from '../../utils/dateUtils';
import { isDateInSemester } from '../../utils/semesterUtils';
import { resolveWaliKelas } from '../../utils/teacherSync';
import {
  clearFirestoreQuotaPause,
  getFirestoreQuotaPauseInfo,
  testConnection,
} from '../../utils/firebase';
import {
  FIRESTORE_DAILY_READ_LIMIT,
  FIRESTORE_DAILY_WRITE_LIMIT,
  FirestoreQuotaLevel,
  getFirestoreDailyUsage,
  getQuotaLevel,
  getWorstQuotaLevel,
  resetFirestoreDailyUsage,
  subscribeToFirestoreUsage,
} from '../../utils/firestoreQuotaTracker';

interface Props {
  profile: SchoolProfile;
  activeClass: string;
  activeYear: string;
  activeSemester?: string;
  students: Student[];
  teachers: Teacher[];
  attendanceRecords: Record<string, AttendanceRecordItem>;
  todayDate: string;
  kaldikDays?: KaldikDay[];
  onNavigateTab: (tab: TabId) => void;
  onOpenZoom: (url: string, title: string) => void;
  onSelectClass?: (kelas: string) => void;
  onTriggerSync?: () => Promise<void>;
  showToast?: (msg: string, type?: 'success' | 'error') => void;
  isReadOnly?: boolean;
  activeUser?: ActiveUser;
}

export const DashboardTab: React.FC<Props> = ({
  profile,
  activeClass,
  activeYear,
  activeSemester = 'Semester 1',
  students,
  teachers,
  attendanceRecords,
  todayDate,
  kaldikDays = [],
  onNavigateTab,
  onOpenZoom,
  onSelectClass,
  onTriggerSync,
  showToast,
  isReadOnly = false,
  activeUser,
}) => {
  const [isSyncing, setIsSyncing] = useState(false);
  const [storageStats, setStorageStats] = useState(() => getStorageStats());
  const [quotaUsage, setQuotaUsage] = useState(() => getFirestoreDailyUsage());
  const [quotaPauseInfo, setQuotaPauseInfo] = useState(() => getFirestoreQuotaPauseInfo());
  const quotaPaused = quotaPauseInfo.paused;

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setStorageStats(getStorageStats());
    }, 250);
    return () => window.clearTimeout(timer);
  }, [students, teachers, attendanceRecords]);

  useEffect(() => {
    const unsubscribe = subscribeToFirestoreUsage((nextUsage) => {
      setQuotaUsage(nextUsage);
      setQuotaPauseInfo(getFirestoreQuotaPauseInfo());
    });
    const pauseTimer = window.setInterval(() => {
      setQuotaPauseInfo(getFirestoreQuotaPauseInfo());
    }, 5000);
    return () => {
      unsubscribe();
      window.clearInterval(pauseTimer);
    };
  }, []);

  const readPct = Math.min(100, (quotaUsage.reads / FIRESTORE_DAILY_READ_LIMIT) * 100);
  const writePct = Math.min(100, (quotaUsage.writes / FIRESTORE_DAILY_WRITE_LIMIT) * 100);
  const readLevel = getQuotaLevel(quotaUsage.reads, FIRESTORE_DAILY_READ_LIMIT, false);
  const writeLevel = getQuotaLevel(quotaUsage.writes, FIRESTORE_DAILY_WRITE_LIMIT, false);
  const overallQuotaLevel = quotaPaused ? 'paused' : getWorstQuotaLevel(readLevel, writeLevel);

  const QUOTA_STYLES: Record<
    FirestoreQuotaLevel,
    { label: string; badge: string; bar: string; text: string; dot: string; border: string }
  > = {
    safe: {
      label: 'Aman',
      badge: 'bg-emerald-100 text-emerald-800',
      bar: 'bg-emerald-500',
      text: 'text-emerald-700',
      dot: 'bg-emerald-500',
      border: 'border-emerald-200/80',
    },
    warning: {
      label: 'Waspada',
      badge: 'bg-amber-100 text-amber-800',
      bar: 'bg-amber-500',
      text: 'text-amber-700',
      dot: 'bg-amber-500',
      border: 'border-amber-200/80',
    },
    critical: {
      label: 'Kritis',
      badge: 'bg-red-100 text-red-700',
      bar: 'bg-red-600',
      text: 'text-red-700',
      dot: 'bg-red-600',
      border: 'border-red-200/80',
    },
    paused: {
      label: 'Terjeda',
      badge: 'bg-red-100 text-red-700',
      bar: 'bg-red-600',
      text: 'text-red-700',
      dot: 'bg-red-600',
      border: 'border-red-300',
    },
  };

  const overallStyle = QUOTA_STYLES[overallQuotaLevel];
  const readStyle = QUOTA_STYLES[readLevel];
  const writeStyle = QUOTA_STYLES[writeLevel];

  const handleResetQuotaCounter = () => {
    setQuotaUsage(resetFirestoreDailyUsage());
    setQuotaPauseInfo(getFirestoreQuotaPauseInfo());
    if (showToast) {
      showToast('Penghitung estimasi kuota harian pada perangkat ini telah direset.', 'success');
    }
  };

  const handleResumeFirestore = async () => {
    clearFirestoreQuotaPause();
    setQuotaPauseInfo(getFirestoreQuotaPauseInfo());
    const ok = await testConnection();
    setQuotaPauseInfo(getFirestoreQuotaPauseInfo());
    if (showToast) {
      if (ok) {
        showToast('Berhasil terhubung kembali ke Firestore! Status kembali Online.', 'success');
      } else {
        const latest = getFirestoreQuotaPauseInfo();
        showToast(
          latest.paused
            ? `Server Firestore masih menolak / kuota tercapai (dijeda ~${latest.remainingMinutes} menit). Data tetap aman di perangkat.`
            : 'Belum dapat menjangkau server Firestore. Periksa koneksi internet Anda.',
          'error'
        );
      }
    }
  };

  // 1. Total Siswa & Rombel (Single pass memoized metrics)
  const totalSiswaAll = students.length;
  const totalGuruAll = teachers.length;

  const {
    totalLaki,
    totalPerempuan,
    pctLaki,
    pctPerempuan,
    totalInklusi,
    totalReguler,
    isTodayInActiveSemester,
    isTodayHoliday,
    holidayName,
    totalHadirHariIni,
    persentaseKehadiranTotal,
    activeClassStudents,
    activeClassHadir,
    activeClassPct,
    homeroomTeacher,
  } = useMemo(() => {
    let laki = 0;
    let perempuan = 0;
    let inklusi = 0;
    const classStudents: Student[] = [];

    for (const s of students) {
      const jk = s.jenisKelamin?.toUpperCase() || '';
      if (s.jenisKelamin === 'L' || jk.startsWith('L')) laki++;
      else if (s.jenisKelamin === 'P' || jk.startsWith('P')) perempuan++;

      if (isSiswaInklusi(s.kebutuhanKhusus)) inklusi++;
      if (s.kelas === activeClass) classStudents.push(s);
    }

    const pLaki = totalSiswaAll > 0 ? Math.round((laki / totalSiswaAll) * 100) : 0;
    const pPerempuan = totalSiswaAll > 0 ? Math.round((perempuan / totalSiswaAll) * 100) : 0;
    const reguler = totalSiswaAll - inklusi;

    const inSem = isDateInSemester(todayDate, activeYear, activeSemester);
    const todayKaldik = kaldikDays.find((k) => k.date === todayDate);
    const isSunday = parseLocalDate(todayDate).getDay() === 0;
    const holiday = isSunday || (todayKaldik ? todayKaldik.isHoliday : false);
    const hName = isSunday
      ? 'Hari Minggu (Libur)'
      : todayKaldik?.keterangan || 'Hari Libur Nasional / Cuti Bersama';

    let hadirTotal = 0;
    let hadirClass = 0;
    if (!holiday && inSem) {
      for (const s of students) {
        const rec = attendanceRecords[`${todayDate}_${s.id}`];
        if (rec && rec.status === 'H') {
          hadirTotal++;
          if (s.kelas === activeClass) hadirClass++;
        }
      }
    }

    const pctTotal =
      totalSiswaAll > 0 && !holiday && inSem ? Math.round((hadirTotal / totalSiswaAll) * 100) : 0;
    const pctClass =
      classStudents.length > 0 && !holiday && inSem
        ? Math.round((hadirClass / classStudents.length) * 100)
        : 0;
    const wali = resolveWaliKelas(teachers, activeClass);

    return {
      totalLaki: laki,
      totalPerempuan: perempuan,
      pctLaki: pLaki,
      pctPerempuan: pPerempuan,
      totalInklusi: inklusi,
      totalReguler: reguler,
      isTodayInActiveSemester: inSem,
      isTodayHoliday: holiday,
      holidayName: hName,
      totalHadirHariIni: hadirTotal,
      persentaseKehadiranTotal: pctTotal,
      activeClassStudents: classStudents,
      activeClassHadir: hadirClass,
      activeClassPct: pctClass,
      homeroomTeacher: wali,
    };
  }, [students, teachers, attendanceRecords, activeClass, activeYear, activeSemester, todayDate, kaldikDays, totalSiswaAll]);

  // Manual Trigger Sync
  const handleManualSync = async () => {
    setIsSyncing(true);
    try {
      if (onTriggerSync) {
        await onTriggerSync();
      } else {
        await syncAllLocalToCloud();
      }
      setStorageStats(getStorageStats());
      if (showToast) {
        showToast('Sinkronisasi cloud Firestore selesai! Data tersinkron ke semua perangkat.', 'success');
      }
    } catch {
      if (showToast) {
        showToast('Gagal melakukan sinkronisasi cloud.', 'error');
      }
    } finally {
      setIsSyncing(false);
    }
  };

  return (
    <section className="space-y-6">
      {/* ============================================================== */}
      {/* 1. TOP BANNER EKSEKUTIF BERANDA SEKOLAH                        */}
      {/* ============================================================== */}
      <div
        data-executive-banner="true"
        className="relative overflow-hidden bg-slate-950 text-white rounded-3xl p-6 sm:p-8 shadow-xl flex flex-col lg:flex-row items-center justify-between gap-6 border-2 border-slate-800"
      >
        <div className="space-y-2">
          <span className="inline-flex items-center gap-1.5 bg-slate-800/90 px-3.5 py-1 rounded-full text-xs font-extrabold uppercase text-amber-300 border border-slate-700 shadow-2xs">
            <Award className="w-3.5 h-3.5 text-yellow-300" /> Beranda Resmi • {profile.name}
          </span>
          <h2 className="text-2xl sm:text-3xl font-display font-black tracking-tight text-white">
            Sistem Informasi Akademik & Kurikulum Merdeka
          </h2>
          <p className="text-xs sm:text-sm text-slate-200 max-w-3xl leading-relaxed">
            Menampilkan data kunci seluruh rombel (1A – 6B), monitoring profil tenaga pendidik,
            kehadiran barcode real-time, kesetaraan gender, serta status sinkronisasi
            cloud multi-perangkat.
          </p>
        </div>

        <div className="bg-slate-900/90 p-4 sm:p-5 rounded-2xl border border-slate-700/80 text-center shrink-0 min-w-[220px] shadow-md">
          <span className="text-[11px] uppercase font-bold text-amber-300 block">Rombel Aktif Pilihan</span>
          <div className="text-xl sm:text-2xl font-display font-black mt-0.5 text-white">
            {activeClass}
          </div>
          <span className="text-xs text-slate-200 block mt-1">
            <strong className="text-white">{activeYear}</strong> • <strong className="text-white">{activeSemester}</strong>
          </span>
          <span className="text-[11px] text-amber-200/90 block mt-0.5">
            Wali Kelas: {homeroomTeacher ? homeroomTeacher.nama : 'Belum Ditugaskan'}
          </span>
        </div>
      </div>

      {/* ============================================================== */}
      {/* 2. ANGKA KUNCI DI BAGIAN ATAS (KEY METRICS CARDS)              */}
      {/* ============================================================== */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        {/* Card 1: Total Siswa Keseluruhan 12 Rombel */}
        <div className="bg-white p-5 rounded-3xl shadow-sm border border-slate-200/80 flex flex-col justify-between hover:border-rose-300 transition group">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
              Total Siswa (12 Rombel)
            </span>
            <div className="w-10 h-10 rounded-2xl bg-rose-100 text-rose-600 flex items-center justify-center text-lg group-hover:scale-105 transition">
              <Users className="w-5 h-5" />
            </div>
          </div>
          <div className="mt-2">
            <div className="text-2xl sm:text-3xl font-display font-black text-slate-800">
              {totalSiswaAll} <span className="text-sm font-bold text-slate-500">Siswa</span>
            </div>
            <p className="text-[11px] text-emerald-700 font-bold mt-1 flex items-center gap-1">
              <CheckCircle2 className="w-3.5 h-3.5" /> Keseluruhan Rombel 1A s.d. 6B
            </p>
          </div>
          <div className="mt-3 pt-2.5 border-t border-slate-100 text-[10.5px] text-slate-500 flex justify-between">
            <span>Rombel Aktif: {activeClass}</span>
            <strong className="text-rose-700">{activeClassStudents.length} Siswa</strong>
          </div>
        </div>

        {/* Card 2: Total Guru & Tendik */}
        <div className="bg-white p-5 rounded-3xl shadow-sm border border-slate-200/80 flex flex-col justify-between hover:border-emerald-300 transition group">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
              Total Guru & Tendik
            </span>
            <div className="w-10 h-10 rounded-2xl bg-emerald-100 text-emerald-600 flex items-center justify-center text-lg group-hover:scale-105 transition">
              <GraduationCap className="w-5 h-5" />
            </div>
          </div>
          <div className="mt-2">
            <div className="text-2xl sm:text-3xl font-display font-black text-slate-800">
              {totalGuruAll} <span className="text-sm font-bold text-slate-500">GTK</span>
            </div>
            <p className="text-[11px] text-emerald-700 font-bold mt-1 flex items-center gap-1">
              <CheckCircle2 className="w-3.5 h-3.5" /> Pendidik & Tenaga Kependidikan
            </p>
          </div>
          <div className="mt-3 pt-2.5 border-t border-slate-100 text-[10.5px] text-slate-500 flex justify-between">
            <span>Kepsek & Wali Kelas</span>
            <strong className="text-emerald-700">Terdaftar Resmi</strong>
          </div>
        </div>

        {/* Card 3: Jumlah Laki-Laki & Perempuan (Kelas 1A - 6B) */}
        <div className="bg-white p-5 rounded-3xl shadow-sm border border-slate-200/80 flex flex-col justify-between hover:border-sky-300 transition group">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
              Gender (1A – 6B)
            </span>
            <div className="w-10 h-10 rounded-2xl bg-sky-100 text-sky-600 flex items-center justify-center text-lg group-hover:scale-105 transition">
              <PieChart className="w-5 h-5" />
            </div>
          </div>
          <div className="mt-2">
            <div className="text-2xl sm:text-2xl font-display font-black text-slate-800 flex items-center gap-2">
              <span className="text-sky-700">{totalLaki} <small className="text-xs font-bold text-slate-500">L</small></span>
              <span className="text-slate-300">•</span>
              <span className="text-rose-600">{totalPerempuan} <small className="text-xs font-bold text-slate-500">P</small></span>
            </div>
            {/* Visual ratio bar */}
            <div className="w-full bg-slate-100 h-2 rounded-full mt-2 overflow-hidden flex">
              <div
                style={{ width: `${pctLaki}%` }}
                className="bg-sky-500 h-full"
                title={`Laki-Laki: ${pctLaki}%`}
              />
              <div
                style={{ width: `${pctPerempuan}%` }}
                className="bg-rose-400 h-full"
                title={`Perempuan: ${pctPerempuan}%`}
              />
            </div>
          </div>
          <div className="mt-3 pt-2.5 border-t border-slate-100 text-[10.5px] text-slate-500 flex justify-between">
            <span className="text-sky-700 font-bold">L: {pctLaki}%</span>
            <span className="text-rose-600 font-bold">P: {pctPerempuan}%</span>
          </div>
        </div>

        {/* Card 4: Jumlah Siswa Inklusi (Kelas 1A - 6B) */}
        <div
          onClick={() => onNavigateTab('verifikasi-inklusi')}
          className="bg-white p-5 rounded-3xl shadow-sm border border-slate-200/80 flex flex-col justify-between hover:border-amber-400 hover:shadow-md transition group cursor-pointer"
          title="Klik untuk membuka rincian Verifikasi Siswa Inklusi"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
              Siswa Inklusi (ABK)
            </span>
            <div className="w-10 h-10 rounded-2xl bg-amber-100 text-amber-700 flex items-center justify-center text-lg group-hover:scale-105 transition">
              <Heart className="w-5 h-5" />
            </div>
          </div>
          <div className="mt-2">
            <div className="text-2xl sm:text-3xl font-display font-black text-amber-700">
              {totalInklusi} <span className="text-sm font-bold text-slate-500">Siswa</span>
            </div>
            <p className="text-[11px] text-amber-800 font-bold mt-1 flex items-center gap-1">
              <Smile className="w-3.5 h-3.5" />
              {totalInklusi > 0 ? `${totalInklusi} Siswa Berkebutuhan Khusus` : '0 Siswa ABK (Semua Reguler)'}
            </p>
          </div>
          <div className="mt-3 pt-2.5 border-t border-slate-100 text-[10.5px] text-slate-500 flex justify-between items-center">
            <span>Siswa Reguler</span>
            <strong className="text-slate-700 bg-slate-100 px-2 py-0.5 rounded-md font-bold">
              {totalReguler} Siswa (Non-ABK)
            </strong>
          </div>
        </div>

        {/* Card 5: Persentase Kehadiran Hari Ini */}
        <div className="bg-white p-5 rounded-3xl shadow-sm border border-slate-200/80 flex flex-col justify-between hover:border-teal-300 transition group">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
              Kehadiran Hari Ini
            </span>
            <div className={`w-10 h-10 rounded-2xl flex items-center justify-center text-lg group-hover:scale-105 transition ${
              !isTodayInActiveSemester
                ? 'bg-slate-100 text-slate-500'
                : isTodayHoliday
                ? 'bg-amber-100 text-amber-700'
                : 'bg-teal-100 text-teal-700'
            }`}>
              {isTodayHoliday || !isTodayInActiveSemester ? <Calendar className="w-5 h-5" /> : <Activity className="w-5 h-5" />}
            </div>
          </div>
          <div className="mt-2">
            <div className={`text-2xl sm:text-3xl font-display font-black ${
              !isTodayInActiveSemester
                ? 'text-slate-400'
                : isTodayHoliday
                ? 'text-amber-700'
                : 'text-teal-700'
            }`}>
              {isTodayHoliday || !isTodayInActiveSemester ? '0%' : `${persentaseKehadiranTotal}%`}
            </div>
            <p className="text-[11px] font-bold mt-1 truncate text-slate-600">
              {!isTodayInActiveSemester
                ? `Belum dimulai (${activeSemester})`
                : isTodayHoliday
                ? holidayName
                : `${totalHadirHariIni} / ${totalSiswaAll} Siswa Hadir`}
            </p>
          </div>
          <div className="mt-3 pt-2.5 border-t border-slate-100 text-[10.5px] text-slate-500 flex justify-between">
            <span>Kelas {activeClass}</span>
            <strong className="text-teal-800">
              {!isTodayInActiveSemester ? 'Kosong' : isTodayHoliday ? 'Libur' : `${activeClassPct}% Hadir`}
            </strong>
          </div>
        </div>
      </div>

      {/* ============================================================== */}
      {/* 3. DISTRIBUSI SISWA SELURUH 12 ROMBEL (KELAS 1A s.d. 6B)       */}
      {/* ============================================================== */}
      <div className="bg-white p-6 rounded-3xl shadow-sm border border-slate-200 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div>
            <h3 className="font-display font-black text-slate-800 text-base sm:text-lg flex items-center gap-2">
              <Layers className="w-5 h-5 text-rose-600" /> Persebaran Peserta Didik per Rombongan Belajar (12 Rombel)
            </h3>
            <p className="text-xs text-slate-500">
              Klik pada salah satu rombel di bawah untuk langsung mengganti rombel aktif yang sedang dianalisis.
            </p>
          </div>
          <span className="text-xs font-extrabold bg-rose-50 text-rose-800 px-3 py-1 rounded-xl border border-rose-200 self-start sm:self-auto">
            Total Sekolah: <strong>{totalSiswaAll} Siswa</strong>
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3">
          {CLASSES_LIST.map((cls) => {
            const classStudents = students.filter((s) => s.kelas === cls);
            const count = classStudents.length;
            const lCount = classStudents.filter(
              (s) => s.jenisKelamin === 'L' || s.jenisKelamin?.toUpperCase().startsWith('L')
            ).length;
            const pCount = classStudents.filter(
              (s) => s.jenisKelamin === 'P' || s.jenisKelamin?.toUpperCase().startsWith('P')
            ).length;
            const isCurrent = cls === activeClass;
            const wali = resolveWaliKelas(teachers, cls);

            return (
              <button
                key={cls}
                type="button"
                onClick={() => {
                  if (onSelectClass) onSelectClass(cls);
                }}
                className={`p-3.5 rounded-2xl border text-left transition cursor-pointer flex flex-col justify-between ${
                  isCurrent
                    ? 'bg-rose-50 border-rose-400 shadow-sm ring-2 ring-rose-300'
                    : 'bg-slate-50 hover:bg-white hover:border-slate-300 border-slate-200'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between">
                    <span className={`text-xs font-black ${isCurrent ? 'text-rose-900' : 'text-slate-800'}`}>
                      {cls}
                    </span>
                    {isCurrent && (
                      <span className="text-[9px] font-black uppercase bg-rose-200 text-rose-950 px-1.5 py-0.5 rounded">
                        Aktif
                      </span>
                    )}
                  </div>
                  <div className="text-xl font-display font-black text-slate-800 mt-1">
                    {count} <span className="text-[11px] font-semibold text-slate-400">Siswa</span>
                  </div>
                </div>

                <div className="mt-2 pt-2 border-t border-slate-200/60 text-[10.5px]">
                  <div className="flex justify-between text-slate-500 font-medium">
                    <span className="text-sky-700 font-bold">{lCount} L</span>
                    <span className="text-rose-600 font-bold">{pCount} P</span>
                  </div>
                  <div className="text-[10px] text-slate-400 truncate mt-0.5" title={wali?.nama || 'Belum ada wali'}>
                    {wali ? wali.nama.split(',')[0] : '-'}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* ============================================================== */}
      {/* 4. STATUS SISTEM & SINKRONISASI CLOUD MULTI-PERANGKAT          */}
      {/* ============================================================== */}
      <div className="bg-white p-6 rounded-3xl shadow-sm border border-slate-200 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-emerald-600 text-white flex items-center justify-center shadow-md shadow-emerald-600/20">
              <HardDrive className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-base sm:text-lg font-display font-black text-slate-800">
                  Status Sistem & Indikator Ruang Penyimpanan Cloud
                </h3>
                <span className="flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10.5px] font-black uppercase">
                  <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                  Online • Cloud Terhubung
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Koneksi Firebase Cloud Firestore aktif dengan sinkronisasi instan antar perangkat (Laptop, Tablet, & Smartphone).
              </p>
            </div>
          </div>

          {!isReadOnly && (
            <button
              type="button"
              onClick={handleManualSync}
              disabled={isSyncing}
              className="bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 text-white font-display font-black px-4 py-2.5 rounded-2xl text-xs flex items-center gap-2 transition shadow-md shadow-emerald-500/20 cursor-pointer self-start sm:self-auto"
            >
              <RefreshCw className={`w-4 h-4 ${isSyncing ? 'animate-spin' : ''}`} />
              {isSyncing ? 'Menyinkronkan...' : 'Sinkronkan Data Sekarang'}
            </button>
          )}
        </div>

        {/* 3 Status Cards Grid */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {/* Status 1: Kuota & Ruang Penyimpanan Cloud Firebase */}
          <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-extrabold text-slate-700 flex items-center gap-1.5">
                <Cloud className="w-4 h-4 text-emerald-600" /> Ruang Penyimpanan Cloud
              </span>
              <span className="text-[10px] font-black uppercase bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-md">
                Tier Gratis (Spark)
              </span>
            </div>

            <div>
              <div className="flex justify-between items-baseline mb-1">
                <span className="text-2xl font-display font-black text-slate-800">
                  {storageStats.remainingPercent}%
                </span>
                <span className="text-xs font-bold text-emerald-700">
                  Tersisa (Sangat Aman)
                </span>
              </div>
              {/* Progress bar */}
              <div className="w-full bg-slate-200 h-2.5 rounded-full overflow-hidden">
                <div
                  style={{ width: `${storageStats.usedPercent}%` }}
                  className="bg-emerald-500 h-full min-w-[6px]"
                />
              </div>
              <div className="flex justify-between text-[11px] text-slate-500 mt-1.5">
                <span>Terpakai: <strong>~{storageStats.usedKB} KB</strong></span>
                <span>Alokasi: <strong>1.0 GiB</strong></span>
              </div>
            </div>

            <p className="text-[11px] text-slate-500 leading-relaxed border-t border-slate-200/60 pt-2">
              Kapasitas gratis Firebase Firestore sebesar 1 GiB mampu menampung puluhan ribu data siswa, nilai rapor, dan absensi tanpa batas waktu.
            </p>
          </div>

          {/* Status 2: Kuota Operasi Harian & Indikator Warna */}
          <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-extrabold text-slate-700 flex items-center gap-1.5">
                <Server className={`w-4 h-4 ${overallStyle.text}`} /> Kuota Operasi Firebase
              </span>
              <span
                className={`inline-flex items-center gap-1 text-[10px] font-black uppercase px-2 py-0.5 rounded-md ${overallStyle.badge}`}
                title="Status estimasi pemakaian harian dibanding batas gratis Firebase Spark"
              >
                <span className={`w-1.5 h-1.5 rounded-full ${overallStyle.dot} ${overallQuotaLevel !== 'safe' ? 'animate-pulse' : ''}`} />
                {overallStyle.label}
              </span>
            </div>

            <div className="space-y-2">
              {/* Baris Baca (Reads) */}
              <div className={`p-2.5 rounded-xl bg-white border ${readStyle.border} space-y-1.5`}>
                <div className="flex justify-between items-center text-[11px] gap-2">
                  <span className="text-slate-600 font-semibold flex items-center gap-1.5">
                    <span className={`w-2 h-2 rounded-full ${readStyle.dot}`} />
                    Baca (Reads)
                  </span>
                  <strong className={`font-mono tabular-nums ${readStyle.text}`}>
                    {readPct < 10 ? readPct.toFixed(1) : Math.round(readPct)}%
                  </strong>
                </div>
                <div className="w-full bg-slate-100 h-2 rounded-full overflow-hidden">
                  <div
                    style={{ width: quotaUsage.reads > 0 ? `${Math.max(2, readPct)}%` : '0%' }}
                    className={`${readStyle.bar} h-full rounded-full transition-all duration-300`}
                  />
                </div>
                <div className="flex justify-between items-center text-[10.5px] font-mono tabular-nums text-slate-500">
                  <strong className="text-slate-800">{quotaUsage.reads.toLocaleString('id-ID')}</strong>
                  <span>/ {FIRESTORE_DAILY_READ_LIMIT.toLocaleString('id-ID')} hari</span>
                </div>
              </div>

              {/* Baris Tulis (Writes) */}
              <div className={`p-2.5 rounded-xl bg-white border ${writeStyle.border} space-y-1.5`}>
                <div className="flex justify-between items-center text-[11px] gap-2">
                  <span className="text-slate-600 font-semibold flex items-center gap-1.5">
                    <span className={`w-2 h-2 rounded-full ${writeStyle.dot}`} />
                    Tulis (Writes)
                  </span>
                  <strong className={`font-mono tabular-nums ${writeStyle.text}`}>
                    {writePct < 10 ? writePct.toFixed(1) : Math.round(writePct)}%
                  </strong>
                </div>
                <div className="w-full bg-slate-100 h-2 rounded-full overflow-hidden">
                  <div
                    style={{ width: quotaUsage.writes > 0 ? `${Math.max(2, writePct)}%` : '0%' }}
                    className={`${writeStyle.bar} h-full rounded-full transition-all duration-300`}
                  />
                </div>
                <div className="flex justify-between items-center text-[10.5px] font-mono tabular-nums text-slate-500">
                  <strong className="text-slate-800">{quotaUsage.writes.toLocaleString('id-ID')}</strong>
                  <span>/ {FIRESTORE_DAILY_WRITE_LIMIT.toLocaleString('id-ID')} hari</span>
                </div>
              </div>
            </div>

            <div className="space-y-1.5 border-t border-slate-200/60 pt-2">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[10px] font-semibold text-slate-500">
                <span className="inline-flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-emerald-500" /> &lt;60% Aman
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-amber-500" /> 60–84% Waspada
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-red-600" /> ≥85% Kritis
                </span>
              </div>
              <div className="text-[10.5px] text-slate-500 flex items-start justify-between gap-2">
                <span className="leading-snug">
                  {quotaPaused
                    ? `Dijeda sementara (~${quotaPauseInfo.remainingMinutes} menit tersisa) karena server Firestore menolak/sibuk — bukan dari meter lokal.`
                    : 'Estimasi lokal perangkat ini (reset 00:00 Pasifik).'}
                </span>
                <div className="shrink-0 flex items-center gap-2">
                  {quotaPaused && (
                    <button
                      type="button"
                      onClick={handleResumeFirestore}
                      className="text-[10px] font-bold text-red-700 hover:text-red-900 underline underline-offset-2 cursor-pointer"
                    >
                      Sambung Lagi
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleResetQuotaCounter}
                    className="text-[10px] font-bold text-slate-600 hover:text-slate-900 underline underline-offset-2 cursor-pointer"
                  >
                    Reset
                  </button>
                </div>
              </div>
              <div className="text-[11px] text-slate-500 flex items-center justify-between pt-0.5">
                <span>Database ID:</span>
                <strong className="font-mono text-slate-700 truncate max-w-[170px]" title="ai-studio-sekolahkusdnrawa-2c2c24f0-83a4-4b8f-9f8e-269a8e95de29">
                  sekolahku-sdnrawa
                </strong>
              </div>
            </div>
          </div>

          {/* Status 3: Multi-Perangkat Real-Time Synchronizer */}
          <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-extrabold text-slate-700 flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-teal-600" /> Sinkronisasi Multi-Device
              </span>
              <span className="text-[10px] font-black uppercase bg-teal-100 text-teal-800 px-2 py-0.5 rounded-md">
                Real-Time
              </span>
            </div>

            <div className="space-y-1.5">
              <div className="text-xs text-slate-700">
                Waktu Sinkron Terakhir:
              </div>
              <div className="text-xs font-mono font-black text-emerald-800 bg-emerald-50 px-3 py-1.5 rounded-xl border border-emerald-200 flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-emerald-600" />
                {storageStats.lastSyncTime}
              </div>
            </div>

            <p className="text-[11px] text-slate-600 leading-relaxed border-t border-slate-200/60 pt-2">
              💡 <strong>Solusi Multi-Perangkat:</strong> Data siswa yang dihapus atau ditambah di laptop langsung dikirim ke Cloud Firestore dan otomatis terupdate di tablet secara real-time.
            </p>
          </div>
        </div>
      </div>

      {/* ============================================================== */}
      {/* 5. MENU PINTAS & AKSI CEPAT SISTEM                             */}
      {/* ============================================================== */}
      <div className="p-5 rounded-3xl bg-gradient-to-r from-slate-900 to-slate-800 text-white shadow-md flex flex-wrap items-center justify-between gap-4">
        <div>
          <h4 className="font-display font-black text-sm flex items-center gap-2 text-yellow-300">
            <Sparkles className="w-4 h-4 text-yellow-300" />{' '}
            {isReadOnly ? 'Akses Cepat Menu Tamu (Lihat Saja)' : 'Akses Cepat Menu Akademik'}
          </h4>
          <p className="text-xs text-slate-300 mt-0.5">
            {isReadOnly
              ? 'Pilih salah satu menu publik di bawah ini untuk melihat laporan dan perangkat pembelajaran:'
              : 'Pilih menu untuk melanjutkan penginputan data nilai, absensi, atau pencetakan laporan:'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isReadOnly ? (
            <>
              <button
                type="button"
                onClick={() => onNavigateTab('laporan-absensi')}
                className="bg-sky-600 hover:bg-sky-500 text-white font-extrabold text-xs px-3.5 py-2 rounded-xl transition cursor-pointer flex items-center gap-1.5"
              >
                <PieChart className="w-4 h-4" /> Laporan Kehadiran
              </button>
              <button
                type="button"
                onClick={() => onNavigateTab('cp')}
                className="bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs px-3.5 py-2 rounded-xl transition cursor-pointer flex items-center gap-1.5"
              >
                Kurikulum &amp; Perangkat
              </button>
              <button
                type="button"
                onClick={() => onNavigateTab('administrasi-pembelajaran')}
                className="bg-indigo-600 hover:bg-indigo-500 text-white font-extrabold text-xs px-3.5 py-2 rounded-xl transition cursor-pointer flex items-center gap-1.5"
              >
                Administrasi
              </button>
              <button
                type="button"
                onClick={() => onNavigateTab('media-ajar')}
                className="bg-rose-600 hover:bg-rose-500 text-white font-extrabold text-xs px-3.5 py-2 rounded-xl transition cursor-pointer flex items-center gap-1.5"
              >
                Media Ajar
              </button>
              <button
                type="button"
                onClick={() => onNavigateTab('laporan-kebiasaan')}
                className="bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold text-xs px-3.5 py-2 rounded-xl transition cursor-pointer flex items-center gap-1.5"
              >
                <Heart className="w-4 h-4" /> 7 Kebiasaan Anak Hebat
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => onNavigateTab('absensi')}
                className="bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold text-xs px-3.5 py-2 rounded-xl transition cursor-pointer flex items-center gap-1.5"
              >
                <QrCode className="w-4 h-4" /> Scan Absensi
              </button>
              <button
                type="button"
                onClick={() => onNavigateTab('penilaian')}
                className="bg-rose-600 hover:bg-rose-500 text-white font-extrabold text-xs px-3.5 py-2 rounded-xl transition cursor-pointer flex items-center gap-1.5"
              >
                Input Penilaian
              </button>
              <button
                type="button"
                onClick={() => onNavigateTab('penilaian-ekskul')}
                className="bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs px-3.5 py-2 rounded-xl transition cursor-pointer flex items-center gap-1.5"
              >
                Penilaian Ekskul
              </button>
              <button
                type="button"
                onClick={() => onNavigateTab('rapor')}
                className="bg-sky-600 hover:bg-sky-500 text-white font-extrabold text-xs px-3.5 py-2 rounded-xl transition cursor-pointer flex items-center gap-1.5"
              >
                Cetak e-Rapor
              </button>
              <button
                type="button"
                onClick={() => onNavigateTab('ujian')}
                className="bg-purple-600 hover:bg-purple-500 text-white font-extrabold text-xs px-3.5 py-2 rounded-xl transition cursor-pointer flex items-center gap-1.5"
              >
                Bank Soal CBT
              </button>
              {canAccessSettingTka(activeUser, teachers) && (
                <button
                  type="button"
                  onClick={() => onNavigateTab('setting-tka')}
                  className="bg-indigo-600 hover:bg-indigo-500 text-white font-extrabold text-xs px-3.5 py-2 rounded-xl transition cursor-pointer flex items-center gap-1.5"
                >
                  <Sliders className="w-4 h-4" /> Setting TKA
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </section>
  );
};
