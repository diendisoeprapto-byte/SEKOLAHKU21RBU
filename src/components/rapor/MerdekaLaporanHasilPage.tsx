import React from 'react';
import { SchoolProfile } from '../../types';
import { RaporPaperSheet } from '../RaporPaperSheet';
import { RaporWatermarkMode } from '../../utils/raporWatermark';
import {
  MerdekaRaporStudentModel,
  MerdekaSubjectEntry,
  MerdekaSubjectGroup,
  getMerdekaCategoryColors,
} from '../../utils/merdekaRaporBuilder';
import { MerdekaRunningFooter, MerdekaRunningHeader } from './MerdekaRunningFrame';
import { formatNipLabel } from '../../utils/teacherSync';
import { isSemesterOneLabel } from '../../utils/semesterUtils';
import { SCHOOL_IDENTITY_DEFAULTS } from '../../utils/raporExportHelpers';

export type MerdekaTailSection =
  | 'kokurikuler'
  | 'ekstrakurikuler'
  | 'prestasi'
  | 'kehadiran'
  | 'catatan'
  | 'tanggapan_ttd';

export interface MerdekaLaporanPagePlan {
  subjects: Array<{
    subject: MerdekaSubjectEntry;
    no: number;
    showGroupHeader: boolean;
    groupName: MerdekaSubjectGroup;
  }>;
  includeLegend: boolean;
  tailSections: MerdekaTailSection[];
}

function estimateSubjectHeightUnits(sub: MerdekaSubjectEntry, showGroupHeader: boolean): number {
  const groupUnits = showGroupHeader ? 20 : 0;
  const headerUnits = 33;
  const tpUnits = sub.tps.reduce((sum, tp) => {
    const lines = Math.max(1, Math.ceil((tp.deskripsi || '').length / 80));
    return sum + 7 + lines * 12;
  }, 0);
  return groupUnits + headerUnits + tpUnits + 6;
}

function estimateTailSectionUnits(
  section: MerdekaTailSection,
  model: MerdekaRaporStudentModel
): number {
  switch (section) {
    case 'kokurikuler': {
      const rowsUnits = model.kokurikulerRows.reduce((sum, row) => {
        const lines = Math.max(2, Math.ceil((row.deskripsi || '').length / 56));
        return sum + 10 + lines * 11;
      }, 0);
      return 46 + Math.max(32, rowsUnits);
    }
    case 'ekstrakurikuler': {
      if (model.ekskulList.length === 0) return 70;
      const rowsUnits = model.ekskulList.reduce((sum, ek) => {
        const lines = Math.max(1, Math.ceil((ek.keterangan || '').length / 62));
        return sum + 10 + lines * 11;
      }, 0);
      return 46 + rowsUnits;
    }
    case 'prestasi': {
      if (model.prestasiList.length === 0) return 54;
      return 46 + model.prestasiList.length * 26;
    }
    case 'kehadiran':
      return 148;
    case 'catatan': {
      const lines = Math.max(2, Math.ceil((model.catatanWali || '').length / 90));
      const decisionUnits = !isSemesterOneLabel(model.semester) ? 22 : 0;
      return 42 + lines * 12 + decisionUnits;
    }
    case 'tanggapan_ttd':
      return 275;
    default:
      return 0;
  }
}

export function paginateMerdekaLaporanPages(
  model: MerdekaRaporStudentModel,
  withKop: boolean,
  paperSize: 'A4' | 'F4' = 'A4'
): MerdekaLaporanPagePlan[] {
  const flatSubjects: Array<{
    subject: MerdekaSubjectEntry;
    no: number;
    showGroupHeader: boolean;
    groupName: MerdekaSubjectGroup;
  }> = [];

  let counter = 1;
  model.subjectsByGroup.forEach((grp) => {
    grp.items.forEach((item, idx) => {
      flatSubjects.push({
        subject: item,
        no: counter++,
        showGroupHeader: idx === 0,
        groupName: grp.group,
      });
    });
  });

  const extraF4 = paperSize === 'F4' ? 120 : 0;
  const firstPageBudget = (withKop ? 725 : 785) + extraF4;
  const nextPageBudget = 935 + extraF4;
  const legendUnits = 158;

  const pages: MerdekaLaporanPagePlan[] = [];
  let currentPage: MerdekaLaporanPagePlan = {
    subjects: [],
    includeLegend: false,
    tailSections: [],
  };
  let usedUnits = 0;
  let currentBudget = firstPageBudget;

  flatSubjects.forEach((entry) => {
    const isFirstOnPage = currentPage.subjects.length === 0;
    const showGrp = entry.showGroupHeader || isFirstOnPage;
    const needed = estimateSubjectHeightUnits(entry.subject, showGrp);

    if (!isFirstOnPage && usedUnits + needed > currentBudget) {
      pages.push(currentPage);
      currentPage = {
        subjects: [{ ...entry, showGroupHeader: true }],
        includeLegend: false,
        tailSections: [],
      };
      usedUnits = estimateSubjectHeightUnits(entry.subject, true);
      currentBudget = nextPageBudget;
    } else {
      currentPage.subjects.push({ ...entry, showGroupHeader: showGrp });
      usedUnits += needed;
    }
  });

  // Tempatkan kotak Arti Kategori Capaian
  if (currentPage.subjects.length === 0 || usedUnits + legendUnits <= currentBudget) {
    currentPage.includeLegend = true;
    usedUnits += legendUnits;
  } else {
    pages.push(currentPage);
    currentPage = {
      subjects: [],
      includeLegend: true,
      tailSections: [],
    };
    currentBudget = nextPageBudget;
    usedUnits = legendUnits;
  }

  // Alirkan Bagian C (Kokurikuler), D (Ekstrakurikuler), E, F (Status Kehadiran), G (Catatan Wali), H+TTD
  const orderedTail: MerdekaTailSection[] = [
    'kokurikuler',
    'ekstrakurikuler',
    'prestasi',
    'kehadiran',
    'catatan',
    'tanggapan_ttd',
  ];

  orderedTail.forEach((section) => {
    const secUnits = estimateTailSectionUnits(section, model);
    const hasContentOnCurrentPage =
      currentPage.subjects.length > 0 ||
      currentPage.includeLegend ||
      currentPage.tailSections.length > 0;

    if (!hasContentOnCurrentPage || usedUnits + secUnits <= currentBudget) {
      currentPage.tailSections.push(section);
      usedUnits += secUnits;
    } else {
      pages.push(currentPage);
      currentPage = {
        subjects: [],
        includeLegend: false,
        tailSections: [section],
      };
      currentBudget = nextPageBudget;
      usedUnits = secUnits;
    }
  });

  pages.push(currentPage);
  return pages;
}

export function getMerdekaLaporanPageCount(
  model: MerdekaRaporStudentModel,
  withKop: boolean,
  paperSize: 'A4' | 'F4' = 'A4'
): number {
  return paginateMerdekaLaporanPages(model, withKop, paperSize).length;
}

interface Props {
  model: MerdekaRaporStudentModel;
  profile: SchoolProfile;
  paperSize: 'A4' | 'F4';
  watermarkMode: RaporWatermarkMode;
  watermarkUrl?: string;
  withKop: boolean;
  effectivePrintDate: string;
  startPageNumber: number;
  totalPages: number;
  isLastStudentInBatch?: boolean;
}

export const MerdekaLaporanHasilPage: React.FC<Props> = ({
  model,
  profile,
  paperSize,
  watermarkMode,
  watermarkUrl,
  withKop,
  effectivePrintDate,
  startPageNumber,
  totalPages,
  isLastStudentInBatch = true,
}) => {
  const pages = paginateMerdekaLaporanPages(model, withKop, paperSize);
  const schoolDisplayName =
    profile.name && profile.name.toLowerCase().includes('rawa badak')
      ? 'SD Negeri Rawa Badak Utara 21'
      : profile.name || 'SD Negeri Rawa Badak Utara 21';
  const schoolAddressDisplay =
    profile.alamat || 'Jl. F Gang L no 35, Kota Administrasi Jakarta Utara';

  const maxEffectiveMonthDays = Math.max(
    22,
    ...model.monthlyAttendance.map((m) => m.hariEfektif)
  );

  const renderTailSection = (section: MerdekaTailSection) => {
    switch (section) {
      case 'kokurikuler':
        return (
          <div key="tail_kokurikuler" className="mb-2 print-avoid-break">
            <div className="text-[8.8pt] font-bold text-slate-900 mb-0.5">
              C. Kokurikuler
            </div>
            <table className="w-full border-collapse border border-slate-400">
              <thead>
                <tr className="bg-slate-100 text-slate-900">
                  <th className="border border-slate-400 px-2 py-0.5 w-8 !text-[7.3pt]">No</th>
                  <th className="border border-slate-400 px-2 py-0.5 w-40 !text-[7.3pt] !text-left">
                    Kegiatan
                  </th>
                  <th className="border border-slate-400 px-2 py-0.5 w-44 !text-[7.3pt] !text-left">
                    Capaian dimensi profil lulusan
                  </th>
                  <th className="border border-slate-400 px-2 py-0.5 !text-[7.3pt] !text-left">
                    Deskripsi
                  </th>
                </tr>
              </thead>
              <tbody>
                {model.kokurikulerRows.map((row, idx) => (
                  <tr key={row.dimensionId}>
                    <td className="border border-slate-400 px-2 py-0.5 text-center font-bold !text-[7.3pt] tabular-nums">
                      {idx + 1}
                    </td>
                    <td className="border border-slate-400 px-2 py-0.5 font-semibold text-slate-800 !text-[7.3pt]">
                      {row.kegiatan}
                    </td>
                    <td className="border border-slate-400 px-2 py-0.5 !text-[7.3pt]">
                      <div className="font-bold text-slate-900">{row.dimensionName}</div>
                      <div className="text-[6.8pt] font-semibold text-emerald-800">
                        {row.level} ({row.fullLabel} / {row.code})
                      </div>
                    </td>
                    <td className="border border-slate-400 px-2 py-0.5 text-slate-700 !text-[7pt] leading-snug">
                      {row.deskripsi}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );

      case 'ekstrakurikuler':
        return (
          <div key="tail_ekskul" className="mb-2 print-avoid-break">
            <div className="text-[8.8pt] font-bold text-slate-900 mb-0.5">
              D. Ekstrakurikuler
            </div>
            <table className="w-full border-collapse border border-slate-400">
              <thead>
                <tr className="bg-slate-100 text-slate-900">
                  <th className="border border-slate-400 px-2 py-0.5 w-8 !text-[7.3pt]">No</th>
                  <th className="border border-slate-400 px-2 py-0.5 w-44 !text-[7.3pt] !text-left">
                    Ekstrakurikuler
                  </th>
                  <th className="border border-slate-400 px-2 py-0.5 w-28 !text-[7.3pt]">
                    Predikat
                  </th>
                  <th className="border border-slate-400 px-2 py-0.5 !text-[7.3pt] !text-left">
                    Keterangan
                  </th>
                </tr>
              </thead>
              <tbody>
                {model.ekskulList.length === 0 ? (
                  <tr>
                    <td
                      colSpan={4}
                      className="border border-slate-400 px-2 py-1.5 text-center italic text-slate-500 !text-[7.3pt]"
                    >
                      Belum ada kegiatan ekstrakurikuler tercatat semester ini.
                    </td>
                  </tr>
                ) : (
                  model.ekskulList.map((ek, idx) => (
                    <tr key={idx}>
                      <td className="border border-slate-400 px-2 py-0.5 text-center font-bold !text-[7.3pt] tabular-nums">
                        {idx + 1}
                      </td>
                      <td className="border border-slate-400 px-2 py-0.5 font-semibold text-slate-900 !text-[7.3pt]">
                        {ek.nama}
                      </td>
                      <td className="border border-slate-400 px-2 py-0.5 text-center font-bold text-emerald-800 !text-[7.3pt]">
                        {ek.predikat}
                      </td>
                      <td className="border border-slate-400 px-2 py-0.5 text-slate-700 !text-[7pt]">
                        {ek.keterangan}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        );

      case 'prestasi':
        return (
          <div key="tail_prestasi" className="mb-2 print-avoid-break">
            <div className="text-[8.8pt] font-bold text-slate-900 mb-0.5">
              E. Prestasi Murid
            </div>
            {model.prestasiList.length === 0 ? (
              <div className="border border-slate-300 rounded-md px-3 py-1.5 bg-slate-50/60 text-[7.3pt] italic text-slate-600">
                Belum ada prestasi tercatat semester ini.
              </div>
            ) : (
              <table className="w-full border-collapse border border-slate-400">
                <thead>
                  <tr className="bg-slate-100 text-slate-900">
                    <th className="border border-slate-400 px-2 py-0.5 w-8 !text-[7.3pt]">No</th>
                    <th className="border border-slate-400 px-2 py-0.5 !text-[7.3pt] !text-left">
                      Jenis Prestasi
                    </th>
                    <th className="border border-slate-400 px-2 py-0.5 w-40 !text-[7.3pt] !text-left">
                      Tingkat / Penyelenggara
                    </th>
                    <th className="border border-slate-400 px-2 py-0.5 !text-[7.3pt] !text-left">
                      Keterangan
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {model.prestasiList.map((pr, idx) => (
                    <tr key={pr.id || idx}>
                      <td className="border border-slate-400 px-2 py-0.5 text-center font-bold !text-[7.3pt] tabular-nums">
                        {idx + 1}
                      </td>
                      <td className="border border-slate-400 px-2 py-0.5 font-semibold text-slate-900 !text-[7.3pt]">
                        {pr.jenis}
                      </td>
                      <td className="border border-slate-400 px-2 py-0.5 text-slate-800 !text-[7.3pt]">
                        {pr.tingkat}
                      </td>
                      <td className="border border-slate-400 px-2 py-0.5 text-slate-700 !text-[7pt]">
                        {pr.keterangan}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        );

      case 'kehadiran':
        return (
          <div key="tail_kehadiran" className="mb-2 print-avoid-break">
            <div className="text-[8.8pt] font-bold text-slate-900 mb-0.5">
              F. Status Kehadiran
            </div>
            <div className="grid grid-cols-12 gap-2.5">
              {/* Grafik Kehadiran Bulanan */}
              <div className="col-span-6 border border-slate-300 rounded-md px-2.5 py-1.5 bg-white/85 flex flex-col justify-between">
                <div className="flex items-center justify-between text-[7.3pt] mb-1">
                  <span className="font-bold text-slate-800">Grafik Kehadiran Bulanan</span>
                  <div className="flex items-center gap-2 text-[6.3pt] text-slate-600">
                    <span className="inline-flex items-center gap-1">
                      <span className="w-2 h-2 bg-slate-300 inline-block rounded-xs" /> Hari efektif
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="w-2 h-2 bg-blue-600 inline-block rounded-xs" /> Hadir
                    </span>
                  </div>
                </div>

                <div className="flex items-end justify-between gap-2 h-14 px-2 pt-1.5 border-b border-slate-300">
                  {model.monthlyAttendance.map((m) => {
                    const effH = Math.max(
                      18,
                      Math.round((m.hariEfektif / maxEffectiveMonthDays) * 100)
                    );
                    const presentRatio =
                      m.hariEfektif > 0 ? Math.round((m.hadir / m.hariEfektif) * 100) : 100;
                    return (
                      <div
                        key={`${m.year}-${m.monthIndex}`}
                        className="flex-1 flex flex-col items-center justify-end h-full"
                      >
                        <div className="text-[5.8pt] font-semibold text-slate-600 tabular-nums mb-0.5">
                          {m.hadir}/{m.hariEfektif}
                        </div>
                        <div
                          className="w-5 bg-slate-200 rounded-t overflow-hidden flex items-end border border-slate-300"
                          style={{ height: `${effH}%` }}
                        >
                          <div
                            className="w-full bg-blue-600"
                            style={{ height: `${presentRatio}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="flex justify-between px-2 pt-0.5 text-[6.6pt] font-semibold text-slate-700">
                  {model.monthlyAttendance.map((m) => (
                    <span key={`${m.year}-${m.monthIndex}`} className="flex-1 text-center">
                      {m.label}
                    </span>
                  ))}
                </div>
              </div>

              {/* Tabel Rekap Ketidakhadiran */}
              <div className="col-span-6">
                <table className="w-full border-collapse border border-slate-400">
                  <tbody>
                    {[
                      ['Sakit', `${model.attendanceTotals.sakit} hari`],
                      ['Izin', `${model.attendanceTotals.izin} hari`],
                      ['Tanpa keterangan', `${model.attendanceTotals.alpa} hari`],
                      ['Jumlah tidak hadir', `${model.attendanceTotals.jumlahTidakHadir} hari`],
                      ['Hari efektif', `${model.attendanceTotals.hariEfektif} hari`],
                      ['Persentase hadir', model.attendanceTotals.persentaseFormatted],
                    ].map(([lbl, val], idx) => (
                      <tr key={idx} className={idx >= 3 ? 'bg-slate-50 font-bold' : ''}>
                        <td className="border border-slate-400 px-2.5 py-0.5 !text-[7.3pt] text-slate-800">
                          {lbl}
                        </td>
                        <td className="border border-slate-400 px-2.5 py-0.5 !text-[7.3pt] text-right font-bold text-slate-900 tabular-nums w-28">
                          {val}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        );

      case 'catatan':
        return (
          <div key="tail_catatan" className="mb-2 print-avoid-break">
            <div className="text-[8.8pt] font-bold text-slate-900 mb-0.5">
              G. Catatan Wali Kelas
            </div>
            <div className="border border-slate-400 rounded-md px-3 py-1.5 bg-slate-50/60 text-[7.6pt] text-slate-800 leading-snug">
              <p className="italic">&ldquo;{model.catatanWali}&rdquo;</p>
              {!isSemesterOneLabel(model.semester) && (
                <div className="mt-1 pt-1 border-t border-slate-300 font-bold text-slate-900">
                  Keputusan: <span className="text-emerald-900">{model.keputusan}</span>
                </div>
              )}
            </div>
          </div>
        );

      case 'tanggapan_ttd':
        return (
          <React.Fragment key="tail_tanggapan_ttd">
            {/* BAGIAN H: TANGGAPAN ORANG TUA / WALI MURID */}
            <div className="mb-2.5 print-avoid-break">
              <div className="text-[8.8pt] font-bold text-slate-900 mb-0.5">
                H. Tanggapan Orang Tua/Wali Murid
              </div>
              <div className="border border-slate-400 rounded-md px-3 py-2 bg-white/85 space-y-2.5">
                <div className="border-b border-dotted border-slate-400 h-3" />
                <div className="border-b border-dotted border-slate-400 h-3" />
                <div className="border-b border-dotted border-slate-400 h-3" />
              </div>
            </div>

            {/* BLOK TANDA TANGAN RESMI */}
            <div className="pt-0.5 print-avoid-break">
              <div className="grid grid-cols-2 gap-8 text-[8.3pt] items-start">
                <div className="pl-4">
                  <div className="text-slate-800">Mengetahui,</div>
                  <div className="font-bold text-slate-900">Orang Tua Murid</div>
                  <div className="h-12" />
                  <div className="w-48 border-b border-slate-800 pb-0.5" />
                  <div className="text-[7.3pt] text-slate-600 mt-0.5">
                    (Nama Terang &amp; Tanda Tangan)
                  </div>
                </div>

                <div className="pl-12">
                  <div className="text-slate-800">
                    Kota Administrasi Jakarta Utara, {effectivePrintDate}
                  </div>
                  <div className="font-bold text-slate-900">Wali Kelas</div>
                  <div className="h-12" />
                  <div className="font-bold text-slate-900 inline-block border-b border-slate-900 pb-0.5">
                    {model.waliKelasNama !== '-' ? model.waliKelasNama : '.................................'}
                  </div>
                  <div className="text-[7.5pt] text-slate-700 mt-0.5">
                    {model.waliKelasNama !== '-'
                      ? formatNipLabel(model.waliKelasStatus, model.waliKelasNip)
                      : 'NIP .................................'}
                  </div>
                </div>
              </div>

              <div className="mt-3 flex justify-center text-[8.3pt]">
                <div className="text-center">
                  <div className="text-slate-800">Mengetahui,</div>
                  <div className="font-bold text-slate-900">
                    Kepala {SCHOOL_IDENTITY_DEFAULTS.namaSekolah === 'SDN RAWA BADAK UTARA 21' ? 'SD Negeri Rawa Badak Utara 21' : schoolDisplayName}
                  </div>
                  <div className="h-12" />
                  <div className="font-bold text-slate-900 inline-block border-b border-slate-900 pb-0.5">
                    {model.kepalaSekolahNama}
                  </div>
                  <div className="text-[7.5pt] text-slate-700 mt-0.5">
                    {formatNipLabel(model.kepalaSekolahStatus, model.kepalaSekolahNip)}
                  </div>
                </div>
              </div>
            </div>
          </React.Fragment>
        );
    }
  };

  return (
    <>
      {pages.map((page, pageIdx) => {
        const currentPageNumber = startPageNumber + pageIdx;
        const isFirstLaporanPage = pageIdx === 0;
        const isLastPageOfStudent = pageIdx === pages.length - 1;

        return (
          <RaporPaperSheet
            key={`laporan_page_${model.student.id}_${pageIdx}`}
            paperSize={paperSize}
            watermarkMode={watermarkMode}
            watermarkUrl={watermarkUrl}
            pageBreakAfter={!isLastPageOfStudent || !isLastStudentInBatch}
          >
            <MerdekaRunningHeader profile={profile} model={model} />

            {isFirstLaporanPage && (
              <>
                {withKop && (
                  <div className="flex items-center justify-between border-b-2 border-slate-900 pb-1.5 mb-2">
                    <img
                      src={profile.logoKemendikbudUrl}
                      alt="Logo Kemendikbud"
                      className="w-11 h-11 object-contain shrink-0"
                    />
                    <div className="text-center px-2 flex-1">
                      <div className="text-[7.8pt] font-bold uppercase tracking-wider text-slate-700">
                        PEMERINTAH PROVINSI DKI JAKARTA &middot; DINAS PENDIDIKAN
                      </div>
                      <div className="text-[11.5pt] font-bold uppercase text-slate-900 leading-tight">
                        {schoolDisplayName}
                      </div>
                      <div className="text-[7.3pt] text-slate-600">
                        NPSN: {profile.npsn || '20100673'} &middot; {schoolAddressDisplay}
                      </div>
                    </div>
                    <img
                      src={profile.logoSekolahUrl}
                      alt="Logo Sekolah"
                      className="w-11 h-11 object-contain shrink-0"
                    />
                  </div>
                )}

                <div className="text-center mb-2">
                  <div className="text-[11.5pt] font-bold uppercase tracking-wide text-slate-900 leading-tight">
                    LAPORAN HASIL BELAJAR (RAPOR)
                  </div>
                  <div className="text-[7.8pt] font-semibold text-slate-600 mt-0.5">
                    {schoolDisplayName} &middot; NPSN {profile.npsn || '20100673'} &middot; Tahun Ajaran{' '}
                    {model.academicYear}
                  </div>
                </div>

                {/* BAGIAN A: IDENTITAS MURID */}
                <div className="mb-2 print-avoid-break">
                  <div className="text-[8.8pt] font-bold text-slate-900 mb-0.5">
                    A. Identitas Murid
                  </div>
                  <div className="grid grid-cols-2 gap-x-5 border border-slate-300 rounded-md px-2.5 py-1.5 bg-slate-50/60 text-[7.8pt] leading-snug">
                    <div className="space-y-0.5">
                      <div className="flex">
                        <span className="w-24 font-semibold text-slate-600 shrink-0">Nama murid</span>
                        <span className="mr-1.5 font-bold">:</span>
                        <span className="font-bold text-slate-900 uppercase">{model.student.nama}</span>
                      </div>
                      <div className="flex">
                        <span className="w-24 font-semibold text-slate-600 shrink-0">NISN / NIS</span>
                        <span className="mr-1.5 font-bold">:</span>
                        <span className="font-semibold text-slate-900 tabular-nums">
                          {model.student.nisn || '-'} /{' '}
                          {model.student.nis || model.student.nipd || model.student.barcodeId || '-'}
                        </span>
                      </div>
                      <div className="flex">
                        <span className="w-24 font-semibold text-slate-600 shrink-0">Sekolah</span>
                        <span className="mr-1.5 font-bold">:</span>
                        <span className="font-semibold text-slate-900">{schoolDisplayName}</span>
                      </div>
                      <div className="flex">
                        <span className="w-24 font-semibold text-slate-600 shrink-0">Alamat</span>
                        <span className="mr-1.5 font-bold">:</span>
                        <span className="text-slate-800">{schoolAddressDisplay}</span>
                      </div>
                    </div>

                    <div className="space-y-0.5">
                      <div className="flex">
                        <span className="w-24 font-semibold text-slate-600 shrink-0">Kelas / Fase</span>
                        <span className="mr-1.5 font-bold">:</span>
                        <span className="font-bold text-slate-900">
                          {model.rombelShort} / {model.fase}
                          {model.isInklusi
                            ? ` (PDBK ${model.jenisInklusi.split('(')[0].trim()})`
                            : ''}
                        </span>
                      </div>
                      <div className="flex">
                        <span className="w-24 font-semibold text-slate-600 shrink-0">Semester</span>
                        <span className="mr-1.5 font-bold">:</span>
                        <span className="font-semibold text-slate-900">{model.semesterLabelFull}</span>
                      </div>
                      <div className="flex">
                        <span className="w-24 font-semibold text-slate-600 shrink-0">Tahun ajaran</span>
                        <span className="mr-1.5 font-bold">:</span>
                        <span className="font-semibold text-slate-900 tabular-nums">{model.academicYear}</span>
                      </div>
                      <div className="flex">
                        <span className="w-24 font-semibold text-slate-600 shrink-0">Wali kelas</span>
                        <span className="mr-1.5 font-bold">:</span>
                        <span className="font-semibold text-slate-900">{model.waliKelasNama}</span>
                      </div>
                    </div>
                  </div>
                </div>
              </>
            )}

            {/* BAGIAN B: INTRAKURIKULER */}
            {page.subjects.length > 0 && (
              <div className="mb-1.5">
                <div className="text-[8.8pt] font-bold text-slate-900 mb-1">
                  {isFirstLaporanPage ? 'B. Intrakurikuler' : 'B. Intrakurikuler (Lanjutan)'}
                </div>

                <div className="space-y-1.5">
                  {page.subjects.map(({ subject, no, showGroupHeader, groupName }) => {
                    const subjColors = getMerdekaCategoryColors(subject.kategoriCode);
                    return (
                      <div key={subject.id} className="space-y-1 print-avoid-break">
                        {showGroupHeader && (
                          <div className="text-[7.6pt] font-bold uppercase tracking-wide text-slate-700 bg-slate-100 border border-slate-300 rounded px-2 py-0.5">
                            {groupName}
                          </div>
                        )}

                        <div className="border border-slate-300 rounded-md overflow-hidden bg-white/90">
                          {/* Baris Ringkasan Mapel */}
                          <div className="flex items-center justify-between gap-2 px-2.5 py-1 bg-slate-50 border-b border-slate-300">
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="w-5 h-5 rounded bg-slate-200 text-slate-800 text-[7.3pt] font-bold flex items-center justify-center shrink-0 tabular-nums">
                                {no}
                              </span>
                              <div className="min-w-0">
                                <div className="text-[8.2pt] font-bold text-slate-900 leading-tight truncate">
                                  {subject.name}
                                  {subject.isAdaptiveInklusi && (
                                    <span className="ml-1.5 text-[6.8pt] font-semibold text-teal-800 bg-teal-50 border border-teal-300 px-1 py-0.2 rounded">
                                      Adaptif PDBK &middot; KKTP {subject.kktp}
                                    </span>
                                  )}
                                </div>
                                <div className="text-[6.6pt] text-slate-600 leading-tight mt-0.5">
                                  {subject.counts.sangatBaik} Sangat Baik &middot; {subject.counts.baik} Baik &middot;{' '}
                                  {subject.counts.cukup} Cukup &middot; {subject.counts.perluIntervensi} Perlu Intervensi
                                  {' \u2022 '}
                                  <span className="font-semibold text-slate-800">
                                    {subject.semuaTpTercapai
                                      ? `Semua TP tercapai (${subject.tps.length} TP)`
                                      : `${subject.tpTercapaiCount} dari ${subject.tps.length} TP tercapai`}
                                  </span>
                                </div>
                              </div>
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              <div className="text-right">
                                <div className="text-[6.3pt] text-slate-500 leading-none">Nilai Akhir</div>
                                <div className="text-[11.5pt] font-bold text-slate-900 tabular-nums leading-tight">
                                  {subject.nilaiAkhir !== null ? subject.nilaiAkhir : '-'}
                                </div>
                              </div>
                              <span
                                className="px-2 py-0.5 rounded text-[7pt] font-bold border leading-tight"
                                style={{
                                  backgroundColor: subjColors.bg,
                                  color: subjColors.text,
                                  borderColor: subjColors.border,
                                }}
                              >
                                {subject.kategori}
                              </span>
                            </div>
                          </div>

                          {/* Sub-baris Detail TP */}
                          <div className="divide-y divide-slate-200">
                            {subject.tps.map((tp) => {
                              const tpColors = getMerdekaCategoryColors(tp.kategoriCode);
                              return (
                                <div
                                  key={tp.index}
                                  className="grid grid-cols-12 items-center gap-1.5 px-2.5 py-[3px] text-[7.3pt] leading-tight"
                                >
                                  <div className="col-span-2 font-bold text-slate-800 whitespace-nowrap">
                                    {tp.kode}{' '}
                                    {tp.isEsensial && (
                                      <span className="text-amber-600" title="TP Esensial">
                                        &#9733;
                                      </span>
                                    )}
                                  </div>
                                  <div className="col-span-1 text-center font-bold tabular-nums text-slate-900">
                                    {tp.score !== null ? tp.score : '-'}
                                  </div>
                                  <div className="col-span-7 text-slate-700">
                                    {tp.deskripsi}
                                  </div>
                                  <div className="col-span-2 text-right">
                                    <span
                                      className="inline-block px-1.5 py-0.5 rounded text-[6.5pt] font-bold border leading-none"
                                      style={{
                                        backgroundColor: tpColors.bg,
                                        color: tpColors.text,
                                        borderColor: tpColors.border,
                                      }}
                                    >
                                      {tp.kategori}
                                    </span>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Kotak Legend Arti Kategori Capaian (4 Kartu Warna) */}
            {page.includeLegend && (() => {
              const kktpEx = Math.max(40, Math.min(97, model.effectiveSampleKktp || 75));
              const rawI = (100 - kktpEx) / 3;
              const iFormatted = Number.isInteger(rawI)
                ? String(rawI)
                : rawI.toFixed(1).replace('.', ',');
              const cMin = kktpEx;
              const cMax = Math.max(cMin, Math.round(kktpEx + rawI) - 1);
              const bMin = cMax + 1;
              const bMax = Math.max(bMin, Math.round(kktpEx + 2 * rawI) - 1);
              const sbMin = Math.min(100, bMax + 1);

              const cards = [
                {
                  title: 'Perlu Intervensi',
                  range: `0–${Math.max(0, cMin - 1)}`,
                  formula: 'nilai TP < KKTP',
                  desc: 'Belum mencapai tujuan. Anak perlu pendampingan khusus dari guru dan dukungan belajar di rumah.',
                  bgClass: 'bg-rose-50/90 border-rose-200 border-t-[3px] border-t-rose-600',
                  titleClass: 'text-rose-800',
                  formulaClass: 'text-rose-700',
                },
                {
                  title: 'Cukup',
                  range: `${cMin}–${cMax}`,
                  formula: 'KKTP ≤ nilai < KKTP + i',
                  desc: 'Sudah mencapai batas minimal. Perlu latihan terarah agar kemampuannya makin mantap.',
                  bgClass: 'bg-amber-50/90 border-amber-200 border-t-[3px] border-t-amber-600',
                  titleClass: 'text-amber-800',
                  formulaClass: 'text-amber-700',
                },
                {
                  title: 'Baik',
                  range: `${bMin}–${bMax}`,
                  formula: 'KKTP + i ≤ nilai < KKTP + 2i',
                  desc: 'Menguasai tujuan sesuai harapan.',
                  bgClass: 'bg-indigo-50/90 border-indigo-200 border-t-[3px] border-t-indigo-600',
                  titleClass: 'text-indigo-800',
                  formulaClass: 'text-indigo-700',
                },
                {
                  title: 'Sangat Baik',
                  range: `${sbMin}–100`,
                  formula: 'nilai ≥ KKTP + 2i',
                  desc: 'Menguasai tujuan melampaui harapan. Siap untuk tantangan dan pengayaan.',
                  bgClass: 'bg-emerald-50/90 border-emerald-200 border-t-[3px] border-t-emerald-600',
                  titleClass: 'text-emerald-800',
                  formulaClass: 'text-emerald-700',
                },
              ];

              return (
                <div className="mt-1.5 mb-2 border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white/95 text-[6.8pt] text-slate-700 space-y-1 print-avoid-break">
                  <div>
                    <div className="font-bold text-slate-900 text-[8.2pt] leading-tight">
                      Arti kategori capaian
                    </div>
                    <div className="text-[6.8pt] text-slate-600 mt-0.5 leading-snug">
                      Rentang nilai contoh untuk KKTP {kktpEx} (i = (100 &minus; KKTP) : 3 = {iFormatted}). Setiap TP memakai KKTP-nya sendiri; KKTP mapel = rata-rata KKTP semua TP-nya.
                    </div>
                  </div>

                  <div className="grid grid-cols-4 gap-1.5">
                    {cards.map((card) => (
                      <div
                        key={card.title}
                        className={`rounded-md border px-2 py-1.5 flex flex-col justify-start ${card.bgClass}`}
                      >
                        <div className="flex items-baseline justify-between gap-1">
                          <span className={`font-bold text-[7.4pt] leading-tight ${card.titleClass}`}>
                            {card.title}
                          </span>
                          <span className={`font-bold text-[7.2pt] tabular-nums shrink-0 ${card.titleClass}`}>
                            {card.range}
                          </span>
                        </div>
                        <div className={`text-[6.3pt] font-semibold mt-0.5 mb-0.5 ${card.formulaClass}`}>
                          {card.formula}
                        </div>
                        <p className="text-[6.4pt] text-slate-700 leading-snug">
                          {card.desc}
                        </p>
                      </div>
                    ))}
                  </div>

                  <div className="text-[6.6pt] text-slate-700 space-y-0.5 pt-0.5 leading-snug">
                    <div>
                      <span className="font-bold text-emerald-700">Tercapai</span> = kategori Cukup ke atas (nilai TP sudah mencapai KKTP).
                    </div>
                    <div>
                      <span className="font-bold text-slate-900">Kategori mapel</span> = Nilai Akhir dibandingkan dengan KKTP mapel. &#9733; = TP esensial.
                    </div>
                    <div>
                      <span className="font-bold text-slate-900">Nilai Akhir</span> = rerata berbobot nilai TP (esensial &times;2, pendukung &times;1; bila mapel tidak punya TP pendukung, semua TP berbobot 1).
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* Bagian C s.d. H yang mengalir otomatis ke sisa ruang halaman */}
            {page.tailSections.map((section) => renderTailSection(section))}

            <MerdekaRunningFooter
              model={model}
              pageNumber={currentPageNumber}
              totalPages={totalPages}
            />
          </RaporPaperSheet>
        );
      })}
    </>
  );
};
