import React, { useState } from 'react';
import {
  CheckCircle2,
  Download,
  HardDriveDownload,
  Laptop,
  Loader2,
  MonitorDown,
  Share,
  ShieldCheck,
  Smartphone,
  Usb,
  X,
} from 'lucide-react';
import { usePWAInstall } from '../../hooks/usePWAInstall';
import {
  downloadOfflineInstallerPackage,
  OfflineInstallerDownloadResult,
} from '../../utils/offlineInstallerClient';

interface OfflineInstallerModalProps {
  isOpen: boolean;
  onClose: () => void;
  defaultIncludeSchoolData?: boolean;
  onNotify?: (msg: string, type?: 'success' | 'error') => void;
}

export const OfflineInstallerModal: React.FC<OfflineInstallerModalProps> = ({
  isOpen,
  onClose,
  defaultIncludeSchoolData = true,
  onNotify,
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [includeSchoolData, setIncludeSchoolData] = useState<boolean>(defaultIncludeSchoolData);
  const [isDownloading, setIsDownloading] = useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<string>('');
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [downloadResult, setDownloadResult] = useState<OfflineInstallerDownloadResult | null>(null);

  if (!isOpen) return null;

  const handleInstallPwaHere = async () => {
    const accepted = await install();
    if (accepted) {
      onNotify?.('SERBU 21 berhasil dipasang sebagai aplikasi di perangkat ini!', 'success');
    }
  };

  const handleDownloadZip = async () => {
    if (isDownloading) return;
    setIsDownloading(true);
    setErrorMessage('');
    setDownloadResult(null);
    setStatusMessage('Menyiapkan paket instalasi SERBU 21 Offline...');
    try {
      const result = await downloadOfflineInstallerPackage({
        includeSchoolData,
        onStatus: (msg) => setStatusMessage(msg),
      });
      setDownloadResult(result);
      setStatusMessage('');
      onNotify?.(
        result.mode === 'full_server_bundle'
          ? `Paket installer offline lengkap (${result.fileName}) berhasil diunduh!`
          : `Paket launcher offline (${result.fileName}) berhasil diunduh.`,
        'success'
      );
    } catch (err: any) {
      const msg = err?.message || 'Gagal membuat paket installer offline.';
      setErrorMessage(msg);
      setStatusMessage('');
      onNotify?.(msg, 'error');
    } finally {
      setIsDownloading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[995] flex items-center justify-center bg-slate-950/70 backdrop-blur-xs p-3 sm:p-4 text-slate-800 no-print"
      role="dialog"
      aria-modal="true"
      aria-labelledby="offline-installer-title"
    >
      <div className="w-full max-w-2xl max-h-[92vh] overflow-y-auto rounded-3xl bg-white shadow-2xl border border-slate-200">
        {/* Header Modal */}
        <div className="sticky top-0 z-10 flex items-center justify-between gap-3 bg-gradient-to-r from-rose-700 via-rose-600 to-red-600 text-white px-5 sm:px-6 py-4 rounded-t-3xl">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-white/15 border border-white/25 flex items-center justify-center shrink-0">
              <MonitorDown className="w-5 h-5 text-yellow-300" />
            </div>
            <div className="min-w-0">
              <h3 id="offline-installer-title" className="font-display font-black text-base sm:text-lg truncate">
                Install SERBU 21 &amp; Paket Offline Komputer Lain
              </h3>
              <p className="text-[11px] text-rose-100 truncate">
                Pasang di perangkat ini atau salin ke komputer lain tanpa internet via Flashdisk
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl bg-white/15 hover:bg-white/25 text-white transition cursor-pointer shrink-0"
            aria-label="Tutup modal instalasi offline"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 sm:p-6 space-y-5">
          {/* Opsi 1: Install Langsung di Perangkat Ini (PWA) */}
          <div className="p-4 sm:p-5 rounded-2xl bg-emerald-50/70 border border-emerald-200 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
                  <Laptop className="w-4 h-4" />
                </div>
                <div>
                  <h4 className="font-display font-black text-sm text-slate-900">
                    1. Pasang di Perangkat Ini (Aplikasi Desktop / HP)
                  </h4>
                  <p className="text-[11px] text-slate-600">
                    Membuat ikon SERBU 21 di Desktop / Start Menu agar tetap terbuka meski offline.
                  </p>
                </div>
              </div>
              {isInstalled && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-600 text-white text-[10px] font-black">
                  <CheckCircle2 className="w-3 h-3" /> Sudah Terpasang
                </span>
              )}
            </div>

            {isInstalled ? (
              <p className="text-xs text-emerald-900 bg-white border border-emerald-200 rounded-xl px-3.5 py-2.5">
                Perangkat ini sudah menjalankan SERBU 21 sebagai aplikasi terpasang (PWA). Anda dapat mengunduh paket di bawah jika ingin memasang di komputer lain.
              </p>
            ) : isInstallable ? (
              <button
                type="button"
                onClick={() => void handleInstallPwaHere()}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-display font-black text-xs shadow-sm transition cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>Install Aplikasi Sekarang (1 Klik)</span>
              </button>
            ) : isIOS ? (
              <div className="text-xs text-slate-700 bg-white border border-emerald-200 rounded-xl p-3 space-y-1.5">
                <div className="font-extrabold text-slate-900 flex items-center gap-1.5">
                  <Smartphone className="w-3.5 h-3.5 text-rose-600" />
                  <span>Panduan iPhone / iPad (Safari):</span>
                </div>
                <p>
                  Ketuk ikon <strong className="inline-flex items-center gap-1"><Share className="w-3 h-3 text-sky-600" /> Share</strong> di bilah Safari lalu pilih <strong>Tambahkan ke Layar Utama</strong>.
                </p>
              </div>
            ) : (
              <div className="text-xs text-slate-700 bg-white border border-emerald-200 rounded-xl px-3.5 py-2.5 leading-relaxed">
                Klik ikon <strong>Install App</strong> di sisi kanan bilah alamat browser Chrome/Edge, atau gunakan <strong>Paket Installer Offline (.ZIP)</strong> di bawah untuk membuat shortcut Desktop di komputer mana saja.
              </div>
            )}
          </div>

          {/* Opsi 2: Paket Installer Offline Portable untuk Komputer Lain */}
          <div className="p-4 sm:p-5 rounded-2xl bg-gradient-to-br from-sky-50 via-white to-indigo-50/70 border-2 border-sky-200 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-sky-600 text-white flex items-center justify-center shrink-0 shadow-xs">
                <Usb className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[10px] font-black uppercase bg-sky-100 text-sky-800 px-2 py-0.5 rounded-full">
                    Portable Offline Installer (.ZIP)
                  </span>
                  <span className="text-[10px] font-bold bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-full">
                    Tanpa Node / Tanpa Internet
                  </span>
                </div>
                <h4 className="font-display font-black text-sm sm:text-base text-slate-900">
                  2. Unduh Paket Installer untuk Komputer Lain (Windows / Mac / Linux)
                </h4>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Menghasilkan file <strong>.ZIP</strong> lengkap berisi aplikasi SERBU 21 siap pakai, server lokal Windows tanpa instalasi tambahan, pembuat ikon Desktop, dan panduan offline.
                </p>
              </div>
            </div>

            <label className="flex items-start gap-2.5 p-3 rounded-xl bg-white border border-sky-200 cursor-pointer hover:border-sky-400 transition">
              <input
                type="checkbox"
                checked={includeSchoolData}
                onChange={(e) => setIncludeSchoolData(e.target.checked)}
                className="mt-0.5 w-4 h-4 accent-sky-600 rounded cursor-pointer shrink-0"
              />
              <div className="text-xs">
                <div className="font-extrabold text-slate-900">
                  Sertakan Cadangan Data Sekolah Saat Ini (<code className="font-mono text-sky-700">data/cadangan-serbu21.json</code>)
                </div>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Disarankan agar data siswa, guru, CP/TP, nilai, dan e-Rapor di komputer baru bisa langsung dipulihkan secara offline.
                </p>
              </div>
            </label>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={isDownloading}
                onClick={() => void handleDownloadZip()}
                className="inline-flex items-center gap-2 px-5 py-3 rounded-2xl bg-sky-600 hover:bg-sky-700 disabled:opacity-60 text-white font-display font-black text-xs sm:text-sm shadow-md shadow-sky-600/20 transition cursor-pointer"
              >
                {isDownloading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <HardDriveDownload className="w-4 h-4" />
                )}
                <span>
                  {isDownloading
                    ? 'Membuat Paket Offline (.ZIP)...'
                    : 'Unduh Paket SERBU 21 Offline (.ZIP)'}
                </span>
              </button>
              {statusMessage && (
                <span className="text-xs font-bold text-sky-700 animate-pulse">{statusMessage}</span>
              )}
            </div>

            {errorMessage && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-bold text-rose-800">
                {errorMessage}
              </div>
            )}

            {downloadResult && (
              <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-950 space-y-1">
                <div className="font-black flex items-center gap-1.5 text-emerald-800">
                  <ShieldCheck className="w-4 h-4 shrink-0" />
                  <span>
                    {downloadResult.mode === 'full_server_bundle'
                      ? 'Paket Installer Offline Lengkap Berhasil Diunduh!'
                      : 'Paket Launcher & Data Offline Berhasil Diunduh'}
                  </span>
                </div>
                <p className="text-[11px] text-emerald-900">
                  Berkas: <strong className="font-mono">{downloadResult.fileName}</strong> (
                  {(downloadResult.sizeBytes / (1024 * 1024)).toFixed(2)} MB)
                  {downloadResult.includedSchoolData ? ' • Termasuk snapshot data sekolah (.JSON)' : ''}
                </p>
              </div>
            )}

            {/* Langkah Pemasangan di Komputer Tujuan */}
            <div className="p-3.5 rounded-xl bg-white/90 border border-slate-200 space-y-2">
              <div className="font-display font-black text-xs text-slate-800">
                Langkah Pasang di Komputer Lain (Windows 10 / 11):
              </div>
              <ol className="text-[11px] text-slate-600 space-y-1 list-decimal list-inside leading-relaxed">
                <li>
                  Salin file <strong className="text-slate-900">.ZIP</strong> ke Flashdisk lalu ekstrak di komputer tujuan (misal ke <code className="font-mono bg-slate-100 px-1 rounded">D:\SERBU-21-Offline</code>).
                </li>
                <li>
                  Klik 2x <strong className="font-mono text-slate-900">PASANG-SHORTCUT-DESKTOP.bat</strong> untuk membuat ikon <em>SERBU 21 Offline</em> di Desktop.
                </li>
                <li>
                  Klik 2x <strong className="font-mono text-slate-900">JALANKAN-SERBU-21.bat</strong> — aplikasi terbuka langsung sebagai jendela desktop tanpa internet!
                </li>
              </ol>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
