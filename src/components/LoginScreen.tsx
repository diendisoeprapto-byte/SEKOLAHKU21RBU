import React, { useEffect, useRef, useState } from 'react';
import {
  User,
  Lock,
  ArrowRight,
  ShieldCheck,
  Globe,
  Eye,
  EyeOff,
  AlertCircle,
  History,
  X,
  CheckCircle2,
  Sparkles,
  GraduationCap,
  Users,
  Briefcase,
  Info,
  Loader2,
} from 'lucide-react';
import { doc, getDoc, getDocFromServer, serverTimestamp, setDoc } from 'firebase/firestore';
import { SchoolProfile, Teacher, Student, ActiveUser } from '../types';
import { TabId } from './Sidebar';
import {
  getStoredAdminPassword,
  saveStoredAdminPassword,
  saveStoredStudents,
  saveStoredTeachers,
} from '../utils/storage';
import { SYSTEM_CREDIT_TEXT } from '../utils/ownershipWatermark';
import { db, isFirestoreQuotaPaused, isQuotaExhaustedError, markFirestoreQuotaPaused } from '../utils/firebase';
import { fetchTeachersFromFirestore } from '../utils/teacherFirestore';
import { fetchStudentsFromFirestore } from '../utils/studentFirestore';
import {
  AdminCredentialsDoc,
  clearLocalAdminLockout,
  getCachedLoginAppearanceUrl,
  getLocalAdminLockout,
  saveLocalAdminLockout,
  subscribeToAdminCredentials,
  subscribeToLoginAppearance,
} from '../utils/authSession';
import {
  APP_VERSION,
  APP_VERSION_FOOTER_TEXT,
  checkAndBumpAppVersionCache,
} from '../utils/appVersion';
import { ChangelogModal } from './ChangelogModal';
import { PWAInstallButton } from './pwa/PWAInstallButton';
import schoolIllustration from '../assets/images/school_education_illustration_1795173778080.jpg';

interface Props {
  profile: SchoolProfile;
  teachers: Teacher[];
  students: Student[];
  onLoginSuccess: (user: ActiveUser, initialTab?: TabId) => void;
  showToast: (msg: string, type?: 'success' | 'error') => void;
  onOpenGoogleSitesGuide: () => void;
  onLogoSecretClick?: () => void;
}

type LoginRoleTab = 'siswa' | 'guru' | 'wali_murid' | 'admin' | 'guest';

const REMEMBER_LOGIN_STORAGE_KEY = 'serbu21_remember_login_v1';



const ROLE_OPTIONS: Array<{
  id: LoginRoleTab;
  label: string;
  hint: string;
}> = [
  { id: 'siswa', label: 'Siswa', hint: 'Username / NISN siswa' },
  { id: 'guru', label: 'Guru', hint: 'Username guru / pegawai' },
  { id: 'wali_murid', label: 'Wali Murid', hint: 'Username / NISN ananda' },
  { id: 'admin', label: 'Admin', hint: 'Username admin sistem' },
];

export const LoginScreen: React.FC<Props> = ({
  profile,
  teachers,
  students,
  onLoginSuccess,
  showToast,
  onOpenGoogleSitesGuide,
  onLogoSecretClick,
}) => {
  const [cloudLoginBgUrl, setCloudLoginBgUrl] = useState<string>(() =>
    getCachedLoginAppearanceUrl()
  );
  const [adminCreds, setAdminCreds] = useState<AdminCredentialsDoc | null>(null);

  const heroCandidates = React.useMemo(() => {
    const dynamicWall =
      profile.dynamicTheme?.enabled && profile.dynamicTheme?.syncLoginWallpaper
        ? profile.dynamicTheme.wallpaperUrl
        : undefined;
    return [
      dynamicWall,
      cloudLoginBgUrl,
      profile.loginBackgroundUrl,
      '/assets/image_13.png',
      '/image_13.png',
      schoolIllustration,
    ].filter(Boolean) as string[];
  }, [cloudLoginBgUrl, profile.loginBackgroundUrl, profile.dynamicTheme]);

  const [selectedRole, setSelectedRole] = useState<LoginRoleTab>(() => {
    try {
      const raw = localStorage.getItem(REMEMBER_LOGIN_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (['siswa', 'guru', 'wali_murid', 'admin'].includes(parsed?.role)) {
          return parsed.role as LoginRoleTab;
        }
      }
    } catch {
      // ignore storage errors
    }
    return 'siswa';
  });

  const [username, setUsername] = useState<string>(() => {
    try {
      const raw = localStorage.getItem(REMEMBER_LOGIN_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (typeof parsed?.username === 'string') return parsed.username;
      }
    } catch {
      // ignore
    }
    return '';
  });

  const [rememberMe, setRememberMe] = useState<boolean>(() => {
    try {
      return localStorage.getItem(REMEMBER_LOGIN_STORAGE_KEY) !== null;
    } catch {
      return false;
    }
  });

  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loginError, setLoginError] = useState('');
  const [isAuthenticating, setIsAuthenticating] = useState(false);
  const [heroSrcIdx, setHeroSrcIdx] = useState(0);
  const [heroAllFailed, setHeroAllFailed] = useState(false);
  const [schoolLogoSrc, setSchoolLogoSrc] = useState<string>(
    profile.logoSekolahUrl || '/assets/image_7.png'
  );
  const [showChangelogModal, setShowChangelogModal] = useState(false);

  useEffect(() => {
    setSchoolLogoSrc(profile.logoSekolahUrl || '/assets/image_7.png');
  }, [profile.logoSekolahUrl]);

  useEffect(() => {
    const unsubAppearance = subscribeToLoginAppearance((docData) => {
      const nextUrl = docData?.imageDataUrl || '';
      setCloudLoginBgUrl(nextUrl);
      setHeroSrcIdx(0);
      setHeroAllFailed(false);
    });
    const unsubAdmin = subscribeToAdminCredentials((credData) => {
      setAdminCreds(credData);
      if (credData?.password) {
        saveStoredAdminPassword(credData.password);
      }
      if (credData && credData.lockedUntil === null && (credData.failedAttempts || 0) === 0) {
        clearLocalAdminLockout();
      }
    });
    return () => {
      unsubAppearance();
      unsubAdmin();
    };
  }, []);

  useEffect(() => {
    const res = checkAndBumpAppVersionCache();
    if (res.upgraded) {
      showToast(`Aplikasi berhasil diperbarui ke versi ${res.currentVersion}`, 'success');
    }
  }, [showToast]);

  const persistRememberPreference = (shouldRemember: boolean, uname: string, role: LoginRoleTab) => {
    try {
      if (shouldRemember && uname.trim()) {
        localStorage.setItem(
          REMEMBER_LOGIN_STORAGE_KEY,
          JSON.stringify({ username: uname.trim(), role })
        );
      } else {
        localStorage.removeItem(REMEMBER_LOGIN_STORAGE_KEY);
      }
    } catch {
      // ignore storage errors
    }
  };

  const handleHeroError = () => {
    if (heroSrcIdx + 1 < heroCandidates.length) {
      setHeroSrcIdx((prev) => prev + 1);
    } else {
      setHeroAllFailed(true);
    }
  };

  const matchTeacherAccount = (list: Teacher[], uLower: string) =>
    list.find(
      (t) => Boolean(t.username?.trim()) && t.username.trim().toLowerCase() === uLower
    );

  const matchStudentAccounts = (list: Student[], uLower: string) =>
    list.filter((s) => {
      const sUser = (s.username || '').trim().toLowerCase();
      const sNisn = (s.nisn || '').trim().toLowerCase();
      const sBarcode = (s.barcodeId || '').trim().toLowerCase();
      return (
        (sUser !== '' && sUser === uLower) ||
        (sNisn !== '' && sNisn === uLower) ||
        (sBarcode !== '' && sBarcode === uLower)
      );
    });

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isAuthenticating) return;
    setLoginError('');

    if (selectedRole === 'guest') {
      onLoginSuccess({
        role: 'guest',
        isGuest: true,
        readOnly: true,
        canWrite: false,
        canDelete: false,
        canUseSarahAI: false,
        username: 'guest',
        name: 'Tamu Pengunjung',
        detail: 'Mode Tamu — Lihat Saja (Read-Only) • SERBU 21',
        fotoUrl: profile.logoSekolahUrl || 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150',
      });
      showToast('Berhasil masuk sebagai Tamu (Mode Lihat Saja)!', 'success');
      return;
    }

    const u = username.trim().toLowerCase();
    const p = password.trim();

    if (!u || !p) {
      const msg = 'Username/NISN dan password wajib diisi sesuai data aplikasi SERBU 21.';
      setLoginError(msg);
      showToast(msg, 'error');
      return;
    }

    setIsAuthenticating(true);
    try {
      // 1. Verifikasi Akun Administrator (dengan fallback cek Firestore langsung jika perangkat baru)
      if (u === 'admin') {
        if (selectedRole !== 'admin' && selectedRole !== 'guru') {
          const msg = 'Akun Administrator menggunakan pilihan peran "Admin". Silakan pilih peran Admin.';
          setLoginError(msg);
          showToast(msg, 'error');
          return;
        }

        let liveAdminCreds = adminCreds;
        let cloudAdminPass = typeof liveAdminCreds?.password === 'string' ? liveAdminCreds.password.trim() : '';
        let storedAdminPass = cloudAdminPass || getStoredAdminPassword().trim();
        let isAdminPassCustomized =
          Boolean(cloudAdminPass) || localStorage.getItem('sekolahku_admin_password') !== null;

        // Jika belum cocok secara lokal / snapshot belum selesai termuat, tarik langsung dari server Firestore
        if (p !== storedAdminPass && !(!isAdminPassCustomized && (p === 'admin' || p === '123'))) {
          try {
            const adminDocSnap = await getDocFromServer(doc(db, 'settings', 'admin_credentials')).catch(() =>
              getDoc(doc(db, 'settings', 'admin_credentials'))
            );
            if (adminDocSnap.exists()) {
              liveAdminCreds = adminDocSnap.data() as AdminCredentialsDoc;
              setAdminCreds(liveAdminCreds);
              if (typeof liveAdminCreds.password === 'string' && liveAdminCreds.password.trim()) {
                cloudAdminPass = liveAdminCreds.password.trim();
                storedAdminPass = cloudAdminPass;
                isAdminPassCustomized = true;
                saveStoredAdminPassword(cloudAdminPass);
              }
            }
          } catch {
            // fallback ke cache lokal
          }
        }

        const localLock = getLocalAdminLockout();
        const activeLockedUntil = Math.max(
          Number(liveAdminCreds?.lockedUntil || 0),
          Number(localLock.lockedUntil || 0)
        );
        if (activeLockedUntil > Date.now()) {
          const minsLeft = Math.max(1, Math.ceil((activeLockedUntil - Date.now()) / 60000));
          const msg = `Akun Administrator terkunci sementara karena percobaan sandi salah (${minsLeft} menit lagi) atau hubungi Endi Soeprapto untuk pemulihan.`;
          setLoginError(msg);
          showToast(msg, 'error');
          return;
        }

        if (p === storedAdminPass || (!isAdminPassCustomized && (p === 'admin' || p === '123'))) {
          clearLocalAdminLockout();
          if (liveAdminCreds && ((liveAdminCreds.failedAttempts || 0) > 0 || liveAdminCreds.lockedUntil) && !isFirestoreQuotaPaused()) {
            void setDoc(
              doc(db, 'settings', 'admin_credentials'),
              { failedAttempts: 0, lockedUntil: null, updatedAt: new Date().toISOString(), serverTime: serverTimestamp() },
              { merge: true }
            ).catch((err) => {
              if (isQuotaExhaustedError(err)) markFirestoreQuotaPaused(err);
            });
          }
          persistRememberPreference(rememberMe, username, 'admin');
          onLoginSuccess({
            role: 'admin',
            username: 'admin',
            name: 'Administrator Utama',
            detail: `Admin ${profile.name}`,
            fotoUrl: profile.adminFotoUrl || profile.logoSekolahUrl,
          });
          showToast('Berhasil masuk sebagai Administrator!', 'success');
          return;
        }

        const nextFailed = Math.max(Number(liveAdminCreds?.failedAttempts || 0), localLock.failedAttempts) + 1;
        const nextLockedUntil = nextFailed >= 5 ? Date.now() + 15 * 60 * 1000 : null;
        saveLocalAdminLockout({ failedAttempts: nextFailed, lockedUntil: nextLockedUntil });
        if (!isFirestoreQuotaPaused()) {
          void setDoc(
            doc(db, 'settings', 'admin_credentials'),
            {
              failedAttempts: nextFailed,
              lockedUntil: nextLockedUntil,
              updatedAt: new Date().toISOString(),
              serverTime: serverTimestamp(),
            },
            { merge: true }
          ).catch((err) => {
            if (isQuotaExhaustedError(err)) markFirestoreQuotaPaused(err);
          });
        }

        const msg = nextLockedUntil
          ? 'Terlalu banyak percobaan salah. Akun Admin dikunci sementara 15 menit (dapat dibuka oleh Endi Soeprapto).'
          : `Password Administrator tidak sesuai dengan data aplikasi SERBU 21 (Percobaan ${nextFailed}/5).`;
        setLoginError(msg);
        showToast(msg, 'error');
        return;
      }

      // 2. Verifikasi Akun Guru / Pegawai (Cek props lokal terlebih dahulu, lalu fallback Cloud Firestore)
      let matchedTeacher = matchTeacherAccount(teachers, u);
      const localTeacherPassOk =
        Boolean(matchedTeacher) && (matchedTeacher?.password || '').trim() === p;

      if (!matchedTeacher || !localTeacherPassOk) {
        try {
          const cloudTeachers = await fetchTeachersFromFirestore();
          if (cloudTeachers.length > 0) {
            const cloudMatch = matchTeacherAccount(cloudTeachers, u);
            if (cloudMatch) {
              matchedTeacher = cloudMatch;
              saveStoredTeachers(cloudTeachers);
            }
          }
          if (!matchedTeacher || (matchedTeacher.password || '').trim() !== p) {
            const primarySnap = await getDoc(doc(db, 'school_data', 'primary_data'));
            if (primarySnap.exists()) {
              const pData = primarySnap.data() as any;
              if (Array.isArray(pData?.teachers) && pData.teachers.length > 0) {
                const snapMatch = matchTeacherAccount(pData.teachers, u);
                if (snapMatch) {
                  matchedTeacher = snapMatch;
                }
              }
            }
          }
        } catch {
          // Abaikan kesalahan jaringan dan lanjut ke pengecekan lokal
        }
      }

      if (matchedTeacher) {
        if (selectedRole === 'siswa' || selectedRole === 'wali_murid') {
          const msg = 'Username ini terdaftar sebagai Guru/Pegawai. Silakan pilih peran "Guru".';
          setLoginError(msg);
          showToast(msg, 'error');
          return;
        }
        const expectedTeacherPass = (matchedTeacher.password || '').trim();
        if (expectedTeacherPass && p === expectedTeacherPass) {
          persistRememberPreference(rememberMe, username, 'guru');
          const primaryClass = matchedTeacher.penugasan.startsWith('Kelas')
            ? matchedTeacher.penugasan
            : undefined;
          onLoginSuccess({
            role: 'guru',
            username: matchedTeacher.username,
            name: matchedTeacher.nama,
            detail: matchedTeacher.tugasTambahanKelas
              ? `${matchedTeacher.penugasan} • Wali ${matchedTeacher.tugasTambahanKelas}`
              : matchedTeacher.penugasan,
            fotoUrl: matchedTeacher.fotoUrl,
            kelasDiampu: primaryClass || matchedTeacher.tugasTambahanKelas || undefined,
            tugasTambahanKelas: matchedTeacher.tugasTambahanKelas || undefined,
          });
          showToast(`Selamat datang, ${matchedTeacher.nama}!`, 'success');
          return;
        }
        const msg = 'Password Guru/Pegawai tidak sesuai dengan data aplikasi SERBU 21.';
        setLoginError(msg);
        showToast(msg, 'error');
        return;
      }

      // 3. Verifikasi Akun Siswa / Wali Murid (dengan fallback Cloud Firestore)
      let matchedStudents = matchStudentAccounts(students, u);
      let validStudent = matchedStudents.find((s) => {
        const expectedStudentPass = (s.password || '').trim();
        return expectedStudentPass !== '' && p === expectedStudentPass;
      });

      if (!validStudent) {
        try {
          const cloudStudents = await fetchStudentsFromFirestore();
          if (cloudStudents.length > 0) {
            const cloudMatches = matchStudentAccounts(cloudStudents, u);
            if (cloudMatches.length > 0) {
              matchedStudents = cloudMatches;
              validStudent = cloudMatches.find((s) => (s.password || '').trim() === p);
              saveStoredStudents(cloudStudents);
            }
          }
          if (!validStudent) {
            const primarySnap = await getDoc(doc(db, 'school_data', 'primary_data'));
            if (primarySnap.exists()) {
              const pData = primarySnap.data() as any;
              if (Array.isArray(pData?.students) && pData.students.length > 0) {
                const snapMatches = matchStudentAccounts(pData.students, u);
                if (snapMatches.length > 0) {
                  matchedStudents = snapMatches;
                  validStudent = snapMatches.find((s) => (s.password || '').trim() === p);
                }
              }
            }
          }
        } catch {
          // Abaikan kesalahan jaringan
        }
      }

      if (matchedStudents.length > 0) {
        if (validStudent) {
          persistRememberPreference(rememberMe, username, selectedRole);
          const isWali = selectedRole === 'wali_murid';
          onLoginSuccess({
            role: isWali ? 'wali_murid' : 'siswa',
            username: validStudent.username,
            name: validStudent.nama,
            detail: isWali
              ? `Wali Murid · ${validStudent.kelas} • ${validStudent.nisn}`
              : `${validStudent.kelas} • ${validStudent.nisn}`,
            fotoUrl: validStudent.fotoUrl,
            studentData: validStudent,
          });
          showToast(
            isWali
              ? `Selamat datang, Wali Murid dari ${validStudent.nama}!`
              : `Selamat datang, ${validStudent.nama}!`,
            'success'
          );
          return;
        }
        const msg = 'Password Siswa/Wali Murid tidak sesuai dengan data aplikasi SERBU 21.';
        setLoginError(msg);
        showToast(msg, 'error');
        return;
      }

      const msg =
        'Login ditolak! Username/NISN atau password tidak ditemukan. Pastikan perangkat Admin sudah menekan "Sinkronkan Akun Lokal ke Cloud" dan koneksi internet aktif.';
      setLoginError(msg);
      showToast(msg, 'error');
    } finally {
      setIsAuthenticating(false);
    }
  };

  const activeRoleHint =
    ROLE_OPTIONS.find((r) => r.id === selectedRole)?.hint || 'Username / NISN';

  return (
    <section className="min-h-screen w-full flex flex-col md:flex-row bg-white">
      {/* LEFT COLUMN: Visual Pendopo Hero (Hidden on mobile < md) */}
      <div
        className="hidden md:block md:w-[58%] lg:w-[60%] relative overflow-hidden bg-slate-900 min-h-screen select-none"
      >
        {!heroAllFailed ? (
          <img
            src={heroCandidates[heroSrcIdx] || heroCandidates[0]}
            alt="Anak-anak SD belajar bersama di pendopo SDN Rawa Badak Utara 21"
            loading="lazy"
            referrerPolicy="no-referrer"
            onError={handleHeroError}
            className="h-full w-full object-cover object-[42%_center]"
          />
        ) : (
          <div className="h-full w-full bg-gradient-to-br from-slate-900 via-rose-950 to-slate-900" />
        )}

        {/* Scrim overlay */}
        <div
          className="absolute inset-0 bg-gradient-to-t from-black/65 via-black/15 to-black/35 pointer-events-none"
          aria-hidden="true"
        />

        {/* Top Official Logos Bar */}
        <div className="absolute top-7 left-8 right-8 z-10 flex items-center justify-between gap-4">
          <div
            onClick={onLogoSecretClick}
            className="flex items-center gap-3 cursor-pointer"
            title={profile.name}
          >
            <img
              src={profile.logoKemendikbudUrl}
              alt="Logo Tut Wuri Handayani"
              referrerPolicy="no-referrer"
              className="w-12 h-12 rounded-xl bg-white/95 p-1.5 shadow-lg object-contain shrink-0"
            />
            <img
              src={schoolLogoSrc}
              alt="Logo SDN Rawa Badak Utara 21"
              referrerPolicy="no-referrer"
              onError={() => setSchoolLogoSrc('/assets/image_7.png')}
              className="w-12 h-12 rounded-xl bg-white/95 p-1.5 shadow-lg object-contain shrink-0"
            />
            <div className="text-white drop-shadow">
              <div className="text-xs font-extrabold uppercase tracking-wider text-amber-200">
                Pemerintah Provinsi DKI Jakarta
              </div>
              <div className="text-sm font-display font-black tracking-tight">
                {profile.name}
              </div>
            </div>
          </div>

          <span className="px-3 py-1 rounded-lg bg-black/35 border border-white/20 text-[11px] font-bold text-white/95">
            NPSN {profile.npsn || '20100759'}
          </span>
        </div>

        {/* Bottom Welcome Text Overlay */}
        <div className="absolute bottom-9 left-8 right-8 z-10 max-w-2xl mx-auto text-center space-y-2.5">
          <p className="text-xs sm:text-sm text-white/95 max-w-xl mx-auto leading-relaxed drop-shadow">
            Terintegrasi layanan Presensi Harian, CBT &amp; Simulasi TKA, Rapor Kurikulum Merdeka, Perpustakaan Digital, dan Asisten Virtual SARAH.
          </p>
        </div>
      </div>

      {/* RIGHT COLUMN: Clean Compact Login Form */}
      <div
        data-login-panel="true"
        className="w-full md:w-[42%] lg:w-[40%] min-h-screen bg-slate-50 flex flex-col justify-between px-6 py-7 sm:px-10 lg:px-12 border-l border-slate-200"
      >
        {/* Top Mobile Brand Strip */}
        <div className="flex items-center justify-between md:hidden pb-4 border-b border-slate-200">
          <div className="flex items-center gap-2.5" onClick={onLogoSecretClick}>
            <img
              src={profile.logoKemendikbudUrl}
              alt="Logo Tut Wuri Handayani"
              referrerPolicy="no-referrer"
              className="w-9 h-9 rounded-xl bg-white p-1 border border-slate-200 object-contain"
            />
            <img
              src={schoolLogoSrc}
              alt="Logo SDN Rawa Badak Utara 21"
              referrerPolicy="no-referrer"
              onError={() => setSchoolLogoSrc('/assets/image_7.png')}
              className="w-9 h-9 rounded-xl bg-white p-1 border border-slate-200 object-contain"
            />
            <div>
              <div className="text-xs font-display font-black text-slate-900">SERBU 21</div>
              <div className="text-[10px] font-semibold text-slate-500">{profile.name}</div>
            </div>
          </div>
        </div>

        {/* Main Center Form Area */}
        <div className="my-auto py-6 max-w-md w-full mx-auto space-y-5">
          <div className="space-y-2.5">
            <div className="hidden md:flex items-center gap-3">
              <img
                src={schoolLogoSrc}
                alt="Logo SDN Rawa Badak Utara 21"
                referrerPolicy="no-referrer"
                onClick={onLogoSecretClick}
                onError={() => setSchoolLogoSrc('/assets/image_7.png')}
                className="w-12 h-12 rounded-2xl bg-white p-1.5 border border-slate-200 shadow-xs object-contain cursor-pointer shrink-0"
              />
              <div>
                <span className="text-[11px] font-extrabold uppercase tracking-wider text-rose-700 block">
                  Portal Masuk Resmi
                </span>
                <span className="text-xs font-bold text-slate-500">{profile.name}</span>
              </div>
            </div>
            <h2 className="text-2xl sm:text-[26px] font-display font-black text-slate-900 tracking-tight">
              Login SERBU 21
            </h2>
            <p className="text-xs text-slate-500 leading-relaxed">
              Pilih peran Anda dan masuk menggunakan akun resmi yang terdaftar di basis data sekolah.
            </p>
          </div>

          {/* Role Selector */}
          <div className="space-y-1.5">
            <span className="block text-[11px] font-extrabold uppercase tracking-wide text-slate-600">
              Masuk Sebagai
            </span>
            <div className="grid grid-cols-4 gap-1.5 bg-slate-200/70 p-1 rounded-2xl border border-slate-200">
              {ROLE_OPTIONS.map((roleOpt) => {
                const active = selectedRole === roleOpt.id;
                const IconComp =
                  roleOpt.id === 'siswa'
                    ? GraduationCap
                    : roleOpt.id === 'guru'
                    ? Briefcase
                    : roleOpt.id === 'wali_murid'
                    ? Users
                    : ShieldCheck;
                return (
                  <button
                    key={roleOpt.id}
                    type="button"
                    onClick={() => {
                      setSelectedRole(roleOpt.id);
                      if (loginError) setLoginError('');
                    }}
                    className={`py-2 px-1.5 rounded-xl text-[11px] font-display font-black flex flex-col items-center justify-center gap-1 transition cursor-pointer ${
                      active
                        ? 'bg-white text-rose-700 shadow-xs border border-rose-200'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <IconComp className="w-3.5 h-3.5" />
                    <span className="truncate max-w-full">{roleOpt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <form onSubmit={handleLogin} className="space-y-4">
            {loginError && (
              <div className="p-3 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 text-rose-600 mt-0.5" />
                <span>{loginError}</span>
              </div>
            )}

            <div>
              <label className="block text-xs font-extrabold uppercase text-slate-600 mb-1.5">
                Username / NISN
              </label>
              <div className="relative">
                <User className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={username}
                  onChange={(e) => {
                    setUsername(e.target.value);
                    if (loginError) setLoginError('');
                  }}
                  required
                  placeholder={activeRoleHint}
                  className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-300 bg-white focus:border-rose-600 focus:ring-2 focus:ring-rose-100 outline-none text-sm font-bold text-slate-900 transition"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-extrabold uppercase text-slate-600 mb-1.5">
                Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (loginError) setLoginError('');
                  }}
                  required
                  placeholder="Masukkan password akun..."
                  className="w-full pl-10 pr-10 py-2.5 rounded-xl border border-slate-300 bg-white focus:border-rose-600 focus:ring-2 focus:ring-rose-100 outline-none text-sm font-bold text-slate-900 transition"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                  aria-label={showPassword ? 'Sembunyikan password' : 'Tampilkan password'}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 pt-0.5">
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-600 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setRememberMe(checked);
                    if (!checked) {
                      try {
                        localStorage.removeItem(REMEMBER_LOGIN_STORAGE_KEY);
                      } catch {
                        // ignore
                      }
                    }
                  }}
                  className="w-4 h-4 rounded accent-rose-600 cursor-pointer"
                />
                <span>Ingat Saya</span>
              </label>

              <button
                type="button"
                onClick={onOpenGoogleSitesGuide}
                className="text-xs text-rose-700 font-bold hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                <Globe className="w-3.5 h-3.5" /> Panduan Google Sites
              </button>
            </div>

            <button
              type="submit"
              disabled={isAuthenticating}
              className="w-full bg-rose-600 hover:bg-rose-700 disabled:opacity-65 text-white font-display font-black py-3 rounded-xl shadow-md shadow-rose-600/20 transition flex items-center justify-center gap-2 text-sm cursor-pointer"
            >
              {isAuthenticating ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Memverifikasi Akun ke Cloud...</span>
                </>
              ) : (
                <>
                  <span>Masuk ke Sistem</span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>

            <div className="pt-2 space-y-2.5">
              <div className="relative flex py-1 items-center">
                <div className="flex-grow border-t border-slate-200" />
                <span className="flex-shrink mx-3 text-slate-500 text-[10px] font-black uppercase tracking-wider">
                  Akses Tamu Instan (Tanpa Username &amp; Password)
                </span>
                <div className="flex-grow border-t border-slate-200" />
              </div>

              <button
                type="button"
                onClick={() => {
                  onLoginSuccess(
                    {
                      role: 'guest',
                      username: 'guest',
                      name: 'Tamu Pengunjung',
                      detail: 'Mode Tamu — Lihat Saja (Read-Only) • SERBU 21',
                      fotoUrl:
                        profile.logoSekolahUrl ||
                        'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150',
                      isGuest: true,
                      readOnly: true,
                      canWrite: false,
                      canDelete: false,
                      canUseSarahAI: false,
                    },
                    'dashboard'
                  );
                  showToast('Masuk sebagai Tamu ke menu Beranda (Mode Lihat Saja)', 'success');
                }}
                className="w-full bg-slate-800 hover:bg-slate-900 text-white font-display font-extrabold py-2.5 px-3 rounded-xl transition flex items-center justify-center gap-2 text-xs sm:text-sm cursor-pointer shadow-sm"
              >
                <Eye className="w-4 h-4 text-amber-300" />
                <span>Masuk Tamu ke Beranda</span>
              </button>
            </div>
          </form>
        </div>

        {/* Bottom Footer + Interactive Version Badge & PWA Install */}
        <div className="pt-4 border-t border-slate-200 flex flex-col items-center gap-2.5 text-center">
          <div className="flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => setShowChangelogModal(true)}
              className="group inline-flex items-center gap-2 px-3.5 py-1.5 rounded-xl bg-white hover:bg-rose-50 border border-slate-200 hover:border-rose-300 text-xs font-semibold text-slate-700 hover:text-rose-700 transition cursor-pointer shadow-2xs active:scale-95"
            >
              <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0 group-hover:ring-4 group-hover:ring-emerald-100 transition-all" aria-hidden="true" />
              <Info className="w-3.5 h-3.5 text-slate-400 group-hover:text-rose-600 transition" />
              <span className="font-mono text-slate-800 group-hover:text-rose-700">
                {APP_VERSION_FOOTER_TEXT}
              </span>
            </button>
            <PWAInstallButton
              variant="login"
              defaultIncludeSchoolData={false}
              onNotify={showToast}
            />
          </div>

          <footer className="text-[11px] font-semibold text-slate-500 tracking-wide space-y-0.5">
            <div>SERBU 21 (Sistem Edukasi, Rapor, dan Basis Data Utama) • SDN Rawa Badak Utara 21</div>
            <div className="text-[10px] text-slate-400">{SYSTEM_CREDIT_TEXT}</div>
          </footer>
        </div>
      </div>

      {/* Changelog / Riwayat Pembaruan Modal Responsif */}
      <ChangelogModal
        isOpen={showChangelogModal}
        onClose={() => setShowChangelogModal(false)}
      />
    </section>
  );
};
