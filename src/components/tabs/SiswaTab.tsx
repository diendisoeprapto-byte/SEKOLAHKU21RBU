import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  Users,
  UserPlus,
  FileDown,
  FileSpreadsheet,
  QrCode,
  Trash2,
  Printer,
  Upload,
  Edit,
  X,
  Save,
  CheckCircle2,
  Search,
  Filter,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  AlertTriangle,
  GraduationCap,
  Phone,
  ShieldAlert,
  Sparkles,
  MessageCircle,
  CreditCard,
} from 'lucide-react';
import { collection, doc, getDocs, writeBatch } from 'firebase/firestore';
import { db, formatFirebaseTechnicalError, guardReadOnlyFirestore, isFirestoreQuotaPaused, isQuotaExhaustedError, markFirestoreQuotaPaused, sanitizeForFirestore } from '../../utils/firebase';
import { Student, SchoolProfile, ReligionType, KEBUTUHAN_KHUSUS_OPTIONS, isSiswaInklusi } from '../../types';
import { getGradeNumberFromClass } from '../../data/classCurriculumData';
import { VerifikasiInklusiTab } from './VerifikasiInklusiTab';
import { MAPEL_LIST } from '../../data/defaultData';
import { getLocalTodayStr, getLocalTimeStr } from '../../utils/dateUtils';
import {
  downloadTemplateStudentsXLSX,
  exportStudentsToXLSX,
  parseImportStudentsXLSX,
  generateAccountUsername,
} from '../../utils/excel';
import { renderBarcodeToCanvas } from '../../utils/barcode';
import { compressQuestionImage } from '../../utils/imageUtils';
import { BarcodePrintModal } from '../BarcodePrintModal';
import {
  CLASSES_LIST,
  ACADEMIC_YEARS,
  isKelas6Class,
  AttendanceRecordItem,
  getStoredAttendance,
} from '../../utils/storage';
import { buildParentAttendanceWhatsAppLink } from '../../utils/attendanceNotifier';
import {
  saveStudentsToFirestoreBatch,
  upsertStudentsToFirestore,
  saveSingleStudentToFirestore,
  deleteStudentFromFirestore,
  deleteMultipleStudentsFromFirestore,
} from '../../utils/studentFirestore';
import {
  validateStudentsAgainstKelasConfig,
  applyAutoFixStudentClassDiscrepancies,
  StudentFlagSummary,
} from '../../utils/studentClassValidation';
import {
  extractImageFilesFromClipboard,
  extractImageFilesFromDataTransfer,
  useWindowImagePaste,
} from '../../utils/imageDropPaste';
import {
  StoredFaceProfile,
  extractFaceFromPhotoUrlWithThumbnail,
  getStoredFaceProfiles,
  isUsableRealPhotoUrl,
  resolveStudentDisplayPhoto,
  saveStoredFaceProfiles,
  subscribeFaceProfilesFromCloud,
} from '../../utils/faceRecognition';

interface SiswaTableRowProps {
  student: Student;
  studentFlag?: StudentFlagSummary;
  displayPhoto: string;
  hasFaceId: boolean;
  waProofUrl: string;
  availableClasses: string[];
  onOpenZoom: (url: string, title: string) => void;
  onClassChange: (id: string, targetClass: string) => void;
  onKebutuhanKhususChange: (id: string, targetKebutuhan: string) => void;
  onGraduate: (ids: string[]) => void;
  onEdit: (student: Student) => void;
  onDelete: (student: Student) => void;
  onShowToast: (msg: string, type?: 'success' | 'error') => void;
}

const SiswaTableRow = React.memo<SiswaTableRowProps>(
  ({
    student: s,
    studentFlag,
    displayPhoto,
    hasFaceId,
    waProofUrl,
    availableClasses,
    onOpenZoom,
    onClassChange,
    onKebutuhanKhususChange,
    onGraduate,
    onEdit,
    onDelete,
    onShowToast,
  }) => (
    <tr
      className={
        studentFlag
          ? studentFlag.highestSeverity === 'error'
            ? 'bg-rose-50/70 hover:bg-rose-50'
            : 'bg-amber-50/60 hover:bg-amber-50'
          : 'hover:bg-slate-50'
      }
    >
      <td className="p-3">
        <div className="flex items-center gap-2.5">
          <img
            src={displayPhoto}
            alt={s.nama}
            onClick={() => onOpenZoom(displayPhoto, s.nama)}
            title={hasFaceId ? 'Terhubung dengan Face ID' : s.nama}
            className="w-10 h-10 rounded-xl object-cover border border-slate-200 cursor-zoom-in shrink-0"
          />
          <div>
            <div className="font-bold text-slate-800 flex flex-wrap items-center gap-1.5">
              <span>{s.nama}</span>
              {hasFaceId && (
                <span
                  title="Foto terhubung dengan data Face ID Absensi"
                  className="inline-flex items-center px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-800 border border-indigo-200 text-[9px] font-black uppercase"
                >
                  Face ID ✓
                </span>
              )}
              {studentFlag && (
                <span
                  title={studentFlag.reasons.join(' | ')}
                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-black uppercase ${
                    studentFlag.highestSeverity === 'error'
                      ? 'bg-rose-600 text-white'
                      : 'bg-amber-500 text-white'
                  }`}
                >
                  <AlertTriangle className="w-2.5 h-2.5" /> Ter-Flag
                </span>
              )}
            </div>
            <div className="text-[11px] font-mono text-rose-700 font-bold">{s.barcodeId}</div>
            {studentFlag && (
              <div className="text-[10px] font-semibold text-rose-700 mt-0.5 max-w-[240px]">
                {studentFlag.reasons[0]}
              </div>
            )}
          </div>
        </div>
      </td>
      <td className="p-3">
        <div className="font-mono text-xs font-bold text-slate-800">
          NIS: {s.nis || s.nipd || '-'} • NISN: {s.nisn || '-'}
        </div>
        <div className="font-mono text-[11px] text-slate-500">NIK: {s.nik || '-'}</div>
      </td>
      <td className="p-3">
        <div className="font-bold text-slate-800">
          {s.jenisKelamin === 'P' ? 'Perempuan (P)' : 'Laki-Laki (L)'} • {s.agama}
        </div>
        <div className="text-[11px] text-slate-500">
          {s.tempatLahir || '-'}, {s.tanggalLahir || '-'}
        </div>
      </td>
      <td className="p-3 min-w-[225px] max-w-[260px]">
        {(() => {
          const currentVal = (s.kebutuhanKhusus || '').trim() || 'Tidak Ada (Reguler)';
          const isInklusi = isSiswaInklusi(currentVal);
          const options = (KEBUTUHAN_KHUSUS_OPTIONS as readonly string[]).includes(currentVal)
            ? KEBUTUHAN_KHUSUS_OPTIONS
            : ([currentVal, ...KEBUTUHAN_KHUSUS_OPTIONS] as const);
          return (
            <div className="space-y-1">
              <div className="flex items-center gap-1.5">
                <span
                  className={`inline-block px-1.5 py-0.5 rounded text-[9px] font-black uppercase ${
                    isInklusi
                      ? 'bg-amber-100 text-amber-900 border border-amber-300'
                      : 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                  }`}
                >
                  {isInklusi ? 'Inklusi / ABK' : 'Reguler'}
                </span>
              </div>
              <select
                value={currentVal}
                onChange={(e) => onKebutuhanKhususChange(s.id, e.target.value)}
                title="Pilih status Reguler atau Jenis Inklusi siswa ini"
                className={`w-full px-2 py-1 rounded-lg border text-[11px] font-bold cursor-pointer ${
                  isInklusi
                    ? 'border-amber-400 bg-amber-50 text-amber-950'
                    : 'border-slate-300 bg-white text-slate-700'
                }`}
              >
                {options.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            </div>
          );
        })()}
      </td>
      <td className="p-3 max-w-[210px]">
        <div className="text-xs text-slate-700 font-semibold truncate">
          Ayah: {s.namaAyah || '-'} | Ibu: {s.namaIbu || '-'}
        </div>
        <div className="mt-0.5 flex items-center gap-1 text-[11px] font-mono">
          <Phone className="w-3 h-3 text-emerald-600 shrink-0" />
          {s.noTelpOrtu ? (
            <span className="font-bold text-emerald-700">{s.noTelpOrtu}</span>
          ) : (
            <span className="text-slate-400 italic font-sans">No. WA Ortu belum diisi</span>
          )}
        </div>
        <div className="text-[11px] text-slate-500 truncate mt-0.5" title={s.alamat}>
          {s.alamat || '-'}
        </div>
      </td>
      <td className="p-3">
        <select
          value={s.kelas}
          onChange={(e) => onClassChange(s.id, e.target.value)}
          className="px-2 py-1 rounded-lg border border-slate-300 text-xs font-bold bg-white"
        >
          {availableClasses.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </td>
      <td className="p-3 font-mono text-xs">
        <div className="font-bold text-slate-700">{s.username}</div>
        <div className="text-slate-500">{s.password}</div>
      </td>
      <td className="p-3 text-right">
        <div className="flex items-center justify-end gap-1">
          {waProofUrl ? (
            <a
              href={waProofUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() =>
                onShowToast(
                  `Membuka WhatsApp konfirmasi kehadiran untuk ${s.nama} (${s.noTelpOrtu})`,
                  'success'
                )
              }
              className="px-2 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-extrabold inline-flex items-center gap-1 shadow-2xs transition whitespace-nowrap"
              title={`Kirim WhatsApp konfirmasi kehadiran ke orang tua (${s.noTelpOrtu})`}
            >
              <MessageCircle className="w-3.5 h-3.5" />
              <span>Kirim WA</span>
            </a>
          ) : (
            <button
              type="button"
              onClick={() => {
                onEdit({ ...s });
                onShowToast(
                  `No. Telpon / WA orang tua ${s.nama} belum diisi. Silakan lengkapi di form edit.`,
                  'error'
                );
              }}
              className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-amber-50 text-slate-500 hover:text-amber-700 border border-slate-200 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer transition whitespace-nowrap"
              title="No. Telpon / WA Orang Tua belum diisi — klik untuk mengisi"
            >
              <MessageCircle className="w-3.5 h-3.5" />
              <span>Kirim WA</span>
            </button>
          )}
          {isKelas6Class(s.kelas) && (
            <button
              type="button"
              onClick={() => onGraduate([s.id])}
              className="p-1.5 rounded-lg text-emerald-700 hover:bg-emerald-50 cursor-pointer"
              title="Luluskan Siswa Kelas 6 Ini ke Portal Alumni"
            >
              <GraduationCap className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            onClick={() => onEdit({ ...s })}
            className="p-1.5 rounded-lg text-sky-600 hover:bg-sky-50 cursor-pointer"
            title="Edit / Detail Siswa"
          >
            <Edit className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => onDelete(s)}
            className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 cursor-pointer"
            title="Hapus Siswa"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </td>
    </tr>
  )
);

export type StudentSortOption =
  | 'nama-asc'
  | 'nama-desc'
  | 'nisn-asc'
  | 'nisn-desc'
  | 'kelas-asc'
  | 'kelas-desc'
  | 'jk-asc'
  | 'jk-desc'
  | 'inklusi-desc';

interface Props {
  students: Student[];
  onSaveStudents: (students: Student[], skipCloudWrite?: boolean) => void;
  profile: SchoolProfile;
  activeClass: string;
  activeYear: string;
  activeSemester?: string;
  onSetActiveYear?: (year: string) => void;
  onSetActiveSemester?: (sem: string) => void;
  attendanceRecords?: Record<string, AttendanceRecordItem>;
  liveTodayStr?: string;
  showToast: (msg: string, type?: 'success' | 'error') => void;
  onOpenZoom: (url: string, title: string) => void;
  onSelectClass?: (kelas: string) => void;
  initialSubTab?: 'daftar' | 'inklusi';
  onOpenKartuPelajar?: () => void;
}

export const SiswaTab: React.FC<Props> = ({
  students,
  onSaveStudents,
  profile,
  activeClass,
  activeYear,
  activeSemester,
  onSetActiveYear,
  onSetActiveSemester,
  attendanceRecords,
  liveTodayStr,
  showToast,
  onOpenZoom,
  onSelectClass,
  initialSubTab = 'daftar',
  onOpenKartuPelajar,
}) => {
  const [activeSubTab, setActiveSubTab] = useState<'daftar' | 'inklusi'>(initialSubTab);

  const [isPromotionModalOpen, setIsPromotionModalOpen] = useState(false);
  const [isClassTransferModalOpen, setIsClassTransferModalOpen] = useState(false);
  const [isPromoting, setIsPromoting] = useState(false);

  const isSemester2 = (activeSemester || '').toLowerCase().includes('2') || activeSemester === 'Semester 2';

  const getNextAcademicYear = (yearStr: string): string => {
    const match = (yearStr || '').match(/(\d{4})\D+(\d{4})/);
    if (match) {
      const startY = parseInt(match[1], 10);
      const endY = parseInt(match[2], 10);
      return `${startY + 1}/${endY + 1}`;
    }
    return '2027/2028';
  };

  const getPromotedClass = (kelasName: string): string => {
    if (!kelasName) return kelasName;
    const gradeNum = getGradeNumberFromClass(kelasName);
    if (gradeNum >= 6) return kelasName;
    const nextGrade = gradeNum + 1;
    const replaced = kelasName.replace(/\b([1-5])\b/, String(nextGrade));
    if (replaced !== kelasName) return replaced;
    return kelasName.replace(/(\d+)/, String(nextGrade));
  };

  const handleProcessGradePromotion = async () => {
    if (!onSetActiveYear || !onSetActiveSemester) {
      showToast('Fungsi perpindahan tahun ajaran belum terhubung.', 'error');
      return;
    }
    const nextYear = getNextAcademicYear(activeYear);
    const nextSemester = 'Semester 1';

    try {
      setIsPromoting(true);
      const batch = writeBatch(db);
      const schoolNpsn = (profile?.npsn || 'DEFAULT_SCHOOL').trim();
      const updatedStudents = students.map((s) => {
        const gradeNum = getGradeNumberFromClass(s.kelas);
        if (gradeNum >= 6) {
          return s;
        }
        const promotedClass = getPromotedClass(s.kelas);
        const updated = {
          ...s,
          kelas: promotedClass,
          updatedAt: new Date().toISOString(),
        };
        const studentDocRef = doc(db, `schools/${schoolNpsn}/students`, s.id);
        batch.set(studentDocRef, sanitizeForFirestore(updated), { merge: true });
        return updated;
      });

      await batch.commit();
      onSaveStudents(updatedStudents, true);
      onSetActiveYear(nextYear);
      onSetActiveSemester(nextSemester);

      setIsPromotionModalOpen(false);
      showToast(`Berhasil menaikkan kelas siswa (1-5) ke tahun ajaran baru ${nextYear} Semester 1!`, 'success');
    } catch (err) {
      if (isQuotaExhaustedError(err)) markFirestoreQuotaPaused(err);
      console.error('Gagal proses kenaikan kelas:', err);
      showToast(`Gagal memproses kenaikan kelas: ${formatFirebaseTechnicalError(err).display}`, 'error');
    } finally {
      setIsPromoting(false);
    }
  };

  useEffect(() => {
    setActiveSubTab(initialSubTab);
  }, [initialSubTab]);

  const inklusiCount = useMemo(
    () => students.filter((s) => isSiswaInklusi(s.kebutuhanKhusus)).length,
    [students]
  );

  const [newNama, setNewNama] = useState('');
  const [newKelas, setNewKelas] = useState<string>(activeClass);
  const [newJk, setNewJk] = useState<'L' | 'P'>('L');
  const [newTempatLahir, setNewTempatLahir] = useState('Jakarta');
  const [newTanggalLahir, setNewTanggalLahir] = useState('2014-05-12');
  const [newNik, setNewNik] = useState('');
  const [newNis, setNewNis] = useState('');
  const [newNisn, setNewNisn] = useState('');
  const [newAgama, setNewAgama] = useState<ReligionType>('Islam');
  const [newKebutuhanKhusus, setNewKebutuhanKhusus] = useState<string>('Tidak Ada (Reguler)');
  const [newLearningStatus, setNewLearningStatus] = useState<'reguler' | 'inklusi'>('reguler');
  const [newNamaAyah, setNewNamaAyah] = useState('');
  const [newNamaIbu, setNewNamaIbu] = useState('');
  const [newNoTelpOrtu, setNewNoTelpOrtu] = useState('');
  const [newAlamat, setNewAlamat] = useState('');
  const [newUser, setNewUser] = useState('');
  const [newPass, setNewPass] = useState('123');
  const [newFoto, setNewFoto] = useState('https://images.unsplash.com/photo-1539571696357-5a69c17a67c6?w=150');

  // Loading state proses import
  const [isImporting, setIsImporting] = useState<boolean>(false);
  const [importStatusMessage, setImportStatusMessage] = useState<string>('');

  // Filter kelas, jenis inklusi, pencarian (debounced 250ms), paginasi (25 baris/halaman), auto-flag validasi kelas & pengurutan siswa
  const [selectedFilterClass, setSelectedFilterClass] = useState<string>(activeClass);
  const [selectedInklusiFilter, setSelectedInklusiFilter] = useState<string>('SEMUA');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [debouncedSearchQuery, setDebouncedSearchQuery] = useState<string>('');
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [sortBy, setSortBy] = useState<StudentSortOption>('nama-asc');
  const [onlyShowFlagged, setOnlyShowFlagged] = useState<boolean>(false);
  const [isAutoFixingClasses, setIsAutoFixingClasses] = useState<boolean>(false);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearchQuery(searchQuery);
      setCurrentPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [searchQuery]);

  // State konfirmasi hapus (menghindari window.confirm yang diblokir iframe)
  const [deletingStudent, setDeletingStudent] = useState<Student | null>(null);
  const [isBulkDeleteOpen, setIsBulkDeleteOpen] = useState<boolean>(false);
  const [isDeleting, setIsDeleting] = useState<boolean>(false);
  const [isBatchPrintOpen, setIsBatchPrintOpen] = useState<boolean>(false);

  // State Modal Kelulusan Kelas 6 (Luluskan -> Arsip ke Portal Alumni)
  const [isGraduateModalOpen, setIsGraduateModalOpen] = useState<boolean>(false);
  const [gradLoading, setGradLoading] = useState<boolean>(false);
  const [isGraduating, setIsGraduating] = useState<boolean>(false);
  const [gradSelectedIds, setGradSelectedIds] = useState<Set<string>>(new Set());
  const [gradFilterClass, setGradFilterClass] = useState<string>('SEMUA');
  const [gradSearch, setGradSearch] = useState<string>('');
  const [gradTahunLulus, setGradTahunLulus] = useState<string>(activeYear || '2026/2027');
  const [gradTanggalLulus, setGradTanggalLulus] = useState<string>(() => getLocalTodayStr());
  const [gradRemoveFromActive, setGradRemoveFromActive] = useState<boolean>(true);
  const [gradAsajByKey, setGradAsajByKey] = useState<Record<string, any>>({});
  const [gradExistingAlumniMap, setGradExistingAlumniMap] = useState<Record<string, any>>({});

  // Sinkronkan filter dengan activeClass jika berubah dari global header
  useEffect(() => {
    if (selectedFilterClass !== 'SEMUA') {
      setSelectedFilterClass(activeClass);
    }
    setNewKelas(activeClass);
  }, [activeClass]);

  const allAvailableClasses = useMemo(
    () =>
      Array.from(
        new Set([...CLASSES_LIST, ...students.map((s) => s.kelas).filter(Boolean)])
      ).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })),
    [students]
  );

  // Hitung jumlah siswa & pemetaan inklusi/reguler per kelas untuk semua rombel
  const classStudentCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    allAvailableClasses.forEach((c) => {
      counts[c] = 0;
    });
    students.forEach((s) => {
      if (counts[s.kelas] !== undefined) {
        counts[s.kelas]++;
      } else if (s.kelas) {
        counts[s.kelas] = 1;
      }
    });
    return counts;
  }, [students, allAvailableClasses]);

  const classInklusiBreakdown = useMemo(() => {
    return allAvailableClasses.map((cls) => {
      const list = students.filter((s) => s.kelas === cls);
      const inc = list.filter((s) => isSiswaInklusi(s.kebutuhanKhusus)).length;
      return {
        kelas: cls,
        total: list.length,
        inklusi: inc,
        reguler: list.length - inc,
      };
    });
  }, [allAvailableClasses, students]);

  // Edit modal state
  const [editingStudent, setEditingStudent] = useState<Student | null>(null);
  const [dragPhotoTarget, setDragPhotoTarget] = useState<'new' | 'edit' | null>(null);
  const [faceProfiles, setFaceProfiles] = useState<Record<string, StoredFaceProfile>>(() =>
    getStoredFaceProfiles()
  );

  useEffect(() => {
    const syncFaces = () => setFaceProfiles(getStoredFaceProfiles());
    window.addEventListener('sekolahku-face-profiles-updated', syncFaces);
    const unsub = subscribeFaceProfilesFromCloud((merged) => setFaceProfiles(merged));
    return () => {
      window.removeEventListener('sekolahku-face-profiles-updated', syncFaces);
      unsub();
    };
  }, []);

  const syncProfilePhotoToFaceId = async (student: Student) => {
    if (!isUsableRealPhotoUrl(student.fotoUrl)) return;
    try {
      const extracted = await extractFaceFromPhotoUrlWithThumbnail(student.fotoUrl);
      if (!extracted) return;
      const current = getStoredFaceProfiles();
      const updated: Record<string, StoredFaceProfile> = {
        ...current,
        [student.id]: {
          studentId: student.id,
          descriptor: extracted.descriptor,
          sampleCount: 1,
          source: 'photo',
          updatedAt: new Date().toISOString(),
          thumbnailDataUrl: extracted.thumbnailDataUrl || current[student.id]?.thumbnailDataUrl,
        },
      };
      setFaceProfiles(updated);
      saveStoredFaceProfiles(updated);
    } catch {
      // Background Face ID indexing failure must never block student save
    }
  };

  const fileInputRef = useRef<HTMLInputElement>(null);
  const newPhotoInputRef = useRef<HTMLInputElement>(null);
  const editPhotoInputRef = useRef<HTMLInputElement>(null);

  const todayDateStr = liveTodayStr || getLocalTodayStr();
  const resolvedAttendanceMap = useMemo(
    () => attendanceRecords || getStoredAttendance(),
    [attendanceRecords]
  );

  // Validasi otomatis keselarasan array students terhadap konfigurasi kelas resmi
  const classValidationReport = useMemo(
    () =>
      validateStudentsAgainstKelasConfig(students, {
        allowedClasses: CLASSES_LIST,
      }),
    [students]
  );

  const handleAutoFixFlaggedClasses = async () => {
    const { updatedStudents, fixedCount } = applyAutoFixStudentClassDiscrepancies(
      students,
      classValidationReport
    );
    if (fixedCount === 0) {
      showToast(
        'Ketidaksesuaian yang ter-flag memerlukan peninjauan manual (mis. duplikasi identitas lintas kelas).',
        'error'
      );
      return;
    }
    setIsAutoFixingClasses(true);
    try {
      await saveStudentsToFirestoreBatch(updatedStudents);
      onSaveStudents(updatedStudents, true);
      showToast(
        `Berhasil memperbaiki & menyinkronkan ${fixedCount} data kelas/barcode siswa ke Firestore!`,
        'success'
      );
    } catch (err: any) {
      showToast(`Gagal menyimpan perbaikan otomatis: ${formatFirebaseTechnicalError(err).display}`, 'error');
    } finally {
      setIsAutoFixingClasses(false);
    }
  };

  const filteredStudents = useMemo(() => {
    const filtered = students.filter((s) => {
      if (onlyShowFlagged && !classValidationReport.flaggedStudentMap[s.id]) {
        return false;
      }
      const matchesClass = selectedFilterClass === 'SEMUA' ? true : s.kelas === selectedFilterClass;
      if (!matchesClass) return false;
      const isInc = isSiswaInklusi(s.kebutuhanKhusus);
      const kebLabel = (s.kebutuhanKhusus || '').trim() || 'Tidak Ada (Reguler)';
      if (selectedInklusiFilter === 'INKLUSI' && !isInc) return false;
      if (selectedInklusiFilter === 'REGULER' && isInc) return false;
      if (
        selectedInklusiFilter !== 'SEMUA' &&
        selectedInklusiFilter !== 'INKLUSI' &&
        selectedInklusiFilter !== 'REGULER' &&
        kebLabel !== selectedInklusiFilter
      ) {
        return false;
      }
      if (!debouncedSearchQuery.trim()) return true;
      const q = debouncedSearchQuery.toLowerCase().trim();
      return (
        s.nama.toLowerCase().includes(q) ||
        (s.nis && s.nis.toLowerCase().includes(q)) ||
        (s.nipd && s.nipd.toLowerCase().includes(q)) ||
        s.nisn.toLowerCase().includes(q) ||
        (s.nik && s.nik.toLowerCase().includes(q)) ||
        (s.noTelpOrtu && s.noTelpOrtu.toLowerCase().includes(q)) ||
        kebLabel.toLowerCase().includes(q) ||
        s.barcodeId.toLowerCase().includes(q) ||
        s.kelas.toLowerCase().includes(q)
      );
    });

    return [...filtered].sort((a, b) => {
      const compareName = () =>
        (a.nama || '').localeCompare(b.nama || '', 'id', { sensitivity: 'base' });

      switch (sortBy) {
        case 'nama-desc':
          return (b.nama || '').localeCompare(a.nama || '', 'id', { sensitivity: 'base' });
        case 'nisn-asc': {
          const cmp = (a.nisn || '').localeCompare(b.nisn || '', undefined, { numeric: true });
          return cmp !== 0 ? cmp : compareName();
        }
        case 'nisn-desc': {
          const cmp = (b.nisn || '').localeCompare(a.nisn || '', undefined, { numeric: true });
          return cmp !== 0 ? cmp : compareName();
        }
        case 'kelas-asc': {
          const cmp = (a.kelas || '').localeCompare(b.kelas || '', undefined, { numeric: true });
          return cmp !== 0 ? cmp : compareName();
        }
        case 'kelas-desc': {
          const cmp = (b.kelas || '').localeCompare(a.kelas || '', undefined, { numeric: true });
          return cmp !== 0 ? cmp : compareName();
        }
        case 'jk-asc': {
          const cmp = (a.jenisKelamin || 'L').localeCompare(b.jenisKelamin || 'L');
          return cmp !== 0 ? cmp : compareName();
        }
        case 'jk-desc': {
          const cmp = (b.jenisKelamin || 'L').localeCompare(a.jenisKelamin || 'L');
          return cmp !== 0 ? cmp : compareName();
        }
        case 'inklusi-desc': {
          const aInklusi = isSiswaInklusi(a.kebutuhanKhusus) ? 1 : 0;
          const bInklusi = isSiswaInklusi(b.kebutuhanKhusus) ? 1 : 0;
          if (bInklusi !== aInklusi) return bInklusi - aInklusi;
          return compareName();
        }
        case 'nama-asc':
        default:
          return compareName();
      }
    });
  }, [students, selectedFilterClass, selectedInklusiFilter, debouncedSearchQuery, sortBy, onlyShowFlagged, classValidationReport]);

  const SISWA_PAGE_SIZE = 25;
  const totalStudentPages = Math.max(1, Math.ceil(filteredStudents.length / SISWA_PAGE_SIZE));
  const safeStudentPage = Math.min(currentPage, totalStudentPages);
  const paginatedStudents = useMemo(() => {
    const start = (safeStudentPage - 1) * SISWA_PAGE_SIZE;
    return filteredStudents.slice(start, start + SISWA_PAGE_SIZE);
  }, [filteredStudents, safeStudentPage]);

  const handleToggleColumnSort = (col: 'nama' | 'nisn' | 'jk' | 'kelas') => {
    setSortBy((prev) => {
      if (col === 'nama') return prev === 'nama-asc' ? 'nama-desc' : 'nama-asc';
      if (col === 'nisn') return prev === 'nisn-asc' ? 'nisn-desc' : 'nisn-asc';
      if (col === 'jk') return prev === 'jk-asc' ? 'jk-desc' : 'jk-asc';
      if (col === 'kelas') return prev === 'kelas-asc' ? 'kelas-desc' : 'kelas-asc';
      return 'nama-asc';
    });
  };

  // Daftar siswa Kelas 6 untuk menu Luluskan
  const grade6Students = useMemo(
    () =>
      students
        .filter((s) => isKelas6Class(s.kelas))
        .sort((a, b) => (a.nama || '').localeCompare(b.nama || '', 'id', { sensitivity: 'base' })),
    [students]
  );

  const grade6Classes = useMemo(
    () =>
      Array.from(new Set(grade6Students.map((s) => s.kelas).filter(Boolean))).sort((a, b) =>
        a.localeCompare(b, 'id', { numeric: true })
      ),
    [grade6Students]
  );

  const visibleGradCandidates = useMemo(() => {
    const q = gradSearch.trim().toLowerCase();
    return grade6Students.filter((s) => {
      if (gradFilterClass !== 'SEMUA' && s.kelas !== gradFilterClass) return false;
      if (!q) return true;
      return (
        (s.nama || '').toLowerCase().includes(q) ||
        (s.nisn || '').toLowerCase().includes(q) ||
        (s.kelas || '').toLowerCase().includes(q)
      );
    });
  }, [grade6Students, gradFilterClass, gradSearch]);

  const handleOpenGraduateModal = async (preselectedIds?: string[]) => {
    if (grade6Students.length === 0) {
      showToast('Belum ada peserta didik Kelas 6 yang terdaftar.', 'error');
      return;
    }

    const initialClassFilter =
      preselectedIds && preselectedIds.length === 1
        ? 'SEMUA'
        : isKelas6Class(selectedFilterClass)
        ? selectedFilterClass
        : 'SEMUA';

    setGradFilterClass(initialClassFilter);
    setGradSearch('');
    setGradTahunLulus(activeYear || '2026/2027');
    setGradTanggalLulus(getLocalTodayStr());
    setIsGraduateModalOpen(true);
    setGradLoading(true);

    try {
      const asajMap: Record<string, any> = {};
      try {
        const snapAsaj = await getDocs(collection(db, 'nilai_asaj'));
        snapAsaj.forEach((d) => {
          const data = d.data();
          asajMap[d.id] = { ...data, studentId: d.id };
          if (data?.nisn) asajMap[`nisn_${String(data.nisn).trim()}`] = { ...data, studentId: d.id };
        });
      } catch {}
      try {
        const localRaw = localStorage.getItem('sekolahku_asaj_nilai_v1');
        if (localRaw) {
          Object.values(JSON.parse(localRaw)).forEach((r: any) => {
            if (r?.studentId && !asajMap[r.studentId]) {
              asajMap[r.studentId] = r;
              if (r?.nisn) asajMap[`nisn_${String(r.nisn).trim()}`] = r;
            }
          });
        }
      } catch {}

      const existingAlumni: Record<string, any> = {};
      try {
        const snapAlu = await getDocs(collection(db, 'alumni'));
        snapAlu.forEach((d) => {
          const data = d.data();
          existingAlumni[d.id] = data;
          if (data?.sourceStudentId) existingAlumni[`src_${data.sourceStudentId}`] = data;
          if (data?.biodata?.nisn) existingAlumni[`nisn_${String(data.biodata.nisn).trim()}`] = data;
        });
      } catch {}

      setGradAsajByKey(asajMap);
      setGradExistingAlumniMap(existingAlumni);

      if (preselectedIds && preselectedIds.length > 0) {
        setGradSelectedIds(new Set(preselectedIds));
      } else {
        const defaults = grade6Students
          .filter((s) => (initialClassFilter === 'SEMUA' ? true : s.kelas === initialClassFilter))
          .map((s) => s.id);
        setGradSelectedIds(new Set(defaults));
      }
    } finally {
      setGradLoading(false);
    }
  };

  const handleConfirmGraduate = async () => {
    guardReadOnlyFirestore('Luluskan Siswa Kelas 6');
    const selectedStudents = grade6Students.filter((s) => gradSelectedIds.has(s.id));
    if (selectedStudents.length === 0) {
      showToast('Pilih minimal 1 siswa Kelas 6 untuk diluluskan.', 'error');
      return;
    }
    if (isFirestoreQuotaPaused()) {
      showToast('Kuota tulis harian Firestore sedang habis. Proses kelulusan ke Cloud dijeda sementara.', 'error');
      return;
    }

    setIsGraduating(true);
    try {
      const nowIso = new Date().toISOString();
      const CHUNK_SIZE = 350;

      for (let i = 0; i < selectedStudents.length; i += CHUNK_SIZE) {
        const chunk = selectedStudents.slice(i, i + CHUNK_SIZE);
        const batch = writeBatch(db);

        chunk.forEach((s) => {
          const docId = s.nisn
            ? `alu_${String(s.nisn).replace(/[^a-zA-Z0-9_-]/g, '')}`
            : `alu_${String(s.id).replace(/[^a-zA-Z0-9_-]/g, '')}`;
          const existing =
            gradExistingAlumniMap[docId] ||
            gradExistingAlumniMap[`src_${s.id}`] ||
            (s.nisn ? gradExistingAlumniMap[`nisn_${s.nisn.trim()}`] : null) ||
            null;
          const a =
            gradAsajByKey[s.id] ||
            (s.nisn ? gradAsajByKey[`nisn_${s.nisn.trim()}`] : null) ||
            {};

          const semMap = a.raporSemesterMapel || {};
          const asajPerMapel: Record<string, number> = {};
          const nilaiIjazah: Record<string, number> = { ...(a.mapelScores || {}) };

          MAPEL_LIST.forEach((m) => {
            const tVal = Number(a.asajTertulisMapel?.[m] ?? a.nilaiTertulis ?? 0);
            const pVal = Number(a.asajPraktikMapel?.[m] ?? a.nilaiPraktik ?? 0);
            if (tVal > 0 || pVal > 0) {
              asajPerMapel[m] = Math.round(((tVal + pVal) / 2) * 100) / 100;
            } else if (Number(a.nilaiAsaj) > 0) {
              asajPerMapel[m] = Number(a.nilaiAsaj);
            }
          });

          const payload = {
            id: docId,
            biodata: {
              nama: s.nama || a.nama || '-',
              nis: s.nis || s.nipd || s.barcodeId || '',
              nisn: s.nisn || a.nisn || '',
              nik: s.nik || '',
              jenisKelamin: s.jenisKelamin === 'P' ? 'P' : 'L',
              tempatLahir: s.tempatLahir || 'Jakarta',
              tanggalLahir: s.tanggalLahir || '',
              agama: s.agama || 'Islam',
              alamat: s.alamat || '',
              namaAyah: s.namaAyah || '',
              namaIbu: s.namaIbu || '',
              namaWali: existing?.biodata?.namaWali || '',
              rombelAsal: s.kelas || a.kelas || 'Kelas 6A',
              fotoUrl: s.fotoUrl || existing?.biodata?.fotoUrl || '',
            },
            kelulusan: {
              tahunLulus: gradTahunLulus.trim() || activeYear || '2026/2027',
              noIjazah: a.noIjazah || existing?.kelulusan?.noIjazah || '',
              noSKL: a.noSkl || existing?.kelulusan?.noSKL || '',
              tanggalLulus: gradTanggalLulus || getLocalTodayStr(),
              smpTujuan: existing?.kelulusan?.smpTujuan || '',
              statusKelulusan: 'LULUS' as const,
              nilaiAsaj: Number(a.nilaiAsaj || existing?.kelulusan?.nilaiAsaj || 0),
              nilaiAkhirIjazah: Number(a.nilaiAkhir || existing?.kelulusan?.nilaiAkhirIjazah || 0),
            },
            riwayatNilai: {
              sem1: existing?.riwayatNilai?.sem1 || {},
              sem2: existing?.riwayatNilai?.sem2 || {},
              sem3: existing?.riwayatNilai?.sem3 || {},
              sem4: existing?.riwayatNilai?.sem4 || {},
              sem5: existing?.riwayatNilai?.sem5 || {},
              sem6: existing?.riwayatNilai?.sem6 || {},
              sem7: semMap.k4s1 || existing?.riwayatNilai?.sem7 || {},
              sem8: semMap.k4s2 || existing?.riwayatNilai?.sem8 || {},
              sem9: semMap.k5s1 || existing?.riwayatNilai?.sem9 || {},
              sem10: semMap.k5s2 || existing?.riwayatNilai?.sem10 || {},
              sem11: semMap.k6s1 || existing?.riwayatNilai?.sem11 || {},
              sem12: semMap.k6s2 || existing?.riwayatNilai?.sem12 || {},
              asajPerMapel,
              nilaiIjazah,
              rataRataIjazah: Number(a.nilaiAkhir || existing?.riwayatNilai?.rataRataIjazah || 0),
            },
            dokumen: existing?.dokumen || {
              raporSemester1: '',
              raporSemester2: '',
              raporSemester3: '',
              raporSemester4: '',
              raporSemester5: '',
              raporSemester6: '',
              raporSemester7: '',
              raporSemester8: '',
              raporSemester9: '',
              raporSemester10: '',
              raporSemester11: '',
              raporSemester12: '',
              ijazahDepan: '',
              ijazahBelakang: '',
              skl: '',
            },
            sourceStudentId: s.id,
            migratedAt: existing?.migratedAt || nowIso,
            updatedAt: nowIso,
          };

          batch.set(doc(db, 'alumni', docId), sanitizeForFirestore(payload), { merge: true });
        });

        await batch.commit();
      }

      if (gradRemoveFromActive) {
        const graduatedIds = selectedStudents.map((s) => s.id);
        const graduatedIdSet = new Set(graduatedIds);
        const remainingStudents = students.filter((s) => !graduatedIdSet.has(s.id));
        await deleteMultipleStudentsFromFirestore(graduatedIds, remainingStudents);
        onSaveStudents(remainingStudents, true);
      }

      setIsGraduateModalOpen(false);
      showToast(
        gradRemoveFromActive
          ? `Berhasil meluluskan ${selectedStudents.length} siswa Kelas 6, mengarsipkan ke Portal Alumni, dan memperbarui daftar siswa aktif!`
          : `Berhasil mengarsipkan ${selectedStudents.length} lulusan Kelas 6 ke Portal Alumni!`,
        'success'
      );
    } catch (err) {
      if (isQuotaExhaustedError(err)) markFirestoreQuotaPaused(err);
      console.error('Gagal meluluskan siswa Kelas 6:', err);
      showToast(`Gagal memproses kelulusan ke Firestore: ${formatFirebaseTechnicalError(err).display}`, 'error');
    } finally {
      setIsGraduating(false);
    }
  };

  const handleImportStudents = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsImporting(true);
    setImportStatusMessage('Membaca dan memverifikasi berkas...');

    try {
      const defaultTargetClass = selectedFilterClass !== 'SEMUA' ? selectedFilterClass : activeClass;
      const {
        affectedStudents,
        mergedStudents,
        count,
        updatedCount,
        insertedCount,
        importedClasses,
      } = await parseImportStudentsXLSX(
        file,
        students,
        defaultTargetClass,
        activeYear
      );

      if (count === 0) {
        setIsImporting(false);
        showToast('File Excel tidak memuat data siswa yang valid. Pastikan terdapat kolom Nama Siswa!', 'error');
        return;
      }

      setImportStatusMessage(
        `Menyinkronkan ${affectedStudents.length} murid (${updatedCount} ditimpa, ${insertedCount} baru) ke Firebase Firestore...`
      );

      await upsertStudentsToFirestore(affectedStudents, mergedStudents, 'admin');

      // Perbarui state aplikasi tanpa memicu writeBatch ganda
      onSaveStudents(mergedStudents, true);

      // Auto-switch filter agar data siswa yang baru diimpor langsung terlihat
      if (importedClasses.length === 1) {
        setSelectedFilterClass(importedClasses[0]);
        if (onSelectClass) onSelectClass(importedClasses[0]);
      } else if (importedClasses.length > 1) {
        setSelectedFilterClass('SEMUA');
      }

      const classLabel = importedClasses.length > 0 ? ` (${importedClasses.join(', ')})` : '';
      showToast(
        `Impor selesai: ${updatedCount} data murid diperbarui/ditimpa, ${insertedCount} murid baru ditambahkan, 0 duplikat${classLabel}.`,
        'success'
      );
    } catch (err: any) {
      console.error('Gagal mengimpor siswa ke Firestore:', err);
      showToast(`Gagal menyimpan data siswa ke Firestore: ${formatFirebaseTechnicalError(err).display}`, 'error');
    } finally {
      setIsImporting(false);
      setImportStatusMessage('');
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
      if (e.target) {
        e.target.value = '';
      }
    }
  };

  const processStudentPhotoFile = async (file: File, isEdit = false) => {
    if (!file.type.startsWith('image/') && !/\.(png|jpe?g|webp|gif|bmp|avif)$/i.test(file.name)) {
      showToast('File harus berupa gambar (PNG, JPG, WEBP, dll.)!', 'error');
      return;
    }
    try {
      const resultUrl = await compressQuestionImage(file, {
        maxWidth: 480,
        maxHeight: 600,
        quality: 0.85,
        skipThresholdBytes: 60 * 1024,
      });
      if (isEdit) {
        setEditingStudent((prev) => (prev ? { ...prev, fotoUrl: resultUrl } : prev));
      } else {
        setNewFoto(resultUrl);
      }
      showToast('Foto siswa berhasil dimuat & disesuaikan!', 'success');
    } catch {
      const reader = new FileReader();
      reader.onload = () => {
        const fallbackUrl = reader.result as string;
        if (isEdit) {
          setEditingStudent((prev) => (prev ? { ...prev, fotoUrl: fallbackUrl } : prev));
        } else {
          setNewFoto(fallbackUrl);
        }
        showToast('Foto siswa berhasil dimuat!', 'success');
      };
      reader.readAsDataURL(file);
    }
  };

  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>, isEdit = false) => {
    const file = e.target.files?.[0];
    if (file) {
      processStudentPhotoFile(file, isEdit);
    }
    if (e.target) {
      e.target.value = '';
    }
  };

  useWindowImagePaste({
    enabled: activeSubTab === 'daftar',
    onImageFiles: (files) => {
      if (files[0]) {
        processStudentPhotoFile(files[0], Boolean(editingStudent));
      }
    },
  });

  const handleAddStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedNama = newNama.trim();
    const trimmedNis = newNis.trim();
    const trimmedNisn = newNisn.trim();
    const trimmedNik = newNik.trim();
    if (!trimmedNama || !trimmedNisn) {
      showToast('Harap lengkapi nama dan NISN siswa!', 'error');
      return;
    }

    const targetKelas = newKelas || activeClass;
    const nextNum = String(students.length + 1).padStart(3, '0');
    const classCode = targetKelas.replace(/\s+/g, '');
    const barcodeId = `RBU21-${classCode}-${nextNum}`;

    const existingUsernames = new Set<string>(students.map((s) => s.username.toLowerCase()));
    const finalUsername = newUser.trim() || generateAccountUsername(trimmedNama, trimmedNis || trimmedNisn, existingUsernames);
    const finalPassword = newPass.trim() || '123';
    const resolvedKeb = (newKebutuhanKhusus || '').trim() || 'Tidak Ada (Reguler)';
    const resolvedLearningStatus: 'reguler' | 'inklusi' =
      isSiswaInklusi(resolvedKeb) || newLearningStatus === 'inklusi' ? 'inklusi' : 'reguler';

    const newStudent: Student = {
      id: `std_${Date.now()}`,
      barcodeId,
      nama: trimmedNama,
      jenisKelamin: newJk,
      tempatLahir: newTempatLahir.trim() || 'Jakarta',
      tanggalLahir: newTanggalLahir || '2014-01-01',
      nik: trimmedNik || `317201${Date.now().toString().slice(-10)}`,
      nis: trimmedNis,
      nipd: trimmedNis,
      nisn: trimmedNisn,
      kebutuhanKhusus:
        resolvedLearningStatus === 'inklusi'
          ? isSiswaInklusi(resolvedKeb)
            ? resolvedKeb
            : 'Tunagrahita (Hambatan intelektual)'
          : 'Tidak Ada (Reguler)',
      learningStatus: resolvedLearningStatus,
      namaAyah: newNamaAyah.trim() || '-',
      namaIbu: newNamaIbu.trim() || '-',
      noTelpOrtu: newNoTelpOrtu.trim(),
      alamat: newAlamat.trim() || 'Jakarta Utara',
      agama: newAgama,
      kelas: targetKelas,
      tahunPelajaran: activeYear,
      username: finalUsername,
      password: finalPassword,
      fotoUrl: newFoto,
    };

    try {
      const updatedList = [...students, newStudent];
      await saveSingleStudentToFirestore(newStudent, updatedList);
      onSaveStudents(updatedList, true);
      void syncProfilePhotoToFaceId(newStudent);
      showToast(`Peserta didik ${trimmedNama} berhasil disimpan ke database Firestore! Akun: ${finalUsername}`, 'success');
      setNewNama('');
      setNewNik('');
      setNewNis('');
      setNewNisn('');
      setNewNamaAyah('');
      setNewNamaIbu('');
      setNewNoTelpOrtu('');
      setNewAlamat('');
      setNewUser('');
      setNewPass('123');
      setNewLearningStatus('reguler');
      setNewKebutuhanKhusus('Tidak Ada (Reguler)');
    } catch (err: any) {
      showToast(`Gagal menyimpan siswa ke Firestore: ${formatFirebaseTechnicalError(err).display}`, 'error');
    }
  };

  const handleUpdateStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingStudent) return;

    const trimmedNis = (editingStudent.nis || '').trim();
    const rawKeb = (editingStudent.kebutuhanKhusus || '').trim() || 'Tidak Ada (Reguler)';
    const isEditInklusi = isSiswaInklusi(rawKeb) || editingStudent.learningStatus === 'inklusi';
    const finalKeb = isEditInklusi
      ? isSiswaInklusi(rawKeb)
        ? rawKeb
        : 'Tunagrahita (Hambatan intelektual)'
      : 'Tidak Ada (Reguler)';
    const normalizedStudent: Student = {
      ...editingStudent,
      nama: editingStudent.nama.trim(),
      nis: trimmedNis,
      nipd: trimmedNis || editingStudent.nipd || '',
      nisn: (editingStudent.nisn || '').trim(),
      nik: (editingStudent.nik || '').trim(),
      kebutuhanKhusus: finalKeb,
      learningStatus: isEditInklusi ? 'inklusi' : 'reguler',
      inclusionNote: isEditInklusi ? finalKeb : '',
    };

    try {
      const previousStudent = students.find((s) => s.id === normalizedStudent.id);
      const photoChanged = previousStudent?.fotoUrl !== normalizedStudent.fotoUrl;
      const updated = students.map((s) => (s.id === normalizedStudent.id ? normalizedStudent : s));
      await saveSingleStudentToFirestore(normalizedStudent, updated);
      onSaveStudents(updated, true);
      if (photoChanged || !faceProfiles[normalizedStudent.id]) {
        void syncProfilePhotoToFaceId(normalizedStudent);
      }
      showToast(`Data peserta didik ${normalizedStudent.nama} berhasil diperbarui di database!`, 'success');
      setEditingStudent(null);
    } catch (err: any) {
      showToast(`Gagal memperbarui data siswa di Firestore: ${formatFirebaseTechnicalError(err).display}`, 'error');
    }
  };

  const confirmDeleteSingleStudent = async () => {
    if (!deletingStudent) return;
    setIsDeleting(true);
    const targetId = deletingStudent.id;
    const targetName = deletingStudent.nama;

    try {
      const remaining = students.filter((s) => s.id !== targetId);
      await deleteStudentFromFirestore(targetId, remaining);
      onSaveStudents(remaining, true);
      showToast(`Peserta didik ${targetName} berhasil dihapus permanen dari Firestore`, 'success');
      setDeletingStudent(null);
    } catch (err: any) {
      console.error('Gagal menghapus siswa:', err);
      showToast(`Gagal menghapus siswa di Firestore: ${formatFirebaseTechnicalError(err).display}`, 'error');
    } finally {
      setIsDeleting(false);
    }
  };

  const confirmDeleteBulkStudents = async () => {
    if (filteredStudents.length === 0) return;
    setIsDeleting(true);

    try {
      const idsToDelete = new Set(filteredStudents.map((s) => s.id));
      const remaining = students.filter((s) => !idsToDelete.has(s.id));
      await deleteMultipleStudentsFromFirestore(Array.from(idsToDelete), remaining);
      onSaveStudents(remaining, true);
      showToast(
        `${idsToDelete.size} data peserta didik berhasil dihapus permanen dari Firestore`,
        'success'
      );
      setIsBulkDeleteOpen(false);
    } catch (err: any) {
      console.error('Gagal menghapus massal siswa:', err);
      showToast(`Gagal menghapus massal siswa di Firestore: ${formatFirebaseTechnicalError(err).display}`, 'error');
    } finally {
      setIsDeleting(false);
    }
  };

  const handleClassChange = async (id: string, targetClass: string) => {
    const targetStudent = students.find((s) => s.id === id);
    if (!targetStudent) return;
    const updatedStudent = { ...targetStudent, kelas: targetClass };

    try {
      const updated = students.map((s) => (s.id === id ? updatedStudent : s));
      await saveSingleStudentToFirestore(updatedStudent, updated);
      onSaveStudents(updated, true);
      showToast(`Berhasil memindahkan ${targetStudent.nama} ke ${targetClass}`, 'success');
    } catch (err: any) {
      showToast(`Gagal memindahkan kelas di Firestore: ${formatFirebaseTechnicalError(err).display}`, 'error');
    }
  };

  const handleKebutuhanKhususChange = async (id: string, targetKebutuhan: string) => {
    const targetStudent = students.find((s) => s.id === id);
    if (!targetStudent) return;
    const normalizedKeb = targetKebutuhan.trim() || 'Tidak Ada (Reguler)';
    const isInc = isSiswaInklusi(normalizedKeb);
    const updatedStudent: Student = {
      ...targetStudent,
      kebutuhanKhusus: normalizedKeb,
      learningStatus: isInc ? 'inklusi' : 'reguler',
      inclusionNote: isInc ? normalizedKeb : '',
    };

    try {
      const updated = students.map((s) => (s.id === id ? updatedStudent : s));
      await saveSingleStudentToFirestore(updatedStudent, updated);
      onSaveStudents(updated, true);
      showToast(
        isInc
          ? `${targetStudent.nama} (${targetStudent.kelas}) dipetakan sebagai Inklusi: ${normalizedKeb}`
          : `${targetStudent.nama} (${targetStudent.kelas}) dipetakan sebagai Reguler (Non-ABK)`,
        'success'
      );
    } catch (err: any) {
      showToast(`Gagal memperbarui jenis inklusi di Firestore: ${formatFirebaseTechnicalError(err).display}`, 'error');
    }
  };

  const handleYearChange = async (id: string, targetYear: string) => {
    const targetStudent = students.find((s) => s.id === id);
    if (!targetStudent) return;
    const updatedStudent = { ...targetStudent, tahunPelajaran: targetYear };

    try {
      const updated = students.map((s) => (s.id === id ? updatedStudent : s));
      await saveSingleStudentToFirestore(updatedStudent, updated);
      onSaveStudents(updated, true);
      showToast(`Berhasil memperbarui tahun pelajaran ${targetStudent.nama}`, 'success');
    } catch (err: any) {
      showToast(`Gagal memperbarui tahun pelajaran di Firestore: ${formatFirebaseTechnicalError(err).display}`, 'error');
    }
  };

  // Render barcode into canvas elements after mount
  useEffect(() => {
    filteredStudents.forEach((s) => {
      const canvas = document.getElementById(`barcode_canvas_${s.id}`) as HTMLCanvasElement;
      if (canvas) {
        renderBarcodeToCanvas(canvas, s.barcodeId);
      }
    });
  }, [filteredStudents]);

  return (
    <section className="space-y-6">
      {/* Navigasi Tab Internal Siswa & Verifikasi Inklusi */}
      <div className="bg-white p-2 rounded-2xl border border-slate-200 shadow-2xs inline-flex flex-wrap gap-1.5 no-print">
        <button
          type="button"
          onClick={() => setActiveSubTab('daftar')}
          className={`px-4 py-2.5 rounded-xl font-display font-extrabold text-xs flex items-center gap-2 transition cursor-pointer ${
            activeSubTab === 'daftar'
              ? 'bg-sky-600 text-white shadow-xs'
              : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <Users className="w-4 h-4" />
          <span>Data Siswa ({students.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveSubTab('inklusi')}
          className={`px-4 py-2.5 rounded-xl font-display font-extrabold text-xs flex items-center gap-2 transition cursor-pointer ${
            activeSubTab === 'inklusi'
              ? 'bg-amber-600 text-white shadow-xs'
              : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <Sparkles className="w-4 h-4" />
          <span>Verifikasi Siswa Inklusi ({inklusiCount})</span>
        </button>
      </div>

      {activeSubTab === 'inklusi' ? (
        <VerifikasiInklusiTab
          students={students}
          activeYear={activeYear}
          onUpdateStudentKebutuhanKhusus={handleKebutuhanKhususChange}
        />
      ) : (
        <>
      {/* Form Tambah Siswa */}
      <div className="bg-white p-6 rounded-3xl shadow-md border border-slate-100 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <span className="text-xs font-extrabold uppercase bg-rose-100 text-rose-700 px-3 py-1 rounded-full">
              Manajemen Peserta Didik & Kebutuhan Khusus
            </span>
            <h2 className="text-xl font-display font-black text-slate-800 mt-1">
              Data Lengkap Siswa, Orang Tua & Kebutuhan Khusus
            </h2>
            <p className="text-xs text-slate-500 max-w-3xl">
              Mencakup identitas lengkap: Nama, Jenis Kelamin, TTL, NIK, NISN, Kebutuhan Khusus (12 Kategori), Nama Ayah & Ibu, Alamat, serta Akun Login Siswa.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="file"
              ref={fileInputRef}
              accept=".xlsx, .xls, .csv"
              onChange={handleImportStudents}
              onClick={(e) => {
                (e.target as HTMLInputElement).value = '';
              }}
              className="hidden"
            />
            <button
              type="button"
              disabled={isImporting}
              onClick={downloadTemplateStudentsXLSX}
              className="bg-slate-100 hover:bg-slate-200 text-slate-700 font-display font-extrabold px-3.5 py-2 rounded-xl text-xs flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50"
              title="Download format Excel untuk import data siswa"
            >
              <FileDown className="w-4 h-4 text-sky-600" /> Template Siswa (.XLSX)
            </button>
            <button
              type="button"
              disabled={isImporting}
              onClick={() => {
                if (fileInputRef.current) {
                  fileInputRef.current.value = '';
                  fileInputRef.current.click();
                }
              }}
              className={`bg-emerald-600 hover:bg-emerald-700 text-white font-display font-extrabold px-3.5 py-2 rounded-xl text-xs shadow-xs flex items-center gap-1.5 transition ${
                isImporting ? 'opacity-70 cursor-not-allowed' : 'cursor-pointer'
              }`}
              title="Import file Excel siswa langsung ke database Firebase Firestore"
            >
              {isImporting ? (
                <>
                  <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  <span>Sedang Menyimpan...</span>
                </>
              ) : (
                <>
                  <Upload className="w-4 h-4" />
                  <span>Import Siswa (.XLSX)</span>
                </>
              )}
            </button>
            <button
              type="button"
              disabled={isImporting}
              onClick={() => exportStudentsToXLSX(filteredStudents)}
              className="bg-sky-600 hover:bg-sky-700 text-white font-display font-extrabold px-3.5 py-2 rounded-xl text-xs shadow-xs flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50"
            >
              <FileSpreadsheet className="w-4 h-4" /> Export Siswa (.XLSX)
            </button>
          </div>
        </div>

        {/* Indikator Loading Proses Simpan ke Database */}
        {isImporting && (
          <div className="bg-amber-500/10 border-2 border-amber-500 text-amber-900 p-4 rounded-2xl flex items-center gap-3 animate-pulse">
            <div className="w-5 h-5 border-2 border-amber-600 border-t-transparent rounded-full animate-spin shrink-0" />
            <div className="text-xs font-display font-extrabold">
              <div>{importStatusMessage || 'Sedang menyimpan data ke database...'}</div>
              <div className="text-[11px] font-medium text-amber-700">
                Mohon tunggu sejenak, data sedang ditulis secara permanen ke Firebase Firestore melalui writeBatch.
              </div>
            </div>
          </div>
        )}

        <form onSubmit={handleAddStudent} className="space-y-4 bg-slate-50 p-4 rounded-2xl border border-slate-200">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="text-[11px] font-extrabold text-slate-600 block mb-1">Nama Lengkap Siswa *</label>
              <input
                type="text"
                value={newNama}
                onChange={(e) => setNewNama(e.target.value)}
                required
                placeholder="Nama Lengkap Siswa"
                className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-bold bg-white"
              />
            </div>

            <div>
              <label className="text-[11px] font-extrabold text-slate-600 block mb-1">Jenis Kelamin *</label>
              <select
                value={newJk}
                onChange={(e) => setNewJk(e.target.value as 'L' | 'P')}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-extrabold bg-white"
              >
                <option value="L">Laki-Laki (L)</option>
                <option value="P">Perempuan (P)</option>
              </select>
            </div>

            <div>
              <label className="text-[11px] font-extrabold text-slate-600 block mb-1">Tempat Lahir</label>
              <input
                type="text"
                value={newTempatLahir}
                onChange={(e) => setNewTempatLahir(e.target.value)}
                placeholder="Tempat Lahir (Contoh: Jakarta)"
                className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-bold bg-white"
              />
            </div>

            <div>
              <label className="text-[11px] font-extrabold text-slate-600 block mb-1">Tanggal Lahir</label>
              <input
                type="date"
                value={newTanggalLahir}
                onChange={(e) => setNewTanggalLahir(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-bold bg-white"
              />
            </div>

            <div>
              <label className="text-[11px] font-extrabold text-slate-600 block mb-1">NIK (16 Digit)</label>
              <input
                type="text"
                value={newNik}
                onChange={(e) => setNewNik(e.target.value)}
                maxLength={16}
                placeholder="317201..."
                className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-mono font-bold bg-white"
              />
            </div>

            <div>
              <label className="text-[11px] font-extrabold text-slate-600 block mb-1">NIS (Nomor Induk Murid)</label>
              <input
                type="text"
                value={newNis}
                onChange={(e) => setNewNis(e.target.value)}
                maxLength={12}
                placeholder="Contoh: 3339"
                className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-mono font-bold bg-white"
              />
            </div>

            <div>
              <label className="text-[11px] font-extrabold text-slate-600 block mb-1">NISN (10 Digit) *</label>
              <input
                type="text"
                value={newNisn}
                onChange={(e) => setNewNisn(e.target.value)}
                required
                maxLength={10}
                placeholder="0134567890"
                className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-mono font-bold bg-white"
              />
            </div>

            <div>
              <label className="text-[11px] font-extrabold text-slate-600 block mb-1">Agama</label>
              <select
                value={newAgama}
                onChange={(e) => setNewAgama(e.target.value as ReligionType)}
                className="w-full px-3 py-2 rounded-xl border-2 border-rose-500 text-xs font-extrabold bg-rose-50 text-rose-900"
              >
                <option value="Islam">Islam (PAIBP)</option>
                <option value="Kristen">Kristen (PAKBP)</option>
                <option value="Katolik">Katolik (PAKat)</option>
                <option value="Buddha">Buddha (PABBP)</option>
                <option value="Hindu">Hindu (PAHBP)</option>
                <option value="Konghucu">Konghucu (PAKBBP)</option>
              </select>
            </div>

            <div>
              <label className="text-[11px] font-extrabold text-slate-600 block mb-1">Kelas / Rombel *</label>
              <select
                value={newKelas}
                onChange={(e) => setNewKelas(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-extrabold bg-white"
              >
                {allAvailableClasses.map((cls) => (
                  <option key={cls} value={cls}>
                    {cls}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="text-[11px] font-extrabold text-slate-600 block mb-1">Status Layanan Belajar</label>
              <select
                value={newLearningStatus}
                onChange={(e) => {
                  const val = e.target.value as 'reguler' | 'inklusi';
                  setNewLearningStatus(val);
                  if (val === 'reguler') {
                    setNewKebutuhanKhusus('Tidak Ada (Reguler)');
                  } else if (!isSiswaInklusi(newKebutuhanKhusus)) {
                    setNewKebutuhanKhusus('Tunagrahita (Hambatan intelektual)');
                  }
                }}
                className="w-full px-3 py-2 rounded-xl border border-indigo-400 text-xs font-extrabold bg-indigo-50 text-indigo-900"
              >
                <option value="reguler">Reguler (CP &amp; TP Umum)</option>
                <option value="inklusi">Inklusi / PDBK (CP &amp; TP Adaptif)</option>
              </select>
            </div>

            <div>
              <label className="text-[11px] font-extrabold text-amber-800 block mb-1">
                Jenis Inklusi / Kebutuhan Khusus (PDBK)
              </label>
              <select
                value={newKebutuhanKhusus}
                onChange={(e) => {
                  const val = e.target.value;
                  setNewKebutuhanKhusus(val);
                  setNewLearningStatus(isSiswaInklusi(val) ? 'inklusi' : 'reguler');
                }}
                className={`w-full px-3 py-2 rounded-xl border text-xs font-bold ${
                  isSiswaInklusi(newKebutuhanKhusus)
                    ? 'border-amber-400 bg-amber-50 text-amber-900'
                    : 'border-slate-300 bg-white text-slate-700'
                }`}
              >
                {KEBUTUHAN_KHUSUS_OPTIONS.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="text-[11px] font-extrabold text-slate-600 block mb-1">Nama Ayah</label>
              <input
                type="text"
                value={newNamaAyah}
                onChange={(e) => setNewNamaAyah(e.target.value)}
                placeholder="Nama Ayah Kandung"
                className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-bold bg-white"
              />
            </div>

            <div>
              <label className="text-[11px] font-extrabold text-slate-600 block mb-1">Nama Ibu</label>
              <input
                type="text"
                value={newNamaIbu}
                onChange={(e) => setNewNamaIbu(e.target.value)}
                placeholder="Nama Ibu Kandung"
                className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-bold bg-white"
              />
            </div>

            <div>
              <label className="text-[11px] font-extrabold text-emerald-700 block mb-1">
                No. Telpon / WA Orang Tua
              </label>
              <input
                type="tel"
                value={newNoTelpOrtu}
                onChange={(e) => setNewNoTelpOrtu(e.target.value)}
                placeholder="0812xxxxxxxx / 62812..."
                className="w-full px-3.5 py-2 rounded-xl border border-emerald-400 text-xs font-mono font-bold bg-emerald-50/40"
              />
            </div>

            <div>
              <label className="text-[11px] font-extrabold text-slate-600 block mb-1">Alamat Lengkap</label>
              <input
                type="text"
                value={newAlamat}
                onChange={(e) => setNewAlamat(e.target.value)}
                placeholder="Jl. ..., RT/RW, Kelurahan, Kecamatan"
                className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-bold bg-white"
              />
            </div>

            <div>
              <label className="text-[11px] font-extrabold text-slate-600 block mb-1">Username Login</label>
              <input
                type="text"
                value={newUser}
                onChange={(e) => setNewUser(e.target.value)}
                placeholder="Otomatis jika kosong"
                className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-mono font-bold bg-white"
              />
            </div>

            <div>
              <label className="text-[11px] font-extrabold text-slate-600 block mb-1">Password Login</label>
              <input
                type="text"
                value={newPass}
                onChange={(e) => setNewPass(e.target.value)}
                placeholder="Default 123"
                className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-mono font-bold bg-white"
              />
            </div>

            <div>
              <label className="text-[11px] font-extrabold text-slate-600 block mb-1">Unggah Foto Siswa</label>
              <div
                tabIndex={0}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragPhotoTarget('new');
                }}
                onDragLeave={() => setDragPhotoTarget(null)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragPhotoTarget(null);
                  const files = extractImageFilesFromDataTransfer(e.dataTransfer);
                  if (files[0]) {
                    processStudentPhotoFile(files[0], false);
                  } else {
                    showToast('Seret file gambar yang valid (PNG, JPG, WEBP)!', 'error');
                  }
                }}
                onPaste={(e) => {
                  const files = extractImageFilesFromClipboard(e.clipboardData);
                  if (files[0]) {
                    e.preventDefault();
                    e.stopPropagation();
                    processStudentPhotoFile(files[0], false);
                  }
                }}
                className={`flex items-center gap-2.5 p-1.5 rounded-xl border-2 border-dashed transition outline-none focus:ring-2 focus:ring-sky-300 ${
                  dragPhotoTarget === 'new'
                    ? 'border-sky-500 bg-sky-50'
                    : 'border-slate-300 bg-white hover:border-sky-300'
                }`}
              >
                <img
                  src={newFoto}
                  alt="Preview Siswa"
                  className="w-9 h-9 rounded-lg object-cover border border-slate-200 shrink-0 bg-slate-100"
                />
                <div className="min-w-0 flex-1">
                  <input
                    ref={newPhotoInputRef}
                    type="file"
                    accept="image/*"
                    onChange={(e) => handlePhotoUpload(e, false)}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => newPhotoInputRef.current?.click()}
                    className="py-1 px-2 rounded-lg text-[10px] font-bold bg-sky-600 hover:bg-sky-700 text-white cursor-pointer inline-flex items-center gap-1"
                  >
                    <Upload className="w-3 h-3" /> Pilih Foto
                  </button>
                  <p className="text-[9px] text-slate-500 font-semibold truncate mt-0.5">
                    Seret / Ctrl+V gambar
                  </p>
                </div>
              </div>
            </div>

            <div className="flex items-end">
              <button
                type="submit"
                className="w-full bg-rose-600 hover:bg-rose-700 text-white font-display font-extrabold py-2 px-4 rounded-xl text-xs shadow-xs flex items-center justify-center gap-1.5 cursor-pointer h-[38px]"
              >
                <UserPlus className="w-4 h-4" /> Simpan Siswa Baru
              </button>
            </div>
          </div>
        </form>
      </div>

      {/* Tabel Akun & Manajemen Siswa */}
      <div className="bg-white p-6 rounded-3xl shadow-md border border-slate-100 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h3 className="font-display font-extrabold text-base text-slate-800 flex items-center gap-2">
              <Users className="w-5 h-5 text-amber-500" />
              Daftar Biodata, Kebutuhan Khusus & Akun Siswa
              <span className="bg-amber-100 text-amber-800 text-xs font-bold px-2.5 py-0.5 rounded-full">
                {filteredStudents.length} Siswa
              </span>
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Menampilkan {selectedFilterClass === 'SEMUA' ? 'seluruh kelas' : selectedFilterClass} ({filteredStudents.length} dari total {students.length} siswa terdaftar)
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Filter Dropdown Kelas */}
            <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 px-3 py-1.5 rounded-xl">
              <Filter className="w-3.5 h-3.5 text-slate-500" />
              <label className="text-xs font-bold text-slate-600">Pilih Kelas:</label>
              <select
                value={selectedFilterClass}
                onChange={(e) => {
                  const val = e.target.value;
                  setSelectedFilterClass(val);
                  setCurrentPage(1);
                  if (val !== 'SEMUA') {
                    setNewKelas(val);
                    if (onSelectClass) onSelectClass(val);
                  }
                }}
                className="bg-transparent text-xs font-black text-slate-800 focus:outline-hidden cursor-pointer"
              >
                <option value="SEMUA">Semua Kelas ({students.length} Siswa)</option>
                {allAvailableClasses.map((c) => (
                  <option key={c} value={c}>
                    {c} ({classStudentCounts[c] || 0} Siswa)
                  </option>
                ))}
              </select>
            </div>

            {/* Filter Jenis Inklusi / Layanan */}
            <div className="flex items-center gap-1.5 bg-amber-50/70 border border-amber-200 px-3 py-1.5 rounded-xl">
              <Sparkles className="w-3.5 h-3.5 text-amber-600" />
              <label className="text-xs font-bold text-amber-900">Jenis Inklusi:</label>
              <select
                value={selectedInklusiFilter}
                onChange={(e) => {
                  setSelectedInklusiFilter(e.target.value);
                  setCurrentPage(1);
                }}
                className="bg-transparent text-xs font-black text-amber-950 focus:outline-hidden cursor-pointer max-w-[200px]"
              >
                <option value="SEMUA">Semua Status ({students.length})</option>
                <option value="INKLUSI">Siswa Inklusi / ABK ({inklusiCount})</option>
                <option value="REGULER">Siswa Reguler ({students.length - inklusiCount})</option>
                {KEBUTUHAN_KHUSUS_OPTIONS.filter((opt) => isSiswaInklusi(opt)).map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            </div>

            {/* Sort Data Dropdown */}
            <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 px-3 py-1.5 rounded-xl">
              <ArrowUpDown className="w-3.5 h-3.5 text-amber-600" />
              <label className="text-xs font-bold text-slate-600">Urutkan:</label>
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as StudentSortOption)}
                className="bg-transparent text-xs font-black text-slate-800 focus:outline-hidden cursor-pointer"
              >
                <option value="nama-asc">Nama (A → Z)</option>
                <option value="nama-desc">Nama (Z → A)</option>
                <option value="nisn-asc">NISN (Terkecil → Terbesar)</option>
                <option value="nisn-desc">NISN (Terbesar → Terkecil)</option>
                <option value="kelas-asc">Kelas (1A → 6B)</option>
                <option value="kelas-desc">Kelas (6B → 1A)</option>
                <option value="jk-asc">Jenis Kelamin (L → P)</option>
                <option value="jk-desc">Jenis Kelamin (P → L)</option>
                <option value="inklusi-desc">Kebutuhan Khusus (Inklusi Dahulu)</option>
              </select>
            </div>

            {/* Pencarian Siswa */}
            <div className="relative min-w-[200px]">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari nama, NIS, NISN, NIK..."
                className="w-full pl-8 pr-7 py-1.5 text-xs rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-amber-500"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2 top-2 text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Tombol Kenaikan Kelas (1-5) Semester 2 */}
            {isSemester2 && (
              <button
                type="button"
                onClick={() => setIsPromotionModalOpen(true)}
                className="bg-indigo-600 hover:bg-indigo-700 text-white font-display font-extrabold px-3.5 py-1.5 rounded-xl text-xs flex items-center gap-1.5 shadow-xs transition cursor-pointer"
                title="Proses Kenaikan Kelas (1-5) ke Tahun Ajaran Baru"
              >
                <ArrowUp className="w-4 h-4" /> Naik Kelas (1-5)
              </button>
            )}

            {/* Tombol Menu Pindah Kelas */}
            <button
              type="button"
              onClick={() => setIsClassTransferModalOpen(true)}
              className="bg-sky-600 hover:bg-sky-700 text-white font-display font-extrabold px-3.5 py-1.5 rounded-xl text-xs flex items-center gap-1.5 shadow-xs transition cursor-pointer"
              title="Menu Pindah Kelas untuk siswa yang salah kelas"
            >
              <ArrowUpDown className="w-4 h-4" /> Pindah Kelas
            </button>

            {/* Tombol Luluskan Kelas 6 */}
            {grade6Students.length > 0 && (
              <button
                type="button"
                onClick={() => handleOpenGraduateModal()}
                className="bg-emerald-600 hover:bg-emerald-700 text-white font-display font-extrabold px-3.5 py-1.5 rounded-xl text-xs flex items-center gap-1.5 shadow-xs transition cursor-pointer"
                title="Luluskan siswa Kelas 6 dan arsipkan ke Portal Alumni"
              >
                <GraduationCap className="w-4 h-4" /> Luluskan Kelas 6 ({grade6Students.length})
              </button>
            )}

            {/* Tombol Hapus Massal (Data Yang Tampil) */}
            {filteredStudents.length > 0 && (
              <button
                type="button"
                onClick={() => setIsBulkDeleteOpen(true)}
                className="bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-display font-bold px-3 py-1.5 rounded-xl text-xs flex items-center gap-1.5 transition cursor-pointer"
                title="Hapus semua data siswa yang sedang tampil"
              >
                <Trash2 className="w-3.5 h-3.5" /> Hapus ({filteredStudents.length})
              </button>
            )}
          </div>
        </div>

        {/* Ringkasan Pemetaan Jenis Inklusi Semua Kelas (1A - 6B) */}
        <div className="p-3.5 rounded-2xl bg-slate-50/80 border border-slate-200 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-display font-black text-slate-700 uppercase tracking-wide flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-amber-600" />
              Pemetaan Jenis Inklusi Semua Kelas ({allAvailableClasses.length} Rombel)
            </span>
            <div className="flex items-center gap-2 text-[11px] font-bold">
              <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300">
                Total Inklusi: {inklusiCount}
              </span>
              <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200">
                Total Reguler: {students.length - inklusiCount}
              </span>
              {selectedFilterClass !== 'SEMUA' && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedFilterClass('SEMUA');
                    setCurrentPage(1);
                  }}
                  className="text-sky-700 hover:text-sky-900 underline cursor-pointer"
                >
                  Lihat Semua Kelas
                </button>
              )}
            </div>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2">
            {classInklusiBreakdown.map((item) => {
              const isSelectedCls = selectedFilterClass === item.kelas;
              return (
                <button
                  key={item.kelas}
                  type="button"
                  onClick={() => {
                    setSelectedFilterClass(item.kelas);
                    setNewKelas(item.kelas);
                    setCurrentPage(1);
                    if (onSelectClass) onSelectClass(item.kelas);
                  }}
                  className={`px-2.5 py-2 rounded-xl border text-left transition cursor-pointer ${
                    isSelectedCls
                      ? 'bg-sky-50 border-sky-500 ring-1 ring-sky-300'
                      : 'bg-white border-slate-200 hover:border-amber-300'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-black text-slate-800">{item.kelas}</span>
                    <span className="text-[10px] font-bold text-slate-500">{item.total}</span>
                  </div>
                  <div className="mt-1 flex items-center gap-1 text-[10px] font-bold">
                    <span
                      className={`px-1.5 py-0.5 rounded ${
                        item.inklusi > 0
                          ? 'bg-amber-100 text-amber-900'
                          : 'bg-slate-100 text-slate-500'
                      }`}
                    >
                      Inklusi: {item.inklusi}
                    </span>
                    <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700">
                      Reg: {item.reguler}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Panel Peringatan Validasi Otomatis Ketidaksesuaian Kelas Siswa */}
        {classValidationReport.summary.flaggedStudents > 0 && (
          <div className="p-4 rounded-2xl border-2 border-amber-300 bg-amber-50/80 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-amber-500 text-white flex items-center justify-center shrink-0 shadow-xs">
                <ShieldAlert className="w-5 h-5" />
              </div>
              <div className="text-xs space-y-1">
                <div className="font-display font-black text-amber-950">
                  Validasi Otomatis Kelas: {classValidationReport.summary.flaggedStudents} Siswa Ter-Flag Memiliki Ketidaksesuaian Data Kelas/Barcode
                </div>
                <p className="text-amber-900">
                  Ditemukan {classValidationReport.summary.errorCount} error &amp; {classValidationReport.summary.warningCount} peringatan terhadap konfigurasi kelas resmi. Contoh:{' '}
                  <strong>{classValidationReport.discrepancies[0]?.message}</strong>
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setOnlyShowFlagged((prev) => !prev);
                  if (!onlyShowFlagged) {
                    setSelectedFilterClass('SEMUA');
                  }
                }}
                className={`px-3 py-1.5 rounded-xl text-xs font-extrabold border transition cursor-pointer ${
                  onlyShowFlagged
                    ? 'bg-amber-600 text-white border-amber-700'
                    : 'bg-white text-amber-900 border-amber-300 hover:bg-amber-100'
                }`}
              >
                {onlyShowFlagged
                  ? 'Tampilkan Semua Siswa'
                  : `Filter Siswa Ter-Flag (${classValidationReport.summary.flaggedStudents})`}
              </button>
              {classValidationReport.discrepancies.some((d) => d.autoFixable) && (
                <button
                  type="button"
                  onClick={handleAutoFixFlaggedClasses}
                  disabled={isAutoFixingClasses}
                  className="px-3.5 py-1.5 rounded-xl text-xs font-display font-black bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white flex items-center gap-1.5 shadow-xs cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>{isAutoFixingClasses ? 'Menyinkronkan...' : 'Perbaiki Otomatis'}</span>
                </button>
              )}
            </div>
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs sm:text-sm">
            <thead>
              <tr className="bg-slate-100 text-slate-700 text-xs uppercase font-extrabold">
                <th className="p-3 rounded-l-xl">
                  <button
                    type="button"
                    onClick={() => handleToggleColumnSort('nama')}
                    className="flex items-center gap-1 hover:text-rose-700 cursor-pointer uppercase font-extrabold"
                    title="Klik untuk mengurutkan Nama A-Z / Z-A"
                  >
                    <span>Foto & Siswa</span>
                    {sortBy === 'nama-asc' ? (
                      <ArrowUp className="w-3.5 h-3.5 text-rose-600" />
                    ) : sortBy === 'nama-desc' ? (
                      <ArrowDown className="w-3.5 h-3.5 text-rose-600" />
                    ) : (
                      <ArrowUpDown className="w-3.5 h-3.5 text-slate-400" />
                    )}
                  </button>
                </th>
                <th className="p-3">
                  <button
                    type="button"
                    onClick={() => handleToggleColumnSort('nisn')}
                    className="flex items-center gap-1 hover:text-rose-700 cursor-pointer uppercase font-extrabold"
                    title="Klik untuk mengurutkan berdasarkan NISN"
                  >
                    <span>NIS / NISN &amp; NIK</span>
                    {sortBy === 'nisn-asc' ? (
                      <ArrowUp className="w-3.5 h-3.5 text-rose-600" />
                    ) : sortBy === 'nisn-desc' ? (
                      <ArrowDown className="w-3.5 h-3.5 text-rose-600" />
                    ) : (
                      <ArrowUpDown className="w-3.5 h-3.5 text-slate-400" />
                    )}
                  </button>
                </th>
                <th className="p-3">
                  <button
                    type="button"
                    onClick={() => handleToggleColumnSort('jk')}
                    className="flex items-center gap-1 hover:text-rose-700 cursor-pointer uppercase font-extrabold"
                    title="Klik untuk mengurutkan berdasarkan Jenis Kelamin"
                  >
                    <span>JK / TTL</span>
                    {sortBy === 'jk-asc' ? (
                      <ArrowUp className="w-3.5 h-3.5 text-rose-600" />
                    ) : sortBy === 'jk-desc' ? (
                      <ArrowDown className="w-3.5 h-3.5 text-rose-600" />
                    ) : (
                      <ArrowUpDown className="w-3.5 h-3.5 text-slate-400" />
                    )}
                  </button>
                </th>
                <th className="p-3">Jenis Inklusi / Pemetaan</th>
                <th className="p-3">Orang Tua & Alamat</th>
                <th className="p-3">
                  <button
                    type="button"
                    onClick={() => handleToggleColumnSort('kelas')}
                    className="flex items-center gap-1 hover:text-rose-700 cursor-pointer uppercase font-extrabold"
                    title="Klik untuk mengurutkan berdasarkan Kelas"
                  >
                    <span>Pindah Kelas</span>
                    {sortBy === 'kelas-asc' ? (
                      <ArrowUp className="w-3.5 h-3.5 text-rose-600" />
                    ) : sortBy === 'kelas-desc' ? (
                      <ArrowDown className="w-3.5 h-3.5 text-rose-600" />
                    ) : (
                      <ArrowUpDown className="w-3.5 h-3.5 text-slate-400" />
                    )}
                  </button>
                </th>
                <th className="p-3">Username & Pass</th>
                <th className="p-3 rounded-r-xl text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredStudents.length === 0 ? (
                <tr>
                  <td colSpan={8} className="p-8 text-center">
                    <div className="flex flex-col items-center justify-center max-w-md mx-auto text-center space-y-3">
                      <div className="w-12 h-12 bg-amber-50 rounded-2xl flex items-center justify-center text-amber-500">
                        <Users className="w-6 h-6" />
                      </div>
                      <div className="font-display font-bold text-slate-800 text-sm">
                        {searchQuery
                          ? `Tidak ditemukan peserta didik dengan kata kunci "${searchQuery}"`
                          : `Belum ada data peserta didik untuk ${selectedFilterClass === 'SEMUA' ? 'semua kelas' : selectedFilterClass}`}
                      </div>
                      <p className="text-xs text-slate-500">
                        {students.length > 0 && selectedFilterClass !== 'SEMUA'
                          ? `Terdapat ${students.length} peserta didik di kelas lain. Anda dapat melihat semua kelas atau mengimpor file Excel.`
                          : 'Silakan klik tombol "Import Siswa (.XLSX)" di atas atau isi formulir untuk menambahkan peserta didik.'}
                      </p>
                      <div className="flex items-center gap-2 pt-1">
                        {selectedFilterClass !== 'SEMUA' && students.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setSelectedFilterClass('SEMUA')}
                            className="text-xs font-bold bg-amber-50 hover:bg-amber-100 text-amber-800 px-3 py-1.5 rounded-xl transition cursor-pointer"
                          >
                            Tampilkan Semua Kelas ({students.length})
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          className="text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1.5 rounded-xl shadow-xs transition flex items-center gap-1.5 cursor-pointer"
                        >
                          <Upload className="w-3.5 h-3.5" /> Import Siswa (.XLSX)
                        </button>
                      </div>
                    </div>
                  </td>
                </tr>
              ) : (
                paginatedStudents.map((s) => {
                  const studentFlag = classValidationReport.flaggedStudentMap[s.id];
                  const todayRec = resolvedAttendanceMap[`${todayDateStr}_${s.id}`];
                  const attendanceStatusForWa: 'H' | 'S' | 'I' | 'A' =
                    todayRec?.status || 'H';
                  const waProofLink = buildParentAttendanceWhatsAppLink({
                    student: s,
                    date: todayDateStr,
                    time: todayRec?.time || getLocalTimeStr(new Date(), false),
                    status: attendanceStatusForWa,
                    methodLabel: todayRec
                      ? 'Presensi Harian Tercatat'
                      : 'Konfirmasi Kehadiran (Data Siswa)',
                  });
                  return (
                    <SiswaTableRow
                      key={s.id}
                      student={s}
                      studentFlag={studentFlag}
                      displayPhoto={resolveStudentDisplayPhoto(s, faceProfiles)}
                      hasFaceId={Boolean(faceProfiles[s.id])}
                      waProofUrl={waProofLink.url || ''}
                      availableClasses={allAvailableClasses}
                      onOpenZoom={onOpenZoom}
                      onClassChange={handleClassChange}
                      onKebutuhanKhususChange={handleKebutuhanKhususChange}
                      onGraduate={handleOpenGraduateModal}
                      onEdit={setEditingStudent}
                      onDelete={setDeletingStudent}
                      onShowToast={showToast}
                    />
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        {filteredStudents.length > SISWA_PAGE_SIZE && (
          <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100 text-xs">
            <span className="font-bold text-slate-600">
              Menampilkan {(safeStudentPage - 1) * SISWA_PAGE_SIZE + 1}–
              {Math.min(safeStudentPage * SISWA_PAGE_SIZE, filteredStudents.length)} dari {filteredStudents.length} peserta didik
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={safeStudentPage <= 1}
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                className="px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 font-bold disabled:opacity-40 cursor-pointer"
              >
                Sebelumnya
              </button>
              <span className="px-2.5 font-mono font-black text-slate-800">
                Hal {safeStudentPage} / {totalStudentPages}
              </span>
              <button
                type="button"
                disabled={safeStudentPage >= totalStudentPages}
                onClick={() => setCurrentPage((p) => Math.min(totalStudentPages, p + 1))}
                className="px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 font-bold disabled:opacity-40 cursor-pointer"
              >
                Berikutnya
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Modal Konfirmasi Hapus 1 Siswa */}
      {deletingStudent && (
        <div className="fixed inset-0 z-50 bg-slate-950/75 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-center gap-3 text-rose-600">
              <div className="w-11 h-11 rounded-2xl bg-rose-100 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-6 h-6" />
              </div>
              <div>
                <h3 className="font-display font-black text-base text-slate-900">
                  Hapus Data Siswa?
                </h3>
                <p className="text-xs text-slate-500">Tindakan ini menghapus data secara permanen.</p>
              </div>
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3.5 text-xs space-y-1">
              <div className="font-bold text-slate-800">{deletingStudent.nama}</div>
              <div className="text-slate-600 font-mono">
                NISN: {deletingStudent.nisn} • {deletingStudent.kelas}
              </div>
            </div>

            <p className="text-xs text-slate-600">
              Data siswa ini akan dihapus langsung dari database Firebase Firestore dan tidak akan muncul kembali.
            </p>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => setDeletingStudent(null)}
                className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs cursor-pointer disabled:opacity-50"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={isDeleting}
                onClick={confirmDeleteSingleStudent}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs flex items-center gap-1.5 shadow-sm cursor-pointer disabled:opacity-60"
              >
                {isDeleting ? (
                  <>
                    <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    <span>Menghapus...</span>
                  </>
                ) : (
                  <>
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Ya, Hapus Permanen</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Kelulusan Siswa Kelas 6 */}
      {isGraduateModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/75 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl max-w-2xl w-full p-6 shadow-2xl border-2 border-emerald-200 space-y-4 my-6">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-2xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                  <GraduationCap className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="font-display font-black text-base sm:text-lg text-slate-900">
                    Luluskan Peserta Didik Kelas 6
                  </h3>
                  <p className="text-xs text-slate-500">
                    Arsipkan lulusan Kelas 6 beserta riwayat nilai ASAJ/Ijazah ke Portal Alumni.
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={isGraduating}
                onClick={() => setIsGraduateModalOpen(false)}
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Metadata Kelulusan */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs bg-slate-50 p-3.5 rounded-2xl border border-slate-200">
              <div>
                <label className="font-bold text-slate-700 block mb-1">Tahun Pelajaran / Tahun Lulus</label>
                <input
                  type="text"
                  value={gradTahunLulus}
                  onChange={(e) => setGradTahunLulus(e.target.value)}
                  placeholder="2026/2027"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white font-bold"
                />
              </div>
              <div>
                <label className="font-bold text-slate-700 block mb-1">Tanggal Kelulusan</label>
                <input
                  type="date"
                  value={gradTanggalLulus}
                  onChange={(e) => setGradTanggalLulus(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white font-bold"
                />
              </div>
            </div>

            {/* Filter & Select All Controls */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={gradFilterClass}
                  onChange={(e) => setGradFilterClass(e.target.value)}
                  className="px-3 py-1.5 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-800"
                >
                  <option value="SEMUA">Semua Kelas 6 ({grade6Students.length})</option>
                  {grade6Classes.map((c) => (
                    <option key={c} value={c}>
                      {c} ({grade6Students.filter((s) => s.kelas === c).length})
                    </option>
                  ))}
                </select>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" />
                  <input
                    type="text"
                    value={gradSearch}
                    onChange={(e) => setGradSearch(e.target.value)}
                    placeholder="Cari nama/NISN..."
                    className="pl-8 pr-3 py-1.5 rounded-xl border border-slate-300 text-xs bg-white w-44"
                  />
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    const next = new Set(gradSelectedIds);
                    visibleGradCandidates.forEach((s) => next.add(s.id));
                    setGradSelectedIds(next);
                  }}
                  className="px-2.5 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-[11px] font-extrabold cursor-pointer"
                >
                  Pilih Tampil ({visibleGradCandidates.length})
                </button>
                <button
                  type="button"
                  onClick={() => setGradSelectedIds(new Set())}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold cursor-pointer"
                >
                  Kosongkan
                </button>
              </div>
            </div>

            {/* Checklist Siswa Kelas 6 */}
            <div className="border border-slate-200 rounded-2xl overflow-hidden">
              {gradLoading ? (
                <div className="p-8 text-center text-xs text-slate-500">
                  Memuat data siswa Kelas 6, nilai ASAJ, dan status arsip alumni...
                </div>
              ) : (
                <div className="max-h-64 overflow-y-auto divide-y divide-slate-100">
                  {visibleGradCandidates.map((s) => {
                    const checked = gradSelectedIds.has(s.id);
                    const docId = s.nisn
                      ? `alu_${String(s.nisn).replace(/[^a-zA-Z0-9_-]/g, '')}`
                      : `alu_${String(s.id).replace(/[^a-zA-Z0-9_-]/g, '')}`;
                    const alreadyInAlumni = Boolean(
                      gradExistingAlumniMap[docId] ||
                        gradExistingAlumniMap[`src_${s.id}`] ||
                        (s.nisn ? gradExistingAlumniMap[`nisn_${s.nisn.trim()}`] : false)
                    );
                    const hasAsaj = Boolean(
                      gradAsajByKey[s.id] || (s.nisn ? gradAsajByKey[`nisn_${s.nisn.trim()}`] : false)
                    );
                    return (
                      <label
                        key={s.id}
                        className={`flex items-center justify-between gap-3 p-3 text-xs cursor-pointer transition ${
                          checked ? 'bg-emerald-50/70' : 'hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => {
                              const next = new Set(gradSelectedIds);
                              if (checked) next.delete(s.id);
                              else next.add(s.id);
                              setGradSelectedIds(next);
                            }}
                            className="w-4 h-4 accent-emerald-600 rounded shrink-0"
                          />
                          <img
                            src={resolveStudentDisplayPhoto(s, faceProfiles)}
                            alt={s.nama}
                            className="w-8 h-8 rounded-lg object-cover border border-slate-200 shrink-0"
                          />
                          <div className="min-w-0">
                            <div className="font-bold text-slate-800 truncate">{s.nama}</div>
                            <div className="text-[11px] font-mono text-slate-500">
                              NISN: {s.nisn || '-'} • {s.kelas}
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {hasAsaj && (
                            <span className="px-2 py-0.5 rounded-full bg-sky-100 text-sky-800 text-[10px] font-bold">
                              Nilai ASAJ Siap
                            </span>
                          )}
                          {alreadyInAlumni && (
                            <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold">
                              Sudah di Alumni
                            </span>
                          )}
                        </div>
                      </label>
                    );
                  })}
                  {visibleGradCandidates.length === 0 && (
                    <div className="p-6 text-center text-xs text-slate-400">
                      Tidak ada siswa Kelas 6 yang cocok dengan filter pencarian.
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Option: Remove from active Class 6 list after archiving */}
            <label className="flex items-start gap-2.5 p-3.5 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-950 cursor-pointer">
              <input
                type="checkbox"
                checked={gradRemoveFromActive}
                onChange={(e) => setGradRemoveFromActive(e.target.checked)}
                className="w-4 h-4 mt-0.5 accent-emerald-600 rounded shrink-0"
              />
              <span>
                <strong>Keluarkan dari daftar siswa aktif Kelas 6</strong> setelah diarsipkan ke Portal Alumni
                (nonaktifkan centang ini bila hanya ingin menyalin data ke Portal Alumni sambil tetap mempertahankan siswa di Kelas 6).
              </span>
            </label>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
              <span className="text-xs font-bold text-slate-600">
                Terpilih: <strong className="text-emerald-700">{gradSelectedIds.size} siswa</strong>
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={isGraduating}
                  onClick={() => setIsGraduateModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs cursor-pointer disabled:opacity-50"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={isGraduating || gradSelectedIds.size === 0}
                  onClick={handleConfirmGraduate}
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-display font-extrabold text-xs flex items-center gap-1.5 shadow-sm cursor-pointer"
                >
                  {isGraduating ? (
                    <>
                      <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                      <span>Memproses Kelulusan...</span>
                    </>
                  ) : (
                    <>
                      <GraduationCap className="w-4 h-4" />
                      <span>Luluskan ({gradSelectedIds.size} Siswa)</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal Konfirmasi Hapus Massal Siswa */}
      {isBulkDeleteOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/75 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-center gap-3 text-rose-600">
              <div className="w-11 h-11 rounded-2xl bg-rose-100 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-6 h-6" />
              </div>
              <div>
                <h3 className="font-display font-black text-base text-slate-900">
                  Hapus {filteredStudents.length} Data Siswa?
                </h3>
                <p className="text-xs text-slate-500">
                  Filter aktif: {selectedFilterClass === 'SEMUA' ? 'Semua Kelas' : selectedFilterClass}
                  {searchQuery ? ` (pencarian "${searchQuery}")` : ''}
                </p>
              </div>
            </div>

            <p className="text-xs text-slate-600">
              Seluruh <strong>{filteredStudents.length} data siswa</strong> yang sedang ditampilkan di tabel akan dihapus secara permanen dari Firebase Firestore menggunakan batch delete.
            </p>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => setIsBulkDeleteOpen(false)}
                className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs cursor-pointer disabled:opacity-50"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={isDeleting}
                onClick={confirmDeleteBulkStudents}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs flex items-center gap-1.5 shadow-sm cursor-pointer disabled:opacity-60"
              >
                {isDeleting ? (
                  <>
                    <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    <span>Menghapus...</span>
                  </>
                ) : (
                  <>
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Ya, Hapus {filteredStudents.length} Siswa</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Edit / Detail Siswa */}
      {editingStudent && (
        <div className="fixed inset-0 z-50 bg-slate-950/75 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl max-w-2xl w-full p-6 shadow-2xl space-y-4 my-8">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className="font-display font-black text-lg text-slate-800 flex items-center gap-2">
                <Edit className="w-5 h-5 text-sky-600" /> Edit Detail Siswa: {editingStudent.nama}
              </h3>
              <button
                type="button"
                onClick={() => setEditingStudent(null)}
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-600 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleUpdateStudent} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Nama Lengkap</label>
                  <input
                    type="text"
                    value={editingStudent.nama}
                    onChange={(e) => setEditingStudent({ ...editingStudent, nama: e.target.value })}
                    required
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-bold"
                  />
                </div>

                <div>
                  <label className="font-bold text-slate-700 block mb-1">Jenis Kelamin</label>
                  <select
                    value={editingStudent.jenisKelamin || 'L'}
                    onChange={(e) =>
                      setEditingStudent({ ...editingStudent, jenisKelamin: e.target.value as 'L' | 'P' })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-bold"
                  >
                    <option value="L">Laki-Laki (L)</option>
                    <option value="P">Perempuan (P)</option>
                  </select>
                </div>

                <div>
                  <label className="font-bold text-slate-700 block mb-1">Tempat Lahir</label>
                  <input
                    type="text"
                    value={editingStudent.tempatLahir || ''}
                    onChange={(e) => setEditingStudent({ ...editingStudent, tempatLahir: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-bold"
                  />
                </div>

                <div>
                  <label className="font-bold text-slate-700 block mb-1">Tanggal Lahir</label>
                  <input
                    type="date"
                    value={editingStudent.tanggalLahir || ''}
                    onChange={(e) => setEditingStudent({ ...editingStudent, tanggalLahir: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-bold"
                  />
                </div>

                <div>
                  <label className="font-bold text-slate-700 block mb-1">NIK (16 Digit)</label>
                  <input
                    type="text"
                    value={editingStudent.nik || ''}
                    onChange={(e) => setEditingStudent({ ...editingStudent, nik: e.target.value })}
                    maxLength={16}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono font-bold"
                  />
                </div>

                <div>
                  <label className="font-bold text-slate-700 block mb-1">NIS (Nomor Induk Murid)</label>
                  <input
                    type="text"
                    value={editingStudent.nis ?? editingStudent.nipd ?? ''}
                    onChange={(e) =>
                      setEditingStudent({ ...editingStudent, nis: e.target.value, nipd: e.target.value })
                    }
                    maxLength={12}
                    placeholder="Contoh: 3339"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono font-bold"
                  />
                </div>

                <div>
                  <label className="font-bold text-slate-700 block mb-1">NISN (10 Digit)</label>
                  <input
                    type="text"
                    value={editingStudent.nisn}
                    onChange={(e) => setEditingStudent({ ...editingStudent, nisn: e.target.value })}
                    required
                    maxLength={10}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono font-bold"
                  />
                </div>

                <div>
                  <label className="font-bold text-slate-700 block mb-1">Agama</label>
                  <select
                    value={editingStudent.agama}
                    onChange={(e) =>
                      setEditingStudent({ ...editingStudent, agama: e.target.value as ReligionType })
                    }
                    className="w-full px-3 py-2 rounded-xl border-2 border-rose-500 font-bold bg-rose-50 text-rose-900"
                  >
                    <option value="Islam">Islam (PAIBP)</option>
                    <option value="Kristen">Kristen (PAKBP)</option>
                    <option value="Katolik">Katolik (PAKat)</option>
                    <option value="Buddha">Buddha (PABBP)</option>
                    <option value="Hindu">Hindu (PAHBP)</option>
                    <option value="Konghucu">Konghucu (PAKBBP)</option>
                  </select>
                </div>

                <div>
                  <label className="font-bold text-slate-700 block mb-1">Kelas / Rombel</label>
                  <select
                    value={editingStudent.kelas}
                    onChange={(e) =>
                      setEditingStudent({ ...editingStudent, kelas: e.target.value })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-bold bg-white"
                  >
                    {allAvailableClasses.map((cls) => (
                      <option key={cls} value={cls}>
                        {cls}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="font-bold text-slate-700 block mb-1">Status Layanan Belajar</label>
                  <select
                    value={
                      editingStudent.learningStatus === 'inklusi' ||
                      isSiswaInklusi(editingStudent.kebutuhanKhusus)
                        ? 'inklusi'
                        : 'reguler'
                    }
                    onChange={(e) => {
                      const val = e.target.value as 'reguler' | 'inklusi';
                      setEditingStudent({
                        ...editingStudent,
                        learningStatus: val,
                        kebutuhanKhusus:
                          val === 'reguler'
                            ? 'Tidak Ada (Reguler)'
                            : isSiswaInklusi(editingStudent.kebutuhanKhusus)
                            ? editingStudent.kebutuhanKhusus
                            : 'Tunagrahita (Hambatan intelektual)',
                      });
                    }}
                    className="w-full px-3 py-2 rounded-xl border border-indigo-400 font-extrabold bg-indigo-50 text-indigo-900"
                  >
                    <option value="reguler">Reguler (CP &amp; TP Umum)</option>
                    <option value="inklusi">Inklusi / PDBK (CP &amp; TP Adaptif)</option>
                  </select>
                </div>

                <div>
                  <label className="font-bold text-amber-800 block mb-1">
                    Jenis Inklusi / Kebutuhan Khusus (PDBK)
                  </label>
                  {(() => {
                    const currentKeb = (editingStudent.kebutuhanKhusus || '').trim() || 'Tidak Ada (Reguler)';
                    const editOptions = (KEBUTUHAN_KHUSUS_OPTIONS as readonly string[]).includes(currentKeb)
                      ? KEBUTUHAN_KHUSUS_OPTIONS
                      : ([currentKeb, ...KEBUTUHAN_KHUSUS_OPTIONS] as const);
                    return (
                      <select
                        value={currentKeb}
                        onChange={(e) => {
                          const val = e.target.value;
                          setEditingStudent({
                            ...editingStudent,
                            learningStatus: isSiswaInklusi(val) ? 'inklusi' : 'reguler',
                            kebutuhanKhusus: val,
                          });
                        }}
                        className={`w-full px-3 py-2 rounded-xl border font-bold ${
                          isSiswaInklusi(currentKeb)
                            ? 'border-amber-400 bg-amber-50 text-amber-900'
                            : 'border-slate-300 bg-white text-slate-700'
                        }`}
                      >
                        {editOptions.map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </select>
                    );
                  })()}
                </div>

                <div>
                  <label className="font-bold text-slate-700 block mb-1">Nama Ayah</label>
                  <input
                    type="text"
                    value={editingStudent.namaAyah || ''}
                    onChange={(e) => setEditingStudent({ ...editingStudent, namaAyah: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-bold"
                  />
                </div>

                <div>
                  <label className="font-bold text-slate-700 block mb-1">Nama Ibu</label>
                  <input
                    type="text"
                    value={editingStudent.namaIbu || ''}
                    onChange={(e) => setEditingStudent({ ...editingStudent, namaIbu: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-bold"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="font-bold text-emerald-700 block mb-1">
                    No. Telpon / WhatsApp Orang Tua (untuk Bukti Kehadiran WA)
                  </label>
                  <input
                    type="tel"
                    value={editingStudent.noTelpOrtu || ''}
                    onChange={(e) => setEditingStudent({ ...editingStudent, noTelpOrtu: e.target.value })}
                    placeholder="0812xxxxxxxx atau 62812xxxxxxxx"
                    className="w-full px-3 py-2 rounded-xl border border-emerald-400 bg-emerald-50/40 font-mono font-bold"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="font-bold text-slate-700 block mb-1">Alamat Lengkap</label>
                  <input
                    type="text"
                    value={editingStudent.alamat || ''}
                    onChange={(e) => setEditingStudent({ ...editingStudent, alamat: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-bold"
                  />
                </div>

                <div>
                  <label className="font-bold text-slate-700 block mb-1">Username Login</label>
                  <input
                    type="text"
                    value={editingStudent.username}
                    onChange={(e) => setEditingStudent({ ...editingStudent, username: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono font-bold"
                  />
                </div>

                <div>
                  <label className="font-bold text-slate-700 block mb-1">Password Login</label>
                  <input
                    type="text"
                    value={editingStudent.password}
                    onChange={(e) => setEditingStudent({ ...editingStudent, password: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono font-bold"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="font-bold text-slate-700 block mb-1">Ganti Foto Siswa</label>
                  <div
                    tabIndex={0}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragPhotoTarget('edit');
                    }}
                    onDragLeave={() => setDragPhotoTarget(null)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setDragPhotoTarget(null);
                      const files = extractImageFilesFromDataTransfer(e.dataTransfer);
                      if (files[0]) {
                        processStudentPhotoFile(files[0], true);
                      } else {
                        showToast('Seret file gambar yang valid (PNG, JPG, WEBP)!', 'error');
                      }
                    }}
                    onPaste={(e) => {
                      const files = extractImageFilesFromClipboard(e.clipboardData);
                      if (files[0]) {
                        e.preventDefault();
                        e.stopPropagation();
                        processStudentPhotoFile(files[0], true);
                      }
                    }}
                    className={`flex items-center gap-3 p-2.5 rounded-xl border-2 border-dashed transition outline-none focus:ring-2 focus:ring-sky-300 ${
                      dragPhotoTarget === 'edit'
                        ? 'border-sky-500 bg-sky-50'
                        : 'border-slate-300 bg-slate-50/70 hover:border-sky-300'
                    }`}
                  >
                    <img
                      src={resolveStudentDisplayPhoto(editingStudent, faceProfiles)}
                      alt={editingStudent.nama}
                      className="w-12 h-12 rounded-xl object-cover border border-slate-200 shrink-0 bg-white"
                    />
                    <div className="flex-1 min-w-0">
                      <input
                        ref={editPhotoInputRef}
                        type="file"
                        accept="image/*"
                        onChange={(e) => handlePhotoUpload(e, true)}
                        className="hidden"
                      />
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => editPhotoInputRef.current?.click()}
                          className="py-1.5 px-3 rounded-lg text-[11px] font-bold bg-sky-600 hover:bg-sky-700 text-white cursor-pointer inline-flex items-center gap-1.5"
                        >
                          <Upload className="w-3.5 h-3.5" /> Pilih Foto Baru
                        </button>
                        {faceProfiles[editingStudent.id]?.thumbnailDataUrl &&
                          editingStudent.fotoUrl !== faceProfiles[editingStudent.id]?.thumbnailDataUrl && (
                            <button
                              type="button"
                              onClick={() =>
                                setEditingStudent((prev) =>
                                  prev
                                    ? {
                                        ...prev,
                                        fotoUrl:
                                          faceProfiles[editingStudent.id]?.thumbnailDataUrl ||
                                          prev.fotoUrl,
                                      }
                                    : prev
                                )
                              }
                              className="py-1.5 px-2.5 rounded-lg text-[11px] font-bold bg-indigo-100 hover:bg-indigo-200 text-indigo-800 cursor-pointer inline-flex items-center gap-1"
                            >
                              Pakai Foto Face ID
                            </button>
                          )}
                      </div>
                      <p className="text-[11px] text-slate-500 font-semibold mt-1">
                        Terhubung otomatis dengan Face ID &amp; Kartu Pelajar. Seret gambar atau tekan{' '}
                        <span className="font-mono font-bold text-slate-700">Ctrl+V</span>.
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setEditingStudent(null)}
                  className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white font-bold text-xs flex items-center gap-1.5 shadow-sm"
                >
                  <Save className="w-4 h-4" /> Simpan Perubahan
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Grid Kartu Barcode Siswa with 2 Logos (Kemendikbud & Sekolah Monas) */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-display font-extrabold text-lg text-slate-800 flex items-center gap-2">
            <QrCode className="w-5 h-5 text-rose-600" /> Kartu Barcode Absensi Siswa ({selectedFilterClass === 'SEMUA' ? 'Semua Kelas' : selectedFilterClass})
          </h3>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={selectedFilterClass}
              onChange={(e) => {
                const val = e.target.value;
                setSelectedFilterClass(val);
                if (val !== 'SEMUA' && onSelectClass) {
                  onSelectClass(val);
                }
              }}
              className="px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-800"
              title="Pilih kelas untuk tampilan & cetak kartu"
            >
              {CLASSES_LIST.map((c) => (
                <option key={c} value={c}>
                  Kelas {c} ({classStudentCounts[c] || 0})
                </option>
              ))}
              <option value="SEMUA">Semua Kelas ({students.length})</option>
            </select>
            {onOpenKartuPelajar && (
              <button
                type="button"
                onClick={onOpenKartuPelajar}
                className="bg-red-700 hover:bg-red-800 text-white font-display font-extrabold px-3.5 py-2 rounded-xl text-xs flex items-center gap-1.5 cursor-pointer shadow-xs"
              >
                <CreditCard className="w-4 h-4" /> Kartu Pelajar CR80 (Depan–Belakang)
              </button>
            )}
            <a
              href={`/kartu-pelajar.html?sekolah=${encodeURIComponent(profile.name)}&tahun=${encodeURIComponent(activeYear)}&kelas=${encodeURIComponent(selectedFilterClass === 'SEMUA' ? activeClass : selectedFilterClass)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="bg-sky-600 hover:bg-sky-700 text-white font-display font-extrabold px-3.5 py-2 rounded-xl text-xs flex items-center gap-1.5"
            >
              <Printer className="w-4 h-4" /> Cetak Satuan (KTP 85,6×53,98mm)
            </a>
            <button
              type="button"
              onClick={() => setIsBatchPrintOpen(true)}
              className="bg-amber-400 hover:bg-amber-500 text-slate-900 font-display font-extrabold px-3.5 py-2 rounded-xl text-xs flex items-center gap-1.5 cursor-pointer shadow-xs"
            >
              <Printer className="w-4 h-4" /> Cetak Satu Lembar Per Kelas
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
          {filteredStudents.map((s) => (
            <div
              key={s.id}
              className="bg-white rounded-3xl p-5 shadow-md border-2 border-slate-200 relative overflow-hidden flex flex-col justify-between break-inside-avoid"
            >
              {/* Card Header with 2 Logos */}
              <div className="flex items-center justify-between pb-3 border-b-2 border-rose-500">
                <img
                  src={profile.logoKemendikbudUrl}
                  alt="Logo Kemendikbud"
                  className="w-10 h-10 object-contain p-0.5 bg-white rounded-xl border border-sky-400"
                />
                <div className="text-center px-1">
                  <span className="text-[10px] font-black uppercase text-rose-700 tracking-wider block">
                    KARTU ABSENSI SISWA
                  </span>
                  <div className="font-display font-black text-xs text-slate-900 leading-tight">
                    {profile.name}
                  </div>
                  <span className="text-[9px] text-slate-500 font-semibold block">{profile.kota}</span>
                </div>
                <img
                  src={profile.logoSekolahUrl}
                  alt="Logo Sekolah"
                  className="w-10 h-10 object-contain p-0.5 bg-white rounded-xl border border-rose-400"
                />
              </div>

              {/* Card Body */}
              <div className="flex items-center gap-4 my-4">
                {(() => {
                  const cardPhoto = resolveStudentDisplayPhoto(s, faceProfiles);
                  return (
                    <img
                      src={cardPhoto}
                      alt={s.nama}
                      onClick={() => onOpenZoom(cardPhoto, s.nama)}
                      className="w-16 h-20 rounded-xl object-cover border-2 border-slate-300 shadow-xs cursor-zoom-in shrink-0"
                    />
                  );
                })()}
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="font-display font-black text-sm text-slate-900 truncate">{s.nama}</div>
                  <div className="text-xs text-slate-600 font-bold">
                    NIS / NISN: <span className="font-mono">{s.nis || s.nipd || '-'} / {s.nisn || '-'}</span>
                  </div>
                  <div className="text-xs text-slate-600">
                    Kelas: <strong>{s.kelas}</strong>
                  </div>
                  <div className="text-[11px] text-slate-500 flex items-center gap-1.5 flex-wrap">
                    <span>
                      Agama: <strong>{s.agama}</strong>
                    </span>
                    {faceProfiles[s.id] && (
                      <span className="px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-800 text-[9px] font-black uppercase">
                        Face ID ✓
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {/* Akses Login Siswa (User & Password) */}
              <div className="mb-3 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 grid grid-cols-2 gap-2 text-[11px]">
                <div className="min-w-0">
                  <span className="text-[10px] font-bold uppercase tracking-wide text-slate-500 block">
                    User
                  </span>
                  <span className="font-mono font-bold text-slate-900 truncate block" title={s.username}>
                    {s.username || '-'}
                  </span>
                </div>
                <div className="min-w-0 border-l border-slate-200 pl-2.5">
                  <span className="text-[10px] font-bold uppercase tracking-wide text-slate-500 block">
                    Password
                  </span>
                  <span className="font-mono font-bold text-rose-700 truncate block" title={s.password}>
                    {s.password || '-'}
                  </span>
                </div>
              </div>

              {/* Barcode Canvas */}
              <div className="pt-2 border-t border-slate-100 flex flex-col items-center justify-center bg-white rounded-2xl p-2">
                <canvas id={`barcode_canvas_${s.id}`} className="max-w-full h-auto"></canvas>
                <a
                  href={`/kartu-pelajar.html?studentId=${encodeURIComponent(s.id)}&sekolah=${encodeURIComponent(profile.name)}&nama=${encodeURIComponent(s.nama)}&nisn=${encodeURIComponent(s.nisn || s.barcodeId)}&kelas=${encodeURIComponent(s.kelas)}&tahun=${encodeURIComponent(activeYear)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="print:hidden mt-1.5 text-[11px] font-bold text-sky-700 hover:text-sky-900 hover:underline flex items-center gap-1"
                >
                  <Printer className="w-3 h-3" /> Cetak Ukuran KTP (85,6 × 53,98 mm)
                </a>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Modal Proses Kenaikan Kelas (1-5) Semester 2 */}
      {isPromotionModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl border border-slate-100 space-y-4 animate-in fade-in zoom-in-95 duration-200">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className="font-display font-extrabold text-base text-slate-900 flex items-center gap-2">
                <ArrowUp className="w-5 h-5 text-indigo-600" />
                Proses Kenaikan Kelas (1–5) — {activeYear} ({activeSemester})
              </h3>
              <button
                type="button"
                onClick={() => setIsPromotionModalOpen(false)}
                className="p-1.5 rounded-xl text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="text-xs text-slate-600 space-y-2">
              <p>
                Fitur ini akan menaikkan kelas seluruh siswa aktif dari <strong>Kelas 1 s.d. 5</strong> ke kelas berikutnya secara otomatis (misal: Kelas 1A → Kelas 2A, Kelas 5B → Kelas 6B), memperbarui Tahun Pelajaran ke <strong>{getNextAcademicYear(activeYear)}</strong>, dan beralih ke <strong>Semester 1</strong>.
              </p>
              <div className="p-3 bg-indigo-50 border border-indigo-200 rounded-2xl text-[11px] text-indigo-900 space-y-1">
                <div className="font-bold">Ringkasan Calon Naik Kelas:</div>
                <div>• Siswa Kelas 1–5: {students.filter(s => getGradeNumberFromClass(s.kelas) < 6).length} siswa</div>
                <div>• Siswa Kelas 6: {grade6Students.length} siswa (Gunakan tombol Luluskan Kelas 6 untuk arsip Alumni)</div>
                <div>• Tahun Ajaran Tujuan: {getNextAcademicYear(activeYear)} (Semester 1)</div>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setIsPromotionModalOpen(false)}
                disabled={isPromoting}
                className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleProcessGradePromotion}
                disabled={isPromoting}
                className="px-5 py-2 rounded-xl text-xs font-extrabold bg-indigo-600 hover:bg-indigo-700 text-white shadow-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {isPromoting ? 'Memproses Kenaikan...' : '🚀 Mulai Proses Naik Kelas'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Menu Pindah Kelas (Koreksi Siswa Salah Kelas) */}
      {isClassTransferModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-2xl w-full p-6 shadow-2xl border border-slate-100 space-y-4 max-h-[85vh] flex flex-col animate-in fade-in zoom-in-95 duration-200">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 shrink-0">
              <h3 className="font-display font-extrabold text-base text-slate-900 flex items-center gap-2">
                <ArrowUpDown className="w-5 h-5 text-sky-600" />
                Menu Pindah Kelas (Koreksi Siswa Salah Kelas)
              </h3>
              <button
                type="button"
                onClick={() => setIsClassTransferModalOpen(false)}
                className="p-1.5 rounded-xl text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="text-xs text-slate-500 shrink-0">
              Pilih siswa yang salah kelas dan tentukan kelas tujuan yang benar. Perubahan akan langsung disimpan ke data sekolah & Firestore.
            </div>
            <div className="flex-1 overflow-y-auto space-y-2 pr-1">
              {students.map((s) => (
                <div key={s.id} className="p-3 bg-slate-50 hover:bg-sky-50/50 border border-slate-200 rounded-2xl flex items-center justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="font-bold text-slate-900 text-xs truncate">{s.nama}</div>
                    <div className="font-mono text-[11px] text-slate-500">NIS: {s.nis || s.nipd || '-'} • NISN: {s.nisn || '-'}</div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-[11px] text-slate-500 font-semibold">Kelas Saat Ini:</span>
                    <select
                      value={s.kelas}
                      onChange={(e) => {
                        const newTarget = e.target.value;
                        handleClassChange(s.id, newTarget);
                      }}
                      className="px-2.5 py-1.5 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-800 cursor-pointer shadow-2xs"
                    >
                      {allAvailableClasses.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              ))}
            </div>
            <div className="pt-3 border-t border-slate-100 flex justify-end shrink-0">
              <button
                type="button"
                onClick={() => setIsClassTransferModalOpen(false)}
                className="px-5 py-2 rounded-xl text-xs font-extrabold bg-sky-600 hover:bg-sky-700 text-white shadow-xs cursor-pointer"
              >
                Selesai
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Cetak Massal Kartu Barcode Satu Lembar Per Kelas */}
      <BarcodePrintModal
        isOpen={isBatchPrintOpen}
        onClose={() => setIsBatchPrintOpen(false)}
        students={students}
        profile={profile}
        initialClass={selectedFilterClass === 'SEMUA' ? activeClass : selectedFilterClass}
        activeYear={activeYear}
      />
        </>
      )}
    </section>
  );
};
