export const resolveAbsoluteAssetUrl = (url?: string): string => {
  const raw = (url || '').trim();
  if (!raw) return '';
  if (raw.startsWith('data:') || raw.startsWith('http://') || raw.startsWith('https://')) {
    return raw;
  }
  if (typeof window !== 'undefined' && window.location?.origin) {
    return raw.startsWith('/')
      ? `${window.location.origin}${raw}`
      : `${window.location.origin}/${raw}`;
  }
  return raw;
};

export const formatTodayIndonesianDate = (): string => {
  return new Date().toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
};

export const getPdfImageFormat = (dataUrl?: string | null): 'JPEG' | 'PNG' => {
  if (!dataUrl) return 'PNG';
  return dataUrl.startsWith('data:image/jpeg') || dataUrl.startsWith('data:image/jpg')
    ? 'JPEG'
    : 'PNG';
};

const isNearBlackPixel = (
  data: Uint8ClampedArray,
  pixelIndex: number
): boolean => {
  const o = pixelIndex * 4;
  const r = data[o];
  const g = data[o + 1];
  const b = data[o + 2];
  const a = data[o + 3];
  if (a < 180) return false;
  const maxCh = Math.max(r, g, b);
  const minCh = Math.min(r, g, b);
  return maxCh <= 46 && maxCh - minCh <= 20;
};

/**
 * Menghapus latar belakang hitam solid yang menempel di tepi/sudut gambar logo
 * (misalnya hasil tempel clipboard PNG transparan yang berubah menjadi latar hitam)
 * tanpa menyentuh teks/garis hitam yang berada di dalam bagian dalam lambang.
 */
export const removeExteriorBlackBackground = (imageData: ImageData): boolean => {
  const { width, height, data } = imageData;
  if (width <= 2 || height <= 2) return false;

  const corners = [
    0,
    width - 1,
    (height - 1) * width,
    height * width - 1,
  ];
  let darkCorners = 0;
  for (let i = 0; i < corners.length; i++) {
    if (isNearBlackPixel(data, corners[i])) darkCorners++;
  }

  let borderSamples = 0;
  let darkBorderSamples = 0;
  for (let x = 0; x < width; x++) {
    borderSamples += 2;
    if (isNearBlackPixel(data, x)) darkBorderSamples++;
    if (isNearBlackPixel(data, (height - 1) * width + x)) darkBorderSamples++;
  }
  for (let y = 1; y < height - 1; y++) {
    borderSamples += 2;
    if (isNearBlackPixel(data, y * width)) darkBorderSamples++;
    if (isNearBlackPixel(data, y * width + (width - 1))) darkBorderSamples++;
  }

  if (darkCorners < 2 && darkBorderSamples * 4 < borderSamples) {
    return false;
  }

  const total = width * height;
  const visited = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;

  const enqueueIfEligible = (idx: number) => {
    if (visited[idx]) return;
    const alpha = data[idx * 4 + 3];
    if (alpha < 180 || isNearBlackPixel(data, idx)) {
      visited[idx] = 1;
      queue[tail++] = idx;
    }
  };

  for (let x = 0; x < width; x++) {
    enqueueIfEligible(x);
    enqueueIfEligible((height - 1) * width + x);
  }
  for (let y = 1; y < height - 1; y++) {
    enqueueIfEligible(y * width);
    enqueueIfEligible(y * width + (width - 1));
  }

  let clearedCount = 0;
  while (head < tail) {
    const curr = queue[head++];
    if (isNearBlackPixel(data, curr)) {
      data[curr * 4 + 3] = 0;
      clearedCount++;
    }

    const cx = curr % width;
    const cy = (curr - cx) / width;

    if (cx > 0) enqueueIfEligible(curr - 1);
    if (cx < width - 1) enqueueIfEligible(curr + 1);
    if (cy > 0) enqueueIfEligible(curr - width);
    if (cy < height - 1) enqueueIfEligible(curr + width);
  }

  return clearedCount > 0;
};

const loadHtmlImage = (src: string, timeoutMs = 3000): Promise<HTMLImageElement | null> => {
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

/**
 * Memeriksa data URL logo yang sudah tersimpan; jika terdapat bingkai/latar hitam di sudut,
 * membersihkannya menjadi PNG transparan. Mengembalikan null jika sudah bersih (tidak perlu diubah).
 */
export const sanitizeLogoIfHasBlackBorder = async (
  url?: string,
  maxDim = 480
): Promise<string | null> => {
  const resolved = resolveAbsoluteAssetUrl(url);
  if (!resolved || resolved.startsWith('data:image/svg+xml')) return null;
  if (typeof document === 'undefined') return null;

  const img = await loadHtmlImage(resolved);
  if (!img) return null;

  const origW = img.naturalWidth || img.width;
  const origH = img.naturalHeight || img.height;
  if (!origW || !origH) return null;

  const scale = Math.min(1, maxDim / origW, maxDim / origH);
  const w = Math.max(1, Math.round(origW * scale));
  const h = Math.max(1, Math.round(origH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.clearRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);

  try {
    const imageData = ctx.getImageData(0, 0, w, h);
    const cleaned = removeExteriorBlackBackground(imageData);
    if (!cleaned) return null;
    ctx.putImageData(imageData, 0, 0);
    return canvas.toDataURL('image/png');
  } catch {
    return null;
  }
};

/**
 * Mengonversi logo/gambar apa pun (PNG transparan, SVG, WebP, JPEG, atau URL eksternal)
 * menjadi JPEG berlatar putih bersih (#ffffff) agar jsPDF tidak pernah merender kotak hitam.
 */
export const loadImageDataUrlForPdf = async (url?: string): Promise<string | null> => {
  const resolved = resolveAbsoluteAssetUrl(url);
  if (!resolved) return null;

  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return null;
  }

  const img = await loadHtmlImage(resolved);
  if (!img) return null;

  try {
    const natW = img.naturalWidth || img.width || 240;
    const natH = img.naturalHeight || img.height || 240;
    const minLogoDim = resolved.startsWith('data:image/svg+xml') ? 320 : 180;
    const upScale = Math.max(1, minLogoDim / Math.max(natW, natH));
    const maxDim = 560;
    const rawW = Math.round(natW * upScale);
    const rawH = Math.round(natH * upScale);
    const downScale = Math.min(1, maxDim / Math.max(rawW, rawH));
    const w = Math.max(1, Math.round(rawW * downScale));
    const h = Math.max(1, Math.round(rawH * downScale));

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    // Gambar pada kanvas transparan terlebih dahulu agar kita bisa membersihkan sudut hitam
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);

    const imageData = ctx.getImageData(0, 0, w, h);
    removeExteriorBlackBackground(imageData);

    // Kompositkan seluruh piksel secara eksplisit ke atas latar putih (#ffffff)
    const pixels = imageData.data;
    for (let i = 0; i < pixels.length; i += 4) {
      const a = pixels[i + 3] / 255;
      if (a < 1) {
        const inv = 1 - a;
        pixels[i] = Math.round(pixels[i] * a + 255 * inv);
        pixels[i + 1] = Math.round(pixels[i + 1] * a + 255 * inv);
        pixels[i + 2] = Math.round(pixels[i + 2] * a + 255 * inv);
        pixels[i + 3] = 255;
      }
    }
    ctx.putImageData(imageData, 0, 0);

    // JPEG RGB murni tanpa kanal alpha memastikan jsPDF tidak pernah menghasilkan kotak hitam
    return canvas.toDataURL('image/jpeg', 0.96);
  } catch {
    return null;
  }
};

/**
 * Mengonversi pas foto siswa menjadi JPEG 3:4 bersih (center-crop proporsional)
 * tanpa menghapus warna gelap rambut/pakaian siswa.
 */
export const loadStudentPhotoDataUrlForPdf = async (url?: string): Promise<string | null> => {
  const resolved = resolveAbsoluteAssetUrl(url);
  if (!resolved) return null;
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return null;
  }

  const img = await loadHtmlImage(resolved);
  if (!img) return null;

  try {
    const natW = img.naturalWidth || img.width;
    const natH = img.naturalHeight || img.height;
    if (!natW || !natH) return null;

    const targetRatio = 3 / 4;
    const srcRatio = natW / natH;
    let sx = 0;
    let sy = 0;
    let sWidth = natW;
    let sHeight = natH;

    if (srcRatio > targetRatio) {
      sWidth = Math.round(natH * targetRatio);
      sx = Math.round((natW - sWidth) / 2);
    } else if (srcRatio < targetRatio) {
      sHeight = Math.round(natW / targetRatio);
      sy = Math.round((natH - sHeight) * 0.25);
    }

    const outW = 300;
    const outH = 400;
    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, outW, outH);
    ctx.drawImage(img, sx, sy, sWidth, sHeight, 0, 0, outW, outH);
    return canvas.toDataURL('image/jpeg', 0.92);
  } catch {
    return null;
  }
};

