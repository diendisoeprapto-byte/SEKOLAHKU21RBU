import * as faceapi from '@vladmandic/face-api';
import { doc, onSnapshot, serverTimestamp, setDoc } from 'firebase/firestore';
import { Student } from '../types';
import { db, guardReadOnlyFirestore, isFirestoreQuotaPaused, isQuotaExhaustedError, markFirestoreQuotaPaused } from './firebase';
import { notifyStorageMutation, safeSetLocalStorage } from './storage';
import { isIOSDevice } from './cameraScanner';

export const FACE_MODELS_PATH = '/face-models';
export const FACE_PROFILES_STORAGE_KEY = 'sekolahku_face_profiles_v1';
const FACE_FIRESTORE_COLLECTION = 'settings';
const FACE_FIRESTORE_DOC = 'student_face_descriptors';

export interface StoredFaceProfile {
  studentId: string;
  descriptor: number[];
  sampleCount?: number;
  source: 'camera' | 'photo' | 'upload';
  updatedAt: string;
  thumbnailDataUrl?: string;
}

export interface DetectedFaceMatch {
  box: { x: number; y: number; width: number; height: number };
  descriptor: number[];
  score: number;
  matchedStudent: Student | null;
  distance: number;
  confidence: number;
  nearestStudent?: Student | null;
  nearestConfidence?: number;
  belowThreshold?: boolean;
}

let modelsLoaded = false;
let modelsLoadPromise: Promise<void> | null = null;

export const isFaceModelsLoaded = (): boolean => modelsLoaded;

export async function loadFaceRecognitionModels(): Promise<void> {
  if (modelsLoaded) return;
  if (modelsLoadPromise) return modelsLoadPromise;

  modelsLoadPromise = (async () => {
    try {
      await Promise.all([
        faceapi.nets.tinyFaceDetector.loadFromUri(FACE_MODELS_PATH),
        faceapi.nets.faceLandmark68Net.loadFromUri(FACE_MODELS_PATH),
        faceapi.nets.faceRecognitionNet.loadFromUri(FACE_MODELS_PATH),
      ]);
      modelsLoaded = true;
    } catch (err) {
      modelsLoadPromise = null;
      throw err;
    }
  })();

  return modelsLoadPromise;
}

const roundDescriptor = (arr: Float32Array | number[]): number[] =>
  Array.from(arr, (v) => Math.round(v * 100000) / 100000);

export const getStoredFaceProfiles = (): Record<string, StoredFaceProfile> => {
  try {
    const raw = localStorage.getItem(FACE_PROFILES_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    return parsed as Record<string, StoredFaceProfile>;
  } catch {
    return {};
  }
};

export const saveStoredFaceProfiles = (
  profiles: Record<string, StoredFaceProfile>,
  options?: { skipCloudWrite?: boolean }
): void => {
  try {
    safeSetLocalStorage(FACE_PROFILES_STORAGE_KEY, JSON.stringify(profiles));
    if (!options?.skipCloudWrite) {
      notifyStorageMutation(FACE_PROFILES_STORAGE_KEY);
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('sekolahku-face-profiles-updated'));
    }
  } catch (err) {
    console.warn('Gagal menyimpan profil wajah di localStorage:', err);
  }

  if (!options?.skipCloudWrite) {
    guardReadOnlyFirestore('Simpan Profil Wajah');
    // Strip oversized thumbnails before writing single Firestore settings doc
    const cloudSafe: Record<string, Omit<StoredFaceProfile, 'thumbnailDataUrl'>> = {};
    Object.entries(profiles).forEach(([id, item]) => {
      if (!item || !Array.isArray(item.descriptor) || item.descriptor.length !== 128) return;
      cloudSafe[id] = {
        studentId: item.studentId || id,
        descriptor: roundDescriptor(item.descriptor),
        sampleCount: item.sampleCount || 1,
        source: item.source || 'camera',
        updatedAt: item.updatedAt || new Date().toISOString(),
      };
    });

    if (!isFirestoreQuotaPaused()) {
      setDoc(
        doc(db, FACE_FIRESTORE_COLLECTION, FACE_FIRESTORE_DOC),
        {
          profiles: cloudSafe,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      ).catch((err) => {
        if (isQuotaExhaustedError(err)) markFirestoreQuotaPaused(err);
        console.warn('Sync profil wajah ke Firestore background warning:', err);
      });
    }
  }
};

export const subscribeFaceProfilesFromCloud = (
  onSync: (merged: Record<string, StoredFaceProfile>) => void
): (() => void) => {
  try {
    const unsub = onSnapshot(
      doc(db, FACE_FIRESTORE_COLLECTION, FACE_FIRESTORE_DOC),
      (snap) => {
        if (!snap.exists()) return;
        const data = snap.data() as { profiles?: Record<string, StoredFaceProfile> } | undefined;
        if (!data?.profiles || typeof data.profiles !== 'object') return;

        const local = getStoredFaceProfiles();
        const merged: Record<string, StoredFaceProfile> = { ...local };
        let changed = false;

        Object.entries(data.profiles).forEach(([id, cloudItem]) => {
          if (!cloudItem || !Array.isArray(cloudItem.descriptor) || cloudItem.descriptor.length !== 128) {
            return;
          }
          const localItem = local[id];
          const cloudTime = new Date(cloudItem.updatedAt || 0).getTime();
          const localTime = localItem ? new Date(localItem.updatedAt || 0).getTime() : -1;
          if (!localItem || cloudTime > localTime) {
            merged[id] = {
              ...cloudItem,
              thumbnailDataUrl: localItem?.thumbnailDataUrl || cloudItem.thumbnailDataUrl,
            };
            changed = true;
          }
        });

        if (changed) {
          saveStoredFaceProfiles(merged, { skipCloudWrite: true });
          onSync(merged);
        }
      },
      (err) => {
        console.warn('Face profiles snapshot listener warning:', err);
      }
    );
    return unsub;
  } catch {
    return () => {};
  }
};

export const averageFaceDescriptors = (descriptors: Array<Float32Array | number[]>): number[] => {
  if (descriptors.length === 0) return [];
  const dim = descriptors[0].length;
  const sum = new Array<number>(dim).fill(0);
  for (const desc of descriptors) {
    for (let i = 0; i < dim; i++) {
      sum[i] += desc[i];
    }
  }
  let normSq = 0;
  for (let i = 0; i < dim; i++) {
    sum[i] /= descriptors.length;
    normSq += sum[i] * sum[i];
  }
  const norm = Math.sqrt(normSq) || 1;
  return roundDescriptor(sum.map((v) => v / norm));
};

export const isPlaceholderAvatarUrl = (url?: string | null): boolean => {
  if (!url) return true;
  const clean = url.trim().toLowerCase();
  if (!clean) return true;
  if (clean.startsWith('data:image/svg+xml')) return true;
  if (
    clean.includes('dicebear.com') ||
    clean.includes('ui-avatars.com') ||
    clean.includes('images.unsplash.com') ||
    clean.endsWith('.svg')
  ) {
    return true;
  }
  return false;
};

export const isUsableRealPhotoUrl = (url?: string | null): boolean => {
  if (!url || isPlaceholderAvatarUrl(url)) return false;
  const clean = url.trim().toLowerCase();
  return (
    clean.startsWith('data:image/') ||
    clean.startsWith('http://') ||
    clean.startsWith('https://') ||
    clean.startsWith('/')
  );
};

export const resolveStudentDisplayPhoto = (
  student: Pick<Student, 'id' | 'fotoUrl'> | null | undefined,
  faceProfiles?: Record<string, StoredFaceProfile>
): string => {
  if (!student) return '';
  const rawFoto = student.fotoUrl || '';
  if (isUsableRealPhotoUrl(rawFoto)) return rawFoto;
  const faceThumb = faceProfiles?.[student.id]?.thumbnailDataUrl;
  if (faceThumb) return faceThumb;
  return rawFoto;
};

export async function extractSingleFaceDescriptor(
  input: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement,
  options?: { inputSize?: number; scoreThreshold?: number }
): Promise<{
  descriptor: number[];
  box: { x: number; y: number; width: number; height: number };
  score: number;
} | null> {
  await loadFaceRecognitionModels();
  const detectorOpts = new faceapi.TinyFaceDetectorOptions({
    inputSize: options?.inputSize || 320,
    scoreThreshold: options?.scoreThreshold ?? 0.42,
  });

  const result = await faceapi
    .detectSingleFace(input, detectorOpts)
    .withFaceLandmarks()
    .withFaceDescriptor();

  if (!result) return null;
  const { x, y, width, height } = result.detection.box;
  return {
    descriptor: roundDescriptor(result.descriptor),
    box: { x, y, width, height },
    score: result.detection.score,
  };
}

export async function extractFaceFromPhotoUrlWithThumbnail(url: string): Promise<{
  descriptor: number[];
  thumbnailDataUrl: string;
  profilePhotoDataUrl: string;
} | null> {
  if (!isUsableRealPhotoUrl(url)) return null;
  await loadFaceRecognitionModels();

  return new Promise((resolve) => {
    const img = new Image();
    if (!url.startsWith('data:') && !url.startsWith('/')) {
      img.crossOrigin = 'anonymous';
    }
    const timer = window.setTimeout(() => {
      resolve(null);
    }, 6500);

    img.onload = async () => {
      window.clearTimeout(timer);
      try {
        const resized = downscaleImageElementToCanvas(img, 480);
        const res = await extractSingleFaceDescriptor(resized, { inputSize: 320, scoreThreshold: 0.35 });
        if (!res) {
          resolve(null);
          return;
        }
        resolve({
          descriptor: res.descriptor,
          thumbnailDataUrl: cropFaceThumbnail(resized, res.box),
          profilePhotoDataUrl: captureStudentProfilePhoto(resized, res.box),
        });
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      resolve(null);
    };
    img.src = url;
  });
}

export async function extractDescriptorFromImageUrl(url: string): Promise<number[] | null> {
  const res = await extractFaceFromPhotoUrlWithThumbnail(url);
  return res ? res.descriptor : null;
}

function downscaleImageElementToCanvas(
  img: HTMLImageElement,
  maxDimension = 480
): HTMLCanvasElement {
  const origW = img.naturalWidth || img.width || maxDimension;
  const origH = img.naturalHeight || img.height || maxDimension;
  const scale = Math.min(1, maxDimension / Math.max(origW, origH));
  const targetW = Math.max(1, Math.round(origW * scale));
  const targetH = Math.max(1, Math.round(origH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, targetW, targetH);
  }
  return canvas;
}

export async function extractDescriptorFromFile(file: File): Promise<{
  descriptor: number[];
  thumbnailDataUrl: string;
  profilePhotoDataUrl: string;
  compressedBytes: number;
} | null> {
  await loadFaceRecognitionModels();
  const objectUrl = URL.createObjectURL(file);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Gambar tidak valid'));
      el.src = objectUrl;
    });

    // Perkecil & kompres gambar unggahan ke maks 480px agar proses deteksi wajah ringan & cepat
    const resizedCanvas = downscaleImageElementToCanvas(img, 480);
    const compressedDataUrl = resizedCanvas.toDataURL('image/jpeg', 0.76);
    const compressedBytes = Math.round((compressedDataUrl.length * 3) / 4);

    const res = await extractSingleFaceDescriptor(resizedCanvas, {
      inputSize: 320,
      scoreThreshold: 0.35,
    });
    if (!res) return null;

    const thumbnailDataUrl = cropFaceThumbnail(resizedCanvas, res.box);
    const profilePhotoDataUrl = captureStudentProfilePhoto(resizedCanvas, res.box);
    return {
      descriptor: res.descriptor,
      thumbnailDataUrl,
      profilePhotoDataUrl,
      compressedBytes,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function cropFaceThumbnail(
  source: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement,
  box: { x: number; y: number; width: number; height: number }
): string {
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 96;
    canvas.height = 96;
    const ctx = canvas.getContext('2d');
    if (!ctx) return '';

    const srcW = source instanceof HTMLVideoElement ? source.videoWidth : source.width;
    const srcH = source instanceof HTMLVideoElement ? source.videoHeight : source.height;
    const padX = box.width * 0.25;
    const padY = box.height * 0.25;
    const sx = Math.max(0, box.x - padX);
    const sy = Math.max(0, box.y - padY);
    const sw = Math.min(srcW - sx, box.width + padX * 2);
    const sh = Math.min(srcH - sy, box.height + padY * 2);

    ctx.drawImage(source, sx, sy, sw, sh, 0, 0, 96, 96);
    return canvas.toDataURL('image/jpeg', 0.72);
  } catch {
    return '';
  }
}

/**
 * Generates a crisp portrait photo (240x288 JPEG) suitable for Student Profile & ID Card
 * framed neatly around the student's face and shoulders.
 */
export function captureStudentProfilePhoto(
  source: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement,
  box?: { x: number; y: number; width: number; height: number } | null
): string {
  try {
    const srcW = source instanceof HTMLVideoElement ? source.videoWidth : source.width;
    const srcH = source instanceof HTMLVideoElement ? source.videoHeight : source.height;
    if (!srcW || !srcH) return '';

    const targetW = 240;
    const targetH = 288; // 5:6 portrait ratio matching Kartu Pelajar ID Card
    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return '';

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    let sx = 0;
    let sy = 0;
    let sw = srcW;
    let sh = srcH;

    if (box && box.width > 0 && box.height > 0) {
      const centerX = box.x + box.width / 2;
      const desiredW = Math.min(srcW, Math.max(box.width * 2.15, 120));
      const desiredH = Math.min(srcH, desiredW * (targetH / targetW));
      const finalW = Math.min(srcW, desiredH * (targetW / targetH));
      sx = Math.max(0, Math.min(srcW - finalW, centerX - finalW / 2));
      sy = Math.max(0, Math.min(srcH - desiredH, box.y - box.height * 0.45));
      sw = finalW;
      sh = desiredH;
    } else {
      const targetRatio = targetW / targetH;
      const srcRatio = srcW / srcH;
      if (srcRatio > targetRatio) {
        sw = srcH * targetRatio;
        sx = (srcW - sw) / 2;
      } else {
        sh = srcW / targetRatio;
        sy = Math.max(0, (srcH - sh) * 0.25);
      }
    }

    ctx.drawImage(source, sx, sy, sw, sh, 0, 0, targetW, targetH);
    return canvas.toDataURL('image/jpeg', 0.82);
  } catch {
    return '';
  }
}

export function evaluateDescriptorMatch(
  queryDescriptor: Float32Array | number[],
  candidates: Array<{ student: Student; descriptor: number[] }>,
  options?: { maxDistance?: number; minMatchPercent?: number }
): {
  matched: { student: Student; distance: number; confidence: number } | null;
  student: Student | null;
  nearestStudent: null;
  nearestConfidence: number;
  nearestDistance: number;
  belowThreshold: boolean;
} {
  const maxDistance = options?.maxDistance ?? 0.50;
  const minMatchPercent = options?.minMatchPercent ?? 90;

  let bestStudent: Student | null = null;
  let bestDistance = Infinity;

  for (const cand of candidates) {
    if (!cand.descriptor || cand.descriptor.length !== 128) continue;
    const dist = faceapi.euclideanDistance(queryDescriptor, cand.descriptor);
    if (dist < bestDistance) {
      bestDistance = dist;
      bestStudent = cand.student;
    }
  }

  if (!bestStudent || !Number.isFinite(bestDistance)) {
    return {
      matched: null,
      student: null,
      nearestStudent: null,
      nearestConfidence: 0,
      nearestDistance: Infinity,
      belowThreshold: false,
    };
  }

  // Dist 0.0 -> 99%, dist 0.25 -> 93%, dist 0.33 -> 90%, dist 0.40 -> 88%, dist 0.50 -> 85%
  const confidence = Math.max(10, Math.min(99, Math.round((1 - bestDistance * 0.30) * 100)));
  const thresholdMaxDistance = Math.max(
    maxDistance,
    (1 - minMatchPercent / 100) / 0.30 + 0.015
  );

  if (confidence >= minMatchPercent && bestDistance <= thresholdMaxDistance) {
    return {
      matched: {
        student: bestStudent,
        distance: bestDistance,
        confidence,
      },
      student: bestStudent,
      nearestStudent: null,
      nearestConfidence: confidence,
      nearestDistance: bestDistance,
      belowThreshold: false,
    };
  }

  // Strictly reject below threshold: never return or redirect to any student identity
  return {
    matched: null,
    student: null,
    nearestStudent: null,
    nearestConfidence: confidence,
    nearestDistance: bestDistance,
    belowThreshold: confidence >= 35,
  };
}

export function matchDescriptorAgainstStudents(
  queryDescriptor: Float32Array | number[],
  candidates: Array<{ student: Student; descriptor: number[] }>,
  maxDistance = 0.50,
  minMatchPercent = 90
): { student: Student; distance: number; confidence: number } | null {
  return evaluateDescriptorMatch(queryDescriptor, candidates, {
    maxDistance,
    minMatchPercent,
  }).matched;
}

export async function detectAndMatchFacesOnVideo(
  video: HTMLVideoElement,
  candidates: Array<{ student: Student; descriptor: number[] }>,
  maxDistance = 0.50,
  minMatchPercent = 90
): Promise<DetectedFaceMatch[]> {
  await loadFaceRecognitionModels();
  if (video.readyState < 2 || video.videoWidth === 0 || video.videoHeight === 0) {
    return [];
  }

  const detectorOpts = new faceapi.TinyFaceDetectorOptions({
    inputSize: 320,
    scoreThreshold: 0.45,
  });

  const detections = await faceapi
    .detectAllFaces(video, detectorOpts)
    .withFaceLandmarks()
    .withFaceDescriptors();

  return detections.map((det) => {
    const descArr = roundDescriptor(det.descriptor);
    const evalRes = evaluateDescriptorMatch(det.descriptor, candidates, {
      maxDistance,
      minMatchPercent,
    });
    const { x, y, width, height } = det.detection.box;
    return {
      box: { x, y, width, height },
      descriptor: descArr,
      score: det.detection.score,
      matchedStudent: evalRes.matched ? evalRes.matched.student : null,
      distance: evalRes.matched ? evalRes.matched.distance : evalRes.nearestDistance,
      confidence: evalRes.matched ? evalRes.matched.confidence : 0,
      nearestStudent: null,
      nearestConfidence: evalRes.nearestConfidence,
      belowThreshold: evalRes.belowThreshold,
    };
  });
}

export function getVideoWaitCooldownMs(): number {
  return isIOSDevice() ? 250 : 40;
}

export async function startFaceCameraStream(
  videoEl: HTMLVideoElement,
  preferredCameraId?: string,
  preferredFacingMode: 'user' | 'environment' = 'user'
): Promise<{ stream: MediaStream; activeCameraId: string }> {
  if (typeof window !== 'undefined' && !window.isSecureContext) {
    throw new Error('Akses kamera memerlukan koneksi HTTPS atau localhost.');
  }
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    throw new Error('Browser ini tidak mendukung akses kamera langsung (getUserMedia).');
  }

  const ios = isIOSDevice();

  // Enforce iOS Safari / WebKit inline muted autoplay attributes before attaching stream
  videoEl.setAttribute('playsinline', 'true');
  videoEl.setAttribute('webkit-playsinline', 'true');
  videoEl.setAttribute('muted', 'true');
  videoEl.setAttribute('autoplay', 'true');
  videoEl.playsInline = true;
  videoEl.muted = true;
  videoEl.autoplay = true;

  const attempts: MediaStreamConstraints[] = [];
  if (preferredCameraId) {
    attempts.push({
      video: {
        deviceId: ios ? { ideal: preferredCameraId } : { exact: preferredCameraId },
        width: { ideal: 1280 },
        height: { ideal: 720 },
      },
      audio: false,
    });
    attempts.push({
      video: { deviceId: ios ? { ideal: preferredCameraId } : { exact: preferredCameraId } },
      audio: false,
    });
  }
  attempts.push({
    video: { facingMode: preferredFacingMode, width: { ideal: 1280 }, height: { ideal: 720 } },
    audio: false,
  });
  attempts.push({
    video: { facingMode: preferredFacingMode, width: { ideal: 640 }, height: { ideal: 480 } },
    audio: false,
  });
  attempts.push({
    video: { facingMode: preferredFacingMode },
    audio: false,
  });
  attempts.push({
    video: true,
    audio: false,
  });

  let stream: MediaStream | null = null;
  let lastError: unknown = null;

  for (const constraints of attempts) {
    try {
      stream = await navigator.mediaDevices.getUserMedia(constraints);
      break;
    } catch (err) {
      lastError = err;
    }
  }

  if (!stream) {
    throw lastError || new Error('Gagal mengakses kamera perangkat.');
  }

  videoEl.srcObject = stream;
  await new Promise<void>((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(safetyTimer);
      videoEl.play().catch(() => {}).finally(() => resolve());
    };
    const safetyTimer = window.setTimeout(finish, 2400);

    if (videoEl.readyState >= 1 && videoEl.videoWidth > 0) {
      finish();
    } else {
      videoEl.onloadedmetadata = () => {
        if (videoEl.videoWidth > 0) {
          finish();
        } else {
          videoEl.play().catch(() => {});
        }
      };
      videoEl.onloadeddata = finish;
      videoEl.oncanplay = finish;
    }
  });

  const track = stream.getVideoTracks()[0];
  const activeCameraId = track?.getSettings?.().deviceId || preferredCameraId || '';
  return { stream, activeCameraId };
}

export function stopFaceCameraStream(
  stream: MediaStream | null,
  videoEl?: HTMLVideoElement | null
): void {
  if (stream) {
    stream.getTracks().forEach((track) => {
      try {
        track.stop();
      } catch {
        // Ignore stop errors
      }
    });
  }
  if (videoEl) {
    try {
      videoEl.pause();
      videoEl.srcObject = null;
    } catch {
      // Ignore cleanup errors
    }
  }
}
