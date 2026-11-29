import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Download,
  FileCode2,
  ImagePlus,
  Loader2,
  Palette,
  RefreshCw,
  RotateCcw,
  Smartphone,
  Sparkles,
} from 'lucide-react';
import {
  buildManifestSnippet,
  downloadPwaIconAsset,
  downloadPwaSvgIcon,
  GeneratedPwaIconAsset,
  generatePwaIcons,
  PWA_HTML_LINKS_SNIPPET,
  PwaIconSourceMode,
  resetCustomPwaIconToDefault,
  saveAndApplyCustomPwaIconPrefs,
} from '../../utils/pwaIconGenerator';

interface Props {
  showToast?: (msg: string, type?: 'success' | 'error') => void;
  activeThemePrimary?: string;
  activeThemeSecondary?: string;
  activeThemeAccent?: string;
  activeWallpaperUrl?: string;
  schoolLogoUrl?: string;
}

export const PwaIconGeneratorPanel: React.FC<Props> = ({
  showToast,
  activeThemePrimary = '#0F2352',
  activeThemeSecondary = '#22D3EE',
  activeThemeAccent = '#FACC15',
  activeWallpaperUrl,
  schoolLogoUrl,
}) => {
  const [iconMode, setIconMode] = useState<PwaIconSourceMode>('serbu_official');
  const [customImageUrl, setCustomImageUrl] = useState<string>('');
  const [icons, setIcons] = useState<GeneratedPwaIconAsset[]>([]);
  const [isGenerating, setIsGenerating] = useState<boolean>(false);
  const [copiedKey, setCopiedKey] = useState<'manifest' | 'links' | null>(null);
  const [appliedToApp, setAppliedToApp] = useState<boolean>(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleGenerate = async (
    nextMode: PwaIconSourceMode = iconMode,
    nextCustomUrl: string = customImageUrl
  ) => {
    setIsGenerating(true);
    try {
      const result = await generatePwaIcons({
        mode: nextMode,
        primaryColor: activeThemePrimary,
        secondaryColor: activeThemeSecondary,
        accentColor: activeThemeAccent,
        wallpaperUrl: activeWallpaperUrl,
        customImageUrl: nextCustomUrl,
      });
      setIcons(result);
    } catch (err) {
      console.error('Failed to generate PWA icons:', err);
      showToast?.('Gagal merender pratinjau ikon PWA.', 'error');
    } finally {
      setIsGenerating(false);
    }
  };

  useEffect(() => {
    void handleGenerate(iconMode, customImageUrl);
  }, [iconMode, customImageUrl, activeThemePrimary, activeThemeSecondary, activeThemeAccent, activeWallpaperUrl]);

  const handleUploadCustomIcon = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setCustomImageUrl(reader.result);
        setIconMode('custom_image');
        setAppliedToApp(false);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleApplyToApp = async () => {
    let target = icons;
    if (target.length === 0) {
      target = await generatePwaIcons({
        mode: iconMode,
        primaryColor: activeThemePrimary,
        secondaryColor: activeThemeSecondary,
        accentColor: activeThemeAccent,
        wallpaperUrl: activeWallpaperUrl,
        customImageUrl,
      });
      setIcons(target);
    }
    const icon192 = target.find((i) => i.id === 'icon-192');
    const icon512 = target.find((i) => i.id === 'icon-512');
    const maskable512 = target.find((i) => i.id === 'icon-512-maskable');
    const apple180 = target.find((i) => i.id === 'apple-touch-180');
    if (icon192) {
      saveAndApplyCustomPwaIconPrefs({
        mode: iconMode,
        icon192DataUrl: icon192.dataUrl,
        icon512DataUrl: icon512?.dataUrl,
        maskable512DataUrl: maskable512?.dataUrl,
        appleTouchDataUrl: apple180?.dataUrl || icon192.dataUrl,
        themeColor: iconMode === 'active_theme' ? activeThemePrimary : '#0F2352',
      });
      setAppliedToApp(true);
      showToast?.('Ikon PWA & tab browser berhasil diselaraskan dengan desain Anda!', 'success');
    }
  };

  const handleResetDefault = () => {
    setIconMode('serbu_official');
    setCustomImageUrl('');
    setAppliedToApp(false);
    resetCustomPwaIconToDefault();
    showToast?.('Ikon PWA dikembalikan ke Preset Resmi SERBU 21.', 'success');
  };

  const handleDownloadAll = async () => {
    let target = icons;
    if (target.length === 0) {
      target = await generatePwaIcons({
        mode: iconMode,
        primaryColor: activeThemePrimary,
        secondaryColor: activeThemeSecondary,
        accentColor: activeThemeAccent,
        wallpaperUrl: activeWallpaperUrl,
        customImageUrl,
      });
      setIcons(target);
    }
    target.forEach((asset, index) => {
      setTimeout(() => {
        downloadPwaIconAsset(asset);
      }, index * 160);
    });
    showToast?.('Mengunduh 4 paket ikon PNG PWA SERBU 21...', 'success');
  };

  const handleCopySnippet = async (type: 'manifest' | 'links', text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(type);
      setTimeout(() => setCopiedKey(null), 2000);
      showToast?.(
        type === 'manifest'
          ? 'Potongan manifest.json disalin ke clipboard!'
          : 'Potongan tag <link> HTML disalin ke clipboard!',
        'success'
      );
    } catch {
      showToast?.('Gagal menyalin ke clipboard.', 'error');
    }
  };

  const manifestSnippet = buildManifestSnippet(
    iconMode === 'active_theme' ? activeThemePrimary : '#0F2352'
  );

  return (
    <div className="bg-white rounded-3xl border border-slate-200 shadow-xs p-5 sm:p-6 space-y-5">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-slate-100 pb-4">
        <div className="flex items-start gap-3">
          <div className="w-11 h-11 rounded-2xl bg-[#0F2352] text-cyan-300 border border-amber-400/50 flex items-center justify-center shrink-0 shadow-xs">
            <Smartphone className="w-5 h-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-display font-black text-base sm:text-lg text-slate-900">
                Generator &amp; Penyesuaian Ikon PWA SERBU 21
              </h2>
              <span className="px-2 py-0.5 rounded-full bg-cyan-50 border border-cyan-200 text-cyan-800 text-[10px] font-black">
                Selaras Wallpaper &amp; Tema
              </span>
            </div>
            <p className="text-xs text-slate-600 mt-0.5">
              Sesuaikan ikon aplikasi PWA dengan desain resmi SERBU 21 (Navy • Aurora Cyan • Emas), warna tema aktif, atau unggah logo sekolah sendiri.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleApplyToApp()}
            className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-display font-black flex items-center gap-1.5 cursor-pointer shadow-xs transition"
          >
            {appliedToApp ? <CheckCircle2 className="w-3.5 h-3.5" /> : <Sparkles className="w-3.5 h-3.5" />}
            <span>{appliedToApp ? 'Aktif di Browser & PWA' : 'Terapkan ke Ikon Browser & PWA'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              downloadPwaSvgIcon();
              showToast?.('Mengunduh icon-serbu21.svg...', 'success');
            }}
            className="px-3 py-2 rounded-xl border border-cyan-300 bg-cyan-50 hover:bg-cyan-100 text-cyan-900 text-xs font-display font-extrabold flex items-center gap-1.5 cursor-pointer transition"
          >
            <FileCode2 className="w-3.5 h-3.5" />
            <span>Unduh SVG</span>
          </button>

          <button
            type="button"
            onClick={() => void handleDownloadAll()}
            className="px-3.5 py-2 rounded-xl bg-[#0F2352] hover:bg-slate-900 text-white text-xs font-display font-black flex items-center gap-1.5 cursor-pointer shadow-xs transition"
          >
            <Download className="w-3.5 h-3.5 text-amber-300" />
            <span>Unduh Semua PNG (4 File)</span>
          </button>
        </div>
      </div>

      {/* Mode Selector: Official SERBU 21 vs Active Theme/Wallpaper vs Custom Image */}
      <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setIconMode('serbu_official');
              setAppliedToApp(false);
            }}
            className={`px-3 py-1.5 rounded-xl text-xs font-display font-extrabold flex items-center gap-1.5 transition cursor-pointer ${
              iconMode === 'serbu_official'
                ? 'bg-[#0F2352] text-white shadow-xs'
                : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5 text-amber-400" />
            <span>Preset Resmi SERBU 21</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setIconMode('active_theme');
              setAppliedToApp(false);
            }}
            className={`px-3 py-1.5 rounded-xl text-xs font-display font-extrabold flex items-center gap-1.5 transition cursor-pointer ${
              iconMode === 'active_theme'
                ? 'bg-cyan-700 text-white shadow-xs'
                : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
            }`}
          >
            <Palette className="w-3.5 h-3.5" />
            <span>Ikuti Tema &amp; Wallpaper Aktif</span>
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className={`px-3 py-1.5 rounded-xl text-xs font-display font-extrabold flex items-center gap-1.5 transition cursor-pointer ${
              iconMode === 'custom_image'
                ? 'bg-rose-600 text-white shadow-xs'
                : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
            }`}
          >
            <ImagePlus className="w-3.5 h-3.5" />
            <span>Unggah Gambar / Logo</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/svg+xml"
            onChange={handleUploadCustomIcon}
            className="hidden"
          />

          {schoolLogoUrl && (
            <button
              type="button"
              onClick={() => {
                setCustomImageUrl(schoolLogoUrl);
                setIconMode('custom_image');
                setAppliedToApp(false);
              }}
              className="px-3 py-1.5 rounded-xl text-xs font-display font-bold bg-white hover:bg-amber-50 text-amber-900 border border-amber-300 cursor-pointer transition"
            >
              Pakai Logo Sekolah
            </button>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void handleGenerate(iconMode, customImageUrl)}
            disabled={isGenerating}
            className="px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
          >
            {isGenerating ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3" />}
            <span>Render Ulang</span>
          </button>
          <button
            type="button"
            onClick={handleResetDefault}
            className="px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Reset</span>
          </button>
        </div>
      </div>

      <div className="px-3.5 py-2.5 rounded-2xl bg-sky-50 border border-sky-200 text-[11px] text-sky-900 leading-relaxed">
        <strong>Catatan Pembaruan Ikon Terpasang:</strong> Jika aplikasi SERBU 21 versi lama (ikon merah) sebelumnya sudah terpasang di HP/Laptop Anda, silakan <strong>hapus/uninstall aplikasi PWA lama lalu install ulang</strong> setelah memuat ulang halaman agar sistem Android/Chrome mengambil ikon biru-cyan-emas terbaru tanpa cache lama.
      </div>

      {/* Preview Cards: SVG + 4 Generated PNGs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-3">
        {/* SVG Master Card */}
        <div className="p-3.5 rounded-2xl border border-slate-200 bg-slate-50/70 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-center p-2 bg-slate-900/5 rounded-xl border border-slate-200/80">
            <img
              src="/icon-serbu21.svg"
              alt="Vektor SVG Ikon PWA SERBU 21"
              className="w-20 h-20 object-contain drop-shadow-sm"
            />
          </div>
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-1">
              <span className="font-mono font-black text-[11px] text-slate-900 truncate">
                icon-serbu21.svg
              </span>
              <span className="px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-800 text-[9px] font-black">
                SVG
              </span>
            </div>
            <p className="text-[10px] text-slate-500 leading-snug">
              Master vektor 512x512 dengan safe-zone maskable.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              downloadPwaSvgIcon();
              showToast?.('Mengunduh icon-serbu21.svg...', 'success');
            }}
            className="w-full py-1.5 rounded-xl bg-white hover:bg-slate-100 border border-slate-200 text-slate-800 text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer transition"
          >
            <Download className="w-3 h-3" />
            <span>Unduh SVG</span>
          </button>
        </div>

        {/* 4 Canvas PNG Cards */}
        {icons.map((asset) => (
          <div
            key={asset.id}
            className="p-3.5 rounded-2xl border border-slate-200 bg-slate-50/70 flex flex-col justify-between gap-3"
          >
            <div className="flex items-center justify-center p-2 bg-slate-900/5 rounded-xl border border-slate-200/80 relative">
              <img
                src={asset.dataUrl}
                alt={asset.filename}
                className={`w-20 h-20 object-contain drop-shadow-sm ${
                  asset.purpose === 'maskable' ? 'rounded-full ring-2 ring-dashed ring-cyan-400/70' : ''
                }`}
              />
            </div>
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-1">
                <span className="font-mono font-black text-[11px] text-slate-900 truncate">
                  {asset.filename}
                </span>
                <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[9px] font-black shrink-0">
                  {asset.size}px
                </span>
              </div>
              <p className="text-[10px] text-slate-500 leading-snug">{asset.label}</p>
            </div>
            <button
              type="button"
              onClick={() => {
                downloadPwaIconAsset(asset);
                showToast?.(`Mengunduh ${asset.filename}...`, 'success');
              }}
              className="w-full py-1.5 rounded-xl bg-white hover:bg-slate-100 border border-slate-200 text-slate-800 text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer transition"
            >
              <Download className="w-3 h-3" />
              <span>Unduh PNG</span>
            </button>
          </div>
        ))}
      </div>

      {/* Ready-to-use Manifest & HTML Link Snippets */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-1">
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="font-display font-black text-xs text-slate-800 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-amber-500" />
              <span>Potongan Konfigurasi manifest.json</span>
            </span>
            <button
              type="button"
              onClick={() => void handleCopySnippet('manifest', manifestSnippet)}
              className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
            >
              {copiedKey === 'manifest' ? (
                <Check className="w-3 h-3 text-emerald-600" />
              ) : (
                <Copy className="w-3 h-3" />
              )}
              <span>{copiedKey === 'manifest' ? 'Tersalin' : 'Salin'}</span>
            </button>
          </div>
          <pre
            data-theme-preview="true"
            className="p-3.5 rounded-2xl bg-slate-950 text-cyan-200 border border-slate-800 text-[11px] font-mono leading-relaxed overflow-x-auto max-h-52"
          >
            {manifestSnippet}
          </pre>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="font-display font-black text-xs text-slate-800 flex items-center gap-1.5">
              <FileCode2 className="w-3.5 h-3.5 text-cyan-600" />
              <span>Tag HTML &lt;link rel=&quot;icon&quot;&gt; &amp; apple-touch-icon</span>
            </span>
            <button
              type="button"
              onClick={() => void handleCopySnippet('links', PWA_HTML_LINKS_SNIPPET)}
              className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
            >
              {copiedKey === 'links' ? (
                <Check className="w-3 h-3 text-emerald-600" />
              ) : (
                <Copy className="w-3 h-3" />
              )}
              <span>{copiedKey === 'links' ? 'Tersalin' : 'Salin'}</span>
            </button>
          </div>
          <pre
            data-theme-preview="true"
            className="p-3.5 rounded-2xl bg-slate-950 text-amber-200 border border-slate-800 text-[11px] font-mono leading-relaxed overflow-x-auto max-h-52"
          >
            {PWA_HTML_LINKS_SNIPPET}
          </pre>
        </div>
      </div>
    </div>
  );
};
