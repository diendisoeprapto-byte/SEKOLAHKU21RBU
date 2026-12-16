import React, { useState } from 'react';
import { Download, MonitorDown, WifiOff } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../../hooks/usePWAInstall';
import { OfflineInstallerModal } from './OfflineInstallerModal';

interface PWAInstallButtonProps {
  variant?: 'header' | 'dropdown' | 'login';
  onActionComplete?: () => void;
  defaultIncludeSchoolData?: boolean;
  onNotify?: (msg: string, type?: 'success' | 'error') => void;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  variant = 'header',
  onActionComplete,
  defaultIncludeSchoolData = true,
  onNotify,
}) => {
  const { isInstallable, isInstalled } = usePWAInstall();
  const [isModalOpen, setIsModalOpen] = useState(false);

  const openOfflineModal = () => {
    setIsModalOpen(true);
  };

  const closeOfflineModal = () => {
    setIsModalOpen(false);
    onActionComplete?.();
  };

  // Di bilah atas (header), sembunyikan hanya jika sudah berjalan di dalam jendela aplikasi PWA terpasang
  if (variant === 'header' && isInstalled) {
    return null;
  }

  return (
    <>
      {variant === 'dropdown' ? (
        <button
          type="button"
          onClick={openOfflineModal}
          className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-2xl text-left text-xs font-bold text-slate-700 hover:bg-emerald-50 hover:text-emerald-800 transition cursor-pointer"
        >
          <div className="w-8 h-8 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
            <MonitorDown className="w-4 h-4" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="font-extrabold text-slate-800">
              {isInstalled ? 'Paket Installer Offline (PC Lain)' : 'Install App & Paket Offline'}
            </div>
            <div className="text-[10px] text-slate-400 font-medium">
              Pasang di perangkat ini atau unduh .ZIP offline
            </div>
          </div>
        </button>
      ) : variant === 'login' ? (
        <button
          type="button"
          onClick={openOfflineModal}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-display font-black shadow-sm transition cursor-pointer"
        >
          {isInstallable ? (
            <Download className="w-3.5 h-3.5" />
          ) : (
            <MonitorDown className="w-3.5 h-3.5" />
          )}
          <span>Install / Paket Offline</span>
        </button>
      ) : (
        <button
          type="button"
          onClick={openOfflineModal}
          className={
            isInstallable
              ? 'flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-white border border-emerald-300/60 text-xs font-display font-black shadow-xs transition cursor-pointer'
              : 'flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-white/15 hover:bg-white/25 text-white border border-white/25 text-[11px] font-bold transition cursor-pointer'
          }
          title="Pasang SERBU 21 di perangkat ini atau unduh Paket Installer Offline (.ZIP) untuk komputer lain"
        >
          {isInstallable ? (
            <Download className="w-3.5 h-3.5 shrink-0" />
          ) : (
            <MonitorDown className="w-3.5 h-3.5 shrink-0 text-emerald-200" />
          )}
          <span className="hidden sm:inline">
            {isInstallable ? 'Install / Offline' : 'Pasang Offline'}
          </span>
        </button>
      )}

      <OfflineInstallerModal
        isOpen={isModalOpen}
        onClose={closeOfflineModal}
        defaultIncludeSchoolData={defaultIncludeSchoolData}
        onNotify={onNotify}
      />
    </>
  );
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-4 left-4 z-[950] flex items-center gap-2 rounded-2xl bg-amber-600 px-3.5 py-2 text-xs font-display font-bold text-white shadow-xl border border-amber-400/60 no-print"
    >
      <WifiOff className="w-4 h-4 shrink-0 animate-pulse" />
      <span>Mode Offline — Aset &amp; data cache lokal aktif</span>
    </div>
  );
};
