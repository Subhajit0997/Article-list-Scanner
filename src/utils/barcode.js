import JsBarcode from 'jsbarcode';

export const BARCODE_FORMAT_OPTIONS = [
  { value: 'AUTO', label: 'Auto (Recommended)' },
  { value: 'CODE128', label: 'Code 128 (Universal)' },
  { value: 'CODE39', label: 'Code 39' },
  { value: 'EAN13', label: 'EAN-13 (13 digits)' },
  { value: 'ITF', label: 'ITF (Even digits)' },
];

/**
 * Pick a safe JsBarcode symbology that will never throw for the given value.
 */
export function resolveBarcodeFormat(value, preferredFormat = 'AUTO') {
  const str = String(value || '').trim();
  if (!str) return 'CODE128';

  const isAscii = /^[\x20-\x7E]+$/.test(str);
  const safeFallback = isAscii ? 'CODE128' : 'CODE128';

  if (preferredFormat === 'AUTO' || preferredFormat === 'CODE128') {
    return safeFallback;
  }

  if (preferredFormat === 'CODE39') {
    const upper = str.toUpperCase();
    return /^[0-9A-Z\-. $/+%]+$/.test(upper) ? 'CODE39' : safeFallback;
  }

  if (preferredFormat === 'EAN13') {
    if (/^\d{12}$/.test(str)) return 'EAN13';
    if (/^\d{13}$/.test(str) && isValidEan13(str)) return 'EAN13';
    return safeFallback;
  }

  if (preferredFormat === 'ITF') {
    return /^\d+$/.test(str) && str.length >= 2 && str.length % 2 === 0 ? 'ITF' : safeFallback;
  }

  return safeFallback;
}

function isValidEan13(code) {
  if (!/^\d{13}$/.test(code)) return false;
  const digits = code.split('').map(Number);
  let sum = 0;
  for (let i = 0; i < 12; i += 1) {
    sum += digits[i] * (i % 2 === 0 ? 1 : 3);
  }
  const check = (10 - (sum % 10)) % 10;
  return check === digits[12];
}

/**
 * Render a barcode into an existing SVG DOM element.
 */
export function renderBarcodeToSvg(svgElement, value, preferredFormat = 'AUTO', options = {}) {
  if (!svgElement || !value) return 'CODE128';
  const format = resolveBarcodeFormat(value, preferredFormat);
  const encodeValue = format === 'CODE39' ? String(value).toUpperCase() : String(value);

  try {
    JsBarcode(svgElement, encodeValue, {
      format,
      lineColor: options.lineColor || '#0f172a',
      background: options.background || 'transparent',
      width: options.width || 1.65,
      height: options.height || 44,
      displayValue: options.displayValue ?? true,
      font: 'JetBrains Mono, Consolas, monospace',
      fontSize: options.fontSize || 11,
      textMargin: 3,
      margin: options.margin ?? 12,
      valid: () => {},
    });
    return format;
  } catch {
    // Final safety fallback to CODE128 if any unexpected char slips through
    JsBarcode(svgElement, String(value).replace(/[^\x20-\x7E]/g, '?') || '0000', {
      format: 'CODE128',
      lineColor: '#0f172a',
      background: 'transparent',
      width: 1.65,
      height: 44,
      displayValue: true,
      fontSize: 11,
      margin: 12,
    });
    return 'CODE128';
  }
}

/**
 * Render a high-DPI PNG data URL for crisp PDF embedding via jsPDF.
 */
export function renderBarcodeToPngDataUrl(value, preferredFormat = 'AUTO', options = {}) {
  const format = resolveBarcodeFormat(value, preferredFormat);
  const encodeValue = format === 'CODE39' ? String(value).toUpperCase() : String(value);

  const barWidth = options.barWidth || 2;
  const quietMargin = options.margin ?? Math.max(20, barWidth * 12);

  const canvas = document.createElement('canvas');
  try {
    JsBarcode(canvas, encodeValue, {
      format,
      lineColor: '#000000',
      background: '#ffffff',
      width: barWidth,
      height: options.barHeight || 86,
      displayValue: options.displayValue ?? true,
      font: 'monospace',
      fontOptions: 'bold',
      fontSize: options.fontSize || 20,
      textMargin: 5,
      margin: quietMargin,
    });
  } catch {
    JsBarcode(canvas, String(value).replace(/[^\x20-\x7E]/g, '?') || '0000', {
      format: 'CODE128',
      lineColor: '#000000',
      background: '#ffffff',
      width: 2,
      height: 86,
      displayValue: true,
      font: 'monospace',
      fontOptions: 'bold',
      fontSize: 20,
      textMargin: 5,
      margin: 24,
    });
  }

  return {
    dataUrl: canvas.toDataURL('image/png'),
    pixelWidth: canvas.width,
    pixelHeight: canvas.height,
    formatUsed: format,
  };
}
