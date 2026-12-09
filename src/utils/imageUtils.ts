/**
 * Utilitas kompresi gambar sisi klien untuk soal & opsi CBT/TKA
 * agar paket berisi hingga 50 soal tetap ringan untuk localStorage & Firestore.
 */

import { removeExteriorBlackBackground } from './pdfImageHelper';

export interface CompressImageOptions {
  maxWidth?: number;
  maxHeight?: number;
  quality?: number;
  skipThresholdBytes?: number;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error || new Error('Gagal membaca berkas gambar'));
    reader.readAsDataURL(file);
  });
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Gagal memuat pratinjau gambar'));
    img.src = src;
  });
}

/**
 * Mengompres gambar soal atau opsi jawaban ke dimensi & kualitas optimal
 * tanpa mengurangi keterbacaan teks/diagram di layar ujian.
 */
export async function compressQuestionImage(
  file: File,
  options: CompressImageOptions = {}
): Promise<string> {
  const {
    maxWidth = 960,
    maxHeight = 720,
    quality = 0.78,
    skipThresholdBytes = 45 * 1024,
  } = options;

  const rawDataUrl = await readFileAsDataUrl(file);

  // Jangan ubah SVG atau gambar yang sudah sangat kecil
  if (
    file.type === 'image/svg+xml' ||
    (file.size > 0 && file.size <= skipThresholdBytes && (file.type === 'image/jpeg' || file.type === 'image/webp'))
  ) {
    return rawDataUrl;
  }

  try {
    const img = await loadImageElement(rawDataUrl);
    const origW = img.naturalWidth || img.width;
    const origH = img.naturalHeight || img.height;

    if (!origW || !origH) {
      return rawDataUrl;
    }

    const scale = Math.min(1, maxWidth / origW, maxHeight / origH);
    const targetW = Math.max(1, Math.round(origW * scale));
    const targetH = Math.max(1, Math.round(origH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return rawDataUrl;
    }

    // Isi latar putih agar gambar PNG transparan tetap jelas saat dikonversi
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(img, 0, 0, targetW, targetH);

    // Coba WebP lalu JPEG, pilih hasil terkecil dibanding raw
    let compressed = canvas.toDataURL('image/webp', quality);
    if (!compressed.startsWith('data:image/webp')) {
      compressed = canvas.toDataURL('image/jpeg', quality);
    } else {
      const jpegAlt = canvas.toDataURL('image/jpeg', quality);
      if (jpegAlt.length < compressed.length) {
        compressed = jpegAlt;
      }
    }

    return compressed.length < rawDataUrl.length ? compressed : rawDataUrl;
  } catch {
    return rawDataUrl;
  }
}

/**
 * Mengompres ulang Data URL gambar (base64) ke ukuran lebih ringkas
 * apabila ukuran dokumen soal mendekati batas 1 MiB Firestore.
 */
export async function compressDataUrlImage(
  dataUrl: string,
  options: CompressImageOptions = {}
): Promise<string> {
  if (!dataUrl || !dataUrl.startsWith('data:image/') || dataUrl.startsWith('data:image/svg+xml')) {
    return dataUrl;
  }
  const {
    maxWidth = 720,
    maxHeight = 540,
    quality = 0.65,
    skipThresholdBytes = 95 * 1024,
  } = options;

  const isWebFriendlyMime =
    dataUrl.startsWith('data:image/jpeg') ||
    dataUrl.startsWith('data:image/webp') ||
    dataUrl.startsWith('data:image/png');
  const maxBase64Chars = Math.ceil((skipThresholdBytes * 4) / 3) + 64;
  if (isWebFriendlyMime && dataUrl.length <= maxBase64Chars) {
    return dataUrl;
  }

  try {
    const img = await loadImageElement(dataUrl);
    const origW = img.naturalWidth || img.width;
    const origH = img.naturalHeight || img.height;
    if (!origW || !origH) return dataUrl;

    const scale = Math.min(1, maxWidth / origW, maxHeight / origH);
    const targetW = Math.max(1, Math.round(origW * scale));
    const targetH = Math.max(1, Math.round(origH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return dataUrl;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(img, 0, 0, targetW, targetH);

    let compressed = canvas.toDataURL('image/webp', quality);
    if (!compressed.startsWith('data:image/webp')) {
      compressed = canvas.toDataURL('image/jpeg', quality);
    } else {
      const jpegAlt = canvas.toDataURL('image/jpeg', quality);
      if (jpegAlt.length < compressed.length) {
        compressed = jpegAlt;
      }
    }

    return compressed.length < dataUrl.length ? compressed : dataUrl;
  } catch {
    return dataUrl;
  }
}

/**
 * Membersihkan & mengoptimalkan file logo (Tut Wuri Handayani / Logo Sekolah):
 * mempertahankan transparansi PNG/WebP dan menghapus bingkai/latar hitam di tepi luar
 * agar tampil bersih baik di antarmuka aplikasi maupun di dokumen cetak/PDF.
 */
export async function cleanAndCompressLogoFile(
  file: File,
  maxDim = 480
): Promise<string> {
  const rawDataUrl = await readFileAsDataUrl(file);
  if (file.type === 'image/svg+xml') {
    return rawDataUrl;
  }

  try {
    const img = await loadImageElement(rawDataUrl);
    const origW = img.naturalWidth || img.width;
    const origH = img.naturalHeight || img.height;
    if (!origW || !origH) return rawDataUrl;

    const scale = Math.min(1, maxDim / origW, maxDim / origH);
    const w = Math.max(1, Math.round(origW * scale));
    const h = Math.max(1, Math.round(origH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return rawDataUrl;

    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);

    const imageData = ctx.getImageData(0, 0, w, h);
    const removedBlack = removeExteriorBlackBackground(imageData);

    const pixels = imageData.data;
    let hasTransparency = false;
    for (let i = 3; i < pixels.length; i += 4) {
      if (pixels[i] < 250) {
        hasTransparency = true;
        break;
      }
    }

    if (removedBlack || hasTransparency) {
      ctx.putImageData(imageData, 0, 0);
      return canvas.toDataURL('image/png');
    }

    // Gambar buram tanpa transparansi & tanpa bingkai hitam -> kompres ringan
    const pngData = canvas.toDataURL('image/png');
    if (pngData.length <= 80 * 1024) {
      return pngData;
    }
    const jpegData = canvas.toDataURL('image/jpeg', 0.88);
    return jpegData.length < pngData.length ? jpegData : pngData;
  } catch {
    return rawDataUrl;
  }
}

