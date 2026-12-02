import { useEffect, useRef } from 'react';
import { renderBarcodeToSvg } from '../utils/barcode';

export default function BarcodeSvg({
  value,
  format = 'AUTO',
  height = 44,
  barWidth = 1.65,
  fontSize = 11,
  className = '',
}) {
  const svgRef = useRef(null);

  useEffect(() => {
    if (!svgRef.current || !value) return;
    renderBarcodeToSvg(svgRef.current, value, format, {
      height,
      width: barWidth,
      fontSize,
    });
  }, [value, format, height, barWidth, fontSize]);

  return (
    <svg
      ref={svgRef}
      aria-label={`Barcode for ${value}`}
      className={`max-w-full h-auto select-none ${className}`}
    />
  );
}
