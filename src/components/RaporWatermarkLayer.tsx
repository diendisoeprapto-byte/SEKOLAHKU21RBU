import React, { useEffect, useState } from 'react';
import { LOGO_SEKOLAH_DEFAULT } from '../data/defaultData';
import { RaporWatermarkMode } from '../utils/raporWatermark';

interface Props {
  mode: RaporWatermarkMode;
  paperSize: 'A4' | 'F4';
  imageUrl?: string;
}

export const RaporWatermarkLayer: React.FC<Props> = ({
  mode,
  paperSize,
  imageUrl,
}) => {
  const preferredSrc = (imageUrl || '').trim() || LOGO_SEKOLAH_DEFAULT;
  const [imgSrc, setImgSrc] = useState<string>(preferredSrc);
  const [hasFailed, setHasFailed] = useState<boolean>(false);

  useEffect(() => {
    setImgSrc((imageUrl || '').trim() || LOGO_SEKOLAH_DEFAULT);
    setHasFailed(false);
  }, [imageUrl]);

  if (mode === 'none' || hasFailed || !imgSrc) {
    return null;
  }

  const sizeClass =
    paperSize === 'F4'
      ? 'rapor-watermark-layer--f4'
      : 'rapor-watermark-layer--a4';
  const modeClass =
    mode === 'grayscale'
      ? 'rapor-watermark-layer--grayscale'
      : 'rapor-watermark-layer--warna';

  return (
    <div
      aria-hidden="true"
      className={`rapor-watermark-layer ${sizeClass} ${modeClass}`}
    >
      <img
        src={imgSrc}
        alt=""
        className="rapor-watermark-layer__img"
        onError={() => {
          if (imgSrc !== LOGO_SEKOLAH_DEFAULT) {
            setImgSrc(LOGO_SEKOLAH_DEFAULT);
          } else {
            setHasFailed(true);
          }
        }}
      />
    </div>
  );
};
