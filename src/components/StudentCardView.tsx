import React, { useEffect, useMemo, useRef, useState } from 'react';
import JsBarcode from 'jsbarcode';
import QRCode from 'qrcode';
import { SchoolProfile, Student } from '../types';
import { StoredFaceProfile, isUsableRealPhotoUrl, resolveStudentDisplayPhoto } from '../utils/faceRecognition';
import { StudentCardAssets } from '../utils/studentCardSettings';
import stickerJempol from '../assets/images/stiker_jempol_1795348790133.jpg';
import stickerSapa from '../assets/images/stiker_sapa_1795348787022.jpg';
import stickerSemangat from '../assets/images/stiker_semangat_1795348787044.jpg';
import stickerTerimakasih from '../assets/images/stiker_terimakasih_1795348786678.jpg';

const FALLBACK_STICKERS = [stickerSapa, stickerSemangat, stickerJempol, stickerTerimakasih];

export function getStudentCardCodeValue(student: Student): string {
  const nisn = (student.nisn || '').replace(/\s+/g, '').trim();
  if (nisn) return nisn;
  const barcodeId = (student.barcodeId || '').replace(/\s+/g, '').trim();
  if (barcodeId) return barcodeId;
  return (student.id || '000000').trim();
}

export function getStudentFallbackSticker(student: Student): string {
  const seed = `${student.stickerId || ''}|${student.id || ''}|${student.nama || ''}`;
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return FALLBACK_STICKERS[hash % FALLBACK_STICKERS.length];
}

export function formatBirthDateIndo(raw?: string): string {
  if (!raw) return '-';
  const clean = raw.trim();
  const match = clean.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return clean;
  const months = [
    'Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun',
    'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des',
  ];
  const year = match[1];
  const monthIdx = Math.max(0, Math.min(11, parseInt(match[2], 10) - 1));
  const day = parseInt(match[3], 10);
  return `${day} ${months[monthIdx]} ${year}`;
}

export function formatStudentTtl(student: Student): string {
  const tempat = (student.tempatLahir || '').trim();
  const tanggal = formatBirthDateIndo(student.tanggalLahir);
  if (tempat && tanggal !== '-') return `${tempat}, ${tanggal}`;
  if (tempat) return tempat;
  if (tanggal !== '-') return tanggal;
  return '-';
}

export function formatAcademicYearBadge(activeYear?: string): string {
  const clean = (activeYear || '2026/2027').trim();
  return clean.toUpperCase().startsWith('TA ') ? clean : `TA ${clean}`;
}

export function getDisplaySchoolName(profile: SchoolProfile): string {
  const raw = (profile.name || '').trim();
  return raw ? raw.toUpperCase() : 'SDN RAWA BADAK UTARA 21';
}

export function getDisplayLocation(profile: SchoolProfile): string {
  const npsn = (profile.npsn || '20100673').trim();
  const kec = (profile.kecamatan || 'Koja').trim();
  const kota = (profile.kota || 'Jakarta Utara').trim();
  return `NPSN: ${npsn} • ${kec}, ${kota}`;
}

export function resolveCardPhotoUrl(
  student: Student,
  faceProfiles?: Record<string, StoredFaceProfile>
): string {
  const direct = resolveStudentDisplayPhoto(student, faceProfiles);
  if (isUsableRealPhotoUrl(direct)) return direct;
  const nisnKey = (student.nisn || '').trim();
  const faceByNisn = nisnKey ? faceProfiles?.[nisnKey]?.thumbnailDataUrl : '';
  if (faceByNisn) return faceByNisn;
  if ((student.fotoUrl || '').trim()) return student.fotoUrl.trim();
  return getStudentFallbackSticker(student);
}

const Code128BarcodeSvg: React.FC<{ value: string; maxHeightMm?: number; barHeight?: number; compact?: boolean }> = ({
  value,
  maxHeightMm = 8.6,
  barHeight = 17,
  compact = false,
}) => {
  const svgRef = useRef<SVGSVGElement>(null);

  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const clean = (value || '000000').replace(/[^\x20-\x7E]/g, '').trim() || '000000';
    const baseWidth = compact
      ? clean.length > 14 ? 0.85 : clean.length > 10 ? 0.95 : 1.05
      : clean.length > 16 ? 0.95 : clean.length > 12 ? 1.1 : 1.3;
    try {
      JsBarcode(el, clean, {
        format: 'CODE128',
        // Deep Navy (#1E293B) serasi dengan palet kartu & tetap terbaca optimal oleh scanner laser merah
        lineColor: '#1E293B',
        background: '#FFFFFF',
        width: baseWidth,
        height: barHeight,
        displayValue: true,
        font: 'monospace',
        fontOptions: 'bold',
        fontSize: compact ? 8 : 8.5,
        textMargin: 1,
        margin: 1,
      });
    } catch {
      try {
        JsBarcode(el, '000000', {
          format: 'CODE128',
          lineColor: '#1E293B',
          background: '#FFFFFF',
          width: 1.05,
          height: barHeight,
          displayValue: true,
          font: 'monospace',
          fontOptions: 'bold',
          fontSize: compact ? 8 : 8.5,
          textMargin: 1,
          margin: 1,
        });
      } catch {
        // abaikan
      }
    }
  }, [value, barHeight, compact]);

  return (
    <svg
      ref={svgRef}
      style={{
        display: 'block',
        maxWidth: '100%',
        height: 'auto',
        maxHeight: `${maxHeightMm}mm`,
      }}
    />
  );
};

const StudentQrImage: React.FC<{ value: string; sizeMm?: number }> = ({
  value,
  sizeMm = 21.5,
}) => {
  const [dataUrl, setDataUrl] = useState<string>('');

  useEffect(() => {
    let active = true;
    const clean = (value || '000000').trim() || '000000';
    QRCode.toDataURL(clean, {
      margin: 1,
      width: 240,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#1E293B',
        light: '#FFFFFF',
      },
    })
      .then((url) => {
        if (active) setDataUrl(url);
      })
      .catch(() => {
        if (active) setDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [value]);

  if (!dataUrl) {
    return (
      <div
        className="bg-slate-100 flex items-center justify-center text-slate-400 font-bold"
        style={{ width: `${sizeMm}mm`, height: `${sizeMm}mm`, fontSize: '5.5pt' }}
      >
        QR
      </div>
    );
  }

  return (
    <img
      src={dataUrl}
      alt={`QR ${value}`}
      style={{
        width: `${sizeMm}mm`,
        height: `${sizeMm}mm`,
        display: 'block',
        imageRendering: 'pixelated',
      }}
    />
  );
};

export type CardOrientation = 'landscape' | 'portrait';
export type CardTemplateStyle = 'nisn' | 'serbu_red';

export const CARD_NISN_TEMPLATE_BG_URL = '/assets/aistudio/image_60654117.png';

export interface StudentCardSideProps {
  student: Student;
  profile: SchoolProfile;
  assets: StudentCardAssets;
  activeYear: string;
  faceProfiles?: Record<string, StoredFaceProfile>;
  showCutLine?: boolean;
  photoFit?: 'cover' | 'contain';
  photoPositionY?: number;
  orientation?: CardOrientation;
  templateStyle?: CardTemplateStyle;
}

const CARD_BASE_STYLE: React.CSSProperties = {
  width: '85.6mm',
  height: '54mm',
  borderRadius: '3mm',
  boxSizing: 'border-box',
  position: 'relative',
  overflow: 'hidden',
  backgroundColor: '#FFFDF9',
  WebkitPrintColorAdjust: 'exact',
  printColorAdjust: 'exact',
};

const CARD_PORTRAIT_STYLE: React.CSSProperties = {
  ...CARD_BASE_STYLE,
  width: '54mm',
  height: '85.6mm',
};

export const StudentCardFront: React.FC<StudentCardSideProps> = ({
  student,
  profile,
  assets,
  activeYear,
  faceProfiles,
  showCutLine = true,
  photoFit = 'cover',
  photoPositionY = 18,
  orientation = 'landscape',
  templateStyle = 'nisn',
}) => {
  const [photoFailed, setPhotoFailed] = useState(false);

  const logoSrc = assets.logoUrl || profile.logoSekolahUrl || '';
  const codeValue = useMemo(() => getStudentCardCodeValue(student), [student]);
  const resolvedPhoto = useMemo(() => {
    const direct = resolveStudentDisplayPhoto(student, faceProfiles);
    if (isUsableRealPhotoUrl(direct)) return direct;
    // Cek juga apakah profil wajah tersimpan memakai kunci NISN
    const nisnKey = (student.nisn || '').trim();
    const faceByNisn = nisnKey ? faceProfiles?.[nisnKey]?.thumbnailDataUrl : '';
    if (faceByNisn) return faceByNisn;
    // Jika Data Siswa memiliki avatar/foto (meskipun SVG/DiceBear), gunakan agar tetap konsisten dengan Data Siswa
    if ((student.fotoUrl || '').trim()) return student.fotoUrl.trim();
    return '';
  }, [student, faceProfiles]);
  const stickerFallback = useMemo(() => getStudentFallbackSticker(student), [student]);
  const photoSrc = !photoFailed && resolvedPhoto ? resolvedPhoto : stickerFallback;

  useEffect(() => {
    setPhotoFailed(false);
  }, [resolvedPhoto]);

  const nisText = (student.nis || student.nipd || '-').trim() || '-';
  const nisnText = (student.nisn || '-').trim() || '-';
  const statusLabel =
    student.status === 'graduated'
      ? 'ALUMNI'
      : student.status === 'moved_out'
      ? 'PINDAH'
      : 'MURID AKTIF';

  // === MODEL KARTU NISN / DAPODIK ===
  if (templateStyle === 'nisn') {
    if (orientation === 'portrait') {
      return (
        <div
          className="cr80-card-item flex flex-col justify-between select-none relative"
          style={{
            ...CARD_PORTRAIT_STYLE,
            background: 'linear-gradient(180deg, #9AD6F5 0%, #DFF2FD 24%, #FFFFFF 48%, #FFFFFF 88%, #BCE6FB 100%)',
            border: showCutLine ? '0.35mm dashed #64748b' : '0.3mm solid #94a3b8',
          }}
        >
          {/* Watermark Logo Sekolah Tipis */}
          {logoSrc && (
            <img
              src={logoSrc}
              alt=""
              aria-hidden="true"
              style={{
                position: 'absolute',
                left: '50%',
                top: '56%',
                transform: 'translate(-50%, -50%)',
                width: '32mm',
                height: '32mm',
                objectFit: 'contain',
                opacity: 0.055,
                pointerEvents: 'none',
                zIndex: 0,
              }}
            />
          )}

          {/* Header Biru Langit Model NISN Portrait */}
          <div
            className="shrink-0 relative z-10 flex flex-col items-center text-center"
            style={{
              padding: '1.5mm 2.2mm 1.2mm',
              height: '15.2mm',
              boxSizing: 'border-box',
            }}
          >
            <div className="w-full flex items-center justify-between gap-1 shrink-0">
              <div
                className="bg-white rounded-full flex items-center justify-center shrink-0 overflow-hidden shadow-xs"
                style={{
                  width: '7mm',
                  height: '7mm',
                  border: '0.4mm solid #0284C7',
                  padding: '0.4mm',
                }}
              >
                {logoSrc ? (
                  <img src={logoSrc} alt="Logo Sekolah" className="w-full h-full object-contain" />
                ) : (
                  <span className="font-black text-sky-700 leading-none" style={{ fontSize: '4.6pt' }}>
                    SD
                  </span>
                )}
              </div>

              <div className="flex-1 min-w-0 flex flex-col items-center">
                <div
                  className="font-black uppercase leading-none"
                  style={{
                    fontSize: '6.3pt',
                    color: '#0C4A6E',
                    letterSpacing: '0.07em',
                    textShadow: '0 0.25mm 0 rgba(255,255,255,0.9)',
                  }}
                >
                  KARTU NISN
                </div>
                <div
                  className="font-extrabold uppercase leading-none"
                  style={{ fontSize: '3.7pt', color: '#0369A1', marginTop: '0.35mm', letterSpacing: '0.04em' }}
                >
                  KARTU PELAJAR DAPODIK
                </div>
              </div>

              <div
                className="shrink-0 flex flex-col items-center justify-center font-black uppercase text-white shadow-xs"
                style={{
                  background: 'linear-gradient(135deg, #0369A1 0%, #0C4A6E 100%)',
                  border: '0.35mm solid #FFFFFF',
                  borderRadius: '1.2mm',
                  padding: '0.45mm 1.25mm',
                  lineHeight: 1.02,
                }}
              >
                <span style={{ fontSize: '3.5pt', color: '#BAE6FD', letterSpacing: '0.04em' }}>SERBU</span>
                <span style={{ fontSize: '5.2pt', letterSpacing: '0.04em' }}>21</span>
              </div>
            </div>

            <div className="w-full leading-tight" style={{ marginTop: '0.65mm' }}>
              <div
                className="font-black uppercase truncate"
                style={{ fontSize: '5.3pt', color: '#0F172A', lineHeight: 1.08 }}
              >
                {getDisplaySchoolName(profile)}
              </div>
              <div
                className="font-bold truncate"
                style={{ fontSize: '3.85pt', color: '#0369A1', marginTop: '0.2mm', lineHeight: 1.05 }}
              >
                {getDisplayLocation(profile)}
              </div>
            </div>
          </div>

          {/* Body Portrait Model NISN */}
          <div
            className="flex-1 min-h-0 relative z-10 flex flex-col items-center justify-between"
            style={{ padding: '0.6mm 2.6mm 1.2mm', gap: '1mm', boxSizing: 'border-box' }}
          >
            {/* Baris TA & Status */}
            <div className="w-full flex items-center justify-between text-[4.2pt] font-black uppercase shrink-0" style={{ padding: '0 0.4mm' }}>
              <span style={{ color: '#0369A1' }}>{formatAcademicYearBadge(activeYear)}</span>
              <span style={{ color: statusLabel === 'MURID AKTIF' ? '#15803D' : '#B91C1C' }}>
                {statusLabel}
              </span>
            </div>

            {/* Panel Biru Muda Kolom Foto khas NISN */}
            <div
              className="flex flex-col items-center justify-center shrink-0"
              style={{
                background: 'linear-gradient(180deg, #8AD2F4 0%, #BAE6FD 100%)',
                borderRadius: '2mm',
                padding: '1.3mm 2.2mm',
                border: '0.35mm solid rgba(2, 132, 199, 0.35)',
                boxShadow: '0 0.5mm 1.5mm rgba(12, 74, 110, 0.12)',
              }}
            >
              <div
                className="overflow-hidden bg-white flex items-center justify-center"
                style={{
                  width: '21.6mm',
                  height: '27mm',
                  borderRadius: '1.4mm',
                  border: '0.5mm solid #FFFFFF',
                  boxShadow: '0 0 0 0.3mm #0284C7',
                  boxSizing: 'border-box',
                }}
              >
                <img
                  src={photoSrc}
                  alt={student.nama}
                  onError={() => setPhotoFailed(true)}
                  className="w-full h-full"
                  style={{
                    objectFit: photoFit,
                    objectPosition: photoFit === 'cover' ? `50% ${photoPositionY}%` : 'center center',
                  }}
                />
              </div>
            </div>

            {/* Identitas Siswa */}
            <div className="w-full min-h-0 flex-1 flex flex-col justify-center overflow-hidden">
              <div
                className="font-black uppercase text-slate-900 text-center"
                style={{
                  fontSize: '5.8pt',
                  lineHeight: 1.12,
                  display: '-webkit-box',
                  WebkitLineClamp: 2,
                  WebkitBoxOrient: 'vertical',
                  overflow: 'hidden',
                  marginBottom: '0.7mm',
                }}
              >
                {student.nama || '-'}
              </div>

              <div
                className="grid grid-cols-12 rounded-md"
                style={{
                  gap: '0.4mm 0.6mm',
                  fontSize: '4.4pt',
                  lineHeight: 1.18,
                  color: '#0F172A',
                  backgroundColor: 'rgba(240, 249, 255, 0.85)',
                  border: '0.25mm solid #BAE6FD',
                  padding: '0.9mm 1.4mm',
                }}
              >
                <div className="col-span-4 font-bold uppercase text-sky-800">NISN</div>
                <div className="col-span-8 font-mono font-black text-sky-950 truncate">
                  : {nisnText}
                </div>

                <div className="col-span-4 font-bold uppercase text-sky-800">NIS / KELAS</div>
                <div className="col-span-8 font-black text-slate-900 truncate">
                  : {nisText} · {student.kelas || '-'}
                </div>

                <div className="col-span-4 font-bold uppercase text-sky-800">TTL</div>
                <div className="col-span-8 font-bold text-slate-800 truncate">
                  : {formatStudentTtl(student)}
                </div>

                <div className="col-span-4 font-bold uppercase text-sky-800">STATUS</div>
                <div className="col-span-8 font-extrabold text-emerald-700 truncate">
                  : {statusLabel}
                </div>
              </div>
            </div>

            {/* Barcode Code128 */}
            <div
              className="w-full flex items-center justify-center bg-white shrink-0 overflow-hidden"
              style={{
                height: '9.4mm',
                padding: '0.3mm 1.2mm',
                borderRadius: '1.3mm',
                border: '0.3mm solid rgba(2, 132, 199, 0.4)',
                borderLeft: '1.05mm solid #0284C7',
                borderRight: '1.05mm solid #0C4A6E',
                boxSizing: 'border-box',
              }}
            >
              <Code128BarcodeSvg value={codeValue} maxHeightMm={8.1} barHeight={16} compact />
            </div>
          </div>

          {/* Gelombang Biru Bawah khas Kartu NISN */}
          <div
            className="shrink-0 relative z-10 flex items-center justify-center overflow-hidden"
            style={{ height: '4.6mm' }}
          >
            <svg
              viewBox="0 0 216 20"
              preserveAspectRatio="none"
              className="absolute inset-0 w-full h-full"
              aria-hidden="true"
            >
              <path d="M0,7 C55,0 135,14 216,4 L216,20 L0,20 Z" fill="#38BDF8" opacity="0.55" />
              <path d="M0,10 C65,16 145,2 216,9 L216,20 L0,20 Z" fill="#0284C7" />
            </svg>
            <span
              className="relative z-10 font-bold text-white truncate px-2"
              style={{ fontSize: '3.6pt', textShadow: '0 0.2mm 0.4mm rgba(12, 74, 110, 0.85)' }}
            >
              SERBU 21 • Berlaku selama menjadi siswa aktif
            </span>
          </div>
        </div>
      );
    }

    // === KARTU NISN / DAPODIK LANDSCAPE (85.6 x 54 mm) — memakai background upload langsung ===
    return (
      <div
        className="cr80-card-item select-none relative"
        style={{
          ...CARD_BASE_STYLE,
          backgroundColor: '#FFFFFF',
          border: showCutLine ? '0.35mm dashed #64748b' : '0.3mm solid #94a3b8',
        }}
      >
        {/* Background Template Kartu NISN / Dapodik yang di-upload */}
        <img
          src={CARD_NISN_TEMPLATE_BG_URL}
          alt=""
          aria-hidden="true"
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            objectFit: 'cover',
            pointerEvents: 'none',
            zIndex: 0,
          }}
        />

        {/* Foto Siswa di dalam kolom biru kiri tepat di bawah tulisan NISN */}
        <div
          className="absolute z-10 overflow-hidden bg-white flex items-center justify-center"
          style={{
            left: '5.1mm',
            top: '25.2mm',
            width: '16.2mm',
            height: '20.2mm',
            borderRadius: '1.2mm',
            border: '0.48mm solid #FFFFFF',
            boxShadow: '0 0.35mm 1.1mm rgba(12, 74, 110, 0.32)',
            boxSizing: 'border-box',
          }}
        >
          <img
            src={photoSrc}
            alt={student.nama}
            onError={() => setPhotoFailed(true)}
            className="w-full h-full"
            style={{
              objectFit: photoFit,
              objectPosition: photoFit === 'cover' ? `50% ${photoPositionY}%` : 'center center',
            }}
          />
        </div>

        {/* Header Sekolah & Judul Kartu di Area Tengah-Atas (di sebelah kiri logo DAPODIK) */}
        <div
          className="absolute z-10 flex items-center gap-1.5"
          style={{
            left: '26.2mm',
            top: '2.4mm',
            width: '29.2mm',
            height: '10.6mm',
          }}
        >
          <div
            className="bg-white rounded-full flex items-center justify-center shrink-0 overflow-hidden shadow-xs"
            style={{
              width: '7mm',
              height: '7mm',
              border: '0.35mm solid #0284C7',
              padding: '0.35mm',
            }}
          >
            {logoSrc ? (
              <img src={logoSrc} alt="Logo Sekolah" className="w-full h-full object-contain" />
            ) : (
              <span className="font-black text-sky-700 leading-none" style={{ fontSize: '4.6pt' }}>
                SD
              </span>
            )}
          </div>
          <div className="min-w-0 flex-1 leading-tight">
            <div
              className="font-black uppercase"
              style={{
                fontSize: '5.5pt',
                color: '#0C4A6E',
                letterSpacing: '0.04em',
                lineHeight: 1.05,
                textShadow: '0 0.2mm 0 rgba(255,255,255,0.9)',
              }}
            >
              KARTU PELAJAR
            </div>
            <div
              className="font-extrabold uppercase"
              style={{ fontSize: '3.9pt', color: '#0369A1', marginTop: '0.25mm', lineHeight: 1.05 }}
            >
              NOMOR INDUK SISWA
            </div>
            <div
              className="font-bold uppercase"
              style={{ fontSize: '3.7pt', color: '#B45309', marginTop: '0.25mm', lineHeight: 1.05 }}
            >
              {formatAcademicYearBadge(activeYear)}
            </div>
          </div>
        </div>

        {/* Nama Sekolah & NPSN / Lokasi + Biodata + Barcode di Area Putih Kanan */}
        <div
          className="absolute z-10 flex flex-col justify-between"
          style={{
            left: '26.2mm',
            right: '3.0mm',
            top: '13.8mm',
            bottom: '7.4mm',
          }}
        >
          {/* Identitas Sekolah */}
          <div
            style={{
              borderBottom: '0.3mm solid rgba(2, 132, 199, 0.35)',
              paddingBottom: '0.55mm',
            }}
          >
            <div
              className="font-black uppercase truncate"
              style={{ fontSize: '5.75pt', color: '#0F172A', lineHeight: 1.08 }}
            >
              {getDisplaySchoolName(profile)}
            </div>
            <div
              className="font-bold truncate"
              style={{ fontSize: '3.95pt', color: '#0369A1', lineHeight: 1.08, marginTop: '0.15mm' }}
            >
              {getDisplayLocation(profile)}
            </div>
          </div>

          {/* Biodata Siswa */}
          <div className="flex flex-col justify-center min-h-0" style={{ gap: '0.45mm', marginTop: '0.4mm' }}>
            <div
              className="font-black uppercase text-slate-900 truncate"
              style={{ fontSize: '5.85pt', lineHeight: 1.1 }}
              title={student.nama}
            >
              {student.nama || '-'}
            </div>

            <div className="grid grid-cols-12" style={{ gap: '0.35mm 0.6mm', lineHeight: 1.14 }}>
              <div className="col-span-4 font-bold uppercase text-sky-800" style={{ fontSize: '4.25pt' }}>
                NISN
              </div>
              <div className="col-span-8 font-mono font-black text-sky-950 truncate" style={{ fontSize: '4.65pt' }}>
                : {nisnText}
              </div>

              <div className="col-span-4 font-bold uppercase text-sky-800" style={{ fontSize: '4.25pt' }}>
                NIS / KELAS
              </div>
              <div className="col-span-8 font-black text-slate-900 truncate" style={{ fontSize: '4.55pt' }}>
                : {nisText} · {student.kelas || '-'}
              </div>

              <div className="col-span-4 font-bold uppercase text-sky-800" style={{ fontSize: '4.25pt' }}>
                TTL
              </div>
              <div className="col-span-8 font-bold text-slate-800 truncate" style={{ fontSize: '4.4pt' }}>
                : {formatStudentTtl(student)}
              </div>

              <div className="col-span-4 font-bold uppercase text-sky-800" style={{ fontSize: '4.25pt' }}>
                STATUS
              </div>
              <div
                className="col-span-8 font-extrabold truncate"
                style={{
                  fontSize: '4.4pt',
                  color: statusLabel === 'MURID AKTIF' ? '#15803D' : '#B91C1C',
                }}
              >
                : {statusLabel}
              </div>
            </div>
          </div>

          {/* Barcode Code128 */}
          <div
            className="w-full flex items-center justify-center bg-white shrink-0 overflow-hidden"
            style={{
              height: '8.7mm',
              padding: '0.25mm 1.4mm',
              borderRadius: '1.1mm',
              border: '0.28mm solid rgba(2, 132, 199, 0.4)',
              borderLeft: '1mm solid #0284C7',
              borderRight: '1mm solid #0C4A6E',
              boxSizing: 'border-box',
              marginTop: '0.3mm',
            }}
          >
            <Code128BarcodeSvg value={codeValue} maxHeightMm={7.6} barHeight={15} />
          </div>
        </div>

        {/* Footer di atas gelombang biru bawah */}
        <div
          className="absolute bottom-0 left-0 right-0 z-10 flex items-center justify-center truncate px-3 font-bold text-white"
          style={{
            height: '4.2mm',
            fontSize: '3.75pt',
            letterSpacing: '0.02em',
            textShadow: '0 0.2mm 0.45mm rgba(12, 74, 110, 0.9)',
          }}
        >
          SERBU 21 • {profile.name || 'SDN Rawa Badak Utara 21'} • Berlaku selama menjadi siswa aktif
        </div>
      </div>
    );
  }

  if (orientation === 'portrait') {
    return (
      <div
        className="cr80-card-item flex flex-col justify-between select-none"
        style={{
          ...CARD_PORTRAIT_STYLE,
          border: showCutLine ? '0.35mm dashed #94a3b8' : '0.3mm solid #cbd5e1',
        }}
      >
        {/* Header Merah Portrait */}
        <div
          className="text-white shrink-0 relative z-10 flex flex-col items-center text-center"
          style={{
            background: 'linear-gradient(155deg, #B91C1C 0%, #DC2626 68%, #991B1B 100%)',
            padding: '1.05mm 2.2mm 2.15mm',
            height: '16mm',
            boxSizing: 'border-box',
            borderBottom: '0.6mm solid #D97706',
            justifyContent: 'flex-start',
          }}
        >
          <div className="w-full flex items-center justify-between gap-1 shrink-0" style={{ height: '6.8mm' }}>
            <div
              className="bg-white rounded-full flex items-center justify-center shrink-0 overflow-hidden shadow-xs"
              style={{
                width: '6.8mm',
                height: '6.8mm',
                border: '0.35mm solid #FDE68A',
                padding: '0.4mm',
              }}
            >
              {logoSrc ? (
                <img src={logoSrc} alt="Logo Sekolah" className="w-full h-full object-contain" />
              ) : (
                <span className="font-black text-red-700 leading-none" style={{ fontSize: '4.6pt' }}>
                  SD
                </span>
              )}
            </div>

            <div className="flex-1 min-w-0 flex flex-col items-center justify-center" style={{ marginTop: '-0.5mm' }}>
              <div
                className="font-black uppercase text-amber-200 leading-none"
                style={{ fontSize: '5.5pt', letterSpacing: '0.07em' }}
              >
                KARTU PELAJAR
              </div>
              <div
                className="mx-auto"
                style={{
                  width: '12mm',
                  height: '0.3mm',
                  marginTop: '0.45mm',
                  backgroundColor: 'rgba(253, 230, 138, 0.75)',
                  borderRadius: '99px',
                }}
              />
            </div>

            <div
              className="shrink-0 flex flex-col items-center justify-center font-black uppercase text-white"
              style={{
                backgroundColor: '#1E293B',
                border: '0.35mm solid #D97706',
                borderRadius: '1.2mm',
                padding: '0.4mm 1.35mm',
                lineHeight: 1.02,
              }}
            >
              <span style={{ fontSize: '3.6pt', color: '#FDE68A', letterSpacing: '0.05em' }}>
                SERBU
              </span>
              <span style={{ fontSize: '5.5pt', letterSpacing: '0.04em' }}>21</span>
            </div>
          </div>

          <div className="w-full leading-tight" style={{ marginTop: '0.35mm' }}>
            <div
              className="font-black uppercase text-white truncate"
              style={{ fontSize: '5.5pt', lineHeight: 1.06 }}
            >
              {getDisplaySchoolName(profile)}
            </div>
            <div
              className="font-semibold text-red-100 truncate"
              style={{ fontSize: '3.9pt', marginTop: '0.2mm', lineHeight: 1.05 }}
            >
              {getDisplayLocation(profile)}
            </div>
          </div>
        </div>

        {/* Body Portrait + Watermark Logo */}
        <div
          className="flex-1 min-h-0 relative flex flex-col items-center justify-between overflow-hidden"
          style={{
            padding: '1.6mm 2.6mm 1.2mm',
            gap: '1.1mm',
            boxSizing: 'border-box',
          }}
        >
          {logoSrc && (
            <img
              src={logoSrc}
              alt=""
              aria-hidden="true"
              style={{
                position: 'absolute',
                left: '50%',
                top: '50%',
                transform: 'translate(-50%, -50%)',
                width: '32mm',
                height: '32mm',
                objectFit: 'contain',
                opacity: 0.055,
                pointerEvents: 'none',
                zIndex: 0,
              }}
            />
          )}

          {/* Top Pills */}
          <div className="w-full flex items-center justify-between gap-1 relative z-10 shrink-0">
            <span
              className="font-black uppercase truncate"
              style={{
                fontSize: '4.4pt',
                backgroundColor: '#FEF3C7',
                color: '#92400E',
                border: '0.25mm solid #D97706',
                borderRadius: '99px',
                padding: '0.3mm 1.4mm',
                lineHeight: 1.1,
              }}
            >
              {formatAcademicYearBadge(activeYear)}
            </span>
            <span
              className="font-black uppercase shrink-0"
              style={{
                fontSize: '4.2pt',
                backgroundColor: statusLabel === 'MURID AKTIF' ? '#DCFCE7' : '#FEE2E2',
                color: statusLabel === 'MURID AKTIF' ? '#166534' : '#991B1B',
                borderRadius: '99px',
                padding: '0.3mm 1.25mm',
                lineHeight: 1.1,
              }}
            >
              {statusLabel}
            </span>
          </div>

          {/* Foto Tengah 22.8mm x 28.5mm */}
          <div
            className="shrink-0 overflow-hidden bg-white relative z-10 flex items-center justify-center"
            style={{
              width: '22.8mm',
              height: '28.5mm',
              borderRadius: '1.8mm',
              border: '0.5mm solid #B91C1C',
              boxShadow: '0 0 0 0.3mm #F59E0B',
              boxSizing: 'border-box',
            }}
          >
            <img
              src={photoSrc}
              alt={student.nama}
              onError={() => setPhotoFailed(true)}
              className="w-full h-full"
              style={{
                objectFit: photoFit,
                objectPosition: photoFit === 'cover' ? `50% ${photoPositionY}%` : 'center center',
              }}
            />
          </div>

          {/* Identitas Siswa Rapi di Bawah Foto */}
          <div className="w-full relative z-10 min-h-0 flex-1 flex flex-col justify-center overflow-hidden">
            <div
              className="font-black uppercase text-slate-900 text-center"
              style={{
                fontSize: '5.8pt',
                lineHeight: 1.12,
                display: '-webkit-box',
                WebkitLineClamp: 2,
                WebkitBoxOrient: 'vertical',
                overflow: 'hidden',
                marginBottom: '0.8mm',
              }}
            >
              {student.nama || '-'}
            </div>

            <div
              className="grid grid-cols-12 rounded-md"
              style={{
                gap: '0.4mm 0.6mm',
                fontSize: '4.4pt',
                lineHeight: 1.18,
                color: '#1E293B',
                backgroundColor: 'rgba(255,255,255,0.82)',
                border: '0.2mm solid #e2e8f0',
                padding: '0.9mm 1.4mm',
              }}
            >
              <div className="col-span-4 font-bold uppercase text-slate-500">NIS / NISN</div>
              <div className="col-span-8 font-mono font-extrabold text-slate-900 truncate">
                : {nisText} / {nisnText}
              </div>

              <div className="col-span-4 font-bold uppercase text-slate-500">KELAS</div>
              <div className="col-span-8 font-black text-red-800 truncate">
                : {student.kelas || '-'}
              </div>

              <div className="col-span-4 font-bold uppercase text-slate-500">TTL</div>
              <div className="col-span-8 font-bold text-slate-800 truncate">
                : {formatStudentTtl(student)}
              </div>

              <div className="col-span-4 font-bold uppercase text-slate-500">STATUS</div>
              <div className="col-span-8 font-extrabold text-emerald-800 truncate">
                : {statusLabel}
              </div>
            </div>
          </div>

          {/* Barcode Code128 Portrait — Terpisah & Serasi dengan Tema Kartu */}
          <div
            className="w-full relative z-10 flex items-center justify-center bg-white shrink-0 overflow-hidden"
            style={{
              height: '9.6mm',
              padding: '0.3mm 1.2mm',
              borderRadius: '1.3mm',
              border: '0.3mm solid rgba(185, 28, 28, 0.35)',
              borderLeft: '1.05mm solid #B91C1C',
              borderRight: '1.05mm solid #1E293B',
              boxShadow: 'inset 0 0 0 0.15mm rgba(217, 119, 6, 0.25)',
              boxSizing: 'border-box',
            }}
          >
            <Code128BarcodeSvg value={codeValue} maxHeightMm={8.3} barHeight={16} compact />
          </div>
        </div>

        {/* Footer Portrait */}
        <div
          className="text-center font-bold text-white shrink-0 truncate relative z-10 flex items-center justify-center"
          style={{
            background: 'linear-gradient(90deg, #1E293B 0%, #B91C1C 50%, #1E293B 100%)',
            height: '3.4mm',
            padding: '0 1.5mm',
            fontSize: '3.7pt',
            letterSpacing: '0.015em',
            boxSizing: 'border-box',
          }}
        >
          SERBU 21 • Berlaku selama menjadi siswa aktif
        </div>
      </div>
    );
  }

  return (
    <div
      className="cr80-card-item flex flex-col justify-between select-none"
      style={{
        ...CARD_BASE_STYLE,
        border: showCutLine ? '0.35mm dashed #94a3b8' : '0.3mm solid #cbd5e1',
      }}
    >
      {/* Header Merah SD */}
      <div
        className="flex items-start justify-between gap-1.5 text-white shrink-0 relative z-10"
        style={{
          background: 'linear-gradient(135deg, #B91C1C 0%, #DC2626 70%, #991B1B 100%)',
          padding: '0.55mm 2.5mm 1.9mm',
          height: '10.8mm',
          boxSizing: 'border-box',
          borderBottom: '0.55mm solid #D97706',
        }}
      >
        <div className="flex items-start gap-1.5 min-w-0 flex-1">
          {/* Logo Sekolah dalam Lingkaran Putih */}
          <div
            className="bg-white rounded-full flex items-center justify-center shrink-0 overflow-hidden shadow-xs"
            style={{
              width: '7.4mm',
              height: '7.4mm',
              border: '0.35mm solid #FDE68A',
              padding: '0.45mm',
              marginTop: '0.3mm',
            }}
          >
            {logoSrc ? (
              <img
                src={logoSrc}
                alt="Logo Sekolah"
                className="w-full h-full object-contain"
              />
            ) : (
              <span
                className="font-black text-red-700 leading-none"
                style={{ fontSize: '5.2pt' }}
              >
                SD
              </span>
            )}
          </div>

          <div
            className="min-w-0 flex-1 flex flex-col justify-start"
            style={{ lineHeight: 1.03, paddingTop: '0.1mm' }}
          >
            <div
              className="font-black uppercase tracking-wider text-amber-200 leading-none"
              style={{ fontSize: '5.6pt', letterSpacing: '0.07em' }}
            >
              KARTU PELAJAR
            </div>
            <div
              className="font-black uppercase text-white truncate"
              style={{ fontSize: '6.1pt', marginTop: '0.24mm', lineHeight: 1.04 }}
            >
              {getDisplaySchoolName(profile)}
            </div>
            <div
              className="font-semibold text-red-100 truncate"
              style={{ fontSize: '4.15pt', marginTop: '0.15mm', lineHeight: 1.03 }}
            >
              {getDisplayLocation(profile)}
            </div>
          </div>
        </div>

        {/* Badge Biru Tua SERBU 21 */}
        <div
          className="shrink-0 flex flex-col items-center justify-center font-black uppercase text-white"
          style={{
            backgroundColor: '#1E293B',
            border: '0.35mm solid #D97706',
            borderRadius: '1.2mm',
            padding: '0.55mm 1.45mm',
            marginTop: '0.4mm',
            lineHeight: 1.04,
          }}
        >
          <span style={{ fontSize: '3.9pt', color: '#FDE68A', letterSpacing: '0.05em' }}>
            SERBU
          </span>
          <span style={{ fontSize: '6.2pt', letterSpacing: '0.04em' }}>21</span>
        </div>
      </div>

      {/* Body Tengah + Watermark Logo Tipis */}
      <div
        className="flex-1 min-h-0 relative flex flex-col justify-between overflow-hidden"
        style={{
          padding: '1.4mm 2.5mm 1mm',
          gap: '1.2mm',
          boxSizing: 'border-box',
        }}
      >
        {logoSrc && (
          <img
            src={logoSrc}
            alt=""
            aria-hidden="true"
            style={{
              position: 'absolute',
              left: '50%',
              top: '38%',
              transform: 'translate(-50%, -50%)',
              width: '28mm',
              height: '28mm',
              objectFit: 'contain',
              opacity: 0.06,
              pointerEvents: 'none',
              zIndex: 0,
            }}
          />
        )}

        {/* Baris Foto + Biodata (area terkunci 25.4mm agar tidak pernah tertimpa barcode) */}
        <div
          className="flex items-start relative z-10 min-h-0 overflow-hidden shrink-0"
          style={{ gap: '2.4mm', height: '25.4mm' }}
        >
          {/* Foto Siswa 19.6mm x 25.2mm — Terkoneksi dengan Data Siswa & Face ID */}
          <div
            className="shrink-0 overflow-hidden bg-white relative flex items-center justify-center"
            style={{
              width: '19.6mm',
              height: '25mm',
              borderRadius: '1.5mm',
              border: '0.45mm solid #B91C1C',
              boxShadow: '0 0 0 0.25mm #F59E0B',
              boxSizing: 'border-box',
            }}
          >
            <img
              src={photoSrc}
              alt={student.nama}
              onError={() => setPhotoFailed(true)}
              className="w-full h-full"
              style={{
                objectFit: photoFit,
                objectPosition: photoFit === 'cover' ? `50% ${photoPositionY}%` : 'center center',
              }}
            />
          </div>

          {/* Kolom Biodata */}
          <div
            className="min-w-0 flex-1 flex flex-col justify-start overflow-hidden"
            style={{ height: '25.2mm', gap: '0.65mm' }}
          >
            {/* Top Pills: TA Emas + Status */}
            <div className="flex items-center justify-between gap-1 shrink-0">
              <span
                className="font-black uppercase truncate"
                style={{
                  fontSize: '4.5pt',
                  backgroundColor: '#FEF3C7',
                  color: '#92400E',
                  border: '0.25mm solid #D97706',
                  borderRadius: '99px',
                  padding: '0.3mm 1.4mm',
                  lineHeight: 1.1,
                }}
              >
                {formatAcademicYearBadge(activeYear)}
              </span>
              <span
                className="font-black uppercase shrink-0"
                style={{
                  fontSize: '4.3pt',
                  backgroundColor: statusLabel === 'MURID AKTIF' ? '#DCFCE7' : '#FEE2E2',
                  color: statusLabel === 'MURID AKTIF' ? '#166534' : '#991B1B',
                  borderRadius: '99px',
                  padding: '0.3mm 1.25mm',
                  lineHeight: 1.1,
                }}
              >
                {statusLabel}
              </span>
            </div>

            {/* Tabel Biodata Rapi */}
            <div
              className="flex flex-col min-h-0 overflow-hidden"
              style={{
                gap: '0.5mm',
                color: '#1E293B',
                fontSize: '5.1pt',
                lineHeight: 1.14,
              }}
            >
              <div className="shrink-0">
                <div
                  className="font-bold uppercase text-red-700"
                  style={{ fontSize: '3.9pt', letterSpacing: '0.04em', lineHeight: 1 }}
                >
                  NAMA
                </div>
                <div
                  className="font-black uppercase text-slate-900"
                  style={{
                    fontSize: '5.9pt',
                    lineHeight: 1.1,
                    display: '-webkit-box',
                    WebkitLineClamp: 2,
                    WebkitBoxOrient: 'vertical',
                    overflow: 'hidden',
                  }}
                >
                  {student.nama || '-'}
                </div>
              </div>

              <div className="grid grid-cols-12 shrink-0" style={{ gap: '0.45mm 0.8mm' }}>
                <div className="col-span-4 font-bold uppercase text-slate-500" style={{ fontSize: '4.4pt' }}>
                  NIS / NISN
                </div>
                <div className="col-span-8 font-mono font-extrabold text-slate-900 truncate" style={{ fontSize: '4.75pt' }}>
                  : {nisText} / {nisnText}
                </div>

                <div className="col-span-4 font-bold uppercase text-slate-500" style={{ fontSize: '4.4pt' }}>
                  KELAS
                </div>
                <div className="col-span-8 font-black text-red-800 truncate" style={{ fontSize: '4.85pt' }}>
                  : {student.kelas || '-'}
                </div>

                <div className="col-span-4 font-bold uppercase text-slate-500" style={{ fontSize: '4.4pt' }}>
                  TTL
                </div>
                <div className="col-span-8 font-bold text-slate-800 truncate" style={{ fontSize: '4.55pt' }}>
                  : {formatStudentTtl(student)}
                </div>

                <div className="col-span-4 font-bold uppercase text-slate-500" style={{ fontSize: '4.4pt' }}>
                  STATUS
                </div>
                <div className="col-span-8 font-extrabold text-emerald-800 truncate" style={{ fontSize: '4.55pt' }}>
                  : {statusLabel}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Barcode Code128 di Sisi Depan — Terpisah Rapi & Serasi dengan Palet Kartu */}
        <div
          className="relative z-10 flex items-center justify-center bg-white shrink-0 overflow-hidden"
          style={{
            height: '9.8mm',
            padding: '0.35mm 1.6mm',
            borderRadius: '1.3mm',
            border: '0.3mm solid rgba(185, 28, 28, 0.35)',
            borderLeft: '1.15mm solid #B91C1C',
            borderRight: '1.15mm solid #1E293B',
            boxShadow: 'inset 0 0 0 0.15mm rgba(217, 119, 6, 0.25)',
            boxSizing: 'border-box',
          }}
        >
          <Code128BarcodeSvg value={codeValue} />
        </div>
      </div>

      {/* Footer */}
      <div
        className="text-center font-bold text-white shrink-0 truncate relative z-10 flex items-center justify-center"
        style={{
          background: 'linear-gradient(90deg, #1E293B 0%, #B91C1C 50%, #1E293B 100%)',
          height: '3.4mm',
          padding: '0 2mm',
          fontSize: '4pt',
          letterSpacing: '0.02em',
          boxSizing: 'border-box',
        }}
      >
        Sistem Edukasi, Rapor &amp; Basis Data Utama 21 • Berlaku selama menjadi siswa aktif
      </div>
    </div>
  );
};

export const StudentCardBack: React.FC<StudentCardSideProps> = ({
  student,
  profile,
  assets,
  showCutLine = true,
  orientation = 'landscape',
  templateStyle = 'nisn',
}) => {
  const logoSrc = assets.logoUrl || profile.logoSekolahUrl || '';
  const codeValue = useMemo(() => getStudentCardCodeValue(student), [student]);
  const headmasterName = (assets.headmasterName || profile.kepalaSekolah?.nama || 'Darti Isyanti, M.Pd.').trim();
  const headmasterNip = (assets.headmasterNip ?? profile.kepalaSekolah?.nip ?? '').trim();

  const isNisn = templateStyle === 'nisn';
  const headerGrad = isNisn
    ? 'linear-gradient(145deg, #0C4A6E 0%, #0284C7 68%, #0369A1 100%)'
    : 'linear-gradient(155deg, #1E293B 0%, #991B1B 65%, #B91C1C 100%)';
  const headerBorderColor = isNisn ? '#7DD3FC' : '#D97706';
  const accentPrimary = isNisn ? '#0284C7' : '#B91C1C';
  const accentTextClass = isNisn ? 'text-sky-800' : 'text-red-800';
  const footerBg = isNisn ? '#0C4A6E' : '#1E293B';
  const footerBorder = isNisn ? '#38BDF8' : '#B91C1C';
  const cardBg = isNisn ? 'linear-gradient(180deg, #F0F9FF 0%, #FFFFFF 35%, #FFFFFF 86%, #E0F2FE 100%)' : '#FFFDF9';

  if (orientation === 'portrait') {
    return (
      <div
        className="cr80-card-item flex flex-col justify-between select-none"
        style={{
          ...CARD_PORTRAIT_STYLE,
          background: cardBg,
          border: showCutLine ? '0.35mm dashed #94a3b8' : '0.3mm solid #cbd5e1',
        }}
      >
        {/* Header Portrait */}
        <div
          className="text-white shrink-0 relative z-10 text-center flex flex-col items-center justify-start"
          style={{
            background: headerGrad,
            padding: '1.1mm 2.2mm 2.1mm',
            height: '10.6mm',
            boxSizing: 'border-box',
            borderBottom: `0.6mm solid ${headerBorderColor}`,
          }}
        >
          <div
            className="font-black uppercase tracking-wider leading-tight"
            style={{ fontSize: '5pt' }}
          >
            IDENTITAS DIGITAL &amp; TATA TERTIB
          </div>
          <div
            className="font-extrabold uppercase leading-none truncate w-full"
            style={{
              fontSize: '4pt',
              marginTop: '0.45mm',
              letterSpacing: '0.05em',
              color: isNisn ? '#E0F2FE' : '#FDE68A',
            }}
          >
            {isNisn ? 'KARTU NISN • SERBU 21' : 'SERBU 21'} • {getDisplaySchoolName(profile)}
          </div>
        </div>

        {/* Body Portrait + Watermark */}
        <div
          className="flex-1 min-h-0 relative flex flex-col items-center justify-between overflow-hidden"
          style={{
            padding: '2.2mm 3mm 1.6mm',
            gap: '1.8mm',
            boxSizing: 'border-box',
          }}
        >
          {logoSrc && (
            <img
              src={logoSrc}
              alt=""
              aria-hidden="true"
              style={{
                position: 'absolute',
                left: '50%',
                top: '50%',
                transform: 'translate(-50%, -50%)',
                width: '30mm',
                height: '30mm',
                objectFit: 'contain',
                opacity: 0.055,
                pointerEvents: 'none',
                zIndex: 0,
              }}
            />
          )}

          {/* QR Code Tengah (tanpa barcode di sisi belakang) */}
          <div
            className="relative z-10 flex flex-col items-center justify-center shrink-0 bg-white"
            style={{
              width: '31mm',
              borderRadius: '1.8mm',
              border: `0.35mm solid ${isNisn ? 'rgba(2, 132, 199, 0.4)' : 'rgba(185, 28, 28, 0.4)'}`,
              borderTop: `1mm solid ${accentPrimary}`,
              boxShadow: `inset 0 0 0 0.15mm ${isNisn ? 'rgba(56, 189, 248, 0.25)' : 'rgba(217, 119, 6, 0.25)'}`,
              padding: '1.4mm 1.2mm 1.1mm',
              boxSizing: 'border-box',
            }}
          >
            <StudentQrImage value={codeValue} sizeMm={24.5} />
            <div
              className={`text-center font-black uppercase ${accentTextClass} leading-tight`}
              style={{ fontSize: '3.9pt', marginTop: '0.9mm', letterSpacing: '0.02em' }}
            >
              PINDAI UNTUK ABSENSI &amp; CBT (SERBU 21)
            </div>
            <div
              className="text-center font-mono font-bold text-slate-600 truncate w-full"
              style={{ fontSize: '4.1pt', marginTop: '0.3mm' }}
            >
              {codeValue}
            </div>
          </div>

          {/* 3 Tata Tertib Kartu */}
          <div className="w-full relative z-10">
            <div
              className={`font-black uppercase ${accentTextClass} flex items-center gap-1`}
              style={{ fontSize: '4.6pt', marginBottom: '0.7mm', letterSpacing: '0.03em' }}
            >
              <span
                style={{
                  display: 'inline-block',
                  width: '1.2mm',
                  height: '1.2mm',
                  borderRadius: '99px',
                  backgroundColor: isNisn ? '#0284C7' : '#D97706',
                }}
              />
              Ketentuan Penggunaan Kartu:
            </div>
            <ol
              className="font-semibold text-slate-800 m-0"
              style={{
                paddingLeft: '2.8mm',
                fontSize: '4.4pt',
                lineHeight: 1.32,
                listStyleType: 'decimal',
              }}
            >
              <li style={{ marginBottom: '0.45mm' }}>
                Wajib dibawa selama berada di lingkungan {profile.name || 'sekolah'}.
              </li>
              <li style={{ marginBottom: '0.45mm' }}>
                Digunakan untuk absensi harian, ujian CBT/TKA, &amp; layanan sekolah.
              </li>
              <li>
                Dilarang meminjamkan/merusak kartu; lapor wali kelas jika hilang.
              </li>
            </ol>
          </div>

          {/* Blok TTD & Stempel Kepala Sekolah */}
          <div className="w-full relative z-10 flex flex-col items-center">
            <div className="font-semibold text-slate-700 text-center leading-tight" style={{ fontSize: '4.5pt' }}>
              {profile.kota ? `${profile.kota}, ` : ''}Kepala Sekolah,
            </div>

            <div
              className="relative flex items-center justify-center"
              style={{
                width: '38mm',
                height: '11.5mm',
                marginTop: '0.25mm',
                marginBottom: '0.2mm',
              }}
            >
              {assets.signatureUrl && (
                <img
                  src={assets.signatureUrl}
                  alt="TTD Kepala Sekolah"
                  style={{
                    maxWidth: '33mm',
                    maxHeight: '10.8mm',
                    objectFit: 'contain',
                    mixBlendMode: 'multiply',
                    position: 'relative',
                    zIndex: 1,
                  }}
                />
              )}
              {assets.stampUrl && (
                <img
                  src={assets.stampUrl}
                  alt="Stempel Sekolah"
                  style={{
                    width: '12.5mm',
                    height: '12.5mm',
                    objectFit: 'contain',
                    position: 'absolute',
                    left: '50%',
                    top: '50%',
                    transform: `translate(calc(-50% + ${assets.stampOffsetX * 0.26}mm), calc(-50% + ${assets.stampOffsetY * 0.26}mm)) scale(${assets.stampSize / 100})`,
                    opacity: assets.stampOpacity / 100,
                    mixBlendMode: 'multiply',
                    pointerEvents: 'none',
                    zIndex: 2,
                  }}
                />
              )}
            </div>

            <div className="text-center w-full">
              <div
                className="font-black text-slate-900 underline leading-tight truncate"
                style={{ fontSize: '4.9pt' }}
              >
                {headmasterName}
              </div>
              <div
                className="font-bold text-slate-600 leading-tight"
                style={{ fontSize: '4.2pt', marginTop: '0.15mm' }}
              >
                NIP. {headmasterNip || '-'}
              </div>
            </div>
          </div>
        </div>

        {/* Footer Alamat Portrait */}
        <div
          className="text-center font-semibold shrink-0 truncate relative z-10 flex items-center justify-center"
          style={{
            backgroundColor: footerBg,
            color: isNisn ? '#E0F2FE' : '#FEF3C7',
            height: '3.8mm',
            padding: '0 1.8mm',
            fontSize: '3.7pt',
            borderTop: `0.4mm solid ${footerBorder}`,
            boxSizing: 'border-box',
          }}
        >
          {profile.npsn ? `NPSN ${profile.npsn}` : 'NPSN 20100673'} • {profile.kota || 'Jakarta Utara'}
        </div>
      </div>
    );
  }

  return (
    <div
      className="cr80-card-item flex flex-col justify-between select-none"
      style={{
        ...CARD_BASE_STYLE,
        background: cardBg,
        border: showCutLine ? '0.35mm dashed #94a3b8' : '0.3mm solid #cbd5e1',
      }}
    >
      {/* Header Sisi Belakang */}
      <div
        className="flex items-start justify-between text-white shrink-0 relative z-10"
        style={{
          background: headerGrad,
          padding: '1.1mm 2.6mm 1.85mm',
          borderBottom: `0.6mm solid ${headerBorderColor}`,
        }}
      >
        <div className="font-black uppercase tracking-wider leading-none" style={{ fontSize: '5.7pt' }}>
          IDENTITAS DIGITAL &amp; TATA TERTIB
        </div>
        <div
          className="font-extrabold uppercase leading-none"
          style={{ fontSize: '4.6pt', color: isNisn ? '#E0F2FE' : '#FDE68A' }}
        >
          {isNisn ? 'KARTU NISN • SERBU 21' : 'SERBU 21'}
        </div>
      </div>

      {/* Body Tengah + Watermark Logo */}
      <div
        className="flex-1 min-h-0 relative flex items-stretch justify-between"
        style={{ padding: '2mm 2.6mm 1.5mm', gap: '2.5mm' }}
      >
        {logoSrc && (
          <img
            src={logoSrc}
            alt=""
            aria-hidden="true"
            style={{
              position: 'absolute',
              left: '50%',
              top: '50%',
              transform: 'translate(-50%, -50%)',
              width: '28mm',
              height: '28mm',
              objectFit: 'contain',
              opacity: 0.055,
              pointerEvents: 'none',
              zIndex: 0,
            }}
          />
        )}

        {/* Kolom Kiri: QR Code (TANPA barcode di sisi belakang) */}
        <div
          className="relative z-10 flex flex-col items-center justify-center shrink-0 bg-white"
          style={{
            width: '26.5mm',
            borderRadius: '1.6mm',
            border: `0.35mm solid ${isNisn ? 'rgba(2, 132, 199, 0.4)' : 'rgba(185, 28, 28, 0.4)'}`,
            borderTop: `1mm solid ${accentPrimary}`,
            boxShadow: `inset 0 0 0 0.15mm ${isNisn ? 'rgba(56, 189, 248, 0.25)' : 'rgba(217, 119, 6, 0.25)'}`,
            padding: '1.1mm 1mm',
            boxSizing: 'border-box',
          }}
        >
          <StudentQrImage value={codeValue} />
          <div
            className={`text-center font-black uppercase ${accentTextClass} leading-tight`}
            style={{ fontSize: '4pt', marginTop: '0.9mm', letterSpacing: '0.02em' }}
          >
            PINDAI UNTUK ABSENSI &amp; CBT (SERBU 21)
          </div>
          <div
            className="text-center font-mono font-bold text-slate-600 truncate w-full"
            style={{ fontSize: '4.2pt', marginTop: '0.4mm' }}
          >
            {codeValue}
          </div>
        </div>

        {/* Kolom Kanan: 3 Tata Tertib + TTD & Stempel Kepala Sekolah */}
        <div className="relative z-10 flex-1 min-w-0 flex flex-col justify-between">
          <div>
            <div
              className={`font-black uppercase ${accentTextClass} flex items-center gap-1`}
              style={{ fontSize: '4.9pt', marginBottom: '0.8mm', letterSpacing: '0.03em' }}
            >
              <span
                style={{
                  display: 'inline-block',
                  width: '1.3mm',
                  height: '1.3mm',
                  borderRadius: '99px',
                  backgroundColor: isNisn ? '#0284C7' : '#D97706',
                }}
              />
              Ketentuan Penggunaan Kartu:
            </div>
            <ol
              className="font-semibold text-slate-800 m-0"
              style={{
                paddingLeft: '2.8mm',
                fontSize: '4.65pt',
                lineHeight: 1.32,
                listStyleType: 'decimal',
              }}
            >
              <li style={{ marginBottom: '0.5mm' }}>
                Wajib dibawa selama berada di lingkungan {profile.name || 'sekolah'}.
              </li>
              <li style={{ marginBottom: '0.5mm' }}>
                Digunakan untuk absensi harian, ujian CBT/TKA, &amp; layanan sekolah.
              </li>
              <li>
                Dilarang meminjamkan/merusak kartu; lapor wali kelas jika hilang.
              </li>
            </ol>
          </div>

          {/* Blok Tanda Tangan + Stempel Overlay Kepala Sekolah */}
          <div className="flex flex-col items-end" style={{ marginTop: '0.8mm' }}>
            <div
              className="font-semibold text-slate-700 text-right leading-tight"
              style={{ fontSize: '4.6pt', width: '38mm' }}
            >
              {profile.kota ? `${profile.kota}, ` : ''}Kepala Sekolah,
            </div>

            {/* Area TTD & Stempel */}
            <div
              className="relative flex items-center justify-center"
              style={{
                width: '38mm',
                height: '11.5mm',
                marginTop: '0.3mm',
                marginBottom: '0.2mm',
              }}
            >
              {assets.signatureUrl && (
                <img
                  src={assets.signatureUrl}
                  alt="TTD Kepala Sekolah"
                  style={{
                    maxWidth: '34mm',
                    maxHeight: '11mm',
                    objectFit: 'contain',
                    mixBlendMode: 'multiply',
                    position: 'relative',
                    zIndex: 1,
                  }}
                />
              )}

              {assets.stampUrl && (
                <img
                  src={assets.stampUrl}
                  alt="Stempel Sekolah"
                  style={{
                    width: '12.5mm',
                    height: '12.5mm',
                    objectFit: 'contain',
                    position: 'absolute',
                    left: '50%',
                    top: '50%',
                    transform: `translate(calc(-50% + ${assets.stampOffsetX * 0.26}mm), calc(-50% + ${assets.stampOffsetY * 0.26}mm)) scale(${assets.stampSize / 100})`,
                    opacity: assets.stampOpacity / 100,
                    mixBlendMode: 'multiply',
                    pointerEvents: 'none',
                    zIndex: 2,
                  }}
                />
              )}
            </div>

            <div className="text-right" style={{ width: '44mm' }}>
              <div
                className="font-black text-slate-900 underline leading-tight truncate"
                style={{ fontSize: '5pt' }}
              >
                {headmasterName}
              </div>
              <div
                className="font-bold text-slate-600 leading-tight"
                style={{ fontSize: '4.3pt', marginTop: '0.2mm' }}
              >
                NIP. {headmasterNip || '-'}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Footer Alamat */}
      <div
        className="text-center font-semibold shrink-0 truncate relative z-10"
        style={{
          backgroundColor: footerBg,
          color: isNisn ? '#E0F2FE' : '#FEF3C7',
          padding: '0.8mm 2mm',
          fontSize: '4.1pt',
          borderTop: `0.4mm solid ${footerBorder}`,
        }}
      >
        {profile.alamat ? `${profile.alamat} • ` : ''}
        {profile.npsn ? `NPSN ${profile.npsn}` : 'NPSN 20100673'} • {profile.kota || 'Jakarta Utara'}
      </div>
    </div>
  );
};
