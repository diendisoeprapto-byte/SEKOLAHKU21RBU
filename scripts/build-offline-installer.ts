import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import JSZip from 'jszip';
import { build as viteBuild } from 'vite';
import {
  OFFLINE_LINUX_SH,
  OFFLINE_MAC_COMMAND,
  OFFLINE_README_TXT,
  OFFLINE_SERVER_PS1,
  OFFLINE_WIN_RUN_BAT,
  OFFLINE_WIN_SHORTCUT_BAT,
} from '../src/utils/offlineInstallerTemplates.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const OUTPUT_DIR = path.join(ROOT_DIR, 'offline-installer');
const UNPACKED_APP_DIR = path.join(OUTPUT_DIR, 'SERBU-21-Offline');
const ZIP_OUTPUT_PATH = path.join(OUTPUT_DIR, 'SERBU-21-Offline-Installer.zip');

function shouldSkipDistEntry(relPosixPath: string): boolean {
  const normalized = relPosixPath.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!normalized) return false;
  return (
    normalized === 'assets/aistudio' ||
    normalized.startsWith('assets/aistudio/') ||
    normalized.endsWith('.map')
  );
}

async function copyDistAndAddToZip(
  srcDir: string,
  destAppDir: string,
  zipAppFolder: JSZip,
  relBase = ''
): Promise<{ fileCount: number; totalBytes: number }> {
  let fileCount = 0;
  let totalBytes = 0;

  await fs.promises.mkdir(destAppDir, { recursive: true });
  const entries = await fs.promises.readdir(srcDir, { withFileTypes: true });

  for (const entry of entries) {
    const relPosix = relBase ? `${relBase}/${entry.name}` : entry.name;
    if (shouldSkipDistEntry(relPosix)) {
      continue;
    }

    const srcPath = path.join(srcDir, entry.name);
    const destPath = path.join(destAppDir, entry.name);

    if (entry.isDirectory()) {
      const subFolder = zipAppFolder.folder(entry.name)!;
      const subStats = await copyDistAndAddToZip(srcPath, destPath, subFolder, relPosix);
      fileCount += subStats.fileCount;
      totalBytes += subStats.totalBytes;
    } else if (entry.isFile()) {
      const buf = await fs.promises.readFile(srcPath);
      await fs.promises.writeFile(destPath, buf);
      zipAppFolder.file(entry.name, buf);
      fileCount += 1;
      totalBytes += buf.byteLength;
    }
  }

  return { fileCount, totalBytes };
}

async function main() {
  console.log('[SERBU 21 Offline] 1/3 Membangun aplikasi produksi (Vite + PWA)...');
  await viteBuild({ root: ROOT_DIR, logLevel: 'info' });

  if (!fs.existsSync(path.join(DIST_DIR, 'index.html'))) {
    throw new Error('Build selesai namun dist/index.html tidak ditemukan.');
  }

  console.log('[SERBU 21 Offline] 2/3 Menyiapkan folder & launcher Windows/macOS/Linux...');
  await fs.promises.rm(UNPACKED_APP_DIR, { recursive: true, force: true });
  await fs.promises.mkdir(OUTPUT_DIR, { recursive: true });

  const zip = new JSZip();
  const zipRoot = zip.folder('SERBU-21-Offline')!;
  const zipApp = zipRoot.folder('app')!;

  const { fileCount, totalBytes } = await copyDistAndAddToZip(
    DIST_DIR,
    path.join(UNPACKED_APP_DIR, 'app'),
    zipApp
  );

  const launcherFiles: Array<{ name: string; content: string; executable?: boolean }> = [
    { name: 'server-offline.ps1', content: OFFLINE_SERVER_PS1 },
    { name: 'JALANKAN-SERBU-21.bat', content: OFFLINE_WIN_RUN_BAT },
    { name: 'PASANG-SHORTCUT-DESKTOP.bat', content: OFFLINE_WIN_SHORTCUT_BAT },
    { name: 'JALANKAN-SERBU-21.command', content: OFFLINE_MAC_COMMAND, executable: true },
    { name: 'jalankan-serbu21.sh', content: OFFLINE_LINUX_SH, executable: true },
    { name: 'PANDUAN-INSTALASI-OFFLINE.txt', content: OFFLINE_README_TXT },
  ];

  for (const file of launcherFiles) {
    const targetPath = path.join(UNPACKED_APP_DIR, file.name);
    await fs.promises.writeFile(targetPath, file.content, 'utf8');
    if (file.executable) {
      try {
        await fs.promises.chmod(targetPath, 0o755);
      } catch {
        // Ignore chmod errors on non-POSIX filesystems
      }
      zipRoot.file(file.name, file.content, { unixPermissions: '755' });
    } else {
      zipRoot.file(file.name, file.content);
    }
  }

  console.log('[SERBU 21 Offline] 3/3 Mengompres paket SERBU-21-Offline-Installer.zip...');
  const zipBuffer = await zip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });
  await fs.promises.writeFile(ZIP_OUTPUT_PATH, zipBuffer);

  const rawMb = (totalBytes / (1024 * 1024)).toFixed(2);
  const zipMb = (zipBuffer.byteLength / (1024 * 1024)).toFixed(2);
  console.log('');
  console.log('===============================================================');
  console.log(' PAKET INSTALLER OFFLINE SERBU 21 BERHASIL DIBUAT!');
  console.log('===============================================================');
  console.log(` Total berkas aplikasi : ${fileCount} file (${rawMb} MB)`);
  console.log(` File ZIP Siap Salin   : ${ZIP_OUTPUT_PATH} (${zipMb} MB)`);
  console.log(` Folder Siap Jalankan  : ${UNPACKED_APP_DIR}`);
  console.log('---------------------------------------------------------------');
  console.log(' Salin ZIP ke Flashdisk -> Ekstrak di PC lain -> Jalankan:');
  console.log('   PASANG-SHORTCUT-DESKTOP.bat  &  JALANKAN-SERBU-21.bat');
  console.log('===============================================================');
}

main().catch((err) => {
  console.error('[SERBU 21 Offline] Gagal membuat paket installer:', err);
  process.exit(1);
});
