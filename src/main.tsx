/**
 * ============================================================================
 * Aplikasi                     : SERBU 21 (SDN Rawa Badak Utara 21)
 * Original Creator & Architect : Endi Soeprapto, S.Pd., Gr.
 * Dedikasi                     : "For my beloved daughter, Assyuwaifah Dilanesa"
 * Tahun                        : 2026
 * ============================================================================
 */

import {createRoot} from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';
import { verifySystemOwnershipIntegrity } from './utils/ownershipWatermark';
import { restoreSavedCustomPwaIcon } from './utils/pwaIconGenerator';

verifySystemOwnershipIntegrity();
restoreSavedCustomPwaIcon();

if (typeof window !== 'undefined' && 'caches' in window) {
  const CACHE_BUST_FLAG = 'serbu21_pwa_cache_busted_v60_import';
  try {
    if (!window.localStorage.getItem(CACHE_BUST_FLAG)) {
      void window.caches.keys().then((cacheNames) => {
        cacheNames.forEach((name) => {
          if (
            name.includes('images') ||
            name.includes('pwa-icons') ||
            name.includes('manifest') ||
            name.includes('workbox-precache')
          ) {
            void window.caches.delete(name);
          }
        });
        window.localStorage.setItem(CACHE_BUST_FLAG, '1');
      });
    }
  } catch {
    // ignore storage/cache errors
  }
}

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  if (import.meta.env.DEV) {
    // Di mode development, bersihkan service worker dev-sw agar tidak mengganggu fetch modul ESM dinamis Vite.
    void navigator.serviceWorker.getRegistrations().then((registrations) => {
      registrations.forEach((registration) => {
        void registration.unregister();
      });
    }).catch(() => {});
  } else {
    let hasTriggeredReload = false;
    const hadControllerOnBoot = Boolean(navigator.serviceWorker.controller);

    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadControllerOnBoot || hasTriggeredReload) return;
      try {
        const reloadKey = 'serbu21_sw_reloaded_v60';
        if (window.sessionStorage.getItem(reloadKey)) return;
        window.sessionStorage.setItem(reloadKey, '1');
      } catch {
        // ignore sessionStorage failure
      }
      hasTriggeredReload = true;
      window.location.reload();
    });

    registerSW({
      immediate: true,
      onRegisteredSW(swUrl, registration) {
        if (!registration) return;

        let lastUpdateCheck = Date.now();
        const safeUpdate = async () => {
          if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
          const now = Date.now();
          if (now - lastUpdateCheck < 60_000) return;
          lastUpdateCheck = now;
          try {
            if (swUrl) {
              const probe = await fetch(swUrl, { method: 'HEAD', cache: 'no-store' });
              if (!probe.ok) return;
            }
            await registration.update();
          } catch {
            // Abaikan kegagalan pembaruan SW sementara (offline / 502 / 503)
          }
        };

        const checkUpdate = () => {
          if (document.visibilityState === 'visible') {
            void safeUpdate();
          }
        };
        document.addEventListener('visibilitychange', checkUpdate);
        window.addEventListener('focus', checkUpdate);
      },
      onRegisterError(error) {
        console.warn('[SERBU PWA] Service worker registration skipped/error:', error);
      },
    });
  }
}

createRoot(document.getElementById('root')!).render(<App />);
