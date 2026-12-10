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
  ShieldCheck,
} from 'lucide-react';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { Teacher } from '../../types';
import {
  downloadTemplateTeachersXLSX,
  exportTeachersToXLSX,
  parseImportTeachersXLSX,
  generateAccountUsername,
} from '../../utils/excel';
import { MAX_TEACHERS, saveTeachersToFirestoreBatch } from '../../utils/teacherFirestore';
import { saveStudentsToFirestoreBatch } from '../../utils/studentFirestore';
import { CLASSES_LIST, getStoredAdminPassword, getStoredStudents } from '../../utils/storage';
import { db, notifyCloudSyncState } from '../../utils/firebase';
import {
  extractImageFilesFromClipboard,
  extractImageFilesFromDataTransfer,
  useWindowImagePaste,
} from '../../utils/imageDropPaste';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import {
  formatNomorKepegawaian,
  getTeacherCategory,
  getTeacherHierarchyRank,
  sortTeachersByHierarchy,
  TeacherCategory,
} from '../../utils/teacherSync';

const getJabatanBadgeClass = (pos: string) => {
  const p = (pos || '').trim();
  if (p === 'Kepala Sekolah') {
    return 'bg-rose-100 text-rose-900 border-rose-300 font-black';
  }
  if (p.includes('Wakil Kepala Sekolah') || p.includes('Wakepsek') || p.startsWith('Wakil')) {
    return 'bg-indigo-100 text-indigo-900 border-indigo-300 font-black';
  }
  switch (p) {
    case 'Tata Usaha':
      return 'bg-sky-50 text-sky-800 border-sky-300 font-extrabold';
    case 'Pustakawan':
      return 'bg-teal-50 text-teal-800 border-teal-300 font-extrabold';
    case 'Penjaga Sekolah':
      return 'bg-amber-50 text-amber-800 border-amber-300 font-extrabold';
    case 'Laboran':
      return 'bg-purple-50 text-purple-800 border-purple-300 font-extrabold';
    case 'Petugas Kebersihan':
      return 'bg-slate-100 text-slate-800 border-slate-300 font-extrabold';
    case 'Operator Sekolah':
      return 'bg-cyan-50 text-cyan-800 border-cyan-300 font-extrabold';
    default:
      return 'bg-emerald-50 text-emerald-800 border-emerald-300 font-bold';
  }
};

interface GuruTableRowProps {
  teacher: Teacher;
  onOpenZoom: (url: string, title: string) => void;
  onEdit: (teacher: Teacher) => void;
  onDelete: (teacher: Teacher) => void;
}

const GuruTableRow = React.memo<GuruTableRowProps>(
  ({ teacher: t, onOpenZoom, onEdit, onDelete }) => (
    <tr className="hover:bg-slate-50">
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
        <div className="text-[11px] text-slate-400">TMT: {t.tmtPertama}</div>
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
  onSaveTeachers: (teachers: Teacher[]) => void;
  showToast: (msg: string, type?: 'success' | 'error') => void;
  onOpenZoom: (url: string, title: string) => void;
}

export const GuruTab: React.FC<Props> = ({
  teachers,
  onSaveTeachers,
  showToast,
  onOpenZoom,
}) => {
  const [activeSubmenu, setActiveSubmenu] = useState<'pendidik' | 'tendik' | 'semua'>('pendidik');
  const [filterJabatan, setFilterJabatan] = useState<string>('all');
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
  const [isDraggingPhoto, setIsDraggingPhoto] = useState(false);
  const [isSyncingAccounts, setIsSyncingAccounts] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const photoFileInputRef = useRef<HTMLInputElement>(null);

  const handleSyncAccountsToCloud = async () => {
    if (isSyncingAccounts) return;
    setIsSyncingAccounts(true);
    notifyCloudSyncState('syncing');
    try {
      const localStudents = getStoredStudents();
      await saveTeachersToFirestoreBatch(teachers);
      if (localStudents.length > 0) {
        await saveStudentsToFirestoreBatch(localStudents);
      }
      const adminPass = getStoredAdminPassword().trim() || 'admin';
      await setDoc(
        doc(db, 'settings', 'admin_credentials'),
        {
          password: adminPass,
          active: true,
          updatedAt: new Date().toISOString(),
          serverTime: serverTimestamp(),
        },
        { merge: true }
      );
      notifyCloudSyncState('connected');
      showToast(
        `Berhasil menyinkronkan ${teachers.length} akun Guru/Pegawai, ${localStudents.length} akun Siswa, & password Admin ke Cloud Firestore!`,
        'success'
      );
    } catch (err: any) {
      notifyCloudSyncState('offline');
      showToast(`Gagal sinkronisasi akun ke Cloud: ${err?.message || 'Periksa koneksi internet'}`, 'error');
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
    setTmtPertama(t.tmtPertama);
    setStatusPernikahan(t.statusPernikahan);
    setPenugasan(t.penugasan);
    setTugasTambahanKelas(t.tugasTambahanKelas || '');
    setUsername(t.username);
    setPassword(t.password);
    setFotoUrl(t.fotoUrl);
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

    if (editId) {
      const updated = teachers.map((t) =>
        t.id === editId
          ? {
              ...t,
              nama,
              statusPegawai,
              nip,
              tempatLahir,
              tanggalLahir,
              tmtPertama,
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
        nip,
        tempatLahir,
        tanggalLahir,
        tmtPertama,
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

  const handleConfirmDelete = () => {
    if (!deletingTeacher) return;
    onSaveTeachers(teachers.filter((t) => t.id !== deletingTeacher.id));
    showToast(`${deletingTeacher.nama} berhasil dihapus`, 'success');
    if (editId === deletingTeacher.id) {
      handleReset();
    }
    setDeletingTeacher(null);
  };

  const pendidikTeachersCount = useMemo(
    () => teachers.filter((t) => getTeacherCategory(t.penugasan) === 'pendidik').length,
    [teachers]
  );
  const tendikTeachersCount = useMemo(
    () => teachers.filter((t) => getTeacherCategory(t.penugasan) === 'tendik').length,
    [teachers]
  );

  const filteredAndSortedTeachers = useMemo(() => {
    const filtered = teachers.filter((t) => {
      // 1. Filter Submenu (Pendidik vs Tenaga Kependidikan vs Semua)
      const category = getTeacherCategory(t.penugasan);
      if (activeSubmenu === 'pendidik' && category !== 'pendidik') return false;
      if (activeSubmenu === 'tendik' && category !== 'tendik') return false;

      // 2. Filter Spesifik Jabatan
      if (filterJabatan !== 'all') {
        const p = (t.penugasan || '').trim().toLowerCase();
        if (filterJabatan === 'guru') {
          if (
            category !== 'pendidik' ||
            p === 'kepala sekolah' ||
            p.includes('wakil kepala sekolah') ||
            p.includes('wakepsek')
          ) {
            return false;
          }
        } else if (filterJabatan === 'pimpinan') {
          if (
            p !== 'kepala sekolah' &&
            !p.includes('wakil kepala sekolah') &&
            !p.includes('wakepsek')
          ) {
            return false;
          }
        } else if (filterJabatan === 'Kepala Sekolah') {
          if (p !== 'kepala sekolah' && !(p.includes('kepala sekolah') && !p.includes('wakil'))) {
            return false;
          }
        } else if (filterJabatan === 'Wakil Kepala Sekolah') {
          if (!p.includes('wakil kepala sekolah') && !p.includes('wakepsek') && !p.startsWith('wakil')) {
            return false;
          }
        } else if (filterJabatan === 'wali_kelas') {
          if (!p.startsWith('kelas ')) return false;
        } else if (filterJabatan === 'guru_mapel') {
          if (!p.startsWith('guru ') || p === 'kepala sekolah') return false;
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
        (t.username || '').toLowerCase().includes(q)
      );
    });

    return [...filtered].sort((a, b) => {
      const compareName = () =>
        (a.nama || '').localeCompare(b.nama || '', 'id', { sensitivity: 'base' });

      switch (sortBy) {
        case 'hierarki': {
          const rankA = getTeacherHierarchyRank(a.penugasan);
          const rankB = getTeacherHierarchyRank(b.penugasan);
          if (rankA !== rankB) return rankA - rankB; // 1 (Kepsek) < 2 (Wakil) < 3 (Guru) < 4 (Tendik)

          // Jika keduanya Guru (rank 3):
          if (rankA === 3) {
            const isClassA = (a.penugasan || '').startsWith('Kelas ');
            const isClassB = (b.penugasan || '').startsWith('Kelas ');
            if (isClassA && isClassB) {
              const cmpClass = (a.penugasan || '').localeCompare(b.penugasan || '', 'id', {
                numeric: true,
                sensitivity: 'base',
              });
              if (cmpClass !== 0) return cmpClass;
            } else if (isClassA && !isClassB) {
              return -1;
            } else if (!isClassA && isClassB) {
              return 1;
            }
          }
          return compareName();
        }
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
          const cmp = (a.nip || '').localeCompare(b.nip || '', undefined, { numeric: true });
          return cmp !== 0 ? cmp : compareName();
        }
        case 'nip-desc': {
          const cmp = (b.nip || '').localeCompare(a.nip || '', undefined, { numeric: true });
          return cmp !== 0 ? cmp : compareName();
        }
        case 'tmt-asc': {
          const tA = a.tmtPertama || '9999-99-99';
          const tB = b.tmtPertama || '9999-99-99';
          const cmp = tA.localeCompare(tB);
          return cmp !== 0 ? cmp : compareName();
        }
        case 'tmt-desc': {
          const tA = a.tmtPertama || '';
          const tB = b.tmtPertama || '';
          const cmp = tB.localeCompare(tA);
          return cmp !== 0 ? cmp : compareName();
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
              Mendukung hingga maksimal {MAX_TEACHERS} guru &amp; pegawai beserta Nama, NIP / NI PPPK / NIKKI, TTL, TMT Pertama,
              Status Pernikahan, Penugasan, dan Akun Login Otomatis.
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
              <FileSpreadsheet className="w-4 h-4" /> Export Guru (.XLSX)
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
            <label className="block text-xs font-extrabold text-slate-600 mb-1">TMT Pertama</label>
            <input
              type="date"
              value={tmtPertama}
              onChange={(e) => setTmtPertama(e.target.value)}
              className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-bold bg-white"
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
              <optgroup label="1. Pimpinan Sekolah (Pendidik)">
                <option value="Kepala Sekolah">Kepala Sekolah</option>
                <option value="Wakil Kepala Sekolah">Wakil Kepala Sekolah</option>
              </optgroup>
              <optgroup label="2. Guru Kelas / Wali Kelas (Pendidik)">
                {CLASSES_LIST.map((cls) => (
                  <option key={cls} value={cls}>
                    Wali {cls}
                  </option>
                ))}
              </optgroup>
              <optgroup label="3. Guru Mata Pelajaran (Pendidik)">
                <option value="Guru PAIBP">Guru PAIBP</option>
                <option value="Guru PJOK">Guru PJOK</option>
                <option value="Guru Bahasa Inggris">Guru Bahasa Inggris</option>
                <option value="Guru PAKBP">Guru PAKBP</option>
                <option value="Guru Mapel">Guru Mapel</option>
              </optgroup>
              <optgroup label="4. Tenaga Kependidikan & Penunjang (Tendik)">
                <option value="Tata Usaha">Tata Usaha</option>
                <option value="Pustakawan">Pustakawan</option>
                <option value="Penjaga Sekolah">Penjaga Sekolah</option>
                <option value="Petugas Kebersihan">Petugas Kebersihan</option>
                <option value="Laboran">Laboran</option>
                <option value="Operator Sekolah">Operator Sekolah</option>
              </optgroup>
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

        {/* Filter Jabatan & Sort Data Bar */}
        {/* Submenu Pendidik & Tenaga Kependidikan */}
        <div className="bg-gradient-to-r from-slate-50 via-rose-50/30 to-sky-50/30 p-3.5 rounded-2xl border-2 border-slate-200/80 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-slate-200/80 pb-3">
            <div className="flex flex-wrap items-center gap-2">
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
                <span>Submenu 1: Pendidik</span>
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
                <span>Submenu 2: Tenaga Kependidikan</span>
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

              <button
                type="button"
                onClick={() => {
                  setActiveSubmenu('semua');
                  setFilterJabatan('all');
                }}
                className={`px-3.5 py-2 rounded-2xl font-display font-extrabold text-xs flex items-center gap-2 transition cursor-pointer border shadow-2xs ${
                  activeSubmenu === 'semua'
                    ? 'bg-slate-800 text-white border-slate-800 shadow-md ring-2 ring-slate-300'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                }`}
              >
                <Users className="w-3.5 h-3.5 text-slate-500" />
                <span>Semua Pegawai</span>
                <span
                  className={`ml-1 text-[10px] px-2 py-0.5 rounded-full font-black ${
                    activeSubmenu === 'semua'
                      ? 'bg-white/20 text-white'
                      : 'bg-slate-100 text-slate-700'
                  }`}
                >
                  {teachers.length}
                </span>
              </button>
            </div>

            <div className="text-[11px] font-bold text-slate-500 italic">
              {activeSubmenu === 'pendidik' && 'Terdiri dari Kepala Sekolah, Wakil Kepala Sekolah, & Guru (Wali Kelas / Mapel)'}
              {activeSubmenu === 'tendik' && 'Terdiri dari Tata Usaha, Penjaga Sekolah, Pustakawan, & Petugas Kebersihan'}
              {activeSubmenu === 'semua' && 'Menampilkan seluruh Kepala Sekolah, Wakil, Guru, dan Tenaga Kependidikan'}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-2 text-xs font-black text-slate-700">
              <Filter className="w-4 h-4 text-rose-600" />
              <span>
                {activeSubmenu === 'pendidik'
                  ? 'Kategori Pendidik:'
                  : activeSubmenu === 'tendik'
                  ? 'Kategori Tenaga Kependidikan:'
                  : 'Filter Bagian:'}
              </span>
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
                  <option value="hierarki">Hierarki Jabatan (Kepsek → Wakil → Guru → Tendik)</option>
                  <option value="nama-asc">Nama Pegawai (A → Z)</option>
                  <option value="nama-desc">Nama Pegawai (Z → A)</option>
                  <option value="jabatan-asc">Jabatan / Penugasan (A → Z)</option>
                  <option value="jabatan-desc">Jabatan / Penugasan (Z → A)</option>
                  <option value="status-asc">Status Pegawai (PNS → Honor)</option>
                  <option value="status-desc">Status Pegawai (Honor → PNS)</option>
                  <option value="nip-asc">NIP / NI PPPK (Terkecil → Terbesar)</option>
                  <option value="nip-desc">NIP / NI PPPK (Terbesar → Terkecil)</option>
                  <option value="tmt-asc">TMT Pertama (Terlama → Terbaru)</option>
                  <option value="tmt-desc">TMT Pertama (Terbaru → Terlama)</option>
                </select>
              </div>

              {/* Pencarian Pegawai */}
              <div className="relative min-w-[210px]">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cari nama, NIP, jabatan..."
                  className="w-full pl-8 pr-7 py-1.5 text-xs rounded-xl border border-slate-200 bg-white focus:outline-hidden focus:ring-2 focus:ring-rose-500"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="absolute right-2 top-2 text-slate-400 hover:text-slate-600 cursor-pointer"
                    title="Hapus pencarian"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Filter Chips Berdasarkan Submenu Aktif */}
          <div className="flex flex-wrap items-center gap-1.5 text-xs font-bold pt-1 border-t border-slate-200/70">
            {activeSubmenu === 'pendidik' ? (
              <>
                <button
                  type="button"
                  onClick={() => setFilterJabatan('all')}
                  className={`px-3 py-1.5 rounded-xl transition cursor-pointer ${
                    filterJabatan === 'all'
                      ? 'bg-rose-600 text-white font-black shadow-xs'
                      : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  Semua Pendidik ({pendidikTeachersCount})
                </button>
                <button
                  type="button"
                  onClick={() => setFilterJabatan('Kepala Sekolah')}
                  className={`px-3 py-1.5 rounded-xl transition cursor-pointer ${
                    filterJabatan === 'Kepala Sekolah'
                      ? 'bg-rose-700 text-white font-black shadow-xs'
                      : 'bg-white text-slate-700 border border-slate-200 hover:bg-rose-50'
                  }`}
                >
                  Kepala Sekolah ({teachers.filter((t) => (t.penugasan || '').trim() === 'Kepala Sekolah').length})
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
                  Wakil Kepala Sekolah ({teachers.filter((t) => (t.penugasan || '').toLowerCase().includes('wakil')).length})
                </button>
                <button
                  type="button"
                  onClick={() => setFilterJabatan('wali_kelas')}
                  className={`px-3 py-1.5 rounded-xl transition cursor-pointer ${
                    filterJabatan === 'wali_kelas'
                      ? 'bg-emerald-600 text-white font-black shadow-xs'
                      : 'bg-white text-slate-700 border border-slate-200 hover:bg-emerald-50'
                  }`}
                >
                  Guru Kelas / Wali Kelas ({teachers.filter((t) => (t.penugasan || '').startsWith('Kelas ')).length})
                </button>
                <button
                  type="button"
                  onClick={() => setFilterJabatan('guru_mapel')}
                  className={`px-3 py-1.5 rounded-xl transition cursor-pointer ${
                    filterJabatan === 'guru_mapel'
                      ? 'bg-amber-600 text-white font-black shadow-xs'
                      : 'bg-white text-slate-700 border border-slate-200 hover:bg-amber-50'
                  }`}
                >
                  Guru Mata Pelajaran ({teachers.filter((t) => (t.penugasan || '').startsWith('Guru ')).length})
                </button>
              </>
            ) : activeSubmenu === 'tendik' ? (
              <>
                <button
                  type="button"
                  onClick={() => setFilterJabatan('all')}
                  className={`px-3 py-1.5 rounded-xl transition cursor-pointer ${
                    filterJabatan === 'all'
                      ? 'bg-sky-600 text-white font-black shadow-xs'
                      : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  Semua Tendik ({tendikTeachersCount})
                </button>
                <button
                  type="button"
                  onClick={() => setFilterJabatan('Tata Usaha')}
                  className={`px-3 py-1.5 rounded-xl transition cursor-pointer ${
                    filterJabatan === 'Tata Usaha'
                      ? 'bg-sky-600 text-white font-black shadow-xs'
                      : 'bg-white text-slate-700 border border-slate-200 hover:bg-sky-50'
                  }`}
                >
                  Tata Usaha ({teachers.filter((t) => (t.penugasan || '').toLowerCase().includes('tata usaha')).length})
                </button>
                <button
                  type="button"
                  onClick={() => setFilterJabatan('Pustakawan')}
                  className={`px-3 py-1.5 rounded-xl transition cursor-pointer ${
                    filterJabatan === 'Pustakawan'
                      ? 'bg-teal-600 text-white font-black shadow-xs'
                      : 'bg-white text-slate-700 border border-slate-200 hover:bg-teal-50'
                  }`}
                >
                  Pustakawan ({teachers.filter((t) => (t.penugasan || '').toLowerCase().includes('pustakawan')).length})
                </button>
                <button
                  type="button"
                  onClick={() => setFilterJabatan('Penjaga Sekolah')}
                  className={`px-3 py-1.5 rounded-xl transition cursor-pointer ${
                    filterJabatan === 'Penjaga Sekolah'
                      ? 'bg-amber-600 text-white font-black shadow-xs'
                      : 'bg-white text-slate-700 border border-slate-200 hover:bg-amber-50'
                  }`}
                >
                  Penjaga Sekolah ({teachers.filter((t) => (t.penugasan || '').toLowerCase().includes('penjaga')).length})
                </button>
                <button
                  type="button"
                  onClick={() => setFilterJabatan('Petugas Kebersihan')}
                  className={`px-3 py-1.5 rounded-xl transition cursor-pointer ${
                    filterJabatan === 'Petugas Kebersihan'
                      ? 'bg-slate-700 text-white font-black shadow-xs'
                      : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  Petugas Kebersihan ({teachers.filter((t) => (t.penugasan || '').toLowerCase().includes('kebersihan')).length})
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => setFilterJabatan('all')}
                  className={`px-3 py-1.5 rounded-xl transition cursor-pointer ${
                    filterJabatan === 'all'
                      ? 'bg-rose-600 text-white font-black shadow-xs'
                      : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  Semua ({teachers.length})
                </button>
                <button
                  type="button"
                  onClick={() => setFilterJabatan('Kepala Sekolah')}
                  className={`px-3 py-1.5 rounded-xl transition cursor-pointer ${
                    filterJabatan === 'Kepala Sekolah'
                      ? 'bg-rose-700 text-white font-black shadow-xs'
                      : 'bg-white text-slate-700 border border-slate-200 hover:bg-rose-50'
                  }`}
                >
                  Kepala Sekolah ({teachers.filter((t) => (t.penugasan || '').trim() === 'Kepala Sekolah').length})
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
                  Wakil ({teachers.filter((t) => (t.penugasan || '').toLowerCase().includes('wakil')).length})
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
                  Guru &amp; Wali ({teachers.filter((t) => getTeacherCategory(t.penugasan) === 'pendidik' && !t.penugasan.toLowerCase().includes('kepala')).length})
                </button>
                <button
                  type="button"
                  onClick={() => setFilterJabatan('Tata Usaha')}
                  className={`px-3 py-1.5 rounded-xl transition cursor-pointer ${
                    filterJabatan === 'Tata Usaha'
                      ? 'bg-sky-600 text-white font-black shadow-xs'
                      : 'bg-white text-slate-700 border border-slate-200 hover:bg-sky-50'
                  }`}
                >
                  Tata Usaha ({teachers.filter((t) => (t.penugasan || '').toLowerCase().includes('tata usaha')).length})
                </button>
                <button
                  type="button"
                  onClick={() => setFilterJabatan('Pustakawan')}
                  className={`px-3 py-1.5 rounded-xl transition cursor-pointer ${
                    filterJabatan === 'Pustakawan'
                      ? 'bg-teal-600 text-white font-black shadow-xs'
                      : 'bg-white text-slate-700 border border-slate-200 hover:bg-teal-50'
                  }`}
                >
                  Pustakawan ({teachers.filter((t) => (t.penugasan || '').toLowerCase().includes('pustakawan')).length})
                </button>
                <button
                  type="button"
                  onClick={() => setFilterJabatan('Penjaga Sekolah')}
                  className={`px-3 py-1.5 rounded-xl transition cursor-pointer ${
                    filterJabatan === 'Penjaga Sekolah'
                      ? 'bg-amber-600 text-white font-black shadow-xs'
                      : 'bg-white text-slate-700 border border-slate-200 hover:bg-amber-50'
                  }`}
                >
                  Penjaga ({teachers.filter((t) => (t.penugasan || '').toLowerCase().includes('penjaga')).length})
                </button>
                <button
                  type="button"
                  onClick={() => setFilterJabatan('Petugas Kebersihan')}
                  className={`px-3 py-1.5 rounded-xl transition cursor-pointer ${
                    filterJabatan === 'Petugas Kebersihan'
                      ? 'bg-slate-700 text-white font-black shadow-xs'
                      : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  Kebersihan ({teachers.filter((t) => (t.penugasan || '').toLowerCase().includes('kebersihan')).length})
                </button>
              </>
            )}
          </div>
        </div>

        {/* Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs sm:text-sm">
            <thead>
              <tr className="bg-slate-100 text-slate-700 text-xs uppercase font-extrabold">
                <th className="p-3 rounded-l-xl">
                  <button
                    type="button"
                    onClick={() => handleToggleColumnSort('nama')}
                    className="flex items-center gap-1 hover:text-rose-700 cursor-pointer uppercase font-extrabold"
                    title="Klik untuk mengurutkan Nama Pegawai A-Z / Z-A"
                  >
                    <span>Foto & Nama Pegawai</span>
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
                    <span>Status Pegawai</span>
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
                <th className="p-3">
                  <button
                    type="button"
                    onClick={() => handleToggleColumnSort('tmt')}
                    className="flex items-center gap-1 hover:text-rose-700 cursor-pointer uppercase font-extrabold"
                    title="Klik untuk mengurutkan berdasarkan TMT Pertama"
                  >
                    <span>TTL & TMT</span>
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
                  <td colSpan={7} className="p-8 text-center text-slate-500 text-xs font-bold">
                    {searchQuery
                      ? `Tidak ditemukan pegawai dengan kata kunci "${searchQuery}".`
                      : 'Belum ada data pegawai yang cocok dengan filter ini.'}
                  </td>
                </tr>
              ) : (
                filteredAndSortedTeachers.map((t) => (
                  <GuruTableRow
                    key={t.id}
                    teacher={t}
                    onOpenZoom={onOpenZoom}
                    onEdit={handleEdit}
                    onDelete={setDeletingTeacher}
                  />
                ))
              )}
            </tbody>
          </table>
        </div>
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
                className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold cursor-pointer"
              >
                Ya, Hapus
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
