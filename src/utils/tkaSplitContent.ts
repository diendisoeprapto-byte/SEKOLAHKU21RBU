import { parseQuestionSegments } from './questionFormat';

export interface SplitTkaQuestionResult {
  hasSeparateStimulus: boolean;
  /** Konten teks untuk panel sebelah kiri (hanya judul + wacana/bacaan/stimulus; kosong bila tidak ada bacaan) */
  leftText: string;
  /** Judul terpisah untuk panel sebelah kiri */
  leftJudul?: string;
  /** Konten pertanyaan inti untuk panel sebelah kanan (hanya pertanyaan di atas pilihan jawaban) */
  rightPromptText: string;
}

const QUESTION_HINT_REGEX =
  /(?:\?|\.{2,}|…|\b(?:manakah|berapakah|berapa|siapakah|siapa|apakah|bagaimanakah|bagaimana|mengapa|kenapa|kapan|di\s*mana|ke\s*mana|dari\s*mana|tentukan(?:lah)?|hitunglah|hitung|pilihlah|tuliskan|jelaskan|sebutkan|simpulkan|urutkan|pasangkan|jodohkan|berilah|nyatakan|lengkapilah|pernyataan\s+(?:yang|berikut|di\s+atas)|berdasarkan\s+(?:teks|bacaan|cerita|kutipan|dialog|puisi|pantun|tabel|grafik|diagram|gambar|ilustrasi|data|pernyataan)|dari\s+(?:teks|bacaan|cerita|kutipan|tabel|grafik|gambar|data)|menurut\s+(?:teks|bacaan|cerita|kutipan|gambar))\b)/i;

const STIMULUS_INTRO_REGEX =
  /^(?:bacalah|simak(?:lah)?|perhatikan|amatilah|cermatilah|lihatlah)\b/i;

const PARENTHETICAL_INSTRUCTION_REGEX = /^\([^)]{3,180}\)[.!?]*$/;

const EXPLICIT_QUESTION_LABEL_REGEX = /^(?:pertanyaan|soal)\s*:\s*(.+)$/i;

const ABBREVIATIONS = new Set([
  'rp',
  'no',
  'dr',
  'prof',
  'ir',
  'hj',
  'h',
  's.pd',
  'm.pd',
  's.si',
  's.ag',
  's.kom',
  'gr',
  'dkk',
  'dll',
  'dsb',
  'dst',
  'mis',
  'cth',
  'jl',
  'kec',
  'kel',
  'kab',
  'prov',
  'thn',
  'tgl',
  'hal',
  'vol',
  'a.n',
  's.d',
  'u.p',
  't.a',
  'uud',
  'sdn',
  'sds',
  'smp',
  'sma',
  'an',
  'sd',
]);

function isParentheticalInstruction(text: string): boolean {
  return PARENTHETICAL_INSTRUCTION_REGEX.test(text.trim());
}

function isStimulusIntro(text: string): boolean {
  return STIMULUS_INTRO_REGEX.test(text.trim());
}

function isQuestionSentence(text: string): boolean {
  const t = text.trim();
  if (!t) return false;
  if (STIMULUS_INTRO_REGEX.test(t) && !/[?]|\b(?:manakah|berapakah|apakah|siapakah|bagaimanakah|mengapa)\b/i.test(t)) {
    return false;
  }
  if (/[?]$|\.{2,}$|…$/.test(t)) return true;
  return QUESTION_HINT_REGEX.test(t);
}

/**
 * Memecah satu paragraf menjadi daftar kalimat tanpa memotong angka desimal/ribuan,
 * singkatan umum (Rp., No., S.Pd., dkk., dll.), penomoran "1.", maupun tag [pecahan].
 */
export function splitIndonesianSentences(text: string): string[] {
  const input = (text || '').trim();
  if (!input) return [];

  // Lindungi tag khusus ([pecahan]...[/pecahan], \frac{...}{...}) agar tidak terpotong di tengah
  const placeholders: string[] = [];
  const masked = input.replace(
    /\[(?:pecahan|frac)\][\s\S]*?\[\/(?:pecahan|frac)\]|\\frac\{[^{}]+\}\{[^{}]+\}/gi,
    (m) => {
      const idx = placeholders.length;
      placeholders.push(m);
      return `__TKATOKEN_${idx}__`;
    }
  );

  const sentences: string[] = [];
  let start = 0;

  for (let i = 0; i < masked.length; i++) {
    const ch = masked[i];
    if (ch !== '.' && ch !== '?' && ch !== '!') continue;

    // Tangani elipsis ("...") — lompat ke titik terakhir dari rangkaian titik
    let endPunctIdx = i;
    if (ch === '.') {
      while (endPunctIdx + 1 < masked.length && masked[endPunctIdx + 1] === '.') {
        endPunctIdx += 1;
      }
      const prevChar = i > 0 ? masked[i - 1] : '';
      const nextCharAfterDots = masked[endPunctIdx + 1] || '';

      // Jangan potong angka desimal/ribuan (mis. 3.14 atau 25.000)
      if (/\d/.test(prevChar) && /\d/.test(nextCharAfterDots)) {
        i = endPunctIdx;
        continue;
      }
    }

    // Sertakan tanda kutip/kurung penutup jika menempel tepat setelah tanda baca
    let closingIdx = endPunctIdx;
    while (closingIdx + 1 < masked.length && /["'”’)\]]/.test(masked[closingIdx + 1])) {
      closingIdx += 1;
    }

    // Harus diikuti spasi dan awal kalimat berikutnya (huruf kapital, angka, tanda kutip, kurung, atau [)
    const rest = masked.slice(closingIdx + 1);
    const spaceMatch = rest.match(/^(\s+)([\s\S])/);
    if (!spaceMatch) {
      i = closingIdx;
      continue;
    }

    const nextNonSpace = spaceMatch[2];
    if (!/[A-Z0-9"“'(\[_]/.test(nextNonSpace)) {
      i = closingIdx;
      continue;
    }

    const candidate = masked.slice(start, closingIdx + 1).trim();

    // Jangan potong nomor urut seperti "1." atau "2." di awal kalimat
    if (/^\d{1,2}\.$/.test(candidate)) {
      i = closingIdx;
      continue;
    }

    // Jangan potong singkatan yang diakhiri titik tunggal
    if (ch === '.' && endPunctIdx === i) {
      const lastWordMatch = masked.slice(start, i).match(/([A-Za-z.]+)$/);
      if (lastWordMatch) {
        const tokenLower = lastWordMatch[1].toLowerCase();
        if (ABBREVIATIONS.has(tokenLower) || (tokenLower.length === 1 && !/\s/.test(masked[i - 2] || ' '))) {
          i = closingIdx;
          continue;
        }
      }
    }

    if (candidate) {
      sentences.push(candidate);
    }
    start = closingIdx + 1 + spaceMatch[1].length;
    i = start - 1;
  }

  const tail = masked.slice(start).trim();
  if (tail) {
    sentences.push(tail);
  }

  return sentences.map((s) =>
    s.replace(/__TKATOKEN_(\d+)__/g, (_, idxStr) => placeholders[Number(idxStr)] ?? '')
  );
}

/**
 * Memisahkan satu blok akhir menjadi bagian stimulus tersisa (kiri) dan pertanyaan inti (kanan)
 * bila blok terakhir masih memuat kalimat/baris bacaan sebelum kalimat tanya.
 */
function peelTrailingQuestionFromBlock(block: string): {
  leadingStimulus: string;
  questionPart: string;
} {
  const cleanBlock = block.trim();
  if (!cleanBlock) return { leadingStimulus: '', questionPart: '' };

  // Cek baris-baris di dalam blok
  const lines = cleanBlock
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length >= 2) {
    let splitLineIdx = lines.length - 1;
    if (splitLineIdx > 0 && isParentheticalInstruction(lines[splitLineIdx])) {
      splitLineIdx -= 1;
    }

    const explicitMatch = lines[splitLineIdx].match(EXPLICIT_QUESTION_LABEL_REGEX);
    if (explicitMatch) {
      return {
        leadingStimulus: lines.slice(0, splitLineIdx).join('\n'),
        questionPart: lines.slice(splitLineIdx).join('\n').replace(/^Pertanyaan\s*:\s*/i, ''),
      };
    }

    if (splitLineIdx > 0) {
      const earlierLines = lines.slice(0, splitLineIdx);
      const lastLine = lines.slice(splitLineIdx).join('\n');
      const lastLineSplit = peelSentenceQuestion(lastLine);
      if (lastLineSplit.leadingStimulus) {
        return {
          leadingStimulus: [...earlierLines, lastLineSplit.leadingStimulus].join('\n'),
          questionPart: lastLineSplit.questionPart,
        };
      }
      return {
        leadingStimulus: earlierLines.join('\n'),
        questionPart: lastLine,
      };
    }
  }

  return peelSentenceQuestion(cleanBlock);
}

function peelSentenceQuestion(paragraph: string): {
  leadingStimulus: string;
  questionPart: string;
} {
  const sentences = splitIndonesianSentences(paragraph);
  if (sentences.length < 2) {
    return { leadingStimulus: '', questionPart: paragraph.trim() };
  }

  let qIdx = sentences.length - 1;
  if (qIdx > 0 && isParentheticalInstruction(sentences[qIdx])) {
    qIdx -= 1;
  }

  if (qIdx <= 0) {
    return { leadingStimulus: '', questionPart: paragraph.trim() };
  }

  const candidateQuestion = sentences.slice(qIdx).join(' ');
  const earlierSentences = sentences.slice(0, qIdx);

  // Jika kalimat terakhir jelas merupakan kalimat pertanyaan/perintah soal, atau kalimat sebelumnya bukan pertanyaan
  const allEarlierAreStimulus = earlierSentences.every(
    (s) => isStimulusIntro(s) || !/[?]$/.test(s.trim())
  );

  if (isQuestionSentence(candidateQuestion) || allEarlierAreStimulus) {
    return {
      leadingStimulus: earlierSentences.join(' '),
      questionPart: candidateQuestion,
    };
  }

  return { leadingStimulus: '', questionPart: paragraph.trim() };
}

/**
 * Memisahkan naskah TKA menjadi konten Panel Kiri (hanya judul + gambar + teks bacaan/stimulus)
 * dan konten Panel Kanan (hanya pertanyaan inti + pilihan jawaban menurun).
 */
export function splitTkaQuestionParts(
  pertanyaan: string,
  judulTeks?: string
): SplitTkaQuestionResult {
  const rawPertanyaan = (pertanyaan || '').replace(/\r\n/g, '\n').trim();
  const cleanJudul = (judulTeks || '').trim();

  if (!rawPertanyaan) {
    return {
      hasSeparateStimulus: Boolean(cleanJudul),
      leftText: '',
      leftJudul: cleanJudul || undefined,
      rightPromptText: '',
    };
  }

  const { segments, hasTitle } = parseQuestionSegments(rawPertanyaan, cleanJudul);
  const titleSegments = segments.filter((s) => s.type === 'title');
  const bodySegments = segments.filter((s) => s.type === 'body');
  const combinedBody = bodySegments.map((s) => s.text).join('\n\n').trim();

  const titleBlock = titleSegments
    .map((t) => `[center]${t.text}[/center]`)
    .join('\n');

  if (!combinedBody) {
    return {
      hasSeparateStimulus: Boolean(titleBlock || cleanJudul),
      leftText: titleBlock,
      leftJudul: titleBlock ? undefined : cleanJudul || undefined,
      rightPromptText: '',
    };
  }

  // 1. Cek jika ada pemisah eksplisit baris "Pertanyaan:" atau "Soal:" setelah teks bacaan
  const explicitLines = combinedBody.split('\n');
  const explicitLabelIdx = explicitLines.findIndex(
    (line, idx) => idx > 0 && EXPLICIT_QUESTION_LABEL_REGEX.test(line.trim())
  );
  if (explicitLabelIdx > 0) {
    const stimulusPart = explicitLines.slice(0, explicitLabelIdx).join('\n').trim();
    const promptPart = explicitLines
      .slice(explicitLabelIdx)
      .join('\n')
      .replace(/^(?:pertanyaan|soal)\s*:\s*/i, '')
      .trim();
    if (stimulusPart && promptPart) {
      const leftText = titleBlock ? `${titleBlock}\n\n${stimulusPart}` : stimulusPart;
      return {
        hasSeparateStimulus: true,
        leftText,
        leftJudul: undefined,
        rightPromptText: promptPart,
      };
    }
  }

  // 2. Pisahkan berdasarkan paragraf (baris kosong >= 1)
  const paragraphs = combinedBody
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);

  if (paragraphs.length >= 2) {
    let splitParaIdx = paragraphs.length - 1;
    if (splitParaIdx > 0 && isParentheticalInstruction(paragraphs[splitParaIdx])) {
      splitParaIdx -= 1;
    }

    const earlierParagraphs = paragraphs.slice(0, splitParaIdx);
    const tailBlock = paragraphs.slice(splitParaIdx).join('\n\n');
    const { leadingStimulus, questionPart } = peelTrailingQuestionFromBlock(tailBlock);

    const stimulusParagraphs = leadingStimulus
      ? [...earlierParagraphs, leadingStimulus]
      : earlierParagraphs;
    const stimulusText = stimulusParagraphs.join('\n\n').trim();

    if (stimulusText && questionPart) {
      const leftText = titleBlock ? `${titleBlock}\n\n${stimulusText}` : stimulusText;
      return {
        hasSeparateStimulus: true,
        leftText,
        leftJudul: undefined,
        rightPromptText: questionPart,
      };
    }
  }

  // 3. Paragraf tunggal — cek baris tunggal (\n) atau kalimat majemuk di dalam paragraf
  const { leadingStimulus, questionPart } = peelTrailingQuestionFromBlock(combinedBody);
  if (leadingStimulus && questionPart) {
    const leftText = titleBlock ? `${titleBlock}\n\n${leadingStimulus}` : leadingStimulus;
    return {
      hasSeparateStimulus: true,
      leftText,
      leftJudul: undefined,
      rightPromptText: questionPart,
    };
  }

  // 4. Soal langsung 1 kalimat tanpa teks bacaan terpisah:
  // Kiri HANYA menampilkan judul (bila ada) + gambar (dari komponen pemanggil),
  // sedangkan Kanan HANYA menampilkan pertanyaan inti + pilihan jawaban.
  return {
    hasSeparateStimulus: hasTitle,
    leftText: titleBlock,
    leftJudul: titleBlock ? undefined : cleanJudul || undefined,
    rightPromptText: combinedBody,
  };
}
