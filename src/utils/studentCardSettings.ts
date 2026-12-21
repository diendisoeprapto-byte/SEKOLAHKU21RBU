import { doc, getDoc, setDoc } from 'firebase/firestore';
import { SchoolProfile } from '../types';
import {
  db,
  formatFirebaseTechnicalError,
  isFirestoreQuotaPaused,
  isQuotaExhaustedError,
  markFirestoreQuotaPaused,
  resolveTenantNpsn,
  sanitizeForFirestore,
  withFirestoreWriteTimeout,
} from './firebase';

export const STUDENT_CARD_SETTING_DOC_ID = 'student_card_assets';
export const MAX_CARD_ASSET_FILE_BYTES = 1024 * 1024; // 1 MB max upload per image
const MAX_FIRESTORE_DOC_BYTES = 900 * 1024; // Aman di bawah batas 1 MiB Firestore

export interface StudentCardAssets {
  logoUrl: string;
  signatureUrl: string;
  stampUrl: string;
  stampSize: number; // persen (50 - 180)
  stampOpacity: number; // persen (15 - 100)
  stampOffsetX: number; // px (-60 - 60)
  stampOffsetY: number; // px (-40 - 40)
  headmasterName: string;
  headmasterNip: string;
  updatedAt?: string;
  updatedBy?: string;
}

export const DEFAULT_STAMP_TRANSFORM = {
  stampSize: 105,
  stampOpacity: 82,
  stampOffsetX: -22,
  stampOffsetY: 2,
};

function getLocalCacheKey(npsn?: string | null): string {
  return `serbu21_student_card_assets_${resolveTenantNpsn(npsn)}`;
}

export function buildDefaultStudentCardAssets(profile?: SchoolProfile | null): StudentCardAssets {
  return {
    logoUrl: profile?.logoSekolahUrl || '',
    signatureUrl: '',
    stampUrl: '',
    stampSize: DEFAULT_STAMP_TRANSFORM.stampSize,
    stampOpacity: DEFAULT_STAMP_TRANSFORM.stampOpacity,
    stampOffsetX: DEFAULT_STAMP_TRANSFORM.stampOffsetX,
    stampOffsetY: DEFAULT_STAMP_TRANSFORM.stampOffsetY,
    headmasterName: profile?.kepalaSekolah?.nama?.trim() || 'Darti Isyanti, M.Pd.',
    headmasterNip: profile?.kepalaSekolah?.nip?.trim() || '197710102017082001',
  };
}

export function normalizeStudentCardAssets(
  raw: Partial<StudentCardAssets> | null | undefined,
  profile?: SchoolProfile | null
): StudentCardAssets {
  const defaults = buildDefaultStudentCardAssets(profile);
  const clampNum = (val: unknown, fallback: number, min: number, max: number): number => {
    const num = Number(val);
    if (!Number.isFinite(num)) return fallback;
    return Math.min(max, Math.max(min, Math.round(num)));
  };

  return {
    logoUrl: typeof raw?.logoUrl === 'string' ? raw.logoUrl : defaults.logoUrl,
    signatureUrl: typeof raw?.signatureUrl === 'string' ? raw.signatureUrl : '',
    stampUrl: typeof raw?.stampUrl === 'string' ? raw.stampUrl : '',
    stampSize: clampNum(raw?.stampSize, defaults.stampSize, 50, 180),
    stampOpacity: clampNum(raw?.stampOpacity, defaults.stampOpacity, 15, 100),
    stampOffsetX: clampNum(raw?.stampOffsetX, defaults.stampOffsetX, -60, 60),
    stampOffsetY: clampNum(raw?.stampOffsetY, defaults.stampOffsetY, -40, 40),
    headmasterName:
      typeof raw?.headmasterName === 'string' && raw.headmasterName.trim()
        ? raw.headmasterName.trim()
        : defaults.headmasterName,
    headmasterNip:
      typeof raw?.headmasterNip === 'string'
        ? raw.headmasterNip.trim()
        : defaults.headmasterNip,
    updatedAt: typeof raw?.updatedAt === 'string' ? raw.updatedAt : undefined,
    updatedBy: typeof raw?.updatedBy === 'string' ? raw.updatedBy : undefined,
  };
}

export function readCachedStudentCardAssets(
  profile?: SchoolProfile | null,
  npsn?: string | null
): StudentCardAssets {
  try {
    const raw = localStorage.getItem(getLocalCacheKey(npsn));
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<StudentCardAssets>;
      return normalizeStudentCardAssets(parsed, profile);
    }
  } catch {
    // Abaikan kegagalan baca cache lokal
  }
  return buildDefaultStudentCardAssets(profile);
}

export function writeCachedStudentCardAssets(
  assets: StudentCardAssets,
  npsn?: string | null
): void {
  try {
    localStorage.setItem(getLocalCacheKey(npsn), JSON.stringify(assets));
  } catch {
    // Abaikan jika kuota localStorage penuh
  }
}

export function estimateStudentCardAssetsBytes(assets: StudentCardAssets): number {
  try {
    return new Blob([JSON.stringify(assets)]).size;
  } catch {
    return JSON.stringify(assets).length;
  }
}

export async function loadStudentCardAssets(
  profile?: SchoolProfile | null,
  npsn?: string | null
): Promise<StudentCardAssets> {
  const cached = readCachedStudentCardAssets(profile, npsn);
  if (isFirestoreQuotaPaused()) {
    return cached;
  }

  try {
    const tenant = resolveTenantNpsn(npsn || profile?.npsn);
    const ref = doc(db, 'schools', tenant, 'settings', STUDENT_CARD_SETTING_DOC_ID);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      return cached;
    }
    const data = snap.data() as Partial<StudentCardAssets>;
    const normalized = normalizeStudentCardAssets(data, profile);
    writeCachedStudentCardAssets(normalized, tenant);
    return normalized;
  } catch (error) {
    if (isQuotaExhaustedError(error)) {
      markFirestoreQuotaPaused(error);
    } else {
      console.warn('[KartuPelajar] Gagal memuat aset dari Firestore, memakai cache lokal:', formatFirebaseTechnicalError(error).display);
    }
    return cached;
  }
}

export interface SaveCardAssetsResult {
  savedCloud: boolean;
  assets: StudentCardAssets;
  error?: string;
}

export async function saveStudentCardAssets(
  draft: StudentCardAssets,
  actorName: string,
  profile?: SchoolProfile | null,
  npsn?: string | null
): Promise<SaveCardAssetsResult> {
  const tenant = resolveTenantNpsn(npsn || profile?.npsn);
  const payload: StudentCardAssets = {
    ...normalizeStudentCardAssets(draft, profile),
    updatedAt: new Date().toISOString(),
    updatedBy: actorName || 'Admin',
  };

  const totalBytes = estimateStudentCardAssetsBytes(payload);
  if (totalBytes > MAX_FIRESTORE_DOC_BYTES) {
    return {
      savedCloud: false,
      assets: payload,
      error: `Total ukuran gambar (${Math.round(totalBytes / 1024)} KB) melebihi batas aman Firestore (900 KB). Gunakan gambar PNG/WebP yang lebih ringkas.`,
    };
  }

  // Simpan ke cache lokal lebih dulu agar langsung tersedia di perangkat ini
  writeCachedStudentCardAssets(payload, tenant);

  if (isFirestoreQuotaPaused()) {
    return {
      savedCloud: false,
      assets: payload,
      error: 'Kuota tulis Firestore sedang dijeda sementara. Aset tersimpan di perangkat ini.',
    };
  }

  try {
    const ref = doc(db, 'schools', tenant, 'settings', STUDENT_CARD_SETTING_DOC_ID);
    await withFirestoreWriteTimeout(
      setDoc(ref, sanitizeForFirestore(payload), { merge: true }),
      'save-student-card-assets',
      8000
    );
    return { savedCloud: true, assets: payload };
  } catch (error) {
    if (isQuotaExhaustedError(error)) {
      markFirestoreQuotaPaused(error);
    }
    const tech = formatFirebaseTechnicalError(error);
    return {
      savedCloud: false,
      assets: payload,
      error: `Aset tersimpan lokal, namun gagal sinkron ke Cloud: ${tech.message}`,
    };
  }
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error || new Error('Gagal membaca berkas gambar.'));
    reader.readAsDataURL(file);
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Format gambar tidak dapat dibaca.'));
    img.src = src;
  });
}

function canvasHasTransparency(ctx: CanvasRenderingContext2D, width: number, height: number): boolean {
  try {
    const data = ctx.getImageData(0, 0, width, height).data;
    for (let i = 3; i < data.length; i += 4) {
      if (data[i] < 248) return true;
    }
  } catch {
    return false;
  }
  return false;
}

export type CardAssetKind = 'logo' | 'signature' | 'stamp';

/**
 * Validasi ukuran maks 1 MB dan kompresi otomatis dengan MEMPERTAHANKAN
 * transparansi PNG/WebP untuk TTD, stempel, dan logo sekolah.
 */
export async function processCardAssetFile(
  file: File,
  kind: CardAssetKind
): Promise<string> {
  const allowedTypes = ['image/png', 'image/jpeg', 'image/webp'];
  if (!allowedTypes.includes(file.type)) {
    throw new Error('Format gambar harus PNG, JPG, atau WebP.');
  }

  if (file.size > MAX_CARD_ASSET_FILE_BYTES) {
    const sizeMb = (file.size / (1024 * 1024)).toFixed(2);
    throw new Error(`Ukuran berkas terlalu besar (${sizeMb} MB). Maksimal 1 MB per gambar.`);
  }

  const rawDataUrl = await readFileAsDataUrl(file);
  const img = await loadImage(rawDataUrl);
  const origW = img.naturalWidth || img.width;
  const origH = img.naturalHeight || img.height;
  if (!origW || !origH) {
    throw new Error('Dimensi gambar tidak valid.');
  }

  const configs: Record<CardAssetKind, Array<{ maxW: number; maxH: number; quality: number }>> = {
    logo: [
      { maxW: 360, maxH: 360, quality: 0.88 },
      { maxW: 260, maxH: 260, quality: 0.8 },
    ],
    signature: [
      { maxW: 440, maxH: 200, quality: 0.9 },
      { maxW: 320, maxH: 150, quality: 0.82 },
    ],
    stamp: [
      { maxW: 340, maxH: 340, quality: 0.88 },
      { maxW: 240, maxH: 240, quality: 0.8 },
    ],
  };

  const targetMaxChars = 240 * 1024; // ~180 KB binary per asset -> 3 aset tetap jauh di bawah 1 MB Firestore
  let bestResult = rawDataUrl;

  for (const cfg of configs[kind]) {
    const scale = Math.min(1, cfg.maxW / origW, cfg.maxH / origH);
    const w = Math.max(1, Math.round(origW * scale));
    const h = Math.max(1, Math.round(origH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) break;

    // Wajib clearRect agar kanal alpha PNG transparan tidak tertutup putih/hitam
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);

    const hasAlpha = canvasHasTransparency(ctx, w, h);
    let candidate: string;
    if (hasAlpha) {
      const webpAlpha = canvas.toDataURL('image/webp', cfg.quality);
      const pngAlpha = canvas.toDataURL('image/png');
      if (webpAlpha.startsWith('data:image/webp') && webpAlpha.length < pngAlpha.length) {
        candidate = webpAlpha;
      } else {
        candidate = pngAlpha;
      }
    } else {
      const jpegData = canvas.toDataURL('image/jpeg', cfg.quality);
      const pngData = canvas.toDataURL('image/png');
      candidate = pngData.length <= 120 * 1024 ? pngData : jpegData;
    }

    if (candidate.length < bestResult.length || bestResult === rawDataUrl) {
      bestResult = candidate;
    }
    if (bestResult.length <= targetMaxChars) {
      break;
    }
  }

  return bestResult;
}
