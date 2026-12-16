import JSZip from 'jszip';
import {
  getStoredAttendance,
  getStoredCBTExams,
  getStoredCBTResults,
  getStoredStudents,
  getStoredTKAQuestions,
  getStoredTKAResults,
  getStoredTKASubmissions,
  getStoredTeachers,
  normalizeImmutableStorageKey,
  STORAGE_KEYS,
} from './storage';
import { APP_VERSION, APP_VERSION_FOOTER_TEXT } from './appVersion';
import { getLocalTodayStr } from './dateUtils';
import {
  OFFLINE_LINUX_SH,
  OFFLINE_MAC_COMMAND,
  OFFLINE_README_TXT,
  OFFLINE_SERVER_PS1,
  OFFLINE_WIN_RUN_BAT,
  OFFLINE_WIN_SHORTCUT_BAT,
} from './offlineInstallerTemplates';

export function buildOfflineBackupSnapshotJson(): string {
  const backupData: Record<string, any> = {};
  if (typeof window !== 'undefined' && window.localStorage) {
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i);
      if (
        key &&
        (key.startsWith('serbu21_data_') || key.startsWith('sekolahku_')) &&
        !key.endsWith('_in_idb')
      ) {
        const normalizedKey = normalizeImmutableStorageKey(key);
        try {
          backupData[normalizedKey] = JSON.parse(
            window.localStorage.getItem(key) || 'null'
          );
        } catch {
          backupData[normalizedKey] = window.localStorage.getItem(key);
        }
      }
    }
  }

  backupData[STORAGE_KEYS.TKA_QUESTIONS] = getStoredTKAQuestions();
  backupData[STORAGE_KEYS.CBT_EXAMS] = getStoredCBTExams();
  backupData[STORAGE_KEYS.STUDENTS] = getStoredStudents();
  backupData[STORAGE_KEYS.TEACHERS] = getStoredTeachers();
  backupData[STORAGE_KEYS.ATTENDANCE] = getStoredAttendance();
  backupData[STORAGE_KEYS.TKA_SUBMISSIONS] = getStoredTKASubmissions();
  backupData[STORAGE_KEYS.CBT_RESULTS] = getStoredCBTResults();
  backupData[STORAGE_KEYS.TKA_RESULTS] = getStoredTKAResults();
  backupData.serbu21_data_backup_metadata = {
    appName: 'SERBU 21',
    schoolName: 'SDN Rawa Badak Utara 21',
    npsn: '20100673',
    appVersion: APP_VERSION,
    releaseName: APP_VERSION_FOOTER_TEXT,
    exportedAt: new Date().toISOString(),
  };

  return JSON.stringify(backupData, null, 2);
}

export interface OfflineInstallerDownloadResult {
  mode: 'full_server_bundle' | 'launcher_and_data_fallback';
  fileName: string;
  sizeBytes: number;
  includedSchoolData: boolean;
}

function triggerBlobDownload(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export async function downloadOfflineInstallerPackage(options: {
  includeSchoolData?: boolean;
  onStatus?: (msg: string) => void;
}): Promise<OfflineInstallerDownloadResult> {
  const { includeSchoolData = true, onStatus } = options;
  const dateStamp = getLocalTodayStr();
  let backupJson: string | undefined;

  if (includeSchoolData) {
    onStatus?.('Menyiapkan snapshot data sekolah...');
    backupJson = buildOfflineBackupSnapshotJson();
  }

  onStatus?.('Menyiapkan paket aplikasi SERBU 21 Offline (.ZIP)...');

  try {
    const resp = await fetch('/api/offline-installer/download', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        includeSchoolData,
        backupJson,
      }),
    });

    const contentType = (resp.headers.get('content-type') || '').toLowerCase();
    if (resp.ok && (contentType.includes('application/zip') || contentType.includes('application/octet-stream'))) {
      onStatus?.('Mengunduh arsip installer lengkap...');
      const blob = await resp.blob();
      const fileName = `SERBU-21-Offline-Installer-${dateStamp}.zip`;
      triggerBlobDownload(blob, fileName);
      return {
        mode: 'full_server_bundle',
        fileName,
        sizeBytes: blob.size,
        includedSchoolData: Boolean(backupJson),
      };
    }
  } catch {
    // Fallback ke pembuatan paket launcher + data lokal di browser bila endpoint server tidak tersedia
  }

  onStatus?.('Membuat paket Launcher & Data Offline di browser...');
  const zip = new JSZip();
  const root = zip.folder('SERBU-21-Offline')!;
  root.file('server-offline.ps1', OFFLINE_SERVER_PS1);
  root.file('JALANKAN-SERBU-21.bat', OFFLINE_WIN_RUN_BAT);
  root.file('PASANG-SHORTCUT-DESKTOP.bat', OFFLINE_WIN_SHORTCUT_BAT);
  root.file('JALANKAN-SERBU-21.command', OFFLINE_MAC_COMMAND, { unixPermissions: '755' });
  root.file('jalankan-serbu21.sh', OFFLINE_LINUX_SH, { unixPermissions: '755' });
  root.file('PANDUAN-INSTALASI-OFFLINE.txt', OFFLINE_README_TXT);

  if (backupJson) {
    root.folder('data')!.file('cadangan-serbu21.json', backupJson);
  }

  const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
  const fileName = `SERBU-21-Launcher-Data-Offline-${dateStamp}.zip`;
  triggerBlobDownload(blob, fileName);

  return {
    mode: 'launcher_and_data_fallback',
    fileName,
    sizeBytes: blob.size,
    includedSchoolData: Boolean(backupJson),
  };
}
