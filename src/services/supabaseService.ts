import type { RealtimePostgresChangesPayload } from '@supabase/supabase-js';
import { isSupabaseConfigured, supabase } from '../lib/supabaseClient';

/**
 * Feature flag aman untuk perpindahan bertahap fitur TKA dari Firebase ke Supabase.
 * Jika VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY belum diisi di Netlify atau preview lokal,
 * bernilai false sehingga aplikasi tetap aman memakai Firebase Firestore.
 */
export const USE_SUPABASE_FOR_TKA: boolean =
  Boolean(import.meta.env.VITE_SUPABASE_URL) && isSupabaseConfigured;

export interface SupabaseServiceResult<T = null> {
  ok: boolean;
  data?: T;
  error?: string;
  /** Bernilai true saat Supabase belum dikonfigurasi sehingga pemanggil bisa fallback ke Firebase. */
  fallbackToFirebase?: boolean;
}

export interface TkaQuestionRow {
  id?: string;
  paket_id: string;
  nomor?: number;
  subject?: string;
  question_type?: string;
  question_text?: string;
  options?: unknown;
  answer_key?: unknown;
  image_url?: string | null;
  metadata?: Record<string, unknown>;
  created_at?: string;
  [key: string]: unknown;
}

export interface TkaSubmissionPayload {
  id?: string;
  paket_id: string;
  student_id: string;
  nisn?: string;
  student_name?: string;
  class_name?: string;
  answers: Record<string, unknown>;
  score: number;
  correct_count?: number;
  total_questions?: number;
  submitted_at?: string;
  metadata?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface TkaSubmissionRow extends TkaSubmissionPayload {
  id: string;
  created_at?: string;
}

export interface HabitReportPayload {
  nisn: string;
  tanggal: string; // Format YYYY-MM-DD
  month_key?: string; // Format YYYY-MM (otomatis diturunkan dari tanggal bila kosong)
  student_name?: string;
  class_name?: string;
  habits: Record<string, unknown>;
  notes?: string;
  submitted_by?: string;
  updated_at?: string;
  [key: string]: unknown;
}

export interface HabitReportRow extends HabitReportPayload {
  id: string;
  month_key: string;
}

export type HabitRealtimeEvent = RealtimePostgresChangesPayload<HabitReportRow>;
export type HabitRealtimeCallback = (payload: HabitRealtimeEvent) => void;

const getFallbackResult = <T = null>(operation: string): SupabaseServiceResult<T> => ({
  ok: false,
  fallbackToFirebase: true,
  error: `[Supabase] Tidak tersedia untuk operasi "${operation}". Gunakan fallback Firebase Firestore.`,
});

const getErrorMessage = (error: unknown): string => {
  if (error instanceof Error) return error.message;
  if (error && typeof error === 'object' && 'message' in error) {
    return String((error as { message: unknown }).message);
  }
  return 'Terjadi kesalahan tidak diketahui saat mengakses Supabase.';
};

// ---------------------------------------------------------------------------
// Tabel: tka_questions
// ---------------------------------------------------------------------------

/**
 * Menyimpan banyak soal sekaligus dalam 1 kali request `.insert()`.
 */
export const importQuestionsBulk = async (
  questionsArray: TkaQuestionRow[]
): Promise<SupabaseServiceResult<TkaQuestionRow[]>> => {
  if (!supabase) return getFallbackResult<TkaQuestionRow[]>('importQuestionsBulk');
  if (!Array.isArray(questionsArray) || questionsArray.length === 0) {
    return { ok: true, data: [] };
  }

  try {
    const { data, error } = await supabase
      .from('tka_questions')
      .insert(questionsArray)
      .select();

    if (error) {
      return { ok: false, error: error.message };
    }

    return { ok: true, data: (data ?? []) as TkaQuestionRow[] };
  } catch (error) {
    return { ok: false, error: getErrorMessage(error) };
  }
};

/**
 * Menghapus seluruh soal pada satu paket simulasi/try out berdasarkan `paket_id`.
 */
export const deletePackageQuestions = async (
  paketId: string
): Promise<SupabaseServiceResult<null>> => {
  if (!supabase) return getFallbackResult<null>('deletePackageQuestions');
  const normalizedPaketId = paketId.trim();
  if (!normalizedPaketId) {
    return { ok: false, error: 'paketId wajib diisi.' };
  }

  try {
    const { error } = await supabase
      .from('tka_questions')
      .delete()
      .eq('paket_id', normalizedPaketId);

    if (error) {
      return { ok: false, error: error.message };
    }

    return { ok: true, data: null };
  } catch (error) {
    return { ok: false, error: getErrorMessage(error) };
  }
};

/**
 * Menghapus 1 soal tertentu berdasarkan `id` tanpa memuat ulang tabel.
 * Setelah berhasil, pemanggil cukup memperbarui state lokal menggunakan `.filter()`.
 */
export const deleteSingleQuestion = async (
  questionId: string
): Promise<SupabaseServiceResult<{ deletedId: string }>> => {
  if (!supabase) return getFallbackResult<{ deletedId: string }>('deleteSingleQuestion');
  const normalizedId = questionId.trim();
  if (!normalizedId) {
    return { ok: false, error: 'questionId wajib diisi.' };
  }

  try {
    const { error } = await supabase
      .from('tka_questions')
      .delete()
      .eq('id', normalizedId);

    if (error) {
      return { ok: false, error: error.message };
    }

    return { ok: true, data: { deletedId: normalizedId } };
  } catch (error) {
    return { ok: false, error: getErrorMessage(error) };
  }
};

// ---------------------------------------------------------------------------
// Tabel: tka_submissions
// ---------------------------------------------------------------------------

/**
 * Menyimpan jawaban dan skor siswa 1 kali saat tombol "Selesai / Kumpulkan".
 */
export const submitTkaResult = async (
  payload: TkaSubmissionPayload
): Promise<SupabaseServiceResult<TkaSubmissionRow>> => {
  if (!supabase) return getFallbackResult<TkaSubmissionRow>('submitTkaResult');
  if (!payload.paket_id?.trim() || !payload.student_id?.trim()) {
    return { ok: false, error: 'paket_id dan student_id wajib diisi.' };
  }

  const record: TkaSubmissionPayload = {
    ...payload,
    paket_id: payload.paket_id.trim(),
    student_id: payload.student_id.trim(),
    submitted_at: payload.submitted_at ?? new Date().toISOString(),
  };

  try {
    const { data, error } = await supabase
      .from('tka_submissions')
      .insert(record)
      .select()
      .single();

    if (error) {
      return { ok: false, error: error.message };
    }

    return { ok: true, data: data as TkaSubmissionRow };
  } catch (error) {
    return { ok: false, error: getErrorMessage(error) };
  }
};

/**
 * Mengosongkan hanya data analisis/skor siswa pada `tka_submissions` untuk `paket_id` tertentu,
 * tanpa menyentuh tabel `tka_questions`.
 */
export const clearTkaAnalysis = async (
  paketId: string
): Promise<SupabaseServiceResult<null>> => {
  if (!supabase) return getFallbackResult<null>('clearTkaAnalysis');
  const normalizedPaketId = paketId.trim();
  if (!normalizedPaketId) {
    return { ok: false, error: 'paketId wajib diisi.' };
  }

  try {
    const { error } = await supabase
      .from('tka_submissions')
      .delete()
      .eq('paket_id', normalizedPaketId);

    if (error) {
      return { ok: false, error: error.message };
    }

    return { ok: true, data: null };
  } catch (error) {
    return { ok: false, error: getErrorMessage(error) };
  }
};

// ---------------------------------------------------------------------------
// Tabel: habit_reports (7 Kebiasaan Anak Indonesia Hebat)
// ---------------------------------------------------------------------------

/**
 * Menyimpan laporan harian dengan `upsert()` menggunakan ID deterministik `${nisn}_${tanggal}`
 * (hanya 1 kali kirim saat submit, aman dari duplikasi data).
 */
export const upsertHabitReport = async (
  payload: HabitReportPayload
): Promise<SupabaseServiceResult<HabitReportRow>> => {
  if (!supabase) return getFallbackResult<HabitReportRow>('upsertHabitReport');

  const nisn = payload.nisn.trim();
  const tanggal = payload.tanggal.trim();
  if (!nisn || !tanggal) {
    return { ok: false, error: 'nisn dan tanggal wajib diisi.' };
  }

  const deterministicId = `${nisn}_${tanggal}`;
  const monthKey = (payload.month_key?.trim() || tanggal.slice(0, 7));

  const record: HabitReportRow = {
    ...payload,
    id: deterministicId,
    nisn,
    tanggal,
    month_key: monthKey,
    updated_at: payload.updated_at ?? new Date().toISOString(),
  };

  try {
    const { data, error } = await supabase
      .from('habit_reports')
      .upsert(record, { onConflict: 'id' })
      .select()
      .single();

    if (error) {
      return { ok: false, error: error.message };
    }

    return { ok: true, data: data as HabitReportRow };
  } catch (error) {
    return { ok: false, error: getErrorMessage(error) };
  }
};

/**
 * Langganan Supabase Realtime khusus untuk bulan aktif (`month_key`).
 * Mengembalikan fungsi `unsubscribe()` untuk digunakan pada cleanup `useEffect`.
 */
export const subscribeHabitReportsByMonth = (
  monthKey: string,
  callback: HabitRealtimeCallback
): (() => void) => {
  const client = supabase;
  if (!client) {
    return () => {};
  }

  const normalizedMonthKey = monthKey.trim();
  if (!normalizedMonthKey) {
    console.warn('[SERBU 21][Supabase] monthKey kosong, langganan habit_reports dibatalkan.');
    return () => {};
  }

  const channelName = `habit_reports_${normalizedMonthKey}_${Math.random().toString(36).slice(2, 8)}`;

  const channel = client
    .channel(channelName)
    .on<HabitReportRow>(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'habit_reports',
        filter: `month_key=eq.${normalizedMonthKey}`,
      },
      (payload) => {
        callback(payload);
      }
    )
    .subscribe((status) => {
      if (status === 'CHANNEL_ERROR') {
        console.warn(
          `[SERBU 21][Supabase] Koneksi realtime habit_reports (${normalizedMonthKey}) mengalami gangguan.`
        );
      }
    });

  return () => {
    void client.removeChannel(channel);
  };
};
