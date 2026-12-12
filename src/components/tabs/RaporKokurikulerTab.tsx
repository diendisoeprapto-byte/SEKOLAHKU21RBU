import React, { useState, useEffect } from 'react';
import { Printer, Sprout, UserCheck } from 'lucide-react';
import { SchoolProfile, Student, Teacher } from '../../types';
import {
  formatNipLabel,
  formatSignatureNipLabel,
  formatWaliKelasLabel,
  resolveKepalaSekolah,
  resolveWaliKelas,
} from '../../utils/teacherSync';
import { isSemesterOneLabel } from '../../utils/semesterUtils';

import {
  KOKURIKULER_EIGHT_DIMENSIONS,
  getPredikatLabel,
  getStoredKokurikulerConfig,
  loadKokurikulerConfigFromCloud,
} from '../../utils/kokurikulerStorage';

interface Props {
  profile: SchoolProfile;
  students: Student[];
  teachers: Teacher[];
  activeClass: string;
  activeYear: string;
  activeSemester?: string;
}

export const RaporKokurikulerTab: React.FC<Props> = ({
  profile,
  students,
  teachers,
  activeClass,
  activeYear,
  activeSemester = 'Semester 1',
}) => {
  const filteredStudents = students.filter((s) => s.kelas === activeClass);
  const [selectedStudentId, setSelectedStudentId] = useState<string>(filteredStudents[0]?.id || '');
  const [kokuConfig, setKokuConfig] = useState(() =>
    getStoredKokurikulerConfig(activeYear, activeSemester, activeClass)
  );

  useEffect(() => {
    let active = true;
    void loadKokurikulerConfigFromCloud(
      activeYear,
      activeSemester,
      activeClass,
      profile.npsn
    ).then((cfg) => {
      if (active) setKokuConfig(cfg);
    });
    return () => {
      active = false;
    };
  }, [activeYear, activeSemester, activeClass, profile.npsn]);

  useEffect(() => {
    if (filteredStudents.length > 0 && !filteredStudents.some((s) => s.id === selectedStudentId)) {
      setSelectedStudentId(filteredStudents[0].id);
    }
  }, [activeClass, filteredStudents, selectedStudentId]);

  const student = filteredStudents.find((s) => s.id === selectedStudentId) || filteredStudents[0];
  const wali = resolveWaliKelas(teachers, activeClass);
  const kepsek = resolveKepalaSekolah(teachers, profile);

  const selectedDimensions = KOKURIKULER_EIGHT_DIMENSIONS.filter((d) =>
    kokuConfig.selectedDimensionIds.includes(d.id)
  ).slice(0, 3);

  const formattedDate = new Date().toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

  return (
    <section className="space-y-6">
      <div className="bg-white p-6 rounded-3xl shadow-md border border-slate-100 flex flex-wrap items-center justify-between gap-4 no-print">
        <div>
          <span className="text-xs font-extrabold uppercase bg-emerald-100 text-emerald-800 px-3 py-1 rounded-full">
            Rapor Kokurikuler • {activeSemester} • {activeYear}
          </span>
          <h2 className="text-xl font-display font-black text-slate-800 mt-1 flex items-center gap-2">
            <Sprout className="w-5 h-5 text-emerald-600" /> Rapor Projek Profil Lulusan (Maksimal 3 Dimensi)
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <UserCheck className="w-4 h-4 text-slate-500" />
            <select
              value={selectedStudentId}
              onChange={(e) => setSelectedStudentId(e.target.value)}
              className="px-3.5 py-2 rounded-xl border-2 border-emerald-500 bg-white font-display font-extrabold text-xs text-slate-800 outline-none cursor-pointer"
            >
              {filteredStudents.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.nama} ({s.barcodeId})
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={() => window.print()}
            className="bg-emerald-600 hover:bg-emerald-700 text-white font-display font-black px-4 py-2.5 rounded-2xl text-xs shadow-md shadow-emerald-500/20 flex items-center gap-2 cursor-pointer transition"
          >
            <Printer className="w-4 h-4" /> Cetak Rapor Kokurikuler
          </button>
        </div>
      </div>

      {/* Printable Sheet P5 */}
      <div className="flex justify-center bg-slate-200/60 p-4 sm:p-8 rounded-3xl overflow-x-auto">
        <div className="a4-rapor-sheet shadow-2xl rounded-sm text-slate-900 font-sans border border-slate-300 bg-white">
          {/* Header Kop with 2 Logos */}
          <div className="flex items-center justify-between border-b-4 border-slate-900 pb-3 mb-4">
            <img
              src={profile.logoKemendikbudUrl}
              alt="Logo Kemendikbud"
              className="w-16 h-16 object-contain shrink-0"
            />
            <div className="text-center px-2 flex-1">
              <div className="text-[11px] font-bold uppercase tracking-widest text-slate-700">
                PEMERINTAH PROVINSI DKI JAKARTA
              </div>
              <h1 className="text-xl sm:text-2xl font-display font-black tracking-tight text-slate-900 uppercase">
                {profile.name}
              </h1>
              <p className="text-[10px] text-slate-600 font-medium">
                RAPOR KOKURIKULER &amp; CAPAIAN 3 DIMENSI PROFIL LULUSAN
              </p>
            </div>
            <img
              src={profile.logoSekolahUrl}
              alt="Logo Sekolah"
              className="w-16 h-16 object-contain shrink-0"
            />
          </div>

          {student && (
            <div className="grid grid-cols-2 gap-2 text-xs border border-slate-900 p-2.5 rounded-lg mb-4 bg-slate-50/40">
              <div>
                Nama: <strong>{student.nama}</strong>
              </div>
              <div>
                Kelas: <strong>{student.kelas}</strong>
              </div>
              <div>
                NISN: <strong className="font-mono">{student.nisn}</strong>
              </div>
              <div>
                Tahun / Semester: <strong>{activeYear} ({activeSemester})</strong>
              </div>
            </div>
          )}

          <div className="border border-slate-900 rounded-lg p-3 mb-4 space-y-2">
            <div className="bg-emerald-100 p-2 rounded font-black text-xs text-emerald-950 uppercase">
              Projek: {kokuConfig.namaProyek} ({kokuConfig.temaProyek})
            </div>
            <p className="text-[11px] text-slate-700 leading-relaxed">
              {student && kokuConfig.studentNotes[student.id]
                ? kokuConfig.studentNotes[student.id]
                : kokuConfig.deskripsiProyek}
            </p>
          </div>

          <div className="space-y-2.5 mb-6">
            {selectedDimensions.map((dim, idx) => {
              const code = student ? kokuConfig.ratings[`${student.id}_${dim.id}`] || 'BSH' : 'BSH';
              return (
                <div key={dim.id} className="border border-slate-900 rounded-lg p-3 flex items-center justify-between gap-4">
                  <div>
                    <div className="font-black text-xs text-slate-900">
                      Dimensi {idx + 1}: {dim.shortName}
                    </div>
                    <p className="text-[10.5px] text-slate-600 mt-0.5">{dim.elemen}</p>
                  </div>
                  <div className="shrink-0 px-3 py-1.5 rounded border border-emerald-700 bg-emerald-50 text-emerald-900 font-black text-xs">
                    {code} ({getPredikatLabel(code)})
                  </div>
                </div>
              );
            })}
          </div>

          {/* Signatures */}
          <div className="pt-4 border-t border-slate-300">
            <div className="grid grid-cols-3 gap-4 text-center text-xs items-start">
              <div className="flex flex-col items-center">
                <p className="font-medium text-slate-700 leading-tight">
                  Mengetahui,
                  <br />
                  Orang Tua / Wali,
                </p>
                <div style={{ height: '4cm' }} />
                <div className="min-h-[18px] flex items-end justify-center mb-1">
                  <span className="block w-40 border-b-[1.5px] border-slate-900" />
                </div>
                <p className="text-[10px] text-slate-500 leading-tight min-h-[15px]">(Nama Orang Tua)</p>
              </div>

              <div className="flex flex-col items-center">
                <p className="font-medium text-slate-700 leading-tight">
                  Mengetahui,
                  <br />
                  Kepala Sekolah,
                </p>
                <div style={{ height: '4cm' }} />
                <div className="min-h-[18px] flex items-end justify-center mb-1">
                  <span className="inline-block font-normal text-slate-900 leading-tight border-b-[1.5px] border-slate-900 pb-[1px]">
                    {kepsek.nama}
                  </span>
                </div>
                <p className="text-[10px] font-mono text-slate-600 leading-tight min-h-[15px]">
                  {formatNipLabel(kepsek.status, kepsek.nip)}
                </p>
              </div>

              <div className="flex flex-col items-center">
                <p className="font-medium text-slate-700 leading-tight">
                  Jakarta, {formattedDate}
                  <br />
                  {formatWaliKelasLabel(activeClass)},
                </p>
                <div style={{ height: '4cm' }} />
                <div className="min-h-[18px] flex items-end justify-center mb-1">
                  {wali?.nama ? (
                    <span className="inline-block font-normal text-slate-900 leading-tight border-b-[1.5px] border-slate-900 pb-[1px]">
                      {wali.nama}
                    </span>
                  ) : (
                    <span className="block w-40 border-b-[1.5px] border-slate-900" />
                  )}
                </div>
                <p className="text-[10px] font-mono text-slate-600 leading-tight min-h-[15px]">
                  {wali ? formatSignatureNipLabel(wali.statusPegawai, wali.nip) : '\u00A0'}
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
