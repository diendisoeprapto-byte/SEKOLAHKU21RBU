import { Subject } from '../types';
import {
  SENI_BUDAYA_BRANCHES,
  SeniBudayaBranch,
  extractSeniBudayaBranch,
} from '../data/classCurriculumData';

export type CanonicalSubjectKey =
  | 'PAIBP'
  | 'PAKBP'
  | 'PAKat'
  | 'PABBP'
  | 'PAHBP'
  | 'PAKBBP'
  | 'PANCASILA'
  | 'BINDO'
  | 'MTK'
  | 'IPAS'
  | 'PJOK'
  | 'SENI'
  | 'BING'
  | 'PLBJ'
  | 'KKA';

export interface CanonicalSubjectMeta {
  key: CanonicalSubjectKey;
  baseCode: string;
  canonicalName: string;
  kategori: 'umum' | 'agama' | 'muatan_lokal';
  agamaKhusus?: 'Islam' | 'Kristen' | 'Katolik' | 'Hindu' | 'Buddha' | 'Konghucu';
  aliases: string[];
}

export const CANONICAL_SUBJECT_CATALOG: CanonicalSubjectMeta[] = [
  {
    key: 'PAIBP',
    baseCode: 'PAIBP',
    canonicalName: 'Pendidikan Agama Islam dan Budi Pekerti',
    kategori: 'agama',
    agamaKhusus: 'Islam',
    aliases: [
      'paibp',
      'pai',
      'pabp islam',
      'pendidikan agama islam',
      'pendidikan agama islam dan budi pekerti',
      'pend agama islam',
      'agama islam',
      'pabp',
    ],
  },
  {
    key: 'PAKBP',
    baseCode: 'PAKBP',
    canonicalName: 'Pendidikan Agama Kristen dan Budi Pekerti',
    kategori: 'agama',
    agamaKhusus: 'Kristen',
    aliases: [
      'pakbp',
      'pakr',
      'pak',
      'pendidikan agama kristen',
      'pendidikan agama kristen dan budi pekerti',
      'pend agama kristen',
      'agama kristen',
      'pabp kristen',
    ],
  },
  {
    key: 'PAKat',
    baseCode: 'PAKat',
    canonicalName: 'Pendidikan Agama Katolik dan Budi Pekerti',
    kategori: 'agama',
    agamaKhusus: 'Katolik',
    aliases: [
      'pakat',
      'paka',
      'pendidikan agama katolik',
      'pendidikan agama katolik dan budi pekerti',
      'pend agama katolik',
      'agama katolik',
      'pabp katolik',
    ],
  },
  {
    key: 'PABBP',
    baseCode: 'PABBP',
    canonicalName: 'Pendidikan Agama Buddha dan Budi Pekerti',
    kategori: 'agama',
    agamaKhusus: 'Buddha',
    aliases: [
      'pabbp',
      'pabu',
      'pendidikan agama buddha',
      'pendidikan agama budha',
      'pendidikan agama buddha dan budi pekerti',
      'pendidikan agama budha dan budi pekerti',
      'agama buddha',
      'agama budha',
      'pabp buddha',
    ],
  },
  {
    key: 'PAHBP',
    baseCode: 'PAHBP',
    canonicalName: 'Pendidikan Agama Hindu dan Budi Pekerti',
    kategori: 'agama',
    agamaKhusus: 'Hindu',
    aliases: [
      'pahbp',
      'pahi',
      'pendidikan agama hindu',
      'pendidikan agama hindu dan budi pekerti',
      'agama hindu',
      'pabp hindu',
    ],
  },
  {
    key: 'PAKBBP',
    baseCode: 'PAKBBP',
    canonicalName: 'Pendidikan Agama Konghucu dan Budi Pekerti',
    kategori: 'agama',
    agamaKhusus: 'Konghucu',
    aliases: [
      'pakbbp',
      'pako',
      'pendidikan agama konghucu',
      'pendidikan agama khonghucu',
      'pendidikan agama konghucu dan budi pekerti',
      'pendidikan agama khonghucu dan budi pekerti',
      'agama konghucu',
      'agama khonghucu',
      'pabp konghucu',
    ],
  },
  {
    key: 'PANCASILA',
    baseCode: 'PANCASILA',
    canonicalName: 'Pendidikan Pancasila',
    kategori: 'umum',
    aliases: [
      'pancasila',
      'pkn',
      'ppkn',
      'pendidikan pancasila',
      'pendidikan pancasila dan kewarganegaraan',
      'pend pancasila',
    ],
  },
  {
    key: 'BINDO',
    baseCode: 'BINDO',
    canonicalName: 'Bahasa Indonesia',
    kategori: 'umum',
    aliases: [
      'bindo',
      'b indonesia',
      'b indo',
      'bhs indonesia',
      'bahasa indonesia',
    ],
  },
  {
    key: 'MTK',
    baseCode: 'MTK',
    canonicalName: 'Matematika',
    kategori: 'umum',
    aliases: ['mtk', 'matematika', 'math'],
  },
  {
    key: 'IPAS',
    baseCode: 'IPAS',
    canonicalName: 'Ilmu Pengetahuan Alam dan Sosial (IPAS)',
    kategori: 'umum',
    aliases: [
      'ipas',
      'ipa',
      'ips',
      'ilmu pengetahuan alam dan sosial',
      'ilmu pengetahuan alam dan sosial ipas',
      'ilmu pengetahuan alam & sosial',
    ],
  },
  {
    key: 'PJOK',
    baseCode: 'PJOK',
    canonicalName: 'Pendidikan Jasmani, Olahraga, dan Kesehatan (PJOK)',
    kategori: 'umum',
    aliases: [
      'pjok',
      'penjas',
      'penjasorkes',
      'pendidikan jasmani olahraga dan kesehatan',
      'pendidikan jasmani olahraga dan kesehatan pjok',
      'pendidikan jasmani olahraga & kesehatan',
      'olahraga',
    ],
  },
  {
    key: 'SENI',
    baseCode: 'SENI',
    canonicalName: 'Seni dan Budaya (Seni Rupa)',
    kategori: 'umum',
    aliases: [
      'seni',
      'seni rupa',
      'seni budaya',
      'seni budaya sbdp',
      'sbdp',
      'seni dan budaya',
      'seni dan budaya seni rupa',
      'seni musik',
      'seni tari',
      'seni teater',
      'seni dan budaya seni musik',
      'seni dan budaya seni tari',
      'seni dan budaya seni teater',
    ],
  },
  {
    key: 'BING',
    baseCode: 'BING',
    canonicalName: 'Bahasa Inggris',
    kategori: 'umum',
    aliases: ['bing', 'b inggris', 'b ing', 'bhs inggris', 'bahasa inggris', 'english'],
  },
  {
    key: 'PLBJ',
    baseCode: 'PLBJ',
    canonicalName: 'Muatan Lokal (Pendidikan Lingkungan & Budaya Jakarta)',
    kategori: 'muatan_lokal',
    aliases: [
      'plbj',
      'mulok plbj',
      'muatan lokal plbj',
      'muatan lokal pendidikan lingkungan dan budaya jakarta',
      'muatan lokal pendidikan lingkungan budaya jakarta',
      'muatan lokal pendidikan lingkungan dan budaya jakarta plbj',
      'pendidikan lingkungan dan budaya jakarta',
      'pendidikan lingkungan budaya jakarta',
      'pendidikan lingkungan dan budaya jakarta plbj',
    ],
  },
  {
    key: 'KKA',
    baseCode: 'KKA',
    canonicalName: 'Koding dan Kecerdasan Artifisial (KKA)',
    kategori: 'umum',
    aliases: [
      'kka',
      'kka 5',
      'kka 6',
      'koding',
      'koding dan ka',
      'koding ka',
      'koding dan kecerdasan artifisial',
      'koding dan kecerdasan artifisial kka',
      'koding kecerdasan artifisial',
      'koding kecerdasan artifisial kka',
    ],
  },
];

function cleanLookupToken(raw: string): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/&/g, ' dan ')
    .replace(/[()[\]{}.,:/\\_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripGradeSuffix(token: string): string {
  return token.replace(/\s+[1-6]$/, '').trim();
}

const ALIAS_TO_META = new Map<string, CanonicalSubjectMeta>();
CANONICAL_SUBJECT_CATALOG.forEach((meta) => {
  ALIAS_TO_META.set(cleanLookupToken(meta.key), meta);
  ALIAS_TO_META.set(cleanLookupToken(meta.baseCode), meta);
  ALIAS_TO_META.set(cleanLookupToken(meta.canonicalName), meta);
  meta.aliases.forEach((alias) => {
    ALIAS_TO_META.set(cleanLookupToken(alias), meta);
  });
});

export function findCanonicalSubjectMeta(
  rawName?: string,
  rawCode?: string
): CanonicalSubjectMeta | null {
  const candidates = [rawName, rawCode].filter((v): v is string => Boolean(v && v.trim()));
  for (const cand of candidates) {
    const cleaned = cleanLookupToken(cand);
    if (!cleaned) continue;
    const direct = ALIAS_TO_META.get(cleaned);
    if (direct) return direct;
    const withoutGrade = stripGradeSuffix(cleaned);
    if (withoutGrade && withoutGrade !== cleaned) {
      const noGradeMatch = ALIAS_TO_META.get(withoutGrade);
      if (noGradeMatch) return noGradeMatch;
    }
  }
  return null;
}

export function extractExplicitSeniBranch(rawName?: string): SeniBudayaBranch | null {
  const cleaned = cleanLookupToken(rawName || '');
  if (!cleaned) return null;
  if (cleaned.includes('musik')) return 'Seni Musik';
  if (cleaned.includes('tari')) return 'Seni Tari';
  if (cleaned.includes('teater')) return 'Seni Teater';
  if (cleaned.includes('rupa')) return 'Seni Rupa';
  return null;
}

export function isShortCodeLikeSubjectName(rawName?: string): boolean {
  const trimmed = String(rawName || '').trim();
  if (!trimmed) return false;
  const upper = trimmed.toUpperCase();
  // Cocokkan kode mapel baku atau pola kode singkat seperti BINDO, MTK, KKA-5, MAPEL-6-1
  const normalizedToken = cleanLookupToken(trimmed);
  const meta = findCanonicalSubjectMeta(trimmed);
  if (meta) {
    const withoutGrade = stripGradeSuffix(normalizedToken);
    if (
      withoutGrade === cleanLookupToken(meta.key) ||
      withoutGrade === cleanLookupToken(meta.baseCode) ||
      upper === 'PAKAT' ||
      upper === 'SBDP' ||
      upper === 'PKN' ||
      upper === 'PPKN' ||
      upper === 'PAI'
    ) {
      return true;
    }
  }
  return /^(MAPEL|BINDO|MTK|PAIBP|PAKBP|PAKAT|PABBP|PAHBP|PAKBBP|PAKR|PAKA|PAHI|PABU|PAKO|PANCASILA|IPAS|PJOK|SENI|BING|PLBJ|KKA)([-_\s]?[1-6])?([-_\s]?\d+)?$/i.test(
    upper
  );
}

/**
 * Mengarahkan nama/kode mapel ke nama resmi Master Mapel SERBU 21.
 * Mempertahankan cabang Seni Budaya aktif pada rombel jika input bersifat generik ("SENI", "SBdP", dll).
 */
export function normalizeSubjectName(
  rawName?: string,
  rawCode?: string,
  activeMasterSubjects?: Array<Pick<Subject, 'name' | 'code' | 'id'>>
): string {
  const cleanedRaw = String(rawName || '').trim();
  const meta = findCanonicalSubjectMeta(cleanedRaw, rawCode);

  if (meta) {
    if (meta.key === 'SENI') {
      const explicitBranch = extractExplicitSeniBranch(cleanedRaw);
      if (explicitBranch && SENI_BUDAYA_BRANCHES.includes(explicitBranch)) {
        return `Seni dan Budaya (${explicitBranch})`;
      }
      if (Array.isArray(activeMasterSubjects) && activeMasterSubjects.length > 0) {
        const activeSeni = activeMasterSubjects.find(
          (s) => findCanonicalSubjectMeta(s.name, s.code)?.key === 'SENI'
        );
        if (activeSeni?.name) {
          const activeBranch = extractSeniBudayaBranch(activeSeni.name);
          return `Seni dan Budaya (${activeBranch})`;
        }
      }
      return 'Seni dan Budaya (Seni Rupa)';
    }

    if (Array.isArray(activeMasterSubjects) && activeMasterSubjects.length > 0) {
      const matchedMaster = activeMasterSubjects.find(
        (s) => findCanonicalSubjectMeta(s.name, s.code)?.key === meta.key
      );
      if (matchedMaster?.name && !isShortCodeLikeSubjectName(matchedMaster.name)) {
        // Standarkan nama PLBJ sesuai kamus baku
        if (meta.key === 'PLBJ') {
          return meta.canonicalName;
        }
        return matchedMaster.name;
      }
    }

    return meta.canonicalName;
  }

  return cleanedRaw;
}

export function getCanonicalSubjectKey(
  rawName?: string,
  rawCode?: string
): CanonicalSubjectKey | string {
  const meta = findCanonicalSubjectMeta(rawName, rawCode);
  if (meta) return meta.key;
  return cleanLookupToken(rawName || rawCode || '');
}

export function areSubjectsEquivalent(
  a: { name?: string; code?: string },
  b: { name?: string; code?: string }
): boolean {
  const keyA = getCanonicalSubjectKey(a.name, a.code);
  const keyB = getCanonicalSubjectKey(b.name, b.code);
  if (!keyA || !keyB) return false;
  return keyA === keyB;
}

export function findMatchingSubjectIndex(
  list: Subject[],
  rawName?: string,
  rawCode?: string
): number {
  const targetMeta = findCanonicalSubjectMeta(rawName, rawCode);
  if (targetMeta) {
    const byMetaIdx = list.findIndex((s) => {
      const m = findCanonicalSubjectMeta(s.name, s.code);
      return m?.key === targetMeta.key;
    });
    if (byMetaIdx >= 0) return byMetaIdx;
  }

  const normName = cleanLookupToken(rawName || '');
  if (normName) {
    const byNameIdx = list.findIndex((s) => cleanLookupToken(s.name) === normName);
    if (byNameIdx >= 0) return byNameIdx;
  }

  const normCode = cleanLookupToken(rawCode || '');
  if (normCode) {
    const byCodeIdx = list.findIndex((s) => cleanLookupToken(s.code || '') === normCode);
    if (byCodeIdx >= 0) return byCodeIdx;
  }

  return -1;
}

function mergeTwoSubjectsCanonical(
  primary: Subject,
  duplicate: Subject,
  grade: number,
  defaultList: Subject[]
): Subject {
  const meta =
    findCanonicalSubjectMeta(primary.name, primary.code) ||
    findCanonicalSubjectMeta(duplicate.name, duplicate.code);
  const def = meta
    ? defaultList.find((d) => findCanonicalSubjectMeta(d.name, d.code)?.key === meta.key)
    : undefined;

  const pickBetterName = (): string => {
    if (meta?.key === 'SENI') {
      const explicitPrimary = extractExplicitSeniBranch(primary.name);
      const explicitDup = extractExplicitSeniBranch(duplicate.name);
      const branch = explicitPrimary || explicitDup || 'Seni Rupa';
      return `Seni dan Budaya (${branch})`;
    }
    if (meta) return meta.canonicalName;
    if (!isShortCodeLikeSubjectName(primary.name)) return primary.name.trim();
    if (!isShortCodeLikeSubjectName(duplicate.name)) return duplicate.name.trim();
    return def?.name || primary.name;
  };

  const primaryTps = Array.isArray(primary.tujuanPembelajaran)
    ? primary.tujuanPembelajaran.filter(Boolean)
    : [];
  const dupTps = Array.isArray(duplicate.tujuanPembelajaran)
    ? duplicate.tujuanPembelajaran.filter(Boolean)
    : [];
  const mergedTps =
    dupTps.length > primaryTps.length ||
    (primaryTps.length === 0 && dupTps.length > 0)
      ? dupTps
      : primaryTps;

  const primaryDesc = String(primary.description || '').trim();
  const dupDesc = String(duplicate.description || '').trim();
  const mergedDesc =
    !primaryDesc && dupDesc
      ? dupDesc
      : isShortCodeLikeSubjectName(primary.name) && dupDesc.length >= primaryDesc.length
      ? dupDesc
      : primaryDesc || dupDesc;

  const preferPrimaryBase = !isShortCodeLikeSubjectName(primary.name);
  const baseSub = preferPrimaryBase ? primary : duplicate;

  return {
    ...baseSub,
    id: def?.id || baseSub.id || `s_k${grade}_${(meta?.key || 'custom').toLowerCase()}`,
    code:
      (!isShortCodeLikeSubjectName(primary.name) ? primary.code : duplicate.code) ||
      def?.code ||
      meta?.baseCode ||
      baseSub.code,
    name: pickBetterName(),
    kategori: meta?.kategori || baseSub.kategori || 'umum',
    ...(meta?.agamaKhusus ? { agamaKhusus: meta.agamaKhusus } : baseSub.agamaKhusus ? { agamaKhusus: baseSub.agamaKhusus } : {}),
    kktp: Number(baseSub.kktp) || def?.kktp || 75,
    description: mergedDesc,
    tujuanPembelajaran: mergedTps,
  };
}

/**
 * Membersihkan duplikat mapel berkode singkat (mis. BINDO, MTK, KKA-5) dan
 * menormalkan seluruh nama mapel sesuai Master Mapel SERBU 21.
 */
export function deduplicateAndNormalizeSubjectList(
  list: Subject[],
  grade: number,
  defaultList: Subject[]
): Subject[] {
  if (!Array.isArray(list) || list.length === 0) return list;

  const deduped: Subject[] = [];
  const keyToIndex = new Map<string, number>();

  list.forEach((rawSub) => {
    if (!rawSub || (!rawSub.name && !rawSub.code)) return;
    const meta = findCanonicalSubjectMeta(rawSub.name, rawSub.code);
    const key = meta ? `CANON::${meta.key}` : `CUSTOM::${cleanLookupToken(rawSub.name || rawSub.code || '')}`;

    // Jika entry cuma kode singkat dan tidak terpetakan ke mapel resmi mana pun, jangan tampilkan sebagai mapel baru
    if (!meta && isShortCodeLikeSubjectName(rawSub.name)) {
      return;
    }

    const def = meta
      ? defaultList.find((d) => findCanonicalSubjectMeta(d.name, d.code)?.key === meta.key)
      : undefined;

    const normalizedName = meta
      ? meta.key === 'SENI'
        ? `Seni dan Budaya (${extractExplicitSeniBranch(rawSub.name) || 'Seni Rupa'})`
        : meta.canonicalName
      : String(rawSub.name || '').trim();

    const normalizedSub: Subject = {
      ...rawSub,
      id: def?.id || rawSub.id,
      code: rawSub.code || def?.code || (meta ? `${meta.baseCode}-${grade}` : 'MAPEL'),
      name: normalizedName,
      kategori: meta?.kategori || rawSub.kategori || 'umum',
      ...(meta?.agamaKhusus
        ? { agamaKhusus: meta.agamaKhusus }
        : rawSub.agamaKhusus
        ? { agamaKhusus: rawSub.agamaKhusus }
        : {}),
    };

    const existingIdx = keyToIndex.get(key);
    if (existingIdx !== undefined) {
      deduped[existingIdx] = mergeTwoSubjectsCanonical(
        deduped[existingIdx],
        normalizedSub,
        grade,
        defaultList
      );
    } else {
      keyToIndex.set(key, deduped.length);
      deduped.push(normalizedSub);
    }
  });

  return deduped;
}
