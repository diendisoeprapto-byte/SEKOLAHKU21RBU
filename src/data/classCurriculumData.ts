import { Subject } from '../types';

/**
 * Data Default Capaian Pembelajaran (CP) dan Tujuan Pembelajaran (TP)
 * Berdasarkan Kurikulum Merdeka Kemendikbudristek untuk SD (Kelas 1 s.d. Kelas 6).
 * Setiap jenjang kelas memiliki CP dan TP yang berbeda sesuai fase perkembangan peserta didik:
 * - Fase A: Kelas 1 dan Kelas 2
 * - Fase B: Kelas 3 dan Kelas 4
 * - Fase C: Kelas 5 dan Kelas 6
 */

export const getGradeNumberFromClass = (kelasName: string): number => {
  if (!kelasName) return 6;
  const match = kelasName.match(/(\d+)/);
  if (match) {
    const num = parseInt(match[1], 10);
    if (num >= 1 && num <= 6) return num;
  }
  return 6;
};

export type SeniBudayaBranch = 'Seni Musik' | 'Seni Rupa' | 'Seni Tari' | 'Seni Teater';

export const SENI_BUDAYA_BRANCHES: SeniBudayaBranch[] = [
  'Seni Musik',
  'Seni Rupa',
  'Seni Tari',
  'Seni Teater',
];

export const extractSeniBudayaBranch = (subjectName?: string): SeniBudayaBranch => {
  const low = (subjectName || '').toLowerCase();
  if (low.includes('musik')) return 'Seni Musik';
  if (low.includes('tari')) return 'Seni Tari';
  if (low.includes('teater')) return 'Seni Teater';
  return 'Seni Rupa';
};

export const getSeniBudayaPreset = (
  grade: number,
  branch: SeniBudayaBranch
): { name: string; description: string; tujuanPembelajaran: string[] } => {
  const fase = grade <= 2 ? 'Fase A' : grade <= 4 ? 'Fase B' : 'Fase C';
  const name = `Seni dan Budaya (${branch})`;

  if (branch === 'Seni Musik') {
    if (grade <= 2) {
      return {
        name,
        description: `[${fase} - Kelas ${grade}] Peserta didik mengenali bunyi alam dan bunyi buatan, menirukan pola irama sederhana menggunakan tepuk tangan atau alat musik ritmis, serta menyanyikan lagu anak-anak dengan intonasi yang tepat.`,
        tujuanPembelajaran: [
          'Membedakan sumber bunyi alam dan bunyi alat musik di sekitar sekolah',
          'Menirukan ketukan pola irama birama dua dan tiga dengan tepuk tangan',
          'Menyanyikan lagu wajib anak dan lagu daerah secara bersama-sama dengan percaya diri',
          'Memainkan alat musik ritmis sederhana (marakas/rebana kecil) mengikuti irama lagu',
        ],
      };
    }
    if (grade <= 4) {
      return {
        name,
        description: `[${fase} - Kelas ${grade}] Peserta didik membaca notasi angka dan ritme sederhana, memainkan alat musik melodis/ritmis secara ansambel kecil, serta mengapresiasi lagu daerah Nusantara.`,
        tujuanPembelajaran: [
          'Mengidentifikasi tinggi rendah nada pada tangga nada diatonis mayor',
          'Membaca dan menuliskan pola irama serta notasi angka lagu anak Nusantara',
          'Memainkan alat musik melodis (pianika/rekorder) secara individu maupun kelompok',
          'Menyanyikan lagu daerah dengan artikulasi, tempo, dan dinamika yang sesuai',
        ],
      };
    }
    return {
      name,
      description: `[${fase} - Kelas ${grade}] Peserta didik menganalisis unsur musik (tempo, dinamika, harmoni), menyanyikan lagu bertema kebangsaan dengan teknik vokal yang baik, dan menyajikan pertunjukan ansambel musik kreatif.`,
      tujuanPembelajaran: [
        'Menganalisis tanda tempo, dinamika, dan jenis alat musik tradisional Nusantara',
        'Menyanyikan lagu daerah dan nasional secara paduan suara dengan pembagian suara',
        'Mengaransemen iringan musik ritmis dan melodis sederhana pada lagu pilihan',
        'Menampilkan pertunjukan ansambel musik kelas secara kompak dan ekspresif',
      ],
    };
  }

  if (branch === 'Seni Tari') {
    if (grade <= 2) {
      return {
        name,
        description: `[${fase} - Kelas ${grade}] Peserta didik mengeksplorasi gerak anggota tubuh menirukan alam dan hewan, mengenal unsur ruang dan waktu dalam tari, serta merangkai gerak tari anak dengan gembira.`,
        tujuanPembelajaran: [
          'Menirukan gerak tumbuhan tertiup angin dan gerak hewan dengan koordinasi tubuh',
          'Membedakan gerak cepat, sedang, dan lambat mengikuti iringan ketukan',
          'Melakukan gerak tari sederhana di ruang pribadi dan ruang bersama dengan seimbang',
          'Menampilkan rangkaian gerak tari kreasi anak dengan ekspresi ceria',
        ],
      };
    }
    if (grade <= 4) {
      return {
        name,
        description: `[${fase} - Kelas ${grade}] Peserta didik mempraktikkan gerak dasar tari tradisional daerah (termasuk tari Betawi), pola lantai lurus dan lengkung, serta kekompakan gerak berkelompok.`,
        tujuanPembelajaran: [
          'Mempraktikkan ragam gerak dasar tangan, kaki, dan kepala pada tari tradisional daerah',
          'Menerapkan pola lantai garis lurus dan garis lengkung secara berkelompok',
          'Menyesuaikan gerak tari dengan iringan musik tradisional maupun modern',
          'Menunjukkan sikap menghargai keunikan tari tradisional Nusantara',
        ],
      };
    }
    return {
      name,
      description: `[${fase} - Kelas ${grade}] Peserta didik merancang koreografi tari kreasi baru berbasis tradisi Nusantara dengan memadukan unsur wiraga, wirama, wirasa, tata busana, dan pola lantai yang harmonis.`,
      tujuanPembelajaran: [
        'Menganalisis unsur pendukung tari (properti, tata busana, tata rias, dan iringan)',
        'Merancang rangkaian gerak tari kreasi daerah dengan variasi level dan pola lantai',
        'Menampilkan tari kreasi berkelompok dengan memperhatikan wiraga, wirama, dan wirasa',
        'Mengevaluasi dan mengapresiasi penyajian karya tari kelompok lain secara santun',
      ],
    };
  }

  if (branch === 'Seni Teater') {
    if (grade <= 2) {
      return {
        name,
        description: `[${fase} - Kelas ${grade}] Peserta didik berlatih olah tubuh, olah suara, dan ekspresi wajah dasar untuk memerankan tokoh fabel atau cerita anak sederhana dengan percaya diri.`,
        tujuanPembelajaran: [
          'Mengekspresikan perasaan senang, sedih, terkejut, dan marah melalui mimik wajah',
          'Melakukan latihan olah suara dengan pelafalan vokal dan intonasi yang jelas',
          'Menirukan gerak dan karakter tokoh hewan dalam dongeng anak',
          'Memerankan adegan pendek cerita rakyat bersama teman secara komunikatif',
        ],
      };
    }
    if (grade <= 4) {
      return {
        name,
        description: `[${fase} - Kelas ${grade}] Peserta didik mengembangkan teknik pantomim, improvisasi dialog sederhana, serta memerankan naskah drama pendek bertema persahabatan dan budaya daerah.`,
        tujuanPembelajaran: [
          'Mempraktikkan gerak pantomim untuk menggambarkan aktivitas sehari-hari tanpa kata',
          'Membaca naskah dialog pendek dengan artikulasi, jeda, dan penjiwaan tokoh yang tepat',
          'Bekerja sama dalam kelompok menyusun properti sederhana pementasan drama kelas',
          'Mementaskan drama pendek sederhana di depan kelas dengan percaya diri',
        ],
      };
    }
    return {
      name,
      description: `[${fase} - Kelas ${grade}] Peserta didik merancang skenario drama pendek, memadukan teknik akting, bloking panggung, dan tata artistik sederhana untuk pertunjukan teater anak bertema sosial dan kearifan lokal.`,
      tujuanPembelajaran: [
        'Menyusun naskah lakon pendek lengkap dengan alur cerita, tokoh, dan latar suasana',
        'Menerapkan teknik bloking panggung, vokal proyeksi, dan penghayatan karakter tokoh',
        'Mengatur properti dan tata artistik panggung sederhana secara kolaboratif',
        'Menampilkan pementasan teater kelas serta memberikan apresiasi konstruktif',
      ],
    };
  }

  // Default: Seni Rupa
  if (grade <= 2) {
    return {
      name,
      description: `[${fase} - Kelas ${grade}] Peserta didik mengeksplorasi unsur garis, bentuk, tekstur, dan warna dasar untuk menciptakan karya seni rupa dua dimensi dan kolase ekspresif dari bahan sekitar.`,
      tujuanPembelajaran: [
        'Mengenal aneka garis (lurus, lengkung, zigzag) dan bentuk geometris dalam gambar',
        'Mengenal warna primer dan sekunder serta mewarnai bidang secara rapi',
        'Membuat karya gambar ekspresif atau cetak alami bertema lingkungan sekitar',
        'Membuat karya kolase kreatif dari bahan kertas atau daun kering',
      ],
    };
  }
  if (grade <= 4) {
    return {
      name,
      description: `[${fase} - Kelas ${grade}] Peserta didik menggambar bentuk dekoratif dan perspektif sederhana, bereksperimen dengan tekstur, serta menciptakan karya kerajinan fungsional dari bahan daur ulang.`,
      tujuanPembelajaran: [
        'Menggambar motif ragam hias dekoratif geometris dan organis khas Nusantara',
        'Menerapkan prinsip komposisi dan perspektif sederhana pada gambar pemandangan/bangunan',
        'Bereksperimen menciptakan tekstur raba dan tekstur semu pada bidang gambar',
        'Membuat karya kriya 3 dimensi fungsional dari bahan daur ulang yang rapi',
      ],
    };
  }
  return {
    name,
    description: `[${fase} - Kelas ${grade}] Peserta didik menerapkan prinsip ritme, keseimbangan, dan proporsi dalam berkarya seni rupa dua dimensi maupun tiga dimensi serta menyelenggarakan pameran mini kelas.`,
    tujuanPembelajaran: [
      'Menerapkan prinsip ritme, keseimbangan, dan tipografi pada poster kampanye',
      'Membuat karya seni kriya anyaman, makrame, atau patung figuratif 3 dimensi',
      'Mengolah bahan daur ulang menjadi karya seni rupa terapan yang bernilai guna',
      'Menyelenggarakan pameran dan apresiasi karya seni rupa kelas secara mandiri',
    ],
  };
};

export const buildReligionSubjectsForGrade = (grade: number, kelasName: string): Subject[] => {
  const kPrefix = `k${grade}`;
  const islamPresets: Record<number, { description: string; tujuanPembelajaran: string[] }> = {
    1: {
      description:
        '[Fase A - Kelas 1] Peserta didik mengenal huruf hijaiyah berharakat, surah pendek Al-Fatihah dan Al-Ikhlas, mengenal rukun Islam, serta membiasakan sikap santun.',
      tujuanPembelajaran: [
        'Mengenal dan melafalkan huruf hijaiyah berharakat fathah, kasrah, dan dhommah',
        'Menghafal dan melafalkan surah Al-Fatihah dan Al-Ikhlas dengan tartil',
        'Menyebutkan rukun Islam dan mengucapkan dua kalimat syahadat',
        'Mempraktikkan adab makan, minum, dan berdoa sebelum beraktivitas',
      ],
    },
    2: {
      description:
        '[Fase A - Kelas 2] Peserta didik membaca dan menghafal Surah An-Nas, memahami Asmaul Husna Al-Kholiq, dan mempraktikkan tata cara bersuci (wudhu).',
      tujuanPembelajaran: [
        'Membaca dan menghafal Surah An-Nas dengan makhraj huruf yang tepat',
        'Menjelaskan makna Asmaul Husna Al-Kholiq dan Al-Quddus',
        'Mempraktikkan rukun dan sunnah wudhu secara berurutan dan tertib',
        'Membiasakan perilaku hidup bersih dan bersikap jujur kepada orang tua',
      ],
    },
    3: {
      description:
        '[Fase B - Kelas 3] Peserta didik membaca Surah Al-Kautsar, beriman kepada 10 Malaikat Allah dan tugasnya, serta mempraktikkan gerakan sholat fardhu.',
      tujuanPembelajaran: [
        'Membaca dan menuliskan ayat-ayat Surah Al-Kautsar dengan kaidah tajwid',
        'Mengenal 10 Malaikat Allah SWT beserta tugas-tugas yang diembannya',
        'Menghafal bacaan dan mempraktikkan gerakan sholat fardhu secara tertib',
        'Meneladani sifat rendah hati (tawadhu) dan hemat dalam kehidupan harian',
      ],
    },
    4: {
      description:
        '[Fase B - Kelas 4] Peserta didik membaca Surah Al-Hujurat: 13 tentang menghargai keragaman, memahami Asmaul Husna Al-Malik, dan mengenal tanda baligh.',
      tujuanPembelajaran: [
        'Membaca dan menghafal Surah Al-Hujurat ayat 13 dengan hukum bacaan tajwid',
        "Menjelaskan makna Asmaul Husna Al-Malik, Al-Quddus, As-Salam, dan Al-Mu'min",
        'Menjelaskan tanda-tanda usia baligh menurut pandangan ilmu fiqih dan medis',
        'Membiasakan sikap toleransi dan tolong-menolong dalam keragaman budaya',
      ],
    },
    5: {
      description:
        "[Fase C - Kelas 5] Peserta didik memahami Surah Al-Ma'un tentang kepedulian sosial, beriman kepada kitab-kitab Allah SWT, dan meneladani Nabi Ulul Azmi.",
      tujuanPembelajaran: [
        "Membaca, menghafal, dan memahami pesan kepedulian yatim dalam Surah Al-Ma'un",
        'Menyebutkan 4 nama kitab suci Allah SWT beserta para Rasul penerimanya',
        'Meneladani keteguhan hati dan kesabaran para Nabi Ulul Azmi',
        'Membiasakan sikap saling menghargai pendapat dan gemar berinfak',
      ],
    },
    6: {
      description:
        '[Fase C - Kelas 6] Peserta didik memahami pesan pokok Surah Al-Kafirun dan Ad-Duha, beriman kepada Hari Akhir (Kiamat), serta menghitung zakat fitrah dan infak.',
      tujuanPembelajaran: [
        'Membaca dan menghafal Surah Al-Kafirun dan Ad-Duha dengan tartil dan tajwid',
        'Menjelaskan peristiwa dan tanda-tanda datangnya Hari Kiamat serta hikmahnya',
        'Menghitung dan mempraktikkan simulasi pembayaran zakat fitrah dan sedekah',
        'Menunjukkan sikap toleransi beragama dan menjauhi perilaku tercela',
      ],
    },
  };

  const fase = grade <= 2 ? 'Fase A' : grade <= 4 ? 'Fase B' : 'Fase C';
  const islam = islamPresets[grade] || islamPresets[6];

  const kristenDesc =
    grade <= 2
      ? `[${fase} - Kelas ${grade}] Peserta didik mengenal Allah sebagai Pencipta, bersyukur atas tubuh dan keluarga pemberian Tuhan, serta mempraktikkan kasih kepada sesama.`
      : grade <= 4
      ? `[${fase} - Kelas ${grade}] Peserta didik memahami kisah karya keselamatan Yesus Kristus, makna ibadah sejati, serta mewujudkan sikap pengampunan dan tolong-menolong di sekolah.`
      : `[${fase} - Kelas ${grade}] Peserta didik menghayati makna pertobatan dan pemeliharaan Allah, melayani sesama dalam gereja dan masyarakat, serta menjaga keutuhan ciptaan Tuhan.`;
  const kristenTps =
    grade <= 2
      ? [
          'Mengucapkan syukur atas ciptaan Tuhan dan anggota tubuh melalui doa sederhana',
          'Menunjukkan kasih kepada orang tua dan teman dalam pergaulan di kelas',
          'Menceritakan kembali kisah kasih Tuhan Yesus dalam keluarga secara sederhana',
          'Membiasakan sikap jujur, disiplin, dan rajin berdoa sebelum belajar',
        ]
      : grade <= 4
      ? [
          'Menjelaskan makna ibadah yang sejati dalam kehidupan keluarga dan sekolah',
          'Mempraktikkan sikap saling mengampuni dan menolong teman tanpa membeda-bedakan',
          'Mengidentifikasi tokoh-tokoh Alkitab yang taat dan setia kepada perintah Allah',
          'Menjaga kebersihan lingkungan sekolah sebagai wujud tanggung jawab ciptaan Allah',
        ]
      : [
          'Menjelaskan makna karya keselamatan Allah melalui pengorbanan Yesus Kristus',
          'Mewujudkan pelayanan kasih dan kepedulian sosial di lingkungan sekolah dan masyarakat',
          'Menunjukkan sikap toleransi beragama dan hidup rukun dalam keberagaman Indonesia',
          'Merawat alam ciptaan Tuhan dengan tindakan pelestarian lingkungan sehari-hari',
        ];

  const katolikDesc =
    grade <= 2
      ? `[${fase} - Kelas ${grade}] Peserta didik mengenal dirinya sebagai ciptaan Allah yang unik, mengenal doa Bapa Kami dan Salam Maria, serta membiasakan kasih dalam keluarga.`
      : grade <= 4
      ? `[${fase} - Kelas ${grade}] Peserta didik memahami Sepuluh Perintah Allah, makna Sakramen Baptis dan Ekaristi, serta meneladani Yesus Kristus dalam tindakan kasih.`
      : `[${fase} - Kelas ${grade}] Peserta didik mengimani Yesus Kristus sebagai Putra Allah, memahami peran Roh Kudus dalam Gereja, serta mengamalkan pelayanan bagi sesama dan bangsa.`;
  const katolikTps =
    grade <= 2
      ? [
          'Membuat tanda salib dan mengucapkan doa Bapa Kami dengan sikap hormat',
          'Mensyukuri kelebihan diri sendiri dan menghargai keunikan teman sekelas',
          'Menceritakan teladan kasih keluarga kudus Nazaret dalam hidup sehari-hari',
          'Mempraktikkan sikap sopan santun dan suka menolong di rumah dan sekolah',
        ]
      : grade <= 4
      ? [
          'Menjelaskan makna Sepuluh Perintah Allah sebagai pedoman hidup anak Katolik',
          'Mengenal makna Sakramen Baptis dan Ekaristi dalam kehidupan menggereja',
          'Menerapkan nilai keadilan, kejujuran, dan pengampunan di lingkungan sekolah',
          'Berpartisipasi aktif dalam kegiatan doa bersama dan aksi sosial kelas',
        ]
      : [
          'Menjelaskan karya Roh Kudus yang mempersatukan umat beriman dan Gereja',
          'Meneladani semangat pelayanan Yesus Kristus bagi kaum kecil dan membutuhkan',
          'Mengamalkan tanggung jawab warga negara Katolik dalam menjaga kerukunan umat',
          'Menunjukkan sikap peduli lingkungan dan kejujuran dalam setiap aktivitas belajar',
        ];

  const hinduDesc =
    grade <= 2
      ? `[${fase} - Kelas ${grade}] Peserta didik mengenal Hyang Widhi Wasa melalui ciptaan-Nya, membiasakan Tri Sandhya dan Kramaning Sembah dasar, serta berperilaku Tri Kaya Parisudha.`
      : grade <= 4
      ? `[${fase} - Kelas ${grade}] Peserta didik memahami ajaran Tri Hita Karana, Panca Sradha, dan cerita kepahlawanan Ramayana-Mahabharata untuk membentuk budi pekerti luhur.`
      : `[${fase} - Kelas ${grade}] Peserta didik mendalami ajaran Catur Purusa Artha, Karma Phala, dan nilai Dharma dalam menjaga keharmonisan dengan Tuhan, sesama, dan alam.`;
  const hinduTps =
    grade <= 2
      ? [
          'Mengucapkan mantra Gayatri dan doa Puja Tri Sandhya secara tertib',
          'Membedakan perbuatan baik dan buruk berdasarkan ajaran Tri Kaya Parisudha',
          'Mengenal ciptaan Sang Hyang Widhi Wasa dan cara menyayangi makhluk hidup',
          'Membiasakan ucapan salam Om Swastyastu dengan sikap Anjali yang santun',
        ]
      : grade <= 4
      ? [
          'Menjelaskan bagian-bagian ajaran Tri Hita Karana dalam kehidupan sekolah',
          'Menyebutkan lima keyakinan dasar umat Hindu dalam ajaran Panca Sradha',
          'Meneladani nilai kesetiaan dan kebenaran tokoh cerita Ramayana dan Mahabharata',
          'Melaksanakan persembahyangan Kramaning Sembah sesuai tata urutan yang benar',
        ]
      : [
          'Menganalisis hukum sebab akibat (Karma Phala) dalam perilaku sehari-hari',
          'Menerapkan ajaran Catur Guru (menghormati orang tua, guru, pemerintah, Tuhan)',
          'Mengamalkan nilai Dharma dan ahimsa dalam menjaga kerukunan antarumat',
          'Melestarikan kesucian dan kebersihan pura serta lingkungan sekolah',
        ];

  const buddhaDesc =
    grade <= 2
      ? `[${fase} - Kelas ${grade}] Peserta didik mengenal riwayat Pangeran Siddhartha, mempraktikkan namaskara dan sila dasar, serta membiasakan cinta kasih (Metta) kepada semua makhluk.`
      : grade <= 4
      ? `[${fase} - Kelas ${grade}] Peserta didik memahami Pancasila Buddhis, makna Triratna (Buddha, Dhamma, Sangha), serta kisah Jataka untuk menumbuhkan kebijaksanaan dan welas asih.`
      : `[${fase} - Kelas ${grade}] Peserta didik mendalami Empat Kebenaran Mulia, Hukum Karma, dan meditasi ketenangan batin untuk membentuk karakter penuh cinta kasih dan tanggung jawab.`;
  const buddhaTps =
    grade <= 2
      ? [
          'Melakukan sikap namaskara dan mengucapkan salam Namo Buddhaya dengan santun',
          'Menceritakan secara sederhana masa kecil Pangeran Siddhartha Gautama',
          'Mempraktikkan cinta kasih (Metta) dengan tidak menyakiti teman dan hewan',
          'Membiasakan ucapan yang jujur, lembut, dan suka berdana kepada sesama',
        ]
      : grade <= 4
      ? [
          'Menjelaskan makna perlindungan kepada Triratna (Buddha, Dhamma, Sangha)',
          'Mengamalkan lima aturan moral Pancasila Buddhis dalam pergaulan sekolah',
          'Meneladani sifat kebajikan Bodhisattva dari kisah-kisah Jataka pilihan',
          'Melatih konsentrasi pikiran melalui praktik meditasi pernapasan singkat',
        ]
      : [
          'Menjelaskan pokok ajaran Empat Kebenaran Mulia dan Jalan Mulia Berunsur Delapan',
          'Menerapkan kesadaran penuh (Sati) dalam mengendalikan ucapan dan perbuatan',
          'Mengamalkan semangat berdana dan kerukunan antarumat beragama di masyarakat',
          'Menjaga kelestarian lingkungan hidup sebagai wujud kasih terhadap semua makhluk',
        ];

  const konghucuDesc =
    grade <= 2
      ? `[${fase} - Kelas ${grade}] Peserta didik mengenal Tian sebagai Maha Pencipta, meneladani sikap bakti (Xiao) kepada orang tua, serta membiasakan salam Wei De Dong Tian.`
      : grade <= 4
      ? `[${fase} - Kelas ${grade}] Peserta didik memahami ajaran Wu Chang (Lima Kebajikan) dan kisah teladan Nabi Kongzi, serta mengamalkan sikap hormat dan jujur di rumah dan sekolah.`
      : `[${fase} - Kelas ${grade}] Peserta didik menghayati ajaran Delapan Kebajikan (Ba De) dan laku bakti (Xiao) sebagai wujud iman kepada Tian dalam kehidupan bermasyarakat yang harmonis.`;
  const konghucuTps =
    grade <= 2
      ? [
          'Mengucapkan salam keagamaan Konghucu dengan sikap Bao Quan yang benar',
          'Mempraktikkan sikap berbakti (Xiao) dan hormat kepada orang tua serta guru',
          'Mengenal riwayat singkat Nabi Kongzi sebagai teladan gemar belajar',
          'Membiasakan sikap jujur (Xin) dan ramah kepada seluruh teman di sekolah',
        ]
      : grade <= 4
      ? [
          'Menyebutkan Lima Kebajikan (Wu Chang: Ren, Yi, Li, Zhi, Xin) dan contohnya',
          'Mempraktikkan tata krama (Li) dalam beribadah di Lithang/Kelenteng dan rumah',
          'Menunjukkan rasa cinta kasih (Ren) dengan membantu teman yang mengalami kesulitan',
          'Menerapkan disiplin diri dan semangat belajar sepanjang hayat',
        ]
      : [
          'Menjelaskan makna Delapan Kebajikan (Ba De) dalam membangun karakter mulia',
          'Mengamalkan prinsip keharmonisan Zhong Shu (setia dan tepa selira) dalam kelompok',
          'Menjaga tradisi luhur penghormatan leluhur dan kerukunan antarumat beragama',
          'Menunjukkan tanggung jawab moral dan kepedulian sosial di lingkungan sekitar',
        ];

  return [
    {
      id: `s_${kPrefix}_pabp_islam`,
      code: `PAIBP-${grade}`,
      name: 'Pendidikan Agama Islam dan Budi Pekerti',
      kategori: 'agama',
      agamaKhusus: 'Islam',
      kktp: 75,
      kelas: kelasName,
      description: islam.description,
      tujuanPembelajaran: islam.tujuanPembelajaran,
    },
    {
      id: `s_${kPrefix}_pabp_kristen`,
      code: `PAKR-${grade}`,
      name: 'Pendidikan Agama Kristen dan Budi Pekerti',
      kategori: 'agama',
      agamaKhusus: 'Kristen',
      kktp: 75,
      kelas: kelasName,
      description: kristenDesc,
      tujuanPembelajaran: kristenTps,
    },
    {
      id: `s_${kPrefix}_pabp_katolik`,
      code: `PAKA-${grade}`,
      name: 'Pendidikan Agama Katolik dan Budi Pekerti',
      kategori: 'agama',
      agamaKhusus: 'Katolik',
      kktp: 75,
      kelas: kelasName,
      description: katolikDesc,
      tujuanPembelajaran: katolikTps,
    },
    {
      id: `s_${kPrefix}_pabp_hindu`,
      code: `PAHI-${grade}`,
      name: 'Pendidikan Agama Hindu dan Budi Pekerti',
      kategori: 'agama',
      agamaKhusus: 'Hindu',
      kktp: 75,
      kelas: kelasName,
      description: hinduDesc,
      tujuanPembelajaran: hinduTps,
    },
    {
      id: `s_${kPrefix}_pabp_buddha`,
      code: `PABU-${grade}`,
      name: 'Pendidikan Agama Buddha dan Budi Pekerti',
      kategori: 'agama',
      agamaKhusus: 'Buddha',
      kktp: 75,
      kelas: kelasName,
      description: buddhaDesc,
      tujuanPembelajaran: buddhaTps,
    },
    {
      id: `s_${kPrefix}_pabp_konghucu`,
      code: `PAKO-${grade}`,
      name: 'Pendidikan Agama Konghucu dan Budi Pekerti',
      kategori: 'agama',
      agamaKhusus: 'Konghucu',
      kktp: 75,
      kelas: kelasName,
      description: konghucuDesc,
      tujuanPembelajaran: konghucuTps,
    },
  ];
};

export const getDefaultSubjectsForGrade = (grade: number, kelasName: string): Subject[] => {
  const kPrefix = `k${grade}`;
  const religionSubjects = buildReligionSubjectsForGrade(grade, kelasName);

  switch (grade) {
    case 1:
      return [
        ...religionSubjects,
        {
          id: `s_${kPrefix}_pancasila`,
          code: 'PANCASILA-1',
          name: 'Pendidikan Pancasila',
          kategori: 'umum',
          kktp: 75,
          kelas: kelasName,
          description: '[Fase A - Kelas 1] Peserta didik mengenal simbol lima sila Pancasila dalam lambang Garuda Pancasila, menaati aturan di rumah dan di sekolah, serta menghargai perbedaan diri dan teman.',
          tujuanPembelajaran: [
            'Mengenal 5 simbol sila Pancasila pada perisai Garuda Pancasila',
            'Mengidentifikasi aturan menjaga ketertiban dan kebersihan di kelas',
            'Mempraktikkan sikap gotong royong dan tolong-menolong sesama teman',
            'Mengenal keragaman karakteristik fisik dan identitas teman sekelas',
          ],
        },
        {
          id: `s_${kPrefix}_bindo`,
          code: 'BINDO-1',
          name: 'Bahasa Indonesia',
          kategori: 'umum',
          kktp: 75,
          kelas: kelasName,
          description: '[Fase A - Kelas 1] Peserta didik menyimak instruksi lisan sederhana, mengeja suku kata terbuka (ba, ca, da), membaca kata benda sehari-hari, serta menulis huruf lepas dan kalimat pendek.',
          tujuanPembelajaran: [
            'Mengeja dan menggabungkan suku kata terbuka menjadi kata bermakna',
            'Membaca kata-kata bergambar benda di lingkungan sekitar sekolah',
            'Menulis huruf alfabet kapital dan kecil dengan arah garis yang benar',
            'Menyampaikan salam, terima kasih, dan permintaan maaf secara santun',
          ],
        },
        {
          id: `s_${kPrefix}_mtk`,
          code: 'MTK-1',
          name: 'Matematika',
          kategori: 'umum',
          kktp: 75,
          kelas: kelasName,
          description: '[Fase A - Kelas 1] Peserta didik membilang dan membandingkan bilangan cacah sampai 20, melakukan penjumlahan dan pengurangan s.d 20, serta mengelompokkan bentuk bangun datar dasar.',
          tujuanPembelajaran: [
            'Membilang, menulis, dan mengurutkan bilangan cacah dari 1 sampai 20',
            'Menyelesaikan operasi penjumlahan bilangan cacah sampai dengan 20',
            'Menyelesaikan operasi pengurangan bilangan cacah sampai dengan 20',
            'Mengenal dan mengelompokkan bangun segitiga, segiempat, dan lingkaran',
          ],
        },
        {
          id: `s_${kPrefix}_pjok`,
          code: 'PJOK-1',
          name: 'Pendidikan Jasmani, Olahraga, dan Kesehatan (PJOK)',
          kategori: 'umum',
          kktp: 75,
          kelas: kelasName,
          description: '[Fase A - Kelas 1] Peserta didik mempraktikkan variasi pola gerak dasar lokomotor (jalan, lari, lompat), menjaga keseimbangan statis, dan membiasakan mencuci tangan.',
          tujuanPembelajaran: [
            'Melakukan gerakan berjalan dan berlari ke berbagai arah secara teratur',
            'Melakukan gerak melompat dan mendarat dengan kedua kaki seimbang',
            'Mempraktikkan sikap tubuh tegak saat berdiri dan duduk',
            'Menjaga kebersihan pakaian dan kebiasaan cuci tangan dengan sabun',
          ],
        },
        {
          id: `s_${kPrefix}_seni`,
          code: 'SENI-1',
          name: 'Seni dan Budaya (Seni Rupa)',
          kategori: 'umum',
          kktp: 75,
          kelas: kelasName,
          description: '[Fase A - Kelas 1] Peserta didik mengeksplorasi garis lurus, lengkung, warna primer, dan menciptakan gambar ekspresif pengalaman sehari-hari.',
          tujuanPembelajaran: [
            'Mengenal aneka garis (lurus, lengkung, zigzag) dalam membuat bentuk',
            'Mengenal tiga warna primer (merah, kuning, biru) dan mewarnai rapi',
            'Menggambar bebas pemandangan atau keluarga dengan percaya diri',
            'Membuat karya kolase sederhana dari robekan kertas warna-warni',
          ],
        },
        {
          id: `s_${kPrefix}_plbj`,
          code: 'PLBJ-1',
          name: 'Muatan Lokal (PLBJ)',
          kategori: 'muatan_lokal',
          kktp: 75,
          kelas: kelasName,
          description: '[Fase A - Kelas 1] Peserta didik mengenal permainan tradisional Betawi (Hom Pim Pa), lagu anak Betawi (Kicir-Kicir), dan ornamen rumah adat Betawi gigi balang.',
          tujuanPembelajaran: [
            'Menyanyikan lagu anak Betawi "Kicir-Kicir" dan "Lenggang Kangkung"',
            'Mempraktikkan permainan tradisional Betawi Hom Pim Pa dan Ular Naga',
            'Mengenal bentuk ornamen khas Betawi gigi balang pada lisplang rumah',
            'Membiasakan membuang sampah pada tempatnya di lingkungan sekolah Jakarta',
          ],
        },
      ];

    case 2:
      return [
        ...religionSubjects,
        {
          id: `s_${kPrefix}_pancasila`,
          code: 'PANCASILA-2',
          name: 'Pendidikan Pancasila',
          kategori: 'umum',
          kktp: 75,
          kelas: kelasName,
          description: '[Fase A - Kelas 2] Peserta didik mengidentifikasi keragaman hobi dan suku di sekolah, melaksanakan aturan bersama keluarga, dan bermusyawarah sederhana.',
          tujuanPembelajaran: [
            'Menjelaskan makna sila kedua dan ketiga Pancasila dalam pergaulan',
            'Melaksanakan aturan kesepakatan pembagian tugas piket di kelas',
            'Menunjukkan sikap menghargai perbedaan bahasa daerah teman',
            'Bermusyawarah sederhana dalam memilih ketua kelas atau kelompok',
          ],
        },
        {
          id: `s_${kPrefix}_bindo`,
          code: 'BINDO-2',
          name: 'Bahasa Indonesia',
          kategori: 'umum',
          kktp: 75,
          kelas: kelasName,
          description: '[Fase A - Kelas 2] Peserta didik membaca teks narasi fabel, membuat kalimat tanya (apa, siapa, di mana), serta menulis tegak bersambung kalimat pendek.',
          tujuanPembelajaran: [
            'Menemukan tokoh dan pesan moral dalam dongeng fabel anak',
            'Menyusun kalimat menggunakan kata tanya apa, siapa, di mana, dan kapan',
            'Menulis kalimat dengan huruf tegak bersambung yang rapi dan proporsional',
            'Menceritakan kembali pengalaman liburan dengan runtut di depan kelas',
          ],
        },
        {
          id: `s_${kPrefix}_mtk`,
          code: 'MTK-2',
          name: 'Matematika',
          kategori: 'umum',
          kktp: 75,
          kelas: kelasName,
          description: '[Fase A - Kelas 2] Peserta didik membilang bilangan cacah sampai 100, penjumlahan dan pengurangan bersusun ratusan, serta mengenal pecahan 1/2, 1/3, 1/4.',
          tujuanPembelajaran: [
            'Membaca, menulis, dan menentukan nilai tempat bilangan cacah 1-100',
            'Menyelesaikan penjumlahan dan pengurangan bilangan cacah bersusun ratusan',
            'Mengenal konsep pecahan sederhana 1/2, 1/3, dan 1/4 menggunakan benda konkret',
            'Mengukur panjang benda menggunakan satuan tidak baku (jengkal, depa)',
          ],
        },
        {
          id: `s_${kPrefix}_pjok`,
          code: 'PJOK-2',
          name: 'Pendidikan Jasmani, Olahraga, dan Kesehatan (PJOK)',
          kategori: 'umum',
          kktp: 75,
          kelas: kelasName,
          description: '[Fase A - Kelas 2] Peserta didik mempraktikkan gerak non-lokomotor (meliuk, memutar, mengayun), keseimbangan statis, dan gerak berirama langkah tunggal.',
          tujuanPembelajaran: [
            'Melakukan variasi gerak meliukkan badan dan mengayunkan lengan',
            'Menjaga keseimbangan berdiri dengan satu kaki selama 10 detik',
            'Mempraktikkan senam irama langkah kaki tunggal dan ganda bersama musik',
            'Menjelaskan manfaat makanan bergizi seimbang untuk pertumbuhan tubuh',
          ],
        },
        {
          id: `s_${kPrefix}_seni`,
          code: 'SENI-2',
          name: 'Seni dan Budaya (Seni Rupa)',
          kategori: 'umum',
          kktp: 75,
          kelas: kelasName,
          description: '[Fase A - Kelas 2] Peserta didik membuat karya seni cetak alami (pelepah pisang/daun), membuat kolase bahan alam, dan menghias benda fungsional.',
          tujuanPembelajaran: [
            'Membuat karya cetak grafis alami menggunakan pelepah pisang dan kentang',
            'Membuat kolase bentuk hewan menggunakan daun-daun kering di sekolah',
            'Membuat pola ragam hias dekoratif pada wadah pensil buatan sendiri',
            'Menghargai keunikan dan kerapian karya seni hasil buatan teman',
          ],
        },
        {
          id: `s_${kPrefix}_plbj`,
          code: 'PLBJ-2',
          name: 'Muatan Lokal (PLBJ)',
          kategori: 'muatan_lokal',
          kktp: 75,
          kelas: kelasName,
          description: '[Fase A - Kelas 2] Peserta didik mengenal gerak dasar tari Sirih Kuning Betawi, minuman rempah Bir Pletok, dan tata tertib menaiki angkutan kota Jakarta.',
          tujuanPembelajaran: [
            'Mempraktikkan gerak dasar tangan dan langkah kaki tari Sirih Kuning',
            'Menyebutkan bahan-bahan rempah alami dalam minuman khas Betawi Bir Pletok',
            'Mengenal etika dan keselamatan menaiki angkutan umum Mikrotrans di Jakarta',
            'Mengenal fungsi Ruang Publik Terbuka Ramah Anak (RPTRA) di Jakarta Utara',
          ],
        },
      ];

    case 3:
      return [
        ...religionSubjects,
        {
          id: `s_${kPrefix}_pancasila`,
          code: 'PANCASILA-3',
          name: 'Pendidikan Pancasila',
          kategori: 'umum',
          kktp: 75,
          kelas: kelasName,
          description: '[Fase B - Kelas 3] Peserta didik menghargai keragaman pakaian adat dan rumah adat di Indonesia, melaksanakan hak dan kewajiban anak di lingkungan warga.',
          tujuanPembelajaran: [
            'Mengidentifikasi pakaian tradisional dan rumah adat dari berbagai provinsi',
            'Menunjukkan sikap toleransi dan rukun antar pemeluk agama di sekolah',
            'Melaksanakan kewajiban menjaga fasilitas umum di lingkungan RT/RW',
            'Menerapkan musyawarah mufakat dalam menyelesaikan masalah kelompok',
          ],
        },
        {
          id: `s_${kPrefix}_bindo`,
          code: 'BINDO-3',
          name: 'Bahasa Indonesia',
          kategori: 'umum',
          kktp: 75,
          kelas: kelasName,
          description: '[Fase B - Kelas 3] Peserta didik menemukan ide pokok paragraf deskripsi, menulis teks petunjuk arah/denah, serta menggunakan huruf kapital dan tanda titik.',
          tujuanPembelajaran: [
            'Menemukan gagasan pokok dan informasi pendukung dalam teks deskripsi',
            'Menuliskan teks instruksi petunjuk membuat sesuatu secara sistematis',
            'Membaca denah sekolah dan menjelaskan arah mata angin dengan tepat',
            'Menggunakan huruf kapital pada nama orang, kota, dan hari secara benar',
          ],
        },
        {
          id: `s_${kPrefix}_mtk`,
          code: 'MTK-3',
          name: 'Matematika',
          kategori: 'umum',
          kktp: 75,
          kelas: kelasName,
          description: '[Fase B - Kelas 3] Peserta didik menyelesaikan operasi bilangan cacah s.d 1.000, perkalian dan pembagian dasar, serta mengukur panjang dan berat dengan satuan baku.',
          tujuanPembelajaran: [
            'Melakukan operasi penjumlahan dan pengurangan bilangan cacah s.d 1.000',
            'Menyelesaikan soal cerita perkalian dan pembagian dalam konteks harian',
            'Mengukur panjang benda dengan satuan baku meter (m) dan sentimeter (cm)',
            'Mengukur berat benda menggunakan satuan gram (g) dan kilogram (kg)',
          ],
        },
        {
          id: `s_${kPrefix}_ipas`,
          code: 'IPAS-3',
          name: 'Ilmu Pengetahuan Alam dan Sosial (IPAS)',
          kategori: 'umum',
          kktp: 75,
          kelas: kelasName,
          description: '[Fase B - Kelas 3] Peserta didik mengamati perubahan wujud zat (mencair, membeku, menguap), adaptasi habitat hewan, serta kenampakan alam dan buatan.',
          tujuanPembelajaran: [
            'Menganalisis proses perubahan wujud zat melalui percobaan sederhana',
            'Mengidentifikasi adaptasi bagian tubuh hewan sesuai tempat hidupnya',
            'Membedakan kenampakan alam (gunung, sungai) dan buatan (waduk, jembatan)',
            'Menjelaskan kebutuhan pokok manusia (sandang, pangan, papan)',
          ],
        },
        {
          id: `s_${kPrefix}_pjok`,
          code: 'PJOK-3',
          name: 'Pendidikan Jasmani, Olahraga, dan Kesehatan (PJOK)',
          kategori: 'umum',
          kktp: 75,
          kelas: kelasName,
          description: '[Fase B - Kelas 3] Peserta didik mempraktikkan keterampilan gerak manipulatif (melempar, menangkap, menendang bola), dan permainan bola kasti.',
          tujuanPembelajaran: [
            'Mempraktikkan teknik melempar dan menangkap bola kasti melambung dan mendatar',
            'Melakukan kombinasi gerak menendang dan menghentikan bola sepak',
            'Bermain permainan kasti sederhana dengan mematuhi aturan sportif',
            'Menjaga kebersihan kuku dan rambut untuk mencegah penyakit',
          ],
        },
        {
          id: `s_${kPrefix}_seni`,
          code: 'SENI-3',
          name: 'Seni dan Budaya (Seni Rupa)',
          kategori: 'umum',
          kktp: 75,
          kelas: kelasName,
          description: '[Fase B - Kelas 3] Peserta didik menggambar pola dekoratif batik sederhana, membuat origami hewan 3D, dan memadukan warna komplementer.',
          tujuanPembelajaran: [
            'Menggambar motif pola dekoratif geometris dan organis pada kertas gambar',
            'Melipat kertas origami membentuk berbagai macam figur hewan 3 dimensi',
            'Bereksperimen mencampur warna primer menjadi warna sekunder dan tersier',
            'Mengapresiasi keindahan karya seni dekoratif daerah di Indonesia',
          ],
        },
        {
          id: `s_${kPrefix}_bing`,
          code: 'BING-3',
          name: 'Bahasa Inggris',
          kategori: 'umum',
          kktp: 75,
          kelas: kelasName,
          description: '[Fase B - Kelas 3] Peserta didik membaca jam (telling time), menyebutkan rutinitas harian, serta mengungkapkan makanan dan minuman favorit.',
          tujuanPembelajaran: [
            'Telling time using "o\'clock" and "half past" correctly',
            'Describing daily activities from waking up until sleeping at night',
            'Expressing likes and dislikes about favorite food and drinks',
            'Using "There is" and "There are" to describe objects in the classroom',
          ],
        },
        {
          id: `s_${kPrefix}_plbj`,
          code: 'PLBJ-3',
          name: 'Muatan Lokal (PLBJ)',
          kategori: 'muatan_lokal',
          kktp: 75,
          kelas: kelasName,
          description: '[Fase B - Kelas 3] Peserta didik mengenal sejarah boneka raksasa Ondel-Ondel, jajanan tradisional Kembang Goyang, dan menjaga taman kota Jakarta.',
          tujuanPembelajaran: [
            'Menjelaskan makna dan perlengkapan pakaian boneka raksasa Ondel-Ondel Betawi',
            'Mengenal bahan dan proses penggorengan jajanan tradisional Kembang Goyang',
            'Menjaga tanaman dan kebersihan fasilitas taman kota Jakarta',
            'Mengenal lagu daerah Betawi "Jali-Jali" dan maknanya',
          ],
        },
      ];

    case 4:
      return [
        ...religionSubjects,
        {
          id: `s_${kPrefix}_pancasila`,
          code: 'PANCASILA-4',
          name: 'Pendidikan Pancasila',
          kategori: 'umum',
          kktp: 75,
          kelas: kelasName,
          description: '[Fase B - Kelas 4] Peserta didik menganalisis penerapan sila-sila Pancasila di sekolah, mematuhi norma hukum dan kesusilaan, serta menyusun kesepakatan kelas.',
          tujuanPembelajaran: [
            'Menganalisis contoh penerapan nilai-nilai Pancasila di lingkungan sekolah',
            'Membedakan norma agama, hukum, kesusilaan, dan kesopanan di masyarakat',
            'Menyusun dan mematuhi kesepakatan tata tertib kelas secara konsisten',
            'Menghargai keragaman suku bangsa dan budaya dalam semboyan Bhinneka Tunggal Ika',
          ],
        },
        {
          id: `s_${kPrefix}_bindo`,
          code: 'BINDO-4',
          name: 'Bahasa Indonesia',
          kategori: 'umum',
          kktp: 75,
          kelas: kelasName,
          description: '[Fase B - Kelas 4] Peserta didik menemukan ide pokok teks narasi, menggunakan imbuhan awalan me-, menulis paragraf argumentasi, dan melakukan wawancara.',
          tujuanPembelajaran: [
            'Menemukan ide pokok dan kalimat penjelas dalam paragraf teks narasi',
            'Menggunakan kata berimbuhan me- dengan perubahan bunyi fonem yang benar',
            'Menyusun teks argumentasi sederhana disertai alasan pendukung yang logis',
            'Melakukan wawancara narasumber dengan menggunakan kalimat tanya efektif',
          ],
        },
        {
          id: `s_${kPrefix}_mtk`,
          code: 'MTK-4',
          name: 'Matematika',
          kategori: 'umum',
          kktp: 75,
          kelas: kelasName,
          description: '[Fase B - Kelas 4] Peserta didik menentukan kelipatan & faktor bilangan cacah (KPK & FPB), pecahan senilai, pecahan desimal, serta keliling bangun datar.',
          tujuanPembelajaran: [
            'Menentukan faktor dan kelipatan bilangan cacah untuk mencari FPB dan KPK',
            'Menentukan pecahan senilai dan menyederhanakan bentuk pecahan',
            'Mengubah pecahan biasa menjadi pecahan desimal dan persen',
            'Menghitung keliling dan luas bangun datar persegi, persegi panjang, dan segitiga',
          ],
        },
        {
          id: `s_${kPrefix}_ipas`,
          code: 'IPAS-4',
          name: 'Ilmu Pengetahuan Alam dan Sosial (IPAS)',
          kategori: 'umum',
          kktp: 75,
          kelas: kelasName,
          description: '[Fase B - Kelas 4] Peserta didik menganalisis bagian tumbuhan dan fotosintesis, wujud zat materi, transformasi energi, serta kearifan lokal daerah.',
          tujuanPembelajaran: [
            'Menganalisis fungsi akar, batang, daun, dan proses fotosintesis pada tumbuhan',
            'Menjelaskan sifat-sifat materi dan perubahan wujud zat di kehidupan sehari-hari',
            'Mengidentifikasi macam-macam transformasi energi (energi gerak, listrik, panas)',
            'Menjelaskan kearifan lokal dan mata pencaharian masyarakat di wilayah sekitar',
          ],
        },
        {
          id: `s_${kPrefix}_pjok`,
          code: 'PJOK-4',
          name: 'Pendidikan Jasmani, Olahraga, dan Kesehatan (PJOK)',
          kategori: 'umum',
          kktp: 75,
          kelas: kelasName,
          description: '[Fase B - Kelas 4] Peserta didik mempraktikkan passing bawah bola voli mini, lari cepat jarak pendek 50 meter, dan senam lantai guling depan.',
          tujuanPembelajaran: [
            'Mempraktikkan teknik servis bawah dan passing bawah permainan bola voli mini',
            'Melakukan teknik start jongkok dan lari cepat (sprint) 50 meter secara benar',
            'Melakukan gerakan senam lantai guling depan di atas matras dengan aman',
            'Menjelaskan bahaya merokok dan memelihara kebersihan lingkungan sekolah',
          ],
        },
        {
          id: `s_${kPrefix}_seni`,
          code: 'SENI-4',
          name: 'Seni dan Budaya (Seni Rupa)',
          kategori: 'umum',
          kktp: 75,
          kelas: kelasName,
          description: '[Fase B - Kelas 4] Peserta didik menggambar rumah tetangga (perspektif sederhana), bereksperimen dengan tekstur gosok (frottage), dan daur ulang plastik.',
          tujuanPembelajaran: [
            'Menggambar bangunan rumah tetangga dengan prinsip perspektif dan ruang',
            'Bereksperimen membuat tekstur gosok (frottage) dari permukaan koin dan daun',
            'Membuat karya kerajinan fungsional dari bahan limbah plastik/kardus',
            'Mempresentasikan hasil karya seni kepada guru dan teman dengan santun',
          ],
        },
        {
          id: `s_${kPrefix}_bing`,
          code: 'BING-4',
          name: 'Bahasa Inggris',
          kategori: 'umum',
          kktp: 75,
          kelas: kelasName,
          description: '[Fase B - Kelas 4] Peserta didik menggunakan prepositions of place (in, on, under, beside), mendeskripsikan aktivitas di rumah, dan berbelanja sederhana.',
          tujuanPembelajaran: [
            'Using prepositions of place (in, on, under, behind, beside) correctly',
            'Describing rooms in a house and activities being performed there',
            'Asking and stating prices of stationery in Indonesian Rupiah',
            'Using "What are you doing?" and responding with present continuous tense',
          ],
        },
        {
          id: `s_${kPrefix}_plbj`,
          code: 'PLBJ-4',
          name: 'Muatan Lokal (PLBJ)',
          kategori: 'muatan_lokal',
          kktp: 75,
          kelas: kelasName,
          description: '[Fase B - Kelas 4] Peserta didik mengenal musik orkes Gambang Kromong, kuliner khas Kerak Telor, serta tata tertib menaiki bus TransJakarta.',
          tujuanPembelajaran: [
            'Mengenal alat-alat musik pengiring seni Gambang Kromong khas Betawi',
            'Menjelaskan bahan baku dan cara pembuatan kuliner legendaris Kerak Telor',
            'Menerapkan etika antre dan keselamatan menaiki armada bus TransJakarta',
            'Menjelaskan cara pencegahan banjir di Jakarta melalui penghijauan drainase',
          ],
        },
      ];

    case 5:
      return [
        ...religionSubjects,
        {
          id: `s_${kPrefix}_pancasila`,
          code: 'PANCASILA-5',
          name: 'Pendidikan Pancasila',
          kategori: 'umum',
          kktp: 75,
          kelas: kelasName,
          description: '[Fase C - Kelas 5] Peserta didik menganalisis perilaku gotong royong dalam pembangunan, menjaga keutuhan NKRI, dan menaati norma perundang-undangan.',
          tujuanPembelajaran: [
            'Menganalisis peran gotong royong dan kebersamaan di lingkungan masyarakat',
            'Menunjukkan sikap bangga sebagai bangsa Indonesia yang berdaulat dan majemuk',
            'Mentaati peraturan tata tertib di sekolah dan hukum lalu lintas di jalan raya',
            'Menyelesaikan perbedaan pendapat melalui dialog dan musyawarah mufakat',
          ],
        },
        {
          id: `s_${kPrefix}_bindo`,
          code: 'BINDO-5',
          name: 'Bahasa Indonesia',
          kategori: 'umum',
          kktp: 75,
          kelas: kelasName,
          description: '[Fase C - Kelas 5] Peserta didik memahami teks eksplanasi ilmiah, menulis surat resmi dan surat pribadi, serta menyusun ringkasan bacaan dengan kalimat efektif.',
          tujuanPembelajaran: [
            'Menemukan informasi faktual sebab-akibat dalam teks eksplanasi ilmiah',
            'Menulis surat resmi undangan kegiatan sekolah dengan struktur bagian lengkap',
            'Menyusun ringkasan bacaan menggunakan kosakata baku dan kalimat efektif',
            'Menyampaikan presentasi hasil pengamatan di depan kelas dengan intonasi jelas',
          ],
        },
        {
          id: `s_${kPrefix}_mtk`,
          code: 'MTK-5',
          name: 'Matematika',
          kategori: 'umum',
          kktp: 75,
          kelas: kelasName,
          description: '[Fase C - Kelas 5] Peserta didik menghitung penjumlahan & pengurangan pecahan berpenyebut beda, perkalian pecahan, perbandingan kecepatan dan debit air.',
          tujuanPembelajaran: [
            'Menghitung operasi penjumlahan dan pengurangan pecahan berpenyebut beda',
            'Menyelesaikan operasi perkalian dan pembagian pecahan biasa dan campuran',
            'Menyelesaikan soal cerita perbandingan jarak, waktu tempuh, dan kecepatan',
            'Menghitung debit aliran air dan volume penampungan dalam kehidupan sehari-hari',
          ],
        },
        {
          id: `s_${kPrefix}_ipas`,
          code: 'IPAS-5',
          name: 'Ilmu Pengetahuan Alam dan Sosial (IPAS)',
          kategori: 'umum',
          kktp: 75,
          kelas: kelasName,
          description: '[Fase C - Kelas 5] Peserta didik menganalisis sistem organ pernapasan & pencernaan manusia, rantai makanan dan ekosistem, serta sifat gelombang bunyi dan cahaya.',
          tujuanPembelajaran: [
            'Menganalisis mekanisme kerja organ pernapasan pada manusia dan hewan',
            'Menjelaskan proses pencernaan makanan dan menjaga kesehatan organ lambung/usus',
            'Menganalisis jaring-jaring makanan dan keseimbangan ekosistem alam',
            'Membuktikan sifat-sifat cahaya (merambat lurus, menembus bening, membias)',
          ],
        },
        {
          id: `s_${kPrefix}_pjok`,
          code: 'PJOK-5',
          name: 'Pendidikan Jasmani, Olahraga, dan Kesehatan (PJOK)',
          kategori: 'umum',
          kktp: 75,
          kelas: kelasName,
          description: '[Fase C - Kelas 5] Peserta didik mempraktikkan keterampilan dribble bola basket, renang gaya dada, latihan daya tahan jantung, dan pencegahan cedera.',
          tujuanPembelajaran: [
            'Mempraktikkan teknik dribble dan chest pass dalam permainan bola basket',
            'Melakukan koordinasi gerakan kaki, tangan, dan pernapasan renang gaya dada',
            'Melakukan latihan sirkuit untuk meningkatkan daya tahan jantung dan paru-paru',
            'Menerapkan pertolongan pertama pada cedera ringan (keseleo dan memar)',
          ],
        },
        {
          id: `s_${kPrefix}_seni`,
          code: 'SENI-5',
          name: 'Seni dan Budaya (Seni Rupa)',
          kategori: 'umum',
          kktp: 75,
          kelas: kelasName,
          description: '[Fase C - Kelas 5] Peserta didik menerapkan prinsip ritme dan keseimbangan, membuat karya anyaman tradisional, dan kerajinan makrame simpul tali.',
          tujuanPembelajaran: [
            'Menerapkan prinsip ritme pengulangan garis dan bidang pada komposisi gambar',
            'Mempraktikkan teknik anyaman tunggal dan ganda dari bahan kertas atau bambu',
            'Membuat karya seni terapan makrame simpul dasar gantungan kunci',
            'Mengadakan apresiasi dan pameran mini karya seni di dinding kelas',
          ],
        },
        {
          id: `s_${kPrefix}_bing`,
          code: 'BING-5',
          name: 'Bahasa Inggris',
          kategori: 'umum',
          kktp: 75,
          kelas: kelasName,
          description: '[Fase C - Kelas 5] Peserta didik mengungkapkan keluhan kesehatan (illnesses), membuat kalimat perbandingan (comparative degree), dan rencana masa depan.',
          tujuanPembelajaran: [
            'Expressing health problems using "I have a headache / toothache"',
            'Using comparative adjectives (taller than, faster than, more expensive)',
            'Talking about future plans and holidays using "going to" and "will"',
            'Writing short descriptive paragraphs about an interesting animal',
          ],
        },
        {
          id: `s_${kPrefix}_plbj`,
          code: 'PLBJ-5',
          name: 'Muatan Lokal (PLBJ)',
          kategori: 'muatan_lokal',
          kktp: 75,
          kelas: kelasName,
          description: '[Fase C - Kelas 5] Peserta didik mempraktikkan jurus dasar Silat Beksi Betawi, mengenal filosofi Roti Buaya, dan sistem pengelolaan sampah 3R Jakarta.',
          tujuanPembelajaran: [
            'Mempraktikkan jurus dasar langkah dan tangkisan seni bela diri Silat Beksi Betawi',
            'Menjelaskan nilai kesetiaan dan filosofi Roti Buaya pada pernikahan adat Betawi',
            'Menerapkan prinsip 3R (Reduce, Reuse, Recycle) dalam pengolahan sampah Jakarta',
            'Mengenal jalur transportasi air perahu wisata Kepulauan Seribu Jakarta',
          ],
        },
        {
          id: `s_${kPrefix}_kka`,
          code: 'KKA-5',
          name: 'Koding dan Kecerdasan Artifisial (KKA)',
          kategori: 'umum',
          kktp: 75,
          kelas: kelasName,
          description: '[Fase C - Kelas 5] Peserta didik mengenal konsep berpikir komputasional (dekomposisi, pengenalan pola, abstraksi, algoritma), membuat program blok visual sederhana, dan memahami dasar kerja serta etika penggunaan Kecerdasan Artifisial (KA).',
          tujuanPembelajaran: [
            'Menerapkan langkah berpikir komputasional (dekomposisi dan urutan algoritma) untuk memecahkan masalah sehari-hari',
            'Menyusun logika perulangan (loop) dan percabangan (if-else) pada aplikasi pemrograman blok visual',
            'Menjelaskan perbedaan teknologi digital konvensional dengan sistem berbasis Kecerdasan Artifisial (KA)',
            'Menerapkan etika aman dan jujur dalam menggunakan perangkat digital dan asisten kecerdasan artifisial',
          ],
        },
      ];

    case 6:
    default:
      return [
        ...religionSubjects,
        {
          id: `s_${kPrefix}_pancasila`,
          code: 'PANCASILA-6',
          name: 'Pendidikan Pancasila',
          kategori: 'umum',
          kktp: 75,
          kelas: kelasName,
          description: '[Fase C - Kelas 6] Peserta didik menelaah sejarah perumusan Pancasila 1945, menganalisis hak asasi manusia dalam UUD 1945, serta menjaga kedaulatan NKRI.',
          tujuanPembelajaran: [
            'Menganalisis sejarah perumusan sila-sila Pancasila oleh para pendiri bangsa',
            'Menjelaskan hak dan kewajiban warga negara yang tercantum dalam UUD NRI 1945',
            'Mengampanyekan gerakan cinta tanah air dan bangga produk buatan Indonesia',
            'Menjaga persatuan dan kesatuan bangsa dalam era globalisasi digital',
          ],
        },
        {
          id: `s_${kPrefix}_bindo`,
          code: 'BINDO-6',
          name: 'Bahasa Indonesia',
          kategori: 'umum',
          kktp: 75,
          kelas: kelasName,
          description: '[Fase C - Kelas 6] Peserta didik menyusun naskah pidato persuasif, menulis teks laporan hasil pengamatan faktual, dan mengisi formulir pendaftaran secara cermat.',
          tujuanPembelajaran: [
            'Menyusun naskah pidato persuasif dengan pilihan kata menarik dan runtut',
            'Menulis laporan hasil pengamatan lingkungan sekolah berdasarkan data faktual',
            'Mengisi formulir pendaftaran, lembar jawaban ujian, dan wesel pos dengan teliti',
            'Menemukan simpulan dan gagasan utama dari berbagai teks informasi kompleks',
          ],
        },
        {
          id: `s_${kPrefix}_mtk`,
          code: 'MTK-6',
          name: 'Matematika',
          kategori: 'umum',
          kktp: 75,
          kelas: kelasName,
          description: '[Fase C - Kelas 6] Peserta didik menyelesaikan operasi hitung bilangan bulat negatif, menghitung keliling & luas lingkaran, serta volume bangun ruang kubus dan balok.',
          tujuanPembelajaran: [
            'Menyelesaikan operasi hitung campuran bilangan bulat negatif dan positif',
            'Menghitung keliling dan luas lingkaran menggunakan rumus pi x r^2 dan 2 x pi x r',
            'Menghitung luas permukaan dan volume bangun ruang kubus, balok, dan prisma',
            'Membaca dan menyajikan data statistik rata-rata (mean), modus, dan median',
          ],
        },
        {
          id: `s_${kPrefix}_ipas`,
          code: 'IPAS-6',
          name: 'Ilmu Pengetahuan Alam dan Sosial (IPAS)',
          kategori: 'umum',
          kktp: 75,
          kelas: kelasName,
          description: '[Fase C - Kelas 6] Peserta didik mengidentifikasi perkembangbiakan vegetatif-generatif makhluk hidup, adaptasi hewan-tumbuhan, serta sistem tata surya dan rotasi bumi.',
          tujuanPembelajaran: [
            'Mengidentifikasi perkembangbiakan generatif dan vegetatif tumbuhan dan hewan',
            'Menganalisis adaptasi fisiologi, morfologi, dan tingkah laku makhluk hidup',
            'Menjelaskan karakteristik planet tata surya serta dampak rotasi dan revolusi bumi',
            'Menganalisis peran strategis Indonesia di kawasan ASEAN dan era globalisasi',
          ],
        },
        {
          id: `s_${kPrefix}_pjok`,
          code: 'PJOK-6',
          name: 'Pendidikan Jasmani, Olahraga, dan Kesehatan (PJOK)',
          kategori: 'umum',
          kktp: 75,
          kelas: kelasName,
          description: '[Fase C - Kelas 6] Peserta didik mempraktikkan kombinasi gerak kasti modifikasi, kebugaran jasmani kekuatan otot perut, dan bahaya zat adiktif NAPZA.',
          tujuanPembelajaran: [
            'Melakukan kombinasi gerak melempar, menangkap, dan memukul permainan kasti',
            'Melakukan latihan kebugaran jasmani push up, sit up, dan back up secara benar',
            'Memahami bahaya penyalahgunaan narkotika, psikotropika, dan zat adiktif (NAPZA)',
            'Menerapkan pola hidup aktif berolahraga untuk menjaga indeks massa tubuh ideal',
          ],
        },
        {
          id: `s_${kPrefix}_seni`,
          code: 'SENI-6',
          name: 'Seni dan Budaya (Seni Rupa)',
          kategori: 'umum',
          kktp: 75,
          kelas: kelasName,
          description: '[Fase C - Kelas 6] Peserta didik merancang poster kampanye publik, membuat patung konstruksi 3 dimensi dari sabun/plastisin, dan mengapresiasi pameran seni.',
          tujuanPembelajaran: [
            'Merancang poster kampanye peduli lingkungan dengan tata letak dan tipografi menarik',
            'Membuat karya seni patung figuratif 3 dimensi dengan teknik memahat lunak butsir',
            'Membuat karya instalasi seni rupa daur ulang bertema cinta bumi',
            'Menyelenggarakan pameran hasil karya seni rupa kelas secara mandiri dan kreatif',
          ],
        },
        {
          id: `s_${kPrefix}_bing`,
          code: 'BING-6',
          name: 'Bahasa Inggris',
          kategori: 'umum',
          kktp: 75,
          kelas: kelasName,
          description: '[Fase C - Kelas 6] Peserta didik memberikan arah jalan (giving directions), berdiskusi tentang lingkungan (global warming), dan menceritakan liburan (past tense).',
          tujuanPembelajaran: [
            'Giving directions clearly using landmarks (turn left, opposite, intersection)',
            'Discussing environmental protection and planting trees in simple English',
            'Narrating past holiday experiences using simple past tense regular & irregular verbs',
            'Writing a short personal letter to a pen pal about school activities',
          ],
        },
        {
          id: `s_${kPrefix}_plbj`,
          code: 'PLBJ-6',
          name: 'Muatan Lokal (PLBJ)',
          kategori: 'muatan_lokal',
          kktp: 75,
          kelas: kelasName,
          description: '[Fase C - Kelas 6] Peserta didik menelaah sejarah Monas, transportasi modern MRT dan LRT Jakarta, kuliner Soto Betawi, dan penataan tata ruang kota Jakarta.',
          tujuanPembelajaran: [
            'Menjelaskan sejarah dan filosofi arsitektur Monumen Nasional (Monas) Jakarta',
            'Mengenal rute stasiun dan tata tertib menggunakan transportasi MRT dan LRT Jakarta',
            'Menjelaskan bumbu rempah dan proses penyajian kuliner khas Soto Betawi',
            'Menganalisis upaya penataan tata ruang ramah anak dan bebas polusi di Jakarta',
          ],
        },
        {
          id: `s_${kPrefix}_kka`,
          code: 'KKA-6',
          name: 'Koding dan Kecerdasan Artifisial (KKA)',
          kategori: 'umum',
          kktp: 75,
          kelas: kelasName,
          description: '[Fase C - Kelas 6] Peserta didik merancang algoritma pemrograman blok interaktif berbasis variabel dan kondisi, memahami pelatihan data pada Kecerdasan Artifisial (machine learning sederhana), serta menjaga privasi dan verifikasi informasi di era AI.',
          tujuanPembelajaran: [
            'Merancang alur logika algoritma menggunakan blok variabel, operator, dan kondisi bercabang',
            'Membuat proyek gim edukasi atau animasi interaktif sederhana berbasis pemrograman visual',
            'Menjelaskan cara kerja Kecerdasan Artifisial mengenali pola gambar/teks dari data latih',
            'Mengevaluasi kebenaran informasi digital dan menjaga keamanan data pribadi saat berinteraksi dengan AI',
          ],
        },
      ];
  }
};

export const getBlankSubjectsForGrade = (
  grade: number,
  kelasName: string,
  academicYear?: string,
  semester?: string
): Subject[] => {
  return getDefaultSubjectsForGrade(grade, kelasName).map((sub) => ({
    ...sub,
    kktp: 75,
    description: '',
    tujuanPembelajaran: [],
    kelas: kelasName,
    ...(academicYear ? { tahun_ajaran: academicYear } : {}),
    ...(semester ? { semester } : {}),
  }));
};

