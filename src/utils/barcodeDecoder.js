import * as ZXingNs from 'html5-qrcode/third_party/zxing-js.umd.js';
import { decode1DFromGrayscale } from './oneDDecoder.js';
import { normalizeBarcodeValue, verifyS10CheckDigit } from './postal.js';

const ZXing = ZXingNs.LuminanceSource ? ZXingNs : ZXingNs.default;

const ZXING_FORMAT_LABELS = new Map([
  [ZXing.BarcodeFormat.CODE_128, 'CODE_128'],
  [ZXing.BarcodeFormat.CODE_39, 'CODE_39'],
  [ZXing.BarcodeFormat.CODE_93, 'CODE_93'],
  [ZXing.BarcodeFormat.CODABAR, 'CODABAR'],
  [ZXing.BarcodeFormat.EAN_13, 'EAN_13'],
  [ZXing.BarcodeFormat.EAN_8, 'EAN_8'],
  [ZXing.BarcodeFormat.UPC_A, 'UPC_A'],
  [ZXing.BarcodeFormat.UPC_E, 'UPC_E'],
  [ZXing.BarcodeFormat.ITF, 'ITF'],
  [ZXing.BarcodeFormat.QR_CODE, 'QR_CODE'],
  [ZXing.BarcodeFormat.DATA_MATRIX, 'DATA_MATRIX'],
  [ZXing.BarcodeFormat.PDF_417, 'PDF_417'],
  [ZXing.BarcodeFormat.AZTEC, 'AZTEC'],
  [ZXing.BarcodeFormat.RSS_14, 'RSS_14'],
  [ZXing.BarcodeFormat.RSS_EXPANDED, 'RSS_EXPANDED'],
]);

const NATIVE_FORMAT_LABELS = {
  code_128: 'CODE_128',
  code_39: 'CODE_39',
  code_93: 'CODE_93',
  codabar: 'CODABAR',
  ean_13: 'EAN_13',
  ean_8: 'EAN_8',
  upc_a: 'UPC_A',
  upc_e: 'UPC_E',
  itf: 'ITF',
  qr_code: 'QR_CODE',
  data_matrix: 'DATA_MATRIX',
  pdf417: 'PDF_417',
  aztec: 'AZTEC',
};

const DESIRED_NATIVE_FORMATS = Object.keys(NATIVE_FORMAT_LABELS);

const ZXING_FORMATS = [
  ZXing.BarcodeFormat.CODE_128,
  ZXing.BarcodeFormat.CODE_39,
  ZXing.BarcodeFormat.EAN_13,
  ZXing.BarcodeFormat.EAN_8,
  ZXing.BarcodeFormat.UPC_A,
  ZXing.BarcodeFormat.UPC_E,
  ZXing.BarcodeFormat.ITF,
  ZXing.BarcodeFormat.QR_CODE,
  ZXing.BarcodeFormat.DATA_MATRIX,
  ZXing.BarcodeFormat.PDF_417,
  ZXing.BarcodeFormat.AZTEC,
  ZXing.BarcodeFormat.RSS_14,
  ZXing.BarcodeFormat.RSS_EXPANDED,
];

const ZXING_2D_AND_VERIFIED_FORMATS = [
  ZXing.BarcodeFormat.CODE_128,
  ZXing.BarcodeFormat.EAN_13,
  ZXing.BarcodeFormat.EAN_8,
  ZXing.BarcodeFormat.UPC_A,
  ZXing.BarcodeFormat.UPC_E,
  ZXing.BarcodeFormat.QR_CODE,
  ZXing.BarcodeFormat.DATA_MATRIX,
  ZXing.BarcodeFormat.PDF_417,
  ZXing.BarcodeFormat.AZTEC,
];

const UNCHECKSUMMED_1D_FORMATS = new Set([
  'CODE_39',
  'ITF',
  'CODABAR',
  'RSS_14',
  'RSS_EXPANDED',
]);

/**
 * Custom grayscale ZXing LuminanceSource that fixes HTMLCanvasElementLuminanceSource's
 * rotation width/height bug and works identically in browsers and Node.js.
 */
export class GrayLuminanceSource extends ZXing.LuminanceSource {
  constructor(gray, width, height) {
    super(width, height);
    this.gray = gray instanceof Uint8ClampedArray ? gray : new Uint8ClampedArray(gray);
  }

  getRow(y, row) {
    if (y < 0 || y >= this.height) {
      throw new Error(`Requested row ${y} out of bounds [0, ${this.height})`);
    }
    const w = this.width;
    const target = row && row.length >= w ? row : new Uint8ClampedArray(w);
    const start = y * w;
    target.set(this.gray.subarray(start, start + w));
    return target;
  }

  getMatrix() {
    return this.gray;
  }

  isCropSupported() {
    return true;
  }

  crop(left, top, cropWidth, cropHeight) {
    const out = new Uint8ClampedArray(cropWidth * cropHeight);
    for (let y = 0; y < cropHeight; y += 1) {
      const srcOffset = (top + y) * this.width + left;
      out.set(this.gray.subarray(srcOffset, srcOffset + cropWidth), y * cropWidth);
    }
    return new GrayLuminanceSource(out, cropWidth, cropHeight);
  }

  isRotateSupported() {
    return true;
  }

  rotateCounterClockwise() {
    const w = this.width;
    const h = this.height;
    const rotated = new Uint8ClampedArray(w * h);
    for (let y = 0; y < h; y += 1) {
      const rowOffset = y * w;
      for (let x = 0; x < w; x += 1) {
        rotated[(w - 1 - x) * h + y] = this.gray[rowOffset + x];
      }
    }
    return new GrayLuminanceSource(rotated, h, w);
  }

  invert() {
    return new ZXing.InvertedLuminanceSource(this);
  }
}

let cachedZxingReader = null;
function getZxingReader() {
  if (cachedZxingReader) return cachedZxingReader;
  const hints = new Map();
  hints.set(ZXing.DecodeHintType.POSSIBLE_FORMATS, ZXING_FORMATS);
  hints.set(ZXing.DecodeHintType.TRY_HARDER, true);
  const reader = new ZXing.MultiFormatReader(false, hints);
  reader.setHints(hints);
  cachedZxingReader = reader;
  return reader;
}

let cachedZxingFastReader = null;
function getZxingFastReader() {
  if (cachedZxingFastReader) return cachedZxingFastReader;
  const hints = new Map();
  hints.set(ZXing.DecodeHintType.POSSIBLE_FORMATS, ZXING_2D_AND_VERIFIED_FORMATS);
  hints.set(ZXing.DecodeHintType.TRY_HARDER, true);
  const reader = new ZXing.MultiFormatReader(false, hints);
  reader.setHints(hints);
  cachedZxingFastReader = reader;
  return reader;
}

let nativeDetectorPromise = null;
export async function getNativeBarcodeDetector() {
  if (typeof window === 'undefined' || typeof window.BarcodeDetector !== 'function') {
    return null;
  }
  if (!nativeDetectorPromise) {
    nativeDetectorPromise = (async () => {
      try {
        let formats = DESIRED_NATIVE_FORMATS;
        if (typeof window.BarcodeDetector.getSupportedFormats === 'function') {
          const supported = await window.BarcodeDetector.getSupportedFormats();
          formats = DESIRED_NATIVE_FORMATS.filter((f) => supported.includes(f));
        }
        if (!formats.length) return null;
        return new window.BarcodeDetector({ formats });
      } catch {
        return null;
      }
    })();
  }
  return nativeDetectorPromise;
}

/**
 * Convert RGBA ImageData pixel buffer into 8-bit grayscale luminance array.
 */
export function rgbaToGrayscale(rgba, width, height) {
  const len = width * height;
  const gray = new Uint8ClampedArray(len);
  for (let i = 0, p = 0; i < len; i += 1, p += 4) {
    const alpha = rgba[p + 3];
    if (alpha === 0) {
      gray[i] = 255;
    } else {
      gray[i] = (77 * rgba[p] + 150 * rgba[p + 1] + 29 * rgba[p + 2]) >> 8;
    }
  }
  return gray;
}

/**
 * 2%-98% percentile histogram contrast stretch for washed-out or dim labels.
 */
export function stretchContrastGrayscale(gray) {
  const n = gray.length;
  const hist = new Uint32Array(256);
  for (let i = 0; i < n; i += 1) hist[gray[i]] += 1;

  const lowTarget = Math.floor(n * 0.02);
  const highTarget = Math.ceil(n * 0.98);

  let cum = 0;
  let minVal = 0;
  for (let v = 0; v < 256; v += 1) {
    cum += hist[v];
    if (cum >= lowTarget) {
      minVal = v;
      break;
    }
  }

  cum = 0;
  let maxVal = 255;
  for (let v = 255; v >= 0; v -= 1) {
    cum += hist[v];
    if (n - cum <= highTarget) {
      maxVal = v;
      break;
    }
  }

  if (maxVal - minVal < 12) return gray;
  const scale = 255 / (maxVal - minVal);
  const out = new Uint8ClampedArray(n);
  for (let i = 0; i < n; i += 1) {
    const mapped = (gray[i] - minVal) * scale;
    out[i] = mapped <= 0 ? 0 : mapped >= 255 ? 255 : mapped | 0;
  }
  return out;
}

/**
 * 3x3 unsharp sharpening kernel for mild motion/focus blur recovery.
 */
export function sharpenGrayscale(gray, width, height) {
  const out = new Uint8ClampedArray(gray.length);
  out.set(gray);
  for (let y = 1; y < height - 1; y += 1) {
    const row = y * width;
    for (let x = 1; x < width - 1; x += 1) {
      const idx = row + x;
      const v =
        2.6 * gray[idx] -
        0.4 * (gray[idx - 1] + gray[idx + 1] + gray[idx - width] + gray[idx + width]);
      out[idx] = v <= 0 ? 0 : v >= 255 ? 255 : v | 0;
    }
  }
  return out;
}

/**
 * Fast integral-image Bradley adaptive local binarization (survives harsh diagonal shadows).
 */
export function adaptiveThresholdGrayscale(gray, width, height, radius = 16, ratio = 0.88) {
  const integral = new Float64Array((width + 1) * (height + 1));
  const stride = width + 1;

  for (let y = 1; y <= height; y += 1) {
    let rowSum = 0;
    const srcRow = (y - 1) * width;
    const dstRow = y * stride;
    const prevRow = (y - 1) * stride;
    for (let x = 1; x <= width; x += 1) {
      rowSum += gray[srcRow + x - 1];
      integral[dstRow + x] = integral[prevRow + x] + rowSum;
    }
  }

  const out = new Uint8ClampedArray(width * height);
  for (let y = 0; y < height; y += 1) {
    const y1 = Math.max(0, y - radius);
    const y2 = Math.min(height - 1, y + radius);
    const r1 = y1 * stride;
    const r2 = (y2 + 1) * stride;
    const rowOut = y * width;

    for (let x = 0; x < width; x += 1) {
      const x1 = Math.max(0, x - radius);
      const x2 = Math.min(width - 1, x + radius);
      const count = (x2 - x1 + 1) * (y2 - y1 + 1);
      const sum = integral[r2 + x2 + 1] - integral[r2 + x1] - integral[r1 + x2 + 1] + integral[r1 + x1];
      out[rowOut + x] = gray[rowOut + x] * count < sum * ratio ? 0 : 255;
    }
  }
  return out;
}

/**
 * Rotate a grayscale buffer clockwise by 90, 180, or 270 degrees.
 */
export function rotateGrayscale(gray, width, height, degrees) {
  if (degrees === 90) {
    const out = new Uint8ClampedArray(width * height);
    for (let y = 0; y < height; y += 1) {
      const src = y * width;
      for (let x = 0; x < width; x += 1) {
        out[x * height + (height - 1 - y)] = gray[src + x];
      }
    }
    return { gray: out, width: height, height: width };
  }
  if (degrees === 180) {
    const out = new Uint8ClampedArray(width * height);
    const len = width * height;
    for (let i = 0; i < len; i += 1) out[i] = gray[len - 1 - i];
    return { gray: out, width, height };
  }
  if (degrees === 270) {
    const out = new Uint8ClampedArray(width * height);
    for (let y = 0; y < height; y += 1) {
      const src = y * width;
      for (let x = 0; x < width; x += 1) {
        out[(width - 1 - x) * height + y] = gray[src + x];
      }
    }
    return { gray: out, width: height, height: width };
  }
  return { gray, width, height };
}

/**
 * Pad a grayscale image with a clean white quiet zone (helps tightly cropped screenshots).
 */
export function padWhiteQuietZone(gray, width, height, pad = 48) {
  const outW = width + pad * 2;
  const outH = height + pad * 2;
  const out = new Uint8ClampedArray(outW * outH);
  out.fill(255);
  for (let y = 0; y < height; y += 1) {
    out.set(gray.subarray(y * width, (y + 1) * width), (y + pad) * outW + pad);
  }
  return { gray: out, width: outW, height: outH };
}

/**
 * Locate high-gradient barcode candidate bounding boxes inside a large cluttered photo.
 * Returns up to 2 regions in original image coordinates: [{ x, y, width, height }].
 */
export function findBarcodeRegions(gray, width, height) {
  if (width < 120 || height < 120) return [];

  // Downsample to <= 240px max dimension for instant gradient energy map
  const maxDim = Math.max(width, height);
  const scale = maxDim > 240 ? 240 / maxDim : 1;
  const dw = Math.max(32, Math.round(width * scale));
  const dh = Math.max(32, Math.round(height * scale));
  const small = new Uint8Array(dw * dh);

  for (let y = 0; y < dh; y += 1) {
    const sy = Math.min(height - 1, Math.floor((y / dh) * height));
    const sRow = sy * width;
    const dRow = y * dw;
    for (let x = 0; x < dw; x += 1) {
      const sx = Math.min(width - 1, Math.floor((x / dw) * width));
      small[dRow + x] = gray[sRow + sx];
    }
  }

  const cell = 8;
  const gw = Math.floor(dw / cell);
  const gh = Math.floor(dh / cell);
  if (gw < 4 || gh < 4) return [];

  const grid = new Float32Array(gw * gh);
  for (let gy = 0; gy < gh; gy += 1) {
    for (let gx = 0; gx < gw; gx += 1) {
      let dirScore = 0;
      let totalGrad = 0;
      const y0 = Math.max(1, gy * cell);
      const y1 = Math.min(dh - 2, (gy + 1) * cell - 1);
      const x0 = Math.max(1, gx * cell);
      const x1 = Math.min(dw - 2, (gx + 1) * cell - 1);

      for (let y = y0; y <= y1; y += 1) {
        const row = y * dw;
        for (let x = x0; x <= x1; x += 1) {
          const ix = Math.abs(small[row + x + 1] - small[row + x - 1]);
          const iy = Math.abs(small[row + x + dw] - small[row + x - dw]);
          dirScore += Math.abs(ix - iy);
          totalGrad += ix + iy;
        }
      }
      // Weight directional 1D bars strongly plus dense 2D patterns
      grid[gy * gw + gx] = dirScore * 1.4 + totalGrad * 0.25;
    }
  }

  // Smooth grid with 3x3 average
  const smooth = new Float32Array(gw * gh);
  for (let gy = 0; gy < gh; gy += 1) {
    for (let gx = 0; gx < gw; gx += 1) {
      let sum = 0;
      let cnt = 0;
      for (let dy = -1; dy <= 1; dy += 1) {
        const ny = gy + dy;
        if (ny < 0 || ny >= gh) continue;
        for (let dx = -1; dx <= 1; dx += 1) {
          const nx = gx + dx;
          if (nx < 0 || nx >= gw) continue;
          sum += grid[ny * gw + nx];
          cnt += 1;
        }
      }
      smooth[gy * gw + gx] = sum / cnt;
    }
  }

  const regions = [];
  const used = new Uint8Array(gw * gh);

  for (let attempt = 0; attempt < 2; attempt += 1) {
    let peakVal = 0;
    let peakIdx = -1;
    for (let i = 0; i < smooth.length; i += 1) {
      if (!used[i] && smooth[i] > peakVal) {
        peakVal = smooth[i];
        peakIdx = i;
      }
    }
    if (peakIdx < 0 || peakVal <= 0) break;

    const threshold = peakVal * 0.38;
    const queue = [peakIdx];
    used[peakIdx] = 1;
    let minGx = peakIdx % gw;
    let maxGx = minGx;
    let minGy = Math.floor(peakIdx / gw);
    let maxGy = minGy;

    while (queue.length > 0) {
      const curr = queue.pop();
      const cx = curr % gw;
      const cy = Math.floor(curr / gw);
      if (cx < minGx) minGx = cx;
      if (cx > maxGx) maxGx = cx;
      if (cy < minGy) minGy = cy;
      if (cy > maxGy) maxGy = cy;

      for (let dy = -1; dy <= 1; dy += 1) {
        const ny = cy + dy;
        if (ny < 0 || ny >= gh) continue;
        for (let dx = -1; dx <= 1; dx += 1) {
          const nx = cx + dx;
          if (nx < 0 || nx >= gw) continue;
          const nIdx = ny * gw + nx;
          if (!used[nIdx] && smooth[nIdx] >= threshold) {
            used[nIdx] = 1;
            queue.push(nIdx);
          }
        }
      }
    }

    // Expand generously for quiet zones
    const padGx = Math.max(2, Math.ceil((maxGx - minGx + 1) * 0.35));
    const padGy = Math.max(2, Math.ceil((maxGy - minGy + 1) * 0.35));
    const rx0 = Math.max(0, Math.floor(((minGx - padGx) * cell) / scale));
    const ry0 = Math.max(0, Math.floor(((minGy - padGy) * cell) / scale));
    const rx1 = Math.min(width, Math.ceil(((maxGx + 1 + padGx) * cell) / scale));
    const ry1 = Math.min(height, Math.ceil(((maxGy + 1 + padGy) * cell) / scale));
    const rw = rx1 - rx0;
    const rh = ry1 - ry0;

    if (rw >= 64 && rh >= 32 && rw * rh < width * height * 0.92) {
      regions.push({ x: rx0, y: ry0, width: rw, height: rh });
    }
  }

  return regions;
}

function verifyZxingHit(hit, source, reader, allowConfirm = true) {
  if (!hit || !hit.text) return null;
  if (!UNCHECKSUMMED_1D_FORMATS.has(hit.format)) return hit;
  if (!allowConfirm) return null;

  // Unchecksummed 1D formats (ITF/Code39/RSS) can trigger on random noise on a single row.
  // Require confirmation from an overlapping cropped band of the same image.
  const w = source.getWidth();
  const h = source.getHeight();
  if (h < 28 || !source.isCropSupported()) return null;

  const subH = Math.max(16, Math.floor(h * 0.45));
  const subTop = Math.floor((h - subH) * 0.5);
  const subSource = source.crop(0, subTop, w, subH);
  const confirm = tryZxingDecodeRaw(subSource, reader);
  if (confirm && confirm.text === hit.text && confirm.format === hit.format) {
    return hit;
  }
  return null;
}

function tryZxingDecodeRaw(source, reader) {
  try {
    const hybrid = new ZXing.BinaryBitmap(new ZXing.HybridBinarizer(source));
    const res = reader.decodeWithState(hybrid);
    if (res && res.getText()) {
      return {
        text: res.getText(),
        format: ZXING_FORMAT_LABELS.get(res.getBarcodeFormat()) || 'BARCODE',
        engine: 'zxing-hybrid',
      };
    }
  } catch {
    // Try GlobalHistogramBinarizer next (often beats HybridBinarizer on 1D barcodes)
  }

  try {
    const global = new ZXing.BinaryBitmap(new ZXing.GlobalHistogramBinarizer(source));
    const res = reader.decodeWithState(global);
    if (res && res.getText()) {
      return {
        text: res.getText(),
        format: ZXING_FORMAT_LABELS.get(res.getBarcodeFormat()) || 'BARCODE',
        engine: 'zxing-global',
      };
    }
  } catch {
    // Not found
  }
  return null;
}

function tryZxingDecode(source, reader) {
  const hit = tryZxingDecodeRaw(source, reader);
  return verifyZxingHit(hit, source, reader, true);
}

/**
 * Decode a barcode from a raw grayscale buffer using our sub-pixel 1D decoder + ZXing fallback.
 * Useful in both browser and Node.js unit tests.
 */
export function decodeGrayscaleBuffer(gray, width, height, options = {}) {
  const thorough = options.thorough === true;

  // 1. Sub-pixel multi-angle 1D decoder (fastest & strongest on small/skewed/shadowed 1D barcodes)
  const oneDHit = decode1DFromGrayscale(gray, width, height, { thorough });
  if (oneDHit) return oneDHit;

  // 2. ZXing MultiFormatReader (2D QR/DataMatrix/PDF417/Aztec + 1D fallback) with TRY_HARDER
  const reader = getZxingReader();
  const fastReader = getZxingFastReader();
  const baseSource = new GrayLuminanceSource(gray, width, height);
  const direct = tryZxingDecode(baseSource, reader);
  if (direct) return direct;

  if (options.tryInverted !== false) {
    const inv = tryZxingDecode(baseSource.invert(), fastReader);
    if (inv) return inv;
  }

  if (!thorough) return null;

  // 3. Thorough recovery passes: contrast stretch + sharpen + adaptive threshold + rotations
  const stretched = stretchContrastGrayscale(gray);
  if (stretched !== gray) {
    const hit1 = decode1DFromGrayscale(stretched, width, height, { thorough: true });
    if (hit1) return hit1;
    const z1 = tryZxingDecode(new GrayLuminanceSource(stretched, width, height), fastReader);
    if (z1) return z1;
  }

  const sharpened = sharpenGrayscale(stretched, width, height);
  const hit2 = decode1DFromGrayscale(sharpened, width, height, { thorough: true });
  if (hit2) return hit2;
  const z2 = tryZxingDecode(new GrayLuminanceSource(sharpened, width, height), fastReader);
  if (z2) return z2;

  const binarized = adaptiveThresholdGrayscale(gray, width, height);
  const binSrc = new GrayLuminanceSource(binarized, width, height);
  const z3 = tryZxingDecode(binSrc, fastReader) || tryZxingDecode(binSrc.invert(), fastReader);
  if (z3) return z3;

  // Explicit 90/180/270 rotations for 2D/PDF417 or vertical codes that escaped OneDReader
  for (const angle of [90, 180, 270]) {
    const rot = rotateGrayscale(stretched, width, height, angle);
    const rotSrc = new GrayLuminanceSource(rot.gray, rot.width, rot.height);
    const zRot = tryZxingDecode(rotSrc, fastReader);
    if (zRot) return zRot;
  }

  return null;
}

function pickBestNativeDetection(barcodes, targetWidth, targetHeight) {
  if (!barcodes || barcodes.length === 0) return null;
  const cx = targetWidth * 0.5;
  const cy = targetHeight * 0.5;
  const diag = Math.hypot(targetWidth, targetHeight) || 1;

  let best = null;
  let bestRank = -Infinity;

  for (const item of barcodes) {
    const raw = normalizeBarcodeValue(item.rawValue || '');
    if (!raw) continue;
    const box = item.boundingBox;
    let centerScore = 0.5;
    if (box && box.width && box.height) {
      const bx = box.x + box.width * 0.5;
      const by = box.y + box.height * 0.5;
      centerScore = 1 - Math.hypot(bx - cx, by - cy) / diag;
    }
    const s10Bonus = verifyS10CheckDigit(raw.toUpperCase()) === true ? 0.25 : 0;
    const rank = centerScore + s10Bonus;
    if (rank > bestRank) {
      bestRank = rank;
      best = {
        text: raw,
        format: NATIVE_FORMAT_LABELS[item.format] || String(item.format || 'BARCODE').toUpperCase(),
        engine: 'native-barcode-detector',
      };
    }
  }

  return best;
}

async function detectWithNative(detector, source, width, height) {
  if (!detector) return null;
  try {
    const found = await detector.detect(source);
    return pickBestNativeDetection(found, width, height);
  } catch {
    return null;
  }
}

function getOrCreateScratchCanvas(existingCanvas, width, height) {
  const canvas = existingCanvas || document.createElement('canvas');
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  return canvas;
}

/**
 * Compute exact native video pixel rectangle corresponding to the visible viewfinder box,
 * properly accounting for CSS object-cover aspect cropping on portrait/landscape mobile displays.
 */
export function computeVideoRoiRect(videoElement, boxFraction = { w: 0.86, h: 0.62 }) {
  const vw = videoElement.videoWidth || 0;
  const vh = videoElement.videoHeight || 0;
  if (!vw || !vh) return null;

  const cw = videoElement.clientWidth || vw;
  const ch = videoElement.clientHeight || vh;

  const videoAspect = vw / vh;
  const containerAspect = cw / ch;

  let visibleW = vw;
  let visibleH = vh;
  let visibleX = 0;
  let visibleY = 0;

  // object-cover crops the excess axis evenly
  if (videoAspect > containerAspect) {
    visibleW = vh * containerAspect;
    visibleX = (vw - visibleW) * 0.5;
  } else if (videoAspect < containerAspect) {
    visibleH = vw / containerAspect;
    visibleY = (vh - visibleH) * 0.5;
  }

  const roiW = Math.max(160, Math.round(visibleW * boxFraction.w));
  const roiH = Math.max(120, Math.round(visibleH * boxFraction.h));
  const roiX = Math.max(0, Math.round(visibleX + (visibleW - roiW) * 0.5));
  const roiY = Math.max(0, Math.round(visibleY + (visibleH - roiH) * 0.5));

  return {
    sx: roiX,
    sy: roiY,
    sw: Math.min(vw - roiX, roiW),
    sh: Math.min(vh - roiY, roiH),
  };
}

/**
 * Decode a single live camera frame from a <video> element at full native pixel density.
 */
export async function decodeVideoFrame(videoElement, state = {}) {
  const vw = videoElement?.videoWidth || 0;
  const vh = videoElement?.videoHeight || 0;
  if (!vw || !vh || videoElement.readyState < 2) return null;

  const frameIndex = state.frameIndex || 0;
  const useFullFrame = frameIndex % 4 === 3;
  const rect = useFullFrame
    ? { sx: 0, sy: 0, sw: vw, sh: vh }
    : computeVideoRoiRect(videoElement, { w: 0.88, h: 0.64 });

  if (!rect || rect.sw < 48 || rect.sh < 48) return null;

  // Cap single-dimension slightly only on extreme 4K cameras to keep mobile fps crisp while preserving 1D bar sharpness
  const maxSide = 1440;
  const scale = Math.max(rect.sw, rect.sh) > maxSide ? maxSide / Math.max(rect.sw, rect.sh) : 1;
  const dw = Math.max(64, Math.round(rect.sw * scale));
  const dh = Math.max(64, Math.round(rect.sh * scale));

  const canvas = getOrCreateScratchCanvas(state.canvas, dw, dh);
  state.canvas = canvas;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(videoElement, rect.sx, rect.sy, rect.sw, rect.sh, 0, 0, dw, dh);

  const detector = await getNativeBarcodeDetector();
  const imageData = ctx.getImageData(0, 0, dw, dh);
  const gray = rgbaToGrayscale(imageData.data, dw, dh);

  // Fast Pass: run Sub-Pixel 1D + Native BarcodeDetector
  const subPixelHit = decode1DFromGrayscale(gray, dw, dh, { thorough: false });
  if (subPixelHit) return subPixelHit;

  if (detector) {
    const nativeHit = await detectWithNative(detector, canvas, dw, dh);
    if (nativeHit) return nativeHit;
  }

  // Secondary Pass: ZXing TRY_HARDER on normal + inverted
  const reader = getZxingReader();
  const src = new GrayLuminanceSource(gray, dw, dh);
  const zHit = tryZxingDecode(src, reader) || tryZxingDecode(src.invert(), reader);
  if (zHit) return zHit;

  // Recovery Pass every alternate frame: contrast stretch + sharpen for tough lighting / slight blur
  if (frameIndex % 2 === 1) {
    const stretched = stretchContrastGrayscale(gray);
    const sharpened = sharpenGrayscale(stretched, dw, dh);
    const sharpHit = decode1DFromGrayscale(sharpened, dw, dh, { thorough: false });
    if (sharpHit) return sharpHit;
    const zSharp = tryZxingDecode(new GrayLuminanceSource(sharpened, dw, dh), reader);
    if (zSharp) return zSharp;
  }

  return null;
}

async function loadImageSource(file) {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        cleanup: () => bitmap.close(),
      };
    } catch {
      // Fallback to HTMLImageElement below
    }
  }

  const url = URL.createObjectURL(file);
  const img = await new Promise((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = reject;
    el.src = url;
  });
  return {
    source: img,
    width: img.naturalWidth || img.width,
    height: img.naturalHeight || img.height,
    cleanup: () => URL.revokeObjectURL(url),
  };
}

function drawRegionToGray(source, sx, sy, sw, sh, dw, dh, pad = 0) {
  const canvas = document.createElement('canvas');
  canvas.width = dw + pad * 2;
  canvas.height = dh + pad * 2;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingEnabled = dw <= sw;
  ctx.drawImage(source, sx, sy, sw, sh, pad, pad, dw, dh);
  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return {
    canvas,
    gray: rgbaToGrayscale(imgData.data, canvas.width, canvas.height),
    width: canvas.width,
    height: canvas.height,
  };
}

/**
 * Thorough multi-stage decoder for uploaded barcode screenshots and 12MP mobile camera photos.
 */
export async function decodeImageFile(file) {
  const loaded = await loadImageSource(file);
  const detector = await getNativeBarcodeDetector();

  try {
    const { source, width: origW, height: origH } = loaded;
    if (!origW || !origH) return null;

    // Stage 1: Safe high-res working copy (up to 1800px max dimension; upscaled with quiet zone if tiny screenshot)
    const maxOrig = Math.max(origW, origH);
    const scale = maxOrig > 1800 ? 1800 / maxOrig : origW < 520 ? 2 : 1;
    const workW = Math.round(origW * scale);
    const workH = Math.round(origH * scale);
    const pad = 48;

    const work = drawRegionToGray(source, 0, 0, origW, origH, workW, workH, pad);

    if (detector) {
      const nativeHit = await detectWithNative(detector, work.canvas, work.width, work.height);
      if (nativeHit) return nativeHit;
    }

    const workHit = decodeGrayscaleBuffer(work.gray, work.width, work.height, {
      thorough: true,
      tryInverted: true,
    });
    if (workHit) return workHit;

    // Stage 2: If large mobile photo (> 1800px), locate barcode regions and decode from FULL native resolution
    if (maxOrig > 1800) {
      const regions = findBarcodeRegions(work.gray, work.width, work.height);
      for (const r of regions) {
        // Convert padded work coords back to original image pixels
        const ox = Math.max(0, Math.floor((r.x - pad) / scale));
        const oy = Math.max(0, Math.floor((r.y - pad) / scale));
        const ox2 = Math.min(origW, Math.ceil((r.x + r.width - pad) / scale));
        const oy2 = Math.min(origH, Math.ceil((r.y + r.height - pad) / scale));
        const ow = ox2 - ox;
        const oh = oy2 - oy;
        if (ow < 48 || oh < 24) continue;

        const cropCap = Math.max(ow, oh) > 1800 ? 1800 / Math.max(ow, oh) : 1;
        const roi = drawRegionToGray(
          source,
          ox,
          oy,
          ow,
          oh,
          Math.round(ow * cropCap),
          Math.round(oh * cropCap),
          48,
        );

        if (detector) {
          const roiNative = await detectWithNative(detector, roi.canvas, roi.width, roi.height);
          if (roiNative) return roiNative;
        }
        const roiHit = decodeGrayscaleBuffer(roi.gray, roi.width, roi.height, {
          thorough: true,
          tryInverted: true,
        });
        if (roiHit) return roiHit;
      }
    }

    // Stage 3: Center crop (60%) & multi-scale downsample (1000px) for dense/busy labels
    const centerBox = drawRegionToGray(
      source,
      Math.round(origW * 0.15),
      Math.round(origH * 0.2),
      Math.round(origW * 0.7),
      Math.round(origH * 0.6),
      Math.min(1400, Math.round(origW * 0.7)),
      Math.min(1200, Math.round(origH * 0.6)),
      48,
    );
    if (detector) {
      const centerNative = await detectWithNative(
        detector,
        centerBox.canvas,
        centerBox.width,
        centerBox.height,
      );
      if (centerNative) return centerNative;
    }
    const centerHit = decodeGrayscaleBuffer(centerBox.gray, centerBox.width, centerBox.height, {
      thorough: true,
      tryInverted: true,
    });
    if (centerHit) return centerHit;

    // Stage 4: Downscaled 900px view (some 2D QR/DataMatrix with dense halftone noise decode better slightly blurred/downscaled)
    if (maxOrig > 900) {
      const ds = 900 / maxOrig;
      const small = drawRegionToGray(
        source,
        0,
        0,
        origW,
        origH,
        Math.round(origW * ds),
        Math.round(origH * ds),
        32,
      );
      if (detector) {
        const smallNative = await detectWithNative(detector, small.canvas, small.width, small.height);
        if (smallNative) return smallNative;
      }
      const smallHit = decodeGrayscaleBuffer(small.gray, small.width, small.height, {
        thorough: true,
        tryInverted: true,
      });
      if (smallHit) return smallHit;
    }

    return null;
  } finally {
    loaded.cleanup();
  }
}
