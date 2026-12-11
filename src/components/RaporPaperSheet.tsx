import React, { useEffect, useRef, useState } from 'react';
import { RaporWatermarkMode } from '../utils/raporWatermark';
import { RaporWatermarkLayer } from './RaporWatermarkLayer';

interface Props {
  paperSize: 'A4' | 'F4';
  watermarkMode: RaporWatermarkMode;
  watermarkUrl?: string;
  pageBreakAfter?: boolean;
  sheetClassName?: string;
  children: React.ReactNode;
}

// Konversi ukuran kertas mm ke piksel CSS standar (96 dpi: 1 mm = 3.7795275591 px)
const MM_TO_PX = 3.7795275591;

export const RaporPaperSheet: React.FC<Props> = ({
  paperSize,
  watermarkMode,
  watermarkUrl,
  pageBreakAfter = false,
  sheetClassName = '',
  children,
}) => {
  const outerRef = useRef<HTMLDivElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);

  const naturalWidthPx = (paperSize === 'F4' ? 215 : 210) * MM_TO_PX;
  const naturalHeightPx = (paperSize === 'F4' ? 330 : 297) * MM_TO_PX;

  const [scale, setScale] = useState<number>(1);
  const [measuredHeightPx, setMeasuredHeightPx] = useState<number>(naturalHeightPx);

  useEffect(() => {
    const updateDimensions = () => {
      const outerEl = outerRef.current;
      const sheetEl = sheetRef.current;
      if (!outerEl || !sheetEl) return;

      const availW = outerEl.clientWidth;
      if (availW > 0) {
        const nextScale = availW < naturalWidthPx ? Math.max(0.32, availW / naturalWidthPx) : 1;
        setScale(nextScale);
      }
      const nextH = Math.max(naturalHeightPx, sheetEl.scrollHeight || naturalHeightPx);
      setMeasuredHeightPx(nextH);
    };

    updateDimensions();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', updateDimensions);
      return () => window.removeEventListener('resize', updateDimensions);
    }

    const observer = new ResizeObserver(updateDimensions);
    if (outerRef.current) observer.observe(outerRef.current);
    if (sheetRef.current) observer.observe(sheetRef.current);
    return () => observer.disconnect();
  }, [naturalWidthPx, naturalHeightPx, paperSize]);

  const isScaledDown = scale < 0.999;

  return (
    <div
      ref={outerRef}
      className={`w-full flex justify-center ${pageBreakAfter ? 'rapor-page-break' : ''}`}
    >
      <div
        className="rapor-sheet-scale-wrap"
        style={
          isScaledDown
            ? {
                width: `${Math.round(naturalWidthPx * scale)}px`,
                height: `${Math.round(measuredHeightPx * scale)}px`,
              }
            : undefined
        }
      >
        <div
          className="rapor-sheet-scaler"
          style={
            isScaledDown
              ? {
                  width: `${naturalWidthPx}px`,
                  transform: `scale(${scale})`,
                }
              : undefined
          }
        >
          <div
            ref={sheetRef}
            className={`rapor-page ${
              paperSize === 'A4' ? 'a4-rapor-sheet' : 'f4-rapor-sheet'
            } bg-white text-slate-900 shadow-2xl border border-slate-300 flex flex-col ${sheetClassName}`}
          >
            <RaporWatermarkLayer
              mode={watermarkMode}
              paperSize={paperSize}
              imageUrl={watermarkUrl}
            />
            <div className="relative z-10 bg-transparent flex-1 flex flex-col">
              {children}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
