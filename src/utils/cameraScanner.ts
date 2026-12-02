import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode';

export interface DeviceCameraInfo {
  id: string;
  label: string;
  isBack: boolean;
}

export const BARCODE_FORMATS_TO_SUPPORT: Html5QrcodeSupportedFormats[] = [
  Html5QrcodeSupportedFormats.CODE_128,
  Html5QrcodeSupportedFormats.CODE_39,
  Html5QrcodeSupportedFormats.CODE_93,
  Html5QrcodeSupportedFormats.CODABAR,
  Html5QrcodeSupportedFormats.ITF,
  Html5QrcodeSupportedFormats.QR_CODE,
  Html5QrcodeSupportedFormats.EAN_13,
  Html5QrcodeSupportedFormats.EAN_8,
  Html5QrcodeSupportedFormats.UPC_A,
  Html5QrcodeSupportedFormats.UPC_E,
];

const BACK_CAMERA_REGEX =
  /back|rear|belakang|environment|main|macro|wide|telephoto|dual|triple|kamera belakang/i;
const FRONT_CAMERA_REGEX =
  /front|depan|user|selfie|facetime|truedepth|kamera depan/i;

export function isIOSDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const platform = navigator.platform || '';
  const isClassicIOS = /iPad|iPhone|iPod/i.test(ua);
  const isIPadOS = platform === 'MacIntel' && (navigator.maxTouchPoints || 0) > 1;
  return isClassicIOS || isIPadOS;
}

export function pickPreferredCameraId(
  cameras: DeviceCameraInfo[],
  preferredFacing: 'environment' | 'user' = 'environment'
): string {
  if (!cameras.length) return '';
  if (preferredFacing === 'user') {
    const frontCam = cameras.find((c) => !c.isBack);
    return frontCam ? frontCam.id : cameras[0].id;
  }
  const backCam = cameras.find((c) => c.isBack);
  return backCam ? backCam.id : cameras[0].id;
}

export async function enumerateDeviceCameras(): Promise<DeviceCameraInfo[]> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) {
    return [];
  }
  try {
    const devices = await Html5Qrcode.getCameras();
    if (!devices || devices.length === 0) return [];
    return devices.map((d, idx) => {
      const rawLabel = (d.label || '').trim();
      const isBack = BACK_CAMERA_REGEX.test(rawLabel) && !FRONT_CAMERA_REGEX.test(rawLabel);
      let label = rawLabel;
      if (!label) {
        label = `Kamera ${idx + 1}`;
      } else if (isBack && !label.toLowerCase().includes('belakang')) {
        label = `${label} (Belakang)`;
      } else if (!isBack && FRONT_CAMERA_REGEX.test(rawLabel) && !label.toLowerCase().includes('depan')) {
        label = `${label} (Depan)`;
      }
      return {
        id: d.id,
        label,
        isBack,
      };
    });
  } catch {
    return [];
  }
}

export function formatCameraErrorIndonesian(err: unknown): string {
  if (typeof window !== 'undefined' && !window.isSecureContext) {
    return 'Akses kamera memerlukan koneksi aman (HTTPS) atau localhost.';
  }
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    return 'Browser atau perangkat ini tidak mendukung akses kamera langsung.';
  }

  const errObj = err as { name?: string; message?: string } | string | null;
  const rawName = typeof errObj === 'object' && errObj?.name ? errObj.name : '';
  const rawMsg =
    typeof errObj === 'string'
      ? errObj
      : typeof errObj === 'object' && errObj?.message
        ? errObj.message
        : String(err || '');

  const combined = `${rawName} ${rawMsg}`.toLowerCase();
  const ios = isIOSDevice();

  if (combined.includes('notallowed') || combined.includes('permissiondenied') || combined.includes('permission dismissed')) {
    return ios
      ? 'Izin kamera iPhone/iPad ditolak. Ketuk ikon "AA" / gembok di bilah alamat Safari (atau Pengaturan iOS → Safari → Kamera), pilih Izinkan (Allow), lalu muat ulang halaman.'
      : 'Izin kamera ditolak. Buka ikon gembok/kamera di address bar browser lalu pilih Izinkan (Allow).';
  }
  if (combined.includes('notfound') || combined.includes('devicesnotfound') || combined.includes('no camera')) {
    return 'Kamera tidak terdeteksi di perangkat ini. Pastikan kamera terpasang atau tidak dinonaktifkan.';
  }
  if (combined.includes('notreadable') || combined.includes('trackstart') || combined.includes('could not start video source')) {
    return ios
      ? 'Kamera iOS sedang digunakan tab/aplikasi lain atau masih terkunci. Tutup aplikasi kamera lain, tunggu 1 detik, lalu ketuk Aktifkan Kamera lagi.'
      : 'Kamera sedang digunakan aplikasi/tab lain. Tutup aplikasi kamera lain lalu klik coba lagi.';
  }
  if (combined.includes('overconstrained')) {
    return 'Mode/resolusi kamera tidak sesuai. Coba tekan tombol Balik Kamera atau pilih kamera lain.';
  }

  return rawMsg || 'Pastikan izin kamera diaktifkan di browser dan perangkat mendukung kamera.';
}

export async function stopHtml5QrScanner(scanner: Html5Qrcode | null): Promise<void> {
  if (!scanner) return;
  try {
    if (scanner.isScanning) {
      await scanner.stop();
    }
  } catch {
    // Ignore stop errors during cleanup
  }
  try {
    scanner.clear();
  } catch {
    // Ignore clear errors during cleanup
  }
}

export interface StartScannerOptions {
  elementId: string;
  preferredCameraId?: string;
  preferredFacingMode?: 'environment' | 'user';
  existingScanner?: Html5Qrcode | null;
  onSuccess: (decodedText: string) => void;
  fps?: number;
  aspectRatio?: number;
}

export interface StartScannerResult {
  scanner: Html5Qrcode;
  cameras: DeviceCameraInfo[];
  activeCameraId: string;
}

function enforceInlineVideoAttributes(elementId: string): void {
  if (typeof document === 'undefined') return;
  const videos = document.querySelectorAll(`#${elementId} video`);
  videos.forEach((node) => {
    const v = node as HTMLVideoElement;
    v.setAttribute('playsinline', 'true');
    v.setAttribute('webkit-playsinline', 'true');
    v.setAttribute('muted', 'true');
    v.setAttribute('autoplay', 'true');
    v.playsInline = true;
    v.muted = true;
    v.autoplay = true;
    v.play().catch(() => {});
  });
}

/**
 * Starts Html5Qrcode robustly across desktop webcams, Android, and iOS/iPadOS Safari/WebKit
 * without breaking user-gesture activation or locking camera tracks via dummy warmup streams.
 */
export async function startHtml5QrScanner(
  options: StartScannerOptions
): Promise<StartScannerResult> {
  const {
    elementId,
    preferredCameraId,
    preferredFacingMode = 'environment',
    existingScanner,
    onSuccess,
    fps = 16,
    aspectRatio,
  } = options;

  if (typeof window !== 'undefined' && !window.isSecureContext) {
    throw new Error('Akses kamera memerlukan koneksi HTTPS atau localhost.');
  }
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    throw new Error('Browser ini tidak mendukung API kamera perangkat (getUserMedia).');
  }

  const ios = isIOSDevice();
  const hadActiveScanner = Boolean(existingScanner);
  await stopHtml5QrScanner(existingScanner || null);

  if (hadActiveScanner) {
    // Give iOS WebKit hardware time to release the previous camera session cleanly
    await new Promise((resolve) => setTimeout(resolve, ios ? 240 : 40));
  } else {
    // Wait one animation frame so container layout dimensions settle if toggled visible
    await new Promise<void>((resolve) => {
      if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(() => resolve());
      } else {
        setTimeout(resolve, 16);
      }
    });
  }

  // Non-blocking enumeration (never triggers extra getUserMedia warmup that breaks iOS gesture)
  const preCameras = await enumerateDeviceCameras();

  const scanner = new Html5Qrcode(elementId, {
    formatsToSupport: BARCODE_FORMATS_TO_SUPPORT,
    useBarCodeDetectorIfSupported: !ios,
    verbose: false,
  });

  const oppositeFacingMode: 'environment' | 'user' =
    preferredFacingMode === 'environment' ? 'user' : 'environment';

  const targets: Array<string | MediaTrackConstraints> = [];
  if (preferredCameraId && preCameras.some((c) => c.id === preferredCameraId)) {
    targets.push(preferredCameraId);
  }

  // On iOS/mobile, facingMode constraints work most reliably straight from a tap gesture
  targets.push({ facingMode: preferredFacingMode });
  targets.push({ facingMode: { ideal: preferredFacingMode } });
  targets.push({ facingMode: oppositeFacingMode });

  const preferredCamBySide = preCameras.find((c) =>
    preferredFacingMode === 'environment' ? c.isBack : !c.isBack
  );
  if (preferredCamBySide && preferredCamBySide.id !== preferredCameraId) {
    targets.push(preferredCamBySide.id);
  }
  for (const cam of preCameras) {
    if (cam.id !== preferredCameraId && cam.id !== preferredCamBySide?.id) {
      targets.push(cam.id);
    }
  }

  const scanConfig = {
    fps,
    disableFlip: false,
    ...(aspectRatio ? { aspectRatio } : {}),
    qrbox: (viewfinderWidth: number, viewfinderHeight: number) => {
      const safeW = Math.max(120, viewfinderWidth);
      const safeH = Math.max(120, viewfinderHeight);
      const width = Math.max(90, Math.min(Math.floor(safeW * 0.88), 380, safeW - 12));
      const height = Math.max(64, Math.min(Math.floor(safeH * 0.56), 180, safeH - 12));
      return { width, height };
    },
  };

  let started = false;
  let lastError: unknown = null;

  for (const target of targets) {
    try {
      await scanner.start(
        target,
        scanConfig,
        (decodedText: string) => {
          onSuccess(decodedText);
        },
        () => {
          // Per-frame non-match ignored silently
        }
      );
      enforceInlineVideoAttributes(elementId);
      started = true;
      break;
    } catch (err) {
      lastError = err;
      try {
        if (scanner.isScanning) {
          await scanner.stop();
        }
        scanner.clear();
      } catch {
        // Ignore cleanup between fallbacks
      }
      if (ios) {
        await new Promise((r) => setTimeout(r, 120));
      }
    }
  }

  if (!started) {
    throw lastError || new Error('Gagal memulai kamera perangkat.');
  }

  // Request continuous autofocus if hardware supports it (skipped gently if unsupported on iOS)
  try {
    await scanner.applyVideoConstraints({
      advanced: [{ focusMode: 'continuous' } as MediaTrackConstraintSet],
    } as MediaTrackConstraints);
  } catch {
    // Browser/device doesn't support continuous focusMode constraint - safe to ignore
  }

  // Re-enumerate after active stream so iOS & desktop browsers expose full camera labels
  const updatedCameras = await enumerateDeviceCameras();
  let activeCameraId = preferredCameraId || '';
  try {
    const runningSettings = scanner.getRunningTrackSettings();
    if (runningSettings?.deviceId) {
      activeCameraId = runningSettings.deviceId;
    }
  } catch {
    // Safe fallback
  }
  if (!activeCameraId && updatedCameras.length > 0) {
    activeCameraId = pickPreferredCameraId(updatedCameras, preferredFacingMode);
  }

  return {
    scanner,
    cameras: updatedCameras,
    activeCameraId,
  };
}

export async function scanBarcodeFromImageFile(
  tempElementId: string,
  file: File
): Promise<string> {
  const tempScanner = new Html5Qrcode(tempElementId, {
    formatsToSupport: BARCODE_FORMATS_TO_SUPPORT,
    useBarCodeDetectorIfSupported: true,
    verbose: false,
  });
  try {
    const decodedText = await tempScanner.scanFile(file, false);
    return decodedText;
  } finally {
    try {
      tempScanner.clear();
    } catch {
      // Ignore cleanup
    }
  }
}
