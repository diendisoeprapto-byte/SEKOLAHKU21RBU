/**
 * Helper TTL Cache lokal (localStorage) untuk memangkas read Firestore berulang
 * pada data master yang jarang berubah (siswa, bank soal TKA, guru, dsb.).
 */

const TTL_KEY_PREFIX = 'serbu21_firestore_ttl_v1_';

/** Default masa berlaku cache: 6 jam. */
export const DEFAULT_MASTER_CACHE_TTL_MS = 6 * 60 * 60 * 1000;

/**
 * Mengembalikan true jika cache lokal untuk `cacheKey` masih segar (belum melewati `ttlMs`).
 */
export function isCloudFetchFresh(
  cacheKey: string,
  ttlMs: number = DEFAULT_MASTER_CACHE_TTL_MS
): boolean {
  if (typeof window === 'undefined' || !ttlMs || ttlMs <= 0) return false;
  try {
    const raw = window.localStorage.getItem(`${TTL_KEY_PREFIX}${cacheKey}`);
    if (!raw) return false;
    const timestamp = Number(raw);
    if (!Number.isFinite(timestamp) || timestamp <= 0) return false;
    return Date.now() - timestamp < ttlMs;
  } catch {
    return false;
  }
}

/**
 * Menyimpan timestamp sinkronisasi terakhir agar reload berikutnya tidak memicu getDocs() ulang.
 */
export function markCloudFetchFresh(cacheKey: string, atMs: number = Date.now()): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${TTL_KEY_PREFIX}${cacheKey}`, String(atMs));
  } catch {
    // Abaikan jika penyimpanan lokal penuh
  }
}

/**
 * Menghapus penanda TTL sehingga fetch berikutnya wajib mengambil ulang dari Firestore.
 */
export function clearCloudFetchFresh(cacheKey: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(`${TTL_KEY_PREFIX}${cacheKey}`);
  } catch {
    // Abaikan error localStorage
  }
}
