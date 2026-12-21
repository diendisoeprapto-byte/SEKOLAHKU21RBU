import JsBarcode from 'jsbarcode';
import QRCode from 'qrcode';
import jsPDF from 'jspdf';
import JSZip from 'jszip';
import { SchoolProfile, Student } from '../types';
import { StoredFaceProfile } from './faceRecognition';
import { StudentCardAssets } from './studentCardSettings';
import {
  CardOrientation,
  formatAcademicYearBadge,
  formatStudentTtl,
  getDisplayLocation,
  getDisplaySchoolName,
  getStudentCardCodeValue,
  resolveCardPhotoUrl,
} from '../components/StudentCardView';

export type ExportCardSides = 'both' | 'front' | 'back';

export interface CardExportOptions {
  profile: SchoolProfile;
  assets: StudentCardAssets;
  activeYear: string;
  faceProfiles?: Record<string, StoredFaceProfile>;
  orientation: CardOrientation;
  photoFit: 'cover' | 'contain';
  photoPositionY: number;
  showCutLines: boolean;
}

const MM_TO_PX = 12; // ~305 DPI crisp export (85.6mm = 1027px, 54mm = 648px)

function loadImageSafe(src?: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    if (!src || !src.trim()) {
      resolve(null);
      return;
    }
    const img = new Image();
    if (!src.startsWith('data:') && !src.startsWith('blob:') && !src.startsWith('/')) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

function drawImageFitted(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
  fit: 'cover' | 'contain',
  posYPercent = 50
) {
  const iw = img.naturalWidth || img.width;
  const ih = img.naturalHeight || img.height;
  if (!iw || !ih) return;

  if (fit === 'contain') {
    const scale = Math.min(dw / iw, dh / ih);
    const rw = iw * scale;
    const rh = ih * scale;
    ctx.drawImage(img, dx + (dw - rw) / 2, dy + (dh - rh) / 2, rw, rh);
    return;
  }

  const targetRatio = dw / dh;
  const imgRatio = iw / ih;
  let sx = 0;
  let sy = 0;
  let sw = iw;
  let sh = ih;

  if (imgRatio > targetRatio) {
    sw = ih * targetRatio;
    sx = (iw - sw) / 2;
  } else {
    sh = iw / targetRatio;
    sy = ((ih - sh) * Math.max(0, Math.min(100, posYPercent))) / 100;
  }

  ctx.drawImage(img, sx, sy, sw, sh, dx, dy, dw, dh);
}

function truncateTextToWidth(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let trimmed = text;
  while (trimmed.length > 1 && ctx.measureText(`${trimmed}…`).width > maxWidth) {
    trimmed = trimmed.slice(0, -1);
  }
  return `${trimmed}…`;
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const words = (text || '').trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return ['-'];
  const lines: string[] = [];
  let current = words[0];
  for (let i = 1; i < words.length; i += 1) {
    const test = `${current} ${words[i]}`;
    if (ctx.measureText(test).width <= maxWidth) {
      current = test;
    } else {
      lines.push(current);
      current = words[i];
      if (lines.length === maxLines - 1) {
        const rest = [current, ...words.slice(i + 1)].join(' ');
        lines.push(truncateTextToWidth(ctx, rest, maxWidth));
        return lines;
      }
    }
  }
  lines.push(current);
  return lines.slice(0, maxLines);
}

function renderBarcodeCanvas(value: string, compact: boolean): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  const clean = (value || '000000').replace(/[^\x20-\x7E]/g, '').trim() || '000000';
  const width = compact
    ? clean.length > 14 ? 2.1 : clean.length > 10 ? 2.4 : 2.7
    : clean.length > 16 ? 2.4 : clean.length > 12 ? 2.8 : 3.2;
  try {
    JsBarcode(canvas, clean, {
      format: 'CODE128',
      lineColor: '#1E293B',
      background: '#FFFFFF',
      width,
      height: compact ? 52 : 58,
      displayValue: true,
      font: 'monospace',
      fontOptions: 'bold',
      fontSize: compact ? 22 : 24,
      textMargin: 3,
      margin: 4,
    });
  } catch {
    JsBarcode(canvas, '000000', {
      format: 'CODE128',
      lineColor: '#1E293B',
      background: '#FFFFFF',
      width: 2.5,
      height: 54,
      displayValue: true,
      font: 'monospace',
      fontOptions: 'bold',
      fontSize: 22,
      margin: 4,
    });
  }
  return canvas;
}

async function renderQrCanvas(value: string, sizePx: number): Promise<HTMLCanvasElement> {
  const canvas = document.createElement('canvas');
  const clean = (value || '000000').trim() || '000000';
  await QRCode.toCanvas(canvas, clean, {
    width: sizePx,
    margin: 1,
    errorCorrectionLevel: 'M',
    color: {
      dark: '#1E293B',
      light: '#FFFFFF',
    },
  });
  return canvas;
}

function sanitizeFilenamePart(raw: string): string {
  return (raw || 'Siswa')
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
}

function mm(val: number): number {
  return val * MM_TO_PX;
}

function pt(val: number): number {
  // 1pt = 0.352778mm
  return val * 0.352778 * MM_TO_PX;
}

export async function renderStudentCardSideCanvas(
  student: Student,
  side: 'front' | 'back',
  opts: CardExportOptions
): Promise<HTMLCanvasElement> {
  const isPortrait = opts.orientation === 'portrait';
  const widthMm = isPortrait ? 54 : 85.6;
  const heightMm = isPortrait ? 85.6 : 54;

  const canvas = document.createElement('canvas');
  canvas.width = Math.round(mm(widthMm));
  canvas.height = Math.round(mm(heightMm));
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const logoSrc = opts.assets.logoUrl || opts.profile.logoSekolahUrl || '';
  const photoSrc = resolveCardPhotoUrl(student, opts.faceProfiles);

  const [logoImg, photoImg, signImg, stampImg] = await Promise.all([
    loadImageSafe(logoSrc),
    side === 'front' ? loadImageSafe(photoSrc) : Promise.resolve(null),
    side === 'back' ? loadImageSafe(opts.assets.signatureUrl) : Promise.resolve(null),
    side === 'back' ? loadImageSafe(opts.assets.stampUrl) : Promise.resolve(null),
  ]);

  const cardW = canvas.width;
  const cardH = canvas.height;
  const radius = mm(3);

  ctx.save();
  drawRoundedRectPath(ctx, 0, 0, cardW, cardH, radius);
  ctx.clip();

  // Background krem bersih
  ctx.fillStyle = '#FFFDF9';
  ctx.fillRect(0, 0, cardW, cardH);

  const codeValue = getStudentCardCodeValue(student);
  const schoolName = getDisplaySchoolName(opts.profile);
  const schoolLoc = getDisplayLocation(opts.profile);
  const statusLabel =
    student.status === 'graduated'
      ? 'ALUMNI'
      : student.status === 'moved_out'
      ? 'PINDAH'
      : 'MURID AKTIF';

  if (side === 'front') {
    if (isPortrait) {
      // === FRONT PORTRAIT (54 x 85.6 mm) ===
      const headerH = mm(16);
      const grad = ctx.createLinearGradient(0, 0, cardW, headerH);
      grad.addColorStop(0, '#B91C1C');
      grad.addColorStop(0.68, '#DC2626');
      grad.addColorStop(1, '#991B1B');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, cardW, headerH);

      // Gold border bawah header
      ctx.fillStyle = '#D97706';
      ctx.fillRect(0, headerH - mm(0.6), cardW, mm(0.6));

      // Lingkaran logo kiri atas
      const logoCx = mm(2.2 + 3.4);
      const logoCy = mm(1.1 + 3.4);
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(logoCx, logoCy, mm(3.4), 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#FDE68A';
      ctx.lineWidth = mm(0.35);
      ctx.stroke();

      if (logoImg) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(logoCx, logoCy, mm(2.9), 0, Math.PI * 2);
        ctx.clip();
        drawImageFitted(ctx, logoImg, logoCx - mm(2.9), logoCy - mm(2.9), mm(5.8), mm(5.8), 'contain');
        ctx.restore();
      }

      // Badge SERBU 21 kanan atas
      const badgeW = mm(8.4);
      const badgeH = mm(5.8);
      const badgeX = cardW - mm(2.2) - badgeW;
      const badgeY = mm(1.2);
      ctx.fillStyle = '#1E293B';
      drawRoundedRectPath(ctx, badgeX, badgeY, badgeW, badgeH, mm(1.1));
      ctx.fill();
      ctx.strokeStyle = '#D97706';
      ctx.lineWidth = mm(0.35);
      ctx.stroke();
      ctx.textAlign = 'center';
      ctx.fillStyle = '#FDE68A';
      ctx.font = `900 ${pt(3.6)}px sans-serif`;
      ctx.fillText('SERBU', badgeX + badgeW / 2, badgeY + mm(2.4));
      ctx.fillStyle = '#FFFFFF';
      ctx.font = `900 ${pt(5.5)}px sans-serif`;
      ctx.fillText('21', badgeX + badgeW / 2, badgeY + mm(5));

      // KARTU PELAJAR di tengah atas (dinaikkan)
      ctx.textAlign = 'center';
      ctx.fillStyle = '#FDE68A';
      ctx.font = `900 ${pt(5.5)}px sans-serif`;
      ctx.fillText('KARTU PELAJAR', cardW / 2, mm(3.6));
      ctx.fillStyle = 'rgba(253, 230, 138, 0.78)';
      ctx.fillRect(cardW / 2 - mm(6), mm(4.2), mm(12), mm(0.32));

      // Nama Sekolah & NPSN/Kec/Kota dinaikkan di atas border emas
      ctx.fillStyle = '#FFFFFF';
      ctx.font = `900 ${pt(5.4)}px sans-serif`;
      ctx.fillText(truncateTextToWidth(ctx, schoolName, cardW - mm(4.4)), cardW / 2, mm(10.2));
      ctx.fillStyle = '#FEE2E2';
      ctx.font = `600 ${pt(3.85)}px sans-serif`;
      ctx.fillText(truncateTextToWidth(ctx, schoolLoc, cardW - mm(4.4)), cardW / 2, mm(12.8));

      // Watermark tengah
      if (logoImg) {
        ctx.save();
        ctx.globalAlpha = 0.055;
        drawImageFitted(ctx, logoImg, cardW / 2 - mm(16), mm(34), mm(32), mm(32), 'contain');
        ctx.restore();
      }

      // Pills TA & Status
      const pillY = headerH + mm(1.5);
      const taText = formatAcademicYearBadge(opts.activeYear);
      ctx.font = `900 ${pt(4.3)}px sans-serif`;
      const taW = Math.min(mm(24), ctx.measureText(taText).width + mm(3.2));
      ctx.fillStyle = '#FEF3C7';
      drawRoundedRectPath(ctx, mm(2.6), pillY, taW, mm(3.4), mm(1.7));
      ctx.fill();
      ctx.strokeStyle = '#D97706';
      ctx.lineWidth = mm(0.25);
      ctx.stroke();
      ctx.fillStyle = '#92400E';
      ctx.textAlign = 'center';
      ctx.fillText(taText, mm(2.6) + taW / 2, pillY + mm(2.35));

      const stW = Math.min(mm(22), ctx.measureText(statusLabel).width + mm(3.2));
      ctx.fillStyle = statusLabel === 'MURID AKTIF' ? '#DCFCE7' : '#FEE2E2';
      drawRoundedRectPath(ctx, cardW - mm(2.6) - stW, pillY, stW, mm(3.4), mm(1.7));
      ctx.fill();
      ctx.fillStyle = statusLabel === 'MURID AKTIF' ? '#166534' : '#991B1B';
      ctx.fillText(statusLabel, cardW - mm(2.6) - stW / 2, pillY + mm(2.35));

      // Foto Siswa Tengah
      const photoW = mm(22.8);
      const photoH = mm(28.2);
      const photoX = (cardW - photoW) / 2;
      const photoY = pillY + mm(4.4);
      ctx.fillStyle = '#FFFFFF';
      drawRoundedRectPath(ctx, photoX, photoY, photoW, photoH, mm(1.8));
      ctx.fill();
      if (photoImg) {
        ctx.save();
        drawRoundedRectPath(ctx, photoX, photoY, photoW, photoH, mm(1.8));
        ctx.clip();
        drawImageFitted(ctx, photoImg, photoX, photoY, photoW, photoH, opts.photoFit, opts.photoPositionY);
        ctx.restore();
      }
      ctx.strokeStyle = '#F59E0B';
      ctx.lineWidth = mm(0.8);
      drawRoundedRectPath(ctx, photoX, photoY, photoW, photoH, mm(1.8));
      ctx.stroke();
      ctx.strokeStyle = '#B91C1C';
      ctx.lineWidth = mm(0.45);
      ctx.stroke();

      // Nama Siswa
      const nameY = photoY + photoH + mm(2.8);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#0F172A';
      ctx.font = `900 ${pt(5.7)}px sans-serif`;
      const nameLines = wrapTextLines(ctx, (student.nama || '-').toUpperCase(), cardW - mm(5.4), 2);
      nameLines.forEach((line, idx) => {
        ctx.fillText(line, cardW / 2, nameY + idx * mm(2.4));
      });

      // Kotak Biodata
      const bioY = nameY + (nameLines.length > 1 ? mm(3.7) : mm(1.7));
      const bioH = mm(12.2);
      const bioX = mm(2.6);
      const bioW = cardW - mm(5.2);
      ctx.fillStyle = 'rgba(255,255,255,0.88)';
      drawRoundedRectPath(ctx, bioX, bioY, bioW, bioH, mm(1.2));
      ctx.fill();
      ctx.strokeStyle = '#E2E8F0';
      ctx.lineWidth = mm(0.25);
      ctx.stroke();

      const rows: Array<[string, string, string]> = [
        ['NIS / NISN', `: ${(student.nis || student.nipd || '-').trim() || '-'} / ${(student.nisn || '-').trim() || '-'}`, '#0F172A'],
        ['KELAS', `: ${student.kelas || '-'}`, '#991B1B'],
        ['TTL', `: ${formatStudentTtl(student)}`, '#1E293B'],
        ['STATUS', `: ${statusLabel}`, '#166534'],
      ];
      rows.forEach(([label, val, color], idx) => {
        const ry = bioY + mm(2.6 + idx * 2.85);
        ctx.textAlign = 'left';
        ctx.fillStyle = '#64748B';
        ctx.font = `700 ${pt(4.3)}px sans-serif`;
        ctx.fillText(label, bioX + mm(1.5), ry);
        ctx.fillStyle = color;
        ctx.font = idx === 0 ? `700 ${pt(4.3)}px monospace` : `800 ${pt(4.35)}px sans-serif`;
        ctx.fillText(truncateTextToWidth(ctx, val, bioW - mm(17)), bioX + mm(15.5), ry);
      });

      // Barcode Box di bawah biodata (tidak pernah menimpa biodata)
      const footerH = mm(3.4);
      const bcH = mm(9.2);
      const bcY = cardH - footerH - mm(1.1) - bcH;
      const bcX = mm(2.6);
      const bcW = cardW - mm(5.2);
      ctx.fillStyle = '#FFFFFF';
      drawRoundedRectPath(ctx, bcX, bcY, bcW, bcH, mm(1.3));
      ctx.fill();
      ctx.strokeStyle = 'rgba(185, 28, 28, 0.35)';
      ctx.lineWidth = mm(0.3);
      ctx.stroke();
      ctx.fillStyle = '#B91C1C';
      ctx.fillRect(bcX, bcY, mm(1), bcH);
      ctx.fillStyle = '#1E293B';
      ctx.fillRect(bcX + bcW - mm(1), bcY, mm(1), bcH);

      const bcCanvas = renderBarcodeCanvas(codeValue, true);
      drawImageFitted(ctx, bcCanvas as unknown as HTMLImageElement, bcX + mm(1.6), bcY + mm(0.45), bcW - mm(3.2), bcH - mm(0.9), 'contain');

      // Footer
      const fGrad = ctx.createLinearGradient(0, cardH - footerH, cardW, cardH);
      fGrad.addColorStop(0, '#1E293B');
      fGrad.addColorStop(0.5, '#B91C1C');
      fGrad.addColorStop(1, '#1E293B');
      ctx.fillStyle = fGrad;
      ctx.fillRect(0, cardH - footerH, cardW, footerH);
      ctx.fillStyle = '#FFFFFF';
      ctx.textAlign = 'center';
      ctx.font = `700 ${pt(3.7)}px sans-serif`;
      ctx.fillText('SERBU 21 • Berlaku selama menjadi siswa aktif', cardW / 2, cardH - mm(1.1));
    } else {
      // === FRONT LANDSCAPE (85.6 x 54 mm) ===
      const headerH = mm(10.8);
      const grad = ctx.createLinearGradient(0, 0, cardW, headerH);
      grad.addColorStop(0, '#B91C1C');
      grad.addColorStop(0.7, '#DC2626');
      grad.addColorStop(1, '#991B1B');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, cardW, headerH);
      ctx.fillStyle = '#D97706';
      ctx.fillRect(0, headerH - mm(0.55), cardW, mm(0.55));

      // Logo Lingkaran Kiri
      const logoCx = mm(2.5 + 3.7);
      const logoCy = mm(0.9 + 3.7);
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(logoCx, logoCy, mm(3.7), 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#FDE68A';
      ctx.lineWidth = mm(0.35);
      ctx.stroke();
      if (logoImg) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(logoCx, logoCy, mm(3.15), 0, Math.PI * 2);
        ctx.clip();
        drawImageFitted(ctx, logoImg, logoCx - mm(3.15), logoCy - mm(3.15), mm(6.3), mm(6.3), 'contain');
        ctx.restore();
      }

      // Badge SERBU 21 kanan
      const badgeW = mm(9.2);
      const badgeH = mm(6.4);
      const badgeX = cardW - mm(2.5) - badgeW;
      const badgeY = mm(1.1);
      ctx.fillStyle = '#1E293B';
      drawRoundedRectPath(ctx, badgeX, badgeY, badgeW, badgeH, mm(1.2));
      ctx.fill();
      ctx.strokeStyle = '#D97706';
      ctx.lineWidth = mm(0.35);
      ctx.stroke();
      ctx.textAlign = 'center';
      ctx.fillStyle = '#FDE68A';
      ctx.font = `900 ${pt(3.9)}px sans-serif`;
      ctx.fillText('SERBU', badgeX + badgeW / 2, badgeY + mm(2.6));
      ctx.fillStyle = '#FFFFFF';
      ctx.font = `900 ${pt(6.2)}px sans-serif`;
      ctx.fillText('21', badgeX + badgeW / 2, badgeY + mm(5.6));

      // Teks Header (KARTU PELAJAR, Nama Sekolah, NPSN/Kec/Kota dinaikkan rapi di atas border emas)
      const textLeft = mm(11.6);
      const maxHdrW = badgeX - textLeft - mm(2);
      ctx.textAlign = 'left';
      ctx.fillStyle = '#FDE68A';
      ctx.font = `900 ${pt(5.5)}px sans-serif`;
      ctx.fillText('KARTU PELAJAR', textLeft, mm(2.6));
      ctx.fillStyle = '#FFFFFF';
      ctx.font = `900 ${pt(6.0)}px sans-serif`;
      ctx.fillText(truncateTextToWidth(ctx, schoolName, maxHdrW), textLeft, mm(5.3));
      ctx.fillStyle = '#FEE2E2';
      ctx.font = `600 ${pt(4.15)}px sans-serif`;
      ctx.fillText(truncateTextToWidth(ctx, schoolLoc, maxHdrW), textLeft, mm(7.5));

      // Watermark Logo
      if (logoImg) {
        ctx.save();
        ctx.globalAlpha = 0.06;
        drawImageFitted(ctx, logoImg, cardW / 2 - mm(14), mm(12), mm(28), mm(28), 'contain');
        ctx.restore();
      }

      // Foto Kiri
      const photoX = mm(2.5);
      const photoY = headerH + mm(1.5);
      const photoW = mm(19.6);
      const photoH = mm(25.0);
      ctx.fillStyle = '#FFFFFF';
      drawRoundedRectPath(ctx, photoX, photoY, photoW, photoH, mm(1.5));
      ctx.fill();
      if (photoImg) {
        ctx.save();
        drawRoundedRectPath(ctx, photoX, photoY, photoW, photoH, mm(1.5));
        ctx.clip();
        drawImageFitted(ctx, photoImg, photoX, photoY, photoW, photoH, opts.photoFit, opts.photoPositionY);
        ctx.restore();
      }
      ctx.strokeStyle = '#F59E0B';
      ctx.lineWidth = mm(0.75);
      drawRoundedRectPath(ctx, photoX, photoY, photoW, photoH, mm(1.5));
      ctx.stroke();
      ctx.strokeStyle = '#B91C1C';
      ctx.lineWidth = mm(0.45);
      ctx.stroke();

      // Biodata Kanan
      const bioX = photoX + photoW + mm(2.4);
      const bioRight = cardW - mm(2.5);
      const bioW = bioRight - bioX;

      const taText = formatAcademicYearBadge(opts.activeYear);
      ctx.font = `900 ${pt(4.4)}px sans-serif`;
      const taW = Math.min(mm(26), ctx.measureText(taText).width + mm(3));
      ctx.fillStyle = '#FEF3C7';
      drawRoundedRectPath(ctx, bioX, photoY, taW, mm(3.3), mm(1.65));
      ctx.fill();
      ctx.strokeStyle = '#D97706';
      ctx.lineWidth = mm(0.25);
      ctx.stroke();
      ctx.fillStyle = '#92400E';
      ctx.textAlign = 'center';
      ctx.fillText(taText, bioX + taW / 2, photoY + mm(2.3));

      const stW = Math.min(mm(22), ctx.measureText(statusLabel).width + mm(2.8));
      ctx.fillStyle = statusLabel === 'MURID AKTIF' ? '#DCFCE7' : '#FEE2E2';
      drawRoundedRectPath(ctx, bioRight - stW, photoY, stW, mm(3.3), mm(1.65));
      ctx.fill();
      ctx.fillStyle = statusLabel === 'MURID AKTIF' ? '#166534' : '#991B1B';
      ctx.fillText(statusLabel, bioRight - stW / 2, photoY + mm(2.3));

      ctx.textAlign = 'left';
      ctx.fillStyle = '#B91C1C';
      ctx.font = `700 ${pt(3.9)}px sans-serif`;
      ctx.fillText('NAMA', bioX, photoY + mm(5.3));

      ctx.fillStyle = '#0F172A';
      ctx.font = `900 ${pt(5.8)}px sans-serif`;
      const nameLines = wrapTextLines(ctx, (student.nama || '-').toUpperCase(), bioW, 2);
      nameLines.forEach((line, idx) => {
        ctx.fillText(line, bioX, photoY + mm(7.8 + idx * 2.4));
      });

      const detailStart = photoY + (nameLines.length > 1 ? mm(13.0) : mm(10.8));
      const rows: Array<[string, string, string]> = [
        ['NIS / NISN', `: ${(student.nis || student.nipd || '-').trim() || '-'} / ${(student.nisn || '-').trim() || '-'}`, '#0F172A'],
        ['KELAS', `: ${student.kelas || '-'}`, '#991B1B'],
        ['TTL', `: ${formatStudentTtl(student)}`, '#1E293B'],
        ['STATUS', `: ${statusLabel}`, '#166534'],
      ];
      rows.forEach(([label, val, color], idx) => {
        const ry = detailStart + idx * mm(3.15);
        ctx.fillStyle = '#64748B';
        ctx.font = `700 ${pt(4.4)}px sans-serif`;
        ctx.fillText(label, bioX, ry);
        ctx.fillStyle = color;
        ctx.font = idx === 0 ? `700 ${pt(4.6)}px monospace` : `800 ${pt(4.6)}px sans-serif`;
        ctx.fillText(truncateTextToWidth(ctx, val, bioW - mm(17.5)), bioX + mm(17), ry);
      });

      // Barcode Box di bawah foto+biodata (tanpa overlap)
      const footerH = mm(3.4);
      const bcH = mm(9.8);
      const bcY = cardH - footerH - mm(1.1) - bcH;
      const bcX = mm(2.5);
      const bcW = cardW - mm(5);
      ctx.fillStyle = '#FFFFFF';
      drawRoundedRectPath(ctx, bcX, bcY, bcW, bcH, mm(1.3));
      ctx.fill();
      ctx.strokeStyle = 'rgba(185, 28, 28, 0.35)';
      ctx.lineWidth = mm(0.3);
      ctx.stroke();
      ctx.fillStyle = '#B91C1C';
      ctx.fillRect(bcX, bcY, mm(1.1), bcH);
      ctx.fillStyle = '#1E293B';
      ctx.fillRect(bcX + bcW - mm(1.1), bcY, mm(1.1), bcH);

      const bcCanvas = renderBarcodeCanvas(codeValue, false);
      drawImageFitted(ctx, bcCanvas as unknown as HTMLImageElement, bcX + mm(2), bcY + mm(0.45), bcW - mm(4), bcH - mm(0.9), 'contain');

      // Footer
      const fGrad = ctx.createLinearGradient(0, cardH - footerH, cardW, cardH);
      fGrad.addColorStop(0, '#1E293B');
      fGrad.addColorStop(0.5, '#B91C1C');
      fGrad.addColorStop(1, '#1E293B');
      ctx.fillStyle = fGrad;
      ctx.fillRect(0, cardH - footerH, cardW, footerH);
      ctx.fillStyle = '#FFFFFF';
      ctx.textAlign = 'center';
      ctx.font = `700 ${pt(4)}px sans-serif`;
      ctx.fillText(
        'Sistem Edukasi, Rapor & Basis Data Utama 21 • Berlaku selama menjadi siswa aktif',
        cardW / 2,
        cardH - mm(1.05)
      );
    }
  } else {
    // === BACK SIDE ===
    const headmasterName = (opts.assets.headmasterName || opts.profile.kepalaSekolah?.nama || 'Darti Isyanti, M.Pd.').trim();
    const headmasterNip = (opts.assets.headmasterNip ?? opts.profile.kepalaSekolah?.nip ?? '').trim();

    if (isPortrait) {
      const headerH = mm(10.6);
      const grad = ctx.createLinearGradient(0, 0, cardW, headerH);
      grad.addColorStop(0, '#1E293B');
      grad.addColorStop(0.65, '#991B1B');
      grad.addColorStop(1, '#B91C1C');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, cardW, headerH);
      ctx.fillStyle = '#D97706';
      ctx.fillRect(0, headerH - mm(0.6), cardW, mm(0.6));

      ctx.textAlign = 'center';
      ctx.fillStyle = '#FFFFFF';
      ctx.font = `900 ${pt(5.0)}px sans-serif`;
      ctx.fillText('IDENTITAS DIGITAL & TATA TERTIB', cardW / 2, mm(3.8));
      ctx.fillStyle = '#FDE68A';
      ctx.font = `800 ${pt(4.0)}px sans-serif`;
      ctx.fillText(truncateTextToWidth(ctx, `SERBU 21 • ${schoolName}`, cardW - mm(4)), cardW / 2, mm(6.9));

      if (logoImg) {
        ctx.save();
        ctx.globalAlpha = 0.055;
        drawImageFitted(ctx, logoImg, cardW / 2 - mm(15), cardH / 2 - mm(15), mm(30), mm(30), 'contain');
        ctx.restore();
      }

      // QR Box
      const qrBoxW = mm(31);
      const qrBoxH = mm(31.5);
      const qrBoxX = (cardW - qrBoxW) / 2;
      const qrBoxY = headerH + mm(2.2);
      ctx.fillStyle = '#FFFFFF';
      drawRoundedRectPath(ctx, qrBoxX, qrBoxY, qrBoxW, qrBoxH, mm(1.8));
      ctx.fill();
      ctx.strokeStyle = 'rgba(185, 28, 28, 0.4)';
      ctx.lineWidth = mm(0.35);
      ctx.stroke();
      ctx.fillStyle = '#B91C1C';
      ctx.fillRect(qrBoxX, qrBoxY, qrBoxW, mm(0.9));

      const qrCanvas = await renderQrCanvas(codeValue, Math.round(mm(23.5)));
      ctx.drawImage(qrCanvas, (cardW - mm(23.5)) / 2, qrBoxY + mm(1.6), mm(23.5), mm(23.5));

      ctx.textAlign = 'center';
      ctx.fillStyle = '#991B1B';
      ctx.font = `900 ${pt(3.8)}px sans-serif`;
      ctx.fillText('PINDAI UNTUK ABSENSI & CBT', cardW / 2, qrBoxY + mm(27.5));
      ctx.fillStyle = '#475569';
      ctx.font = `700 ${pt(4.1)}px monospace`;
      ctx.fillText(truncateTextToWidth(ctx, codeValue, qrBoxW - mm(2)), cardW / 2, qrBoxY + mm(30.2));

      // Rules
      const rulesY = qrBoxY + qrBoxH + mm(3.2);
      ctx.textAlign = 'left';
      ctx.fillStyle = '#991B1B';
      ctx.font = `900 ${pt(4.5)}px sans-serif`;
      ctx.fillText('Ketentuan Penggunaan Kartu:', mm(3), rulesY);

      const rules = [
        `1. Wajib dibawa di lingkungan ${opts.profile.name || 'sekolah'}.`,
        '2. Untuk absensi harian, ujian CBT/TKA, & layanan.',
        '3. Dilarang meminjamkan; lapor jika hilang.',
      ];
      ctx.fillStyle = '#1E293B';
      ctx.font = `600 ${pt(4.3)}px sans-serif`;
      rules.forEach((r, idx) => {
        ctx.fillText(truncateTextToWidth(ctx, r, cardW - mm(6)), mm(3), rulesY + mm(2.6 + idx * 2.5));
      });

      // TTD & Stempel Kepala Sekolah
      const footerH = mm(3.8);
      const signAreaY = cardH - footerH - mm(17.5);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#334155';
      ctx.font = `600 ${pt(4.5)}px sans-serif`;
      ctx.fillText(`${opts.profile.kota ? `${opts.profile.kota}, ` : ''}Kepala Sekolah,`, cardW / 2, signAreaY);

      if (signImg) {
        ctx.save();
        ctx.globalCompositeOperation = 'multiply';
        drawImageFitted(ctx, signImg, cardW / 2 - mm(16), signAreaY + mm(1), mm(32), mm(10), 'contain');
        ctx.restore();
      }
      if (stampImg) {
        ctx.save();
        ctx.globalCompositeOperation = 'multiply';
        ctx.globalAlpha = opts.assets.stampOpacity / 100;
        const stSize = mm(12.5) * (opts.assets.stampSize / 100);
        const stCx = cardW / 2 + mm(opts.assets.stampOffsetX * 0.26);
        const stCy = signAreaY + mm(6) + mm(opts.assets.stampOffsetY * 0.26);
        drawImageFitted(ctx, stampImg, stCx - stSize / 2, stCy - stSize / 2, stSize, stSize, 'contain');
        ctx.restore();
      }

      ctx.fillStyle = '#0F172A';
      ctx.font = `900 ${pt(4.9)}px sans-serif`;
      ctx.fillText(truncateTextToWidth(ctx, headmasterName, cardW - mm(6)), cardW / 2, signAreaY + mm(13));
      ctx.fillStyle = '#475569';
      ctx.font = `700 ${pt(4.2)}px sans-serif`;
      ctx.fillText(`NIP. ${headmasterNip || '-'}`, cardW / 2, signAreaY + mm(15.4));

      // Footer
      ctx.fillStyle = '#1E293B';
      ctx.fillRect(0, cardH - footerH, cardW, footerH);
      ctx.fillStyle = '#B91C1C';
      ctx.fillRect(0, cardH - footerH, cardW, mm(0.4));
      ctx.fillStyle = '#FEF3C7';
      ctx.textAlign = 'center';
      ctx.font = `600 ${pt(3.7)}px sans-serif`;
      ctx.fillText(
        `NPSN ${opts.profile.npsn || '20100673'} • ${opts.profile.kota || 'Jakarta Utara'}`,
        cardW / 2,
        cardH - mm(1.1)
      );
    } else {
      // === BACK LANDSCAPE (85.6 x 54 mm) ===
      const headerH = mm(7.2);
      const grad = ctx.createLinearGradient(0, 0, cardW, headerH);
      grad.addColorStop(0, '#1E293B');
      grad.addColorStop(0.65, '#991B1B');
      grad.addColorStop(1, '#B91C1C');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, cardW, headerH);
      ctx.fillStyle = '#D97706';
      ctx.fillRect(0, headerH - mm(0.55), cardW, mm(0.55));

      ctx.textAlign = 'left';
      ctx.fillStyle = '#FFFFFF';
      ctx.font = `900 ${pt(5.6)}px sans-serif`;
      ctx.fillText('IDENTITAS DIGITAL & TATA TERTIB', mm(2.6), mm(4.1));
      ctx.textAlign = 'right';
      ctx.fillStyle = '#FDE68A';
      ctx.font = `800 ${pt(4.6)}px sans-serif`;
      ctx.fillText('SERBU 21', cardW - mm(2.6), mm(4.0));

      if (logoImg) {
        ctx.save();
        ctx.globalAlpha = 0.055;
        drawImageFitted(ctx, logoImg, cardW / 2 - mm(14), cardH / 2 - mm(14), mm(28), mm(28), 'contain');
        ctx.restore();
      }

      // QR Kiri
      const qrBoxX = mm(2.6);
      const qrBoxY = headerH + mm(2.0);
      const qrBoxW = mm(26.5);
      const qrBoxH = mm(38.5);
      ctx.fillStyle = '#FFFFFF';
      drawRoundedRectPath(ctx, qrBoxX, qrBoxY, qrBoxW, qrBoxH, mm(1.6));
      ctx.fill();
      ctx.strokeStyle = 'rgba(185, 28, 28, 0.4)';
      ctx.lineWidth = mm(0.35);
      ctx.stroke();
      ctx.fillStyle = '#B91C1C';
      ctx.fillRect(qrBoxX, qrBoxY, qrBoxW, mm(0.9));

      const qrCanvas = await renderQrCanvas(codeValue, Math.round(mm(21.5)));
      ctx.drawImage(qrCanvas, qrBoxX + (qrBoxW - mm(21.5)) / 2, qrBoxY + mm(2.2), mm(21.5), mm(21.5));

      ctx.textAlign = 'center';
      ctx.fillStyle = '#991B1B';
      ctx.font = `900 ${pt(4.0)}px sans-serif`;
      ctx.fillText('PINDAI UNTUK ABSENSI', qrBoxX + qrBoxW / 2, qrBoxY + mm(27.0));
      ctx.fillText('& CBT (SERBU 21)', qrBoxX + qrBoxW / 2, qrBoxY + mm(29.3));
      ctx.fillStyle = '#475569';
      ctx.font = `700 ${pt(4.2)}px monospace`;
      ctx.fillText(truncateTextToWidth(ctx, codeValue, qrBoxW - mm(2)), qrBoxX + qrBoxW / 2, qrBoxY + mm(33.2));

      // Kolom Kanan: Tata Tertib + TTD
      const rightX = qrBoxX + qrBoxW + mm(2.8);
      const rightW = cardW - mm(2.6) - rightX;
      ctx.textAlign = 'left';
      ctx.fillStyle = '#991B1B';
      ctx.font = `900 ${pt(4.9)}px sans-serif`;
      ctx.fillText('Ketentuan Penggunaan Kartu:', rightX, qrBoxY + mm(2.3));

      const rules = [
        `1. Wajib dibawa di lingkungan ${opts.profile.name || 'sekolah'}.`,
        '2. Digunakan untuk absensi harian, ujian CBT/TKA, & layanan sekolah.',
        '3. Dilarang meminjamkan/merusak kartu; lapor wali kelas jika hilang.',
      ];
      ctx.fillStyle = '#1E293B';
      ctx.font = `600 ${pt(4.5)}px sans-serif`;
      let ry = qrBoxY + mm(5.0);
      rules.forEach((rule) => {
        const lines = wrapTextLines(ctx, rule, rightW, 2);
        lines.forEach((ln) => {
          ctx.fillText(ln, rightX, ry);
          ry += mm(2.3);
        });
      });

      const footerH = mm(3.8);
      const signAreaY = cardH - footerH - mm(17.5);
      ctx.textAlign = 'right';
      ctx.fillStyle = '#334155';
      ctx.font = `600 ${pt(4.6)}px sans-serif`;
      ctx.fillText(`${opts.profile.kota ? `${opts.profile.kota}, ` : ''}Kepala Sekolah,`, cardW - mm(2.8), signAreaY);

      const signBoxCx = cardW - mm(21.5);
      if (signImg) {
        ctx.save();
        ctx.globalCompositeOperation = 'multiply';
        drawImageFitted(ctx, signImg, signBoxCx - mm(17), signAreaY + mm(0.8), mm(34), mm(10.5), 'contain');
        ctx.restore();
      }
      if (stampImg) {
        ctx.save();
        ctx.globalCompositeOperation = 'multiply';
        ctx.globalAlpha = opts.assets.stampOpacity / 100;
        const stSize = mm(12.5) * (opts.assets.stampSize / 100);
        const stCx = signBoxCx + mm(opts.assets.stampOffsetX * 0.26);
        const stCy = signAreaY + mm(6) + mm(opts.assets.stampOffsetY * 0.26);
        drawImageFitted(ctx, stampImg, stCx - stSize / 2, stCy - stSize / 2, stSize, stSize, 'contain');
        ctx.restore();
      }

      ctx.fillStyle = '#0F172A';
      ctx.font = `900 ${pt(5.0)}px sans-serif`;
      ctx.fillText(truncateTextToWidth(ctx, headmasterName, rightW), cardW - mm(2.8), signAreaY + mm(13.2));
      ctx.fillStyle = '#475569';
      ctx.font = `700 ${pt(4.3)}px sans-serif`;
      ctx.fillText(`NIP. ${headmasterNip || '-'}`, cardW - mm(2.8), signAreaY + mm(15.6));

      // Footer
      ctx.fillStyle = '#1E293B';
      ctx.fillRect(0, cardH - footerH, cardW, footerH);
      ctx.fillStyle = '#B91C1C';
      ctx.fillRect(0, cardH - footerH, cardW, mm(0.4));
      ctx.fillStyle = '#FEF3C7';
      ctx.textAlign = 'center';
      ctx.font = `600 ${pt(4.1)}px sans-serif`;
      const footerTxt = `${opts.profile.alamat ? `${opts.profile.alamat} • ` : ''}NPSN ${opts.profile.npsn || '20100673'} • ${opts.profile.kota || 'Jakarta Utara'}`;
      ctx.fillText(truncateTextToWidth(ctx, footerTxt, cardW - mm(4)), cardW / 2, cardH - mm(1.1));
    }
  }

  ctx.restore();

  // Outer card border / cut line
  ctx.save();
  drawRoundedRectPath(ctx, mm(0.2), mm(0.2), cardW - mm(0.4), cardH - mm(0.4), radius);
  if (opts.showCutLines) {
    ctx.setLineDash([mm(1.5), mm(1.2)]);
    ctx.strokeStyle = '#94A3B8';
    ctx.lineWidth = mm(0.35);
  } else {
    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = mm(0.3);
  }
  ctx.stroke();
  ctx.restore();

  return canvas;
}

async function renderStudentPairCanvas(
  student: Student,
  opts: CardExportOptions
): Promise<HTMLCanvasElement> {
  const [frontCanvas, backCanvas] = await Promise.all([
    renderStudentCardSideCanvas(student, 'front', opts),
    renderStudentCardSideCanvas(student, 'back', opts),
  ]);
  const gap = Math.round(mm(4));
  const pad = Math.round(mm(3));
  const out = document.createElement('canvas');
  out.width = frontCanvas.width + backCanvas.width + gap + pad * 2;
  out.height = Math.max(frontCanvas.height, backCanvas.height) + pad * 2;
  const ctx = out.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, out.width, out.height);
    ctx.drawImage(frontCanvas, pad, pad);
    ctx.drawImage(backCanvas, pad + frontCanvas.width + gap, pad);
  }
  return out;
}

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Gagal membuat file gambar PNG.'));
    }, 'image/png');
  });
}

export async function downloadSingleStudentCardPng(
  student: Student,
  sides: ExportCardSides,
  opts: CardExportOptions
): Promise<void> {
  const baseName = `Kartu_Pelajar_${sanitizeFilenamePart(student.kelas)}_${sanitizeFilenamePart(student.nama)}`;
  if (sides === 'both') {
    const pairCanvas = await renderStudentPairCanvas(student, opts);
    const blob = await canvasToPngBlob(pairCanvas);
    triggerBlobDownload(blob, `${baseName}_Depan_Belakang.png`);
    return;
  }
  const singleCanvas = await renderStudentCardSideCanvas(student, sides, opts);
  const blob = await canvasToPngBlob(singleCanvas);
  const sideLabel = sides === 'front' ? 'Depan' : 'Belakang';
  triggerBlobDownload(blob, `${baseName}_${sideLabel}.png`);
}

export async function downloadCardsZipPng(
  students: Student[],
  sides: ExportCardSides,
  opts: CardExportOptions,
  filenameLabel: string,
  onProgress?: (current: number, total: number) => void
): Promise<void> {
  const zip = new JSZip();
  for (let i = 0; i < students.length; i += 1) {
    const s = students[i];
    const baseName = `${String(i + 1).padStart(2, '0')}_${sanitizeFilenamePart(s.kelas)}_${sanitizeFilenamePart(s.nama)}_${sanitizeFilenamePart(s.nisn || s.id)}`;
    if (sides === 'both') {
      const pairCanvas = await renderStudentPairCanvas(s, opts);
      zip.file(`${baseName}_Depan_Belakang.png`, await canvasToPngBlob(pairCanvas));
    } else {
      const c = await renderStudentCardSideCanvas(s, sides, opts);
      zip.file(`${baseName}_${sides === 'front' ? 'Depan' : 'Belakang'}.png`, await canvasToPngBlob(c));
    }
    onProgress?.(i + 1, students.length);
  }
  const zipBlob = await zip.generateAsync({ type: 'blob' });
  triggerBlobDownload(zipBlob, `Kartu_Pelajar_${sanitizeFilenamePart(filenameLabel)}.zip`);
}

export async function downloadCardsPdf(
  students: Student[],
  sides: ExportCardSides,
  opts: CardExportOptions,
  filenameLabel: string,
  onProgress?: (current: number, total: number) => void
): Promise<void> {
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const isPortrait = opts.orientation === 'portrait';
  const cardW = isPortrait ? 54 : 85.6;
  const cardH = isPortrait ? 85.6 : 54;
  const pageW = 210;

  if (sides === 'both') {
    const perPage = isPortrait ? 3 : 4;
    const gapX = isPortrait ? 6 : 5;
    const gapY = isPortrait ? 5 : 5.5;
    const totalRowW = cardW * 2 + gapX;
    const startX = (pageW - totalRowW) / 2;
    const startY = 10;

    for (let i = 0; i < students.length; i += 1) {
      if (i > 0 && i % perPage === 0) pdf.addPage();
      const idxInPage = i % perPage;
      const y = startY + idxInPage * (cardH + gapY);

      const [frontCanvas, backCanvas] = await Promise.all([
        renderStudentCardSideCanvas(students[i], 'front', opts),
        renderStudentCardSideCanvas(students[i], 'back', opts),
      ]);
      pdf.addImage(frontCanvas.toDataURL('image/png'), 'PNG', startX, y, cardW, cardH);
      pdf.addImage(backCanvas.toDataURL('image/png'), 'PNG', startX + cardW + gapX, y, cardW, cardH);
      onProgress?.(i + 1, students.length);
    }
  } else {
    const cols = isPortrait ? 3 : 2;
    const perPage = isPortrait ? 9 : 10;
    const gapX = isPortrait ? 5.5 : 5;
    const gapY = isPortrait ? 4.5 : 3.8;
    const totalGridW = cardW * cols + gapX * (cols - 1);
    const startX = (pageW - totalGridW) / 2;
    const startY = 10;

    for (let i = 0; i < students.length; i += 1) {
      if (i > 0 && i % perPage === 0) pdf.addPage();
      const idxInPage = i % perPage;
      const col = idxInPage % cols;
      const row = Math.floor(idxInPage / cols);
      const x = startX + col * (cardW + gapX);
      const y = startY + row * (cardH + gapY);

      const c = await renderStudentCardSideCanvas(students[i], sides, opts);
      pdf.addImage(c.toDataURL('image/png'), 'PNG', x, y, cardW, cardH);
      onProgress?.(i + 1, students.length);
    }
  }

  pdf.save(`Kartu_Pelajar_${sanitizeFilenamePart(filenameLabel)}.pdf`);
}
