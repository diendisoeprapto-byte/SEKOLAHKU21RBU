import React, { useState, useEffect, useMemo } from 'react';
import {
  Compass,
  Target,
  CheckSquare,
  Square,
  Award,
  Sprout,
  Plus,
  Save,
  Check,
  CheckCircle2,
  RotateCcw,
  User,
  Users,
  UserPlus,
  Search,
  Sparkles,
  Edit2,
  Edit3,
  Trash2,
  X,
  Calendar,
  Clock,
  GraduationCap,
  Layers,
  BookOpen,
  Upload,
  Download,
  FileSpreadsheet,
  FileText,
  AlertCircle,
} from 'lucide-react';
import {
  Subject,
  Student,
  Teacher,
  SchoolProfile,
  ActiveUser,
  KEBUTUHAN_KHUSUS_OPTIONS,
  isSiswaInklusi,
} from '../../types';
import {
  IMMUTABLE_BUNDLE_IDS,
  IMMUTABLE_LOCAL_KEYS,
  readLocalJsonWithMigration,
  safeMergeBundledField,
  writeImmutableLocalJson,
} from '../../utils/immutableStorage';
import {
  StoredEkskulEntry,
  saveStoredSubjects,
  getStoredTeachers,
  getStoredSubjectsForClass,
  saveStoredSubjectsForClass,
  getStoredEkskulListForTerm,
  saveStoredEkskulListForTerm,
  getSiblingClassesForGrade,
  notifyStorageMutation,
  CLASSES_LIST,
} from '../../utils/storage';
import {
  isDefaultInitialTerm,
  isSemesterOneLabel,
  makeTermSegment,
} from '../../utils/semesterUtils';
import {
  SENI_BUDAYA_BRANCHES,
  SeniBudayaBranch,
  extractSeniBudayaBranch,
  getGradeNumberFromClass,
  getSeniBudayaPreset,
} from '../../data/classCurriculumData';
import { pushAllDataToCloud } from '../../utils/cloudSync';
import {
  KOKURIKULER_EIGHT_DIMENSIONS,
  MAX_KOKURIKULER_DIMENSIONS,
  DEFAULT_THREE_DIMENSION_IDS,
  KokurikulerPredikatCode,
  getStoredKokurikulerConfig,
  loadKokurikulerConfigFromCloud,
  saveKokurikulerConfig,
  subscribeToKokurikulerBundle,
  clampSelectedDimensions,
} from '../../utils/kokurikulerStorage';
import { saveEkskulListToCloud } from '../../utils/akademikMetaFirestore';
import { clampKktpAmbang, computeKktpIntervals } from '../../utils/kktpInterval';
import {
  InclusionKktpMap,
  KKTP_INKLUSI_UPDATED_EVENT,
  getEffectiveInclusionKktpForSubject,
  getStoredInclusionKktpMap,
  saveInclusionKktpForAllSubjectsInClass,
  saveInclusionKktpForClassSubject,
} from '../../utils/kktpInklusiStorage';
import { KKTPIntervalSimulator } from '../KKTPIntervalSimulator';
import {
  InklusiCpTpItem,
  getLocalInklusiCpTpItems,
  subscribeToInklusiCurriculum,
  saveInklusiCpTpItem,
  saveBatchInklusiCpTpItems,
  deleteInklusiCpTpItem,
  downloadInklusiTemplateXlsx,
  downloadInklusiTemplateDocx,
  parseInklusiExcelFile,
  parseInklusiWordFile,
} from '../../utils/inklusiCurriculumFirestore';
import {
  downloadCpTpTemplateXlsx,
  parseAndApplyCpTpExcel,
} from '../../utils/cpTpImportExport';
import {
  findCanonicalSubjectMeta,
  findMatchingSubjectIndex,
  isShortCodeLikeSubjectName,
  normalizeSubjectName,
} from '../../utils/subjectNormalization';
import {
  clearAllCpTpGlobalStorageAndCloud,
  clearAllCpTpInklusiStorageAndCloud,
  clearAllCpTpRegulerStorageAndCloud,
} from '../../utils/cpTpClearingService';
import { saveSingleSubjectCpTpRegulerToCloud } from '../../utils/cpTpRegulerFirestore';
import { formatFirebaseTechnicalError } from '../../utils/firebase';

interface Props {
  subType: 'cp' | 'tp' | 'kktp' | 'ekskul' | 'kokurikuler';
  subjects: Subject[];
  teachers?: Teacher[];
  onUpdateSubjects?: (updated: Subject[], targetClass?: string) => void;
  activeClass: string;
  activeYear?: string;
  activeSemester?: string;
  profile?: SchoolProfile;
  activeUser?: ActiveUser;
  students?: Student[];
  showToast: (msg: string, type?: 'success' | 'error') => void;
  isReadOnly?: boolean;
}

interface DimensiItem {
  id: string;
  no: number;
  judul: string;
  tag: string;
  elemen: string;
  checked: boolean;
}

export const KurikulumTabs: React.FC<Props> = ({
  subType,
  subjects,
  teachers,
  onUpdateSubjects,
  activeClass,
  activeYear = '2026/2027',
  activeSemester = 'Semester 1',
  profile,
  activeUser,
  students = [],
  showToast,
  isReadOnly = false,
}) => {
  const teacherList = teachers && teachers.length > 0 ? teachers : getStoredTeachers();
  const [selectedClass, setSelectedClass] = useState<string>(activeClass || 'Kelas 6A');

  // Sub-tab CP & TP: Reguler vs Inklusi/PDBK
  const [cpTpMode, setCpTpMode] = useState<'reguler' | 'inklusi'>('reguler');
  const [kktpMode, setKktpMode] = useState<'reguler' | 'inklusi'>('reguler');
  const [inklusiKktpMap, setInklusiKktpMap] = useState<InclusionKktpMap>(() =>
    getStoredInclusionKktpMap(activeYear, activeSemester)
  );
  const [inklusiItems, setInklusiItems] = useState<InklusiCpTpItem[]>([]);
  const [inklusiSearch, setInklusiSearch] = useState('');
  const [inklusiJenisFilter, setInklusiJenisFilter] = useState('ALL');
  const [inklusiTahunFilter, setInklusiTahunFilter] = useState<string>(activeYear || '2026/2027');
  const [inklusiSemesterFilter, setInklusiSemesterFilter] = useState<string>(
    activeSemester || 'Semester 1'
  );
  const [isImportingInklusi, setIsImportingInklusi] = useState(false);
  const [inkFormJenis, setInkFormJenis] = useState<string>(KEBUTUHAN_KHUSUS_OPTIONS[4]);
  const [inkFormMapel, setInkFormMapel] = useState<string>('Bahasa Indonesia');
  const [inkFormKelasFase, setInkFormKelasFase] = useState<string>('Fase C / Kelas 6');
  const [inkFormSemester, setInkFormSemester] = useState<string>(activeSemester || 'Semester 1');
  const [inkFormTahunAjaran, setInkFormTahunAjaran] = useState<string>(activeYear || '2026/2027');
  const [inkFormKodeCp, setInkFormKodeCp] = useState<string>('CP-INK-01');
  const [inkFormDeskripsiCp, setInkFormDeskripsiCp] = useState<string>('');
  const [inkFormKodeTp, setInkFormKodeTp] = useState<string>('TP-INK-01');
  const [inkFormDeskripsiTp, setInkFormDeskripsiTp] = useState<string>('');
  const [inkFormAmbang, setInkFormAmbang] = useState<number>(60);
  const [inkFormNisn, setInkFormNisn] = useState<string>('');

  // States untuk modal konfirmasi kosongkan CP & TP
  const [clearingMode, setClearingMode] = useState<'reguler' | 'inklusi' | 'all' | null>(null);
  const [isClearing, setIsClearing] = useState(false);
  const [editingInklusiItem, setEditingInklusiItem] = useState<InklusiCpTpItem | null>(null);
  const [isSavingInklusiEdit, setIsSavingInklusiEdit] = useState(false);

  useEffect(() => {
    if (activeYear) {
      setInklusiTahunFilter(activeYear);
      setInkFormTahunAjaran(activeYear);
    }
    if (activeSemester) {
      setInklusiSemesterFilter(activeSemester);
      setInkFormSemester(activeSemester);
    }
  }, [activeYear, activeSemester]);

  useEffect(() => {
    setInklusiKktpMap(getStoredInclusionKktpMap(activeYear, activeSemester));
    const syncInklusiKktp = () =>
      setInklusiKktpMap(getStoredInclusionKktpMap(activeYear, activeSemester));
    window.addEventListener(KKTP_INKLUSI_UPDATED_EVENT, syncInklusiKktp);
    window.addEventListener('storage', syncInklusiKktp);
    return () => {
      window.removeEventListener(KKTP_INKLUSI_UPDATED_EVENT, syncInklusiKktp);
      window.removeEventListener('storage', syncInklusiKktp);
    };
  }, [activeYear, activeSemester]);

  // Scoped Firestore listener HANYA saat sub-tab Inklusi dibuka
  useEffect(() => {
    if ((subType !== 'cp' && subType !== 'tp') || cpTpMode !== 'inklusi') {
      return;
    }
    const unsub = subscribeToInklusiCurriculum(
      (items) => setInklusiItems(items),
      undefined,
      profile?.npsn
    );
    return () => unsub();
  }, [subType, cpTpMode, profile?.npsn]);

  useEffect(() => {
    setSelectedClass(activeClass || 'Kelas 6A');
  }, [activeClass]);

  const currentClassSubjects = useMemo(() => {
    return getStoredSubjectsForClass(selectedClass, activeYear, activeSemester);
  }, [selectedClass, subjects, activeYear, activeSemester]);

  const [selectedSubjectId, setSelectedSubjectId] = useState<string>(currentClassSubjects[0]?.id || '');

  useEffect(() => {
    if (!currentClassSubjects.some((s) => s.id === selectedSubjectId)) {
      setSelectedSubjectId(currentClassSubjects[0]?.id || '');
    }
    if (
      currentClassSubjects.length > 0 &&
      !currentClassSubjects.some((s) => s.name === inkFormMapel)
    ) {
      setInkFormMapel(currentClassSubjects[0].name);
    }
  }, [currentClassSubjects, selectedSubjectId, inkFormMapel]);

  const selectedSubject = currentClassSubjects.find((s) => s.id === selectedSubjectId) || currentClassSubjects[0];

  const gradeNum = getGradeNumberFromClass(selectedClass);
  const faseName = gradeNum <= 2 ? 'Fase A' : gradeNum <= 4 ? 'Fase B' : 'Fase C';
  const gradeSiblings = useMemo(() => getSiblingClassesForGrade(selectedClass), [selectedClass]);
  const gradeSiblingsLabel = gradeSiblings.join(' & ');

  // CP Editing & Adding States
  const [isEditingCp, setIsEditingCp] = useState(false);
  const [cpEditText, setCpEditText] = useState('');
  const [isAddCpModalOpen, setIsAddCpModalOpen] = useState(false);
  const [newCpCode, setNewCpCode] = useState('');
  const [newCpName, setNewCpName] = useState('');
  const [newCpDescription, setNewCpDescription] = useState('');
  const [isCustomMapel, setIsCustomMapel] = useState(false);
  const [customMapelName, setCustomMapelName] = useState('');

  // TP Editing & Adding States
  const [isAddTpModalOpen, setIsAddTpModalOpen] = useState(false);
  const [newTpText, setNewTpText] = useState('');
  const [editingTpIndex, setEditingTpIndex] = useState<number | null>(null);
  const [editingTpText, setEditingTpText] = useState('');

  // Import CP & TP States
  const [isImportCpTpModalOpen, setIsImportCpTpModalOpen] = useState(false);
  const [isProcessingCpTpImport, setIsProcessingCpTpImport] = useState(false);

  // Ekstrakurikuler list with term-scoped persistence & member support
  const [ekskulList, setEkskulList] = useState<StoredEkskulEntry[]>(() =>
    getStoredEkskulListForTerm(activeYear, activeSemester)
  );
  const [newEkskulNama, setNewEkskulNama] = useState('');
  const [newEkskulPembina, setNewEkskulPembina] = useState('');
  const [newEkskulHari, setNewEkskulHari] = useState('Jumat');
  const [newEkskulWaktu, setNewEkskulWaktu] = useState('13.00 - 15.00 WIB');

  // Modal Member Management State
  const [managingEkskulId, setManagingEkskulId] = useState<string | null>(null);
  const [memberClassFilter, setMemberClassFilter] = useState('all');
  const [memberSearchQuery, setMemberSearchQuery] = useState('');

  // State Edit Pembina Ekstrakurikuler
  const [editingPembinaEkskul, setEditingPembinaEkskul] = useState<{ id: string; nama: string; pembina: string } | null>(null);
  const [tempPembinaName, setTempPembinaName] = useState('');

  // -------------------------------------------------------------
  // KOKURIKULER (P5) STATES — MAKSIMAL 3 DIMENSI PROFIL LULUSAN
  // -------------------------------------------------------------
  const initialKokuConfig = useMemo(
    () => getStoredKokurikulerConfig(activeYear, activeSemester, selectedClass),
    [activeYear, activeSemester, selectedClass]
  );

  const [temaProyek, setTemaProyek] = useState(initialKokuConfig.temaProyek);
  const [namaProyek, setNamaProyek] = useState(initialKokuConfig.namaProyek);
  const [deskripsiProyek, setDeskripsiProyek] = useState(initialKokuConfig.deskripsiProyek);

  const [dimensiList, setDimensiList] = useState<DimensiItem[]>(() =>
    KOKURIKULER_EIGHT_DIMENSIONS.map((d) => ({
      ...d,
      checked: initialKokuConfig.selectedDimensionIds.includes(d.id),
    }))
  );

  // Dropdown selector state inside Card 1
  const [selectedDimensiDropdown, setSelectedDimensiDropdown] = useState('dim_1');

  // Student assessment state
  const classStudents = students.filter((s) => s.kelas === selectedClass);
  const activeStudentList = classStudents.length > 0 ? classStudents : students;
  const [selectedStudentId, setSelectedStudentId] = useState(
    activeStudentList[0]?.id || 'std_01'
  );

  const selectedStudent =
    activeStudentList.find((s) => s.id === selectedStudentId) ||
    activeStudentList[0] || {
      id: 'std_demo',
      nama: 'AIRA RAHMA NUR MAULIDA',
      nisn: '0123456789',
      kelas: selectedClass,
      barcodeId: 'SDN21-6B-001',
      fotoUrl: 'https://images.unsplash.com/photo-1544005313-94ddf0286df2?w=150',
    };

  // Student ratings: studentId_dimensiId -> 'MB' | 'SB' | 'BSH' | 'SAB'
  const [ratings, setRatings] = useState<Record<string, KokurikulerPredikatCode>>(
    initialKokuConfig.ratings || {}
  );
  const [studentNotes, setStudentNotes] = useState<Record<string, string>>(
    initialKokuConfig.studentNotes || {}
  );

  // Sinkronisasi daftar ekstrakurikuler sesuai tahun ajaran & semester aktif
  useEffect(() => {
    setEkskulList(getStoredEkskulListForTerm(activeYear, activeSemester));
    const syncEkskul = () => {
      setEkskulList(getStoredEkskulListForTerm(activeYear, activeSemester));
    };
    window.addEventListener('sekolahku-ekskul-list-updated', syncEkskul);
    window.addEventListener('sekolahku-akademik-meta-updated', syncEkskul);
    window.addEventListener('sekolahku-cloud-sync-updated', syncEkskul);
    return () => {
      window.removeEventListener('sekolahku-ekskul-list-updated', syncEkskul);
      window.removeEventListener('sekolahku-akademik-meta-updated', syncEkskul);
      window.removeEventListener('sekolahku-cloud-sync-updated', syncEkskul);
    };
  }, [activeYear, activeSemester]);

  // Muat & berlangganan realtime dari Firestore saat membuka tab kokurikuler / berganti semester atau rombel
  useEffect(() => {
    if (subType !== 'kokurikuler') return;
    let active = true;
    const applyCfg = (cfg: ReturnType<typeof getStoredKokurikulerConfig>) => {
      if (!active) return;
      setTemaProyek(cfg.temaProyek);
      setNamaProyek(cfg.namaProyek);
      setDeskripsiProyek(cfg.deskripsiProyek);
      setDimensiList(
        KOKURIKULER_EIGHT_DIMENSIONS.map((d) => ({
          ...d,
          checked: cfg.selectedDimensionIds.includes(d.id),
        }))
      );
      setRatings(cfg.ratings || {});
      setStudentNotes(cfg.studentNotes || {});
    };

    void loadKokurikulerConfigFromCloud(
      activeYear,
      activeSemester,
      selectedClass,
      profile?.npsn
    ).then(applyCfg);

    const unsubKoku = subscribeToKokurikulerBundle({
      academicYear: activeYear,
      semester: activeSemester,
      className: selectedClass,
      npsn: profile?.npsn,
      onUpdate: applyCfg,
    });

    return () => {
      active = false;
      unsubKoku();
    };
  }, [subType, activeYear, activeSemester, selectedClass, profile?.npsn]);

  const currentStudentNote =
    studentNotes[selectedStudent.id] ??
    `Ananda ${selectedStudent.nama} menunjukkan partisipasi aktif, antusiasme tinggi, serta kolaborasi yang sangat baik dalam menyelesaikan proyek kokurikuler dan pembiasaan karakter Profil Lulusan semester ini.`;

  const activeCheckedDimensions = dimensiList.filter((d) => d.checked);
  const isMaxDimensionsReached = activeCheckedDimensions.length >= MAX_KOKURIKULER_DIMENSIONS;

  const persistKokurikulerState = async (
    nextDims: DimensiItem[],
    nextRatings = ratings,
    nextNotes = studentNotes
  ): Promise<boolean> => {
    const selectedIds = clampSelectedDimensions(
      nextDims.filter((d) => d.checked).map((d) => d.id)
    );
    try {
      await saveKokurikulerConfig(
        {
          id: '',
          academicYear: activeYear,
          semester: activeSemester,
          className: selectedClass,
          temaProyek,
          namaProyek,
          deskripsiProyek,
          selectedDimensionIds: selectedIds,
          ratings: nextRatings,
          studentNotes: nextNotes,
          updatedAt: new Date().toISOString(),
          updatedBy: activeUser?.name || 'Guru',
        },
        profile?.npsn
      );
      return true;
    } catch (err) {
      showToast(
        `Gagal menyimpan Kokurikuler ke Firestore: ${formatFirebaseTechnicalError(err).display}`,
        'error'
      );
      return false;
    }
  };

  // Toggle single dimension checkbox (Maksimal 3 Dimensi)
  const handleToggleDimensi = (dimId: string) => {
    if (isReadOnly) return;
    const target = dimensiList.find((d) => d.id === dimId);
    if (!target) return;
    if (!target.checked && activeCheckedDimensions.length >= MAX_KOKURIKULER_DIMENSIONS) {
      showToast(
        'Maksimal 3 Dimensi Profil Lulusan telah dipilih; hapus centang salah satu untuk mengganti.',
        'error'
      );
      return;
    }
    const nextList = dimensiList.map((d) =>
      d.id === dimId ? { ...d, checked: !d.checked } : d
    );
    setDimensiList(nextList);
    void persistKokurikulerState(nextList);
  };

  // Reset Default (3 Dimensi)
  const handleResetDefaultDimensi = async () => {
    if (isReadOnly) return;
    const nextList = dimensiList.map((d) => ({
      ...d,
      checked: DEFAULT_THREE_DIMENSION_IDS.includes(d.id),
    }));
    setDimensiList(nextList);
    const ok = await persistKokurikulerState(nextList);
    if (ok) {
      showToast('Dimensi berhasil di-reset ke standar 3 Dimensi Profil Lulusan!', 'success');
    }
  };

  // Terapkan & Ceklis from dropdown (menghormati batas maks 3)
  const handleApplyDropdownDimensi = async () => {
    if (isReadOnly) return;
    const target = dimensiList.find((d) => d.id === selectedDimensiDropdown);
    if (!target) return;
    if (!target.checked && activeCheckedDimensions.length >= MAX_KOKURIKULER_DIMENSIONS) {
      showToast(
        'Maksimal 3 Dimensi Profil Lulusan telah dipilih; hapus centang salah satu untuk mengganti.',
        'error'
      );
      return;
    }
    const nextList = dimensiList.map((d) =>
      d.id === selectedDimensiDropdown ? { ...d, checked: true } : d
    );
    setDimensiList(nextList);
    const ok = await persistKokurikulerState(nextList);
    if (ok) {
      showToast('Dimensi berhasil diterapkan dan diceklis!', 'success');
    }
  };

  // Set Semua Mahir (BSH)
  const handleSetSemuaMahir = async () => {
    if (isReadOnly) return;
    const newRatings: Record<string, KokurikulerPredikatCode> = { ...ratings };
    activeCheckedDimensions.forEach((dim) => {
      newRatings[`${selectedStudent.id}_${dim.id}`] = 'BSH';
    });
    setRatings(newRatings);
    const ok = await persistKokurikulerState(dimensiList, newRatings, studentNotes);
    if (ok) {
      showToast(`Seluruh dimensi aktif untuk ${selectedStudent.nama} diset BSH (Mahir)!`, 'success');
    }
  };

  // Save assessment for current student
  const handleSaveStudentAssessment = async () => {
    if (isReadOnly) return;
    const ok = await persistKokurikulerState(dimensiList, ratings, studentNotes);
    if (ok) {
      showToast(`Penilaian Kokurikuler ${selectedStudent.nama} (maks 3 dimensi) berhasil disimpan ke Firestore & e-Rapor!`, 'success');
    }
  };

  const handleAddEkskul = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isReadOnly) {
      showToast('Mode Lihat Saja: tidak dapat menambah ekstrakurikuler.', 'error');
      return;
    }
    if (!newEkskulNama.trim()) {
      showToast('Harap masukkan nama ekstrakurikuler!', 'error');
      return;
    }
    const pembinaToSave = newEkskulPembina || (teacherList[0]?.nama ?? 'Budi Santoso, M.Pd.');
    const newItem = {
      id: `ek_${Date.now()}`,
      nama: newEkskulNama.trim(),
      pembina: pembinaToSave,
      hari: newEkskulHari,
      waktu: newEkskulWaktu.trim() || '13.00 - 15.00 WIB',
      anggotaIds: [],
    };
    const updated = [...ekskulList, newItem];
    setEkskulList(updated);
    saveStoredEkskulListForTerm(updated, activeYear, activeSemester);
    try {
      await saveEkskulListToCloud(updated, profile?.npsn, activeYear, activeSemester);
      setNewEkskulNama('');
      setNewEkskulPembina('');
      showToast(`Ekstrakurikuler ${newItem.nama} berhasil ditambahkan & disimpan ke Firestore (${activeSemester} • ${activeYear})!`, 'success');
    } catch (err) {
      showToast(`Gagal menyimpan ekstrakurikuler ke Firestore: ${formatFirebaseTechnicalError(err).display}`, 'error');
    }
  };

  const handleDeleteEkskul = async (index: number, nama: string) => {
    if (isReadOnly) return;
    if (confirm(`Apakah Anda yakin ingin menghapus ekstrakurikuler "${nama}" pada ${activeSemester} (${activeYear})?`)) {
      const updated = ekskulList.filter((_, i) => i !== index);
      setEkskulList(updated);
      saveStoredEkskulListForTerm(updated, activeYear, activeSemester);
      try {
        await saveEkskulListToCloud(updated, profile?.npsn, activeYear, activeSemester);
        showToast(`Ekstrakurikuler ${nama} berhasil dihapus dari Firestore!`, 'success');
      } catch (err) {
        showToast(`Gagal menghapus ekstrakurikuler di Firestore: ${formatFirebaseTechnicalError(err).display}`, 'error');
      }
    }
  };

  const handleToggleMember = async (ekskulId: string, studentId: string) => {
    if (isReadOnly) return;
    const updated = ekskulList.map((ek) => {
      if (ek.id === ekskulId) {
        const currentMembers = ek.anggotaIds || [];
        const newMembers = currentMembers.includes(studentId)
          ? currentMembers.filter((id) => id !== studentId)
          : [...currentMembers, studentId];
        return { ...ek, anggotaIds: newMembers };
      }
      return ek;
    });
    setEkskulList(updated);
    saveStoredEkskulListForTerm(updated, activeYear, activeSemester);
    try {
      await saveEkskulListToCloud(updated, profile?.npsn, activeYear, activeSemester);
    } catch (err) {
      showToast(`Gagal menyimpan anggota ekstrakurikuler ke Firestore: ${formatFirebaseTechnicalError(err).display}`, 'error');
    }
  };

  const handleSelectAllClassMembers = async (ekskulId: string, classToSelect: string) => {
    if (isReadOnly) return;
    const targetStudents = students.filter(
      (s) => classToSelect === 'all' || s.kelas === classToSelect
    );
    const targetIds = targetStudents.map((s) => s.id);
    const updated = ekskulList.map((ek) => {
      if (ek.id === ekskulId) {
        const current = new Set(ek.anggotaIds || []);
        targetIds.forEach((id) => current.add(id));
        return { ...ek, anggotaIds: Array.from(current) };
      }
      return ek;
    });
    setEkskulList(updated);
    saveStoredEkskulListForTerm(updated, activeYear, activeSemester);
    try {
      await saveEkskulListToCloud(updated, profile?.npsn, activeYear, activeSemester);
      showToast(
        `Seluruh siswa ${classToSelect === 'all' ? 'sekolah' : classToSelect} berhasil ditambahkan ke ekstrakurikuler!`,
        'success'
      );
    } catch (err) {
      showToast(`Gagal menyimpan anggota ekstrakurikuler: ${formatFirebaseTechnicalError(err).display}`, 'error');
    }
  };

  const handleClearClassMembers = async (ekskulId: string, classToClear: string) => {
    if (isReadOnly) return;
    const targetStudents = students.filter(
      (s) => classToClear === 'all' || s.kelas === classToClear
    );
    const targetIds = new Set(targetStudents.map((s) => s.id));
    const updated = ekskulList.map((ek) => {
      if (ek.id === ekskulId) {
        const newMembers = (ek.anggotaIds || []).filter((id) => !targetIds.has(id));
        return { ...ek, anggotaIds: newMembers };
      }
      return ek;
    });
    setEkskulList(updated);
    saveStoredEkskulListForTerm(updated, activeYear, activeSemester);
    try {
      await saveEkskulListToCloud(updated, profile?.npsn, activeYear, activeSemester);
      showToast(
        `Daftar siswa ${classToClear === 'all' ? 'sekolah' : classToClear} dihapus dari ekstrakurikuler!`,
        'success'
      );
    } catch (err) {
      showToast(`Gagal menyimpan perubahan anggota ekstrakurikuler: ${formatFirebaseTechnicalError(err).display}`, 'error');
    }
  };

  const handleOpenEditPembina = (ek: { id?: string; nama: string; pembina: string }) => {
    if (isReadOnly) return;
    setEditingPembinaEkskul({ id: ek.id || '', nama: ek.nama, pembina: ek.pembina });
    setTempPembinaName(ek.pembina);
  };

  const handleSaveEditPembina = async () => {
    if (isReadOnly) return;
    if (!editingPembinaEkskul || !tempPembinaName.trim()) {
      showToast('Nama pembina tidak boleh kosong!', 'error');
      return;
    }
    const updated = ekskulList.map((ek) => {
      if (ek.id === editingPembinaEkskul.id || ek.nama === editingPembinaEkskul.nama) {
        return { ...ek, pembina: tempPembinaName.trim() };
      }
      return ek;
    });
    setEkskulList(updated);
    saveStoredEkskulListForTerm(updated, activeYear, activeSemester);
    try {
      await saveEkskulListToCloud(updated, profile?.npsn, activeYear, activeSemester);
      showToast(`Pembina ekstrakurikuler ${editingPembinaEkskul.nama} berhasil diperbarui menjadi "${tempPembinaName.trim()}"!`, 'success');
      setEditingPembinaEkskul(null);
      setTempPembinaName('');
    } catch (err) {
      showToast(`Gagal menyimpan pembina ke Firestore: ${formatFirebaseTechnicalError(err).display}`, 'error');
    }
  };

  // Handlers for CP & TP editing & adding
  const handleSaveCpEdit = async () => {
    if (isReadOnly) {
      showToast('Mode Lihat Saja: tidak dapat mengubah CP.', 'error');
      return;
    }
    const targetSub = currentClassSubjects.find((s) => s.id === selectedSubjectId);
    if (!targetSub) return;
    const savedSubject: Subject = {
      ...targetSub,
      description: cpEditText,
      semester: activeSemester,
    };
    const updated = currentClassSubjects.map((s) =>
      s.id === selectedSubjectId ? savedSubject : s
    );
    saveStoredSubjectsForClass(selectedClass, updated, activeYear, activeSemester);
    try {
      await saveSingleSubjectCpTpRegulerToCloud({
        className: selectedClass,
        subject: savedSubject,
        year: activeYear,
        semester: activeSemester,
        updatedBy: activeUser?.name || 'Guru',
        npsn: profile?.npsn,
      });
      onUpdateSubjects?.(updated, selectedClass);
      setIsEditingCp(false);
      showToast(`Deskripsi CP untuk ${savedSubject.name} Jenjang Kelas ${gradeNum} (${gradeSiblingsLabel}) [${activeSemester} • ${activeYear}] berhasil disimpan ke Firestore!`, 'success');
    } catch (err) {
      showToast(`Gagal menyimpan CP ke Firestore: ${formatFirebaseTechnicalError(err).display}`, 'error');
    }
  };

  const isSelectedSeniSubject = Boolean(
    selectedSubject &&
      ((selectedSubject.code || '').toUpperCase().startsWith('SENI') ||
        (selectedSubject.name || '').toLowerCase().includes('seni dan budaya'))
  );
  const activeSeniBranch = extractSeniBudayaBranch(selectedSubject?.name);

  const handleChangeSeniBranch = async (branch: SeniBudayaBranch) => {
    if (isReadOnly || !selectedSubject) return;
    const preset = getSeniBudayaPreset(gradeNum, branch);
    const savedSubject: Subject = {
      ...selectedSubject,
      name: preset.name,
      description: preset.description,
      tujuanPembelajaran: preset.tujuanPembelajaran,
      semester: activeSemester,
    };
    const updated = currentClassSubjects.map((s) =>
      s.id === selectedSubject.id ? savedSubject : s
    );
    saveStoredSubjectsForClass(selectedClass, updated, activeYear, activeSemester);
    if (isEditingCp) {
      setCpEditText(preset.description);
    }
    try {
      await saveSingleSubjectCpTpRegulerToCloud({
        className: selectedClass,
        subject: savedSubject,
        year: activeYear,
        semester: activeSemester,
        updatedBy: activeUser?.name || 'Guru',
        npsn: profile?.npsn,
      });
      onUpdateSubjects?.(updated, selectedClass);
      showToast(
        `Pilihan Seni dan Budaya Kelas ${gradeNum} (${gradeSiblingsLabel}) diset ke ${branch} & disimpan ke Firestore.`,
        'success'
      );
    } catch (err) {
      showToast(`Gagal menyimpan cabang Seni Budaya ke Firestore: ${formatFirebaseTechnicalError(err).display}`, 'error');
    }
  };

  const handleOpenAddCpModal = () => {
    if (isReadOnly) return;
    const currentSub = selectedSubject || currentClassSubjects[0];
    if (currentSub) {
      setNewCpName(currentSub.name);
      const tpCount = currentSub.tujuanPembelajaran ? currentSub.tujuanPembelajaran.length : 0;
      setNewCpCode(`${currentSub.code}-TP${tpCount + 1}`);
      setNewCpDescription(currentSub.description || '');
    } else {
      setNewCpName('');
      setNewCpCode('');
      setNewCpDescription('');
    }
    setIsCustomMapel(false);
    setCustomMapelName('');
    setIsAddCpModalOpen(true);
  };

  const handleSelectSubjectForCp = (subjName: string) => {
    if (subjName === '__CUSTOM__') {
      setIsCustomMapel(true);
      setNewCpName('');
      setNewCpCode('CUSTOM-TP1');
      setNewCpDescription('');
      return;
    }
    setIsCustomMapel(false);
    setNewCpName(subjName);
    const found = currentClassSubjects.find((s) => s.name === subjName);
    if (found) {
      const tpCount = found.tujuanPembelajaran?.length || 0;
      setNewCpCode(`${found.code}-TP${tpCount + 1}`);
      setNewCpDescription(found.description || '');
    }
  };

  const handleAddNewCp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isReadOnly) {
      showToast('Mode Lihat Saja: tidak dapat menambah CP.', 'error');
      return;
    }
    const targetMapelName = isCustomMapel ? customMapelName.trim() : newCpName.trim();
    if (!targetMapelName || !newCpDescription.trim()) {
      showToast('Nama Mata Pelajaran dan Deskripsi CP wajib diisi!', 'error');
      return;
    }

    const normalizedTargetName = normalizeSubjectName(
      targetMapelName,
      newCpCode.trim(),
      currentClassSubjects
    );
    if (
      isShortCodeLikeSubjectName(normalizedTargetName) &&
      !findCanonicalSubjectMeta(targetMapelName, newCpCode.trim())
    ) {
      showToast('Gunakan nama mata pelajaran resmi, bukan hanya kode singkat mapel.', 'error');
      return;
    }

    const existingIdx = findMatchingSubjectIndex(
      currentClassSubjects,
      normalizedTargetName,
      newCpCode.trim()
    );
    const existingSubject = existingIdx >= 0 ? currentClassSubjects[existingIdx] : undefined;

    if (existingSubject) {
      const savedSubject: Subject = {
        ...existingSubject,
        code: newCpCode.trim() || existingSubject.code,
        description: newCpDescription.trim(),
        semester: activeSemester,
      };
      const updated = currentClassSubjects.map((s) =>
        s.id === existingSubject.id ? savedSubject : s
      );
      saveStoredSubjectsForClass(selectedClass, updated, activeYear, activeSemester);
      setSelectedSubjectId(existingSubject.id);
      try {
        await saveSingleSubjectCpTpRegulerToCloud({
          className: selectedClass,
          subject: savedSubject,
          year: activeYear,
          semester: activeSemester,
          updatedBy: activeUser?.name || 'Guru',
          npsn: profile?.npsn,
        });
        onUpdateSubjects?.(updated, selectedClass);
        showToast(`Capaian Pembelajaran (CP) untuk ${existingSubject.name} Jenjang Kelas ${gradeNum} (${gradeSiblingsLabel}) [${activeSemester} • ${activeYear}] berhasil disimpan ke Firestore!`, 'success');
      } catch (err) {
        showToast(`Gagal menyimpan CP ke Firestore: ${formatFirebaseTechnicalError(err).display}`, 'error');
        return;
      }
    } else {
      const code = newCpCode.trim() || normalizedTargetName.substring(0, 4).toUpperCase();
      const newSubject: Subject = {
        id: `s_k${gradeNum}_custom_${Date.now()}`,
        code: code,
        name: normalizedTargetName,
        kategori: 'umum',
        kktp: 75,
        kelas: selectedClass,
        semester: activeSemester,
        description: newCpDescription.trim(),
        tujuanPembelajaran: [
          `Tujuan Pembelajaran 1 untuk ${normalizedTargetName} Kelas ${gradeNum}`,
        ],
      };
      const updated = [...currentClassSubjects, newSubject];
      saveStoredSubjectsForClass(selectedClass, updated, activeYear, activeSemester);
      setSelectedSubjectId(newSubject.id);
      try {
        await saveSingleSubjectCpTpRegulerToCloud({
          className: selectedClass,
          subject: newSubject,
          year: activeYear,
          semester: activeSemester,
          updatedBy: activeUser?.name || 'Guru',
          npsn: profile?.npsn,
        });
        onUpdateSubjects?.(updated, selectedClass);
        showToast(`Capaian Pembelajaran (CP) baru untuk ${newSubject.name} Jenjang Kelas ${gradeNum} (${gradeSiblingsLabel}) [${activeSemester} • ${activeYear}] berhasil disimpan ke Firestore!`, 'success');
      } catch (err) {
        showToast(`Gagal menyimpan CP baru ke Firestore: ${formatFirebaseTechnicalError(err).display}`, 'error');
        return;
      }
    }

    setIsAddCpModalOpen(false);
    setNewCpCode('');
    setNewCpName('');
    setNewCpDescription('');
    setIsCustomMapel(false);
    setCustomMapelName('');
  };

  const handleAddNewTp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isReadOnly) {
      showToast('Mode Lihat Saja: tidak dapat menambah TP.', 'error');
      return;
    }
    if (!newTpText.trim()) {
      showToast('Teks Tujuan Pembelajaran (TP) tidak boleh kosong!', 'error');
      return;
    }
    const target = selectedSubject;
    if (!target) return;

    const savedSubject: Subject = {
      ...target,
      semester: activeSemester,
      tujuanPembelajaran: [...(target.tujuanPembelajaran || []), newTpText.trim()],
    };
    const updated = currentClassSubjects.map((s) =>
      s.id === target.id ? savedSubject : s
    );
    saveStoredSubjectsForClass(selectedClass, updated, activeYear, activeSemester);
    try {
      await saveSingleSubjectCpTpRegulerToCloud({
        className: selectedClass,
        subject: savedSubject,
        year: activeYear,
        semester: activeSemester,
        updatedBy: activeUser?.name || 'Guru',
        npsn: profile?.npsn,
      });
      onUpdateSubjects?.(updated, selectedClass);
      setIsAddTpModalOpen(false);
      setNewTpText('');
      showToast(`Tujuan Pembelajaran (TP) baru untuk ${target.name} Jenjang Kelas ${gradeNum} (${gradeSiblingsLabel}) [${activeSemester} • ${activeYear}] berhasil disimpan ke Firestore!`, 'success');
    } catch (err) {
      showToast(`Gagal menyimpan TP baru ke Firestore: ${formatFirebaseTechnicalError(err).display}`, 'error');
    }
  };

  const handleSaveEditTp = async (idx: number) => {
    if (isReadOnly) return;
    if (!editingTpText.trim()) return;
    const target = selectedSubject;
    if (!target) return;

    const nextTpList = [...(target.tujuanPembelajaran || [])];
    nextTpList[idx] = editingTpText.trim();
    const savedSubject: Subject = {
      ...target,
      semester: activeSemester,
      tujuanPembelajaran: nextTpList,
    };
    const updated = currentClassSubjects.map((s) =>
      s.id === target.id ? savedSubject : s
    );
    saveStoredSubjectsForClass(selectedClass, updated, activeYear, activeSemester);
    try {
      await saveSingleSubjectCpTpRegulerToCloud({
        className: selectedClass,
        subject: savedSubject,
        year: activeYear,
        semester: activeSemester,
        updatedBy: activeUser?.name || 'Guru',
        npsn: profile?.npsn,
      });
      onUpdateSubjects?.(updated, selectedClass);
      setEditingTpIndex(null);
      setEditingTpText('');
      showToast(`Tujuan Pembelajaran (TP ke-${idx + 1}) Jenjang Kelas ${gradeNum} (${gradeSiblingsLabel}) [${activeSemester} • ${activeYear}] berhasil disimpan ke Firestore!`, 'success');
    } catch (err) {
      showToast(`Gagal menyimpan perubahan TP ke Firestore: ${formatFirebaseTechnicalError(err).display}`, 'error');
    }
  };

  const handleDeleteTp = async (idx: number) => {
    if (isReadOnly) return;
    if (confirm(`Hapus Tujuan Pembelajaran (TP ke-${idx + 1}) dari Jenjang Kelas ${gradeNum} (${gradeSiblingsLabel}) [${activeSemester} • ${activeYear}]?`)) {
      const target = selectedSubject;
      if (!target) return;

      const nextTpList = (target.tujuanPembelajaran || []).filter((_, i) => i !== idx);
      const savedSubject: Subject = {
        ...target,
        semester: activeSemester,
        tujuanPembelajaran: nextTpList,
      };
      const updated = currentClassSubjects.map((s) =>
        s.id === target.id ? savedSubject : s
      );
      saveStoredSubjectsForClass(selectedClass, updated, activeYear, activeSemester);
      try {
        await saveSingleSubjectCpTpRegulerToCloud({
          className: selectedClass,
          subject: savedSubject,
          year: activeYear,
          semester: activeSemester,
          updatedBy: activeUser?.name || 'Guru',
          npsn: profile?.npsn,
        });
        onUpdateSubjects?.(updated, selectedClass);
        showToast(`Tujuan Pembelajaran (TP) berhasil dihapus dari Firestore untuk Jenjang Kelas ${gradeNum}!`, 'success');
      } catch (err) {
        showToast(`Gagal menghapus TP di Firestore: ${formatFirebaseTechnicalError(err).display}`, 'error');
      }
    }
  };

  const handleImportInklusiFile = async (e: React.ChangeEvent<HTMLInputElement>, fileType: 'excel' | 'word') => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || isReadOnly) return;
    setIsImportingInklusi(true);
    try {
      const parsed =
        fileType === 'excel'
          ? await parseInklusiExcelFile(file, activeUser?.name || 'Guru', activeYear)
          : await parseInklusiWordFile(file, activeUser?.name || 'Guru', activeYear);
      if (parsed.length === 0) {
        showToast('Tidak ditemukan baris CP & TP Inklusi valid pada file tersebut. Pastikan menggunakan header template resmi.', 'error');
        return;
      }
      await saveBatchInklusiCpTpItems(parsed, profile?.npsn);
      setInklusiItems(getLocalInklusiCpTpItems());
      showToast(`Berhasil mengimpor & memetakan ${parsed.length} butir CP & TP Inklusi/PDBK langsung ke Firestore (TA ${activeYear})!`, 'success');
    } catch (err: any) {
      showToast(`Gagal mengimpor/menyimpan CP & TP Inklusi: ${formatFirebaseTechnicalError(err).display}`, 'error');
    } finally {
      setIsImportingInklusi(false);
    }
  };

  const handleCpTpExcelUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || isReadOnly) return;
    setIsProcessingCpTpImport(true);
    try {
      const res = await parseAndApplyCpTpExcel(file, profile?.npsn, activeYear, activeSemester);
      const updated = getStoredSubjectsForClass(selectedClass, activeYear, activeSemester);
      onUpdateSubjects?.(updated, selectedClass);
      showToast(res.summaryMessage, 'success');
      setIsImportCpTpModalOpen(false);
    } catch (err: any) {
      showToast(`Gagal mengimpor CP & TP Reguler ke Firestore: ${formatFirebaseTechnicalError(err).display}`, 'error');
    } finally {
      setIsProcessingCpTpImport(false);
    }
  };

  const handleAddManualInklusi = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isReadOnly) return;
    if (!inkFormDeskripsiTp.trim()) {
      showToast('Deskripsi TP Adaptif wajib diisi!', 'error');
      return;
    }
    try {
      await saveInklusiCpTpItem(
        {
          tahun_ajaran: inkFormTahunAjaran || activeYear || '2026/2027',
          jenis_inklusi: inkFormJenis,
          mata_pelajaran: inkFormMapel,
          kelas_fase: inkFormKelasFase,
          semester: inkFormSemester,
          kode_cp: inkFormKodeCp.trim() || 'CP-INK',
          deskripsi_cp: inkFormDeskripsiCp.trim() || inkFormDeskripsiTp.trim(),
          kode_tp: inkFormKodeTp.trim() || 'TP-INK',
          deskripsi_tp: inkFormDeskripsiTp.trim(),
          ambang_kktp: inkFormAmbang,
          nisn_siswa: inkFormNisn.trim(),
          updatedBy: activeUser?.name || 'Guru',
        },
        profile?.npsn
      );
      setInklusiItems(getLocalInklusiCpTpItems());
      setInkFormDeskripsiTp('');
      setInkFormNisn('');
      showToast('CP & TP Adaptif Inklusi/PDBK berhasil disimpan langsung ke Firestore!', 'success');
    } catch (err: any) {
      showToast(`Gagal menyimpan CP/TP Inklusi ke Firestore: ${formatFirebaseTechnicalError(err).display}`, 'error');
    }
  };

  const handleSaveInklusiEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingInklusiItem || isReadOnly) return;
    if (!editingInklusiItem.deskripsi_tp.trim()) {
      showToast('Deskripsi TP Adaptif wajib diisi!', 'error');
      return;
    }
    setIsSavingInklusiEdit(true);
    try {
      await saveInklusiCpTpItem(
        {
          id: editingInklusiItem.id,
          tahun_ajaran: editingInklusiItem.tahun_ajaran || activeYear || '2026/2027',
          jenis_inklusi: editingInklusiItem.jenis_inklusi,
          mata_pelajaran: editingInklusiItem.mata_pelajaran,
          kelas_fase: editingInklusiItem.kelas_fase,
          semester: editingInklusiItem.semester,
          kode_cp: editingInklusiItem.kode_cp.trim() || 'CP-INK',
          deskripsi_cp: editingInklusiItem.deskripsi_cp.trim() || editingInklusiItem.deskripsi_tp.trim(),
          kode_tp: editingInklusiItem.kode_tp.trim() || 'TP-INK',
          deskripsi_tp: editingInklusiItem.deskripsi_tp.trim(),
          ambang_kktp: editingInklusiItem.ambang_kktp || 60,
          nisn_siswa: (editingInklusiItem.nisn_siswa || '').trim(),
          updatedBy: activeUser?.name || 'Guru',
        },
        profile?.npsn
      );
      setInklusiItems(getLocalInklusiCpTpItems());
      setEditingInklusiItem(null);
      showToast('Perubahan CP & TP Inklusi/PDBK berhasil disimpan ke Firestore!', 'success');
    } catch (err: any) {
      showToast(`Gagal menyimpan perubahan CP/TP Inklusi: ${formatFirebaseTechnicalError(err).display}`, 'error');
    } finally {
      setIsSavingInklusiEdit(false);
    }
  };

  const handleExecuteClearCpTp = async () => {
    if (isReadOnly || !clearingMode) return;
    setIsClearing(true);
    try {
      let count = 0;
      if (clearingMode === 'reguler') {
        count = await clearAllCpTpRegulerStorageAndCloud(profile?.npsn, activeYear, activeSemester);
        onUpdateSubjects?.(
          getStoredSubjectsForClass(selectedClass, activeYear, activeSemester),
          selectedClass
        );
        showToast(
          `Berhasil mengosongkan seluruh CP & TP Reguler untuk ${activeSemester} (${activeYear}) (${count} jenjang).`,
          'success'
        );
      } else if (clearingMode === 'inklusi') {
        const yrTarget = inklusiTahunFilter !== 'ALL' ? inklusiTahunFilter : undefined;
        const semTarget = inklusiSemesterFilter !== 'ALL' ? inklusiSemesterFilter : undefined;
        count = await clearAllCpTpInklusiStorageAndCloud(profile?.npsn, yrTarget, semTarget);
        setInklusiItems(getLocalInklusiCpTpItems());
        showToast(
          yrTarget
            ? `Berhasil mengosongkan CP & TP Inklusi Tahun Ajaran ${yrTarget}${semTarget ? ` (${semTarget})` : ''} (${count} butir).`
            : `Berhasil mengosongkan seluruh CP & TP Inklusi (${count} butir).`,
          'success'
        );
      } else if (clearingMode === 'all') {
        count = await clearAllCpTpGlobalStorageAndCloud(profile?.npsn, activeYear, activeSemester);
        setInklusiItems(getLocalInklusiCpTpItems());
        onUpdateSubjects?.(
          getStoredSubjectsForClass(selectedClass, activeYear, activeSemester),
          selectedClass
        );
        showToast(
          `Berhasil mengosongkan CP & TP Reguler & Inklusi untuk ${activeSemester} (${activeYear}) (${count} data).`,
          'success'
        );
      }
      setClearingMode(null);
      window.dispatchEvent(new Event('sekolahku-cloud-sync-updated'));
    } catch (err: any) {
      showToast(`Gagal mengosongkan CP & TP di Firestore: ${formatFirebaseTechnicalError(err).display}`, 'error');
    } finally {
      setIsClearing(false);
    }
  };

  const availableYearsList = useMemo(() => {
    const setYears = new Set<string>(['2026/2027', '2025/2026', '2024/2025', '2027/2028']);
    if (activeYear) setYears.add(activeYear);
    inklusiItems.forEach((it) => {
      if (it.tahun_ajaran) setYears.add(it.tahun_ajaran);
    });
    return Array.from(setYears).sort().reverse();
  }, [inklusiItems, activeYear]);

  const targetYearLabel = inklusiTahunFilter === 'ALL' ? (activeYear || '2026/2027') : inklusiTahunFilter;

  const itemsInActiveYearCount = useMemo(() => {
    return inklusiItems.filter((it) => {
      if (String(it.tahun_ajaran || '2026/2027').trim() !== targetYearLabel.trim()) return false;
      if (inklusiSemesterFilter !== 'ALL') {
        const rawSem = String(it.semester || '').trim();
        if (rawSem && !rawSem.toLowerCase().includes('semua')) {
          return isSemesterOneLabel(rawSem) === isSemesterOneLabel(inklusiSemesterFilter);
        }
      }
      return true;
    }).length;
  }, [inklusiItems, targetYearLabel, inklusiSemesterFilter]);

  const filteredInklusiItems = useMemo(() => {
    const q = inklusiSearch.trim().toLowerCase();
    return inklusiItems.filter((item) => {
      if (inklusiTahunFilter !== 'ALL') {
        const itemYear = String(item.tahun_ajaran || '2026/2027').trim();
        if (itemYear !== inklusiTahunFilter.trim()) return false;
      }
      if (inklusiSemesterFilter !== 'ALL') {
        const rawSem = String(item.semester || '').trim();
        if (rawSem && !rawSem.toLowerCase().includes('semua')) {
          if (isSemesterOneLabel(rawSem) !== isSemesterOneLabel(inklusiSemesterFilter)) return false;
        } else if (!rawSem && !isSemesterOneLabel(inklusiSemesterFilter)) {
          return false;
        }
      }
      if (inklusiJenisFilter !== 'ALL' && item.jenis_inklusi !== inklusiJenisFilter) return false;
      if (!q) return true;
      return (
        item.jenis_inklusi.toLowerCase().includes(q) ||
        item.mata_pelajaran.toLowerCase().includes(q) ||
        item.deskripsi_tp.toLowerCase().includes(q) ||
        item.kode_tp.toLowerCase().includes(q) ||
        (item.nisn_siswa || '').includes(q) ||
        (item.tahun_ajaran || '').includes(q)
      );
    });
  }, [inklusiItems, inklusiSearch, inklusiJenisFilter, inklusiTahunFilter, inklusiSemesterFilter]);

  const isRegulerSubjectsEmptyForTerm = useMemo(() => {
    return (
      !isDefaultInitialTerm(activeYear, activeSemester) &&
      currentClassSubjects.every(
        (s) =>
          !(s.description || '').trim() &&
          (!Array.isArray(s.tujuanPembelajaran) || s.tujuanPembelajaran.length === 0)
      )
    );
  }, [activeYear, activeSemester, currentClassSubjects]);

  return (
    <section className="space-y-6">
      {(subType === 'cp' || subType === 'tp') && (
        <div className="bg-white p-2 rounded-2xl border border-slate-200 shadow-2xs inline-flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setCpTpMode('reguler')}
            className={`px-4 py-2 rounded-xl font-display font-black text-xs transition cursor-pointer ${
              cpTpMode === 'reguler'
                ? 'bg-amber-600 text-white shadow-xs'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            CP &amp; TP Reguler
          </button>
          <button
            type="button"
            onClick={() => setCpTpMode('inklusi')}
            className={`px-4 py-2 rounded-xl font-display font-black text-xs transition cursor-pointer flex items-center gap-1.5 ${
              cpTpMode === 'inklusi'
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>CP &amp; TP Inklusi / PDBK (Adaptif + Impor Excel &amp; Word)</span>
          </button>
        </div>
      )}

      {(subType === 'cp' || subType === 'tp') && cpTpMode === 'inklusi' && (
        <div className="bg-white p-6 rounded-3xl shadow-md border border-indigo-200 space-y-5">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-100 pb-4">
            <div>
              <span className="text-xs font-extrabold uppercase bg-indigo-100 text-indigo-900 px-3 py-1 rounded-full">
                Kurikulum Adaptif Anak Inklusi / PDBK &amp; PPI
              </span>
              <h2 className="text-xl font-display font-black text-slate-900 mt-1 flex items-center gap-2">
                <Users className="w-5 h-5 text-indigo-600" /> Pengaturan CP &amp; TP Inklusi / PDBK
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Mendukung impor massal Excel (.xlsx) &amp; Word (.docx) serta Program Pembelajaran Individual (PPI) berbasis NISN. Otomatis terhubung ke Input Nilai Akhir Rapor &amp; e-Rapor Merdeka.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setClearingMode('inklusi')}
                className="px-3 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-800 border border-rose-300 text-xs font-black flex items-center gap-1.5 cursor-pointer transition"
                title="Kosongkan seluruh data CP & TP Inklusi"
              >
                <span>🗑️ Kosongkan CP &amp; TP Inklusi</span>
              </button>
              <button
                type="button"
                onClick={() => setClearingMode('all')}
                className="px-3 py-2 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 text-xs font-black flex items-center gap-1.5 cursor-pointer transition"
                title="Kosongkan seluruh data CP & TP Reguler & Inklusi"
              >
                <span>⚠️ Kosongkan Semua CP &amp; TP (Reg &amp; Ink)</span>
              </button>

              <button
                type="button"
                onClick={() => downloadInklusiTemplateXlsx(activeYear)}
                className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-emerald-600" /> Template Excel (.xlsx)
              </button>
              <button
                type="button"
                onClick={() => void downloadInklusiTemplateDocx(activeYear)}
                className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-indigo-600" /> Template Word (.docx)
              </button>
              {!isReadOnly && (
                <>
                  <label className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black flex items-center gap-1.5 cursor-pointer shadow-xs">
                    <FileSpreadsheet className="w-3.5 h-3.5" />
                    <span>{isImportingInklusi ? 'Mengimpor...' : 'Impor Excel'}</span>
                    <input
                      type="file"
                      accept=".xlsx,.xls"
                      onChange={(e) => void handleImportInklusiFile(e, 'excel')}
                      className="sr-only"
                    />
                  </label>
                  <label className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black flex items-center gap-1.5 cursor-pointer shadow-xs">
                    <FileText className="w-3.5 h-3.5" />
                    <span>{isImportingInklusi ? 'Mengimpor...' : 'Impor Word (.docx)'}</span>
                    <input
                      type="file"
                      accept=".docx"
                      onChange={(e) => void handleImportInklusiFile(e, 'word')}
                      className="sr-only"
                    />
                  </label>
                </>
              )}
            </div>
          </div>

          {!isReadOnly && (
            <form onSubmit={(e) => void handleAddManualInklusi(e)} className="p-4 rounded-2xl bg-indigo-50/50 border border-indigo-200 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label className="block text-[11px] font-black text-slate-700 mb-1">Tahun Ajaran</label>
                <input
                  type="text"
                  value={inkFormTahunAjaran}
                  onChange={(e) => setInkFormTahunAjaran(e.target.value)}
                  placeholder="2026/2027"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-mono font-bold"
                />
              </div>
              <div>
                <label className="block text-[11px] font-black text-slate-700 mb-1">Jenis Inklusi / PDBK</label>
                <select
                  value={inkFormJenis}
                  onChange={(e) => setInkFormJenis(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-bold"
                >
                  {KEBUTUHAN_KHUSUS_OPTIONS.filter((o) => !o.includes('Tidak Ada')).map((opt) => (
                    <option key={opt} value={opt}>{opt}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-black text-slate-700 mb-1">Mata Pelajaran</label>
                <select
                  value={inkFormMapel}
                  onChange={(e) => setInkFormMapel(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-bold"
                >
                  {currentClassSubjects.map((s) => (
                    <option key={s.id} value={s.name}>{s.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-black text-slate-700 mb-1">Kelas / Fase &amp; Semester</label>
                <div className="grid grid-cols-2 gap-1.5">
                  <input
                    type="text"
                    value={inkFormKelasFase}
                    onChange={(e) => setInkFormKelasFase(e.target.value)}
                    placeholder="Fase C / Kelas 6"
                    className="px-2.5 py-2 rounded-xl border border-slate-300 bg-white text-xs font-bold"
                  />
                  <select
                    value={inkFormSemester}
                    onChange={(e) => setInkFormSemester(e.target.value)}
                    className="px-2 py-2 rounded-xl border border-slate-300 bg-white text-xs font-bold"
                  >
                    <option value="Semester 1">Semester 1</option>
                    <option value="Semester 2">Semester 2</option>
                    <option value="Semua Semester">Semua</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-[11px] font-black text-slate-700 mb-1">Ambang KKTP &amp; NISN PPI (Opsional)</label>
                <div className="grid grid-cols-2 gap-1.5">
                  <input
                    type="number"
                    min={40}
                    max={95}
                    value={inkFormAmbang}
                    onChange={(e) => setInkFormAmbang(Number(e.target.value) || 60)}
                    className="px-2.5 py-2 rounded-xl border border-slate-300 bg-white text-xs font-mono font-bold text-center"
                  />
                  <input
                    type="text"
                    value={inkFormNisn}
                    onChange={(e) => setInkFormNisn(e.target.value)}
                    placeholder="NISN PPI (opsional)"
                    className="px-2.5 py-2 rounded-xl border border-slate-300 bg-white text-xs font-mono"
                  />
                </div>
              </div>
              <div>
                <label className="block text-[11px] font-black text-slate-700 mb-1">Kode CP &amp; Kode TP</label>
                <div className="grid grid-cols-2 gap-1.5">
                  <input
                    type="text"
                    value={inkFormKodeCp}
                    onChange={(e) => setInkFormKodeCp(e.target.value)}
                    placeholder="CP-INK-1"
                    className="px-2.5 py-2 rounded-xl border border-slate-300 bg-white text-xs font-mono font-bold"
                  />
                  <input
                    type="text"
                    value={inkFormKodeTp}
                    onChange={(e) => setInkFormKodeTp(e.target.value)}
                    placeholder="TP-INK-1"
                    className="px-2.5 py-2 rounded-xl border border-slate-300 bg-white text-xs font-mono font-bold"
                  />
                </div>
              </div>
              <div className="sm:col-span-2">
                <label className="block text-[11px] font-black text-slate-700 mb-1">Deskripsi CP Adaptif</label>
                <input
                  type="text"
                  value={inkFormDeskripsiCp}
                  onChange={(e) => setInkFormDeskripsiCp(e.target.value)}
                  placeholder="Ringkasan capaian pembelajaran adaptif..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs"
                />
              </div>
              <div className="lg:col-span-4 flex flex-col sm:flex-row gap-2 items-stretch sm:items-end">
                <div className="flex-1">
                  <label className="block text-[11px] font-black text-slate-700 mb-1">Deskripsi TP Adaptif / PPI</label>
                  <input
                    type="text"
                    required
                    value={inkFormDeskripsiTp}
                    onChange={(e) => setInkFormDeskripsiTp(e.target.value)}
                    placeholder="Contoh: Siswa mampu mengenali 5 huruf vokal menggunakan kartu visual..."
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-medium"
                  />
                </div>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-display font-black text-xs flex items-center justify-center gap-1.5 cursor-pointer shrink-0 h-[36px]"
                >
                  <Plus className="w-4 h-4" /> Tambah TP Inklusi
                </button>
              </div>
            </form>
          )}

          {/* Filter & Kapasitas Daftar Inklusi */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 bg-indigo-50/50 p-3 rounded-2xl border border-indigo-100">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={inklusiSearch}
                  onChange={(e) => setInklusiSearch(e.target.value)}
                  placeholder="Cari mapel, jenis PDBK, TP, atau NISN..."
                  className="pl-8 pr-3 py-1.5 rounded-xl border border-slate-300 text-xs w-52 bg-white"
                />
              </div>

              {/* Selector Tahun Ajaran & Semester */}
              <div className="flex items-center gap-1.5">
                <select
                  value={inklusiTahunFilter}
                  onChange={(e) => setInklusiTahunFilter(e.target.value)}
                  className="px-2.5 py-1.5 rounded-xl border border-slate-300 text-xs font-black bg-white text-indigo-900"
                >
                  <option value="ALL">Semua Tahun Ajaran</option>
                  {availableYearsList.map((yr) => (
                    <option key={yr} value={yr}>
                      Tahun Ajaran {yr} {yr === activeYear ? '(Aktif)' : ''}
                    </option>
                  ))}
                </select>
                <select
                  value={inklusiSemesterFilter}
                  onChange={(e) => setInklusiSemesterFilter(e.target.value)}
                  className="px-2.5 py-1.5 rounded-xl border border-slate-300 text-xs font-black bg-white text-indigo-900"
                >
                  <option value="Semester 1">Semester 1</option>
                  <option value="Semester 2">Semester 2</option>
                  <option value="ALL">Semua Semester</option>
                </select>
              </div>

              <select
                value={inklusiJenisFilter}
                onChange={(e) => setInklusiJenisFilter(e.target.value)}
                className="px-3 py-1.5 rounded-xl border border-slate-300 text-xs font-bold bg-white"
              >
                <option value="ALL">Semua Jenis PDBK ({inklusiItems.length})</option>
                {KEBUTUHAN_KHUSUS_OPTIONS.filter((o) => !o.includes('Tidak Ada')).map((opt) => (
                  <option key={opt} value={opt}>{opt}</option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="px-3 py-1 rounded-xl bg-white border border-indigo-200 font-extrabold text-indigo-950 flex items-center gap-1.5 shadow-2xs">
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                <span>TA {targetYearLabel}:</span>
                <span className="text-emerald-700 font-mono font-black">{itemsInActiveYearCount} / 500</span>
                <span className="text-slate-500 font-normal">butir tersimpan</span>
              </span>
              <span className="text-slate-500 font-bold">
                (Menampilkan {filteredInklusiItems.length} butir)
              </span>
            </div>
          </div>

          <div className="overflow-x-auto rounded-2xl border border-slate-200">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-100 text-slate-700 font-extrabold border-b">
                <tr>
                  <th className="p-3">Jenis Inklusi / PPI</th>
                  <th className="p-3">Mapel &amp; Fase</th>
                  <th className="p-3">Kode &amp; Deskripsi TP Adaptif</th>
                  <th className="p-3 text-center">KKTP</th>
                  {!isReadOnly && <th className="p-3 text-right">Aksi</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredInklusiItems.length === 0 ? (
                  <tr>
                    <td colSpan={isReadOnly ? 4 : 5} className="p-8 text-center text-slate-400 italic">
                      Belum ada butir CP &amp; TP Inklusi/PDBK tersimpan untuk filter ini. Unduh template Excel/Word atau tambahkan manual di atas.
                    </td>
                  </tr>
                ) : (
                  filteredInklusiItems.map((it) => (
                    <tr key={it.id} className="hover:bg-slate-50">
                      <td className="p-3 font-bold text-indigo-900">
                        <div>{it.jenis_inklusi}</div>
                        {it.nisn_siswa && (
                          <span className="inline-block mt-1 px-2 py-0.5 rounded bg-rose-100 text-rose-800 font-mono text-[10px] font-black">
                            PPI NISN: {it.nisn_siswa}
                          </span>
                        )}
                      </td>
                      <td className="p-3">
                        <div className="font-bold text-slate-800">{it.mata_pelajaran}</div>
                        <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-1 mt-0.5">
                          <span className="px-1.5 py-0.5 rounded bg-indigo-50 border border-indigo-200 text-indigo-800 font-mono text-[10px] font-bold">
                            TA {it.tahun_ajaran || activeYear}
                          </span>
                          <span>•</span>
                          <span>{it.kelas_fase}</span>
                          <span>•</span>
                          <span>{it.semester}</span>
                        </div>
                      </td>
                      <td className="p-3 max-w-md">
                        <div className="font-mono text-[10px] font-bold text-indigo-700">{it.kode_cp} / {it.kode_tp}</div>
                        <div className="font-semibold text-slate-800 mt-0.5">{it.deskripsi_tp}</div>
                        {it.deskripsi_cp && it.deskripsi_cp !== it.deskripsi_tp && (
                          <div className="text-[10px] text-slate-500 mt-0.5 line-clamp-2">CP: {it.deskripsi_cp}</div>
                        )}
                      </td>
                      <td className="p-3 text-center font-mono font-black text-emerald-700">{it.ambang_kktp}</td>
                      {!isReadOnly && (
                        <td className="p-3 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => setEditingInklusiItem({ ...it })}
                              className="p-1.5 rounded-lg text-indigo-600 hover:bg-indigo-50 border border-transparent hover:border-indigo-200 cursor-pointer transition"
                              title="Edit butir CP & TP Inklusi"
                            >
                              <Edit2 className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  await deleteInklusiCpTpItem(it.id, profile?.npsn);
                                  setInklusiItems(getLocalInklusiCpTpItems());
                                  showToast('Butir CP & TP Inklusi berhasil dihapus dari Firestore!', 'success');
                                } catch (err) {
                                  showToast(
                                    `Gagal menghapus butir CP & TP Inklusi: ${formatFirebaseTechnicalError(err).display}`,
                                    'error'
                                  );
                                }
                              }}
                              className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 border border-transparent hover:border-rose-200 cursor-pointer transition"
                              title="Hapus item inklusi"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 3.1 Capaian Pembelajaran (CP) */}
      {subType === 'cp' && cpTpMode === 'reguler' && (
        <div className="bg-white p-6 rounded-3xl shadow-md border border-slate-100 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 pb-4">
            <div>
              <span className="text-xs font-extrabold uppercase bg-amber-100 text-amber-900 px-3 py-1 rounded-full">
                Menu 3. Kurikulum & Perangkat
              </span>
              <h2 className="text-xl font-display font-black text-slate-800 mt-1 flex items-center gap-2">
                <Compass className="w-5 h-5 text-amber-600" /> Capaian Pembelajaran (CP) Kurikulum Merdeka
              </h2>
              <p className="text-xs text-slate-500">
                CP disinkronkan per jenjang ({gradeSiblingsLabel} • {faseName}). Input di satu rombel otomatis mengisi rombel paralelnya, serta tersinkron ke Bank Soal CBT, Penilaian, Input Rapor & e-Rapor.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {/* Selector Rombel / Kelas */}
              <div className="flex items-center gap-1.5 bg-amber-50 border border-amber-300 px-3 py-1.5 rounded-xl shadow-2xs">
                <GraduationCap className="w-4 h-4 text-amber-700" />
                <span className="text-[11px] font-bold text-amber-950">Rombel:</span>
                <select
                  value={selectedClass}
                  onChange={(e) => {
                    setSelectedClass(e.target.value);
                    setIsEditingCp(false);
                    setEditingTpIndex(null);
                  }}
                  className="bg-white border border-amber-300 rounded-lg px-2 py-0.5 text-xs font-black text-amber-950 cursor-pointer outline-none"
                >
                  {CLASSES_LIST.map((cls) => (
                    <option key={cls} value={cls}>
                      {cls}
                    </option>
                  ))}
                </select>
              </div>

              <select
                value={selectedSubjectId}
                onChange={(e) => {
                  setSelectedSubjectId(e.target.value);
                  setIsEditingCp(false);
                }}
                className="px-3.5 py-2 rounded-xl border-2 border-amber-500 text-xs font-extrabold bg-white outline-none shadow-2xs"
              >
                {currentClassSubjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>

              {!isReadOnly && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setClearingMode('reguler')}
                    className="bg-rose-50 hover:bg-rose-100 text-rose-800 border border-rose-300 font-display font-black px-3 py-2 rounded-xl text-xs flex items-center gap-1.5 cursor-pointer transition"
                    title="Kosongkan seluruh data CP & TP Reguler"
                  >
                    <span>🗑️ Kosongkan CP &amp; TP Reguler</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setClearingMode('all')}
                    className="bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 font-display font-black px-3 py-2 rounded-xl text-xs flex items-center gap-1 cursor-pointer transition"
                    title="Kosongkan seluruh data CP & TP Reguler & Inklusi"
                  >
                    <span>⚠️ Kosongkan Semua CP &amp; TP</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => downloadCpTpTemplateXlsx(gradeNum, activeYear, activeSemester)}
                    className="bg-white hover:bg-slate-100 text-slate-700 font-display font-bold px-3 py-2 rounded-xl text-xs border border-slate-300 shadow-2xs flex items-center gap-1 cursor-pointer transition"
                    title="Unduh format file Excel untuk menyunting CP & TP"
                  >
                    <Download className="w-3.5 h-3.5 text-amber-600" />
                    <span>Template Excel</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setIsImportCpTpModalOpen(true)}
                    className="bg-emerald-600 hover:bg-emerald-700 text-white font-display font-black px-3.5 py-2 rounded-xl text-xs flex items-center gap-1.5 cursor-pointer shadow-2xs transition"
                    title="Unggah berkas Excel CP & TP untuk diperbarui secara massal"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>Import CP &amp; TP</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleOpenAddCpModal}
                    className="bg-amber-600 hover:bg-amber-700 text-white font-display font-black px-3.5 py-2 rounded-xl text-xs flex items-center gap-1 cursor-pointer shadow-2xs transition"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>+ Tambah CP / Mapel</span>
                  </button>
                </div>
              )}
            </div>
          </div>

          {isRegulerSubjectsEmptyForTerm && !isReadOnly && (
            <div className="p-4 rounded-2xl bg-indigo-50 border border-indigo-200 flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-indigo-950">
                <div className="font-display font-black">
                  CP &amp; TP Reguler {activeSemester} ({activeYear}) masih kosong
                </div>
                <p className="text-[11px] text-indigo-800 mt-0.5">
                  Setiap semester memiliki data terpisah. Anda dapat mengisi baru atau menyalin CP/TP dari semester sebelumnya.
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  window.dispatchEvent(
                    new CustomEvent('serbu21-open-copy-term-modal', {
                      detail: { initialModule: 'cp_tp_reguler' },
                    })
                  )
                }
                className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-display font-black text-xs cursor-pointer shadow-xs transition"
              >
                Gunakan / Salin Data Semester
              </button>
            </div>
          )}

          {/* CP Detail & Edit Card */}
          <div className="bg-slate-50 p-6 rounded-3xl border border-slate-200 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
              <div>
                <span className="text-[11px] font-bold text-slate-500">Mata Pelajaran:</span>
                <h3 className="font-display font-black text-base text-slate-900 flex items-center gap-2">
                  <span>{selectedSubject?.name}</span>
                  <span className="text-xs font-mono font-bold bg-amber-100 text-amber-900 px-2 py-0.5 rounded-md">
                    {selectedSubject?.code}
                  </span>
                </h3>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-extrabold px-3 py-1 rounded-full bg-amber-100 text-amber-900 border border-amber-200">
                  {faseName} ({selectedClass})
                </span>
                <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-md bg-emerald-100 text-emerald-800 border border-emerald-200 flex items-center gap-1">
                  <CheckCircle2 className="w-3.5 h-3.5" /> Terkoneksi ke Bank Soal, Penilaian & Rapor
                </span>
                {!isReadOnly && (
                  !isEditingCp ? (
                    <button
                      type="button"
                      onClick={() => {
                        setCpEditText(selectedSubject?.description || '');
                        setIsEditingCp(true);
                      }}
                      className="bg-white hover:bg-slate-100 text-slate-800 font-display font-black px-3.5 py-1.5 rounded-xl text-xs border border-slate-300 shadow-2xs flex items-center gap-1.5 cursor-pointer transition"
                    >
                      <Edit2 className="w-3.5 h-3.5 text-amber-600" /> Edit CP
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setIsEditingCp(false)}
                      className="bg-slate-200 hover:bg-slate-300 text-slate-700 font-bold px-3 py-1.5 rounded-xl text-xs cursor-pointer"
                    >
                      Batal
                    </button>
                  )
                )}
              </div>
            </div>

            {isSelectedSeniSubject && (
              <div className="p-4 rounded-2xl bg-amber-50/90 border border-amber-200 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-display font-black text-amber-950">
                    Pilih 1 Cabang Seni dan Budaya (Permendikdasmen No. 13/2025 • Tampil di CP, TP &amp; Rapor):
                  </span>
                  <span className="text-[11px] font-bold text-amber-800 bg-white px-2.5 py-0.5 rounded-lg border border-amber-200">
                    Aktif: {activeSeniBranch}
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {SENI_BUDAYA_BRANCHES.map((branch) => {
                    const isActive = activeSeniBranch === branch;
                    return (
                      <button
                        key={branch}
                        type="button"
                        disabled={isReadOnly}
                        onClick={() => handleChangeSeniBranch(branch)}
                        className={`px-3 py-2 rounded-xl text-xs font-display font-black border transition cursor-pointer disabled:opacity-60 ${
                          isActive
                            ? 'bg-amber-600 text-white border-amber-700 shadow-xs'
                            : 'bg-white text-slate-700 border-amber-200 hover:border-amber-400 hover:bg-amber-100/50'
                        }`}
                      >
                        {branch}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* View or Edit mode */}
            {isEditingCp ? (
              <div className="space-y-3 animate-in fade-in">
                <label className="text-xs font-bold text-slate-700 block">
                  Ubah Deskripsi Capaian Pembelajaran (CP) untuk {selectedSubject?.name}:
                </label>
                <textarea
                  rows={6}
                  value={cpEditText}
                  onChange={(e) => setCpEditText(e.target.value)}
                  placeholder="Ketik deskripsi Capaian Pembelajaran (CP) lengkap..."
                  className="w-full p-4 rounded-2xl border-2 border-amber-400 bg-white text-xs text-slate-800 font-medium leading-relaxed outline-none focus:ring-2 focus:ring-amber-200"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setIsEditingCp(false)}
                    className="px-4 py-2 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-700 text-xs font-bold cursor-pointer"
                  >
                    Batal
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveCpEdit}
                    className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black shadow-sm flex items-center gap-1.5 cursor-pointer"
                  >
                    <Save className="w-4 h-4" /> Simpan Perubahan CP
                  </button>
                </div>
              </div>
            ) : (
              <div className="bg-white p-5 rounded-2xl border border-slate-200 space-y-2">
                <span className="text-xs font-extrabold text-amber-900 block uppercase tracking-wide">
                  Deskripsi Capaian Pembelajaran:
                </span>
                <p className="text-xs sm:text-sm text-slate-700 leading-relaxed font-medium">
                  {selectedSubject?.description ||
                    'Peserta didik memahami konsep dasar dan kompetensi inti mata pelajaran sesuai dengan Capaian Pembelajaran Fase C Kurikulum Merdeka.'}
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 3.2 Tujuan Pembelajaran (TP) */}
      {subType === 'tp' && cpTpMode === 'reguler' && (
        <div className="bg-white p-6 rounded-3xl shadow-md border border-slate-100 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 pb-4">
            <div>
              <span className="text-xs font-extrabold uppercase bg-amber-100 text-amber-900 px-3 py-1 rounded-full">
                Menu 3. Kurikulum & Perangkat
              </span>
              <h2 className="text-xl font-display font-black text-slate-800 mt-1 flex items-center gap-2">
                <Target className="w-5 h-5 text-amber-600" /> Tujuan Pembelajaran (TP) Berbasis CP
              </h2>
              <p className="text-xs text-slate-500">
                Daftar TP disinkronkan per jenjang ({gradeSiblingsLabel} • {faseName}). Input di satu rombel otomatis berlaku untuk semua rombel se-jenjang, serta terkoneksi ke Sumatif (AS1, AS2..), Bank Soal CBT, Input Rapor, dan e-Rapor.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {/* Selector Rombel / Kelas */}
              <div className="flex items-center gap-1.5 bg-amber-50 border border-amber-300 px-3 py-1.5 rounded-xl shadow-2xs">
                <GraduationCap className="w-4 h-4 text-amber-700" />
                <span className="text-[11px] font-bold text-amber-950">Rombel:</span>
                <select
                  value={selectedClass}
                  onChange={(e) => {
                    setSelectedClass(e.target.value);
                    setEditingTpIndex(null);
                  }}
                  className="bg-white border border-amber-300 rounded-lg px-2 py-0.5 text-xs font-black text-amber-950 cursor-pointer outline-none"
                >
                  {CLASSES_LIST.map((cls) => (
                    <option key={cls} value={cls}>
                      {cls}
                    </option>
                  ))}
                </select>
              </div>

              <select
                value={selectedSubjectId}
                onChange={(e) => {
                  setSelectedSubjectId(e.target.value);
                  setEditingTpIndex(null);
                }}
                className="px-3.5 py-2 rounded-xl border-2 border-amber-500 text-xs font-extrabold bg-white outline-none shadow-2xs"
              >
                {currentClassSubjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>

              {!isReadOnly && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => downloadCpTpTemplateXlsx(gradeNum, activeYear, activeSemester)}
                    className="bg-white hover:bg-slate-100 text-slate-700 font-display font-bold px-3 py-2 rounded-xl text-xs border border-slate-300 shadow-2xs flex items-center gap-1 cursor-pointer transition"
                    title="Unduh format file Excel untuk menyunting CP & TP"
                  >
                    <Download className="w-3.5 h-3.5 text-emerald-600" />
                    <span>Template Excel</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setIsImportCpTpModalOpen(true)}
                    className="bg-teal-600 hover:bg-teal-700 text-white font-display font-black px-3.5 py-2 rounded-xl text-xs flex items-center gap-1.5 cursor-pointer shadow-2xs transition"
                    title="Unggah berkas Excel CP & TP untuk diperbarui secara massal"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>Import CP &amp; TP</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setIsAddTpModalOpen(true)}
                    className="bg-emerald-600 hover:bg-emerald-700 text-white font-display font-black px-3.5 py-2 rounded-xl text-xs flex items-center gap-1 cursor-pointer shadow-2xs transition"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>+ Tambah TP Baru</span>
                  </button>
                </div>
              )}
            </div>
          </div>

          {isRegulerSubjectsEmptyForTerm && !isReadOnly && (
            <div className="p-4 rounded-2xl bg-indigo-50 border border-indigo-200 flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-indigo-950">
                <div className="font-display font-black">
                  Daftar TP Reguler {activeSemester} ({activeYear}) belum diisi
                </div>
                <p className="text-[11px] text-indigo-800 mt-0.5">
                  Tambahkan TP baru untuk semester ini atau salin daftar TP dari semester sebelumnya jika ingin melanjutkan.
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  window.dispatchEvent(
                    new CustomEvent('serbu21-open-copy-term-modal', {
                      detail: { initialModule: 'cp_tp_reguler' },
                    })
                  )
                }
                className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-display font-black text-xs cursor-pointer shadow-xs transition"
              >
                Gunakan / Salin Data Semester
              </button>
            </div>
          )}

          {/* Connection Banner */}
          <div className="p-3.5 bg-gradient-to-r from-emerald-50 to-teal-50 border border-emerald-200 rounded-2xl flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span className="font-bold text-emerald-950">
                TP {selectedSubject?.name} [Jenjang Kelas {gradeNum}: {gradeSiblingsLabel} • {faseName}] aktif &amp; otomatis berbagi antar rombel paralel ke Penilaian Sumatif, Bank Soal CBT, Input Rapor, dan e-Rapor.
              </span>
            </div>
            <span className="font-mono font-black text-emerald-800 bg-white px-2.5 py-1 rounded-xl border border-emerald-300 shadow-2xs">
              {selectedSubject?.tujuanPembelajaran?.length || 0} TP Terdaftar
            </span>
          </div>

          {isSelectedSeniSubject && (
            <div className="p-4 rounded-2xl bg-amber-50/90 border border-amber-200 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-display font-black text-amber-950">
                  Pilih 1 Cabang Seni dan Budaya (Otomatis Menyesuaikan CP, TP &amp; Nama Mapel di Rapor):
                </span>
                <span className="text-[11px] font-bold text-amber-800 bg-white px-2.5 py-0.5 rounded-lg border border-amber-200">
                  Aktif: {activeSeniBranch}
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {SENI_BUDAYA_BRANCHES.map((branch) => {
                  const isActive = activeSeniBranch === branch;
                  return (
                    <button
                      key={branch}
                      type="button"
                      disabled={isReadOnly}
                      onClick={() => handleChangeSeniBranch(branch)}
                      className={`px-3 py-2 rounded-xl text-xs font-display font-black border transition cursor-pointer disabled:opacity-60 ${
                        isActive
                          ? 'bg-amber-600 text-white border-amber-700 shadow-xs'
                          : 'bg-white text-slate-700 border-amber-200 hover:border-amber-400 hover:bg-amber-100/50'
                      }`}
                    >
                      {branch}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* List of TP items with Edit & Delete */}
          <div className="space-y-3">
            {(selectedSubject?.tujuanPembelajaran || []).map((tp: string, idx: number) => {
              const isEditingThis = editingTpIndex === idx;

              return (
                <div
                  key={idx}
                  className={`p-4 rounded-2xl border transition ${
                    isEditingThis ? 'bg-amber-50/60 border-amber-400' : 'bg-slate-50 border-slate-200 hover:border-slate-300'
                  }`}
                >
                  {isEditingThis ? (
                    <div className="space-y-3">
                      <div className="flex items-center gap-2">
                        <span className="w-7 h-7 rounded-xl bg-amber-600 text-white flex items-center justify-center text-xs font-black shrink-0">
                          {idx + 1}
                        </span>
                        <span className="text-xs font-bold text-slate-700">Edit Tujuan Pembelajaran {idx + 1}:</span>
                      </div>
                      <textarea
                        rows={2}
                        value={editingTpText}
                        onChange={(e) => setEditingTpText(e.target.value)}
                        className="w-full p-3 rounded-xl border border-slate-300 bg-white text-xs font-medium outline-none focus:border-amber-500"
                      />
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingTpIndex(null)}
                          className="px-3.5 py-1.5 rounded-lg bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer"
                        >
                          Batal
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSaveEditTp(idx)}
                          className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black cursor-pointer shadow-xs"
                        >
                          Simpan TP
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-3">
                        <span className="w-7 h-7 rounded-xl bg-amber-500 text-white flex items-center justify-center text-xs font-bold shrink-0">
                          {idx + 1}
                        </span>
                        <div>
                          <span className="text-[10px] font-mono font-bold uppercase text-amber-800 bg-amber-100 px-2 py-0.5 rounded-md mr-2">
                            TP {idx + 1}
                          </span>
                          <p className="text-xs sm:text-sm font-semibold text-slate-800 pt-1 leading-relaxed">
                            {tp}
                          </p>
                        </div>
                      </div>

                      {!isReadOnly && (
                        <div className="flex items-center gap-1 shrink-0 pt-0.5">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingTpIndex(idx);
                              setEditingTpText(tp);
                            }}
                            className="p-1.5 text-slate-500 hover:text-amber-700 hover:bg-amber-100/50 rounded-lg transition cursor-pointer"
                            title="Edit TP ini"
                          >
                            <Edit2 className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteTp(idx)}
                            className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition cursor-pointer"
                            title="Hapus TP ini"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}

            {(!selectedSubject?.tujuanPembelajaran || selectedSubject.tujuanPembelajaran.length === 0) && (
              <div className="p-8 text-center text-xs text-slate-400 italic bg-slate-50 rounded-2xl border">
                Belum ada butir Tujuan Pembelajaran (TP) untuk mata pelajaran ini. Klik tombol "+ Tambah TP Baru" di atas.
              </div>
            )}
          </div>
        </div>
      )}

      {/* Modal Tambah CP Baru */}
      {isAddCpModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl space-y-4 border border-slate-100 animate-in fade-in zoom-in-95">
            <div className="flex items-center justify-between border-b pb-3">
              <h3 className="font-display font-black text-base text-slate-900 flex items-center gap-2">
                <Plus className="w-5 h-5 text-amber-600" /> Tambah Capaian Pembelajaran (CP) Baru
              </h3>
              <button
                type="button"
                onClick={() => setIsAddCpModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-full cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleAddNewCp} className="space-y-3.5">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Nama Mata Pelajaran / Kompetensi:
                </label>
                <select
                  value={isCustomMapel ? '__CUSTOM__' : newCpName}
                  onChange={(e) => handleSelectSubjectForCp(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-xs font-bold bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-500 shadow-2xs"
                >
                  <option value="">-- Pilih Mata Pelajaran yang Sudah Ada --</option>
                  {currentClassSubjects.map((s) => (
                    <option key={s.id} value={s.name}>
                      {s.name} ({s.code}) — {s.tujuanPembelajaran?.length || 0} TP Terdaftar
                    </option>
                  ))}
                  <option value="__CUSTOM__">+ Tambah Mata Pelajaran Baru Lainnya...</option>
                </select>

                {isCustomMapel && (
                  <div className="mt-2 animate-in fade-in">
                    <input
                      type="text"
                      value={customMapelName}
                      onChange={(e) => {
                        setCustomMapelName(e.target.value);
                        if (!newCpCode || newCpCode.startsWith('CUSTOM')) {
                          setNewCpCode(e.target.value ? e.target.value.substring(0, 4).toUpperCase() + '-TP1' : '');
                        }
                      }}
                      placeholder="Ketik nama mata pelajaran baru..."
                      required
                      className="w-full px-3 py-2 rounded-xl border-2 border-amber-400 text-xs font-bold text-slate-900 focus:outline-none bg-amber-50/30"
                    />
                  </div>
                )}
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-bold text-slate-700">Kode Singkat Mapel:</label>
                  <span className="text-[10px] font-extrabold text-amber-800 bg-amber-100 px-2 py-0.5 rounded-md border border-amber-200">
                    ⚡ Otomatis sesuai TP ({newCpCode || '-'})
                  </span>
                </div>
                <input
                  type="text"
                  value={newCpCode}
                  onChange={(e) => setNewCpCode(e.target.value)}
                  placeholder="Contoh: PAI-TP4 / KODING-TP1"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono font-bold uppercase bg-slate-50 text-slate-800 focus:bg-white"
                />
                <p className="text-[10px] text-slate-400 mt-1">
                  Kode otomatis disesuaikan dengan kode mapel dan urutan TP berikutnya yang ada.
                </p>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Deskripsi Lengkap CP:</label>
                <textarea
                  rows={4}
                  value={newCpDescription}
                  onChange={(e) => setNewCpDescription(e.target.value)}
                  placeholder="Tuliskan capaian pembelajaran yang diharapkan untuk peserta didik..."
                  required
                  className="w-full p-2.5 rounded-xl border border-slate-300 text-xs font-medium leading-relaxed focus:outline-none focus:ring-2 focus:ring-amber-500"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsAddCpModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-black cursor-pointer shadow-sm"
                >
                  Simpan CP Baru
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Tambah TP Baru */}
      {isAddTpModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl space-y-4 border border-slate-100 animate-in fade-in zoom-in-95">
            <div className="flex items-center justify-between border-b pb-3">
              <h3 className="font-display font-black text-base text-slate-900 flex items-center gap-2">
                <Plus className="w-5 h-5 text-emerald-600" /> Tambah Tujuan Pembelajaran (TP) Baru
              </h3>
              <button
                type="button"
                onClick={() => setIsAddTpModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-full cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleAddNewTp} className="space-y-3">
              <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
                Mata Pelajaran: <strong>{selectedSubject?.name}</strong>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Butir Tujuan Pembelajaran (TP Ke-{(selectedSubject?.tujuanPembelajaran?.length || 0) + 1}):
                </label>
                <textarea
                  rows={4}
                  value={newTpText}
                  onChange={(e) => setNewTpText(e.target.value)}
                  placeholder="Contoh: Peserta didik mampu mengidentifikasi dan membedakan jenis-jenis sudut..."
                  required
                  className="w-full p-2.5 rounded-xl border border-slate-300 text-xs font-medium leading-relaxed"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsAddTpModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black cursor-pointer shadow-sm"
                >
                  Simpan TP Baru
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 3.3 KKTP */}
      {subType === 'kktp' && (() => {
        const inclusionStudentsInClass = students.filter(
          (st) =>
            st.kelas === selectedClass &&
            (st.learningStatus === 'inklusi' || isSiswaInklusi(st.kebutuhanKhusus))
        );
        const totalInclusionStudents = students.filter(
          (st) => st.learningStatus === 'inklusi' || isSiswaInklusi(st.kebutuhanKhusus)
        ).length;
        const selectedInklusiInfo = getEffectiveInclusionKktpForSubject(
          selectedClass,
          selectedSubject,
          selectedSubject?.kktp || 76,
          inklusiKktpMap,
          activeYear,
          activeSemester
        );

        const handleSaveInklusiSubjectAmbang = (sub: Subject, rawVal: number, silent = false) => {
          if (isReadOnly) return;
          const clamped = clampKktpAmbang(rawVal);
          const nextMap = saveInclusionKktpForClassSubject({
            kelas: selectedClass,
            subject: sub,
            kktp: clamped,
            year: activeYear,
            semester: activeSemester,
            npsn: profile?.npsn,
            updatedBy: activeUser?.name || 'guru',
          });
          setInklusiKktpMap(nextMap);
          if (!silent) {
            showToast(
              `KKTP Inklusi ${sub.name} (${activeSemester} • ${activeYear}) diatur ke ${clamped} (sinkron se-jenjang ${gradeSiblingsLabel} & e-Rapor)!`,
              'success'
            );
          }
        };

        return (
          <div className="space-y-6">
            {/* Switcher Reguler vs Inklusi */}
            <div className="bg-white p-4 rounded-3xl shadow-xs border border-slate-100 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setKktpMode('reguler')}
                  className={`px-4 py-2 rounded-2xl text-xs font-display font-black transition cursor-pointer ${
                    kktpMode === 'reguler'
                      ? 'bg-amber-600 text-white shadow-sm'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  KKTP Reguler &amp; Interval Nilai
                </button>
                <button
                  type="button"
                  onClick={() => setKktpMode('inklusi')}
                  className={`px-4 py-2 rounded-2xl text-xs font-display font-black transition cursor-pointer flex items-center gap-2 ${
                    kktpMode === 'inklusi'
                      ? 'bg-teal-600 text-white shadow-sm'
                      : 'bg-teal-50 text-teal-900 border border-teal-200 hover:bg-teal-100'
                  }`}
                >
                  <span>KKTP Inklusi (PDBK) &amp; Rentang Interval</span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-mono ${
                      kktpMode === 'inklusi'
                        ? 'bg-white/20 text-white'
                        : 'bg-teal-200/80 text-teal-950'
                    }`}
                  >
                    {inclusionStudentsInClass.length} di {selectedClass} ({totalInclusionStudents} Sekolah)
                  </span>
                </button>
              </div>

              <div className="flex items-center gap-1.5 bg-amber-50 border border-amber-300 px-3 py-1.5 rounded-xl shadow-2xs">
                <GraduationCap className="w-4 h-4 text-amber-700" />
                <span className="text-[11px] font-bold text-amber-950">Rombel:</span>
                <select
                  value={selectedClass}
                  onChange={(e) => setSelectedClass(e.target.value)}
                  className="bg-white border border-amber-300 rounded-lg px-2 py-0.5 text-xs font-black text-amber-950 cursor-pointer outline-none"
                >
                  {CLASSES_LIST.map((cls) => (
                    <option key={cls} value={cls}>
                      {cls}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {kktpMode === 'reguler' ? (
              <>
                <KKTPIntervalSimulator
                  initialAmbang={selectedSubject?.kktp || 76}
                  subjectLabel={selectedSubject?.name}
                  readOnly={isReadOnly}
                  onApplyAmbang={async (newAmbang) => {
                    if (isReadOnly || !selectedSubject) return;
                    const savedSubj: Subject = { ...selectedSubject, kktp: newAmbang };
                    const updated = currentClassSubjects.map((s) =>
                      s.id === selectedSubject.id ? savedSubj : s
                    );
                    saveStoredSubjectsForClass(selectedClass, updated, activeYear, activeSemester);
                    onUpdateSubjects?.(updated, selectedClass);
                    const isDefaultTerm = isDefaultInitialTerm(activeYear, activeSemester);
                    const termSeg = makeTermSegment(activeYear, activeSemester);
                    const kktpLocalKey = isDefaultTerm
                      ? IMMUTABLE_LOCAL_KEYS.KKTP_SETTINGS
                      : `${IMMUTABLE_LOCAL_KEYS.KKTP_SETTINGS}__${termSeg}`;
                    const existingKktpMap = readLocalJsonWithMigration<Record<string, any>>(
                      kktpLocalKey,
                      [],
                      {}
                    );
                    const kktpEntry = {
                      kelas: selectedClass,
                      subjectId: selectedSubject.id,
                      subjectName: selectedSubject.name,
                      kktp: newAmbang,
                      tahunPelajaran: activeYear,
                      semester: activeSemester,
                      updatedAt: new Date().toISOString(),
                      updatedBy: activeUser?.name || 'guru',
                    };
                    writeImmutableLocalJson(kktpLocalKey, {
                      ...existingKktpMap,
                      [`${selectedClass}__${selectedSubject.id}`]: kktpEntry,
                    });
                    try {
                      const [mergeRes] = await Promise.all([
                        safeMergeBundledField({
                          bundleId: IMMUTABLE_BUNDLE_IDS.KKTP_SETTINGS,
                          rootField: isDefaultTerm ? 'byClassAndSubject' : 'byTerm',
                          entryKey: isDefaultTerm
                            ? `${selectedClass}__${selectedSubject.id}`
                            : `${termSeg}__${selectedClass}__${selectedSubject.id}`,
                          entryValue: kktpEntry,
                          npsn: profile?.npsn,
                        }),
                        saveSingleSubjectCpTpRegulerToCloud({
                          className: selectedClass,
                          subject: savedSubj,
                          year: activeYear,
                          semester: activeSemester,
                          updatedBy: activeUser?.name || 'guru',
                          npsn: profile?.npsn,
                        }),
                      ]);
                      if (!mergeRes.ok && mergeRes.error) {
                        showToast(`Gagal menyimpan KKTP ke Firestore: ${mergeRes.error}`, 'error');
                        return;
                      }
                      showToast(
                        `Ambang KKTP ${selectedSubject.name} (${activeSemester} • ${activeYear}) diperbarui menjadi ${newAmbang} & disimpan ke Firestore!`,
                        'success'
                      );
                    } catch (err) {
                      showToast(
                        `Gagal menyimpan KKTP ke Firestore: ${formatFirebaseTechnicalError(err).display}`,
                        'error'
                      );
                    }
                  }}
                />

                <div className="bg-white p-6 rounded-3xl shadow-md border border-slate-100 space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
                    <div>
                      <span className="text-xs font-extrabold uppercase bg-amber-100 text-amber-900 px-3 py-1 rounded-full">
                        Menu 3. Kurikulum &amp; Perangkat
                      </span>
                      <h2 className="text-xl font-display font-black text-slate-800 mt-1 flex items-center gap-2">
                        <CheckSquare className="w-5 h-5 text-amber-600" /> Tabel Interval KKTP Reguler per Mapel ({selectedClass} • {faseName})
                      </h2>
                      <p className="text-xs text-slate-500">
                        Dihitung otomatis menggunakan rumus baku i = (100 − Ambang KKTP) / 3 untuk kategori PI, C, B, dan SB.
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        value={selectedSubjectId}
                        onChange={(e) => setSelectedSubjectId(e.target.value)}
                        className="px-3 py-1.5 rounded-xl border border-amber-300 bg-white text-xs font-black text-slate-800"
                      >
                        {currentClassSubjects.map((s) => (
                          <option key={s.id} value={s.id}>{s.name}</option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="overflow-x-auto rounded-2xl border border-slate-200">
                    <table className="w-full text-xs text-left">
                      <thead className="bg-slate-100 text-slate-700 font-extrabold border-b">
                        <tr>
                          <th className="p-3">Mata Pelajaran</th>
                          <th className="p-3 text-center">Ambang KKTP</th>
                          <th className="p-3 text-center">Lebar (i)</th>
                          <th className="p-3">PI (Belum Tuntas)</th>
                          <th className="p-3">C (Tuntas)</th>
                          <th className="p-3">B (Tuntas)</th>
                          <th className="p-3">SB (Tuntas)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {currentClassSubjects.map((s) => {
                          const iv = computeKktpIntervals(s.kktp || 76);
                          const [pi, c, b, sb] = iv.brackets;
                          return (
                            <tr
                              key={s.id}
                              onClick={() => setSelectedSubjectId(s.id)}
                              className={`cursor-pointer hover:bg-amber-50/40 ${
                                s.id === selectedSubjectId ? 'bg-amber-50/70' : ''
                              }`}
                            >
                              <td className="p-3 font-bold text-slate-800">{s.name}</td>
                              <td className="p-3 text-center font-mono font-black text-rose-700">{iv.ambang}</td>
                              <td className="p-3 text-center font-mono text-slate-600">{iv.intervalLabel}</td>
                              <td className="p-3 font-mono text-rose-700">{pi.min}–{pi.max}</td>
                              <td className="p-3 font-mono text-amber-800">{c.min}–{c.max}</td>
                              <td className="p-3 font-mono text-sky-800 font-bold">{b.min}–{b.max}</td>
                              <td className="p-3 font-mono text-emerald-800 font-bold">{sb.min}–{sb.max}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            ) : (
              <>
                <div className="p-4 rounded-2xl bg-teal-50 border border-teal-200 text-xs text-teal-950 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="font-display font-black text-sm text-teal-900">
                      Koneksi Otomatis KKTP Inklusi → Nilai Akhir &amp; e-Rapor
                    </div>
                    <p className="text-[11px] text-teal-800 mt-0.5 leading-relaxed">
                      Setiap perubahan <strong>Ambang KKTP Inklusi</strong> &amp; rentang interval (<strong>PI, C, B, SB</strong>) langsung menjadi acuan ketuntasan pada <strong>Input Nilai Akhir</strong> serta ditampilkan di <strong>Pratinjau &amp; PDF e-Rapor</strong> khusus peserta didik berstatus <strong>Inklusi / PDBK</strong> (tersinkron se-jenjang {gradeSiblingsLabel}).
                    </p>
                  </div>
                </div>

                <KKTPIntervalSimulator
                  variant="inklusi"
                  initialAmbang={selectedInklusiInfo.ambang}
                  subjectLabel={`Inklusi • ${selectedSubject?.name || 'Umum'}`}
                  readOnly={isReadOnly}
                  applyButtonLabel="Terapkan KKTP Inklusi ke Mapel Ini"
                  applyAllButtonLabel={`Terapkan ke Semua Mapel ${selectedClass}`}
                  onApplyAmbang={(newAmbang) => {
                    if (!selectedSubject) return;
                    handleSaveInklusiSubjectAmbang(selectedSubject, newAmbang);
                  }}
                  onApplyAllSubjects={(newAmbang) => {
                    if (isReadOnly) return;
                    const clamped = clampKktpAmbang(newAmbang);
                    const nextMap = saveInclusionKktpForAllSubjectsInClass({
                      kelas: selectedClass,
                      subjects: currentClassSubjects,
                      kktp: clamped,
                      year: activeYear,
                      semester: activeSemester,
                      npsn: profile?.npsn,
                      updatedBy: activeUser?.name || 'guru',
                    });
                    setInklusiKktpMap(nextMap);
                    showToast(
                      `Seluruh mapel inklusi jenjang ${gradeSiblingsLabel} diatur ke Ambang ${clamped} dan tersambung ke e-Rapor!`,
                      'success'
                    );
                  }}
                />

                <div className="bg-white p-6 rounded-3xl shadow-md border border-slate-100 space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
                    <div>
                      <span className="text-xs font-extrabold uppercase bg-teal-100 text-teal-900 px-3 py-1 rounded-full">
                        KKTP Khusus Peserta Didik Berkebutuhan Khusus (PDBK)
                      </span>
                      <h2 className="text-xl font-display font-black text-slate-800 mt-1 flex items-center gap-2">
                        <CheckSquare className="w-5 h-5 text-teal-600" /> Tabel Rentang Interval Nilai KKTP Inklusi ({selectedClass} • {faseName})
                      </h2>
                      <p className="text-xs text-slate-500">
                        Klik baris mata pelajaran untuk simulasi, atau ubah langsung angka <strong>Ambang Inklusi</strong> di tabel untuk menyimpan intervalnya.
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        value={selectedSubjectId}
                        onChange={(e) => setSelectedSubjectId(e.target.value)}
                        className="px-3 py-1.5 rounded-xl border border-teal-300 bg-white text-xs font-black text-slate-800"
                      >
                        {currentClassSubjects.map((s) => (
                          <option key={s.id} value={s.id}>{s.name}</option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="overflow-x-auto rounded-2xl border border-slate-200">
                    <table className="w-full text-xs text-left">
                      <thead className="bg-teal-50/90 text-teal-950 font-extrabold border-b border-teal-200">
                        <tr>
                          <th className="p-3">Mata Pelajaran</th>
                          <th className="p-3 text-center">KKTP Reguler</th>
                          <th className="p-3 text-center">Ambang Inklusi</th>
                          <th className="p-3 text-center">Lebar (i)</th>
                          <th className="p-3">PI (Perlu Intervensi)</th>
                          <th className="p-3">C (Tuntas Minimal)</th>
                          <th className="p-3">B (Tuntas Optimal)</th>
                          <th className="p-3">SB (Sangat Baik)</th>
                          <th className="p-3 text-center">Sumber</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {currentClassSubjects.map((s) => {
                          const info = getEffectiveInclusionKktpForSubject(
                            selectedClass,
                            s,
                            s.kktp || 76,
                            inklusiKktpMap,
                            activeYear,
                            activeSemester
                          );
                          const iv = computeKktpIntervals(info.ambang);
                          const [pi, c, b, sb] = iv.brackets;
                          return (
                            <tr
                              key={s.id}
                              onClick={() => setSelectedSubjectId(s.id)}
                              className={`cursor-pointer hover:bg-teal-50/40 ${
                                s.id === selectedSubjectId ? 'bg-teal-50/75' : ''
                              }`}
                            >
                              <td className="p-3 font-bold text-slate-800">{s.name}</td>
                              <td className="p-3 text-center font-mono text-slate-500 font-bold">
                                {s.kktp || 76}
                              </td>
                              <td
                                className="p-2.5 text-center"
                                onClick={(e) => e.stopPropagation()}
                              >
                                {isReadOnly ? (
                                  <span className="font-mono font-black text-teal-800">{iv.ambang}</span>
                                ) : (
                                  <input
                                    type="number"
                                    min={40}
                                    max={97}
                                    defaultValue={iv.ambang}
                                    key={`${selectedClass}_${s.id}_${iv.ambang}`}
                                    onBlur={(e) => {
                                      const parsed = Number(e.target.value);
                                      if (Number.isFinite(parsed) && clampKktpAmbang(parsed) !== iv.ambang) {
                                        handleSaveInklusiSubjectAmbang(s, parsed);
                                      }
                                    }}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') {
                                        (e.target as HTMLInputElement).blur();
                                      }
                                    }}
                                    className="w-16 text-center px-2 py-1 rounded-lg border border-teal-300 bg-white font-mono font-black text-teal-900 focus:border-teal-600 outline-none"
                                  />
                                )}
                              </td>
                              <td className="p-3 text-center font-mono text-slate-600">{iv.intervalLabel}</td>
                              <td className="p-3 font-mono text-rose-700 font-semibold">{pi.min}–{pi.max}</td>
                              <td className="p-3 font-mono text-amber-800 font-semibold">{c.min}–{c.max}</td>
                              <td className="p-3 font-mono text-sky-800 font-bold">{b.min}–{b.max}</td>
                              <td className="p-3 font-mono text-emerald-800 font-bold">{sb.min}–{sb.max}</td>
                              <td className="p-3 text-center">
                                {info.isExplicit ? (
                                  <span className="inline-block px-2 py-0.5 rounded-full bg-teal-100 text-teal-900 border border-teal-300 text-[10px] font-black">
                                    Diatur Khusus
                                  </span>
                                ) : (
                                  <span className="inline-block px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[10px] font-bold">
                                    Default (60)
                                  </span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {/* Daftar Siswa Inklusi Terhubung di Rombel Aktif */}
                  <div className="rounded-2xl border border-teal-200 bg-teal-50/40 p-4 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="font-display font-black text-xs text-teal-950 uppercase tracking-wide">
                        Peserta Didik Inklusi Terhubung di {selectedClass} ({inclusionStudentsInClass.length} Siswa)
                      </h3>
                      <span className="text-[11px] font-bold text-teal-800">
                        Otomatis memakai rentang interval KKTP Inklusi di e-Rapor
                      </span>
                    </div>
                    {inclusionStudentsInClass.length === 0 ? (
                      <p className="text-xs text-slate-600">
                        Belum ada siswa yang dipetakan sebagai Inklusi di {selectedClass}. Pengaturan tetap tersimpan untuk jenjang {gradeSiblingsLabel} dan akan otomatis aktif begitu ada siswa dengan Jenis Inklusi di Menu Data Siswa.
                      </p>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                        {inclusionStudentsInClass.map((st) => (
                          <div
                            key={st.id}
                            className="bg-white border border-teal-200 rounded-xl px-3 py-2 flex items-center justify-between gap-2"
                          >
                            <div className="min-w-0">
                              <div className="font-bold text-xs text-slate-900 truncate">{st.nama}</div>
                              <div className="text-[10.5px] text-teal-800 font-semibold truncate">
                                {st.kebutuhanKhusus || 'Inklusi / PDBK'}
                              </div>
                            </div>
                            <span className="px-2 py-0.5 rounded-lg bg-teal-100 text-teal-900 font-mono font-black text-[10px] shrink-0">
                              KKTP {selectedInklusiInfo.ambang}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </>
            )}
          </div>
        );
      })()}

      {/* 3.4 Menu Ekstrakurikuler */}
      {subType === 'ekskul' && (
        <div className="bg-white p-6 rounded-3xl shadow-md border border-slate-100 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div>
              <span className="text-xs font-extrabold uppercase bg-amber-100 text-amber-900 px-3 py-1 rounded-full">
                Menu 3. Kurikulum & Perangkat
              </span>
              <h2 className="text-xl font-display font-black text-slate-800 mt-1 flex items-center gap-2">
                <Award className="w-5 h-5 text-amber-600" /> Ekstrakurikuler SDN Rawa Badak Utara 21
              </h2>
              <p className="text-xs text-slate-500">
                Kegiatan pengembangan minat, bakat, dan karakter siswa di luar jam pembelajaran intrakurikuler.
              </p>
            </div>
          </div>

          {!isReadOnly && (
            <form onSubmit={handleAddEkskul} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 bg-amber-50/60 p-4 rounded-2xl border border-amber-200">
              <div>
                <label className="block text-[11px] font-black text-slate-700 mb-1">Nama Ekstrakurikuler:</label>
                <input
                  type="text"
                  value={newEkskulNama}
                  onChange={(e) => setNewEkskulNama(e.target.value)}
                  placeholder="Contoh: Seni Musik Marawis"
                  required
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs font-bold bg-white focus:border-amber-500 outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-black text-slate-700 mb-1">Nama Pembina (Dropdown Guru):</label>
                <select
                  value={newEkskulPembina}
                  onChange={(e) => setNewEkskulPembina(e.target.value)}
                  required
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs font-bold bg-white focus:border-amber-500 outline-none cursor-pointer"
                >
                  <option value="">-- Pilih Guru Pembina --</option>
                  {teacherList.map((t) => (
                    <option key={t.id || t.nama} value={t.nama}>
                      {t.nama} ({t.penugasan})
                    </option>
                  ))}
                  <option value="Pelatih Profesional Luar">Pelatih Profesional Luar / Mitra</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-black text-slate-700 mb-1">Jadwal (Dropdown Hari):</label>
                <select
                  value={newEkskulHari}
                  onChange={(e) => setNewEkskulHari(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs font-bold bg-white focus:border-amber-500 outline-none cursor-pointer"
                >
                  <option value="Senin">Hari Senin</option>
                  <option value="Selasa">Hari Selasa</option>
                  <option value="Rabu">Hari Rabu</option>
                  <option value="Kamis">Hari Kamis</option>
                  <option value="Jumat">Hari Jumat</option>
                  <option value="Sabtu">Hari Sabtu</option>
                  <option value="Minggu">Hari Minggu</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-black text-slate-700 mb-1">Waktu (Disebelah Jadwal):</label>
                <input
                  type="text"
                  value={newEkskulWaktu}
                  onChange={(e) => setNewEkskulWaktu(e.target.value)}
                  placeholder="Contoh: 13.00 - 15.00 WIB"
                  required
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs font-bold bg-white focus:border-amber-500 outline-none"
                />
              </div>
              <div className="flex items-end">
                <button
                  type="submit"
                  className="w-full bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-white font-display font-black py-2.5 px-4 rounded-xl text-xs flex items-center justify-center gap-1.5 cursor-pointer shadow-xs transition"
                >
                  <Plus className="w-4 h-4" /> Tambah Ekskul
                </button>
              </div>
            </form>
          )}

          {!isDefaultInitialTerm(activeYear, activeSemester) && ekskulList.length === 0 && !isReadOnly && (
            <div className="p-4 rounded-2xl bg-indigo-50 border border-indigo-200 flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-indigo-950">
                <div className="font-display font-black">
                  Daftar Ekstrakurikuler {activeSemester} ({activeYear}) masih kosong
                </div>
                <p className="text-[11px] text-indigo-800 mt-0.5">
                  Tambahkan ekskul baru untuk semester ini atau salin daftar ekskul dari semester sebelumnya.
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  window.dispatchEvent(
                    new CustomEvent('serbu21-open-copy-term-modal', {
                      detail: { initialModule: 'ekskul' },
                    })
                  )
                }
                className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-display font-black text-xs cursor-pointer shadow-xs transition"
              >
                Salin Ekskul dari Semester Sebelumnya
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {ekskulList.map((ek, idx) => {
              const memberCount = ek.anggotaIds?.length || 0;
              return (
                <div key={ek.id || idx} className="p-5 rounded-2xl border border-slate-200 bg-white hover:border-amber-300 hover:shadow-md transition space-y-3 relative group">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-black uppercase text-amber-800 bg-amber-100 px-2.5 py-0.5 rounded-full border border-amber-200">
                      Ekskul {idx + 1}
                    </span>
                    {!isReadOnly && (
                      <button
                        type="button"
                        onClick={() => handleDeleteEkskul(idx, ek.nama)}
                        className="px-2.5 py-1 rounded-xl text-rose-600 bg-rose-50 hover:bg-rose-100 border border-rose-200 transition cursor-pointer flex items-center gap-1 text-[11px] font-black"
                        title={`Hapus Ekskul ${ek.nama}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Hapus</span>
                      </button>
                    )}
                  </div>
                  <h4 className="font-display font-black text-sm text-slate-800 leading-snug">{ek.nama}</h4>
                  <div className="text-xs text-slate-600 flex items-center justify-between gap-1.5 bg-slate-50 p-2.5 rounded-xl border border-slate-100">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="font-extrabold text-amber-700 shrink-0">Pembina:</span>
                      <span className="font-bold text-slate-700 truncate" title={ek.pembina}>{ek.pembina}</span>
                    </div>
                    {!isReadOnly && (
                      <button
                        type="button"
                        onClick={() => handleOpenEditPembina(ek)}
                        className="px-2 py-0.5 rounded-lg bg-amber-100 hover:bg-amber-200 text-amber-900 border border-amber-300 font-bold text-[11px] shrink-0 flex items-center gap-1 cursor-pointer transition shadow-2xs"
                        title="Edit Pembina Ekstrakurikuler"
                      >
                        <Edit3 className="w-3 h-3 text-amber-700" />
                        <span>Edit Pembina</span>
                      </button>
                    )}
                  </div>
                  <div className="flex items-center gap-2 text-[11px] text-slate-500">
                    <span className="flex items-center gap-1 bg-amber-50 text-amber-800 font-extrabold px-2 py-0.5 rounded-lg border border-amber-200/60">
                      <Calendar className="w-3 h-3 text-amber-600" /> {ek.hari}
                    </span>
                    <span className="flex items-center gap-1 bg-slate-100 text-slate-700 font-bold px-2 py-0.5 rounded-lg border border-slate-200">
                      <Clock className="w-3 h-3 text-slate-500" /> {ek.waktu || '13.00 - 15.00 WIB'}
                    </span>
                  </div>

                  {/* Member Counter & Manage Button */}
                  <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-emerald-800 bg-emerald-50 px-2.5 py-1 rounded-xl border border-emerald-200">
                      <Users className="w-3.5 h-3.5 text-emerald-600" />
                      <span>{memberCount} Siswa</span>
                    </span>

                    {!isReadOnly && (
                      <button
                        type="button"
                        onClick={() => {
                          setManagingEkskulId(ek.id || `ek_${idx}`);
                          setMemberClassFilter('all');
                          setMemberSearchQuery('');
                        }}
                        className="px-3 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 font-display font-black text-xs flex items-center gap-1.5 cursor-pointer transition shadow-2xs"
                      >
                        <UserPlus className="w-3.5 h-3.5 text-amber-700" />
                        <span>+ Tambah Anggota</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Modal Kelola Anggota Ekstrakurikuler */}
          {managingEkskulId && (() => {
            const currentManagingEkskul = ekskulList.find((e) => e.id === managingEkskulId);
            if (!currentManagingEkskul) return null;

            const enrolledIds = currentManagingEkskul.anggotaIds || [];
            const filteredStudentList = students.filter((s) => {
              if (memberClassFilter !== 'all' && s.kelas !== memberClassFilter) return false;
              if (
                memberSearchQuery &&
                !s.nama.toLowerCase().includes(memberSearchQuery.toLowerCase()) &&
                !s.nisn.includes(memberSearchQuery)
              ) {
                return false;
              }
              return true;
            });

            return (
              <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
                <div className="bg-white rounded-3xl max-w-3xl w-full p-6 shadow-2xl border border-slate-200 space-y-4 max-h-[90vh] flex flex-col">
                  {/* Modal Header */}
                  <div className="flex items-start justify-between border-b border-slate-100 pb-3">
                    <div>
                      <span className="text-[10px] font-black uppercase text-amber-800 bg-amber-100 px-2.5 py-0.5 rounded-full border border-amber-200">
                        Kelola Keanggotaan
                      </span>
                      <h3 className="font-display font-black text-lg text-slate-800 mt-1 flex items-center gap-2">
                        <Award className="w-5 h-5 text-amber-600" />
                        {currentManagingEkskul.nama}
                      </h3>
                      <p className="text-xs text-slate-500">
                        Centang nama siswa yang mengikuti kegiatan ini. Siswa diperbolehkan memilih lebih dari 1 ekstrakurikuler.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setManagingEkskulId(null)}
                      className="w-8 h-8 rounded-full bg-slate-100 hover:bg-rose-100 text-slate-500 hover:text-rose-600 flex items-center justify-center font-bold"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  {/* Filters & Quick Action bar */}
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 bg-slate-50 p-3.5 rounded-2xl border border-slate-200">
                    <div className="sm:col-span-5">
                      <div className="relative">
                        <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                        <input
                          type="text"
                          value={memberSearchQuery}
                          onChange={(e) => setMemberSearchQuery(e.target.value)}
                          placeholder="Cari nama siswa / NISN..."
                          className="w-full pl-9 pr-3 py-1.5 rounded-xl border border-slate-300 text-xs bg-white font-medium outline-none focus:border-amber-500"
                        />
                      </div>
                    </div>

                    <div className="sm:col-span-4">
                      <select
                        value={memberClassFilter}
                        onChange={(e) => setMemberClassFilter(e.target.value)}
                        className="w-full px-3 py-1.5 rounded-xl border border-slate-300 text-xs bg-white font-bold text-slate-800 outline-none"
                      >
                        <option value="all">Semua Kelas</option>
                        {['Kelas 1A', 'Kelas 1B', 'Kelas 2A', 'Kelas 2B', 'Kelas 3A', 'Kelas 3B', 'Kelas 4A', 'Kelas 4B', 'Kelas 5A', 'Kelas 5B', 'Kelas 6A', 'Kelas 6B'].map((k) => (
                          <option key={k} value={k}>{k}</option>
                        ))}
                      </select>
                    </div>

                    <div className="sm:col-span-3 flex items-center justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleSelectAllClassMembers(currentManagingEkskul.id!, memberClassFilter)}
                        className="px-2.5 py-1.5 rounded-xl bg-emerald-600 text-white font-bold text-[11px] hover:bg-emerald-700 cursor-pointer shadow-xs transition"
                        title="Pilih seluruh siswa pada kelas terpilih"
                      >
                        Pilih Semua
                      </button>
                      <button
                        type="button"
                        onClick={() => handleClearClassMembers(currentManagingEkskul.id!, memberClassFilter)}
                        className="px-2.5 py-1.5 rounded-xl bg-slate-200 hover:bg-rose-100 text-slate-700 hover:text-rose-700 font-bold text-[11px] cursor-pointer transition"
                        title="Kosongkan pilihan pada kelas terpilih"
                      >
                        Kosongkan
                      </button>
                    </div>
                  </div>

                  {/* Student Checkbox List */}
                  <div className="flex-1 overflow-y-auto space-y-2 pr-1 max-h-96">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {filteredStudentList.map((s) => {
                        const isEnrolled = enrolledIds.includes(s.id);
                        // Other ekskuls joined by this student
                        const otherEkskuls = ekskulList
                          .filter((ek) => ek.id !== currentManagingEkskul.id && ek.anggotaIds?.includes(s.id))
                          .map((ek) => ek.nama);

                        return (
                          <label
                            key={s.id}
                            className={`flex items-start gap-2.5 p-3 rounded-2xl border text-xs cursor-pointer transition select-none ${
                              isEnrolled
                                ? 'bg-amber-50/80 border-amber-400 text-slate-900 shadow-2xs'
                                : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={isEnrolled}
                              onChange={() => handleToggleMember(currentManagingEkskul.id!, s.id)}
                              className="mt-0.5 w-4 h-4 rounded text-amber-600 accent-amber-600 shrink-0"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center justify-between gap-1">
                                <span className="font-bold text-slate-900 truncate">{s.nama}</span>
                                <span className="text-[10px] font-extrabold bg-slate-100 text-slate-700 px-1.5 py-0.5 rounded shrink-0">
                                  {s.kelas}
                                </span>
                              </div>
                              <div className="text-[10px] font-mono text-slate-500 mt-0.5">NISN: {s.nisn}</div>
                              {otherEkskuls.length > 0 && (
                                <div className="text-[10px] text-amber-700 font-bold truncate mt-1">
                                  ✓ Ikut: {otherEkskuls.join(', ')}
                                </div>
                              )}
                            </div>
                          </label>
                        );
                      })}
                    </div>

                    {filteredStudentList.length === 0 && (
                      <div className="p-8 text-center text-xs text-slate-400 italic">
                        Tidak ada siswa yang cocok dengan filter pencarian.
                      </div>
                    )}
                  </div>

                  {/* Modal Footer */}
                  <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
                    <span className="text-xs font-bold text-slate-600">
                      Total Anggota Terpilih: <strong className="text-amber-700 text-sm font-black">{enrolledIds.length} Siswa</strong>
                    </span>

                    <button
                      type="button"
                      onClick={() => {
                        setManagingEkskulId(null);
                        showToast(`Data keanggotaan ${currentManagingEkskul.nama} berhasil disimpan!`, 'success');
                      }}
                      className="px-6 py-2 rounded-2xl bg-gradient-to-r from-amber-500 to-amber-600 text-white font-display font-black text-xs hover:from-amber-600 hover:to-amber-700 shadow-md cursor-pointer transition"
                    >
                      Selesai &amp; Simpan Anggota
                    </button>
                  </div>
                </div>
              </div>
            );
          })()}

          {/* Modal Edit Pembina Ekstrakurikuler */}
          {editingPembinaEkskul && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
              <div className="bg-white rounded-3xl shadow-2xl max-w-md w-full p-6 space-y-4 border border-slate-200 animate-in fade-in zoom-in-95 duration-200">
                <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-xl bg-amber-500 text-white flex items-center justify-center font-bold shadow-xs">
                      <Award className="w-5 h-5" />
                    </div>
                    <div>
                      <h3 className="font-display font-black text-slate-800 text-sm">Edit Pembina Ekstrakurikuler</h3>
                      <p className="text-[11px] text-amber-800 font-extrabold">{editingPembinaEkskul.nama}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setEditingPembinaEkskul(null)}
                    className="text-slate-400 hover:text-slate-600 p-1.5 rounded-xl hover:bg-slate-100 transition"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-black text-slate-700 mb-1">
                      Pilih dari Daftar Guru Sekolah:
                    </label>
                    <select
                      value={tempPembinaName}
                      onChange={(e) => setTempPembinaName(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs font-bold bg-white focus:border-amber-500 outline-none cursor-pointer"
                    >
                      <option value="">-- Pilih Guru Sekolah --</option>
                      {teacherList.map((t) => (
                        <option key={t.id || t.nama} value={t.nama}>
                          {t.nama} ({t.penugasan})
                        </option>
                      ))}
                      <option value="Pelatih Profesional Luar">Pelatih Profesional Luar / Mitra</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-black text-slate-700 mb-1">
                      Atau Ketik Manual Nama Pembina &amp; Gelar:
                    </label>
                    <input
                      type="text"
                      value={tempPembinaName}
                      onChange={(e) => setTempPembinaName(e.target.value)}
                      placeholder="Contoh: Budi Santoso, M.Pd."
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs font-bold bg-white focus:border-amber-500 outline-none"
                    />
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setEditingPembinaEkskul(null)}
                    className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer transition"
                  >
                    Batal
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveEditPembina}
                    className="px-5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-black flex items-center gap-1.5 cursor-pointer shadow-xs transition"
                  >
                    <Save className="w-3.5 h-3.5" /> Simpan Pembina
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ============================================================== */}
      {/* 3.5 MENU KOKURIKULER (MAKSIMAL 3 DIMENSI PROFIL LULUSAN) */}
      {/* ============================================================== */}
      {subType === 'kokurikuler' && (
        <div className="space-y-6">
          {/* CARD 1: PENGATURAN NAMA PROYEK, PILIHAN DIMENSI & INDIKATOR */}
          <div className="bg-white rounded-3xl p-6 border-2 border-emerald-400 shadow-sm space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-emerald-100 pb-3">
              <div>
                <h3 className="font-display font-black text-sm sm:text-base text-slate-900 flex items-center gap-2">
                  <span className="text-emerald-600">🌱</span> 1. Pengaturan Proyek &amp; Dimensi Profil Lulusan (Maksimal 3 Dimensi)
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Rombel {selectedClass} • {activeSemester} ({activeYear}) — otomatis masuk ke e-Rapor Merdeka.
                </p>
              </div>
              <span className={`text-xs font-display font-black px-3 py-1 rounded-full border self-start sm:self-auto ${
                isMaxDimensionsReached
                  ? 'bg-amber-100 text-amber-900 border-amber-300'
                  : 'bg-emerald-100/70 text-emerald-800 border-emerald-300'
              }`}>
                Terpilih: {activeCheckedDimensions.length} / {MAX_KOKURIKULER_DIMENSIONS} Dimensi
              </span>
            </div>

            {isMaxDimensionsReached && (
              <div className="p-3 rounded-2xl bg-amber-50 border border-amber-300 text-amber-950 text-xs flex items-center gap-2 font-semibold">
                <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                <span>Maksimal 3 Dimensi Profil Lulusan telah dipilih; hapus centang salah satu untuk mengganti.</span>
              </div>
            )}

            {/* Row 1: Tema & Deskripsi */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <div className="lg:col-span-5 space-y-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Tema Kokurikuler (Dropdown):
                  </label>
                  <select
                    value={temaProyek}
                    onChange={(e) => setTemaProyek(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-2xl border border-slate-300 bg-white text-xs font-bold text-slate-800 outline-none truncate"
                  >
                    <option value="Gerakan 7 Kebiasaan Anak Indonesia Hebat & Gaya Hidup Berkelanjutan">
                      Gerakan 7 Kebiasaan Anak Indonesia Hebat &amp; Gaya Hidup Berkelanjutan
                    </option>
                    <option value="Kearifan Lokal - Pelestarian Ondel-Ondel & Budaya Betawi Pesisir">
                      Kearifan Lokal - Pelestarian Ondel-Ondel &amp; Budaya Betawi Pesisir
                    </option>
                    <option value="Bhinneka Tunggal Ika - Menjaga Toleransi & Kerukunan Warga Sekolah">
                      Bhinneka Tunggal Ika - Menjaga Toleransi &amp; Kerukunan Warga Sekolah
                    </option>
                    <option value="Bangunlah Jiwa dan Raganya - Stop Bullying & Hidup Bersih">
                      Bangunlah Jiwa dan Raganya - Stop Bullying &amp; Hidup Bersih
                    </option>
                    <option value="Suara Demokrasi - Pemilihan Ketua Kelas & Musyawarah">
                      Suara Demokrasi - Pemilihan Ketua Kelas &amp; Musyawarah
                    </option>
                    <option value="Rekayasa dan Teknologi - Pemanfaatan Sampah & Hidroponik">
                      Rekayasa dan Teknologi - Pemanfaatan Sampah &amp; Hidroponik
                    </option>
                    <option value="Kewirausahaan - Kreasi Kerajinan Daur Ulang Ramah Lingkungan">
                      Kewirausahaan - Kreasi Kerajinan Daur Ulang Ramah Lingkungan
                    </option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Nama Proyek Kokurikuler:
                  </label>
                  <input
                    type="text"
                    value={namaProyek}
                    onChange={(e) => setNamaProyek(e.target.value)}
                    placeholder="Contoh: Napas Hijau: Tanam, Kompos, Lestari!"
                    className="w-full px-3.5 py-2.5 rounded-2xl border border-slate-300 bg-white text-xs font-bold text-slate-800 outline-none"
                  />
                </div>
              </div>

              <div className="lg:col-span-7">
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Deskripsi Ringkas Kegiatan Proyek:
                </label>
                <textarea
                  rows={4}
                  value={deskripsiProyek}
                  onChange={(e) => setDeskripsiProyek(e.target.value)}
                  placeholder="Peserta didik melaksanakan kegiatan..."
                  className="w-full p-3 rounded-2xl border border-slate-300 bg-white text-xs text-slate-800 leading-relaxed outline-none resize-none font-medium"
                />
              </div>
            </div>

            {/* SUB-CARD: CEKLIS DIMENSI & PILIH INDIKATOR */}
            <div className="p-4 sm:p-5 rounded-3xl border border-emerald-300 bg-emerald-50/20 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-emerald-200/60 pb-2.5">
                <span className="font-display font-black text-xs text-emerald-950 flex items-center gap-1.5">
                  <CheckSquare className="w-4 h-4 text-emerald-700" />
                  Pilih Maksimal 3 dari 8 Dimensi Profil Lulusan yang Dinilai pada Semester Ini:
                </span>
                {!isReadOnly && (
                  <div className="flex items-center gap-3 text-xs font-display font-black text-emerald-700 self-end sm:self-auto">
                    <button
                      type="button"
                      onClick={handleResetDefaultDimensi}
                      className="hover:underline cursor-pointer"
                    >
                      Reset Default (3 Dimensi)
                    </button>
                  </div>
                )}
              </div>

              {/* Selector Row: Pilih Dimensi, Pilih Elemen, Button Terapkan */}
              <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
                <div className={isReadOnly ? 'md:col-span-6' : 'md:col-span-5'}>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    Pilih Dimensi (Dropdown):
                  </label>
                  <select
                    value={selectedDimensiDropdown}
                    disabled={isReadOnly}
                    onChange={(e) => setSelectedDimensiDropdown(e.target.value)}
                    className="w-full px-3 py-2 rounded-2xl border border-slate-300 bg-white text-xs font-bold text-slate-800 outline-none truncate disabled:bg-slate-100"
                  >
                    {dimensiList.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.judul}
                      </option>
                    ))}
                  </select>
                </div>

                <div className={isReadOnly ? 'md:col-span-6' : 'md:col-span-5'}>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    Pilih Elemen / Indikator (Dropdown):
                  </label>
                  <select
                    disabled={isReadOnly}
                    className="w-full px-3 py-2 rounded-2xl border border-slate-300 bg-white text-xs font-medium text-slate-800 outline-none truncate disabled:bg-slate-100"
                  >
                    <option>
                      {dimensiList.find((d) => d.id === selectedDimensiDropdown)?.elemen}
                    </option>
                  </select>
                </div>

                {!isReadOnly && (
                  <div className="md:col-span-2">
                    <button
                      type="button"
                      onClick={handleApplyDropdownDimensi}
                      disabled={
                        isMaxDimensionsReached &&
                        !dimensiList.find((d) => d.id === selectedDimensiDropdown)?.checked
                      }
                      className="w-full bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-display font-black px-4 py-2 rounded-2xl text-xs flex items-center justify-center gap-1.5 cursor-pointer shadow-xs transition"
                    >
                      <Check className="w-4 h-4" /> Terapkan &amp; Ceklis
                    </button>
                  </div>
                )}
              </div>

              {/* 8 Dimensi Items List with strict 3-dimension limit */}
              <div className="space-y-2.5 pt-2">
                {dimensiList.map((dim) => {
                  const isLockedByLimit = !dim.checked && isMaxDimensionsReached;
                  return (
                    <div
                      key={dim.id}
                      onClick={() => !isLockedByLimit && handleToggleDimensi(dim.id)}
                      title={
                        isLockedByLimit
                          ? 'Maksimal 3 Dimensi Profil Lulusan telah dipilih; hapus centang salah satu untuk mengganti'
                          : undefined
                      }
                      className={`p-3.5 rounded-2xl border transition flex items-center justify-between gap-3 ${
                        isLockedByLimit
                          ? 'bg-slate-100 border-slate-200 opacity-50 cursor-not-allowed'
                          : dim.checked
                          ? 'bg-white border-emerald-400 shadow-xs ring-1 ring-emerald-200 cursor-pointer'
                          : 'bg-slate-50/70 border-slate-200 opacity-80 hover:opacity-100 cursor-pointer'
                      }`}
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        <input
                          type="checkbox"
                          checked={dim.checked}
                          disabled={isReadOnly || isLockedByLimit}
                          onChange={() => {}}
                          className="w-4 h-4 mt-1 rounded text-emerald-600 cursor-pointer disabled:cursor-not-allowed"
                        />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <h4 className="font-display font-black text-xs text-slate-900 truncate">
                              {dim.judul}
                            </h4>
                            <span className="text-[10px] font-medium text-slate-500 bg-slate-100 px-2 py-0.5 rounded-full border border-slate-200">
                              {dim.tag}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-600 mt-0.5 leading-snug">
                            {dim.elemen}
                          </p>
                        </div>
                      </div>

                      <div className="shrink-0">
                        {dim.checked ? (
                          <span className="text-[10px] font-black uppercase text-emerald-800 bg-emerald-100 border border-emerald-300 px-3 py-1 rounded-xl flex items-center gap-1">
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> Dipakai
                          </span>
                        ) : (
                          <span className="text-[10px] font-bold text-slate-400 bg-slate-100 border border-slate-200 px-3 py-1 rounded-xl">
                            {isLockedByLimit ? 'Batas 3 Terpenuhi' : 'Tidak Dipakai'}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* CARD 2: PENILAIAN SISWA KOKURIKULER (BOTTOM CONTAINER MATCHING IMAGE 2) */}
          <div className="bg-white rounded-3xl p-6 border-2 border-slate-200 shadow-sm space-y-5">
            {/* Row: Pilih Siswa Dropdown with Red Border */}
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
              <div className="md:col-span-6">
                <div className="flex items-center gap-2 mb-1">
                  <User className="w-4 h-4 text-rose-600" />
                  <label className="text-xs font-display font-black text-slate-900">
                    Pilih Siswa (Dropdown):
                  </label>
                </div>
                <select
                  value={selectedStudent.id}
                  onChange={(e) => setSelectedStudentId(e.target.value)}
                  className="w-full px-4 py-2.5 rounded-2xl border-2 border-rose-500 bg-white font-display font-black text-xs text-rose-800 outline-none shadow-xs"
                >
                  {activeStudentList.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.nama} ({s.kelas})
                    </option>
                  ))}
                </select>
              </div>

              <div className="md:col-span-4">
                <label className="block text-xs font-display font-bold text-slate-700 mb-1">
                  Pilih Dimensi yang Dinilai (Dropdown):
                </label>
                <div className="h-10 px-3.5 rounded-2xl border border-slate-300 bg-slate-50 flex items-center text-xs font-bold text-slate-700 truncate">
                  📑 Tampilkan Semua Dimensi yang Diceklis ({activeCheckedDimensions.length})
                </div>
              </div>

              {!isReadOnly && (
                <div className="md:col-span-2 pt-5 md:pt-0">
                  <button
                    type="button"
                    onClick={handleSetSemuaMahir}
                    className="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-display font-black px-4 py-2.5 rounded-2xl text-xs flex items-center justify-center gap-1.5 cursor-pointer shadow-xs transition"
                  >
                    <Check className="w-4 h-4" /> Set Semua Mahir
                  </button>
                </div>
              )}
            </div>

            {/* Assessment per active dimension */}
            <div className="space-y-3 pt-1">
              <h4 className="font-display font-black text-xs uppercase tracking-wider text-slate-700">
                Rubrik Capaian Perkembangan Karakter ({selectedStudent.nama}):
              </h4>

              {activeCheckedDimensions.map((dim) => {
                const currentRating = ratings[`${selectedStudent.id}_${dim.id}`] || 'BSH';
                return (
                  <div
                    key={dim.id}
                    className="p-4 rounded-2xl border border-slate-200 bg-slate-50/50 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div>
                      <h5 className="font-display font-black text-xs text-slate-900">{dim.judul}</h5>
                      <p className="text-[11px] text-slate-600 mt-0.5">{dim.elemen}</p>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {[
                        { code: 'MB', label: 'Mulai Berkembang' },
                        { code: 'SB', label: 'Sedang Berkembang' },
                        { code: 'BSH', label: 'Berkembang Sesuai Harapan' },
                        { code: 'SAB', label: 'Sangat Berkembang' },
                      ].map((lvl) => (
                        <button
                          key={lvl.code}
                          type="button"
                          disabled={isReadOnly}
                          onClick={() => {
                            if (isReadOnly) return;
                            setRatings({
                              ...ratings,
                              [`${selectedStudent.id}_${dim.id}`]: lvl.code as KokurikulerPredikatCode,
                            });
                          }}
                          title={lvl.label}
                          className={`px-3 py-1.5 rounded-xl font-display font-black text-xs transition border ${
                            isReadOnly ? 'cursor-default' : 'cursor-pointer'
                          } ${
                            currentRating === lvl.code
                              ? lvl.code === 'SAB'
                                ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                                : lvl.code === 'BSH'
                                ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                                : lvl.code === 'SB'
                                ? 'bg-sky-600 text-white border-sky-600 shadow-xs'
                                : 'bg-amber-500 text-white border-amber-500 shadow-xs'
                              : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-100'
                          }`}
                        >
                          {lvl.code}
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })}

              {activeCheckedDimensions.length === 0 && (
                <div className="p-4 rounded-2xl bg-amber-50 text-amber-900 text-xs text-center border border-amber-200">
                  Belum ada dimensi yang diceklis pada Card 1 di atas. Silakan centang minimal 1 dimensi!
                </div>
              )}
            </div>

            {/* Textarea: Catatan Proses & Apresiasi Proyek Kokurikuler */}
            <div className="space-y-1.5 pt-2">
              <label className="block text-xs font-display font-black text-slate-800">
                Catatan Proses &amp; Apresiasi Proyek Kokurikuler ({selectedStudent.nama}):
              </label>
              <textarea
                rows={3}
                readOnly={isReadOnly}
                value={currentStudentNote}
                onChange={(e) => {
                  if (isReadOnly) return;
                  setStudentNotes({
                    ...studentNotes,
                    [selectedStudent.id]: e.target.value,
                  });
                }}
                className="w-full p-3 rounded-2xl border border-slate-300 bg-white text-xs text-slate-800 leading-relaxed outline-none font-medium resize-none read-only:bg-slate-50"
              />
            </div>

            {/* Save Button */}
            {!isReadOnly && (
              <div className="flex justify-end pt-1">
                <button
                  type="button"
                  onClick={handleSaveStudentAssessment}
                  className="bg-rose-600 hover:bg-rose-700 text-white font-display font-black px-6 py-2.5 rounded-2xl text-xs flex items-center gap-2 cursor-pointer shadow-md transition"
                >
                  <Save className="w-4 h-4" /> Simpan Penilaian Kokurikuler Siswa
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Modal Import CP & TP dari Excel */}
      {isImportCpTpModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl space-y-5 border border-slate-100 animate-in fade-in zoom-in-95">
            <div className="flex items-center justify-between border-b pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center font-black">
                  <FileSpreadsheet className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-display font-black text-base text-slate-900">
                    Import CP &amp; TP dari Excel
                  </h3>
                  <p className="text-xs text-slate-500">
                    Kurikulum Merdeka • SDN Rawa Badak Utara 21
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsImportCpTpModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-full cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-1.5 leading-relaxed">
              <div className="font-black flex items-center gap-1.5 text-amber-950">
                <Sparkles className="w-4 h-4 text-amber-600" /> Sinkronisasi Otomatis Seluruh Rombel Paralel
              </div>
              <p>
                Data CP dan butir TP yang diunggah akan otomatis diperbarui dan disinkronkan ke seluruh rombel paralel pada jenjang yang sama, serta terkoneksi langsung ke <strong>Bank Soal CBT, Input Nilai Akhir, Leger, dan e-Rapor</strong>.
              </p>
            </div>

            {/* Template Download Section */}
            <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5">
              <div className="text-xs font-black text-slate-800">
                Langkah 1: Unduh Format Template Excel Resmi
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => downloadCpTpTemplateXlsx(gradeNum, activeYear, activeSemester)}
                  className="bg-white hover:bg-slate-100 text-slate-800 border border-slate-300 font-display font-extrabold text-xs px-3.5 py-2 rounded-xl flex items-center gap-1.5 cursor-pointer shadow-2xs transition"
                >
                  <Download className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Kelas {gradeNum} ({gradeSiblingsLabel})</span>
                </button>

                <button
                  type="button"
                  onClick={() => downloadCpTpTemplateXlsx(undefined, activeYear, activeSemester)}
                  className="bg-white hover:bg-slate-100 text-slate-800 border border-slate-300 font-display font-extrabold text-xs px-3.5 py-2 rounded-xl flex items-center gap-1.5 cursor-pointer shadow-2xs transition"
                >
                  <Download className="w-3.5 h-3.5 text-indigo-600" />
                  <span>Semua Jenjang (Kelas 1–6)</span>
                </button>
              </div>
            </div>

            {/* File Upload Section */}
            <div className="space-y-2">
              <label className="block text-xs font-black text-slate-800">
                Langkah 2: Pilih Berkas Excel Hasil Pengisian (.xlsx / .xls)
              </label>

              <label className="border-2 border-dashed border-emerald-400 hover:border-emerald-500 bg-emerald-50/40 hover:bg-emerald-50/70 p-6 rounded-2xl flex flex-col items-center justify-center text-center cursor-pointer transition">
                <Upload className="w-8 h-8 text-emerald-600 mb-2" />
                <span className="font-display font-black text-xs text-emerald-950">
                  {isProcessingCpTpImport ? 'Memproses Berkas Excel...' : 'Klik untuk Memilih Berkas Excel'}
                </span>
                <span className="text-[11px] text-slate-500 mt-1">
                  Mendukung format .xlsx dan .xls (Maks. 5 MB)
                </span>
                <input
                  type="file"
                  accept=".xlsx, .xls"
                  disabled={isProcessingCpTpImport}
                  onChange={handleCpTpExcelUpload}
                  className="hidden"
                />
              </label>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setIsImportCpTpModalOpen(false)}
                className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-display font-bold text-xs cursor-pointer"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Modal Konfirmasi Kosongkan CP & TP */}
      {clearingMode && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-md:max-w-md w-full p-6 shadow-2xl border border-rose-200 space-y-5 animate-in zoom-in-95">
            <div className="flex items-center gap-3 text-rose-600">
              <div className="w-12 h-12 rounded-2xl bg-rose-100 flex items-center justify-center shrink-0">
                <AlertCircle className="w-6 h-6" />
              </div>
              <div>
                <h3 className="font-display font-black text-base text-slate-900">
                  {clearingMode === 'reguler'
                    ? 'Kosongkan Seluruh CP & TP Reguler?'
                    : clearingMode === 'inklusi'
                    ? 'Kosongkan Seluruh CP & TP Inklusi?'
                    : 'Kosongkan Semua CP & TP (Reguler & Inklusi)?'}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Tindakan ini permanen dan menghapus seluruh deskripsi CP serta daftar TP dari penyimpanan lokal dan Cloud Firestore. Data yang dihapus tidak dapat dikembalikan.
                </p>
              </div>
            </div>

            <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-xs text-rose-900 font-medium">
              ⚠️ <strong>Peringatan Sistem:</strong> Pastikan Anda telah mencadangkan data penting atau mengekspor template sebelum melakukan pengosongan database kurikulum.
            </div>

            <div className="flex justify-end gap-2.5 pt-2">
              <button
                type="button"
                disabled={isClearing}
                onClick={() => setClearingMode(null)}
                className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={isClearing}
                onClick={() => void handleExecuteClearCpTp()}
                className="px-5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-black shadow-md flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {isClearing ? 'Menghapus Permanen...' : 'Ya, Kosongkan Sekarang'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Edit CP & TP Inklusi / PDBK */}
      {editingInklusiItem && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-200">
          <div className="bg-white rounded-3xl max-w-2xl w-full p-6 shadow-2xl border border-indigo-200 space-y-4 max-h-[90vh] overflow-y-auto animate-in zoom-in-95">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-2xl bg-indigo-100 text-indigo-700 flex items-center justify-center font-black shrink-0">
                  <Edit2 className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-display font-black text-base text-slate-900">
                    Edit CP &amp; TP Inklusi / PDBK
                  </h3>
                  <p className="text-xs text-slate-500">
                    Perbarui rumusan CP &amp; TP adaptif, ambang KKTP, dan penugasan PPI siswa inklusi.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEditingInklusiItem(null)}
                className="p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={(e) => void handleSaveInklusiEdit(e)} className="space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-black text-slate-700 mb-1">Jenis Inklusi / PDBK</label>
                  <select
                    value={editingInklusiItem.jenis_inklusi}
                    onChange={(e) =>
                      setEditingInklusiItem({ ...editingInklusiItem, jenis_inklusi: e.target.value })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white font-bold text-slate-800 outline-none focus:border-indigo-500"
                  >
                    <option value="Semua Jenis Inklusi / PDBK">Semua Jenis Inklusi / PDBK</option>
                    {KEBUTUHAN_KHUSUS_OPTIONS.filter((o) => !o.includes('Tidak Ada')).map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-black text-slate-700 mb-1">Mata Pelajaran</label>
                  <select
                    value={editingInklusiItem.mata_pelajaran}
                    onChange={(e) =>
                      setEditingInklusiItem({ ...editingInklusiItem, mata_pelajaran: e.target.value })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white font-bold text-slate-800 outline-none focus:border-indigo-500"
                  >
                    {currentClassSubjects.map((s) => (
                      <option key={s.id} value={s.name}>
                        {s.name}
                      </option>
                    ))}
                    {!currentClassSubjects.some((s) => s.name === editingInklusiItem.mata_pelajaran) && (
                      <option value={editingInklusiItem.mata_pelajaran}>
                        {editingInklusiItem.mata_pelajaran}
                      </option>
                    )}
                  </select>
                </div>

                <div>
                  <label className="block font-black text-slate-700 mb-1">Jenjang Kelas / Fase</label>
                  <input
                    type="text"
                    value={editingInklusiItem.kelas_fase}
                    onChange={(e) =>
                      setEditingInklusiItem({ ...editingInklusiItem, kelas_fase: e.target.value })
                    }
                    placeholder="Contoh: Fase C / Kelas 6"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-bold text-slate-800 outline-none focus:border-indigo-500"
                  />
                </div>

                <div>
                  <label className="block font-black text-slate-700 mb-1">Semester</label>
                  <select
                    value={editingInklusiItem.semester}
                    onChange={(e) =>
                      setEditingInklusiItem({ ...editingInklusiItem, semester: e.target.value })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white font-bold text-slate-800 outline-none focus:border-indigo-500"
                  >
                    <option value="Semester 1">Semester 1</option>
                    <option value="Semester 2">Semester 2</option>
                    <option value="Semua Semester">Semua Semester</option>
                  </select>
                </div>

                <div>
                  <label className="block font-black text-slate-700 mb-1">Kode CP</label>
                  <input
                    type="text"
                    value={editingInklusiItem.kode_cp}
                    onChange={(e) =>
                      setEditingInklusiItem({ ...editingInklusiItem, kode_cp: e.target.value })
                    }
                    placeholder="CP-INK-01"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono font-bold text-slate-800 outline-none focus:border-indigo-500"
                  />
                </div>

                <div>
                  <label className="block font-black text-slate-700 mb-1">Kode TP</label>
                  <input
                    type="text"
                    value={editingInklusiItem.kode_tp}
                    onChange={(e) =>
                      setEditingInklusiItem({ ...editingInklusiItem, kode_tp: e.target.value })
                    }
                    placeholder="TP-INK-01"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono font-bold text-slate-800 outline-none focus:border-indigo-500"
                  />
                </div>

                <div>
                  <label className="block font-black text-slate-700 mb-1">Ambang KKTP (40 - 95)</label>
                  <input
                    type="number"
                    min={40}
                    max={95}
                    value={editingInklusiItem.ambang_kktp}
                    onChange={(e) =>
                      setEditingInklusiItem({
                        ...editingInklusiItem,
                        ambang_kktp: Number(e.target.value) || 60,
                      })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono font-black text-center text-slate-800 outline-none focus:border-indigo-500"
                  />
                </div>

                <div>
                  <label className="block font-black text-slate-700 mb-1">
                    NISN Siswa (Khusus PPI Individual - Opsional)
                  </label>
                  <input
                    type="text"
                    value={editingInklusiItem.nisn_siswa || ''}
                    onChange={(e) =>
                      setEditingInklusiItem({ ...editingInklusiItem, nisn_siswa: e.target.value })
                    }
                    placeholder="Kosongkan jika berlaku umum"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono text-slate-800 outline-none focus:border-indigo-500"
                  />
                </div>
              </div>

              <div>
                <label className="block font-black text-slate-700 mb-1">
                  Deskripsi Capaian Pembelajaran (CP) Adaptif
                </label>
                <textarea
                  rows={2}
                  value={editingInklusiItem.deskripsi_cp || ''}
                  onChange={(e) =>
                    setEditingInklusiItem({ ...editingInklusiItem, deskripsi_cp: e.target.value })
                  }
                  placeholder="Ringkasan capaian pembelajaran adaptif..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs text-slate-800 outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="block font-black text-slate-700 mb-1">
                  Deskripsi Tujuan Pembelajaran (TP) Adaptif / PPI <span className="text-rose-500">*</span>
                </label>
                <textarea
                  rows={3}
                  required
                  value={editingInklusiItem.deskripsi_tp}
                  onChange={(e) =>
                    setEditingInklusiItem({ ...editingInklusiItem, deskripsi_tp: e.target.value })
                  }
                  placeholder="Tuliskan tujuan pembelajaran adaptif..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 font-medium text-xs text-slate-900 outline-none focus:border-indigo-500"
                />
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setEditingInklusiItem(null)}
                  className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 font-bold hover:bg-slate-50 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSavingInklusiEdit}
                  className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-display font-black flex items-center gap-1.5 shadow-sm cursor-pointer transition"
                >
                  <Save className="w-4 h-4" />
                  <span>{isSavingInklusiEdit ? 'Menyimpan...' : 'Simpan Perubahan'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
};
