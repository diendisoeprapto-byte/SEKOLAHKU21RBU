export interface ChangelogVersionItem {
  version: string;
  date: string;
  title: string;
  highlights: string[];
}

/**
 * ============================================================================
 * ATURAN PERMANEN MANAJEMEN VERSI OTOMATIS (SEMANTIC VERSIONING) — SERBU 21
 * ============================================================================
 * 1. SUMBER KEBENARAN TUNGGAL:
 *    Array `CHANGELOG_DATA` di bawah ini adalah SUMBER KEBENARAN TUNGGAL seluruh versi
 *    aplikasi SERBU 21. Versi aktif aplikasi (`APP_VERSION`) otomatis mengambil
 *    nilai dari elemen teratas: `CHANGELOG_DATA[0].version`.
 *
 * 2. PETUNJUK BAGI AI / PENGEMBANG UNTUK SETIAP SESI PEMBARUAN BERIKUTNYA:
 *    - Naikkan angka PATCH (misal: v4.8.0 -> v4.8.1) untuk perbaikan bug, penyesuaian kode,
 *      atau perapihan tampilan kecil.
 *    - Naikkan angka MINOR (misal: v4.8.0 -> v4.9.0) untuk penambahan fitur baru.
 *    - Naikkan angka MAJOR (misal: v4.8.0 -> v5.0.0) untuk perombakan arsitektur besar.
 *    - Perbarui tanggal rilis sesuai tanggal pembaruan kode dibuat.
 *    - SETIAP KALI MENGHASILKAN KODE BARU DI MASA MENDATANG:
 *      WAJIB menambahkan entri baru di urutan PALING ATAS ([0]) array `CHANGELOG_DATA`
 *      yang merangkum poin-poin perubahan dalam bahasa Indonesia yang jelas, ringkas,
 *      dan mudah dipahami oleh pengguna.
 * ============================================================================
 */

export const CHANGELOG_DATA: ChangelogVersionItem[] = [
  {
    version: 'v8.0',
    date: '11 Desember 2026',
    title: 'Pembaruan Besar v8.0 • Harimau Tangguh: Mesin Bundled Anti-Tabrakan, Hierarki TMT, Jadwal Shift, Watermark Rapor & Simpan Instan',
    highlights: [
      'Arsitektur Mesin Bundled & Anti-Tabrakan Serentak: Penyimpanan 1 dokumen per rombel (Document Bundling), Nested Field Merge untuk input serentak 12 guru kelas & mapel, serta Pusat Backup/Pulihkan Data Lokal (.json).',
      'Struktur Kepegawaian Berbasis Hierarki & TMT: Penambahan jabatan Bendahara Keuangan dan Bendahara Barang di bawah Wakil Kepala Sekolah, serta pengurutan otomatis seluruh Guru berdasarkan tanggal TMT paling awal.',
      'Input Ketidakhadiran Manual & Jadwal Shift 1-Klik: Jalur permanen rekap Sakit, Izin, dan Alpa langsung ke e-Rapor, serta pengaturan jadwal masuk Pagi (07.00) vs Siang (11.30) per rombel.',
      'Standar Cetak e-Rapor Merdeka & Watermark Kertas: Dukungan watermark resmi sekolah (pilihan Berwarna / Hitam Putih / Polos) otomatis sesuai kertas A4 & F4, serta pemisahan Nama Lengkap di biodata dan Nama Panggilan di narasi deskripsi rapor.',
      'Sinkronisasi Kelas Banner & Simpan Instan Media Ajar: Keselarasan otomatis pilihan rombel header atas dengan modul aktif serta penyimpanan instan (0 ms) untuk Bank Media Ajar dan Perpustakaan Digital.',
    ],
  },
  {
    version: 'v7.0',
    date: '9 Desember 2026',
    title: 'Pembaruan Besar v7.0 • Gajah Empati: Buku Induk Berkelanjutan, CP/TP Inklusi Adaptif, Rapor Depan 4 Lembar, Monitor TKA & Arsitektur Ringan',
    highlights: [
      'Arsitektur Ringan Anti-Ngelag: Scoped Firestore Listeners (auto-unsubscribe saat pindah menu), paginasi tabel siswa/bank soal/buku induk, debounce pencarian 250ms, memoization kalkulasi nilai & KKTP, serta pembersihan memori kamera otomatis.',
      'Buku Induk Siswa Berkelanjutan (Kelas 1 s.d. Lulus / Sem 1–12): Identitas induk, mutasi masuk, catatan kelulusan ASAJ/Ijazah, sinkronisasi otomatis nilai semester lintas tahun ajaran, serta cetak/unduh PDF (A4/F4) & Excel.',
      'Kurikulum Merdeka & Inklusi PDBK Terpadu: Pembatasan maksimal 3 Dimensi Profil Lulusan (Kokurikuler), Simulator KKTP Interval ("Geser Ambang, Lihat Kategorinya"), serta tab CP & TP Adaptif Anak Inklusi lengkap dengan Impor Massal Excel (.xlsx) & Word (.docx).',
      'Penyatuan Halaman Rapor Depan (4 Lembar Resmi SDN Rawa Badak Utara 21) ke dalam menu e-Rapor Merdeka, cetak & unduh PDF adaptif ukuran A4/F4, serta Ekspor / Isi Otomatis template Excel Dapodik berdasarkan NISN.',
      'Peran Ganda Guru Mapel + Tugas Tambahan Wali Kelas, indikator Live Cloud Connected di Header, perbaikan login lintas perangkat dengan fallback Cloud Firestore + tombol Sinkronkan Akun Lokal ke Cloud, Monitor Sesi TKA Real-Time + Cetak Daftar Hadir TKA, dan Cetak Laporan Kinerja Bulanan formal.',
    ],
  },
  {
    version: 'v6.0',
    date: '3 Desember 2026',
    title: 'Pembaruan Rilis v6.0: Konsolidasi Kinerja & Renkin 2026, Impor e-TPP, Sinkronisasi CP/TP Per Jenjang & Scan Wajah 90%',
    highlights: [
      'Konsolidasi modul Input Aktivitas & Kinerja (khusus Admin dan Endi Soeprapto, dengan identitas Pegawai yang Dinilai Endi Soeprapto dan Pejabat Penilai Kinerja Darti Isyanti, M.Pd di SDN Rawa Badak Utara 21), kalender bulanan dengan tanggal merah otomatis, target waktu efektif sesuai Kalender Pendidikan, drawer Tambah Aktivitas & modal daftar harian, serta impor .xls/.xlsx dari e-TPP (Ekinerja_204043) anti-duplikat.',
      'Penyelarasan penuh Rencana Kinerja & Realisasi Indikator Kinerja sesuai renkin 2026 final.xlsx (12 item indikator 1–6 dan 8–14, opsi pilih salah satu/keduanya pada item 12 & 13, progres dokumen, validasi realisasi Kepala Sekolah, serta rumus persentase perilaku (/ 14 × 100%), realisasi indikator (total nilai / jumlah indikator × 100%), dan aktivitas (min(menit aktivitas, target bulan) / target bulan × 100%)).',
      'Penguatan modul Absensi Wajah & Suara Absensi Datang dengan ambang kecocokan ketat bawaan 90% yang dapat diatur Admin (skor < 90% tidak dicocokkan ke siswa lain), panduan pendaftaran wajah & pencahayaan, sapaan suara manusiawi khusus absensi datang dengan salam waktu dan salam inklusif multi-agama termasuk "Assalamualaikum" untuk siswa beragama Islam, mute suara + tulisan saja bila siswa sudah absen datang hari ini, cooldown minimal 4 detik, serta blok try/catch anti-ngehang & hemat memori.',
      'Sinkronisasi CP & TP per jenjang antar rombel paralel (Kelas 1A–1B hingga 6A–6B) di Kurikulum, Penilaian, Input Nilai Akhir Rapor, e-Rapor, dan Bank Soal CBT, sekaligus menjaga pembatasan akses modul kinerja (khusus Admin & Endi Soeprapto) dan pembatasan Asisten AI SARAH untuk peran guest, wali_murid, asesor, dan pengawas.',
    ],
  },
  {
    version: 'v5.8.1',
    date: '1 Desember 2026',
    title: 'Pembaruan Rilis v5.8.1: Sapaan Suara Inklusif, Scan Wajah 88%, E-Kinerja & Penilaian Perilaku Kepala Sekolah',
    highlights: [
      'Menyempurnakan suara sapaan otomatis Absen Datang yang lebih alami (prioritas voice id-ID Natural/Neural/Online/Enhanced, tempo ramah, salam waktu & salam inklusif multi-agama termasuk Assalamualaikum), serta me-mute otomatis jika siswa sudah tercatat absen datang hari ini dan menjaga Absen Pulang tetap senyap.',
      'Menetapkan ambang batas bawaan scan wajah 88% (rentang kontrol Admin 70%–98% dengan label Ketat / Aman Tinggi ≥ 88%), membatalkan pencocokan otomatis tanpa menampilkan nama siswa bila skor di bawah batas, serta menyediakan Panduan Teknis Pendaftaran Wajah & Pencahayaan.',
      'Menambahkan modul eksklusif Input Aktivitas & Kinerja (khusus Admin & Endi Soeprapto) dengan kalender bulanan interaktif, target menit efektif berbasis Kaldik & hari libur nasional, indikator Renkin + menu Penyesuaian Bulan Pengerjaan Indikator (Jan–Des), penyesuaian otomatis indikator dan pemetaan aktivitas khusus Kepala Sekolah dan Tata Usaha saat impor Excel (.xls/.xlsx) maupun via preset cepat, Capaian Kinerja Bulanan dengan Matriks Realisasi khusus indikator bulan berjalan, Sub-Menu Rekapitulasi Capaian Kinerja Tahunan (Jan–Des), serta Impor Excel anti-duplikat.',
      'Menambahkan Menu Kepala Sekolah khusus untuk Validasi Kinerja & Aktivitas harian pegawai (Setujui / Tolak satuan maupun massal), Penilaian Perilaku Pegawai (7 Aspek BerAKHLAK skala 1–3: Di bawah / Sesuai / Di atas ekspektasi), dan Rekapitulasi Capaian Kinerja Tahunan yang terhubung ke Cloud Firestore.',
      'Memastikan akses Asisten AI SARAH tetap tertutup bagi akun Tamu, Wali Murid, Asesor, dan Pengawas, serta mengoptimalkan satu instance AudioContext bersama yang hemat memori dan terisolasi dalam blok try/catch.',
    ],
  },
  {
    version: 'v5.8.0',
    date: '30 November 2026',
    title: 'Pembaruan Rilis v5.8.0: Menu Input Nilai Akhir Rapor, Penguncian Kunci Rapor & Hak Akses Tamu/Wali Murid',
    highlights: [
      'Menambahkan menu baru "Input Nilai Akhir Rapor" dengan pilihan Kelas (1A–6B) dan Mata Pelajaran, ceklis TP Terbaik & TP Kurang (TP 1–TP 4), serta penyusunan otomatis deskripsi rapor.',
      'Menambahkan sistem Kunci / Buka Kunci input nilai akhir khusus untuk Admin, Tata Usaha, dan akun Endi Soeprapto.',
      'Penerapan aturan prioritas otomatis pada e-Rapor dan Leger Nilai: nilai langsung dari Input Nilai Akhir Rapor menjadi acuan utama jika terisi, dengan cadangan perhitungan reguler jika kosong.',
      'Pembaruan manajemen hak akses untuk peran Tamu (guest) dan Orang Tua / Wali Murid (wali_murid) dengan mode lihat saja (read-only) ketat serta pembatasan menu navigasi.',
    ],
  },
  {
    version: 'v5.7.0',
    date: '29 November 2026',
    title: 'Pembaruan Rilis v5.7.0: Analisis Indikator 7 Kebiasaan, Evaluasi Siswa Terbaik & Generator Ikon PWA',
    highlights: [
      'Menambahkan analisis otomatis indikator 7 Kebiasaan Anak Indonesia Hebat ke dalam 3 kategori mutu (Sangat Baik ≥ 80%, Baik 60–79%, dan Kurang / Masih Perlu Ditingkatkan < 60%) beserta grafik keberhasilan.',
      'Menambahkan evaluasi otomatis Siswa Absensi Terbaik dan Siswa dengan 7 Kebiasaan Terbaik di rekapitulasi kelas beserta aturan tie-breaker dan ambang batas yang bisa diatur.',
      'Menambahkan aset & utilitas ekspor Ikon PWA SERBU 21 (192x192, 512x512, maskable, dan apple-touch-icon) bertema biru tua, aurora cyan, dan aksen emas yang selaras dengan wallpaper SERBU 21.',
    ],
  },
  {
    version: 'v5.6.0',
    date: '29 November 2026',
    title: 'Pembaruan Roadmap 26 Versi Karakter Pendidikan & Pemindahan Sakelar Mode ke Pengaturan',
    highlights: [
      'Memindahkan sakelar mode terang/gelap dari tombol mengambang sudut layar langsung ke dalam menu Pengaturan Akun & Tampilan di Header agar tampilan antarmuka lebih bersih, rapi, dan menarik.',
      'Memperbarui 26 nama kode rilis versi lengkap (v1.0 Anoa Perintis s.d. v26.0 Zosterops Gemilang) yang mencerminkan Karakter Pendidikan Indonesia dan keselarasan fitur 5 Fase perkembangan SERBU 21.',
      'Menambahkan tab Peta Rilis & Roadmap Generasi (v1.0 – v26.0) pada modal catatan pembaruan beserta penjelasan karakter profil pelajar dan target fitur tiap generasi.',
    ],
  },
  {
    version: 'v5.5.0',
    date: '28 November 2026',
    title: 'Modul Tema Dinamis Berbasis Wallpaper Versi (V1.0 Anoa Perintis – V26.0 Zosterops Gemilang)',
    highlights: [
      'Menambahkan Generator Tema Dinamis berbasis HTML5 Canvas untuk mengekstrak nuansa cahaya, elemen visual/satwa, dan menghasilkan skema warna JSON lengkap (bg, surface, primary, secondary, accent, text, muted, border, rationale) dengan kalibrasi kontras tinggi WCAG AA+ untuk antarmuka terang maupun gelap.',
      'Menyediakan galeri 26 wallpaper versi dari V1.0 Anoa Perintis hingga V26.0 Zosterops Gemilang serta dukungan unggah, drag & drop, dan tempel (Ctrl+V) wallpaper kustom.',
      'Menyimpan konfigurasi tema aktif ke localStorage dan Firestore schools/{npsn} secara real-time sehingga seluruh halaman SERBU 21 langsung berubah warna saat wallpaper diganti.',
    ],
  },
  {
    version: 'v5.4.0',
    date: '27 November 2026',
    title: 'Smart Impor Dapodik (.xlsx/.csv), Inventaris Sarpras QR (Permendagri 47/2021 & Yayasan) & Pustaka KKG',
    highlights: [
      'Menambahkan Smart Impor Data Dapodik (.xlsx / .csv) untuk Peserta Didik, PTK/Guru, dan Profil Sekolah dengan deteksi baris header otomatis, deteksi otomatis Siswa Inklusi dari kolom kebutuhan khusus, serta pembaruan aman menggunakan upsert batch tanpa menghapus nilai ujian atau presensi.',
      'Menambahkan Modul Inventaris & Sarpras QR dengan penyesuaian otomatis status sekolah antara Negeri (KIB B Permendagri No. 47 Tahun 2021: Kode Barang, NIBAR, Register) dan Swasta (Kode Yayasan), lengkap dengan pencetakan Kartu Inventaris Ruangan (KIR) PDF ber-QR Code dan tanda tangan Kepala Sekolah (Darti Isyanti, M.Pd) & Pengurus Barang (Endi Soeprapto, S.Pd., Gr.).',
      'Menambahkan fitur Impor Massal Aset dari Excel/CSV e-BMD & Yayasan beserta unduh template otomatis dan tabel pratinjau validasi.',
      'Menambahkan Pustaka Kolaborasi KKG (Lintas Sekolah) agar guru dapat berbagi dan menyalin Modul Ajar serta Media Ajar antar sekolah secara instan.',
    ],
  },
  {
    version: 'v5.3.0',
    date: '27 November 2026',
    title: 'Modul Inventaris Sarpras QR (Negeri/Swasta), Impor Aset & Pustaka Kolaborasi KKG',
    highlights: [
      'Menambahkan Modul Inventaris & Sarpras QR adaptif status sekolah: Negeri (KIB B Permendagri No. 47 Tahun 2021) dan Swasta (Kebijakan Yayasan) beserta cetak stiker label QR Code, pemindaian QR via kamera HP untuk update kondisi/mutasi ruangan, dan cetak PDF KIR resmi.',
      'Menambahkan fitur Impor Massal Data Aset dari Excel/CSV (.xlsx/.csv) dengan unduh template resmi dan pratinjau validasi.',
      'Menambahkan Pustaka KKG Bersama (Lintas Sekolah) beserta tombol Bagikan ke Pustaka KKG di Modul Ajar dan Bank Media Ajar serta fitur Salin ke Kelas Saya.',
    ],
  },
  {
    version: 'v5.2.0',
    date: '27 November 2026',
    title: 'Mode Tampilan & Asesmen Adaptif Ramah Inklusi (PDBK) pada CBT, TKA & AI SARAH',
    highlights: [
      'Deteksi otomatis status inklusi siswa serta sakelar manual Mode Ramah Baca pada ruang ujian CBT dan Simulasi/Tryout TKA dengan tampilan satu soal per layar, huruf besar ramah baca, dan bilah progres bintang.',
      'Menambahkan tombol Bacakan Soal (Text-to-Speech Bahasa Indonesia) serta penguatan pendamping belajar Sokratik AI SARAH yang sabar, bertahap, dan responsif bagi seluruh peserta didik.',
    ],
  },
  {
    version: 'v5.1.0',
    date: '27 November 2026',
    title: 'Keamanan Kunci Jawaban Terpisah, Jitter Ujian Serentak & Pusat Full Backup Sekolah',
    highlights: [
      'Pemisahan Kunci Jawaban Ujian CBT & TKA ke dokumen terproteksi (schools/{npsn}/exam_answer_keys/{examId}) sehingga paket soal di browser siswa bersih dari kunci jawaban dan bobot (Anti-Intip Inspect Element & Network Tab), serta terintegrasi penuh dengan evaluateStudentAnswer, Buka Kunci & Hitung Ulang Nilai, dan Tanya SARAH.',
      'Implementasi mekanisme random jitter antrean cerdas (1–4 detik) dengan indikator "Mengamankan & Mengirim Jawaban ke Server..." saat tombol Selesai Ujian ditekan pada ujian serentak berskala besar (>30 peserta) untuk mencegah write spike kuota Firestore.',
      'Penambahan Pusat Pencadangan & Pemulihan Data (Full Backup & Restore) di Pengaturan Admin & Super-Access Endi Soeprapto: ekspor penuh database sekolah (Backup_SERBU21_[NPSN]_[Tanggal].json) serta pemulihan bertahap maksimal 400 dokumen per batch dengan konfirmasi PIN Admin dan mode gabung tanpa menimpa data yang lebih baru.',
    ],
  },
  {
    version: 'v5.0.3',
    date: '27 November 2026',
    title: 'Grafik Perkembangan Nilai Per Paket Tes & Multi-Mata Pelajaran',
    highlights: [
      'Menyesuaikan grafik perkembangan nilai siswa agar dikelompokkan per Paket Tes (Sumatif, ASTS, ASAS, Simulasi, Try Out) dengan menampilkan batang capaian seluruh mata pelajaran di dalam masing-masing paket beserta garis tren rata-rata paket.',
      'Menambahkan filter Paket Tes, tabel Ringkasan Nilai Per Paket Tes (interaktif saat diklik untuk menyorot mata pelajaran di dalam paket tersebut), serta rincian per paket pada ekspor Excel dan cetak PDF A4.',
      'Menyempurnakan grafik Lintas Paket TKA (5 mata pelajaran + garis rata total) dan grafik Laporan Nilai CBT Guru agar dapat menampilkan perkembangan per Paket Tes beserta sebaran mata pelajaran di dalamnya.',
    ],
  },
  {
    version: 'v5.0.2',
    date: '27 November 2026',
    title: 'Perbaikan Menyeluruh Mesin Penilaian 6 Tipe Soal (CBT & TKA)',
    highlights: [
      'Memperbaiki bug penilaian soal Benar/Salah (termasuk pengisian jawaban berbentuk objek peta pernyataan & kunci bernomor seperti "1. Benar, 2. Salah") agar jawaban yang benar seluruhnya selalu memperoleh poin penuh.',
      'Menyatukan mesin penilaian CBT, TKA, Analisis Butir Soal, Rekapitulasi, Koreksi Ulang, dan Ulasan AI SARAH ke satu sumber kebenaran di examEngine untuk seluruh 6 tipe soal (PG, PG Kompleks, Benar/Salah, Menjodohkan, Isian Singkat, dan Uraian).',
      'Memperbaiki sanitasi pengiriman jawaban siswa agar jawaban terstruktur (PG, Benar/Salah, Menjodohkan) tersimpan utuh tanpa terkonversi menjadi [object Object].',
    ],
  },
  {
    version: 'v5.0.1',
    date: '27 November 2026',
    title: 'Mode Presentasi Satu Slide per Layar Penuh & Thumbnail Hover di Bank Media Ajar',
    highlights: [
      'Memperbaiki mode layar penuh Bank Media Ajar agar terkunci tepat satu slide per layar (tanpa gulir ke bawah) lengkap dengan konversi otomatis halaman PDF/PPTX/Google Slides.',
      'Menambahkan efek transisi halus "slide-in" berbasis transform & fade saat berpindah antar-slide menggunakan keyboard, sentuhan papan interaktif, maupun tombol navigasi bawah.',
      'Menambahkan deretan pratinjau thumbnail slide yang otomatis muncul saat kursor diarahkan ke bilah kontrol bawah untuk melompat langsung ke nomor slide tertentu.',
    ],
  },
  {
    version: 'v5.0.0',
    date: '27 November 2026',
    title: 'SERBU 21 Generasi 5: Ekosistem Sekolah Terpadu & Mesin Penilaian Universal 6 Tipe Soal',
    highlights: [
      'Peluncuran resmi Generasi 5 "Ekosistem Merdeka" dengan modul mesin penilaian ujian universal (examEngine) yang mendukung penuh seluruh 6 tipe soal (PG, Kompleks, Menjodohkan, Isian Singkat, Uraian, dan Benar/Salah).',
      'Penyempurnaan alur ujian siswa dan sistem isolasi kunci ujian: penguncian tombol keluar hanya aktif saat anak sedang mengerjakan soal di layar ujian, dan tombol keluar selalu aktif normal saat membuka menu lain.',
      'Pembersihan otomatis modal notifikasi nilai saat baru membuka menu ujian TKA agar tampilan antarmuka selalu segar dan siap pakai.',
      'Penambahan tombol navigasi "Kembali ke Beranda" pada Perpustakaan Digital di akun siswa serta integrasi menu keluar langsung pada klik nama pengguna.',
    ],
  },
  {
    version: 'v4.16.0',
    date: '27 November 2026',
    title: 'Integrasi Profil Siswa Reguler & Inklusi pada Data Siswa dan Jurnal Mengajar',
    highlights: [
      'Pengkategorian data siswa reguler dan inklusi (PDBK/PPI) terpadu di profil data siswa dan administrasi pembelajaran.',
      'Sinkronisasi rekap kehadiran, catatan evaluasi diferensiasi, dan rekam jejak capaian pembelajaran harian.',
    ],
  },
  {
    version: 'v4.15.0',
    date: '27 November 2026',
    title: 'Kategori Layanan Pembelajaran Reguler, Inklusi & Kombinasi',
    highlights: [
      'Penambahan selector 3 kategori layanan pembelajaran (Reguler, Inklusi, dan Kombinasi) pada form Modul Ajar dan Jurnal Mengajar.',
      'Adaptasi form dan bantuan kecerdasan buatan SARAH berbasis kategori peserta didik di kelas terpadu / inklusif.',
    ],
  },
  {
    version: 'v4.14.2',
    date: '26 November 2026',
    title: 'Mode Presentasi Slideshow Penuh pada Bank Media Ajar',
    highlights: [
      'Mengubah tampilan pratinjau Bank Media Ajar menjadi mode presentasi slideshow layar penuh (100% canvas hitam) layaknya tampilan Slide Show PowerPoint.',
      'Menambahkan bilah kontrol melayang yang otomatis bersembunyi (auto-hide) setelah 3 detik agar tampilan materi di kelas bersih tanpa gangguan.',
    ],
  },
  {
    version: 'v4.14.1',
    date: '26 November 2026',
    title: 'Pemilihan Mata Pelajaran Spesifik saat Hapus / Buka Kunci Nilai TKA & CBT',
    highlights: [
      'Menambahkan kotak centang pilih mata pelajaran (mapel) di dialog Buka Kunci & Hapus Nilai TKA maupun CBT sehingga guru/admin dapat menghapus atau menghitung ulang hanya mapel tertentu tanpa menghapus nilai mapel lainnya.',
      'Menambahkan pemilihan mapel pada dialog Kosongkan Data TKA/CBT serta tombol Hapus per siswa pada Rekap TKA yang memiliki lebih dari satu mapel, sekaligus membersihkan mirror Firestore per mapel secara akurat.',
    ],
  },
  {
    version: 'v4.14.0',
    date: '26 November 2026',
    title: 'Penambahan Link Sumber Pengetahuan untuk Asisten AI SARAH',
    highlights: [
      'Menambahkan menu kelola Link Sumber Pengetahuan (URL situs edukasi, artikel Kemendikbud, Google Drive/PDF) khusus Admin & Endi Soeprapto lengkap dengan ringkasan konten dan kontrol target Guru/Siswa.',
      'Integrasi langsung daftar tautan sumber aktif dan pencarian web Gemini Search ke dalam memori AI SARAH beserta tombol tautan sumber otomatis di bawah balasan chat.',
    ],
  },
  {
    version: 'v4.13.0',
    date: '26 November 2026',
    title: 'Integrasi Kehadiran & TP pada Jurnal Mengajar serta Pengelolaan Modul Ajar',
    highlights: [
      'Penyeragaman istilah menjadi Modul Ajar secara menyeluruh serta penambahan tombol Hapus per item beserta dialog konfirmasi di Repositori Perangkat Ajar.',
      'Integrasi otomatis ringkasan kehadiran murid harian dan pilihan Tujuan Pembelajaran (TP) dari data Kurikulum ke dalam form, tabel, dan ekspor PDF/Excel Jurnal Mengajar.',
    ],
  },
  {
    version: 'v4.11.0',
    date: '26 November 2026',
    title: 'Fitur Buka Kunci Nilai, Koreksi Ulang Skor Otomatis & Ujian Ulang (Admin & Endi Soeprapto)',
    highlights: [
      'Menambahkan kontrol eksklusif Buka Kunci Nilai (hanya dapat diakses Admin / Super Admin dan akun Endi Soeprapto) pada Rekap Hasil & Matriks Analisis Butir Soal CBT maupun TKA.',
      'Menambahkan fitur Hitung Ulang Nilai Otomatis dengan konfirmasi PIN Pengawas untuk mengevaluasi ulang seluruh jawaban tersimpan siswa menggunakan kunci jawaban terbaru via writeBatch Firestore.',
      'Menambahkan opsi Buka Kunci & Hapus Nilai (izinkan siswa mengerjakan ulang paket/mapel) serta Buka Kunci Edit Manual, sekaligus sinkronisasi real-time penghapusan status terkunci di perangkat siswa.',
    ],
  },
  {
    version: 'v4.10.0',
    date: '26 November 2026',
    title: 'Modul Administrasi Pembelajaran & Download Laporan Jurnal Mengajar Harian',
    highlights: [
      'Menambahkan modul Administrasi Pembelajaran (Repositori ATP, Prota, Promes, Modul Ajar/RPP, PPI & LKPD Adaptif) dengan fitur draf otomatis AI SARAH serta status verifikasi digital ber-QR Code.',
      'Menambahkan fitur Jurnal Mengajar Harian (Agenda Kelas) lengkap dengan filter periode, unduh laporan resmi siap cetak (PDF) berkop sekolah & blok pengesahan Kepala Sekolah, serta ekspor Excel (.csv).',
      'Menambahkan dasbor pemantauan & supervisi Kepala Sekolah untuk verifikasi satu klik serta kontrol akses bertahap (khusus Endi Soeprapto & Kepsek, dengan sakelar aktivasi ke seluruh guru).',
    ],
  },
  {
    version: 'v4.9.0',
    date: '26 November 2026',
    title: 'Standardisasi Otomatis Kode Kompetensi (KOM) & Sub Kompetensi (SK) TKA',
    highlights: [
      'Pembaruan dan standardisasi kode Kompetensi TKA otomatis dari awalan "CP-" menjadi "KOM-" (Kompetensi) di seluruh menu Kompetensi TKA, pembuatan butir soal, dan penyimpanan data.',
      'Pembaruan penamaan kode pada sub kompetensi TKA secara menyeluruh (termasuk migrasi otomatis data penyimpanan lokal) dari "TP-" menjadi "SK-" (Sub Kompetensi).',
      'Penyempurnaan sinkronisasi nomor versi otomatis berbasis Semantic Versioning terhubung langsung dengan perubahan data dan pembaruan sistem.',
    ],
  },
  {
    version: 'v4.8.0',
    date: '26 November 2026',
    title: 'Sistem Tahun Ajaran & Arsip Riwayat Mengajar Guru',
    highlights: [
      'Menambahkan pengelolaan Tahun Ajaran aktif serta pemetaan penugasan kelas guru per tahun ajaran tanpa menghapus rekam jejak mengajar sebelumnya.',
      'Menambahkan fitur beralih tahun ajaran (Year Switcher) di dasbor Guru dan Admin untuk melihat arsip nilai, presensi, e-Rapor, dan soal tahun lalu secara utuh sekaligus menyesuaikan kelas ampu otomatis di tahun ajaran baru.',
      'Optimasi performa anti-macet (debouncing auto-save, kompresi gambar otomatis via canvas, paginasi tabel rekap & matriks, serta manajemen listener memori).',
      'Mode Kunci Ujian (Exam Lock) layar penuh otomatis, deteksi pindah tab/Alt+Tab, buka kunci pengawas via Ctrl + C + B dan PIN 2121, pembaruan soal/kunci jawaban secara live, tampilan skor instan siswa, serta tombol Reset Nilai Ujian.',
    ],
  },
  {
    version: 'v4.4.0',
    date: '26 November 2026',
    title: 'Pelacakan Lokasi Live Realtime & Jadwal Sholat Presisi',
    highlights: [
      'Implementasi sistem pelacakan lokasi live realtime berbasis sensor GPS perangkat presisi tinggi yang memantau pergerakan posisi pengguna secara dinamis.',
      'Dukungan multi-tier IP Geolocation & reverse geocoding otomatis (Kelurahan, Kecamatan, Kota, Provinsi) saat GPS terbatas peramban/iframe.',
      'Penambahan widget indikator Lokasi Live & Jadwal Sholat di bilah atas (Header) aplikasi dengan modal detail koordinat, tautan Google Maps, serta kalkulasi waktu sholat 5 waktu akurat.',
    ],
  },
  {
    version: 'v4.3.3',
    date: '26 November 2026',
    title: 'Penyederhanaan Tampilan Badge Versi & Catatan Pembaruan',
    highlights: [
      'Penyederhanaan tampilan teks nomor versi pada footer menjadi "Versi 4.3.3" agar lebih ringkas, bersih, dan proporsional.',
      'Fungsi interaktif tetap aktif sepenuhnya di mana pengguna dapat mengklik badge versi kapan saja untuk membuka modal Catatan Pembaruan (Changelog).',
    ],
  },
  {
    version: 'v4.3.2',
    date: '26 November 2026',
    title: 'Standardisasi Otomatis Kode Kompetensi TKA Menjadi KOM',
    highlights: [
      'Pembaruan dan standardisasi kode Kompetensi TKA otomatis dari awalan "CP-" menjadi "KOM-" (Kompetensi) di seluruh menu Kompetensi TKA, pembuatan butir soal, dan penyimpanan data.',
      'Sistem otomatisasi nomor versi berbasis Semantic Versioning terhubung langsung dengan sumber kebenaran tunggal CHANGELOG_DATA[0].version.',
      'Penyempurnaan tampilan modal Catatan Pembaruan (Changelog) dengan garis vertikal timeline interaktif, tombol tutup Esc, dan akses mudah di seluruh halaman.',
    ],
  },
  {
    version: 'v4.3.1',
    date: '26 November 2026',
    title: 'Migrasi & Pembaruan Kode Sub Kompetensi TKA Menjadi SK',
    highlights: [
      'Pembaruan penamaan kode pada sub kompetensi TKA secara menyeluruh (termasuk migrasi otomatis data penyimpanan lokal) yang sebelumnya menggunakan awalan "TP-" kini diubah menjadi "SK-" (Sub Kompetensi).',
      'Penyempurnaan dukungan unggah gambar dengan metode Drag & Drop dan Salin-Tempel (Copy-Paste) di semua modul aplikasi (Login background, logo sekolah, foto siswa/guru, stiker realistis SARAH, dan butir soal CBT/TKA).',
    ],
  },
  {
    version: 'v4.2.0',
    date: '26 November 2026',
    title: 'Optimalisasi Matriks TKA & Sistem Info Versi',
    highlights: [
      'Perbaikan tata letak tabel Matriks Analisis Butir Soal TKA agar kolom nomor soal proporsional dan teks indikator tidak memanjang ke bawah secara berlebihan.',
      'Penambahan tampilan nomor versi dinamis di footer halaman Login serta modal Catatan Pembaruan (Changelog).',
    ],
  },
  {
    version: 'v4.1.0',
    date: '25 November 2026',
    title: 'Bank Media Ajar, Kustomisasi Login & Keamanan Admin',
    highlights: [
      'Integrasi fitur Bank Media Ajar (repositori PPT hybrid Google Drive & Firestore dengan filter jenjang kelas).',
      'Penambahan fitur unggah dan pengaturan foto latar layar Login kustom langsung dari panel Admin.',
      'Penambahan fitur Backup dan Reset data terpusat pada akun Admin serta proteksi keamanan anti-iklan dan malware.',
    ],
  },
  {
    version: 'v4.0.0',
    date: '19 November 2026',
    title: 'Arsitektur Multi-Tenant SaaS & Dasbor Super Admin',
    highlights: [
      'Pembaruan struktur database Firebase Firestore menjadi isolasi multi-sekolah berbasis NPSN (schools/{npsn}).',
      'Penambahan portal registrasi sekolah baru, branding dinamis per sekolah, dan dasbor pengelolaan Super Admin.',
    ],
  },
  {
    version: 'v3.0.0',
    date: '23 November 2026',
    title: 'Peluncuran Asisten AI SARAH & Stiker Ekspresi',
    highlights: [
      'Integrasi asisten virtual SARAH (Sistem Asisten Adaptif, Ramah, Amanah & Humanis) berbasis mesin Gemini yang ringan, responsif, dan berwawasan luas.',
      'Fitur Guru: Pembuatan soal CBT otomatis, Modul Ajar, dan RPP berbasis konteks kurikulum.',
      'Fitur Siswa: Pendamping belajar dengan metode Sokratik (membimbing tanpa memberi jawaban instan), pengingat waktu salat sesuai lokasi, serta pustaka 56 stiker ekspresi guru dan siswa.',
    ],
  },
  {
    version: 'v2.0.0',
    date: '24 November 2026',
    title: 'Ekosistem Ujian CBT/TKA Skala Besar & Analitik Skor',
    highlights: [
      'Implementasi Mode Fokus Ujian yang menyembunyikan sidebar navigasi selama siswa mengerjakan soal.',
      'Sistem Anti-Gagal Simpan: Auto-save lokal (localStorage), mekanisme auto-retry, dan penguncian layar tunggu (read-back verification) hingga skor terkonfirmasi tersimpan di Firestore.',
      'Sistem Peringkat & Tie-Breaker otomatis (Nilai Akhir, jumlah benar soal Sulit/HOTS, dan durasi tercepat dalam detik), penguncian nilai percobaan TKA pertama, pemetaan Kompetensi/Sub-Kompetensi, serta grafik analitik terpisah untuk TKA dan CBT.',
    ],
  },
  {
    version: 'v1.0.0',
    date: '11 November 2026',
    title: 'Fondasi Awal & Transformasi Identitas SERBU 21',
    highlights: [
      'Perubahan nama dan identitas aplikasi dari SEKOLAHKU menjadi SERBU 21 (Sistem Edukasi, Rapor, dan Basis Data Utama 21).',
      'Peluncuran modul inti: Presensi QR Code & cetak kartu barcode siswa, e-Rapor, jurnal 7 Kebiasaan Anak Indonesia Hebat, serta Perpustakaan Digital buku BSE dengan paginasi.',
    ],
  },
];

// KAMUS NAMA KODE RILIS GENERASI (A–Z / v1.0 – v26.0)
// Selaras dengan Karakter Pendidikan Indonesia & Keselarasan Fitur 5 Fase
export const RELEASE_CODENAMES: Record<number, string> = {
  1: 'Anoa Perintis',
  2: 'Beruang Tekun',
  3: 'Cenderawasih Cendekia',
  4: 'Duyung Inklusi',
  5: 'Elang Merdeka',
  6: 'Fregat Literat',
  7: 'Gajah Empati',
  8: 'Harimau Tangguh',
  9: 'Ikan Belida Bestari',
  10: 'Jalak Berkarya',
  11: 'Komodo Adaptif',
  12: 'Lutung Kreatif',
  13: 'Maleo Mandiri',
  14: 'Nuri Kritis',
  15: 'Orangutan Berbudaya',
  16: 'Pesut Pamong',
  17: 'Quoll Pengasuh',
  18: 'Rangkong Sejahtera',
  19: 'Siamang Sinergi',
  20: 'Tarsius Kolaboratif',
  21: 'Uwok Bertalenta',
  22: 'Varanus Tangguh',
  23: 'Wallaby Nusantara',
  24: 'Xanthotis Harmoni',
  25: 'Yaki Visioner',
  26: 'Zosterops Gemilang',
};

export interface VersionRoadmapItem {
  version: string;
  major: number;
  codename: string;
  character: string;
  description: string;
  phase: string;
  phaseNumber: number;
  status: 'released' | 'active' | 'upcoming' | 'planned';
}

export const SERBU_VERSION_ROADMAP: VersionRoadmapItem[] = [
  // Fase 1: Fondasi Karakter & Ekosistem Terpadu (v1.0 – v5.0)
  {
    version: 'v1.0',
    major: 1,
    codename: 'Anoa Perintis',
    character: 'Semangat Perintis & Gotong Royong',
    description: 'Ketangguhan Anoa sebagai fondasi awal autentikasi multi-peran, basis data sekolah terpadu, dan CBT dasar.',
    phase: 'Fase 1: Fondasi Karakter & Ekosistem Terpadu (v1.0 – v5.0)',
    phaseNumber: 1,
    status: 'released',
  },
  {
    version: 'v2.0',
    major: 2,
    codename: 'Beruang Tekun',
    character: 'Disiplin & Pembiasaan Positif',
    description: 'Ketekunan dalam menjalankan 7 Kebiasaan Anak Indonesia Hebat, ketertiban presensi QR Code, e-Rapor, dan Perpustakaan Digital.',
    phase: 'Fase 1: Fondasi Karakter & Ekosistem Terpadu (v1.0 – v5.0)',
    phaseNumber: 1,
    status: 'released',
  },
  {
    version: 'v3.0',
    major: 3,
    codename: 'Cenderawasih Cendekia',
    character: 'Religius & Bernalar Kritis',
    description: 'Kecerdasan Asisten AI SARAH dalam membantu perangkat ajar, analitik Tryout/TKA, serta fitur pengingat ibadah.',
    phase: 'Fase 1: Fondasi Karakter & Ekosistem Terpadu (v1.0 – v5.0)',
    phaseNumber: 1,
    status: 'released',
  },
  {
    version: 'v4.0',
    major: 4,
    codename: 'Duyung Inklusi',
    character: 'Toleransi & Kebinekaan Global',
    description: 'Layanan ramah semua karakter anak (Reguler, Inklusi, Kombinasi), ekspansi multi-tenant, Jurnal Mengajar, dan Exam Lock.',
    phase: 'Fase 1: Fondasi Karakter & Ekosistem Terpadu (v1.0 – v5.0)',
    phaseNumber: 1,
    status: 'released',
  },
  {
    version: 'v5.0',
    major: 5,
    codename: 'Elang Merdeka',
    character: 'Kemandirian & Integritas',
    description: 'Semangat Kurikulum Merdeka melalui PWA Offline-First, keamanan ujian anti-intip, Portal Wali Murid, dan sinkronisasi Dapodik.',
    phase: 'Fase 1: Fondasi Karakter & Ekosistem Terpadu (v1.0 – v5.0)',
    phaseNumber: 1,
    status: 'released',
  },

  // Fase 2: Kecerdasan Pedagogi & Kolaborasi Antar-Sekolah (v6.0 – v10.0)
  {
    version: 'v6.0',
    major: 6,
    codename: 'Fregat Literat',
    character: 'Gemar Membaca & Literasi Numerasi',
    description: 'Ketajaman penglihatan Fregat dalam memetakan capaian AKM Kelas dan rekomendasi bacaan Perpustakaan Digital.',
    phase: 'Fase 2: Kecerdasan Pedagogi & Kolaborasi Antar-Sekolah (v6.0 – v10.0)',
    phaseNumber: 2,
    status: 'released',
  },
  {
    version: 'v7.0',
    major: 7,
    codename: 'Gajah Empati',
    character: 'Tangkas, Harmonis & Berkelanjutan',
    description: 'Kelincahan Gajah Empati dalam arsitektur ringan anti-ngelag, Buku Induk Siswa berkelanjutan (Kelas 1–Lulus), CP/TP Adaptif Inklusi, Simulator KKTP, Rapor Depan 4 Lembar, Monitor TKA, serta ekspor Dapodik & PDF A4/F4.',
    phase: 'Fase 2: Kecerdasan Pedagogi & Kolaborasi Antar-Sekolah (v6.0 – v10.0)',
    phaseNumber: 2,
    status: 'released',
  },
  {
    version: 'v8.0',
    major: 8,
    codename: 'Harimau Tangguh',
    character: 'Tangguh, Terstruktur & Anti-Tabrakan',
    description: 'Arsitektur mesin Bundled anti-tabrakan 12 guru serentak, hierarki kepegawaian berbasis TMT, input ketidakhadiran manual & jadwal shift Pagi/Siang, watermark kertas rapor A4/F4, serta sinkronisasi kelas & simpan instan media ajar.',
    phase: 'Fase 2: Kecerdasan Pedagogi & Kolaborasi Antar-Sekolah (v6.0 – v10.0)',
    phaseNumber: 2,
    status: 'active',
  },
  {
    version: 'v9.0',
    major: 9,
    codename: 'Ikan Belida Bestari',
    character: 'Ing Ngarsa Sung Tuladha (Keteladanan)',
    description: 'Kearifan supervisi klinis Kepala Sekolah dan Pengawas berbasis data jurnal serta ketuntasan belajar.',
    phase: 'Fase 2: Kecerdasan Pedagogi & Kolaborasi Antar-Sekolah (v6.0 – v10.0)',
    phaseNumber: 2,
    status: 'planned',
  },
  {
    version: 'v10.0',
    major: 10,
    codename: 'Jalak Berkarya',
    character: 'Kreativitas & Rekam Jejak P5',
    description: 'Portofolio digital lintas jenjang (SD–SMP) yang mengabadikan karya proyek P5, lencana karakter, dan riwayat layanan inklusi.',
    phase: 'Fase 2: Kecerdasan Pedagogi & Kolaborasi Antar-Sekolah (v6.0 – v10.0)',
    phaseNumber: 2,
    status: 'planned',
  },

  // Fase 3: Kemandirian Belajar & Personalisasi Mendalam (v11.0 – v15.0)
  {
    version: 'v11.0',
    major: 11,
    codename: 'Komodo Adaptif',
    character: 'Mandiri & Tangguh',
    description: 'Kemampuan menyesuaikan diri lewat jalur belajar mandiri (Personalized Learning Path) dan latihan remedial otomatis pasca-ujian.',
    phase: 'Fase 3: Kemandirian Belajar & Personalisasi Mendalam (v11.0 – v15.0)',
    phaseNumber: 3,
    status: 'planned',
  },
  {
    version: 'v12.0',
    major: 12,
    codename: 'Lutung Kreatif',
    character: 'Inovatif & Gemar Bereksplorasi',
    description: 'Pembelajaran aktif dan menyenangkan melalui generator simulasi serta gim edukasi AI di Papan Interaktif Digital (PID).',
    phase: 'Fase 3: Kemandirian Belajar & Personalisasi Mendalam (v11.0 – v15.0)',
    phaseNumber: 3,
    status: 'planned',
  },
  {
    version: 'v13.0',
    major: 13,
    codename: 'Maleo Mandiri',
    character: 'Tanggung Jawab & Kemandirian',
    description: 'Penyusunan Program Pembelajaran Individual (PPI) dinamis bagi peserta didik berkebutuhan khusus sesuai ritme progres harian.',
    phase: 'Fase 3: Kemandirian Belajar & Personalisasi Mendalam (v11.0 – v15.0)',
    phaseNumber: 3,
    status: 'planned',
  },
  {
    version: 'v14.0',
    major: 14,
    codename: 'Nuri Kritis',
    character: 'Bernalar Kritis & Objektif',
    description: 'Evaluasi jawaban esai berbantuan rubrik AI yang melatih kedalaman argumentasi siswa tanpa menggantikan peran guru.',
    phase: 'Fase 3: Kemandirian Belajar & Personalisasi Mendalam (v11.0 – v15.0)',
    phaseNumber: 3,
    status: 'planned',
  },
  {
    version: 'v15.0',
    major: 15,
    codename: 'Orangutan Berbudaya',
    character: 'Cinta Tanah Air & Kearifan Lokal',
    description: 'Ekspresi budaya Nusantara lewat studio kreasi seni, musik edukatif, dan muatan lokal daerah.',
    phase: 'Fase 3: Kemandirian Belajar & Personalisasi Mendalam (v11.0 – v15.0)',
    phaseNumber: 3,
    status: 'planned',
  },

  // Fase 4: Ekosistem Komunitas & Standar Mutu Wilayah (v16.0 – v20.0)
  {
    version: 'v16.0',
    major: 16,
    codename: 'Pesut Pamong',
    character: 'Tut Wuri Handayani (Pamong Sejati)',
    description: 'Mengembalikan marwah guru sebagai pamong dengan otomatisasi bukti dukung kinerja (jurnal, perangkat ajar, presensi).',
    phase: 'Fase 4: Ekosistem Komunitas & Standar Mutu Wilayah (v16.0 – v20.0)',
    phaseNumber: 4,
    status: 'planned',
  },
  {
    version: 'v17.0',
    major: 17,
    codename: 'Quoll Pengasuh',
    character: 'Tri Sentra Pendidikan (Keluarga)',
    description: 'Sinergi sekolah dan keluarga melalui Parenting Co-Pilot yang membimbing pola asuh belajar anak di rumah.',
    phase: 'Fase 4: Ekosistem Komunitas & Standar Mutu Wilayah (v16.0 – v20.0)',
    phaseNumber: 4,
    status: 'planned',
  },
  {
    version: 'v18.0',
    major: 18,
    codename: 'Rangkong Sejahtera',
    character: 'Sehat Jasmani & Rohani',
    description: 'Keseimbangan kesejahteraan belajar (student well-being), pengingat peregangan ergonomis, dan aksesibilitas disabilitas sensorik.',
    phase: 'Fase 4: Ekosistem Komunitas & Standar Mutu Wilayah (v16.0 – v20.0)',
    phaseNumber: 4,
    status: 'planned',
  },
  {
    version: 'v19.0',
    major: 19,
    codename: 'Siamang Sinergi',
    character: 'Gotong Royong & Berbagi Praktik Baik',
    description: 'Kolaborasi guru lintas sekolah dalam wadah KKG/MGMP untuk berbagi perangkat ajar dan bank soal terstandar.',
    phase: 'Fase 4: Ekosistem Komunitas & Standar Mutu Wilayah (v16.0 – v20.0)',
    phaseNumber: 4,
    status: 'planned',
  },
  {
    version: 'v20.0',
    major: 20,
    codename: 'Tarsius Kolaboratif',
    character: 'Ing Madya Mangun Karsa (Kolaborasi)',
    description: 'Ruang kelas hibrida kolaboratif (real-time interactive canvas) untuk proyek kelompok lintas kelas dan sekolah.',
    phase: 'Fase 4: Ekosistem Komunitas & Standar Mutu Wilayah (v16.0 – v20.0)',
    phaseNumber: 4,
    status: 'planned',
  },

  // Fase 5: Peradaban Pendidikan Masa Depan (v21.0 – v26.0)
  {
    version: 'v21.0',
    major: 21,
    codename: 'Uwok Bertalenta',
    character: 'Menghargai Kodrat Alam Anak',
    description: 'Pemetaan bakat unik dan kecerdasan majemuk siswa selama 6 tahun masa SD menuju jenjang pendidikan berikutnya.',
    phase: 'Fase 5: Peradaban Pendidikan Masa Depan (v21.0 – v26.0)',
    phaseNumber: 5,
    status: 'planned',
  },
  {
    version: 'v22.0',
    major: 22,
    codename: 'Varanus Tangguh',
    character: 'Kedaulatan Teknologi Sekolah',
    description: 'Arsitektur Cloud Hibrida & Edge AI di peladen lokal sekolah agar tetap berdaya meski berada di wilayah minim jaringan.',
    phase: 'Fase 5: Peradaban Pendidikan Masa Depan (v21.0 – v26.0)',
    phaseNumber: 5,
    status: 'planned',
  },
  {
    version: 'v23.0',
    major: 23,
    codename: 'Wallaby Nusantara',
    character: 'Bhinneka Tunggal Ika',
    description: 'Repositori sejarah wilayah, bahasa daerah, dan budaya lokal berbasis geolokasi sekolah sebagai sumber belajar kontekstual.',
    phase: 'Fase 5: Peradaban Pendidikan Masa Depan (v21.0 – v26.0)',
    phaseNumber: 5,
    status: 'planned',
  },
  {
    version: 'v24.0',
    major: 24,
    codename: 'Xanthotis Harmoni',
    character: 'Ekosistem Sehat & Berkelanjutan',
    description: 'Keterhubungan terbuka dengan UKS/Puskesmas, perpustakaan daerah, dan tata kelola koperasi/kantin sehat sekolah.',
    phase: 'Fase 5: Peradaban Pendidikan Masa Depan (v21.0 – v26.0)',
    phaseNumber: 5,
    status: 'planned',
  },
  {
    version: 'v25.0',
    major: 25,
    codename: 'Yaki Visioner',
    character: 'Tata Kelola Akuntabel & Visioner',
    description: 'Analitik prediktif mutu sekolah untuk perencanaan program kerja dan pemeliharaan sarana prasarana pendidikan.',
    phase: 'Fase 5: Peradaban Pendidikan Masa Depan (v21.0 – v26.0)',
    phaseNumber: 5,
    status: 'planned',
  },
  {
    version: 'v26.0',
    major: 26,
    codename: 'Zosterops Gemilang',
    character: 'Pendidikan yang Memanusiakan Manusia',
    description: 'Puncak kematangan ekosistem digital di mana administrasi terotomatisasi penuh sehingga guru fokus menuntun budi pekerti peserta didik.',
    phase: 'Fase 5: Peradaban Pendidikan Masa Depan (v21.0 – v26.0)',
    phaseNumber: 5,
    status: 'planned',
  },
];

export function getMajorVersionNumber(versionString?: string | number): number {
  if (typeof versionString === 'number') {
    return Number.isFinite(versionString) && versionString > 0 ? Math.floor(versionString) : 4;
  }
  if (!versionString) return 4;
  const match = String(versionString).trim().match(/^[vV]?(\d+)/);
  if (match && match[1]) {
    const num = parseInt(match[1], 10);
    return Number.isFinite(num) && num > 0 ? num : 4;
  }
  return 4;
}

export function getReleaseCodename(versionString?: string | number): string {
  const major = getMajorVersionNumber(versionString);
  return RELEASE_CODENAMES[major] || 'Daya Inklusi';
}

export function getGenerationBadgeLabel(versionString?: string | number): string {
  const major = getMajorVersionNumber(versionString);
  const codename = getReleaseCodename(versionString);
  return `Generasi ${major} • ${codename}`;
}

// Alias untuk kompatibilitas kode yang sudah ada
export const CHANGELOG_LIST = CHANGELOG_DATA;

// SUMBER KEBENARAN TUNGGAL DINAMIS BERDASARKAN ELEMEN TERATAS CHANGELOG_DATA:
export const CURRENT_CHANGELOG_ITEM = CHANGELOG_DATA[0];
export const APP_VERSION = CHANGELOG_DATA[0]?.version || 'v8.0';
export const RELEASE_DATE = CHANGELOG_DATA[0]?.date || '11 Desember 2026';
export const RELEASE_DATE_SHORT = RELEASE_DATE.replace('November', 'Nov').replace('Desember', 'Des');
export const APP_VERSION_NUMBER = APP_VERSION.replace(/^v/i, '');
export const APP_VERSION_CODENAME = getReleaseCodename(APP_VERSION);
export const APP_VERSION_FOOTER_TEXT = `Versi ${APP_VERSION_NUMBER} • ${APP_VERSION_CODENAME}`;
export const APP_VERSION_TOOLTIP = '';

export const APP_VERSION_STORAGE_KEY = 'serbu21_app_version';

// Prefix cache UI/AI sementara yang aman dibersihkan saat pergantian versi aplikasi.
// DILARANG keras menghapus pending submissions, exam drafts, data siswa/guru, atau hasil ujian lokal.
const SAFE_STALE_CACHE_PREFIXES = [
  'serbu21_sarah_ai_cache_',
  'sekolahku_ui_cache_',
];

export function checkAndBumpAppVersionCache(): {
  upgraded: boolean;
  previousVersion: string | null;
  currentVersion: string;
} {
  if (typeof window === 'undefined' || !window.localStorage) {
    return { upgraded: false, previousVersion: null, currentVersion: APP_VERSION };
  }

  try {
    const previousVersion = window.localStorage.getItem(APP_VERSION_STORAGE_KEY);
    if (previousVersion === APP_VERSION) {
      return { upgraded: false, previousVersion, currentVersion: APP_VERSION };
    }

    const keysToRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (!k) continue;
      if (SAFE_STALE_CACHE_PREFIXES.some((prefix) => k.startsWith(prefix))) {
        keysToRemove.push(k);
      }
    }
    keysToRemove.forEach((k) => {
      try {
        window.localStorage.removeItem(k);
      } catch {
        // Ignore individual key errors
      }
    });

    window.localStorage.setItem(APP_VERSION_STORAGE_KEY, APP_VERSION);
    return {
      upgraded: true,
      previousVersion,
      currentVersion: APP_VERSION,
    };
  } catch {
    return { upgraded: false, previousVersion: null, currentVersion: APP_VERSION };
  }
}
