import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ClipboardCheck,
  Clock,
  Download,
  Edit3,
  Eye,
  EyeOff,
  FileSpreadsheet,
  FileText,
  Filter,
  HeartHandshake,
  Lock,
  Plus,
  Printer,
  Search,
  ShieldAlert,
  Sparkles,
  Trash2,
  TrendingUp,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import {
  ActiveUser,
  SchoolProfile,
  Student,
  StudentIncidentCategory,
  StudentIncidentRecord,
  StudentIncidentStatus,
  Teacher,
  canAccessStudentIncidents,
  canManageStudentIncidents,
  isBlockedStudentIncidentRole,
  isKepalaSekolahUser,
  isReadOnlyRole,
} from '../../types';
import { ACADEMIC_YEARS, CLASSES_LIST } from '../../utils/storage';
import { getLocalTimeStr, getLocalTodayStr } from '../../utils/dateUtils';
import { doesRecordMatchTerm } from '../../utils/semesterUtils';
import { formatNipLabel, resolveKepalaSekolah, resolveWaliKelas } from '../../utils/teacherSync';
import { isEndiSoepraptoUser } from '../../utils/sarahAttachments';
import {
  PARENT_CATEGORY_BADGE_MAP,
  POSITIVE_INCIDENT_TEMPLATES,
  STUDENT_INCIDENT_CATEGORIES,
  STUDENT_INCIDENT_STATUSES,
  deleteStudentIncident,
  saveStudentIncident,
  subscribeStudentIncidents,
  toggleStudentIncidentVisibility,
  updateStudentIncidentStatus,
} from '../../utils/studentIncidentFirestore';

interface Props {
  activeUser: ActiveUser;
  profile: SchoolProfile;
  students: Student[];
  teachers: Teacher[];
  activeYear: string;
  activeSemester: string;
  activeClass: string;
  showToast: (msg: string, type?: 'success' | 'error') => void;
}

const CATEGORY_STYLE_MAP: Record<
  StudentIncidentCategory,
  { badge: string; border: string; bgSoft: string }
> = {
  'Kedisiplinan & Kehadiran': {
    badge: 'bg-sky-100 text-sky-800 border-sky-200',
    border: 'border-sky-200',
    bgSoft: 'bg-sky-50/50',
  },
  'Keterlibatan & Fokus Belajar': {
    badge: 'bg-indigo-100 text-indigo-800 border-indigo-200',
    border: 'border-indigo-200',
    bgSoft: 'bg-indigo-50/50',
  },
  'Capaian Akademik & Kompetensi': {
    badge: 'bg-amber-100 text-amber-800 border-amber-200',
    border: 'border-amber-200',
    bgSoft: 'bg-amber-50/50',
  },
  'Interaksi Sosial & Regulasi Emosi': {
    badge: 'bg-teal-100 text-teal-800 border-teal-200',
    border: 'border-teal-200',
    bgSoft: 'bg-teal-50/50',
  },
  '7 Kebiasaan Anak Indonesia Hebat & Kemandirian': {
    badge: 'bg-emerald-100 text-emerald-800 border-emerald-200',
    border: 'border-emerald-200',
    bgSoft: 'bg-emerald-50/50',
  },
};

const STATUS_STYLE_MAP: Record<
  StudentIncidentStatus,
  { badge: string; dot: string; label: string }
> = {
  'Dalam Pemantauan': {
    badge: 'bg-amber-100 text-amber-800 border-amber-300',
    dot: 'bg-amber-500',
    label: 'Dalam Pemantauan',
  },
  Membaik: {
    badge: 'bg-sky-100 text-sky-800 border-sky-300',
    dot: 'bg-sky-500',
    label: 'Membaik',
  },
  Tuntas: {
    badge: 'bg-emerald-100 text-emerald-800 border-emerald-300',
    dot: 'bg-emerald-500',
    label: 'Tuntas',
  },
};

function formatDisplayDate(dateStr?: string): string {
  if (!dateStr) return '-';
  const parts = dateStr.split('-');
  if (parts.length !== 3) return dateStr;
  const monthNames = [
    'Januari',
    'Februari',
    'Maret',
    'April',
    'Mei',
    'Juni',
    'Juli',
    'Agustus',
    'September',
    'Oktober',
    'November',
    'Desember',
  ];
  const year = parts[0];
  const monthIdx = Number(parts[1]) - 1;
  const day = Number(parts[2]);
  if (Number.isNaN(day) || monthIdx < 0 || monthIdx > 11) return dateStr;
  return `${day} ${monthNames[monthIdx]} ${year}`;
}

function escapeHtml(text: string): string {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function toFileSlug(val: string): string {
  return String(val || 'semua')
    .trim()
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

export const StudentIncidentsTab: React.FC<Props> = ({
  activeUser,
  profile,
  students,
  teachers,
  activeYear,
  activeSemester,
  activeClass,
  showToast,
}) => {
  const isBlocked = isBlockedStudentIncidentRole(activeUser) || !canAccessStudentIncidents(activeUser);
  const isWali = activeUser.role === 'wali_murid';
  const isReadOnly = isReadOnlyRole(activeUser.role) || isWali;
  const canManage = !isReadOnly && canManageStudentIncidents(activeUser);

  const isAdminOrKepsek = useMemo(() => {
    if (activeUser.role === 'admin') return true;
    if (isEndiSoepraptoUser(activeUser)) return true;
    return isKepalaSekolahUser(activeUser);
  }, [activeUser]);

  const isGuruMapelOrTU = useMemo(() => {
    if (activeUser.role !== 'guru') return false;
    const detailLower = (activeUser.detail || '').toLowerCase();
    return (
      detailLower.includes('mata pelajaran') ||
      detailLower.includes('mapel') ||
      detailLower.includes('paibp') ||
      detailLower.includes('agama') ||
      detailLower.includes('pjok') ||
      detailLower.includes('inggris') ||
      detailLower.includes('tata usaha')
    );
  }, [activeUser]);

  const assignedClass = useMemo(() => {
    if (activeUser.kelasDiampu) return activeUser.kelasDiampu;
    const match = activeUser.detail?.match(/Kelas\s*[1-6][A-B]/i);
    return match ? match[0].replace(/\s+/g, ' ').trim() : '';
  }, [activeUser]);

  const isGuruKelas = useMemo(() => {
    if (activeUser.role !== 'guru' || isAdminOrKepsek || isGuruMapelOrTU) return false;
    return Boolean(assignedClass || (activeUser.detail || '').toLowerCase().startsWith('kelas'));
  }, [activeUser, isAdminOrKepsek, isGuruMapelOrTU, assignedClass]);

  const lockedClass = isGuruKelas ? assignedClass || activeClass : '';

  // Records state
  const [records, setRecords] = useState<StudentIncidentRecord[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);

  // Filters
  const [filterYear, setFilterYear] = useState<string>(activeYear);
  const [filterSemester, setFilterSemester] = useState<string>(activeSemester);
  const [filterClass, setFilterClass] = useState<string>(
    lockedClass || (activeClass && CLASSES_LIST.includes(activeClass) ? activeClass : 'Semua Kelas')
  );
  const [filterCategory, setFilterCategory] = useState<string>('Semua Kategori');
  const [filterStatus, setFilterStatus] = useState<string>('Semua Status');
  const [searchTerm, setSearchTerm] = useState<string>('');

  // Form Modal / Panel State (Staff only)
  const [isFormOpen, setIsFormOpen] = useState<boolean>(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState<boolean>(false);

  const defaultFormClass = useMemo(() => {
    if (lockedClass) return lockedClass;
    if (filterClass !== 'Semua Kelas') return filterClass;
    if (activeClass && CLASSES_LIST.includes(activeClass)) return activeClass;
    return CLASSES_LIST[0];
  }, [lockedClass, filterClass, activeClass]);

  const [formClass, setFormClass] = useState<string>(defaultFormClass);
  const [formStudentId, setFormStudentId] = useState<string>('');
  const [formDate, setFormDate] = useState<string>(getLocalTodayStr());
  const [formTime, setFormTime] = useState<string>(getLocalTimeStr());
  const [formCategory, setFormCategory] = useState<StudentIncidentCategory>(
    STUDENT_INCIDENT_CATEGORIES[0]
  );
  const [formFact, setFormFact] = useState<string>('');
  const [formTrigger, setFormTrigger] = useState<string>('');
  const [formFollowUp, setFormFollowUp] = useState<string>('');
  const [formStatus, setFormStatus] = useState<StudentIncidentStatus>('Dalam Pemantauan');
  const [formVisibleToParent, setFormVisibleToParent] = useState<boolean>(false);

  // Inline Delete Modal State
  const [deleteTarget, setDeleteTarget] = useState<StudentIncidentRecord | null>(null);
  const [isDeleting, setIsDeleting] = useState<boolean>(false);

  // Download dropdown menu state
  const [isDownloadMenuOpen, setIsDownloadMenuOpen] = useState<boolean>(false);
  const downloadMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutside = (event: MouseEvent) => {
      if (downloadMenuRef.current && !downloadMenuRef.current.contains(event.target as Node)) {
        setIsDownloadMenuOpen(false);
      }
    };
    const handleEsc = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsDownloadMenuOpen(false);
    };
    if (isDownloadMenuOpen) {
      document.addEventListener('mousedown', handleOutside);
      document.addEventListener('keydown', handleEsc);
    }
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [isDownloadMenuOpen]);

  // Sync top-level filters from Header when changed
  useEffect(() => {
    setFilterYear(activeYear);
    setFilterSemester(activeSemester);
  }, [activeYear, activeSemester]);

  useEffect(() => {
    if (lockedClass) {
      setFilterClass(lockedClass);
      setFormClass(lockedClass);
    } else if (activeClass && CLASSES_LIST.includes(activeClass)) {
      setFilterClass(activeClass);
    }
  }, [lockedClass, activeClass]);

  // Subscribe to Firestore student_incidents
  useEffect(() => {
    if (isBlocked) {
      setRecords([]);
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    const unsubscribe = subscribeStudentIncidents(
      profile?.npsn,
      (nextRecords) => {
        setRecords(nextRecords);
        setIsLoading(false);
      },
      {
        activeUser,
        onError: () => {
          setIsLoading(false);
        },
      }
    );
    return () => unsubscribe();
  }, [isBlocked, profile?.npsn, activeUser]);

  // Students eligible for form class
  const studentsInFormClass = useMemo(() => {
    const byClassAndYear = students.filter(
      (s) =>
        s.kelas === formClass &&
        (!s.tahunPelajaran || !filterYear || s.tahunPelajaran === filterYear)
    );
    const list =
      byClassAndYear.length > 0
        ? byClassAndYear
        : students.filter((s) => s.kelas === formClass);
    return [...list].sort((a, b) => a.nama.localeCompare(b.nama, 'id'));
  }, [students, formClass, filterYear]);

  // Keep formStudentId aligned when formClass opens or changes
  useEffect(() => {
    if (!isFormOpen || editingId) return;
    if (
      studentsInFormClass.length > 0 &&
      !studentsInFormClass.some((s) => s.id === formStudentId)
    ) {
      setFormStudentId(studentsInFormClass[0].id);
    } else if (studentsInFormClass.length === 0) {
      setFormStudentId('');
    }
  }, [isFormOpen, editingId, studentsInFormClass, formStudentId]);

  const categoryTemplates = useMemo(
    () => POSITIVE_INCIDENT_TEMPLATES.filter((tpl) => tpl.category === formCategory),
    [formCategory]
  );

  // Scoped & filtered records
  const visibleRecords = useMemo(() => {
    if (isBlocked) return [];

    return records.filter((rec) => {
      if (isWali) {
        if (rec.visibleToParent !== true) return false;
        const childId = activeUser.studentData?.id;
        const childNisn = activeUser.studentData?.nisn;
        const matchesChild =
          (childId && rec.studentId === childId) ||
          (childNisn && rec.nisn && String(rec.nisn).trim() === String(childNisn).trim());
        if (!matchesChild) return false;
      } else {
        // Homeroom teacher strictly scoped to their guidance class
        if (isGuruKelas && lockedClass && rec.className !== lockedClass) {
          return false;
        }
        if (filterClass !== 'Semua Kelas' && rec.className !== filterClass) {
          return false;
        }
      }

      if (filterYear && filterSemester) {
        if (
          !doesRecordMatchTerm(
            {
              tahunPelajaran: rec.academicYear,
              semester: rec.semester,
              date: rec.date,
              updatedAt: rec.updatedAt || rec.createdAt,
            },
            filterYear,
            filterSemester
          )
        ) {
          return false;
        }
      } else {
        if (filterYear && rec.academicYear && rec.academicYear !== filterYear) {
          return false;
        }
        if (filterSemester && rec.semester && rec.semester !== filterSemester) {
          return false;
        }
      }
      if (filterCategory !== 'Semua Kategori' && rec.category !== filterCategory) {
        return false;
      }
      if (filterStatus !== 'Semua Status' && rec.status !== filterStatus) {
        return false;
      }

      if (searchTerm.trim()) {
        const q = searchTerm.trim().toLowerCase();
        const hay = `${rec.studentName} ${rec.className} ${rec.category} ${rec.factDescription} ${rec.triggerContext} ${rec.followUpPlan} ${rec.recordedBy}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }

      return true;
    });
  }, [
    isBlocked,
    records,
    isWali,
    activeUser.studentData,
    isGuruKelas,
    lockedClass,
    filterClass,
    filterYear,
    filterSemester,
    filterCategory,
    filterStatus,
    searchTerm,
  ]);

  const summaryCounts = useMemo(() => {
    const total = visibleRecords.length;
    const pemantauan = visibleRecords.filter((r) => r.status === 'Dalam Pemantauan').length;
    const membaik = visibleRecords.filter((r) => r.status === 'Membaik').length;
    const tuntas = visibleRecords.filter((r) => r.status === 'Tuntas').length;
    return { total, pemantauan, membaik, tuntas };
  }, [visibleRecords]);

  const canModifyRecord = (rec: StudentIncidentRecord): boolean => {
    if (!canManage) return false;
    if (isAdminOrKepsek) return true;
    if (isGuruKelas && lockedClass) return rec.className === lockedClass;
    return (
      rec.recordedByUsername === activeUser.username ||
      rec.recordedBy === activeUser.name ||
      !rec.recordedByUsername
    );
  };

  const openCreateForm = () => {
    if (!canManage) return;
    const targetCls = lockedClass || (filterClass !== 'Semua Kelas' ? filterClass : defaultFormClass);
    setEditingId(null);
    setFormClass(targetCls);
    const clsStudents = students
      .filter((s) => s.kelas === targetCls)
      .sort((a, b) => a.nama.localeCompare(b.nama, 'id'));
    setFormStudentId(clsStudents[0]?.id || '');
    setFormDate(getLocalTodayStr());
    setFormTime(getLocalTimeStr());
    setFormCategory(STUDENT_INCIDENT_CATEGORIES[0]);
    setFormFact('');
    setFormTrigger('');
    setFormFollowUp('');
    setFormStatus('Dalam Pemantauan');
    setFormVisibleToParent(false);
    setIsFormOpen(true);
  };

  const openEditForm = (rec: StudentIncidentRecord) => {
    if (!canModifyRecord(rec)) {
      showToast('Anda tidak memiliki izin mengubah catatan bimbingan ini.', 'error');
      return;
    }
    setEditingId(rec.id);
    setFormClass(rec.className);
    setFormStudentId(rec.studentId);
    setFormDate(rec.date || getLocalTodayStr());
    setFormTime(rec.incidentTime || getLocalTimeStr());
    setFormCategory(rec.category);
    setFormFact(rec.factDescription);
    setFormTrigger(rec.triggerContext);
    setFormFollowUp(rec.followUpPlan);
    setFormStatus(rec.status);
    setFormVisibleToParent(Boolean(rec.visibleToParent));
    setIsFormOpen(true);
  };

  const handleApplyTemplate = (tplId: string) => {
    const found = POSITIVE_INCIDENT_TEMPLATES.find((t) => t.id === tplId);
    if (!found) return;
    setFormFact(found.factDescription);
    setFormTrigger(found.triggerContext);
    setFormFollowUp(found.followUpPlan);
  };

  const handleSubmitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManage) {
      showToast('Akses ditolak: Anda berada pada mode lihat saja.', 'error');
      return;
    }

    const selectedStudent =
      students.find((s) => s.id === formStudentId) ||
      studentsInFormClass.find((s) => s.id === formStudentId);

    if (!selectedStudent) {
      showToast('Silakan pilih nama siswa terlebih dahulu.', 'error');
      return;
    }
    if (!formDate) {
      showToast('Tanggal kejadian wajib diisi.', 'error');
      return;
    }
    if (!formFact.trim() || !formFollowUp.trim()) {
      showToast('Deskripsi fakta singkat dan rencana tindak lanjut wajib diisi.', 'error');
      return;
    }

    setIsSaving(true);
    try {
      const existing = editingId ? records.find((r) => r.id === editingId) : undefined;
      const nowIso = new Date().toISOString();
      const recordPayload: StudentIncidentRecord = {
        id:
          editingId ||
          `inc_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        npsn: profile.npsn,
        studentId: selectedStudent.id,
        nisn: selectedStudent.nisn || '',
        studentName: selectedStudent.nama,
        className: formClass,
        academicYear: filterYear || activeYear,
        semester: filterSemester || activeSemester,
        date: formDate,
        incidentTime: formTime || getLocalTimeStr(),
        category: formCategory,
        factDescription: formFact.trim(),
        triggerContext: formTrigger.trim() || 'Observasi harian di kelas',
        followUpPlan: formFollowUp.trim(),
        status: formStatus,
        visibleToParent: Boolean(formVisibleToParent),
        recordedBy: existing?.recordedBy || activeUser.name || 'Guru',
        recordedByUsername: existing?.recordedByUsername || activeUser.username || '',
        recordedByRole:
          existing?.recordedByRole || activeUser.detail || activeUser.role || 'Guru',
        createdAt: existing?.createdAt || nowIso,
        updatedAt: nowIso,
      };

      await saveStudentIncident(profile.npsn, recordPayload, activeUser);
      showToast(
        editingId
          ? 'Catatan bimbingan siswa berhasil diperbarui.'
          : 'Catatan bimbingan siswa berhasil disimpan.',
        'success'
      );
      setIsFormOpen(false);
      setEditingId(null);
    } catch (err) {
      const msg =
        err instanceof Error && err.message.includes('[Akses Ditolak]')
          ? err.message
          : 'Catatan tersimpan di cache lokal; sinkronisasi cloud menunggu koneksi.';
      showToast(msg, 'error');
      setIsFormOpen(false);
    } finally {
      setIsSaving(false);
    }
  };

  const handleStatusChange = async (
    rec: StudentIncidentRecord,
    nextStatus: StudentIncidentStatus
  ) => {
    if (!canModifyRecord(rec)) {
      showToast('Anda tidak memiliki izin mengubah status catatan ini.', 'error');
      return;
    }
    try {
      await updateStudentIncidentStatus(profile.npsn, rec.id, nextStatus, activeUser);
      showToast(`Status diperbarui menjadi "${nextStatus}".`, 'success');
    } catch {
      showToast('Status diperbarui secara lokal.', 'success');
    }
  };

  const handleToggleParentVisibility = async (rec: StudentIncidentRecord) => {
    if (!canModifyRecord(rec)) {
      showToast('Anda tidak memiliki izin mengubah visibilitas catatan ini.', 'error');
      return;
    }
    const nextVal = !rec.visibleToParent;
    try {
      await toggleStudentIncidentVisibility(profile.npsn, rec.id, nextVal, activeUser);
      showToast(
        nextVal
          ? 'Catatan sekarang dapat dibaca oleh Orang Tua / Wali Murid.'
          : 'Catatan diatur menjadi privat (hanya tampil untuk guru & kepala sekolah).',
        'success'
      );
    } catch {
      showToast('Pengaturan visibilitas diperbarui secara lokal.', 'success');
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || !canModifyRecord(deleteTarget)) return;
    setIsDeleting(true);
    try {
      await deleteStudentIncident(profile.npsn, deleteTarget.id, activeUser);
      showToast('Catatan bimbingan berhasil dihapus.', 'success');
    } catch {
      showToast('Catatan dihapus dari tampilan lokal.', 'success');
    } finally {
      setIsDeleting(false);
      setDeleteTarget(null);
    }
  };

  const kepsek = useMemo(() => resolveKepalaSekolah(teachers, profile), [teachers, profile]);
  const printWaliKelas = useMemo(() => {
    const targetCls =
      isWali
        ? activeUser.studentData?.kelas || activeClass
        : filterClass !== 'Semua Kelas'
        ? filterClass
        : lockedClass || activeClass;
    return resolveWaliKelas(teachers, targetCls);
  }, [isWali, activeUser.studentData?.kelas, activeClass, filterClass, lockedClass, teachers]);

  const buildDownloadFilename = (ext: string): string => {
    const todaySlug = getLocalTodayStr();
    if (isWali) {
      const childSlug = toFileSlug(activeUser.studentData?.nama || activeUser.name);
      return `Catatan_Bimbingan_${childSlug}_${todaySlug}.${ext}`;
    }
    const clsSlug = toFileSlug(isGuruKelas && lockedClass ? lockedClass : filterClass);
    const yearSlug = toFileSlug(filterYear || activeYear);
    return `Rekap_Catatan_Bimbingan_${clsSlug}_${yearSlug}_${todaySlug}.${ext}`;
  };

  const triggerBlobDownload = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleDownloadPdf = () => {
    setIsDownloadMenuOpen(false);
    if (visibleRecords.length === 0) {
      showToast('Belum ada catatan bimbingan untuk diunduh pada periode/filter ini.', 'error');
      return;
    }

    try {
      const docPdf = new jsPDF({
        orientation: isWali ? 'portrait' : 'landscape',
        unit: 'mm',
        format: 'a4',
      });
      const pageWidth = docPdf.internal.pageSize.getWidth();
      const centerX = pageWidth / 2;

      docPdf.setFont('helvetica', 'bold');
      docPdf.setFontSize(13);
      docPdf.text((profile.name || 'SDN Rawa Badak Utara 21').toUpperCase(), centerX, 14, {
        align: 'center',
      });
      docPdf.setFont('helvetica', 'normal');
      docPdf.setFontSize(9);
      if (profile.alamat) {
        docPdf.text(profile.alamat, centerX, 19, { align: 'center' });
      }

      docPdf.setFont('helvetica', 'bold');
      docPdf.setFontSize(11);
      docPdf.text(
        isWali
          ? 'LAPORAN CATATAN OBSERVASI & PENDAMPINGAN SISWA'
          : 'REKAPITULASI CATATAN MASALAH & BIMBINGAN SISWA',
        centerX,
        26,
        { align: 'center' }
      );

      docPdf.setFont('helvetica', 'normal');
      docPdf.setFontSize(9);

      if (isWali) {
        const child = activeUser.studentData;
        docPdf.text(
          `Nama Siswa: ${child?.nama || activeUser.name} | Kelas: ${child?.kelas || '-'} | NISN: ${child?.nisn || '-'}`,
          14,
          33
        );
        docPdf.text(
          `Periode: ${filterYear || 'Semua Tahun'} • ${filterSemester || 'Semua Semester'}`,
          14,
          38
        );

        autoTable(docPdf, {
          startY: 43,
          head: [
            [
              'No',
              'Tanggal',
              'Kategori',
              'Catatan Observasi Guru',
              'Rencana Pendampingan',
              'Status & Guru',
            ],
          ],
          body: visibleRecords.map((rec, idx) => [
            String(idx + 1),
            `${formatDisplayDate(rec.date)}${rec.incidentTime ? `\n${rec.incidentTime} WIB` : ''}`,
            PARENT_CATEGORY_BADGE_MAP[rec.category] || rec.category,
            rec.factDescription,
            rec.followUpPlan,
            `${rec.status}\n(${rec.recordedBy})`,
          ]),
          styles: { fontSize: 8, cellPadding: 2.5, overflow: 'linebreak' },
          headStyles: { fillColor: [2, 132, 199], textColor: 255, fontStyle: 'bold' },
          columnStyles: {
            0: { cellWidth: 9, halign: 'center' },
            1: { cellWidth: 26 },
            2: { cellWidth: 24 },
            3: { cellWidth: 50 },
            4: { cellWidth: 50 },
            5: { cellWidth: 25 },
          },
          theme: 'grid',
        });
      } else {
        const scopeClass = isGuruKelas && lockedClass ? lockedClass : filterClass;
        docPdf.text(
          `Tahun Ajaran: ${filterYear || 'Semua Tahun'} | Semester: ${filterSemester || 'Semua Semester'} | Kelas: ${scopeClass} | Total: ${visibleRecords.length} Catatan`,
          centerX,
          32,
          { align: 'center' }
        );

        autoTable(docPdf, {
          startY: 37,
          head: [
            [
              'No',
              'Tanggal',
              'Siswa & Kelas',
              'Kategori',
              'Deskripsi Fakta Singkat',
              'Pemicu / Konteks',
              'Rencana Tindak Lanjut',
              'Status',
              'Guru / Wali',
            ],
          ],
          body: visibleRecords.map((rec, idx) => [
            String(idx + 1),
            `${formatDisplayDate(rec.date)}${rec.incidentTime ? `\n${rec.incidentTime} WIB` : ''}`,
            `${rec.studentName}\n${rec.className}${rec.nisn ? `\nNISN: ${rec.nisn}` : ''}`,
            rec.category,
            rec.factDescription,
            rec.triggerContext || '-',
            rec.followUpPlan,
            rec.status,
            `${rec.recordedBy}\n(${rec.visibleToParent ? 'Tampil Wali' : 'Privat'})`,
          ]),
          styles: { fontSize: 7.5, cellPadding: 2, overflow: 'linebreak' },
          headStyles: { fillColor: [225, 29, 72], textColor: 255, fontStyle: 'bold' },
          columnStyles: {
            0: { cellWidth: 8, halign: 'center' },
            1: { cellWidth: 23 },
            2: { cellWidth: 32 },
            3: { cellWidth: 30 },
            4: { cellWidth: 54 },
            5: { cellWidth: 40 },
            6: { cellWidth: 52 },
            7: { cellWidth: 22 },
            8: { cellWidth: 24 },
          },
          theme: 'grid',
        });

        const finalY = ((docPdf as any).lastAutoTable?.finalY || 120) + 8;
        if (finalY < docPdf.internal.pageSize.getHeight() - 32) {
          docPdf.setFontSize(8.5);
          docPdf.text('Mengetahui,', 40, finalY);
          docPdf.text(`Kepala ${profile.name}`, 40, finalY + 4.5);
          docPdf.setFont('helvetica', 'bold');
          docPdf.text(kepsek.nama, 40, finalY + 20);
          docPdf.setFont('helvetica', 'normal');
          docPdf.text(formatNipLabel(kepsek.status, kepsek.nip), 40, finalY + 24.5);

          const rightX = pageWidth - 95;
          docPdf.text(`Jakarta, ${formatDisplayDate(getLocalTodayStr())}`, rightX, finalY);
          docPdf.text(
            printWaliKelas ? `Wali ${printWaliKelas.penugasan}` : 'Guru Pembimbing',
            rightX,
            finalY + 4.5
          );
          docPdf.setFont('helvetica', 'bold');
          docPdf.text(printWaliKelas?.nama || activeUser.name, rightX, finalY + 20);
          docPdf.setFont('helvetica', 'normal');
          if (printWaliKelas) {
            docPdf.text(
              formatNipLabel(printWaliKelas.statusPegawai, printWaliKelas.nip),
              rightX,
              finalY + 24.5
            );
          }
        }
      }

      docPdf.save(buildDownloadFilename('pdf'));
      showToast('Dokumen PDF catatan bimbingan berhasil diunduh.', 'success');
    } catch (err) {
      console.error('Error exporting PDF:', err);
      showToast('Gagal membuat file PDF. Silakan gunakan tombol Cetak.', 'error');
    }
  };

  const handleDownloadWord = () => {
    setIsDownloadMenuOpen(false);
    if (visibleRecords.length === 0) {
      showToast('Belum ada catatan bimbingan untuk diunduh pada periode/filter ini.', 'error');
      return;
    }

    const child = activeUser.studentData;
    const scopeClass = isGuruKelas && lockedClass ? lockedClass : filterClass;
    const rowsHtml = visibleRecords
      .map((rec, idx) => {
        if (isWali) {
          return `
            <tr>
              <td style="text-align:center;">${idx + 1}</td>
              <td>${escapeHtml(formatDisplayDate(rec.date))}${rec.incidentTime ? `<br/><small>${escapeHtml(rec.incidentTime)} WIB</small>` : ''}</td>
              <td>${escapeHtml(PARENT_CATEGORY_BADGE_MAP[rec.category] || rec.category)}</td>
              <td>${escapeHtml(rec.factDescription)}</td>
              <td>${escapeHtml(rec.followUpPlan)}</td>
              <td><strong>${escapeHtml(rec.status)}</strong><br/><small>${escapeHtml(rec.recordedBy)}</small></td>
            </tr>
          `;
        }
        return `
          <tr>
            <td style="text-align:center;">${idx + 1}</td>
            <td>${escapeHtml(formatDisplayDate(rec.date))}${rec.incidentTime ? `<br/><small>${escapeHtml(rec.incidentTime)} WIB</small>` : ''}</td>
            <td><strong>${escapeHtml(rec.studentName)}</strong><br/>${escapeHtml(rec.className)}${rec.nisn ? `<br/><small>NISN: ${escapeHtml(rec.nisn)}</small>` : ''}</td>
            <td>${escapeHtml(rec.category)}</td>
            <td>${escapeHtml(rec.factDescription)}</td>
            <td>${escapeHtml(rec.triggerContext || '-')}</td>
            <td>${escapeHtml(rec.followUpPlan)}</td>
            <td style="text-align:center;"><strong>${escapeHtml(rec.status)}</strong></td>
            <td>${escapeHtml(rec.recordedBy)}<br/><small>${rec.visibleToParent ? 'Tampil Wali' : 'Privat Sekolah'}</small></td>
          </tr>
        `;
      })
      .join('');

    const htmlContent = `
      <html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40">
      <head>
        <meta charset="utf-8" />
        <title>Catatan Bimbingan Siswa</title>
        <style>
          body { font-family: Arial, sans-serif; font-size: 11pt; color: #0f172a; }
          h1 { font-size: 14pt; margin: 0; text-align: center; text-transform: uppercase; }
          h2 { font-size: 12pt; margin: 8px 0 4px 0; text-align: center; text-transform: uppercase; }
          p.meta { font-size: 10pt; text-align: center; margin: 2px 0 12px 0; color: #334155; }
          table.data { width: 100%; border-collapse: collapse; margin-top: 10px; font-size: 9.5pt; }
          table.data th, table.data td { border: 1px solid #64748b; padding: 6px; vertical-align: top; }
          table.data th { background-color: #f1f5f9; font-weight: bold; }
          table.sign { width: 100%; margin-top: 28px; font-size: 10pt; border: none; }
          table.sign td { border: none; width: 50%; text-align: center; vertical-align: top; }
        </style>
      </head>
      <body>
        <h1>${escapeHtml(profile.name)}</h1>
        <p class="meta">${escapeHtml(profile.alamat || '')}</p>
        <h2>${isWali ? 'LAPORAN CATATAN OBSERVASI & PENDAMPINGAN SISWA' : 'REKAPITULASI CATATAN MASALAH & BIMBINGAN SISWA'}</h2>
        <p class="meta">
          ${
            isWali
              ? `Siswa: <strong>${escapeHtml(child?.nama || activeUser.name)}</strong> (${escapeHtml(child?.kelas || '-')}) &bull; NISN: ${escapeHtml(child?.nisn || '-')}<br/>`
              : `Kelas: <strong>${escapeHtml(scopeClass)}</strong> &bull; `
          }
          Tahun Ajaran ${escapeHtml(filterYear || 'Semua Tahun')} &bull; ${escapeHtml(filterSemester || 'Semua Semester')}
        </p>
        <table class="data">
          <thead>
            <tr>
              ${
                isWali
                  ? '<th>No</th><th>Tanggal</th><th>Kategori</th><th>Catatan Observasi Guru</th><th>Rencana Pendampingan</th><th>Status &amp; Guru</th>'
                  : '<th>No</th><th>Tanggal</th><th>Siswa &amp; Kelas</th><th>Kategori</th><th>Deskripsi Fakta Singkat</th><th>Pemicu / Konteks</th><th>Rencana Tindak Lanjut</th><th>Status</th><th>Guru &amp; Visibilitas</th>'
              }
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
        ${
          !isWali
            ? `
            <table class="sign">
              <tr>
                <td>
                  Mengetahui,<br/>Kepala ${escapeHtml(profile.name)}<br/><br/><br/><br/>
                  <strong><u>${escapeHtml(kepsek.nama)}</u></strong><br/>
                  ${escapeHtml(formatNipLabel(kepsek.status, kepsek.nip))}
                </td>
                <td>
                  Jakarta, ${escapeHtml(formatDisplayDate(getLocalTodayStr()))}<br/>
                  ${escapeHtml(printWaliKelas ? `Wali ${printWaliKelas.penugasan}` : 'Guru Pembimbing')}<br/><br/><br/><br/>
                  <strong><u>${escapeHtml(printWaliKelas?.nama || activeUser.name)}</u></strong><br/>
                  ${escapeHtml(printWaliKelas ? formatNipLabel(printWaliKelas.statusPegawai, printWaliKelas.nip) : '')}
                </td>
              </tr>
            </table>
          `
            : ''
        }
      </body>
      </html>
    `;

    const blob = new Blob(['\uFEFF' + htmlContent], { type: 'application/msword;charset=utf-8' });
    triggerBlobDownload(blob, buildDownloadFilename('doc'));
    showToast('Dokumen Word (.doc) berhasil diunduh.', 'success');
  };

  const handleDownloadExcel = () => {
    setIsDownloadMenuOpen(false);
    if (isWali) return;
    if (visibleRecords.length === 0) {
      showToast('Belum ada catatan bimbingan untuk diunduh pada filter ini.', 'error');
      return;
    }

    const rows = visibleRecords.map((rec, idx) => ({
      No: idx + 1,
      Tanggal: rec.date,
      Waktu_WIB: rec.incidentTime || '-',
      Tahun_Ajaran: rec.academicYear,
      Semester: rec.semester,
      Kelas: rec.className,
      NISN: rec.nisn || '-',
      Nama_Siswa: rec.studentName,
      Kategori: rec.category,
      Deskripsi_Fakta_Singkat: rec.factDescription,
      Pemicu_Konteks: rec.triggerContext || '-',
      Rencana_Tindak_Lanjut: rec.followUpPlan,
      Status_Tindak_Lanjut: rec.status,
      Tampil_Di_Wali_Murid: rec.visibleToParent ? 'Ya' : 'Tidak (Privat)',
      Guru_Pencatat: rec.recordedBy,
    }));

    const summaryRows = [
      { Keterangan: 'Sekolah', Jumlah: profile.name },
      { Keterangan: 'Tahun Ajaran', Jumlah: filterYear || 'Semua Tahun' },
      { Keterangan: 'Semester', Jumlah: filterSemester || 'Semua Semester' },
      { Keterangan: 'Kelas', Jumlah: isGuruKelas && lockedClass ? lockedClass : filterClass },
      { Keterangan: 'Total Catatan', Jumlah: summaryCounts.total },
      { Keterangan: 'Dalam Pemantauan', Jumlah: summaryCounts.pemantauan },
      { Keterangan: 'Membaik', Jumlah: summaryCounts.membaik },
      { Keterangan: 'Tuntas', Jumlah: summaryCounts.tuntas },
    ];

    const ws = XLSX.utils.json_to_sheet(rows);
    ws['!cols'] = [
      { wch: 5 },
      { wch: 12 },
      { wch: 10 },
      { wch: 13 },
      { wch: 12 },
      { wch: 11 },
      { wch: 14 },
      { wch: 26 },
      { wch: 32 },
      { wch: 45 },
      { wch: 36 },
      { wch: 45 },
      { wch: 18 },
      { wch: 18 },
      { wch: 24 },
    ];
    const wsSummary = XLSX.utils.json_to_sheet(summaryRows);
    wsSummary['!cols'] = [{ wch: 24 }, { wch: 32 }];

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Catatan Bimbingan');
    XLSX.utils.book_append_sheet(wb, wsSummary, 'Ringkasan');
    XLSX.writeFile(wb, buildDownloadFilename('xlsx'));
    showToast('File Excel (.xlsx) catatan bimbingan berhasil diunduh.', 'success');
  };

  const handleDownloadCsv = () => {
    setIsDownloadMenuOpen(false);
    if (isWali) return;
    if (visibleRecords.length === 0) {
      showToast('Belum ada catatan bimbingan untuk diunduh pada filter ini.', 'error');
      return;
    }

    const headers = [
      'No',
      'Tanggal',
      'Waktu',
      'Tahun Ajaran',
      'Semester',
      'Kelas',
      'NISN',
      'Nama Siswa',
      'Kategori',
      'Deskripsi Fakta Singkat',
      'Pemicu / Konteks',
      'Rencana Tindak Lanjut',
      'Status',
      'Tampil di Wali Murid',
      'Guru Pencatat',
    ];
    const csvCell = (val: string | number) => `"${String(val ?? '').replace(/"/g, '""')}"`;
    const lines = [
      headers.map(csvCell).join(','),
      ...visibleRecords.map((rec, idx) =>
        [
          idx + 1,
          rec.date,
          rec.incidentTime || '-',
          rec.academicYear,
          rec.semester,
          rec.className,
          rec.nisn || '-',
          rec.studentName,
          rec.category,
          rec.factDescription,
          rec.triggerContext || '-',
          rec.followUpPlan,
          rec.status,
          rec.visibleToParent ? 'Ya' : 'Tidak',
          rec.recordedBy,
        ]
          .map(csvCell)
          .join(',')
      ),
    ];

    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], {
      type: 'text/csv;charset=utf-8;',
    });
    triggerBlobDownload(blob, buildDownloadFilename('csv'));
    showToast('File CSV catatan bimbingan berhasil diunduh.', 'success');
  };

  // ---------------------------------------------------------------------------
  // GUARD: Role diblokir total (guest, siswa, asesor, pengawas)
  // ---------------------------------------------------------------------------
  if (isBlocked) {
    return (
      <div className="bg-white rounded-3xl border-2 border-rose-200 p-8 text-center shadow-sm max-w-2xl mx-auto my-6">
        <div className="w-14 h-14 rounded-2xl bg-rose-100 text-rose-600 flex items-center justify-center mx-auto mb-3">
          <ShieldAlert className="w-7 h-7" />
        </div>
        <h2 className="font-display font-black text-lg text-slate-800">
          Akses Modul Terbatas
        </h2>
        <p className="text-sm text-slate-600 mt-1.5">
          Modul <strong>Catatan Masalah &amp; Bimbingan Siswa</strong> dilindungi kebijakan privasi
          sekolah dan tidak dapat diakses oleh peran akun Anda.
        </p>
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // VIEW 1: ORANG TUA / WALI MURID (STRICT READ-ONLY)
  // ---------------------------------------------------------------------------
  if (isWali) {
    const child = activeUser.studentData;
    return (
      <div className="space-y-5">
        {/* Banner Informasi Anak & Mode Lihat Saja (no-print) */}
        <div className="bg-gradient-to-br from-sky-50 via-white to-emerald-50 rounded-3xl border-2 border-sky-200/80 p-5 sm:p-6 shadow-sm no-print">
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
            <div className="flex items-start gap-3.5">
              <div className="w-12 h-12 rounded-2xl bg-sky-600 text-white flex items-center justify-center shadow-sm shrink-0">
                <HeartHandshake className="w-6 h-6" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-display font-black text-lg sm:text-xl text-slate-800">
                    Laporan Catatan Masalah &amp; Bimbingan
                  </h2>
                  <span className="inline-flex items-center gap-1 text-[11px] font-extrabold bg-amber-100 text-amber-800 border border-amber-300 px-2.5 py-0.5 rounded-full">
                    <Lock className="w-3 h-3" />
                    Mode Lihat Saja (Read-Only)
                  </span>
                </div>
                <p className="text-xs sm:text-sm text-slate-600 mt-1">
                  Pendampingan positif &amp; perkembangan belajar{' '}
                  <strong className="text-slate-800">{child?.nama || activeUser.name}</strong>
                  {child?.kelas ? ` • ${child.kelas}` : ''}
                  {child?.nisn ? ` • NISN ${child.nisn}` : ''}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <select
                value={filterYear}
                onChange={(e) => setFilterYear(e.target.value)}
                aria-label="Filter Tahun Ajaran"
                className="bg-white border border-sky-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-700 outline-none focus:ring-2 focus:ring-sky-400"
              >
                <option value="">Semua Tahun</option>
                {ACADEMIC_YEARS.map((y) => (
                  <option key={y} value={y}>
                    TA {y}
                  </option>
                ))}
              </select>

              <select
                value={filterSemester}
                onChange={(e) => setFilterSemester(e.target.value)}
                aria-label="Filter Semester"
                className="bg-white border border-sky-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-700 outline-none focus:ring-2 focus:ring-sky-400"
              >
                <option value="">Semua Semester</option>
                <option value="Semester 1">Semester 1</option>
                <option value="Semester 2">Semester 2</option>
              </select>

              <div className="relative" ref={downloadMenuRef}>
                <button
                  type="button"
                  onClick={() => setIsDownloadMenuOpen((prev) => !prev)}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold shadow-xs transition cursor-pointer"
                  aria-expanded={isDownloadMenuOpen}
                  aria-haspopup="true"
                >
                  <Download className="w-4 h-4" />
                  <span>Unduh</span>
                  <ChevronDown className="w-3.5 h-3.5" />
                </button>
                {isDownloadMenuOpen && (
                  <div className="absolute right-0 top-full mt-1.5 w-52 bg-white rounded-2xl border-2 border-sky-100 shadow-xl p-1.5 z-40">
                    <button
                      type="button"
                      onClick={handleDownloadPdf}
                      className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-left text-xs font-bold text-slate-700 hover:bg-rose-50 hover:text-rose-700 transition cursor-pointer"
                    >
                      <FileText className="w-4 h-4 text-rose-600 shrink-0" />
                      <span>Unduh PDF (.pdf)</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleDownloadWord}
                      className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-left text-xs font-bold text-slate-700 hover:bg-sky-50 hover:text-sky-700 transition cursor-pointer"
                    >
                      <FileText className="w-4 h-4 text-sky-600 shrink-0" />
                      <span>Unduh Word (.doc)</span>
                    </button>
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-extrabold shadow-xs transition cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                <span>Cetak / Simpan PDF</span>
              </button>
            </div>
          </div>
        </div>

        {/* Konten Daftar Catatan Orang Tua (atau Empty State) */}
        {isLoading ? (
          <div className="bg-white rounded-3xl border border-slate-200 p-10 text-center text-sm font-semibold text-slate-500">
            Memuat catatan pendampingan ananda...
          </div>
        ) : visibleRecords.length === 0 ? (
          <div className="bg-white rounded-3xl border-2 border-emerald-100 p-8 sm:p-10 text-center shadow-xs no-print">
            <div className="w-14 h-14 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center mx-auto mb-3">
              <CheckCircle2 className="w-7 h-7" />
            </div>
            <h3 className="font-display font-extrabold text-base text-slate-800">
              Belum ada catatan bimbingan khusus untuk ananda pada periode ini.
            </h3>
            <p className="text-xs sm:text-sm text-slate-500 mt-1.5 max-w-lg mx-auto">
              Catatan observasi positif dan rencana pendampingan dari guru akan tampil di halaman
              ini apabila guru membagikannya untuk sinergi bersama orang tua.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 no-print">
            {visibleRecords.map((rec) => {
              const catStyle = CATEGORY_STYLE_MAP[rec.category];
              const statStyle = STATUS_STYLE_MAP[rec.status];
              const shortCatLabel = PARENT_CATEGORY_BADGE_MAP[rec.category] || rec.category;

              return (
                <article
                  key={rec.id}
                  className={`bg-white rounded-3xl border-2 ${catStyle.border} p-5 sm:p-6 shadow-xs space-y-4`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2.5 pb-3 border-b border-slate-100">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-slate-700 bg-slate-100 px-3 py-1 rounded-full">
                        <Calendar className="w-3.5 h-3.5 text-sky-600" />
                        {formatDisplayDate(rec.date)}
                        {rec.incidentTime ? ` • ${rec.incidentTime} WIB` : ''}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 text-xs font-extrabold px-3 py-1 rounded-full border ${catStyle.badge}`}
                      >
                        <BookOpen className="w-3.5 h-3.5" />
                        {shortCatLabel}
                      </span>
                    </div>

                    <span
                      className={`inline-flex items-center gap-1.5 text-xs font-extrabold px-3 py-1 rounded-full border ${statStyle.badge}`}
                    >
                      <span className={`w-2 h-2 rounded-full ${statStyle.dot}`} />
                      {statStyle.label}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="rounded-2xl bg-slate-50/80 border border-slate-200/70 p-4">
                      <div className="text-[11px] font-black uppercase tracking-wider text-sky-700 mb-1.5">
                        Catatan Observasi Guru
                      </div>
                      <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-line">
                        {rec.factDescription}
                      </p>
                    </div>

                    <div className="rounded-2xl bg-emerald-50/60 border border-emerald-200/70 p-4">
                      <div className="text-[11px] font-black uppercase tracking-wider text-emerald-700 mb-1.5">
                        Rencana Tindak Lanjut &amp; Pendampingan
                      </div>
                      <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-line">
                        {rec.followUpPlan}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs text-slate-500">
                    <span className="inline-flex items-center gap-1.5 font-semibold">
                      <UserCheck className="w-3.5 h-3.5 text-slate-400" />
                      Dicatat oleh: <strong className="text-slate-700">{rec.recordedBy}</strong>
                    </span>
                    <span className="text-[11px] font-medium text-slate-400">
                      {rec.academicYear} • {rec.semester}
                    </span>
                  </div>
                </article>
              );
            })}
          </div>
        )}

        {/* Versi Cetak / PDF untuk Orang Tua */}
        <div className="hidden print:block p-4 text-slate-900 space-y-4">
          <div className="border-b-2 border-slate-800 pb-3 text-center">
            <h1 className="text-lg font-black uppercase">{profile.name}</h1>
            <p className="text-xs text-slate-600">{profile.alamat}</p>
            <h2 className="text-sm font-extrabold uppercase mt-2">
              LAPORAN CATATAN OBSERVASI &amp; PENDAMPINGAN SISWA
            </h2>
          </div>
          <div className="grid grid-cols-2 gap-2 text-xs border border-slate-300 rounded-lg p-3">
            <div>
              <strong>Nama Siswa:</strong> {child?.nama || activeUser.name}
            </div>
            <div>
              <strong>Kelas:</strong> {child?.kelas || '-'}
            </div>
            <div>
              <strong>NISN:</strong> {child?.nisn || '-'}
            </div>
            <div>
              <strong>Periode:</strong> {filterYear || 'Semua Tahun'} •{' '}
              {filterSemester || 'Semua Semester'}
            </div>
          </div>

          {visibleRecords.length === 0 ? (
            <p className="text-xs italic text-slate-600 py-4 text-center">
              Belum ada catatan bimbingan khusus untuk ananda pada periode ini.
            </p>
          ) : (
            <div className="space-y-3">
              {visibleRecords.map((rec, idx) => (
                <div key={rec.id} className="border border-slate-300 rounded-lg p-3 text-xs space-y-1.5">
                  <div className="flex justify-between font-bold border-b border-slate-200 pb-1">
                    <span>
                      {idx + 1}. {formatDisplayDate(rec.date)} —{' '}
                      {PARENT_CATEGORY_BADGE_MAP[rec.category] || rec.category}
                    </span>
                    <span>Status: {rec.status}</span>
                  </div>
                  <p>
                    <strong>Catatan Observasi Guru:</strong> {rec.factDescription}
                  </p>
                  <p>
                    <strong>Rencana Pendampingan:</strong> {rec.followUpPlan}
                  </p>
                  <p className="text-[11px] text-slate-600">Guru Pencatat: {rec.recordedBy}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // VIEW 2: ADMIN, KEPALA SEKOLAH & GURU (KELOLA PENUH SESUAI CAKUPAN)
  // ---------------------------------------------------------------------------
  return (
    <div className="space-y-5">
      {/* Banner Header & Tombol Aksi Utama (no-print) */}
      <div className="bg-gradient-to-r from-slate-950 via-slate-900 to-rose-950 rounded-3xl border-2 border-slate-800 p-5 sm:p-6 shadow-md text-white no-print">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-rose-600 text-white flex items-center justify-center shadow-md border border-rose-400/40 shrink-0">
              <ClipboardCheck className="w-6 h-6" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-display font-black text-lg sm:text-xl text-white">
                  Catatan Masalah &amp; Bimbingan Siswa
                </h2>
                {isGuruKelas && lockedClass && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-extrabold bg-amber-400 text-slate-950 border border-amber-300 px-2.5 py-0.5 rounded-full">
                    <Lock className="w-3 h-3" />
                    Bimbingan {lockedClass}
                  </span>
                )}
              </div>
              <p className="text-xs sm:text-sm text-slate-200 mt-1">
                Dokumentasi observasi perilaku, pemicu konteks, dan rencana pendampingan positif
                berbasis fakta (redaksi bebas stigma).
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative" ref={downloadMenuRef}>
              <button
                type="button"
                onClick={() => setIsDownloadMenuOpen((prev) => !prev)}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold shadow-sm transition cursor-pointer"
                aria-expanded={isDownloadMenuOpen}
                aria-haspopup="true"
              >
                <Download className="w-4 h-4" />
                <span>Unduh Rekap</span>
                <ChevronDown className="w-3.5 h-3.5" />
              </button>
              {isDownloadMenuOpen && (
                <div className="absolute right-0 top-full mt-2 w-56 bg-white rounded-2xl border-2 border-slate-200 shadow-2xl p-1.5 z-40">
                  <button
                    type="button"
                    onClick={handleDownloadPdf}
                    className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-left text-xs font-bold text-slate-700 hover:bg-rose-50 hover:text-rose-700 transition cursor-pointer"
                  >
                    <FileText className="w-4 h-4 text-rose-600 shrink-0" />
                    <div>
                      <div className="font-extrabold">Unduh PDF Resmi (.pdf)</div>
                      <div className="text-[10px] text-slate-400">Siap arsip &amp; tanda tangan</div>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadExcel}
                    className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-left text-xs font-bold text-slate-700 hover:bg-emerald-50 hover:text-emerald-700 transition cursor-pointer"
                  >
                    <FileSpreadsheet className="w-4 h-4 text-emerald-600 shrink-0" />
                    <div>
                      <div className="font-extrabold">Unduh Excel (.xlsx)</div>
                      <div className="text-[10px] text-slate-400">Tabel lengkap + ringkasan</div>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadWord}
                    className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-left text-xs font-bold text-slate-700 hover:bg-sky-50 hover:text-sky-700 transition cursor-pointer"
                  >
                    <FileText className="w-4 h-4 text-sky-600 shrink-0" />
                    <div>
                      <div className="font-extrabold">Unduh Word (.doc)</div>
                      <div className="text-[10px] text-slate-400">Bisa diedit di MS Word</div>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadCsv}
                    className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-left text-xs font-bold text-slate-700 hover:bg-amber-50 hover:text-amber-800 transition cursor-pointer"
                  >
                    <FileSpreadsheet className="w-4 h-4 text-amber-600 shrink-0" />
                    <div>
                      <div className="font-extrabold">Unduh CSV (.csv)</div>
                      <div className="text-[10px] text-slate-400">Data mentah UTF-8</div>
                    </div>
                  </button>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-white text-xs font-extrabold shadow-xs transition cursor-pointer"
            >
              <Printer className="w-4 h-4 text-sky-300" />
              <span>Cetak Rekap</span>
            </button>
            {canManage && (
              <button
                type="button"
                onClick={openCreateForm}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-rose-600 hover:bg-rose-500 border border-rose-400/50 text-white text-xs font-extrabold shadow-md transition cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Tambah Catatan Bimbingan</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Kartu Ringkasan (no-print) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 no-print">
        <div className="bg-white rounded-3xl border border-slate-200 p-4 shadow-2xs flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
            <FileText className="w-5 h-5" />
          </div>
          <div>
            <div className="text-[11px] font-bold text-slate-500 uppercase">Total Catatan</div>
            <div className="font-display font-black text-2xl text-slate-800">
              {summaryCounts.total}
            </div>
          </div>
        </div>

        <div className="bg-white rounded-3xl border border-amber-200 p-4 shadow-2xs flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
            <Clock className="w-5 h-5" />
          </div>
          <div>
            <div className="text-[11px] font-bold text-amber-700 uppercase">Dalam Pemantauan</div>
            <div className="font-display font-black text-2xl text-amber-800">
              {summaryCounts.pemantauan}
            </div>
          </div>
        </div>

        <div className="bg-white rounded-3xl border border-sky-200 p-4 shadow-2xs flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-sky-100 text-sky-700 flex items-center justify-center shrink-0">
            <TrendingUp className="w-5 h-5" />
          </div>
          <div>
            <div className="text-[11px] font-bold text-sky-700 uppercase">Membaik</div>
            <div className="font-display font-black text-2xl text-sky-800">
              {summaryCounts.membaik}
            </div>
          </div>
        </div>

        <div className="bg-white rounded-3xl border border-emerald-200 p-4 shadow-2xs flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
            <CheckCircle2 className="w-5 h-5" />
          </div>
          <div>
            <div className="text-[11px] font-bold text-emerald-700 uppercase">Tuntas</div>
            <div className="font-display font-black text-2xl text-emerald-800">
              {summaryCounts.tuntas}
            </div>
          </div>
        </div>
      </div>

      {/* Filter Atas: Tahun Ajaran & Semester, Kelas, Kategori, Status Tindak Lanjut (no-print) */}
      <div className="bg-white rounded-3xl border border-slate-200 p-4 sm:p-5 shadow-2xs space-y-3 no-print">
        <div className="flex items-center gap-2 text-xs font-black uppercase tracking-wider text-slate-600">
          <Filter className="w-4 h-4 text-rose-600" />
          <span>Filter Catatan Bimbingan</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
          {/* Tahun Ajaran */}
          <select
            value={filterYear}
            onChange={(e) => setFilterYear(e.target.value)}
            aria-label="Filter Tahun Ajaran"
            className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-700 outline-none focus:ring-2 focus:ring-rose-400"
          >
            <option value="">Semua Tahun</option>
            {ACADEMIC_YEARS.map((y) => (
              <option key={y} value={y}>
                TA {y}
              </option>
            ))}
          </select>

          {/* Semester */}
          <select
            value={filterSemester}
            onChange={(e) => setFilterSemester(e.target.value)}
            aria-label="Filter Semester"
            className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-700 outline-none focus:ring-2 focus:ring-rose-400"
          >
            <option value="">Semua Semester</option>
            <option value="Semester 1">Semester 1</option>
            <option value="Semester 2">Semester 2</option>
          </select>

          {/* Kelas */}
          {isGuruKelas && lockedClass ? (
            <div className="flex items-center gap-1.5 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2 text-xs font-extrabold text-amber-800">
              <Lock className="w-3.5 h-3.5 shrink-0" />
              <span>{lockedClass}</span>
            </div>
          ) : (
            <select
              value={filterClass}
              onChange={(e) => setFilterClass(e.target.value)}
              aria-label="Filter Kelas"
              className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-700 outline-none focus:ring-2 focus:ring-rose-400"
            >
              <option value="Semua Kelas">Semua Kelas (1A–6B)</option>
              {CLASSES_LIST.map((cls) => (
                <option key={cls} value={cls}>
                  {cls}
                </option>
              ))}
            </select>
          )}

          {/* Kategori */}
          <select
            value={filterCategory}
            onChange={(e) => setFilterCategory(e.target.value)}
            aria-label="Filter Kategori"
            className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-700 outline-none focus:ring-2 focus:ring-rose-400"
          >
            <option value="Semua Kategori">Semua Kategori</option>
            {STUDENT_INCIDENT_CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>

          {/* Status Tindak Lanjut */}
          <select
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value)}
            aria-label="Filter Status Tindak Lanjut"
            className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-700 outline-none focus:ring-2 focus:ring-rose-400"
          >
            <option value="Semua Status">Semua Status</option>
            {STUDENT_INCIDENT_STATUSES.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>

          {/* Pencarian */}
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Cari siswa / fakta..."
              className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-8 pr-3 py-2 text-xs font-semibold text-slate-700 outline-none focus:ring-2 focus:ring-rose-400"
            />
          </div>
        </div>
      </div>

      {/* Form Input & Template Redaksi Positif (Staff Only) */}
      {isFormOpen && canManage && (
        <div className="bg-white rounded-3xl border-2 border-rose-300 p-5 sm:p-6 shadow-lg space-y-5 no-print">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-rose-100">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-rose-100 text-rose-600 flex items-center justify-center">
                <Sparkles className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-display font-black text-base text-slate-800">
                  {editingId ? 'Edit Catatan Bimbingan Siswa' : 'Tambah Catatan Bimbingan Baru'}
                </h3>
                <p className="text-[11px] text-slate-500">
                  Gunakan kalimat fakta yang objektif, konstruktif, dan berorientasi pendampingan.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setIsFormOpen(false)}
              className="w-8 h-8 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center transition cursor-pointer"
              aria-label="Tutup Form"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <form onSubmit={handleSubmitForm} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
              {/* Kelas Siswa */}
              <div>
                <label className="block text-xs font-extrabold text-slate-700 mb-1">
                  Kelas Siswa
                </label>
                {isGuruKelas && lockedClass ? (
                  <div className="bg-amber-50 border border-amber-200 rounded-xl px-3 py-2.5 text-xs font-extrabold text-amber-800 flex items-center gap-1.5">
                    <Lock className="w-3.5 h-3.5 shrink-0" />
                    <span>{lockedClass}</span>
                  </div>
                ) : (
                  <select
                    value={formClass}
                    onChange={(e) => {
                      setFormClass(e.target.value);
                      if (!editingId) setFormStudentId('');
                    }}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs font-bold text-slate-800 outline-none focus:ring-2 focus:ring-rose-400"
                  >
                    {CLASSES_LIST.map((cls) => (
                      <option key={cls} value={cls}>
                        {cls}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              {/* Nama Siswa */}
              <div className="sm:col-span-2 lg:col-span-1">
                <label className="block text-xs font-extrabold text-slate-700 mb-1">
                  Nama Siswa ({studentsInFormClass.length} siswa)
                </label>
                <select
                  value={formStudentId}
                  onChange={(e) => setFormStudentId(e.target.value)}
                  required
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs font-bold text-slate-800 outline-none focus:ring-2 focus:ring-rose-400"
                >
                  {studentsInFormClass.length === 0 ? (
                    <option value="">Tidak ada data siswa di {formClass}</option>
                  ) : (
                    studentsInFormClass.map((st) => (
                      <option key={st.id} value={st.id}>
                        {st.nama} {st.nisn ? `(${st.nisn})` : ''}
                      </option>
                    ))
                  )}
                </select>
              </div>

              {/* Tanggal Kejadian */}
              <div>
                <label className="block text-xs font-extrabold text-slate-700 mb-1">
                  Tanggal Kejadian
                </label>
                <input
                  type="date"
                  value={formDate}
                  onChange={(e) => setFormDate(e.target.value)}
                  required
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs font-bold text-slate-800 outline-none focus:ring-2 focus:ring-rose-400"
                />
              </div>

              {/* Waktu Kejadian */}
              <div>
                <label className="block text-xs font-extrabold text-slate-700 mb-1">
                  Waktu Kejadian (WIB)
                </label>
                <input
                  type="time"
                  value={formTime}
                  onChange={(e) => setFormTime(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs font-bold text-slate-800 outline-none focus:ring-2 focus:ring-rose-400"
                />
              </div>
            </div>

            {/* Kategori Masalah & Status */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-extrabold text-slate-700 mb-1">
                  Kategori Bimbingan
                </label>
                <select
                  value={formCategory}
                  onChange={(e) =>
                    setFormCategory(e.target.value as StudentIncidentCategory)
                  }
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs font-bold text-slate-800 outline-none focus:ring-2 focus:ring-rose-400"
                >
                  {STUDENT_INCIDENT_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-extrabold text-slate-700 mb-1">
                  Status Tindak Lanjut
                </label>
                <select
                  value={formStatus}
                  onChange={(e) => setFormStatus(e.target.value as StudentIncidentStatus)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs font-bold text-slate-800 outline-none focus:ring-2 focus:ring-rose-400"
                >
                  {STUDENT_INCIDENT_STATUSES.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Pilihan Template Redaksi Positif */}
            <div className="rounded-2xl bg-sky-50/70 border border-sky-200 p-4 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-black text-sky-900 flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4 text-sky-600" />
                  Pilihan Template Redaksi Positif (Klik untuk Mengisi Otomatis)
                </span>
                <span className="text-[11px] font-semibold text-sky-700">
                  Kategori: {formCategory}
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                {categoryTemplates.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => handleApplyTemplate(tpl.id)}
                    className="px-3 py-1.5 rounded-xl bg-white hover:bg-sky-600 hover:text-white border border-sky-200 text-xs font-bold text-sky-800 shadow-2xs transition cursor-pointer text-left"
                  >
                    + {tpl.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Deskripsi Fakta, Pemicu, Tindak Lanjut */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-3.5">
              <div>
                <label className="block text-xs font-extrabold text-slate-700 mb-1">
                  Deskripsi Fakta Singkat <span className="text-rose-500">*</span>
                </label>
                <textarea
                  rows={4}
                  value={formFact}
                  onChange={(e) => setFormFact(e.target.value)}
                  required
                  placeholder="Tuliskan fakta observasi secara objektif dan bebas label negatif..."
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-800 outline-none focus:ring-2 focus:ring-rose-400"
                />
              </div>

              <div>
                <label className="block text-xs font-extrabold text-slate-700 mb-1">
                  Pemicu / Konteks Kejadian
                </label>
                <textarea
                  rows={4}
                  value={formTrigger}
                  onChange={(e) => setFormTrigger(e.target.value)}
                  placeholder="Misal: kelelahan, belum sarapan, kesulitan instruksi, atau dinamika kelompok..."
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-800 outline-none focus:ring-2 focus:ring-rose-400"
                />
              </div>

              <div>
                <label className="block text-xs font-extrabold text-slate-700 mb-1">
                  Rencana Tindak Lanjut &amp; Kesepakatan <span className="text-rose-500">*</span>
                </label>
                <textarea
                  rows={4}
                  value={formFollowUp}
                  onChange={(e) => setFormFollowUp(e.target.value)}
                  required
                  placeholder="Misal: bimbingan individual, penyesuaian strategi belajar, atau komunikasi orang tua..."
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-800 outline-none focus:ring-2 focus:ring-rose-400"
                />
              </div>
            </div>

            {/* Sakelar Visibilitas Orang Tua + Tombol Simpan */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-3 border-t border-slate-100">
              <label className="flex items-start gap-3 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={formVisibleToParent}
                  onChange={(e) => setFormVisibleToParent(e.target.checked)}
                  className="mt-1 w-4 h-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 cursor-pointer"
                />
                <div>
                  <div className="text-xs font-extrabold text-slate-800 flex items-center gap-1.5">
                    {formVisibleToParent ? (
                      <Eye className="w-3.5 h-3.5 text-emerald-600" />
                    ) : (
                      <EyeOff className="w-3.5 h-3.5 text-slate-400" />
                    )}
                    <span>Tampilkan di Portal Orang Tua / Wali Murid</span>
                  </div>
                  <p className="text-[11px] text-slate-500">
                    Bawaan nonaktif (privat sekolah). Aktifkan hanya jika catatan siap dibaca
                    orang tua anak terkait.
                  </p>
                </div>
              </label>

              <div className="flex items-center gap-2.5 justify-end">
                <button
                  type="button"
                  onClick={() => setIsFormOpen(false)}
                  className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-extrabold transition cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSaving || studentsInFormClass.length === 0}
                  className="px-5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white text-xs font-extrabold shadow-sm transition cursor-pointer"
                >
                  {isSaving
                    ? 'Menyimpan...'
                    : editingId
                    ? 'Simpan Perubahan'
                    : 'Simpan Catatan'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Daftar Catatan (no-print) */}
      {isLoading ? (
        <div className="bg-white rounded-3xl border border-slate-200 p-10 text-center text-sm font-semibold text-slate-500 no-print">
          Memuat data catatan bimbingan siswa...
        </div>
      ) : visibleRecords.length === 0 ? (
        <div className="bg-white rounded-3xl border border-slate-200 p-10 text-center space-y-2 no-print">
          <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center mx-auto">
            <Users className="w-6 h-6" />
          </div>
          <h3 className="font-display font-extrabold text-base text-slate-700">
            Belum ada catatan bimbingan untuk filter saat ini
          </h3>
          <p className="text-xs text-slate-500">
            Klik tombol <strong>Tambah Catatan Bimbingan</strong> untuk mencatat observasi dan
            tindak lanjut siswa.
          </p>
        </div>
      ) : (
        <div className="space-y-4 no-print">
          {visibleRecords.map((rec) => {
            const catStyle = CATEGORY_STYLE_MAP[rec.category];
            const statStyle = STATUS_STYLE_MAP[rec.status];
            const editable = canModifyRecord(rec);

            return (
              <article
                key={rec.id}
                className={`bg-white rounded-3xl border-2 ${catStyle.border} p-5 shadow-2xs space-y-4`}
              >
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-3 border-b border-slate-100">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-display font-black text-base text-slate-800">
                        {rec.studentName}
                      </h3>
                      <span className="text-[11px] font-extrabold bg-slate-100 text-slate-700 px-2.5 py-0.5 rounded-full">
                        {rec.className}
                      </span>
                      {rec.nisn && (
                        <span className="text-[11px] font-mono text-slate-500">
                          NISN: {rec.nisn}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="inline-flex items-center gap-1 font-semibold text-slate-600">
                        <Calendar className="w-3.5 h-3.5 text-rose-500" />
                        {formatDisplayDate(rec.date)}
                        {rec.incidentTime ? ` • ${rec.incidentTime} WIB` : ''}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 text-[11px] font-extrabold px-2.5 py-0.5 rounded-full border ${catStyle.badge}`}
                      >
                        {rec.category}
                      </span>
                    </div>
                  </div>

                  {/* Kontrol Status, Visibilitas Wali, Edit & Hapus */}
                  <div className="flex flex-wrap items-center gap-2">
                    {editable ? (
                      <select
                        value={rec.status}
                        onChange={(e) =>
                          handleStatusChange(rec, e.target.value as StudentIncidentStatus)
                        }
                        aria-label={`Ubah status ${rec.studentName}`}
                        className={`text-xs font-extrabold px-3 py-1.5 rounded-xl border outline-none cursor-pointer ${statStyle.badge}`}
                      >
                        {STUDENT_INCIDENT_STATUSES.map((st) => (
                          <option key={st} value={st}>
                            {st}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <span
                        className={`inline-flex items-center gap-1.5 text-xs font-extrabold px-3 py-1.5 rounded-xl border ${statStyle.badge}`}
                      >
                        <span className={`w-2 h-2 rounded-full ${statStyle.dot}`} />
                        {rec.status}
                      </span>
                    )}

                    {editable && (
                      <button
                        type="button"
                        onClick={() => handleToggleParentVisibility(rec)}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-extrabold border transition cursor-pointer ${
                          rec.visibleToParent
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-300 hover:bg-emerald-100'
                            : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                        }`}
                        title={
                          rec.visibleToParent
                            ? 'Klik untuk menyembunyikan dari portal Orang Tua'
                            : 'Klik untuk membagikan ke portal Orang Tua anak terkait'
                        }
                      >
                        {rec.visibleToParent ? (
                          <>
                            <Eye className="w-3.5 h-3.5" />
                            <span>Tampil di Wali Murid</span>
                          </>
                        ) : (
                          <>
                            <EyeOff className="w-3.5 h-3.5" />
                            <span>Privat Sekolah</span>
                          </>
                        )}
                      </button>
                    )}

                    {editable && (
                      <>
                        <button
                          type="button"
                          onClick={() => openEditForm(rec)}
                          className="p-2 rounded-xl bg-sky-50 hover:bg-sky-100 text-sky-700 border border-sky-200 transition cursor-pointer"
                          title="Edit Catatan"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(rec)}
                          className="p-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-600 border border-rose-200 transition cursor-pointer"
                          title="Hapus Catatan"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
                  <div className="rounded-2xl bg-slate-50 border border-slate-200/70 p-3.5">
                    <div className="text-[11px] font-black uppercase tracking-wider text-slate-600 mb-1">
                      Deskripsi Fakta Singkat
                    </div>
                    <p className="text-xs sm:text-sm text-slate-700 leading-relaxed whitespace-pre-line">
                      {rec.factDescription}
                    </p>
                  </div>

                  <div className="rounded-2xl bg-amber-50/50 border border-amber-200/70 p-3.5">
                    <div className="text-[11px] font-black uppercase tracking-wider text-amber-800 mb-1">
                      Pemicu / Konteks Kejadian
                    </div>
                    <p className="text-xs sm:text-sm text-slate-700 leading-relaxed whitespace-pre-line">
                      {rec.triggerContext || '-'}
                    </p>
                  </div>

                  <div className="rounded-2xl bg-emerald-50/50 border border-emerald-200/70 p-3.5">
                    <div className="text-[11px] font-black uppercase tracking-wider text-emerald-800 mb-1">
                      Rencana Tindak Lanjut
                    </div>
                    <p className="text-xs sm:text-sm text-slate-700 leading-relaxed whitespace-pre-line">
                      {rec.followUpPlan}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                  <span>
                    Dicatat oleh: <strong className="text-slate-700">{rec.recordedBy}</strong>
                    {rec.recordedByRole ? ` (${rec.recordedByRole})` : ''}
                  </span>
                  <span>
                    {rec.academicYear} • {rec.semester}
                  </span>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Modal Konfirmasi Hapus Inline (Tanpa window.confirm) */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 no-print">
          <div className="bg-white rounded-3xl border-2 border-rose-200 max-w-md w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-11 h-11 rounded-2xl bg-rose-100 text-rose-600 flex items-center justify-center shrink-0">
                <AlertCircle className="w-6 h-6" />
              </div>
              <div>
                <h3 className="font-display font-black text-base text-slate-800">
                  Hapus Catatan Bimbingan?
                </h3>
                <p className="text-xs text-slate-600 mt-1">
                  Catatan bimbingan untuk <strong>{deleteTarget.studentName}</strong> (
                  {formatDisplayDate(deleteTarget.date)}) akan dihapus permanen.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                disabled={isDeleting}
                className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-extrabold transition cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                disabled={isDeleting}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold transition cursor-pointer"
              >
                {isDeleting ? 'Menghapus...' : 'Ya, Hapus'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Area Cetak Resmi Rekap Bimbingan Guru / Sekolah */}
      <div className="hidden print:block p-4 text-slate-900 space-y-4">
        <div className="border-b-2 border-slate-800 pb-3 text-center">
          <h1 className="text-lg font-black uppercase">{profile.name}</h1>
          <p className="text-xs text-slate-600">{profile.alamat}</p>
          <h2 className="text-sm font-extrabold uppercase mt-2">
            REKAPITULASI CATATAN MASALAH &amp; BIMBINGAN SISWA
          </h2>
          <p className="text-xs mt-0.5">
            Tahun Ajaran {filterYear || activeYear} • {filterSemester || activeSemester} • Kelas:{' '}
            {isGuruKelas && lockedClass ? lockedClass : filterClass}
          </p>
        </div>

        <table className="w-full border-collapse border border-slate-400 text-[11px]">
          <thead>
            <tr className="bg-slate-100">
              <th className="border border-slate-400 p-1.5 text-center w-8">No</th>
              <th className="border border-slate-400 p-1.5 text-left">Tanggal &amp; Siswa</th>
              <th className="border border-slate-400 p-1.5 text-left">Kategori</th>
              <th className="border border-slate-400 p-1.5 text-left">Deskripsi Fakta &amp; Pemicu</th>
              <th className="border border-slate-400 p-1.5 text-left">Rencana Tindak Lanjut</th>
              <th className="border border-slate-400 p-1.5 text-center">Status</th>
            </tr>
          </thead>
          <tbody>
            {visibleRecords.map((rec, idx) => (
              <tr key={rec.id}>
                <td className="border border-slate-400 p-1.5 text-center align-top">{idx + 1}</td>
                <td className="border border-slate-400 p-1.5 align-top">
                  <div className="font-bold">{rec.studentName}</div>
                  <div>{rec.className}</div>
                  <div>{formatDisplayDate(rec.date)}</div>
                </td>
                <td className="border border-slate-400 p-1.5 align-top">{rec.category}</td>
                <td className="border border-slate-400 p-1.5 align-top">
                  <div>{rec.factDescription}</div>
                  {rec.triggerContext && (
                    <div className="text-slate-600 mt-1">
                      <em>Pemicu: {rec.triggerContext}</em>
                    </div>
                  )}
                </td>
                <td className="border border-slate-400 p-1.5 align-top">{rec.followUpPlan}</td>
                <td className="border border-slate-400 p-1.5 text-center align-top font-bold">
                  {rec.status}
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="grid grid-cols-2 gap-8 pt-6 text-xs">
          <div className="text-center">
            <p>Mengetahui,</p>
            <p>Kepala {profile.name}</p>
            <div className="h-16" />
            <p className="font-bold underline">{kepsek.nama}</p>
            <p>{formatNipLabel(kepsek.status, kepsek.nip)}</p>
          </div>
          <div className="text-center">
            <p>Jakarta, {formatDisplayDate(getLocalTodayStr())}</p>
            <p>{printWaliKelas ? `Wali ${printWaliKelas.penugasan}` : 'Guru Pembimbing'}</p>
            <div className="h-16" />
            <p className="font-bold underline">{printWaliKelas?.nama || activeUser.name}</p>
            <p>{printWaliKelas ? formatNipLabel(printWaliKelas.statusPegawai, printWaliKelas.nip) : ''}</p>
          </div>
        </div>
      </div>
    </div>
  );
};
