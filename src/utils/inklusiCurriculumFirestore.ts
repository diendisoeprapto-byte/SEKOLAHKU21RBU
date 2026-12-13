import {
  collection,
  deleteField,
  doc,
  getDocs,
  serverTimestamp,
  setDoc,
  query,
  limit,
  Unsubscribe,
} from 'firebase/firestore';
import * as XLSX from 'xlsx';
import mammoth from 'mammoth';
import JSZip from 'jszip';
import { KEBUTUHAN_KHUSUS_OPTIONS, Student, Subject, isSiswaInklusi } from '../types';
import {
  db,
  enqueueOutboxWrite,
  guardReadOnlyFirestore,
  isFirestoreQuotaPaused,
  isQuotaExhaustedError,
  markFirestoreQuotaPaused,
  notifyCloudSyncState,
} from './firebase';
import { getActiveSchoolNpsn } from './examAnswerKeyFirestore';
import {
  IMMUTABLE_BUNDLE_IDS,
  IMMUTABLE_LOCAL_KEYS,
  isEmptyCorePayload,
  readLocalRawWithMigration,
  safeDeleteBundledField,
  safeMergeBundledField,
  safeWriteBundledDoc,
  sanitizeBundleSegment,
  stripUndefinedDeep,
  subscribeToBundledDoc,
} from './immutableStorage';
import {
  DEFAULT_INKLUSI_KKTP,
  InclusionKktpMap,
  getExplicitInclusionKktpForSubject,
} from './kktpInklusiStorage';
import { getStoredSubjectsForClass } from './storage';
import {
  areSubjectsEquivalent,
  findCanonicalSubjectMeta,
  getCanonicalSubjectKey,
  isShortCodeLikeSubjectName,
  normalizeSubjectName,
} from './subjectNormalization';

export interface InklusiCpTpItem {
  id: string;
  npsn: string;
  tahun_ajaran?: string; // Format: "2026/2027", "2025/2026", dst.
  jenis_inklusi: string;
  mata_pelajaran: string;
  kelas_fase: string;
  semester: string;
  kode_cp: string;
  deskripsi_cp: string;
  kode_tp: string;
  deskripsi_tp: string;
  ambang_kktp: number;
  nisn_siswa?: string; // Opsional untuk Program Pembelajaran Individual (PPI)
  updatedAt: string;
  updatedBy?: string;
}

const LOCAL_INKLUSI_KEY = IMMUTABLE_LOCAL_KEYS.INKLUSI_CP_TP;
const LEGACY_INKLUSI_KEYS = ['sekolahku_inklusi_cp_tp_v1'];

function getActiveMasterSubjectsForKelasFase(kelasFase?: string): Subject[] {
  const gradeMatch = String(kelasFase || '').match(/[1-6]/);
  const className = gradeMatch ? `Kelas ${gradeMatch[0]}A` : 'Kelas 6A';
  try {
    return getStoredSubjectsForClass(className);
  } catch {
    return [];
  }
}

function normalizeJenisInklusiLabel(raw?: string): string {
  const cleaned = String(raw || '').trim();
  if (!cleaned) return 'Tunagrahita (Hambatan intelektual)';
  const lower = cleaned.toLowerCase();
  if (lower === 'semua' || lower.includes('semua jenis')) {
    return 'Semua Jenis Inklusi / PDBK';
  }
  const exactOption = KEBUTUHAN_KHUSUS_OPTIONS.find(
    (opt) => !opt.includes('Tidak Ada') && opt.toLowerCase() === lower
  );
  if (exactOption) return exactOption;

  const prefixOption = KEBUTUHAN_KHUSUS_OPTIONS.find((opt) => {
    if (opt.includes('Tidak Ada')) return false;
    const shortOpt = opt.split('(')[0].trim().toLowerCase();
    return (
      lower.includes(shortOpt) ||
      shortOpt.includes(lower) ||
      (lower.includes('slow') && shortOpt.includes('lamban')) ||
      (lower.includes('autis') && shortOpt.includes('autis'))
    );
  });
  return prefixOption || cleaned;
}

function normalizeInklusiItem(item: InklusiCpTpItem): InklusiCpTpItem {
  const masterSubjects = getActiveMasterSubjectsForKelasFase(item.kelas_fase);
  return {
    ...item,
    tahun_ajaran: String(item.tahun_ajaran || '2026/2027').trim(),
    jenis_inklusi: normalizeJenisInklusiLabel(item.jenis_inklusi),
    mata_pelajaran: normalizeSubjectName(item.mata_pelajaran, undefined, masterSubjects),
    kelas_fase: String(item.kelas_fase || '').trim() || 'Semua Kelas / Fase',
    semester: String(item.semester || '').trim() || 'Semua Semester',
    nisn_siswa: String(item.nisn_siswa || '').trim(),
  };
}

function normalizeKelasFaseKey(raw?: string): string {
  const trimmed = String(raw || '').trim().toLowerCase();
  if (!trimmed || trimmed.includes('semua')) return 'semua';
  const gradeMatch = trimmed.match(/\b([1-6])\b/);
  if (gradeMatch) return `kelas_${gradeMatch[1]}`;
  if (trimmed.includes('fase a')) return 'fase_a';
  if (trimmed.includes('fase b')) return 'fase_b';
  if (trimmed.includes('fase c')) return 'fase_c';
  return trimmed.replace(/[^a-z0-9]+/g, '_');
}

function buildInklusiGroupKey(
  item: Pick<InklusiCpTpItem, 'kelas_fase' | 'mata_pelajaran' | 'jenis_inklusi' | 'nisn_siswa'> & {
    tahun_ajaran?: string;
  }
): string {
  const tahunKey = String(item.tahun_ajaran || '2026/2027')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_');
  const kelasKey = normalizeKelasFaseKey(item.kelas_fase);
  const mapelKey = String(getCanonicalSubjectKey(item.mata_pelajaran)).toLowerCase();
  const jenisKey = normalizeJenisInklusiLabel(item.jenis_inklusi)
    .split('(')[0]
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_');
  const nisnKey = String(item.nisn_siswa || '').trim();
  return `${tahunKey}::${kelasKey}::${mapelKey}::${jenisKey}::${nisnKey}`;
}

export function getLocalInklusiCpTpItems(): InklusiCpTpItem[] {
  try {
    const raw = readLocalRawWithMigration(LOCAL_INKLUSI_KEY, LEGACY_INKLUSI_KEYS);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map((item) => normalizeInklusiItem(item as InklusiCpTpItem));
  } catch {
    return [];
  }
}

function setLocalInklusiCpTpItems(items: InklusiCpTpItem[]): void {
  try {
    localStorage.setItem(LOCAL_INKLUSI_KEY, JSON.stringify(items));
  } catch {
    // ignore quota error
  }
}

export function subscribeToInklusiCurriculum(
  onChange: (items: InklusiCpTpItem[]) => void,
  onError?: (err: Error) => void,
  npsn?: string
): Unsubscribe {
  const tenant = getActiveSchoolNpsn(npsn);
  const local = getLocalInklusiCpTpItems();
  if (local.length > 0) {
    onChange(local);
  }

  let checkedLegacy = false;

  const unsubBundled = subscribeToBundledDoc<Record<string, any>>({
    bundleId: IMMUTABLE_BUNDLE_IDS.CP_TP,
    npsn: tenant,
    onData: (bundleData, meta) => {
      const bucket = bundleData?.inklusiById;
      const clearedAt = Number(bundleData?.inklusiClearedAt || 0);

      if ((!bundleData || (bucket === undefined && !clearedAt)) && !meta.fromCache && !checkedLegacy) {
        checkedLegacy = true;
        const colRef = collection(db, 'schools', tenant, 'kktp_cp_tp_inklusi');
        void getDocs(query(colRef, limit(2500)))
          .then((snapshot) => {
            const list: InklusiCpTpItem[] = [];
            snapshot.forEach((d) => {
              const data = d.data() as InklusiCpTpItem;
              if (data && data.deskripsi_tp) {
                list.push(normalizeInklusiItem({ ...data, id: d.id }));
              }
            });
            setLocalInklusiCpTpItems(list);
            onChange(list);
            if (list.length > 0) {
              const inklusiById: Record<string, InklusiCpTpItem> = {};
              list.forEach((it) => {
                inklusiById[sanitizeBundleSegment(it.id)] = it;
              });
              void safeWriteBundledDoc({
                bundleId: IMMUTABLE_BUNDLE_IDS.CP_TP,
                npsn: tenant,
                guardNonEmptyTarget: list,
                payload: { inklusiById },
                merge: true,
              });
            }
          })
          .catch((err) => {
            console.warn('Migrasi CP/TP Inklusi:', err);
            onError?.(err);
          });
        return;
      }

      if (bucket && typeof bucket === 'object') {
        const list: InklusiCpTpItem[] = [];
        Object.values(bucket).forEach((raw: any) => {
          if (raw && typeof raw === 'object' && raw.deskripsi_tp) {
            const itemTs = Date.parse(String(raw.updatedAt || '')) || 0;
            if (!clearedAt || itemTs >= clearedAt) {
              list.push(normalizeInklusiItem(raw as InklusiCpTpItem));
            }
          }
        });
        setLocalInklusiCpTpItems(list);
        onChange(list);
      } else if (clearedAt > 0 && !meta.fromCache) {
        setLocalInklusiCpTpItems([]);
        onChange([]);
      }
    },
    onError: (err) => {
      onError?.(err instanceof Error ? err : new Error(String(err || 'Gagal sinkronisasi inklusi')));
    },
  });

  return () => {
    unsubBundled();
  };
}

export async function saveInklusiCpTpItem(
  item: Omit<InklusiCpTpItem, 'id' | 'npsn' | 'updatedAt'> & { id?: string },
  npsn?: string
): Promise<InklusiCpTpItem> {
  guardReadOnlyFirestore('Simpan CP & TP Inklusi');
  const tenant = getActiveSchoolNpsn(npsn);
  const masterSubjects = getActiveMasterSubjectsForKelasFase(item.kelas_fase);
  const normalizedSubjectName = normalizeSubjectName(item.mata_pelajaran, undefined, masterSubjects);
  const id = item.id || `ink_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const fullItem: InklusiCpTpItem = stripUndefinedDeep({
    ...item,
    id,
    npsn: tenant,
    tahun_ajaran: String(item.tahun_ajaran || '2026/2027').trim(),
    jenis_inklusi: normalizeJenisInklusiLabel(item.jenis_inklusi),
    mata_pelajaran: normalizedSubjectName,
    ambang_kktp: Number.isFinite(item.ambang_kktp) ? Math.max(40, Math.min(95, Number(item.ambang_kktp))) : 60,
    updatedAt: new Date().toISOString(),
  });

  const current = getLocalInklusiCpTpItems().filter((x) => x.id !== id);
  const updated = [fullItem, ...current];
  setLocalInklusiCpTpItems(updated);

  if (isFirestoreQuotaPaused()) {
    enqueueOutboxWrite(
      ['schools', tenant, 'bundled', IMMUTABLE_BUNDLE_IDS.CP_TP],
      'set',
      { inklusiById: { [sanitizeBundleSegment(id)]: fullItem } },
      true
    );
    notifyCloudSyncState('offline');
    return fullItem;
  }

  notifyCloudSyncState('syncing');
  try {
    await safeMergeBundledField({
      bundleId: IMMUTABLE_BUNDLE_IDS.CP_TP,
      npsn: tenant,
      rootField: 'inklusiById',
      entryKey: id,
      entryValue: fullItem,
    });
    notifyCloudSyncState('connected');
  } catch (err) {
    if (isQuotaExhaustedError(err)) {
      markFirestoreQuotaPaused(err);
      return fullItem;
    }
    notifyCloudSyncState('offline');
    throw err;
  }
  return fullItem;
}

export async function saveBatchInklusiCpTpItems(
  items: Array<Omit<InklusiCpTpItem, 'id' | 'npsn' | 'updatedAt'>>,
  npsn?: string
): Promise<InklusiCpTpItem[]> {
  guardReadOnlyFirestore('Impor Massal CP & TP Inklusi');
  if (isEmptyCorePayload(items)) {
    console.warn('[Write-Guard] saveBatchInklusiCpTpItems diblokir karena payload kosong.');
    return [];
  }

  const tenant = getActiveSchoolNpsn(npsn);
  const now = new Date().toISOString();
  const existing = getLocalInklusiCpTpItems();

  // Kelompokkan item impor berdasarkan (tahun_ajaran + kelas_fase + mapel_ternormalisasi + jenis_inklusi + nisn_siswa)
  const incomingGroups = new Map<string, Array<Omit<InklusiCpTpItem, 'id' | 'npsn' | 'updatedAt'>>>();
  items.forEach((raw) => {
    const masterSubjects = getActiveMasterSubjectsForKelasFase(raw.kelas_fase);
    const normalizedItem: Omit<InklusiCpTpItem, 'id' | 'npsn' | 'updatedAt'> = {
      ...raw,
      tahun_ajaran: String(raw.tahun_ajaran || '2026/2027').trim(),
      jenis_inklusi: normalizeJenisInklusiLabel(raw.jenis_inklusi),
      mata_pelajaran: normalizeSubjectName(raw.mata_pelajaran, undefined, masterSubjects),
      kelas_fase: String(raw.kelas_fase || '').trim() || 'Semua Kelas / Fase',
      semester: String(raw.semester || '').trim() || 'Semua Semester',
      nisn_siswa: String(raw.nisn_siswa || '').trim(),
      ambang_kktp: Number.isFinite(raw.ambang_kktp)
        ? Math.max(40, Math.min(95, Number(raw.ambang_kktp)))
        : 60,
    };
    const gKey = buildInklusiGroupKey(normalizedItem);
    const arr = incomingGroups.get(gKey) || [];
    arr.push(normalizedItem);
    incomingGroups.set(gKey, arr);
  });

  const existingByGroup = new Map<string, InklusiCpTpItem[]>();
  const untouchedExisting: InklusiCpTpItem[] = [];

  existing.forEach((ex) => {
    const gKey = buildInklusiGroupKey(ex);
    if (incomingGroups.has(gKey)) {
      const arr = existingByGroup.get(gKey) || [];
      arr.push(ex);
      existingByGroup.set(gKey, arr);
    } else {
      untouchedExisting.push(ex);
    }
  });

  const upsertedItems: InklusiCpTpItem[] = [];
  const replacedOutIds = new Set<string>();

  incomingGroups.forEach((groupRows, gKey) => {
    const prevPool = [...(existingByGroup.get(gKey) || [])];
    const usedPrevIds = new Set<string>();

    groupRows.forEach((row, idx) => {
      const targetKodeTp = String(row.kode_tp || '').trim().toLowerCase();
      let matchedPrev =
        targetKodeTp && targetKodeTp !== 'tp-ink'
          ? prevPool.find(
              (p) => !usedPrevIds.has(p.id) && String(p.kode_tp || '').trim().toLowerCase() === targetKodeTp
            )
          : undefined;
      if (!matchedPrev) {
        matchedPrev = prevPool.find((p) => !usedPrevIds.has(p.id));
      }

      const targetId =
        matchedPrev?.id ||
        `ink_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`;
      if (matchedPrev) {
        usedPrevIds.add(matchedPrev.id);
      }

      upsertedItems.push(
        stripUndefinedDeep({
          ...row,
          id: targetId,
          npsn: tenant,
          updatedAt: now,
        })
      );
    });

    prevPool.forEach((p) => {
      if (!usedPrevIds.has(p.id)) {
        replacedOutIds.add(p.id);
      }
    });
  });

  const finalMerged = [...upsertedItems, ...untouchedExisting];
  setLocalInklusiCpTpItems(finalMerged);

  const inklusiOutboxPatch: Record<string, any> = {};
  upsertedItems.forEach((it) => {
    inklusiOutboxPatch[sanitizeBundleSegment(it.id)] = it;
  });

  if (isFirestoreQuotaPaused()) {
    enqueueOutboxWrite(
      ['schools', tenant, 'bundled', IMMUTABLE_BUNDLE_IDS.CP_TP],
      'set',
      {
        bundleId: IMMUTABLE_BUNDLE_IDS.CP_TP,
        npsn: tenant,
        inklusiById: inklusiOutboxPatch,
        updatedAt: now,
      },
      true
    );
    notifyCloudSyncState('offline');
    return upsertedItems;
  }

  notifyCloudSyncState('syncing');
  try {
    const inklusiCloudPatch: Record<string, any> = { ...inklusiOutboxPatch };
    replacedOutIds.forEach((oldId) => {
      inklusiCloudPatch[sanitizeBundleSegment(oldId)] = deleteField();
    });

    await setDoc(
      doc(db, 'schools', tenant, 'bundled', IMMUTABLE_BUNDLE_IDS.CP_TP),
      stripUndefinedDeep({
        bundleId: IMMUTABLE_BUNDLE_IDS.CP_TP,
        npsn: tenant,
        inklusiById: inklusiCloudPatch,
        updatedAt: now,
        serverTime: serverTimestamp(),
      }),
      { merge: true }
    );
    notifyCloudSyncState('connected');
  } catch (err) {
    if (isQuotaExhaustedError(err)) {
      markFirestoreQuotaPaused(err);
      return upsertedItems;
    }
    enqueueOutboxWrite(
      ['schools', tenant, 'bundled', IMMUTABLE_BUNDLE_IDS.CP_TP],
      'set',
      {
        bundleId: IMMUTABLE_BUNDLE_IDS.CP_TP,
        npsn: tenant,
        inklusiById: inklusiOutboxPatch,
        updatedAt: now,
      },
      true
    );
    notifyCloudSyncState('offline');
    throw err;
  }

  return upsertedItems;
}

export async function deleteInklusiCpTpItem(id: string, npsn?: string): Promise<void> {
  guardReadOnlyFirestore('Hapus CP & TP Inklusi');
  const tenant = getActiveSchoolNpsn(npsn);
  setLocalInklusiCpTpItems(getLocalInklusiCpTpItems().filter((x) => x.id !== id));
  if (isFirestoreQuotaPaused()) {
    notifyCloudSyncState('offline');
    return;
  }
  notifyCloudSyncState('syncing');
  try {
    await safeDeleteBundledField({
      bundleId: IMMUTABLE_BUNDLE_IDS.CP_TP,
      npsn: tenant,
      rootField: 'inklusiById',
      entryKey: id,
    });
    notifyCloudSyncState('connected');
  } catch (err) {
    if (isQuotaExhaustedError(err)) {
      markFirestoreQuotaPaused(err);
      return;
    }
    notifyCloudSyncState('offline');
    throw err;
  }
}

export function downloadInklusiTemplateXlsx(activeYear = '2026/2027'): void {
  const sampleRows = [
    {
      tahun_ajaran: activeYear,
      jenis_inklusi: 'Tunagrahita (Hambatan intelektual)',
      mata_pelajaran: 'Bahasa Indonesia',
      kelas_fase: 'Fase C / Kelas 6',
      semester: 'Semester 1',
      kode_cp: 'CP-BI-INK-1',
      deskripsi_cp: 'Peserta didik mampu mengenali kata benda dan kalimat sederhana dalam konteks keseharian dengan bantuan visual.',
      kode_tp: 'TP-BI-INK-1',
      deskripsi_tp: 'Membaca nyaring 5 kata benda di lingkungan sekolah menggunakan kartu bergambar.',
      ambang_kktp: 60,
      nisn_siswa: '',
    },
    {
      tahun_ajaran: activeYear,
      jenis_inklusi: 'Lamban Belajar (Slow Learner)',
      mata_pelajaran: 'Matematika',
      kelas_fase: 'Fase C / Kelas 6',
      semester: 'Semester 1',
      kode_cp: 'CP-MTK-INK-1',
      deskripsi_cp: 'Peserta didik memahami operasi hitung penjumlahan dan pengurangan bilangan cacah menggunakan benda konkret.',
      kode_tp: 'TP-MTK-INK-1',
      deskripsi_tp: 'Menyelesaikan operasi penjumlahan dua bilangan sampai 100 dengan bantuan alat peraga.',
      ambang_kktp: 62,
      nisn_siswa: '',
    },
    {
      tahun_ajaran: activeYear,
      jenis_inklusi: 'Autisme (Autism Spectrum Disorder / ASD)',
      mata_pelajaran: 'Matematika',
      kelas_fase: 'Fase C / Kelas 6',
      semester: 'Semester 1',
      kode_cp: 'CP-PPI-01',
      deskripsi_cp: 'PPI Individual: Mengenal urutan jadwal harian dan konsep waktu sederhana dengan visual schedule.',
      kode_tp: 'TP-PPI-01',
      deskripsi_tp: 'Mengidentifikasi jam masuk sekolah dan jam pulang dengan kartu jam analog visual.',
      ambang_kktp: 60,
      nisn_siswa: '0134567890',
    },
  ];
  const ws = XLSX.utils.json_to_sheet(sampleRows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Template_CP_TP_Inklusi');
  XLSX.writeFile(wb, `Template_CP_TP_Inklusi_SERBU21_${activeYear.replace(/[^a-zA-Z0-9]+/g, '_')}.xlsx`);
}

function escapeXml(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export async function downloadInklusiTemplateDocx(activeYear = '2026/2027'): Promise<void> {
  const columns = [
    'tahun_ajaran',
    'jenis_inklusi',
    'mata_pelajaran',
    'kelas_fase',
    'semester',
    'kode_cp',
    'deskripsi_cp',
    'kode_tp',
    'deskripsi_tp',
    'ambang_kktp',
    'nisn_siswa',
  ];
  const sampleRows = [
    [
      activeYear,
      'Tunagrahita (Hambatan intelektual)',
      'Bahasa Indonesia',
      'Fase C / Kelas 6',
      'Semester 1',
      'CP-BI-INK-1',
      'Peserta didik mampu mengenali kata benda dan kalimat sederhana dengan kartu bergambar.',
      'TP-BI-INK-1',
      'Membaca nyaring 5 kata benda di lingkungan sekolah menggunakan media visual.',
      '60',
      '',
    ],
    [
      activeYear,
      'Lamban Belajar (Slow Learner)',
      'Matematika',
      'Fase C / Kelas 6',
      'Semester 1',
      'CP-MTK-INK-1',
      'Peserta didik memahami operasi hitung dasar bilangan cacah dengan benda konkret.',
      'TP-MTK-INK-1',
      'Menyelesaikan operasi penjumlahan dua bilangan sampai 100 dengan bantuan alat peraga.',
      '62',
      '',
    ],
    [
      activeYear,
      'Autisme (Autism Spectrum Disorder / ASD)',
      'Matematika',
      'Fase C / Kelas 6',
      'Semester 1',
      'CP-PPI-01',
      'PPI Individual: Mengenal urutan jadwal harian dan konsep waktu sederhana.',
      'TP-PPI-01',
      'Mengidentifikasi jam masuk dan jam pulang menggunakan kartu jam visual.',
      '60',
      '0134567890',
    ],
  ];

  const makeCell = (text: string, isHeader = false) =>
    `<w:tc><w:tcPr><w:tcW w:w="1400" w:type="dxa"/></w:tcPr><w:p><w:r>${
      isHeader ? '<w:rPr><w:b/></w:rPr>' : ''
    }<w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r></w:p></w:tc>`;

  const tableRowsXml = [
    `<w:tr>${columns.map((c) => makeCell(c, true)).join('')}</w:tr>`,
    ...sampleRows.map((row) => `<w:tr>${row.map((val) => makeCell(val)).join('')}</w:tr>`),
  ].join('');

  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    <w:p><w:r><w:rPr><w:b/></w:rPr><w:t>TEMPLATE CP &amp; TP ADAPTIF INKLUSI / PDBK SERBU 21 (TA ${escapeXml(activeYear)})</w:t></w:r></w:p>
    <w:p><w:r><w:t>Isi baris tabel di bawah ini tanpa mengubah nama header kolom pada baris pertama. Kapasitas hingga 500 CP &amp; TP per tahun ajaran. Kolom nisn_siswa bersifat opsional khusus PPI.</w:t></w:r></w:p>
    <w:tbl>
      <w:tblPr><w:tblBorders><w:top w:val="single" w:sz="4"/><w:left w:val="single" w:sz="4"/><w:bottom w:val="single" w:sz="4"/><w:right w:val="single" w:sz="4"/><w:insideH w:val="single" w:sz="4"/><w:insideV w:val="single" w:sz="4"/></w:tblBorders></w:tblPr>
      ${tableRowsXml}
    </w:tbl>
    <w:sectPr><w:pgSz w:w="16838" w:h="11906" w:orient="landscape"/></w:sectPr>
  </w:body>
</w:document>`;

  const zip = new JSZip();
  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`
  );
  zip.file(
    '_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`
  );
  zip.file(
    'word/_rels/document.xml.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>`
  );
  zip.file('word/document.xml', documentXml);

  const blob = await zip.generateAsync({
    type: 'blob',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `Template_CP_TP_Inklusi_SERBU21_${activeYear.replace(/[^a-zA-Z0-9]+/g, '_')}.docx`;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    a.remove();
    URL.revokeObjectURL(url);
  }, 5000);
}

function normalizeParsedRow(
  raw: Record<string, any>,
  updatedBy = 'Impor',
  defaultTahunAjaran = '2026/2027'
): Omit<InklusiCpTpItem, 'id' | 'npsn' | 'updatedAt'> | null {
  const cleanKey = (k: string) =>
    String(k || '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '');

  const get = (exactAndPatternKeys: string[], excludePrefix?: RegExp): string => {
    const rawKeys = Object.keys(raw);
    for (const k of exactAndPatternKeys) {
      const exactMatch = rawKeys.find((rk) => cleanKey(rk) === k);
      if (exactMatch) {
        const val = raw[exactMatch];
        if (val !== undefined && val !== null && String(val).trim() !== '') {
          return String(val).trim();
        }
      }
    }
    for (const k of exactAndPatternKeys) {
      const partialMatch = rawKeys.find((rk) => {
        const c = cleanKey(rk);
        if (excludePrefix && excludePrefix.test(c)) return false;
        return c.includes(k);
      });
      if (partialMatch) {
        const val = raw[partialMatch];
        if (val !== undefined && val !== null && String(val).trim() !== '') {
          return String(val).trim();
        }
      }
    }
    return '';
  };

  const deskripsiTp = get(['deskripsi_tp', 'tujuan_pembelajaran', 'tp'], /^kode/);
  const rawMataPelajaran = get(
    ['mata_pelajaran', 'nama_mata_pelajaran', 'nama_mapel', 'mapel'],
    /^kode/
  );
  const kodeMapelFallback = get(['kode_mapel', 'kode_mata_pelajaran']);

  if (!deskripsiTp || (!rawMataPelajaran && !kodeMapelFallback)) return null;

  const rawTahun = get(['tahun_ajaran', 'tahun_pelajaran', 'thn_ajaran', 'tahun', 'ta']);
  const tahunAjaran = rawTahun ? rawTahun.trim() : defaultTahunAjaran;

  const kelasFase = get(['kelas_fase', 'jenjang_kelas', 'kelas', 'fase']) || 'Semua Kelas / Fase';
  const masterSubjects = getActiveMasterSubjectsForKelasFase(kelasFase);

  let normalizedMapel = '';
  if (rawMataPelajaran) {
    normalizedMapel = normalizeSubjectName(rawMataPelajaran, kodeMapelFallback, masterSubjects);
    if (
      isShortCodeLikeSubjectName(normalizedMapel) &&
      !findCanonicalSubjectMeta(rawMataPelajaran, kodeMapelFallback)
    ) {
      return null;
    }
  } else if (kodeMapelFallback) {
    const meta = findCanonicalSubjectMeta(undefined, kodeMapelFallback);
    if (!meta) return null;
    normalizedMapel = normalizeSubjectName(meta.canonicalName, kodeMapelFallback, masterSubjects);
  }

  if (!normalizedMapel) return null;

  const ambangRaw = Number(get(['ambang_kktp', 'kktp', 'ambang']) || 60);

  return {
    tahun_ajaran: tahunAjaran,
    jenis_inklusi: normalizeJenisInklusiLabel(
      get(['jenis_inklusi', 'kebutuhan_khusus', 'jenis_pdbk']) || 'Tunagrahita (Hambatan intelektual)'
    ),
    mata_pelajaran: normalizedMapel,
    kelas_fase: kelasFase,
    semester: get(['semester']) || 'Semua Semester',
    kode_cp: get(['kode_cp']) || 'CP-INK',
    deskripsi_cp: get(['deskripsi_cp', 'capaian_pembelajaran', 'cp'], /^kode/) || deskripsiTp,
    kode_tp: get(['kode_tp']) || 'TP-INK',
    deskripsi_tp: deskripsiTp,
    ambang_kktp: Number.isFinite(ambangRaw) && ambangRaw >= 40 && ambangRaw <= 95 ? Math.round(ambangRaw) : 60,
    nisn_siswa: get(['nisn_siswa', 'nisn']) || '',
    updatedBy,
  };
}

export async function parseInklusiExcelFile(
  file: File,
  updatedBy = 'Impor Excel',
  defaultTahunAjaran = '2026/2027'
): Promise<Array<Omit<InklusiCpTpItem, 'id' | 'npsn' | 'updatedAt'>>> {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array' });
  const firstSheet = wb.SheetNames[0];
  if (!firstSheet) return [];
  const rows = XLSX.utils.sheet_to_json<Record<string, any>>(wb.Sheets[firstSheet], { defval: '' });
  const parsed: Array<Omit<InklusiCpTpItem, 'id' | 'npsn' | 'updatedAt'>> = [];
  rows.forEach((r) => {
    const item = normalizeParsedRow(r, updatedBy, defaultTahunAjaran);
    if (item) parsed.push(item);
  });
  return parsed;
}

export async function parseInklusiWordFile(
  file: File,
  updatedBy = 'Impor Word',
  defaultTahunAjaran = '2026/2027'
): Promise<Array<Omit<InklusiCpTpItem, 'id' | 'npsn' | 'updatedAt'>>> {
  const buf = await file.arrayBuffer();
  const { value: html } = await mammoth.convertToHtml({ arrayBuffer: buf });
  const parser = new DOMParser();
  const docHtml = parser.parseFromString(html, 'text/html');
  const results: Array<Omit<InklusiCpTpItem, 'id' | 'npsn' | 'updatedAt'>> = [];

  const tables = Array.from(docHtml.querySelectorAll('table'));
  tables.forEach((tbl) => {
    const trs = Array.from(tbl.querySelectorAll('tr'));
    if (trs.length < 2) return;
    const headers = Array.from(trs[0].querySelectorAll('th, td')).map((cell) =>
      (cell.textContent || '').trim().toLowerCase()
    );
    trs.slice(1).forEach((tr) => {
      const cells = Array.from(tr.querySelectorAll('td, th')).map((c) => (c.textContent || '').trim());
      if (cells.every((c) => c === '')) return;
      const rowObj: Record<string, string> = {};
      headers.forEach((h, i) => {
        if (h) rowObj[h] = cells[i] || '';
      });
      const item = normalizeParsedRow(rowObj, updatedBy, defaultTahunAjaran);
      if (item) results.push(item);
    });
  });

  if (results.length === 0) {
    const rawText = (docHtml.body.textContent || '').replace(/\r/g, '');
    const blocks = rawText.split(/\n-{3,}\n|\n\s*\n/);
    blocks.forEach((blk) => {
      const rowObj: Record<string, string> = {};
      blk.split('\n').forEach((line) => {
        const idx = line.indexOf(':');
        if (idx > 0) {
          const k = line.slice(0, idx).trim();
          const v = line.slice(idx + 1).trim();
          if (k && v) rowObj[k] = v;
        }
      });
      const item = normalizeParsedRow(rowObj, updatedBy, defaultTahunAjaran);
      if (item) results.push(item);
    });
  }

  return results;
}

export function resolveAdaptiveCurriculumForStudent(params: {
  student?: Pick<Student, 'nisn' | 'kebutuhanKhusus' | 'learningStatus'> | null;
  subject?: Partial<Pick<Subject, 'id' | 'name' | 'code' | 'kktp' | 'description' | 'tujuanPembelajaran'>> | null;
  className: string;
  semester: string;
  inklusiItems: InklusiCpTpItem[];
  inclusionKktpMap?: InclusionKktpMap;
  academicYear?: string;
}): {
  isInklusi: boolean;
  jenisInklusi: string;
  isPpiMatch: boolean;
  cpDescription: string;
  tps: string[];
  ambangKktp: number;
  matchedItems: InklusiCpTpItem[];
} {
  const { student, subject, className, semester, inklusiItems, inclusionKktpMap, academicYear } = params;
  const defaultTps =
    subject?.tujuanPembelajaran && subject.tujuanPembelajaran.length > 0
      ? subject.tujuanPembelajaran
      : [
          'Memahami konsep dasar materi dan mengaplikasikannya dalam kehidupan sehari-hari.',
          'Menyusun argumen logis, membaca pemahaman, serta menyelesaikan latihan soal secara mandiri.',
          'Melakukan praktik atau eksperimen terbimbing dengan ketelitian dan tanggung jawab.',
          'Menunjukkan kerja sama kelompok, kreativitas, dan kedisiplinan dalam menyelesaikan proyek belajar.',
        ];
  const defaultAmbang = subject?.kktp || 75;
  const defaultCp = subject?.description || '';

  const inklusiFlag =
    Boolean(student) &&
    (student?.learningStatus === 'inklusi' || isSiswaInklusi(student?.kebutuhanKhusus));

  if (!inklusiFlag || !student) {
    return {
      isInklusi: false,
      jenisInklusi: 'Reguler',
      isPpiMatch: false,
      cpDescription: defaultCp,
      tps: defaultTps,
      ambangKktp: defaultAmbang,
      matchedItems: [],
    };
  }

  const explicitInklusiAmbang = getExplicitInclusionKktpForSubject(
    className,
    subject,
    inclusionKktpMap
  );
  const fallbackInklusiAmbang =
    explicitInklusiAmbang ?? Math.min(defaultAmbang, DEFAULT_INKLUSI_KKTP);

  const jenisFull = student.kebutuhanKhusus || 'Inklusi / PDBK';
  const jenisShort = jenisFull.split('(')[0].trim().toLowerCase();
  const subjectNameLower = (subject?.name || '').toLowerCase();
  const gradeMatch = (className || '').match(/[1-6]/);
  const gradeStr = gradeMatch ? gradeMatch[0] : '';
  const faseStr = gradeStr
    ? Number(gradeStr) <= 2
      ? 'fase a'
      : Number(gradeStr) <= 4
      ? 'fase b'
      : 'fase c'
    : '';
  const semNum = semester.toLowerCase().includes('2') ? '2' : '1';

  const matchesSubjectAndTerm = (item: InklusiCpTpItem, strictYear = false) => {
    if (strictYear && academicYear) {
      const itYear = String(item.tahun_ajaran || '').trim();
      if (itYear && itYear !== 'Semua' && itYear !== academicYear.trim()) {
        return false;
      }
    }
    const mapelOk =
      !subjectNameLower ||
      areSubjectsEquivalent(
        { name: item.mata_pelajaran },
        { name: subject?.name, code: subject?.code }
      ) ||
      item.mata_pelajaran.toLowerCase().includes(subjectNameLower) ||
      subjectNameLower.includes(item.mata_pelajaran.toLowerCase());
    const kelasVal = item.kelas_fase.toLowerCase();
    const kelasOk =
      kelasVal.includes('semua') ||
      (gradeStr && kelasVal.includes(gradeStr)) ||
      (faseStr && kelasVal.includes(faseStr));
    const semVal = item.semester.toLowerCase();
    const semOk = semVal.includes('semua') || semVal.includes(semNum);
    return mapelOk && kelasOk && semOk;
  };

  // 1. Cek PPI individual berdasarkan NISN (prioritaskan tahun ajaran aktif)
  let ppiMatches = student.nisn
    ? inklusiItems.filter(
        (item) =>
          item.nisn_siswa &&
          item.nisn_siswa.trim() === student.nisn.trim() &&
          matchesSubjectAndTerm(item, true)
      )
    : [];

  if (ppiMatches.length === 0 && student.nisn) {
    ppiMatches = inklusiItems.filter(
      (item) =>
        item.nisn_siswa &&
        item.nisn_siswa.trim() === student.nisn.trim() &&
        matchesSubjectAndTerm(item, false)
    );
  }

  if (ppiMatches.length > 0) {
    return {
      isInklusi: true,
      jenisInklusi: jenisFull,
      isPpiMatch: true,
      cpDescription: ppiMatches[0].deskripsi_cp || defaultCp,
      tps: ppiMatches.map((m) => `${m.kode_tp ? `[${m.kode_tp}] ` : ''}${m.deskripsi_tp}`),
      ambangKktp: ppiMatches[0].ambang_kktp || fallbackInklusiAmbang,
      matchedItems: ppiMatches,
    };
  }

  // 2. Cek berdasarkan Jenis Inklusi (prioritaskan tahun ajaran aktif)
  let typeMatches = inklusiItems.filter((item) => {
    const itemJenis = item.jenis_inklusi.toLowerCase();
    const jenisOk =
      itemJenis === jenisFull.toLowerCase() ||
      (jenisShort && itemJenis.includes(jenisShort)) ||
      itemJenis.includes('semua');
    return jenisOk && !item.nisn_siswa?.trim() && matchesSubjectAndTerm(item, true);
  });

  if (typeMatches.length === 0) {
    typeMatches = inklusiItems.filter((item) => {
      const itemJenis = item.jenis_inklusi.toLowerCase();
      const jenisOk =
        itemJenis === jenisFull.toLowerCase() ||
        (jenisShort && itemJenis.includes(jenisShort)) ||
        itemJenis.includes('semua');
      return jenisOk && !item.nisn_siswa?.trim() && matchesSubjectAndTerm(item, false);
    });
  }

  if (typeMatches.length > 0) {
    return {
      isInklusi: true,
      jenisInklusi: jenisFull,
      isPpiMatch: false,
      cpDescription: typeMatches[0].deskripsi_cp || defaultCp,
      tps: typeMatches.map((m) => `${m.kode_tp ? `[${m.kode_tp}] ` : ''}${m.deskripsi_tp}`),
      ambangKktp:
        explicitInklusiAmbang ?? typeMatches[0].ambang_kktp ?? fallbackInklusiAmbang,
      matchedItems: typeMatches,
    };
  }

  return {
    isInklusi: true,
    jenisInklusi: jenisFull,
    isPpiMatch: false,
    cpDescription: defaultCp,
    tps: defaultTps,
    ambangKktp: fallbackInklusiAmbang,
    matchedItems: [],
  };
}
