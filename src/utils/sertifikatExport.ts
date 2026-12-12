import jsPDF from 'jspdf';
import { SchoolProfile, Student, Teacher } from '../types';
import { formatNipLabel, formatSignatureNipLabel, formatWaliKelasLabel, resolveKepalaSekolah, resolveWaliKelas } from './teacherSync';
import { formatTodayIndonesianDate, getPdfImageFormat, loadImageDataUrlForPdf } from './pdfImageHelper';

export const CUSTOM_CERT_BG_LOCAL_KEY = 'serbu21_custom_cert_bg';

export interface CertificateExportOptions {
  schoolName: string;
  schoolAddress?: string;
  schoolNpsn?: string;
  logoKemendikbudUrl?: string;
  logoSekolahUrl?: string;
  tahunPelajaran: string;
  semester: string;
  kelas: string;
  category: string;
  customTitle?: string;
  customNarrative?: string;
  cetakTanggal?: string;
  kepsekNama: string;
  kepsekNipLabel: string;
  waliNama: string;
  waliNipLabel: string;
  useCustomBg: boolean;
  customBgDataUrl?: string;
  showKopAndLogos: boolean;
  showTextCardBg: boolean;
  textColorMode: 'dark' | 'navy' | 'gold' | 'white';
}

export interface CertificateStudentInput {
  student: Student;
  rataRataNilai: number;
  rank?: number;
  predikat?: string;
}

export function getStoredCustomCertBg(): string {
  try {
    return localStorage.getItem(CUSTOM_CERT_BG_LOCAL_KEY) || '';
  } catch {
    return '';
  }
}

export function setStoredCustomCertBg(dataUrl: string): void {
  try {
    if (!dataUrl) {
      localStorage.removeItem(CUSTOM_CERT_BG_LOCAL_KEY);
    } else {
      localStorage.setItem(CUSTOM_CERT_BG_LOCAL_KEY, dataUrl);
    }
  } catch {
    // ignore
  }
}

export async function exportSingleCertificateToPdf(
  item: CertificateStudentInput,
  options: CertificateExportOptions
): Promise<boolean> {
  const [logoLeft, logoRight, customBgImg] = await Promise.all([
    loadImageDataUrlForPdf(options.logoKemendikbudUrl),
    loadImageDataUrlForPdf(options.logoSekolahUrl),
    options.useCustomBg && options.customBgDataUrl
      ? loadImageDataUrlForPdf(options.customBgDataUrl)
      : Promise.resolve(null),
  ]);

  // A4 Landscape: 297mm x 210mm
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const w = doc.internal.pageSize.getWidth();
  const h = doc.internal.pageSize.getHeight();

  // Background
  if (options.useCustomBg && customBgImg) {
    try {
      doc.addImage(customBgImg, getPdfImageFormat(options.customBgDataUrl!), 0, 0, w, h);
    } catch {
      doc.setFillColor(255, 253, 249);
      doc.rect(0, 0, w, h, 'F');
    }
  } else {
    // Built-in Deep Learning Template Background & Double Gold/Navy Border
    doc.setFillColor(255, 253, 249);
    doc.rect(0, 0, w, h, 'F');

    // Outer Navy Frame
    doc.setDrawColor(15, 41, 74);
    doc.setLineWidth(1.2);
    doc.rect(6, 6, w - 12, h - 12);

    // Inner Gold Frame
    doc.setDrawColor(197, 155, 39);
    doc.setLineWidth(0.5);
    doc.rect(8, 8, w - 16, h - 16);

    // Corner Accents
    doc.setFillColor(15, 41, 74);
    doc.rect(6, 6, 12, 2, 'F');
    doc.rect(6, 6, 2, 12, 'F');
    doc.rect(w - 18, 6, 12, 2, 'F');
    doc.rect(w - 8, 6, 2, 12, 'F');
    doc.rect(6, h - 8, 12, 2, 'F');
    doc.rect(6, h - 18, 2, 12, 'F');
    doc.rect(w - 18, h - 8, 12, 2, 'F');
    doc.rect(w - 8, h - 18, 2, 12, 'F');
  }

  // Text color mapping
  let textColor: [number, number, number] = [15, 41, 74];
  if (options.textColorMode === 'white') textColor = [255, 255, 255];
  else if (options.textColorMode === 'gold') textColor = [180, 140, 30];
  else if (options.textColorMode === 'dark') textColor = [15, 23, 42];

  let y = 14;

  // Optional Kop & Logos
  if (!options.useCustomBg || options.showKopAndLogos) {
    if (logoLeft) {
      doc.addImage(logoLeft, getPdfImageFormat(options.logoKemendikbudUrl), 14, y, 16, 16);
    }
    if (logoRight) {
      doc.addImage(logoRight, getPdfImageFormat(options.logoSekolahUrl), w - 30, y, 16, 16);
    }

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(textColor[0], textColor[1], textColor[2]);
    doc.text('PEMERINTAH PROVINSI DKI JAKARTA • DINAS PENDIDIKAN', w / 2, y + 3, { align: 'center' });
    
    doc.setFontSize(13);
    doc.text(options.schoolName.toUpperCase(), w / 2, y + 9, { align: 'center' });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `NPSN: ${options.schoolNpsn || '20100673'} • ${options.schoolAddress || 'Jl. Rawa Badak Utara, Koja, Jakarta Utara'}`,
      w / 2,
      y + 13.5,
      { align: 'center' }
    );

    doc.setDrawColor(197, 155, 39);
    doc.setLineWidth(0.5);
    doc.line(26, y + 16.5, w - 26, y + 16.5);
    y += 20;
  } else {
    y += 8;
  }

  // Certificate Header Title
  doc.setFont('times', 'bold');
  doc.setFontSize(22);
  doc.setTextColor(15, 41, 74);
  doc.text('SERTIFIKAT PENGHARGAAN', w / 2, y + 4, { align: 'center' });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(197, 155, 39);
  doc.text('APRESIASI CAPAIAN PEMBELAJARAN MENDALAM (DEEP LEARNING)', w / 2, y + 9.5, { align: 'center' });
  y += 15;

  // Opening
  doc.setFont('helvetica', 'italic');
  doc.setFontSize(10);
  doc.setTextColor(textColor[0], textColor[1], textColor[2]);
  doc.text('Diberikan dengan bangga kepada:', w / 2, y, { align: 'center' });
  y += 8;

  // Student Name
  doc.setFont('times', 'bold');
  doc.setFontSize(26);
  doc.setTextColor(15, 41, 74);
  doc.text((item.student.nama || 'NAMA PESERTA DIDIK').toUpperCase(), w / 2, y + 5, { align: 'center' });
  y += 11;

  // NISN & Class
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(71, 85, 105);
  doc.text(
    `NISN : ${item.student.nisn || '-'}   •   Kelas : ${item.student.kelas || options.kelas}`,
    w / 2,
    y,
    { align: 'center' }
  );
  y += 9;

  if (options.showTextCardBg && !options.useCustomBg) {
    doc.setFillColor(255, 255, 255);
    doc.roundedRect(22, y - 2, w - 44, 32, 2, 2, 'F');
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(22, y - 2, w - 44, 32, 2, 2, 'S');
  }

  // Narrative Description
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10.5);
  doc.setTextColor(textColor[0], textColor[1], textColor[2]);
  
  const narrative =
    options.customNarrative ||
    `Atas dedikasi, keaktifan bereksplorasi secara berkesadaran, bermakna, dan menggembirakan, serta keberhasilannya meraih prestasi sebagai "${options.category}" dengan nilai rata-rata rapor ${item.rataRataNilai.toFixed(2)} pada ${options.semester} Tahun Pelajaran ${options.tahunPelajaran}.`;

  const splitNarrative = doc.splitTextToSize(narrative, w - 56);
  doc.text(splitNarrative, w / 2, y + 4, { align: 'center', lineHeightFactor: 1.35 });
  y += 24;

  // 3 Pillars of Deep Learning Badges
  const pillW = 48;
  const pillH = 7;
  const pillGap = 6;
  const totalPillWidth = pillW * 3 + pillGap * 2;
  let pillX = (w - totalPillWidth) / 2;

  const pillars = ['Berkesadaran (Mindful)', 'Bermakna (Meaningful)', 'Menggembirakan (Joyful)'];
  pillars.forEach((pillar) => {
    doc.setFillColor(15, 41, 74);
    doc.roundedRect(pillX, y, pillW, pillH, 1.5, 1.5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(255, 255, 255);
    doc.text(pillar, pillX + pillW / 2, y + 4.6, { align: 'center' });
    pillX += pillW + pillGap;
  });

  y += 18;

  const leftX = w * 0.22;
  const rightX = w * 0.78;
  const dateStr = options.cetakTanggal || `Jakarta, ${formatTodayIndonesianDate()}`;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(textColor[0], textColor[1], textColor[2]);

  doc.text('Mengetahui,', leftX, y, { align: 'center' });
  doc.text(formatWaliKelasLabel(item.student.kelas || options.kelas), leftX, y + 4.2, { align: 'center' });

  doc.text(dateStr, rightX, y, { align: 'center' });
  doc.text('Kepala SDN Rawa Badak Utara 21', rightX, y + 4.2, { align: 'center' });

  doc.setFillColor(240, 244, 248);
  doc.roundedRect(w / 2 - 16, y - 3, 32, 16, 1, 1, 'F');
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(w / 2 - 16, y - 3, 32, 16, 1, 1, 'S');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.5);
  doc.setTextColor(15, 41, 74);
  doc.text('TERVERIFIKASI', w / 2, y + 1.5, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(5.5);
  doc.setTextColor(100, 116, 139);
  doc.text('SISTEM SERBU 21', w / 2, y + 5.5, { align: 'center' });
  doc.text(item.student.nisn || '2026', w / 2, y + 9.5, { align: 'center' });

  const sigLineY = y + 25;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 41, 74);
  doc.text(options.waliNama || 'Guru / Wali Kelas', leftX, sigLineY - 1, { align: 'center' });
  const waliW = doc.getTextWidth(options.waliNama || 'Guru / Wali Kelas');
  doc.setLineWidth(0.35);
  doc.line(leftX - waliW / 2, sigLineY + 0.5, leftX + waliW / 2, sigLineY + 0.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text(options.waliNipLabel || '-', leftX, sigLineY + 5, { align: 'center' });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 41, 74);
  doc.text(options.kepsekNama || 'Darti Isyanti, M.Pd', rightX, sigLineY - 1, { align: 'center' });
  const kepsekW = doc.getTextWidth(options.kepsekNama || 'Darti Isyanti, M.Pd');
  doc.setLineWidth(0.35);
  doc.line(rightX - kepsekW / 2, sigLineY + 0.5, rightX + kepsekW / 2, sigLineY + 0.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text(options.kepsekNipLabel || 'NIP 197710102017082001', rightX, sigLineY + 5, { align: 'center' });

  const fileName = `Sertifikat_Prestasi_${sanitizeFilenamePart(item.student.nama)}_${sanitizeFilenamePart(item.student.kelas || options.kelas)}.pdf`;
  doc.save(fileName);
  return true;
}

export async function exportBulkCertificatesToPdf(
  items: CertificateStudentInput[],
  options: CertificateExportOptions
): Promise<boolean> {
  if (!items || items.length === 0) return false;

  const [logoLeft, logoRight, customBgImg] = await Promise.all([
    loadImageDataUrlForPdf(options.logoKemendikbudUrl),
    loadImageDataUrlForPdf(options.logoSekolahUrl),
    options.useCustomBg && options.customBgDataUrl
      ? loadImageDataUrlForPdf(options.customBgDataUrl)
      : Promise.resolve(null),
  ]);

  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const w = doc.internal.pageSize.getWidth();
  const h = doc.internal.pageSize.getHeight();

  items.forEach((item, idx) => {
    if (idx > 0) doc.addPage('a4', 'landscape');

    if (options.useCustomBg && customBgImg) {
      try {
        doc.addImage(customBgImg, getPdfImageFormat(options.customBgDataUrl!), 0, 0, w, h);
      } catch {
        doc.setFillColor(255, 253, 249);
        doc.rect(0, 0, w, h, 'F');
      }
    } else {
      doc.setFillColor(255, 253, 249);
      doc.rect(0, 0, w, h, 'F');

      doc.setDrawColor(15, 41, 74);
      doc.setLineWidth(1.2);
      doc.rect(6, 6, w - 12, h - 12);

      doc.setDrawColor(197, 155, 39);
      doc.setLineWidth(0.5);
      doc.rect(8, 8, w - 16, h - 16);

      doc.setFillColor(15, 41, 74);
      doc.rect(6, 6, 12, 2, 'F');
      doc.rect(6, 6, 2, 12, 'F');
      doc.rect(w - 18, 6, 12, 2, 'F');
      doc.rect(w - 8, 6, 2, 12, 'F');
      doc.rect(6, h - 8, 12, 2, 'F');
      doc.rect(6, h - 18, 2, 12, 'F');
      doc.rect(w - 18, h - 8, 12, 2, 'F');
      doc.rect(w - 8, h - 18, 2, 12, 'F');
    }

    let textColor: [number, number, number] = [15, 41, 74];
    if (options.textColorMode === 'white') textColor = [255, 255, 255];
    else if (options.textColorMode === 'gold') textColor = [180, 140, 30];
    else if (options.textColorMode === 'dark') textColor = [15, 23, 42];

    let y = 14;

    if (!options.useCustomBg || options.showKopAndLogos) {
      if (logoLeft) {
        doc.addImage(logoLeft, getPdfImageFormat(options.logoKemendikbudUrl), 14, y, 16, 16);
      }
      if (logoRight) {
        doc.addImage(logoRight, getPdfImageFormat(options.logoSekolahUrl), w - 30, y, 16, 16);
      }

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.setTextColor(textColor[0], textColor[1], textColor[2]);
      doc.text('PEMERINTAH PROVINSI DKI JAKARTA • DINAS PENDIDIKAN', w / 2, y + 3, { align: 'center' });

      doc.setFontSize(13);
      doc.text(options.schoolName.toUpperCase(), w / 2, y + 9, { align: 'center' });

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(100, 116, 139);
      doc.text(
        `NPSN: ${options.schoolNpsn || '20100673'} • ${options.schoolAddress || 'Jl. Rawa Badak Utara, Koja, Jakarta Utara'}`,
        w / 2,
        y + 13.5,
        { align: 'center' }
      );

      doc.setDrawColor(197, 155, 39);
      doc.setLineWidth(0.5);
      doc.line(26, y + 16.5, w - 26, y + 16.5);
      y += 20;
    } else {
      y += 8;
    }

    doc.setFont('times', 'bold');
    doc.setFontSize(22);
    doc.setTextColor(15, 41, 74);
    doc.text('SERTIFIKAT PENGHARGAAN', w / 2, y + 4, { align: 'center' });

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(197, 155, 39);
    doc.text('APRESIASI CAPAIAN PEMBELAJARAN MENDALAM (DEEP LEARNING)', w / 2, y + 9.5, { align: 'center' });
    y += 15;

    doc.setFont('helvetica', 'italic');
    doc.setFontSize(10);
    doc.setTextColor(textColor[0], textColor[1], textColor[2]);
    doc.text('Diberikan dengan bangga kepada:', w / 2, y, { align: 'center' });
    y += 8;

    doc.setFont('times', 'bold');
    doc.setFontSize(26);
    doc.setTextColor(15, 41, 74);
    doc.text((item.student.nama || 'NAMA PESERTA DIDIK').toUpperCase(), w / 2, y + 5, { align: 'center' });
    y += 11;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(71, 85, 105);
    doc.text(
      `NISN : ${item.student.nisn || '-'}   •   Kelas : ${item.student.kelas || options.kelas}`,
      w / 2,
      y,
      { align: 'center' }
    );
    y += 9;

    if (options.showTextCardBg && !options.useCustomBg) {
      doc.setFillColor(255, 255, 255);
      doc.roundedRect(22, y - 2, w - 44, 32, 2, 2, 'F');
      doc.setDrawColor(226, 232, 240);
      doc.roundedRect(22, y - 2, w - 44, 32, 2, 2, 'S');
    }

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10.5);
    doc.setTextColor(textColor[0], textColor[1], textColor[2]);

    const narrative =
      options.customNarrative ||
      `Atas dedikasi, keaktifan bereksplorasi secara berkesadaran, bermakna, dan menggembirakan, serta keberhasilannya meraih prestasi sebagai "${options.category}" dengan nilai rata-rata rapor ${item.rataRataNilai.toFixed(2)} pada ${options.semester} Tahun Pelajaran ${options.tahunPelajaran}.`;

    const splitNarrative = doc.splitTextToSize(narrative, w - 56);
    doc.text(splitNarrative, w / 2, y + 4, { align: 'center', lineHeightFactor: 1.35 });
    y += 24;

    const pillW = 48;
    const pillH = 7;
    const pillGap = 6;
    const totalPillWidth = pillW * 3 + pillGap * 2;
    let pillX = (w - totalPillWidth) / 2;

    const pillars = ['Berkesadaran (Mindful)', 'Bermakna (Meaningful)', 'Menggembirakan (Joyful)'];
    pillars.forEach((pillar) => {
      doc.setFillColor(15, 41, 74);
      doc.roundedRect(pillX, y, pillW, pillH, 1.5, 1.5, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(255, 255, 255);
      doc.text(pillar, pillX + pillW / 2, y + 4.6, { align: 'center' });
      pillX += pillW + pillGap;
    });

    y += 18;

    const leftX = w * 0.22;
    const rightX = w * 0.78;
    const dateStr = options.cetakTanggal || `Jakarta, ${formatTodayIndonesianDate()}`;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(textColor[0], textColor[1], textColor[2]);

    doc.text('Mengetahui,', leftX, y, { align: 'center' });
    doc.text(formatWaliKelasLabel(item.student.kelas || options.kelas), leftX, y + 4.2, { align: 'center' });

    doc.text(dateStr, rightX, y, { align: 'center' });
    doc.text('Kepala SDN Rawa Badak Utara 21', rightX, y + 4.2, { align: 'center' });

    doc.setFillColor(240, 244, 248);
    doc.roundedRect(w / 2 - 16, y - 3, 32, 16, 1, 1, 'F');
    doc.setDrawColor(203, 213, 225);
    doc.roundedRect(w / 2 - 16, y - 3, 32, 16, 1, 1, 'S');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.5);
    doc.setTextColor(15, 41, 74);
    doc.text('TERVERIFIKASI', w / 2, y + 1.5, { align: 'center' });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(5.5);
    doc.setTextColor(100, 116, 139);
    doc.text('SISTEM SERBU 21', w / 2, y + 5.5, { align: 'center' });
    doc.text(item.student.nisn || '2026', w / 2, y + 9.5, { align: 'center' });

    const sigLineY = y + 25;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(15, 41, 74);
    doc.text(options.waliNama || 'Guru / Wali Kelas', leftX, sigLineY - 1, { align: 'center' });
    const waliW = doc.getTextWidth(options.waliNama || 'Guru / Wali Kelas');
    doc.setLineWidth(0.35);
    doc.line(leftX - waliW / 2, sigLineY + 0.5, leftX + waliW / 2, sigLineY + 0.5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(71, 85, 105);
    doc.text(options.waliNipLabel || '-', leftX, sigLineY + 5, { align: 'center' });

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(15, 41, 74);
    doc.text(options.kepsekNama || 'Darti Isyanti, M.Pd', rightX, sigLineY - 1, { align: 'center' });
    const kepsekW = doc.getTextWidth(options.kepsekNama || 'Darti Isyanti, M.Pd');
    doc.setLineWidth(0.35);
    doc.line(rightX - kepsekW / 2, sigLineY + 0.5, rightX + kepsekW / 2, sigLineY + 0.5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(71, 85, 105);
    doc.text(options.kepsekNipLabel || 'NIP 197710102017082001', rightX, sigLineY + 5, { align: 'center' });
  });

  const fileName = `Bundel_Sertifikat_Prestasi_${sanitizeFilenamePart(options.kelas)}_${sanitizeFilenamePart(options.category)}.pdf`;
  doc.save(fileName);
  return true;
}

function sanitizeFilenamePart(s?: string): string {
  if (!s) return 'Dokumen';
  return s.replace(/[^a-zA-Z0-9_-]/g, '_');
}
