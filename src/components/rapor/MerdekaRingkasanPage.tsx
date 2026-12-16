import React from 'react';
import { SchoolProfile } from '../../types';
import { RaporPaperSheet } from '../RaporPaperSheet';
import { RaporWatermarkMode } from '../../utils/raporWatermark';
import {
  MerdekaRaporStudentModel,
  MerdekaSubjectEntry,
  getMerdekaCategoryColors,
} from '../../utils/merdekaRaporBuilder';
import { MerdekaRunningFooter, MerdekaRunningHeader } from './MerdekaRunningFrame';

interface SpiderChart3DProps {
  subjects: MerdekaSubjectEntry[];
  studentId: string;
}

const SpiderChart3D: React.FC<SpiderChart3DProps> = ({ subjects, studentId }) => {
  const count = subjects.length;
  if (count === 0) {
    return (
      <div className="flex-1 flex items-center justify-center text-[7pt] text-slate-400 italic py-10">
        Belum ada mata pelajaran untuk grafik.
      </div>
    );
  }

  const gradId = `spiderTopGrad_${studentId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const shadowId = `spiderBaseShadow_${studentId.replace(/[^a-zA-Z0-9_-]/g, '')}`;

  const cx = 175;
  const cy = 142;
  const rx = 92;
  const ry = 68;
  const dz = 13; // 3D depth extrusion along +Y

  const angleFor = (idx: number) => -Math.PI / 2 + (2 * Math.PI * idx) / count;

  const pointAt = (idx: number, pct: number, yOffset = 0) => {
    const r = Math.max(0, Math.min(100, pct)) / 100;
    const angle = angleFor(idx);
    return {
      x: cx + rx * r * Math.cos(angle),
      y: cy + ry * r * Math.sin(angle) + yOffset,
      angle,
    };
  };

  const toPolyPoints = (pts: Array<{ x: number; y: number }>) =>
    pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');

  const rings = [25, 50, 75, 100];

  const topVertices = subjects.map((sub, idx) => {
    const val = sub.nilaiAkhir !== null ? sub.nilaiAkhir : 0;
    return pointAt(idx, val, 0);
  });

  const bottomVertices = subjects.map((sub, idx) => {
    const val = sub.nilaiAkhir !== null ? sub.nilaiAkhir : 0;
    return pointAt(idx, val, dz);
  });

  const kktpVertices = subjects.map((sub, idx) => pointAt(idx, sub.kktp, 0));

  // Build 3D extruded side-wall facets, sorted back-to-front by average Y so front faces overlap cleanly
  const sideFacets = subjects.map((_, idx) => {
    const nextIdx = (idx + 1) % count;
    const t1 = topVertices[idx];
    const t2 = topVertices[nextIdx];
    const b1 = bottomVertices[idx];
    const b2 = bottomVertices[nextIdx];
    const avgY = (t1.y + t2.y) / 2;
    const midAngle = Math.atan2(
      (Math.sin(t1.angle) + Math.sin(t2.angle)) / 2,
      (Math.cos(t1.angle) + Math.cos(t2.angle)) / 2
    );
    // Light direction from top-left (-0.6, 0.8); front faces (sin > 0) brighter
    const frontness = (Math.sin(midAngle) + 1) / 2; // 0 (back) .. 1 (front)
    const fill = frontness > 0.55 ? '#2563EB' : frontness > 0.3 ? '#1D4ED8' : '#1E3A8A';
    const fillOpacity = 0.24 + frontness * 0.26;
    return {
      idx,
      avgY,
      points: `${t1.x.toFixed(1)},${t1.y.toFixed(1)} ${t2.x.toFixed(1)},${t2.y.toFixed(1)} ${b2.x.toFixed(1)},${b2.y.toFixed(1)} ${b1.x.toFixed(1)},${b1.y.toFixed(1)}`,
      fill,
      fillOpacity,
    };
  });
  sideFacets.sort((a, b) => a.avgY - b.avgY);

  const scoredSubjects = subjects.filter((s) => s.nilaiAkhir !== null);
  const avgScore =
    scoredSubjects.length > 0
      ? (
          scoredSubjects.reduce((acc, s) => acc + (s.nilaiAkhir ?? 0), 0) /
          scoredSubjects.length
        )
          .toFixed(1)
          .replace('.', ',')
      : '-';

  const countSB = subjects.filter((s) => s.kategoriCode === 'SB').length;
  const countB = subjects.filter((s) => s.kategoriCode === 'B').length;
  const countC = subjects.filter((s) => s.kategoriCode === 'C').length;
  const countPI = subjects.filter((s) => s.kategoriCode === 'PI').length;

  return (
    <div className="flex-1 flex flex-col justify-between">
      <div className="flex-1 flex items-center justify-center">
        <svg
          viewBox="0 0 350 282"
          className="w-full h-auto max-h-[252px] overflow-visible select-none"
          role="img"
          aria-label="Grafik Spider 3D Capaian Intrakurikuler"
        >
          <defs>
            <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#3B82F6" stopOpacity="0.52" />
              <stop offset="55%" stopColor="#0EA5E9" stopOpacity="0.42" />
              <stop offset="100%" stopColor="#10B981" stopOpacity="0.48" />
            </linearGradient>
            <linearGradient id={shadowId} x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#0F172A" stopOpacity="0.16" />
              <stop offset="100%" stopColor="#1E293B" stopOpacity="0.06" />
            </linearGradient>
          </defs>

          {/* 3D Base Web Platform (dropped by dz for isometric perspective) */}
          <polygon
            points={toPolyPoints(subjects.map((_, idx) => pointAt(idx, 100, dz)))}
            fill="#F1F5F9"
            fillOpacity="0.7"
            stroke="#CBD5E1"
            strokeWidth="0.9"
          />

          {/* Outer vertical pillar lines connecting top 100% web to 3D base edge */}
          {subjects.map((_, idx) => {
            const topEdge = pointAt(idx, 100, 0);
            const botEdge = pointAt(idx, 100, dz);
            return (
              <line
                key={`pillar_${idx}`}
                x1={topEdge.x}
                y1={topEdge.y}
                x2={botEdge.x}
                y2={botEdge.y}
                stroke="#94A3B8"
                strokeWidth="0.7"
                strokeOpacity="0.55"
              />
            );
          })}

          {/* Top Concentric Web Rings (25, 50, 75, 100) */}
          {rings.map((ring) => {
            const ringPts = subjects.map((_, idx) => pointAt(idx, ring, 0));
            return (
              <polygon
                key={`ring_${ring}`}
                points={toPolyPoints(ringPts)}
                fill={ring === 100 ? '#FFFFFF' : 'none'}
                fillOpacity={ring === 100 ? 0.85 : 0}
                stroke={ring === 75 ? '#64748B' : '#CBD5E1'}
                strokeWidth={ring === 100 ? '1.15' : '0.8'}
                strokeDasharray={ring === 75 ? '3 2.5' : undefined}
              />
            );
          })}

          {/* Spokes */}
          {subjects.map((_, idx) => {
            const outer = pointAt(idx, 100, 0);
            return (
              <line
                key={`spoke_${idx}`}
                x1={cx}
                y1={cy}
                x2={outer.x}
                y2={outer.y}
                stroke="#CBD5E1"
                strokeWidth="0.8"
              />
            );
          })}

          {/* Scale labels along top spoke */}
          {rings.map((ring) => {
            const pt = pointAt(0, ring, 0);
            return (
              <text
                key={`tick_${ring}`}
                x={pt.x + 3.5}
                y={pt.y + 3}
                fontSize="6.8"
                fontWeight="700"
                fill="#64748B"
                className="tabular-nums"
              >
                {ring}
              </text>
            );
          })}

          {/* 3D Soft Ground Drop Shadow beneath the extruded chart */}
          <polygon
            points={toPolyPoints(
              subjects.map((sub, idx) => pointAt(idx, sub.nilaiAkhir ?? 0, dz + 4))
            )}
            fill={`url(#${shadowId})`}
          />

          {/* Bottom Polygon Outline */}
          <polygon
            points={toPolyPoints(bottomVertices)}
            fill="#1E3A8A"
            fillOpacity="0.16"
            stroke="#1E3A8A"
            strokeWidth="0.9"
            strokeOpacity="0.45"
          />

          {/* 3D Extruded Side Walls */}
          {sideFacets.map((facet) => (
            <polygon
              key={`wall_${facet.idx}`}
              points={facet.points}
              fill={facet.fill}
              fillOpacity={facet.fillOpacity}
              stroke="#1E40AF"
              strokeWidth="0.65"
              strokeOpacity="0.42"
            />
          ))}

          {/* Reference KKTP Polygon (subtle dashed amber threshold) */}
          <polygon
            points={toPolyPoints(kktpVertices)}
            fill="none"
            stroke="#D97706"
            strokeWidth="1"
            strokeDasharray="2.5 2"
            strokeOpacity="0.7"
          />

          {/* Top Surface Data Polygon */}
          <polygon
            points={toPolyPoints(topVertices)}
            fill={`url(#${gradId})`}
            stroke="#1D4ED8"
            strokeWidth="1.75"
            strokeLinejoin="round"
          />

          {/* Glossy Vertex Nodes Colored by Subject KKTP Category */}
          {subjects.map((sub, idx) => {
            const pt = topVertices[idx];
            const c = getMerdekaCategoryColors(sub.kategoriCode);
            const nodeFill = sub.nilaiAkhir !== null ? c.bar : '#94A3B8';
            return (
              <g key={`node_${sub.id}`}>
                <circle
                  cx={pt.x}
                  cy={pt.y + 1.5}
                  r="4"
                  fill="#0F172A"
                  fillOpacity="0.2"
                />
                <circle
                  cx={pt.x}
                  cy={pt.y}
                  r="4"
                  fill={nodeFill}
                  stroke="#FFFFFF"
                  strokeWidth="1.25"
                />
                <circle
                  cx={pt.x - 1.1}
                  cy={pt.y - 1.1}
                  r="1.15"
                  fill="#FFFFFF"
                  fillOpacity="0.75"
                />
              </g>
            );
          })}

          {/* Outer Axis Subject + Score Labels */}
          {subjects.map((sub, idx) => {
            const angle = angleFor(idx);
            const cos = Math.cos(angle);
            const sin = Math.sin(angle);
            const labelDistX = rx + 20;
            const labelDistY = ry + 18;
            const lx = cx + labelDistX * cos;
            const ly = cy + labelDistY * sin + (sin > 0.2 ? dz * 0.45 : 0);

            const anchor: 'start' | 'middle' | 'end' =
              Math.abs(cos) < 0.22 ? 'middle' : cos > 0 ? 'start' : 'end';

            const c = getMerdekaCategoryColors(sub.kategoriCode);
            const scoreStr = sub.nilaiAkhir !== null ? String(sub.nilaiAkhir) : '-';
            const scoreFill = sub.nilaiAkhir !== null ? c.text : '#94A3B8';

            return (
              <g key={`lbl_${sub.id}`}>
                <text
                  x={lx}
                  y={ly - 2}
                  textAnchor={anchor}
                  fontSize="7.6"
                  fontWeight="700"
                  fill="#1E293B"
                >
                  {sub.radarLabel}
                </text>
                <text
                  x={lx}
                  y={ly + 7.5}
                  textAnchor={anchor}
                  fontSize="7.8"
                  fontWeight="800"
                  fill={scoreFill}
                  className="tabular-nums"
                >
                  {scoreStr}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {/* Compact Chart Summary Footer */}
      <div className="pt-1.5 mt-1 border-t border-slate-200 space-y-1">
        <div className="flex items-center justify-between text-[6.8pt]">
          <span className="inline-flex items-center gap-1.5 text-slate-600 font-semibold">
            <span className="w-3 border-t border-dashed border-amber-600 inline-block" />
            Batas KKTP mapel
          </span>
          <span className="font-bold text-slate-900 tabular-nums">
            Rerata Nilai: {avgScore}
          </span>
        </div>
        <div className="grid grid-cols-4 gap-1 text-[6.2pt] font-bold text-center tabular-nums">
          <div className="rounded px-1 py-0.5 bg-emerald-50 text-emerald-800 border border-emerald-200">
            SB: {countSB}
          </div>
          <div className="rounded px-1 py-0.5 bg-blue-50 text-blue-800 border border-blue-200">
            B: {countB}
          </div>
          <div className="rounded px-1 py-0.5 bg-amber-50 text-amber-800 border border-amber-200">
            C: {countC}
          </div>
          <div className="rounded px-1 py-0.5 bg-rose-50 text-rose-800 border border-rose-200">
            PI: {countPI}
          </div>
        </div>
      </div>
    </div>
  );
};

interface Props {
  model: MerdekaRaporStudentModel;
  profile: SchoolProfile;
  paperSize: 'A4' | 'F4';
  watermarkMode: RaporWatermarkMode;
  watermarkUrl?: string;
  pageNumber: number;
  totalPages: number;
  pageBreakAfter?: boolean;
}

export const MerdekaRingkasanPage: React.FC<Props> = ({
  model,
  profile,
  paperSize,
  watermarkMode,
  watermarkUrl,
  pageNumber,
  totalPages,
  pageBreakAfter = false,
}) => {
  const maxTpCols = Math.max(
    4,
    ...model.subjects.map((s) => s.tps.length)
  );
  const tpHeaders = Array.from({ length: maxTpCols }, (_, i) => `TP ${i + 1}`);

  const maxEffectiveMonthDays = Math.max(
    22,
    ...model.monthlyAttendance.map((m) => m.hariEfektif)
  );

  return (
    <RaporPaperSheet
      paperSize={paperSize}
      watermarkMode={watermarkMode}
      watermarkUrl={watermarkUrl}
      pageBreakAfter={pageBreakAfter}
    >
      <MerdekaRunningHeader profile={profile} model={model} />

      {/* Header Ringkasan */}
      <div className="mb-2.5">
        <div className="text-[12.5pt] font-bold tracking-tight text-slate-900 uppercase leading-tight">
          RINGKASAN RAPOR
        </div>
        <div className="text-[8pt] font-semibold text-slate-600 mt-0.5">
          {(model.student.nama || '').toUpperCase()} &middot; NISN{' '}
          {model.student.nisn || '-'} &middot; Kelas {model.rombelShort} &middot;{' '}
          {model.semester} &middot; TA {model.academicYear}
          {model.isInklusi
            ? ` · PDBK (${model.jenisInklusi.split('(')[0].trim()})`
            : ''}
        </div>
      </div>

      {/* 4 KPI Cards */}
      <div className="grid grid-cols-4 gap-2 mb-2.5">
        <div className="border border-slate-300 rounded-lg px-2.5 py-2 bg-slate-50/70">
          <div className="text-[7pt] font-semibold text-slate-600 leading-tight">
            Mapel tuntas (Cukup ke atas)
          </div>
          <div className="text-[14pt] font-bold text-slate-900 tabular-nums mt-0.5 leading-none">
            {model.mapelTuntasCount}/{model.totalMapelCount}
          </div>
        </div>

        <div className="border border-slate-300 rounded-lg px-2.5 py-2 bg-slate-50/70">
          <div className="text-[7pt] font-semibold text-slate-600 leading-tight">
            TP esensial tercapai
          </div>
          <div className="text-[14pt] font-bold text-slate-900 tabular-nums mt-0.5 leading-none">
            {model.tpEsensialTercapaiCount}/{model.tpEsensialTotalCount}
          </div>
        </div>

        <div className="border border-slate-300 rounded-lg px-2.5 py-2 bg-slate-50/70">
          <div className="text-[7pt] font-semibold text-slate-600 leading-tight">
            Kehadiran semester
          </div>
          <div className="text-[14pt] font-bold text-slate-900 tabular-nums mt-0.5 leading-none">
            {model.attendanceTotals.persentaseFormatted}
          </div>
        </div>

        <div className="border border-slate-300 rounded-lg px-2.5 py-2 bg-slate-50/70">
          <div className="text-[7pt] font-semibold text-slate-600 leading-tight">
            Prestasi
          </div>
          <div className="text-[14pt] font-bold text-slate-900 tabular-nums mt-0.5 leading-none">
            {model.prestasiList.length}
          </div>
        </div>
      </div>

      {/* 2-Column Main Grid */}
      <div className="grid grid-cols-12 gap-2.5 mb-2.5">
        {/* Left: Capaian Intrakurikuler 3D Spider Chart */}
        <div className="col-span-5 border border-slate-300 rounded-lg p-2.5 bg-white/85 flex flex-col">
          <div className="flex items-center justify-between mb-1">
            <span className="text-[8.5pt] font-bold text-slate-900">
              Capaian intrakurikuler
            </span>
            <span className="text-[6.2pt] font-bold text-blue-700 bg-blue-50 border border-blue-200 rounded px-1.5 py-0.5">
              Spider 3D
            </span>
          </div>

          <SpiderChart3D subjects={model.subjects} studentId={model.student.id} />
        </div>

        {/* Right: Peta TP + Nilai Terbaik / Perlu Intervensi + Kokurikuler */}
        <div className="col-span-7 flex flex-col gap-2">
          {/* Peta capaian per TP */}
          <div className="border border-slate-300 rounded-lg p-2 bg-white/85">
            <div className="flex items-center justify-between mb-1">
              <span className="text-[8.5pt] font-bold text-slate-900">
                Peta capaian per TP
              </span>
              <span className="text-[6.5pt] text-slate-500">
                Kotak tebal = TP esensial (&#9733;)
              </span>
            </div>

            <div className="space-y-1">
              {/* Header row */}
              <div className="flex items-center gap-1 text-[6.5pt] font-bold text-slate-600 border-b border-slate-200 pb-0.5">
                <div className="w-28 shrink-0">Mata Pelajaran</div>
                <div
                  className="flex-1 grid gap-1 text-center"
                  style={{ gridTemplateColumns: `repeat(${maxTpCols}, minmax(0, 1fr))` }}
                >
                  {tpHeaders.map((h) => (
                    <div key={h}>{h}</div>
                  ))}
                </div>
              </div>

              {/* Rows */}
              {model.subjects.map((sub) => (
                <div key={sub.id} className="flex items-center gap-1">
                  <div className="w-28 shrink-0 text-[6.8pt] font-semibold text-slate-800 truncate">
                    {sub.shortName}
                  </div>
                  <div
                    className="flex-1 grid gap-1"
                    style={{ gridTemplateColumns: `repeat(${maxTpCols}, minmax(0, 1fr))` }}
                  >
                    {Array.from({ length: maxTpCols }, (_, idx) => {
                      const tp = sub.tps[idx];
                      if (!tp) {
                        return (
                          <div
                            key={idx}
                            className="h-4 rounded bg-slate-50 border border-slate-200/70"
                          />
                        );
                      }
                      const colors = getMerdekaCategoryColors(tp.kategoriCode);
                      return (
                        <div
                          key={idx}
                          className="h-4 rounded flex items-center justify-center text-[6.8pt] font-bold tabular-nums leading-none"
                          style={{
                            backgroundColor: colors.bg,
                            color: colors.text,
                            border: tp.isEsensial
                              ? '1.6px solid #0f172a'
                              : `1px solid ${colors.border}`,
                          }}
                          title={`${sub.shortName} ${tp.kode}${tp.isEsensial ? ' ★' : ''}: ${tp.score ?? '-'}`}
                        >
                          {tp.score !== null ? tp.score : '-'}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Middle Row: Nilai terbaik (Top 5) & Perlu intervensi */}
          <div className="grid grid-cols-2 gap-2">
            <div className="border border-slate-300 rounded-lg p-2 bg-white/85">
              <div className="text-[8pt] font-bold text-slate-900 mb-1">
                Nilai terbaik
              </div>
              {model.topBestTps.length === 0 ? (
                <p className="text-[6.8pt] text-slate-500 italic">
                  Belum ada nilai TP tercatat.
                </p>
              ) : (
                <div className="space-y-1">
                  {model.topBestTps.map((item, idx) => {
                    const c = getMerdekaCategoryColors(item.kategoriCode);
                    return (
                      <div
                        key={idx}
                        className="flex items-center justify-between gap-1 text-[6.8pt] border-b border-slate-100 last:border-b-0 pb-0.5 last:pb-0"
                      >
                        <div className="truncate text-slate-800">
                          <span className="font-bold">{item.subjectShortName}</span>{' '}
                          <span className="text-slate-500">&middot; {item.tpKode}</span>
                        </div>
                        <span
                          className="px-1.5 py-0.5 rounded font-bold tabular-nums shrink-0 leading-none"
                          style={{ backgroundColor: c.bg, color: c.text }}
                        >
                          {item.score}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="border border-slate-300 rounded-lg p-2 bg-white/85">
              <div className="text-[8pt] font-bold text-slate-900 mb-1">
                Perlu intervensi
              </div>
              {model.needInterventionTps.length === 0 ? (
                <div className="text-[7pt] text-emerald-800 bg-emerald-50 border border-emerald-200 rounded px-2 py-1.5 font-medium">
                  Tidak ada TP yang perlu intervensi.
                </div>
              ) : (
                <div className="space-y-1">
                  {model.needInterventionTps.slice(0, 5).map((item, idx) => (
                    <div
                      key={idx}
                      className="flex items-center justify-between gap-1 text-[6.8pt] border-b border-rose-100 last:border-b-0 pb-0.5 last:pb-0"
                    >
                      <div className="truncate text-slate-800">
                        <span className="font-bold">{item.subjectShortName}</span>{' '}
                        <span className="text-slate-500">&middot; {item.tpKode}</span>
                      </div>
                      <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-900 font-bold tabular-nums shrink-0 leading-none">
                        {item.score} (&lt;{item.kktp})
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Right Bottom: Capaian kokurikuler (dimensi profil lulusan) */}
          <div className="border border-slate-300 rounded-lg p-2 bg-white/85">
            <div className="text-[8pt] font-bold text-slate-900 mb-1">
              Capaian kokurikuler (dimensi profil lulusan)
            </div>
            <div className="space-y-1">
              <div className="grid grid-cols-12 text-[6.5pt] font-bold text-slate-600 border-b border-slate-200 pb-0.5">
                <div className="col-span-6">Dimensi</div>
                <div className="col-span-2 text-center">Berkembang</div>
                <div className="col-span-2 text-center">Cakap</div>
                <div className="col-span-2 text-center">Mahir</div>
              </div>
              {model.kokurikulerRows.map((dim) => (
                <div
                  key={dim.dimensionId}
                  className="grid grid-cols-12 items-center text-[6.8pt] py-0.5 border-b border-slate-100 last:border-b-0"
                >
                  <div className="col-span-6 font-semibold text-slate-800 truncate pr-1">
                    {dim.shortName}
                  </div>
                  {(['Berkembang', 'Cakap', 'Mahir'] as const).map((lvl) => {
                    const active = dim.level === lvl;
                    const dotColor =
                      lvl === 'Mahir'
                        ? '#10B981'
                        : lvl === 'Cakap'
                        ? '#3B82F6'
                        : '#F59E0B';
                    return (
                      <div key={lvl} className="col-span-2 flex justify-center">
                        {active ? (
                          <span
                            className="w-3.5 h-3.5 rounded-full flex items-center justify-center text-white text-[6.5pt] font-bold"
                            style={{ backgroundColor: dotColor }}
                          >
                            &#10003;
                          </span>
                        ) : (
                          <span className="w-2 h-2 rounded-full bg-slate-200" />
                        )}
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* 3-Column Bottom Grid */}
      <div className="grid grid-cols-3 gap-2.5 mb-2">
        {/* Kehadiran tiap bulan */}
        <div className="border border-slate-300 rounded-lg p-2 bg-white/85">
          <div className="flex items-center justify-between mb-1">
            <span className="text-[8pt] font-bold text-slate-900">
              Kehadiran tiap bulan
            </span>
            <span className="text-[7pt] font-bold text-blue-700 tabular-nums">
              {model.attendanceTotals.persentaseFormatted} hadir
            </span>
          </div>
          <div className="flex items-end justify-between gap-1 h-12 px-1 pt-1 border-b border-slate-200">
            {model.monthlyAttendance.map((m) => {
              const effH = Math.max(12, Math.round((m.hariEfektif / maxEffectiveMonthDays) * 100));
              const hadirH = Math.max(
                0,
                Math.round((m.hadir / Math.max(1, m.hariEfektif)) * effH)
              );
              return (
                <div
                  key={`${m.year}-${m.monthIndex}`}
                  className="flex-1 flex flex-col items-center justify-end h-full"
                >
                  <div
                    className="w-4 rounded-t bg-slate-200 relative overflow-hidden flex items-end"
                    style={{ height: `${effH}%` }}
                  >
                    <div
                      className="w-full bg-blue-600 rounded-t"
                      style={{ height: `${m.hariEfektif > 0 ? Math.round((m.hadir / m.hariEfektif) * 100) : 100}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
          <div className="flex justify-between text-[6.3pt] text-slate-600 mt-0.5 px-1">
            {model.monthlyAttendance.map((m) => (
              <span key={`${m.year}-${m.monthIndex}`} className="flex-1 text-center font-semibold">
                {m.label}
              </span>
            ))}
          </div>
          <div className="mt-1 text-[6.8pt] text-slate-700 font-semibold text-center tabular-nums">
            S {model.attendanceTotals.sakit} &middot; I {model.attendanceTotals.izin} &middot; A{' '}
            {model.attendanceTotals.alpa}
          </div>
        </div>

        {/* Ekstrakurikuler */}
        <div className="border border-slate-300 rounded-lg p-2 bg-white/85">
          <div className="text-[8pt] font-bold text-slate-900 mb-1">
            Ekstrakurikuler
          </div>
          {model.ekskulList.length === 0 ? (
            <p className="text-[6.8pt] text-slate-500 italic">
              Belum ada kegiatan ekstrakurikuler tercatat.
            </p>
          ) : (
            <div className="space-y-1">
              {model.ekskulList.slice(0, 4).map((ek, idx) => (
                <div
                  key={idx}
                  className="flex items-center justify-between gap-1 text-[6.8pt] border-b border-slate-100 last:border-b-0 pb-0.5 last:pb-0"
                >
                  <span className="font-semibold text-slate-800 truncate">{ek.nama}</span>
                  <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-900 font-bold shrink-0 leading-none">
                    {ek.predikat}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Prestasi */}
        <div className="border border-slate-300 rounded-lg p-2 bg-white/85">
          <div className="text-[8pt] font-bold text-slate-900 mb-1">
            Prestasi
          </div>
          {model.prestasiList.length === 0 ? (
            <p className="text-[6.8pt] text-slate-500 italic">
              Belum ada prestasi tercatat semester ini.
            </p>
          ) : (
            <div className="space-y-1">
              {model.prestasiList.slice(0, 4).map((pr, idx) => (
                <div
                  key={pr.id || idx}
                  className="text-[6.8pt] border-b border-slate-100 last:border-b-0 pb-0.5 last:pb-0"
                >
                  <div className="font-bold text-slate-800 truncate">{pr.jenis}</div>
                  <div className="text-[6.2pt] text-slate-500 truncate">{pr.tingkat}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Footer Color Legend */}
      <div className="flex flex-wrap items-center gap-1.5 text-[6.6pt] text-slate-700 bg-slate-50/90 border border-slate-300 rounded-md px-2.5 py-1.5 mb-1">
        <span className="inline-flex items-center gap-1 font-bold px-1.5 py-0.5 rounded bg-rose-50 text-rose-900 border border-rose-300 border-t-2 border-t-rose-600">
          <span className="w-2 h-2 rounded-full bg-rose-600 inline-block" />
          Perlu Intervensi
        </span>
        <span className="inline-flex items-center gap-1 font-bold px-1.5 py-0.5 rounded bg-amber-50 text-amber-900 border border-amber-300 border-t-2 border-t-amber-600">
          <span className="w-2 h-2 rounded-full bg-amber-600 inline-block" />
          Cukup
        </span>
        <span className="inline-flex items-center gap-1 font-bold px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-900 border border-indigo-300 border-t-2 border-t-indigo-600">
          <span className="w-2 h-2 rounded-full bg-indigo-600 inline-block" />
          Baik
        </span>
        <span className="inline-flex items-center gap-1 font-bold px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-900 border border-emerald-300 border-t-2 border-t-emerald-600">
          <span className="w-2 h-2 rounded-full bg-emerald-600 inline-block" />
          Sangat Baik
        </span>
        <span className="text-slate-600 font-medium ml-auto">
          &middot; batas capaian = Cukup &middot; kotak tebal = TP esensial (&#9733;)
        </span>
      </div>

      <MerdekaRunningFooter
        model={model}
        pageNumber={pageNumber}
        totalPages={totalPages}
      />
    </RaporPaperSheet>
  );
};
