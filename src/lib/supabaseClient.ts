import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const rawSupabaseUrl = (import.meta.env.VITE_SUPABASE_URL ?? '').trim();
const rawSupabaseAnonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY ?? '').trim();

const isValidHttpUrl = (value: string): boolean => {
  if (!value) return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
};

const createSafeSupabaseClient = (): SupabaseClient | null => {
  if (!rawSupabaseUrl || !rawSupabaseAnonKey) {
    console.warn(
      '[SERBU 21][Supabase] VITE_SUPABASE_URL atau VITE_SUPABASE_ANON_KEY belum diisi. Aplikasi berjalan aman menggunakan fallback Firebase Firestore.'
    );
    return null;
  }

  if (!isValidHttpUrl(rawSupabaseUrl)) {
    console.warn(
      '[SERBU 21][Supabase] Format VITE_SUPABASE_URL tidak valid (harus diawali http:// atau https://). Aplikasi tetap menggunakan fallback Firebase Firestore.'
    );
    return null;
  }

  try {
    return createClient(rawSupabaseUrl, rawSupabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
      },
      realtime: {
        params: {
          eventsPerSecond: 5,
        },
      },
    });
  } catch (error) {
    console.warn(
      '[SERBU 21][Supabase] Gagal menginisialisasi Supabase client. Aplikasi tetap menggunakan fallback Firebase Firestore.',
      error
    );
    return null;
  }
};

export const supabase: SupabaseClient | null = createSafeSupabaseClient();
export const isSupabaseConfigured: boolean = supabase !== null;
