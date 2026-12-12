import {
  doc,
  getDoc,
  onSnapshot,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import {
  Student,
  TkaSessionFillMode,
  TkaSessionItem,
  TkaSessionParticipant,
  TkaSessionScheduleConfig,
  TkaSessionsDateDoc,
} from '../types';
import { db, guardReadOnlyFirestore, isFirestoreQuotaPaused, isQuotaExhaustedError, markFirestoreQuotaPaused } from './firebase';
import { getLocalTimeStr, getLocalTodayStr } from './dateUtils';
import { getActiveSchoolNpsn, SCHOOLS_COLLECTION } from './examAnswerKeyFirestore';
import { AttendanceRecordItem, isKelas6Class, safeSetLocalStorage } from './storage';
import { isAbkExcludedFromTka } from '../types';

export const TKA_SESSION_SETTINGS_SUBCOLLECTION = 'tka_session_settings';
export const TKA_SESSIONS_SUBCOLLECTION = 'tka_sessions';
export const TKA_SESSION_CONFIG_DOC_ID = 'config';
export const TKA_SESSION_UPDATED_EVENT = 'sekolahku-tka-session-updated';

const LS_KEY_TKA_SESSION_CONFIG = 'sekolahku_tka_session_config';
const LS_KEY_TKA_SESSIONS_PREFIX = 'sekolahku_tka_sessions_';

export const buildDefaultTkaSessionConfig = (
  npsn?: string
): TkaSessionScheduleConfig => ({
  id: TKA_SESSION_CONFIG_DOC_ID,
  npsn: getActiveSchoolNpsn(npsn),
  capacityPerSession: 20,
  priorityStartClass: 'A',
  fillMode: 'fill_max',
  defaultDateKey: getLocalTodayStr(),
  sessionScheduleEnabled: true,
  session1StartTime: '07:30',
  durationMinutesPerSession: 90,
  breakMinutesBetweenSessions: 30,
  updatedAt: new Date().toISOString(),
  updatedBy: 'System',
});

export const DEFAULT_TKA_SESSION_CONFIG: TkaSessionScheduleConfig =
  buildDefaultTkaSessionConfig('20100673');

function stripUndefinedDeep<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  if (typeof value === 'number') {
    return (Number.isFinite(value) ? value : 0) as unknown as T;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, any> = {};
    Object.entries(value as Record<string, any>).forEach(([k, v]) => {
      if (v !== undefined) {
        out[k] = stripUndefinedDeep(v);
      }
    });
    return out as T;
  }
  return value;
}

export function normalizeHHMM(raw?: string | null, fallback = '07:30'): string {
  const val = String(raw || '').trim();
  const m = val.match(/^(\d{1,2})[:.](\d{2})$/);
  if (!m) return fallback;
  const h = Math.min(23, Math.max(0, Number(m[1])));
  const min = Math.min(59, Math.max(0, Number(m[2])));
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}

export function parseTimeToMinutes(hhmm?: string | null, fallbackMinutes = 450): number {
  const normalized = normalizeHHMM(hhmm, '');
  if (!normalized) return fallbackMinutes;
  const [h, m] = normalized.split(':').map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return fallbackMinutes;
  return h * 60 + m;
}

export function formatMinutesToHHMM(totalMinutes: number): string {
  const safe = ((Math.round(totalMinutes) % 1440) + 1440) % 1440;
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function sanitizeTkaSessionConfig(
  raw?: Partial<TkaSessionScheduleConfig> | null,
  npsn?: string
): TkaSessionScheduleConfig {
  const base = buildDefaultTkaSessionConfig(npsn);
  const cap = Number(raw?.capacityPerSession);
  const dur = Number(raw?.durationMinutesPerSession);
  const brk = Number(raw?.breakMinutesBetweenSessions);

  return {
    id: TKA_SESSION_CONFIG_DOC_ID,
    npsn: getActiveSchoolNpsn(raw?.npsn || npsn),
    capacityPerSession: Number.isFinite(cap) && cap >= 1 ? Math.min(200, Math.round(cap)) : base.capacityPerSession,
    priorityStartClass: String(raw?.priorityStartClass || base.priorityStartClass).trim().toUpperCase() || 'A',
    fillMode: raw?.fillMode === 'separate_by_class' ? 'separate_by_class' : 'fill_max',
    defaultDateKey: raw?.defaultDateKey && /^\d{4}-\d{2}-\d{2}$/.test(raw.defaultDateKey)
      ? raw.defaultDateKey
      : base.defaultDateKey,
    sessionScheduleEnabled:
      typeof raw?.sessionScheduleEnabled === 'boolean'
        ? raw.sessionScheduleEnabled
        : base.sessionScheduleEnabled,
    session1StartTime: normalizeHHMM(raw?.session1StartTime, base.session1StartTime),
    durationMinutesPerSession:
      Number.isFinite(dur) && dur >= 5 ? Math.min(360, Math.round(dur)) : base.durationMinutesPerSession,
    breakMinutesBetweenSessions:
      Number.isFinite(brk) && brk >= 0 ? Math.min(180, Math.round(brk)) : base.breakMinutesBetweenSessions,
    updatedAt: raw?.updatedAt || base.updatedAt,
    updatedBy: raw?.updatedBy || base.updatedBy,
  };
}

export function computeSessionTimeRange(
  sessionNumber: number,
  config: Pick<
    TkaSessionScheduleConfig,
    'session1StartTime' | 'durationMinutesPerSession' | 'breakMinutesBetweenSessions'
  >
): { startTime: string; endTime: string; startMinutes: number; endMinutes: number } {
  const safeSession = Math.max(1, Math.round(sessionNumber || 1));
  const start1 = parseTimeToMinutes(config.session1StartTime, 450);
  const duration = Math.max(5, Number(config.durationMinutesPerSession) || 90);
  const breakMins = Math.max(0, Number(config.breakMinutesBetweenSessions) || 0);

  const startMinutes = start1 + (safeSession - 1) * (duration + breakMins);
  const endMinutes = startMinutes + duration;

  return {
    startTime: formatMinutesToHHMM(startMinutes),
    endTime: formatMinutesToHHMM(endMinutes),
    startMinutes,
    endMinutes,
  };
}

export function buildTkaSessionPreviewSchedule(
  sessionCount: number,
  config: Pick<
    TkaSessionScheduleConfig,
    'session1StartTime' | 'durationMinutesPerSession' | 'breakMinutesBetweenSessions'
  >
): Array<{ sessionNumber: number; sessionName: string; startTime: string; endTime: string }> {
  const count = Math.max(1, Math.min(15, sessionCount || 1));
  return Array.from({ length: count }, (_, idx) => {
    const num = idx + 1;
    const range = computeSessionTimeRange(num, config);
    return {
      sessionNumber: num,
      sessionName: `Sesi ${num}`,
      startTime: range.startTime,
      endTime: range.endTime,
    };
  });
}

export function extractClassRombelSuffix(kelas?: string): string {
  const raw = String(kelas || '').trim().toUpperCase();
  if (!raw) return '';
  const m = raw.match(/(?:KELAS\s*)?6\s*[-.]?\s*([A-Z0-9]+)/i);
  if (m && m[1]) return m[1].toUpperCase();
  const tail = raw.match(/([A-Z])$/i);
  return tail ? tail[1].toUpperCase() : raw;
}

export function sortKelas6Classes(classes: string[], priorityStartClass = 'A'): string[] {
  const prioritySuffix = extractClassRombelSuffix(priorityStartClass) || priorityStartClass.trim().toUpperCase() || 'A';
  const unique = Array.from(new Set(classes.map((c) => String(c || '').trim()).filter(Boolean)));
  return unique.sort((a, b) => {
    const sufA = extractClassRombelSuffix(a);
    const sufB = extractClassRombelSuffix(b);
    const isPrioA = sufA === prioritySuffix || a.toUpperCase() === priorityStartClass.trim().toUpperCase();
    const isPrioB = sufB === prioritySuffix || b.toUpperCase() === priorityStartClass.trim().toUpperCase();
    if (isPrioA && !isPrioB) return -1;
    if (!isPrioA && isPrioB) return 1;
    const cmpSuffix = sufA.localeCompare(sufB, 'id', { numeric: true, sensitivity: 'base' });
    if (cmpSuffix !== 0) return cmpSuffix;
    return a.localeCompare(b, 'id', { numeric: true, sensitivity: 'base' });
  });
}

const normalizeName = (s?: string) =>
  String(s || '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();

export interface GenerateTkaSessionsParams {
  dateKey: string;
  students: Student[];
  attendanceRecords: Record<string, AttendanceRecordItem>;
  config: TkaSessionScheduleConfig;
  generatedBy?: string;
  npsn?: string;
}

export function getTkaEligibleKelas6Students(students: Student[]): Student[] {
  return (students || []).filter((s) => isKelas6Class(s.kelas) && !isAbkExcludedFromTka(s));
}

export function generateTkaSessionsFromAttendance({
  dateKey,
  students,
  attendanceRecords,
  config,
  generatedBy = 'Admin',
  npsn,
}: GenerateTkaSessionsParams): TkaSessionsDateDoc {
  const activeNpsn = getActiveSchoolNpsn(npsn || config.npsn);
  const safeConfig = sanitizeTkaSessionConfig(config, activeNpsn);
  const eligible = getTkaEligibleKelas6Students(students);

  // Kelompokkan per kelas untuk menentukan nomor urut absen (A-Z per rombel)
  const classNames = sortKelas6Classes(
    eligible.map((s) => String(s.kelas || '').trim() || 'Kelas 6A'),
    safeConfig.priorityStartClass
  );

  const presentOrderedByClass: Array<{
    kelas: string;
    participants: TkaSessionParticipant[];
  }> = [];

  classNames.forEach((kelasName) => {
    const classStudents = eligible
      .filter((s) => (String(s.kelas || '').trim() || 'Kelas 6A') === kelasName)
      .sort((a, b) => a.nama.localeCompare(b.nama, 'id', { sensitivity: 'base' }));

    const presentList: TkaSessionParticipant[] = [];
    classStudents.forEach((student, idx) => {
      const rec =
        attendanceRecords[`${dateKey}_${student.id}`] ||
        Object.values(attendanceRecords).find(
          (r) => r && r.date === dateKey && r.studentId === student.id
        );
      if (rec && rec.status === 'H') {
        presentList.push({
          studentId: student.id,
          nisn: student.nisn || '-',
          nama: student.nama,
          kelas: String(student.kelas || kelasName).trim(),
          absenNumber: idx + 1,
          attendanceTime: rec.time || '-',
          attendanceStatus: 'H',
        });
      }
    });

    if (presentList.length > 0) {
      presentOrderedByClass.push({
        kelas: kelasName,
        participants: presentList,
      });
    }
  });

  const cap = Math.max(1, safeConfig.capacityPerSession);
  const rawChunks: TkaSessionParticipant[][] = [];

  if (safeConfig.fillMode === 'separate_by_class') {
    presentOrderedByClass.forEach((group) => {
      for (let i = 0; i < group.participants.length; i += cap) {
        rawChunks.push(group.participants.slice(i, i + cap));
      }
    });
  } else {
    const combined: TkaSessionParticipant[] = [];
    presentOrderedByClass.forEach((group) => {
      combined.push(...group.participants);
    });
    for (let i = 0; i < combined.length; i += cap) {
      rawChunks.push(combined.slice(i, i + cap));
    }
  }

  const sessions: TkaSessionItem[] = rawChunks.map((chunk, idx) => {
    const sessionNumber = idx + 1;
    const range = computeSessionTimeRange(sessionNumber, safeConfig);
    const classesIncluded = Array.from(new Set(chunk.map((p) => p.kelas)));
    return {
      sessionNumber,
      sessionName: `Sesi ${sessionNumber}`,
      capacity: cap,
      participantCount: chunk.length,
      classesIncluded,
      startTime: range.startTime,
      endTime: range.endTime,
      participants: chunk,
    };
  });

  const nowIso = new Date().toISOString();
  return {
    dateKey,
    npsn: activeNpsn,
    capacityPerSession: cap,
    priorityStartClass: safeConfig.priorityStartClass,
    fillMode: safeConfig.fillMode,
    sessionScheduleEnabled: safeConfig.sessionScheduleEnabled,
    session1StartTime: safeConfig.session1StartTime,
    durationMinutesPerSession: safeConfig.durationMinutesPerSession,
    breakMinutesBetweenSessions: safeConfig.breakMinutesBetweenSessions,
    totalPresentEligible: sessions.reduce((acc, s) => acc + s.participantCount, 0),
    sessions,
    generatedAt: nowIso,
    generatedBy,
    updatedAt: nowIso,
  };
}

export interface StudentTkaSessionAccessResult {
  allowed: boolean;
  scheduleEnabled: boolean;
  reason:
    | 'schedule_off'
    | 'in_window'
    | 'before_start'
    | 'after_end'
    | 'no_sessions_generated'
    | 'not_assigned';
  sessionNumber?: number;
  sessionName?: string;
  startTime?: string;
  endTime?: string;
  dateKey?: string;
  absenNumber?: number;
  message: string;
}

export function findStudentAssignedTkaSession(
  student: Pick<Student, 'id' | 'nisn' | 'nama' | 'kelas'> | null | undefined,
  sessionsDoc: TkaSessionsDateDoc | null | undefined
): { session: TkaSessionItem; participant: TkaSessionParticipant } | null {
  if (!student || !sessionsDoc || !Array.isArray(sessionsDoc.sessions)) return null;
  const sId = String(student.id || '').trim();
  const sNisn = String(student.nisn || '').trim();
  const sName = normalizeName(student.nama);

  for (const session of sessionsDoc.sessions) {
    const participants = Array.isArray(session.participants) ? session.participants : [];
    const byId = sId ? participants.find((p) => p.studentId === sId) : undefined;
    if (byId) return { session, participant: byId };

    if (sNisn && sNisn !== '-') {
      const byNisn = participants.find((p) => String(p.nisn || '').trim() === sNisn);
      if (byNisn) return { session, participant: byNisn };
    }

    if (sName) {
      const byName = participants.find((p) => normalizeName(p.nama) === sName);
      if (byName) return { session, participant: byName };
    }
  }
  return null;
}

export function evaluateStudentTkaSessionAccess(params: {
  student?: Pick<Student, 'id' | 'nisn' | 'nama' | 'kelas'> | null;
  config?: TkaSessionScheduleConfig | null;
  sessionsDoc?: TkaSessionsDateDoc | null;
  nowDate?: Date;
}): StudentTkaSessionAccessResult {
  const { student, config, sessionsDoc, nowDate = new Date() } = params;
  const safeConfig = sanitizeTkaSessionConfig(config);
  const assigned = findStudentAssignedTkaSession(student, sessionsDoc);

  if (!safeConfig.sessionScheduleEnabled) {
    const dynamicRange = assigned
      ? computeSessionTimeRange(assigned.session.sessionNumber, safeConfig)
      : undefined;
    return {
      allowed: true,
      scheduleEnabled: false,
      reason: 'schedule_off',
      sessionNumber: assigned?.session.sessionNumber,
      sessionName: assigned?.session.sessionName,
      startTime: dynamicRange?.startTime,
      endTime: dynamicRange?.endTime,
      dateKey: sessionsDoc?.dateKey,
      absenNumber: assigned?.participant.absenNumber,
      message: assigned
        ? `Kunci jadwal sesi sedang NONAKTIF (OFF). Anda terdaftar di ${assigned.session.sessionName} dan dapat memulai tes sesuai arahan pengawas.`
        : 'Kunci jadwal sesi sedang NONAKTIF (OFF). Tombol Mulai Tes terbuka fleksibel sesuai kondisi.',
    };
  }

  if (!sessionsDoc || !Array.isArray(sessionsDoc.sessions) || sessionsDoc.sessions.length === 0) {
    return {
      allowed: false,
      scheduleEnabled: true,
      reason: 'no_sessions_generated',
      message:
        'Jadwal sesi TKA belum dibuat oleh Admin/Guru Kelas 6. Tombol Mulai Tes dikunci hingga sesi dibagi.',
    };
  }

  if (!assigned) {
    return {
      allowed: false,
      scheduleEnabled: true,
      reason: 'not_assigned',
      dateKey: sessionsDoc.dateKey,
      message:
        'Anda belum masuk daftar peserta sesi TKA pada tanggal absensi aktif. Pastikan absensi hadir tercatat dan sesi sudah di-generate.',
    };
  }

  const range = computeSessionTimeRange(assigned.session.sessionNumber, safeConfig);
  const nowHHMM = getLocalTimeStr(nowDate, false);
  const nowMinutes = parseTimeToMinutes(nowHHMM, 0);

  if (nowMinutes < range.startMinutes) {
    return {
      allowed: false,
      scheduleEnabled: true,
      reason: 'before_start',
      sessionNumber: assigned.session.sessionNumber,
      sessionName: assigned.session.sessionName,
      startTime: range.startTime,
      endTime: range.endTime,
      dateKey: sessionsDoc.dateKey,
      absenNumber: assigned.participant.absenNumber,
      message: `${assigned.session.sessionName} dimulai pukul ${range.startTime}–${range.endTime} WIB. Tombol Mulai Tes akan aktif saat masuk jadwal sesi.`,
    };
  }

  if (nowMinutes >= range.endMinutes) {
    return {
      allowed: false,
      scheduleEnabled: true,
      reason: 'after_end',
      sessionNumber: assigned.session.sessionNumber,
      sessionName: assigned.session.sessionName,
      startTime: range.startTime,
      endTime: range.endTime,
      dateKey: sessionsDoc.dateKey,
      absenNumber: assigned.participant.absenNumber,
      message: `Waktu ${assigned.session.sessionName} (${range.startTime}–${range.endTime} WIB) telah berakhir. Hubungi Admin atau Guru Kelas 6 jika diperlukan perpanjangan/penonaktifan kunci sesi.`,
    };
  }

  return {
    allowed: true,
    scheduleEnabled: true,
    reason: 'in_window',
    sessionNumber: assigned.session.sessionNumber,
    sessionName: assigned.session.sessionName,
    startTime: range.startTime,
    endTime: range.endTime,
    dateKey: sessionsDoc.dateKey,
    absenNumber: assigned.participant.absenNumber,
    message: `${assigned.session.sessionName} sedang berlangsung (${range.startTime}–${range.endTime} WIB). Silakan mulai tes sekarang.`,
  };
}

export function resolveActiveTkaSessionsForStudent(
  config: TkaSessionScheduleConfig,
  todayDoc: TkaSessionsDateDoc | null,
  fallbackDoc: TkaSessionsDateDoc | null
): TkaSessionsDateDoc | null {
  if (todayDoc && Array.isArray(todayDoc.sessions) && todayDoc.sessions.length > 0) {
    return todayDoc;
  }
  if (fallbackDoc && Array.isArray(fallbackDoc.sessions) && fallbackDoc.sessions.length > 0) {
    return fallbackDoc;
  }
  return todayDoc || fallbackDoc || null;
}

// =========================================================================
// LOCAL STORAGE CACHE + FIRESTORE PERSISTENCE (WITH TRY/CATCH)
// =========================================================================

export function getCachedTkaSessionConfig(npsn?: string): TkaSessionScheduleConfig {
  const activeNpsn = getActiveSchoolNpsn(npsn);
  try {
    const raw = localStorage.getItem(`${LS_KEY_TKA_SESSION_CONFIG}_${activeNpsn}`);
    if (raw) {
      return sanitizeTkaSessionConfig(JSON.parse(raw), activeNpsn);
    }
  } catch {
    // ignore parse failure
  }
  return buildDefaultTkaSessionConfig(activeNpsn);
}

export function cacheTkaSessionConfig(config: TkaSessionScheduleConfig): void {
  const clean = sanitizeTkaSessionConfig(config, config.npsn);
  safeSetLocalStorage(`${LS_KEY_TKA_SESSION_CONFIG}_${clean.npsn}`, JSON.stringify(clean));
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(TKA_SESSION_UPDATED_EVENT, { detail: { type: 'config', config: clean } }));
  }
}

export function getCachedTkaSessionsDoc(dateKey: string, npsn?: string): TkaSessionsDateDoc | null {
  const activeNpsn = getActiveSchoolNpsn(npsn);
  try {
    const raw = localStorage.getItem(`${LS_KEY_TKA_SESSIONS_PREFIX}${activeNpsn}_${dateKey}`);
    if (raw) {
      return JSON.parse(raw) as TkaSessionsDateDoc;
    }
  } catch {
    // ignore parse failure
  }
  return null;
}

export function cacheTkaSessionsDoc(docData: TkaSessionsDateDoc): void {
  const activeNpsn = getActiveSchoolNpsn(docData.npsn);
  safeSetLocalStorage(
    `${LS_KEY_TKA_SESSIONS_PREFIX}${activeNpsn}_${docData.dateKey}`,
    JSON.stringify(docData)
  );
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent(TKA_SESSION_UPDATED_EVENT, { detail: { type: 'sessions', sessionsDoc: docData } })
    );
  }
}

export async function saveTkaSessionConfigToFirestore(
  config: TkaSessionScheduleConfig,
  npsnOverride?: string
): Promise<TkaSessionScheduleConfig> {
  guardReadOnlyFirestore('Simpan Pengaturan Sesi TKA');
  const activeNpsn = getActiveSchoolNpsn(npsnOverride || config.npsn);
  const sanitized = sanitizeTkaSessionConfig(
    {
      ...config,
      npsn: activeNpsn,
      updatedAt: new Date().toISOString(),
    },
    activeNpsn
  );

  cacheTkaSessionConfig(sanitized);

  if (isFirestoreQuotaPaused()) {
    return sanitized;
  }

  try {
    const docRef = doc(
      db,
      SCHOOLS_COLLECTION,
      activeNpsn,
      TKA_SESSION_SETTINGS_SUBCOLLECTION,
      TKA_SESSION_CONFIG_DOC_ID
    );
    await setDoc(
      docRef,
      {
        ...stripUndefinedDeep(sanitized),
        serverUpdatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch (err) {
    if (isQuotaExhaustedError(err)) {
      markFirestoreQuotaPaused(err);
      return sanitized;
    }
    console.error('Gagal menyimpan pengaturan sesi TKA ke Firestore:', err);
    throw err;
  }

  return sanitized;
}

export async function fetchTkaSessionConfigFromFirestore(
  npsnOverride?: string
): Promise<TkaSessionScheduleConfig> {
  const activeNpsn = getActiveSchoolNpsn(npsnOverride);
  try {
    const docRef = doc(
      db,
      SCHOOLS_COLLECTION,
      activeNpsn,
      TKA_SESSION_SETTINGS_SUBCOLLECTION,
      TKA_SESSION_CONFIG_DOC_ID
    );
    const snap = await getDoc(docRef);
    if (snap.exists()) {
      const sanitized = sanitizeTkaSessionConfig(
        snap.data() as Partial<TkaSessionScheduleConfig>,
        activeNpsn
      );
      cacheTkaSessionConfig(sanitized);
      return sanitized;
    }
  } catch (err) {
    console.warn('Gagal mengambil pengaturan sesi TKA dari Firestore, gunakan cache:', err);
  }
  return getCachedTkaSessionConfig(activeNpsn);
}

export function subscribeToTkaSessionConfig(
  onUpdate: (config: TkaSessionScheduleConfig) => void,
  npsnOverride?: string
): () => void {
  const activeNpsn = getActiveSchoolNpsn(npsnOverride);
  onUpdate(getCachedTkaSessionConfig(activeNpsn));

  try {
    const docRef = doc(
      db,
      SCHOOLS_COLLECTION,
      activeNpsn,
      TKA_SESSION_SETTINGS_SUBCOLLECTION,
      TKA_SESSION_CONFIG_DOC_ID
    );
    return onSnapshot(
      docRef,
      (snap) => {
        if (snap.exists()) {
          const sanitized = sanitizeTkaSessionConfig(
            snap.data() as Partial<TkaSessionScheduleConfig>,
            activeNpsn
          );
          cacheTkaSessionConfig(sanitized);
          onUpdate(sanitized);
        }
      },
      (err) => {
        console.warn('Listener pengaturan sesi TKA error:', err);
      }
    );
  } catch (err) {
    console.warn('Gagal subscribe pengaturan sesi TKA:', err);
    return () => {};
  }
}

export async function saveTkaSessionsToFirestore(
  sessionsDoc: TkaSessionsDateDoc,
  npsnOverride?: string
): Promise<TkaSessionsDateDoc> {
  guardReadOnlyFirestore('Simpan Daftar Sesi TKA');
  const activeNpsn = getActiveSchoolNpsn(npsnOverride || sessionsDoc.npsn);
  const payload: TkaSessionsDateDoc = {
    ...sessionsDoc,
    npsn: activeNpsn,
    updatedAt: new Date().toISOString(),
  };

  cacheTkaSessionsDoc(payload);

  if (isFirestoreQuotaPaused()) {
    return payload;
  }

  try {
    const docRef = doc(
      db,
      SCHOOLS_COLLECTION,
      activeNpsn,
      TKA_SESSIONS_SUBCOLLECTION,
      payload.dateKey
    );
    await setDoc(docRef, {
      ...stripUndefinedDeep(payload),
      serverUpdatedAt: serverTimestamp(),
    });
  } catch (err) {
    if (isQuotaExhaustedError(err)) {
      markFirestoreQuotaPaused(err);
      return payload;
    }
    console.error('Gagal menyimpan daftar sesi TKA ke Firestore:', err);
    throw err;
  }

  return payload;
}

export async function fetchTkaSessionsFromFirestore(
  dateKey: string,
  npsnOverride?: string
): Promise<TkaSessionsDateDoc | null> {
  const activeNpsn = getActiveSchoolNpsn(npsnOverride);
  try {
    const docRef = doc(
      db,
      SCHOOLS_COLLECTION,
      activeNpsn,
      TKA_SESSIONS_SUBCOLLECTION,
      dateKey
    );
    const snap = await getDoc(docRef);
    if (snap.exists()) {
      const data = snap.data() as TkaSessionsDateDoc;
      cacheTkaSessionsDoc(data);
      return data;
    }
  } catch (err) {
    console.warn('Gagal mengambil daftar sesi TKA dari Firestore:', err);
  }
  return getCachedTkaSessionsDoc(dateKey, activeNpsn);
}

export function subscribeToTkaSessionsByDate(
  dateKey: string,
  onUpdate: (sessionsDoc: TkaSessionsDateDoc | null) => void,
  npsnOverride?: string
): () => void {
  const activeNpsn = getActiveSchoolNpsn(npsnOverride);
  if (!dateKey || !/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
    onUpdate(null);
    return () => {};
  }

  const cached = getCachedTkaSessionsDoc(dateKey, activeNpsn);
  if (cached) {
    onUpdate(cached);
  }

  try {
    const docRef = doc(
      db,
      SCHOOLS_COLLECTION,
      activeNpsn,
      TKA_SESSIONS_SUBCOLLECTION,
      dateKey
    );
    return onSnapshot(
      docRef,
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as TkaSessionsDateDoc;
          cacheTkaSessionsDoc(data);
          onUpdate(data);
        } else {
          onUpdate(null);
        }
      },
      (err) => {
        console.warn('Listener sesi TKA error:', err);
      }
    );
  } catch (err) {
    console.warn('Gagal subscribe daftar sesi TKA:', err);
    return () => {};
  }
}
