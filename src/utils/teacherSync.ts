import { SchoolProfile, Teacher } from '../types';

export interface ResolvedKepsek {
  nama: string;
  nip: string;
  status: 'PNS' | 'PPPK' | 'KKI' | 'Honor';
}

export function findKepalaSekolahInTeachers(teachers: Teacher[]): Teacher | undefined {
  return teachers.find(
    (t) => (t.penugasan || '').trim().toLowerCase() === 'kepala sekolah'
  );
}

export function resolveKepalaSekolah(
  teachers: Teacher[] = [],
  profile?: SchoolProfile
): ResolvedKepsek {
  const kepsekTeacher = findKepalaSekolahInTeachers(teachers);
  if (kepsekTeacher) {
    return {
      nama: kepsekTeacher.nama || '-',
      nip: kepsekTeacher.nip || '-',
      status: kepsekTeacher.statusPegawai || 'PNS',
    };
  }
  return {
    nama: profile?.kepalaSekolah?.nama || '-',
    nip: profile?.kepalaSekolah?.nip || '-',
    status: profile?.kepalaSekolah?.status || 'PNS',
  };
}

export type TeacherCategory = 'pendidik' | 'tendik';

export function getTeacherCategory(penugasan?: string): TeacherCategory {
  const p = (penugasan || '').trim().toLowerCase();
  if (
    p.includes('tata usaha') ||
    p === 'tu' ||
    /\btu\b/.test(p) ||
    p.includes('penjaga') ||
    p.includes('pustakawan') ||
    p.includes('perpustakaan') ||
    p.includes('kebersihan') ||
    p.includes('laboran') ||
    p.includes('operator') ||
    p.includes('administrasi') ||
    p.includes('keamanan') ||
    p.includes('satpam')
  ) {
    return 'tendik';
  }
  return 'pendidik';
}

export interface ParsedTmtInfo {
  timestamp: number | null;
  iso: string;
  display: string;
}

/**
 * Mengurai & menormalkan nilai TMT (Terhitung Mulai Tanggal) dari berbagai format baku:
 * - YYYY-MM-DD (misal: 2022-01-01)
 * - DD/MM/YYYY (misal: 01/03/2019)
 * - DD-MM-YYYY (misal: 01-03-2019)
 * - Serial tanggal Excel (misal: 43525)
 */
export function parseTmtDateInfo(raw?: string | number | null): ParsedTmtInfo {
  if (raw === null || raw === undefined) {
    return { timestamp: null, iso: '', display: '-' };
  }

  // Serial tanggal angka Excel (1900 epoch)
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 1000 && raw < 100000) {
    const excelEpochMs = Date.UTC(1899, 11, 30);
    const ms = excelEpochMs + Math.round(raw) * 86400000;
    const d = new Date(ms);
    if (!Number.isNaN(d.getTime())) {
      const y = d.getUTCFullYear();
      const m = String(d.getUTCMonth() + 1).padStart(2, '0');
      const day = String(d.getUTCDate()).padStart(2, '0');
      return {
        timestamp: Date.UTC(y, d.getUTCMonth(), d.getUTCDate()),
        iso: `${y}-${m}-${day}`,
        display: `${day}-${m}-${y}`,
      };
    }
  }

  const text = String(raw).trim();
  if (!text || text === '-' || text.toLowerCase() === 'null' || text.toLowerCase() === 'undefined') {
    return { timestamp: null, iso: '', display: '-' };
  }

  // Serial tanggal angka berupa string
  if (/^\d{5}$/.test(text)) {
    return parseTmtDateInfo(Number(text));
  }

  // Format YYYY-MM-DD atau YYYY/MM/DD (opsional dengan timestamp ISO)
  const isoMatch = text.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:T.*)?$/);
  if (isoMatch) {
    const y = Number(isoMatch[1]);
    const m = Number(isoMatch[2]);
    const day = Number(isoMatch[3]);
    if (y >= 1950 && y <= 2100 && m >= 1 && m <= 12 && day >= 1 && day <= 31) {
      const mm = String(m).padStart(2, '0');
      const dd = String(day).padStart(2, '0');
      return {
        timestamp: Date.UTC(y, m - 1, day),
        iso: `${y}-${mm}-${dd}`,
        display: `${dd}-${mm}-${y}`,
      };
    }
  }

  // Format DD/MM/YYYY atau DD-MM-YYYY
  const dmyMatch = text.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (dmyMatch) {
    const day = Number(dmyMatch[1]);
    const m = Number(dmyMatch[2]);
    const y = Number(dmyMatch[3]);
    if (y >= 1950 && y <= 2100 && m >= 1 && m <= 12 && day >= 1 && day <= 31) {
      const mm = String(m).padStart(2, '0');
      const dd = String(day).padStart(2, '0');
      return {
        timestamp: Date.UTC(y, m - 1, day),
        iso: `${y}-${mm}-${dd}`,
        display: `${dd}-${mm}-${y}`,
      };
    }
  }

  // Fallback Date.parse
  const parsed = Date.parse(text);
  if (!Number.isNaN(parsed)) {
    const d = new Date(parsed);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return {
      timestamp: Date.UTC(y, d.getMonth(), d.getDate()),
      iso: `${y}-${m}-${day}`,
      display: `${day}-${m}-${y}`,
    };
  }

  return { timestamp: null, iso: text, display: text };
}

export function getTeacherTmtRaw(t?: Partial<Teacher> | null): string {
  if (!t) return '';
  return String(t.tmtPertama || t.tmt || '').trim();
}

export function normalizeTmtToIso(raw?: string | number | null): string {
  return parseTmtDateInfo(raw).iso;
}

export function formatTmtDisplay(raw?: string | number | null): string {
  return parseTmtDateInfo(raw).display;
}

/**
 * Urutan Hierarki Jabatan Pegawai SDN Rawa Badak Utara 21:
 * 1. Kepala Sekolah
 * 2. Wakil Kepala Sekolah
 * 3. Bendahara Keuangan
 * 4. Bendahara Barang
 * 5. Kelompok Guru (Guru Kelas & Guru Mata Pelajaran)
 * 6. Operator Sekolah / Tenaga Administrasi (Tata Usaha, Pustakawan, Laboran)
 * 7. Penjaga Sekolah / Tenaga Kebersihan / Tenaga Keamanan
 */
export function getTeacherHierarchyRank(penugasan?: string): number {
  const p = (penugasan || '').trim().toLowerCase();

  // 1. Kepala Sekolah
  if (p === 'kepala sekolah' || (p.includes('kepala sekolah') && !p.includes('wakil'))) {
    return 1;
  }

  // 2. Wakil Kepala Sekolah
  if (p.includes('wakil kepala sekolah') || p.includes('wakepsek') || p.startsWith('wakil')) {
    return 2;
  }

  // 3. Bendahara Keuangan (tepat di bawah Wakil Kepala Sekolah)
  if (
    p.includes('bendahara keuangan') ||
    p.includes('bendahara bos') ||
    (p.includes('bendahara') && !p.includes('barang') && !p.includes('aset'))
  ) {
    return 3;
  }

  // 4. Bendahara Barang (tepat di bawah Bendahara Keuangan)
  if (
    p.includes('bendahara barang') ||
    p.includes('pengurus barang') ||
    p.includes('bendahara aset')
  ) {
    return 4;
  }

  // 7. Penjaga Sekolah / Tenaga Kebersihan / Tenaga Keamanan
  if (
    p.includes('penjaga') ||
    p.includes('kebersihan') ||
    p.includes('keamanan') ||
    p.includes('satpam')
  ) {
    return 7;
  }

  // 6. Operator Sekolah / Tenaga Administrasi
  if (
    p.includes('operator') ||
    p.includes('administrasi') ||
    p.includes('tata usaha') ||
    p === 'tu' ||
    /\btu\b/.test(p) ||
    p.includes('pustakawan') ||
    p.includes('perpustakaan') ||
    p.includes('laboran')
  ) {
    return 6;
  }

  // 5. Kelompok Guru (Guru Kelas & Guru Mata Pelajaran digabung)
  return 5;
}

export function cleanNomorKepegawaian(nomor?: string): string {
  const raw = String(nomor || '').trim();
  if (!raw || raw === '-') return '';
  const withoutPrefix = raw
    .replace(/^(ni\.?\s*pppk|nipppk|nikki|nip)\.?\s*/i, '')
    .trim();
  const normalized = withoutPrefix.replace(/[\s.\-_]+/g, '');
  if (!normalized || normalized === '-') return '';
  return normalized;
}

export function getStatusPegawaiRank(status?: string): number {
  const s = String(status || '').trim().toLowerCase();
  if (s === 'pns') return 1;
  if (s === 'pppk' || s === 'p3k') return 2;
  if (s === 'kki') return 3;
  return 4; // Honor / GTT / PTT
}

function compareByTmtNipName(a: Teacher, b: Teacher): number {
  const tmtA = parseTmtDateInfo(getTeacherTmtRaw(a)).timestamp;
  const tmtB = parseTmtDateInfo(getTeacherTmtRaw(b)).timestamp;

  if (tmtA !== null && tmtB !== null) {
    if (tmtA !== tmtB) return tmtA - tmtB;
  } else if (tmtA !== null && tmtB === null) {
    return -1; // Yang sudah memiliki TMT berada di atas yang kosong
  } else if (tmtA === null && tmtB !== null) {
    return 1;
  }

  // Tie-breaker 1: NIP / NI PPPK lebih kecil (yang memiliki NIP berada di atas yang kosong/'-')
  const nipA = cleanNomorKepegawaian(a.nip);
  const nipB = cleanNomorKepegawaian(b.nip);
  if (nipA && nipB) {
    if (nipA !== nipB) {
      return nipA.localeCompare(nipB, undefined, { numeric: true });
    }
  } else if (nipA && !nipB) {
    return -1;
  } else if (!nipA && nipB) {
    return 1;
  }

  // Tie-breaker 2: Abjad Nama Lengkap (A-Z)
  return (a.nama || '').localeCompare(b.nama || '', 'id', { sensitivity: 'base' });
}

export function compareTeachersByHierarchy(a: Teacher, b: Teacher): number {
  // Lapis 1: Jabatan Struktural & Fungsional
  const rankA = getTeacherHierarchyRank(a.penugasan);
  const rankB = getTeacherHierarchyRank(b.penugasan);
  if (rankA !== rankB) {
    return rankA - rankB;
  }

  // Lapis 2: Status Kepegawaian (PNS -> PPPK -> KKI -> Honor)
  const statA = getStatusPegawaiRank(a.statusPegawai);
  const statB = getStatusPegawaiRank(b.statusPegawai);
  if (statA !== statB) {
    return statA - statB;
  }

  // Lapis 3: TMT Paling Senior
  return compareByTmtNipName(a, b);
}

export function sortTeachersByHierarchy(list: Teacher[]): Teacher[] {
  return [...list].sort(compareTeachersByHierarchy);
}

export const sortByJabatanHierarchy = sortTeachersByHierarchy;

function normalizeKelasAssignment(raw?: string): string {
  const s = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
  if (!s) return '';
  const stripped = s
    .replace(/^(wali\s+kelas|guru\s+kelas|wali|kelas)\s*[:\-]?\s+/i, '')
    .replace(/^kelas\s+/i, '')
    .trim();
  return stripped.replace(/\s+/g, '');
}

export function resolveWaliKelas(teachers: Teacher[] = [], kelas?: string): Teacher | undefined {
  if (!kelas) return undefined;
  const target = kelas.trim().toLowerCase();
  const targetNorm = normalizeKelasAssignment(kelas);
  if (!targetNorm) return undefined;

  // 1. Cek guru dengan penugasan utama sebagai wali kelas tersebut
  const primary = teachers.find((t) => {
    const p = (t.penugasan || '').trim().toLowerCase();
    if (!p) return false;
    return p === target || normalizeKelasAssignment(p) === targetNorm;
  });
  if (primary) return primary;

  // 2. Cek guru/bendahara/pendidik dengan tugas tambahan sebagai wali kelas tersebut
  return teachers.find((t) => {
    const tt = (t.tugasTambahanKelas || '').trim().toLowerCase();
    if (!tt) return false;
    return tt === target || normalizeKelasAssignment(tt) === targetNorm;
  });
}

export function formatNomorKepegawaian(
  statusPegawai?: string,
  nomor?: string
): string {
  const cleanNumber = cleanNomorKepegawaian(nomor);
  if (!cleanNumber) return '-';

  const st = String(statusPegawai || '').trim().toUpperCase();
  if (st === 'HONOR' || st === 'HONORER') return '-';
  if (st === 'PPPK' || st === 'P3K') return `NI PPPK ${cleanNumber}`;
  if (st === 'KKI') return `NIKKI ${cleanNumber}`;
  return `NIP ${cleanNumber}`;
}

export function formatNipLabel(status?: string, nip?: string): string {
  return formatNomorKepegawaian(status, nip);
}

export function formatSignatureNipLabel(status?: string, nip?: string): string {
  const formatted = formatNomorKepegawaian(status, nip);
  return formatted === '-' ? '' : formatted;
}

export function formatWaliKelasLabel(kelasName?: string, prefix = 'Wali Kelas'): string {
  const raw = String(kelasName || '').trim();
  if (!raw || raw.toLowerCase() === 'all' || raw.toLowerCase() === 'semua kelas') {
    return prefix;
  }
  const cleanKelas = raw.replace(/^(?:kelas\s+)+/i, '').trim();
  return cleanKelas ? `${prefix} ${cleanKelas}` : prefix;
}

export function syncProfileKepsekWithTeachers(
  profile: SchoolProfile,
  teachers: Teacher[]
): { profile: SchoolProfile; changed: boolean } {
  const kepsekTeacher = findKepalaSekolahInTeachers(teachers);
  if (!kepsekTeacher) {
    return { profile, changed: false };
  }
  const nextNama = kepsekTeacher.nama || profile.kepalaSekolah.nama;
  const nextNip = kepsekTeacher.nip || profile.kepalaSekolah.nip;
  const nextStatus = kepsekTeacher.statusPegawai || profile.kepalaSekolah.status;

  if (
    profile.kepalaSekolah?.nama === nextNama &&
    profile.kepalaSekolah?.nip === nextNip &&
    profile.kepalaSekolah?.status === nextStatus
  ) {
    return { profile, changed: false };
  }

  return {
    changed: true,
    profile: {
      ...profile,
      kepalaSekolah: {
        nama: nextNama,
        nip: nextNip,
        status: nextStatus,
      },
    },
  };
}
