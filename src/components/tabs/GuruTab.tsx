import React, { useState, useRef, useMemo } from 'react';
import {
  Users,
  FileDown,
  Upload,
  FileSpreadsheet,
  Plus,
  Edit,
  Trash2,
  Filter,
  Briefcase,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  Search,
  X,
  CloudUpload,
  GraduationCap,
  Network,
  Printer,
  FileText,
  ChevronDown,
} from 'lucide-react';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { SchoolProfile, Teacher } from '../../types';
import {
  downloadTemplateTeachersXLSX,
  exportTeachersToXLSX,
  parseImportTeachersXLSX,
  generateAccountUsername,
} from '../../utils/excel';
import { MAX_TEACHERS, saveTeachersToFirestoreBatch, deleteTeacherPermanently } from '../../utils/teacherFirestore';
import { saveStudentsToFirestoreBatch } from '../../utils/studentFirestore';
import { CLASSES_LIST, getStoredAdminPassword, getStoredStudents } from '../../utils/storage';
import { db, formatFirebaseTechnicalError, isFirestoreQuotaPaused, isQuotaExhaustedError, markFirestoreQuotaPaused, notifyCloudSyncState } from '../../utils/firebase';
import {
  extractImageFilesFromClipboard,
  extractImageFilesFromDataTransfer,
  useWindowImagePaste,
} from '../../utils/imageDropPaste';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import {
  cleanNomorKepegawaian,
  compareTeachersByHierarchy,
  formatNomorKepegawaian,
  formatTmtDisplay,
  getTeacherCategory,
  getTeacherHierarchyRank,
  getTeacherTmtRaw,
  normalizeTmtToIso,
  parseTmtDateInfo,
  resolveKepalaSekolah,
  sortByJabatanHierarchy,
} from '../../utils/teacherSync';
import { downloadDukPdf } from '../../utils/dukExport';
import { DEFAULT_SCHOOL_PROFILE } from '../../data/defaultData';
import {
  IMMUTABLE_BUNDLE_IDS,
  IMMUTABLE_LOCAL_KEYS,
  isDeletingRef,
  safeWriteBundledDoc,
  sanitizeBundleSegment,
  writeImmutableLocalJson,
} from '../../utils/immutableStorage';

const getJabatanBadgeClass = (pos: string) => {
  const rank = getTeacherHierarchyRank(pos);
  if (rank === 1) {
    return 'bg-rose-100 text-rose-900 border-rose-300 font-black';
  }
  if (rank === 2) {
    return 'bg-indigo-100 text-indigo-900 border-indigo-300 font-black';
  }
  if (rank === 3) {
    return 'bg-violet-100 text-violet-900 border-violet-300 font-black';
  }
  if (rank === 4) {
    return 'bg-fuchsia-100 text-fuchsia-900 border-fuchsia-300 font-black';
  }
  if (rank === 6) {
    const p = (pos || '').trim().toLowerCase();
    if (p.includes('pustakawan')) return 'bg-teal-50 text-teal-800 border-teal-300 font-extrabold';
    if (p.includes('laboran')) return 'bg-purple-50 text-purple-800 border-purple-300 font-extrabold';
    return 'bg-sky-50 text-sky-800 border-sky-300 font-extrabold';
  }
  if (rank === 7) {
    const p = (pos || '').trim().toLowerCase();
    if (p.includes('penjaga')) return 'bg-amber-50 text-amber-800 border-amber-300 font-extrabold';
    if (p.includes('keamanan') || p.includes('satpam')) return 'bg-orange-50 text-orange-800 border-orange-300 font-extrabold';
    return 'bg-slate-100 text-slate-800 border-slate-300 font-extrabold';
  }
  return 'bg-emerald-50 text-emerald-800 border-emerald-300 font-bold';
};

interface GuruTableRowProps {
  teacher: Teacher;
  rowIndex: number;
  onOpenZoom: (url: string, title: string) => void;
  onEdit: (teacher: Teacher) => void;
  onDelete: (teacher: Teacher) => void;
}

const GuruTableRow = React.memo<GuruTableRowProps>(
  ({ teacher: t, rowIndex, onOpenZoom, onEdit, onDelete }) => (
    <tr className="hover:bg-slate-50">
      <td className="p-3 text-center font-mono text-xs font-bold text-slate-500">
        {rowIndex + 1}
      </td>
      <td className="p-3">
        <div className="flex items-center gap-2.5">
          <img
            src={t.fotoUrl}
            alt={t.nama}
            onClick={() => onOpenZoom(t.fotoUrl, t.nama)}
            className="w-10 h-10 rounded-xl object-cover border border-slate-200 cursor-zoom-in"
          />
          <div>
            <div className="font-bold text-slate-800">{t.nama}</div>
            <div className="text-[11px] text-slate-500">{t.statusPernikahan}</div>
          </div>
        </div>
      </td>
      <td className="p-3 text-center">
        <span className="inline-block px-2.5 py-0.5 rounded-full text-[11px] font-extrabold bg-rose-50 text-rose-800 border border-rose-200">
          {t.statusPegawai}
        </span>
      </td>
      <td className="p-3 font-mono font-bold text-slate-700">
        {formatNomorKepegawaian(t.statusPegawai, t.nip)}
      </td>
      <td className="p-3 text-slate-600 text-xs">
        <div>{t.tempatLahir}, {t.tanggalLahir}</div>
      </td>
      <td className="p-3 text-center font-mono text-xs font-bold text-slate-700 whitespace-nowrap">
        {formatTmtDisplay(getTeacherTmtRaw(t))}
      </td>
      <td className="p-3 text-center">
        <div className="flex flex-col items-center gap-1">
          <span className={`inline-block px-3 py-1 rounded-full text-xs border shadow-2xs ${getJabatanBadgeClass(t.penugasan)}`}>
            {t.penugasan}
          </span>
          {t.tugasTambahanKelas && (
            <span className="inline-block px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-indigo-50 text-indigo-800 border border-indigo-200 whitespace-nowrap">
              Wali Tambahan: {t.tugasTambahanKelas}
            </span>
          )}
        </div>
      </td>
      <td className="p-3 text-center font-mono text-xs">
        <span className="font-bold text-slate-800">{t.username}</span>
      </td>
      <td className="p-3 text-right">
        <div className="flex items-center justify-end gap-1.5">
          <button
            onClick={() => onEdit(t)}
            className="p-1.5 rounded-lg text-sky-600 hover:bg-sky-50"
            title="Edit Data"
          >
            <Edit className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => onDelete(t)}
            className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 cursor-pointer"
            title="Hapus Data"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </td>
    </tr>
  )
);

type TeacherSortOption =
  | 'hierarki'
  | 'nama-asc'
  | 'nama-desc'
  | 'status-asc'
  | 'status-desc'
  | 'nip-asc'
  | 'nip-desc'
  | 'tmt-asc'
  | 'tmt-desc'
  | 'jabatan-asc'
  | 'jabatan-desc';

const STATUS_PEGAWAI_ORDER: Record<string, number> = {
  PNS: 1,
  PPPK: 2,
  KKI: 3,
  Honor: 4,
};

interface Props {
  teachers: Teacher[];
  profile?: SchoolProfile;
  onSaveTeachers: (teachers: Teacher[]) => void;
  onDeleteTeacher?: (teacherId: string) => Promise<boolean> | void;
  showToast: (msg: string, type?: 'success' | 'error') => void;
  onOpenZoom: (url: string, title: string) => void;
}

export const GuruTab: React.FC<Props> = ({
  teachers,
  profile,
  onSaveTeachers,
  onDeleteTeacher,
  showToast,
  onOpenZoom,
}) => {
  const effectiveProfile = profile || DEFAULT_SCHOOL_PROFILE;
  const [viewMode, setViewMode] = useState<'tabel' | 'struktur' | 'duk'>('tabel');
  const [activeSubmenu, setActiveSubmenu] = useState<'semua' | 'pendidik' | 'tendik'>('semua');
  const [filterJabatan, setFilterJabatan] = useState<string>('all');
  const [isFilterOpen, setIsFilterOpen] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const debouncedSearchQuery = useDebouncedValue(searchQuery, 300);
  const [sortBy, setSortBy] = useState<TeacherSortOption>('hierarki');
  const [editId, setEditId] = useState<string | null>(null);
  const [nama, setNama] = useState('');
  const [statusPegawai, setStatusPegawai] = useState<'PNS' | 'PPPK' | 'KKI' | 'Honor'>('PNS');
  const [nip, setNip] = useState('');
  const [tempatLahir, setTempatLahir] = useState('');
  const [tanggalLahir, setTanggalLahir] = useState('');
  const [tmtPertama, setTmtPertama] = useState('');
  const [statusPernikahan, setStatusPernikahan] = useState<'Menikah' | 'Belum Menikah' | 'Janda' | 'Duda'>('Menikah');
  const [penugasan, setPenugasan] = useState('Kelas 6A');
  const [tugasTambahanKelas, setTugasTambahanKelas] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('123');
  const [fotoUrl, setFotoUrl] = useState('https://images.unsplash.com/photo-1544005313-94ddf0286df2?w=150');
  const [deletingTeacher, setDeletingTeacher] = useState<Teacher | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isDraggingPhoto, setIsDraggingPhoto] = useState(false);
  const [isSyncingAccounts, setIsSyncingAccounts] = useState(false);
  const [isExportingDukPdf, setIsExportingDukPdf] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const photoFileInputRef = useRef<HTMLInputElement>(null);

  const handleSyncAccountsToCloud = async () => {
    if (isSyncingAccounts) return;
    if (isFirestoreQuotaPaused()) {
      notifyCloudSyncState('offline');
      showToast('Kuota tulis harian Firestore sedang habis. Sinkronisasi cloud dijeda sementara.', 'error');
      return;
    }
    setIsSyncingAccounts(true);
    notifyCloudSyncState('syncing');
    try {
      const localStudents = getStoredStudents();
      await saveTeachersToFirestoreBatch(teachers);
      if (localStudents.length > 0) {
        await saveStudentsToFirestoreBatch(localStudents);
      }
      const adminPass = getStoredAdminPassword().trim() || 'admin';
      const nowIso = new Date().toISOString();
      await setDoc(
        doc(db, 'settings', 'admin_credentials'),
        {
          password: adminPass,
          active: true,
          updatedAt: nowIso,
          serverTime: serverTimestamp(),
        },
        { merge: true }
      );

      const usersById: Record<string, any> = {
        admin_primary: {
          uid: 'admin_primary',
          role: 'admin',
          username: 'admin',
          nama: 'Administrator Sekolah',
          updatedAt: nowIso,
        },
      };
      teachers.forEach((t, idx) => {
        const key = sanitizeBundleSegment(t.id || t.username || `guru_${idx}`);
        usersById[key] = {
          id: t.id,
          role: 'guru',
          username: t.username || '',
          nama: t.nama || '',
          jabatan: (t as any).jabatan || t.penugasan || '',
          penugasan: t.penugasan || '',
          updatedAt: nowIso,
        };
      });
      localStudents.forEach((s, idx) => {
        const key = sanitizeBundleSegment(s.id || s.nisn || `siswa_${idx}`);
        usersById[key] = {
          id: s.id,
          role: 'siswa',
          username: s.username || s.nisn || '',
          nama: s.nama || '',
          kelas: s.kelas || '',
          nisn: s.nisn || '',
          updatedAt: nowIso,
        };
      });
      writeImmutableLocalJson(IMMUTABLE_LOCAL_KEYS.USERS, usersById);
      const usersBundleRes = await safeWriteBundledDoc({
        bundleId: IMMUTABLE_BUNDLE_IDS.USERS,
        npsn: profile?.npsn,
        guardNonEmptyTarget: usersById,
        payload: {
          count: Object.keys(usersById).length,
          usersById,
        },
        merge: true,
      });
      if (!usersBundleRes.ok && usersBundleRes.error) {
        throw new Error(usersBundleRes.error);
      }

      notifyCloudSyncState('connected');
      showToast(
        `Berhasil menyinkronkan ${teachers.length} akun Guru/Pegawai, ${localStudents.length} akun Siswa, & password Admin ke Cloud Firestore!`,
        'success'
      );
    } catch (err: any) {
      if (isQuotaExhaustedError(err)) markFirestoreQuotaPaused(err);
      notifyCloudSyncState('offline');
      showToast(`Gagal sinkronisasi akun ke Cloud Firestore: ${formatFirebaseTechnicalError(err).display}`, 'error');
    } finally {
      setIsSyncingAccounts(false);
    }
  };

  const isAtMaxCapacity = teachers.length >= MAX_TEACHERS;

  const handleImportTeachers = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const remainingSlots = Math.max(0, MAX_TEACHERS - teachers.length);
    if (remainingSlots === 0) {
      showToast(`Kuota maksimal ${MAX_TEACHERS} guru & pegawai sudah penuh! Hapus beberapa data terlebih dahulu.`, 'error');
      if (e.target) e.target.value = '';
      return;
    }

    try {
      const { newTeachers, count } = await parseImportTeachersXLSX(file, teachers);
      if (count === 0) {
        showToast('Tidak ada data guru yang valid di dalam file Excel!', 'error');
        return;
      }
      const allowedImport = newTeachers.slice(0, remainingSlots);
      onSaveTeachers([...teachers, ...allowedImport]);
      if (newTeachers.length > remainingSlots) {
        showToast(
          `Berhasil mengimpor ${allowedImport.length} dari ${count} data karena batas maksimal ${MAX_TEACHERS} guru & pegawai telah tercapai.`,
          'success'
        );
      } else {
        showToast(`Berhasil mengimpor ${allowedImport.length} data guru & pegawai! Akun login otomatis siap digunakan.`, 'success');
      }
    } catch (err: any) {
      showToast(`Gagal membaca file Excel: ${err?.message || 'Format data tidak valid'}`, 'error');
    } finally {
      if (e.target) {
        e.target.value = '';
      }
    }
  };

  // Kompres foto sebelum disimpan agar maksimal 60 guru & pegawai tetap ringan di Firestore & cache lokal
  const processTeacherPhotoFile = (file: File) => {
    if (!file.type.startsWith('image/') && !/\.(png|jpe?g|webp|gif|bmp|avif)$/i.test(file.name)) {
      showToast('File harus berupa gambar (PNG, JPG, WEBP, dll.)!', 'error');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const rawDataUrl = reader.result as string;
      const img = new Image();
      img.onload = () => {
        const MAX_SIZE = 240;
        let w = img.width;
        let h = img.height;
        if (w > h && w > MAX_SIZE) {
          h = Math.round((h * MAX_SIZE) / w);
          w = MAX_SIZE;
        } else if (h >= w && h > MAX_SIZE) {
          w = Math.round((w * MAX_SIZE) / h);
          h = MAX_SIZE;
        }
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, w);
        canvas.height = Math.max(1, h);
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          setFotoUrl(canvas.toDataURL('image/jpeg', 0.78));
        } else {
          setFotoUrl(rawDataUrl);
        }
        showToast('Foto guru/pegawai berhasil dimuat!', 'success');
      };
      img.onerror = () => {
        setFotoUrl(rawDataUrl);
        showToast('Foto guru/pegawai berhasil dimuat!', 'success');
      };
      img.src = rawDataUrl;
    };
    reader.readAsDataURL(file);
  };

  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      processTeacherPhotoFile(file);
    }
    if (e.target) {
      e.target.value = '';
    }
  };

  useWindowImagePaste({
    enabled: true,
    onImageFiles: (files) => {
      if (files[0]) processTeacherPhotoFile(files[0]);
    },
  });

  const handleEdit = (t: Teacher) => {
    setEditId(t.id);
    setNama(t.nama);
    setStatusPegawai(t.statusPegawai);
    setNip(t.nip);
    setTempatLahir(t.tempatLahir);
    setTanggalLahir(t.tanggalLahir);
    setTmtPertama(normalizeTmtToIso(getTeacherTmtRaw(t)));
    setStatusPernikahan(t.statusPernikahan);
    setPenugasan(t.penugasan);
    setTugasTambahanKelas(t.tugasTambahanKelas || '');
    setUsername(t.username);
    setPassword(t.password);
    setFotoUrl(t.fotoUrl);
    setViewMode('tabel');
  };

  const handleReset = () => {
    setEditId(null);
    setNama('');
    setStatusPegawai('PNS');
    setNip('');
    setTempatLahir('');
    setTanggalLahir('');
    setTmtPertama('');
    setStatusPernikahan('Menikah');
    setPenugasan('Kelas 6A');
    setTugasTambahanKelas('');
    setUsername('');
    setPassword('123');
    setFotoUrl('https://images.unsplash.com/photo-1544005313-94ddf0286df2?w=150');
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!nama.trim()) {
      showToast('Harap isi nama guru/pegawai!', 'error');
      return;
    }

    if (!editId && teachers.length >= MAX_TEACHERS) {
      showToast(`Kuota maksimal ${MAX_TEACHERS} guru & pegawai sudah penuh!`, 'error');
      return;
    }

    const existingUsernames = new Set(
      teachers.filter((t) => t.id !== editId).map((t) => (t.username || '').toLowerCase())
    );
    const finalUsername = username.trim() || generateAccountUsername(nama, nip, existingUsernames);
    const finalPassword = password.trim() || '123';
    const cleanTugasTambahan = tugasTambahanKelas.trim() || undefined;
    const normalizedNip =
      nip.trim() === '-' ? '-' : cleanNomorKepegawaian(nip) || nip.trim();
    const normalizedTmt = normalizeTmtToIso(tmtPertama);

    if (editId) {
      const updated = teachers.map((t) =>
        t.id === editId
          ? {
              ...t,
              nama,
              statusPegawai,
              nip: normalizedNip,
              tempatLahir,
              tanggalLahir,
              tmtPertama: normalizedTmt,
              tmt: normalizedTmt,
              statusPernikahan,
              penugasan,
              tugasTambahanKelas: cleanTugasTambahan,
              username: finalUsername,
              password: finalPassword,
              fotoUrl,
            }
          : t
      );
      onSaveTeachers(updated);
      showToast(`Data guru/pegawai ${nama} berhasil diperbarui!`, 'success');
    } else {
      const newTeacher: Teacher = {
        id: `t_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        nama,
        statusPegawai,
        nip: normalizedNip,
        tempatLahir,
        tanggalLahir,
        tmtPertama: normalizedTmt,
        tmt: normalizedTmt,
        statusPernikahan,
        penugasan,
        tugasTambahanKelas: cleanTugasTambahan,
        username: finalUsername,
        password: finalPassword,
        fotoUrl,
      };
      onSaveTeachers([...teachers, newTeacher]);
      showToast(`Guru/pegawai ${nama} berhasil ditambahkan! (${teachers.length + 1}/${MAX_TEACHERS})`, 'success');
    }
    handleReset();
  };

  const handleConfirmDelete = async () => {
    if (!deletingTeacher || isDeleting) return;
    const target = deletingTeacher;
    setIsDeleting(true);
    isDeletingRef.current = true;
    try {
      if (onDeleteTeacher) {
        const ok = await onDeleteTeacher(target.id);
        if (ok) {
          showToast('Data guru dan akun berhasil dihapus dari Cloud!', 'success');
        } else {
          const res = await deleteTeacherPermanently(target.id, teachers, effectiveProfile.npsn);
          if (res.success) {
            onSaveTeachers(res.updatedTeachers);
            showToast('Data guru dan akun berhasil dihapus dari Cloud!', 'success');
          } else {
            onSaveTeachers(teachers.filter((t) => t.id !== target.id));
            showToast(`${target.nama} berhasil dihapus`, 'success');
          }
        }
      } else {
        const res = await deleteTeacherPermanently(target.id, teachers, effectiveProfile.npsn);
        if (res.success) {
          onSaveTeachers(res.updatedTeachers);
          showToast('Data guru dan akun berhasil dihapus dari Cloud!', 'success');
        } else {
          onSaveTeachers(teachers.filter((t) => t.id !== target.id));
          showToast(`${target.nama} berhasil dihapus`, 'success');
        }
      }
      if (editId === target.id) {
        handleReset();
      }
      setDeletingTeacher(null);
    } catch (err: any) {
      console.error('Error saat menghapus data guru:', err);
      showToast(`Gagal menghapus data guru: ${err?.message || 'Kendala jaringan'}`, 'error');
    } finally {
      isDeletingRef.current = false;
      setIsDeleting(false);
    }
  };

  const pendidikTeachersCount = useMemo(
    () => teachers.filter((t) => getTeacherCategory(t.penugasan) === 'pendidik').length,
    [teachers]
  );
  const tendikTeachersCount = useMemo(
    () => teachers.filter((t) => getTeacherCategory(t.penugasan) === 'tendik').length,
    [teachers]
  );

  const hierarchyOrderedTeachers = useMemo(
    () => sortByJabatanHierarchy(teachers),
    [teachers]
  );

  const kepsekInfo = useMemo(
    () => resolveKepalaSekolah(hierarchyOrderedTeachers, effectiveProfile),
    [hierarchyOrderedTeachers, effectiveProfile]
  );

  const filteredAndSortedTeachers = useMemo(() => {
    const filtered = teachers.filter((t) => {
      // 1. Filter Submenu (Semua vs Pendidik vs Tenaga Kependidikan)
      const category = getTeacherCategory(t.penugasan);
      const rank = getTeacherHierarchyRank(t.penugasan);
      if (activeSubmenu === 'pendidik' && category !== 'pendidik') return false;
      if (activeSubmenu === 'tendik' && category !== 'tendik') return false;

      // 2. Filter Spesifik Jabatan
      if (filterJabatan !== 'all') {
        const p = (t.penugasan || '').trim().toLowerCase();
        if (filterJabatan === 'guru') {
          if (rank !== 5) return false;
        } else if (filterJabatan === 'Kepala Sekolah') {
          if (rank !== 1) return false;
        } else if (filterJabatan === 'Wakil Kepala Sekolah') {
          if (rank !== 2) return false;
        } else if (filterJabatan === 'Bendahara Keuangan') {
          if (rank !== 3) return false;
        } else if (filterJabatan === 'Bendahara Barang') {
          if (rank !== 4) return false;
        } else if (filterJabatan === 'wali_kelas') {
          if (rank !== 5 || (!p.startsWith('kelas ') && !p.startsWith('wali'))) return false;
        } else if (filterJabatan === 'guru_mapel') {
          if (rank !== 5 || p.startsWith('kelas ') || p.startsWith('wali')) return false;
        } else if (filterJabatan === 'operator_admin') {
          if (rank !== 6) return false;
        } else if (filterJabatan === 'penjaga_kebersihan_keamanan') {
          if (rank !== 7) return false;
        } else if (t.penugasan !== filterJabatan) {
          return false;
        }
      }

      // 3. Pencarian Teks
      if (!debouncedSearchQuery.trim()) return true;
      const q = debouncedSearchQuery.toLowerCase().trim();
      return (
        (t.nama || '').toLowerCase().includes(q) ||
        (t.nip || '').toLowerCase().includes(q) ||
        (t.penugasan || '').toLowerCase().includes(q) ||
        (t.tugasTambahanKelas || '').toLowerCase().includes(q) ||
        (t.statusPegawai || '').toLowerCase().includes(q) ||
        (t.username || '').toLowerCase().includes(q) ||
        formatTmtDisplay(getTeacherTmtRaw(t)).toLowerCase().includes(q)
      );
    });

    return [...filtered].sort((a, b) => {
      const compareName = () =>
        (a.nama || '').localeCompare(b.nama || '', 'id', { sensitivity: 'base' });

      switch (sortBy) {
        case 'hierarki':
          return compareTeachersByHierarchy(a, b);
        case 'nama-desc':
          return (b.nama || '').localeCompare(a.nama || '', 'id', { sensitivity: 'base' });
        case 'status-asc': {
          const rankA = STATUS_PEGAWAI_ORDER[a.statusPegawai] ?? 99;
          const rankB = STATUS_PEGAWAI_ORDER[b.statusPegawai] ?? 99;
          return rankA !== rankB ? rankA - rankB : compareName();
        }
        case 'status-desc': {
          const rankA = STATUS_PEGAWAI_ORDER[a.statusPegawai] ?? 0;
          const rankB = STATUS_PEGAWAI_ORDER[b.statusPegawai] ?? 0;
          return rankA !== rankB ? rankB - rankA : compareName();
        }
        case 'nip-asc': {
          const nipA = cleanNomorKepegawaian(a.nip);
          const nipB = cleanNomorKepegawaian(b.nip);
          const cmp = nipA.localeCompare(nipB, undefined, { numeric: true });
          return cmp !== 0 ? cmp : compareName();
        }
        case 'nip-desc': {
          const nipA = cleanNomorKepegawaian(a.nip);
          const nipB = cleanNomorKepegawaian(b.nip);
          const cmp = nipB.localeCompare(nipA, undefined, { numeric: true });
          return cmp !== 0 ? cmp : compareName();
        }
        case 'tmt-asc': {
          const tA = parseTmtDateInfo(getTeacherTmtRaw(a)).timestamp ?? Number.POSITIVE_INFINITY;
          const tB = parseTmtDateInfo(getTeacherTmtRaw(b)).timestamp ?? Number.POSITIVE_INFINITY;
          if (tA !== tB) return tA - tB;
          return compareName();
        }
        case 'tmt-desc': {
          const tA = parseTmtDateInfo(getTeacherTmtRaw(a)).timestamp ?? -1;
          const tB = parseTmtDateInfo(getTeacherTmtRaw(b)).timestamp ?? -1;
          if (tA !== tB) return tB - tA;
          return compareName();
        }
        case 'jabatan-asc': {
          const cmp = (a.penugasan || '').localeCompare(b.penugasan || '', 'id', {
            numeric: true,
            sensitivity: 'base',
          });
          return cmp !== 0 ? cmp : compareName();
        }
        case 'jabatan-desc': {
          const cmp = (b.penugasan || '').localeCompare(a.penugasan || '', 'id', {
            numeric: true,
            sensitivity: 'base',
          });
          return cmp !== 0 ? cmp : compareName();
        }
        case 'nama-asc':
          return compareName();
        default:
          return compareName();
      }
    });
  }, [teachers, activeSubmenu, filterJabatan, debouncedSearchQuery, sortBy]);

  const handleDownloadDukPdf = async () => {
    if (isExportingDukPdf || teachers.length === 0) return;
    setIsExportingDukPdf(true);
    try {
      const fname = await downloadDukPdf(teachers, effectiveProfile);
      showToast(`Daftar Urut Kepangkatan (${fname}) berhasil diunduh.`, 'success');
    } catch (err: any) {
      showToast(`Gagal mengunduh PDF DUK: ${err?.message || 'Terjadi kesalahan'}`, 'error');
    } finally {
      setIsExportingDukPdf(false);
    }
  };

  const handleToggleColumnSort = (col: 'nama' | 'status' | 'nip' | 'tmt' | 'jabatan') => {
    setSortBy((prev) => {
      if (col === 'nama') return prev === 'nama-asc' ? 'nama-desc' : 'nama-asc';
      if (col === 'status') return prev === 'status-asc' ? 'status-desc' : 'status-asc';
      if (col === 'nip') return prev === 'nip-asc' ? 'nip-desc' : 'nip-asc';
      if (col === 'tmt') return prev === 'tmt-asc' ? 'tmt-desc' : 'tmt-asc';
      if (col === 'jabatan') {
        if (prev === 'hierarki') return 'jabatan-asc';
        if (prev === 'jabatan-asc') return 'jabatan-desc';
        return 'hierarki';
      }
      return 'hierarki';
    });
  };

  return (
    <section className="space-y-6">
      <div className="bg-white p-6 rounded-3xl shadow-md border border-slate-100 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-extrabold uppercase bg-rose-100 text-rose-700 px-3 py-1 rounded-full">
                Kepegawaian SDN Rawa Badak Utara 21
              </span>
              <span
                className={`text-xs font-extrabold px-3 py-1 rounded-full border ${
                  isAtMaxCapacity
                    ? 'bg-rose-50 text-rose-800 border-rose-300'
                    : teachers.length >= 50
                      ? 'bg-amber-50 text-amber-800 border-amber-300'
                      : 'bg-emerald-50 text-emerald-800 border-emerald-300'
                }`}
              >
                Kapasitas: {teachers.length} / {MAX_TEACHERS} Guru &amp; Pegawai
              </span>
            </div>
            <h2 className="text-xl font-display font-black text-slate-800 mt-1">
              Manajemen Data, Akun Login &amp; Foto Guru
            </h2>
            <p className="text-xs text-slate-500">
              Mendukung hingga maksimal {MAX_TEACHERS} guru &amp; pegawai beserta Nama, NIP / NI PPPK / NIKKI, TTL, TMT,
              Jabatan (Kepsek, Wakil, Bendahara, Guru, Tendik), dan Akun Login Otomatis.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="file"
              ref={fileInputRef}
              accept=".xlsx, .xls, .csv"
              onChange={handleImportTeachers}
              className="hidden"
            />
            <button
              type="button"
              onClick={downloadTemplateTeachersXLSX}
              className="bg-slate-100 hover:bg-slate-200 text-slate-700 font-display font-extrabold px-3.5 py-2 rounded-xl text-xs flex items-center gap-1.5 transition cursor-pointer"
              title="Download format Excel untuk import data guru"
            >
              <FileDown className="w-4 h-4 text-sky-600" /> Template Guru (.XLSX)
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="bg-emerald-600 hover:bg-emerald-700 text-white font-display font-extrabold px-3.5 py-2 rounded-xl text-xs shadow-xs flex items-center gap-1.5 transition cursor-pointer"
              title="Import file Excel data guru dengan akun otomatis"
            >
              <Upload className="w-4 h-4" /> Import Guru (.XLSX)
            </button>
            <button
              type="button"
              onClick={() => exportTeachersToXLSX(teachers)}
              className="bg-sky-600 hover:bg-sky-700 text-white font-display font-extrabold px-3.5 py-2 rounded-xl text-xs shadow-xs flex items-center gap-1.5 transition cursor-pointer"
            >
              <FileSpreadsheet className="w-4 h-4" /> Export DUK (.XLSX)
            </button>
            <button
              type="button"
              disabled={isExportingDukPdf || teachers.length === 0}
              onClick={() => void handleDownloadDukPdf()}
              className="bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white font-display font-extrabold px-3.5 py-2 rounded-xl text-xs shadow-xs flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap"
              title="Unduh Daftar Urut Kepangkatan / Kepegawaian (DUK) format PDF"
            >
              <FileText className="w-4 h-4" />
              <span>{isExportingDukPdf ? 'Menyiapkan...' : 'Unduh PDF DUK'}</span>
            </button>
            <button
              type="button"
              disabled={isSyncingAccounts}
              onClick={handleSyncAccountsToCloud}
              className="bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white font-display font-extrabold px-3.5 py-2 rounded-xl text-xs shadow-xs flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap"
              title="Kirim seluruh akun Guru, Siswa, dan Admin ke Cloud Firestore agar bisa login di semua perangkat"
            >
              <CloudUpload className="w-4 h-4" />
              <span>{isSyncingAccounts ? 'Menyinkronkan...' : 'Sinkronkan Akun Lokal ke Cloud'}</span>
            </button>
          </div>
        </div>

        {/* Mode Tampilan Utama Kepegawaian */}
        <div className="flex flex-wrap items-center gap-2 no-print">
          <button
            type="button"
            onClick={() => setViewMode('tabel')}
            className={`px-4 py-2 rounded-xl text-xs font-display font-black flex items-center gap-1.5 cursor-pointer transition border ${
              viewMode === 'tabel'
                ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
                : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            <span>1. Tabel Pegawai &amp; Manajemen Akun</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode('struktur')}
            className={`px-4 py-2 rounded-xl text-xs font-display font-black flex items-center gap-1.5 cursor-pointer transition border ${
              viewMode === 'struktur'
                ? 'bg-rose-600 text-white border-rose-600 shadow-xs'
                : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-rose-50'
            }`}
          >
            <Network className="w-3.5 h-3.5" />
            <span>2. Struktur Organisasi Sekolah</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode('duk')}
            className={`px-4 py-2 rounded-xl text-xs font-display font-black flex items-center gap-1.5 cursor-pointer transition border ${
              viewMode === 'duk'
                ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-indigo-50'
            }`}
          >
            <Printer className="w-3.5 h-3.5" />
            <span>3. Cetak Daftar Urut Kepangkatan (DUK)</span>
          </button>
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-4 bg-slate-50 p-5 rounded-3xl border border-slate-200">
          <div>
            <label className="block text-xs font-extrabold text-slate-600 mb-1">Nama Lengkap & Gelar</label>
            <input
              type="text"
              value={nama}
              onChange={(e) => setNama(e.target.value)}
              required
              placeholder="Contoh: Hj. Siti Aminah, S.Pd."
              className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-bold bg-white"
            />
          </div>

          <div>
            <label className="block text-xs font-extrabold text-slate-600 mb-1">Status Pegawai</label>
            <select
              value={statusPegawai}
              onChange={(e) => setStatusPegawai(e.target.value as any)}
              className="w-full px-3.5 py-2 rounded-xl border-2 border-rose-600 text-xs font-extrabold bg-rose-50 text-rose-900"
            >
              <option value="PNS">1. PNS (Memakai NIP)</option>
              <option value="PPPK">2. PPPK (Memakai NI PPPK)</option>
              <option value="KKI">3. KKI (Memakai NIKKI)</option>
              <option value="Honor">4. Honor (&quot;-&quot;)</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-extrabold text-slate-600 mb-1">NIP / NI PPPK / NIKKI</label>
            <input
              type="text"
              value={nip}
              onChange={(e) => setNip(e.target.value)}
              placeholder="19850412 201001 2 008"
              className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-mono font-bold bg-white"
            />
          </div>

          <div>
            <label className="block text-xs font-extrabold text-slate-600 mb-1">Tempat Lahir</label>
            <input
              type="text"
              value={tempatLahir}
              onChange={(e) => setTempatLahir(e.target.value)}
              placeholder="Jakarta"
              className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-bold bg-white"
            />
          </div>

          <div>
            <label className="block text-xs font-extrabold text-slate-600 mb-1">Tanggal Lahir</label>
            <input
              type="date"
              value={tanggalLahir}
              onChange={(e) => setTanggalLahir(e.target.value)}
              className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-bold bg-white"
            />
          </div>

          <div>
            <label className="block text-xs font-extrabold text-slate-600 mb-1">
              TMT <span className="text-[10px] text-slate-400 font-normal">(Terhitung Mulai Tanggal)</span>
            </label>
            <input
              type="date"
              value={tmtPertama}
              onChange={(e) => setTmtPertama(e.target.value)}
              className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-bold bg-white"
              title="TMT digunakan untuk mengurutkan guru dari masa tugas paling awal hingga terbaru"
            />
          </div>

          <div>
            <label className="block text-xs font-extrabold text-slate-600 mb-1">Status Pernikahan</label>
            <select
              value={statusPernikahan}
              onChange={(e) => setStatusPernikahan(e.target.value as any)}
              className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-bold bg-white"
            >
              <option value="Menikah">Menikah</option>
              <option value="Belum Menikah">Belum Menikah</option>
              <option value="Janda">Janda</option>
              <option value="Duda">Duda</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-extrabold text-slate-600 mb-1">Penugasan / Jabatan</label>
            <select
              value={penugasan}
              onChange={(e) => setPenugasan(e.target.value)}
              className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-bold bg-white"
            >
              <optgroup label="1. Pimpinan Sekolah">
                <option value="Kepala Sekolah">Kepala Sekolah</option>
                <option value="Wakil Kepala Sekolah">Wakil Kepala Sekolah</option>
              </optgroup>
              <optgroup label="2. Bendahara Sekolah">
                <option value="Bendahara Keuangan">Bendahara Keuangan</option>
                <option value="Bendahara Barang">Bendahara Barang</option>
              </optgroup>
              <optgroup label="3. Guru Kelas / Wali Kelas (Urut TMT)">
                {CLASSES_LIST.map((cls) => (
                  <option key={cls} value={cls}>
                    Wali {cls}
                  </option>
                ))}
              </optgroup>
              <optgroup label="4. Guru Mata Pelajaran (Urut TMT)">
                <option value="Guru PAIBP">Guru PAIBP</option>
                <option value="Guru PJOK">Guru PJOK</option>
                <option value="Guru Bahasa Inggris">Guru Bahasa Inggris</option>
                <option value="Guru PAKBP">Guru PAKBP</option>
                <option value="Guru Mapel">Guru Mapel</option>
              </optgroup>
              <optgroup label="5. Operator &amp; Tenaga Administrasi (Urut TMT)">
                <option value="Operator Sekolah">Operator Sekolah</option>
                <option value="Tenaga Administrasi">Tenaga Administrasi</option>
                <option value="Tata Usaha">Tata Usaha</option>
                <option value="Pustakawan">Pustakawan</option>
                <option value="Laboran">Laboran</option>
              </optgroup>
              <optgroup label="6. Penjaga, Kebersihan &amp; Keamanan (Urut TMT)">
                <option value="Penjaga Sekolah">Penjaga Sekolah</option>
                <option value="Tenaga Kebersihan">Tenaga Kebersihan</option>
                <option value="Petugas Kebersihan">Petugas Kebersihan</option>
                <option value="Tenaga Keamanan">Tenaga Keamanan</option>
              </optgroup>
              {penugasan &&
                ![
                  'Kepala Sekolah',
                  'Wakil Kepala Sekolah',
                  'Bendahara Keuangan',
                  'Bendahara Barang',
                  'Guru PAIBP',
                  'Guru PJOK',
                  'Guru Bahasa Inggris',
                  'Guru PAKBP',
                  'Guru Mapel',
                  'Operator Sekolah',
                  'Tenaga Administrasi',
                  'Tata Usaha',
                  'Pustakawan',
                  'Laboran',
                  'Penjaga Sekolah',
                  'Tenaga Kebersihan',
                  'Petugas Kebersihan',
                  'Tenaga Keamanan',
                  ...CLASSES_LIST,
                ].includes(penugasan) && <option value={penugasan}>{penugasan}</option>}
            </select>
          </div>

          <div>
            <label className="block text-xs font-extrabold text-slate-600 mb-1">
              Tugas Tambahan (Wali Kelas)
            </label>
            <select
              value={tugasTambahanKelas}
              onChange={(e) => setTugasTambahanKelas(e.target.value)}
              className="w-full px-3.5 py-2 rounded-xl border border-indigo-200 text-xs font-bold bg-indigo-50/40 text-indigo-950"
              title="Pilih kelas jika Guru Mapel, Wakil Kepala Sekolah, atau Tendik merangkap sebagai Wali Kelas"
            >
              <option value="">Tidak Ada (Sesuai Penugasan Utama)</option>
              {CLASSES_LIST.map((cls) => (
                <option key={cls} value={cls}>
                  Wali {cls}
                </option>
              ))}
            </select>
            <p className="text-[10px] text-indigo-600 mt-1 font-semibold leading-tight">
              Otomatis diberi hak akses sebagai Wali Kelas pada rapor &amp; presensi.
            </p>
          </div>

          <div>
            <label className="block text-xs font-extrabold text-slate-600 mb-1">
              Username Login <span className="text-[10px] text-emerald-600 font-bold">(Otomatis jika kosong)</span>
            </label>
            <input
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="Otomatis: nama_depan.belakang"
              className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-mono font-bold bg-white"
            />
          </div>

          <div>
            <label className="block text-xs font-extrabold text-slate-600 mb-1">
              Password Login <span className="text-[10px] text-slate-400 font-normal">(Default 123)</span>
            </label>
            <input
              type="text"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="123"
              className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-mono font-bold bg-white"
            />
          </div>

          <div className="sm:col-span-2">
            <label className="block text-xs font-extrabold text-slate-600 mb-1">Upload Foto Guru / Tendik</label>
            <div
              tabIndex={0}
              onDragOver={(e) => {
                e.preventDefault();
                setIsDraggingPhoto(true);
              }}
              onDragLeave={() => setIsDraggingPhoto(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDraggingPhoto(false);
                const files = extractImageFilesFromDataTransfer(e.dataTransfer);
                if (files[0]) {
                  processTeacherPhotoFile(files[0]);
                } else {
                  showToast('Seret file gambar yang valid (PNG, JPG, WEBP)!', 'error');
                }
              }}
              onPaste={(e) => {
                const files = extractImageFilesFromClipboard(e.clipboardData);
                if (files[0]) {
                  e.preventDefault();
                  e.stopPropagation();
                  processTeacherPhotoFile(files[0]);
                }
              }}
              className={`flex items-center gap-3 p-2 rounded-xl border-2 border-dashed transition outline-none focus:ring-2 focus:ring-rose-300 ${
                isDraggingPhoto
                  ? 'border-rose-500 bg-rose-50/90'
                  : 'border-slate-300 bg-white hover:border-rose-300'
              }`}
            >
              <img
                src={fotoUrl}
                alt="Preview Guru"
                className="w-10 h-10 rounded-lg object-cover border border-slate-200 shrink-0 bg-slate-100"
              />
              <div className="flex-1 min-w-0">
                <input
                  ref={photoFileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handlePhotoUpload}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => photoFileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 py-1 px-2.5 rounded-lg text-[11px] font-bold bg-rose-600 hover:bg-rose-700 text-white cursor-pointer"
                >
                  <Upload className="w-3 h-3" /> Pilih Foto
                </button>
                <p className="text-[10px] text-slate-500 font-semibold mt-0.5 truncate">
                  Atau seret (Drag &amp; Drop) / Tempel (Ctrl+V) gambar di sini
                </p>
              </div>
            </div>
          </div>

          <div className="sm:col-span-2 lg:col-span-6 flex flex-wrap items-center justify-between gap-2 pt-2">
            {!editId && isAtMaxCapacity ? (
              <span className="text-xs font-bold text-rose-700">
                Batas maksimal {MAX_TEACHERS} guru &amp; pegawai telah tercapai. Hapus atau edit data yang ada.
              </span>
            ) : (
              <span className="text-[11px] font-semibold text-slate-500">
                Sisa kuota input: <strong>{Math.max(0, MAX_TEACHERS - teachers.length)}</strong> dari {MAX_TEACHERS} orang
              </span>
            )}
            <div className="flex items-center gap-2 ml-auto">
              <button
                type="button"
                onClick={handleReset}
                className="px-4 py-2 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-700 text-xs font-bold cursor-pointer"
              >
                Reset Form
              </button>
              <button
                type="submit"
                disabled={!editId && isAtMaxCapacity}
                className="px-5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-50 disabled:cursor-not-allowed text-white font-display font-extrabold text-xs shadow-xs flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" /> {editId ? 'Perbarui Data Pegawai' : 'Simpan Data Pegawai'}
              </button>
            </div>
          </div>
        </form>

        {viewMode === 'tabel' && (
          <>
            {/* 1 Baris Ringkas: Kotak Pencarian + Tombol Toggle Filter */}
            <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-slate-900 p-3 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xs no-print">
              <div className="relative flex-1 min-w-[220px] max-w-md">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cari nama, NIP, jabatan, TMT..."
                  className="w-full pl-9 pr-8 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-hidden focus:ring-2 focus:ring-rose-500 font-bold"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-600 cursor-pointer"
                    title="Hapus pencarian"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2">
                {(filterJabatan !== 'all' || activeSubmenu !== 'semua' || searchQuery) && (
                  <span className="text-[11px] font-bold text-rose-600 bg-rose-50 dark:bg-rose-950/50 px-2.5 py-1 rounded-xl">
                    Filter Aktif
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => setIsFilterOpen((prev) => !prev)}
                  className={`px-4 py-2 rounded-xl text-xs font-display font-black flex items-center gap-2 transition cursor-pointer border ${
                    isFilterOpen || filterJabatan !== 'all' || activeSubmenu !== 'semua'
                      ? 'bg-rose-600 text-white border-rose-600 shadow-sm'
                      : 'bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  <Filter className="w-3.5 h-3.5" />
                  <span>{isFilterOpen ? 'Tutup Filter & Kategori' : ('Filter & Kategori (' + teachers.length + ')')}</span>
                  <ChevronDown className={`w-3.5 h-3.5 transition-transform duration-200 ${isFilterOpen ? 'rotate-180' : ''}`} />
                </button>
              </div>
            </div>

            {/* Panel Filter Collapsible (Tertutup secara default) */}
            {isFilterOpen && (
              <div className="bg-gradient-to-r from-slate-50 via-rose-50/30 to-sky-50/30 p-3.5 rounded-2xl border-2 border-slate-200/80 space-y-3 no-print animate-in fade-in slide-in-from-top-2 duration-150">
                <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-slate-200/80 pb-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setActiveSubmenu('semua');
                        setFilterJabatan('all');
                      }}
                      className={`px-4 py-2.5 rounded-2xl font-display font-black text-xs sm:text-sm flex items-center gap-2 transition cursor-pointer border shadow-2xs ${
                        activeSubmenu === 'semua'
                          ? 'bg-slate-800 text-white border-slate-800 shadow-md ring-2 ring-slate-300'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      <Users className={`w-4 h-4 ${activeSubmenu === 'semua' ? 'text-white' : 'text-slate-600'}`} />
                      <span>Semua Pegawai (Hierarki 1–7)</span>
                      <span
                        className={`ml-1 text-[11px] px-2 py-0.5 rounded-full font-black ${
                          activeSubmenu === 'semua'
                            ? 'bg-white/25 text-white'
                            : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {teachers.length}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setActiveSubmenu('pendidik');
                        setFilterJabatan('all');
                      }}
                      className={`px-4 py-2.5 rounded-2xl font-display font-black text-xs sm:text-sm flex items-center gap-2 transition cursor-pointer border shadow-2xs ${
                        activeSubmenu === 'pendidik'
                          ? 'bg-rose-600 text-white border-rose-600 shadow-md ring-2 ring-rose-200'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-rose-50 hover:text-rose-700'
                      }`}
                    >
                      <GraduationCap className={`w-4 h-4 ${activeSubmenu === 'pendidik' ? 'text-white' : 'text-rose-600'}`} />
                      <span>Pendidik &amp; Bendahara</span>
                      <span
                        className={`ml-1 text-[11px] px-2 py-0.5 rounded-full font-black ${
                          activeSubmenu === 'pendidik'
                            ? 'bg-white/25 text-white'
                            : 'bg-rose-100 text-rose-800'
                        }`}
                      >
                        {pendidikTeachersCount}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setActiveSubmenu('tendik');
                        setFilterJabatan('all');
                      }}
                      className={`px-4 py-2.5 rounded-2xl font-display font-black text-xs sm:text-sm flex items-center gap-2 transition cursor-pointer border shadow-2xs ${
                        activeSubmenu === 'tendik'
                          ? 'bg-sky-600 text-white border-sky-600 shadow-md ring-2 ring-sky-200'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-sky-50 hover:text-sky-700'
                      }`}
                    >
                      <Briefcase className={`w-4 h-4 ${activeSubmenu === 'tendik' ? 'text-white' : 'text-sky-600'}`} />
                      <span>Tenaga Kependidikan</span>
                      <span
                        className={`ml-1 text-[11px] px-2 py-0.5 rounded-full font-black ${
                          activeSubmenu === 'tendik'
                            ? 'bg-white/25 text-white'
                            : 'bg-sky-100 text-sky-800'
                        }`}
                      >
                        {tendikTeachersCount}
                      </span>
                    </button>
                  </div>

                  <div className="text-[11px] font-bold text-slate-500 italic">
                    {activeSubmenu === 'semua' && 'Urutan baku: Kepsek → Wakil → Bendahara Keuangan → Bendahara Barang → Guru (TMT) → Operator/Admin → Penjaga/Kebersihan/Keamanan'}
                    {activeSubmenu === 'pendidik' && 'Terdiri dari Kepala Sekolah, Wakil, Bendahara Keuangan & Barang, serta Guru Kelas & Mapel (urut TMT)'}
                    {activeSubmenu === 'tendik' && 'Terdiri dari Operator Sekolah, Tenaga Administrasi/TU, Pustakawan, Laboran, Penjaga, Kebersihan & Keamanan (urut TMT)'}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2 text-xs font-black text-slate-700">
                    <Filter className="w-4 h-4 text-rose-600" />
                    <span>Filter Jabatan:</span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {/* Sort Data Dropdown */}
                    <div className="flex items-center gap-1.5 bg-white border border-slate-200 px-3 py-1.5 rounded-xl shadow-2xs">
                      <ArrowUpDown className="w-3.5 h-3.5 text-rose-600" />
                      <label htmlFor="guru-sort-select" className="text-xs font-bold text-slate-600">
                        Urutkan:
                      </label>
                      <select
                        id="guru-sort-select"
                        value={sortBy}
                        onChange={(e) => setSortBy(e.target.value as TeacherSortOption)}
                        className="bg-transparent text-xs font-black text-slate-800 focus:outline-hidden cursor-pointer"
                      >
                        <option value="hierarki">Hierarki Jabatan + TMT (Kepsek → Wakil → Bendahara → Guru → Tendik)</option>
                        <option value="tmt-asc">TMT (Terlama → Terbaru)</option>
                        <option value="tmt-desc">TMT (Terbaru → Terlama)</option>
                        <option value="nama-asc">Nama Pegawai (A → Z)</option>
                        <option value="nama-desc">Nama Pegawai (Z → A)</option>
                        <option value="jabatan-asc">Jabatan / Penugasan (A → Z)</option>
                        <option value="jabatan-desc">Jabatan / Penugasan (Z → A)</option>
                        <option value="status-asc">Status Pegawai (PNS → Honor)</option>
                        <option value="status-desc">Status Pegawai (Honor → PNS)</option>
                        <option value="nip-asc">NIP / NI PPPK (Terkecil → Terbesar)</option>
                        <option value="nip-desc">NIP / NI PPPK (Terbesar → Terkecil)</option>
                      </select>
                    </div>
                  </div>
                </div>

                {/* Filter Chips */}
                <div className="flex flex-wrap items-center gap-1.5 text-xs font-bold pt-1 border-t border-slate-200/70">
                  <button
                    type="button"
                    onClick={() => setFilterJabatan('all')}
                    className={`px-3 py-1.5 rounded-xl transition cursor-pointer ${
                      filterJabatan === 'all'
                        ? 'bg-rose-600 text-white font-black shadow-xs'
                        : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    Semua ({activeSubmenu === 'pendidik' ? pendidikTeachersCount : activeSubmenu === 'tendik' ? tendikTeachersCount : teachers.length})
                  </button>
                  {activeSubmenu !== 'tendik' && (
                    <>
                      <button
                        type="button"
                        onClick={() => setFilterJabatan('Kepala Sekolah')}
                        className={`px-3 py-1.5 rounded-xl transition cursor-pointer ${
                          filterJabatan === 'Kepala Sekolah'
                            ? 'bg-rose-700 text-white font-black shadow-xs'
                            : 'bg-white text-slate-700 border border-slate-200 hover:bg-rose-50'
                        }`}
                      >
                        Kepala Sekolah ({teachers.filter((t) => getTeacherHierarchyRank(t.penugasan) === 1).length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setFilterJabatan('Wakil Kepala Sekolah')}
                        className={`px-3 py-1.5 rounded-xl transition cursor-pointer ${
                          filterJabatan === 'Wakil Kepala Sekolah'
                            ? 'bg-indigo-600 text-white font-black shadow-xs'
                            : 'bg-white text-slate-700 border border-slate-200 hover:bg-indigo-50'
                        }`}
                      >
                        Wakil Kepsek ({teachers.filter((t) => getTeacherHierarchyRank(t.penugasan) === 2).length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setFilterJabatan('Bendahara Keuangan')}
                        className={`px-3 py-1.5 rounded-xl transition cursor-pointer ${
                          filterJabatan === 'Bendahara Keuangan'
                            ? 'bg-violet-600 text-white font-black shadow-xs'
                            : 'bg-white text-slate-700 border border-slate-200 hover:bg-violet-50'
                        }`}
                      >
                        Bendahara Keuangan ({teachers.filter((t) => getTeacherHierarchyRank(t.penugasan) === 3).length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setFilterJabatan('Bendahara Barang')}
                        className={`px-3 py-1.5 rounded-xl transition cursor-pointer ${
                          filterJabatan === 'Bendahara Barang'
                            ? 'bg-fuchsia-600 text-white font-black shadow-xs'
                            : 'bg-white text-slate-700 border border-slate-200 hover:bg-fuchsia-50'
                        }`}
                      >
                        Bendahara Barang ({teachers.filter((t) => getTeacherHierarchyRank(t.penugasan) === 4).length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setFilterJabatan('guru')}
                        className={`px-3 py-1.5 rounded-xl transition cursor-pointer ${
                          filterJabatan === 'guru'
                            ? 'bg-emerald-600 text-white font-black shadow-xs'
                            : 'bg-white text-slate-700 border border-slate-200 hover:bg-emerald-50'
                        }`}
                      >
                        Kelompok Guru ({teachers.filter((t) => getTeacherHierarchyRank(t.penugasan) === 5).length})
                      </button>
                    </>
                  )}
                  {activeSubmenu !== 'pendidik' && (
                    <>
                      <button
                        type="button"
                        onClick={() => setFilterJabatan('operator_admin')}
                        className={`px-3 py-1.5 rounded-xl transition cursor-pointer ${
                          filterJabatan === 'operator_admin'
                            ? 'bg-sky-600 text-white font-black shadow-xs'
                            : 'bg-white text-slate-700 border border-slate-200 hover:bg-sky-50'
                        }`}
                      >
                        Operator / Administrasi ({teachers.filter((t) => getTeacherHierarchyRank(t.penugasan) === 6).length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setFilterJabatan('penjaga_kebersihan_keamanan')}
                        className={`px-3 py-1.5 rounded-xl transition cursor-pointer ${
                          filterJabatan === 'penjaga_kebersihan_keamanan'
                            ? 'bg-amber-600 text-white font-black shadow-xs'
                            : 'bg-white text-slate-700 border border-slate-200 hover:bg-amber-50'
                        }`}
                      >
                        Penjaga / Kebersihan / Keamanan ({teachers.filter((t) => getTeacherHierarchyRank(t.penugasan) === 7).length})
                      </button>
                    </>
                  )}
                </div>
              </div>
            )}

            {/* Table */}
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs sm:text-sm">
                <thead>
                  <tr className="bg-slate-100 text-slate-700 text-xs uppercase font-extrabold">
                    <th className="p-3 rounded-l-xl text-center w-10">No</th>
                    <th className="p-3">
                      <button
                        type="button"
                        onClick={() => handleToggleColumnSort('nama')}
                        className="flex items-center gap-1 hover:text-rose-700 cursor-pointer uppercase font-extrabold"
                        title="Klik untuk mengurutkan Nama Pegawai A-Z / Z-A"
                      >
                        <span>Foto &amp; Nama Pegawai</span>
                        {sortBy === 'nama-asc' ? (
                          <ArrowUp className="w-3.5 h-3.5 text-rose-600" />
                        ) : sortBy === 'nama-desc' ? (
                          <ArrowDown className="w-3.5 h-3.5 text-rose-600" />
                        ) : (
                          <ArrowUpDown className="w-3.5 h-3.5 text-slate-400" />
                        )}
                      </button>
                    </th>
                    <th className="p-3 text-center">
                      <button
                        type="button"
                        onClick={() => handleToggleColumnSort('status')}
                        className="inline-flex items-center justify-center gap-1 hover:text-rose-700 cursor-pointer uppercase font-extrabold"
                        title="Klik untuk mengurutkan berdasarkan Status Pegawai"
                      >
                        <span>Status</span>
                        {sortBy === 'status-asc' ? (
                          <ArrowUp className="w-3.5 h-3.5 text-rose-600" />
                        ) : sortBy === 'status-desc' ? (
                          <ArrowDown className="w-3.5 h-3.5 text-rose-600" />
                        ) : (
                          <ArrowUpDown className="w-3.5 h-3.5 text-slate-400" />
                        )}
                      </button>
                    </th>
                    <th className="p-3">
                      <button
                        type="button"
                        onClick={() => handleToggleColumnSort('nip')}
                        className="flex items-center gap-1 hover:text-rose-700 cursor-pointer uppercase font-extrabold"
                        title="Klik untuk mengurutkan berdasarkan NIP / NI PPPK / NIKKI"
                      >
                        <span>NIP / NI PPPK / NIKKI</span>
                        {sortBy === 'nip-asc' ? (
                          <ArrowUp className="w-3.5 h-3.5 text-rose-600" />
                        ) : sortBy === 'nip-desc' ? (
                          <ArrowDown className="w-3.5 h-3.5 text-rose-600" />
                        ) : (
                          <ArrowUpDown className="w-3.5 h-3.5 text-slate-400" />
                        )}
                      </button>
                    </th>
                    <th className="p-3">Tempat, Tgl Lahir</th>
                    <th className="p-3 text-center">
                      <button
                        type="button"
                        onClick={() => handleToggleColumnSort('tmt')}
                        className="inline-flex items-center justify-center gap-1 hover:text-rose-700 cursor-pointer uppercase font-extrabold"
                        title="Klik untuk mengurutkan berdasarkan TMT"
                      >
                        <span>TMT</span>
                        {sortBy === 'tmt-asc' ? (
                          <ArrowUp className="w-3.5 h-3.5 text-rose-600" />
                        ) : sortBy === 'tmt-desc' ? (
                          <ArrowDown className="w-3.5 h-3.5 text-rose-600" />
                        ) : (
                          <ArrowUpDown className="w-3.5 h-3.5 text-slate-400" />
                        )}
                      </button>
                    </th>
                    <th className="p-3 text-center">
                      <button
                        type="button"
                        onClick={() => handleToggleColumnSort('jabatan')}
                        className="inline-flex items-center justify-center gap-1 hover:text-rose-700 cursor-pointer uppercase font-extrabold"
                        title="Klik untuk mengurutkan berdasarkan Jabatan / Penugasan"
                      >
                        <span>Jabatan / Penugasan</span>
                        {sortBy === 'hierarki' ? (
                          <span className="text-[9px] bg-rose-200 text-rose-800 px-1.5 py-0.5 rounded-full font-black normal-case inline-flex items-center gap-0.5">
                            Hierarki
                          </span>
                        ) : sortBy === 'jabatan-asc' ? (
                          <ArrowUp className="w-3.5 h-3.5 text-rose-600" />
                        ) : sortBy === 'jabatan-desc' ? (
                          <ArrowDown className="w-3.5 h-3.5 text-rose-600" />
                        ) : (
                          <ArrowUpDown className="w-3.5 h-3.5 text-slate-400" />
                        )}
                      </button>
                    </th>
                    <th className="p-3 text-center">Akun Login</th>
                    <th className="p-3 rounded-r-xl text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredAndSortedTeachers.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="p-8 text-center text-slate-500 text-xs font-bold">
                        {searchQuery
                          ? `Tidak ditemukan pegawai dengan kata kunci "${searchQuery}".`
                          : 'Belum ada data pegawai yang cocok dengan filter ini.'}
                      </td>
                    </tr>
                  ) : (
                    filteredAndSortedTeachers.map((t, idx) => (
                      <GuruTableRow
                        key={t.id}
                        teacher={t}
                        rowIndex={idx}
                        onOpenZoom={onOpenZoom}
                        onEdit={handleEdit}
                        onDelete={setDeletingTeacher}
                      />
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </>
        )}

        {/* VIEW 2: STRUKTUR ORGANISASI SEKOLAH (SESUAI HIERARKI JABATAN + TMT) */}
        {viewMode === 'struktur' && (
          <div className="space-y-6 bg-slate-50/70 p-5 sm:p-6 rounded-3xl border border-slate-200">
            <div className="text-center space-y-1">
              <span className="text-[11px] font-black uppercase tracking-widest text-rose-700 bg-rose-100 px-3 py-1 rounded-full">
                Struktur Organisasi Resmi
              </span>
              <h3 className="text-lg sm:text-xl font-display font-black text-slate-900">
                {effectiveProfile.name || 'SDN Rawa Badak Utara 21'}
              </h3>
              <p className="text-xs text-slate-500">
                Susunan kartu mengikuti Hierarki Jabatan 1–7 &amp; urutan TMT Guru paling awal ke terbaru
              </p>
            </div>

            {[
              { title: '1. Kepala Sekolah', ranks: [1], accent: 'border-rose-300 bg-rose-50/70' },
              { title: '2. Wakil Kepala Sekolah', ranks: [2], accent: 'border-indigo-300 bg-indigo-50/70' },
              { title: '3. Bendahara Keuangan & Bendahara Barang', ranks: [3, 4], accent: 'border-violet-300 bg-violet-50/70' },
              { title: '4. Dewan Guru (Guru Kelas & Guru Mapel — Urut TMT)', ranks: [5], accent: 'border-emerald-300 bg-emerald-50/60' },
              { title: '5. Operator, Administrasi & Tenaga Penunjang (Urut TMT)', ranks: [6, 7], accent: 'border-sky-300 bg-sky-50/60' },
            ].map((tier) => {
              const tierMembers = hierarchyOrderedTeachers.filter((t) =>
                tier.ranks.includes(getTeacherHierarchyRank(t.penugasan))
              );
              if (tierMembers.length === 0) return null;
              return (
                <div key={tier.title} className="space-y-3">
                  <div className="flex items-center justify-between border-b border-slate-200 pb-1.5">
                    <h4 className="font-display font-black text-xs sm:text-sm uppercase tracking-wide text-slate-800">
                      {tier.title}
                    </h4>
                    <span className="text-[11px] font-bold text-slate-500">{tierMembers.length} Pegawai</span>
                  </div>
                  <div
                    className={`grid gap-3 ${
                      tier.ranks[0] === 1
                        ? 'grid-cols-1 max-w-md mx-auto'
                        : tier.ranks[0] === 2 || tier.ranks[0] === 3
                        ? 'grid-cols-1 sm:grid-cols-2 max-w-3xl mx-auto'
                        : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4'
                    }`}
                  >
                    {tierMembers.map((member) => (
                      <div
                        key={member.id}
                        className={`p-3.5 rounded-2xl border-2 shadow-2xs flex items-start gap-3 ${tier.accent}`}
                      >
                        <img
                          src={member.fotoUrl}
                          alt={member.nama}
                          onClick={() => onOpenZoom(member.fotoUrl, member.nama)}
                          className="w-12 h-12 rounded-xl object-cover border border-white shadow-xs shrink-0 cursor-zoom-in"
                        />
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="font-display font-black text-xs sm:text-sm text-slate-900 leading-tight">
                            {member.nama}
                          </div>
                          <div className="flex flex-wrap items-center gap-1">
                            <span className={`inline-block px-2 py-0.5 rounded-full text-[10px] border ${getJabatanBadgeClass(member.penugasan)}`}>
                              {member.penugasan}
                            </span>
                            {member.tugasTambahanKelas && (
                              <span className="inline-block px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-indigo-100 text-indigo-900 border border-indigo-200">
                                Wali {member.tugasTambahanKelas}
                              </span>
                            )}
                          </div>
                          <div className="text-[10.5px] font-mono text-slate-700">
                            {formatNomorKepegawaian(member.statusPegawai, member.nip)}
                          </div>
                          <div className="text-[10px] font-bold text-slate-500">
                            TMT: <span className="font-mono text-slate-800">{formatTmtDisplay(getTeacherTmtRaw(member))}</span>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* VIEW 3: PRATINJAU & CETAK DAFTAR URUT KEPANGKATAN / KEPEGAWAIAN (DUK) */}
        {viewMode === 'duk' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 bg-indigo-50 border border-indigo-200 p-3.5 rounded-2xl no-print">
              <div className="text-xs text-indigo-950">
                <strong className="block font-display font-black">
                  Daftar Urut Kepangkatan / Kepegawaian (DUK) — {hierarchyOrderedTeachers.length} Pegawai
                </strong>
                <span className="text-[11px] text-indigo-800">
                  Urutan resmi: Kepsek → Wakil → Bendahara Keuangan → Bendahara Barang → Guru (urut TMT) → Operator/Administrasi (urut TMT) → Penjaga/Kebersihan/Keamanan.
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-display font-black text-xs flex items-center gap-1.5 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Cetak DUK (Print)</span>
                </button>
                <button
                  type="button"
                  disabled={isExportingDukPdf}
                  onClick={() => void handleDownloadDukPdf()}
                  className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-display font-black text-xs flex items-center gap-1.5 cursor-pointer"
                >
                  <FileDown className="w-3.5 h-3.5" />
                  <span>{isExportingDukPdf ? 'Menyiapkan...' : 'Unduh PDF DUK'}</span>
                </button>
              </div>
            </div>

            <div className="bg-white border border-slate-300 p-6 rounded-2xl text-slate-900 space-y-4">
              <div className="flex items-center justify-between border-b-4 border-slate-900 pb-3">
                <img
                  src={effectiveProfile.logoKemendikbudUrl}
                  alt="Logo Kemendikbud"
                  className="w-14 h-14 object-contain"
                />
                <div className="text-center flex-1 px-2">
                  <div className="text-[10px] font-bold uppercase tracking-widest text-slate-700">
                    PEMERINTAH PROVINSI DKI JAKARTA • DINAS PENDIDIKAN
                  </div>
                  <div className="text-lg font-display font-black uppercase text-slate-900">
                    {effectiveProfile.name || 'SDN RAWA BADAK UTARA 21'}
                  </div>
                  <div className="text-[10px] text-slate-600">
                    NPSN: {effectiveProfile.npsn || '20100673'} • {effectiveProfile.alamat}
                  </div>
                </div>
                <img
                  src={effectiveProfile.logoSekolahUrl}
                  alt="Logo Sekolah"
                  className="w-14 h-14 object-contain"
                />
              </div>

              <h3 className="text-center font-display font-black text-sm uppercase tracking-wider">
                DAFTAR URUT KEPANGKATAN / KEPEGAWAIAN (DUK)
              </h3>

              <div className="overflow-x-auto">
                <table className="w-full border-collapse border border-slate-900 text-[11px]">
                  <thead>
                    <tr className="bg-slate-100 font-black text-center">
                      <th className="border border-slate-900 p-2 w-10">No</th>
                      <th className="border border-slate-900 p-2 text-left">Nama Lengkap &amp; Gelar</th>
                      <th className="border border-slate-900 p-2 w-16">Status</th>
                      <th className="border border-slate-900 p-2 text-left">NIP / NI PPPK / NIKKI</th>
                      <th className="border border-slate-900 p-2 text-left">Tempat, Tgl Lahir</th>
                      <th className="border border-slate-900 p-2 w-24">TMT</th>
                      <th className="border border-slate-900 p-2 text-left">Jabatan / Penugasan</th>
                      <th className="border border-slate-900 p-2 text-left">Tugas Tambahan</th>
                    </tr>
                  </thead>
                  <tbody>
                    {hierarchyOrderedTeachers.map((t, idx) => (
                      <tr key={t.id}>
                        <td className="border border-slate-900 p-1.5 text-center font-bold">{idx + 1}</td>
                        <td className="border border-slate-900 p-1.5 font-bold">{t.nama}</td>
                        <td className="border border-slate-900 p-1.5 text-center">{t.statusPegawai}</td>
                        <td className="border border-slate-900 p-1.5 font-mono">
                          {formatNomorKepegawaian(t.statusPegawai, t.nip)}
                        </td>
                        <td className="border border-slate-900 p-1.5">
                          {t.tempatLahir || '-'}, {t.tanggalLahir || '-'}
                        </td>
                        <td className="border border-slate-900 p-1.5 text-center font-mono font-bold">
                          {formatTmtDisplay(getTeacherTmtRaw(t))}
                        </td>
                        <td className="border border-slate-900 p-1.5 font-semibold">{t.penugasan}</td>
                        <td className="border border-slate-900 p-1.5">
                          {t.tugasTambahanKelas ? `Wali ${t.tugasTambahanKelas}` : '-'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="flex justify-end pt-4 text-xs">
                <div className="w-64 text-left">
                  <div>
                    Jakarta,{' '}
                    {new Date().toLocaleDateString('id-ID', {
                      day: 'numeric',
                      month: 'long',
                      year: 'numeric',
                    })}
                  </div>
                  <div>Kepala Sekolah,</div>
                  <div className="h-14" />
                  <div className="font-bold underline">{kepsekInfo.nama}</div>
                  <div className="font-mono text-[11px]">
                    {formatNomorKepegawaian(kepsekInfo.status, kepsekInfo.nip)}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Modal Konfirmasi Hapus Guru/Pegawai */}
      {deletingTeacher && (
        <div className="fixed inset-0 z-[950] bg-slate-900/75 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-slate-200 space-y-4">
            <h3 className="font-display font-black text-base text-slate-900">
              Hapus Data Guru / Pegawai?
            </h3>
            <p className="text-xs text-slate-600">
              Apakah Anda yakin ingin menghapus <strong>{deletingTeacher.nama}</strong> ({deletingTeacher.penugasan})? Data yang dihapus akan tersinkron ke semua perangkat.
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeletingTeacher(null)}
                disabled={isDeleting}
                className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                disabled={isDeleting}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold cursor-pointer disabled:opacity-50"
              >
                {isDeleting ? 'Menghapus...' : 'Ya, Hapus'}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
