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

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  registerSW({
    immediate: true,
    onRegisterError(error) {
      console.warn('[SERBU PWA] Service worker registration skipped/error:', error);
    },
  });
}

createRoot(document.getElementById('root')!).render(<App />);
