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
  // 4. Tenaga Kependidikan (Tendik)
  if (getTeacherCategory(penugasan) === 'tendik') {
    return 4;
  }
  // 3. Guru (Pendidik: Guru Kelas / Wali Kelas, Guru Mapel)
  return 3;
}

export function sortTeachersByHierarchy(list: Teacher[]): Teacher[] {
  return [...list].sort((a, b) => {
    const rankA = getTeacherHierarchyRank(a.penugasan);
    const rankB = getTeacherHierarchyRank(b.penugasan);
    if (rankA !== rankB) {
      return rankA - rankB; // 1 (Kepsek) < 2 (Wakil) < 3 (Guru) < 4 (Tendik)
    }

    // Jika keduanya Guru (rank 3):
    if (rankA === 3) {
      const isClassA = (a.penugasan || '').startsWith('Kelas ');
      const isClassB = (b.penugasan || '').startsWith('Kelas ');
      if (isClassA && isClassB) {
        const cmpClass = (a.penugasan || '').localeCompare(b.penugasan || '', 'id', { numeric: true, sensitivity: 'base' });
        if (cmpClass !== 0) return cmpClass;
      } else if (isClassA && !isClassB) {
        return -1;
      } else if (!isClassA && isClassB) {
        return 1;
      }
    }

    return (a.nama || '').localeCompare(b.nama || '', 'id', { sensitivity: 'base' });
  });
}

export function resolveWaliKelas(teachers: Teacher[] = [], kelas?: string): Teacher | undefined {
  if (!kelas) return undefined;
  const target = kelas.trim().toLowerCase();
  const targetNoPrefix = target.replace(/^kelas\s+/, '');
  // 1. Cek guru dengan penugasan utama sebagai wali kelas tersebut
  const primary = teachers.find((t) => {
    const p = (t.penugasan || '').trim().toLowerCase();
    if (!p) return false;
    return p === target || p.replace(/^kelas\s+/, '') === targetNoPrefix;
  });
  if (primary) return primary;

  // 2. Cek guru/pendidik dengan tugas tambahan sebagai wali kelas tersebut
  return teachers.find((t) => {
    const tt = (t.tugasTambahanKelas || '').trim().toLowerCase();
    if (!tt) return false;
    return tt === target || tt.replace(/^kelas\s+/, '') === targetNoPrefix;
  });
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
