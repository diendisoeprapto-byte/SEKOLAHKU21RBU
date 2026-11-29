export interface GeneratedPwaIconAsset {
  id: 'icon-192' | 'icon-512' | 'icon-512-maskable' | 'apple-touch-180';
  filename: string;
  size: number;
  purpose: 'any' | 'maskable' | 'apple-touch-icon';
  label: string;
  dataUrl: string;
  blob: Blob | null;
}

export type PwaIconSourceMode = 'serbu_official' | 'active_theme' | 'custom_image';

export interface PwaIconRenderOptions {
  mode?: PwaIconSourceMode;
  primaryColor?: string;
  secondaryColor?: string;
  accentColor?: string;
  wallpaperUrl?: string;
  customImageUrl?: string;
}

export const CUSTOM_PWA_ICON_STORAGE_KEY = 'serbu21_custom_pwa_icon_v1';

export const SERBU21_ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
  <defs>
    <linearGradient id="serbuNavyBg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#07112B" />
      <stop offset="52%" stop-color="#0F2352" />
      <stop offset="100%" stop-color="#081433" />
    </linearGradient>
    <radialGradient id="auroraCyanGlow" cx="0.28" cy="0.22" r="0.65">
      <stop offset="0%" stop-color="#22D3EE" stop-opacity="0.48" />
      <stop offset="55%" stop-color="#06B6D4" stop-opacity="0.14" />
      <stop offset="100%" stop-color="#06B6D4" stop-opacity="0" />
    </radialGradient>
    <radialGradient id="goldAuroraGlow" cx="0.78" cy="0.78" r="0.58">
      <stop offset="0%" stop-color="#FACC15" stop-opacity="0.34" />
      <stop offset="60%" stop-color="#F59E0B" stop-opacity="0.08" />
      <stop offset="100%" stop-color="#F59E0B" stop-opacity="0" />
    </radialGradient>
    <linearGradient id="goldShimmer" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#FEF08A" />
      <stop offset="50%" stop-color="#FACC15" />
      <stop offset="100%" stop-color="#D97706" />
    </linearGradient>
    <linearGradient id="cyanLetter" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#E0F2FE" />
      <stop offset="45%" stop-color="#67E8F9" />
      <stop offset="100%" stop-color="#06B6D4" />
    </linearGradient>
    <linearGradient id="bookPages" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#F8FAFC" />
      <stop offset="100%" stop-color="#CBD5E1" />
    </linearGradient>
  </defs>
  <rect width="512" height="512" rx="96" fill="url(#serbuNavyBg)" />
  <rect width="512" height="512" rx="96" fill="url(#auroraCyanGlow)" />
  <rect width="512" height="512" rx="96" fill="url(#goldAuroraGlow)" />
  <path d="M56 178 Q185 112 310 156 T456 132" fill="none" stroke="#22D3EE" stroke-opacity="0.28" stroke-width="6" stroke-linecap="round" />
  <path d="M64 368 Q200 418 330 374 T452 388" fill="none" stroke="#FACC15" stroke-opacity="0.24" stroke-width="4" stroke-linecap="round" />
  <circle cx="256" cy="256" r="164" fill="#0B193E" fill-opacity="0.65" stroke="url(#goldShimmer)" stroke-width="4" stroke-opacity="0.72" />
  <circle cx="256" cy="256" r="150" fill="none" stroke="#22D3EE" stroke-width="1.5" stroke-opacity="0.38" stroke-dasharray="8 8" />
  <g transform="translate(256 306)">
    <path d="M-108 -18 Q-54 -40 0 -14 Q54 -40 108 -18 L114 48 Q58 26 0 52 Q-58 26 -114 48 Z" fill="url(#goldShimmer)" opacity="0.95" />
    <path d="M-98 -24 Q-48 -46 -3 -18 L-3 42 Q-48 18 -102 38 Z" fill="url(#bookPages)" />
    <path d="M98 -24 Q48 -46 3 -18 L3 42 Q48 18 102 38 Z" fill="url(#bookPages)" />
    <line x1="0" y1="-18" x2="0" y2="46" stroke="#0F2352" stroke-width="4" stroke-linecap="round" />
  </g>
  <text x="256" y="260" text-anchor="middle" font-family="Nunito, Arial, sans-serif" font-size="146" font-weight="900" fill="url(#cyanLetter)" stroke="#FACC15" stroke-width="3">S</text>
  <g transform="translate(256 376)">
    <rect x="-44" y="-20" width="88" height="38" rx="19" fill="url(#goldShimmer)" stroke="#07112B" stroke-width="3" />
    <text x="0" y="7" text-anchor="middle" font-family="Nunito, Arial, sans-serif" font-size="24" font-weight="900" fill="#07112B" letter-spacing="1.5">21</text>
  </g>
</svg>`;

export function buildManifestSnippet(themeColor = '#0F2352'): string {
  return `{
  "id": "/",
  "name": "SERBU 21 — SDN Rawa Badak Utara 21",
  "short_name": "SERBU 21",
  "description": "Sistem Edukasi, Rapor, dan Basis Data Utama SDN Rawa Badak Utara 21.",
  "start_url": "/",
  "scope": "/",
  "display": "standalone",
  "theme_color": "${themeColor}",
  "background_color": "#07112B",
  "icons": [
    { "src": "/serbu21-icon-192-v571.png", "sizes": "192x192", "type": "image/png", "purpose": "any" },
    { "src": "/serbu21-icon-512-v571.png", "sizes": "512x512", "type": "image/png", "purpose": "any" },
    { "src": "/serbu21-icon-maskable-512-v571.png", "sizes": "512x512", "type": "image/png", "purpose": "maskable" }
  ]
}`;
}

export const PWA_MANIFEST_SNIPPET = buildManifestSnippet('#0F2352');

export const PWA_HTML_LINKS_SNIPPET = `<link rel="manifest" href="/manifest.json?v=5.7.1" />
<link rel="icon" href="/favicon.ico?v=5.7.1" sizes="any" />
<link rel="icon" type="image/svg+xml" href="/serbu21-icon-v571.svg" />
<link rel="icon" type="image/png" sizes="192x192" href="/serbu21-icon-192-v571.png" />
<link rel="apple-touch-icon" sizes="180x180" href="/serbu21-apple-180-v571.png" />
<meta name="theme-color" content="#0F2352" />`;

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function loadImageAsync(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    if (!src) {
      resolve(null);
      return;
    }
    const img = new Image();
    if (/^https?:/i.test(src)) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '').trim();
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
      return `rgba(${r}, ${g}, ${b}, ${alpha})`;
    }
  }
  return `rgba(34, 211, 238, ${alpha})`;
}

async function renderSerbu21IconOnCanvas(
  size: number,
  maskable: boolean,
  options?: PwaIconRenderOptions
): Promise<HTMLCanvasElement> {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const mode = options?.mode || 'serbu_official';
  const useThemeColors = mode === 'active_theme';
  const primary = useThemeColors && options?.primaryColor ? options.primaryColor : '#0F2352';
  const secondary = useThemeColors && options?.secondaryColor ? options.secondaryColor : '#22D3EE';
  const accent = useThemeColors && options?.accentColor ? options.accentColor : '#FACC15';

  const s = size / 512;
  ctx.save();

  if (!maskable) {
    drawRoundedRectPath(ctx, 0, 0, size, size, 96 * s);
    ctx.clip();
  }

  // Background Base
  const bgGrad = ctx.createLinearGradient(0, 0, size, size);
  if (useThemeColors) {
    bgGrad.addColorStop(0, '#07112B');
    bgGrad.addColorStop(0.55, primary);
    bgGrad.addColorStop(1, '#081433');
  } else {
    bgGrad.addColorStop(0, '#07112B');
    bgGrad.addColorStop(0.52, '#0F2352');
    bgGrad.addColorStop(1, '#081433');
  }
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, size, size);

  // If custom_image mode with uploaded image
  if (mode === 'custom_image' && options?.customImageUrl) {
    const customImg = await loadImageAsync(options.customImageUrl);
    if (customImg) {
      const pad = maskable ? size * 0.14 : size * 0.08;
      const box = size - pad * 2;
      ctx.save();
      drawRoundedRectPath(ctx, pad, pad, box, box, maskable ? box * 0.22 : box * 0.18);
      ctx.clip();
      const ratio = Math.min(box / customImg.width, box / customImg.height);
      const drawW = customImg.width * ratio;
      const drawH = customImg.height * ratio;
      ctx.drawImage(customImg, (size - drawW) / 2, (size - drawH) / 2, drawW, drawH);
      ctx.restore();
      ctx.restore();
      return canvas;
    }
  }

  // Optional subtle wallpaper texture backdrop when following active theme
  if (useThemeColors && options?.wallpaperUrl) {
    const wallImg = await loadImageAsync(options.wallpaperUrl);
    if (wallImg) {
      ctx.save();
      ctx.globalAlpha = 0.28;
      const ratio = Math.max(size / wallImg.width, size / wallImg.height);
      const drawW = wallImg.width * ratio;
      const drawH = wallImg.height * ratio;
      ctx.drawImage(wallImg, (size - drawW) / 2, (size - drawH) / 2, drawW, drawH);
      ctx.restore();
    }
  }

  // Aurora Glow
  const cyanGlow = ctx.createRadialGradient(
    size * 0.28,
    size * 0.22,
    size * 0.02,
    size * 0.28,
    size * 0.22,
    size * 0.65
  );
  cyanGlow.addColorStop(0, hexToRgba(secondary, 0.5));
  cyanGlow.addColorStop(0.55, hexToRgba(secondary, 0.14));
  cyanGlow.addColorStop(1, hexToRgba(secondary, 0));
  ctx.fillStyle = cyanGlow;
  ctx.fillRect(0, 0, size, size);

  // Accent Glow
  const goldGlow = ctx.createRadialGradient(
    size * 0.78,
    size * 0.78,
    size * 0.02,
    size * 0.78,
    size * 0.78,
    size * 0.58
  );
  goldGlow.addColorStop(0, hexToRgba(accent, 0.36));
  goldGlow.addColorStop(0.6, hexToRgba(accent, 0.08));
  goldGlow.addColorStop(1, hexToRgba(accent, 0));
  ctx.fillStyle = goldGlow;
  ctx.fillRect(0, 0, size, size);

  // Safe margin scaling for maskable icons
  const contentScale = maskable ? 0.84 : 1;
  ctx.translate(size / 2, size / 2);
  ctx.scale(contentScale * s, contentScale * s);
  ctx.translate(-256, -256);

  // Aurora Wave Arcs
  ctx.strokeStyle = hexToRgba(secondary, 0.32);
  ctx.lineWidth = 6;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(56, 178);
  ctx.quadraticCurveTo(185, 112, 310, 156);
  ctx.quadraticCurveTo(385, 178, 456, 132);
  ctx.stroke();

  ctx.strokeStyle = hexToRgba(accent, 0.28);
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(64, 368);
  ctx.quadraticCurveTo(200, 418, 330, 374);
  ctx.quadraticCurveTo(395, 354, 452, 388);
  ctx.stroke();

  // Accent & Aurora Emblem Rings
  const goldRing = ctx.createLinearGradient(92, 92, 420, 420);
  goldRing.addColorStop(0, '#FEF08A');
  goldRing.addColorStop(0.5, accent);
  goldRing.addColorStop(1, '#D97706');

  ctx.fillStyle = 'rgba(11, 25, 62, 0.68)';
  ctx.beginPath();
  ctx.arc(256, 256, 164, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = goldRing;
  ctx.lineWidth = 4;
  ctx.stroke();

  ctx.save();
  ctx.setLineDash([8, 8]);
  ctx.strokeStyle = hexToRgba(secondary, 0.42);
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(256, 256, 150, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // Open Book Motif
  ctx.save();
  ctx.translate(256, 306);
  ctx.fillStyle = goldRing;
  ctx.beginPath();
  ctx.moveTo(-108, -18);
  ctx.quadraticCurveTo(-54, -40, 0, -14);
  ctx.quadraticCurveTo(54, -40, 108, -18);
  ctx.lineTo(114, 48);
  ctx.quadraticCurveTo(58, 26, 0, 52);
  ctx.quadraticCurveTo(-58, 26, -114, 48);
  ctx.closePath();
  ctx.fill();

  const pagesGrad = ctx.createLinearGradient(0, -40, 0, 48);
  pagesGrad.addColorStop(0, '#F8FAFC');
  pagesGrad.addColorStop(1, '#CBD5E1');
  ctx.fillStyle = pagesGrad;
  ctx.beginPath();
  ctx.moveTo(-98, -24);
  ctx.quadraticCurveTo(-48, -46, -3, -18);
  ctx.lineTo(-3, 42);
  ctx.quadraticCurveTo(-48, 18, -102, 38);
  ctx.closePath();
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(98, -24);
  ctx.quadraticCurveTo(48, -46, 3, -18);
  ctx.lineTo(3, 42);
  ctx.quadraticCurveTo(48, 18, 102, 38);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = '#0F2352';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(0, -18);
  ctx.lineTo(0, 46);
  ctx.stroke();
  ctx.restore();

  // Glowing "S" Letter Monogram
  ctx.save();
  ctx.shadowColor = hexToRgba(secondary, 0.85);
  ctx.shadowBlur = 18;
  const letterGrad = ctx.createLinearGradient(196, 136, 316, 272);
  letterGrad.addColorStop(0, '#E0F2FE');
  letterGrad.addColorStop(0.45, useThemeColors ? secondary : '#67E8F9');
  letterGrad.addColorStop(1, useThemeColors ? primary : '#06B6D4');
  ctx.fillStyle = letterGrad;
  ctx.strokeStyle = accent;
  ctx.lineWidth = 3;
  ctx.font = '900 146px Nunito, "Plus Jakarta Sans", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText('S', 256, 260);
  ctx.strokeText('S', 256, 260);
  ctx.restore();

  // Accent Badge "21"
  ctx.save();
  ctx.translate(256, 376);
  drawRoundedRectPath(ctx, -44, -20, 88, 38, 19);
  ctx.fillStyle = goldRing;
  ctx.fill();
  ctx.strokeStyle = '#07112B';
  ctx.lineWidth = 3;
  ctx.stroke();

  ctx.fillStyle = '#07112B';
  ctx.font = '900 24px Nunito, Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('21', 0, -0.5);
  ctx.restore();

  // Corner Sparkles
  ctx.fillStyle = useThemeColors ? secondary : '#67E8F9';
  ctx.beginPath();
  ctx.arc(136, 148, 4.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.arc(376, 144, 3.5, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
  return canvas;
}

function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), 'image/png');
  });
}

export async function generatePwaIcons(
  options?: PwaIconRenderOptions
): Promise<GeneratedPwaIconAsset[]> {
  if (typeof document === 'undefined') return [];

  const specs: Array<{
    id: GeneratedPwaIconAsset['id'];
    filename: string;
    size: number;
    maskable: boolean;
    purpose: GeneratedPwaIconAsset['purpose'];
    label: string;
  }> = [
    {
      id: 'icon-192',
      filename: 'icon-192x192.png',
      size: 192,
      maskable: false,
      purpose: 'any',
      label: 'Ikon Standar Android / Chrome (192x192)',
    },
    {
      id: 'icon-512',
      filename: 'icon-512x512.png',
      size: 512,
      maskable: false,
      purpose: 'any',
      label: 'Ikon Splash & Desktop PWA (512x512)',
    },
    {
      id: 'icon-512-maskable',
      filename: 'icon-512x512-maskable.png',
      size: 512,
      maskable: true,
      purpose: 'maskable',
      label: 'Ikon Maskable Safe-Zone (512x512)',
    },
    {
      id: 'apple-touch-180',
      filename: 'apple-touch-icon-180x180.png',
      size: 180,
      maskable: true,
      purpose: 'apple-touch-icon',
      label: 'Ikon iOS Safari / Apple Touch (180x180)',
    },
  ];

  const assets: GeneratedPwaIconAsset[] = [];
  for (const spec of specs) {
    const canvas = await renderSerbu21IconOnCanvas(spec.size, spec.maskable, options);
    const dataUrl = canvas.toDataURL('image/png');
    const blob = await canvasToBlob(canvas);
    assets.push({
      id: spec.id,
      filename: spec.filename,
      size: spec.size,
      purpose: spec.purpose,
      label: spec.label,
      dataUrl,
      blob,
    });
  }
  return assets;
}

let activeDynamicManifestBlobUrl: string | null = null;

export function applyCustomPwaIconsToDocument(
  icon192DataUrl: string,
  appleTouchDataUrl?: string,
  themeColor = '#0F2352',
  options?: {
    mode?: PwaIconSourceMode;
    icon512DataUrl?: string;
    maskable512DataUrl?: string;
  }
): void {
  if (typeof document === 'undefined') return;
  try {
    const faviconLinks = document.querySelectorAll('link[rel="icon"]');
    faviconLinks.forEach((el) => {
      const linkEl = el as HTMLLinkElement;
      if (!linkEl.dataset.origHref) {
        linkEl.dataset.origHref = linkEl.getAttribute('href') || '';
        linkEl.dataset.origType = linkEl.getAttribute('type') || '';
        linkEl.dataset.origSizes = linkEl.getAttribute('sizes') || '';
      }
      linkEl.setAttribute('href', icon192DataUrl);
      linkEl.setAttribute('type', 'image/png');
      linkEl.removeAttribute('sizes');
    });
    const appleLink = document.querySelector('link[rel="apple-touch-icon"]');
    if (appleLink) {
      appleLink.setAttribute('href', appleTouchDataUrl || icon192DataUrl);
    }
    const themeMeta = document.querySelector('meta[name="theme-color"]');
    if (themeMeta) {
      themeMeta.setAttribute('content', themeColor);
    }

    const manifestLink = document.querySelector('link[rel="manifest"]');
    const isAndroid = typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent);
    const mode = options?.mode || 'serbu_official';
    if (manifestLink) {
      if (activeDynamicManifestBlobUrl) {
        URL.revokeObjectURL(activeDynamicManifestBlobUrl);
        activeDynamicManifestBlobUrl = null;
      }
      if (mode !== 'serbu_official' && !isAndroid && options?.icon512DataUrl && typeof window !== 'undefined') {
        const origin = window.location.origin;
        const dynamicManifest = {
          id: '/',
          name: 'SERBU 21 — SDN Rawa Badak Utara 21',
          short_name: 'SERBU 21',
          description:
            'Sistem Edukasi, Rapor, dan Basis Data Utama SDN Rawa Badak Utara 21 (Kurikulum Merdeka, e-Rapor, Absensi, CBT, dan 7 Kebiasaan).',
          start_url: `${origin}/`,
          scope: `${origin}/`,
          display: 'standalone',
          orientation: 'any',
          lang: 'id',
          theme_color: themeColor,
          background_color: '#07112B',
          icons: [
            {
              src: icon192DataUrl,
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: options.icon512DataUrl,
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: options.maskable512DataUrl || options.icon512DataUrl,
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        };
        const blob = new Blob([JSON.stringify(dynamicManifest)], {
          type: 'application/manifest+json',
        });
        activeDynamicManifestBlobUrl = URL.createObjectURL(blob);
        manifestLink.setAttribute('href', activeDynamicManifestBlobUrl);
      } else {
        manifestLink.setAttribute('href', '/manifest.json?v=5.7.1');
      }
    }
  } catch {
    // ignore DOM errors
  }
}

export function saveAndApplyCustomPwaIconPrefs(payload: {
  mode: PwaIconSourceMode;
  icon192DataUrl: string;
  icon512DataUrl?: string;
  maskable512DataUrl?: string;
  appleTouchDataUrl: string;
  themeColor: string;
}): void {
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(CUSTOM_PWA_ICON_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // ignore storage quota errors
    }
  }
  applyCustomPwaIconsToDocument(
    payload.icon192DataUrl,
    payload.appleTouchDataUrl,
    payload.themeColor,
    {
      mode: payload.mode,
      icon512DataUrl: payload.icon512DataUrl,
      maskable512DataUrl: payload.maskable512DataUrl,
    }
  );
}

export function restoreSavedCustomPwaIcon(): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const raw = window.localStorage.getItem(CUSTOM_PWA_ICON_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (parsed?.icon192DataUrl) {
      applyCustomPwaIconsToDocument(
        parsed.icon192DataUrl,
        parsed.appleTouchDataUrl || parsed.icon192DataUrl,
        parsed.themeColor || '#0F2352',
        {
          mode: parsed.mode || 'serbu_official',
          icon512DataUrl: parsed.icon512DataUrl,
          maskable512DataUrl: parsed.maskable512DataUrl,
        }
      );
    }
  } catch {
    // ignore parse errors
  }
}

export function resetCustomPwaIconToDefault(): void {
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.removeItem(CUSTOM_PWA_ICON_STORAGE_KEY);
    } catch {
      // ignore
    }
  }
  if (typeof document !== 'undefined') {
    if (activeDynamicManifestBlobUrl) {
      URL.revokeObjectURL(activeDynamicManifestBlobUrl);
      activeDynamicManifestBlobUrl = null;
    }
    const manifestLink = document.querySelector('link[rel="manifest"]');
    if (manifestLink) manifestLink.setAttribute('href', '/manifest.json?v=5.7.1');
    const faviconLinks = document.querySelectorAll('link[rel="icon"]');
    faviconLinks.forEach((el) => {
      const linkEl = el as HTMLLinkElement;
      if (linkEl.dataset.origHref) {
        linkEl.setAttribute('href', linkEl.dataset.origHref);
        if (linkEl.dataset.origType) {
          linkEl.setAttribute('type', linkEl.dataset.origType);
        } else {
          linkEl.removeAttribute('type');
        }
        if (linkEl.dataset.origSizes) {
          linkEl.setAttribute('sizes', linkEl.dataset.origSizes);
        } else {
          linkEl.removeAttribute('sizes');
        }
      }
    });
    const appleLink = document.querySelector('link[rel="apple-touch-icon"]');
    if (appleLink) appleLink.setAttribute('href', '/serbu21-apple-180-v571.png');
    const themeMeta = document.querySelector('meta[name="theme-color"]');
    if (themeMeta) themeMeta.setAttribute('content', '#0F2352');
  }
}

export function downloadPwaIconAsset(asset: GeneratedPwaIconAsset): void {
  if (typeof document === 'undefined') return;
  const link = document.createElement('a');
  if (asset.blob) {
    const url = URL.createObjectURL(asset.blob);
    link.href = url;
    link.download = asset.filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } else {
    link.href = asset.dataUrl;
    link.download = asset.filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }
}

export function downloadPwaSvgIcon(): void {
  if (typeof document === 'undefined') return;
  const blob = new Blob([SERBU21_ICON_SVG], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'icon-serbu21.svg';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
