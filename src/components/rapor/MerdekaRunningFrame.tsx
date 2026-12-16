import React from 'react';
import { SchoolProfile } from '../../types';
import { MerdekaRaporStudentModel } from '../../utils/merdekaRaporBuilder';

interface RunningHeaderProps {
  profile: SchoolProfile;
  model: MerdekaRaporStudentModel;
}

export const MerdekaRunningHeader: React.FC<RunningHeaderProps> = ({
  profile,
  model,
}) => {
  const schoolName = 'SD Negeri Rawa Badak Utara 21';
  const npsn = profile.npsn || '20100673';
  const displaySchool =
    profile.name && !profile.name.toLowerCase().includes('rawa badak utara 21')
      ? profile.name
      : schoolName;

  return (
    <div className="flex items-center justify-between border-b border-slate-300 pb-1 mb-1.5 text-[7.5pt] text-slate-600 leading-none select-none">
      <span className="font-semibold tracking-tight">
        {displaySchool} &middot; NPSN {npsn}
      </span>
      <span className="font-semibold text-slate-700">
        {model.student.nama} &middot; Kelas {model.rombelShort}
      </span>
    </div>
  );
};

interface RunningFooterProps {
  model: MerdekaRaporStudentModel;
  pageNumber: number;
  totalPages: number;
}

export const MerdekaRunningFooter: React.FC<RunningFooterProps> = ({
  model,
  pageNumber,
  totalPages,
}) => {
  return (
    <div className="mt-auto pt-2 border-t border-slate-300 flex items-center justify-between text-[7.5pt] text-slate-600 leading-none">
      <span>
        Rapor {model.student.nama} &middot; NISN {model.student.nisn || '-'} &middot;{' '}
        {model.academicYear} {model.semester}
      </span>
      <span className="font-bold text-slate-800 tabular-nums">
        Halaman {pageNumber} dari {totalPages}
      </span>
    </div>
  );
};
