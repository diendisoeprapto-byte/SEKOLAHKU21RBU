import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { SchoolProfile, Teacher } from '../types';
import {
  formatNomorKepegawaian,
  formatTmtDisplay,
  getTeacherTmtRaw,
  resolveKepalaSekolah,
  sortByJabatanHierarchy,
} from './teacherSync';
import { getPdfImageFormat, loadImageDataUrlForPdf } from './pdfImageHelper';
import { DEFAULT_SCHOOL_PROFILE } from '../data/defaultData';

export async function downloadDukPdf(
  teachers: Teacher[],
  profile?: SchoolProfile
): Promise<string> {
  const effectiveProfile = profile || DEFAULT_SCHOOL_PROFILE;
  const ordered = sortByJabatanHierarchy(teachers);
  const kepsek = resolveKepalaSekolah(ordered, effectiveProfile);

  const [logoKemendikbud, logoSekolah] = await Promise.all([
    loadImageDataUrlForPdf(effectiveProfile.logoKemendikbudUrl),
    loadImageDataUrlForPdf(effectiveProfile.logoSekolahUrl),
  ]);

  const docPdf = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4',
  });

  const pageW = docPdf.internal.pageSize.getWidth();
  const pageH = docPdf.internal.pageSize.getHeight();
  const marginX = 14;

  // Kop Surat Resmi
  if (logoKemendikbud) {
    docPdf.addImage(logoKemendikbud, getPdfImageFormat(logoKemendikbud), marginX, 10, 14, 14);
  }
  if (logoSekolah) {
    docPdf.addImage(logoSekolah, getPdfImageFormat(logoSekolah), pageW - marginX - 14, 10, 14, 14);
  }

  docPdf.setTextColor(51, 65, 85);
  docPdf.setFont('helvetica', 'bold');
  docPdf.setFontSize(8.5);
  docPdf.text('PEMERINTAH PROVINSI DKI JAKARTA • DINAS PENDIDIKAN', pageW / 2, 13.5, { align: 'center' });

  docPdf.setTextColor(15, 23, 42);
  docPdf.setFontSize(13);
  docPdf.text((effectiveProfile.name || 'SDN RAWA BADAK UTARA 21').toUpperCase(), pageW / 2, 19, {
    align: 'center',
  });

  docPdf.setFont('helvetica', 'normal');
  docPdf.setFontSize(8);
  docPdf.setTextColor(71, 85, 105);
  docPdf.text(
    `NPSN: ${effectiveProfile.npsn || '20100673'} • ${effectiveProfile.alamat || ''}`,
    pageW / 2,
    23.5,
    { align: 'center' }
  );

  docPdf.setDrawColor(15, 23, 42);
  docPdf.setLineWidth(0.7);
  docPdf.line(marginX, 26.5, pageW - marginX, 26.5);
  docPdf.setLineWidth(0.2);
  docPdf.line(marginX, 27.4, pageW - marginX, 27.4);

  docPdf.setFont('helvetica', 'bold');
  docPdf.setFontSize(11);
  docPdf.setTextColor(15, 23, 42);
  docPdf.text('DAFTAR URUT KEPANGKATAN / KEPEGAWAIAN (DUK)', pageW / 2, 33.5, {
    align: 'center',
  });

  const rows = ordered.map((t, idx) => {
    const tmtFormatted = formatTmtDisplay(getTeacherTmtRaw(t));
    const ttl = `${t.tempatLahir || '-'}, ${t.tanggalLahir || '-'}`;
    const nipFormatted = formatNomorKepegawaian(t.statusPegawai, t.nip);
    return [
      idx + 1,
      t.nama || '-',
      t.statusPegawai || '-',
      nipFormatted,
      ttl,
      tmtFormatted,
      t.penugasan || '-',
      t.tugasTambahanKelas ? `Wali ${t.tugasTambahanKelas}` : '-',
    ];
  });

  autoTable(docPdf, {
    startY: 37.5,
    margin: { left: marginX, right: marginX, bottom: 18 },
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 8,
      textColor: [15, 23, 42],
      lineColor: [30, 41, 59],
      lineWidth: 0.25,
      cellPadding: 2,
      valign: 'middle',
    },
    headStyles: {
      fillColor: [226, 232, 240],
      textColor: [15, 23, 42],
      fontStyle: 'bold',
      halign: 'center',
    },
    columnStyles: {
      0: { cellWidth: 10, halign: 'center', fontStyle: 'bold' },
      1: { cellWidth: 56, fontStyle: 'bold' },
      2: { cellWidth: 18, halign: 'center' },
      3: { cellWidth: 46 },
      4: { cellWidth: 40 },
      5: { cellWidth: 24, halign: 'center' },
      6: { cellWidth: 44 },
      7: { cellWidth: 31 },
    },
    head: [
      [
        'No',
        'Nama Lengkap & Gelar',
        'Status',
        'NIP / NI PPPK / NIKKI',
        'Tempat, Tgl Lahir',
        'TMT',
        'Jabatan / Penugasan',
        'Tugas Tambahan',
      ],
    ],
    body: rows,
  });

  const afterY = ((docPdf as any).lastAutoTable?.finalY || 140) + 8;
  const sigY = afterY + 34 > pageH - 10 ? (docPdf.addPage('a4', 'landscape'), 20) : afterY;
  const printDate = new Date().toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

  const sigX = pageW - marginX - 66;
  docPdf.setFont('helvetica', 'normal');
  docPdf.setFontSize(8.5);
  docPdf.setTextColor(15, 23, 42);
  docPdf.text(`Jakarta, ${printDate}`, sigX, sigY);
  docPdf.text('Kepala Sekolah,', sigX, sigY + 4.5);
  docPdf.setFont('helvetica', 'bold');
  docPdf.text(kepsek.nama || 'Darti Isyanti, M.Pd', sigX, sigY + 23);
  docPdf.setFont('helvetica', 'normal');
  docPdf.text(formatNomorKepegawaian(kepsek.status, kepsek.nip), sigX, sigY + 27.5);

  const fileName = `DUK_Kepegawaian_${(effectiveProfile.npsn || '20100673').trim()}.pdf`;
  docPdf.save(fileName);
  return fileName;
}
