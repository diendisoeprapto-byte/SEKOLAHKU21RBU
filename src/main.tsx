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
  const CACHE_BUST_FLAG = 'serbu21_pwa_icon_cache_busted_v571';
  try {
    if (!window.localStorage.getItem(CACHE_BUST_FLAG)) {
      void window.caches.keys().then((cacheNames) => {
        cacheNames.forEach((name) => {
          if (name.includes('images') || name.includes('pwa-icons') || name.includes('manifest')) {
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
  registerSW({
    immediate: true,
    onRegisteredSW(_swUrl, registration) {
      if (registration) {
        void registration.update();
      }
    },
    onRegisterError(error) {
      console.warn('[SERBU PWA] Service worker registration skipped/error:', error);
    },
  });
}

createRoot(document.getElementById('root')!).render(<App />);
