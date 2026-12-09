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
  KokurikulerTermConfig,
  getPredikatLabel,
} from './kokurikulerStorage';
import { formatNipLabel } from './teacherSync';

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
}

function resolvePaperFormat(paperSize: 'A4' | 'F4'): [number, number] {
  return paperSize === 'F4' ? [215, 330] : [210, 297];
}

function getFaseLabel(kelas: string): string {
  if (kelas.includes('1') || kelas.includes('2')) return 'Fase A';
  if (kelas.includes('3') || kelas.includes('4')) return 'Fase B';
  return 'Fase C';
}

export function downloadRaporDepanPdf(params: {
  students: Student[];
  profile: SchoolProfile;
  kepsek: { nama: string; status: string; nip: string };
  paperSize: 'A4' | 'F4';
}): void {
  const { students, profile, kepsek, paperSize } = params;
  if (students.length === 0) return;

  const format = resolvePaperFormat(paperSize);
  const docPdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format });
  const pageW = docPdf.internal.pageSize.getWidth();
  const pageH = docPdf.internal.pageSize.getHeight();
  const printDate = new Date().toLocaleDateString('id-ID', {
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
    // LEMBAR 1: COVER
    if (stIdx > 0) docPdf.addPage(format, 'portrait');

    docPdf.setDrawColor(15, 23, 42);
    docPdf.setLineWidth(1.0);
    docPdf.rect(12, 12, pageW - 24, pageH - 24);
    docPdf.setLineWidth(0.3);
    docPdf.rect(14, 14, pageW - 28, pageH - 28);

    docPdf.setFont('helvetica', 'bold');
    docPdf.setFontSize(14);
    docPdf.text('RAPOR', pageW / 2, 46, { align: 'center' });
    docPdf.setFontSize(16);
    docPdf.text('PESERTA DIDIK', pageW / 2, 54, { align: 'center' });
    docPdf.setFontSize(14);
    docPdf.text('SEKOLAH DASAR', pageW / 2, 62, { align: 'center' });
    docPdf.text('(SD)', pageW / 2, 69, { align: 'center' });

    docPdf.setFontSize(12);
    docPdf.text('LAPORAN HASIL BELAJAR PESERTA DIDIK', pageW / 2, 86, { align: 'center' });
    docPdf.setFontSize(13);
    docPdf.text(namaSekolah, pageW / 2, 95, { align: 'center' });
    docPdf.setFont('helvetica', 'normal');
    docPdf.setFontSize(10);
    docPdf.text(`NPSN: ${npsn}`, pageW / 2, 102, { align: 'center' });

    // Kotak Nama Peserta Didik & NISN/NIS
    const boxW = pageW - 60;
    const boxX = 30;
    docPdf.setFont('helvetica', 'normal');
    docPdf.setFontSize(11);
    docPdf.text('Nama Peserta Didik:', pageW / 2, 145, { align: 'center' });
    docPdf.setLineWidth(0.5);
    docPdf.rect(boxX, 149, boxW, 14);
    docPdf.setFont('helvetica', 'bold');
    docPdf.setFontSize(12);
    docPdf.text((student.nama || '-').toUpperCase(), pageW / 2, 158, { align: 'center' });

    docPdf.setFont('helvetica', 'normal');
    docPdf.setFontSize(11);
    docPdf.text('NISN / NIS:', pageW / 2, 176, { align: 'center' });
    docPdf.rect(boxX, 180, boxW, 13);
    docPdf.setFont('helvetica', 'bold');
    docPdf.setFontSize(11.5);
    docPdf.text(`${student.nisn || '-'} / ${student.nipd || student.barcodeId || '-'}`, pageW / 2, 188.5, {
      align: 'center',
    });

    docPdf.setFont('helvetica', 'bold');
    docPdf.setFontSize(11);
    docPdf.text('KEMENTERIAN PENDIDIKAN DASAR DAN MENENGAH', pageW / 2, pageH - 42, { align: 'center' });
    docPdf.text('REPUBLIK INDONESIA', pageW / 2, pageH - 35, { align: 'center' });

    // LEMBAR 2: IDENTITAS SEKOLAH
    docPdf.addPage(format, 'portrait');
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
    docPdf.setFont('helvetica', 'bold');
    docPdf.setFontSize(13);
    docPdf.text('IDENTITAS PESERTA DIDIK', pageW / 2, 22, { align: 'center' });

    autoTable(docPdf, {
      startY: 29,
      margin: { left: 16, right: 16 },
      theme: 'plain',
      styles: { fontSize: 9.5, cellPadding: 2.0, textColor: [15, 23, 42] },
      columnStyles: { 0: { cellWidth: 10 }, 1: { cellWidth: 56, fontStyle: 'bold' }, 2: { cellWidth: 5 }, 3: { cellWidth: 'auto' } },
      body: [
        ['1.', 'Nama Lengkap Peserta Didik', ':', (student.nama || '-').toUpperCase()],
        ['2.', 'NIS / NISN', ':', `${student.nipd || student.barcodeId || '-'} / ${student.nisn || '-'}`],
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

    const afterIdentitasY = Math.min((docPdf as any).lastAutoTable?.finalY + 10 || 220, pageH - 52);
    // Kotak Pas Foto 3x4
    docPdf.setLineWidth(0.4);
    docPdf.rect(36, afterIdentitasY, 26, 34);
    docPdf.setFont('helvetica', 'normal');
    docPdf.setFontSize(8.5);
    docPdf.text('Pas Foto', 49, afterIdentitasY + 15, { align: 'center' });
    docPdf.text('3 x 4', 49, afterIdentitasY + 20, { align: 'center' });

    // Blok Pengesahan Kepala Sekolah
    docPdf.setFontSize(9.5);
    docPdf.text(`Jakarta, ${printDate}`, pageW - 76, afterIdentitasY + 2);
    docPdf.text(`Kepala Sekolah`, pageW - 76, afterIdentitasY + 7);
    docPdf.setFont('helvetica', 'bold');
    docPdf.text(kepsekNama, pageW - 76, afterIdentitasY + 29);
    docPdf.setFont('helvetica', 'normal');
    docPdf.text(kepsekNip, pageW - 76, afterIdentitasY + 34);

    // LEMBAR 4: KETERANGAN PINDAH SEKOLAH (KELUAR)
    docPdf.addPage(format, 'portrait');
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

  const fname =
    students.length === 1
      ? `Rapor_Depan_4Lembar_${students[0].nama.replace(/\s+/g, '_')}_${paperSize}.pdf`
      : `Rapor_Depan_4Lembar_Rombel_${paperSize}.pdf`;
  docPdf.save(fname);
}

export function downloadERaporNilaiPdf(params: {
  bundles: StudentRaporBundleItem[];
  profile: SchoolProfile;
  activeYear: string;
  activeSemester: string;
  activeClass: string;
  kepsek: { nama: string; status: string; nip: string };
  wali: Teacher | undefined;
  paperSize: 'A4' | 'F4';
  kokurikulerConfig: KokurikulerTermConfig;
}): void {
  const {
    bundles,
    profile,
    activeYear,
    activeSemester,
    activeClass,
    kepsek,
    wali,
    paperSize,
    kokurikulerConfig,
  } = params;
  if (bundles.length === 0) return;

  const format = resolvePaperFormat(paperSize);
  const docPdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format });
  const pageW = docPdf.internal.pageSize.getWidth();
  const printDate = new Date().toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

  const selectedDims = KOKURIKULER_EIGHT_DIMENSIONS.filter((d) =>
    kokurikulerConfig.selectedDimensionIds.includes(d.id)
  ).slice(0, 3);

  const kepsekNip = formatNipLabel(
    (kepsek.status as any) || 'PNS',
    kepsek.nip || '197710102017082001'
  );
  const waliNip = formatNipLabel(wali?.statusPegawai, wali?.nip);

  bundles.forEach((b, bIdx) => {
    if (bIdx > 0) docPdf.addPage(format, 'portrait');

    // Header Kop B&W Formal
    docPdf.setFont('helvetica', 'bold');
    docPdf.setFontSize(9);
    docPdf.text('PEMERINTAH PROVINSI DKI JAKARTA • DINAS PENDIDIKAN', pageW / 2, 12, { align: 'center' });
    docPdf.setFontSize(12);
    docPdf.text((profile.name || SCHOOL_IDENTITY_DEFAULTS.namaSekolah).toUpperCase(), pageW / 2, 17.5, { align: 'center' });
    docPdf.setFont('helvetica', 'normal');
    docPdf.setFontSize(8);
    docPdf.text(
      `NPSN: ${profile.npsn || '20100673'} • ${profile.alamat || SCHOOL_IDENTITY_DEFAULTS.alamatSekolah}, ${profile.kecamatan || 'Koja'}, ${profile.kota || 'Jakarta Utara'}`,
      pageW / 2,
      22,
      { align: 'center' }
    );
    docPdf.setLineWidth(0.7);
    docPdf.line(12, 24.5, pageW - 12, 24.5);
    docPdf.setLineWidth(0.2);
    docPdf.line(12, 25.5, pageW - 12, 25.5);

    docPdf.setFont('helvetica', 'bold');
    docPdf.setFontSize(10.5);
    docPdf.text('LAPORAN HASIL BELAJAR (E-RAPOR MERDEKA)', pageW / 2, 31, { align: 'center' });
    docPdf.setFontSize(8.5);
    docPdf.text(
      `${activeSemester.toUpperCase()} • TAHUN PELAJARAN ${activeYear}`,
      pageW / 2,
      35.5,
      { align: 'center' }
    );

    // Identitas Ringkas
    docPdf.setFont('helvetica', 'normal');
    docPdf.setFontSize(8.5);
    docPdf.text(`Nama Peserta Didik : ${b.student.nama.toUpperCase()}`, 12, 42);
    docPdf.text(`Kelas / Fase : ${b.student.kelas} / ${getFaseLabel(b.student.kelas)}`, pageW / 2 + 4, 42);
    docPdf.text(`NISN / NIS : ${b.student.nisn} / ${b.student.nipd || b.student.barcodeId}`, 12, 46.5);
    docPdf.text(
      `Layanan : ${b.isInklusi ? `Inklusi (${b.jenisInklusi.split('(')[0].trim()})` : 'Reguler'}`,
      pageW / 2 + 4,
      46.5
    );

    // Tabel Nilai Akademik
    autoTable(docPdf, {
      startY: 50,
      margin: { left: 12, right: 12 },
      theme: 'grid',
      showHead: 'everyPage',
      styles: { fontSize: 8, textColor: [15, 23, 42], lineColor: [30, 41, 59], lineWidth: 0.2, cellPadding: 1.8 },
      headStyles: { fillColor: [226, 232, 240], textColor: [15, 23, 42], fontStyle: 'bold', halign: 'center' },
      columnStyles: {
        0: { cellWidth: 9, halign: 'center' },
        1: { cellWidth: 46, fontStyle: 'bold' },
        2: { cellWidth: 16, halign: 'center', fontStyle: 'bold' },
        3: { cellWidth: 'auto' },
      },
      head: [['No', 'Muatan Pembelajaran', 'Nilai', 'Capaian Kompetensi']],
      body: b.subjectsWithGrades.map((sub, i) => [
        i + 1,
        sub.name,
        sub.score > 0 ? sub.score : '-',
        sub.cap,
      ]),
    });

    const afterMapelY = ((docPdf as any).lastAutoTable?.finalY || 140) + 4;

    // Tabel Kokurikuler (Tepat Maksimal 3 Dimensi Profil Lulusan)
    const kokurikulerRows = selectedDims.map((dim, idx) => {
      const code = kokurikulerConfig.ratings[`${b.student.id}_${dim.id}`] || 'BSH';
      return [
        idx + 1,
        dim.shortName,
        `${getPredikatLabel(code)} (${code})`,
      ];
    });

    autoTable(docPdf, {
      startY: afterMapelY,
      margin: { left: 12, right: 12 },
      theme: 'grid',
      styles: { fontSize: 7.8, textColor: [15, 23, 42], lineColor: [30, 41, 59], lineWidth: 0.2, cellPadding: 1.6 },
      headStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42], fontStyle: 'bold' },
      head: [[
        'No',
        `Kokurikuler (3 Dimensi Profil Lulusan) • ${kokurikulerConfig.namaProyek}`,
        'Predikat Capaian',
      ]],
      body: kokurikulerRows,
    });

    const afterP5Y = ((docPdf as any).lastAutoTable?.finalY || 190) + 4;

    // Ekskul + Ketidakhadiran + Catatan Wali
    autoTable(docPdf, {
      startY: afterP5Y,
      margin: { left: 12, right: 12 },
      theme: 'grid',
      styles: { fontSize: 7.8, textColor: [15, 23, 42], lineColor: [30, 41, 59], lineWidth: 0.2, cellPadding: 1.6 },
      headStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42], fontStyle: 'bold' },
      head: [['Kegiatan Ekstrakurikuler', 'Predikat', 'Ketidakhadiran Semester Ini']],
      body: [
        [
          b.ekskulList.length > 0
            ? b.ekskulList.map((e) => `${e.nama}: ${e.keterangan}`).join('\n')
            : 'Belum ada data ekstrakurikuler',
          b.ekskulList.length > 0 ? b.ekskulList.map((e) => e.predikat).join(', ') : '-',
          `Sakit: ${b.absenceStats.S} Hari | Izin: ${b.absenceStats.I} Hari | Alpa: ${b.absenceStats.A} Hari`,
        ],
      ],
    });

    const afterEkskulY = ((docPdf as any).lastAutoTable?.finalY || 220) + 3;
    docPdf.setFont('helvetica', 'bold');
    docPdf.setFontSize(8.2);
    docPdf.text('Catatan Wali Kelas & Keputusan:', 12, afterEkskulY + 3);
    docPdf.setFont('helvetica', 'normal');
    const noteLines = docPdf.splitTextToSize(
      `"${b.catatanWali}" — Keputusan: ${b.keputusan}`,
      pageW - 24
    );
    docPdf.text(noteLines, 12, afterEkskulY + 7.5);

    const sigStartY = Math.min(afterEkskulY + 18, docPdf.internal.pageSize.getHeight() - 40);
    docPdf.setFontSize(8);
    docPdf.text('Mengetahui,', 16, sigStartY);
    docPdf.text('Orang Tua / Wali Murid', 16, sigStartY + 4);
    docPdf.text('(..............................)', 16, sigStartY + 24);

    docPdf.text('Mengetahui,', pageW / 2 - 20, sigStartY);
    docPdf.text('Kepala Sekolah', pageW / 2 - 20, sigStartY + 4);
    docPdf.setFont('helvetica', 'bold');
    docPdf.text(kepsek.nama || 'Darti Isyanti, M.Pd', pageW / 2 - 20, sigStartY + 24);
    docPdf.setFont('helvetica', 'normal');
    docPdf.text(kepsekNip, pageW / 2 - 20, sigStartY + 28.5);

    docPdf.text(`Jakarta, ${printDate}`, pageW - 64, sigStartY);
    docPdf.text('Wali Kelas', pageW - 64, sigStartY + 4);
    docPdf.setFont('helvetica', 'bold');
    docPdf.text(wali?.nama || 'Wali Kelas', pageW - 64, sigStartY + 24);
    docPdf.setFont('helvetica', 'normal');
    docPdf.text(waliNip, pageW - 64, sigStartY + 28.5);
  });

  const safeClass = activeClass.replace(/\s+/g, '_');
  const fname =
    bundles.length === 1
      ? `eRapor_${bundles[0].student.nama.replace(/\s+/g, '_')}_${paperSize}.pdf`
      : `eRapor_Rombel_${safeClass}_${paperSize}.pdf`;
  docPdf.save(fname);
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
