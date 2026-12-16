import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import JSZip from 'jszip';
import { build as viteBuild, createServer as createViteServer } from 'vite';
import {
  processSarahRequest,
  processSarahStreamRequest,
} from './netlify/functions/sarah-ai.js';
import {
  OFFLINE_LINUX_SH,
  OFFLINE_MAC_COMMAND,
  OFFLINE_README_TXT,
  OFFLINE_SERVER_PS1,
  OFFLINE_WIN_RUN_BAT,
  OFFLINE_WIN_SHORTCUT_BAT,
} from './src/utils/offlineInstallerTemplates.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let activeOfflineBuildPromise: Promise<void> | null = null;

async function getLatestMtimeMs(targetPath: string): Promise<number> {
  try {
    const stat = await fs.promises.stat(targetPath);
    let maxMtime = stat.mtimeMs;
    if (stat.isDirectory()) {
      const entries = await fs.promises.readdir(targetPath, { withFileTypes: true });
      for (const entry of entries) {
        if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === '.git') continue;
        const childMax = await getLatestMtimeMs(path.join(targetPath, entry.name));
        if (childMax > maxMtime) maxMtime = childMax;
      }
    }
    return maxMtime;
  } catch {
    return 0;
  }
}

async function ensureOfflineDistBuilt(isProd: boolean): Promise<string> {
  const distDir = path.resolve(__dirname, 'dist');
  const distIndexPath = path.join(distDir, 'index.html');
  let needsBuild = !fs.existsSync(distIndexPath);

  if (!needsBuild && !isProd) {
    const distStat = await fs.promises.stat(distIndexPath).catch(() => null);
    if (!distStat) {
      needsBuild = true;
    } else {
      const [srcMtime, indexMtime, viteMtime] = await Promise.all([
        getLatestMtimeMs(path.resolve(__dirname, 'src')),
        getLatestMtimeMs(path.resolve(__dirname, 'index.html')),
        getLatestMtimeMs(path.resolve(__dirname, 'vite.config.ts')),
      ]);
      const latestInputMtime = Math.max(srcMtime, indexMtime, viteMtime);
      if (latestInputMtime > distStat.mtimeMs) {
        needsBuild = true;
      }
    }
  }

  if (needsBuild) {
    if (!activeOfflineBuildPromise) {
      activeOfflineBuildPromise = (async () => {
        console.log('[SERBU 21 Offline] Membangun dist/ terbaru untuk paket installer offline...');
        await viteBuild({ root: __dirname, logLevel: 'warn' });
      })().finally(() => {
        activeOfflineBuildPromise = null;
      });
    }
    await activeOfflineBuildPromise;
  }

  if (!fs.existsSync(distIndexPath)) {
    throw new Error('Direktori build aplikasi offline (dist/index.html) tidak tersedia.');
  }

  return distDir;
}

function shouldSkipOfflineDistEntry(relPosixPath: string): boolean {
  const normalized = relPosixPath.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!normalized) return false;
  return (
    normalized === 'assets/aistudio' ||
    normalized.startsWith('assets/aistudio/') ||
    normalized.endsWith('.map')
  );
}

async function addDistDirectoryToZip(
  dirPath: string,
  zipFolder: JSZip,
  relBase = ''
): Promise<void> {
  const entries = await fs.promises.readdir(dirPath, { withFileTypes: true });
  for (const entry of entries) {
    const relPosix = relBase ? `${relBase}/${entry.name}` : entry.name;
    if (shouldSkipOfflineDistEntry(relPosix)) continue;
    const fullPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      await addDistDirectoryToZip(fullPath, zipFolder.folder(entry.name)!, relPosix);
    } else if (entry.isFile()) {
      const data = await fs.promises.readFile(fullPath);
      zipFolder.file(entry.name, data);
    }
  }
}

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;
  const isProd = process.env.NODE_ENV === 'production';

  const handleOfflineInstallerDownload = async (req: express.Request, res: express.Response) => {
    try {
      const distDir = await ensureOfflineDistBuilt(isProd);
      const zip = new JSZip();
      const root = zip.folder('SERBU-21-Offline')!;
      const appFolder = root.folder('app')!;

      await addDistDirectoryToZip(distDir, appFolder);

      root.file('server-offline.ps1', OFFLINE_SERVER_PS1);
      root.file('JALANKAN-SERBU-21.bat', OFFLINE_WIN_RUN_BAT);
      root.file('PASANG-SHORTCUT-DESKTOP.bat', OFFLINE_WIN_SHORTCUT_BAT);
      root.file('JALANKAN-SERBU-21.command', OFFLINE_MAC_COMMAND, { unixPermissions: '755' });
      root.file('jalankan-serbu21.sh', OFFLINE_LINUX_SH, { unixPermissions: '755' });
      root.file('PANDUAN-INSTALASI-OFFLINE.txt', OFFLINE_README_TXT);

      const includeSchoolData = req.body?.includeSchoolData !== false;
      const backupJson = typeof req.body?.backupJson === 'string' ? req.body.backupJson : '';
      if (includeSchoolData && backupJson.trim().length > 2) {
        root.folder('data')!.file('cadangan-serbu21.json', backupJson);
      }

      const zipBuffer = await zip.generateAsync({
        type: 'nodebuffer',
        compression: 'DEFLATE',
        compressionOptions: { level: 6 },
      });

      res.status(200);
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', 'attachment; filename="SERBU-21-Offline-Installer.zip"');
      res.setHeader('Cache-Control', 'no-store');
      res.send(zipBuffer);
    } catch (error: any) {
      console.error('[offline-installer Express route error]:', error?.message || error);
      if (!res.headersSent) {
        res.status(500).json({
          error: error?.message || 'Gagal membuat paket installer offline SERBU 21.',
        });
      }
    }
  };

  app.post(
    '/api/offline-installer/download',
    express.json({ limit: '50mb' }),
    handleOfflineInstallerDownload
  );
  app.get('/api/offline-installer/download', handleOfflineInstallerDownload);

  app.use(express.json({ limit: '8mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'serbu21-sarah-ai' });
  });

  const isAllowedGoogleDownloadUrl = (rawUrl: string): boolean => {
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol !== 'https:') return false;
      const host = parsed.hostname.toLowerCase();
      return (
        host === 'drive.google.com' ||
        host === 'docs.google.com' ||
        host === 'drive.usercontent.google.com' ||
        host.endsWith('.usercontent.google.com') ||
        host.endsWith('.googleusercontent.com') ||
        host.endsWith('.googledrive.com')
      );
    } catch {
      return false;
    }
  };

  const extractHtmlInputValue = (html: string, fieldName: string): string | null => {
    const escaped = fieldName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const nameFirst = new RegExp(
      `<input[^>]*\\bname=["']${escaped}["'][^>]*\\bvalue=["']([^"']*)["'][^>]*>`,
      'i'
    );
    const valueFirst = new RegExp(
      `<input[^>]*\\bvalue=["']([^"']*)["'][^>]*\\bname=["']${escaped}["'][^>]*>`,
      'i'
    );
    const match = html.match(nameFirst) || html.match(valueFirst);
    return match ? match[1] : null;
  };

  const fetchGoogleMediaBuffer = async (
    initialUrl: string,
    signal: AbortSignal
  ): Promise<{ buffer: Buffer; contentType: string } | null> => {
    const MAX_BYTES = 45 * 1024 * 1024;
    let currentUrl = initialUrl;

    for (let hop = 0; hop < 7; hop += 1) {
      if (!isAllowedGoogleDownloadUrl(currentUrl)) {
        return null;
      }

      const resp = await fetch(currentUrl, {
        method: 'GET',
        redirect: 'manual',
        signal,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
          Accept:
            'application/pdf,application/vnd.openxmlformats-officedocument.presentationml.presentation,application/octet-stream,*/*',
        },
      });

      if (resp.status >= 300 && resp.status < 400) {
        const location = resp.headers.get('location');
        if (!location) return null;
        const resolved = new URL(location, currentUrl).toString();
        if (!isAllowedGoogleDownloadUrl(resolved)) {
          return null;
        }
        currentUrl = resolved;
        continue;
      }

      if (!resp.ok) {
        return null;
      }

      const contentLength = Number(resp.headers.get('content-length') || 0);
      if (contentLength > MAX_BYTES) {
        throw new Error('Ukuran file media terlalu besar (maksimal 45 MB).');
      }

      const contentType = (resp.headers.get('content-type') || '').toLowerCase();
      const arrayBuf = await resp.arrayBuffer();
      if (arrayBuf.byteLength > MAX_BYTES) {
        throw new Error('Ukuran file media terlalu besar (maksimal 45 MB).');
      }
      const buffer = Buffer.from(arrayBuf);

      // Deteksi halaman konfirmasi unduhan Google Drive untuk file berukuran besar
      if (contentType.includes('text/html') || buffer.subarray(0, 15).toString('utf8').toLowerCase().includes('<!doctype html')) {
        const htmlSnippet = buffer.toString('utf8', 0, Math.min(buffer.length, 24576));
        const formActionMatch = htmlSnippet.match(/<form[^>]*\baction=["'](https:\/\/[^"']+)["']/i);
        const confirmVal = extractHtmlInputValue(htmlSnippet, 'confirm');
        const uuidVal = extractHtmlInputValue(htmlSnippet, 'uuid');
        const idVal = extractHtmlInputValue(htmlSnippet, 'id');
        if (formActionMatch && idVal && isAllowedGoogleDownloadUrl(formActionMatch[1])) {
          const nextUrl = new URL(formActionMatch[1]);
          nextUrl.searchParams.set('id', idVal);
          nextUrl.searchParams.set('export', 'download');
          nextUrl.searchParams.set('confirm', confirmVal || 't');
          if (uuidVal) nextUrl.searchParams.set('uuid', uuidVal);
          currentUrl = nextUrl.toString();
          continue;
        }
        return null;
      }

      return { buffer, contentType };
    }

    return null;
  };

  app.get('/api/media-proxy', async (req, res) => {
    const rawFileId = String(req.query.fileId || '').trim();
    const rawKind = String(req.query.kind || 'file').trim().toLowerCase();

    if (!/^[a-zA-Z0-9_-]{8,150}$/.test(rawFileId)) {
      res.status(400).json({ error: 'ID file Google Drive tidak valid.' });
      return;
    }

    if (rawKind !== 'slides' && rawKind !== 'file') {
      res.status(400).json({ error: 'Parameter jenis media tidak valid.' });
      return;
    }

    const abortController = new AbortController();
    const onClose = () => {
      if (!res.writableEnded) abortController.abort();
    };
    res.on('close', onClose);

    try {
      const pdfExportUrl = `https://docs.google.com/presentation/d/${rawFileId}/export/pdf`;
      const driveCandidates = [
        `https://drive.usercontent.google.com/download?id=${rawFileId}&export=download&confirm=t`,
        `https://drive.google.com/uc?export=download&confirm=t&id=${rawFileId}`,
      ];

      const isPdfBuffer = (buf: Buffer) => buf.length >= 4 && buf.subarray(0, 4).toString('ascii') === '%PDF';
      const isZipBuffer = (buf: Buffer) =>
        buf.length >= 4 && buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04;

      const sendBinary = (buf: Buffer, mime: string) => {
        res.status(200);
        res.setHeader('Content-Type', mime);
        res.setHeader('Cache-Control', 'private, max-age=300');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.send(buf);
      };

      if (rawKind === 'slides') {
        const pdfExport = await fetchGoogleMediaBuffer(pdfExportUrl, abortController.signal);
        if (pdfExport && isPdfBuffer(pdfExport.buffer)) {
          sendBinary(pdfExport.buffer, 'application/pdf');
          return;
        }
      }

      let zipFallbackBuffer: Buffer | null = null;
      for (const candidate of driveCandidates) {
        const fetched = await fetchGoogleMediaBuffer(candidate, abortController.signal);
        if (fetched && fetched.buffer.length > 0) {
          if (isPdfBuffer(fetched.buffer)) {
            sendBinary(fetched.buffer, 'application/pdf');
            return;
          }
          if (isZipBuffer(fetched.buffer) && !zipFallbackBuffer) {
            zipFallbackBuffer = fetched.buffer;
            break;
          }
        }
      }

      // Untuk file PPTX di Google Drive, coba konversi PDF via Google Presentation Export agar layout/gambar tetap presisi
      const convertedPdf = await fetchGoogleMediaBuffer(pdfExportUrl, abortController.signal);
      if (convertedPdf && isPdfBuffer(convertedPdf.buffer)) {
        sendBinary(convertedPdf.buffer, 'application/pdf');
        return;
      }

      if (zipFallbackBuffer) {
        sendBinary(
          zipFallbackBuffer,
          'application/vnd.openxmlformats-officedocument.presentationml.presentation'
        );
        return;
      }

      if (!res.writableEnded) {
        res.status(422).json({
          error: 'File tidak dapat diekspor langsung sebagai slide PDF/PPTX. Pastikan izin berbagi Drive publik (Viewer).',
        });
      }
    } catch (error: any) {
      if (abortController.signal.aborted || error?.name === 'AbortError') return;
      if (!res.writableEnded) {
        res.status(502).json({
          error: error?.message || 'Gagal mengambil dokumen media ajar dari Google Drive.',
        });
      }
    } finally {
      res.off('close', onClose);
    }
  });

  const handleSarahRoute = async (req: express.Request, res: express.Response) => {
    const abortController = new AbortController();
    const onClientAbort = () => {
      if (!res.writableEnded) {
        abortController.abort();
      }
    };
    res.on('close', onClientAbort);

    try {
      const result = await processSarahRequest(req.body || {}, {
        signal: abortController.signal,
      });
      if (!res.writableEnded) {
        res.status(200).json(result);
      }
    } catch (error: any) {
      if (abortController.signal.aborted || error?.name === 'AbortError') {
        if (!res.writableEnded) {
          res.status(499).json({ error: 'Permintaan analisis SARAH dibatalkan.' });
        }
        return;
      }
      const statusCode = Number(error?.statusCode) || 500;
      console.error('[sarah-ai Express route error]:', error?.message || error);
      if (!res.writableEnded) {
        res.status(statusCode).json({
          error: error?.message || 'Terjadi kesalahan pada server SARAH AI.',
        });
      }
    } finally {
      res.off('close', onClientAbort);
    }
  };

  const handleSarahStreamRoute = async (req: express.Request, res: express.Response) => {
    const abortController = new AbortController();
    const onClientAbort = () => {
      if (!res.writableEnded) {
        abortController.abort();
      }
    };
    res.on('close', onClientAbort);

    let headersSent = false;
    const ensureStreamHeaders = () => {
      if (headersSent || res.writableEnded) return;
      headersSent = true;
      res.status(200);
      res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');
      if (typeof (res as any).flushHeaders === 'function') {
        (res as any).flushHeaders();
      }
    };

    try {
      const result = (await processSarahStreamRequest(req.body || {}, {
        signal: abortController.signal,
        onChunk: (delta: string) => {
          if (!delta || res.writableEnded || abortController.signal.aborted) return;
          ensureStreamHeaders();
          res.write(`${JSON.stringify({ type: 'chunk', text: delta })}\n`);
        },
      })) as Record<string, any>;

      if (!res.writableEnded) {
        ensureStreamHeaders();
        res.write(
          `${JSON.stringify({
            type: 'done',
            mode: result?.mode || 'general_chat',
            text: result?.text || result?.ringkasan || '',
            model: result?.model || '',
            fromCache: Boolean(result?.fromCache),
          })}\n`
        );
        res.end();
      }
    } catch (error: any) {
      if (abortController.signal.aborted || error?.name === 'AbortError') {
        if (!res.writableEnded) {
          if (headersSent) {
            res.write(`${JSON.stringify({ type: 'error', error: 'Permintaan analisis SARAH dibatalkan.' })}\n`);
            res.end();
          } else {
            res.status(499).json({ error: 'Permintaan analisis SARAH dibatalkan.' });
          }
        }
        return;
      }

      const statusCode = Number(error?.statusCode) || 500;
      const errMsg = error?.message || 'Terjadi kesalahan pada server SARAH AI.';
      console.error('[sarah-ai-stream Express route error]:', errMsg);
      if (!res.writableEnded) {
        if (headersSent) {
          res.write(`${JSON.stringify({ type: 'error', error: errMsg, statusCode })}\n`);
          res.end();
        } else {
          res.status(statusCode).json({ error: errMsg });
        }
      }
    } finally {
      res.off('close', onClientAbort);
    }
  };

  app.post('/.netlify/functions/sarah-ai', handleSarahRoute);
  app.post('/api/sarah-ai', handleSarahRoute);
  app.post('/api/sarah-ai-stream', handleSarahStreamRoute);
  app.post('/.netlify/functions/sarah-ai-stream', handleSarahStreamRoute);

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SERBU 21 server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start SERBU 21 server:', err);
  process.exit(1);
});
