import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, guardReadOnlyFirestore, isFirestoreQuotaPaused, isQuotaExhaustedError, markFirestoreQuotaPaused } from './firebase';
import { ActiveUser, CBTQuestion, Subject } from '../types';
import {
  getStoredAttendance,
  getStoredCBTResults,
  getStoredTKASubmissions,
} from './storage';
import { cleanRecordId, cleanSchoolNpsn } from './learningAdminFirestore';

export type SarahKategori =
  | 'RPP/Modul Ajar'
  | 'Bank Soal'
  | 'Materi Ajar'
  | 'Kebijakan Sekolah';

export interface SarahKnowledgeItem {
  id: string;
  judul: string;
  kategori: SarahKategori;
  kelas: string;
  mata_pelajaran: string;
  konten_ringkasan: string;
  sumber: string;
  disetujui_oleh: string;
  created_at?: Timestamp | Date | string | number | null;
}

export interface SarahStudentLogItem {
  id: string;
  studentId: string;
  studentName: string;
  nisn?: string;
  kelas: string;
  mata_pelajaran?: string;
  topik: string;
  pertanyaan: string;
  created_at?: Timestamp | Date | string | number | null;
}

export interface SarahMediaAjarContextDoc {
  id: string;
  judul: string;
  kelas: string;
  mapel: string;
  bab?: string;
  pertemuan?: string;
  guru_nama?: string;
}

export type SarahKnowledgeLinkTarget = 'all' | 'guru' | 'siswa';

export interface SarahKnowledgeLink {
  id: string;
  title: string;
  url: string;
  target: SarahKnowledgeLinkTarget;
  summary?: string;
  active: boolean;
  createdBy: string;
  createdAt?: string;
  updatedAt: string;
}

export interface SarahKnowledgeLinkRagItem {
  id: string;
  title: string;
  url: string;
  target: SarahKnowledgeLinkTarget;
  summary?: string;
}

export interface SarahConfigDoc {
  name: string;
  fullName: string;
  attribution: string;
  personaNote: string;
  studentGreetingStyle: string;
  teacherStyle: string;
  updatedAt?: any;
}

export type SarahChatRole = 'guru' | 'siswa';

export interface SarahChatSessionItem {
  id: string;
  user_id: string;
  role: SarahChatRole;
  judul_sesi: string;
  created_at?: Timestamp | Date | string | number | null;
  updated_at?: Timestamp | Date | string | number | null;
}

export interface SarahChatMessageDoc {
  id: string;
  sender: 'user' | 'sarah';
  text: string;
  timestamp?: Timestamp | Date | string | number | null;
}

export const SARAH_KB_COLLECTION = 'sarah_knowledge_base';
export const SARAH_STUDENT_LOGS_COLLECTION = 'sarah_student_logs';
export const SARAH_CHAT_SESSIONS_COLLECTION = 'sarah_chat_sessions';
export const SARAH_MAX_CHAT_SESSIONS = 20;
export const SARAH_MAX_CHAT_MESSAGES = 30;
export const MEDIA_AJAR_COLLECTION = 'media_ajar';
export const SARAH_CONFIG_DOC_PATH = 'sarah_config';

export const SARAH_ATTRIBUTION_TEXT =
  'SARAH — Sistem Asisten Adaptif, Ramah, Amanah & Humanis. Dipersembahkan dengan penuh kasih sayang untuk dunia pendidikan dan sebagai kenangan abadi bagi keluarga.';

export const DEFAULT_SARAH_CONFIG: SarahConfigDoc = {
  name: 'SARAH',
  fullName: 'Sistem Asisten Adaptif, Ramah, Amanah & Humanis',
  attribution: SARAH_ATTRIBUTION_TEXT,
  personaNote:
    'Berkepribadian lembut, sabar, santun, penuh kasih sayang, dan berjiwa welas asih seperti sosok seorang ibu yang membimbing anaknya dengan tulus dan membantu rekan guru dengan penuh keteladanan serta menanamkan nilai 7 Kebiasaan Anak Indonesia Hebat.',
  studentGreetingStyle:
    'Sapaan hangat seperti "Halo Nak...", "Hebat sekali pertanyaanmu...", "Mari kita pelajari pelan-pelan bersama SARAH...", tidak menghakimi, dan membimbing secara Sokratik.',
  teacherStyle:
    'Bahasa Indonesia sopan, suportif, empatik, dan terstruktur rapi sesuai Kurikulum Merdeka.',
};

export function subscribeToSarahConfig(
  onUpdate: (cfg: SarahConfigDoc) => void
): () => void {
  let cancelled = false;
  if (isFirestoreQuotaPaused()) {
    onUpdate(DEFAULT_SARAH_CONFIG);
    return () => {};
  }
  try {
    void getDoc(doc(db, 'settings', SARAH_CONFIG_DOC_PATH))
      .then((snap) => {
        if (cancelled) return;
        if (snap.exists()) {
          const data = snap.data() as Partial<SarahConfigDoc>;
          onUpdate({
            ...DEFAULT_SARAH_CONFIG,
            ...data,
          });
        } else {
          onUpdate(DEFAULT_SARAH_CONFIG);
        }
      })
      .catch((err) => {
        if (isQuotaExhaustedError(err)) markFirestoreQuotaPaused(err);
        if (!cancelled) onUpdate(DEFAULT_SARAH_CONFIG);
      });
  } catch {
    onUpdate(DEFAULT_SARAH_CONFIG);
  }
  return () => {
    cancelled = true;
  };
}

export async function syncSarahConfigToFirestore(
  partial?: Partial<SarahConfigDoc>,
  updatedBy?: string
): Promise<void> {
  guardReadOnlyFirestore('Sinkronisasi Konfigurasi SARAH');
  if (isFirestoreQuotaPaused()) return;
  try {
    const ref = doc(db, 'settings', SARAH_CONFIG_DOC_PATH);
    const existing = await getDoc(ref);
    if (!existing.exists() || partial) {
      await setDoc(
        ref,
        {
          ...DEFAULT_SARAH_CONFIG,
          ...(existing.exists() ? existing.data() : {}),
          ...(partial || {}),
          updatedBy: updatedBy || 'system',
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    }
  } catch (err) {
    if (isQuotaExhaustedError(err)) markFirestoreQuotaPaused(err);
    console.warn('Sync settings/sarah_config info:', err);
  }
}

export function resolveTimestampMillis(val: any): number {
  if (!val) return 0;
  if (typeof val === 'number') return val;
  if (typeof val === 'string') {
    const parsed = Date.parse(val);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  if (typeof val?.toMillis === 'function') return val.toMillis();
  if (typeof val?.seconds === 'number') return val.seconds * 1000;
  return 0;
}

export function formatSarahDateTime(val: any): string {
  const ms = resolveTimestampMillis(val);
  if (!ms) return '-';
  return new Date(ms).toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function subscribeToSarahKnowledgeBase(
  onUpdate: (items: SarahKnowledgeItem[]) => void,
  onError?: (err: any) => void
): () => void {
  let cancelled = false;
  if (isFirestoreQuotaPaused()) return () => {};
  try {
    void getDocs(collection(db, SARAH_KB_COLLECTION))
      .then((snap) => {
        if (cancelled) return;
        const list: SarahKnowledgeItem[] = [];
        snap.forEach((d) => {
          const data = d.data() as any;
          list.push({
            id: d.id,
            judul: String(data.judul || 'Tanpa Judul'),
            kategori: (data.kategori as SarahKategori) || 'Materi Ajar',
            kelas: String(data.kelas || 'Semua'),
            mata_pelajaran: String(data.mata_pelajaran || 'Umum'),
            konten_ringkasan: String(data.konten_ringkasan || ''),
            sumber: String(data.sumber || 'Kurasi Guru'),
            disetujui_oleh: String(data.disetujui_oleh || 'Guru'),
            created_at: data.created_at || null,
          });
        });
        list.sort(
          (a, b) => resolveTimestampMillis(b.created_at) - resolveTimestampMillis(a.created_at)
        );
        onUpdate(list);
      })
      .catch((err) => {
        if (isQuotaExhaustedError(err)) markFirestoreQuotaPaused(err);
        if (cancelled) return;
        console.warn('SARAH KB fetch warning:', err?.message);
        if (onError) onError(err);
      });
  } catch (err) {
    console.warn('Gagal memuat sarah_knowledge_base:', err);
  }
  return () => {
    cancelled = true;
  };
}

export async function addSarahKnowledgeItem(
  payload: Omit<SarahKnowledgeItem, 'id' | 'created_at'>
): Promise<string> {
  guardReadOnlyFirestore('Tambah Pengetahuan SARAH');
  if (isFirestoreQuotaPaused()) return '';
  const docId = `kb_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const cleanData = {
    id: docId,
    judul: payload.judul.trim().slice(0, 280),
    kategori: payload.kategori,
    kelas: (payload.kelas || 'Semua').trim().slice(0, 40),
    mata_pelajaran: (payload.mata_pelajaran || 'Umum').trim().slice(0, 120),
    konten_ringkasan: payload.konten_ringkasan.trim().slice(0, 38000),
    sumber: (payload.sumber || 'Asisten SARAH').trim().slice(0, 160),
    disetujui_oleh: (payload.disetujui_oleh || 'Guru').trim().slice(0, 120),
    created_at: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, SARAH_KB_COLLECTION, docId), cleanData);
  } catch (err) {
    if (isQuotaExhaustedError(err)) markFirestoreQuotaPaused(err);
    throw err;
  }
  return docId;
}

export async function deleteSarahKnowledgeItem(docId: string): Promise<void> {
  guardReadOnlyFirestore('Hapus Pengetahuan SARAH');
  if (isFirestoreQuotaPaused()) return;
  try {
    await deleteDoc(doc(db, SARAH_KB_COLLECTION, docId));
  } catch (err) {
    if (isQuotaExhaustedError(err)) markFirestoreQuotaPaused(err);
    throw err;
  }
}

export function subscribeToSarahStudentLogs(
  onUpdate: (logs: SarahStudentLogItem[]) => void,
  onError?: (err: any) => void
): () => void {
  let cancelled = false;
  if (isFirestoreQuotaPaused()) return () => {};
  try {
    void getDocs(collection(db, SARAH_STUDENT_LOGS_COLLECTION))
      .then((snap) => {
        if (cancelled) return;
        const list: SarahStudentLogItem[] = [];
        snap.forEach((d) => {
          const data = d.data() as any;
          list.push({
            id: d.id,
            studentId: String(data.studentId || ''),
            studentName: String(data.studentName || 'Siswa'),
            nisn: String(data.nisn || ''),
            kelas: String(data.kelas || '-'),
            mata_pelajaran: String(data.mata_pelajaran || 'Umum'),
            topik: String(data.topik || 'Diskusi Belajar'),
            pertanyaan: String(data.pertanyaan || ''),
            created_at: data.created_at || null,
          });
        });
        list.sort(
          (a, b) => resolveTimestampMillis(b.created_at) - resolveTimestampMillis(a.created_at)
        );
        onUpdate(list);
      })
      .catch((err) => {
        if (isQuotaExhaustedError(err)) markFirestoreQuotaPaused(err);
        if (cancelled) return;
        console.warn('SARAH student logs fetch warning:', err?.message);
        if (onError) onError(err);
      });
  } catch (err) {
    console.warn('Gagal memuat sarah_student_logs:', err);
  }
  return () => {
    cancelled = true;
  };
}

export async function logSarahStudentQuestion(
  entry: Omit<SarahStudentLogItem, 'id' | 'created_at'>
): Promise<void> {
  guardReadOnlyFirestore('Catat Log Pertanyaan SARAH');
  if (isFirestoreQuotaPaused()) return;
  try {
    const ref = await addDoc(collection(db, SARAH_STUDENT_LOGS_COLLECTION), {
      id: `log_${Date.now()}`,
      studentId: String(entry.studentId || 'anon').slice(0, 100),
      studentName: String(entry.studentName || 'Siswa').slice(0, 120),
      nisn: String(entry.nisn || '').slice(0, 40),
      kelas: String(entry.kelas || '-').slice(0, 40),
      mata_pelajaran: String(entry.mata_pelajaran || 'Umum').slice(0, 100),
      topik: String(entry.topik || 'Pertanyaan Belajar').slice(0, 180),
      pertanyaan: String(entry.pertanyaan || '').slice(0, 2800),
      created_at: serverTimestamp(),
    });
    await setDoc(doc(db, SARAH_STUDENT_LOGS_COLLECTION, ref.id), { id: ref.id }, { merge: true });
  } catch (err) {
    if (isQuotaExhaustedError(err)) markFirestoreQuotaPaused(err);
    console.warn('Gagal mencatat log pertanyaan siswa SARAH:', err);
  }
}

export function buildSarahChatUserId(
  activeUser: Pick<ActiveUser, 'role' | 'username' | 'name' | 'studentData'>,
  studentFallbackId?: string
): string {
  if (activeUser.role === 'siswa') {
    const raw =
      studentFallbackId ||
      activeUser.studentData?.id ||
      activeUser.studentData?.nisn ||
      activeUser.username ||
      activeUser.name ||
      'siswa';
    return `siswa_${String(raw).trim().toLowerCase().replace(/\s+/g, '_')}`.slice(0, 150);
  }
  const raw = activeUser.username || activeUser.name || activeUser.role;
  return `${activeUser.role}_${String(raw).trim().toLowerCase().replace(/\s+/g, '_')}`.slice(0, 150);
}

export function generateSarahSessionTitle(firstQuestion: string): string {
  const words = String(firstQuestion || '')
    .trim()
    .replace(/\s+/g, ' ')
    .split(' ')
    .filter(Boolean);
  if (words.length === 0) return 'Obrolan Baru bersama SARAH';
  const picked = words.slice(0, 6).join(' ');
  const suffix = words.length > 6 ? '...' : '';
  return `${picked}${suffix}`.slice(0, 160);
}

export async function loadUserSarahChatSessions(
  userId: string
): Promise<SarahChatSessionItem[]> {
  if (!userId) return [];
  const colRef = collection(db, SARAH_CHAT_SESSIONS_COLLECTION);

  let snap;
  try {
    const qOrdered = query(
      colRef,
      where('user_id', '==', userId),
      orderBy('updated_at', 'desc'),
      limit(SARAH_MAX_CHAT_SESSIONS)
    );
    snap = await getDocs(qOrdered);
  } catch (err: any) {
    const msg = String(err?.message || '').toLowerCase();
    if (err?.code === 'failed-precondition' || msg.includes('index')) {
      const qFallback = query(
        colRef,
        where('user_id', '==', userId),
        limit(SARAH_MAX_CHAT_SESSIONS)
      );
      snap = await getDocs(qFallback);
    } else {
      throw err;
    }
  }

  const sessions: SarahChatSessionItem[] = [];
  snap.forEach((d) => {
    const data = d.data() as any;
    sessions.push({
      id: d.id,
      user_id: String(data.user_id || userId),
      role: data.role === 'siswa' ? 'siswa' : 'guru',
      judul_sesi: String(data.judul_sesi || 'Percakapan SARAH'),
      created_at: data.created_at || null,
      updated_at: data.updated_at || data.created_at || null,
    });
  });

  sessions.sort(
    (a, b) =>
      resolveTimestampMillis(b.updated_at || b.created_at) -
      resolveTimestampMillis(a.updated_at || a.created_at)
  );

  return sessions.slice(0, SARAH_MAX_CHAT_SESSIONS);
}

export async function loadSarahSessionMessages(
  sessionId: string
): Promise<SarahChatMessageDoc[]> {
  if (!sessionId) return [];
  const msgsRef = collection(db, SARAH_CHAT_SESSIONS_COLLECTION, sessionId, 'messages');
  const qMsgs = query(msgsRef, orderBy('timestamp', 'desc'), limit(SARAH_MAX_CHAT_MESSAGES));
  const snap = await getDocs(qMsgs);
  const items: SarahChatMessageDoc[] = [];
  snap.forEach((d) => {
    const data = d.data() as any;
    items.push({
      id: d.id,
      sender: data.sender === 'user' ? 'user' : 'sarah',
      text: String(data.text || ''),
      timestamp: data.timestamp || null,
    });
  });
  return items.reverse();
}

export async function createSarahChatSession(params: {
  userId: string;
  role: SarahChatRole;
  firstQuestion: string;
}): Promise<SarahChatSessionItem> {
  guardReadOnlyFirestore('Buat Sesi Chat SARAH');
  const sessionId = `sess_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const judul_sesi = generateSarahSessionTitle(params.firstQuestion);
  if (!isFirestoreQuotaPaused()) {
    const ref = doc(db, SARAH_CHAT_SESSIONS_COLLECTION, sessionId);
    try {
      await setDoc(ref, {
        user_id: params.userId.slice(0, 160),
        role: params.role,
        judul_sesi,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      });
    } catch (err) {
      if (isQuotaExhaustedError(err)) markFirestoreQuotaPaused(err);
      else throw err;
    }
  }
  return {
    id: sessionId,
    user_id: params.userId,
    role: params.role,
    judul_sesi,
    created_at: Date.now(),
    updated_at: Date.now(),
  };
}

export async function appendSarahChatMessage(params: {
  sessionId: string;
  sender: 'user' | 'sarah';
  text: string;
}): Promise<string> {
  guardReadOnlyFirestore('Kirim Pesan Chat SARAH');
  const cleanText = String(params.text || '').trim().slice(0, 39000);
  if (!cleanText || isFirestoreQuotaPaused()) return '';
  try {
    const msgRef = await addDoc(
      collection(db, SARAH_CHAT_SESSIONS_COLLECTION, params.sessionId, 'messages'),
      {
        sender: params.sender,
        text: cleanText,
        timestamp: serverTimestamp(),
      }
    );
    await setDoc(
      doc(db, SARAH_CHAT_SESSIONS_COLLECTION, params.sessionId),
      { updated_at: serverTimestamp() },
      { merge: true }
    );
    return msgRef.id;
  } catch (err) {
    if (isQuotaExhaustedError(err)) {
      markFirestoreQuotaPaused(err);
      return '';
    }
    throw err;
  }
}

export async function deleteSarahChatSession(sessionId: string): Promise<void> {
  guardReadOnlyFirestore('Hapus Sesi Chat SARAH');
  if (!sessionId || isFirestoreQuotaPaused()) return;
  try {
    const msgsRef = collection(db, SARAH_CHAT_SESSIONS_COLLECTION, sessionId, 'messages');
    const snap = await getDocs(query(msgsRef, limit(100)));
    if (!snap.empty) {
      const batch = writeBatch(db);
      snap.forEach((d) => batch.delete(d.ref));
      await batch.commit();
    }
    await deleteDoc(doc(db, SARAH_CHAT_SESSIONS_COLLECTION, sessionId));
  } catch (err) {
    if (isQuotaExhaustedError(err)) {
      markFirestoreQuotaPaused(err);
      return;
    }
    throw err;
  }
}

export function subscribeToMediaAjarForSarah(
  onUpdate: (docs: SarahMediaAjarContextDoc[]) => void
): () => void {
  let cancelled = false;
  if (isFirestoreQuotaPaused()) return () => {};
  try {
    void getDocs(collection(db, MEDIA_AJAR_COLLECTION))
      .then((snap) => {
        if (cancelled) return;
        const list: SarahMediaAjarContextDoc[] = [];
        snap.forEach((d) => {
          const data = d.data() as any;
          list.push({
            id: d.id,
            judul: String(data.judul || ''),
            kelas: String(data.kelas || ''),
            mapel: String(data.mapel || ''),
            bab: String(data.bab || ''),
            pertemuan: String(data.pertemuan || ''),
            guru_nama: String(data.guru_nama || ''),
          });
        });
        onUpdate(list);
      })
      .catch((err) => {
        if (isQuotaExhaustedError(err)) markFirestoreQuotaPaused(err);
      });
  } catch {
    return () => {};
  }
  return () => {
    cancelled = true;
  };
}

function extractGradeDigit(raw?: string): string {
  const m = String(raw || '').match(/([1-6])/);
  return m ? m[1] : '';
}

export function retrieveSarahRagContext(params: {
  schoolName: string;
  kelas?: string;
  mapel?: string;
  queryText?: string;
  knowledgeDocs: SarahKnowledgeItem[];
  mediaAjarDocs: SarahMediaAjarContextDoc[];
  subjects?: Subject[];
  sarahConfig?: SarahConfigDoc;
  excludeBankSoal?: boolean;
  knowledgeLinks?: SarahKnowledgeLink[];
}) {
  const targetDigit = extractGradeDigit(params.kelas);
  const queryTokens = `${params.queryText || ''} ${params.mapel || ''}`
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w.length > 2);

  const scoreDoc = (text: string, docKelas?: string, docMapel?: string) => {
    let score = 0;
    const lower = text.toLowerCase();
    const dDigit = extractGradeDigit(docKelas);
    if (targetDigit && dDigit === targetDigit) score += 5;
    if (String(docKelas || '').toLowerCase() === 'semua') score += 2;
    if (
      params.mapel &&
      docMapel &&
      docMapel.toLowerCase().includes(params.mapel.toLowerCase())
    ) {
      score += 5;
    }
    queryTokens.forEach((tok) => {
      if (lower.includes(tok)) score += 3;
    });
    return score;
  };

  const eligibleKbDocs = params.excludeBankSoal
    ? params.knowledgeDocs.filter(
        (docItem) =>
          !String(docItem.kategori || '')
            .toLowerCase()
            .includes('bank soal')
      )
    : params.knowledgeDocs;

  const rankedKb = [...eligibleKbDocs]
    .map((docItem) => ({
      docItem,
      score: scoreDoc(
        `${docItem.judul} ${docItem.mata_pelajaran} ${docItem.konten_ringkasan}`,
        docItem.kelas,
        docItem.mata_pelajaran
      ),
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 6)
    .map((x) => ({
      judul: x.docItem.judul,
      kategori: x.docItem.kategori,
      kelas: x.docItem.kelas,
      mata_pelajaran: x.docItem.mata_pelajaran,
      konten_ringkasan: x.docItem.konten_ringkasan.slice(0, 1200),
      sumber: x.docItem.sumber,
    }));

  const rankedMedia = [...params.mediaAjarDocs]
    .map((m) => ({
      m,
      score: scoreDoc(`${m.judul} ${m.mapel} ${m.bab || ''}`, m.kelas, m.mapel),
    }))
    .filter((x) => !targetDigit || extractGradeDigit(x.m.kelas) === targetDigit || x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 8)
    .map((x) => ({
      judul: x.m.judul,
      kelas: x.m.kelas,
      mapel: x.m.mapel,
      bab: x.m.bab || '',
      pertemuan: x.m.pertemuan || '',
      guru_nama: x.m.guru_nama || '',
    }));

  const subjectsList = (params.subjects || []).slice(0, 12).map((s) => ({
    name: s.name,
    tp: Array.isArray(s.tujuanPembelajaran) ? s.tujuanPembelajaran.slice(0, 3).join('; ') : '',
  }));

  const rankedLinks = rankKnowledgeLinksForQuery(params.knowledgeLinks, params.queryText, params.mapel);

  return {
    schoolName: params.schoolName || 'SDN Rawa Badak Utara 21',
    activeClass: params.kelas || '',
    knowledgeDocs: rankedKb,
    mediaAjarDocs: rankedMedia,
    subjectsList,
    sarahConfig: params.sarahConfig
      ? { personaNote: params.sarahConfig.personaNote }
      : undefined,
    ...(rankedLinks.length > 0 ? { knowledgeLinks: rankedLinks } : {}),
  };
}

export type SarahSpeedMode = 'auto' | 'fast' | 'standard';
export const SARAH_SPEED_PREF_KEY = 'serbu21_sarah_speed_mode';

export function getSarahSpeedPreference(): SarahSpeedMode {
  if (typeof window === 'undefined') return 'auto';
  try {
    const raw = window.localStorage.getItem(SARAH_SPEED_PREF_KEY);
    if (raw === 'fast' || raw === 'standard' || raw === 'auto') {
      return raw;
    }
  } catch {
    // ignore storage errors
  }
  return 'auto';
}

export function setSarahSpeedPreference(mode: SarahSpeedMode): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SARAH_SPEED_PREF_KEY, mode);
  } catch {
    // ignore storage errors
  }
}

const LAZY_LIB_CACHE_TTL_MS = 1000 * 60 * 5;
let lazyLibraryBooksCache: {
  fetchedAt: number;
  items: Array<{ judul: string; kategori: string; kelas: string }>;
} | null = null;

async function getCachedPerpustakaanTitles(): Promise<
  Array<{ judul: string; kategori: string; kelas: string }>
> {
  if (
    lazyLibraryBooksCache &&
    Date.now() - lazyLibraryBooksCache.fetchedAt < LAZY_LIB_CACHE_TTL_MS
  ) {
    return lazyLibraryBooksCache.items;
  }
  try {
    const snap = await getDocs(query(collection(db, 'perpustakaan'), limit(15)));
    const items: Array<{ judul: string; kategori: string; kelas: string }> = [];
    snap.forEach((d) => {
      const data = d.data() as any;
      if (data?.judul) {
        items.push({
          judul: String(data.judul || '').slice(0, 120),
          kategori: String(data.kategori || 'Buku Bacaan').slice(0, 50),
          kelas: String(data.kelas || 'Semua').slice(0, 30),
        });
      }
    });
    lazyLibraryBooksCache = { fetchedAt: Date.now(), items };
    return items;
  } catch {
    return lazyLibraryBooksCache?.items || [];
  }
}

function buildLazyAttendanceSummary(kelas?: string): string {
  try {
    const map = getStoredAttendance();
    const values = Object.values(map || {});
    if (values.length === 0) return '';
    const dates = Array.from(new Set(values.map((v) => v.date).filter(Boolean))).sort();
    const latestDate = dates[dates.length - 1] || '';
    const latestRecords = latestDate ? values.filter((v) => v.date === latestDate) : values;
    const countStatus = (list: typeof values) => {
      let h = 0;
      let s = 0;
      let i = 0;
      let a = 0;
      list.forEach((r) => {
        if (r.status === 'H') h++;
        else if (r.status === 'S') s++;
        else if (r.status === 'I') i++;
        else if (r.status === 'A') a++;
      });
      return { h, s, i, a, total: list.length };
    };
    const latestStats = countStatus(latestRecords);
    const totalStats = countStatus(values);
    return `Rekap Presensi (${kelas || 'Semua Kelas'}): Tanggal terbaru ${latestDate || '-'} -> Hadir ${latestStats.h}, Sakit ${latestStats.s}, Izin ${latestStats.i}, Alfa ${latestStats.a} (dari ${latestStats.total} catatan). Total arsip tercatat: ${totalStats.total} entri (H:${totalStats.h}, S:${totalStats.s}, I:${totalStats.i}, A:${totalStats.a}).`;
  } catch {
    return '';
  }
}

function buildLazyExamSummary(kelas?: string): string {
  try {
    const cbtRes = getStoredCBTResults();
    const tkaSubs = getStoredTKASubmissions();
    const parts: string[] = [];
    if (cbtRes.length > 0) {
      const avgCbt = Math.round(
        cbtRes.reduce((acc, r) => acc + (Number(r.nilai ?? r.skor) || 0), 0) / cbtRes.length
      );
      const tuntasCbt = cbtRes.filter((r) => (Number(r.nilai ?? r.skor) || 0) >= 75).length;
      parts.push(
        `CBT (${kelas || 'Sekolah'}): ${cbtRes.length} hasil selesai, rata-rata ${avgCbt}, tuntas KKTP 75 sebanyak ${tuntasCbt} siswa.`
      );
    }
    if (tkaSubs.length > 0) {
      const avgTka = Math.round(
        tkaSubs.reduce((acc, r) => acc + (Number(r.skorTotal) || 0), 0) / tkaSubs.length
      );
      parts.push(
        `TKA Kelas 6: ${tkaSubs.length} submisi selesai, rata-rata skor ${avgTka}/100.`
      );
    }
    return parts.join(' ');
  } catch {
    return '';
  }
}

/**
 * Lazy Context Injection untuk Chat Interaktif SARAH:
 * Hanya menyuntikkan blok database (ujian/nilai, perpustakaan/media, absensi) bila prompt relevan.
 * Obrolan umum mengirim konteks identitas minimal agar token hemat & latensi cepat.
 */
export async function retrieveLazySarahRagContext(params: {
  schoolName: string;
  kelas?: string;
  mapel?: string;
  queryText?: string;
  knowledgeDocs: SarahKnowledgeItem[];
  mediaAjarDocs: SarahMediaAjarContextDoc[];
  subjects?: Subject[];
  sarahConfig?: SarahConfigDoc;
  excludeBankSoal?: boolean;
  knowledgeLinks?: SarahKnowledgeLink[];
}) {
  const q = String(params.queryText || '').trim();
  const needExam = /\b(nilai|ujian|cbt|tka|peringkat|rank|hots|hasil|skor|rekap|rapor|soalnya|soal|tuntas|kktp)\b/i.test(
    q
  );
  const needLibraryAndKb = /\b(buku|baca|perpustakaan|literasi|pustaka|media\s*ajar|ppt|modul|materi|rpp|lkpd|kurikulum|tp)\b/i.test(
    q
  );
  const needAttendance = /\b(absen|presensi|hadir|izin|sakit|alfa|alpa|statistik|kehadiran)\b/i.test(
    q
  );

  const rankedLinks = rankKnowledgeLinksForQuery(params.knowledgeLinks, params.queryText, params.mapel);

  if (!needExam && !needLibraryAndKb && !needAttendance) {
    return {
      schoolName: params.schoolName || 'SDN Rawa Badak Utara 21',
      activeClass: params.kelas || '',
      knowledgeDocs: [],
      mediaAjarDocs: [],
      subjectsList: [],
      sarahConfig: params.sarahConfig
        ? { personaNote: params.sarahConfig.personaNote }
        : undefined,
      ...(rankedLinks.length > 0 ? { knowledgeLinks: rankedLinks } : {}),
    };
  }

  const fullRag = retrieveSarahRagContext(params);
  const libraryBooks = needLibraryAndKb ? await getCachedPerpustakaanTitles() : undefined;
  const attendanceSummary = needAttendance ? buildLazyAttendanceSummary(params.kelas) : undefined;
  const examSummary = needExam && !params.excludeBankSoal ? buildLazyExamSummary(params.kelas) : undefined;

  return {
    schoolName: fullRag.schoolName,
    activeClass: fullRag.activeClass,
    knowledgeDocs: needLibraryAndKb || needExam ? fullRag.knowledgeDocs : [],
    mediaAjarDocs: needLibraryAndKb ? fullRag.mediaAjarDocs : [],
    subjectsList: needLibraryAndKb || needExam ? fullRag.subjectsList : [],
    sarahConfig: fullRag.sarahConfig,
    ...(rankedLinks.length > 0 ? { knowledgeLinks: rankedLinks } : {}),
    ...(libraryBooks && libraryBooks.length > 0 ? { libraryBooks } : {}),
    ...(attendanceSummary ? { attendanceSummary } : {}),
    ...(examSummary ? { examSummary } : {}),
  };
}

export interface SarahCbtGeneratedResponse {
  mode: 'cbt_generator';
  ringkasan: string;
  questions: CBTQuestion[];
}

export interface SarahTextGeneratedResponse {
  mode: string;
  text: string;
  model?: string;
}

export interface SarahImageGeneratedResponse {
  mode: 'image_generator';
  title: string;
  caption: string;
  styleTag: string;
  gaya: string;
  rasio: string;
  width: number;
  height: number;
  svgCode: string;
}

export interface SarahIllustrationAsset extends SarahImageGeneratedResponse {
  id: string;
  svgDataUrl: string;
  pngDataUrl?: string;
  createdAt: number;
}

export function svgToDataUrl(svgCode: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgCode)}`;
}

export async function rasterizeSvgToPngDataUrl(
  svgCode: string,
  width = 800,
  height = 600
): Promise<string> {
  const dataUrl = svgToDataUrl(svgCode);
  return await new Promise<string>((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const scale = 2;
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(320, width * scale);
        canvas.height = Math.max(240, height * scale);
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve('');
          return;
        }
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/png'));
      } catch {
        resolve('');
      }
    };
    img.onerror = () => resolve('');
    img.src = dataUrl;
  });
}

const SARAH_AI_MAX_CONCURRENT = 3;
let sarahAiInFlightCount = 0;
const sarahAiWaitQueue: Array<() => void> = [];
const sarahMemoryCache = new Map<string, { value: any; cachedAt: number }>();
const SARAH_CACHE_LOCAL_PREFIX = 'serbu21_sarah_ai_cache_';
const SARAH_CACHE_TTL_MS = 1000 * 60 * 45; // 45 menit untuk ulasan soal / analisis

export type SarahAnalysisPhase =
  | 'idle'
  | 'cache_check'
  | 'queued'
  | 'analyzing'
  | 'cached_hit'
  | 'done'
  | 'cancelled'
  | 'error';

export interface CallSarahAiOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
  cacheKey?: string;
  bypassCache?: boolean;
  validateCached?: (cached: any) => boolean;
  onStatusChange?: (statusText: string) => void;
  onPhaseChange?: (phase: SarahAnalysisPhase, statusText: string) => void;
  onChunk?: (partialText: string) => void;
}

function fnv1aHexFallback(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

/**
 * Menghasilkan hash deterministik dari pasangan (id_ujian, nisn)
 * untuk Result Caching hasil analisis SARAH di sisi klien.
 */
export async function computeSarahResultCacheHash(
  idUjian: string,
  nisn: string,
  extraScope: string = ''
): Promise<string> {
  const normExam = String(idUjian || '').trim().toLowerCase();
  const normNisn = String(nisn || '').trim().toLowerCase();
  const normScope = String(extraScope || '').trim().toLowerCase();
  const raw = `${normExam}::${normNisn}${normScope ? `::${normScope}` : ''}`;

  try {
    if (typeof window !== 'undefined' && window.crypto?.subtle) {
      const encoded = new TextEncoder().encode(raw);
      const digest = await window.crypto.subtle.digest('SHA-256', encoded);
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('')
        .slice(0, 32);
    }
  } catch {
    // Fallback ke FNV-1a jika subtle crypto tidak tersedia
  }
  return fnv1aHexFallback(raw);
}

function readSarahResponseCache<T>(cacheKey?: string): T | null {
  if (!cacheKey) return null;
  const now = Date.now();
  const mem = sarahMemoryCache.get(cacheKey);
  if (mem && now - mem.cachedAt < SARAH_CACHE_TTL_MS) {
    return mem.value as T;
  }
  if (typeof window !== 'undefined') {
    try {
      const raw = window.localStorage.getItem(`${SARAH_CACHE_LOCAL_PREFIX}${cacheKey}`);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && now - Number(parsed.cachedAt || 0) < SARAH_CACHE_TTL_MS && parsed.value) {
          sarahMemoryCache.set(cacheKey, parsed);
          return parsed.value as T;
        }
      }
    } catch {
      // ignore storage errors
    }
  }
  return null;
}

function writeSarahResponseCache(cacheKey: string | undefined, value: any): void {
  if (!cacheKey || !value) return;
  const entry = { value, cachedAt: Date.now() };
  sarahMemoryCache.set(cacheKey, entry);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(`${SARAH_CACHE_LOCAL_PREFIX}${cacheKey}`, JSON.stringify(entry));
    } catch {
      // ignore quota error
    }
  }
}

async function acquireSarahQueueSlot(
  signal?: AbortSignal,
  onStatusChange?: (statusText: string) => void,
  onPhaseChange?: (phase: SarahAnalysisPhase, statusText: string) => void
): Promise<void> {
  if (signal?.aborted) {
    throw new DOMException('Permintaan dibatalkan.', 'AbortError');
  }
  if (sarahAiInFlightCount < SARAH_AI_MAX_CONCURRENT) {
    sarahAiInFlightCount += 1;
    return;
  }
  await new Promise<void>((resolve, reject) => {
    const position = sarahAiWaitQueue.length + 1;
    const waitMsg = `Menunggu antrean layanan SARAH (#${position})...`;
    onStatusChange?.(waitMsg);
    onPhaseChange?.('queued', waitMsg);
    const wake = () => {
      if (signal) signal.removeEventListener('abort', onAbort);
      sarahAiInFlightCount += 1;
      resolve();
    };
    const onAbort = () => {
      const idx = sarahAiWaitQueue.indexOf(wake);
      if (idx >= 0) sarahAiWaitQueue.splice(idx, 1);
      reject(new DOMException('Permintaan dibatalkan oleh pengguna.', 'AbortError'));
    };
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
    sarahAiWaitQueue.push(wake);
  });
}

function releaseSarahQueueSlot(): void {
  sarahAiInFlightCount = Math.max(0, sarahAiInFlightCount - 1);
  const next = sarahAiWaitQueue.shift();
  if (next) {
    next();
  }
}

function buildClientLocalSarahFallback(payload: Record<string, any>): any {
  const mode = payload?.mode || 'general_chat';
  const prompt = String(payload?.message || payload?.prompt || payload?.topik || '').toLowerCase();
  
  let fallbackText = "Halo! Saat ini kuota layanan AI online sedang mencapai batas sementara (429 Quota / Rate Limit). SARAH siap membantu Anda menggunakan basis data lokal sekolah:\n\n";
  if (mode === 'modul_ajar' || prompt.includes('modul ajar') || prompt.includes('rpp')) {
    fallbackText += "### 📚 Panduan Modul Ajar Kurikulum Merdeka\n- **Identitas**: SDN Rawa Badak Utara 21\n- **Kegiatan**: Pendahuluan, Inti (Bermakna & Menyenangkan), Penutup (Refleksi 7 Kebiasaan Anak Indonesia Hebat).";
  } else if (mode === 'lkpd_generator' || prompt.includes('lkpd')) {
    fallbackText += "### 📝 Template LKPD Siap Cetak\n- Kop Identitas Siswa\n- Cerita Pemantik\n- Langkah Kerja Bertahap\n- Kolom Aktivitas & Refleksi Perasaanku.";
  } else if (mode === 'cbt_generator' || prompt.includes('cbt') || prompt.includes('soal')) {
    fallbackText += "### 💻 Bank Soal & CBT\n- Sistem mendukung 6 tipe soal (PG, Isian, Uraian, dll) dengan penilaian otomatis dan kunci jawaban amanah.";
  } else {
    fallbackText += "Silakan akses menu Kurikulum, CBT, e-Rapor, maupun Absensi Barcode di dashboard SERBU 21. Coba kirim ulang pesan Anda sebentar lagi.";
  }

  return {
    mode,
    text: fallbackText,
    model: 'local-fallback-client',
    fromCache: false,
  };
}

export async function callSarahAiEndpoint<T = SarahTextGeneratedResponse>(
  payload: Record<string, any>,
  options: CallSarahAiOptions = {}
): Promise<T & { fromCache?: boolean }> {
  const {
    signal,
    timeoutMs = 38000,
    cacheKey,
    bypassCache = false,
    validateCached,
    onStatusChange,
    onPhaseChange,
  } = options;

  if (cacheKey && !bypassCache) {
    onPhaseChange?.('cache_check', 'Memeriksa Result Cache (id_ujian, nisn)...');
    const cached = readSarahResponseCache<T>(cacheKey);
    if (cached && (!validateCached || validateCached(cached))) {
      onPhaseChange?.('cached_hit', 'Hasil analisis dimuat instan dari Result Cache.');
      return {
        ...cached,
        fromCache: true,
      };
    }
  }

  await acquireSarahQueueSlot(signal, onStatusChange, onPhaseChange);
  try {
    const maxAttempts = 3;
    const retryDelaysMs = [1500, 3000];
    let lastErr: Error | null = null;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      if (signal?.aborted) {
        throw new DOMException('Permintaan ke SARAH dibatalkan.', 'AbortError');
      }
      if (attempt > 0) {
        const waitMs = retryDelaysMs[attempt - 1] || 1500;
        const retryMsg = 'Menghubungkan ulang ke SARAH AI secara otomatis...';
        onStatusChange?.(retryMsg);
        onPhaseChange?.('analyzing', retryMsg);
        await new Promise((resolve) => setTimeout(resolve, waitMs));
        if (signal?.aborted) {
          throw new DOMException('Permintaan ke SARAH dibatalkan.', 'AbortError');
        }
      }

      const controller = new AbortController();
      let timedOut = false;
      const timer = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, timeoutMs);

      const forwardAbort = () => controller.abort();
      if (signal) {
        signal.addEventListener('abort', forwardAbort, { once: true });
      }

      try {
        const analyzeMsg = 'SARAH sedang merangkai jawaban...';
        onStatusChange?.(analyzeMsg);
        onPhaseChange?.('analyzing', analyzeMsg);

        const response = await fetch('/.netlify/functions/sarah-ai', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(payload),
          signal: controller.signal,
        });

        let data: any = null;
        try {
          data = await response.json();
        } catch {
          data = null;
        }

        if (response.status === 429 || (data && (String(data?.error || '').toLowerCase().includes('429') || String(data?.error || '').toLowerCase().includes('quota')))) {
          return buildClientLocalSarahFallback(payload) as any;
        }

        if (response.ok) {
          writeSarahResponseCache(cacheKey, data);
          onPhaseChange?.(
            data?.fromCache ? 'cached_hit' : 'done',
            data?.fromCache
              ? 'Hasil analisis dimuat dari Result Cache server.'
              : 'Analisis SARAH selesai.'
          );
          return data as T & { fromCache?: boolean };
        }

        const errMsg = sanitizeSarahErrorMessage(
          data?.error || `Permintaan ke layanan SARAH gagal (HTTP ${response.status}).`
        );
        const isTransientHttp = [429, 502, 503, 504].includes(response.status);
        lastErr = new Error(errMsg);

        if (!isTransientHttp || attempt === maxAttempts - 1) {
          throw lastErr;
        }
      } catch (err: any) {
        const errStr = String(err?.message || '').toLowerCase();
        if (errStr.includes('429') || errStr.includes('quota') || errStr.includes('resource_exhausted')) {
          return buildClientLocalSarahFallback(payload) as any;
        }
        if (timedOut) {
          lastErr = new Error(
            'Koneksi ke layanan SARAH AI sedang padat sehingga waktu tunggu habis. Silakan coba kirim ulang sebentar lagi.'
          );
          if (attempt === maxAttempts - 1) throw lastErr;
        } else if (err?.name === 'AbortError' || signal?.aborted) {
          onPhaseChange?.('cancelled', 'Proses analisis SARAH dibatalkan.');
          throw new DOMException('Permintaan ke SARAH dibatalkan.', 'AbortError');
        } else {
          const isNetworkError = err instanceof TypeError;
          const msgLower = String(err?.message || '').toLowerCase();
          const isRetryable =
            isNetworkError ||
            msgLower.includes('padat') ||
            msgLower.includes('antrean') ||
            msgLower.includes('kendala koneksi') ||
            msgLower.includes('waktu tunggu');
          lastErr = new Error(
            sanitizeSarahErrorMessage(
              err instanceof Error ? err.message : 'Gagal terhubung ke layanan SARAH.'
            )
          );
          if (!isRetryable || attempt === maxAttempts - 1) {
            throw lastErr;
          }
        }
      } finally {
        clearTimeout(timer);
        if (signal) {
          signal.removeEventListener('abort', forwardAbort);
        }
      }
    }

    throw lastErr || new Error('Layanan SARAH AI sedang mengalami kendala koneksi sementara.');
  } finally {
    releaseSarahQueueSlot();
  }
}

/**
 * Mengonsumsi endpoint streaming NDJSON (`/api/sarah-ai-stream`) agar jawaban tampil kata demi kata,
 * lalu fallback transparan ke `callSarahAiEndpoint` bila server statis/Netlify tidak menyediakan stream.
 */
export async function callSarahAiStreamEndpoint(
  payload: Record<string, any>,
  options: CallSarahAiOptions = {}
): Promise<SarahTextGeneratedResponse & { fromCache?: boolean }> {
  const {
    signal,
    timeoutMs = 40000,
    onStatusChange,
    onPhaseChange,
    onChunk,
  } = options;

  await acquireSarahQueueSlot(signal, onStatusChange, onPhaseChange);
  const maxStreamAttempts = 3;
  const streamRetryDelaysMs = [1500, 3000];
  let fallbackToStandard = false;
  let lastStreamErr: Error | null = null;

  try {
    for (let attempt = 0; attempt < maxStreamAttempts; attempt++) {
      if (signal?.aborted) {
        throw new DOMException('Permintaan ke SARAH dibatalkan.', 'AbortError');
      }
      if (attempt > 0) {
        const waitMs = streamRetryDelaysMs[attempt - 1] || 1500;
        onStatusChange?.('Menyambungkan ulang ke SARAH AI secara otomatis...');
        onPhaseChange?.('analyzing', 'Menyambungkan ulang ke SARAH AI secara otomatis...');
        await new Promise((resolve) => setTimeout(resolve, waitMs));
        if (signal?.aborted) {
          throw new DOMException('Permintaan ke SARAH dibatalkan.', 'AbortError');
        }
      }

      const controller = new AbortController();
      let timedOut = false;
      let receivedAnyStreamChunk = false;
      const timer = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, timeoutMs);

      const forwardAbort = () => controller.abort();
      if (signal) {
        signal.addEventListener('abort', forwardAbort, { once: true });
      }

      try {
        onStatusChange?.('SARAH sedang mulai mengetik jawaban...');
        onPhaseChange?.('analyzing', 'SARAH sedang mulai mengetik jawaban...');

        const response = await fetch('/api/sarah-ai-stream', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(payload),
          signal: controller.signal,
        });

        if (response.status === 429) {
          const fallback = buildClientLocalSarahFallback(payload);
          if (onChunk) onChunk(fallback.text);
          onPhaseChange?.('done', 'Selesai.');
          return fallback;
        }

        if (response.status === 404 || response.status === 405 || !response.body) {
          fallbackToStandard = true;
          break;
        }

        if (!response.ok) {
          let data: any = null;
          try {
            data = await response.json();
          } catch {
            data = null;
          }
          const isTransientHttp = [429, 502, 503, 504].includes(response.status);
          lastStreamErr = new Error(
            sanitizeSarahErrorMessage(
              data?.error || `Permintaan ke layanan SARAH gagal (HTTP ${response.status}).`
            )
          );
          if (!isTransientHttp || attempt === maxStreamAttempts - 1) {
            throw lastStreamErr;
          }
          continue;
        }

        const contentType = (response.headers.get('content-type') || '').toLowerCase();
        if (contentType.includes('application/json') && !contentType.includes('ndjson')) {
          const json = await response.json();
          if (json?.text && onChunk) {
            onChunk(json.text);
          }
          onPhaseChange?.('done', 'Selesai.');
          return {
            mode: json?.mode || payload.mode || 'general_chat',
            text: json?.text || '',
            model: json?.model,
            fromCache: Boolean(json?.fromCache),
          };
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder('utf-8');
        let buffer = '';
        let accumulated = '';
        let resolvedModel = '';
        let resolvedMode = payload.mode || 'general_chat';

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() ?? '';

          for (const rawLine of lines) {
            const line = rawLine.trim();
            if (!line) continue;
            let evt: any;
            try {
              evt = JSON.parse(line);
            } catch {
              continue;
            }
            if (evt?.type === 'chunk' && typeof evt.text === 'string') {
              receivedAnyStreamChunk = true;
              accumulated += evt.text;
              onChunk?.(accumulated);
            } else if (evt?.type === 'done') {
              if (typeof evt.text === 'string' && evt.text.length >= accumulated.length) {
                accumulated = evt.text;
              }
              resolvedModel = evt.model || resolvedModel;
              resolvedMode = evt.mode || resolvedMode;
            } else if (evt?.type === 'error') {
              throw new Error(sanitizeSarahErrorMessage(evt.error || 'Gagal streaming SARAH AI.'));
            }
          }
        }

        if (buffer.trim()) {
          try {
            const evt = JSON.parse(buffer.trim());
            if (evt?.type === 'done' && typeof evt.text === 'string') {
              accumulated = evt.text;
              resolvedModel = evt.model || resolvedModel;
            } else if (evt?.type === 'error') {
              throw new Error(sanitizeSarahErrorMessage(evt.error));
            }
          } catch {
            // ignore incomplete tail
          }
        }

        onPhaseChange?.('done', 'Selesai.');
        return {
          mode: resolvedMode,
          text: accumulated,
          model: resolvedModel || undefined,
          fromCache: false,
        };
      } catch (err: any) {
        if (timedOut) {
          lastStreamErr = new Error(
            'Koneksi ke layanan SARAH AI sedang padat sehingga waktu tunggu habis. Silakan coba kirim ulang sebentar lagi.'
          );
          if (receivedAnyStreamChunk || attempt === maxStreamAttempts - 1) {
            throw lastStreamErr;
          }
        } else if (err?.name === 'AbortError' || signal?.aborted) {
          onPhaseChange?.('cancelled', 'Proses SARAH dibatalkan.');
          throw new DOMException('Permintaan ke SARAH dibatalkan.', 'AbortError');
        } else {
          const msgLower = String(err?.message || '').toLowerCase();
          const isRetryable =
            !receivedAnyStreamChunk &&
            (err instanceof TypeError ||
              msgLower.includes('padat') ||
              msgLower.includes('antrean') ||
              msgLower.includes('kendala koneksi') ||
              msgLower.includes('disinkronkan') ||
              msgLower.includes('waktu tunggu'));
          lastStreamErr = err instanceof Error ? err : new Error(sanitizeSarahErrorMessage(err));
          if (!isRetryable || attempt === maxStreamAttempts - 1) {
            throw lastStreamErr;
          }
        }
      } finally {
        clearTimeout(timer);
        if (signal) {
          signal.removeEventListener('abort', forwardAbort);
        }
      }
    }
  } finally {
    releaseSarahQueueSlot();
  }

  if (fallbackToStandard) {
    const res = await callSarahAiEndpoint<SarahTextGeneratedResponse>(payload, {
      ...options,
      timeoutMs,
    });
    if (res.text && onChunk) {
      onChunk(res.text);
    }
    return res;
  }

  throw lastStreamErr || new Error('Layanan SARAH AI sedang mengalami kendala koneksi sementara.');
}

export function sanitizeSarahErrorMessage(rawMessage?: unknown): string {
  const raw =
    typeof rawMessage === 'string'
      ? rawMessage.trim()
      : rawMessage instanceof Error
      ? String(rawMessage.message || '').trim()
      : '';

  if (!raw) {
    return 'Koneksi ke layanan SARAH AI sedang mengalami gangguan sementara. Silakan coba kirim ulang ya.';
  }

  const lower = raw.toLowerCase();

  // Pertahankan pesan domain aplikasi yang memang sudah ramah berbahasa Indonesia
  if (lower.includes('belum menyelesaikan ujiannya')) {
    return raw;
  }

  if (
    lower.includes('no longer available') ||
    lower.includes('not available to new users') ||
    lower.includes('update your code to use') ||
    lower.includes('models/') ||
    lower.includes('gemini-') ||
    lower.includes('model not found') ||
    lower.includes('deprecated')
  ) {
    return 'Layanan model SARAH AI sedang disinkronkan atau beralih ke jalur cadangan sementara. Silakan coba kirim ulang sebentar lagi.';
  }

  if (
    lower.includes('timeout') ||
    lower.includes('timed out') ||
    lower.includes('batas waktu') ||
    lower.includes('504')
  ) {
    return 'Koneksi ke layanan SARAH AI sedang padat sehingga waktu tunggu habis. Silakan coba kirim ulang sebentar lagi.';
  }

  if (
    lower.includes('resource_exhausted') ||
    lower.includes('quota') ||
    lower.includes('429') ||
    lower.includes('batas penggunaan') ||
    lower.includes('batas antrean')
  ) {
    return 'Antrean permintaan ke layanan SARAH AI sedang penuh sementara. Silakan tunggu sejenak lalu coba kirim ulang.';
  }

  if (
    lower.includes('overloaded') ||
    lower.includes('high demand') ||
    lower.includes('unavailable') ||
    lower.includes('503')
  ) {
    return 'Server layanan SARAH AI sedang padat sementara. Silakan coba kirim ulang beberapa detik lagi.';
  }

  if (
    lower.includes('api_key') ||
    lower.includes('api key') ||
    lower.includes('permission_denied') ||
    lower.includes('unauthenticated') ||
    lower.includes('settings > secrets') ||
    lower.includes('secrets') ||
    lower.includes('401') ||
    lower.includes('403')
  ) {
    return 'Konfigurasi akses layanan SARAH AI di server sedang perlu diperiksa pada panel Settings > Secrets. Silakan coba beberapa saat lagi.';
  }

  if (
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('network request failed') ||
    lower.includes('fetch failed') ||
    lower.includes('econn') ||
    lower.includes('http ') ||
    raw.startsWith('{') ||
    raw.includes('{"error"') ||
    raw.length > 180
  ) {
    return 'Koneksi ke server SARAH AI sedang mengalami kendala sementara. Silakan coba kirim ulang sebentar lagi.';
  }

  return raw;
}

export function formatFriendlySarahChatError(
  rawError: unknown,
  audience: 'endi' | 'guru' | 'siswa'
): string {
  const cleanDetail = sanitizeSarahErrorMessage(rawError);
  const lower = cleanDetail.toLowerCase();

  if (lower.includes('belum menyelesaikan ujiannya')) {
    return `🔒 ${cleanDetail}`;
  }

  const isBusyOrTimeout =
    lower.includes('padat') ||
    lower.includes('waktu tunggu') ||
    lower.includes('antrean') ||
    lower.includes('penuh');

  if (audience === 'endi') {
    if (isBusyOrTimeout) {
      return 'Maaf ya Mas Endi, layanan SARAH sedang sedikit padat dan butuh waktu sebentar. Mas silakan tekan tombol Coba Kirim Ulang di bawah ya 😊';
    }
    if (lower.includes('secrets') || lower.includes('settings > secrets')) {
      return 'Maaf ya Mas Endi, kunci API Gemini di server belum aktif atau perlu dipilih pada menu Settings > Secrets. Mas silakan cek menu Secrets ya 😊';
    }
    if (lower.includes('model') || lower.includes('konfigurasi')) {
      return 'Maaf ya Mas Endi, sambungan ke server SARAH AI sedang disinkronkan sementara. Mas boleh klik tombol Coba Kirim Ulang beberapa saat lagi ya 😊';
    }
    return 'Maaf ya Mas Endi, SARAH mengalami kendala koneksi sebentar saat menjawab pesan Mas. Yuk klik tombol Coba Kirim Ulang di bawah ya 😊';
  }

  if (audience === 'siswa') {
    if (isBusyOrTimeout) {
      return 'Maaf ya Nak, teman-teman sedang ramai bertanya sehingga SARAH perlu antre sebentar. Yuk klik tombol Coba Kirim Ulang di bawah ya! 😊';
    }
    return 'Maaf ya Nak, SARAH sedang mengalami kendala koneksi sebentar. Yuk tekan tombol Coba Kirim Ulang di bawah ya! 😊';
  }

  if (isBusyOrTimeout) {
    return 'Mohon maaf Bapak/Ibu, antrean layanan SARAH AI sedang padat sementara. Silakan klik tombol Coba Kirim Ulang beberapa detik lagi.';
  }
  return 'Mohon maaf Bapak/Ibu, koneksi ke layanan SARAH AI sedang mengalami kendala sementara. Silakan klik tombol Coba Kirim Ulang beberapa saat lagi.';
}

const activeAnalysisControllers = new Map<string, AbortController>();

export function cancelSarahAnalysisQueueGroup(queueGroupKey: string): void {
  const existing = activeAnalysisControllers.get(queueGroupKey);
  if (existing) {
    existing.abort();
    activeAnalysisControllers.delete(queueGroupKey);
  }
}

/**
 * Sistem Antrean (Queue) berbasis AbortController khusus modul analisis SARAH
 * dengan Result Caching berdasarkan hash SHA-256 dari (id_ujian, nisn).
 */
export async function enqueueSarahAnalysisRequest<T = SarahTextGeneratedResponse>(params: {
  queueGroupKey: string;
  idUjian: string;
  nisn: string;
  cacheScope?: string;
  payload: Record<string, any>;
  bypassCache?: boolean;
  validateCached?: (cached: T) => boolean;
  timeoutMs?: number;
  externalController?: AbortController;
  onPhaseChange?: (phase: SarahAnalysisPhase, statusText: string) => void;
}): Promise<T & { fromCache?: boolean; resultCacheHash: string }> {
  const resultCacheHash = await computeSarahResultCacheHash(
    params.idUjian,
    params.nisn,
    params.cacheScope || ''
  );

  // Batalkan antrean sebelumnya pada grup analisis yang sama agar tidak terjadi tabrakan / wait response menumpuk
  cancelSarahAnalysisQueueGroup(params.queueGroupKey);

  const controller = params.externalController || new AbortController();
  activeAnalysisControllers.set(params.queueGroupKey, controller);

  try {
    const res = await callSarahAiEndpoint<T>(
      {
        ...params.payload,
        params: {
          ...(params.payload.params || {}),
          id_ujian: params.idUjian,
          nisn: params.nisn,
          resultCacheHash,
        },
      },
      {
        signal: controller.signal,
        timeoutMs: params.timeoutMs ?? 28000,
        cacheKey: resultCacheHash,
        bypassCache: params.bypassCache,
        validateCached: params.validateCached,
        onPhaseChange: params.onPhaseChange,
      }
    );

    return {
      ...res,
      resultCacheHash,
    };
  } finally {
    if (activeAnalysisControllers.get(params.queueGroupKey) === controller) {
      activeAnalysisControllers.delete(params.queueGroupKey);
    }
  }
}

function escapeHtmlForDoc(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function isTableSeparatorLine(line: string): boolean {
  return /^\|?(\s*:?-{2,}:?\s*\|)+\s*:?-{2,}:?\s*\|?$/.test(line.trim());
}

function parseTableCellsLine(rowLine: string): string[] {
  return rowLine
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => c.trim());
}

function markdownToPrintableHtml(md: string): string {
  const lines = md.split(/\r?\n/);
  const out: string[] = [];
  let inList = false;
  let i = 0;

  const closeList = () => {
    if (inList) {
      out.push('</ul>');
      inList = false;
    }
  };

  const formatInline = (text: string) =>
    escapeHtmlForDoc(text)
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/\*(.+?)\*/g, '<em>$1</em>');

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();
    if (!trimmed) {
      closeList();
      i++;
      continue;
    }

    if (
      trimmed.includes('|') &&
      i + 1 < lines.length &&
      isTableSeparatorLine(lines[i + 1])
    ) {
      closeList();
      const headers = parseTableCellsLine(trimmed);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().includes('|') && lines[i].trim() !== '') {
        rows.push(parseTableCellsLine(lines[i]));
        i++;
      }
      out.push('<table><thead><tr>');
      headers.forEach((h) => out.push(`<th>${formatInline(h)}</th>`));
      out.push('</tr></thead><tbody>');
      rows.forEach((r) => {
        out.push('<tr>');
        headers.forEach((_, cIdx) => out.push(`<td>${formatInline(r[cIdx] || '')}</td>`));
        out.push('</tr>');
      });
      out.push('</tbody></table>');
      continue;
    }

    if (trimmed.startsWith('### ')) {
      closeList();
      out.push(`<h3>${formatInline(trimmed.slice(4))}</h3>`);
    } else if (trimmed.startsWith('## ')) {
      closeList();
      out.push(`<h2>${formatInline(trimmed.slice(3))}</h2>`);
    } else if (trimmed.startsWith('# ')) {
      closeList();
      out.push(`<h1>${formatInline(trimmed.slice(2))}</h1>`);
    } else if (trimmed === '---' || trimmed === '***') {
      closeList();
      out.push('<hr />');
    } else if (/^[-*•]\s+/.test(trimmed)) {
      if (!inList) {
        out.push('<ul>');
        inList = true;
      }
      out.push(`<li>${formatInline(trimmed.replace(/^[-*•]\s+/, ''))}</li>`);
    } else if (/^\d+\.\s+/.test(trimmed)) {
      closeList();
      out.push(`<p><strong>${formatInline(trimmed)}</strong></p>`);
    } else {
      closeList();
      out.push(`<p>${formatInline(trimmed)}</p>`);
    }
    i++;
  }
  closeList();
  return out.join('\n');
}

export function exportSarahToWordDoc(params: {
  title: string;
  subtitle?: string;
  markdownContent: string;
  schoolName?: string;
  author?: string;
  illustration?: {
    title: string;
    caption?: string;
    pngDataUrl?: string;
    svgDataUrl?: string;
  } | null;
}) {
  const bodyHtml = markdownToPrintableHtml(params.markdownContent);
  const safeImgSrc =
    params.illustration?.pngDataUrl &&
    params.illustration.pngDataUrl.startsWith('data:image/png;base64,')
      ? params.illustration.pngDataUrl
      : '';
  const illustrationHtml = safeImgSrc
    ? `<div class="illustration-box">
        <img src="${safeImgSrc}" alt="${escapeHtmlForDoc(params.illustration?.title || 'Ilustrasi Pembelajaran')}" style="max-width: 520px; width: 100%; height: auto; border-radius: 10px; border: 1px solid #e2e8f0;" />
        ${
          params.illustration?.caption
            ? `<div class="illustration-caption"><strong>${escapeHtmlForDoc(params.illustration.title)}</strong> — ${escapeHtmlForDoc(params.illustration.caption)}</div>`
            : ''
        }
      </div>`
    : '';

  const fullHtml = `<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office"
      xmlns:w="urn:schemas-microsoft-com:office:word"
      xmlns="http://www.w3.org/TR/REC-html40">
<head>
<meta charset="utf-8">
<title>${escapeHtmlForDoc(params.title)}</title>
<style>
  body { font-family: Calibri, Arial, sans-serif; font-size: 11pt; line-height: 1.5; color: #1e293b; }
  h1 { font-size: 16pt; color: #be123c; border-bottom: 2px solid #be123c; padding-bottom: 6px; }
  h2 { font-size: 13pt; color: #0f172a; margin-top: 14px; }
  h3 { font-size: 11.5pt; color: #334155; margin-top: 10px; }
  p { margin: 5px 0; }
  ul { margin: 4px 0 8px 18px; }
  li { margin: 3px 0; }
  table { width: 100%; border-collapse: collapse; margin: 10px 0; }
  th, td { border: 1px solid #94a3b8; padding: 6px 8px; text-align: left; vertical-align: top; font-size: 10.5pt; }
  th { background-color: #f1f5f9; font-weight: bold; }
  .meta { font-size: 9.5pt; color: #475569; margin-bottom: 14px; border-bottom: 1px solid #cbd5e1; padding-bottom: 8px; }
  .illustration-box { text-align: center; margin: 12px 0 16px 0; padding: 10px; background: #fff8f9; border: 1px solid #fecdd3; border-radius: 8px; }
  .illustration-caption { font-size: 9.5pt; color: #475569; margin-top: 6px; }
</style>
</head>
<body>
  <h1>${escapeHtmlForDoc(params.title)}</h1>
  <div class="meta">
    <div><strong>Sekolah:</strong> ${escapeHtmlForDoc(params.schoolName || 'SDN Rawa Badak Utara 21')}</div>
    ${params.subtitle ? `<div><strong>Keterangan:</strong> ${escapeHtmlForDoc(params.subtitle)}</div>` : ''}
    ${params.author ? `<div><strong>Disusun oleh:</strong> ${escapeHtmlForDoc(params.author)}</div>` : ''}
  </div>
  ${illustrationHtml}
  ${bodyHtml}
</body>
</html>`;

  const blob = new Blob(['\ufeff', fullHtml], { type: 'application/msword' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const safeName = params.title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 60);
  a.href = url;
  a.download = `${safeName || 'dokumen_sarah'}.doc`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ============================================================================
// BASIS PENGETAHUAN LINK SUMBER INFORMASI (schools/{npsn}/sarah_knowledge_links)
// ============================================================================

const sarahKnowledgeLinksSessionCache = new Map<string, SarahKnowledgeLink[]>();

function sanitizeKnowledgeLinkTarget(raw?: string): SarahKnowledgeLinkTarget {
  if (raw === 'guru' || raw === 'siswa' || raw === 'all') return raw;
  return 'all';
}

function normalizeHttpUrl(rawUrl: string): string {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed.slice(0, 2000);
  if (/^[a-z0-9.-]+\.[a-z]{2,}(\/.*)?$/i.test(trimmed)) {
    return `https://${trimmed}`.slice(0, 2000);
  }
  return trimmed.slice(0, 2000);
}

export function isValidPublicHttpUrl(rawUrl: string): boolean {
  const candidate = normalizeHttpUrl(rawUrl);
  try {
    const parsed = new URL(candidate);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function mapDocToSarahKnowledgeLink(docId: string, d: any): SarahKnowledgeLink {
  return {
    id: String(d?.id || docId),
    title: String(d?.title || 'Sumber Informasi Sekolah').slice(0, 300),
    url: String(d?.url || '').slice(0, 2000),
    target: sanitizeKnowledgeLinkTarget(d?.target),
    summary: typeof d?.summary === 'string' ? d.summary.slice(0, 4000) : '',
    active: d?.active !== false,
    createdBy: String(d?.createdBy || 'Admin').slice(0, 160),
    createdAt: typeof d?.createdAt === 'string' ? d.createdAt : undefined,
    updatedAt: String(d?.updatedAt || new Date().toISOString()),
  };
}

function sortKnowledgeLinksDesc(list: SarahKnowledgeLink[]): SarahKnowledgeLink[] {
  return [...list].sort((a, b) =>
    String(b.updatedAt || b.createdAt || '').localeCompare(
      String(a.updatedAt || a.createdAt || '')
    )
  );
}

export function filterActiveKnowledgeLinksByRole(
  links: SarahKnowledgeLink[],
  role: 'guru' | 'siswa'
): SarahKnowledgeLink[] {
  return (links || []).filter(
    (item) => item.active && (item.target === 'all' || item.target === role)
  );
}

export function rankKnowledgeLinksForQuery(
  links?: SarahKnowledgeLink[],
  queryText?: string,
  mapel?: string
): SarahKnowledgeLinkRagItem[] {
  if (!Array.isArray(links) || links.length === 0) return [];
  const activeOnly = links.filter((l) => l.active && l.url);
  if (activeOnly.length === 0) return [];

  const tokens = `${queryText || ''} ${mapel || ''}`
    .toLowerCase()
    .split(/\s+/)
    .filter((t) => t.length > 2);

  return [...activeOnly]
    .map((item) => {
      const hay = `${item.title} ${item.summary || ''} ${item.url}`.toLowerCase();
      let score = 0;
      tokens.forEach((tok) => {
        if (hay.includes(tok)) score += 3;
      });
      return { item, score };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 18)
    .map(({ item }) => ({
      id: item.id,
      title: item.title.slice(0, 250),
      url: item.url.slice(0, 1500),
      target: item.target,
      ...(item.summary ? { summary: item.summary.slice(0, 1200) } : {}),
    }));
}

export function invalidateSarahKnowledgeLinksCache(npsn?: string): void {
  if (!npsn) {
    sarahKnowledgeLinksSessionCache.clear();
    return;
  }
  sarahKnowledgeLinksSessionCache.delete(cleanSchoolNpsn(npsn));
}

export async function loadActiveSarahKnowledgeLinksCached(
  npsn: string | undefined,
  role: 'guru' | 'siswa',
  forceRefresh = false
): Promise<SarahKnowledgeLink[]> {
  const cleanNpsn = cleanSchoolNpsn(npsn);
  if (!forceRefresh && sarahKnowledgeLinksSessionCache.has(cleanNpsn)) {
    const cached = sarahKnowledgeLinksSessionCache.get(cleanNpsn) || [];
    return filterActiveKnowledgeLinksByRole(cached, role);
  }

  try {
    const snap = await getDocs(
      collection(db, 'schools', cleanNpsn, 'sarah_knowledge_links')
    );
    const items: SarahKnowledgeLink[] = [];
    snap.forEach((d) => {
      items.push(mapDocToSarahKnowledgeLink(d.id, d.data()));
    });
    const sorted = sortKnowledgeLinksDesc(items);
    sarahKnowledgeLinksSessionCache.set(cleanNpsn, sorted);
    return filterActiveKnowledgeLinksByRole(sorted, role);
  } catch {
    const fallback = sarahKnowledgeLinksSessionCache.get(cleanNpsn) || [];
    return filterActiveKnowledgeLinksByRole(fallback, role);
  }
}

export function subscribeToSarahKnowledgeLinks(
  npsn: string | undefined,
  onUpdate: (items: SarahKnowledgeLink[]) => void,
  onError?: (err: Error) => void
): () => void {
  const cleanNpsn = cleanSchoolNpsn(npsn);
  let cancelled = false;
  if (isFirestoreQuotaPaused()) {
    const fallback = sarahKnowledgeLinksSessionCache.get(cleanNpsn) || [];
    if (fallback.length > 0) onUpdate(fallback);
    return () => {};
  }
  void getDocs(collection(db, 'schools', cleanNpsn, 'sarah_knowledge_links'))
    .then((snap) => {
      if (cancelled) return;
      const items: SarahKnowledgeLink[] = [];
      snap.forEach((d) => {
        items.push(mapDocToSarahKnowledgeLink(d.id, d.data()));
      });
      const sorted = sortKnowledgeLinksDesc(items);
      sarahKnowledgeLinksSessionCache.set(cleanNpsn, sorted);
      onUpdate(sorted);
    })
    .catch((err) => {
      if (isQuotaExhaustedError(err)) markFirestoreQuotaPaused(err);
      if (!cancelled && onError) onError(err as Error);
    });
  return () => {
    cancelled = true;
  };
}

export async function saveSarahKnowledgeLink(
  npsn: string | undefined,
  input: {
    id?: string;
    title: string;
    url: string;
    target: SarahKnowledgeLinkTarget;
    summary?: string;
    active?: boolean;
    createdBy: string;
    createdAt?: string;
  }
): Promise<SarahKnowledgeLink> {
  guardReadOnlyFirestore('Simpan Tautan Pengetahuan SARAH');
  const cleanNpsn = cleanSchoolNpsn(npsn);
  const id = cleanRecordId(
    input.id || `skl_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`
  );
  const normalizedUrl = normalizeHttpUrl(input.url);
  if (!isValidPublicHttpUrl(normalizedUrl)) {
    throw new Error('URL sumber tidak valid. Gunakan format https://... atau http://...');
  }

  const nowIso = new Date().toISOString();
  const payload: SarahKnowledgeLink = {
    id,
    title: String(input.title || '').trim().slice(0, 300),
    url: normalizedUrl,
    target: sanitizeKnowledgeLinkTarget(input.target),
    summary: String(input.summary || '').trim().slice(0, 4000),
    active: input.active !== false,
    createdBy: String(input.createdBy || 'Admin').trim().slice(0, 160),
    createdAt: input.createdAt || nowIso,
    updatedAt: nowIso,
  };

  if (!payload.title) {
    throw new Error('Judul / Topik Sumber wajib diisi.');
  }

  if (!isFirestoreQuotaPaused()) {
    try {
      await setDoc(
        doc(db, 'schools', cleanNpsn, 'sarah_knowledge_links', id),
        payload,
        { merge: true }
      );
    } catch (err) {
      if (isQuotaExhaustedError(err)) markFirestoreQuotaPaused(err);
      else throw err;
    }
  }

  const prev = sarahKnowledgeLinksSessionCache.get(cleanNpsn) || [];
  const next = sortKnowledgeLinksDesc([
    payload,
    ...prev.filter((item) => item.id !== id),
  ]);
  sarahKnowledgeLinksSessionCache.set(cleanNpsn, next);
  return payload;
}

export async function toggleSarahKnowledgeLinkActive(
  npsn: string | undefined,
  linkId: string,
  nextActive: boolean
): Promise<void> {
  guardReadOnlyFirestore('Ubah Status Tautan SARAH');
  const cleanNpsn = cleanSchoolNpsn(npsn);
  const id = cleanRecordId(linkId);
  const updatedAt = new Date().toISOString();
  if (!isFirestoreQuotaPaused()) {
    try {
      await setDoc(
        doc(db, 'schools', cleanNpsn, 'sarah_knowledge_links', id),
        { active: Boolean(nextActive), updatedAt },
        { merge: true }
      );
    } catch (err) {
      if (isQuotaExhaustedError(err)) markFirestoreQuotaPaused(err);
      else throw err;
    }
  }

  const prev = sarahKnowledgeLinksSessionCache.get(cleanNpsn);
  if (prev) {
    sarahKnowledgeLinksSessionCache.set(
      cleanNpsn,
      prev.map((item) =>
        item.id === id ? { ...item, active: Boolean(nextActive), updatedAt } : item
      )
    );
  }
}

export async function deleteSarahKnowledgeLink(
  npsn: string | undefined,
  linkId: string
): Promise<void> {
  guardReadOnlyFirestore('Hapus Tautan Pengetahuan SARAH');
  const cleanNpsn = cleanSchoolNpsn(npsn);
  const id = cleanRecordId(linkId);
  if (!isFirestoreQuotaPaused()) {
    try {
      await deleteDoc(doc(db, 'schools', cleanNpsn, 'sarah_knowledge_links', id));
    } catch (err) {
      if (isQuotaExhaustedError(err)) markFirestoreQuotaPaused(err);
      else throw err;
    }
  }

  const prev = sarahKnowledgeLinksSessionCache.get(cleanNpsn);
  if (prev) {
    sarahKnowledgeLinksSessionCache.set(
      cleanNpsn,
      prev.filter((item) => item.id !== id)
    );
  }
}

function normalizeUrlForComparison(rawUrl: string): string {
  return String(rawUrl || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .replace(/[)\].,;!?'"`>]+$/g, '')
    .replace(/\/+$/, '');
}

export function extractMatchedKnowledgeLinksFromText(
  replyText: string,
  links: SarahKnowledgeLink[]
): SarahKnowledgeLink[] {
  if (!replyText || !Array.isArray(links) || links.length === 0) return [];
  const textLower = replyText.toLowerCase();
  const urlMatchesInText = replyText.match(/https?:\/\/[^\s)\]>"'`]+/gi) || [];
  const normalizedReplyUrls = new Set(
    urlMatchesInText.map((u) => normalizeUrlForComparison(u)).filter(Boolean)
  );

  const matched: SarahKnowledgeLink[] = [];
  const seenUrl = new Set<string>();

  for (const link of links) {
    if (!link?.url) continue;
    const normLink = normalizeUrlForComparison(link.url);
    if (!normLink || seenUrl.has(normLink)) continue;

    const exactOrSubMatch =
      normalizedReplyUrls.has(normLink) ||
      textLower.includes(link.url.toLowerCase().replace(/\/+$/, '')) ||
      Array.from(normalizedReplyUrls).some(
        (found) => found.startsWith(normLink) || normLink.startsWith(found)
      );

    if (exactOrSubMatch) {
      seenUrl.add(normLink);
      matched.push(link);
    }
  }

  return matched;
}
