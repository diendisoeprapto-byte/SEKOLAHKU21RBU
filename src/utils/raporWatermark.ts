import type jsPDF from 'jspdf';
import { LOGO_SEKOLAH_DEFAULT } from '../data/defaultData';
import {
  getPdfImageFormat,
  removeExteriorBlackBackground,
  resolveAbsoluteAssetUrl,
} from './pdfImageHelper';

export type RaporWatermarkMode = 'warna' | 'grayscale' | 'none';

export const RAPOR_WATERMARK_MODE_KEY = 'serbu21_rapor_watermark_mode';
export const RAPOR_WATERMARK_CUSTOM_IMG_KEY = 'serbu21_rapor_watermark_custom_img';
export const RAPOR_WATERMARK_CHANGED_EVENT = 'serbu21-rapor-watermark-changed';
export const RAPOR_TEMPLATE_PREFIX = 'serbu21_rapor_template_';
export const RAPOR_TEMPLATE_UPDATED_EVENT = 'serbu21-rapor-template-updated';

export interface RaporTemplateSettings {
  paperSize: 'A4' | 'F4';
  withKop: boolean;
  printMode: 'keduanya' | 'ringkasan' | 'rapor';
  watermarkMode: RaporWatermarkMode;
  customWatermarkUrl?: string;
  reportDate: string | null;
  updatedAt?: string;
}

export function getRaporTemplateStorageKey(termSeg?: string): string {
  const clean = String(termSeg || 'default').replace(/[^a-zA-Z0-9_-]/g, '_');
  return `${RAPOR_TEMPLATE_PREFIX}${clean}`;
}

export function getStoredRaporTemplateSettings(termSeg?: string): RaporTemplateSettings {
  const fallback: RaporTemplateSettings = {
    paperSize: 'A4',
    withKop: false,
    printMode: 'keduanya',
    watermarkMode: getStoredRaporWatermarkMode(),
    customWatermarkUrl: getStoredCustomRaporWatermarkUrl(),
    reportDate: null,
  };
  if (typeof window === 'undefined') return fallback;
  try {
    const raw =
      (termSeg ? window.localStorage.getItem(getRaporTemplateStorageKey(termSeg)) : null) ||
      window.localStorage.getItem(getRaporTemplateStorageKey('default'));
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<RaporTemplateSettings>;
    return {
      paperSize: parsed.paperSize === 'F4' ? 'F4' : 'A4',
      withKop: Boolean(parsed.withKop),
      printMode:
        parsed.printMode === 'ringkasan' || parsed.printMode === 'rapor'
          ? parsed.printMode
          : 'keduanya',
      watermarkMode:
        parsed.watermarkMode === 'grayscale' || parsed.watermarkMode === 'none'
          ? parsed.watermarkMode
          : getStoredRaporWatermarkMode(),
      customWatermarkUrl:
        typeof parsed.customWatermarkUrl === 'string'
          ? parsed.customWatermarkUrl
          : getStoredCustomRaporWatermarkUrl(),
      reportDate: parsed.reportDate ?? null,
      updatedAt: parsed.updatedAt,
    };
  } catch {
    return fallback;
  }
}

export function saveStoredRaporTemplateSettings(
  settings: Partial<RaporTemplateSettings>,
  termSeg?: string
): RaporTemplateSettings {
  const current = getStoredRaporTemplateSettings(termSeg);
  const next: RaporTemplateSettings = {
    ...current,
    ...settings,
    paperSize: settings.paperSize === 'F4' ? 'F4' : settings.paperSize === 'A4' ? 'A4' : current.paperSize,
    withKop: typeof settings.withKop === 'boolean' ? settings.withKop : current.withKop,
    printMode:
      settings.printMode === 'ringkasan' ||
      settings.printMode === 'rapor' ||
      settings.printMode === 'keduanya'
        ? settings.printMode
        : current.printMode,
    updatedAt: new Date().toISOString(),
  };
  if (typeof window !== 'undefined') {
    try {
      const serialized = JSON.stringify(next);
      window.localStorage.setItem(getRaporTemplateStorageKey(termSeg), serialized);
      window.localStorage.setItem(getRaporTemplateStorageKey('default'), serialized);
      window.dispatchEvent(new CustomEvent(RAPOR_TEMPLATE_UPDATED_EVENT, { detail: next }));
    } catch {
      // ignore quota error
    }
  }
  return next;
}

export function getStoredRaporWatermarkMode(): RaporWatermarkMode {
  if (typeof window === 'undefined') return 'warna';
  try {
    const raw = window.localStorage.getItem(RAPOR_WATERMARK_MODE_KEY);
    if (raw === 'warna' || raw === 'grayscale' || raw === 'none') {
      return raw;
    }
  } catch {
    // ignore storage errors
  }
  return 'warna';
}

export function setStoredRaporWatermarkMode(mode: RaporWatermarkMode): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(RAPOR_WATERMARK_MODE_KEY, mode);
    window.dispatchEvent(new CustomEvent(RAPOR_WATERMARK_CHANGED_EVENT));
  } catch {
    // ignore storage errors
  }
}

export function getStoredCustomRaporWatermarkUrl(): string {
  if (typeof window === 'undefined') return '';
  try {
    return (window.localStorage.getItem(RAPOR_WATERMARK_CUSTOM_IMG_KEY) || '').trim();
  } catch {
    return '';
  }
}

export function setStoredCustomRaporWatermarkUrl(dataUrl: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (dataUrl && dataUrl.trim()) {
      window.localStorage.setItem(RAPOR_WATERMARK_CUSTOM_IMG_KEY, dataUrl.trim());
    } else {
      window.localStorage.removeItem(RAPOR_WATERMARK_CUSTOM_IMG_KEY);
    }
    window.dispatchEvent(new CustomEvent(RAPOR_WATERMARK_CHANGED_EVENT));
  } catch {
    // ignore storage errors
  }
}

export function resolveEffectiveWatermarkUrl(
  profileLogoUrl?: string,
  customOverrideUrl?: string
): string {
  const custom = (customOverrideUrl ?? getStoredCustomRaporWatermarkUrl()).trim();
  if (custom) return custom;
  const profileUrl = (profileLogoUrl || '').trim();
  if (profileUrl) return profileUrl;
  return LOGO_SEKOLAH_DEFAULT;
}

export function getWatermarkSizeMm(paperSize: 'A4' | 'F4'): number {
  return paperSize === 'F4' ? 102 : 95;
}

const loadWatermarkHtmlImage = (
  src: string,
  timeoutMs = 3500
): Promise<HTMLImageElement | null> => {
  if (typeof window === 'undefined' || typeof Image === 'undefined') {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const timer = window.setTimeout(() => resolve(null), timeoutMs);
    img.onload = () => {
      window.clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      resolve(null);
    };
    img.src = src;
  });
};

export async function compressWatermarkImageFile(file: File): Promise<string> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    throw new Error('Lingkungan browser tidak tersedia.');
  }

  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Gagal membaca berkas gambar watermark.'));
    reader.readAsDataURL(file);
  });

  if (!rawDataUrl) {
    throw new Error('Berkas gambar watermark kosong.');
  }

  // Jika SVG, langsung simpan apabila ukurannya ringkas
  if (rawDataUrl.startsWith('data:image/svg+xml') && rawDataUrl.length <= 280000) {
    return rawDataUrl;
  }

  const img = await loadWatermarkHtmlImage(rawDataUrl, 4000);
  if (!img) {
    throw new Error('Format gambar watermark tidak dapat dimuat.');
  }

  const natW = img.naturalWidth || img.width || 400;
  const natH = img.naturalHeight || img.height || 400;
  const maxDim = 460;
  const scale = Math.min(1, maxDim / Math.max(natW, natH));
  const w = Math.max(1, Math.round(natW * scale));
  const h = Math.max(1, Math.round(natH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Kanvas gambar tidak tersedia.');
  }

  ctx.clearRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);

  try {
    const imageData = ctx.getImageData(0, 0, w, h);
    removeExteriorBlackBackground(imageData);
    ctx.putImageData(imageData, 0, 0);
  } catch {
    // ignore pixel scan issues
  }

  const pngDataUrl = canvas.toDataURL('image/png');
  if (pngDataUrl.length <= 360000) {
    return pngDataUrl;
  }

  // Fallback kompresi JPEG berlatar putih jika PNG terlalu besar untuk localStorage
  const jpgCanvas = document.createElement('canvas');
  jpgCanvas.width = w;
  jpgCanvas.height = h;
  const jpgCtx = jpgCanvas.getContext('2d');
  if (!jpgCtx) return pngDataUrl;
  jpgCtx.fillStyle = '#ffffff';
  jpgCtx.fillRect(0, 0, w, h);
  jpgCtx.drawImage(canvas, 0, 0);
  return jpgCanvas.toDataURL('image/jpeg', 0.85);
}

/**
 * Merender gambar watermark yang sudah di-preblend ke atas putih (#ffffff)
 * dengan opacity lembut (9% berwarna pastel / 8% grayscale) sebagai JPEG bersih
 * sehingga 100% kompatibel dengan seluruh PDF viewer tanpa kotak hitam alpha.
 */
export async function loadWatermarkDataUrlForPdf(
  url: string | undefined,
  mode: RaporWatermarkMode
): Promise<string | null> {
  if (mode === 'none') return null;
  if (typeof window === 'undefined' || typeof document === 'undefined') return null;

  const candidates = [
    resolveAbsoluteAssetUrl(url),
    resolveAbsoluteAssetUrl(LOGO_SEKOLAH_DEFAULT),
  ].filter(Boolean);

  let loadedImg: HTMLImageElement | null = null;
  let loadedSrc = '';
  for (const src of candidates) {
    const img = await loadWatermarkHtmlImage(src);
    if (img) {
      loadedImg = img;
      loadedSrc = src;
      break;
    }
  }

  if (!loadedImg) return null;

  try {
    const natW = loadedImg.naturalWidth || loadedImg.width || 300;
    const natH = loadedImg.naturalHeight || loadedImg.height || 300;
    const boxSize = 520;
    const scale = Math.min(boxSize / natW, boxSize / natH);
    const drawW = Math.max(1, Math.round(natW * scale));
    const drawH = Math.max(1, Math.round(natH * scale));
    const offsetX = Math.round((boxSize - drawW) / 2);
    const offsetY = Math.round((boxSize - drawH) / 2);

    const canvas = document.createElement('canvas');
    canvas.width = boxSize;
    canvas.height = boxSize;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.clearRect(0, 0, boxSize, boxSize);
    ctx.drawImage(loadedImg, offsetX, offsetY, drawW, drawH);

    const imageData = ctx.getImageData(0, 0, boxSize, boxSize);
    if (!loadedSrc.startsWith('data:image/svg+xml')) {
      removeExteriorBlackBackground(imageData);
    }

    const pixels = imageData.data;
    const targetOpacity = mode === 'grayscale' ? 0.08 : 0.09;

    for (let i = 0; i < pixels.length; i += 4) {
      const srcAlpha = pixels[i + 3] / 255;
      if (srcAlpha <= 0.01) {
        pixels[i] = 255;
        pixels[i + 1] = 255;
        pixels[i + 2] = 255;
        pixels[i + 3] = 255;
        continue;
      }

      let r = pixels[i];
      let g = pixels[i + 1];
      let b = pixels[i + 2];

      if (mode === 'grayscale') {
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        const contrasted = Math.max(0, Math.min(255, 128 + (lum - 128) * 0.95));
        r = contrasted;
        g = contrasted;
        b = contrasted;
      } else {
        // Pastel lembut (sedikit menurunkan saturasi ke 88%)
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        r = lum + (r - lum) * 0.88;
        g = lum + (g - lum) * 0.88;
        b = lum + (b - lum) * 0.88;
      }

      const effAlpha = srcAlpha * targetOpacity;
      const inv = 1 - effAlpha;
      pixels[i] = Math.round(r * effAlpha + 255 * inv);
      pixels[i + 1] = Math.round(g * effAlpha + 255 * inv);
      pixels[i + 2] = Math.round(b * effAlpha + 255 * inv);
      pixels[i + 3] = 255;
    }

    ctx.putImageData(imageData, 0, 0);
    return canvas.toDataURL('image/jpeg', 0.92);
  } catch {
    return null;
  }
}

export function drawPdfCenteredWatermark(
  docPdf: jsPDF,
  watermarkDataUrl: string | null | undefined,
  paperSize: 'A4' | 'F4'
): void {
  if (!watermarkDataUrl) return;
  const pageW = docPdf.internal.pageSize.getWidth();
  const pageH = docPdf.internal.pageSize.getHeight();
  const dim = getWatermarkSizeMm(paperSize);
  const x = (pageW - dim) / 2;
  const y = (pageH - dim) / 2;
  docPdf.addImage(
    watermarkDataUrl,
    getPdfImageFormat(watermarkDataUrl),
    x,
    y,
    dim,
    dim
  );
}
