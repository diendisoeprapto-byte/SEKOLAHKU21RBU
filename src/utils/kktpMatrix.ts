export type StudentKategoriMurid = 'REGULER' | 'MBK_SLOW_LEARNER' | 'MBK_TUNAGRAHITA';

export interface KktpMatrixBracket {
  code: 'PI' | 'C' | 'B' | 'SB' | 'BB' | 'MB' | 'BSH' | 'BSB';
  label: string;
  shortLabel: string;
  min: number;
  max: number;
  isTuntas: boolean;
  description: string;
  remedialType: 'Remedial Seluruh' | 'Remedial Sebagian' | 'Sesuai KKTP' | 'Pengayaan' | 'Bantuan Fisik Penuh' | 'Bantuan Verbal Penuh' | 'Bantuan Visual/Minimal' | 'Tanpa Bantuan';
  badgeClass: string;
  cardClass: string;
}

export interface KktpMatrixResult {
  kategoriMurid: StudentKategoriMurid;
  mataPelajaran: string;
  ambang: number;
  brackets: KktpMatrixBracket[];
}

export function normalizeStudentKategoriMurid(
  rawVal?: string,
  learningStatus?: string
): StudentKategoriMurid {
  const upper = String(rawVal || '').trim().toUpperCase();
  if (upper.includes('TUNAGRAHITA') || upper.includes('IQ±50') || upper.includes('IQ 50')) {
    return 'MBK_TUNAGRAHITA';
  }
  if (upper.includes('SLOW') || upper.includes('LAMBAN') || upper.includes('SLOW_LEARNER')) {
    return 'MBK_SLOW_LEARNER';
  }
  if (learningStatus === 'inklusi') {
    return 'MBK_SLOW_LEARNER';
  }
  return 'REGULER';
}

export function getStudentKategoriBadgeInfo(kategori: StudentKategoriMurid): {
  label: string;
  shortLabel: string;
  badgeClass: string;
  rowFillClass: string;
} {
  switch (kategori) {
    case 'MBK_SLOW_LEARNER':
      return {
        label: '★ MBK - Slow Learner (Lamban Belajar, IQ ± 70–84)',
        shortLabel: 'Slow Learner',
        badgeClass: 'bg-amber-100 text-amber-900 border-amber-300 font-black',
        rowFillClass: 'bg-amber-50/70',
      };
    case 'MBK_TUNAGRAHITA':
      return {
        label: '◆ MBK - Tunagrahita Sedang (IQ ± 50, Fungsional)',
        shortLabel: 'Tunagrahita',
        badgeClass: 'bg-purple-100 text-purple-900 border-purple-300 font-black',
        rowFillClass: 'bg-purple-50/70',
      };
    default:
      return {
        label: 'REGULER • Peserta Didik Reguler',
        shortLabel: 'Reguler',
        badgeClass: 'bg-indigo-50 text-indigo-800 border-indigo-200 font-bold',
        rowFillClass: 'bg-white',
      };
  }
}

function resolveMapelKey(rawMapel: string): string {
  const m = rawMapel.toLowerCase();
  if (m.includes('matematika')) return 'matematika';
  if (m.includes('koding') || m.includes('kka')) return 'kka';
  if (m.includes('pancasila') || m.includes('plbj') || m.includes('budaya jakarta')) {
    return 'pancasila_plbj';
  }
  if (m.includes('pjok') || m.includes('penjas')) return 'pjok';
  return 'default';
}

export function getKktpMatrix(
  kategoriMurid: StudentKategoriMurid = 'REGULER',
  namaMapel: string = 'Bahasa Indonesia'
): KktpMatrixResult {
  const mapelType = resolveMapelKey(namaMapel);

  if (kategoriMurid === 'MBK_TUNAGRAHITA') {
    if (mapelType === 'pjok') {
      return {
        kategoriMurid,
        mataPelajaran: namaMapel,
        ambang: 68,
        brackets: [
          {
            code: 'BB',
            label: 'Belum Berkembang (BB)',
            shortLabel: 'BB (Bantuan Fisik Penuh)',
            min: 0,
            max: 57,
            isTuntas: false,
            description: 'Memerlukan bantuan fisik penuh dan bimbingan motorik langsung secara intensif.',
            remedialType: 'Bantuan Fisik Penuh',
            badgeClass: 'bg-purple-100 text-purple-900 border-purple-300',
            cardClass: 'bg-purple-50/70 border-purple-200 text-purple-950',
          },
          {
            code: 'MB',
            label: 'Mulai Berkembang (MB)',
            shortLabel: 'MB (Bantuan Verbal Penuh)',
            min: 58,
            max: 67,
            isTuntas: false,
            description: 'Mulai memahami gerakan dasar dengan bantuan instruksi verbal penuh.',
            remedialType: 'Bantuan Verbal Penuh',
            badgeClass: 'bg-amber-100 text-amber-900 border-amber-300',
            cardClass: 'bg-amber-50/70 border-amber-200 text-amber-950',
          },
          {
            code: 'BSH',
            label: 'Berkembang Sesuai Harapan / Tuntas TPI',
            shortLabel: 'BSH (Bantuan Visual)',
            min: 68,
            max: 80,
            isTuntas: true,
            description: 'Mampu melakukan aktivitas motorik/kebersihan dengan bantuan visual/minimal.',
            remedialType: 'Bantuan Visual/Minimal',
            badgeClass: 'bg-teal-100 text-teal-900 border-teal-300',
            cardClass: 'bg-teal-50/70 border-teal-200 text-teal-950',
          },
          {
            code: 'BSB',
            label: 'Berkembang Sangat Baik / Mandiri',
            shortLabel: 'BSB (Tanpa Bantuan)',
            min: 81,
            max: 100,
            isTuntas: true,
            description: 'Menunjukkan kemandirian yang baik dan konsisten dalam motorik fungsional.',
            remedialType: 'Tanpa Bantuan',
            badgeClass: 'bg-emerald-100 text-emerald-900 border-emerald-300',
            cardClass: 'bg-emerald-50/70 border-emerald-200 text-emerald-950',
          },
        ],
      };
    }

    if (mapelType === 'pancasila_plbj') {
      return {
        kategoriMurid,
        mataPelajaran: namaMapel,
        ambang: 68,
        brackets: [
          {
            code: 'BB',
            label: 'Belum Berkembang (BB)',
            shortLabel: 'BB (Bantuan Fisik Penuh)',
            min: 0,
            max: 57,
            isTuntas: false,
            description: 'Memerlukan bimbingan moral dan pembiasaan perilaku dengan bantuan fisik penuh.',
            remedialType: 'Bantuan Fisik Penuh',
            badgeClass: 'bg-purple-100 text-purple-900 border-purple-300',
            cardClass: 'bg-purple-50/70 border-purple-200 text-purple-950',
          },
          {
            code: 'MB',
            label: 'Mulai Berkembang (MB)',
            shortLabel: 'MB (Bantuan Verbal Penuh)',
            min: 58,
            max: 67,
            isTuntas: false,
            description: 'Mengenal norma atau budaya dasar dengan instruksi verbal penuh.',
            remedialType: 'Bantuan Verbal Penuh',
            badgeClass: 'bg-amber-100 text-amber-900 border-amber-300',
            cardClass: 'bg-amber-50/70 border-amber-200 text-amber-950',
          },
          {
            code: 'BSH',
            label: 'Berkembang Sesuai Harapan / Tuntas TPI',
            shortLabel: 'BSH (Bantuan Visual)',
            min: 68,
            max: 80,
            isTuntas: true,
            description: 'Menunjukkan sikap/budaya fungsional dengan bantuan visual atau arahan minimal.',
            remedialType: 'Bantuan Visual/Minimal',
            badgeClass: 'bg-teal-100 text-teal-900 border-teal-300',
            cardClass: 'bg-teal-50/70 border-teal-200 text-teal-950',
          },
          {
            code: 'BSB',
            label: 'Berkembang Sangat Baik / Mandiri',
            shortLabel: 'BSB (Tanpa Bantuan)',
            min: 81,
            max: 100,
            isTuntas: true,
            description: 'Mampu menunjukkan sikap dan kebiasaan positif secara mandiri dan konsisten.',
            remedialType: 'Tanpa Bantuan',
            badgeClass: 'bg-emerald-100 text-emerald-900 border-emerald-300',
            cardClass: 'bg-emerald-50/70 border-emerald-200 text-emerald-950',
          },
        ],
      };
    }

    // Default Tunagrahita (Kognitif & Bahasa Reseptif Dasar, KKTP 65)
    return {
      kategoriMurid,
      mataPelajaran: namaMapel,
      ambang: 65,
      brackets: [
        {
          code: 'BB',
          label: 'Belum Berkembang (BB)',
          shortLabel: 'BB (Bantuan Fisik Penuh)',
          min: 0,
          max: 54,
          isTuntas: false,
          description: 'Memerlukan bantuan fisik penuh dan pendampingan khusus pada materi dasar.',
          remedialType: 'Bantuan Fisik Penuh',
          badgeClass: 'bg-purple-100 text-purple-900 border-purple-300',
          cardClass: 'bg-purple-50/70 border-purple-200 text-purple-950',
        },
        {
          code: 'MB',
          label: 'Mulai Berkembang (MB)',
          shortLabel: 'MB (Bantuan Verbal Penuh)',
          min: 55,
          max: 64,
          isTuntas: false,
          description: 'Mulai memahami konsep dasar dengan bantuan verbal dan pengulangan.',
          remedialType: 'Bantuan Verbal Penuh',
          badgeClass: 'bg-amber-100 text-amber-900 border-amber-300',
          cardClass: 'bg-amber-50/70 border-amber-200 text-amber-950',
        },
        {
          code: 'BSH',
          label: 'Berkembang Sesuai Harapan / Tuntas TPI',
          shortLabel: 'BSH (Bantuan Visual)',
          min: 65,
          max: 78,
          isTuntas: true,
          description: 'Mampu mencapai ketuntasan fungsional dengan bantuan visual atau minimal.',
          remedialType: 'Bantuan Visual/Minimal',
          badgeClass: 'bg-teal-100 text-teal-900 border-teal-300',
          cardClass: 'bg-teal-50/70 border-teal-200 text-teal-950',
        },
        {
          code: 'BSB',
          label: 'Berkembang Sangat Baik / Mandiri',
          shortLabel: 'BSB (Tanpa Bantuan)',
          min: 79,
          max: 100,
          isTuntas: true,
          description: 'Menunjukkan penguasaan fungsional secara mandiri dan konsisten tanpa bantuan.',
          remedialType: 'Tanpa Bantuan',
          badgeClass: 'bg-emerald-100 text-emerald-900 border-emerald-300',
          cardClass: 'bg-emerald-50/70 border-emerald-200 text-emerald-950',
        },
      ],
    };
  }

  if (kategoriMurid === 'MBK_SLOW_LEARNER') {
    if (mapelType === 'matematika' || mapelType === 'kka') {
      return {
        kategoriMurid,
        mataPelajaran: namaMapel,
        ambang: 68,
        brackets: [
          {
            code: 'PI',
            label: 'Perlu Intervensi',
            shortLabel: 'PI (Remedial Seluruh)',
            min: 0,
            max: 40,
            isTuntas: false,
            description: 'Belum mencapai ambang adaptasi; memerlukan remedial seluruh TP.',
            remedialType: 'Remedial Seluruh',
            badgeClass: 'bg-rose-100 text-rose-800 border-rose-300',
            cardClass: 'bg-rose-50/70 border-rose-200 text-rose-950',
          },
          {
            code: 'C',
            label: 'Mulai Berkembang',
            shortLabel: 'C (Remedial Sebagian)',
            min: 41,
            max: 67,
            isTuntas: false,
            description: 'Mulai berkembang; memerlukan pengulangan latihan pada TP tertentu.',
            remedialType: 'Remedial Sebagian',
            badgeClass: 'bg-amber-100 text-amber-900 border-amber-300',
            cardClass: 'bg-amber-50/70 border-amber-200 text-amber-950',
          },
          {
            code: 'B',
            label: 'Tuntas Adaptasi',
            shortLabel: 'B (Sesuai KKTP)',
            min: 68,
            max: 84,
            isTuntas: true,
            description: 'Tuntas adaptasi sesuai kapasitas belajar lamban belajar.',
            remedialType: 'Sesuai KKTP',
            badgeClass: 'bg-sky-100 text-sky-900 border-sky-300',
            cardClass: 'bg-sky-50/70 border-sky-200 text-sky-950',
          },
          {
            code: 'SB',
            label: 'Tuntas Optimal',
            shortLabel: 'SB (Pengayaan)',
            min: 85,
            max: 100,
            isTuntas: true,
            description: 'Menunjukkan capaian optimal dan siap pengayaan adaptif.',
            remedialType: 'Pengayaan',
            badgeClass: 'bg-emerald-100 text-emerald-900 border-emerald-300',
            cardClass: 'bg-emerald-50/70 border-emerald-200 text-emerald-950',
          },
        ],
      };
    }

    // Default Slow Learner (KKTP 72)
    return {
      kategoriMurid,
      mataPelajaran: namaMapel,
      ambang: 72,
      brackets: [
        {
          code: 'PI',
          label: 'Perlu Intervensi',
          shortLabel: 'PI (Remedial Seluruh)',
          min: 0,
          max: 45,
          isTuntas: false,
          description: 'Belum mencapai ambang adaptasi; memerlukan remedial seluruh TP.',
          remedialType: 'Remedial Seluruh',
          badgeClass: 'bg-rose-100 text-rose-800 border-rose-300',
          cardClass: 'bg-rose-50/70 border-rose-200 text-rose-950',
        },
        {
          code: 'C',
          label: 'Mulai Berkembang',
          shortLabel: 'C (Remedial Sebagian)',
          min: 46,
          max: 71,
          isTuntas: false,
          description: 'Mulai berkembang; memerlukan pengulangan latihan pada TP tertentu.',
          remedialType: 'Remedial Sebagian',
          badgeClass: 'bg-amber-100 text-amber-900 border-amber-300',
          cardClass: 'bg-amber-50/70 border-amber-200 text-amber-950',
        },
        {
          code: 'B',
          label: 'Tuntas Adaptasi',
          shortLabel: 'B (Sesuai KKTP)',
          min: 72,
          max: 86,
          isTuntas: true,
          description: 'Tuntas adaptasi sesuai kapasitas belajar lamban belajar.',
          remedialType: 'Sesuai KKTP',
          badgeClass: 'bg-sky-100 text-sky-900 border-sky-300',
          cardClass: 'bg-sky-50/70 border-sky-200 text-sky-950',
        },
        {
          code: 'SB',
          label: 'Tuntas Optimal',
          shortLabel: 'SB (Pengayaan)',
          min: 87,
          max: 100,
          isTuntas: true,
          description: 'Menunjukkan capaian optimal dan siap pengayaan adaptif.',
          remedialType: 'Pengayaan',
          badgeClass: 'bg-emerald-100 text-emerald-900 border-emerald-300',
          cardClass: 'bg-emerald-50/70 border-emerald-200 text-emerald-950',
        },
      ],
    };
  }

  // REGULER
  if (mapelType === 'matematika') {
    return {
      kategoriMurid,
      mataPelajaran: namaMapel,
      ambang: 70,
      brackets: [
        {
          code: 'PI',
          label: 'Perlu Bimbingan',
          shortLabel: 'PI (Remedial Seluruh)',
          min: 0,
          max: 45,
          isTuntas: false,
          description: 'Belum mencapai KKTP matematika; perlu remedial seluruh TP.',
          remedialType: 'Remedial Seluruh',
          badgeClass: 'bg-rose-100 text-rose-800 border-rose-300',
          cardClass: 'bg-rose-50/70 border-rose-200 text-rose-950',
        },
        {
          code: 'C',
          label: 'Cukup / Hampir Tuntas',
          shortLabel: 'C (Remedial Sebagian)',
          min: 46,
          max: 69,
          isTuntas: false,
          description: 'Hampir mencapai KKTP; perlu remedial pada TP tertentu.',
          remedialType: 'Remedial Sebagian',
          badgeClass: 'bg-amber-100 text-amber-900 border-amber-300',
          cardClass: 'bg-amber-50/70 border-amber-200 text-amber-950',
        },
        {
          code: 'B',
          label: 'Baik / Tuntas',
          shortLabel: 'B (Sesuai KKTP)',
          min: 70,
          max: 85,
          isTuntas: true,
          description: 'Tuntas mencapai KKTP matematika dengan baik.',
          remedialType: 'Sesuai KKTP',
          badgeClass: 'bg-sky-100 text-sky-900 border-sky-300',
          cardClass: 'bg-sky-50/70 border-sky-200 text-sky-950',
        },
        {
          code: 'SB',
          label: 'Sangat Baik',
          shortLabel: 'SB (Pengayaan)',
          min: 86,
          max: 100,
          isTuntas: true,
          description: 'Penguasaan sangat mahir dan siap pengayaan lanjutan.',
          remedialType: 'Pengayaan',
          badgeClass: 'bg-emerald-100 text-emerald-900 border-emerald-300',
          cardClass: 'bg-emerald-50/70 border-emerald-200 text-emerald-950',
        },
      ],
    };
  }

  if (mapelType === 'kka') {
    return {
      kategoriMurid,
      mataPelajaran: namaMapel,
      ambang: 72,
      brackets: [
        {
          code: 'PI',
          label: 'Perlu Bimbingan',
          shortLabel: 'PI (Remedial Seluruh)',
          min: 0,
          max: 45,
          isTuntas: false,
          description: 'Belum mencapai KKTP KKA; perlu remedial seluruh TP.',
          remedialType: 'Remedial Seluruh',
          badgeClass: 'bg-rose-100 text-rose-800 border-rose-300',
          cardClass: 'bg-rose-50/70 border-rose-200 text-rose-950',
        },
        {
          code: 'C',
          label: 'Cukup / Hampir Tuntas',
          shortLabel: 'C (Remedial Sebagian)',
          min: 46,
          max: 71,
          isTuntas: false,
          description: 'Hampir mencapai KKTP KKA; perlu remedial pada TP tertentu.',
          remedialType: 'Remedial Sebagian',
          badgeClass: 'bg-amber-100 text-amber-900 border-amber-300',
          cardClass: 'bg-amber-50/70 border-amber-200 text-amber-950',
        },
        {
          code: 'B',
          label: 'Baik / Tuntas',
          shortLabel: 'B (Sesuai KKTP)',
          min: 72,
          max: 86,
          isTuntas: true,
          description: 'Tuntas mencapai KKTP KKA dengan baik.',
          remedialType: 'Sesuai KKTP',
          badgeClass: 'bg-sky-100 text-sky-900 border-sky-300',
          cardClass: 'bg-sky-50/70 border-sky-200 text-sky-950',
        },
        {
          code: 'SB',
          label: 'Sangat Baik',
          shortLabel: 'SB (Pengayaan)',
          min: 87,
          max: 100,
          isTuntas: true,
          description: 'Penguasaan sangat mahir dalam KKA dan siap pengayaan.',
          remedialType: 'Pengayaan',
          badgeClass: 'bg-emerald-100 text-emerald-900 border-emerald-300',
          cardClass: 'bg-emerald-50/70 border-emerald-200 text-emerald-950',
        },
      ],
    };
  }

  if (mapelType === 'pancasila_plbj') {
    return {
      kategoriMurid,
      mataPelajaran: namaMapel,
      ambang: 78,
      brackets: [
        {
          code: 'PI',
          label: 'Perlu Bimbingan',
          shortLabel: 'PI (Remedial Seluruh)',
          min: 0,
          max: 50,
          isTuntas: false,
          description: 'Belum mencapai KKTP Pancasila/PLBJ; perlu remedial seluruh TP.',
          remedialType: 'Remedial Seluruh',
          badgeClass: 'bg-rose-100 text-rose-800 border-rose-300',
          cardClass: 'bg-rose-50/70 border-rose-200 text-rose-950',
        },
        {
          code: 'C',
          label: 'Cukup / Hampir Tuntas',
          shortLabel: 'C (Remedial Sebagian)',
          min: 51,
          max: 77,
          isTuntas: false,
          description: 'Hampir mencapai KKTP; perlu remedial pada TP tertentu.',
          remedialType: 'Remedial Sebagian',
          badgeClass: 'bg-amber-100 text-amber-900 border-amber-300',
          cardClass: 'bg-amber-50/70 border-amber-200 text-amber-950',
        },
        {
          code: 'B',
          label: 'Baik / Tuntas',
          shortLabel: 'B (Sesuai KKTP)',
          min: 78,
          max: 89,
          isTuntas: true,
          description: 'Tuntas mencapai KKTP Pancasila/PLBJ dengan baik.',
          remedialType: 'Sesuai KKTP',
          badgeClass: 'bg-sky-100 text-sky-900 border-sky-300',
          cardClass: 'bg-sky-50/70 border-sky-200 text-sky-950',
        },
        {
          code: 'SB',
          label: 'Sangat Baik',
          shortLabel: 'SB (Pengayaan)',
          min: 90,
          max: 100,
          isTuntas: true,
          description: 'Penguasaan sangat mahir dan siap pengayaan.',
          remedialType: 'Pengayaan',
          badgeClass: 'bg-emerald-100 text-emerald-900 border-emerald-300',
          cardClass: 'bg-emerald-50/70 border-emerald-200 text-emerald-950',
        },
      ],
    };
  }

  // Default Reguler (KKTP 75)
  return {
    kategoriMurid,
    mataPelajaran: namaMapel,
    ambang: 75,
    brackets: [
      {
        code: 'PI',
        label: 'Perlu Bimbingan',
        shortLabel: 'PI (Remedial Seluruh)',
        min: 0,
        max: 50,
        isTuntas: false,
        description: 'Belum mencapai KKTP; perlu remedial seluruh TP.',
        remedialType: 'Remedial Seluruh',
        badgeClass: 'bg-rose-100 text-rose-800 border-rose-300',
        cardClass: 'bg-rose-50/70 border-rose-200 text-rose-950',
      },
      {
        code: 'C',
        label: 'Cukup / Hampir Tuntas',
        shortLabel: 'C (Remedial Sebagian)',
        min: 51,
        max: 74,
        isTuntas: false,
        description: 'Hampir mencapai KKTP; perlu remedial pada TP tertentu.',
        remedialType: 'Remedial Sebagian',
        badgeClass: 'bg-amber-100 text-amber-900 border-amber-300',
        cardClass: 'bg-amber-50/70 border-amber-200 text-amber-950',
      },
      {
        code: 'B',
        label: 'Baik / Tuntas',
        shortLabel: 'B (Sesuai KKTP)',
        min: 75,
        max: 87,
        isTuntas: true,
        description: 'Tuntas mencapai KKTP dengan baik.',
        remedialType: 'Sesuai KKTP',
        badgeClass: 'bg-sky-100 text-sky-900 border-sky-300',
        cardClass: 'bg-sky-50/70 border-sky-200 text-sky-950',
      },
      {
        code: 'SB',
        label: 'Sangat Baik',
        shortLabel: 'SB (Pengayaan)',
        min: 88,
        max: 100,
        isTuntas: true,
        description: 'Penguasaan sangat mahir dan siap pengayaan.',
        remedialType: 'Pengayaan',
        badgeClass: 'bg-emerald-100 text-emerald-900 border-emerald-300',
        cardClass: 'bg-emerald-50/70 border-emerald-200 text-emerald-950',
      },
    ],
  };
}

export function classifyScoreWithMatrix(
  score: number,
  kategoriMurid: StudentKategoriMurid = 'REGULER',
  namaMapel: string = 'Bahasa Indonesia'
): { bracket: KktpMatrixBracket; matrix: KktpMatrixResult } {
  const matrix = getKktpMatrix(kategoriMurid, namaMapel);
  const safeScore = Number.isFinite(score) ? Math.max(0, Math.min(100, score)) : 0;
  const found = matrix.brackets.find((b) => safeScore >= b.min && safeScore <= b.max);
  if (found) return { bracket: found, matrix };
  return { bracket: matrix.brackets[0], matrix };
}
