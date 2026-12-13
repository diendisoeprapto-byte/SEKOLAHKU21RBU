import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Users,
  Save,
  FileSpreadsheet,
  FileDown,
  Upload,
  RotateCcw,
  CheckCircle2,
  AlertTriangle,
  Calendar,
  Sparkles,
  PieChart,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { ActiveUser, SchoolProfile, Student } from '../../types';
import { AttendanceRecordItem, getStoredAttendance } from '../../utils/storage';
import { CLASSES_LIST } from '../../utils/storage';
import { getLocalTodayStr } from '../../utils/dateUtils';
import { tenantDoc, guardReadOnlyFirestore } from '../../utils/firebase';
import { getDoc } from 'firebase/firestore';
import {
  IMMUTABLE_BUNDLE_IDS,
  IMMUTABLE_LOCAL_KEYS,
  isEmptyCorePayload,
  readLocalRawWithMigration,
  safeMergeBundledField,
  sanitizeBundleSegment,
  subscribeToBundledDoc,
  writeImmutableLocalJson,
} from '../../utils/immutableStorage';

export interface ManualAbsenItem {
  sakit: number;
  izin: number;
  alpa: number;
}

export type ManualAbsenMap = Record<string, ManualAbsenItem>; // key: studentId -> {sakit, izin, alpa}

const MANUAL_ABSEN_STORAGE_PREFIX = IMMUTABLE_LOCAL_KEYS.MANUAL_ATTENDANCE_PREFIX;
const LEGACY_MANUAL_ABSEN_STORAGE_PREFIX = 'sekolahku_manual_attendance_v1';

export const getManualAttendanceStorageKey = (
  kelas: string,
  year: string,
  semester: string
): string => {
  const cleanClass = String(kelas || 'Kelas 6A').replace(/\s+/g, '_');
  const cleanYear = String(year || '2026/2027').replace(/[\/\\]/g, '-');
  const cleanSem = String(semester || 'Semester 1').replace(/\s+/g, '_');
  return `${MANUAL_ABSEN_STORAGE_PREFIX}_${cleanClass}_${cleanYear}_${cleanSem}`;
};

const getLegacyManualAttendanceStorageKey = (
  kelas: string,
  year: string,
  semester: string
): string => {
  const cleanClass = String(kelas || 'Kelas 6A').replace(/\s+/g, '_');
  const cleanYear = String(year || '2026/2027').replace(/[\/\\]/g, '-');
  const cleanSem = String(semester || 'Semester 1').replace(/\s+/g, '_');
  return `${LEGACY_MANUAL_ABSEN_STORAGE_PREFIX}_${cleanClass}_${cleanYear}_${cleanSem}`;
};

export const getManualTermEntryKey = (kelas: string, year: string, semester: string): string =>
  sanitizeBundleSegment(`${kelas || 'Kelas_6A'}_${year || '2026-2027'}_${semester || 'Semester_1'}`);

export const getStoredManualAttendanceForTerm = (
  kelas: string,
  year: string,
  semester: string
): ManualAbsenMap => {
  const key = getManualAttendanceStorageKey(kelas, year, semester);
  const legacyKey = getLegacyManualAttendanceStorageKey(kelas, year, semester);
  try {
    const raw = readLocalRawWithMigration(key, [legacyKey]);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
};

export const saveStoredManualAttendanceForTerm = (
  kelas: string,
  year: string,
  semester: string,
  data: ManualAbsenMap
): void => {
  const key = getManualAttendanceStorageKey(kelas, year, semester);
  writeImmutableLocalJson(key, data || {});
};

interface Props {
  students: Student[];
  profile: SchoolProfile;
  activeClass: string;
  activeYear: string;
  activeSemester: string;
  attendanceRecords?: Record<string, AttendanceRecordItem>;
  activeUser?: ActiveUser;
  showToast: (msg: string, type?: 'success' | 'error') => void;
}

export const InputKetidakhadiranManualTab: React.FC<Props> = ({
  students,
  profile,
  activeClass,
  activeYear,
  activeSemester,
  attendanceRecords = {},
  activeUser,
  showToast,
}) => {
  const defaultClass = activeUser?.tugasTambahanKelas || activeClass || 'Kelas 6A';
  const [selectedClass, setSelectedClass] = useState<string>(defaultClass);
  const [selectedYear, setSelectedYear] = useState<string>(activeYear || '2026/2027');
  const [selectedSemester, setSelectedSemester] = useState<string>(activeSemester || 'Semester 1');

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isLoadingCloud, setIsLoadingCloud] = useState(false);

  // Sinkronkan saat activeClass berubah dari header
  useEffect(() => {
    if (activeClass && activeClass !== selectedClass) {
      setSelectedClass(activeClass);
    }
  }, [activeClass]);

  // Filter students for selected class
  const classStudents = useMemo(
    () =>
      students
        .filter((s) => s.kelas === selectedClass)
        .sort((a, b) => (a.nama || '').localeCompare(b.nama || '', 'id', { sensitivity: 'base' })),
    [students, selectedClass]
  );

  const [absenMap, setAbsenMap] = useState<ManualAbsenMap>(() =>
    getStoredManualAttendanceForTerm(selectedClass, selectedYear, selectedSemester)
  );

  // Sync state when filters change (Cloud-First Merge + Instant Local Cache)
  useEffect(() => {
    const localData = getStoredManualAttendanceForTerm(selectedClass, selectedYear, selectedSemester);
    setAbsenMap(localData);

    let isMounted = true;
    setIsLoadingCloud(true);
    const termKey = getManualTermEntryKey(selectedClass, selectedYear, selectedSemester);
    const legacyBundleKey = `attendance_${selectedClass.replace(/\s+/g, '_')}_${selectedYear.replace(/[\/\\]/g, '-')}_${selectedSemester.replace(/\s+/g, '_')}`;

    const unsubscribe = subscribeToBundledDoc<{ manualByTerm?: Record<string, ManualAbsenMap> }>({
      bundleId: IMMUTABLE_BUNDLE_IDS.ATTENDANCE,
      npsn: profile.npsn,
      onData: (bundleData) => {
        if (!isMounted) return;
        const cloudTermMap = bundleData?.manualByTerm?.[termKey];
        if (cloudTermMap && typeof cloudTermMap === 'object' && !Array.isArray(cloudTermMap) && Object.keys(cloudTermMap).length > 0) {
          setAbsenMap(cloudTermMap);
          saveStoredManualAttendanceForTerm(selectedClass, selectedYear, selectedSemester, cloudTermMap);
          window.dispatchEvent(new Event('sekolahku-cloud-sync-updated'));
        }
        setIsLoadingCloud(false);
      },
      onError: () => {
        if (isMounted) setIsLoadingCloud(false);
      },
    });

    // Fallback one-time read dari path bundle legacy jika data baru belum ada
    getDoc(tenantDoc('bundled', legacyBundleKey, profile.npsn))
      .then((snap) => {
        if (!isMounted) return;
        if (snap.exists()) {
          const cloudData = snap.data()?.dataMap;
          if (cloudData && typeof cloudData === 'object' && Object.keys(cloudData).length > 0) {
            setAbsenMap((prev) => {
              const merged = { ...cloudData, ...prev };
              saveStoredManualAttendanceForTerm(selectedClass, selectedYear, selectedSemester, merged);
              return merged;
            });
          }
        }
      })
      .catch(() => {})
      .finally(() => {
        if (isMounted) setIsLoadingCloud(false);
      });

    return () => {
      isMounted = false;
      unsubscribe();
    };
  }, [selectedClass, selectedYear, selectedSemester, profile.npsn]);

  const handleFieldChange = (studentId: string, field: keyof ManualAbsenItem, rawVal: string) => {
    const num = Math.max(0, parseInt(rawVal, 10) || 0);
    setAbsenMap((prev) => {
      const current = prev[studentId] || { sakit: 0, izin: 0, alpa: 0 };
      const updated = { ...current, [field]: num };
      const nextMap = { ...prev, [studentId]: updated };
      saveStoredManualAttendanceForTerm(selectedClass, selectedYear, selectedSemester, nextMap);
      return nextMap;
    });
  };

  const handleSaveToCloudAndLocal = async () => {
    guardReadOnlyFirestore('Simpan Rekap Ketidakhadiran Manual');
    setIsSaving(true);
    try {
      saveStoredManualAttendanceForTerm(selectedClass, selectedYear, selectedSemester, absenMap);

      if (!isEmptyCorePayload(absenMap)) {
        const termKey = getManualTermEntryKey(selectedClass, selectedYear, selectedSemester);
        await safeMergeBundledField({
          bundleId: IMMUTABLE_BUNDLE_IDS.ATTENDANCE,
          rootField: 'manualByTerm',
          entryKey: termKey,
          entryValue: absenMap,
          extraFields: {
            updatedBy: activeUser?.name || 'admin',
          },
          npsn: profile.npsn,
        });
        window.dispatchEvent(new Event('sekolahku-cloud-sync-updated'));
      }

      showToast(`Rekap ketidakhadiran manual rombel ${selectedClass} berhasil disimpan permanen!`, 'success');
    } catch (err: any) {
      showToast(`Gagal menyimpan rekap absensi: ${err?.message || 'Kendala koneksi'}`, 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const handlePullFromScan = () => {
    const nextMap: ManualAbsenMap = { ...absenMap };
    let updatedCount = 0;

    classStudents.forEach((st) => {
      let sCount = 0;
      let iCount = 0;
      let aCount = 0;

      Object.values(attendanceRecords || {}).forEach((rec) => {
        if (rec.studentId === st.id) {
          if (rec.status === 'S') sCount++;
          else if (rec.status === 'I') iCount++;
          else if (rec.status === 'A') aCount++;
        }
      });

      const existing = nextMap[st.id] || { sakit: 0, izin: 0, alpa: 0 };
      if (sCount > 0 || iCount > 0 || aCount > 0) {
        nextMap[st.id] = {
          sakit: Math.max(existing.sakit, sCount),
          izin: Math.max(existing.izin, iCount),
          alpa: Math.max(existing.alpa, aCount),
        };
        updatedCount++;
      }
    });

    setAbsenMap(nextMap);
    saveStoredManualAttendanceForTerm(selectedClass, selectedYear, selectedSemester, nextMap);
    showToast(`Berhasil menarik rekap dari hasil scan untuk ${updatedCount} siswa!`, 'success');
  };

  const handleZeroOutEmpties = () => {
    const nextMap: ManualAbsenMap = { ...absenMap };
    classStudents.forEach((st) => {
      const cur = nextMap[st.id] || { sakit: 0, izin: 0, alpa: 0 };
      nextMap[st.id] = {
        sakit: isNaN(cur.sakit) ? 0 : cur.sakit,
        izin: isNaN(cur.izin) ? 0 : cur.izin,
        alpa: isNaN(cur.alpa) ? 0 : cur.alpa,
      };
    });
    setAbsenMap(nextMap);
    saveStoredManualAttendanceForTerm(selectedClass, selectedYear, selectedSemester, nextMap);
    showToast('Seluruh sel kosong telah dinolkan (0).', 'success');
  };

  const handleDownloadTemplate = () => {
    const templateData = classStudents.map((st, idx) => ({
      'No': idx + 1,
      'NIS': st.nis || st.nipd || '-',
      'NISN': st.nisn,
      'Nama Lengkap Siswa': st.nama,
      'Sakit (Hari)': 0,
      'Izin (Hari)': 0,
      'Tanpa Keterangan / Alpa (Hari)': 0,
    }));

    const ws = XLSX.utils.json_to_sheet(templateData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Ketidakhadiran');
    XLSX.writeFile(wb, `Template_Ketidakhadiran_${selectedClass.replace(/\s+/g, '_')}.xlsx`);
  };

  const handleImportExcel = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (evt) => {
      try {
        const arrayBuffer = evt.target?.result as ArrayBuffer;
        const wb = XLSX.read(arrayBuffer, { type: 'array' });
        const ws = wb.Sheets[wb.SheetNames[0]];
        const rows: any[] = XLSX.utils.sheet_to_json(ws, { defval: 0 });

        const nextMap: ManualAbsenMap = { ...absenMap };
        let count = 0;

        rows.forEach((row) => {
          const rawNama = String(row['Nama Lengkap Siswa'] || row['Nama Siswa'] || row['Nama'] || '').trim().toLowerCase();
          const rawNisn = String(row['NISN'] || row['nisn'] || '').trim();
          const rawNis = String(row['NIS'] || row['nis'] || '').trim();

          const matched = classStudents.find(
            (s) =>
              (rawNisn && s.nisn === rawNisn) ||
              (rawNis && (s.nis === rawNis || s.nipd === rawNis)) ||
              (rawNama && s.nama.toLowerCase().includes(rawNama))
          );

          if (matched) {
            const s = Math.max(0, parseInt(row['Sakit (Hari)'] || row['Sakit'] || row['s'] || 0, 10) || 0);
            const i = Math.max(0, parseInt(row['Izin (Hari)'] || row['Izin'] || row['i'] || 0, 10) || 0);
            const a = Math.max(0, parseInt(row['Tanpa Keterangan / Alpa (Hari)'] || row['Alpa'] || row['Tanpa Keterangan'] || row['a'] || 0, 10) || 0);

            nextMap[matched.id] = { sakit: s, izin: i, alpa: a };
            count++;
          }
        });

        setAbsenMap(nextMap);
        saveStoredManualAttendanceForTerm(selectedClass, selectedYear, selectedSemester, nextMap);
        showToast(`Berhasil mengimpor rekap absensi untuk ${count} siswa dari Excel!`, 'success');
      } catch (err: any) {
        showToast(`Gagal membaca file Excel: ${err?.message || 'Format tidak valid'}`, 'error');
      } finally {
        if (e.target) e.target.value = '';
      }
    };
    reader.readAsArrayBuffer(file);
  };

  return (
    <section className="space-y-6">
      {/* Header Card */}
      <div className="bg-white p-6 rounded-3xl shadow-md border border-slate-100 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <span className="text-xs font-extrabold uppercase bg-sky-100 text-sky-700 px-3 py-1 rounded-full">
            Modul Utama &amp; Cadangan e-Rapor
          </span>
          <h2 className="text-xl font-display font-black text-slate-800 mt-1">
            Input Ketidakhadiran Manual (e-Rapor)
          </h2>
          <p className="text-xs text-slate-500 max-w-2xl mt-0.5">
            Pintu masuk utama dan cadangan permanen pengisian rekap Sakit, Izin, dan Alpa siswa per rombel yang langsung tersinkronisasi otomatis ke lembar cetak dan unduh PDF e-Rapor Merdeka.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx, .xls, .csv"
            onChange={handleImportExcel}
            className="hidden"
          />
          <button
            type="button"
            onClick={handleDownloadTemplate}
            className="bg-slate-100 hover:bg-slate-200 text-slate-700 font-display font-extrabold px-3.5 py-2 rounded-xl text-xs flex items-center gap-1.5 transition cursor-pointer"
          >
            <FileDown className="w-4 h-4 text-sky-600" /> Template Absensi (.XLSX)
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="bg-emerald-600 hover:bg-emerald-700 text-white font-display font-extrabold px-3.5 py-2 rounded-xl text-xs shadow-xs flex items-center gap-1.5 transition cursor-pointer"
          >
            <Upload className="w-4 h-4" /> Impor Excel Absensi
          </button>
          <button
            type="button"
            disabled={isSaving}
            onClick={handleSaveToCloudAndLocal}
            className="bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white font-display font-extrabold px-4 py-2 rounded-xl text-xs shadow-xs flex items-center gap-1.5 transition cursor-pointer"
          >
            <Save className="w-4 h-4" /> {isSaving ? 'Menyimpan...' : 'Simpan Rekap'}
          </button>
        </div>
      </div>

      {/* Filter Rombel, Tahun & Semester */}
      <div className="bg-white p-5 rounded-3xl shadow-sm border border-slate-100 grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs font-bold">
        <div>
          <div className="flex items-center justify-between mb-1">
            <label className="text-slate-600 block">Pilih Kelas / Rombel</label>
            {activeUser?.tugasTambahanKelas && selectedClass !== activeUser.tugasTambahanKelas && (
              <button
                type="button"
                onClick={() => setSelectedClass(activeUser.tugasTambahanKelas!)}
                className="text-[10px] text-amber-700 bg-amber-50 hover:bg-amber-100 px-2 py-0.5 rounded-lg border border-amber-300 font-extrabold transition cursor-pointer"
                title={`Klik untuk langsung memilih ${activeUser.tugasTambahanKelas}`}
              >
                ★ Kelas Wali ({activeUser.tugasTambahanKelas})
              </button>
            )}
          </div>
          <select
            value={selectedClass}
            onChange={(e) => setSelectedClass(e.target.value)}
            className="w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-white font-black text-slate-800"
          >
            {CLASSES_LIST.map((c) => (
              <option key={c} value={c}>
                {c} ({students.filter((s) => s.kelas === c).length} Siswa)
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="text-slate-600 block mb-1">Tahun Pelajaran</label>
          <input
            type="text"
            value={selectedYear}
            onChange={(e) => setSelectedYear(e.target.value)}
            placeholder="2026/2027"
            className="w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-white font-mono font-bold text-slate-800"
          />
        </div>

        <div>
          <label className="text-slate-600 block mb-1">Semester Rapor</label>
          <select
            value={selectedSemester}
            onChange={(e) => setSelectedSemester(e.target.value)}
            className="w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-white font-black text-slate-800"
          >
            <option value="Semester 1">Semester 1 (Ganjil)</option>
            <option value="Semester 2">Semester 2 (Genap)</option>
          </select>
        </div>
      </div>

      {/* Action Bar Bantuan */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-sky-50/70 border border-sky-200 p-4 rounded-2xl text-xs">
        <div className="flex items-center gap-2 text-sky-900 font-semibold">
          <Sparkles className="w-4 h-4 text-sky-600 shrink-0" />
          <span>
            Menampilkan rekap ketidakhadiran manual untuk <strong>{classStudents.length} siswa</strong> rombel <strong>{selectedClass}</strong> ({selectedSemester} - {selectedYear}).
          </span>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handlePullFromScan}
            className="px-3 py-1.5 rounded-xl bg-white hover:bg-sky-100 text-sky-800 border border-sky-300 font-bold transition cursor-pointer"
            title="Hitung otomatis dari hasil scan harian (tidak menimpa angka manual)"
          >
            Tarik Rekap dari Hasil Scan
          </button>
          <button
            type="button"
            onClick={handleZeroOutEmpties}
            className="px-3 py-1.5 rounded-xl bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 font-bold transition cursor-pointer"
          >
            Nolkan Semua Kosong (0)
          </button>
        </div>
      </div>

      {/* Tabel Matriks Rekap Absensi Manual */}
      <div className="bg-white rounded-3xl shadow-md border border-slate-100 overflow-hidden">
        <div className="overflow-x-auto max-h-[65vh]">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="sticky top-0 bg-slate-100 text-slate-700 uppercase font-extrabold z-10 shadow-xs">
              <tr>
                <th className="p-3 w-12 text-center">No</th>
                <th className="p-3 w-36">NIS / NISN</th>
                <th className="p-3 min-w-[220px]">Nama Lengkap Siswa</th>
                <th className="p-3 w-32 text-center bg-rose-50/80 text-rose-900">Sakit (Hari)</th>
                <th className="p-3 w-32 text-center bg-amber-50/80 text-amber-900">Izin (Hari)</th>
                <th className="p-3 w-36 text-center bg-indigo-50/80 text-indigo-900">Tanpa Keterangan (Alpa)</th>
                <th className="p-3 w-32 text-center bg-slate-200 font-black text-slate-900">Total Tidak Hadir</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {classStudents.map((st, idx) => {
                const cur = absenMap[st.id] || { sakit: 0, izin: 0, alpa: 0 };
                const total = (Number(cur.sakit) || 0) + (Number(cur.izin) || 0) + (Number(cur.alpa) || 0);
                return (
                  <tr key={st.id} className="hover:bg-slate-50 transition">
                    <td className="p-3 text-center font-bold text-slate-500">{idx + 1}</td>
                    <td className="p-3 font-mono font-bold text-slate-700">
                      <div>{st.nis || st.nipd || '-'}</div>
                      <div className="text-[10px] text-slate-400">{st.nisn}</div>
                    </td>
                    <td className="p-3">
                      <div className="font-bold text-slate-900">{st.nama}</div>
                      <div className="text-[10px] text-slate-500">
                        {st.jenisKelamin === 'P' ? 'Perempuan (P)' : 'Laki-Laki (L)'}
                      </div>
                    </td>
                    <td className="p-3 text-center bg-rose-50/30">
                      <input
                        type="number"
                        min="0"
                        max="150"
                        value={cur.sakit}
                        onChange={(e) => handleFieldChange(st.id, 'sakit', e.target.value)}
                        className="w-20 px-2 py-1.5 text-center rounded-xl border border-rose-300 bg-white font-mono font-bold text-rose-900 focus:ring-2 focus:ring-rose-500 outline-none"
                      />
                    </td>
                    <td className="p-3 text-center bg-amber-50/30">
                      <input
                        type="number"
                        min="0"
                        max="150"
                        value={cur.izin}
                        onChange={(e) => handleFieldChange(st.id, 'izin', e.target.value)}
                        className="w-20 px-2 py-1.5 text-center rounded-xl border border-amber-300 bg-white font-mono font-bold text-amber-900 focus:ring-2 focus:ring-amber-500 outline-none"
                      />
                    </td>
                    <td className="p-3 text-center bg-indigo-50/30">
                      <input
                        type="number"
                        min="0"
                        max="150"
                        value={cur.alpa}
                        onChange={(e) => handleFieldChange(st.id, 'alpa', e.target.value)}
                        className="w-20 px-2 py-1.5 text-center rounded-xl border border-indigo-300 bg-white font-mono font-bold text-indigo-900 focus:ring-2 focus:ring-indigo-500 outline-none"
                      />
                    </td>
                    <td className="p-3 text-center bg-slate-100 font-mono font-black text-slate-900 text-sm">
                      {total} hari
                    </td>
                  </tr>
                );
              })}
              {classStudents.length === 0 && (
                <tr>
                  <td colSpan={7} className="p-12 text-center text-slate-400">
                    Tidak ada peserta didik terdaftar untuk kelas {selectedClass}.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="p-4 bg-slate-50 border-t border-slate-200 flex items-center justify-between">
          <span className="text-xs text-slate-500">
            Data tersimpan otomatis di perangkat dan terhubung langsung ke pencetakan e-Rapor Merdeka.
          </span>
          <button
            type="button"
            disabled={isSaving}
            onClick={handleSaveToCloudAndLocal}
            className="bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white font-display font-extrabold px-5 py-2.5 rounded-xl text-xs shadow-sm flex items-center gap-1.5 transition cursor-pointer"
          >
            <Save className="w-4 h-4" /> Simpan Semua Rekap Absensi
          </button>
        </div>
      </div>
    </section>
  );
};
