import { Student } from '../types';

export type AttendanceEventType = 'datang' | 'pulang';
export type CheckInVoiceOutcome = 'on_time' | 'late' | 'already_recorded';
export type AttendanceToneType = 'success' | 'error' | 'duplicate';

export interface VoiceGreetingResult {
  spoken: boolean;
  message: string;
  reason:
    | 'spoken'
    | 'checkout_silent'
    | 'already_recorded_muted'
    | 'cooldown'
    | 'muted'
    | 'unsupported'
    | 'no_id_voice'
    | 'blocked_or_error';
}

const VOICE_COOLDOWN_MS = 4500; // Minimum 4 seconds per student & eventType
const COOLDOWN_PRUNE_AFTER_MS = 60_000;
const MAX_COOLDOWN_ENTRIES = 250;
const LATE_CUTOFF_MINUTES = 7 * 60; // 07:00 WIB

// Single shared AudioContext & bounded cooldown map across the entire session
let sharedAudioCtx: AudioContext | null = null;
let audioUnlocked = false;
let greetingVariantCounter = 0;
const voiceCooldownMap = new Map<string, number>();

function getAudioContextClass(): typeof AudioContext | null {
  if (typeof window === 'undefined') return null;
  return (
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext ||
    null
  );
}

function getOrCreateSharedAudioContext(): AudioContext | null {
  try {
    const Ctx = getAudioContextClass();
    if (!Ctx) return null;
    if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
      sharedAudioCtx = new Ctx();
    }
    if (sharedAudioCtx.state === 'suspended') {
      void sharedAudioCtx.resume().catch(() => {
        // Ignore browser autoplay rejection silently
      });
    }
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

/**
 * Installs lightweight { once: true } listeners to silently unlock AudioContext & speechSynthesis
 * on the user's first interaction without accumulating duplicate listeners on navigation.
 */
export function installAudioUnlockListeners(): () => void {
  if (typeof window === 'undefined' || audioUnlocked) {
    return () => {};
  }

  let cleaned = false;
  const unlock = () => {
    if (cleaned) return;
    cleaned = true;
    audioUnlocked = true;
    try {
      const ctx = getOrCreateSharedAudioContext();
      if (ctx && ctx.state === 'suspended') {
        void ctx.resume().catch(() => {});
      }
      if ('speechSynthesis' in window) {
        // Warm up voice registry silently
        window.speechSynthesis.getVoices();
      }
    } catch {
      // Never block interaction
    }
    window.removeEventListener('pointerdown', unlock);
    window.removeEventListener('keydown', unlock);
  };

  window.addEventListener('pointerdown', unlock, { once: true, passive: true });
  window.addEventListener('keydown', unlock, { once: true, passive: true });

  return () => {
    cleaned = true;
    window.removeEventListener('pointerdown', unlock);
    window.removeEventListener('keydown', unlock);
  };
}

/**
 * Plays a lightweight Web Audio oscillator chime using the single reused AudioContext instance.
 */
export function playAttendanceTone(
  type: AttendanceToneType = 'success',
  soundEnabled: boolean = true
): void {
  if (!soundEnabled) return;
  try {
    const audioCtx = getOrCreateSharedAudioContext();
    if (!audioCtx) return;

    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    const now = audioCtx.currentTime;

    if (type === 'success') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(880, now);
      osc.frequency.exponentialRampToValueAtTime(1760, now + 0.12);
      gain.gain.setValueAtTime(0.24, now);
      gain.gain.linearRampToValueAtTime(0.01, now + 0.22);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.onended = () => {
        try {
          osc.disconnect();
          gain.disconnect();
        } catch {
          // Ignore disconnect errors
        }
      };
      osc.start(now);
      osc.stop(now + 0.22);
    } else if (type === 'duplicate') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(660, now);
      osc.frequency.setValueAtTime(520, now + 0.14);
      gain.gain.setValueAtTime(0.22, now);
      gain.gain.linearRampToValueAtTime(0.01, now + 0.3);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.onended = () => {
        try {
          osc.disconnect();
          gain.disconnect();
        } catch {
          // Ignore disconnect errors
        }
      };
      osc.start(now);
      osc.stop(now + 0.3);
    } else {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(320, now);
      osc.frequency.setValueAtTime(220, now + 0.15);
      gain.gain.setValueAtTime(0.2, now);
      gain.gain.linearRampToValueAtTime(0.01, now + 0.35);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.onended = () => {
        try {
          osc.disconnect();
          gain.disconnect();
        } catch {
          // Ignore disconnect errors
        }
      };
      osc.start(now);
      osc.stop(now + 0.35);
    }
  } catch {
    // Audio autoplay / WebAudio unavailability handled silently
  }
}

/**
 * Normalizes student religion (reads both `religion` and `agama`, case-insensitive)
 * and returns the inclusive Indonesian religious opening greeting.
 */
export function getReligiousGreeting(
  student: Partial<Student> & { religion?: string | null }
): string {
  const raw = String(student.religion ?? student.agama ?? '')
    .trim()
    .toLowerCase();

  if (!raw) return '';
  if (raw === 'islam' || raw === 'muslim' || raw.includes('islam')) {
    return 'Assalamualaikum';
  }
  if (
    raw === 'kristen' ||
    raw === 'protestan' ||
    raw === 'kristen protestan' ||
    raw === 'katolik' ||
    raw === 'kristen katolik' ||
    raw.includes('kristen') ||
    raw.includes('protestan') ||
    raw.includes('katolik')
  ) {
    return 'Salam sejahtera';
  }
  if (raw === 'hindu' || raw.includes('hindu')) {
    return 'Om Swastiastu';
  }
  if (raw === 'buddha' || raw === 'budha' || raw.includes('buddh') || raw.includes('budha')) {
    return 'Namo Buddhaya';
  }
  if (raw === 'konghucu' || raw === 'khonghucu' || raw.includes('konghu') || raw.includes('khonghu')) {
    return 'Salam kebajikan';
  }
  return '';
}

/**
 * Returns automatic Indonesian time-of-day greeting based on local hour:
 * - 05:00–10:59 -> Selamat pagi
 * - 11:00–14:59 -> Selamat siang
 * - 15:00–17:59 -> Selamat sore
 * - Other hours -> Selamat malam
 */
export function getTimeOfDayGreeting(now: Date = new Date()): string {
  const hour = now.getHours();
  if (hour >= 5 && hour < 11) return 'Selamat pagi';
  if (hour >= 11 && hour < 15) return 'Selamat siang';
  if (hour >= 15 && hour < 18) return 'Selamat sore';
  return 'Selamat malam';
}

/**
 * Checks whether check-in time exceeds 07:00 WIB (420 minutes).
 */
export function isArrivalLate(timeStr?: string, cutoffMinutes: number = LATE_CUTOFF_MINUTES): boolean {
  if (!timeStr) {
    const now = new Date();
    return now.getHours() * 60 + now.getMinutes() > cutoffMinutes;
  }
  const match = String(timeStr).match(/(\d{1,2})[:.](\d{2})/);
  if (!match) return false;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (!Number.isFinite(h) || !Number.isFinite(m) || h < 0 || h > 23 || m < 0 || m > 59) {
    return false;
  }
  return h * 60 + m > cutoffMinutes;
}

const ON_TIME_CLOSINGS = [
  'Absen datang berhasil. Semangat belajar hari ini!',
  'Kehadiranmu sudah tercatat. Selamat belajar dan tetap ceria!',
  'Terima kasih sudah datang tepat waktu. Semoga harimu menyenangkan!',
  'Absen datang berhasil dicatat. Yuk, raih prestasi terbaik hari ini!',
];

const LATE_CLOSINGS = [
  'Absen datang tercatat terlambat, silakan segera menuju kelas ya.',
  'Kehadiranmu tercatat terlambat hari ini, yuk segera masuk ke kelas.',
  'Absen datang berhasil dicatat walau sedikit terlambat, mari langsung menuju kelas.',
];

/**
 * Selects the warmest, most natural Indonesian voice available on the device.
 * Prioritizes voices labeled Natural, Neural, Online, or Enhanced in id-ID,
 * then falls back to any Indonesian voice.
 */
export function pickBestIndonesianVoice(
  voices: SpeechSynthesisVoice[]
): { selected: SpeechSynthesisVoice | null; hasIndonesian: boolean } {
  if (!Array.isArray(voices) || voices.length === 0) {
    return { selected: null, hasIndonesian: false };
  }

  const idVoices = voices.filter((v) => {
    const lang = String(v.lang || '').trim().toLowerCase().replace('_', '-');
    return lang === 'id-id' || lang.startsWith('id-') || lang === 'id';
  });

  if (idVoices.length === 0) {
    return { selected: null, hasIndonesian: false };
  }

  const priorityKeywords = ['natural', 'neural', 'online', 'enhanced', 'google bahasa indonesia'];
  for (const keyword of priorityKeywords) {
    const match = idVoices.find((v) =>
      String(v.name || '').toLowerCase().includes(keyword)
    );
    if (match) {
      return { selected: match, hasIndonesian: true };
    }
  }

  const exactIdId = idVoices.find(
    (v) => String(v.lang || '').trim().toLowerCase().replace('_', '-') === 'id-id'
  );
  return { selected: exactIdId || idVoices[0], hasIndonesian: true };
}

/**
 * Builds the localized, warm, and inclusive Check-In (Absen Datang) speech greeting
 * with natural punctuation pauses and varied encouraging sentences.
 */
export function buildCheckInGreetingText(params: {
  student: Partial<Student> & { religion?: string | null };
  outcome: CheckInVoiceOutcome;
  now?: Date;
  variantIndex?: number;
}): string {
  const { student, outcome, now = new Date(), variantIndex } = params;
  const studentName = String(student.nama || 'Ananda').trim();

  if (outcome === 'already_recorded') {
    return `Siswa sudah absen datang hari ini — ${studentName}`;
  }

  const religiousGreeting = getReligiousGreeting(student);
  const timeGreeting = getTimeOfDayGreeting(now);
  const idx =
    typeof variantIndex === 'number'
      ? Math.abs(variantIndex)
      : greetingVariantCounter++;

  const closing =
    outcome === 'late'
      ? LATE_CLOSINGS[idx % LATE_CLOSINGS.length]
      : ON_TIME_CLOSINGS[idx % ON_TIME_CLOSINGS.length];

  if (religiousGreeting) {
    return `${religiousGreeting}, ${timeGreeting}, ${studentName}. ${closing}`;
  }

  return `${timeGreeting}, ${studentName}. ${closing}`;
}

function pruneCooldownMap(nowMs: number): void {
  if (voiceCooldownMap.size === 0) return;
  for (const [key, timestamp] of voiceCooldownMap.entries()) {
    if (nowMs - timestamp > COOLDOWN_PRUNE_AFTER_MS) {
      voiceCooldownMap.delete(key);
    }
  }
  while (voiceCooldownMap.size > MAX_COOLDOWN_ENTRIES) {
    const oldestKey = voiceCooldownMap.keys().next().value;
    if (!oldestKey) break;
    voiceCooldownMap.delete(oldestKey);
  }
}

/**
 * Speaks a warm, inclusive Check-In (Absen Datang) greeting using Web Speech API.
 * - Strictly silent on 'pulang' (Absen Pulang)
 * - Strictly muted when outcome === 'already_recorded' (only returns display text)
 * - Protected by >= 4s per-student cooldown & isolated try/catch
 * - Prioritizes Natural/Neural/Online/Enhanced id-ID voices with natural rate/pitch
 */
export function triggerCheckInVoiceGreeting(params: {
  student: Partial<Student> & { id?: string; religion?: string | null };
  eventType: AttendanceEventType;
  outcome: CheckInVoiceOutcome;
  alreadyRecorded?: boolean;
  soundEnabled: boolean;
  now?: Date;
  onFallbackNotice?: (
    message: string,
    reason: VoiceGreetingResult['reason']
  ) => void;
}): VoiceGreetingResult {
  const {
    student,
    eventType,
    outcome,
    alreadyRecorded,
    soundEnabled,
    now = new Date(),
    onFallbackNotice,
  } = params;

  // Rule 1: Strictly silent on Absen Pulang
  if (eventType !== 'datang') {
    return { spoken: false, message: '', reason: 'checkout_silent' };
  }

  // Rule 2: Mute voice & chime automatically when student is already recorded today
  if (alreadyRecorded || outcome === 'already_recorded') {
    const noticeMsg = buildCheckInGreetingText({
      student,
      outcome: 'already_recorded',
      now,
    });
    return {
      spoken: false,
      message: noticeMsg,
      reason: 'already_recorded_muted',
    };
  }

  const nowMs = Date.now();
  pruneCooldownMap(nowMs);

  const studentKeyId = String(student.id || student.nama || 'unknown').trim();
  const cooldownKey = `${studentKeyId}_${eventType}`;
  const lastSpokenAt = voiceCooldownMap.get(cooldownKey) || 0;

  const message = buildCheckInGreetingText({ student, outcome, now });

  if (nowMs - lastSpokenAt < VOICE_COOLDOWN_MS) {
    return { spoken: false, message, reason: 'cooldown' };
  }

  voiceCooldownMap.set(cooldownKey, nowMs);

  if (!soundEnabled) {
    try {
      onFallbackNotice?.(message, 'muted');
    } catch {
      // Ignore callback error
    }
    return { spoken: false, message, reason: 'muted' };
  }

  try {
    if (
      typeof window === 'undefined' ||
      !('speechSynthesis' in window) ||
      typeof SpeechSynthesisUtterance === 'undefined'
    ) {
      onFallbackNotice?.(message, 'unsupported');
      return { spoken: false, message, reason: 'unsupported' };
    }

    const synth = window.speechSynthesis;
    const voices = synth.getVoices?.() || [];
    const { selected: bestVoice, hasIndonesian } = pickBestIndonesianVoice(voices);

    const utterance = new SpeechSynthesisUtterance(message);
    utterance.lang = bestVoice?.lang || 'id-ID';
    if (bestVoice) {
      utterance.voice = bestVoice;
    }
    // Natural, warm, friendly tempo & pitch
    utterance.rate = 0.96;
    utterance.pitch = 1.04;
    utterance.onerror = () => {
      try {
        onFallbackNotice?.(message, 'blocked_or_error');
      } catch {
        // Ignore callback error
      }
    };

    synth.cancel();
    synth.speak(utterance);

    if (voices.length > 0 && !hasIndonesian) {
      try {
        onFallbackNotice?.(message, 'no_id_voice');
      } catch {
        // Ignore callback error
      }
      return { spoken: true, message, reason: 'no_id_voice' };
    }

    return { spoken: true, message, reason: 'spoken' };
  } catch {
    try {
      onFallbackNotice?.(message, 'blocked_or_error');
    } catch {
      // Ignore callback error
    }
    return { spoken: false, message, reason: 'blocked_or_error' };
  }
}
