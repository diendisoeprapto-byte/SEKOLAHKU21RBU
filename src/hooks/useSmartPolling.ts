import { useCallback, useEffect, useRef, useState } from 'react';

export interface UseSmartPollingOptions {
  /** Fungsi async untuk mengambil data 1 kali (mis. getDocs / getDoc). */
  fetchData: () => Promise<void> | void;
  /** Interval auto-refresh dalam milidetik. Isi 0 atau undefined untuk mematikan polling (1x fetch saja). */
  intervalMs?: number;
  /** Aktifkan fetch & polling. Default: true. */
  enabled?: boolean;
  /** Daftar dependency primitif yang memicu fetch ulang 1 kali saat berubah (mis. bulan/tanggal/paketId). */
  deps?: ReadonlyArray<unknown>;
  /** Apakah fetch langsung dijalankan saat mount / deps berubah. Default: true. */
  immediate?: boolean;
  /** Format waktu pembaruan terakhir awal jika data sudah di-hydrate dari cache lokal. */
  initialLastUpdated?: string;
}

export interface UseSmartPollingResult {
  /** Waktu pembaruan terakhir dengan format `HH:mm` (contoh: `13:15`). */
  lastUpdated: string;
  /** Bernilai true saat proses fetch/refresh sedang berjalan. */
  isRefreshing: boolean;
  /** Pesan error terakhir bila fetch gagal, atau null jika aman. */
  error: string | null;
  /** Panggil manual untuk menyegarkan data (mis. klik tombol "Segarkan Data"). */
  refresh: () => Promise<void>;
  /** Perbarui label waktu `lastUpdated` ke saat ini (mis. setelah update state lokal). */
  markUpdated: () => void;
}

export function formatTimeHHmm(date: Date = new Date()): string {
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

/**
 * Hook reusable pengganti `onSnapshot`:
 * 1. Memanggil `fetchData()` 1 kali saat halaman dibuka atau filter (`deps`) berubah.
 * 2. Menjalankan `setInterval` HANYA jika `intervalMs > 0` dan `document.visibilityState === "visible"`.
 * 3. Selalu membersihkan timer (`clearInterval`) & listener di cleanup `useEffect`.
 * 4. Menyimpan `lastUpdated` (`HH:mm`) dan `isRefreshing`.
 */
export function useSmartPolling({
  fetchData,
  intervalMs = 0,
  enabled = true,
  deps = [],
  immediate = true,
  initialLastUpdated = '',
}: UseSmartPollingOptions): UseSmartPollingResult {
  const [lastUpdated, setLastUpdated] = useState<string>(initialLastUpdated);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const fetchDataRef = useRef(fetchData);
  const mountedRef = useRef(true);
  const inFlightRef = useRef(false);
  const lastFetchedAtRef = useRef<number>(0);

  useEffect(() => {
    fetchDataRef.current = fetchData;
  }, [fetchData]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const markUpdated = useCallback(() => {
    lastFetchedAtRef.current = Date.now();
    if (mountedRef.current) {
      setLastUpdated(formatTimeHHmm(new Date()));
    }
  }, []);

  const refresh = useCallback(async () => {
    if (!enabled || inFlightRef.current) return;
    inFlightRef.current = true;
    if (mountedRef.current) {
      setIsRefreshing(true);
      setError(null);
    }

    try {
      await fetchDataRef.current();
      lastFetchedAtRef.current = Date.now();
      if (mountedRef.current) {
        setLastUpdated(formatTimeHHmm(new Date()));
      }
    } catch (err) {
      if (mountedRef.current) {
        setError(err instanceof Error ? err.message : 'Gagal menyegarkan data.');
      }
    } finally {
      inFlightRef.current = false;
      if (mountedRef.current) {
        setIsRefreshing(false);
      }
    }
  }, [enabled]);

  // 1x Fetch saat mount atau saat dependency filter berubah
  useEffect(() => {
    if (!enabled || !immediate) return;
    void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, immediate, refresh, ...deps]);

  // Auto-refresh berkala HANYA saat tab aktif (document.visibilityState === "visible")
  useEffect(() => {
    if (!enabled || !intervalMs || intervalMs <= 0) {
      return undefined;
    }

    let intervalId: number | null = null;

    const clearTimer = () => {
      if (intervalId !== null) {
        window.clearInterval(intervalId);
        intervalId = null;
      }
    };

    const startTimer = () => {
      clearTimer();
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') {
        return;
      }
      intervalId = window.setInterval(() => {
        if (typeof document === 'undefined' || document.visibilityState === 'visible') {
          void refresh();
        }
      }, intervalMs);
    };

    const handleVisibilityChange = () => {
      if (typeof document === 'undefined') return;
      if (document.visibilityState === 'visible') {
        // Jika sudah melewati interval saat tab di background, segarkan 1 kali lalu mulai ulang timer
        const elapsed = Date.now() - lastFetchedAtRef.current;
        if (lastFetchedAtRef.current > 0 && elapsed >= intervalMs) {
          void refresh();
        }
        startTimer();
      } else {
        clearTimer();
      }
    };

    startTimer();
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      clearTimer();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [enabled, intervalMs, refresh]);

  return {
    lastUpdated,
    isRefreshing,
    error,
    refresh,
    markUpdated,
  };
}
