import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import {
  SchoolProfile,
  Student,
  Teacher,
} from '../types';
import {
  KOKURIKULER_EIGHT_DIMENSIONS,
  KokurikulerPredikatCode,
  KokurikulerTermConfig,
  getPredikatLabel,
} from './kokurikulerStorage';
import { formatNipLabel, formatSignatureNipLabel, formatWaliKelasLabel, resolveWaliKelas } from './teacherSync';
import { isSemesterOneLabel } from './semesterUtils';
import { classifyKktpScore, computeKktpIntervals } from './kktpInterval';
import {
  getPdfImageFormat,
  loadImageDataUrlForPdf,
  loadStudentPhotoDataUrlForPdf,
} from './pdfImageHelper';
import { isUsableRealPhotoUrl } from './faceRecognition';
import { LOGO_JAYA_RAYA_DEFAULT } from '../data/defaultData';
import {
  RaporWatermarkMode,
  drawPdfCenteredWatermark,
  getStoredRaporWatermarkMode,
  loadWatermarkDataUrlForPdf,
  resolveEffectiveWatermarkUrl,
} from './raporWatermark';

export const SCHOOL_IDENTITY_DEFAULTS = {
  namaSekolah: 'SDN RAWA BADAK UTARA 21',
  npsn: '20100673',
  nisNssNds: '610404100420',
  alamatSekolah: 'Jl. F. Gg. L. Rt.01/05 No.35',
  kodePos: '14230',
  kelurahan: 'Rawabadak Utara',
  kecamatan: 'Koja',
  kota: 'Kota Jakarta Utara',
  provinsi: 'Prov. D.K.I. Jakarta',
  website: '-',
  email: 'sdnrawabadakutara21@gmail.com',
};

export interface StudentRaporSubjectRow {
  name: string;
  score: number;
  cap: string;
  source: 'final_grade' | 'regular' | 'none';
  isAdaptiveInklusi?: boolean;
  hasAdaptiveCpTp?: boolean;
  ambangKktp?: number;
}

export interface StudentRaporBundleItem {
  student: Student;
  subjectsWithGrades: StudentRaporSubjectRow[];
  ekskulList: Array<{ nama: string; predikat: string; keterangan: string }>;
  absenceStats: { S: number; I: number; A: number };
  catatanWali: string;
  keputusan: string;
  isInklusi: boolean;
  jenisInklusi: string;
  kktpAmbangEffective?: number;
}

function resolvePaperFormat(paperSize: 'A4' | 'F4'): [number, number] {
  return paperSize === 'F4' ? [215, 330] : [210, 297];
}

function getFaseLabel(kelas: string): string {
  if (kelas.includes('1') || kelas.includes('2')) return 'Fase A';
  if (kelas.includes('3') || kelas.includes('4')) return 'Fase B';
  return 'Fase C';
}

function sanitizePdfFileName(raw: string): string {
  return raw.replace(/[\\/:*?"<>|]/g, '').replace(/\s+/g, ' ').trim();
}

export function formatRaporPdfFileName(params: {
  studentNames: string[];
  activeClass: string;
  kind: 'nilai' | 'depan';
}): string {
  const shortClass = params.activeClass.replace(/^kelas\s+/i, '').trim() || params.activeClass.trim();
  if (params.studentNames.length === 1) {
    const cleanName = sanitizePdfFileName((params.studentNames[0] || 'Siswa').toUpperCase());
    return params.kind === 'depan'
      ? `${cleanName} - Rapor Depan ${shortClass}.pdf`
      : `${cleanName} - Rapor ${shortClass}.pdf`;
  }
  return params.kind === 'depan'
    ? `Rapor Depan Kelas ${shortClass}.pdf`
    : `Rapor Kelas ${shortClass}.pdf`;
}

export function computeOverallKokurikulerPredikat(
  studentId: string,
  dimIds: string[],
  ratings: Record<string, KokurikulerPredikatCode>
): { code: KokurikulerPredikatCode; label: string } {
  const rankMap: Record<KokurikulerPredikatCode, number> = {
    MB: 1,
    SB: 2,
    BSH: 3,
    SAB: 4,
  };
  const codeByRank: Record<number, KokurikulerPredikatCode> = {
    1: 'MB',
    2: 'SB',
    3: 'BSH',
    4: 'SAB',
  };
  const activeIds = dimIds.slice(0, 3);
  if (activeIds.length === 0) {
    return { code: 'BSH', label: getPredikatLabel('BSH') };
  }
  const total = activeIds.reduce((sum, id) => {
    const code = ratings[`${studentId}_${id}`] || 'BSH';
    return sum + (rankMap[code] || 3);
  }, 0);
  const avgRank = Math.max(1, Math.min(4, Math.round(total / activeIds.length)));
  const code = codeByRank[avgRank] || 'BSH';
  return { code, label: getPredikatLabel(code) };
}

export async function downloadRaporDepanPdf(params: {
  students: Student[];
  profile: SchoolProfile;
  kepsek: { nama: string; status: string; nip: string };
  activeClass: string;
  paperSize: 'A4' | 'F4';
  customPrintDate?: string;
  watermarkMode?: RaporWatermarkMode;
  watermarkUrl?: string;
}): Promise<string> {
  const {
    students,
    profile,
    kepsek,
    activeClass,
    paperSize,
    customPrintDate,
    watermarkMode = getStoredRaporWatermarkMode(),
    watermarkUrl,
  } = params;
  if (students.length === 0) return '';

  const effectiveWatermarkUrl = resolveEffectiveWatermarkUrl(
    profile.logoSekolahUrl,
    watermarkUrl
  );

  const [logoKemendikbud, logoSekolah, logoJayaRaya, watermarkDataUrl] = await Promise.all([
    loadImageDataUrlForPdf(profile.logoKemendikbudUrl),
    loadImageDataUrlForPdf(profile.logoSekolahUrl),
    loadImageDataUrlForPdf(LOGO_JAYA_RAYA_DEFAULT),
    loadWatermarkDataUrlForPdf(effectiveWatermarkUrl, watermarkMode),
  ]);

  const studentPhotoMap = new Map<string, string>();
  await Promise.all(
    students.map(async (st) => {
      if (!isUsableRealPhotoUrl(st.fotoUrl)) return;
      const photoDataUrl = await loadStudentPhotoDataUrlForPdf(st.fotoUrl);
      if (photoDataUrl) {
        studentPhotoMap.set(st.id, photoDataUrl);
      }
    })
  );

  const format = resolvePaperFormat(paperSize);
  const docPdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format });
  const pageW = docPdf.internal.pageSize.getWidth();
  const pageH = docPdf.internal.pageSize.getHeight();
  const printDate =
    customPrintDate ||
    profile.raporTanggal ||
    profile.raporTanggalSemester2 ||
    new Date().toLocaleDateString('id-ID', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });

  const namaSekolah = (profile.name || SCHOOL_IDENTITY_DEFAULTS.namaSekolah).toUpperCase();
  const npsn = profile.npsn || SCHOOL_IDENTITY_DEFAULTS.npsn;
  const kepsekNama = kepsek.nama || 'Darti Isyanti, M.Pd';
  const kepsekNip = formatNipLabel(
    (kepsek.status as any) || 'PNS',
    kepsek.nip || '197710102017082001'
  );

  students.forEach((student, stIdx) => {
    // LEMBAR 1: COVER (tanpa watermark resmi)
    if (stIdx > 0) docPdf.addPage(format, 'portrait');

    // Logo 1 Kemendikbud / Jaya Raya sesuai pengaturan Logo 1 di profil sekolah
    const topLogo = logoKemendikbud || logoJayaRaya;
    if (topLogo) {
      docPdf.addImage(topLogo, getPdfImageFormat(topLogo), pageW / 2 - 17, 22, 34, 36);
    }

    docPdf.setTextColor(15, 23, 42);
    docPdf.setFont('helvetica', 'bold');
    docPdf.setFontSize(18);
    docPdf.text('SEKOLAH DASAR', pageW / 2, 72, { align: 'center' });
    docPdf.setFontSize(18);
    docPdf.text('( SD )', pageW / 2, 81, { align: 'center' });

    if (logoSekolah) {
      docPdf.addImage(logoSekolah, getPdfImageFormat(logoSekolah), pageW / 2 - 21, 95, 42, 42);
    }

    // Kotak Nama Peserta Didik & NISN/NIS (garis tipis rapi tanpa bingkai ganda)
    const boxW = pageW - 72;
    const boxX = 36;
    docPdf.setDrawColor(100, 116, 139);
    docPdf.setLineWidth(0.35);

    docPdf.setFont('helvetica', 'bold');
    docPdf.setFontSize(12);
    docPdf.text('Nama Peserta Didik', pageW / 2, 162, { align: 'center' });
    docPdf.rect(boxX, 166, boxW, 11.5);
    docPdf.setFontSize(12.5);
    docPdf.text((student.nama || '-').toUpperCase(), pageW / 2, 173.5, { align: 'center' });

    docPdf.setFontSize(12);
    docPdf.text('NISN / NIS', pageW / 2, 195, { align: 'center' });
    docPdf.rect(boxX, 199, boxW, 11.5);
    docPdf.setFontSize(12);
    docPdf.text(
      `${student.nisn || '-'} / ${student.nis || student.nipd || student.barcodeId || '-'}`,
      pageW / 2,
      206.5,
      {
        align: 'center',
      }
    );

    docPdf.setFont('helvetica', 'bold');
    docPdf.setFontSize(13.5);
    docPdf.text('KEMENTERIAN PENDIDIKAN DASAR DAN MENENGAH', pageW / 2, pageH - 42, { align: 'center' });
    docPdf.text('REPUBLIK INDONESIA', pageW / 2, pageH - 32, { align: 'center' });

    // LEMBAR 2: IDENTITAS SEKOLAH
    docPdf.addPage(format, 'portrait');
    drawPdfCenteredWatermark(docPdf, watermarkDataUrl, paperSize);
    docPdf.setFont('helvetica', 'bold');
    docPdf.setFontSize(13);
    docPdf.text('LAPORAN HASIL BELAJAR PESERTA DIDIK', pageW / 2, 26, { align: 'center' });
    docPdf.setFontSize(12);
    docPdf.text('IDENTITAS SEKOLAH DASAR', pageW / 2, 33, { align: 'center' });

    autoTable(docPdf, {
      startY: 44,
      margin: { left: 20, right: 20 },
      theme: 'plain',
      styles: { fontSize: 10.5, cellPadding: 3.5, textColor: [15, 23, 42] },
      columnStyles: { 0: { cellWidth: 58, fontStyle: 'bold' }, 1: { cellWidth: 6 }, 2: { cellWidth: 'auto' } },
      body: [
        ['Nama Sekolah', ':', namaSekolah],
        ['NPSN', ':', npsn],
        ['NIS / NSS / NDS', ':', SCHOOL_IDENTITY_DEFAULTS.nisNssNds],
        ['Alamat Sekolah', ':', profile.alamat || SCHOOL_IDENTITY_DEFAULTS.alamatSekolah],
        ['Kode Pos', ':', SCHOOL_IDENTITY_DEFAULTS.kodePos],
        ['Kelurahan', ':', SCHOOL_IDENTITY_DEFAULTS.kelurahan],
        ['Kecamatan', ':', profile.kecamatan || SCHOOL_IDENTITY_DEFAULTS.kecamatan],
        ['Kota / Kabupaten', ':', profile.kota || SCHOOL_IDENTITY_DEFAULTS.kota],
        ['Provinsi', ':', profile.provinsi || SCHOOL_IDENTITY_DEFAULTS.provinsi],
        ['Website', ':', SCHOOL_IDENTITY_DEFAULTS.website],
        ['E-mail', ':', SCHOOL_IDENTITY_DEFAULTS.email],
      ],
    });

    // LEMBAR 3: IDENTITAS PESERTA DIDIK (17 BUTIR LENGKAP)
    docPdf.addPage(format, 'portrait');
    drawPdfCenteredWatermark(docPdf, watermarkDataUrl, paperSize);
    docPdf.setFont('helvetica', 'bold');
    docPdf.setFontSize(13);
    docPdf.text('IDENTITAS PESERTA DIDIK', pageW / 2, 22, { align: 'center' });

    autoTable(docPdf, {
      startY: 29,
      margin: { left: 16, right: 16 },
      theme: 'plain',
      styles: { fontSize: 9.5, cellPadding: 1.7, textColor: [15, 23, 42] },
      columnStyles: { 0: { cellWidth: 10 }, 1: { cellWidth: 56, fontStyle: 'bold' }, 2: { cellWidth: 5 }, 3: { cellWidth: 'auto' } },
      body: [
        ['1.', 'Nama Lengkap Peserta Didik', ':', (student.nama || '-').toUpperCase()],
        ['2.', 'NIS / NISN', ':', `${student.nis || student.nipd || student.barcodeId || '-'} / ${student.nisn || '-'}`],
        ['3.', 'Tempat, Tanggal Lahir', ':', `${student.tempatLahir || 'Jakarta'}, ${student.tanggalLahir || '-'}`],
        ['4.', 'Jenis Kelamin', ':', student.jenisKelamin === 'P' ? 'Perempuan' : 'Laki-laki'],
        ['5.', 'Agama', ':', student.agama || 'Islam'],
        ['6.', 'Pendidikan Sebelumnya', ':', 'TK / PAUD'],
        ['7.', 'Alamat Peserta Didik', ':', student.alamat || 'Jl. Rawabadak Utara, Koja, Jakarta Utara'],
        ['8.', 'Nama Orang Tua', ':', ''],
        ['', 'a. Ayah', ':', student.namaAyah || '-'],
        ['', 'b. Ibu', ':', student.namaIbu || '-'],
        ['9.', 'Pekerjaan Orang Tua', ':', ''],
        ['', 'a. Ayah', ':', 'Wiraswasta / Karyawan'],
        ['', 'b. Ibu', ':', 'Ibu Rumah Tangga'],
        ['10.', 'Alamat Orang Tua', ':', ''],
        ['', 'Jalan', ':', student.alamat || '-'],
        ['', 'Kelurahan / Desa', ':', SCHOOL_IDENTITY_DEFAULTS.kelurahan],
        ['', 'Kecamatan', ':', profile.kecamatan || SCHOOL_IDENTITY_DEFAULTS.kecamatan],
        ['', 'Kabupaten / Kota', ':', profile.kota || SCHOOL_IDENTITY_DEFAULTS.kota],
        ['', 'Provinsi', ':', profile.provinsi || SCHOOL_IDENTITY_DEFAULTS.provinsi],
        ['11.', 'Wali Peserta Didik', ':', ''],
        ['', 'a. Nama Wali', ':', student.namaWali || '-'],
        ['', 'b. Pekerjaan Wali', ':', '-'],
        ['', 'c. Alamat Wali', ':', student.namaWali ? student.alamat || '-' : '-'],
      ],
    });

    // Tata letak 2 kolom presisi: Pas Foto 3x4 (kiri) & Blok Tanda Tangan Kepala Sekolah (kanan)
    // Jarak dari batas bawah kertas tepat 5 cm (50 mm)
    const photoW = 30;
    const photoH = 40;
    const photoMarginLeft = paperSize === 'F4' ? 55 : 50;
    const photoX = 14 + photoMarginLeft;
    const photoY = pageH - 50 - photoH;

    // Kotak Pas Foto 3x4 (garis tipis 1px / 0.28mm)
    docPdf.setDrawColor(0, 0, 0);
    docPdf.setLineWidth(0.28);
    docPdf.rect(photoX, photoY, photoW, photoH);

    const studentPhotoDataUrl = studentPhotoMap.get(student.id);
    if (studentPhotoDataUrl) {
      docPdf.addImage(
        studentPhotoDataUrl,
        getPdfImageFormat(studentPhotoDataUrl),
        photoX + 0.3,
        photoY + 0.3,
        photoW - 0.6,
        photoH - 0.6
      );
    } else {
      docPdf.setFont('helvetica', 'normal');
      docPdf.setFontSize(8.5);
      docPdf.setTextColor(100, 116, 139);
      docPdf.text('Pas Foto', photoX + photoW / 2, photoY + 18, { align: 'center' });
      docPdf.text('3 x 4', photoX + photoW / 2, photoY + 23, { align: 'center' });
    }

    // Blok Tanda Tangan Kepala Sekolah (Kolom Kanan — Jarak 2 cm / 20mm dari foto)
    const sigMarginLeft = 20;
    const sigSpaceH = paperSize === 'F4' ? 26 : 22;
    const sigX = photoX + photoW + sigMarginLeft;

    docPdf.setTextColor(15, 23, 42);
    docPdf.setFont('helvetica', 'normal');
    docPdf.setFontSize(10);
    docPdf.text(`Jakarta, ${printDate}`, sigX, photoY + 4);
    docPdf.text('Kepala Sekolah,', sigX, photoY + 8.5);

    const nameY = photoY + 8.5 + sigSpaceH;
    docPdf.setFont('helvetica', 'normal');
    docPdf.setFontSize(10);
    docPdf.text(kepsekNama, sigX, nameY);
    const frontKepsekW = docPdf.getTextWidth(kepsekNama);
    docPdf.setDrawColor(15, 23, 42);
    docPdf.setLineWidth(0.35);
    docPdf.line(sigX, nameY + 1.1, sigX + frontKepsekW, nameY + 1.1);

    docPdf.setFont('helvetica', 'normal');
    docPdf.setFontSize(9.5);
    docPdf.text(kepsekNip, sigX, nameY + 5.2);

    // LEMBAR 4: KETERANGAN PINDAH SEKOLAH (KELUAR)
    docPdf.addPage(format, 'portrait');
    drawPdfCenteredWatermark(docPdf, watermarkDataUrl, paperSize);
    docPdf.setFont('helvetica', 'bold');
    docPdf.setFontSize(12);
    docPdf.text('KETERANGAN PINDAH SEKOLAH', pageW / 2, 24, { align: 'center' });
    docPdf.setFontSize(10.5);
    docPdf.text(`Nama Peserta Didik : ${(student.nama || '-').toUpperCase()}`, 18, 35);

    autoTable(docPdf, {
      startY: 42,
      margin: { left: 16, right: 16 },
      theme: 'grid',
      styles: { fontSize: 9, textColor: [15, 23, 42], lineColor: [15, 23, 42], lineWidth: 0.3, minCellHeight: 46 },
      headStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42], fontStyle: 'bold', minCellHeight: 12, halign: 'center' },
      head: [
        [
          { content: 'KELUAR', colSpan: 4, styles: { halign: 'center', fontStyle: 'bold' } },
        ],
        [
          'Tanggal',
          'Kelas yang Ditinggalkan',
          'Sebab-Sebab Keluar atau Atas Permintaan (Tertulis)',
          'Tanda Tangan Kepala Sekolah, Stempel Sekolah, dan Tanda Tangan Orang Tua/Wali',
        ],
      ],
      body: [
        [
          '',
          '',
          '',
          `...................., ....................\nKepala Sekolah,\n\n\n(${kepsekNama})\n${kepsekNip}\n\nOrang Tua/Wali,\n\n(..............................)`,
        ],
        [
          '',
          '',
          '',
          `...................., ....................\nKepala Sekolah,\n\n\n(${kepsekNama})\n${kepsekNip}\n\nOrang Tua/Wali,\n\n(..............................)`,
        ],
        [
          '',
          '',
          '',
          `...................., ....................\nKepala Sekolah,\n\n\n(${kepsekNama})\n${kepsekNip}\n\nOrang Tua/Wali,\n\n(..............................)`,
        ],
      ],
    });
  });

  const fname = formatRaporPdfFileName({
    studentNames: students.map((s) => s.nama),
    activeClass,
    kind: 'depan',
  });
  docPdf.save(fname);
  return fname;
}

export async function downloadERaporNilaiPdf(params: {
  bundles: StudentRaporBundleItem[];
  profile: SchoolProfile;
  activeYear: string;
  activeSemester: string;
  activeClass: string;
  kepsek: { nama: string; status: string; nip: string };
  wali: Teacher | undefined;
  teachers?: Teacher[];
  paperSize: 'A4' | 'F4';
  kokurikulerConfig: KokurikulerTermConfig;
  withKop?: boolean;
  kktpAmbang?: number;
  customPrintDate?: string;
  watermarkMode?: RaporWatermarkMode;
  watermarkUrl?: string;
}): Promise<string> {
  const {
    bundles,
    profile,
    activeYear,
    activeSemester,
    activeClass,
    kepsek,
    wali,
    teachers,
    paperSize,
    kokurikulerConfig,
    withKop = true,
    kktpAmbang = 76,
    customPrintDate,
    watermarkMode = getStoredRaporWatermarkMode(),
    watermarkUrl,
  } = params;
  if (bundles.length === 0) return '';

  const effectiveWatermarkUrl = resolveEffectiveWatermarkUrl(
    profile.logoSekolahUrl,
    watermarkUrl
  );

  const [logoKemendikbud, logoSekolah, watermarkDataUrl] = await Promise.all([
    withKop ? loadImageDataUrlForPdf(profile.logoKemendikbudUrl) : Promise.resolve(null),
    withKop ? loadImageDataUrlForPdf(profile.logoSekolahUrl) : Promise.resolve(null),
    loadWatermarkDataUrlForPdf(effectiveWatermarkUrl, watermarkMode),
  ]);

  const format = resolvePaperFormat(paperSize);
  const docPdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format });
  const watermarkedPdfPages = new Set<number>();
  const ensureCurrentPageWatermark = () => {
    const pNo = docPdf.getNumberOfPages();
    if (watermarkedPdfPages.has(pNo)) return;
    watermarkedPdfPages.add(pNo);
    drawPdfCenteredWatermark(docPdf, watermarkDataUrl, paperSize);
  };
  const pageW = docPdf.internal.pageSize.getWidth();
  const pageH = docPdf.internal.pageSize.getHeight();
  const marginX = 14;
  const contentW = pageW - marginX * 2;
  const maxContentY = pageH - 17;
  const isSemester1 = isSemesterOneLabel(activeSemester);
  const kktpLegend = computeKktpIntervals(kktpAmbang);

  const printDate =
    customPrintDate ||
    (isSemester1 ? profile.raporTanggalSemester1 : profile.raporTanggalSemester2) ||
    profile.raporTanggal ||
    new Date().toLocaleDateString('id-ID', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });

  const selectedDims = KOKURIKULER_EIGHT_DIMENSIONS.filter((d) =>
    kokurikulerConfig.selectedDimensionIds.includes(d.id)
  ).slice(0, 3);

  const schoolName = profile.name || 'SDN Rawa Badak Utara 21';
  const kepsekNama = kepsek.nama || 'Darti Isyanti, M.Pd';
  const kepsekNip = formatNipLabel(
    (kepsek.status as any) || 'PNS',
    kepsek.nip || '197710102017082001'
  );

  interface PageFooterMeta {
    pdfPageNo: number;
    student: Student;
    studentPageNo: number;
  }
  const pageRecords: PageFooterMeta[] = [];

  const drawContinuationHeader = (student: Student) => {
    docPdf.setFillColor(248, 250, 252);
    docPdf.setDrawColor(148, 163, 184);
    docPdf.setLineWidth(0.25);
    docPdf.roundedRect(marginX, 10, contentW, 10.5, 1.2, 1.2, 'FD');

    docPdf.setFont('helvetica', 'bold');
    docPdf.setFontSize(8);
    docPdf.setTextColor(15, 23, 42);
    docPdf.text(
      `LAPORAN HASIL BELAJAR • ${student.nama.toUpperCase()}`,
      marginX + 3,
      14.5
    );
    docPdf.setFont('helvetica', 'normal');
    docPdf.setFontSize(7.5);
    docPdf.setTextColor(71, 85, 105);
    docPdf.text(
      `NIS / NISN: ${student.nis || student.nipd || student.barcodeId || '-'} / ${student.nisn || '-'}  |  ${student.kelas}  |  ${activeSemester} (${activeYear})`,
      marginX + 3,
      18.8
    );
  };

  bundles.forEach((b, bIdx) => {
    if (bIdx > 0) docPdf.addPage(format, 'portrait');
    ensureCurrentPageWatermark();

    const effectiveWali = teachers
      ? resolveWaliKelas(teachers, b.student.kelas || activeClass)
      : wali;
    const waliNama = (effectiveWali?.nama || '').trim();
    const waliNip = effectiveWali
      ? formatSignatureNipLabel(effectiveWali.statusPegawai, effectiveWali.nip)
      : '';

    let studentPageNo = 1;
    const registerCurrentPage = (): number => {
      const pdfPageNo = docPdf.getNumberOfPages();
      if (!pageRecords.some((r) => r.pdfPageNo === pdfPageNo)) {
        pageRecords.push({ pdfPageNo, student: b.student, studentPageNo });
      }
      return pdfPageNo;
    };
    registerCurrentPage();

    let y = 12;

    // 1. KOP RESMI SEKOLAH
    if (withKop) {
      if (logoKemendikbud) {
        docPdf.addImage(logoKemendikbud, getPdfImageFormat(logoKemendikbud), marginX, y, 14, 14);
      }
      if (logoSekolah) {
        docPdf.addImage(logoSekolah, getPdfImageFormat(logoSekolah), pageW - marginX - 14, y, 14, 14);
      }

      docPdf.setTextColor(51, 65, 85);
      docPdf.setFont('helvetica', 'bold');
      docPdf.setFontSize(8.5);
      docPdf.text('PEMERINTAH PROVINSI DKI JAKARTA', pageW / 2, y + 3, { align: 'center' });
      docPdf.setFontSize(8.5);
      docPdf.text('DINAS PENDIDIKAN DASAR & MENENGAH', pageW / 2, y + 7, { align: 'center' });

      docPdf.setTextColor(15, 23, 42);
      docPdf.setFontSize(13);
      docPdf.text(schoolName.toUpperCase(), pageW / 2, y + 12.2, { align: 'center' });

      docPdf.setFont('helvetica', 'normal');
      docPdf.setFontSize(7.5);
      docPdf.setTextColor(71, 85, 105);
      docPdf.text(
        `NPSN: ${profile.npsn || SCHOOL_IDENTITY_DEFAULTS.npsn} • ${profile.alamat || SCHOOL_IDENTITY_DEFAULTS.alamatSekolah}`,
        pageW / 2,
        y + 16,
        { align: 'center' }
      );
      docPdf.text(
        `${profile.kecamatan || SCHOOL_IDENTITY_DEFAULTS.kecamatan}, ${profile.kota || SCHOOL_IDENTITY_DEFAULTS.kota}, ${profile.provinsi || SCHOOL_IDENTITY_DEFAULTS.provinsi}`,
        pageW / 2,
        y + 19.3,
        { align: 'center' }
      );

      docPdf.setDrawColor(15, 23, 42);
      docPdf.setLineWidth(0.7);
      docPdf.line(marginX, y + 21.5, pageW - marginX, y + 21.5);
      docPdf.setLineWidth(0.2);
      docPdf.line(marginX, y + 22.3, pageW - marginX, y + 22.3);
      y += 26;
    }

    // 2. JUDUL RAPOR
    docPdf.setTextColor(15, 23, 42);
    docPdf.setFont('helvetica', 'bold');
    docPdf.setFontSize(11.5);
    docPdf.text('LAPORAN HASIL BELAJAR (E-RAPOR)', pageW / 2, y, { align: 'center' });
    y += 4.3;
    docPdf.setFontSize(8);
    docPdf.setTextColor(71, 85, 105);
    docPdf.text(
      `KURIKULUM MERDEKA • ${activeSemester.toUpperCase()} • TAHUN PELAJARAN ${activeYear}`,
      pageW / 2,
      y,
      { align: 'center' }
    );
    y += 4;

    // 3. BLOK IDENTITAS PESERTA DIDIK 2 KOLOM
    docPdf.setFontSize(8.2);
    const col1LabelX = marginX + 3;
    const col1ColonX = marginX + 33;
    const col1ValX = marginX + 36;
    const col1MaxW = contentW / 2 - 40;

    const col2LabelX = marginX + contentW / 2 + 2;
    const col2ColonX = marginX + contentW / 2 + 26;
    const col2ValX = marginX + contentW / 2 + 29;
    const col2MaxW = contentW / 2 - 32;

    const namaLines = docPdf.splitTextToSize((b.student.nama || '-').toUpperCase(), col1MaxW);
    const barcodeStr = `${b.student.nis || b.student.nipd || b.student.barcodeId || '-'} / ${b.student.nisn || '-'}`;
    const barcodeLines = docPdf.splitTextToSize(barcodeStr, col1MaxW);
    const sekolahLines = docPdf.splitTextToSize(schoolName, col2MaxW);
    const faseStr = `${getFaseLabel(b.student.kelas)}${
      b.isInklusi ? ` • Inklusi (${b.jenisInklusi.split('(')[0].trim()})` : ''
    }`;
    const faseLines = docPdf.splitTextToSize(faseStr, col2MaxW);

    const row1H = Math.max(namaLines.length, 1) * 3.8;
    const row2H = Math.max(barcodeLines.length, faseLines.length, 1) * 3.8;
    const row3H = Math.max(1, sekolahLines.length) * 3.8;
    const idBoxH = 5 + row1H + row2H + row3H + 3.5;

    docPdf.setFillColor(248, 250, 252);
    docPdf.setDrawColor(15, 23, 42);
    docPdf.setLineWidth(0.32);
    docPdf.roundedRect(marginX, y, contentW, idBoxH, 1.5, 1.5, 'FD');

    let iy = y + 4.8;
    // Row 1
    docPdf.setFont('helvetica', 'bold');
    docPdf.setTextColor(51, 65, 85);
    docPdf.text('Nama Peserta Didik', col1LabelX, iy);
    docPdf.text(':', col1ColonX, iy);
    docPdf.setTextColor(15, 23, 42);
    docPdf.text(namaLines, col1ValX, iy);

    docPdf.setTextColor(51, 65, 85);
    docPdf.text('Kelas / Rombel', col2LabelX, iy);
    docPdf.text(':', col2ColonX, iy);
    docPdf.setTextColor(15, 23, 42);
    docPdf.text(b.student.kelas, col2ValX, iy);

    iy += row1H + 1.2;
    // Row 2
    docPdf.setTextColor(51, 65, 85);
    docPdf.text('NIS / NISN', col1LabelX, iy);
    docPdf.text(':', col1ColonX, iy);
    docPdf.setTextColor(15, 23, 42);
    docPdf.text(barcodeLines, col1ValX, iy);

    docPdf.setTextColor(51, 65, 85);
    docPdf.text('Fase', col2LabelX, iy);
    docPdf.text(':', col2ColonX, iy);
    docPdf.setTextColor(15, 23, 42);
    docPdf.text(faseLines, col2ValX, iy);

    iy += row2H + 1.2;
    // Row 3
    docPdf.setTextColor(51, 65, 85);
    docPdf.text('Agama', col1LabelX, iy);
    docPdf.text(':', col1ColonX, iy);
    docPdf.setTextColor(15, 23, 42);
    docPdf.text(b.student.agama || 'Islam', col1ValX, iy);

    docPdf.setTextColor(51, 65, 85);
    docPdf.text('Sekolah', col2LabelX, iy);
    docPdf.text(':', col2ColonX, iy);
    docPdf.setTextColor(15, 23, 42);
    docPdf.text(sekolahLines, col2ValX, iy);

    y += idBoxH + 3.5;

    // 4. TABEL UTAMA NILAI & CAPAIAN KOMPETENSI
    const tableStartPdfPage = docPdf.getNumberOfPages();
    let maxHandledTablePage = tableStartPdfPage;

    autoTable(docPdf, {
      startY: y,
      margin: { left: marginX, right: marginX, top: 23, bottom: 18 },
      theme: 'grid',
      showHead: 'everyPage',
      rowPageBreak: 'avoid',
      styles: {
        font: 'helvetica',
        fontSize: 8.1,
        textColor: [15, 23, 42],
        lineColor: [15, 23, 42],
        lineWidth: 0.25,
        cellPadding: 2.0,
        valign: 'middle',
      },
      headStyles: {
        fillColor: [226, 232, 240],
        textColor: [15, 23, 42],
        fontStyle: 'bold',
        halign: 'center',
        lineWidth: 0.25,
        lineColor: [15, 23, 42],
      },
      columnStyles: {
        0: { cellWidth: 9, halign: 'center', fontStyle: 'bold' },
        1: { cellWidth: 44, fontStyle: 'bold' },
        2: { cellWidth: 16, halign: 'center', fontStyle: 'bold', fontSize: 9 },
        3: { cellWidth: contentW - 69, halign: 'left' },
      },
      head: [['No', 'Muatan Pembelajaran', 'Nilai Akhir', 'Capaian Kompetensi']],
      body: b.subjectsWithGrades.map((sub, i) => {
        const scoreDisplay = sub.score > 0 ? sub.score : '-';
        if (sub.isAdaptiveInklusi) {
          const effKktp = sub.ambangKktp ?? b.kktpAmbangEffective ?? 60;
          const pred = sub.score > 0 ? ` • ${classifyKktpScore(sub.score, effKktp).bracket.code}` : '';
          const tag = sub.hasAdaptiveCpTp ? 'TP Adaptif PDBK' : 'Program Inklusi';
          return [i + 1, `${sub.name}\n(${tag} • KKTP ${effKktp}${pred})`, scoreDisplay, sub.cap];
        }
        return [i + 1, sub.name, scoreDisplay, sub.cap];
      }),
      willDrawPage: () => {
        ensureCurrentPageWatermark();
      },
      didDrawPage: (data) => {
        if (data.pageNumber > maxHandledTablePage) {
          maxHandledTablePage = data.pageNumber;
          studentPageNo += 1;
          registerCurrentPage();
          drawContinuationHeader(b.student);
        }
      },
    });

    y = ((docPdf as any).lastAutoTable?.finalY || y + 90) + 3.5;

    const ensureSpace = (neededH: number) => {
      if (y + neededH > maxContentY) {
        docPdf.addPage(format, 'portrait');
        ensureCurrentPageWatermark();
        studentPageNo += 1;
        registerCurrentPage();
        drawContinuationHeader(b.student);
        y = 23.5;
      }
    };

    // 5. STRIP REFERENSI INTERVAL KKTP (Menyesuaikan KKTP Inklusi jika siswa inklusi)
    const studentKktpLegend = b.isInklusi
      ? computeKktpIntervals(b.kktpAmbangEffective ?? kktpLegend.ambang)
      : kktpLegend;
    const kktpText = studentKktpLegend.brackets
      .map((br) => `${br.code}: ${br.min}–${br.max}`)
      .join('   |   ');
    const customSubjectDiffs = b.isInklusi
      ? b.subjectsWithGrades
          .filter(
            (sub) =>
              typeof sub.ambangKktp === 'number' && sub.ambangKktp !== studentKktpLegend.ambang
          )
          .map((sub) => `${sub.name.split(':')[0].split('(')[0].trim()} (${sub.ambangKktp})`)
      : [];
    const customDiffNote =
      customSubjectDiffs.length > 0
        ? `KKTP Khusus Mapel: ${customSubjectDiffs.join(', ')}`
        : '';
    const customDiffLines = customDiffNote
      ? docPdf.splitTextToSize(customDiffNote, contentW - 5)
      : [];
    const kktpStripH = 7.5 + (customDiffLines.length > 0 ? customDiffLines.length * 3.2 + 1 : 0);
    ensureSpace(kktpStripH + 2.5);

    if (b.isInklusi) {
      docPdf.setFillColor(240, 253, 250);
      docPdf.setDrawColor(20, 184, 166);
    } else {
      docPdf.setFillColor(248, 250, 252);
      docPdf.setDrawColor(148, 163, 184);
    }
    docPdf.setLineWidth(0.25);
    docPdf.roundedRect(marginX, y, contentW, kktpStripH, 1.2, 1.2, 'FD');
    docPdf.setFont('helvetica', 'bold');
    docPdf.setFontSize(7.1);
    docPdf.setTextColor(b.isInklusi ? 17 : 51, b.isInklusi ? 94 : 65, b.isInklusi ? 89 : 85);
    docPdf.text(
      b.isInklusi
        ? `Interval KKTP Inklusi (Ambang ${studentKktpLegend.ambang}, i=${studentKktpLegend.intervalLabel}):`
        : `Acuan Interval KKTP (Ambang ${studentKktpLegend.ambang}, i=${studentKktpLegend.intervalLabel}):`,
      marginX + 2.5,
      y + 4.8
    );
    docPdf.setTextColor(15, 23, 42);
    docPdf.text(kktpText, pageW - marginX - 2.5, y + 4.8, { align: 'right' });
    if (customDiffLines.length > 0) {
      docPdf.setFont('helvetica', 'normal');
      docPdf.setFontSize(6.6);
      docPdf.setTextColor(17, 94, 89);
      docPdf.text(customDiffLines, marginX + 2.5, y + 8.3);
    }
    y += kktpStripH + 3;

    // 6. KOTAK HASIL KOKURIKULER (MAKSIMAL 3 DIMENSI PROFIL LULUSAN — ANTI TERPOTONG)
    const overallKoku = computeOverallKokurikulerPredikat(
      b.student.id,
      selectedDims.map((d) => d.id),
      kokurikulerConfig.ratings
    );
    const kokuDesc = `"${
      kokurikulerConfig.studentNotes[b.student.id] || kokurikulerConfig.deskripsiProyek
    }"`;
    docPdf.setFont('helvetica', 'italic');
    docPdf.setFontSize(7.8);
    const kokuDescLines = docPdf.splitTextToSize(kokuDesc, contentW - 6);
    const hasDims = selectedDims.length > 0;
    const dimCardH = hasDims ? 14 : 0;
    const kokuBoxH = 8 + 6.5 + kokuDescLines.length * 3.5 + (hasDims ? dimCardH + 3.5 : 1) + 2.5;

    ensureSpace(kokuBoxH + 3);

    docPdf.setFillColor(250, 251, 252);
    docPdf.setDrawColor(15, 23, 42);
    docPdf.setLineWidth(0.32);
    docPdf.roundedRect(marginX, y, contentW, kokuBoxH, 1.5, 1.5, 'FD');

    // Header row inside Kokurikuler
    docPdf.setFont('helvetica', 'bold');
    docPdf.setFontSize(8.2);
    docPdf.setTextColor(15, 23, 42);
    docPdf.text(
      `HASIL KOKURIKULER (${selectedDims.length} DIMENSI PROFIL LULUSAN)`,
      marginX + 3,
      y + 4.8
    );
    docPdf.setFont('helvetica', 'normal');
    docPdf.setFontSize(7.4);
    docPdf.setTextColor(71, 85, 105);
    const temaLines = docPdf.splitTextToSize(`Tema: ${kokurikulerConfig.temaProyek}`, contentW * 0.45);
    docPdf.text(temaLines[0], pageW - marginX - 3, y + 4.8, { align: 'right' });

    docPdf.setDrawColor(15, 23, 42);
    docPdf.setLineWidth(0.25);
    docPdf.line(marginX + 3, y + 6.6, pageW - marginX - 3, y + 6.6);

    // Project Title + Predikat Pill
    let ky = y + 11;
    docPdf.setFont('helvetica', 'bold');
    docPdf.setFontSize(8.2);
    docPdf.setTextColor(15, 23, 42);
    docPdf.text(`Nama Projek: "${kokurikulerConfig.namaProyek}"`, marginX + 3, ky);

    const pillText = `Predikat: ${overallKoku.label} (${overallKoku.code})`;
    docPdf.setFontSize(7.2);
    const pillW = docPdf.getTextWidth(pillText) + 5;
    docPdf.setFillColor(209, 250, 229);
    docPdf.setDrawColor(110, 231, 183);
    docPdf.roundedRect(pageW - marginX - 3 - pillW, ky - 3.6, pillW, 5, 1, 1, 'FD');
    docPdf.setTextColor(6, 95, 70);
    docPdf.text(pillText, pageW - marginX - 3 - pillW / 2, ky - 0.3, { align: 'center' });

    ky += 4.3;
    docPdf.setFont('helvetica', 'italic');
    docPdf.setFontSize(7.8);
    docPdf.setTextColor(51, 65, 85);
    docPdf.text(kokuDescLines, marginX + 3, ky);
    ky += kokuDescLines.length * 3.5 + 1.5;

    if (hasDims) {
      const gap = 2.5;
      const cardCount = selectedDims.length;
      const cardW = (contentW - 6 - gap * (cardCount - 1)) / cardCount;
      selectedDims.forEach((dim, dIdx) => {
        const cx = marginX + 3 + dIdx * (cardW + gap);
        const code = kokurikulerConfig.ratings[`${b.student.id}_${dim.id}`] || 'BSH';
        docPdf.setFillColor(255, 255, 255);
        docPdf.setDrawColor(148, 163, 184);
        docPdf.setLineWidth(0.25);
        docPdf.roundedRect(cx, ky, cardW, dimCardH, 1, 1, 'FD');

        docPdf.setFont('helvetica', 'bold');
        docPdf.setFontSize(7.2);
        docPdf.setTextColor(51, 65, 85);
        const dimTitle = docPdf.splitTextToSize(`${dIdx + 1}. ${dim.shortName}`, cardW - 3);
        docPdf.text(dimTitle.slice(0, 2), cx + cardW / 2, ky + 4.3, { align: 'center' });

        docPdf.setFontSize(7.4);
        docPdf.setTextColor(6, 78, 59);
        docPdf.text(`${getPredikatLabel(code)} (${code})`, cx + cardW / 2, ky + 11.4, {
          align: 'center',
        });
      });
    }

    y += kokuBoxH + 3.5;

    // 7. BARIS 2 KOLOM: KEGIATAN EKSTRAKURIKULER (KIRI) & KETIDAKHADIRAN (KANAN)
    const halfGap = 3.5;
    const halfW = (contentW - halfGap) / 2;
    const ekskulCount = b.ekskulList.length;
    const ekskulEstLines = ekskulCount === 0
      ? 1
      : b.ekskulList.reduce((acc, ek) => {
          const descLines = docPdf.splitTextToSize(ek.keterangan || '-', halfW * 0.44);
          return acc + Math.max(1, descLines.length);
        }, 0);
    const leftCardH = Math.max(27, 13 + ekskulEstLines * 4.2 + 3);
    const rightCardH = 27;
    const twoColH = Math.max(leftCardH, rightCardH);

    ensureSpace(twoColH + 3.5);

    // Left Card: Ekstrakurikuler
    docPdf.setFillColor(250, 251, 252);
    docPdf.setDrawColor(15, 23, 42);
    docPdf.setLineWidth(0.32);
    docPdf.roundedRect(marginX, y, halfW, twoColH, 1.5, 1.5, 'FD');

    docPdf.setFont('helvetica', 'bold');
    docPdf.setFontSize(8);
    docPdf.setTextColor(15, 23, 42);
    docPdf.text('KEGIATAN EKSTRAKURIKULER', marginX + 2.5, y + 4.8);
    docPdf.setLineWidth(0.25);
    docPdf.line(marginX + 2.5, y + 6.5, marginX + halfW - 2.5, y + 6.5);

    docPdf.setFontSize(7.3);
    docPdf.setTextColor(30, 41, 59);
    docPdf.text('Kegiatan', marginX + 2.5, y + 10.2);
    docPdf.text('Predikat', marginX + halfW * 0.44, y + 10.2, { align: 'center' });
    docPdf.text('Keterangan / Pencapaian', marginX + halfW * 0.56, y + 10.2);
    docPdf.setDrawColor(203, 213, 225);
    docPdf.line(marginX + 2.5, y + 11.4, marginX + halfW - 2.5, y + 11.4);

    let ey = y + 15.2;
    if (b.ekskulList.length === 0) {
      docPdf.setFont('helvetica', 'italic');
      docPdf.setFontSize(7.3);
      docPdf.setTextColor(100, 116, 139);
      docPdf.text(
        `Belum ada penilaian ekstrakurikuler pada ${activeSemester}.`,
        marginX + halfW / 2,
        y + 18,
        { align: 'center' }
      );
    } else {
      b.ekskulList.forEach((ek) => {
        docPdf.setFont('helvetica', 'bold');
        docPdf.setFontSize(7.3);
        docPdf.setTextColor(15, 23, 42);
        const nameLines = docPdf.splitTextToSize(ek.nama, halfW * 0.34);
        docPdf.text(nameLines, marginX + 2.5, ey);

        docPdf.setTextColor(6, 95, 70);
        docPdf.text(ek.predikat, marginX + halfW * 0.44, ey, { align: 'center' });

        docPdf.setFont('helvetica', 'normal');
        docPdf.setFontSize(7);
        docPdf.setTextColor(71, 85, 105);
        const descLines = docPdf.splitTextToSize(ek.keterangan || '-', halfW * 0.41);
        docPdf.text(descLines, marginX + halfW * 0.56, ey);
        ey += Math.max(nameLines.length, descLines.length) * 3.8 + 1;
      });
    }

    // Right Card: Ketidakhadiran
    const rx = marginX + halfW + halfGap;
    docPdf.setFillColor(250, 251, 252);
    docPdf.setDrawColor(15, 23, 42);
    docPdf.setLineWidth(0.32);
    docPdf.roundedRect(rx, y, halfW, twoColH, 1.5, 1.5, 'FD');

    docPdf.setFont('helvetica', 'bold');
    docPdf.setFontSize(8);
    docPdf.setTextColor(15, 23, 42);
    docPdf.text(`KETIDAKHADIRAN (${activeSemester.toUpperCase()})`, rx + 2.5, y + 4.8);
    docPdf.setLineWidth(0.25);
    docPdf.line(rx + 2.5, y + 6.5, rx + halfW - 2.5, y + 6.5);

    const absRows: Array<[string, string]> = [
      ['Sakit (S)', `${b.absenceStats.S} Hari`],
      ['Izin (I)', `${b.absenceStats.I} Hari`],
      ['Tanpa Keterangan (A)', `${b.absenceStats.A} Hari`],
    ];
    let ay = y + 11;
    absRows.forEach(([lbl, val]) => {
      docPdf.setFont('helvetica', 'normal');
      docPdf.setFontSize(8);
      docPdf.setTextColor(30, 41, 59);
      docPdf.text(lbl, rx + 2.5, ay);
      docPdf.setFont('helvetica', 'bold');
      docPdf.setTextColor(15, 23, 42);
      docPdf.text(val, rx + halfW - 2.5, ay, { align: 'right' });
      ay += 5.2;
    });

    y += twoColH + 3.5;

    // 8. KOTAK CATATAN WALI KELAS (SEMESTER 1 TANPA KEPUTUSAN; SEMESTER 2 DENGAN KEPUTUSAN)
    docPdf.setFont('helvetica', 'italic');
    docPdf.setFontSize(8.2);
    const noteLines = docPdf.splitTextToSize(`"${b.catatanWali}"`, contentW - 6);
    const notesBoxH = 8.5 + noteLines.length * 3.9 + (isSemester1 ? 2.5 : 8.5);

    ensureSpace(notesBoxH + 3.5);

    docPdf.setFillColor(250, 251, 252);
    docPdf.setDrawColor(15, 23, 42);
    docPdf.setLineWidth(0.32);
    docPdf.roundedRect(marginX, y, contentW, notesBoxH, 1.5, 1.5, 'FD');

    docPdf.setFont('helvetica', 'bold');
    docPdf.setFontSize(8);
    docPdf.setTextColor(15, 23, 42);
    docPdf.text('CATATAN WALI KELAS:', marginX + 3, y + 4.8);

    docPdf.setFont('helvetica', 'italic');
    docPdf.setFontSize(8.2);
    docPdf.setTextColor(30, 41, 59);
    docPdf.text(noteLines, marginX + 3, y + 9.2);

    if (!isSemester1) {
      const decY = y + 9.2 + noteLines.length * 3.9 + 0.8;
      docPdf.setDrawColor(203, 213, 225);
      docPdf.setLineWidth(0.25);
      docPdf.line(marginX + 3, decY, pageW - marginX - 3, decY);
      docPdf.setFont('helvetica', 'bold');
      docPdf.setFontSize(8.2);
      docPdf.setTextColor(15, 23, 42);
      docPdf.text('Keputusan:', marginX + 3, decY + 4.3);
      docPdf.setTextColor(6, 78, 59);
      docPdf.text(b.keputusan, marginX + 21, decY + 4.3);
    }

    y += notesBoxH + 5;

    // 9. BLOK PENGESAHAN TANDA TANGAN 2 TINGKAT (ADAPTIF A4 & F4)
    const upperSigH = paperSize === 'F4' ? 24 : 20;
    const lowerSigH = paperSize === 'F4' ? 24 : 20;
    const bottomMarginTop = paperSize === 'F4' ? 20 : 15;
    const sigBlockH = 20 + upperSigH + bottomMarginTop + 15 + lowerSigH + 12;
    ensureSpace(sigBlockH);

    const leftCenterX = marginX + contentW * 0.24;
    const rightCenterX = marginX + contentW * 0.76;

    // Tingkat Atas: Kiri (Orang Tua/Wali) & Kanan (Wali Kelas) - sejajar vertikal
    docPdf.setFont('helvetica', 'normal');
    docPdf.setFontSize(9.5);
    docPdf.setTextColor(30, 41, 59);

    docPdf.text('Mengetahui,', leftCenterX, y, { align: 'center' });
    docPdf.text('Orang Tua/Wali,', leftCenterX, y + 4.2, { align: 'center' });

    docPdf.text(`Jakarta, ${printDate}`, rightCenterX, y, { align: 'center' });
    docPdf.text(`${formatWaliKelasLabel(b.student.kelas || activeClass)},`, rightCenterX, y + 4.2, { align: 'center' });

    const upperLineY = y + 4.2 + upperSigH;
    docPdf.setDrawColor(15, 23, 42);
    docPdf.setLineWidth(0.35);
    docPdf.line(leftCenterX - 24, upperLineY + 0.3, leftCenterX + 24, upperLineY + 0.3);
    docPdf.setFontSize(8.5);
    docPdf.setTextColor(100, 116, 139);
    docPdf.text('(Nama Terang Orang Tua/Wali)', leftCenterX, upperLineY + 4.2, { align: 'center' });

    if (waliNama) {
      docPdf.setFont('helvetica', 'normal');
      docPdf.setFontSize(9.5);
      docPdf.setTextColor(15, 23, 42);
      docPdf.text(waliNama, rightCenterX, upperLineY - 0.8, { align: 'center' });
      const waliNameW = docPdf.getTextWidth(waliNama);
      docPdf.setDrawColor(15, 23, 42);
      docPdf.setLineWidth(0.35);
      docPdf.line(
        rightCenterX - waliNameW / 2,
        upperLineY + 0.3,
        rightCenterX + waliNameW / 2,
        upperLineY + 0.3
      );
    } else {
      docPdf.line(rightCenterX - 24, upperLineY + 0.3, rightCenterX + 24, upperLineY + 0.3);
    }
    if (waliNip) {
      docPdf.setFont('helvetica', 'normal');
      docPdf.setFontSize(8.5);
      docPdf.setTextColor(71, 85, 105);
      docPdf.text(waliNip, rightCenterX, upperLineY + 4.2, { align: 'center' });
    }

    // Tingkat Bawah Terpusat (Mengetahui Kepala Sekolah)
    const tier2Y = upperLineY + 6 + bottomMarginTop;
    const midBlockW = Math.max(52, docPdf.getTextWidth(kepsekNama) + 6);
    const midLeftX = (pageW - midBlockW) / 2;

    docPdf.setFont('helvetica', 'normal');
    docPdf.setFontSize(9.5);
    docPdf.setTextColor(30, 41, 59);
    docPdf.text('Mengetahui,', midLeftX, tier2Y);
    docPdf.text('Kepala Sekolah,', midLeftX, tier2Y + 4.2);

    const kepsekLineY = tier2Y + 4.2 + lowerSigH;
    docPdf.setFont('helvetica', 'normal');
    docPdf.setFontSize(9.5);
    docPdf.setTextColor(15, 23, 42);
    docPdf.text(kepsekNama, midLeftX, kepsekLineY - 0.8);
    const bottomKepsekW = docPdf.getTextWidth(kepsekNama);
    docPdf.setDrawColor(15, 23, 42);
    docPdf.setLineWidth(0.35);
    docPdf.line(midLeftX, kepsekLineY + 0.3, midLeftX + bottomKepsekW, kepsekLineY + 0.3);

    docPdf.setFont('helvetica', 'normal');
    docPdf.setFontSize(8.5);
    docPdf.setTextColor(71, 85, 105);
    docPdf.text(kepsekNip, midLeftX, kepsekLineY + 4.2);
  });

  // 10. FOOTER IDENTITAS & NOMOR HALAMAN PER SISWA DI SETIAP HALAMAN
  pageRecords.forEach((rec) => {
    docPdf.setPage(rec.pdfPageNo);
    const footerLineY = pageH - 12.5;
    docPdf.setDrawColor(203, 213, 225);
    docPdf.setLineWidth(0.25);
    docPdf.line(marginX, footerLineY, pageW - marginX, footerLineY);

    docPdf.setFont('helvetica', 'normal');
    docPdf.setFontSize(7.6);
    docPdf.setTextColor(71, 85, 105);
    const nisVal = `${rec.student.nis || rec.student.nipd || rec.student.barcodeId || '-'} / ${rec.student.nisn || '-'}`;
    docPdf.text(
      `${rec.student.kelas} | ${(rec.student.nama || '').toUpperCase()} | ${nisVal}`,
      marginX,
      footerLineY + 4.2
    );

    docPdf.setFont('helvetica', 'bold');
    docPdf.setTextColor(15, 23, 42);
    docPdf.text(`Halaman : ${rec.studentPageNo}`, pageW - marginX, footerLineY + 4.2, {
      align: 'right',
    });
  });

  const fname = formatRaporPdfFileName({
    studentNames: bundles.map((item) => item.student.nama),
    activeClass,
    kind: 'nilai',
  });
  docPdf.save(fname);
  return fname;
}

export interface DapodikExportPreviewRow {
  studentId: string;
  nisn: string;
  nama: string;
  agama: string;
  kelas: string;
  scoresBySubject: Record<string, number>;
}

export function buildDapodikPreviewRows(
  students: Student[],
  getSubjectRowsForStudent: (st: Student) => StudentRaporSubjectRow[]
): DapodikExportPreviewRow[] {
  return students.map((st) => {
    const subs = getSubjectRowsForStudent(st);
    const scoresBySubject: Record<string, number> = {};
    subs.forEach((s) => {
      scoresBySubject[s.name] = s.score > 0 ? Math.round(Math.max(0, Math.min(100, s.score))) : 0;
    });
    return {
      studentId: st.id,
      nisn: st.nisn,
      nama: st.nama,
      agama: st.agama,
      kelas: st.kelas,
      scoresBySubject,
    };
  });
}

export async function exportDapodikFilledExcel(params: {
  previewRows: DapodikExportPreviewRow[];
  uploadedTemplateFile?: File | null;
  activeClass: string;
  activeYear: string;
  activeSemester: string;
}): Promise<{ matchedRows: number; fileName: string }> {
  const { previewRows, uploadedTemplateFile, activeClass, activeYear, activeSemester } = params;
  const safeClass = activeClass.replace(/\s+/g, '_');
  const fileName = `Dapodik_eRapor_${safeClass}_${activeYear.replace('/', '-')}_${activeSemester.replace(/\s+/g, '_')}.xlsx`;

  if (uploadedTemplateFile) {
    const buf = await uploadedTemplateFile.arrayBuffer();
    const wb = XLSX.read(buf, { type: 'array' });
    let matchedRows = 0;

    wb.SheetNames.forEach((sheetName) => {
      const ws = wb.Sheets[sheetName];
      const matrix = XLSX.utils.sheet_to_json<any[]>(ws, { header: 1, defval: '' });
      if (matrix.length < 2) return;

      // Cari baris header (yang memuat NISN atau Nama)
      const headerIdx = matrix.findIndex((row) =>
        row.some((cell) => {
          const t = String(cell || '').toLowerCase();
          return t.includes('nisn') || t.includes('nama');
        })
      );
      if (headerIdx < 0) return;

      const headers = matrix[headerIdx].map((c) => String(c || '').trim().toLowerCase());
      const nisnCol = headers.findIndex((h) => h.includes('nisn'));
      const namaCol = headers.findIndex((h) => h.includes('nama'));

      for (let r = headerIdx + 1; r < matrix.length; r++) {
        const row = matrix[r];
        const rowNisn = nisnCol >= 0 ? String(row[nisnCol] || '').trim() : '';
        const rowNama = namaCol >= 0 ? String(row[namaCol] || '').trim().toLowerCase() : '';
        const studentMatch = previewRows.find(
          (p) =>
            (rowNisn && p.nisn.trim() === rowNisn) ||
            (rowNama && p.nama.trim().toLowerCase() === rowNama)
        );
        if (!studentMatch) continue;
        matchedRows += 1;

        headers.forEach((h, cIdx) => {
          if (cIdx === nisnCol || cIdx === namaCol || !h) return;
          // Cari mapel yang cocok dengan nama kolom template
          const subEntry = Object.entries(studentMatch.scoresBySubject).find(([subName]) => {
            const subLower = subName.toLowerCase();
            if (h.includes('agama') && subLower.includes('agama')) return true;
            if (h.includes('pancasila') && subLower.includes('pancasila')) return true;
            if ((h.includes('bahasa indonesia') || h === 'b. indonesia') && subLower.includes('indonesia')) return true;
            if (h.includes('matematika') && subLower.includes('matematika')) return true;
            if ((h.includes('ipas') || h.includes('alam')) && subLower.includes('ipas')) return true;
            if ((h.includes('pjok') || h.includes('jasmani')) && subLower.includes('pjok')) return true;
            if (h.includes('seni') && subLower.includes('seni')) return true;
            if (h.includes('inggris') && subLower.includes('inggris')) return true;
            if ((h.includes('plbj') || h.includes('muatan lokal')) && subLower.includes('plbj')) return true;
            if ((h.includes('koding') || h.includes('kka')) && subLower.includes('koding')) return true;
            return subLower.includes(h) || h.includes(subLower);
          });
          if (subEntry && subEntry[1] > 0) {
            row[cIdx] = subEntry[1];
          }
        });
      }

      wb.Sheets[sheetName] = XLSX.utils.aoa_to_sheet(matrix);
    });

    XLSX.writeFile(wb, fileName);
    return { matchedRows, fileName };
  }

  // Generate sheet standar siap unggah Dapodik
  const allSubjectKeys = new Set<string>();
  previewRows.forEach((r) => Object.keys(r.scoresBySubject).forEach((k) => allSubjectKeys.add(k)));

  const excelRows = previewRows.map((r, idx) => {
    const out: Record<string, string | number> = {
      No: idx + 1,
      NISN: r.nisn,
      'Nama Peserta Didik': r.nama,
      Agama: r.agama,
      Rombel: r.kelas,
    };
    allSubjectKeys.forEach((k) => {
      out[k] = r.scoresBySubject[k] > 0 ? r.scoresBySubject[k] : '';
    });
    return out;
  });

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(excelRows);
  XLSX.utils.book_append_sheet(wb, ws, 'Nilai_eRapor_Dapodik');
  XLSX.writeFile(wb, fileName);
  return { matchedRows: previewRows.length, fileName };
}
