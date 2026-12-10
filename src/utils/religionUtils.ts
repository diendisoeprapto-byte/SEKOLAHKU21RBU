export type StandardReligion =
  | 'Islam'
  | 'Kristen'
  | 'Katolik'
  | 'Hindu'
  | 'Buddha'
  | 'Konghucu';

export const STANDARD_RELIGIONS: StandardReligion[] = [
  'Islam',
  'Kristen',
  'Katolik',
  'Hindu',
  'Buddha',
  'Konghucu',
];

export function normalizeAgama(raw?: string | null): StandardReligion | '' {
  const s = String(raw || '').trim().toLowerCase();
  if (!s) return '';
  if (s.includes('islam')) return 'Islam';
  if (s.includes('katolik') || s.includes('katholik')) return 'Katolik';
  if (s.includes('kristen') || s.includes('protestan')) return 'Kristen';
  if (s.includes('hindu')) return 'Hindu';
  if (s.includes('buddha') || s.includes('budha')) return 'Buddha';
  if (s.includes('konghucu') || s.includes('khonghucu')) return 'Konghucu';
  return '';
}

export interface ReligionSubjectLike {
  name?: string;
  code?: string;
  kategori?: string;
  agamaKhusus?: string;
}

export function extractSubjectReligion(
  subject?: ReligionSubjectLike | null
): StandardReligion | '' {
  if (!subject) return '';
  const fromField = normalizeAgama(subject.agamaKhusus);
  if (fromField) return fromField;

  const combined = `${subject.name || ''} ${subject.code || ''}`.toLowerCase();
  const isAgamaLike =
    subject.kategori === 'agama' ||
    combined.includes('agama') ||
    combined.includes('paibp') ||
    combined.includes('pabp') ||
    /\bpak\b/.test(combined);
  if (!isAgamaLike) return '';

  return normalizeAgama(combined);
}

export function isReligionSubject(subject?: ReligionSubjectLike | null): boolean {
  if (!subject) return false;
  if (subject.kategori === 'agama' || Boolean(subject.agamaKhusus)) return true;
  const combined = `${subject.name || ''} ${subject.code || ''}`.toLowerCase();
  return (
    combined.includes('pendidikan agama') ||
    combined.includes('paibp') ||
    combined.includes('pabp') ||
    /\bagama\b/.test(combined)
  );
}

export function matchesStudentReligion(
  studentAgama?: string | null,
  subject?: ReligionSubjectLike | null
): boolean {
  if (!subject || !isReligionSubject(subject)) return true;
  const subjRel = extractSubjectReligion(subject);
  if (!subjRel) return true;
  const studRel = normalizeAgama(studentAgama) || 'Islam';
  return studRel === subjRel;
}
