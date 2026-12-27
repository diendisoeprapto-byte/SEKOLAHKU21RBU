import React, { useCallback, useEffect, useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { collection, getDocs, query, where } from 'firebase/firestore';
import { useSmartPolling } from '../hooks/useSmartPolling';
import { RefreshStatusBar } from './common/RefreshStatusBar';
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  Clock,
  Download,
  FileSpreadsheet,
  FileText,
  Layers,
  Lock,
  Power,
  Printer,
  Radio,
  RefreshCw,
  RotateCcw,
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
import { db, isFirestoreQuotaPaused, isQuotaExhaustedError, markFirestoreQuotaPaused } from '../utils/firebase';
import { recordFirestoreReads } from '../utils/firestoreQuotaTracker';
import { TKA_JENIS_LIST } from '../data/defaultData';
import {
  AttendanceRecordItem,
  TKASubmissionItem,
  deleteSingleTkaSubmissionFromStorage,
  getStoredAttendance,
} from '../utils/storage';
import {
  TKA_SUBMISSIONS_COLLECTION,
  deleteSingleTkaSubmissionFromFirestore,
  extractBaseTkaPaket,
} from '../utils/tkaFirestore';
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
  const [debouncedSearchQuery, setDebouncedSearchQuery] = useState('');
  const [monitorPaketFilter, setMonitorPaketFilter] = useState<string>(() => TKA_JENIS_LIST[0] || 'all');
  const [monitorStatusFilter, setMonitorStatusFilter] = useState<'all' | 'belum' | 'sedang' | 'selesai'>('all');
  const [liveSubmissions, setLiveSubmissions] = useState<TKASubmissionItem[]>([]);
  const [unlockingStudentId, setUnlockingStudentId] = useState<string | null>(null);
  const [nowTick, setNowTick] = useState<Date>(() => new Date());

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedSearchQuery(searchQuery), 250);
    return () => window.clearTimeout(t);
  }, [searchQuery]);

  // Update clock every 15s for live session status indicators
  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowTick(new Date());
    }, 15000);
    return () => window.clearInterval(timer);
  }, []);

  // One-time fetch + Smart Polling 5 menit untuk Monitor Sesi TKA (filter paketId bila dipilih)
  const fetchLiveTkaSubmissions = useCallback(async () => {
    if (!hasAccess || isFirestoreQuotaPaused()) return;
    try {
      const colRef = collection(db, TKA_SUBMISSIONS_COLLECTION);
      const q =
        monitorPaketFilter !== 'all'
          ? query(colRef, where('paketDasar', '==', extractBaseTkaPaket(monitorPaketFilter)))
          : colRef;
      const snapshot = await getDocs(q);
      if (!snapshot.metadata?.fromCache) {
        recordFirestoreReads(snapshot.size || 1);
      }
      const rows: TKASubmissionItem[] = [];
      snapshot.forEach((docSnap) => {
        const raw = docSnap.data() as any;
        const { serverTime: _st, ...rest } = raw || {};
        rows.push({
          ...(rest as TKASubmissionItem),
          id: docSnap.id,
        });
      });
      setLiveSubmissions(rows);
    } catch (err: any) {
      if (isQuotaExhaustedError(err)) markFirestoreQuotaPaused(err);
      console.warn('Monitor TKA fetch warning:', err?.message || err);
    }
  }, [hasAccess, monitorPaketFilter]);

  const {
    lastUpdated: monitorLastUpdated,
    isRefreshing: isRefreshingMonitor,
    refresh: handleRefreshMonitor,
    markUpdated: markMonitorUpdated,
  } = useSmartPolling({
    fetchData: fetchLiveTkaSubmissions,
    intervalMs: monitorPaketFilter !== 'all' ? 5 * 60 * 1000 : 0, // Auto-refresh 5 menit khusus 1 paket aktif; 'Semua Paket' manual saja
    enabled: hasAccess,
    deps: [hasAccess, monitorPaketFilter],
  });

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

  const sessionLookupByStudentId = useMemo(() => {
    const map = new Map<string, { sessionName: string; timeRange: string }>();
    sessionsDoc?.sessions?.forEach((sess) => {
      const range = computeSessionTimeRange(sess.sessionNumber, config);
      sess.participants.forEach((p) => {
        if (p.studentId) {
          map.set(p.studentId, {
            sessionName: sess.sessionName,
            timeRange: `${range.startTime}–${range.endTime} WIB`,
          });
        }
      });
    });
    return map;
  }, [sessionsDoc, config]);

  const monitorRows = useMemo(() => {
    const q = debouncedSearchQuery.trim().toLowerCase();
    return eligibleStudents
      .map((student) => {
        const studentSubs = liveSubmissions.filter((sub) => {
          const sameStudent =
            sub.studentId === student.id ||
            (student.nisn && sub.nisn === student.nisn);
          if (!sameStudent) return false;
          if (monitorPaketFilter === 'all') return true;
          const basePaket = (sub.paketDasar || sub.paket || '').replace(/\s*\([^)]*\)\s*$/, '').trim();
          return basePaket === monitorPaketFilter || sub.paket === monitorPaketFilter;
        });

        const hasCompleted = studentSubs.some(
          (s) =>
            s.statusPengerjaan === 'selesai' ||
            s.isLocked === true ||
            (Array.isArray(s.completedMapels) && s.completedMapels.length > 0)
        );
        const isInProgress = !hasCompleted && studentSubs.some((s) => s.statusPengerjaan === 'sedang_mengerjakan');
        const liveStatus: 'belum' | 'sedang' | 'selesai' = hasCompleted
          ? 'selesai'
          : isInProgress
          ? 'sedang'
          : 'belum';

        const latestSub = [...studentSubs].sort((a, b) =>
          (b.updatedAt || '').localeCompare(a.updatedAt || '')
        )[0];

        const sessionInfo = sessionLookupByStudentId.get(student.id);

        return {
          student,
          studentSubs,
          latestSub,
          liveStatus,
          sessionInfo,
        };
      })
      .filter((row) => {
        if (monitorStatusFilter !== 'all' && row.liveStatus !== monitorStatusFilter) return false;
        if (!q) return true;
        return (
          row.student.nama.toLowerCase().includes(q) ||
          String(row.student.nisn || '').toLowerCase().includes(q) ||
          String(row.student.kelas || '').toLowerCase().includes(q)
        );
      });
  }, [
    eligibleStudents,
    liveSubmissions,
    monitorPaketFilter,
    monitorStatusFilter,
    debouncedSearchQuery,
    sessionLookupByStudentId,
  ]);

  const monitorCounts = useMemo(() => {
    let selesai = 0;
    let sedang = 0;
    let belum = 0;
    eligibleStudents.forEach((student) => {
      const studentSubs = liveSubmissions.filter((sub) => {
        const sameStudent =
          sub.studentId === student.id || (student.nisn && sub.nisn === student.nisn);
        if (!sameStudent) return false;
        if (monitorPaketFilter === 'all') return true;
        const basePaket = (sub.paketDasar || sub.paket || '').replace(/\s*\([^)]*\)\s*$/, '').trim();
        return basePaket === monitorPaketFilter || sub.paket === monitorPaketFilter;
      });
      const hasCompleted = studentSubs.some(
        (s) =>
          s.statusPengerjaan === 'selesai' ||
          s.isLocked === true ||
          (Array.isArray(s.completedMapels) && s.completedMapels.length > 0)
      );
      const isInProgress = !hasCompleted && studentSubs.some((s) => s.statusPengerjaan === 'sedang_mengerjakan');
      if (hasCompleted) selesai += 1;
      else if (isInProgress) sedang += 1;
      else belum += 1;
    });
    return { total: eligibleStudents.length, selesai, sedang, belum };
  }, [eligibleStudents, liveSubmissions, monitorPaketFilter]);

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

  const handleAllowSusulan = async (student: Student, matchedSubmissions: TKASubmissionItem[]) => {
    setUnlockingStudentId(student.id);
    setFeedback(null);
    try {
      const deletedSubIds = new Set(matchedSubmissions.map((s) => s?.id).filter(Boolean) as string[]);
      for (const sub of matchedSubmissions) {
        if (sub?.id) {
          await deleteSingleTkaSubmissionFromFirestore(sub.id);
        }
        deleteSingleTkaSubmissionFromStorage({
          id: sub?.id,
          studentId: student.id,
          nisn: student.nisn,
          studentName: student.nama,
          paket: sub?.paket || (monitorPaketFilter !== 'all' ? monitorPaketFilter : undefined),
        });
      }
      if (deletedSubIds.size > 0) {
        setLiveSubmissions((prev) => prev.filter((item) => !item.id || !deletedSubIds.has(item.id)));
        markMonitorUpdated();
      }

      if (matchedSubmissions.length === 0) {
        deleteSingleTkaSubmissionFromStorage({
          studentId: student.id,
          nisn: student.nisn,
          studentName: student.nama,
          paket: monitorPaketFilter !== 'all' ? monitorPaketFilter : undefined,
        });
      }

      // Bila jadwal sesi sudah di-generate dan siswa belum masuk sesi manapun, masukkan ke Sesi Susulan agar bisa login saat sakelar ON
      if (sessionsDoc && !sessionLookupByStudentId.has(student.id)) {
        const nextSessions = sessionsDoc.sessions.map((s) => ({
          ...s,
          participants: [...s.participants],
          classesIncluded: [...s.classesIncluded],
        }));
        const existingSusulanIdx = nextSessions.findIndex((s) =>
          s.sessionName.toLowerCase().includes('susulan')
        );
        const sameClassStudents = eligibleStudents
          .filter((st) => st.kelas === student.kelas)
          .sort((a, b) => a.nama.localeCompare(b.nama, 'id'));
        const absenIdx = sameClassStudents.findIndex((st) => st.id === student.id);
        const participantEntry = {
          studentId: student.id,
          nisn: student.nisn || '-',
          nama: student.nama,
          kelas: student.kelas || 'Kelas 6',
          absenNumber: absenIdx >= 0 ? absenIdx + 1 : 1,
          attendanceTime: 'Susulan',
          attendanceStatus: 'H' as const,
        };
        if (existingSusulanIdx >= 0) {
          const targetSess = nextSessions[existingSusulanIdx];
          targetSess.participants.push(participantEntry);
          targetSess.participantCount = targetSess.participants.length;
          targetSess.capacity = Math.max(targetSess.capacity, targetSess.participantCount);
          if (!targetSess.classesIncluded.includes(participantEntry.kelas)) {
            targetSess.classesIncluded.push(participantEntry.kelas);
          }
        } else {
          const nextNum = nextSessions.reduce((mx, s) => Math.max(mx, s.sessionNumber), 0) + 1;
          const range = computeSessionTimeRange(nextNum, config);
          nextSessions.push({
            sessionNumber: nextNum,
            sessionName: `Sesi ${nextNum} (Susulan)`,
            capacity: Math.max(1, config.capacityPerSession || 20),
            participantCount: 1,
            classesIncluded: [participantEntry.kelas],
            startTime: range.startTime,
            endTime: range.endTime,
            participants: [participantEntry],
          });
        }
        const totalEligibleCount = nextSessions.reduce((acc, s) => acc + s.participants.length, 0);
        const updatedDoc: TkaSessionsDateDoc = {
          ...sessionsDoc,
          totalPresentEligible: totalEligibleCount,
          sessions: nextSessions,
          updatedAt: new Date().toISOString(),
        };
        const savedDoc = await saveTkaSessionsToFirestore(updatedDoc, activeNpsn);
        setSessionsDoc(savedDoc);
      }

      setFeedback({
        type: 'success',
        text: `Izin Susulan aktif untuk ${student.nama} (${student.kelas}). Kunci sesi sebelumnya telah dibuka dan siswa dapat mengerjakan ujian susulan.`,
      });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || `Gagal memproses izin susulan untuk ${student.nama}.`,
      });
    } finally {
      setUnlockingStudentId(null);
    }
  };

  const handleDownloadAttendancePdf = () => {
    const docPdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const sessionGroups =
      sessionsDoc && sessionsDoc.sessions.length > 0
        ? sessionsDoc.sessions.map((sess) => ({
            title: `${sess.sessionName} (${computeSessionTimeRange(sess.sessionNumber, config).startTime} – ${computeSessionTimeRange(sess.sessionNumber, config).endTime} WIB)`,
            rows: sess.participants.map((p, idx) => [
              String(idx + 1),
              String(p.absenNumber || '-'),
              p.nama,
              p.nisn || '-',
              p.kelas || '-',
              p.attendanceTime || '-',
              '',
            ]),
          }))
        : [
            {
              title: 'Daftar Peserta Kelas 6 (Belum Dibagi Sesi)',
              rows: eligibleStudents.map((s, idx) => [
                String(idx + 1),
                String(idx + 1),
                s.nama,
                s.nisn || '-',
                s.kelas || '-',
                '-',
                '',
              ]),
            },
          ];

    sessionGroups.forEach((group, gIdx) => {
      if (gIdx > 0) docPdf.addPage();
      docPdf.setFont('helvetica', 'bold');
      docPdf.setFontSize(11);
      docPdf.text('PEMERINTAH PROVINSI DKI JAKARTA • DINAS PENDIDIKAN', 105, 14, { align: 'center' });
      docPdf.setFontSize(13);
      docPdf.text('SDN RAWA BADAK UTARA 21', 105, 20, { align: 'center' });
      docPdf.setFont('helvetica', 'normal');
      docPdf.setFontSize(8.5);
      docPdf.text(`NPSN: ${activeNpsn} • Jl. F. Gg. L. Rt.01/05 No.35, Rawabadak Utara, Koja, Jakarta Utara`, 105, 25, { align: 'center' });
      docPdf.setLineWidth(0.6);
      docPdf.line(14, 28, 196, 28);

      docPdf.setFont('helvetica', 'bold');
      docPdf.setFontSize(11);
      docPdf.text('DAFTAR HADIR PESERTA TES KEMAMPUAN AKADEMIK (TKA)', 105, 35, { align: 'center' });
      docPdf.setFont('helvetica', 'normal');
      docPdf.setFontSize(9);
      docPdf.text(`Tanggal: ${formatTanggalIndo(selectedDate)} | ${group.title}`, 105, 41, { align: 'center' });

      autoTable(docPdf, {
        startY: 46,
        head: [['No', 'No. Absen', 'Nama Peserta', 'NISN', 'Kelas', 'Jam Hadir', 'Tanda Tangan']],
        body: group.rows,
        theme: 'grid',
        styles: {
          fontSize: 8.5,
          cellPadding: 2.2,
          textColor: [0, 0, 0],
          lineColor: [0, 0, 0],
          lineWidth: 0.2,
        },
        headStyles: {
          fillColor: [240, 240, 240],
          textColor: [0, 0, 0],
          fontStyle: 'bold',
          halign: 'center',
        },
        columnStyles: {
          0: { halign: 'center', cellWidth: 10 },
          1: { halign: 'center', cellWidth: 18 },
          2: { cellWidth: 55 },
          3: { halign: 'center', cellWidth: 26 },
          4: { halign: 'center', cellWidth: 20 },
          5: { halign: 'center', cellWidth: 22 },
          6: { cellWidth: 31 },
        },
      });

      const finalY = Math.min(255, ((docPdf as any).lastAutoTable?.finalY || 180) + 12);
      docPdf.setFontSize(9);
      docPdf.text('Mengetahui,', 132, finalY);
      docPdf.text('Kepala SDN Rawa Badak Utara 21', 132, finalY + 5);
      docPdf.setFont('helvetica', 'bold');
      docPdf.text('Darti Isyanti, M.Pd', 132, finalY + 23);
      docPdf.setFont('helvetica', 'normal');
      docPdf.text('NIP 197710102017082001', 132, finalY + 28);
    });

    docPdf.save(`Daftar_Hadir_TKA_${selectedDate}.pdf`);
  };

  const handleDownloadSessionCardsPdf = () => {
    const participantsForCards =
      sessionsDoc && sessionsDoc.sessions.length > 0
        ? sessionsDoc.sessions.flatMap((sess) => {
            const range = computeSessionTimeRange(sess.sessionNumber, config);
            return sess.participants.map((p) => ({
              nama: p.nama,
              nisn: p.nisn || '-',
              kelas: p.kelas || '-',
              absen: p.absenNumber || '-',
              sesi: sess.sessionName,
              waktu: `${range.startTime} – ${range.endTime} WIB`,
            }));
          })
        : eligibleStudents.map((s, idx) => ({
            nama: s.nama,
            nisn: s.nisn || '-',
            kelas: s.kelas || '-',
            absen: idx + 1,
            sesi: 'Sesi Umum',
            waktu: `${config.session1StartTime} WIB`,
          }));

    if (participantsForCards.length === 0) return;

    const docPdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const cardW = 86;
    const cardH = 60;
    const marginX = 14;
    const marginY = 14;
    const gapX = 10;
    const gapY = 8;

    participantsForCards.forEach((item, idx) => {
      const pageSlot = idx % 8;
      if (idx > 0 && pageSlot === 0) {
        docPdf.addPage();
      }
      const col = pageSlot % 2;
      const row = Math.floor(pageSlot / 2);
      const x = marginX + col * (cardW + gapX);
      const y = marginY + row * (cardH + gapY);

      docPdf.setDrawColor(0, 0, 0);
      docPdf.setLineWidth(0.35);
      docPdf.rect(x, y, cardW, cardH);

      docPdf.setFont('helvetica', 'bold');
      docPdf.setFontSize(8.5);
      docPdf.text('KARTU PESERTA TES KEMAMPUAN AKADEMIK (TKA)', x + cardW / 2, y + 6, { align: 'center' });
      docPdf.setFontSize(7.5);
      docPdf.text(`SDN RAWA BADAK UTARA 21 • NPSN ${activeNpsn}`, x + cardW / 2, y + 10.5, { align: 'center' });
      docPdf.line(x + 3, y + 12.5, x + cardW - 3, y + 12.5);

      docPdf.setFont('helvetica', 'normal');
      docPdf.setFontSize(8);
      docPdf.text(`Nama : ${item.nama.slice(0, 28)}`, x + 4, y + 18);
      docPdf.text(`NISN : ${item.nisn}`, x + 4, y + 23);
      docPdf.text(`Kelas : ${item.kelas} | No. Absen: ${item.absen}`, x + 4, y + 28);
      docPdf.setFont('helvetica', 'bold');
      docPdf.text(`Sesi : ${item.sesi}`, x + 4, y + 34);
      docPdf.setFont('helvetica', 'normal');
      docPdf.text(`Jadwal : ${formatTanggalIndo(selectedDate)} (${item.waktu})`, x + 4, y + 39);

      docPdf.setFontSize(7);
      docPdf.text('Kepala Sekolah,', x + cardW - 36, y + 46);
      docPdf.setFont('helvetica', 'bold');
      docPdf.text('Darti Isyanti, M.Pd', x + cardW - 36, y + 54);
      docPdf.setFont('helvetica', 'normal');
      docPdf.text('NIP 197710102017082001', x + cardW - 36, y + 57.5);
    });

    docPdf.save(`Kartu_Sesi_TKA_${selectedDate}.pdf`);
  };

  const normalizedQuery = debouncedSearchQuery.trim().toLowerCase();

  return (
    <div className="space-y-6">
      <div className="space-y-6 print:hidden">
      {/* Header Banner */}
      <div className="bg-gradient-to-r from-indigo-700 via-blue-700 to-cyan-700 rounded-2xl p-6 text-white shadow-lg">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/15 text-xs font-semibold">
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
          <div className="bg-white/10 border border-white/20 rounded-xl p-4 min-w-[280px]">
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
            <button
              type="button"
              onClick={handleDownloadAttendancePdf}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold transition cursor-pointer"
            >
              <FileText className="w-4 h-4 text-rose-600" />
              Daftar Hadir (PDF)
            </button>
            <button
              type="button"
              onClick={handleDownloadSessionCardsPdf}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold transition cursor-pointer"
            >
              <Download className="w-4 h-4 text-indigo-600" />
              Kartu Sesi (PDF)
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-900 text-white text-xs font-bold transition cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              Cetak Formal
            </button>
            {sessionsDoc && sessionsDoc.sessions.length > 0 && (
              <button
                type="button"
                onClick={handleExportSessionsExcel}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-bold transition cursor-pointer"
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

      {/* Monitor Sesi TKA & Izin Susulan */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 border-b border-slate-100 pb-4">
          <div>
            <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2">
              <Radio className="w-5 h-5 text-emerald-600" />
              Monitor Sesi TKA &amp; Izin Susulan
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Pantau status pengerjaan siswa dari koleksi <code className="font-mono">tka_submissions</code> dan buka kunci bila siswa perlu mengikuti ujian susulan.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <RefreshStatusBar
              onRefresh={handleRefreshMonitor}
              isRefreshing={isRefreshingMonitor}
              lastUpdated={monitorLastUpdated}
              badgeLabel={
                monitorPaketFilter !== 'all' ? 'Auto-Refresh 5 Menit' : 'Refresh Manual'
              }
              badgeTone={monitorPaketFilter !== 'all' ? 'sky' : 'slate'}
              compact
            />
            <span className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-800 text-xs font-bold">
              Total: {monitorCounts.total}
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-emerald-100 text-emerald-800 text-xs font-bold">
              Selesai: {monitorCounts.selesai}
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-amber-100 text-amber-800 text-xs font-bold">
              Sedang Mengerjakan: {monitorCounts.sedang}
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-rose-100 text-rose-800 text-xs font-bold">
              Belum Masuk: {monitorCounts.belum}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={monitorPaketFilter}
            onChange={(e) => setMonitorPaketFilter(e.target.value)}
            className="px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-800"
          >
            <option value="all">Semua Paket TKA</option>
            {TKA_JENIS_LIST.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
          <select
            value={monitorStatusFilter}
            onChange={(e) => setMonitorStatusFilter(e.target.value as any)}
            className="px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-800"
          >
            <option value="all">Semua Status Pengerjaan</option>
            <option value="belum">Belum Masuk</option>
            <option value="sedang">Sedang Mengerjakan</option>
            <option value="selesai">Selesai / Terkunci</option>
          </select>
        </div>

        <div className="overflow-x-auto rounded-xl border border-slate-200">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-900 text-white text-[11px] uppercase">
                <th className="py-2.5 px-3 font-bold w-10">No</th>
                <th className="py-2.5 px-3 font-bold">Nama Peserta</th>
                <th className="py-2.5 px-3 font-bold">Kelas / NISN</th>
                <th className="py-2.5 px-3 font-bold">Jadwal Sesi</th>
                <th className="py-2.5 px-3 font-bold">Status Live</th>
                <th className="py-2.5 px-3 font-bold">Progres Mapel &amp; Skor</th>
                <th className="py-2.5 px-3 font-bold text-right">Aksi Pengawas</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {monitorRows.map(({ student, studentSubs, latestSub, liveStatus, sessionInfo }, idx) => (
                <tr key={student.id} className="hover:bg-slate-50">
                  <td className="py-2.5 px-3 font-mono font-bold text-slate-500">{idx + 1}</td>
                  <td className="py-2.5 px-3 font-bold text-slate-900">{student.nama}</td>
                  <td className="py-2.5 px-3 text-slate-600">
                    <span className="font-semibold text-slate-800">{student.kelas}</span> • {student.nisn || '-'}
                  </td>
                  <td className="py-2.5 px-3">
                    {sessionInfo ? (
                      <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-800 font-semibold">
                        {sessionInfo.sessionName} ({sessionInfo.timeRange})
                      </span>
                    ) : (
                      <span className="text-slate-400 italic">Belum terjadwal</span>
                    )}
                  </td>
                  <td className="py-2.5 px-3">
                    {liveStatus === 'selesai' ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 font-bold">
                        <CheckCircle2 className="w-3.5 h-3.5" /> Selesai
                      </span>
                    ) : liveStatus === 'sedang' ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-100 text-amber-800 font-bold">
                        <Clock className="w-3.5 h-3.5" /> Sedang Mengerjakan
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-100 text-slate-600 font-bold">
                        Belum Masuk
                      </span>
                    )}
                  </td>
                  <td className="py-2.5 px-3 text-slate-700">
                    {latestSub ? (
                      <span>
                        <strong>{latestSub.paketDasar || latestSub.paket}</strong> • Skor:{' '}
                        <strong>{latestSub.skorTotal ?? 0}</strong>{' '}
                        {Array.isArray(latestSub.completedMapels) && latestSub.completedMapels.length > 0
                          ? `(${latestSub.completedMapels.length} mapel)`
                          : ''}
                      </span>
                    ) : (
                      <span className="text-slate-400">-</span>
                    )}
                  </td>
                  <td className="py-2.5 px-3 text-right">
                    <button
                      type="button"
                      disabled={unlockingStudentId === student.id}
                      onClick={() => handleAllowSusulan(student, studentSubs)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 font-bold text-[11px] cursor-pointer disabled:opacity-50 transition"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      {unlockingStudentId === student.id ? 'Memproses...' : 'Izinkan Susulan'}
                    </button>
                  </td>
                </tr>
              ))}
              {monitorRows.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-6 text-center text-slate-400 italic">
                    Tidak ada peserta sesuai filter pencarian.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
      </div>

      {/* Format Cetak Resmi Hitam Putih (Daftar Hadir TKA) */}
      <div className="hidden print:block bg-white text-black p-4 space-y-4">
        <div className="text-center border-b-2 border-black pb-2">
          <div className="text-xs font-bold uppercase">Pemerintah Provinsi DKI Jakarta • Dinas Pendidikan</div>
          <div className="text-base font-black uppercase">SDN RAWA BADAK UTARA 21</div>
          <div className="text-[11px]">NPSN: {activeNpsn} • Jl. F. Gg. L. Rt.01/05 No.35, Koja, Jakarta Utara</div>
        </div>
        <div className="text-center">
          <div className="text-sm font-black uppercase">Daftar Hadir &amp; Pembagian Sesi Tes Kemampuan Akademik (TKA)</div>
          <div className="text-xs">Tanggal: {formatTanggalIndo(selectedDate)}</div>
        </div>
        {(sessionsDoc?.sessions || []).map((sess) => {
          const range = computeSessionTimeRange(sess.sessionNumber, config);
          return (
            <div key={sess.sessionNumber} className="space-y-1.5 break-inside-avoid">
              <div className="text-xs font-bold">
                {sess.sessionName} • Pukul {range.startTime} – {range.endTime} WIB ({sess.participantCount} Peserta)
              </div>
              <table className="w-full border-collapse border border-black text-[11px]">
                <thead>
                  <tr className="bg-gray-100">
                    <th className="border border-black px-2 py-1 text-center w-8">No</th>
                    <th className="border border-black px-2 py-1 text-center w-16">Absen</th>
                    <th className="border border-black px-2 py-1 text-left">Nama Peserta</th>
                    <th className="border border-black px-2 py-1 text-center w-24">NISN</th>
                    <th className="border border-black px-2 py-1 text-center w-16">Kelas</th>
                    <th className="border border-black px-2 py-1 text-center w-28">Tanda Tangan</th>
                  </tr>
                </thead>
                <tbody>
                  {sess.participants.map((p, idx) => (
                    <tr key={p.studentId}>
                      <td className="border border-black px-2 py-1 text-center">{idx + 1}</td>
                      <td className="border border-black px-2 py-1 text-center">{p.absenNumber}</td>
                      <td className="border border-black px-2 py-1">{p.nama}</td>
                      <td className="border border-black px-2 py-1 text-center">{p.nisn || '-'}</td>
                      <td className="border border-black px-2 py-1 text-center">{p.kelas}</td>
                      <td className="border border-black px-2 py-1" />
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        })}
        <div className="pt-4 flex justify-end text-xs">
          <div className="w-64">
            <div>Mengetahui,</div>
            <div>Kepala SDN Rawa Badak Utara 21</div>
            <div className="h-14" />
            <div className="font-bold underline">Darti Isyanti, M.Pd</div>
            <div>NIP 197710102017082001</div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default TkaSettingPanel;
