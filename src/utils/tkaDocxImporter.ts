import JSZip from 'jszip';
import mammoth from 'mammoth';
import {
  BenarSalahItem,
  MenjodohkanData,
  TKACpTp,
  TKAJenis,
  TKAQuestion,
} from '../types';
import { TKA_JENIS_LIST, TKA_MAPEL_LIST } from '../data/defaultData';
import { compressDataUrlImage } from './imageUtils';
import { PosisiGambar } from './questionFormat';

export interface TkaDocxParsedItem {
  tempId: string;
  sourceIndex: number;
  sourceFormat: 'tag_block' | 'word_table' | 'numbered_block' | 'json';
  question: TKAQuestion;
  originalJenisTka: TKAJenis;
  hasExplicitPaket: boolean;
  typeBadgeNumber: 1 | 2 | 3 | 4 | 5 | 6;
  typeLabel: string;
  targetKelas: string;
  kodeSubKompetensi: string;
  subKompetensi: string;
  kompetensiTka: string;
  levelKognitif: string;
  waktuMenit: number;
  warnings: string[];
  errors: string[];
}

export interface TkaDocxParseOutput {
  success: boolean;
  fileName: string;
  items: TkaDocxParsedItem[];
  extractedImagesCount: number;
  detectedFormat: string;
  error?: string;
}

export interface ParseTkaDocxOptions {
  defaultPaket: TKAJenis;
  defaultMapel: string;
  defaultKelas?: string;
  cpTpList?: TKACpTp[];
  forceTargetPaket?: boolean;
}

const KNOWN_TAGS = [
  'MULAI_SOAL',
  'AKHIR_SOAL',
  'PAKET_TKA',
  'JENIS_TKA',
  'MATA_PELAJARAN',
  'MAPEL',
  'TARGET_KELAS',
  'KELAS',
  'KODE_SUB_KOMPETENSI',
  'KODE_TP',
  'SUB_KOMPETENSI',
  'KOMPETENSI_TKA',
  'KOMPETENSI',
  'TIPE_SOAL',
  'TIPE',
  'LEVEL_SOAL',
  'KESUKARAN',
  'TINGKAT_KESULITAN',
  'LEVEL_KOGNITIF',
  'KOGNITIF',
  'JUDUL_BACAAN',
  'JUDUL_TEKS',
  'JUDUL',
  'PERTANYAAN',
  'SOAL',
  'GAMBAR_1',
  'GAMBAR1',
  'GAMBAR_2',
  'GAMBAR2',
  'POSISI_GAMBAR',
  'POIN',
  'BOBOT',
  'WAKTU_MENIT',
  'DURASI_MENIT',
  'PEMBAHASAN',
  'RUBRIK',
  'KUNCI_JAWABAN',
  'KUNCI',
  'KUNCI_BS',
  'KUNCI_BENAR_SALAH',
  'JAWABAN',
  'JAWABAN_BENAR_SALAH',
  'PERNYATAAN',
  'DAFTAR_PERNYATAAN',
  'OPSI_A',
  'OPSI_B',
  'OPSI_C',
  'OPSI_D',
  'OPSI_E',
];

function getTypeMeta(tipe: TKAQuestion['tipe']): {
  badge: 1 | 2 | 3 | 4 | 5 | 6;
  label: string;
} {
  switch (tipe) {
    case 'pg':
      return { badge: 1, label: 'Pilihan Ganda' };
    case 'pg_kompleks':
      return { badge: 2, label: 'Pilihan Ganda Kompleks' };
    case 'isian':
      return { badge: 3, label: 'Isian Singkat' };
    case 'benar_salah':
      return { badge: 4, label: 'Benar/Salah' };
    case 'menjodohkan':
      return { badge: 5, label: 'Menjodohkan' };
    case 'uraian':
      return { badge: 6, label: 'Uraian' };
    default:
      return { badge: 1, label: 'Pilihan Ganda' };
  }
}

export function normalizeTkaJenisValue(raw: string | undefined, fallback: TKAJenis): TKAJenis {
  const clean = String(raw || '').trim();
  if (!clean) return fallback;
  const lower = clean.toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ');
  const exact = TKA_JENIS_LIST.find((j) => j.toLowerCase() === lower);
  if (exact) return exact;

  const numMatch = lower.match(/(\d+)/);
  const num = numMatch ? numMatch[1] : '';
  if (num) {
    if (
      lower.includes('try out') ||
      lower.includes('tryout') ||
      /^to\s*\d+/.test(lower) ||
      /\bto\s*\d+\b/.test(lower)
    ) {
      const cand = `Try Out ${num}` as TKAJenis;
      if (TKA_JENIS_LIST.includes(cand)) return cand;
    }
    if (
      lower.includes('simulasi') ||
      /^s\s*\d+/.test(lower) ||
      lower.includes('paket') ||
      lower.includes('latihan')
    ) {
      const cand = `Simulasi ${num}` as TKAJenis;
      if (TKA_JENIS_LIST.includes(cand)) return cand;
    }
  }
  return fallback;
}

export function normalizeTkaMapelValue(raw: string | undefined, fallback: string): string {
  const clean = String(raw || '').trim();
  if (!clean) return fallback;
  const lower = clean.toLowerCase();
  const exact = TKA_MAPEL_LIST.find((m) => m.toLowerCase() === lower);
  if (exact) return exact;

  if (lower.includes('indo')) return 'Bahasa Indonesia';
  if (lower.includes('mat') || lower === 'mtk') return 'Matematika';
  if (lower.includes('ipas') || lower.includes('ipa') || lower.includes('sains') || lower.includes('alam')) {
    return 'IPAS';
  }
  if (lower.includes('inggris') || lower.includes('english')) return 'Bahasa Inggris';
  if (lower.includes('koding') || lower.includes('kka') || lower.includes('artifisial')) {
    return 'Koding dan Kecerdasan Artifisial (KKA)';
  }
  return clean;
}

export function normalizeTkaTipeSoal(raw: string | undefined): TKAQuestion['tipe'] {
  const lower = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ');

  if (!lower) return 'pg';
  if (lower === '2' || lower.includes('kompleks') || lower.includes('mcma') || lower.includes('banyak')) {
    return 'pg_kompleks';
  }
  if (lower === '3' || lower.includes('isian') || lower.includes('singkat') || lower.includes('short')) {
    return 'isian';
  }
  if (lower === '4' || lower.includes('benar') || lower.includes('salah') || lower === 'bs' || lower === 'b/s') {
    return 'benar_salah';
  }
  if (lower === '5' || lower.includes('jodoh') || lower.includes('match') || lower.includes('pasangan')) {
    return 'menjodohkan';
  }
  if (lower === '6' || lower.includes('uraian') || lower.includes('esai') || lower.includes('essay')) {
    return 'uraian';
  }
  if (lower === '1' || lower === 'pg' || lower.includes('pilihan ganda') || lower.includes('ganda')) {
    return 'pg';
  }
  return 'pg';
}

export function normalizeLevelSoal(raw: string | undefined): 'Mudah' | 'Sedang' | 'Sulit' {
  const lower = String(raw || '').trim().toLowerCase();
  if (lower.includes('sulit') || lower.includes('sukar') || lower.includes('hots') || lower.includes('l3')) {
    return 'Sulit';
  }
  if (lower.includes('sedang') || lower.includes('mots') || lower.includes('l2')) {
    return 'Sedang';
  }
  if (lower.includes('mudah') || lower.includes('lots') || lower.includes('l1')) {
    return 'Mudah';
  }
  return 'Sedang';
}

export function normalizePosisiGambar(raw: string | undefined): PosisiGambar {
  const lower = String(raw || '').trim().toLowerCase();
  if (/bawah[\s_]*pertanyaan/.test(lower)) return 'bawah_pertanyaan';
  if (/kanan[\s_]*teks/.test(lower)) return 'kanan_teks';
  return 'bawah_judul';
}

function stripOptionPrefix(val: string): string {
  return String(val || '')
    .trim()
    .replace(/^[A-Ea-e][\.\)]\s+/, '')
    .trim();
}

function isPlaceholderEmpty(val: string | undefined): boolean {
  const t = String(val || '').trim();
  return !t || t === '-' || t === '—' || t.toLowerCase() === 'kosong' || t.toLowerCase() === 'tidak ada';
}

function matchCpTpForQuestion(
  mapel: string,
  kodeSub: string,
  subKomp: string,
  kompTka: string,
  cpTpList?: TKACpTp[]
): { cpId: string; tpId: string } {
  const list = Array.isArray(cpTpList) ? cpTpList : [];
  if (list.length === 0) {
    return { cpId: 'cp_tka_01', tpId: 'tp_01' };
  }
  const mapelLow = mapel.toLowerCase();
  const candidates = list.filter(
    (c) => (c.mataPelajaran || c.mapel || '').toLowerCase() === mapelLow
  );
  const pool = candidates.length > 0 ? candidates : list;

  const kodeLow = kodeSub.trim().toLowerCase();
  const subLow = subKomp.trim().toLowerCase();
  const kompLow = kompTka.trim().toLowerCase();

  for (const cp of pool) {
    for (const tp of cp.tpList || []) {
      const tpKode = (tp.kodeTp || '').trim().toLowerCase();
      const tpTitle = (tp.subKompetensi || tp.judulTp || '').trim().toLowerCase();
      if (kodeLow && tpKode === kodeLow) {
        return { cpId: cp.id, tpId: tp.id };
      }
      if (subLow && tpTitle && (tpTitle.includes(subLow) || subLow.includes(tpTitle))) {
        return { cpId: cp.id, tpId: tp.id };
      }
    }
  }

  if (kompLow) {
    const matchedCp = pool.find((cp) => {
      const cpTitle = (cp.kompetensi || cp.judulCp || cp.deskripsiCp || '').toLowerCase();
      return cpTitle.includes(kompLow) || kompLow.includes(cpTitle);
    });
    if (matchedCp) {
      return {
        cpId: matchedCp.id,
        tpId: matchedCp.tpList?.[0]?.id || 'tp_01',
      };
    }
  }

  return {
    cpId: pool[0].id,
    tpId: pool[0].tpList?.[0]?.id || 'tp_01',
  };
}

function normalizeBenarSalahToken(raw: string | undefined): 'Benar' | 'Salah' | null {
  const clean = String(raw || '')
    .trim()
    .replace(/^[\(\[\{'"`]+|[\)\]\}'"`.,;:]+$/g, '')
    .trim()
    .toLowerCase();
  if (!clean) return null;
  if (
    clean === 'benar' ||
    clean === 'b' ||
    clean === 'true' ||
    clean === 't' ||
    clean === 'betul' ||
    clean === 'ya'
  ) {
    return 'Benar';
  }
  if (
    clean === 'salah' ||
    clean === 's' ||
    clean === 'false' ||
    clean === 'f' ||
    clean === 'keliru' ||
    clean === 'tidak'
  ) {
    return 'Salah';
  }
  return null;
}

function isPureBenarSalahToken(raw: string | undefined): boolean {
  const clean = String(raw || '').trim();
  if (!clean) return false;
  if (normalizeBenarSalahToken(clean) !== null) return true;
  return /^(?:benar\s*\/\s*salah|b\s*\/\s*s|true\s*\/\s*false)$/i.test(clean);
}

function stripStatementPrefix(line: string): string {
  return String(line || '')
    .trim()
    .replace(/^(?:\(\s*\d+\s*\)|\d+\s*[\.\)]|\(?[A-Ha-h]\)|[A-Ha-h]\.|[-•●▪◦*])\s+/, '')
    .trim();
}

function isCheckedCellMark(raw: string | undefined): boolean {
  const t = String(raw || '').trim().toLowerCase();
  if (!t) return false;
  return (
    /^[✓✔☑vxo\*●■1]$/.test(t) ||
    t === 'benar' ||
    t === 'salah' ||
    t === 'b' ||
    t === 's' ||
    t === 'ya' ||
    t === 'true' ||
    t === 'check'
  );
}

function splitInlineStatementAndAnswer(rawLine: string): {
  text: string;
  key: 'Benar' | 'Salah' | null;
} {
  let working = String(rawLine || '').trim();
  if (!working) return { text: '', key: null };

  // 1. Pipe-delimited or Tab-delimited row (e.g. "1 | Pernyataan | ✓ |" or "Pernyataan | Benar")
  const delim = working.includes('|') ? '|' : working.includes('\t') ? '\t' : null;
  if (delim) {
    const rawCells = working.split(delim).map((c) => c.trim());
    // Strip leading/trailing empty cells from markdown-like pipes
    while (rawCells.length > 1 && !rawCells[0]) rawCells.shift();
    if (rawCells.length >= 2) {
      // Case: 3 or 4 columns with Benar & Salah columns at the end (e.g. "1 | Pernyataan | ✓ |" or "Pernyataan | | ✓")
      if (rawCells.length >= 3) {
        const lastCell = rawCells[rawCells.length - 1];
        const prevCell = rawCells[rawCells.length - 2];
        const prevMarked = isCheckedCellMark(prevCell);
        const lastMarked = isCheckedCellMark(lastCell);
        const prevValidPairCell = !prevCell || prevMarked;
        const lastValidPairCell = !lastCell || lastMarked;
        if (prevValidPairCell && lastValidPairCell && prevMarked !== lastMarked) {
          let key: 'Benar' | 'Salah' | null = null;
          if (prevMarked && !lastMarked) {
            key = normalizeBenarSalahToken(prevCell) || 'Benar';
          } else if (lastMarked && !prevMarked) {
            key = normalizeBenarSalahToken(lastCell) || 'Salah';
          }
          const leftCells = rawCells.slice(0, rawCells.length - 2).filter(Boolean);
          const stmtCells =
            leftCells.length >= 2 && /^\d+[\.\)]?$/.test(leftCells[0])
              ? leftCells.slice(1)
              : leftCells;
          const stmtText = stripStatementPrefix(stmtCells.join(' ').trim());
          if (stmtText && !isPureBenarSalahToken(stmtText)) {
            return { text: stmtText, key };
          }
        }
      }

      // Case: 2 or 3 columns ending in explicit Benar/Salah answer
      const tail = rawCells[rawCells.length - 1];
      const tailKey = normalizeBenarSalahToken(tail);
      if (tailKey) {
        const leftCells = rawCells.slice(0, rawCells.length - 1).filter(Boolean);
        const stmtCells =
          leftCells.length >= 2 && /^\d+[\.\)]?$/.test(leftCells[0])
            ? leftCells.slice(1)
            : leftCells;
        const stmtText = stripStatementPrefix(stmtCells.join(' ').trim());
        if (stmtText && !isPureBenarSalahToken(stmtText)) {
          return { text: stmtText, key: tailKey };
        }
      }
    }
  }

  // 2. Trailing arrow/equals/colon: "Pernyataan -> Benar" or "Pernyataan : Salah"
  const arrowMatch = working.match(
    /^(.+?)\s*(?:->|→|=>|=|:)\s*(Benar|Salah|True|False|B|S)\s*$/i
  );
  if (arrowMatch) {
    const candText = stripStatementPrefix(arrowMatch[1]);
    const candKey = normalizeBenarSalahToken(arrowMatch[2]);
    if (candText && candKey && !isPureBenarSalahToken(candText)) {
      return { text: candText, key: candKey };
    }
  }

  // 3. Trailing parenthesized or bracketed key: "Pernyataan (Benar)" or "Pernyataan [Salah]"
  const parenMatch = working.match(
    /^(.+?)\s*[\(\[]\s*(?:Kunci\s*[:=]\s*)?(Benar|Salah|True|False|B|S)\s*[\)\]]\s*$/i
  );
  if (parenMatch) {
    const candText = stripStatementPrefix(parenMatch[1]);
    const candKey = normalizeBenarSalahToken(parenMatch[2]);
    if (candText && candKey && !isPureBenarSalahToken(candText)) {
      return { text: candText, key: candKey };
    }
  }

  // 4. Trailing em-dash/hyphen key: "Pernyataan - Benar" or "Pernyataan — Salah"
  const dashMatch = working.match(/^(.+?)\s+[—–-]\s+(Benar|Salah|True|False)\s*$/i);
  if (dashMatch) {
    const candText = stripStatementPrefix(dashMatch[1]);
    const candKey = normalizeBenarSalahToken(dashMatch[2]);
    if (candText && candKey && !isPureBenarSalahToken(candText)) {
      return { text: candText, key: candKey };
    }
  }

  return { text: stripStatementPrefix(working), key: null };
}

function isBenarSalahTableHeaderLine(line: string): boolean {
  const lower = line.toLowerCase();
  if (!lower.includes('|') && !lower.includes('\t')) return false;
  return (
    (lower.includes('pernyataan') || lower.includes('kalimat') || lower.includes('uraian')) &&
    (lower.includes('benar') || lower.includes('salah') || lower.includes('jawaban') || lower.includes('kunci'))
  );
}

function extractBenarSalahStatementsFromText(pertanyaanRaw: string): {
  cleanedPertanyaan: string;
  items: Array<{ text: string; key: 'Benar' | 'Salah' | null }>;
} {
  const rawLines = String(pertanyaanRaw || '').split('\n');
  if (rawLines.length === 0) {
    return { cleanedPertanyaan: '', items: [] };
  }

  // Filter out trailing standalone "Kunci: ..." line if accidentally left in PERTANYAAN
  const workLines = [...rawLines];

  // Pattern A: Pipe-table or tab-table rows embedded inside PERTANYAAN
  const pipeItems: Array<{ lineIdx: number; text: string; key: 'Benar' | 'Salah' | null }> = [];
  const headerLineIndices = new Set<number>();

  workLines.forEach((line, idx) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    if (isBenarSalahTableHeaderLine(trimmed)) {
      headerLineIndices.add(idx);
      return;
    }
    if (trimmed.includes('|') || trimmed.includes('\t')) {
      const parsed = splitInlineStatementAndAnswer(trimmed);
      if (parsed.text && !isPureBenarSalahToken(parsed.text)) {
        // Also extract plain 2-col "No | Pernyataan" or "Pernyataan | " rows
        pipeItems.push({ lineIdx: idx, text: parsed.text, key: parsed.key });
      }
    }
  });

  if (pipeItems.length > 0 && (headerLineIndices.size > 0 || pipeItems.some((p) => p.key !== null))) {
    const removeSet = new Set<number>([...headerLineIndices, ...pipeItems.map((p) => p.lineIdx)]);
    const cleaned = workLines
      .filter((_, idx) => !removeSet.has(idx))
      .join('\n')
      .replace(/^\n+|\n+$/g, '');
    return {
      cleanedPertanyaan: cleaned,
      items: pipeItems.map(({ text, key }) => ({ text, key })),
    };
  }

  // Pattern B: Trailing numbered / lettered / bulleted statement list inside PERTANYAAN
  const isNumberedStmt = (t: string) => /^(?:\(\s*\d+\s*\)|\d+\s*[\.\)])\s+\S+/.test(t);
  const isLetteredStmt = (t: string) => /^(?:\(\s*[A-Ha-h]\s*\)|[A-Ha-h]\s*[\.\)])\s+\S+/.test(t);
  const isBulletedStmt = (t: string) => /^[-•●▪◦*]\s+\S+/.test(t);

  // Locate the last non-empty line block that looks like a list
  let endIdx = workLines.length - 1;
  while (endIdx >= 0 && !workLines[endIdx].trim()) endIdx--;

  // Ignore trailing "Benar / Salah" prompt or "Kunci: ..." line if sitting below list
  if (endIdx >= 0 && /^(?:kunci|jawaban)\s*[:=]/i.test(workLines[endIdx].trim())) {
    endIdx--;
    while (endIdx >= 0 && !workLines[endIdx].trim()) endIdx--;
  }

  if (endIdx >= 0) {
    const lastTrim = workLines[endIdx].trim();
    let matcher: ((t: string) => boolean) | null = null;
    if (isNumberedStmt(lastTrim)) matcher = isNumberedStmt;
    else if (isLetteredStmt(lastTrim)) matcher = isLetteredStmt;
    else if (isBulletedStmt(lastTrim)) matcher = isBulletedStmt;

    if (matcher) {
      const listIndices: number[] = [];
      let cursor = endIdx;
      while (cursor >= 0) {
        const curTrim = workLines[cursor].trim();
        if (!curTrim) {
          cursor--;
          continue;
        }
        if (matcher(curTrim)) {
          listIndices.unshift(cursor);
          cursor--;
        } else {
          break;
        }
      }

      const candidateItems = listIndices.map((idx) =>
        splitInlineStatementAndAnswer(workLines[idx].trim())
      );
      const validItems = candidateItems.filter(
        (it) => it.text && !isPureBenarSalahToken(it.text)
      );

      // Ensure we didn't accidentally pull in just "A. Benar", "B. Salah"
      if (validItems.length >= 1 && validItems.length === candidateItems.length) {
        const removeSet = new Set(listIndices);
        const cleaned = workLines
          .filter((_, idx) => !removeSet.has(idx))
          .join('\n')
          .replace(/^\n+|\n+$/g, '');
        return {
          cleanedPertanyaan: cleaned,
          items: validItems,
        };
      }
    }
  }

  // Pattern C: Lines immediately following an instruction prompt like
  // "Tentukan Benar atau Salah untuk pernyataan berikut:" or "Pernyataan:"
  const promptIdx = workLines.findIndex((line) => {
    const t = line.trim();
    return (
      /(?:tentukan|berilah|nyatakan|cek|pilihlah).*?(?:benar\s*(?:atau|\/|-)\s*salah|pernyataan\s*(?:berikut|di\s*bawah))/i.test(
        t
      ) || /^pernyataan\s*:?$/i.test(t)
    );
  });

  if (promptIdx >= 0 && promptIdx < workLines.length - 1) {
    const afterLines = workLines
      .slice(promptIdx + 1)
      .map((l, relIdx) => ({ raw: l.trim(), absIdx: promptIdx + 1 + relIdx }))
      .filter((entry) => entry.raw && !/^(?:benar|salah|kunci|jawaban)\s*[:=]?$/i.test(entry.raw));

    const parsedAfter = afterLines
      .map((entry) => ({
        absIdx: entry.absIdx,
        ...splitInlineStatementAndAnswer(entry.raw),
      }))
      .filter((it) => it.text && !isPureBenarSalahToken(it.text));

    if (parsedAfter.length >= 1) {
      const keepUntil = /^pernyataan\s*:?$/i.test(workLines[promptIdx].trim())
        ? promptIdx
        : promptIdx + 1;
      const cleaned = workLines
        .slice(0, keepUntil)
        .join('\n')
        .replace(/^\n+|\n+$/g, '');
      return {
        cleanedPertanyaan: cleaned,
        items: parsedAfter.map(({ text, key }) => ({ text, key })),
      };
    }
  }

  return { cleanedPertanyaan: pertanyaanRaw, items: [] };
}

function tryExtractBenarSalahTable(
  rows: ExtractedParagraph[][]
): Array<{ text: string; key: 'Benar' | 'Salah' | null }> | null {
  if (!rows || rows.length === 0) return null;
  const colCount = Math.max(...rows.map((r) => r.length));
  if (colCount < 2 || colCount > 5) return null;

  const firstCells = rows[0].map((c) => c.text.trim());
  const firstLower = firstCells.map((t) => t.toLowerCase());

  // Never hijack full question-bank tables that contain [PAKET_TKA], [TIPE_SOAL], or [PERTANYAAN]
  const joinedHeader = firstLower.join(' ');
  if (
    joinedHeader.includes('paket') ||
    joinedHeader.includes('tipe_soal') ||
    joinedHeader.includes('tipe soal') ||
    joinedHeader.includes('mata_pelajaran') ||
    joinedHeader.includes('pertanyaan') ||
    rows.some((r) => /^\[?(?:MULAI_SOAL|PERTANYAAN|PAKET_TKA|TIPE_SOAL)\]?$/i.test(r[0]?.text.trim() || ''))
  ) {
    return null;
  }

  let stmtCol = -1;
  let benarCol = -1;
  let salahCol = -1;
  let answerCol = -1;
  let startRow = 0;

  // Detect header row explicitly
  firstLower.forEach((cell, idx) => {
    if (
      stmtCol === -1 &&
      (cell.includes('pernyataan') ||
        cell.includes('kalimat') ||
        cell.includes('uraian') ||
        cell.includes('aspek'))
    ) {
      stmtCol = idx;
    } else if (cell === 'benar' || cell === 'b' || cell === 'true') {
      benarCol = idx;
    } else if (cell === 'salah' || cell === 's' || cell === 'false') {
      salahCol = idx;
    } else if (
      cell.includes('jawaban') ||
      cell.includes('kunci') ||
      cell === 'b/s' ||
      cell === 'benar/salah' ||
      cell === 'benar / salah' ||
      cell === 'keterangan' ||
      cell === 'status'
    ) {
      answerCol = idx;
    }
  });

  const hasExplicitHeader =
    stmtCol !== -1 && (benarCol !== -1 || salahCol !== -1 || answerCol !== -1);

  if (hasExplicitHeader) {
    startRow = 1;
  } else {
    // Heuristic for headerless Benar/Salah tables inside a question
    const sampleRows = rows.filter((r) => r.some((c) => c.text.trim()));
    if (sampleRows.length === 0) return null;

    if (colCount === 2) {
      const col1Answers = sampleRows.filter((r) =>
        isPureBenarSalahToken(r[1]?.text.trim() || '')
      ).length;
      if (col1Answers >= Math.max(1, Math.ceil(sampleRows.length * 0.5))) {
        stmtCol = 0;
        answerCol = 1;
      }
    } else if (colCount === 3) {
      const col0IsNum = sampleRows.every((r) => /^\d+[\.\)]?$/.test((r[0]?.text || '').trim()));
      const col2Answers = sampleRows.filter((r) =>
        isPureBenarSalahToken(r[2]?.text.trim() || '')
      ).length;
      if (col0IsNum && col2Answers >= 1) {
        stmtCol = 1;
        answerCol = 2;
      } else {
        const lastTwoMarks = sampleRows.filter(
          (r) => isCheckedCellMark(r[1]?.text) || isCheckedCellMark(r[2]?.text)
        ).length;
        if (lastTwoMarks >= 1) {
          stmtCol = 0;
          benarCol = 1;
          salahCol = 2;
        }
      }
    } else if (colCount === 4) {
      const col0IsNum = sampleRows.every(
        (r) => !r[0]?.text.trim() || /^\d+[\.\)]?$/.test((r[0]?.text || '').trim())
      );
      const lastTwoMarks = sampleRows.filter(
        (r) => isCheckedCellMark(r[2]?.text) || isCheckedCellMark(r[3]?.text)
      ).length;
      if (col0IsNum && lastTwoMarks >= 1) {
        stmtCol = 1;
        benarCol = 2;
        salahCol = 3;
      }
    }
  }

  if (stmtCol === -1) return null;

  const extracted: Array<{ text: string; key: 'Benar' | 'Salah' | null }> = [];
  for (let rIdx = startRow; rIdx < rows.length; rIdx++) {
    const row = rows[rIdx];
    const rawStmt = (row[stmtCol]?.text || '').trim();
    if (!rawStmt) continue;
    if (/^(?:pernyataan|no\.?)$/i.test(rawStmt)) continue;

    let key: 'Benar' | 'Salah' | null = null;
    if (benarCol !== -1 && salahCol !== -1) {
      const bText = (row[benarCol]?.text || '').trim();
      const sText = (row[salahCol]?.text || '').trim();
      const bMark = isCheckedCellMark(bText);
      const sMark = isCheckedCellMark(sText);
      if (bMark && !sMark) {
        key = normalizeBenarSalahToken(bText) || 'Benar';
      } else if (sMark && !bMark) {
        key = normalizeBenarSalahToken(sText) || 'Salah';
      }
    } else if (answerCol !== -1) {
      key = normalizeBenarSalahToken(row[answerCol]?.text || '');
    }

    const inlineSplit = splitInlineStatementAndAnswer(rawStmt);
    const finalStmt = inlineSplit.text || stripStatementPrefix(rawStmt);
    const finalKey = key || inlineSplit.key;

    if (finalStmt && !isPureBenarSalahToken(finalStmt)) {
      extracted.push({ text: finalStmt, key: finalKey });
    }
  }

  return extracted.length > 0 ? extracted : null;
}

function parseBenarSalahKeyList(
  rawKey: string,
  count: number,
  opsiMap?: Record<string, string>
): Array<'Benar' | 'Salah'> {
  const tokens: Array<'Benar' | 'Salah'> = [];
  const raw = String(rawKey || '').trim();
  if (!raw) {
    return Array.from({ length: count }, () => 'Benar');
  }

  // Handle numbered map e.g. "1: Benar, 2: Salah, 3: B, 4: S" or "1. B 2. S"
  const byIndex: Record<number, 'Benar' | 'Salah'> = {};
  const numberedMatches = [
    ...raw.matchAll(/(?:^|[\s,;|\n])(\d+)\s*[:.\-\)]\s*(benar|salah|b|s|true|false)\b/gi),
  ];
  if (numberedMatches.length > 0) {
    numberedMatches.forEach((m) => {
      const idx = parseInt(m[1], 10) - 1;
      const parsed = normalizeBenarSalahToken(m[2]);
      if (idx >= 0 && parsed) {
        byIndex[idx] = parsed;
      }
    });
    return Array.from({ length: count }, (_, idx) => byIndex[idx] || 'Benar');
  }

  // Delimited list: "Benar, Salah, Benar" / "B; S; B" / "Benar | Salah" / "Benar - Salah"
  const parts = raw
    .split(/[,;\n|]+/)
    .map((p) => p.trim())
    .filter(Boolean);
  parts.forEach((p) => {
    const clean = p.replace(/^\d+\s*[\.\):\-]\s*/, '').trim();
    const direct = normalizeBenarSalahToken(clean);
    if (direct) {
      tokens.push(direct);
      return;
    }
    // Check dash/space separated words inside a single chunk, e.g. "B - S - B" or "Benar Salah Benar"
    const subParts = clean.split(/[\s\-–—\/]+/).filter(Boolean);
    if (subParts.length > 1) {
      const subTokens = subParts
        .map((sp) => normalizeBenarSalahToken(sp))
        .filter((t): t is 'Benar' | 'Salah' => t !== null);
      if (subTokens.length === subParts.length) {
        tokens.push(...subTokens);
        return;
      }
    }
    // Compact sequence like "BSBS" when matching count >= 2
    if (count >= 2 && /^[BSbs]{2,}$/.test(clean)) {
      clean
        .toUpperCase()
        .split('')
        .forEach((ch) => tokens.push(ch === 'S' ? 'Salah' : 'Benar'));
      return;
    }
    // Letter reference to OPSI_A / OPSI_B if author mapped A=Benar, B=Salah
    if (opsiMap && /^[A-Ea-e]$/.test(clean)) {
      const mapped = normalizeBenarSalahToken(opsiMap[clean.toUpperCase()]);
      if (mapped) tokens.push(mapped);
    }
  });

  if (tokens.length === 0) {
    return Array.from({ length: count }, () => 'Benar');
  }
  return Array.from({ length: count }, (_, idx) => tokens[idx] || 'Benar');
}

function parseMenjodohkanKeyMap(
  rawKey: string,
  leftCount: number,
  rightCount: number
): Record<string, string> {
  const pasangan: Record<string, string> = {};
  const raw = String(rawKey || '').trim();
  const pairs = [...raw.matchAll(/(\d+)\s*(?:->|→|=>|[:=\-])\s*([A-Ha-h])/gi)];
  pairs.forEach((m) => {
    const leftNum = String(parseInt(m[1], 10));
    const rightLetter = m[2].toUpperCase();
    pasangan[leftNum] = rightLetter;
  });

  if (Object.keys(pasangan).length === 0 && raw) {
    const letters = raw
      .split(/[,;\n|]+/)
      .map((s) => s.trim().toUpperCase().replace(/[^A-H]/g, ''))
      .filter(Boolean);
    for (let i = 0; i < leftCount; i++) {
      const fallbackLetter = letters[i] || String.fromCharCode(65 + (i % Math.max(1, rightCount)));
      pasangan[String(i + 1)] = fallbackLetter;
    }
  } else {
    for (let i = 0; i < leftCount; i++) {
      const k = String(i + 1);
      if (!pasangan[k]) {
        pasangan[k] = String.fromCharCode(65 + (i % Math.max(1, rightCount)));
      }
    }
  }
  return pasangan;
}

function getMimeFromFilename(targetPath: string): string {
  const lower = targetPath.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.svg')) return 'image/svg+xml';
  if (lower.endsWith('.bmp')) return 'image/bmp';
  return 'image/png';
}

interface ExtractedParagraph {
  text: string;
  imageRelIds: string[];
}

interface ExtractedDocElement {
  kind: 'paragraph' | 'table';
  paragraph?: ExtractedParagraph;
  tableRows?: ExtractedParagraph[][];
}

function extractMathOmmlText(node: Element): string {
  const local = node.localName || node.nodeName.split(':').pop() || '';
  if (local === 't') {
    return node.textContent || '';
  }
  if (local === 'f') {
    // OMML Fraction: <m:num> / <m:den>
    let numText = '';
    let denText = '';
    for (const child of Array.from(node.children)) {
      const cLocal = child.localName || child.nodeName.split(':').pop() || '';
      if (cLocal === 'num') numText = extractMathOmmlText(child).trim();
      else if (cLocal === 'den') denText = extractMathOmmlText(child).trim();
    }
    if (numText || denText) {
      return `${numText}/${denText}`;
    }
  }
  if (local === 'sSup') {
    let base = '';
    let sup = '';
    for (const child of Array.from(node.children)) {
      const cLocal = child.localName || child.nodeName.split(':').pop() || '';
      if (cLocal === 'e') base = extractMathOmmlText(child);
      else if (cLocal === 'sup') sup = extractMathOmmlText(child);
    }
    return `${base}^${sup}`;
  }
  if (local === 'sSub') {
    let base = '';
    let sub = '';
    for (const child of Array.from(node.children)) {
      const cLocal = child.localName || child.nodeName.split(':').pop() || '';
      if (cLocal === 'e') base = extractMathOmmlText(child);
      else if (cLocal === 'sub') sub = extractMathOmmlText(child);
    }
    return `${base}_${sub}`;
  }
  if (local === 'rad') {
    let expr = '';
    for (const child of Array.from(node.children)) {
      const cLocal = child.localName || child.nodeName.split(':').pop() || '';
      if (cLocal === 'e') expr = extractMathOmmlText(child);
    }
    return `√(${expr})`;
  }
  return Array.from(node.children).map((c) => extractMathOmmlText(c)).join('');
}

function extractParagraphNode(pEl: Element): ExtractedParagraph {
  const chunks: string[] = [];
  const imageRelIds: string[] = [];

  const walk = (node: Node) => {
    if (node.nodeType !== 1) return;
    const el = node as Element;
    const local = el.localName || el.nodeName.split(':').pop() || '';

    if (local === 'oMath' || local === 'oMathPara') {
      chunks.push(extractMathOmmlText(el));
      return;
    }

    if (local === 't') {
      chunks.push(el.textContent || '');
      return;
    }

    if (local === 'br' || local === 'cr') {
      chunks.push('\n');
      return;
    }

    if (local === 'tab') {
      chunks.push('\t');
      return;
    }

    if (local === 'sym') {
      const charAttr = el.getAttribute('w:char') || el.getAttribute('char');
      if (charAttr) {
        const code = parseInt(charAttr, 16);
        if (!Number.isNaN(code)) {
          chunks.push(String.fromCharCode(code));
          return;
        }
      }
    }

    if (local === 'blip') {
      const rId =
        el.getAttribute('r:embed') ||
        el.getAttribute('embed') ||
        el.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'embed');
      if (rId) imageRelIds.push(rId);
    }

    if (local === 'imagedata') {
      const rId =
        el.getAttribute('r:id') ||
        el.getAttribute('id') ||
        el.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
      if (rId) imageRelIds.push(rId);
    }

    for (const child of Array.from(el.childNodes)) {
      walk(child);
    }
  };

  walk(pEl);

  return {
    text: chunks.join('').replace(/\r/g, ''),
    imageRelIds,
  };
}

function parseTableNode(tblEl: Element): ExtractedParagraph[][] {
  const rows: ExtractedParagraph[][] = [];
  for (const rowNode of Array.from(tblEl.children)) {
    const rLocal = rowNode.localName || rowNode.nodeName.split(':').pop() || '';
    if (rLocal !== 'tr') continue;
    const rowCells: ExtractedParagraph[] = [];
    for (const cellNode of Array.from(rowNode.children)) {
      const cLocal = cellNode.localName || cellNode.nodeName.split(':').pop() || '';
      if (cLocal !== 'tc') continue;
      const cellLines: string[] = [];
      const cellImages: string[] = [];
      for (const child of Array.from(cellNode.children)) {
        const chLocal = child.localName || child.nodeName.split(':').pop() || '';
        if (chLocal === 'p') {
          const parsedP = extractParagraphNode(child);
          cellLines.push(parsedP.text);
          cellImages.push(...parsedP.imageRelIds);
        }
      }
      rowCells.push({
        text: cellLines.join('\n').trim(),
        imageRelIds: cellImages,
      });
    }
    if (rowCells.length > 0) rows.push(rowCells);
  }
  return rows;
}

interface BuildQuestionInput {
  fields: Record<string, string>;
  opsiMap: Record<string, string>;
  pernyataanMap: Record<number, string>;
  pernyataanKunciMap?: Record<number, 'Benar' | 'Salah'>;
  premisMap: Record<number, string>;
  responMap: Record<string, string>;
  embeddedImages: string[];
  sourceIndex: number;
  sourceFormat: TkaDocxParsedItem['sourceFormat'];
  options: ParseTkaDocxOptions;
}

function buildParsedTkaItem(input: BuildQuestionInput): TkaDocxParsedItem | null {
  const {
    fields,
    opsiMap,
    pernyataanMap,
    pernyataanKunciMap = {},
    premisMap,
    responMap,
    embeddedImages,
    sourceIndex,
    sourceFormat,
    options,
  } = input;

  const warnings: string[] = [];
  const errors: string[] = [];

  const rawPaketTag = (fields.PAKET_TKA || fields.JENIS_TKA || '').trim();
  const parsedFileJenisTka = normalizeTkaJenisValue(rawPaketTag, options.defaultPaket);
  const jenisTka = options.forceTargetPaket ? options.defaultPaket : parsedFileJenisTka;
  const mapel = normalizeTkaMapelValue(
    fields.MATA_PELAJARAN || fields.MAPEL,
    options.defaultMapel
  );
  const targetKelas = (fields.TARGET_KELAS || fields.KELAS || options.defaultKelas || 'Kelas 6').trim();
  const kodeSubKompetensi = (fields.KODE_SUB_KOMPETENSI || fields.KODE_TP || '').trim();
  const subKompetensi = (fields.SUB_KOMPETENSI || '').trim();
  const kompetensiTka = (fields.KOMPETENSI_TKA || fields.KOMPETENSI || '').trim();
  const levelKognitif = (fields.LEVEL_KOGNITIF || fields.KOGNITIF || 'L2 - Aplikasi').trim();
  const tingkatKesulitan = normalizeLevelSoal(
    fields.LEVEL_SOAL || fields.KESUKARAN || fields.TINGKAT_KESULITAN
  );

  const tipe = normalizeTkaTipeSoal(fields.TIPE_SOAL || fields.TIPE);
  const judulTeks = (fields.JUDUL_BACAAN || fields.JUDUL_TEKS || fields.JUDUL || '').trim() || undefined;
  const pertanyaanRaw = (fields.PERTANYAAN || fields.SOAL || '').replace(/^\n+|\n+$/g, '');
  let effectivePertanyaan = pertanyaanRaw;

  const bobotNum = parseInt(String(fields.POIN || fields.BOBOT || '10').replace(/[^\d]/g, ''), 10);
  const bobot = Number.isFinite(bobotNum) && bobotNum > 0 ? bobotNum : 10;

  const waktuNum = parseInt(
    String(fields.WAKTU_MENIT || fields.DURASI_MENIT || '60').replace(/[^\d]/g, ''),
    10
  );
  const waktuMenit = Number.isFinite(waktuNum) && waktuNum > 0 ? waktuNum : 60;

  const posisiGambar = normalizePosisiGambar(fields.POSISI_GAMBAR);

  // Image resolution: explicit URL/data URI in [GAMBAR_1]/[GAMBAR_2] OR embedded image(s) from docx
  const resolveImageSlot = (rawSlot: string | undefined, fallbackImg?: string): string | undefined => {
    const trimmed = String(rawSlot || '').trim();
    if (/^(data:image\/|https?:\/\/)/i.test(trimmed)) return trimmed;
    return fallbackImg || undefined;
  };
  let nextMediaCursor = 0;
  const pullNextMedia = () => {
    const img = embeddedImages[nextMediaCursor];
    if (img) nextMediaCursor++;
    return img;
  };
  const gambarUrl = resolveImageSlot(fields.GAMBAR_1 || fields.GAMBAR1, pullNextMedia());
  const gambarUrl2 = resolveImageSlot(fields.GAMBAR_2 || fields.GAMBAR2, pullNextMedia());

  const rawKey = (
    fields.KUNCI_JAWABAN ||
    fields.KUNCI ||
    fields.KUNCI_BS ||
    fields.KUNCI_BENAR_SALAH ||
    fields.JAWABAN_BENAR_SALAH ||
    fields.JAWABAN ||
    ''
  ).trim();
  const rawPembahasan = (fields.PEMBAHASAN || '').trim();

  let opsi: string[] | undefined = undefined;
  let kunciJawaban: string | string[] = rawKey;
  let benarSalahItems: BenarSalahItem[] | undefined = undefined;
  let menjodohkanData: MenjodohkanData | undefined = undefined;
  let rubrik: string | undefined = (fields.RUBRIK || '').trim() || undefined;

  if (tipe === 'pg') {
    const collected = ['A', 'B', 'C', 'D', 'E']
      .map((letter) => stripOptionPrefix(opsiMap[letter] || ''))
      .filter((val) => !isPlaceholderEmpty(val));
    if (collected.length < 2) {
      errors.push('Pilihan Ganda minimal membutuhkan 2 opsi ([OPSI_A], [OPSI_B], dst.).');
    }
    opsi = collected;
    const singleKeyMatch = rawKey.toUpperCase().match(/[A-E]/);
    kunciJawaban = singleKeyMatch ? singleKeyMatch[0] : 'A';
    if (!singleKeyMatch) {
      warnings.push('Kunci Pilihan Ganda belum jelas; sementara diset ke A.');
    }
  } else if (tipe === 'pg_kompleks') {
    const collected = ['A', 'B', 'C', 'D', 'E']
      .map((letter) => stripOptionPrefix(opsiMap[letter] || ''))
      .filter((val) => !isPlaceholderEmpty(val));
    if (collected.length < 2) {
      errors.push('PG Kompleks minimal membutuhkan 2 opsi jawaban.');
    }
    opsi = collected;
    const multiKeys = Array.from(
      new Set(
        rawKey
          .toUpperCase()
          .split(/[,;\s\/|&]+/)
          .map((tok) => tok.replace(/[^A-E]/g, ''))
          .filter((tok) => tok.length === 1)
      )
    );
    if (multiKeys.length === 0) {
      warnings.push('Kunci PG Kompleks kosong; sementara diset ke [A].');
      kunciJawaban = ['A'];
    } else {
      kunciJawaban = multiKeys;
    }
  } else if (tipe === 'isian') {
    opsi = undefined;
    kunciJawaban = rawKey;
    if (!rawKey) {
      errors.push('Kunci jawaban Isian Singkat wajib diisi.');
    }
  } else if (tipe === 'benar_salah') {
    const indices = Object.keys(pernyataanMap)
      .map((k) => Number(k))
      .filter((n) => !Number.isNaN(n))
      .sort((a, b) => a - b);

    const parsedMapEntries = indices
      .map((idx) => ({
        idx,
        ...splitInlineStatementAndAnswer((pernyataanMap[idx] || '').trim()),
      }))
      .filter((entry) => !isPlaceholderEmpty(entry.text));

    let swappedKeys: Array<'Benar' | 'Salah' | null> = [];
    let resolvedEntries: Array<{ text: string; key: 'Benar' | 'Salah' | null; explicitIdx?: number }> = [];

    if (
      parsedMapEntries.length > 0 &&
      parsedMapEntries.every((entry) => isPureBenarSalahToken(entry.text))
    ) {
      // Penulis mengisi [PERNYATAAN_N] dengan token "Benar"/"Salah" sementara pernyataan ada di [PERTANYAAN]
      swappedKeys = parsedMapEntries.map((entry) => normalizeBenarSalahToken(entry.text));
    } else if (parsedMapEntries.length > 0) {
      resolvedEntries = parsedMapEntries.map((entry) => ({
        text: entry.text,
        key: entry.key || pernyataanKunciMap[entry.idx] || null,
        explicitIdx: entry.idx,
      }));
    }

    // Jika tag [PERNYATAAN] tunggal dipakai sebagai kolom tabel / blok baris
    if (resolvedEntries.length === 0 && (fields.PERNYATAAN || fields.DAFTAR_PERNYATAAN)) {
      const rawBlock = (fields.PERNYATAAN || fields.DAFTAR_PERNYATAAN || '').trim();
      const blockLines = rawBlock
        .split(/\n+/)
        .map((l) => splitInlineStatementAndAnswer(l))
        .filter((it) => it.text && !isPlaceholderEmpty(it.text));
      if (blockLines.length > 0 && !blockLines.every((it) => isPureBenarSalahToken(it.text))) {
        resolvedEntries = blockLines.map((it, i) => ({
          text: it.text,
          key: it.key || pernyataanKunciMap[i + 1] || null,
        }));
      } else if (blockLines.length > 0 && swappedKeys.length === 0) {
        swappedKeys = blockLines.map((it) => normalizeBenarSalahToken(it.text));
      }
    }

    // Fallback ke OPSI_A..E HANYA jika isi opsi bukan sekadar label "Benar"/"Salah"
    if (resolvedEntries.length === 0) {
      const rawOpsiLines = ['A', 'B', 'C', 'D', 'E']
        .map((l) => stripOptionPrefix(opsiMap[l] || ''))
        .filter((v) => !isPlaceholderEmpty(v));

      const flatOpsiLines = rawOpsiLines.flatMap((v) =>
        v.split('\n').map((line) => line.trim()).filter(Boolean)
      );
      const nonBsLinesFromOpsi = flatOpsiLines
        .filter((line) => !isPureBenarSalahToken(line))
        .map((line) => splitInlineStatementAndAnswer(line))
        .filter((it) => it.text && !isPureBenarSalahToken(it.text));

      const opsiCandidates = rawOpsiLines
        .map((v) => splitInlineStatementAndAnswer(v))
        .filter((it) => it.text);

      if (
        opsiCandidates.length > 0 &&
        !opsiCandidates.every((it) => isPureBenarSalahToken(it.text))
      ) {
        const hasMixedBsLabel = flatOpsiLines.some((line) => isPureBenarSalahToken(line));
        const chosen = hasMixedBsLabel ? nonBsLinesFromOpsi : opsiCandidates;
        if (chosen.length > 0) {
          resolvedEntries = chosen.map((it, i) => ({
            text: it.text,
            key: it.key || pernyataanKunciMap[i + 1] || null,
          }));
        }
      }
    }

    // Ekstrak pernyataan dari dalam teks [PERTANYAAN] jika pernyataan masih menempel di soal
    if (resolvedEntries.length === 0 && effectivePertanyaan.trim()) {
      const extracted = extractBenarSalahStatementsFromText(effectivePertanyaan);
      if (extracted.items.length > 0) {
        resolvedEntries = extracted.items.map((it, i) => ({
          text: it.text,
          key: it.key || pernyataanKunciMap[i + 1] || null,
        }));
        effectivePertanyaan =
          extracted.cleanedPertanyaan.trim() ||
          'Tentukan Benar atau Salah untuk setiap pernyataan berikut!';
      }
    } else if (resolvedEntries.length > 0 && effectivePertanyaan.trim()) {
      // Jika pernyataan sudah tersedia di pernyataanMap, bersihkan sisa tabel pipe Benar/Salah bila ikut terbawa ke soal
      const lines = effectivePertanyaan.split('\n');
      const cleanedLines = lines.filter((line) => {
        const t = line.trim();
        if (!t) return true;
        if (isBenarSalahTableHeaderLine(t)) return false;
        if ((t.includes('|') || t.includes('\t')) && splitInlineStatementAndAnswer(t).key !== null) {
          return false;
        }
        return true;
      });
      if (cleanedLines.length !== lines.length) {
        effectivePertanyaan =
          cleanedLines.join('\n').replace(/^\n+|\n+$/g, '') ||
          'Tentukan Benar atau Salah untuk setiap pernyataan berikut!';
      }
    }

    if (resolvedEntries.length === 0) {
      errors.push('Benar/Salah membutuhkan minimal 1 pernyataan ([PERNYATAAN_1], dst.).');
    }

    const fallbackKeys = parseBenarSalahKeyList(rawKey, resolvedEntries.length, opsiMap);
    const hasAnyKey =
      Boolean(rawKey) ||
      swappedKeys.some(Boolean) ||
      Object.keys(pernyataanKunciMap).length > 0 ||
      resolvedEntries.some((it) => it.key !== null);

    benarSalahItems = resolvedEntries.map((entry, idx) => {
      const itemKey =
        entry.key ||
        (entry.explicitIdx ? pernyataanKunciMap[entry.explicitIdx] : undefined) ||
        pernyataanKunciMap[idx + 1] ||
        swappedKeys[idx] ||
        fallbackKeys[idx] ||
        'Benar';
      return {
        id: `bs_${idx + 1}`,
        pernyataan: entry.text,
        kunci: itemKey,
      };
    });
    opsi = benarSalahItems.map((it) => it.pernyataan);
    kunciJawaban = benarSalahItems
      .map((it, idx) => `${idx + 1}: ${it.kunci}`)
      .join(', ');
    if (!hasAnyKey) {
      warnings.push('Kunci Benar/Salah belum diisi; default diset Benar.');
    }
  } else if (tipe === 'menjodohkan') {
    const premisIndices = Object.keys(premisMap)
      .map((k) => Number(k))
      .filter((n) => !Number.isNaN(n))
      .sort((a, b) => a - b);
    const kolomKiri = premisIndices
      .map((idx) => (premisMap[idx] || '').trim())
      .filter((v) => !isPlaceholderEmpty(v));

    const responKeys = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
    const kolomKanan = responKeys
      .map((k) => stripOptionPrefix(responMap[k] || opsiMap[k] || ''))
      .filter((v) => !isPlaceholderEmpty(v));

    if (kolomKiri.length === 0 || kolomKanan.length === 0) {
      errors.push('Menjodohkan membutuhkan [PREMIS_1..N] dan [RESPON_A..E].');
    }
    const pasangan = parseMenjodohkanKeyMap(rawKey, kolomKiri.length, kolomKanan.length);
    menjodohkanData = {
      kolomKiri,
      kolomKanan,
      pasangan,
    };
    kunciJawaban = Object.keys(pasangan)
      .sort((a, b) => Number(a) - Number(b))
      .map((k) => `${k}-${pasangan[k]}`)
      .join(', ');
    if (!rawKey) {
      warnings.push('Pasangan kunci Menjodohkan belum lengkap; otomatis dipetakan berurutan.');
    }
  } else if (tipe === 'uraian') {
    opsi = undefined;
    rubrik = rubrik || rawKey || 'Pedoman penskoran uraian';
    kunciJawaban = rawKey || rubrik;
    if (!rawKey && !rubrik) {
      warnings.push('Rubrik/kunci Uraian kosong.');
    }
  }

  if (!effectivePertanyaan.trim()) {
    errors.push('Teks [PERTANYAAN] kosong.');
  }

  if (
    !effectivePertanyaan.trim() &&
    !judulTeks &&
    Object.keys(fields).length <= 1
  ) {
    return null;
  }

  const { cpId, tpId } = matchCpTpForQuestion(
    mapel,
    kodeSubKompetensi,
    subKompetensi,
    kompetensiTka,
    options.cpTpList
  );

  const metaNote = [
    `Level: ${tingkatKesulitan} (${levelKognitif})`,
    `Target: ${targetKelas}`,
    kompetensiTka ? `Kompetensi: ${kompetensiTka}` : '',
    subKompetensi ? `Sub Kompetensi: ${kodeSubKompetensi ? `${kodeSubKompetensi} - ` : ''}${subKompetensi}` : '',
  ]
    .filter(Boolean)
    .join('. ');

  const pembahasan = [rawPembahasan, metaNote].filter(Boolean).join('\n') || undefined;

  const ts = Date.now();
  const salt = Math.random().toString(36).slice(2, 6);
  const question: TKAQuestion = {
    id: `tka_docx_${ts}_${sourceIndex}_${salt}`,
    jenisTka,
    mapel,
    kelas: targetKelas,
    cpId,
    tpId,
    kodeSubKompetensi: kodeSubKompetensi || undefined,
    subKompetensi: subKompetensi || undefined,
    kompetensiTka: kompetensiTka || undefined,
    levelKognitif: levelKognitif || undefined,
    waktuMenit,
    tipe,
    tingkatKesulitan,
    judulTeks,
    pertanyaan: effectivePertanyaan,
    opsi,
    benarSalahItems,
    menjodohkanData,
    kunciJawaban,
    rubrik,
    bobot,
    gambarUrl,
    gambarUrl2,
    posisiGambar,
    pembahasan,
  };

  const { badge, label } = getTypeMeta(tipe);

  return {
    tempId: question.id,
    sourceIndex,
    sourceFormat,
    question,
    originalJenisTka: parsedFileJenisTka,
    hasExplicitPaket: Boolean(rawPaketTag),
    typeBadgeNumber: badge,
    typeLabel: label,
    targetKelas,
    kodeSubKompetensi,
    subKompetensi,
    kompetensiTka,
    levelKognitif,
    waktuMenit,
    warnings,
    errors,
  };
}

function normalizeTagName(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, '_');
}

function parseTagBlockLines(
  lines: Array<{ text: string; images: string[] }>,
  sourceIndex: number,
  options: ParseTkaDocxOptions
): TkaDocxParsedItem | null {
  const fields: Record<string, string> = {};
  const opsiMap: Record<string, string> = {};
  const pernyataanMap: Record<number, string> = {};
  const pernyataanKunciMap: Record<number, 'Benar' | 'Salah'> = {};
  const premisMap: Record<number, string> = {};
  const responMap: Record<string, string> = {};
  const embeddedImages: string[] = [];

  let currentTarget:
    | { kind: 'field'; key: string }
    | { kind: 'opsi'; key: string }
    | { kind: 'pernyataan'; idx: number }
    | { kind: 'pernyataan_kunci'; idx: number }
    | { kind: 'premis'; idx: number }
    | { kind: 'respon'; key: string }
    | null = null;

  const appendText = (target: typeof currentTarget, val: string) => {
    if (!target || !val) return;
    if (target.kind === 'field') {
      fields[target.key] = fields[target.key]
        ? `${fields[target.key]}\n${val}`
        : val;
    } else if (target.kind === 'opsi') {
      opsiMap[target.key] = opsiMap[target.key]
        ? `${opsiMap[target.key]}\n${val}`
        : val;
    } else if (target.kind === 'pernyataan') {
      pernyataanMap[target.idx] = pernyataanMap[target.idx]
        ? `${pernyataanMap[target.idx]}\n${val}`
        : val;
    } else if (target.kind === 'pernyataan_kunci') {
      const parsed = normalizeBenarSalahToken(val);
      if (parsed) pernyataanKunciMap[target.idx] = parsed;
    } else if (target.kind === 'premis') {
      premisMap[target.idx] = premisMap[target.idx]
        ? `${premisMap[target.idx]}\n${val}`
        : val;
    } else if (target.kind === 'respon') {
      responMap[target.key] = responMap[target.key]
        ? `${responMap[target.key]}\n${val}`
        : val;
    }
  };

  for (const entry of lines) {
    if (entry.images.length > 0) {
      // If right on [GAMBAR_1] or [GAMBAR_2], bind directly; otherwise queue into embeddedImages
      if (currentTarget?.kind === 'field' && currentTarget.key === 'GAMBAR_1' && !fields.GAMBAR_1) {
        fields.GAMBAR_1 = entry.images[0];
        if (entry.images.length > 1) embeddedImages.push(...entry.images.slice(1));
      } else if (currentTarget?.kind === 'field' && currentTarget.key === 'GAMBAR_2' && !fields.GAMBAR_2) {
        fields.GAMBAR_2 = entry.images[0];
        if (entry.images.length > 1) embeddedImages.push(...entry.images.slice(1));
      } else {
        embeddedImages.push(...entry.images);
      }
    }

    const line = entry.text;
    const trimmed = line.trim();
    if (!trimmed) {
      if (
        currentTarget?.kind === 'field' &&
        (currentTarget.key === 'PERTANYAAN' || currentTarget.key === 'JUDUL_BACAAN') &&
        fields[currentTarget.key]
      ) {
        fields[currentTarget.key] += '\n';
      }
      continue;
    }

    if (/^\[(?:MULAI_SOAL|AKHIR_SOAL)\]$/i.test(trimmed)) continue;

    // Match explicit [TAG_NAME] value or [TAG_NAME]: value
    const tagMatch = trimmed.match(/^\[([A-Za-z0-9_\-\s]+)\]\s*:?\s*(.*)$/);
    if (tagMatch) {
      const tag = normalizeTagName(tagMatch[1]);
      const inlineVal = tagMatch[2].trim();

      const opsiMatch = tag.match(/^OPSI_([A-E])$/);
      if (opsiMatch) {
        currentTarget = { kind: 'opsi', key: opsiMatch[1] };
        if (inlineVal) appendText(currentTarget, inlineVal);
        continue;
      }

      const pernMatch = tag.match(/^(?:PERNYATAAN|STMT)_([1-9]\d*|[A-H])$/);
      if (pernMatch) {
        const rawIdx = pernMatch[1];
        const idx = /^\d+$/.test(rawIdx)
          ? parseInt(rawIdx, 10)
          : rawIdx.charCodeAt(0) - 64;
        currentTarget = { kind: 'pernyataan', idx };
        if (inlineVal) appendText(currentTarget, inlineVal);
        continue;
      }

      const pernKeyMatch = tag.match(/^(?:KUNCI_PERNYATAAN|KUNCI_BS|JAWABAN_PERNYATAAN|JAWABAN|KUNCI)_([1-9]\d*|[A-H])$/);
      if (pernKeyMatch) {
        const rawIdx = pernKeyMatch[1];
        const idx = /^\d+$/.test(rawIdx)
          ? parseInt(rawIdx, 10)
          : rawIdx.charCodeAt(0) - 64;
        currentTarget = { kind: 'pernyataan_kunci', idx };
        if (inlineVal) appendText(currentTarget, inlineVal);
        continue;
      }

      const premisMatch = tag.match(/^PREMIS_(\d+)$/);
      if (premisMatch) {
        currentTarget = { kind: 'premis', idx: parseInt(premisMatch[1], 10) };
        if (inlineVal) appendText(currentTarget, inlineVal);
        continue;
      }

      const responMatch = tag.match(/^RESPON_([A-H1-8])$/);
      if (responMatch) {
        const rk = responMatch[1];
        const letter = /^\d+$/.test(rk)
          ? String.fromCharCode(64 + parseInt(rk, 10))
          : rk;
        currentTarget = { kind: 'respon', key: letter };
        if (inlineVal) appendText(currentTarget, inlineVal);
        continue;
      }

      if (KNOWN_TAGS.includes(tag)) {
        const mappedFieldKey =
          tag === 'JAWABAN_BENAR_SALAH' ||
          tag === 'KUNCI_BENAR_SALAH' ||
          tag === 'KUNCI_BS' ||
          tag === 'JAWABAN'
            ? 'KUNCI_JAWABAN'
            : tag;
        currentTarget = { kind: 'field', key: mappedFieldKey };
        if (inlineVal) appendText(currentTarget, inlineVal);
        continue;
      }
    }

    // Continuation line inside active tag
    if (currentTarget) {
      appendText(currentTarget, line.replace(/\s+$/, ''));
    }
  }

  return buildParsedTkaItem({
    fields,
    opsiMap,
    pernyataanMap,
    pernyataanKunciMap,
    premisMap,
    responMap,
    embeddedImages,
    sourceIndex,
    sourceFormat: 'tag_block',
    options,
  });
}

function mapTableHeaderToKey(header: string): string {
  const h = header
    .trim()
    .toUpperCase()
    .replace(/[\[\]]/g, '')
    .replace(/[\s\-]+/g, '_');

  if (h.includes('PAKET') || h.includes('JENIS')) return 'PAKET_TKA';
  if (h.includes('MATA_PELAJARAN') || h === 'MAPEL') return 'MATA_PELAJARAN';
  if (h.includes('TARGET_KELAS') || h === 'KELAS') return 'TARGET_KELAS';
  if (h.includes('KODE_SUB') || h === 'KODE_TP') return 'KODE_SUB_KOMPETENSI';
  if (h.includes('SUB_KOMPETENSI')) return 'SUB_KOMPETENSI';
  if (h.includes('KOMPETENSI')) return 'KOMPETENSI_TKA';
  if (h.includes('TIPE')) return 'TIPE_SOAL';
  if (h.includes('KOGNITIF')) return 'LEVEL_KOGNITIF';
  if (h.includes('LEVEL') || h.includes('KESUKARAN') || h.includes('KESULITAN')) return 'LEVEL_SOAL';
  if (h.includes('JUDUL')) return 'JUDUL_BACAAN';
  if (h.includes('PERTANYAAN') || h === 'SOAL') return 'PERTANYAAN';
  if (h === 'PERNYATAAN' || h === 'DAFTAR_PERNYATAAN') return 'PERNYATAAN';
  if (h.includes('POSISI_GAMBAR')) return 'POSISI_GAMBAR';
  if (h.includes('GAMBAR_1') || h === 'GAMBAR1' || h === 'GAMBAR') return 'GAMBAR_1';
  if (h.includes('GAMBAR_2') || h === 'GAMBAR2') return 'GAMBAR_2';
  if (h.includes('POIN') || h.includes('BOBOT')) return 'POIN';
  if (h.includes('WAKTU') || h.includes('DURASI')) return 'WAKTU_MENIT';
  if (h.includes('KUNCI') || h === 'JAWABAN' || h === 'JAWABAN_BENAR_SALAH') {
    const kjMatch = h.match(/^(?:KUNCI_PERNYATAAN|KUNCI_BS|JAWABAN|KUNCI)_?(\d+)$/);
    if (kjMatch) return `KUNCI_PERNYATAAN_${kjMatch[1]}`;
    return 'KUNCI_JAWABAN';
  }
  if (h.includes('PEMBAHASAN')) return 'PEMBAHASAN';
  if (h.includes('RUBRIK')) return 'RUBRIK';

  const opsiMatch = h.match(/^OPSI_?([A-E])$/);
  if (opsiMatch) return `OPSI_${opsiMatch[1]}`;
  const pernMatch = h.match(/^PERNYATAAN_?(\d+)$/);
  if (pernMatch) return `PERNYATAAN_${pernMatch[1]}`;
  const premisMatch = h.match(/^PREMIS_?(\d+)$/);
  if (premisMatch) return `PREMIS_${premisMatch[1]}`;
  const responMatch = h.match(/^RESPON_?([A-H])$/);
  if (responMatch) return `RESPON_${responMatch[1]}`;
  return h;
}

function parseWordTableToItems(
  rows: ExtractedParagraph[][],
  resolveMedia: (relIds: string[]) => Promise<string[]>,
  startIndex: number,
  options: ParseTkaDocxOptions
): Promise<TkaDocxParsedItem[]> {
  return (async () => {
    if (rows.length === 0) return [];
    const items: TkaDocxParsedItem[] = [];

    // Case A: 2-column Key-Value block table (e.g. | [PERTANYAAN] | ... |)
    const firstRowTexts = rows[0].map((c) => c.text.trim());
    const looksLikeKvTable =
      rows[0].length === 2 &&
      rows.some((r) => /^\[?[A-Z0-9_\s]+\]?$/i.test(r[0]?.text.trim() || '') && /pertanyaan|paket|tipe/i.test(r[0]?.text || ''));

    if (looksLikeKvTable) {
      const lines: Array<{ text: string; images: string[] }> = [];
      let blockIdx = startIndex;
      const flushBlock = () => {
        if (lines.length === 0) return;
        const parsed = parseTagBlockLines(lines, blockIdx++, options);
        if (parsed) items.push(parsed);
        lines.length = 0;
      };

      for (const row of rows) {
        const keyCell = (row[0]?.text || '').trim();
        const valCell = (row[1]?.text || '').trim();
        const imgs = [
          ...(await resolveMedia(row[0]?.imageRelIds || [])),
          ...(await resolveMedia(row[1]?.imageRelIds || [])),
        ];

        if (/\[?MULAI_SOAL\]?/i.test(keyCell) || /\[?MULAI_SOAL\]?/i.test(valCell)) {
          flushBlock();
          continue;
        }
        if (/\[?AKHIR_SOAL\]?/i.test(keyCell) || /\[?AKHIR_SOAL\]?/i.test(valCell)) {
          flushBlock();
          continue;
        }
        const tag = keyCell.startsWith('[')
          ? keyCell
          : `[${mapTableHeaderToKey(keyCell)}]`;
        lines.push({ text: `${tag} ${valCell}`, images: imgs });
      }
      flushBlock();
      return items;
    }

    // Case B: Horizontal Header Table (row 0 = column headers)
    if (rows.length >= 2) {
      const headers = firstRowTexts.map(mapTableHeaderToKey);
      const hasPertanyaanCol = headers.includes('PERTANYAAN');
      if (hasPertanyaanCol) {
        for (let rIdx = 1; rIdx < rows.length; rIdx++) {
          const row = rows[rIdx];
          const fields: Record<string, string> = {};
          const opsiMap: Record<string, string> = {};
          const pernyataanMap: Record<number, string> = {};
          const pernyataanKunciMap: Record<number, 'Benar' | 'Salah'> = {};
          const premisMap: Record<number, string> = {};
          const responMap: Record<string, string> = {};
          const embeddedImages: string[] = [];

          for (let cIdx = 0; cIdx < headers.length; cIdx++) {
            const colKey = headers[cIdx];
            const cell = row[cIdx];
            if (!cell) continue;
            const val = cell.text.trim();
            const cellImgs = await resolveMedia(cell.imageRelIds);
            if (colKey === 'GAMBAR_1' && cellImgs[0]) {
              fields.GAMBAR_1 = cellImgs[0];
            } else if (colKey === 'GAMBAR_2' && cellImgs[0]) {
              fields.GAMBAR_2 = cellImgs[0];
            } else if (cellImgs.length > 0) {
              embeddedImages.push(...cellImgs);
            }

            if (!val) continue;
            const oMatch = colKey.match(/^OPSI_([A-E])$/);
            const pernMatch = colKey.match(/^PERNYATAAN_(\d+)$/);
            const pernKunciMatch = colKey.match(/^KUNCI_PERNYATAAN_(\d+)$/);
            const premMatch = colKey.match(/^PREMIS_(\d+)$/);
            const respMatch = colKey.match(/^RESPON_([A-H])$/);
            if (oMatch) opsiMap[oMatch[1]] = val;
            else if (pernMatch) pernyataanMap[parseInt(pernMatch[1], 10)] = val;
            else if (pernKunciMatch) {
              const parsed = normalizeBenarSalahToken(val);
              if (parsed) pernyataanKunciMap[parseInt(pernKunciMatch[1], 10)] = parsed;
            }
            else if (premMatch) premisMap[parseInt(premMatch[1], 10)] = val;
            else if (respMatch) responMap[respMatch[1]] = val;
            else fields[colKey] = val;
          }

          if ((fields.PERTANYAAN || '').trim()) {
            const item = buildParsedTkaItem({
              fields,
              opsiMap,
              pernyataanMap,
              pernyataanKunciMap,
              premisMap,
              responMap,
              embeddedImages,
              sourceIndex: startIndex + items.length,
              sourceFormat: 'word_table',
              options,
            });
            if (item) items.push(item);
          }
        }
      }
    }

    return items;
  })();
}

function parsePlainNumberedFallback(
  rawText: string,
  options: ParseTkaDocxOptions
): TkaDocxParsedItem[] {
  // Split primarily on top-level "Soal N" / "No. N" / "N." (keeping "1)"/"2)" inside Benar/Salah stems intact)
  const splitRegex = /(?:^|\n)\s*(?:(?:Soal|No\.?)\s*(\d+)[:.\)]\s*|(\d+)\.\s+)/i;
  const parts = rawText.split(splitRegex);
  const items: TkaDocxParsedItem[] = [];

  if (parts.length > 3) {
    for (let i = 1; i < parts.length; i += 3) {
      const content = (parts[i + 2] || '').trim();
      if (!content) continue;
      const lines = content.split('\n');
      const qLines: string[] = [];
      const opsiMap: Record<string, string> = {};
      const pernyataanMap: Record<number, string> = {};
      const pernyataanKunciMap: Record<number, 'Benar' | 'Salah'> = {};
      let explicitTipe = '';
      let kunci = '';
      let pembahasan = '';
      let inOptions = false;

      for (const l of lines) {
        const trimmed = l.trim();
        if (!trimmed) {
          if (!inOptions && qLines.length > 0) qLines.push('');
          continue;
        }
        const tipeM = trimmed.match(/^(?:Tipe|Tipe Soal|Jenis Soal)\s*[:=]\s*(.+)/i);
        if (tipeM) {
          explicitTipe = tipeM[1].trim();
          continue;
        }
        const pernTagM = trimmed.match(/^\[PERNYATAAN_(\d+)\]\s*(.+)/i);
        if (pernTagM) {
          pernyataanMap[parseInt(pernTagM[1], 10)] = pernTagM[2].trim();
          continue;
        }
        const pernKeyTagM = trimmed.match(/^\[KUNCI_PERNYATAAN_(\d+)\]\s*(.+)/i);
        if (pernKeyTagM) {
          const kParsed = normalizeBenarSalahToken(pernKeyTagM[2]);
          if (kParsed) pernyataanKunciMap[parseInt(pernKeyTagM[1], 10)] = kParsed;
          continue;
        }
        const keyM = trimmed.match(/^(?:Kunci|Jawaban|Kunci Jawaban)\s*[:=]\s*(.+)/i);
        if (keyM) {
          kunci = keyM[1].trim();
          continue;
        }
        const pemM = trimmed.match(/^(?:Pembahasan|Penjelasan)\s*[:=]\s*(.+)/i);
        if (pemM) {
          pembahasan = pemM[1].trim();
          continue;
        }
        const optM = trimmed.match(/^([A-Ea-e])[\.\)]\s*(.+)/);
        if (optM) {
          inOptions = true;
          opsiMap[optM[1].toUpperCase()] = optM[2].trim();
          continue;
        }
        if (!inOptions) qLines.push(l);
      }

      const rawPertanyaan = qLines.join('\n').trim();
      const opsiVals = Object.values(opsiMap).map((v) => v.trim());
      const opsiAllBsTokens =
        opsiVals.length >= 2 && opsiVals.every((v) => isPureBenarSalahToken(v));
      const keyLooksBs =
        /\b(?:benar|salah)\b/i.test(kunci) ||
        /\d+\s*[:.\-\)]\s*(?:b|s|benar|salah)\b/i.test(kunci);
      const stemLooksBs =
        /benar\s*(?:atau|\/|-)\s*salah/i.test(rawPertanyaan) ||
        Object.keys(pernyataanMap).length > 0;

      let detectedTipe = explicitTipe;
      if (!detectedTipe) {
        if (Object.keys(pernyataanMap).length > 0 || opsiAllBsTokens || (stemLooksBs && keyLooksBs)) {
          detectedTipe = 'benar_salah';
        } else if (stemLooksBs && Object.keys(opsiMap).length === 0) {
          detectedTipe = 'benar_salah';
        } else if (Object.keys(opsiMap).length >= 2) {
          detectedTipe = 'pg';
        } else {
          detectedTipe = 'isian';
        }
      }

      const item = buildParsedTkaItem({
        fields: {
          PERTANYAAN: rawPertanyaan,
          KUNCI_JAWABAN: kunci,
          PEMBAHASAN: pembahasan,
          TIPE_SOAL: detectedTipe,
        },
        opsiMap,
        pernyataanMap,
        pernyataanKunciMap,
        premisMap: {},
        responMap: {},
        embeddedImages: [],
        sourceIndex: items.length + 1,
        sourceFormat: 'numbered_block',
        options,
      });
      if (item) items.push(item);
    }
  }
  return items;
}

/**
 * Mengurai berkas Microsoft Word (.docx) menjadi daftar soal TKA siap pratinjau (6 tipe soal + media gambar).
 */
export async function parseTkaQuestionsFromDocx(
  file: File,
  options: ParseTkaDocxOptions
): Promise<TkaDocxParseOutput> {
  try {
    const buffer = await file.arrayBuffer();
    const lowerName = (file.name || '').toLowerCase();
    const lowerType = (file.type || '').toLowerCase();

    // JSON support if uploaded through the universal TKA importer
    if (lowerName.endsWith('.json') || lowerType === 'application/json') {
      const text = new TextDecoder('utf-8').decode(buffer);
      const parsedJson = JSON.parse(text);
      const arr = Array.isArray(parsedJson)
        ? parsedJson
        : Array.isArray(parsedJson?.questions)
        ? parsedJson.questions
        : [];
      const items: TkaDocxParsedItem[] = arr
        .map((rawQ: any, idx: number) =>
          buildParsedTkaItem({
            fields: {
              PAKET_TKA: rawQ.jenisTka || rawQ.paket || '',
              MATA_PELAJARAN: rawQ.mapel || '',
              TARGET_KELAS: rawQ.kelas || '',
              KODE_SUB_KOMPETENSI: rawQ.kodeSubKompetensi || '',
              SUB_KOMPETENSI: rawQ.subKompetensi || '',
              KOMPETENSI_TKA: rawQ.kompetensiTka || '',
              TIPE_SOAL: rawQ.tipe || 'pg',
              LEVEL_SOAL: rawQ.tingkatKesulitan || 'Sedang',
              LEVEL_KOGNITIF: rawQ.levelKognitif || '',
              JUDUL_BACAAN: rawQ.judulTeks || '',
              PERTANYAAN: rawQ.pertanyaan || '',
              GAMBAR_1: rawQ.gambarUrl || '',
              GAMBAR_2: rawQ.gambarUrl2 || '',
              POSISI_GAMBAR: rawQ.posisiGambar || '',
              POIN: String(rawQ.bobot || 10),
              WAKTU_MENIT: String(rawQ.waktuMenit || 60),
              PEMBAHASAN: rawQ.pembahasan || '',
              RUBRIK: rawQ.rubrik || '',
              KUNCI_JAWABAN: Array.isArray(rawQ.kunciJawaban)
                ? rawQ.kunciJawaban.join(', ')
                : String(rawQ.kunciJawaban || ''),
            },
            opsiMap: Array.isArray(rawQ.opsi)
              ? rawQ.opsi.reduce((acc: Record<string, string>, val: string, i: number) => {
                  if (i < 5) acc[String.fromCharCode(65 + i)] = val;
                  return acc;
                }, {})
              : {},
            pernyataanMap: Array.isArray(rawQ.benarSalahItems)
              ? rawQ.benarSalahItems.reduce((acc: Record<number, string>, it: any, i: number) => {
                  acc[i + 1] = it?.pernyataan || '';
                  return acc;
                }, {})
              : {},
            pernyataanKunciMap: Array.isArray(rawQ.benarSalahItems)
              ? rawQ.benarSalahItems.reduce(
                  (acc: Record<number, 'Benar' | 'Salah'>, it: any, i: number) => {
                    const parsed = normalizeBenarSalahToken(it?.kunci);
                    if (parsed) acc[i + 1] = parsed;
                    return acc;
                  },
                  {}
                )
              : {},
            premisMap: Array.isArray(rawQ.menjodohkanData?.kolomKiri)
              ? rawQ.menjodohkanData.kolomKiri.reduce((acc: Record<number, string>, v: string, i: number) => {
                  acc[i + 1] = v;
                  return acc;
                }, {})
              : {},
            responMap: Array.isArray(rawQ.menjodohkanData?.kolomKanan)
              ? rawQ.menjodohkanData.kolomKanan.reduce((acc: Record<string, string>, v: string, i: number) => {
                  acc[String.fromCharCode(65 + i)] = v;
                  return acc;
                }, {})
              : {},
            embeddedImages: [],
            sourceIndex: idx + 1,
            sourceFormat: 'json',
            options,
          })
        )
        .filter((item: TkaDocxParsedItem | null): item is TkaDocxParsedItem => Boolean(item));

      return {
        success: items.length > 0,
        fileName: file.name,
        items,
        extractedImagesCount: 0,
        detectedFormat: 'JSON',
        error: items.length === 0 ? 'File JSON tidak memuat butir soal yang valid.' : undefined,
      };
    }

    // Legacy .doc HTML / text check
    if (lowerName.endsWith('.doc') && !lowerName.endsWith('.docx')) {
      const previewStr = new TextDecoder('utf-8', { fatal: false }).decode(buffer.slice(0, 2048));
      const looksHtmlOrXml = /<html|<body|<w:document|\[MULAI_SOAL\]/i.test(previewStr);
      if (!looksHtmlOrXml) {
        return {
          success: false,
          fileName: file.name,
          items: [],
          extractedImagesCount: 0,
          detectedFormat: 'Legacy DOC',
          error:
            'File .doc biner lama belum didukung langsung oleh browser. Silakan buka di Microsoft Word lalu pilih "Save As -> Word Document (.docx)".',
        };
      }
      const fullText = new TextDecoder('utf-8', { fatal: false }).decode(buffer);
      const cleanPlain = fullText
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<\/p>|<\/tr>|<\/div>/gi, '\n')
        .replace(/<[^>]+>/g, ' ')
        .replace(/&nbsp;/gi, ' ')
        .replace(/&deg;/gi, '°')
        .replace(/&amp;/gi, '&');
      const fallbackItems = extractBlocksFromTextLines(
        cleanPlain.split('\n').map((t) => ({ text: t, images: [] })),
        options
      );
      return {
        success: fallbackItems.length > 0,
        fileName: file.name,
        items: fallbackItems,
        extractedImagesCount: 0,
        detectedFormat: 'DOC (Teks/HTML)',
        error:
          fallbackItems.length === 0
            ? 'Tidak ditemukan blok [MULAI_SOAL]..[AKHIR_SOAL] pada file .doc.'
            : undefined,
      };
    }

    // Primary .docx ZIP + word/document.xml + word/media/* parser
    let zip: JSZip;
    try {
      zip = await JSZip.loadAsync(buffer);
    } catch {
      return {
        success: false,
        fileName: file.name,
        items: [],
        extractedImagesCount: 0,
        detectedFormat: 'Invalid DOCX',
        error: 'Berkas bukan arsip .docx yang valid. Pastikan formatnya Word Document (.docx).',
      };
    }

    const docXmlFile = zip.file('word/document.xml');
    if (!docXmlFile) {
      if (zip.file('xl/workbook.xml')) {
        return {
          success: false,
          fileName: file.name,
          items: [],
          extractedImagesCount: 0,
          detectedFormat: 'XLSX_DETECTED',
          error: 'File terdeteksi sebagai lembar kerja Excel (.xlsx).',
        };
      }
      // Fallback to mammoth raw text extraction
      const { value: rawText } = await mammoth.extractRawText({ arrayBuffer: buffer });
      const items = extractBlocksFromTextLines(
        rawText.split('\n').map((t) => ({ text: t, images: [] })),
        options
      );
      return {
        success: items.length > 0,
        fileName: file.name,
        items,
        extractedImagesCount: 0,
        detectedFormat: 'DOCX (Mammoth Text)',
        error: items.length === 0 ? 'Isi word/document.xml tidak ditemukan.' : undefined,
      };
    }

    // Build rId -> zip path map from word/_rels/document.xml.rels
    const relTargetById = new Map<string, string>();
    const relsFile = zip.file('word/_rels/document.xml.rels');
    if (relsFile) {
      const relsXml = await relsFile.async('string');
      const relDoc = new DOMParser().parseFromString(relsXml, 'application/xml');
      for (const rel of Array.from(relDoc.getElementsByTagName('Relationship'))) {
        const id = rel.getAttribute('Id');
        const target = rel.getAttribute('Target');
        if (id && target) {
          const cleanTarget = target.replace(/^\/+/, '');
          relTargetById.set(
            id,
            cleanTarget.startsWith('word/') ? cleanTarget : `word/${cleanTarget}`
          );
        }
      }
    }

    const mediaCache = new Map<string, string>();
    let extractedImagesCount = 0;

    const resolveMedia = async (relIds: string[]): Promise<string[]> => {
      const result: string[] = [];
      for (const rId of relIds) {
        const zipPath = relTargetById.get(rId);
        if (!zipPath) continue;
        if (mediaCache.has(zipPath)) {
          result.push(mediaCache.get(zipPath)!);
          continue;
        }
        const mediaEntry = zip.file(zipPath);
        if (!mediaEntry) continue;
        try {
          const base64 = await mediaEntry.async('base64');
          const mime = getMimeFromFilename(zipPath);
          const rawDataUrl = `data:${mime};base64,${base64}`;
          const compressed = await compressDataUrlImage(rawDataUrl, {
            maxWidth: 840,
            maxHeight: 640,
            quality: 0.72,
          });
          mediaCache.set(zipPath, compressed);
          extractedImagesCount++;
          result.push(compressed);
        } catch {
          // ignore unreadable media entry
        }
      }
      return result;
    };

    const docXml = await docXmlFile.async('string');
    const xmlDoc = new DOMParser().parseFromString(docXml, 'application/xml');
    const bodyEl =
      xmlDoc.getElementsByTagName('w:body')[0] ||
      xmlDoc.getElementsByTagName('body')[0];

    if (!bodyEl) {
      return {
        success: false,
        fileName: file.name,
        items: [],
        extractedImagesCount: 0,
        detectedFormat: 'Empty DOCX',
        error: 'Struktur isi dokumen Word tidak ditemukan.',
      };
    }

    const elements: ExtractedDocElement[] = [];
    for (const child of Array.from(bodyEl.children)) {
      const local = child.localName || child.nodeName.split(':').pop() || '';
      if (local === 'p') {
        elements.push({
          kind: 'paragraph',
          paragraph: extractParagraphNode(child),
        });
      } else if (local === 'tbl') {
        elements.push({
          kind: 'table',
          tableRows: parseTableNode(child),
        });
      }
    }

    // Pre-resolve & compress all referenced embedded images in parallel batches
    const uniqueZipPaths = new Set<string>();
    for (const el of elements) {
      if (el.kind === 'paragraph' && el.paragraph) {
        for (const rId of el.paragraph.imageRelIds) {
          const zp = relTargetById.get(rId);
          if (zp) uniqueZipPaths.add(zp);
        }
      } else if (el.kind === 'table' && el.tableRows) {
        for (const row of el.tableRows) {
          for (const cell of row) {
            for (const rId of cell.imageRelIds) {
              const zp = relTargetById.get(rId);
              if (zp) uniqueZipPaths.add(zp);
            }
          }
        }
      }
    }
    const zipPathsToPreload = Array.from(uniqueZipPaths).filter((zp) => !mediaCache.has(zp));
    const MEDIA_CONCURRENCY = 6;
    for (let i = 0; i < zipPathsToPreload.length; i += MEDIA_CONCURRENCY) {
      const batchPaths = zipPathsToPreload.slice(i, i + MEDIA_CONCURRENCY);
      await Promise.all(
        batchPaths.map(async (zipPath) => {
          const mediaEntry = zip.file(zipPath);
          if (!mediaEntry) return;
          try {
            const base64 = await mediaEntry.async('base64');
            const mime = getMimeFromFilename(zipPath);
            const rawDataUrl = `data:${mime};base64,${base64}`;
            const compressed = await compressDataUrlImage(rawDataUrl, {
              maxWidth: 840,
              maxHeight: 640,
              quality: 0.72,
            });
            mediaCache.set(zipPath, compressed);
            extractedImagesCount++;
          } catch {
            // ignore unreadable media entry
          }
        })
      );
    }

    // Collect items from tag blocks + tables
    const collectedItems: TkaDocxParsedItem[] = [];
    const activeLines: Array<{ text: string; images: string[] }> = [];
    let insideBlock = false;
    let hasSeenExplicitTagMarker = false;
    let sawWordTable = false;

    const flushActiveTagBlock = () => {
      if (activeLines.length === 0) return;
      const parsed = parseTagBlockLines(
        activeLines,
        collectedItems.length + 1,
        options
      );
      if (parsed) collectedItems.push(parsed);
      activeLines.length = 0;
    };

    for (const el of elements) {
      if (el.kind === 'paragraph' && el.paragraph) {
        const imgs = await resolveMedia(el.paragraph.imageRelIds);
        const textLines = el.paragraph.text.split('\n');

        for (let i = 0; i < textLines.length; i++) {
          const tLine = textLines[i];
          const trimmed = tLine.trim();
          const lineImgs = i === 0 ? imgs : [];

          if (/^\[MULAI_SOAL\]$/i.test(trimmed)) {
            hasSeenExplicitTagMarker = true;
            if (insideBlock) flushActiveTagBlock();
            insideBlock = true;
            if (lineImgs.length > 0) activeLines.push({ text: '', images: lineImgs });
            continue;
          }
          if (/^\[AKHIR_SOAL\]$/i.test(trimmed)) {
            hasSeenExplicitTagMarker = true;
            if (lineImgs.length > 0) activeLines.push({ text: '', images: lineImgs });
            flushActiveTagBlock();
            insideBlock = false;
            continue;
          }

          if (insideBlock) {
            activeLines.push({ text: tLine, images: lineImgs });
          } else {
            // Check if a tag appears without [MULAI_SOAL]
            activeLines.push({ text: tLine, images: lineImgs });
          }
        }
      } else if (el.kind === 'table' && el.tableRows) {
        if (insideBlock) {
          // Table inside [MULAI_SOAL]...[AKHIR_SOAL]: check if it is a Benar/Salah table first!
          const bsRows = tryExtractBenarSalahTable(el.tableRows);
          const tableImgs: string[] = [];
          for (const row of el.tableRows) {
            for (const c of row) {
              if (c.imageRelIds.length > 0) {
                tableImgs.push(...(await resolveMedia(c.imageRelIds)));
              }
            }
          }
          if (bsRows && bsRows.length > 0) {
            bsRows.forEach((bsRow, bsIdx) => {
              activeLines.push({
                text: `[PERNYATAAN_${bsIdx + 1}] ${bsRow.text}`,
                images: bsIdx === 0 ? tableImgs : [],
              });
              if (bsRow.key) {
                activeLines.push({
                  text: `[KUNCI_PERNYATAAN_${bsIdx + 1}] ${bsRow.key}`,
                  images: [],
                });
              }
            });
          } else {
            for (const row of el.tableRows) {
              const rowText = row.map((c) => c.text.trim()).filter(Boolean).join(' | ');
              const rowImgs: string[] = [];
              for (const c of row) {
                if (c.imageRelIds.length > 0) {
                  rowImgs.push(...(await resolveMedia(c.imageRelIds)));
                }
              }
              if (rowText || rowImgs.length > 0) {
                activeLines.push({ text: rowText, images: rowImgs });
              }
            }
          }
        } else {
          const tableItems = await parseWordTableToItems(
            el.tableRows,
            resolveMedia,
            collectedItems.length + 1,
            options
          );
          if (tableItems.length > 0) {
            sawWordTable = true;
            collectedItems.push(...tableItems);
          } else {
            // Standalone Benar/Salah table placed right below a question paragraph (without [MULAI_SOAL])
            const bsRows = tryExtractBenarSalahTable(el.tableRows);
            if (bsRows && bsRows.length > 0) {
              sawWordTable = true;
              bsRows.forEach((bsRow, bsIdx) => {
                activeLines.push({
                  text: `[PERNYATAAN_${bsIdx + 1}] ${bsRow.text}`,
                  images: [],
                });
                if (bsRow.key) {
                  activeLines.push({
                    text: `[KUNCI_PERNYATAAN_${bsIdx + 1}] ${bsRow.key}`,
                    images: [],
                  });
                }
              });
            }
          }
        }
      }
    }

    // Flush any remaining block if [MULAI_SOAL] wasn't closed with [AKHIR_SOAL]
    if (insideBlock && activeLines.length > 0) {
      flushActiveTagBlock();
    }

    // If no explicit [MULAI_SOAL] markers and no table items, check tag lines without markers OR numbered fallback
    if (collectedItems.length === 0 && !hasSeenExplicitTagMarker) {
      const joinedPlain = activeLines.map((l) => l.text).join('\n');
      if (/\[PERTANYAAN\]/i.test(joinedPlain)) {
        const splitByPaketOrPertanyaan = extractTagBlocksWithoutMarkers(activeLines, options);
        collectedItems.push(...splitByPaketOrPertanyaan);
      } else if (joinedPlain.trim()) {
        collectedItems.push(...parsePlainNumberedFallback(joinedPlain, options));
      }
    }

    const detectedFormat =
      hasSeenExplicitTagMarker && sawWordTable
        ? 'Blok Tag [MULAI_SOAL] + Tabel Word'
        : hasSeenExplicitTagMarker
        ? 'Blok Tag [MULAI_SOAL]..[AKHIR_SOAL]'
        : sawWordTable
        ? 'Tabel Word (.docx)'
        : 'Teks Bernomor Word (.docx)';

    return {
      success: collectedItems.length > 0,
      fileName: file.name,
      items: collectedItems,
      extractedImagesCount,
      detectedFormat,
      error:
        collectedItems.length === 0
          ? 'Tidak ditemukan butir soal yang valid. Gunakan format [MULAI_SOAL]..[AKHIR_SOAL] atau Tabel Word sesuai template.'
          : undefined,
    };
  } catch (err: any) {
    console.error('parseTkaQuestionsFromDocx error:', err);
    return {
      success: false,
      fileName: file?.name || 'dokumen.docx',
      items: [],
      extractedImagesCount: 0,
      detectedFormat: 'Error',
      error: err?.message || 'Gagal memproses file Microsoft Word (.docx).',
    };
  }
}

function extractBlocksFromTextLines(
  lines: Array<{ text: string; images: string[] }>,
  options: ParseTkaDocxOptions
): TkaDocxParsedItem[] {
  const items: TkaDocxParsedItem[] = [];
  let buf: Array<{ text: string; images: string[] }> = [];
  let inBlock = false;
  let sawMarker = false;

  for (const l of lines) {
    const t = l.text.trim();
    if (/^\[MULAI_SOAL\]$/i.test(t)) {
      sawMarker = true;
      if (inBlock && buf.length > 0) {
        const parsed = parseTagBlockLines(buf, items.length + 1, options);
        if (parsed) items.push(parsed);
      }
      buf = [];
      inBlock = true;
      continue;
    }
    if (/^\[AKHIR_SOAL\]$/i.test(t)) {
      sawMarker = true;
      if (buf.length > 0) {
        const parsed = parseTagBlockLines(buf, items.length + 1, options);
        if (parsed) items.push(parsed);
      }
      buf = [];
      inBlock = false;
      continue;
    }
    if (inBlock) buf.push(l);
  }

  if (inBlock && buf.length > 0) {
    const parsed = parseTagBlockLines(buf, items.length + 1, options);
    if (parsed) items.push(parsed);
  }

  if (!sawMarker) {
    return parsePlainNumberedFallback(lines.map((l) => l.text).join('\n'), options);
  }
  return items;
}

function extractTagBlocksWithoutMarkers(
  lines: Array<{ text: string; images: string[] }>,
  options: ParseTkaDocxOptions
): TkaDocxParsedItem[] {
  const chunks: Array<Array<{ text: string; images: string[] }>> = [];
  let current: Array<{ text: string; images: string[] }> = [];

  for (const line of lines) {
    const t = line.text.trim();
    if (/^\[PAKET_TKA\]/i.test(t) && current.some((c) => /\[PERTANYAAN\]/i.test(c.text))) {
      chunks.push(current);
      current = [line];
    } else {
      current.push(line);
    }
  }
  if (current.length > 0) chunks.push(current);

  return chunks
    .map((chunk, idx) => parseTagBlockLines(chunk, idx + 1, options))
    .filter((it): it is TkaDocxParsedItem => Boolean(it));
}

function escapeXmlText(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Menghasilkan file template Microsoft Word (.docx) resmi SERBU 21
 * berisi contoh lengkap keenam tipe soal TKA menggunakan blok [MULAI_SOAL]..[AKHIR_SOAL].
 */
export async function downloadTkaWordTemplateDocx(templateOpts?: {
  defaultPaket?: TKAJenis;
  defaultMapel?: string;
  defaultKelas?: string;
}): Promise<void> {
  const targetPaket: TKAJenis = templateOpts?.defaultPaket || 'Simulasi 1';
  const targetKelas = templateOpts?.defaultKelas || 'Kelas 6';
  const paragraphs: Array<{ text: string; bold?: boolean }> = [
    { text: `TEMPLATE IMPOR SOAL TKA SERBU 21 (${targetPaket.toUpperCase()} - SDN RAWA BADAK UTARA 21)`, bold: true },
    {
      text: `Panduan Singkat: Isi setiap butir soal di antara [MULAI_SOAL] dan [AKHIR_SOAL]. Paket default disesuaikan ke ${targetPaket}. Mendukung 6 Tipe Soal (Pilihan Ganda, Pilihan Ganda Kompleks, Isian Singkat, Benar/Salah, Menjodohkan, Uraian) serta sisipan gambar langsung di bawah [GAMBAR_1] atau [PERTANYAAN].`,
    },
    { text: '' },

    // 1. Pilihan Ganda
    { text: '[MULAI_SOAL]', bold: true },
    { text: `[PAKET_TKA] ${targetPaket}` },
    { text: '[MATA_PELAJARAN] Matematika' },
    { text: `[TARGET_KELAS] ${targetKelas}` },
    { text: '[KODE_SUB_KOMPETENSI] MTK-SK1' },
    { text: '[SUB_KOMPETENSI] Operasi Hitung Pecahan & Sudut' },
    { text: '[KOMPETENSI_TKA] Numerasi Dasar' },
    { text: '[TIPE_SOAL] Pilihan Ganda' },
    { text: '[LEVEL_SOAL] Sedang' },
    { text: '[LEVEL_KOGNITIF] L2 - Aplikasi' },
    { text: '[JUDUL_BACAAN] Sudut & Pecahan pada Kue Ulang Tahun' },
    {
      text: '[PERTANYAAN] Sebuah kue dipotong menjadi 4 bagian sama besar sehingga sudut pusat tiap potongan adalah 90°. Jika Rani memakan 3/4 bagian kue tersebut, berapakah besar sudut pusat sisa kue yang belum dimakan?',
    },
    { text: '[GAMBAR_1] ' },
    { text: '[GAMBAR_2] ' },
    { text: '[POSISI_GAMBAR] bawah_judul' },
    { text: '[POIN] 10' },
    { text: '[WAKTU_MENIT] 60' },
    { text: '[OPSI_A] 45°' },
    { text: '[OPSI_B] 60°' },
    { text: '[OPSI_C] 90°' },
    { text: '[OPSI_D] 180°' },
    { text: '[KUNCI_JAWABAN] C' },
    { text: '[AKHIR_SOAL]', bold: true },
    { text: '' },

    // 2. Pilihan Ganda Kompleks
    { text: '[MULAI_SOAL]', bold: true },
    { text: `[PAKET_TKA] ${targetPaket}` },
    { text: '[MATA_PELAJARAN] IPAS' },
    { text: `[TARGET_KELAS] ${targetKelas}` },
    { text: '[KODE_SUB_KOMPETENSI] IPAS-SK2' },
    { text: '[SUB_KOMPETENSI] Perubahan Wujud Benda & Energi' },
    { text: '[KOMPETENSI_TKA] Literasi Sains' },
    { text: '[TIPE_SOAL] Pilihan Ganda Kompleks' },
    { text: '[LEVEL_SOAL] Sulit' },
    { text: '[LEVEL_KOGNITIF] L3 - Penalaran' },
    { text: '[JUDUL_BACAAN] Praktikum Perubahan Wujud di Kelas 6' },
    {
      text: '[PERTANYAAN] Manakah pernyataan yang benar mengenai peristiwa penguapan dan penyubliman? (Pilih lebih dari satu jawaban benar)',
    },
    { text: '[GAMBAR_1] ' },
    { text: '[POSISI_GAMBAR] bawah_pertanyaan' },
    { text: '[POIN] 15' },
    { text: '[WAKTU_MENIT] 60' },
    { text: '[OPSI_A] Air yang dipanaskan hingga 100°C mengalami penguapan.' },
    { text: '[OPSI_B] Kapur barus yang mengecil di lemari mengalami penyubliman.' },
    { text: '[OPSI_C] Lilin yang meleleh saat dibakar disebut mengembun.' },
    { text: '[OPSI_D] Pakaian basah menjadi kering di bawah sinar matahari karena penguapan.' },
    { text: '[KUNCI_JAWABAN] A, B, D' },
    { text: '[AKHIR_SOAL]', bold: true },
    { text: '' },

    // 3. Isian Singkat
    { text: '[MULAI_SOAL]', bold: true },
    { text: `[PAKET_TKA] ${targetPaket}` },
    { text: '[MATA_PELAJARAN] Matematika' },
    { text: `[TARGET_KELAS] ${targetKelas}` },
    { text: '[KODE_SUB_KOMPETENSI] MTK-SK3' },
    { text: '[SUB_KOMPETENSI] Pola Bilangan & Barisan' },
    { text: '[KOMPETENSI_TKA] Penalaran Numerasi' },
    { text: '[TIPE_SOAL] Isian Singkat' },
    { text: '[LEVEL_SOAL] Sedang' },
    { text: '[LEVEL_KOGNITIF] L2 - Aplikasi' },
    { text: '[JUDUL_BACAAN] Tangga Menara Pandang' },
    {
      text: '[PERTANYAAN] Setiap lantai menara memiliki 37 anak tangga. Jika Budi menaiki 12 lantai, berapa total anak tangga yang dilewati Budi?',
    },
    { text: '[POIN] 10' },
    { text: '[WAKTU_MENIT] 60' },
    { text: '[OPSI_A] -' },
    { text: '[KUNCI_JAWABAN] 444 | 444 anak tangga' },
    { text: '[AKHIR_SOAL]', bold: true },
    { text: '' },

    // 4. Benar/Salah
    { text: '[MULAI_SOAL]', bold: true },
    { text: `[PAKET_TKA] ${targetPaket}` },
    { text: '[MATA_PELAJARAN] Bahasa Indonesia' },
    { text: `[TARGET_KELAS] ${targetKelas}` },
    { text: '[KODE_SUB_KOMPETENSI] BIND-SK1' },
    { text: '[SUB_KOMPETENSI] Memahami Informasi Tersurat & Tersirat' },
    { text: '[KOMPETENSI_TKA] Literasi Membaca' },
    { text: '[TIPE_SOAL] Benar/Salah' },
    { text: '[LEVEL_SOAL] Sedang' },
    { text: '[LEVEL_KOGNITIF] L2 - Interpretasi' },
    { text: '[JUDUL_BACAAN] Hemat Air di Lingkungan Sekolah' },
    {
      text: '[PERTANYAAN] Bacalah teks berikut dengan saksama!\nSekolah SDN Rawa Badak Utara 21 mengajak seluruh siswa menutup keran air setelah mencuci tangan dan menampung air hujan untuk menyiram tanaman sekolah.\nTentukan Benar atau Salah untuk setiap pernyataan berikut!',
    },
    { text: '[POIN] 15' },
    { text: '[WAKTU_MENIT] 60' },
    { text: '[PERNYATAAN_1] Siswa diajak menutup keran air setelah mencuci tangan.' },
    { text: '[PERNYATAAN_2] Air hujan dibuang langsung ke selokan agar halaman kering.' },
    { text: '[PERNYATAAN_3] Air tampungan digunakan untuk menyiram tanaman sekolah.' },
    { text: '[PERNYATAAN_4] Kegiatan hemat air hanya ditujukan untuk guru piket.' },
    { text: '[KUNCI_JAWABAN] Benar, Salah, Benar, Salah' },
    { text: '[AKHIR_SOAL]', bold: true },
    { text: '' },

    // 5. Menjodohkan
    { text: '[MULAI_SOAL]', bold: true },
    { text: `[PAKET_TKA] ${targetPaket}` },
    { text: '[MATA_PELAJARAN] Koding dan Kecerdasan Artifisial (KKA)' },
    { text: `[TARGET_KELAS] ${targetKelas}` },
    { text: '[KODE_SUB_KOMPETENSI] KKA-SK1' },
    { text: '[SUB_KOMPETENSI] Konsep Dasar Algoritma & AI' },
    { text: '[KOMPETENSI_TKA] Berpikir Komputasional' },
    { text: '[TIPE_SOAL] Menjodohkan' },
    { text: '[LEVEL_SOAL] Sedang' },
    { text: '[LEVEL_KOGNITIF] L2 - Aplikasi' },
    { text: '[JUDUL_BACAAN] Istilah Dasar Informatika' },
    { text: '[PERTANYAAN] Pasangkan istilah di sebelah kiri dengan penjelasan yang tepat di sebelah kanan!' },
    { text: '[POIN] 15' },
    { text: '[WAKTU_MENIT] 60' },
    { text: '[PREMIS_1] Algoritma' },
    { text: '[PREMIS_2] Dekomposisi' },
    { text: '[PREMIS_3] Pengenalan Pola' },
    { text: '[RESPON_A] Memecah masalah besar menjadi bagian kecil' },
    { text: '[RESPON_B] Urutan langkah logis untuk menyelesaikan masalah' },
    { text: '[RESPON_C] Menghapus informasi yang tidak relevan' },
    { text: '[RESPON_D] Mencari kesamaan ciri antar persoalan' },
    { text: '[KUNCI_JAWABAN] 1-B, 2-A, 3-D' },
    { text: '[AKHIR_SOAL]', bold: true },
    { text: '' },

    // 6. Uraian
    { text: '[MULAI_SOAL]', bold: true },
    { text: `[PAKET_TKA] ${targetPaket}` },
    { text: '[MATA_PELAJARAN] Bahasa Inggris' },
    { text: `[TARGET_KELAS] ${targetKelas}` },
    { text: '[KODE_SUB_KOMPETENSI] BING-SK4' },
    { text: '[SUB_KOMPETENSI] Menulis Kalimat Sederhana Tentang Kebiasaan Baik' },
    { text: '[KOMPETENSI_TKA] Literasi Bahasa Inggris' },
    { text: '[TIPE_SOAL] Uraian' },
    { text: '[LEVEL_SOAL] Sulit' },
    { text: '[LEVEL_KOGNITIF] L3 - Penalaran' },
    { text: '[JUDUL_BACAAN] My Morning Routine' },
    {
      text: '[PERTANYAAN] Write three complete English sentences describing your healthy morning routine before going to school!',
    },
    { text: '[POIN] 20' },
    { text: '[WAKTU_MENIT] 60' },
    {
      text: '[KUNCI_JAWABAN] Skor penuh (20 poin) jika memuat 3 kalimat lengkap berbahasa Inggris dengan tata bahasa simple present yang tepat, misalnya: 1) I wake up at 5 a.m. 2) I brush my teeth and take a bath. 3) I eat a healthy breakfast before going to school.',
    },
    { text: '[AKHIR_SOAL]', bold: true },
  ];

  const bodyXml = paragraphs
    .map((p) => {
      const rPr = p.bold ? '<w:rPr><w:b/></w:rPr>' : '';
      const lines = p.text.split('\n');
      const runs = lines
        .map((line, i) => {
          const br = i > 0 ? '<w:br/>' : '';
          return `${br}<w:r>${rPr}<w:t xml:space="preserve">${escapeXmlText(line)}</w:t></w:r>`;
        })
        .join('');
      return `<w:p>${runs || '<w:r><w:t></w:t></w:r>'}</w:p>`;
    })
    .join('');

  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    ${bodyXml}
    <w:sectPr>
      <w:pgSz w:w="11906" w:h="16838"/>
      <w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134"/>
    </w:sectPr>
  </w:body>
</w:document>`;

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

  const docRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>`;

  const zip = new JSZip();
  zip.file('[Content_Types].xml', contentTypesXml);
  zip.file('_rels/.rels', rootRelsXml);
  zip.file('word/_rels/document.xml.rels', docRelsXml);
  zip.file('word/document.xml', documentXml);

  const blob = await zip.generateAsync({
    type: 'blob',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  });

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `Template_Impor_Soal_TKA_${targetPaket.replace(/\s+/g, '_')}.docx`;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    try {
      if (a.parentNode) a.parentNode.removeChild(a);
      URL.revokeObjectURL(url);
    } catch {
      // ignore cleanup error
    }
  }, 10000);
}
