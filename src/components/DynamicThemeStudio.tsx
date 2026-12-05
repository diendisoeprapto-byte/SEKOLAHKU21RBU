import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Palette,
  Sun,
  Moon,
  Upload,
  Copy,
  Check,
  Download,
  RotateCcw,
  Search,
  Sparkles,
  CheckCircle2,
  Loader2,
  Image as ImageIcon,
  ShieldCheck,
} from 'lucide-react';
import {
  ActiveUser,
  DynamicThemeConfig,
  DynamicThemeMode,
  DynamicThemeScheme,
  SchoolProfile,
  canUseDarkLightMode,
} from '../types';
import {
  VERSION_WALLPAPER_PRESETS,
  VersionWallpaperMap,
  WallpaperColorAnalysisResult,
  analyzeWallpaperImageColors,
  applyDynamicThemeToDocument,
  compressWallpaperFile,
  generateVersionWallpaperDataUrl,
  getActiveAppReleaseVersionKey,
  getBestTextOnColor,
  getContrastRatio,
  getDynamicThemeLocal,
  loadAllVersionWallpapers,
  removeCustomVersionWallpaper,
  saveCustomVersionWallpaper,
  saveDynamicThemeLocal,
  saveDynamicThemeToSchoolFirestore,
  subscribeToVersionWallpapersIndex,
  syncThemeWithAppReleaseVersion,
  DEFAULT_SERBU_THEME_CONFIG,
  setStoredThemeMode,
} from '../utils/dynamicThemeEngine';
import {
  extractImageFilesFromClipboard,
  extractImageFilesFromDataTransfer,
  useWindowImagePaste,
} from '../utils/imageDropPaste';
import { getActiveSchoolNpsn } from '../utils/examAnswerKeyFirestore';
import { setCachedLoginAppearanceUrl } from '../utils/authSession';
import { APP_VERSION } from '../utils/appVersion';
import { PwaIconGeneratorPanel } from './pwa/PwaIconGeneratorPanel';

interface Props {
  profile: SchoolProfile;
  activeUser: ActiveUser;
  onSaveProfile: (profile: SchoolProfile) => void;
  showToast: (msg: string, type?: 'success' | 'error') => void;
}

const TOKEN_LABELS: Array<{ key: keyof Omit<DynamicThemeScheme, 'rationale'>; label: string }> = [
  { key: 'bg', label: 'bg (Latar Kanvas)' },
  { key: 'surface', label: 'surface (Kartu)' },
  { key: 'primary', label: 'primary (Utama)' },
  { key: 'secondary', label: 'secondary (Sekunder)' },
  { key: 'accent', label: 'accent (Sorotan)' },
  { key: 'text', label: 'text (Teks Utama)' },
  { key: 'muted', label: 'muted (Teks Redup)' },
  { key: 'border', label: 'border (Garis Batas)' },
];

export const DynamicThemeStudio: React.FC<Props> = ({
  profile,
  activeUser,
  onSaveProfile,
  showToast,
}) => {
  const activeNpsn = getActiveSchoolNpsn(profile.npsn);
  const savedConfig = profile.dynamicTheme || getDynamicThemeLocal(activeNpsn);

  const activeReleaseKey = getActiveAppReleaseVersionKey();

  const [selectedPresetKey, setSelectedPresetKey] = useState<string>(
    savedConfig?.versionKey || activeReleaseKey || 'V5.0'
  );
  const [customWallpaperUrl, setCustomWallpaperUrl] = useState<string>(
    savedConfig?.versionKey === 'custom' && savedConfig?.wallpaperUrl ? savedConfig.wallpaperUrl : ''
  );
  const [customTitle, setCustomTitle] = useState<string>(
    savedConfig?.versionKey === 'custom' ? savedConfig.versionTitle || 'Wallpaper Kustom Sekolah' : ''
  );
  const canToggleDarkLight = canUseDarkLightMode(activeUser);
  const [previewMode, setPreviewMode] = useState<DynamicThemeMode>(
    canToggleDarkLight ? savedConfig?.mode || 'light' : 'light'
  );
  const [syncLoginWallpaper, setSyncLoginWallpaper] = useState<boolean>(
    savedConfig?.syncLoginWallpaper ?? true
  );
  const [autoFollowAppVersion, setAutoFollowAppVersion] = useState<boolean>(
    savedConfig?.autoFollowAppVersion ?? true
  );
  const [versionWallpapers, setVersionWallpapers] = useState<VersionWallpaperMap>({});
  const [uploadingVersionKey, setUploadingVersionKey] = useState<string | null>(null);
  const [dragHoverVersionKey, setDragHoverVersionKey] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [copiedJson, setCopiedJson] = useState(false);
  const [analysis, setAnalysis] = useState<WallpaperColorAnalysisResult | null>(() => {
    if (savedConfig?.lightScheme && savedConfig?.darkScheme) {
      return {
        lightingMood: savedConfig.lightingMood || 'Nuansa cahaya adaptif SERBU 21',
        dominantHex: savedConfig.activeScheme.primary,
        secondaryHex: savedConfig.activeScheme.secondary,
        accentHex: savedConfig.activeScheme.accent,
        avgLuminance: 0.45,
        warmthScore: 10,
        lightScheme: savedConfig.lightScheme,
        darkScheme: savedConfig.darkScheme,
        contrastSummary: savedConfig.contrastSummary || {
          lightTextOnBg: getContrastRatio(savedConfig.lightScheme.text, savedConfig.lightScheme.bg),
          lightTextOnSurface: getContrastRatio(savedConfig.lightScheme.text, savedConfig.lightScheme.surface),
          lightOnPrimary: getContrastRatio(
            getBestTextOnColor(savedConfig.lightScheme.primary),
            savedConfig.lightScheme.primary
          ),
          darkTextOnBg: getContrastRatio(savedConfig.darkScheme.text, savedConfig.darkScheme.bg),
          darkTextOnSurface: getContrastRatio(savedConfig.darkScheme.text, savedConfig.darkScheme.surface),
          darkOnPrimary: getContrastRatio(
            getBestTextOnColor(savedConfig.darkScheme.primary),
            savedConfig.darkScheme.primary
          ),
        },
      };
    }
    return null;
  });

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const versionFileInputRef = useRef<HTMLInputElement | null>(null);
  const pendingUploadVersionRef = useRef<string | null>(null);

  useEffect(() => {
    let active = true;
    void loadAllVersionWallpapers(activeNpsn).then((map) => {
      if (active) setVersionWallpapers(map);
    });
    const unsub = subscribeToVersionWallpapersIndex(activeNpsn, (map) => {
      if (active) setVersionWallpapers(map);
    });
    return () => {
      active = false;
      unsub();
    };
  }, [activeNpsn]);

  const presetThumbs = useMemo(() => {
    return VERSION_WALLPAPER_PRESETS.map((preset) => {
      const customEntry = versionWallpapers[preset.versionKey];
      return {
        preset,
        dataUrl: customEntry?.imageDataUrl || generateVersionWallpaperDataUrl(preset),
        isCustomSaved: Boolean(customEntry?.imageDataUrl),
        customEntry,
      };
    });
  }, [versionWallpapers]);

  const filteredPresets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return presetThumbs;
    return presetThumbs.filter(({ preset }) => {
      const hay = `${preset.versionKey} ${preset.title} ${preset.faunaName} ${preset.visualElements} ${preset.lightingMood}`.toLowerCase();
      return hay.includes(q);
    });
  }, [presetThumbs, searchQuery]);

  const activePreset = useMemo(() => {
    if (selectedPresetKey === 'custom') return null;
    return (
      VERSION_WALLPAPER_PRESETS.find((p) => p.versionKey === selectedPresetKey) ||
      VERSION_WALLPAPER_PRESETS[4]
    );
  }, [selectedPresetKey]);

  const activeWallpaperSrc = useMemo(() => {
    if (selectedPresetKey === 'custom' && customWallpaperUrl) {
      return customWallpaperUrl;
    }
    if (activePreset) {
      return versionWallpapers[activePreset.versionKey]?.imageDataUrl || generateVersionWallpaperDataUrl(activePreset);
    }
    return versionWallpapers['V5.0']?.imageDataUrl || generateVersionWallpaperDataUrl(VERSION_WALLPAPER_PRESETS[4]);
  }, [selectedPresetKey, customWallpaperUrl, activePreset, versionWallpapers]);

  // Ekstraksi warna otomatis via HTML5 Canvas setiap kali wallpaper berubah
  useEffect(() => {
    let cancelled = false;
    const runAnalysis = async () => {
      setIsAnalyzing(true);
      try {
        const res = await analyzeWallpaperImageColors(
          activeWallpaperSrc,
          activePreset
            ? {
                versionTitle: activePreset.fullLabel,
                faunaName: activePreset.faunaName,
                visualElements: activePreset.visualElements,
                lightingMood: activePreset.lightingMood,
                baseHueHint: activePreset.baseHueHint,
                secondaryHueHint: activePreset.secondaryHueHint,
              }
            : {
                versionTitle: customTitle || 'Wallpaper Kustom SERBU 21',
              }
        );
        if (!cancelled) {
          setAnalysis(res);
        }
      } finally {
        if (!cancelled) {
          setIsAnalyzing(false);
        }
      }
    };
    void runAnalysis();
    return () => {
      cancelled = true;
    };
  }, [activeWallpaperSrc, activePreset, customTitle]);

  const handleUploadFileForVersion = async (file: File, versionKey: string) => {
    if (!/^image\/(jpeg|jpg|png|webp|svg\+xml)$/i.test(file.type || '') && !/\.(jpe?g|png|webp|svg)$/i.test(file.name || '')) {
      showToast('Format gambar harus JPG, PNG, WEBP, atau SVG.', 'error');
      return;
    }
    const targetPreset = VERSION_WALLPAPER_PRESETS.find((p) => p.versionKey === versionKey);
    if (!targetPreset) return;

    setUploadingVersionKey(versionKey);
    try {
      const compressed = await compressWallpaperFile(file);
      const cleanName = file.name.replace(/\.[^.]+$/, '').slice(0, 60) || targetPreset.fullLabel;
      const nextMap = await saveCustomVersionWallpaper(
        versionKey,
        compressed.dataUrl,
        activeNpsn,
        cleanName,
        activeUser.name
      );
      setVersionWallpapers(nextMap);
      setSelectedPresetKey(versionKey);

      if (versionKey === activeReleaseKey && autoFollowAppVersion) {
        const synced = await syncThemeWithAppReleaseVersion(activeNpsn, profile.dynamicTheme, {
          force: true,
          currentUserName: activeUser.name,
          allowDarkMode: canToggleDarkLight,
        });
        if (synced) {
          onSaveProfile({
            ...profile,
            dynamicTheme: synced,
            ...(synced.syncLoginWallpaper && synced.wallpaperUrl
              ? { loginBackgroundUrl: synced.wallpaperUrl }
              : {}),
          });
        }
        showToast(
          `Gambar ${targetPreset.fullLabel} tersimpan di SERBU dan langsung aktif karena sesuai versi aplikasi (${APP_VERSION})!`,
          'success'
        );
      } else {
        showToast(
          `Gambar "${cleanName}" tersimpan untuk ${targetPreset.fullLabel} (${compressed.sizeKb} KB). Wallpaper otomatis aktif saat SERBU mencapai ${versionKey}.`,
          'success'
        );
      }
    } catch (err: any) {
      showToast(err?.message || `Gagal menyimpan gambar untuk ${versionKey}.`, 'error');
    } finally {
      setUploadingVersionKey(null);
      pendingUploadVersionRef.current = null;
      if (versionFileInputRef.current) versionFileInputRef.current.value = '';
    }
  };

  const handleResetVersionWallpaper = async (versionKey: string) => {
    setUploadingVersionKey(versionKey);
    try {
      const nextMap = await removeCustomVersionWallpaper(versionKey, activeNpsn);
      setVersionWallpapers(nextMap);
      if (versionKey === activeReleaseKey && autoFollowAppVersion) {
        const synced = await syncThemeWithAppReleaseVersion(activeNpsn, profile.dynamicTheme, {
          force: true,
          currentUserName: activeUser.name,
          allowDarkMode: canToggleDarkLight,
        });
        if (synced) {
          onSaveProfile({
            ...profile,
            dynamicTheme: synced,
            ...(synced.syncLoginWallpaper && synced.wallpaperUrl
              ? { loginBackgroundUrl: synced.wallpaperUrl }
              : {}),
          });
        }
      }
      showToast(`Gambar versi ${versionKey} dikembalikan ke ilustrasi bawaan SERBU 21.`, 'success');
    } catch (err: any) {
      showToast(err?.message || `Gagal mereset gambar ${versionKey}.`, 'error');
    } finally {
      setUploadingVersionKey(null);
    }
  };

  const handleUploadFile = async (file: File) => {
    if (!/^image\/(jpeg|jpg|png|webp|svg\+xml)$/i.test(file.type || '') && !/\.(jpe?g|png|webp|svg)$/i.test(file.name || '')) {
      showToast('Format gambar harus JPG, PNG, WEBP, atau SVG.', 'error');
      return;
    }
    if (selectedPresetKey !== 'custom') {
      await handleUploadFileForVersion(file, selectedPresetKey);
      return;
    }
    setIsAnalyzing(true);
    try {
      const compressed = await compressWallpaperFile(file);
      const cleanName = file.name.replace(/\.[^.]+$/, '').slice(0, 60) || 'Wallpaper Kustom';
      setCustomWallpaperUrl(compressed.dataUrl);
      setCustomTitle(cleanName);
      setSelectedPresetKey('custom');
      showToast(
        `Wallpaper "${cleanName}" dimuat (${compressed.width}×${compressed.height}px • ${compressed.sizeKb} KB). Skema warna siap diterapkan!`,
        'success'
      );
    } catch (err: any) {
      showToast(err?.message || 'Gagal memproses file wallpaper.', 'error');
    } finally {
      setIsAnalyzing(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  useWindowImagePaste({
    enabled: true,
    onImageFiles: (files) => {
      if (files[0]) void handleUploadFile(files[0]);
    },
  });

  const activeScheme: DynamicThemeScheme | null = analysis
    ? previewMode === 'dark'
      ? analysis.darkScheme
      : analysis.lightScheme
    : null;

  const jsonOutputString = useMemo(() => {
    if (!activeScheme) return '';
    return JSON.stringify(
      {
        bg: activeScheme.bg,
        surface: activeScheme.surface,
        primary: activeScheme.primary,
        secondary: activeScheme.secondary,
        accent: activeScheme.accent,
        text: activeScheme.text,
        muted: activeScheme.muted,
        border: activeScheme.border,
        rationale: activeScheme.rationale,
      },
      null,
      2
    );
  }, [activeScheme]);

  const buildThemeConfig = (modeOverride?: DynamicThemeMode): DynamicThemeConfig | null => {
    if (!analysis) return null;
    const mode: DynamicThemeMode = canToggleDarkLight
      ? modeOverride || previewMode
      : 'light';
    const scheme = mode === 'dark' ? analysis.darkScheme : analysis.lightScheme;
    return {
      enabled: true,
      mode,
      versionKey: selectedPresetKey,
      versionTitle: activePreset ? activePreset.fullLabel : customTitle || 'Wallpaper Kustom',
      faunaElement: activePreset
        ? `${activePreset.faunaName} — ${activePreset.visualElements}`
        : 'Ekstraksi piksel wallpaper kustom',
      lightingMood: analysis.lightingMood,
      wallpaperUrl: activeWallpaperSrc,
      syncLoginWallpaper,
      autoFollowAppVersion,
      activeScheme: scheme,
      lightScheme: analysis.lightScheme,
      darkScheme: analysis.darkScheme,
      contrastSummary: analysis.contrastSummary,
      updatedAt: new Date().toISOString(),
      updatedBy: activeUser.name || 'Admin',
    };
  };

  const handleApplyThemeGlobal = async (modeOverride?: DynamicThemeMode) => {
    const config = buildThemeConfig(modeOverride);
    if (!config) {
      showToast('Skema warna masih diproses. Tunggu sebentar.', 'error');
      return;
    }

    setIsSaving(true);
    try {
      // 1. Terapkan langsung ke seluruh halaman via CSS Variables
      applyDynamicThemeToDocument(
        config,
        canToggleDarkLight ? undefined : 'light',
        { persistMode: canToggleDarkLight }
      );

      // 2. Simpan ke localStorage (cepat & aktif sebelum login)
      saveDynamicThemeLocal(config, activeNpsn);
      if (syncLoginWallpaper && config.wallpaperUrl) {
        setCachedLoginAppearanceUrl(config.wallpaperUrl);
      }

      // 3. Simpan ke Firestore schools/{npsn} dan sinkronkan ke SchoolProfile
      await saveDynamicThemeToSchoolFirestore(config, activeNpsn);

      const nextProfile: SchoolProfile = {
        ...profile,
        dynamicTheme: config,
        ...(syncLoginWallpaper && config.wallpaperUrl
          ? { loginBackgroundUrl: config.wallpaperUrl }
          : {}),
      };
      onSaveProfile(nextProfile);

      showToast(
        `Tema "${config.versionTitle}" (${config.mode === 'dark' ? 'Gelap' : 'Terang'}) aktif di seluruh SERBU 21 dan tersimpan ke Cloud!`,
        'success'
      );
    } catch (err: any) {
      // Tetap aktif lokal meski koneksi Firestore terbatas
      saveDynamicThemeLocal(config, activeNpsn);
      applyDynamicThemeToDocument(
        config,
        canToggleDarkLight ? undefined : 'light',
        { persistMode: canToggleDarkLight }
      );
      showToast(
        `Tema aktif secara lokal (localStorage). Sinkron Cloud tertunda: ${err?.message || 'Cek koneksi'}`,
        'error'
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleSwitchModeQuick = (nextMode: DynamicThemeMode) => {
    if (!canToggleDarkLight) return;
    setPreviewMode(nextMode);
    setStoredThemeMode(nextMode);
    if (profile.dynamicTheme?.enabled || getDynamicThemeLocal(activeNpsn)?.enabled) {
      void handleApplyThemeGlobal(nextMode);
    } else {
      const current = getDynamicThemeLocal(activeNpsn) || DEFAULT_SERBU_THEME_CONFIG;
      const updated: DynamicThemeConfig = {
        ...current,
        enabled: true,
        mode: nextMode,
        activeScheme: nextMode === 'dark' ? current.darkScheme : current.lightScheme,
        updatedAt: new Date().toISOString(),
      };
      saveDynamicThemeLocal(updated, activeNpsn);
      applyDynamicThemeToDocument(updated, nextMode);
    }
  };

  const handleResetDefaultTheme = async () => {
    setIsSaving(true);
    try {
      applyDynamicThemeToDocument(
        null,
        canToggleDarkLight ? undefined : 'light',
        { persistMode: canToggleDarkLight }
      );
      saveDynamicThemeLocal(null, activeNpsn);
      await saveDynamicThemeToSchoolFirestore(null, activeNpsn);
      const nextProfile: SchoolProfile = { ...profile };
      delete nextProfile.dynamicTheme;
      onSaveProfile(nextProfile);
      showToast('Tema dikembalikan ke tampilan standar SERBU 21.', 'success');
    } catch {
      applyDynamicThemeToDocument(
        null,
        canToggleDarkLight ? undefined : 'light',
        { persistMode: canToggleDarkLight }
      );
      saveDynamicThemeLocal(null, activeNpsn);
      showToast('Tema lokal dikembalikan ke tampilan standar SERBU 21.', 'success');
    } finally {
      setIsSaving(false);
    }
  };

  const handleCopyJson = async () => {
    if (!jsonOutputString) return;
    try {
      await navigator.clipboard.writeText(jsonOutputString);
      setCopiedJson(true);
      showToast('Skema warna JSON berhasil disalin ke clipboard!', 'success');
      setTimeout(() => setCopiedJson(false), 2000);
    } catch {
      showToast('Gagal menyalin JSON secara otomatis.', 'error');
    }
  };

  const handleDownloadJson = () => {
    if (!jsonOutputString) return;
    const blob = new Blob([jsonOutputString], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const slug = (activePreset?.versionKey || 'custom').toLowerCase().replace(/[^a-z0-9]+/g, '_');
    a.download = `serbu21_theme_${slug}_${previewMode}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const isCurrentlyApplied = Boolean(
    profile.dynamicTheme?.enabled || getDynamicThemeLocal(activeNpsn)?.enabled
  );

  return (
    <section className="space-y-6">
      {/* Header Studio */}
      <div className="bg-white rounded-3xl border border-slate-200 p-6 shadow-sm space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-100 pb-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-500">
              <span>Modul Tema Dinamis</span>
              <span aria-hidden="true">·</span>
              <span>NPSN {activeNpsn}</span>
              <span aria-hidden="true">·</span>
              <span>{isCurrentlyApplied ? 'Tema Kustom Aktif' : 'Tema Standar Aktif'}</span>
            </div>
            <h1 className="font-display font-black text-xl sm:text-2xl text-slate-900 flex items-center gap-2.5">
              <Palette className="w-6 h-6 text-rose-600 shrink-0" />
              <span>Generator Tema Dinamis Berbasis Wallpaper Versi</span>
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 max-w-3xl leading-relaxed">
              Pilih wallpaper versi <strong>V1.0 Anoa Perintis</strong> hingga <strong>V26.0 Zosterops Gemilang</strong> atau unggah wallpaper sekolah sendiri. Sistem mengekstrak nuansa cahaya &amp; elemen visual menjadi skema warna JSON berkontras tinggi untuk antarmuka terang maupun gelap di seluruh halaman SERBU 21.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {/* Mode Segmented Toggle (khusus Admin & Endi) */}
            {canToggleDarkLight && (
              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl border border-slate-200">
                <button
                  type="button"
                  onClick={() => handleSwitchModeQuick('light')}
                  className={`px-3 py-2 rounded-lg text-xs font-display font-extrabold flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap ${
                    previewMode === 'light'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Sun className="w-3.5 h-3.5 text-amber-500" />
                  <span>Mode Terang</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleSwitchModeQuick('dark')}
                  className={`px-3 py-2 rounded-lg text-xs font-display font-extrabold flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap ${
                    previewMode === 'dark'
                      ? 'bg-slate-900 text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Moon className="w-3.5 h-3.5 text-sky-400" />
                  <span>Mode Gelap</span>
                </button>
              </div>
            )}

            {isCurrentlyApplied && (
              <button
                type="button"
                disabled={isSaving}
                onClick={() => void handleResetDefaultTheme()}
                className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-display font-bold flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset Bawaan</span>
              </button>
            )}
          </div>
        </div>

        {/* Section 1: Galeri Wallpaper Versi (V1.0 - V26.0) + Upload Kustom */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Kiri: Pemilih Galeri V1.0 - V26.0 */}
          <div className="xl:col-span-7 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-display font-black text-sm sm:text-base text-slate-900">
                    Galeri Wallpaper Versi (V1.0 – V26.0)
                  </h2>
                  <span className="px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-[10px] font-bold text-emerald-700">
                    Rilis Aktif: {APP_VERSION} ({activeReleaseKey})
                  </span>
                  {Object.keys(versionWallpapers).length > 0 && (
                    <span className="px-2 py-0.5 rounded-full bg-indigo-50 border border-indigo-200 text-[10px] font-bold text-indigo-700">
                      {Object.keys(versionWallpapers).length} Gambar Kustom Tersimpan
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  Klik kartu untuk pratinjau, atau klik <strong>Ganti Gambar</strong> / seret foto ke kartu versi mana pun agar tersimpan &amp; berganti otomatis saat versi SERBU naik.
                </p>
              </div>
              <div className="relative w-full sm:w-64 shrink-0">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cari V1.0, Anoa, Elang, Zosterops..."
                  className="w-full pl-8 pr-3 py-2 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-rose-600 outline-none text-xs font-semibold text-slate-800"
                />
              </div>
            </div>

            {/* Hidden File Input for Per-Version Replacement */}
            <input
              ref={versionFileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/svg+xml"
              onChange={(e) => {
                const f = e.target.files?.[0];
                const verKey = pendingUploadVersionRef.current;
                if (f && verKey) {
                  void handleUploadFileForVersion(f, verKey);
                }
              }}
              className="hidden"
            />

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 max-h-[460px] overflow-y-auto pr-1 sidebar-scroll">
              {filteredPresets.map(({ preset, dataUrl, isCustomSaved }) => {
                const isSelected = selectedPresetKey === preset.versionKey;
                const isCurrentRelease = preset.versionKey === activeReleaseKey;
                const isBusy = uploadingVersionKey === preset.versionKey;
                const isCardDrag = dragHoverVersionKey === preset.versionKey;
                return (
                  <div
                    key={preset.versionKey}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragHoverVersionKey(preset.versionKey);
                    }}
                    onDragLeave={(e) => {
                      if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                        setDragHoverVersionKey(null);
                      }
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      setDragHoverVersionKey(null);
                      const files = extractImageFilesFromDataTransfer(e.dataTransfer);
                      if (files[0]) void handleUploadFileForVersion(files[0], preset.versionKey);
                    }}
                    className={`group text-left rounded-2xl overflow-hidden border transition flex flex-col ${
                      isCardDrag
                        ? 'border-indigo-500 ring-2 ring-indigo-400/40 bg-indigo-50/40'
                        : isSelected
                        ? 'border-rose-600 ring-2 ring-rose-500/25 shadow-sm bg-rose-50/40'
                        : 'border-slate-200 hover:border-slate-300 bg-white'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedPresetKey(preset.versionKey)}
                      className="text-left cursor-pointer focus:outline-none flex-1 flex flex-col"
                    >
                      <div className="relative aspect-video w-full overflow-hidden bg-slate-900">
                        <img
                          src={dataUrl}
                          alt={preset.fullLabel}
                          loading="lazy"
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                        />
                        <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/15 to-transparent" />
                        <div className="absolute top-1.5 left-1.5 right-1.5 flex flex-wrap items-center justify-between gap-1">
                          {isCurrentRelease ? (
                            <span className="px-1.5 py-0.5 rounded bg-emerald-500/95 text-white text-[9px] font-black uppercase tracking-wide shadow">
                              Versi Aktif
                            </span>
                          ) : (
                            <span />
                          )}
                          {isCustomSaved && (
                            <span className="px-1.5 py-0.5 rounded bg-indigo-600/95 text-white text-[9px] font-bold shadow">
                              Gambar Anda
                            </span>
                          )}
                        </div>
                        <div className="absolute bottom-2 left-2.5 right-2.5 flex items-center justify-between gap-1">
                          <span className="font-mono text-[11px] font-bold text-white drop-shadow">
                            {preset.versionKey}
                          </span>
                          {isSelected && (
                            <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0" />
                          )}
                        </div>
                      </div>
                      <div className="p-2.5 pb-1.5 space-y-0.5 w-full">
                        <div className="font-display font-black text-xs text-slate-900 truncate">
                          {preset.title}
                        </div>
                        <div className="text-[11px] text-slate-500 truncate">
                          {preset.characterPendidikan || preset.faunaName}
                        </div>
                      </div>
                    </button>

                    {/* Per-Card Upload / Reset Bar */}
                    <div className="px-2.5 pb-2.5 pt-1 flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => {
                          pendingUploadVersionRef.current = preset.versionKey;
                          versionFileInputRef.current?.click();
                        }}
                        className="flex-1 py-1 px-2 rounded-lg bg-slate-100 hover:bg-slate-900 hover:text-white text-slate-700 text-[10px] font-display font-bold flex items-center justify-center gap-1 transition cursor-pointer disabled:opacity-50"
                        title={`Unggah & simpan gambar Anda untuk ${preset.fullLabel}`}
                      >
                        {isBusy ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <Upload className="w-3 h-3" />
                        )}
                        <span>{isCustomSaved ? 'Ubah Foto' : 'Ganti Gambar'}</span>
                      </button>
                      {isCustomSaved && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleResetVersionWallpaper(preset.versionKey)}
                          className="p-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 transition cursor-pointer disabled:opacity-50"
                          title={`Kembalikan ${preset.versionKey} ke gambar bawaan`}
                          aria-label={`Reset gambar ${preset.versionKey}`}
                        >
                          <RotateCcw className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
              {filteredPresets.length === 0 && (
                <div className="col-span-full py-10 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-2xl">
                  Tidak ada wallpaper versi yang cocok dengan pencarian &ldquo;{searchQuery}&rdquo;.
                </div>
              )}
            </div>

            {/* Unggah Wallpaper Kustom */}
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/svg+xml"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleUploadFile(f);
              }}
              className="hidden"
            />
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node)) setIsDragging(false);
              }}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                const files = extractImageFilesFromDataTransfer(e.dataTransfer);
                if (files[0]) void handleUploadFile(files[0]);
              }}
              onPaste={(e) => {
                const files = extractImageFilesFromClipboard(e.clipboardData);
                if (files[0]) {
                  e.preventDefault();
                  void handleUploadFile(files[0]);
                }
              }}
              className={`p-4 rounded-2xl border-2 border-dashed flex flex-col sm:flex-row items-center justify-between gap-3 transition ${
                isDragging
                  ? 'border-rose-600 bg-rose-50/70'
                  : 'border-slate-200 bg-slate-50/70'
              }`}
            >
              <div className="flex items-center gap-3 text-left">
                <div className="w-10 h-10 rounded-xl bg-white border border-slate-200 flex items-center justify-center shrink-0">
                  <ImageIcon className="w-5 h-5 text-rose-600" />
                </div>
                <div>
                  <div className="font-display font-bold text-xs text-slate-900">
                    {selectedPresetKey !== 'custom'
                      ? `Ganti & Simpan Gambar untuk ${selectedPresetKey} (Seret & Lepas / Ctrl+V)`
                      : 'Unggah / Seret & Lepas / Tempel (Ctrl+V) Wallpaper Kustom'}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Gambar disimpan di SERBU (lokal &amp; Cloud sekolah) dan otomatis berganti mengikuti rilis versi terbaru.
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-display font-bold text-xs flex items-center gap-1.5 transition cursor-pointer shrink-0 whitespace-nowrap"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Pilih Gambar</span>
              </button>
            </div>
          </div>

          {/* Kanan: Live Preview UI + Terapkan + JSON Output */}
          <div className="xl:col-span-5 space-y-4">
            {/* Pratinjau Wallpaper Aktif & Terapkan */}
            <div className="rounded-2xl border border-slate-200 overflow-hidden bg-white">
              <div className="relative aspect-video bg-slate-900">
                <img
                  src={activeWallpaperSrc}
                  alt={activePreset?.fullLabel || customTitle || 'Preview Wallpaper'}
                  className="w-full h-full object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/20 to-transparent" />
                <div className="absolute bottom-3 left-4 right-4 text-white space-y-0.5">
                  <div className="text-[11px] font-semibold text-white/80">
                    {activePreset ? `${activePreset.versionKey} · ${activePreset.faunaName}` : 'Wallpaper Kustom'}
                  </div>
                  <div className="font-display font-black text-base">
                    {activePreset ? activePreset.fullLabel : customTitle || 'Wallpaper Kustom Sekolah'}
                  </div>
                  <div className="text-[11px] text-white/85">
                    {analysis?.lightingMood || 'Menganalisis pencahayaan & spektrum warna...'}
                  </div>
                </div>
              </div>

              {/* Simulasi Kartu Antarmuka Menggunakan Token Warna JSON */}
              {activeScheme && (
                <div
                  data-theme-preview="true"
                  className="p-4 space-y-3 border-t"
                  style={{
                    backgroundColor: activeScheme.bg,
                    color: activeScheme.text,
                    borderColor: activeScheme.border,
                  }}
                >
                  <div className="flex items-center justify-between gap-2 text-[11px] font-semibold" style={{ color: activeScheme.muted }}>
                    <span>Pratinjau Antarmuka ({previewMode === 'dark' ? 'Gelap' : 'Terang'})</span>
                    <span className="font-mono tabular-nums">
                      Kontras {previewMode === 'dark'
                        ? analysis?.contrastSummary.darkTextOnSurface
                        : analysis?.contrastSummary.lightTextOnSurface}:1
                    </span>
                  </div>

                  <div
                    data-theme-preview="true"
                    className="p-3.5 rounded-xl border space-y-2.5"
                    style={{
                      backgroundColor: activeScheme.surface,
                      borderColor: activeScheme.border,
                    }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-display font-black text-sm" style={{ color: activeScheme.text }}>
                        SERBU 21 · {profile.name}
                      </span>
                      <span
                        className="px-2 py-0.5 rounded-md text-[10px] font-extrabold"
                        style={{
                          backgroundColor: activeScheme.secondary,
                          color: getBestTextOnColor(activeScheme.secondary),
                        }}
                      >
                        {activePreset?.versionKey || 'KUSTOM'}
                      </span>
                    </div>
                    <p className="text-xs leading-relaxed" style={{ color: activeScheme.muted }}>
                      Contoh teks deskripsi kurikulum, nilai ujian, dan notifikasi pada permukaan kartu dengan keterbacaan terkalibrasi.
                    </p>
                    <div className="flex flex-wrap items-center gap-2 pt-0.5">
                      <span
                        className="px-3 py-1.5 rounded-lg text-xs font-display font-extrabold"
                        style={{
                          backgroundColor: activeScheme.primary,
                          color: getBestTextOnColor(activeScheme.primary),
                        }}
                      >
                        Tombol Utama
                      </span>
                      <span
                        className="px-3 py-1.5 rounded-lg text-xs font-display font-extrabold border"
                        style={{
                          borderColor: activeScheme.accent,
                          color: activeScheme.accent,
                        }}
                      >
                        Aksen Sorotan
                      </span>
                    </div>
                  </div>
                </div>
              )}

              {/* Aksi Terapkan */}
              <div className="p-4 bg-slate-50 border-t border-slate-200 space-y-3">
                <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={syncLoginWallpaper}
                    onChange={(e) => setSyncLoginWallpaper(e.target.checked)}
                    className="w-4 h-4 rounded accent-rose-600 cursor-pointer"
                  />
                  <span>Sinkronkan gambar ini juga sebagai Wallpaper Halaman Login</span>
                </label>

                <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={autoFollowAppVersion}
                    onChange={(e) => setAutoFollowAppVersion(e.target.checked)}
                    className="w-4 h-4 rounded accent-rose-600 cursor-pointer"
                  />
                  <span>Otomatis ganti wallpaper &amp; tema saat versi SERBU naik ke rilis baru</span>
                </label>

                <button
                  type="button"
                  disabled={isAnalyzing || isSaving || !analysis}
                  onClick={() => void handleApplyThemeGlobal()}
                  className="w-full py-3 px-4 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white font-display font-black text-xs sm:text-sm flex items-center justify-center gap-2 shadow-sm transition cursor-pointer"
                >
                  {isSaving || isAnalyzing ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Sparkles className="w-4 h-4" />
                  )}
                  <span>
                    {isSaving
                      ? 'Menyimpan ke localStorage & Cloud...'
                      : 'Terapkan Tema ke Seluruh SERBU 21'}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Section 2: Palet Token & Skema Warna JSON Resmi */}
        {activeScheme && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 pt-2 border-t border-slate-100">
            {/* Swatch Token + Rasio Kontras WCAG */}
            <div className="lg:col-span-6 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display font-black text-sm sm:text-base text-slate-900">
                  Palet Warna &amp; Audit Kontras Keterbacaan
                </h2>
                <span className="text-xs font-semibold text-emerald-700 flex items-center gap-1">
                  <ShieldCheck className="w-4 h-4" />
                  <span>WCAG AA Terverifikasi</span>
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                {TOKEN_LABELS.map((item) => {
                  const hexVal = activeScheme[item.key];
                  return (
                    <div
                      key={item.key}
                      className="p-2.5 rounded-xl border border-slate-200 bg-white space-y-1.5"
                    >
                      <div
                        data-theme-preview="true"
                        className="h-9 rounded-lg border border-slate-200/80"
                        style={{ backgroundColor: hexVal }}
                      />
                      <div className="text-[11px] font-bold text-slate-700 truncate">
                        {item.label}
                      </div>
                      <div className="font-mono tabular-nums text-[11px] font-bold text-slate-900">
                        {hexVal}
                      </div>
                    </div>
                  );
                })}
              </div>

              {analysis?.contrastSummary && (
                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700 space-y-1.5">
                  <div className="font-display font-bold text-slate-900">
                    Ringkasan Rasio Kontras (Minimal AA 4.5:1)
                  </div>
                  <div className="grid grid-cols-2 gap-x-4 gap-y-1 font-mono tabular-nums text-[11px]">
                    <div>Terang (Teks/Latar): <strong>{analysis.contrastSummary.lightTextOnBg}:1</strong></div>
                    <div>Gelap (Teks/Latar): <strong>{analysis.contrastSummary.darkTextOnBg}:1</strong></div>
                    <div>Terang (Teks/Kartu): <strong>{analysis.contrastSummary.lightTextOnSurface}:1</strong></div>
                    <div>Gelap (Teks/Kartu): <strong>{analysis.contrastSummary.darkTextOnSurface}:1</strong></div>
                    <div>Terang (Tombol Primary): <strong>{analysis.contrastSummary.lightOnPrimary}:1</strong></div>
                    <div>Gelap (Tombol Primary): <strong>{analysis.contrastSummary.darkOnPrimary}:1</strong></div>
                  </div>
                </div>
              )}
            </div>

            {/* Skema Warna JSON */}
            <div className="lg:col-span-6 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-display font-black text-sm sm:text-base text-slate-900">
                  Skema Warna JSON ({previewMode === 'dark' ? 'Dark' : 'Light'})
                </h2>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleCopyJson()}
                    className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-display font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    {copiedJson ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedJson ? 'Tersalin' : 'Salin JSON'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadJson}
                    className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-display font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Unduh .json</span>
                  </button>
                </div>
              </div>

              <pre
                data-theme-preview="true"
                className="p-4 rounded-2xl bg-slate-950 text-emerald-300 border border-slate-800 text-xs font-mono leading-relaxed overflow-x-auto max-h-72"
              >
                {jsonOutputString}
              </pre>
            </div>
          </div>
        )}
      </div>

      {/* Generator & Ekspor Ikon PWA SERBU 21 (SVG + 4 PNG Canvas Exports + Manifest Snippets) */}
      <PwaIconGeneratorPanel
        showToast={showToast}
        activeThemePrimary={activeScheme?.primary}
        activeThemeSecondary={activeScheme?.secondary}
        activeThemeAccent={activeScheme?.accent}
        activeWallpaperUrl={activeWallpaperSrc}
        schoolLogoUrl={profile.logoSekolahUrl}
      />
    </section>
  );
};
