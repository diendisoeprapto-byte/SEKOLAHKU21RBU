import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  CreditCard,
  Printer,
  Search,
  Settings,
  ChevronDown,
  ChevronUp,
  Upload,
  Trash2,
  Save,
  RotateCcw,
  Users,
  User,
  Scissors,
  Image as ImageIcon,
  ShieldCheck,
  Stamp,
  PenTool,
  AlertCircle,
  CheckCircle2,
  Camera,
  RefreshCw,
  Download,
  FileArchive,
  FileText,
  FileImage,
  Loader2,
} from 'lucide-react';
import {
  ActiveUser,
  SchoolProfile,
  Student,
  hasAdminMenuAccess,
  isKepalaSekolahUser,
  isReadOnlyRole,
} from '../../types';
import { CLASSES_LIST } from '../../utils/storage';
import {
  StoredFaceProfile,
  getStoredFaceProfiles,
  isUsableRealPhotoUrl,
  resolveStudentDisplayPhoto,
  subscribeFaceProfilesFromCloud,
} from '../../utils/faceRecognition';
import { compressQuestionImage } from '../../utils/imageUtils';
import { saveSingleStudentToFirestore } from '../../utils/studentFirestore';
import { formatFirebaseTechnicalError } from '../../utils/firebase';
import {
  CardAssetKind,
  DEFAULT_STAMP_TRANSFORM,
  StudentCardAssets,
  estimateStudentCardAssetsBytes,
  loadStudentCardAssets,
  processCardAssetFile,
  readCachedStudentCardAssets,
  saveStudentCardAssets,
} from '../../utils/studentCardSettings';
import {
  CardOrientation,
  CardTemplateStyle,
  StudentCardBack,
  StudentCardFront,
} from '../StudentCardView';
import {
  CardExportOptions,
  downloadCardsPdf,
  downloadCardsZipPng,
  downloadSingleStudentCardPng,
} from '../../utils/studentCardExport';

type CardViewMode = 'both' | 'front' | 'back';
type PrintScope = 'class' | 'single';

interface Props {
  students: Student[];
  profile: SchoolProfile;
  activeUser: ActiveUser;
  activeClass: string;
  activeYear: string;
  showToast: (msg: string, type?: 'success' | 'error') => void;
  onSaveStudents?: (students: Student[], skipCloudWrite?: boolean) => void;
}

type PhotoFramePreset = 'cover-top' | 'cover-center' | 'contain';

export const KartuPelajarTab: React.FC<Props> = ({
  students,
  profile,
  activeUser,
  activeClass,
  activeYear,
  showToast,
  onSaveStudents,
}) => {
  const canEditStudentPhotos =
    !isReadOnlyRole(activeUser.role) && activeUser.role !== 'siswa' && Boolean(onSaveStudents);
  const canManageAssets =
    !isReadOnlyRole(activeUser.role) &&
    activeUser.role !== 'siswa' &&
    (hasAdminMenuAccess(activeUser) || isKepalaSekolahUser(activeUser));

  const [assets, setAssets] = useState<StudentCardAssets>(() =>
    readCachedStudentCardAssets(profile, profile.npsn)
  );
  const [draftAssets, setDraftAssets] = useState<StudentCardAssets>(() =>
    readCachedStudentCardAssets(profile, profile.npsn)
  );
  const [isLoadingAssets, setIsLoadingAssets] = useState(true);
  const [isSavingAssets, setIsSavingAssets] = useState(false);
  const [processingKind, setProcessingKind] = useState<CardAssetKind | null>(null);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [assetError, setAssetError] = useState<string>('');

  // Filter & cetak
  const [selectedClass, setSelectedClass] = useState<string>(activeClass || CLASSES_LIST[0]);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [printScope, setPrintScope] = useState<PrintScope>('class');
  const [selectedStudentId, setSelectedStudentId] = useState<string>('');
  const [viewMode, setViewMode] = useState<CardViewMode>('both');
  const [orientation, setOrientation] = useState<CardOrientation>('landscape');
  const [templateStyle, setTemplateStyle] = useState<CardTemplateStyle>(() => {
    try {
      const saved = localStorage.getItem('serbu21_card_template_style');
      return saved === 'serbu_red' ? 'serbu_red' : 'nisn';
    } catch {
      return 'nisn';
    }
  });
  const [showCutLines, setShowCutLines] = useState<boolean>(true);
  const [photoFramePreset, setPhotoFramePreset] = useState<PhotoFramePreset>('cover-top');
  const [uploadingStudentId, setUploadingStudentId] = useState<string | null>(null);
  const [photoTargetStudentId, setPhotoTargetStudentId] = useState<string | null>(null);
  const [isDownloadMenuOpen, setIsDownloadMenuOpen] = useState<boolean>(false);
  const [downloadProgress, setDownloadProgress] = useState<{
    current: number;
    total: number;
    label: string;
  } | null>(null);
  const [downloadingStudentId, setDownloadingStudentId] = useState<string | null>(null);
  const [faceProfiles, setFaceProfiles] = useState<Record<string, StoredFaceProfile>>(() =>
    getStoredFaceProfiles()
  );

  const logoInputRef = useRef<HTMLInputElement>(null);
  const signInputRef = useRef<HTMLInputElement>(null);
  const stampInputRef = useRef<HTMLInputElement>(null);
  const studentPhotoInputRef = useRef<HTMLInputElement>(null);
  const downloadMenuRef = useRef<HTMLDivElement>(null);

  const photoFit: 'cover' | 'contain' = photoFramePreset === 'contain' ? 'contain' : 'cover';
  const photoPositionY = photoFramePreset === 'cover-center' ? 50 : 18;

  useEffect(() => {
    let active = true;
    setIsLoadingAssets(true);
    loadStudentCardAssets(profile, profile.npsn)
      .then((loaded) => {
        if (!active) return;
        setAssets(loaded);
        setDraftAssets(loaded);
        setHasUnsavedChanges(false);
      })
      .finally(() => {
        if (active) setIsLoadingAssets(false);
      });
    return () => {
      active = false;
    };
  }, [profile.npsn]);

  useEffect(() => {
    const onSync = () => setFaceProfiles(getStoredFaceProfiles());
    window.addEventListener('sekolahku-face-profiles-updated', onSync);
    const unsub = subscribeFaceProfilesFromCloud((merged) => setFaceProfiles(merged));
    return () => {
      window.removeEventListener('sekolahku-face-profiles-updated', onSync);
      unsub();
    };
  }, []);

  useEffect(() => {
    if (!isDownloadMenuOpen) return;
    const handleOutside = (event: MouseEvent) => {
      if (
        downloadMenuRef.current &&
        !downloadMenuRef.current.contains(event.target as Node)
      ) {
        setIsDownloadMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [isDownloadMenuOpen]);

  useEffect(() => {
    try {
      localStorage.setItem('serbu21_card_template_style', templateStyle);
    } catch {
      // abaikan
    }
  }, [templateStyle]);

  // Gunakan aset draft saat panel pengaturan terbuka agar slider langsung terlihat di preview
  const effectiveAssets = canManageAssets && isSettingsOpen ? draftAssets : assets;

  const activeStudentsOnly = useMemo(
    () => students.filter((s) => s.status !== 'moved_out' && s.status !== 'graduated'),
    [students]
  );

  const classCounts = useMemo(() => {
    const map: Record<string, number> = {};
    CLASSES_LIST.forEach((c) => {
      map[c] = 0;
    });
    activeStudentsOnly.forEach((s) => {
      map[s.kelas] = (map[s.kelas] || 0) + 1;
    });
    return map;
  }, [activeStudentsOnly]);

  const filteredStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return activeStudentsOnly
      .filter((s) => {
        if (selectedClass !== 'SEMUA' && s.kelas !== selectedClass) return false;
        if (!q) return true;
        return (
          (s.nama || '').toLowerCase().includes(q) ||
          (s.nisn || '').toLowerCase().includes(q) ||
          (s.nis || '').toLowerCase().includes(q) ||
          (s.barcodeId || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const clsCmp = (a.kelas || '').localeCompare(b.kelas || '', 'id', { numeric: true });
        if (selectedClass === 'SEMUA' && clsCmp !== 0) return clsCmp;
        return (a.nama || '').localeCompare(b.nama || '', 'id', { sensitivity: 'base' });
      });
  }, [activeStudentsOnly, selectedClass, searchQuery]);

  useEffect(() => {
    if (filteredStudents.length > 0 && !filteredStudents.some((s) => s.id === selectedStudentId)) {
      setSelectedStudentId(filteredStudents[0].id);
    } else if (filteredStudents.length === 0) {
      setSelectedStudentId('');
    }
  }, [filteredStudents, selectedStudentId]);

  const studentsToDisplay = useMemo(() => {
    if (printScope === 'single') {
      const found = filteredStudents.find((s) => s.id === selectedStudentId);
      return found ? [found] : [];
    }
    return filteredStudents;
  }, [printScope, filteredStudents, selectedStudentId]);

  // Bagi halaman cetak A4 agar rapi tanpa terpotong di tengah kartu
  const printPages = useMemo(() => {
    const perPage =
      orientation === 'portrait'
        ? viewMode === 'both'
          ? 3 // 3 pasang portrait (6 sisi) per lembar A4 portrait
          : 9 // 9 kartu portrait (3x3) per lembar A4 portrait
        : viewMode === 'both'
        ? 4 // 4 pasang landscape (8 sisi) per lembar A4 portrait
        : 10; // 10 kartu landscape (2x5) per lembar A4 portrait
    const pages: Student[][] = [];
    for (let i = 0; i < studentsToDisplay.length; i += perPage) {
      pages.push(studentsToDisplay.slice(i, i + perPage));
    }
    return pages;
  }, [studentsToDisplay, viewMode, orientation]);

  const updateDraft = (patch: Partial<StudentCardAssets>) => {
    setDraftAssets((prev) => ({ ...prev, ...patch }));
    setHasUnsavedChanges(true);
    setAssetError('');
  };

  const handleUploadAsset = async (
    kind: CardAssetKind,
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setProcessingKind(kind);
    setAssetError('');
    try {
      const compressedDataUrl = await processCardAssetFile(file, kind);
      if (kind === 'logo') updateDraft({ logoUrl: compressedDataUrl });
      if (kind === 'signature') updateDraft({ signatureUrl: compressedDataUrl });
      if (kind === 'stamp') updateDraft({ stampUrl: compressedDataUrl });
      showToast(
        `${
          kind === 'logo'
            ? 'Logo sekolah'
            : kind === 'signature'
            ? 'TTD Kepala Sekolah'
            : 'Stempel sekolah'
        } siap digunakan. Klik "Simpan Aset" untuk menyimpan permanen.`,
        'success'
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal memproses berkas gambar.';
      setAssetError(msg);
      showToast(msg, 'error');
    } finally {
      setProcessingKind(null);
    }
  };

  const handleRemoveAsset = (kind: CardAssetKind) => {
    if (kind === 'logo') updateDraft({ logoUrl: '' });
    if (kind === 'signature') updateDraft({ signatureUrl: '' });
    if (kind === 'stamp') updateDraft({ stampUrl: '' });
  };

  const handleSaveAssets = async () => {
    if (!canManageAssets) return;
    setIsSavingAssets(true);
    setAssetError('');
    try {
      const result = await saveStudentCardAssets(
        draftAssets,
        activeUser.name || 'Admin',
        profile,
        profile.npsn
      );
      setAssets(result.assets);
      setDraftAssets(result.assets);
      if (result.savedCloud) {
        setHasUnsavedChanges(false);
        showToast('Aset Kartu Pelajar berhasil disimpan ke Cloud Firestore.', 'success');
      } else {
        setAssetError(result.error || 'Aset tersimpan lokal.');
        showToast(result.error || 'Aset tersimpan lokal.', 'error');
      }
    } finally {
      setIsSavingAssets(false);
    }
  };

  const draftSizeKb = useMemo(
    () => Math.round(estimateStudentCardAssetsBytes(draftAssets) / 1024),
    [draftAssets]
  );

  const handlePrint = () => {
    if (studentsToDisplay.length === 0) {
      showToast('Tidak ada siswa yang dipilih untuk dicetak.', 'error');
      return;
    }
    window.print();
  };

  const buildExportOptions = (): CardExportOptions => ({
    profile,
    assets: effectiveAssets,
    activeYear,
    faceProfiles,
    orientation,
    templateStyle,
    photoFit,
    photoPositionY,
    showCutLines,
  });

  const targetSingleStudent = useMemo(() => {
    if (filteredStudents.length === 0) return null;
    return filteredStudents.find((s) => s.id === selectedStudentId) || filteredStudents[0];
  }, [filteredStudents, selectedStudentId]);

  const handleDownloadSingle = async (student: Student, format: 'png' | 'pdf') => {
    if (downloadProgress || downloadingStudentId) return;
    setDownloadingStudentId(student.id);
    try {
      const opts = buildExportOptions();
      if (format === 'png') {
        await downloadSingleStudentCardPng(student, viewMode, opts);
      } else {
        await downloadCardsPdf(
          [student],
          viewMode,
          opts,
          `${student.kelas}_${student.nama}`
        );
      }
      showToast(
        `Kartu ${student.nama} (${format.toUpperCase()}) berhasil diunduh.`,
        'success'
      );
      setIsDownloadMenuOpen(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal mengunduh kartu siswa.';
      showToast(msg, 'error');
    } finally {
      setDownloadingStudentId(null);
    }
  };

  const handleDownloadAll = async (format: 'pdf' | 'zip') => {
    if (filteredStudents.length === 0) {
      showToast('Tidak ada siswa pada filter saat ini untuk diunduh.', 'error');
      return;
    }
    if (downloadProgress || downloadingStudentId) return;

    const classLabel = selectedClass === 'SEMUA' ? 'Semua_Kelas' : `Kelas_${selectedClass}`;
    const modeLabel =
      viewMode === 'both'
        ? 'Depan_Belakang'
        : viewMode === 'front'
        ? 'Depan'
        : 'Belakang';
    const fileLabel = `${classLabel}_${templateStyle === 'nisn' ? 'NISN' : 'SERBU21'}_${orientation}_${modeLabel}`;
    const total = filteredStudents.length;

    setDownloadProgress({
      current: 0,
      total,
      label: format === 'pdf' ? 'Menyiapkan PDF A4...' : 'Menyiapkan paket PNG (.ZIP)...',
    });

    try {
      const opts = buildExportOptions();
      if (format === 'pdf') {
        await downloadCardsPdf(filteredStudents, viewMode, opts, fileLabel, (current, tot) => {
          setDownloadProgress({
            current,
            total: tot,
            label: `Merender PDF (${current}/${tot})...`,
          });
        });
      } else {
        await downloadCardsZipPng(filteredStudents, viewMode, opts, fileLabel, (current, tot) => {
          setDownloadProgress({
            current,
            total: tot,
            label: `Mengemas PNG ZIP (${current}/${tot})...`,
          });
        });
      }
      showToast(
        `${total} kartu pelajar (${format === 'pdf' ? 'PDF A4' : 'ZIP PNG'}) berhasil diunduh.`,
        'success'
      );
      setIsDownloadMenuOpen(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal mengunduh kartu massal.';
      showToast(msg, 'error');
    } finally {
      setDownloadProgress(null);
    }
  };

  const getStudentFaceThumb = (s: Student): string => {
    const byId = faceProfiles[s.id]?.thumbnailDataUrl;
    if (byId) return byId;
    const nisnKey = (s.nisn || '').trim();
    return nisnKey ? faceProfiles[nisnKey]?.thumbnailDataUrl || '' : '';
  };

  const hasConnectedRealPhoto = (s: Student): boolean => {
    const direct = resolveStudentDisplayPhoto(s, faceProfiles);
    if (isUsableRealPhotoUrl(direct)) return true;
    return Boolean(getStudentFaceThumb(s));
  };

  const connectedPhotoCount = useMemo(
    () => studentsToDisplay.filter((s) => hasConnectedRealPhoto(s)).length,
    [studentsToDisplay, faceProfiles]
  );

  const persistPhotoToStudentData = async (student: Student, nextPhotoUrl: string, label: string) => {
    if (!onSaveStudents) return;
    setUploadingStudentId(student.id);
    try {
      const updatedStudent: Student = {
        ...student,
        fotoUrl: nextPhotoUrl,
        updatedAt: new Date().toISOString(),
      };
      const updatedList = students.map((item) => (item.id === student.id ? updatedStudent : item));
      await saveSingleStudentToFirestore(updatedStudent, updatedList);
      onSaveStudents(updatedList, true);
      showToast(`Foto ${student.nama} (${label}) tersimpan & terkoneksi ke Data Siswa!`, 'success');
    } catch (err) {
      showToast(
        `Gagal menyinkronkan foto ke Data Siswa: ${formatFirebaseTechnicalError(err).message}`,
        'error'
      );
    } finally {
      setUploadingStudentId(null);
      setPhotoTargetStudentId(null);
    }
  };

  const handleOpenStudentPhotoPicker = (studentId: string) => {
    setPhotoTargetStudentId(studentId);
    studentPhotoInputRef.current?.click();
  };

  const handleStudentPhotoFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !photoTargetStudentId) {
      setPhotoTargetStudentId(null);
      return;
    }
    const target = students.find((s) => s.id === photoTargetStudentId);
    if (!target) {
      setPhotoTargetStudentId(null);
      return;
    }
    if (!file.type.startsWith('image/') && !/\.(png|jpe?g|webp|bmp|avif)$/i.test(file.name)) {
      showToast('File foto siswa harus berupa gambar (PNG, JPG, atau WebP).', 'error');
      setPhotoTargetStudentId(null);
      return;
    }
    try {
      const compressed = await compressQuestionImage(file, {
        maxWidth: 480,
        maxHeight: 600,
        quality: 0.85,
        skipThresholdBytes: 50 * 1024,
      });
      await persistPhotoToStudentData(target, compressed, 'upload baru');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal memproses foto siswa.';
      showToast(msg, 'error');
      setPhotoTargetStudentId(null);
    }
  };

  const printPortal =
    typeof document !== 'undefined'
      ? createPortal(
          <div id="student-card-print-portal" aria-hidden="true">
            <style>{`
              #student-card-print-portal {
                display: none;
              }
              @media print {
                @page {
                  size: A4 portrait;
                  margin: 8mm;
                }
                html, body {
                  margin: 0 !important;
                  padding: 0 !important;
                  background: #ffffff !important;
                  -webkit-print-color-adjust: exact !important;
                  print-color-adjust: exact !important;
                }
                body > *:not(#student-card-print-portal) {
                  display: none !important;
                }
                #student-card-print-portal {
                  display: block !important;
                  background: #ffffff !important;
                  width: 100% !important;
                  margin: 0 !important;
                  padding: 0 !important;
                }
                .cr80-print-page {
                  page-break-after: always !important;
                  break-after: page !important;
                  padding-top: 2mm !important;
                }
                .cr80-print-page:last-child {
                  page-break-after: auto !important;
                  break-after: auto !important;
                }
                .cr80-card-item {
                  break-inside: avoid !important;
                  page-break-inside: avoid !important;
                  -webkit-print-color-adjust: exact !important;
                  print-color-adjust: exact !important;
                }
              }
            `}</style>

            {printPages.map((pageStudents, pageIdx) => (
              <div key={`page-${pageIdx}`} className="cr80-print-page">
                {viewMode === 'both' ? (
                  <div
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      gap: orientation === 'portrait' ? '5mm' : '5.5mm',
                    }}
                  >
                    {pageStudents.map((s) => (
                      <div
                        key={`print-pair-${s.id}`}
                        style={{
                          display: 'flex',
                          flexDirection: 'row',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: orientation === 'portrait' ? '6mm' : '5mm',
                          breakInside: 'avoid',
                          pageBreakInside: 'avoid',
                        }}
                      >
                        <StudentCardFront
                          student={s}
                          profile={profile}
                          assets={effectiveAssets}
                          activeYear={activeYear}
                          faceProfiles={faceProfiles}
                          showCutLine={showCutLines}
                          photoFit={photoFit}
                          photoPositionY={photoPositionY}
                          orientation={orientation}
                          templateStyle={templateStyle}
                        />
                        <StudentCardBack
                          student={s}
                          profile={profile}
                          assets={effectiveAssets}
                          activeYear={activeYear}
                          faceProfiles={faceProfiles}
                          showCutLine={showCutLines}
                          orientation={orientation}
                          templateStyle={templateStyle}
                        />
                      </div>
                    ))}
                  </div>
                ) : (
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns:
                        orientation === 'portrait'
                          ? 'repeat(3, 54mm)'
                          : 'repeat(2, 85.6mm)',
                      gap: orientation === 'portrait' ? '4.5mm 5.5mm' : '3.8mm 5mm',
                      justifyContent: 'center',
                      alignContent: 'start',
                    }}
                  >
                    {pageStudents.map((s) =>
                      viewMode === 'front' ? (
                        <StudentCardFront
                          key={`print-front-${s.id}`}
                          student={s}
                          profile={profile}
                          assets={effectiveAssets}
                          activeYear={activeYear}
                          faceProfiles={faceProfiles}
                          showCutLine={showCutLines}
                          photoFit={photoFit}
                          photoPositionY={photoPositionY}
                          orientation={orientation}
                          templateStyle={templateStyle}
                        />
                      ) : (
                        <StudentCardBack
                          key={`print-back-${s.id}`}
                          student={s}
                          profile={profile}
                          assets={effectiveAssets}
                          activeYear={activeYear}
                          faceProfiles={faceProfiles}
                          showCutLine={showCutLines}
                          orientation={orientation}
                          templateStyle={templateStyle}
                        />
                      )
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>,
          document.body
        )
      : null;

  return (
    <div className="space-y-5 pb-10">
      {/* Header Modul */}
      <div className="bg-gradient-to-r from-red-800 via-red-700 to-slate-900 rounded-3xl p-5 sm:p-6 text-white shadow-lg border border-red-900/40 relative">
        <div className="absolute inset-0 rounded-3xl overflow-hidden pointer-events-none">
          <div className="absolute right-4 -bottom-6 opacity-10">
            <CreditCard className="w-36 h-36" />
          </div>
        </div>
        <div className="relative z-20 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-white/15 border border-amber-300/40 flex items-center justify-center shrink-0">
              <CreditCard className="w-6 h-6 text-amber-300" />
            </div>
            <div>
              <h2 className="font-display font-black text-xl sm:text-2xl tracking-tight leading-tight">
                Cetak &amp; Unduh Kartu Pelajar (CR80 / KTP)
              </h2>
              <p className="text-xs sm:text-sm text-red-100 mt-1">
                {profile.name || 'SDN Rawa Badak Utara 21'} • Model Kartu NISN Dapodik / Merah SERBU 21 (85,6 × 54 mm) siap cetak &amp; unduh
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canManageAssets && (
              <button
                type="button"
                onClick={() => setIsSettingsOpen((v) => !v)}
                className={`px-4 py-2.5 rounded-xl font-display font-extrabold text-xs flex items-center gap-2 border transition cursor-pointer ${
                  isSettingsOpen
                    ? 'bg-amber-400 text-slate-950 border-amber-300 shadow-md'
                    : 'bg-white/15 hover:bg-white/25 text-white border-white/25'
                }`}
              >
                <Settings className="w-4 h-4" />
                <span>Pengaturan Aset Kartu</span>
                {hasUnsavedChanges && (
                  <span className="w-2 h-2 rounded-full bg-amber-300 ring-2 ring-red-900" />
                )}
                {isSettingsOpen ? (
                  <ChevronUp className="w-4 h-4" />
                ) : (
                  <ChevronDown className="w-4 h-4" />
                )}
              </button>
            )}

            {/* Menu Unduh Kartu (Per 1 Anak & Semua Anak) */}
            <div className="relative" ref={downloadMenuRef}>
              <button
                type="button"
                onClick={() => setIsDownloadMenuOpen((v) => !v)}
                disabled={filteredStudents.length === 0 && !downloadProgress}
                className={`px-4 py-2.5 rounded-xl font-display font-black text-xs flex items-center gap-2 border transition cursor-pointer shadow-md disabled:opacity-50 ${
                  isDownloadMenuOpen
                    ? 'bg-white text-red-800 border-white'
                    : 'bg-emerald-500 hover:bg-emerald-400 text-slate-950 border-emerald-300/60'
                }`}
              >
                {downloadProgress ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Download className="w-4 h-4" />
                )}
                <span>
                  {downloadProgress
                    ? `Mengunduh (${downloadProgress.current}/${downloadProgress.total})`
                    : 'Unduh Kartu'}
                </span>
                <ChevronDown className="w-3.5 h-3.5" />
              </button>

              {isDownloadMenuOpen && (
                <div className="absolute right-0 mt-2 w-80 sm:w-96 rounded-2xl bg-white text-slate-900 shadow-2xl border border-slate-200 p-4 z-50 space-y-3.5">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                    <div>
                      <div className="font-display font-black text-xs uppercase text-slate-900">
                        Menu Unduh Kartu Pelajar
                      </div>
                      <div className="text-[11px] font-semibold text-slate-500 mt-0.5">
                        Model: {templateStyle === 'nisn' ? 'Kartu NISN' : 'Merah SERBU 21'} •{' '}
                        {orientation === 'portrait' ? 'Portrait' : 'Landscape'} •{' '}
                        {viewMode === 'both'
                          ? 'Depan & Belakang'
                          : viewMode === 'front'
                          ? 'Depan Saja'
                          : 'Belakang Saja'}
                      </div>
                    </div>
                  </div>

                  {downloadProgress && (
                    <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-2.5 space-y-1.5">
                      <div className="flex items-center justify-between text-[11px] font-bold text-emerald-800">
                        <span>{downloadProgress.label}</span>
                        <span>
                          {Math.round(
                            (downloadProgress.current / Math.max(1, downloadProgress.total)) * 100
                          )}
                          %
                        </span>
                      </div>
                      <div className="h-1.5 rounded-full bg-emerald-200 overflow-hidden">
                        <div
                          className="h-full bg-emerald-600 transition-all duration-200"
                          style={{
                            width: `${Math.round(
                              (downloadProgress.current / Math.max(1, downloadProgress.total)) * 100
                            )}%`,
                          }}
                        />
                      </div>
                    </div>
                  )}

                  {/* Bagian 1: Unduh Per 1 Anak */}
                  <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 space-y-2">
                    <div className="flex items-center gap-1.5 font-display font-black text-[11px] uppercase text-slate-800">
                      <User className="w-3.5 h-3.5 text-red-700" />
                      <span>Unduh Per 1 Anak</span>
                    </div>
                    <select
                      value={targetSingleStudent?.id || ''}
                      onChange={(e) => setSelectedStudentId(e.target.value)}
                      disabled={filteredStudents.length === 0 || Boolean(downloadProgress)}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-[11px] font-bold text-slate-800"
                    >
                      {filteredStudents.length === 0 && (
                        <option value="">Tidak ada siswa pada filter</option>
                      )}
                      {filteredStudents.map((s) => (
                        <option key={`dl-opt-${s.id}`} value={s.id}>
                          {s.nama} — {s.kelas} ({s.nisn || s.barcodeId || '-'})
                        </option>
                      ))}
                    </select>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={!targetSingleStudent || Boolean(downloadProgress) || Boolean(downloadingStudentId)}
                        onClick={() => targetSingleStudent && handleDownloadSingle(targetSingleStudent, 'png')}
                        className="px-3 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-[11px] font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <FileImage className="w-3.5 h-3.5 text-amber-300" />
                        <span>Unduh PNG</span>
                      </button>
                      <button
                        type="button"
                        disabled={!targetSingleStudent || Boolean(downloadProgress) || Boolean(downloadingStudentId)}
                        onClick={() => targetSingleStudent && handleDownloadSingle(targetSingleStudent, 'pdf')}
                        className="px-3 py-2 rounded-lg bg-red-700 hover:bg-red-800 disabled:opacity-50 text-white text-[11px] font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <FileText className="w-3.5 h-3.5 text-amber-200" />
                        <span>Unduh PDF</span>
                      </button>
                    </div>
                  </div>

                  {/* Bagian 2: Unduh Semua Anak */}
                  <div className="rounded-xl bg-amber-50/70 border border-amber-200 p-3 space-y-2">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-1.5 font-display font-black text-[11px] uppercase text-slate-900">
                        <Users className="w-3.5 h-3.5 text-amber-700" />
                        <span>Unduh Semua Anak ({filteredStudents.length} murid)</span>
                      </div>
                    </div>
                    <p className="text-[10px] font-semibold text-slate-600">
                      Mengunduh seluruh siswa sesuai filter kelas &amp; pencarian aktif.
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={filteredStudents.length === 0 || Boolean(downloadProgress) || Boolean(downloadingStudentId)}
                        onClick={() => handleDownloadAll('pdf')}
                        className="px-3 py-2 rounded-lg bg-red-700 hover:bg-red-800 disabled:opacity-50 text-white text-[11px] font-bold flex items-center justify-center gap-1.5 cursor-pointer shadow-2xs"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        <span>PDF Siap Cetak</span>
                      </button>
                      <button
                        type="button"
                        disabled={filteredStudents.length === 0 || Boolean(downloadProgress) || Boolean(downloadingStudentId)}
                        onClick={() => handleDownloadAll('zip')}
                        className="px-3 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-[11px] font-bold flex items-center justify-center gap-1.5 cursor-pointer shadow-2xs"
                      >
                        <FileArchive className="w-3.5 h-3.5" />
                        <span>Semua PNG (.ZIP)</span>
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={handlePrint}
              disabled={studentsToDisplay.length === 0}
              className="px-5 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 disabled:opacity-50 text-slate-950 font-display font-black text-xs flex items-center gap-2 shadow-md transition cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              <span>Cetak Kartu ({studentsToDisplay.length})</span>
            </button>
          </div>
        </div>
      </div>

      {/* Panel Pengaturan Aset Kartu (Khusus Admin / Kepala Sekolah / TU) */}
      {canManageAssets && isSettingsOpen && (
        <div className="bg-white rounded-3xl border-2 border-amber-300/80 shadow-md overflow-hidden">
          <div className="px-5 py-3.5 bg-amber-50 border-b border-amber-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <ShieldCheck className="w-5 h-5 text-amber-700" />
              <div>
                <h3 className="font-display font-black text-sm sm:text-base text-slate-900">
                  Pengaturan Aset Kartu Sekolah
                </h3>
                <p className="text-[11px] text-slate-600">
                  Logo, TTD Kepala Sekolah, dan Stempel disimpan permanen (maks. 1 MB/gambar, kompres otomatis &amp; jaga transparansi PNG).
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <span
                className={`text-[11px] font-bold px-2.5 py-1 rounded-lg border ${
                  draftSizeKb > 800
                    ? 'bg-rose-50 text-rose-700 border-rose-200'
                    : 'bg-slate-50 text-slate-600 border-slate-200'
                }`}
              >
                Ukuran data: {draftSizeKb} KB / 900 KB
              </span>
              <button
                type="button"
                onClick={handleSaveAssets}
                disabled={isSavingAssets || processingKind !== null}
                className="px-4 py-2 rounded-xl bg-red-700 hover:bg-red-800 disabled:opacity-50 text-white font-display font-black text-xs flex items-center gap-1.5 shadow-sm cursor-pointer"
              >
                <Save className="w-4 h-4" />
                <span>{isSavingAssets ? 'Menyimpan...' : 'Simpan Aset'}</span>
              </button>
            </div>
          </div>

          <div className="p-5 space-y-5">
            {assetError && (
              <div className="flex items-start gap-2 rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs font-bold text-rose-800">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{assetError}</span>
              </div>
            )}

            {!assetError && !hasUnsavedChanges && !isLoadingAssets && assets.updatedAt && (
              <div className="flex items-center gap-2 rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-2 text-xs font-bold text-emerald-800">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>
                  Aset aktif tersimpan otomatis oleh {assets.updatedBy || 'Admin'} dan siap digunakan kapan saja.
                </span>
              </div>
            )}

            {/* 3 Kotak Upload Gambar */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {/* Upload Logo Sekolah */}
              <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 flex flex-col justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 font-display font-extrabold text-xs text-slate-900 uppercase">
                    <ImageIcon className="w-4 h-4 text-red-700" />
                    <span>Logo Sekolah</span>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    PNG / JPG / WebP. Tampil di header depan &amp; watermark tipis.
                  </p>
                </div>

                <div className="h-28 rounded-xl bg-white border border-dashed border-slate-300 flex items-center justify-center overflow-hidden p-2">
                  {draftAssets.logoUrl ? (
                    <img
                      src={draftAssets.logoUrl}
                      alt="Preview Logo"
                      className="max-h-full max-w-full object-contain"
                    />
                  ) : (
                    <span className="text-[11px] font-semibold text-slate-400">
                      Belum ada logo
                    </span>
                  )}
                </div>

                <input
                  ref={logoInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="hidden"
                  onChange={(e) => handleUploadAsset('logo', e)}
                />
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={processingKind === 'logo'}
                    onClick={() => logoInputRef.current?.click()}
                    className="flex-1 px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>{processingKind === 'logo' ? 'Memproses...' : draftAssets.logoUrl ? 'Ganti' : 'Upload'}</span>
                  </button>
                  {draftAssets.logoUrl && (
                    <button
                      type="button"
                      onClick={() => handleRemoveAsset('logo')}
                      className="px-3 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold flex items-center gap-1 cursor-pointer"
                      title="Hapus Logo"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Hapus</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Upload TTD Kepala Sekolah */}
              <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 flex flex-col justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 font-display font-extrabold text-xs text-slate-900 uppercase">
                    <PenTool className="w-4 h-4 text-sky-700" />
                    <span>TTD Kepala Sekolah</span>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Utamakan PNG transparan agar rapi di atas nama Kepsek.
                  </p>
                </div>

                <div className="h-28 rounded-xl bg-[radial-gradient(#e2e8f0_1px,transparent_1px)] [background-size:10px_10px] bg-white border border-dashed border-slate-300 flex items-center justify-center overflow-hidden p-2">
                  {draftAssets.signatureUrl ? (
                    <img
                      src={draftAssets.signatureUrl}
                      alt="Preview TTD"
                      className="max-h-full max-w-full object-contain mix-blend-multiply"
                    />
                  ) : (
                    <span className="text-[11px] font-semibold text-slate-400">
                      Belum ada TTD
                    </span>
                  )}
                </div>

                <input
                  ref={signInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="hidden"
                  onChange={(e) => handleUploadAsset('signature', e)}
                />
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={processingKind === 'signature'}
                    onClick={() => signInputRef.current?.click()}
                    className="flex-1 px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>{processingKind === 'signature' ? 'Memproses...' : draftAssets.signatureUrl ? 'Ganti' : 'Upload'}</span>
                  </button>
                  {draftAssets.signatureUrl && (
                    <button
                      type="button"
                      onClick={() => handleRemoveAsset('signature')}
                      className="px-3 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold flex items-center gap-1 cursor-pointer"
                      title="Hapus TTD"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Hapus</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Upload Stempel Sekolah */}
              <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 flex flex-col justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 font-display font-extrabold text-xs text-slate-900 uppercase">
                    <Stamp className="w-4 h-4 text-amber-700" />
                    <span>Stempel Sekolah</span>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Utamakan PNG transparan. Ditumpuk rapi di atas TTD.
                  </p>
                </div>

                <div className="h-28 rounded-xl bg-[radial-gradient(#e2e8f0_1px,transparent_1px)] [background-size:10px_10px] bg-white border border-dashed border-slate-300 flex items-center justify-center overflow-hidden p-2">
                  {draftAssets.stampUrl ? (
                    <img
                      src={draftAssets.stampUrl}
                      alt="Preview Stempel"
                      className="max-h-full max-w-full object-contain mix-blend-multiply"
                    />
                  ) : (
                    <span className="text-[11px] font-semibold text-slate-400">
                      Belum ada stempel
                    </span>
                  )}
                </div>

                <input
                  ref={stampInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="hidden"
                  onChange={(e) => handleUploadAsset('stamp', e)}
                />
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={processingKind === 'stamp'}
                    onClick={() => stampInputRef.current?.click()}
                    className="flex-1 px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>{processingKind === 'stamp' ? 'Memproses...' : draftAssets.stampUrl ? 'Ganti' : 'Upload'}</span>
                  </button>
                  {draftAssets.stampUrl && (
                    <button
                      type="button"
                      onClick={() => handleRemoveAsset('stamp')}
                      className="px-3 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold flex items-center gap-1 cursor-pointer"
                      title="Hapus Stempel"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Hapus</span>
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Pengaturan Nama/NIP Kepsek + Slider Posisi Stempel + Mini Preview */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 pt-2 border-t border-slate-200">
              <div className="lg:col-span-4 space-y-3">
                <h4 className="font-display font-black text-xs uppercase text-slate-700">
                  Identitas Kepala Sekolah
                </h4>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                    Nama Kepala Sekolah
                  </label>
                  <input
                    type="text"
                    value={draftAssets.headmasterName}
                    onChange={(e) => updateDraft({ headmasterName: e.target.value })}
                    placeholder="Darti Isyanti, M.Pd."
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-red-500"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                    NIP Kepala Sekolah
                  </label>
                  <input
                    type="text"
                    value={draftAssets.headmasterNip}
                    onChange={(e) => updateDraft({ headmasterNip: e.target.value })}
                    placeholder="197710102017082001"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-red-500"
                  />
                </div>
              </div>

              <div className="lg:col-span-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="font-display font-black text-xs uppercase text-slate-700">
                    Kalibrasi Overlay Stempel
                  </h4>
                  <button
                    type="button"
                    onClick={() => updateDraft(DEFAULT_STAMP_TRANSFORM)}
                    className="text-[11px] font-bold text-slate-600 hover:text-red-700 flex items-center gap-1 cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Reset Posisi
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2.5">
                  <label className="block">
                    <div className="flex justify-between text-[11px] font-bold text-slate-600 mb-1">
                      <span>Ukuran</span>
                      <span className="font-mono text-slate-900">{draftAssets.stampSize}%</span>
                    </div>
                    <input
                      type="range"
                      min={50}
                      max={180}
                      value={draftAssets.stampSize}
                      onChange={(e) => updateDraft({ stampSize: Number(e.target.value) })}
                      className="w-full accent-red-700"
                    />
                  </label>

                  <label className="block">
                    <div className="flex justify-between text-[11px] font-bold text-slate-600 mb-1">
                      <span>Opasitas</span>
                      <span className="font-mono text-slate-900">{draftAssets.stampOpacity}%</span>
                    </div>
                    <input
                      type="range"
                      min={15}
                      max={100}
                      value={draftAssets.stampOpacity}
                      onChange={(e) => updateDraft({ stampOpacity: Number(e.target.value) })}
                      className="w-full accent-red-700"
                    />
                  </label>

                  <label className="block">
                    <div className="flex justify-between text-[11px] font-bold text-slate-600 mb-1">
                      <span>Geser X (Kiri/Kanan)</span>
                      <span className="font-mono text-slate-900">{draftAssets.stampOffsetX} px</span>
                    </div>
                    <input
                      type="range"
                      min={-60}
                      max={60}
                      value={draftAssets.stampOffsetX}
                      onChange={(e) => updateDraft({ stampOffsetX: Number(e.target.value) })}
                      className="w-full accent-amber-600"
                    />
                  </label>

                  <label className="block">
                    <div className="flex justify-between text-[11px] font-bold text-slate-600 mb-1">
                      <span>Geser Y (Atas/Bawah)</span>
                      <span className="font-mono text-slate-900">{draftAssets.stampOffsetY} px</span>
                    </div>
                    <input
                      type="range"
                      min={-40}
                      max={40}
                      value={draftAssets.stampOffsetY}
                      onChange={(e) => updateDraft({ stampOffsetY: Number(e.target.value) })}
                      className="w-full accent-amber-600"
                    />
                  </label>
                </div>
              </div>

              {/* Mini Preview TTD + Stempel */}
              <div className="lg:col-span-3 flex flex-col justify-center">
                <div className="rounded-2xl border border-slate-200 bg-[#FFFDF9] p-3 text-center">
                  <div className="text-[10px] font-bold uppercase text-slate-500 mb-1">
                    Preview TTD &amp; Cap
                  </div>
                  <div className="text-[10px] font-semibold text-slate-700">Kepala Sekolah,</div>
                  <div className="relative h-14 flex items-center justify-center my-0.5 overflow-hidden">
                    {draftAssets.signatureUrl ? (
                      <img
                        src={draftAssets.signatureUrl}
                        alt="TTD"
                        className="max-h-12 max-w-[140px] object-contain mix-blend-multiply relative z-10"
                      />
                    ) : (
                      <span className="text-[10px] italic text-slate-300">(Area TTD)</span>
                    )}
                    {draftAssets.stampUrl && (
                      <img
                        src={draftAssets.stampUrl}
                        alt="Stempel"
                        style={{
                          position: 'absolute',
                          width: '54px',
                          height: '54px',
                          objectFit: 'contain',
                          left: '50%',
                          top: '50%',
                          transform: `translate(calc(-50% + ${draftAssets.stampOffsetX}px), calc(-50% + ${draftAssets.stampOffsetY}px)) scale(${draftAssets.stampSize / 100})`,
                          opacity: draftAssets.stampOpacity / 100,
                          mixBlendMode: 'multiply',
                          pointerEvents: 'none',
                          zIndex: 20,
                        }}
                      />
                    )}
                  </div>
                  <div className="text-[10px] font-black text-slate-900 underline truncate">
                    {draftAssets.headmasterName || 'Darti Isyanti, M.Pd.'}
                  </div>
                  <div className="text-[9px] font-bold text-slate-600">
                    NIP. {draftAssets.headmasterNip || '-'}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Toolbar Filter & Mode Cetak */}
      <div className="bg-white rounded-3xl border border-slate-200 p-4 shadow-sm space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          {/* Filter Kelas */}
          <div className="md:col-span-3">
            <label className="block text-[11px] font-extrabold uppercase text-slate-600 mb-1">
              Filter Kelas / Rombel
            </label>
            <select
              value={selectedClass}
              onChange={(e) => setSelectedClass(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-red-500"
            >
              {CLASSES_LIST.map((c) => (
                <option key={c} value={c}>
                  Kelas {c} ({classCounts[c] || 0} siswa)
                </option>
              ))}
              <option value="SEMUA">Semua Kelas ({activeStudentsOnly.length} siswa)</option>
            </select>
          </div>

          {/* Pencarian Nama / NISN */}
          <div className="md:col-span-4">
            <label className="block text-[11px] font-extrabold uppercase text-slate-600 mb-1">
              Cari Nama / NISN
            </label>
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Ketik nama siswa atau NISN..."
                className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-red-500"
              />
            </div>
          </div>

          {/* Cakupan Cetak */}
          <div className="md:col-span-5">
            <label className="block text-[11px] font-extrabold uppercase text-slate-600 mb-1">
              Cakupan Cetak
            </label>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setPrintScope('class')}
                className={`flex-1 px-3 py-2 rounded-xl text-xs font-extrabold border flex items-center justify-center gap-1.5 cursor-pointer transition ${
                  printScope === 'class'
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                <Users className="w-3.5 h-3.5" />
                <span>Massal ({filteredStudents.length})</span>
              </button>
              <button
                type="button"
                onClick={() => setPrintScope('single')}
                className={`flex-1 px-3 py-2 rounded-xl text-xs font-extrabold border flex items-center justify-center gap-1.5 cursor-pointer transition ${
                  printScope === 'single'
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                <User className="w-3.5 h-3.5" />
                <span>1 Murid</span>
              </button>
            </div>
          </div>
        </div>

        {/* Pilihan 1 murid jika scope === 'single' */}
        {printScope === 'single' && (
          <div className="max-w-md">
            <label className="block text-[11px] font-extrabold uppercase text-slate-600 mb-1">
              Pilih Murid
            </label>
            <select
              value={selectedStudentId}
              onChange={(e) => setSelectedStudentId(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-800"
            >
              {filteredStudents.length === 0 && <option value="">Tidak ada murid ditemukan</option>}
              {filteredStudents.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.nama} — Kelas {s.kelas} ({s.nisn || s.barcodeId || '-'})
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Toggle Sisi Tampilan + Garis Potong */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-1.5 bg-slate-100 p-1 rounded-2xl">
            {(
              [
                { id: 'both', label: 'Depan & Belakang Berdampingan' },
                { id: 'front', label: 'Depan Saja' },
                { id: 'back', label: 'Belakang Saja' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setViewMode(opt.id)}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-display font-extrabold transition cursor-pointer ${
                  viewMode === opt.id
                    ? 'bg-red-700 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {/* Toggle Model Desain Kartu (Kartu NISN vs Merah SERBU 21) */}
            <div className="flex items-center gap-1 bg-sky-50 p-1 rounded-xl border border-sky-200">
              <button
                type="button"
                onClick={() => setTemplateStyle('nisn')}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-display font-extrabold transition cursor-pointer ${
                  templateStyle === 'nisn'
                    ? 'bg-sky-700 text-white shadow-2xs'
                    : 'text-sky-800 hover:bg-sky-100'
                }`}
                title="Gunakan desain Kartu NISN / Dapodik biru-putih"
              >
                Kartu NISN
              </button>
              <button
                type="button"
                onClick={() => setTemplateStyle('serbu_red')}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-display font-extrabold transition cursor-pointer ${
                  templateStyle === 'serbu_red'
                    ? 'bg-red-700 text-white shadow-2xs'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
                title="Gunakan desain Kartu Pelajar Merah SERBU 21"
              >
                Merah SERBU 21
              </button>
            </div>

            {/* Toggle Orientasi Landscape / Portrait */}
            <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl border border-slate-200">
              <button
                type="button"
                onClick={() => setOrientation('landscape')}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-display font-extrabold transition cursor-pointer ${
                  orientation === 'landscape'
                    ? 'bg-slate-900 text-white shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
                title="Ukuran standar KTP mendatar (85,6 × 54 mm)"
              >
                Landscape
              </button>
              <button
                type="button"
                onClick={() => setOrientation('portrait')}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-display font-extrabold transition cursor-pointer ${
                  orientation === 'portrait'
                    ? 'bg-slate-900 text-white shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
                title="Ukuran tegak / lanyard (54 × 85,6 mm)"
              >
                Portrait
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-bold text-slate-600">Pas-Foto:</span>
              <select
                value={photoFramePreset}
                onChange={(e) => setPhotoFramePreset(e.target.value as PhotoFramePreset)}
                className="px-2.5 py-1.5 rounded-xl border border-slate-300 bg-white text-[11px] font-bold text-slate-800"
                title="Sesuaikan posisi & pemotongan foto siswa di kartu"
              >
                <option value="cover-top">Penuh • Fokus Wajah (Atas)</option>
                <option value="cover-center">Penuh • Tengah</option>
                <option value="contain">Utuh Tanpa Terpotong</option>
              </select>
            </div>

            <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={showCutLines}
                onChange={(e) => setShowCutLines(e.target.checked)}
                className="w-4 h-4 accent-red-700 rounded"
              />
              <Scissors className="w-3.5 h-3.5 text-slate-500" />
              <span>Garis potong putus-putus</span>
            </label>

            <span className="text-xs font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-xl">
              Foto terhubung: {connectedPhotoCount}/{studentsToDisplay.length}
            </span>

            <span className="text-xs font-bold text-slate-500">
              {printPages.length} lembar A4 •{' '}
              {orientation === 'portrait'
                ? viewMode === 'both'
                  ? '3 pasang/lembar'
                  : '9 kartu/lembar'
                : viewMode === 'both'
                ? '4 pasang/lembar'
                : '10 kartu/lembar'}
            </span>
          </div>
        </div>
      </div>

      {/* Input file tersembunyi untuk upload foto siswa langsung dari kartu (sync ke Data Siswa) */}
      <input
        ref={studentPhotoInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={handleStudentPhotoFileChange}
      />

      {/* Preview Kartu di Layar */}
      {studentsToDisplay.length === 0 ? (
        <div className="bg-white rounded-3xl border border-dashed border-slate-300 p-12 text-center space-y-2">
          <CreditCard className="w-10 h-10 text-slate-300 mx-auto" />
          <p className="font-display font-bold text-sm text-slate-700">
            Tidak ada data siswa yang cocok dengan filter.
          </p>
          <p className="text-xs text-slate-500">
            Ubah pilihan kelas atau kosongkan kata kunci pencarian.
          </p>
        </div>
      ) : (
        <div className="bg-slate-200/70 rounded-3xl border border-slate-300 p-4 sm:p-6 overflow-x-auto">
          <div className="space-y-6">
            {viewMode === 'both' ? (
              studentsToDisplay.map((s) => {
                const faceThumb = getStudentFaceThumb(s);
                const isConnected = hasConnectedRealPhoto(s);
                const isBusy = uploadingStudentId === s.id;
                return (
                  <div
                    key={`preview-pair-${s.id}`}
                    className="bg-white/90 rounded-2xl p-4 shadow-xs border border-slate-200 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-center gap-4 sm:gap-6">
                      <div className="flex flex-col items-center gap-1.5">
                        <span className="text-[10px] font-black uppercase tracking-wider text-red-700">
                          Sisi Depan
                        </span>
                        <div className="shadow-md rounded-[3mm]">
                          <StudentCardFront
                            student={s}
                            profile={profile}
                            assets={effectiveAssets}
                            activeYear={activeYear}
                            faceProfiles={faceProfiles}
                            showCutLine={showCutLines}
                            photoFit={photoFit}
                            photoPositionY={photoPositionY}
                            orientation={orientation}
                            templateStyle={templateStyle}
                          />
                        </div>
                      </div>

                      <div className="flex flex-col items-center gap-1.5">
                        <span className="text-[10px] font-black uppercase tracking-wider text-slate-700">
                          Sisi Belakang
                        </span>
                        <div className="shadow-md rounded-[3mm]">
                          <StudentCardBack
                            student={s}
                            profile={profile}
                            assets={effectiveAssets}
                            activeYear={activeYear}
                            faceProfiles={faceProfiles}
                            showCutLine={showCutLines}
                            orientation={orientation}
                            templateStyle={templateStyle}
                          />
                        </div>
                      </div>
                    </div>

                    {/* Bar Aksi Unduh & Sinkronisasi Foto (tidak ikut tercetak) */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-slate-100 text-[11px]">
                      <div className="flex items-center gap-2 font-bold text-slate-700">
                        <span
                          className={`px-2 py-0.5 rounded-lg text-[10px] font-black uppercase ${
                            isConnected
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {isConnected ? 'Foto Data Siswa Terhubung' : 'Belum Ada Foto Asli'}
                        </span>
                        <span className="truncate max-w-[200px]">{s.nama}</span>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={downloadingStudentId === s.id || Boolean(downloadProgress)}
                          onClick={() => handleDownloadSingle(s, 'png')}
                          className="px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                          title="Unduh kartu siswa ini sebagai gambar PNG"
                        >
                          <FileImage className="w-3 h-3" />
                          {downloadingStudentId === s.id ? 'Proses...' : 'Unduh PNG'}
                        </button>
                        <button
                          type="button"
                          disabled={downloadingStudentId === s.id || Boolean(downloadProgress)}
                          onClick={() => handleDownloadSingle(s, 'pdf')}
                          className="px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-800 border border-rose-200 font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                          title="Unduh kartu siswa ini sebagai PDF"
                        >
                          <FileText className="w-3 h-3" />
                          Unduh PDF
                        </button>

                        {canEditStudentPhotos && (
                          <>
                            {faceThumb && s.fotoUrl !== faceThumb && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => persistPhotoToStudentData(s, faceThumb, 'Face ID')}
                                className="px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                              >
                                <RefreshCw className="w-3 h-3" />
                                Pakai Foto Face ID
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleOpenStudentPhotoPicker(s.id)}
                              className="px-3 py-1 rounded-lg bg-sky-600 hover:bg-sky-700 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                            >
                              <Camera className="w-3.5 h-3.5" />
                              {isBusy ? 'Menyimpan...' : isConnected ? 'Ganti Foto Siswa' : 'Upload Foto Siswa'}
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            ) : (
              <div
                className={`grid gap-5 justify-items-center ${
                  orientation === 'portrait'
                    ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3'
                    : 'grid-cols-1 xl:grid-cols-2'
                }`}
              >
                {studentsToDisplay.map((s) => {
                  const isConnected = hasConnectedRealPhoto(s);
                  const isBusy = uploadingStudentId === s.id;
                  return (
                    <div
                      key={`preview-single-${s.id}`}
                      className="flex flex-col items-center gap-2"
                    >
                      <div className="shadow-md rounded-[3mm] bg-white">
                        {viewMode === 'front' ? (
                          <StudentCardFront
                            student={s}
                            profile={profile}
                            assets={effectiveAssets}
                            activeYear={activeYear}
                            faceProfiles={faceProfiles}
                            showCutLine={showCutLines}
                            photoFit={photoFit}
                            photoPositionY={photoPositionY}
                            orientation={orientation}
                            templateStyle={templateStyle}
                          />
                        ) : (
                          <StudentCardBack
                            student={s}
                            profile={profile}
                            assets={effectiveAssets}
                            activeYear={activeYear}
                            faceProfiles={faceProfiles}
                            showCutLine={showCutLines}
                            orientation={orientation}
                            templateStyle={templateStyle}
                          />
                        )}
                      </div>
                      <div className="flex flex-wrap items-center justify-center gap-1.5">
                        <button
                          type="button"
                          disabled={downloadingStudentId === s.id || Boolean(downloadProgress)}
                          onClick={() => handleDownloadSingle(s, 'png')}
                          className="px-2.5 py-1 rounded-lg bg-white hover:bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer shadow-2xs disabled:opacity-50"
                        >
                          <FileImage className="w-3 h-3" />
                          {downloadingStudentId === s.id ? 'Proses...' : 'PNG'}
                        </button>
                        <button
                          type="button"
                          disabled={downloadingStudentId === s.id || Boolean(downloadProgress)}
                          onClick={() => handleDownloadSingle(s, 'pdf')}
                          className="px-2.5 py-1 rounded-lg bg-white hover:bg-rose-50 text-rose-700 border border-rose-200 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer shadow-2xs disabled:opacity-50"
                        >
                          <FileText className="w-3 h-3" />
                          PDF
                        </button>
                        {canEditStudentPhotos && viewMode === 'front' && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleOpenStudentPhotoPicker(s.id)}
                            className="px-2.5 py-1 rounded-lg bg-white hover:bg-sky-50 text-sky-700 border border-sky-200 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer shadow-2xs disabled:opacity-50"
                          >
                            <Camera className="w-3 h-3" />
                            {isBusy ? 'Menyimpan...' : isConnected ? 'Ganti Foto' : 'Upload Foto'}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Portal Terisolasi untuk @media print */}
      {printPortal}
    </div>
  );
};
