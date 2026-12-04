import React, { useEffect, useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  Clock,
  Download,
  FileSpreadsheet,
  Layers,
  Lock,
  Power,
  RefreshCw,
  Save,
  Search,
  ShieldCheck,
  Sliders,
  Unlock,
  Users,
} from 'lucide-react';
import {
  ActiveUser,
  Student,
  Teacher,
  TkaSessionFillMode,
  TkaSessionScheduleConfig,
  TkaSessionsDateDoc,
  canAccessSettingTka,
} from '../types';
import { getLocalTimeStr, getLocalTodayStr, formatTanggalIndo } from '../utils/dateUtils';
import { getActiveSchoolNpsn } from '../utils/examAnswerKeyFirestore';
import { AttendanceRecordItem, getStoredAttendance } from '../utils/storage';
import {
  buildDefaultTkaSessionConfig,
  buildTkaSessionPreviewSchedule,
  computeSessionTimeRange,
  extractClassRombelSuffix,
  generateTkaSessionsFromAttendance,
  getCachedTkaSessionConfig,
  getCachedTkaSessionsDoc,
  getTkaEligibleKelas6Students,
  parseTimeToMinutes,
  sanitizeTkaSessionConfig,
  saveTkaSessionConfigToFirestore,
  saveTkaSessionsToFirestore,
  sortKelas6Classes,
  subscribeToTkaSessionConfig,
  subscribeToTkaSessionsByDate,
} from '../utils/tkaSessionService';

interface TkaSettingPanelProps {
  students: Student[];
  teachers?: Teacher[];
  activeUser?: ActiveUser;
  attendanceRecords?: Record<string, AttendanceRecordItem>;
  npsn?: string;
}

export const TkaSettingPanel: React.FC<TkaSettingPanelProps> = ({
  students,
  teachers,
  activeUser,
  attendanceRecords: propAttendanceRecords,
  npsn: propNpsn,
}) => {
  const activeNpsn = useMemo(() => getActiveSchoolNpsn(propNpsn), [propNpsn]);
  const hasAccess = useMemo(
    () => canAccessSettingTka(activeUser, teachers),
    [activeUser, teachers]
  );

  const todayStr = useMemo(() => getLocalTodayStr(), []);
  const [selectedDate, setSelectedDate] = useState<string>(() => {
    const cached = getCachedTkaSessionConfig(activeNpsn);
    return cached.defaultDateKey || todayStr;
  });

  const [config, setConfig] = useState<TkaSessionScheduleConfig>(() =>
    getCachedTkaSessionConfig(activeNpsn)
  );
  const [sessionsDoc, setSessionsDoc] = useState<TkaSessionsDateDoc | null>(() =>
    getCachedTkaSessionsDoc(selectedDate, activeNpsn)
  );
  const [isSavingConfig, setIsSavingConfig] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error' | 'info';
    text: string;
  } | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [nowTick, setNowTick] = useState<Date>(() => new Date());

  // Update clock every 15s for live session status indicators
  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowTick(new Date());
    }, 15000);
    return () => window.clearInterval(timer);
  }, []);

  // Subscribe config from Firestore
  useEffect(() => {
    const unsub = subscribeToTkaSessionConfig((remoteConfig) => {
      setConfig(remoteConfig);
    }, activeNpsn);
    return unsub;
  }, [activeNpsn]);

  // Subscribe sessions doc for selected date
  useEffect(() => {
    const unsub = subscribeToTkaSessionsByDate(
      selectedDate,
      (remoteDoc) => {
        setSessionsDoc(remoteDoc);
      },
      activeNpsn
    );
    return unsub;
  }, [selectedDate, activeNpsn]);

  const mergedAttendance = useMemo<Record<string, AttendanceRecordItem>>(() => {
    if (propAttendanceRecords && Object.keys(propAttendanceRecords).length > 0) {
      return propAttendanceRecords;
    }
    return getStoredAttendance();
  }, [propAttendanceRecords]);

  const eligibleStudents = useMemo(
    () => getTkaEligibleKelas6Students(students),
    [students]
  );

  const availableClassRombels = useMemo(() => {
    const rawClasses = eligibleStudents.map((s) => String(s.kelas || '').trim()).filter(Boolean);
    const sorted = sortKelas6Classes(rawClasses, 'A');
    const suffixes = Array.from(
      new Set(sorted.map((c) => extractClassRombelSuffix(c)).filter(Boolean))
    );
    if (!suffixes.includes('A')) {
      suffixes.unshift('A');
    }
    return { sortedClasses: sorted, suffixes };
  }, [eligibleStudents]);

  const attendancePreview = useMemo(() => {
    const perClass: Record<string, { present: number; total: number }> = {};
    let totalPresent = 0;

    eligibleStudents.forEach((student) => {
      const cls = String(student.kelas || 'Kelas 6A').trim();
      if (!perClass[cls]) {
        perClass[cls] = { present: 0, total: 0 };
      }
      perClass[cls].total += 1;
      const rec =
        mergedAttendance[`${selectedDate}_${student.id}`] ||
        Object.values(mergedAttendance).find(
          (r) => r && r.date === selectedDate && r.studentId === student.id
        );
      if (rec && rec.status === 'H') {
        perClass[cls].present += 1;
        totalPresent += 1;
      }
    });

    const orderedBreakdown = sortKelas6Classes(
      Object.keys(perClass),
      config.priorityStartClass
    ).map((cls) => ({
      kelas: cls,
      ...perClass[cls],
    }));

    return {
      totalEligible: eligibleStudents.length,
      totalPresent,
      orderedBreakdown,
    };
  }, [eligibleStudents, mergedAttendance, selectedDate, config.priorityStartClass]);

  const estimatedSessionCount = useMemo(() => {
    const cap = Math.max(1, config.capacityPerSession || 20);
    const fromDoc = sessionsDoc?.sessions?.length || 0;
    const fromAttendance =
      attendancePreview.totalPresent > 0
        ? Math.ceil(attendancePreview.totalPresent / cap)
        : Math.ceil(Math.max(1, eligibleStudents.length) / cap);
    return Math.max(3, fromDoc, fromAttendance);
  }, [
    config.capacityPerSession,
    sessionsDoc,
    attendancePreview.totalPresent,
    eligibleStudents.length,
  ]);

  const previewSchedule = useMemo(
    () => buildTkaSessionPreviewSchedule(estimatedSessionCount, config),
    [estimatedSessionCount, config]
  );

  const nowHHMM = useMemo(() => getLocalTimeStr(nowTick, false), [nowTick]);
  const nowMinutes = useMemo(() => parseTimeToMinutes(nowHHMM, 0), [nowHHMM]);

  if (!hasAccess) {
    return (
      <div className="bg-white rounded-2xl border border-rose-200 p-8 text-center max-w-2xl mx-auto shadow-sm">
        <div className="w-14 h-14 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center mx-auto mb-4">
          <Lock className="w-7 h-7" />
        </div>
        <h3 className="text-lg font-bold text-slate-900">Akses Setting TKA Dibatasi</h3>
        <p className="text-sm text-slate-600 mt-2">
          Menu <strong>Setting TKA</strong> hanya dapat diakses oleh{' '}
          <strong>Admin</strong> dan <strong>Guru Kelas 6</strong>.
        </p>
      </div>
    );
  }

  const handleToggleScheduleLock = async () => {
    const nextEnabled = !config.sessionScheduleEnabled;
    const nextConfig = sanitizeTkaSessionConfig(
      {
        ...config,
        sessionScheduleEnabled: nextEnabled,
        updatedBy: activeUser?.name || activeUser?.username || 'Admin',
        updatedAt: new Date().toISOString(),
      },
      activeNpsn
    );
    setConfig(nextConfig);
    setIsSavingConfig(true);
    setFeedback(null);
    try {
      await saveTkaSessionConfigToFirestore(nextConfig, activeNpsn);
      if (sessionsDoc) {
        await saveTkaSessionsToFirestore(
          {
            ...sessionsDoc,
            sessionScheduleEnabled: nextEnabled,
          },
          activeNpsn
        );
      }
      setFeedback({
        type: 'success',
        text: nextEnabled
          ? 'Kunci Jadwal Sesi diaktifkan (ON). Tombol Mulai Tes siswa terkunci di luar jam sesi.'
          : 'Kunci Jadwal Sesi dinonaktifkan (OFF). Siswa dapat memulai tes secara fleksibel sesuai kondisi.',
      });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || 'Gagal memperbarui status sakelar jadwal sesi TKA.',
      });
    } finally {
      setIsSavingConfig(false);
    }
  };

  const handleSaveConfig = async () => {
    setIsSavingConfig(true);
    setFeedback(null);
    try {
      const nextConfig = sanitizeTkaSessionConfig(
        {
          ...config,
          defaultDateKey: selectedDate,
          updatedBy: activeUser?.name || activeUser?.username || 'Admin',
          updatedAt: new Date().toISOString(),
        },
        activeNpsn
      );
      const saved = await saveTkaSessionConfigToFirestore(nextConfig, activeNpsn);
      setConfig(saved);

      // Sinkronkan jadwal sesi pada dokumen tanggal terpilih bila sudah ada sesi
      if (sessionsDoc && Array.isArray(sessionsDoc.sessions) && sessionsDoc.sessions.length > 0) {
        const updatedSessions = sessionsDoc.sessions.map((s) => {
          const range = computeSessionTimeRange(s.sessionNumber, saved);
          return {
            ...s,
            startTime: range.startTime,
            endTime: range.endTime,
          };
        });
        const updatedDoc: TkaSessionsDateDoc = {
          ...sessionsDoc,
          sessionScheduleEnabled: saved.sessionScheduleEnabled,
          session1StartTime: saved.session1StartTime,
          durationMinutesPerSession: saved.durationMinutesPerSession,
          breakMinutesBetweenSessions: saved.breakMinutesBetweenSessions,
          sessions: updatedSessions,
          updatedAt: new Date().toISOString(),
        };
        const savedDoc = await saveTkaSessionsToFirestore(updatedDoc, activeNpsn);
        setSessionsDoc(savedDoc);
      }

      setFeedback({
        type: 'success',
        text: 'Pengaturan kapasitas & jadwal waktu per sesi TKA berhasil disimpan ke Firestore.',
      });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || 'Gagal menyimpan pengaturan Setting TKA.',
      });
    } finally {
      setIsSavingConfig(false);
    }
  };

  const handleGenerateSessions = async () => {
    setIsGenerating(true);
    setFeedback(null);
    try {
      const nextConfig = sanitizeTkaSessionConfig(
        {
          ...config,
          defaultDateKey: selectedDate,
          updatedBy: activeUser?.name || activeUser?.username || 'Admin',
          updatedAt: new Date().toISOString(),
        },
        activeNpsn
      );
      await saveTkaSessionConfigToFirestore(nextConfig, activeNpsn);
      setConfig(nextConfig);

      const generated = generateTkaSessionsFromAttendance({
        dateKey: selectedDate,
        students,
        attendanceRecords: mergedAttendance,
        config: nextConfig,
        generatedBy: activeUser?.name || activeUser?.username || 'Admin',
        npsn: activeNpsn,
      });

      const savedDoc = await saveTkaSessionsToFirestore(generated, activeNpsn);
      setSessionsDoc(savedDoc);

      if (savedDoc.sessions.length === 0) {
        setFeedback({
          type: 'info',
          text: `Tidak ditemukan siswa Kelas 6 berstatus Hadir (H) pada tanggal ${formatTanggalIndo(
            selectedDate
          )}. Daftar sesi dikosongkan.`,
        });
      } else {
        setFeedback({
          type: 'success',
          text: `Berhasil membagi ${savedDoc.totalPresentEligible} peserta hadir menjadi ${savedDoc.sessions.length} sesi (maksimal ${savedDoc.capacityPerSession} peserta/sesi, mulai Kelas ${savedDoc.priorityStartClass}).`,
        });
      }
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || 'Gagal generate sesi TKA dari data absensi.',
      });
    } finally {
      setIsGenerating(false);
    }
  };

  const handleExportSessionsExcel = () => {
    if (!sessionsDoc || sessionsDoc.sessions.length === 0) return;
    const rows: Record<string, string | number>[] = [];
    sessionsDoc.sessions.forEach((sess) => {
      const range = computeSessionTimeRange(sess.sessionNumber, config);
      sess.participants.forEach((p, idx) => {
        rows.push({
          Sesi: sess.sessionName,
          'Waktu Sesi': `${range.startTime} - ${range.endTime} WIB`,
          'No. Urut Sesi': idx + 1,
          'No. Absen': p.absenNumber,
          'Nama Peserta': p.nama,
          NISN: p.nisn,
          Kelas: p.kelas,
          'Jam Hadir': p.attendanceTime || '-',
          Status: 'Hadir',
        });
      });
    });

    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Daftar Sesi TKA');
    XLSX.writeFile(wb, `Sesi_TKA_${selectedDate}.xlsx`);
  };

  const normalizedQuery = searchQuery.trim().toLowerCase();

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="bg-gradient-to-r from-indigo-700 via-blue-700 to-cyan-700 rounded-2xl p-6 text-white shadow-lg">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/15 text-xs font-semibold backdrop-blur-sm">
              <ShieldCheck className="w-3.5 h-3.5" />
              Khusus Admin &amp; Guru Kelas 6 • NPSN {activeNpsn}
            </div>
            <h2 className="text-2xl font-bold tracking-tight flex items-center gap-2.5">
              <Sliders className="w-6 h-6" />
              Setting TKA &amp; Pembagian Sesi Otomatis
            </h2>
            <p className="text-sm text-blue-100 max-w-2xl">
              Atur kapasitas peserta per sesi dari daftar absensi harian (mulai Kelas {config.priorityStartClass}),
              jadwalkan waktu pengerjaan tiap sesi, dan kontrol sakelar kunci tombol Mulai Tes siswa secara real-time.
            </p>
          </div>

          {/* Toggle ON/OFF Utama */}
          <div className="bg-white/10 border border-white/20 rounded-xl p-4 backdrop-blur-sm min-w-[280px]">
            <div className="flex items-center justify-between gap-4">
              <div>
                <div className="text-xs font-semibold uppercase tracking-wider text-blue-100">
                  Kunci Jadwal Sesi
                </div>
                <div className="text-sm font-bold flex items-center gap-1.5 mt-0.5">
                  {config.sessionScheduleEnabled ? (
                    <>
                      <Lock className="w-4 h-4 text-amber-300" />
                      <span>ON — Kunci Sesuai Jam Sesi</span>
                    </>
                  ) : (
                    <>
                      <Unlock className="w-4 h-4 text-emerald-300" />
                      <span>OFF — Bebas Mulai Fleksibel</span>
                    </>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={handleToggleScheduleLock}
                disabled={isSavingConfig}
                aria-pressed={config.sessionScheduleEnabled}
                className={`relative inline-flex h-8 w-16 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent transition-colors focus:outline-none ${
                  config.sessionScheduleEnabled ? 'bg-emerald-400' : 'bg-slate-400/70'
                }`}
                title={
                  config.sessionScheduleEnabled
                    ? 'Klik untuk menonaktifkan kunci jadwal sesi (OFF)'
                    : 'Klik untuk mengaktifkan kunci jadwal sesi (ON)'
                }
              >
                <span
                  className={`inline-flex h-6 w-6 transform items-center justify-center rounded-full bg-white text-[10px] font-extrabold shadow transition-transform ${
                    config.sessionScheduleEnabled
                      ? 'translate-x-8 text-emerald-700'
                      : 'translate-x-1 text-slate-600'
                  }`}
                >
                  {config.sessionScheduleEnabled ? 'ON' : 'OFF'}
                </span>
              </button>
            </div>
            <p className="text-[11px] text-blue-100/90 mt-2 leading-relaxed">
              {config.sessionScheduleEnabled
                ? 'Tombol Mulai Tes siswa terkunci otomatis di luar rentang jam sesi masing-masing.'
                : 'Kunci waktu dilepas; siswa dapat menekan Mulai Tes kapan saja selama paket soal TKA aktif.'}
            </p>
          </div>
        </div>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`flex items-start gap-3 p-4 rounded-xl border text-sm font-medium ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : feedback.type === 'error'
              ? 'bg-rose-50 border-rose-200 text-rose-800'
              : 'bg-amber-50 border-amber-200 text-amber-800'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-5 h-5 shrink-0 text-emerald-600 mt-0.5" />
          ) : (
            <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
          )}
          <div className="flex-1">{feedback.text}</div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-xs font-bold opacity-70 hover:opacity-100"
          >
            Tutup
          </button>
        </div>
      )}

      {/* Konfigurasi Grid: 2 Kolom */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        {/* Card 1: Pengaturan Pembagian Sesi TKA dari Absensi */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 space-y-5">
          <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-4">
            <div>
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <Users className="w-5 h-5 text-indigo-600" />
                Pembagian Sesi TKA dari Absensi
              </h3>
              <p className="text-xs text-slate-500 mt-1">
                Menarik siswa Kelas 6 peserta TKA yang berstatus Hadir (H) pada tanggal terpilih.
              </p>
            </div>
            <span className="px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700 text-xs font-bold">
              Default 20/Sesi
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Tanggal &amp; Sumber Absensi
              </label>
              <div className="relative">
                <Calendar className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="date"
                  value={selectedDate}
                  onChange={(e) => setSelectedDate(e.target.value || todayStr)}
                  className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-xl focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500"
                />
              </div>
              <p className="text-[11px] text-slate-500 mt-1">
                {formatTanggalIndo(selectedDate)}
              </p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Kapasitas Peserta per Sesi
              </label>
              <input
                type="number"
                min={1}
                max={200}
                value={config.capacityPerSession}
                onChange={(e) => {
                  const val = parseInt(e.target.value, 10);
                  setConfig((prev) => ({
                    ...prev,
                    capacityPerSession: Number.isFinite(val) && val >= 1 ? Math.min(200, val) : 1,
                  }));
                }}
                className="w-full px-3 py-2 text-sm font-semibold border border-slate-300 rounded-xl focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500"
              />
              <p className="text-[11px] text-slate-500 mt-1">
                Bawaan: 20 peserta per sesi (dapat disesuaikan).
              </p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Prioritas Awal Kelas
              </label>
              <select
                value={config.priorityStartClass}
                onChange={(e) =>
                  setConfig((prev) => ({
                    ...prev,
                    priorityStartClass: e.target.value || 'A',
                  }))
                }
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500"
              >
                {availableClassRombels.suffixes.map((suf) => (
                  <option key={suf} value={suf}>
                    Mulai Kelas {suf} (contoh: 6{suf} lebih dulu)
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Mode Pengisian Sesi
              </label>
              <select
                value={config.fillMode}
                onChange={(e) =>
                  setConfig((prev) => ({
                    ...prev,
                    fillMode: (e.target.value as TkaSessionFillMode) || 'fill_max',
                  }))
                }
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500"
              >
                <option value="fill_max">
                  Isi Penuh Maksimal {config.capacityPerSession} per Sesi (Lanjut Kelas Berikutnya)
                </option>
                <option value="separate_by_class">
                  Pisah per Rombel (Maksimal {config.capacityPerSession}/Sesi)
                </option>
              </select>
            </div>
          </div>

          {/* Ringkasan Absensi Tanggal Terpilih */}
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-700 uppercase tracking-wide">
                Ringkasan Kehadiran TKA ({selectedDate})
              </span>
              <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-indigo-100 text-indigo-800">
                {attendancePreview.totalPresent} / {attendancePreview.totalEligible} Siswa Hadir (H)
              </span>
            </div>
            {attendancePreview.orderedBreakdown.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {attendancePreview.orderedBreakdown.map((item) => (
                  <div
                    key={item.kelas}
                    className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-xs flex items-center gap-2"
                  >
                    <span className="font-bold text-slate-800">{item.kelas}:</span>
                    <span className="font-semibold text-emerald-700">
                      {item.present} hadir
                    </span>
                    <span className="text-slate-400">/ {item.total}</span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-500">
                Belum ada data siswa Kelas 6 peserta TKA terdaftar.
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="button"
              onClick={handleGenerateSessions}
              disabled={isGenerating}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-bold shadow-sm disabled:opacity-60 transition"
            >
              <RefreshCw className={`w-4 h-4 ${isGenerating ? 'animate-spin' : ''}`} />
              {isGenerating ? 'Memproses Sesi...' : 'Generate Sesi dari Absensi'}
            </button>
          </div>
        </div>

        {/* Card 2: Pengaturan Waktu Pengerjaan per Sesi & Jadwal Berantai */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 space-y-5">
          <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-4">
            <div>
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <Clock className="w-5 h-5 text-cyan-600" />
                Jadwal Waktu Pengerjaan per Sesi
              </h3>
              <p className="text-xs text-slate-500 mt-1">
                Menghitung jam mulai &amp; selesai Sesi 1, Sesi 2, dst. secara berantai otomatis.
              </p>
            </div>
            <button
              type="button"
              onClick={handleToggleScheduleLock}
              disabled={isSavingConfig}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition ${
                config.sessionScheduleEnabled
                  ? 'bg-emerald-50 border-emerald-300 text-emerald-800 hover:bg-emerald-100'
                  : 'bg-slate-100 border-slate-300 text-slate-700 hover:bg-slate-200'
              }`}
            >
              <Power className="w-3.5 h-3.5" />
              Sakelar: {config.sessionScheduleEnabled ? 'ON (Terkunci)' : 'OFF (Bebas)'}
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Jam Mulai Sesi 1
              </label>
              <input
                type="time"
                value={config.session1StartTime}
                onChange={(e) =>
                  setConfig((prev) => ({
                    ...prev,
                    session1StartTime: e.target.value || '07:30',
                  }))
                }
                className="w-full px-3 py-2 text-sm font-semibold border border-slate-300 rounded-xl focus:ring-2 focus:ring-cyan-500 focus:border-cyan-500"
              />
              <p className="text-[11px] text-slate-500 mt-1">Format WIB (bawaan 07:30)</p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Durasi / Sesi (menit)
              </label>
              <input
                type="number"
                min={5}
                max={360}
                value={config.durationMinutesPerSession}
                onChange={(e) => {
                  const val = parseInt(e.target.value, 10);
                  setConfig((prev) => ({
                    ...prev,
                    durationMinutesPerSession:
                      Number.isFinite(val) && val >= 5 ? Math.min(360, val) : 90,
                  }));
                }}
                className="w-full px-3 py-2 text-sm font-semibold border border-slate-300 rounded-xl focus:ring-2 focus:ring-cyan-500 focus:border-cyan-500"
              />
              <p className="text-[11px] text-slate-500 mt-1">Bawaan: 90 menit</p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Jeda Antar-Sesi (menit)
              </label>
              <input
                type="number"
                min={0}
                max={180}
                value={config.breakMinutesBetweenSessions}
                onChange={(e) => {
                  const val = parseInt(e.target.value, 10);
                  setConfig((prev) => ({
                    ...prev,
                    breakMinutesBetweenSessions:
                      Number.isFinite(val) && val >= 0 ? Math.min(180, val) : 0,
                  }));
                }}
                className="w-full px-3 py-2 text-sm font-semibold border border-slate-300 rounded-xl focus:ring-2 focus:ring-cyan-500 focus:border-cyan-500"
              />
              <p className="text-[11px] text-slate-500 mt-1">Bawaan: 30 menit</p>
            </div>
          </div>

          {/* Preview Jadwal Sesi Berantai */}
          <div className="bg-cyan-50/60 border border-cyan-200 rounded-xl p-4 space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-cyan-900 uppercase tracking-wide">
                Pratinjau Jadwal Sesi Otomatis
              </span>
              <span className="font-semibold text-cyan-700">
                Jam Perangkat: {nowHHMM} WIB
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {previewSchedule.slice(0, 6).map((item) => {
                const startM = parseTimeToMinutes(item.startTime, 0);
                const endM = parseTimeToMinutes(item.endTime, 0);
                const isActiveNow = nowMinutes >= startM && nowMinutes < endM;
                return (
                  <div
                    key={item.sessionNumber}
                    className={`rounded-xl border px-3 py-2 text-xs ${
                      isActiveNow
                        ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                        : 'bg-white border-cyan-200 text-slate-800'
                    }`}
                  >
                    <div className="font-bold flex items-center justify-between">
                      <span>{item.sessionName}</span>
                      {isActiveNow && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-600 text-white font-bold">
                          AKTIF
                        </span>
                      )}
                    </div>
                    <div className="font-semibold text-cyan-800 mt-0.5">
                      {item.startTime} – {item.endTime} WIB
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <button
              type="button"
              onClick={handleSaveConfig}
              disabled={isSavingConfig}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-cyan-600 hover:bg-cyan-700 text-white text-sm font-bold shadow-sm disabled:opacity-60 transition"
            >
              <Save className="w-4 h-4" />
              {isSavingConfig ? 'Menyimpan...' : 'Simpan Pengaturan Jadwal'}
            </button>
            <span className="text-[11px] text-slate-500">
              Terakhir diperbarui: {config.updatedBy || 'System'}
            </span>
          </div>
        </div>
      </div>

      {/* Daftar Sesi TKA Terbentuk */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 space-y-5">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 border-b border-slate-100 pb-4">
          <div>
            <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2">
              <Layers className="w-5 h-5 text-indigo-600" />
              Daftar Sesi TKA Terbentuk ({formatTanggalIndo(selectedDate)})
            </h3>
            {sessionsDoc && sessionsDoc.sessions.length > 0 ? (
              <p className="text-xs text-slate-600 mt-1">
                Total <strong>{sessionsDoc.sessions.length} Sesi</strong> •{' '}
                <strong>{sessionsDoc.totalPresentEligible} Peserta Hadir</strong> • Kapasitas{' '}
                <strong>{sessionsDoc.capacityPerSession}/sesi</strong> • Prioritas Kelas{' '}
                <strong>{sessionsDoc.priorityStartClass}</strong> • Di-generate oleh{' '}
                <strong>{sessionsDoc.generatedBy}</strong>
              </p>
            ) : (
              <p className="text-xs text-slate-500 mt-1">
                Belum ada sesi TKA tersimpan untuk tanggal ini. Klik &ldquo;Generate Sesi dari Absensi&rdquo;.
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari nama / NISN / kelas..."
                className="pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-xl focus:ring-2 focus:ring-indigo-500 w-56"
              />
            </div>
            {sessionsDoc && sessionsDoc.sessions.length > 0 && (
              <button
                type="button"
                onClick={handleExportSessionsExcel}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-bold transition"
              >
                <FileSpreadsheet className="w-4 h-4" />
                Export Excel Sesi
                <Download className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {!sessionsDoc || sessionsDoc.sessions.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-8 text-center">
            <Users className="w-10 h-10 text-slate-400 mx-auto mb-2" />
            <p className="text-sm font-semibold text-slate-700">
              Daftar Sesi TKA Belum Dibuat untuk Tanggal {selectedDate}
            </p>
            <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
              Pastikan absensi harian siswa Kelas 6 sudah diisi dengan status Hadir (H), lalu tekan
              tombol <strong>Generate Sesi dari Absensi</strong> di atas.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-5">
            {sessionsDoc.sessions.map((session) => {
              const range = computeSessionTimeRange(session.sessionNumber, config);
              const isBefore = nowMinutes < range.startMinutes;
              const isAfter = nowMinutes >= range.endMinutes;
              const isActive = !isBefore && !isAfter;

              const filteredParticipants = normalizedQuery
                ? session.participants.filter(
                    (p) =>
                      p.nama.toLowerCase().includes(normalizedQuery) ||
                      String(p.nisn || '').toLowerCase().includes(normalizedQuery) ||
                      p.kelas.toLowerCase().includes(normalizedQuery)
                  )
                : session.participants;

              if (normalizedQuery && filteredParticipants.length === 0) {
                return null;
              }

              return (
                <div
                  key={session.sessionNumber}
                  className="rounded-2xl border border-slate-200 overflow-hidden bg-slate-50/40"
                >
                  <div className="px-5 py-3.5 bg-slate-100/80 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className="px-3 py-1 rounded-lg bg-indigo-600 text-white text-xs font-extrabold">
                        {session.sessionName}
                      </span>
                      <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-white border border-slate-200 text-xs font-bold text-slate-800">
                        <Clock className="w-3.5 h-3.5 text-cyan-600" />
                        {range.startTime} – {range.endTime} WIB
                      </span>
                      <span className="px-2.5 py-1 rounded-lg bg-blue-50 text-blue-800 text-xs font-semibold">
                        {session.participantCount} / {session.capacity} Peserta
                      </span>
                      <span className="text-xs text-slate-600 font-medium">
                        Rombel: {session.classesIncluded.join(', ')}
                      </span>
                    </div>

                    <div>
                      {!config.sessionScheduleEnabled ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-200 text-slate-700 text-xs font-bold">
                          <Unlock className="w-3.5 h-3.5" />
                          Kunci Jadwal OFF (Bebas)
                        </span>
                      ) : isActive ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-100 text-emerald-800 text-xs font-bold">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Sedang Berlangsung (Mulai Tes Aktif)
                        </span>
                      ) : isBefore ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-100 text-amber-800 text-xs font-bold">
                          <Lock className="w-3.5 h-3.5" />
                          Menunggu Jadwal ({range.startTime} WIB)
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-100 text-rose-800 text-xs font-bold">
                          <Lock className="w-3.5 h-3.5" />
                          Sesi Berakhir
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-white border-b border-slate-200 text-slate-500 uppercase text-[11px]">
                          <th className="py-2.5 px-4 font-bold w-12">No</th>
                          <th className="py-2.5 px-3 font-bold w-24">No. Absen</th>
                          <th className="py-2.5 px-4 font-bold">Nama Peserta</th>
                          <th className="py-2.5 px-3 font-bold">NISN</th>
                          <th className="py-2.5 px-3 font-bold">Kelas</th>
                          <th className="py-2.5 px-3 font-bold">Jam Hadir</th>
                          <th className="py-2.5 px-4 font-bold">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 bg-white">
                        {filteredParticipants.map((p, idx) => (
                          <tr key={p.studentId} className="hover:bg-indigo-50/40">
                            <td className="py-2.5 px-4 font-semibold text-slate-500">{idx + 1}</td>
                            <td className="py-2.5 px-3 font-bold text-indigo-700">
                              Absen {String(p.absenNumber).padStart(2, '0')}
                            </td>
                            <td className="py-2.5 px-4 font-semibold text-slate-900">{p.nama}</td>
                            <td className="py-2.5 px-3 font-mono text-slate-600">{p.nisn || '-'}</td>
                            <td className="py-2.5 px-3 font-medium text-slate-700">{p.kelas}</td>
                            <td className="py-2.5 px-3 font-mono text-slate-600">
                              {p.attendanceTime || '-'}
                            </td>
                            <td className="py-2.5 px-4">
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 font-bold text-[11px]">
                                Hadir (H)
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

export default TkaSettingPanel;
