/**
 * Sub-pixel adaptive 1D barcode decoder optimized for mobile cameras & photos.
 *
 * Unlike integer binary thresholding in zxing-js, this module:
 * 1. Averages multiple parallel lines along the bar axis to suppress sensor noise.
 * 2. Computes an O(N) sliding-window local adaptive threshold to survive harsh shadows & glare.
 * 3. Extracts fractional edge-crossing coordinates for sub-pixel bar/space widths.
 * 4. Uses edge-to-edge normalized distance matching (immune to thermal ink bloom/exposure).
 * 5. Sweeps multiple scan angles (0°, ±6°, ±12°, ±22°, ±35°, ±45°, 90°, etc.) without rotating canvases.
 */

// ISO/IEC 15417 Code 128 patterns (0..105 = 6 runs summing to 11, 106 = 7-run stop summing to 13)
const CODE128_PATTERNS = [
  [2, 1, 2, 2, 2, 2], [2, 2, 2, 1, 2, 2], [2, 2, 2, 2, 2, 1], [1, 2, 1, 2, 2, 3],
  [1, 2, 1, 3, 2, 2], [1, 3, 1, 2, 2, 2], [1, 2, 2, 2, 1, 3], [1, 2, 2, 3, 1, 2],
  [1, 3, 2, 2, 1, 2], [2, 2, 1, 2, 1, 3], [2, 2, 1, 3, 1, 2], [2, 3, 1, 2, 1, 2],
  [1, 1, 2, 2, 3, 2], [1, 2, 2, 1, 3, 2], [1, 2, 2, 2, 3, 1], [1, 1, 3, 2, 2, 2],
  [1, 2, 3, 1, 2, 2], [1, 2, 3, 2, 2, 1], [2, 2, 3, 2, 1, 1], [2, 2, 1, 1, 3, 2],
  [2, 2, 1, 2, 3, 1], [2, 1, 3, 2, 1, 2], [2, 2, 3, 1, 1, 2], [3, 1, 2, 1, 3, 1],
  [3, 1, 1, 2, 2, 2], [3, 2, 1, 1, 2, 2], [3, 2, 1, 2, 2, 1], [3, 1, 2, 2, 1, 2],
  [3, 2, 2, 1, 1, 2], [3, 2, 2, 2, 1, 1], [2, 1, 2, 1, 2, 3], [2, 1, 2, 3, 2, 1],
  [2, 3, 2, 1, 2, 1], [1, 1, 1, 3, 2, 3], [1, 3, 1, 1, 2, 3], [1, 3, 1, 3, 2, 1],
  [1, 1, 2, 3, 1, 3], [1, 3, 2, 1, 1, 3], [1, 3, 2, 3, 1, 1], [2, 1, 1, 3, 1, 3],
  [2, 3, 1, 1, 1, 3], [2, 3, 1, 3, 1, 1], [1, 1, 2, 1, 3, 3], [1, 1, 2, 3, 3, 1],
  [1, 3, 2, 1, 3, 1], [1, 1, 3, 1, 2, 3], [1, 1, 3, 3, 2, 1], [1, 3, 3, 1, 2, 1],
  [3, 1, 3, 1, 2, 1], [2, 1, 1, 3, 3, 1], [2, 3, 1, 1, 3, 1], [2, 1, 3, 1, 1, 3],
  [2, 1, 3, 3, 1, 1], [2, 1, 3, 1, 3, 1], [3, 1, 1, 1, 2, 3], [3, 1, 1, 3, 2, 1],
  [3, 3, 1, 1, 2, 1], [3, 1, 2, 1, 1, 3], [3, 1, 2, 3, 1, 1], [3, 3, 2, 1, 1, 1],
  [3, 1, 4, 1, 1, 1], [2, 2, 1, 4, 1, 1], [4, 3, 1, 1, 1, 1], [1, 1, 1, 2, 2, 4],
  [1, 1, 1, 4, 2, 2], [1, 2, 1, 1, 2, 4], [1, 2, 1, 4, 2, 1], [1, 4, 1, 1, 2, 2],
  [1, 4, 1, 2, 2, 1], [1, 1, 2, 2, 1, 4], [1, 1, 2, 4, 1, 2], [1, 2, 2, 1, 1, 4],
  [1, 2, 2, 4, 1, 1], [1, 4, 2, 1, 1, 2], [1, 4, 2, 2, 1, 1], [2, 4, 1, 2, 1, 1],
  [2, 2, 1, 1, 1, 4], [4, 1, 3, 1, 1, 1], [2, 4, 1, 1, 1, 2], [1, 3, 4, 1, 1, 1],
  [1, 1, 1, 2, 4, 2], [1, 2, 1, 1, 4, 2], [1, 2, 1, 2, 4, 1], [1, 1, 4, 2, 1, 2],
  [1, 2, 4, 1, 1, 2], [1, 2, 4, 2, 1, 1], [4, 1, 1, 2, 1, 2], [4, 2, 1, 1, 1, 2],
  [4, 2, 1, 2, 1, 1], [2, 1, 2, 1, 4, 1], [2, 1, 4, 1, 2, 1], [4, 1, 2, 1, 2, 1],
  [1, 1, 1, 1, 4, 3], [1, 1, 1, 3, 4, 1], [1, 3, 1, 1, 4, 1], [1, 1, 4, 1, 1, 3],
  [1, 1, 4, 3, 1, 1], [4, 1, 1, 1, 1, 3], [4, 1, 1, 3, 1, 1], [1, 1, 3, 1, 4, 1],
  [1, 1, 4, 1, 3, 1], [3, 1, 1, 1, 4, 1], [4, 1, 1, 1, 3, 1], [2, 1, 1, 4, 1, 2],
  [2, 1, 1, 2, 1, 4], [2, 1, 1, 2, 3, 2], [2, 3, 3, 1, 1, 1, 2],
];

// Precompute edge-to-edge sums (t1..t4) and bar sum for fast Code 128 matching
const CODE128_METRICS = CODE128_PATTERNS.map((p) => ({
  p,
  t1: p[0] + p[1],
  t2: p[1] + p[2],
  t3: p[2] + p[3],
  t4: p[3] + p[4],
  barSum: p[0] + p[2] + p[4],
}));

const CODE128_FNC3 = 96;
const CODE128_FNC2 = 97;
const CODE128_SHIFT = 98;
const CODE128_CODE_C = 99;
const CODE128_CODE_B = 100;
const CODE128_CODE_A = 101;
const CODE128_FNC1 = 102;
const CODE128_START_A = 103;
const CODE128_START_B = 104;
const CODE128_START_C = 105;
const CODE128_STOP = 106;

// Code 39 tables
const CODE39_ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ-. $/+%';
const CODE39_ENCODINGS = [
  0x034, 0x121, 0x061, 0x160, 0x031, 0x130, 0x070, 0x025, 0x124, 0x064,
  0x109, 0x049, 0x148, 0x019, 0x118, 0x058, 0x00d, 0x10c, 0x04c, 0x01c,
  0x103, 0x043, 0x142, 0x013, 0x112, 0x052, 0x007, 0x106, 0x046, 0x016,
  0x181, 0x0c1, 0x1c0, 0x091, 0x190, 0x0d0, 0x085, 0x184, 0x0c4, 0x0a8,
  0x0a2, 0x08a, 0x02a,
];
const CODE39_ASTERISK = 0x094;
const CODE39_CHAR_MAP = new Map(CODE39_ENCODINGS.map((enc, idx) => [enc, CODE39_ALPHABET[idx]]));

// ITF tables (digits 0..9, 5 elements each with 2 wide and 3 narrow)
const ITF_PATTERNS = [
  [1, 1, 2, 2, 1], // 0
  [2, 1, 1, 1, 2], // 1
  [1, 2, 1, 1, 2], // 2
  [2, 2, 1, 1, 1], // 3
  [1, 1, 2, 1, 2], // 4
  [2, 1, 2, 1, 1], // 5
  [1, 2, 2, 1, 1], // 6
  [1, 1, 1, 2, 2], // 7
  [2, 1, 1, 2, 1], // 8
  [1, 2, 1, 2, 1], // 9
];

// EAN/UPC L and G patterns (4 runs summing to 7 modules)
const EAN_L_PATTERNS = [
  [3, 2, 1, 1], [2, 2, 2, 1], [2, 1, 2, 2], [1, 4, 1, 1], [1, 1, 3, 2],
  [1, 2, 3, 1], [1, 1, 1, 4], [1, 3, 1, 2], [1, 2, 1, 3], [3, 1, 1, 2],
];
const EAN_LG_PATTERNS = [
  ...EAN_L_PATTERNS,
  ...EAN_L_PATTERNS.map((p) => [...p].reverse()),
];
const EAN13_FIRST_DIGITS = [0x00, 0x0b, 0x0d, 0x0e, 0x13, 0x19, 0x1c, 0x15, 0x16, 0x1a];

// Codabar tables (7 elements: 4 bars + 3 spaces)
const CODABAR_ALPHABET = '0123456789-$:/.+ABCD';
const CODABAR_ENCODINGS = [
  0x003, 0x006, 0x009, 0x060, 0x012, 0x042, 0x021, 0x024, 0x030, 0x048,
  0x00c, 0x018, 0x045, 0x051, 0x054, 0x015, 0x01a, 0x029, 0x00b, 0x00e,
];
const CODABAR_CHAR_MAP = new Map(CODABAR_ENCODINGS.map((enc, idx) => [enc, CODABAR_ALPHABET[idx]]));

/**
 * Sample a multi-line averaged grayscale scanline centered at (cx, cy) along angleDeg.
 */
export function sampleScanline(gray, width, height, cx, cy, angleDeg, halfBand = 2) {
  const rad = (angleDeg * Math.PI) / 180;
  const dx = Math.cos(rad);
  const dy = Math.sin(rad);
  const px = -dy;
  const py = dx;

  // Find t range strictly inside image bounds [0.5, width - 1.5] x [0.5, height - 1.5]
  // Reserve margin for perpendicular band offsets so samples stay in bounds
  const pad = halfBand + 1.5;
  const minX = pad;
  const maxX = width - 1 - pad;
  const minY = pad;
  const maxY = height - 1 - pad;
  if (maxX <= minX || maxY <= minY) return null;

  let tMin = -Infinity;
  let tMax = Infinity;

  if (Math.abs(dx) > 1e-6) {
    const tx1 = (minX - cx) / dx;
    const tx2 = (maxX - cx) / dx;
    tMin = Math.max(tMin, Math.min(tx1, tx2));
    tMax = Math.min(tMax, Math.max(tx1, tx2));
  } else if (cx < minX || cx > maxX) {
    return null;
  }

  if (Math.abs(dy) > 1e-6) {
    const ty1 = (minY - cy) / dy;
    const ty2 = (maxY - cy) / dy;
    tMin = Math.max(tMin, Math.min(ty1, ty2));
    tMax = Math.min(tMax, Math.max(ty1, ty2));
  } else if (cy < minY || cy > maxY) {
    return null;
  }

  const startT = Math.ceil(tMin);
  const endT = Math.floor(tMax);
  const len = endT - startT + 1;
  if (len < 48) return null;

  const signal = new Float32Array(len);
  const bandCount = halfBand * 2 + 1;

  for (let i = 0; i < len; i += 1) {
    const t = startT + i;
    const bx = cx + t * dx;
    const by = cy + t * dy;
    let sum = 0;

    for (let b = -halfBand; b <= halfBand; b += 1) {
      const sx = bx + b * px;
      const sy = by + b * py;
      const x0 = sx | 0;
      const y0 = sy | 0;
      const fx = sx - x0;
      const fy = sy - y0;
      const idx = y0 * width + x0;
      const v00 = gray[idx];
      const v10 = gray[idx + 1];
      const v01 = gray[idx + width];
      const v11 = gray[idx + width + 1];
      const top = v00 + (v10 - v00) * fx;
      const bot = v01 + (v11 - v01) * fx;
      sum += top + (bot - top) * fy;
    }

    signal[i] = sum / bandCount;
  }

  return signal;
}

/**
 * Apply 1D unsharp sharpening along scanline to recover blurry edges.
 */
export function sharpenSignal(signal) {
  const n = signal.length;
  const out = new Float32Array(n);
  out[0] = signal[0];
  out[n - 1] = signal[n - 1];
  for (let i = 1; i < n - 1; i += 1) {
    const v = 1.7 * signal[i] - 0.35 * (signal[i - 1] + signal[i + 1]);
    out[i] = v < 0 ? 0 : v > 255 ? 255 : v;
  }
  return out;
}

/**
 * Compute sliding-window min and max in O(N) using monotonic deques.
 */
function computeSlidingMinMax(signal, radius) {
  const n = signal.length;
  const localMin = new Float32Array(n);
  const localMax = new Float32Array(n);
  const minDeque = new Int32Array(n);
  const maxDeque = new Int32Array(n);
  let minHead = 0;
  let minTail = 0;
  let maxHead = 0;
  let maxTail = 0;

  // Prime first `radius` elements
  const initialEnd = Math.min(n, radius + 1);
  for (let i = 0; i < initialEnd; i += 1) {
    const val = signal[i];
    while (minTail > minHead && signal[minDeque[minTail - 1]] >= val) minTail -= 1;
    minDeque[minTail++] = i;
    while (maxTail > maxHead && signal[maxDeque[maxTail - 1]] <= val) maxTail -= 1;
    maxDeque[maxTail++] = i;
  }

  for (let i = 0; i < n; i += 1) {
    const right = i + radius;
    if (right < n && right >= initialEnd) {
      const val = signal[right];
      while (minTail > minHead && signal[minDeque[minTail - 1]] >= val) minTail -= 1;
      minDeque[minTail++] = right;
      while (maxTail > maxHead && signal[maxDeque[maxTail - 1]] <= val) maxTail -= 1;
      maxDeque[maxTail++] = right;
    }

    const leftBound = i - radius;
    while (minDeque[minHead] < leftBound) minHead += 1;
    while (maxDeque[maxHead] < leftBound) maxHead += 1;

    localMin[i] = signal[minDeque[minHead]];
    localMax[i] = signal[maxDeque[maxHead]];
  }

  return { localMin, localMax };
}

/**
 * Convert a 1D luminance signal into fractional-width bar/space runs via adaptive thresholding.
 */
export function extractSubPixelRuns(signal, options = {}) {
  const n = signal.length;
  if (n < 32) return null;

  const minContrast = options.minContrast ?? 16;
  const thresholdBias = options.thresholdBias ?? 0.5;
  const inverted = options.inverted === true;
  const radius = options.windowRadius ?? Math.min(120, Math.max(26, Math.round(n / 13)));

  const { localMin, localMax } = computeSlidingMinMax(signal, radius);

  // Signed distance from local adaptive threshold: positive = light/background, negative = dark/bar
  const diff = new Float32Array(n);
  for (let i = 0; i < n; i += 1) {
    const range = localMax[i] - localMin[i];
    if (range < minContrast) {
      diff[i] = 1; // Flat regions are forced to background quiet zone
    } else {
      const thresh = localMin[i] + range * thresholdBias;
      const d = signal[i] - thresh;
      diff[i] = inverted ? -d : d;
    }
  }

  const edges = [];
  const startIsDark = diff[0] < 0;
  for (let i = 0; i < n - 1; i += 1) {
    const d0 = diff[i];
    const d1 = diff[i + 1];
    if ((d0 < 0 && d1 >= 0) || (d0 >= 0 && d1 < 0)) {
      const denom = Math.abs(d0) + Math.abs(d1);
      const frac = denom > 1e-6 ? Math.abs(d0) / denom : 0.5;
      edges.push({ pos: i + frac, toDark: d1 < 0 });
    }
  }

  if (edges.length < 8) return null;

  const widths = [];
  const isDark = [];

  // Leading run from 0 to first edge
  widths.push(Math.max(0.5, edges[0].pos));
  isDark.push(startIsDark);

  for (let k = 0; k < edges.length - 1; k += 1) {
    const w = edges[k + 1].pos - edges[k].pos;
    widths.push(w);
    isDark.push(edges[k].toDark);
  }

  // Trailing run from last edge to N - 1
  widths.push(Math.max(0.5, n - 1 - edges[edges.length - 1].pos));
  isDark.push(edges[edges.length - 1].toDark);

  return { widths, isDark };
}

function matchCode128Symbol(widths, offset, allowedStartOnly = false) {
  const b1 = widths[offset];
  const s1 = widths[offset + 1];
  const b2 = widths[offset + 2];
  const s2 = widths[offset + 3];
  const b3 = widths[offset + 4];
  const s3 = widths[offset + 5];
  const total = b1 + s1 + b2 + s2 + b3 + s3;
  if (total < 6.5) return null;

  const scale = 11 / total;
  const nt1 = (b1 + s1) * scale;
  const nt2 = (s1 + b2) * scale;
  const nt3 = (b2 + s2) * scale;
  const nt4 = (s2 + b3) * scale;
  const nb1 = b1 * scale;
  const ns1 = s1 * scale;
  const nb2 = b2 * scale;
  const ns2 = s2 * scale;
  const nb3 = b3 * scale;
  const ns3 = s3 * scale;

  const startIdx = allowedStartOnly ? CODE128_START_A : 0;
  const endIdx = allowedStartOnly ? CODE128_START_C : CODE128_STOP;

  let bestCode = -1;
  let bestScore = Infinity;

  for (let code = startIdx; code <= endIdx; code += 1) {
    const m = CODE128_METRICS[code];
    const p = m.p;

    const dt1 = Math.abs(nt1 - m.t1);
    const dt2 = Math.abs(nt2 - m.t2);
    const dt3 = Math.abs(nt3 - m.t3);
    const dt4 = Math.abs(nt4 - m.t4);
    if (dt1 > 0.85 || dt2 > 0.85 || dt3 > 0.85 || dt4 > 0.85) continue;

    // Individual bar/space variance check (relaxed for thermal ink gain/exposure)
    const db1 = Math.abs(nb1 - p[0]);
    const ds1 = Math.abs(ns1 - p[1]);
    const db2 = Math.abs(nb2 - p[2]);
    const ds2 = Math.abs(ns2 - p[3]);
    const db3 = Math.abs(nb3 - p[4]);
    const ds3 = Math.abs(ns3 - p[5]);
    if (Math.max(db1, ds1, db2, ds2, db3, ds3) > 1.05) continue;

    // Combine edge-to-edge error (primary) + element error (disambiguates identical t1..t4 pairs)
    const edgeErr = dt1 + dt2 + dt3 + dt4;
    const elemErr = (db1 + ds1 + db2 + ds2 + db3 + ds3) * 0.25;
    const score = edgeErr + elemErr;
    if (score < bestScore) {
      bestScore = score;
      bestCode = code;
    }
  }

  if (bestCode < 0 || bestScore > 2.45) return null;
  return { code: bestCode, moduleWidth: total / 11, score: bestScore };
}

function decodeCode128Direction(widths, isDark) {
  const len = widths.length;
  for (let i = 0; i <= len - 20; i += 1) {
    if (!isDark[i]) continue;

    const startMatch = matchCode128Symbol(widths, i, true);
    if (!startMatch) continue;

    // Quiet zone check before start symbol (>= 3.5x module, or scanline starts right in quiet space)
    if (i > 0 && widths[i - 1] < startMatch.moduleWidth * 3.5) continue;

    const codes = [startMatch.code];
    let pos = i + 6;
    let prevMod = startMatch.moduleWidth;
    let validChain = true;
    let totalScore = startMatch.score;

    while (pos + 6 <= len) {
      const sym = matchCode128Symbol(widths, pos, false);
      if (!sym) {
        validChain = false;
        break;
      }

      const ratio = sym.moduleWidth / prevMod;
      if (ratio < 0.62 || ratio > 1.62) {
        validChain = false;
        break;
      }

      totalScore += sym.score;
      codes.push(sym.code);
      if (sym.code === CODE128_STOP) {
        // Verify trailing 2-module stop bar + trailing quiet zone
        if (pos + 6 >= len) {
          validChain = false;
          break;
        }
        const stopBarRatio = widths[pos + 6] / sym.moduleWidth;
        if (stopBarRatio < 0.7 || stopBarRatio > 3.6) {
          validChain = false;
          break;
        }
        if (pos + 7 < len && widths[pos + 7] < sym.moduleWidth * 3.5) {
          validChain = false;
          break;
        }
        break;
      }

      if (sym.code >= CODE128_START_A) {
        validChain = false;
        break;
      }

      prevMod = prevMod * 0.5 + sym.moduleWidth * 0.5;
      pos += 6;
    }

    if (!validChain || codes[codes.length - 1] !== CODE128_STOP || codes.length < 4) continue;

    // Verify Mod-103 checksum (last before STOP is check code)
    const checkCode = codes[codes.length - 2];
    let checksum = codes[0];
    for (let k = 1; k < codes.length - 2; k += 1) {
      checksum += k * codes[k];
    }
    if (checksum % 103 !== checkCode) continue;

    // Interpret payload symbols (excluding start, checkCode, stop)
    let codeSet =
      codes[0] === CODE128_START_A
        ? CODE128_CODE_A
        : codes[0] === CODE128_START_B
          ? CODE128_CODE_B
          : CODE128_CODE_C;

    let text = '';
    let shifted = false;
    let upperMode = false;
    let shiftUpper = false;

    for (let k = 1; k < codes.length - 2; k += 1) {
      const c = codes[k];
      const unshiftAfter = shifted;
      shifted = false;

      if (codeSet === CODE128_CODE_A) {
        if (c < 64) {
          text += String.fromCharCode(32 + c + (shiftUpper !== upperMode ? 128 : 0));
          shiftUpper = false;
        } else if (c < 96) {
          const ch = c - 64;
          if (ch >= 32 || ch === 9 || ch === 10 || ch === 13) {
            text += String.fromCharCode(ch + (shiftUpper !== upperMode ? 128 : 0));
          }
          shiftUpper = false;
        } else if (c === CODE128_FNC_4_OR_A(CODE128_CODE_A)) {
          if (shiftUpper) {
            upperMode = !upperMode;
            shiftUpper = false;
          } else {
            shiftUpper = true;
          }
        } else if (c === CODE128_SHIFT) {
          shifted = true;
          codeSet = CODE128_CODE_B;
        } else if (c === CODE128_CODE_B) {
          codeSet = CODE128_CODE_B;
        } else if (c === CODE128_CODE_C) {
          codeSet = CODE128_CODE_C;
        }
      } else if (codeSet === CODE128_CODE_B) {
        if (c < 96) {
          text += String.fromCharCode(32 + c + (shiftUpper !== upperMode ? 128 : 0));
          shiftUpper = false;
        } else if (c === CODE128_CODE_B) {
          // FNC4_B
          if (shiftUpper) {
            upperMode = !upperMode;
            shiftUpper = false;
          } else {
            shiftUpper = true;
          }
        } else if (c === CODE128_SHIFT) {
          shifted = true;
          codeSet = CODE128_CODE_A;
        } else if (c === CODE128_CODE_A) {
          codeSet = CODE128_CODE_A;
        } else if (c === CODE128_CODE_C) {
          codeSet = CODE128_CODE_C;
        }
      } else if (codeSet === CODE128_CODE_C) {
        if (c < 100) {
          text += c < 10 ? `0${c}` : String(c);
        } else if (c === CODE128_CODE_A) {
          codeSet = CODE128_CODE_A;
        } else if (c === CODE128_CODE_B) {
          codeSet = CODE128_CODE_B;
        }
      }

      if (unshiftAfter) {
        codeSet = codeSet === CODE128_CODE_A ? CODE128_CODE_B : CODE128_CODE_A;
      }
    }

    if (text.length > 0 && /^[\x20-\x7E]+$/.test(text)) {
      return {
        text,
        format: 'CODE_128',
        verified: true,
        score: totalScore / codes.length,
      };
    }
  }
  return null;
}

function CODE128_FNC_4_OR_A(set) {
  return set === CODE128_CODE_A ? CODE128_CODE_A : CODE128_CODE_B;
}

function matchEanDigit(widths, offset, patterns) {
  const a = widths[offset];
  const b = widths[offset + 1];
  const c = widths[offset + 2];
  const d = widths[offset + 3];
  const total = a + b + c + d;
  if (total < 3.5) return -1;

  const s = 7 / total;
  const na = a * s;
  const nb = b * s;
  const nc = c * s;
  const nd = d * s;
  const t1 = (a + b) * s;
  const t2 = (b + c) * s;

  let best = -1;
  let bestErr = 1.65;
  for (let i = 0; i < patterns.length; i += 1) {
    const p = patterns[i];
    const et1 = Math.abs(t1 - (p[0] + p[1]));
    const et2 = Math.abs(t2 - (p[1] + p[2]));
    if (et1 > 0.72 || et2 > 0.72) continue;

    const eElem =
      Math.abs(na - p[0]) + Math.abs(nb - p[1]) + Math.abs(nc - p[2]) + Math.abs(nd - p[3]);
    if (Math.max(Math.abs(na - p[0]), Math.abs(nb - p[1]), Math.abs(nc - p[2]), Math.abs(nd - p[3])) > 0.95) {
      continue;
    }
    const err = et1 + et2 + eElem * 0.25;
    if (err < bestErr) {
      bestErr = err;
      best = i;
    }
  }
  return best;
}

function verifyUpcEanChecksum(digits) {
  let sum = 0;
  const n = digits.length;
  for (let i = n - 2; i >= 0; i -= 2) {
    sum += Number(digits[i]) * 3;
  }
  for (let i = n - 3; i >= 0; i -= 2) {
    sum += Number(digits[i]);
  }
  const expected = (10 - (sum % 10)) % 10;
  return expected === Number(digits[n - 1]);
}

function isUniformGuard(widths, offset, count, expectedMod) {
  let sum = 0;
  for (let k = 0; k < count; k += 1) {
    const r = widths[offset + k] / expectedMod;
    if (r < 0.42 || r > 1.95) return false;
    sum += widths[offset + k];
  }
  return Math.abs(sum / count - expectedMod) / expectedMod < 0.45;
}

function decodeEanDirection(widths, isDark) {
  const len = widths.length;
  // Minimum runs: EAN-8 = 3 + 16 + 5 + 16 + 3 = 43, EAN-13 = 3 + 24 + 5 + 24 + 3 = 59
  for (let i = 0; i <= len - 43; i += 1) {
    if (!isDark[i]) continue;

    const g1 = widths[i];
    const g2 = widths[i + 1];
    const g3 = widths[i + 2];
    const mod = (g1 + g2 + g3) / 3;
    if (mod < 0.65) continue;
    if (!isUniformGuard(widths, i, 3, mod)) continue;
    if (i > 0 && widths[i - 1] < mod * 3.0) continue;

    // Try EAN-13 (6 left + 5 center + 6 right + 3 end = 59 runs)
    if (i + 59 <= len) {
      let ok = true;
      let lgMask = 0;
      let digits = '';
      let pos = i + 3;

      for (let d = 0; d < 6; d += 1) {
        const idx = matchEanDigit(widths, pos, EAN_LG_PATTERNS);
        if (idx < 0) {
          ok = false;
          break;
        }
        digits += String(idx % 10);
        if (idx >= 10) lgMask |= 1 << (5 - d);
        pos += 4;
      }

      if (ok) {
        const firstDigit = EAN13_FIRST_DIGITS.indexOf(lgMask);
        if (firstDigit >= 0 && isUniformGuard(widths, pos, 5, mod)) {
          pos += 5;
          let rightDigits = '';
          for (let d = 0; d < 6; d += 1) {
            const idx = matchEanDigit(widths, pos, EAN_L_PATTERNS);
            if (idx < 0) {
              ok = false;
              break;
            }
            rightDigits += String(idx);
            pos += 4;
          }
          if (
            ok &&
            isUniformGuard(widths, pos, 3, mod) &&
            (pos + 3 >= len || widths[pos + 3] >= mod * 3.0)
          ) {
            const full = `${firstDigit}${digits}${rightDigits}`;
            if (verifyUpcEanChecksum(full)) {
              return { text: full, format: 'EAN_13', verified: true, score: 0.2 };
            }
          }
        }
      }
    }

    // Try EAN-8 (4 left + 5 center + 4 right + 3 end = 43 runs)
    if (i + 43 <= len) {
      let ok = true;
      let digits = '';
      let pos = i + 3;

      for (let d = 0; d < 4; d += 1) {
        const idx = matchEanDigit(widths, pos, EAN_L_PATTERNS);
        if (idx < 0) {
          ok = false;
          break;
        }
        digits += String(idx);
        pos += 4;
      }

      if (ok && isUniformGuard(widths, pos, 5, mod)) {
        pos += 5;
        for (let d = 0; d < 4; d += 1) {
          const idx = matchEanDigit(widths, pos, EAN_L_PATTERNS);
          if (idx < 0) {
            ok = false;
            break;
          }
          digits += String(idx);
          pos += 4;
        }
        if (
          ok &&
          isUniformGuard(widths, pos, 3, mod) &&
          (pos + 3 >= len || widths[pos + 3] >= mod * 3.0) &&
          verifyUpcEanChecksum(digits)
        ) {
          return { text: digits, format: 'EAN_8', verified: true, score: 0.2 };
        }
      }
    }
  }
  return null;
}

/**
 * Classify 9 elements into a 9-bit wide/narrow mask (3 wide out of 9) using optimal gap split.
 */
function classifyNineElements(widths, offset) {
  // Find threshold separating the 6 smallest from the 3 largest runs
  const sorted = [];
  for (let k = 0; k < 9; k += 1) sorted.push(widths[offset + k]);
  sorted.sort((a, b) => a - b);

  const narrowMax = sorted[5];
  const wideMin = sorted[6];
  if (narrowMax <= 0 || wideMin < narrowMax * 1.45) return null;
  if (sorted[8] > wideMin * 2.1 || narrowMax > sorted[0] * 2.1) return null;

  const split = (narrowMax + wideMin) * 0.5;
  let pattern = 0;
  for (let k = 0; k < 9; k += 1) {
    if (widths[offset + k] > split) {
      pattern |= 1 << (8 - k);
    }
  }
  return { pattern, narrowAvg: (sorted[0] + sorted[5]) * 0.5 };
}

function decodeCode39Direction(widths, isDark) {
  const len = widths.length;
  for (let i = 0; i <= len - 29; i += 1) {
    if (!isDark[i]) continue;
    const startCls = classifyNineElements(widths, i);
    if (!startCls || startCls.pattern !== CODE39_ASTERISK) continue;
    if (i > 0 && widths[i - 1] < startCls.narrowAvg * 3.0) continue;

    let pos = i + 9;
    let narrowRef = startCls.narrowAvg;
    let decoded = '';
    let foundStop = false;

    while (pos + 9 < len) {
      const gap = widths[pos];
      if (gap < narrowRef * 0.35 || gap > narrowRef * 3.5) break;
      pos += 1;
      if (pos + 9 > len) break;

      const cls = classifyNineElements(widths, pos);
      if (!cls) break;
      const ratio = cls.narrowAvg / narrowRef;
      if (ratio < 0.58 || ratio > 1.72) break;

      if (cls.pattern === CODE39_ASTERISK) {
        if (pos + 9 >= len || widths[pos + 9] >= cls.narrowAvg * 3.0) {
          foundStop = true;
        }
        break;
      }

      const ch = CODE39_CHAR_MAP.get(cls.pattern);
      if (!ch) break;
      decoded += ch;
      narrowRef = narrowRef * 0.5 + cls.narrowAvg * 0.5;
      pos += 9;
    }

    if (foundStop && decoded.length >= 3) {
      return { text: decoded, format: 'CODE_39', verified: false, score: 0.4 };
    }
  }
  return null;
}

function matchItfFive(runs) {
  const sorted = [...runs].sort((a, b) => a - b);
  const narrowMax = sorted[2];
  const wideMin = sorted[3];
  if (narrowMax <= 0 || wideMin < narrowMax * 1.45) return -1;
  if (sorted[4] > wideMin * 2.1 || narrowMax > sorted[0] * 2.1) return -1;

  const split = (narrowMax + wideMin) * 0.5;
  const bits = runs.map((v) => (v > split ? 2 : 1));
  for (let d = 0; d < 10; d += 1) {
    const p = ITF_PATTERNS[d];
    if (
      p[0] === bits[0] &&
      p[1] === bits[1] &&
      p[2] === bits[2] &&
      p[3] === bits[3] &&
      p[4] === bits[4]
    ) {
      return d;
    }
  }
  return -1;
}

function decodeItfDirection(widths, isDark) {
  const len = widths.length;
  // Minimum 6 digits: 4 start + 30 middle + 3 stop = 37 runs
  for (let i = 0; i <= len - 37; i += 1) {
    if (!isDark[i]) continue;
    const narrow = (widths[i] + widths[i + 1] + widths[i + 2] + widths[i + 3]) / 4;
    if (narrow < 0.6) continue;
    if (!isUniformGuard(widths, i, 4, narrow)) continue;
    if (i > 0 && widths[i - 1] < narrow * 4.5) continue;

    let pos = i + 4;
    let digits = '';
    let foundStop = false;

    while (pos + 3 <= len) {
      // Check Stop pattern: wide bar (~2-3x), narrow space (1x), narrow bar (1x)
      const s0 = widths[pos] / narrow;
      const s1 = widths[pos + 1] / narrow;
      const s2 = widths[pos + 2] / narrow;
      if (
        s0 >= 1.55 &&
        s0 <= 4.0 &&
        s1 >= 0.45 &&
        s1 <= 1.65 &&
        s2 >= 0.45 &&
        s2 <= 1.65 &&
        (pos + 3 >= len || widths[pos + 3] >= narrow * 4.5)
      ) {
        foundStop = true;
        break;
      }

      if (pos + 10 > len) break;
      const blackRuns = [
        widths[pos],
        widths[pos + 2],
        widths[pos + 4],
        widths[pos + 6],
        widths[pos + 8],
      ];
      const whiteRuns = [
        widths[pos + 1],
        widths[pos + 3],
        widths[pos + 5],
        widths[pos + 7],
        widths[pos + 9],
      ];
      const d1 = matchItfFive(blackRuns);
      const d2 = matchItfFive(whiteRuns);
      if (d1 < 0 || d2 < 0) break;

      digits += `${d1}${d2}`;
      pos += 10;
    }

    if (foundStop && digits.length >= 6 && digits.length % 2 === 0) {
      return { text: digits, format: 'ITF', verified: false, score: 0.45 };
    }
  }
  return null;
}

function classifyCodabarChar(widths, offset) {
  let min = Infinity;
  let max = 0;
  for (let k = 0; k < 7; k += 1) {
    const v = widths[offset + k];
    if (v < min) min = v;
    if (v > max) max = v;
  }
  if (min <= 0 || max < min * 1.45) return null;
  const split = (min + max) * 0.5;
  let pattern = 0;
  let wideCount = 0;
  let narrowSum = 0;
  let narrowCount = 0;
  for (let k = 0; k < 7; k += 1) {
    if (widths[offset + k] > split) {
      pattern |= 1 << (6 - k);
      wideCount += 1;
    } else {
      narrowSum += widths[offset + k];
      narrowCount += 1;
    }
  }
  if (wideCount < 2 || wideCount > 3 || narrowCount === 0) return null;
  const ch = CODABAR_CHAR_MAP.get(pattern);
  return ch ? { ch, narrowAvg: narrowSum / narrowCount } : null;
}

function decodeCodabarDirection(widths, isDark) {
  const len = widths.length;
  for (let i = 0; i <= len - 23; i += 1) {
    if (!isDark[i]) continue;
    const startCls = classifyCodabarChar(widths, i);
    if (!startCls || !'ABCD'.includes(startCls.ch)) continue;
    if (i > 0 && widths[i - 1] < startCls.narrowAvg * 3.5) continue;

    let pos = i + 7;
    let narrowRef = startCls.narrowAvg;
    let text = startCls.ch;
    let foundStop = false;

    while (pos + 8 <= len) {
      const gap = widths[pos];
      if (gap < narrowRef * 0.35 || gap > narrowRef * 3.5) break;
      pos += 1;
      const cls = classifyCodabarChar(widths, pos);
      if (!cls) break;
      text += cls.ch;
      narrowRef = narrowRef * 0.5 + cls.narrowAvg * 0.5;
      if ('ABCD'.includes(cls.ch)) {
        if (pos + 7 >= len || widths[pos + 7] >= cls.narrowAvg * 3.5) {
          foundStop = true;
        }
        break;
      }
      pos += 7;
    }

    if (foundStop && text.length >= 4) {
      return { text, format: 'CODABAR', verified: false, score: 0.45 };
    }
  }
  return null;
}

function decodeRunsAnySymbology(widths, isDark) {
  // Always prioritize checksum-verified formats first
  return (
    decodeCode128Direction(widths, isDark) ||
    decodeEanDirection(widths, isDark) ||
    decodeCode39Direction(widths, isDark) ||
    decodeItfDirection(widths, isDark) ||
    decodeCodabarDirection(widths, isDark)
  );
}

function decodeSignal(signal, options = {}) {
  const thresholdBiases = options.thresholdBiases || [0.5];
  const tryInverted = options.tryInverted !== false;
  const polarities = tryInverted ? [false, true] : [false];

  for (const bias of thresholdBiases) {
    for (const inverted of polarities) {
      const runs = extractSubPixelRuns(signal, {
        thresholdBias: bias,
        inverted,
        minContrast: options.minContrast ?? 16,
      });
      if (!runs) continue;

      // Forward scan
      const forwardHit = decodeRunsAnySymbology(runs.widths, runs.isDark);
      if (forwardHit) return forwardHit;

      // Reverse scan (180-degree upside-down orientation)
      const revWidths = [...runs.widths].reverse();
      const revDark = [...runs.isDark].reverse();
      const reverseHit = decodeRunsAnySymbology(revWidths, revDark);
      if (reverseHit) return reverseHit;
    }
  }
  return null;
}

/**
 * Decode 1D barcodes from a grayscale buffer using multi-angle, multi-band sub-pixel scanlines.
 */
export function decode1DFromGrayscale(gray, width, height, options = {}) {
  if (!gray || width < 48 || height < 12) return null;

  const thorough = options.thorough === true;
  const angles =
    options.angles ||
    (thorough
      ? [0, -4, 4, -8, 8, 90, -14, 14, -22, 22, -32, 32, -45, 45, 82, 98, 74, 106]
      : [0, -6, 6, -12, 12, 90, -22, 22, -35, 35, 80, 100]);

  const offsetFractions =
    options.offsetFractions ||
    (thorough
      ? [0, -0.1, 0.1, -0.2, 0.2, -0.3, 0.3, -0.4, 0.4]
      : [0, -0.14, 0.14, -0.28, 0.28]);

  const halfBand = Math.min(2, Math.max(0, Math.floor((Math.min(width, height) - 4) / 4)));
  const consensusMap = new Map();
  const thresholdBiases = thorough ? [0.5, 0.36, 0.64] : [0.5];

  const cx0 = width * 0.5;
  const cy0 = height * 0.5;

  for (const angle of angles) {
    const rad = (angle * Math.PI) / 180;
    const perpX = -Math.sin(rad);
    const perpY = Math.cos(rad);
    // Span orthogonal to scanline direction
    const orthoSpan = Math.abs(perpX) * width + Math.abs(perpY) * height;

    for (const frac of offsetFractions) {
      const shift = frac * orthoSpan;
      const cx = cx0 + perpX * shift;
      const cy = cy0 + perpY * shift;
      if (cx < 4 || cx > width - 5 || cy < 4 || cy > height - 5) continue;

      const rawSignal = sampleScanline(gray, width, height, cx, cy, angle, halfBand);
      if (!rawSignal) continue;

      let hit = decodeSignal(rawSignal, {
        thresholdBiases,
        tryInverted: thorough || frac === 0,
        minContrast: thorough ? 14 : 18,
      });

      if (!hit && thorough) {
        const sharp = sharpenSignal(rawSignal);
        hit = decodeSignal(sharp, {
          thresholdBiases: [0.5, 0.3, 0.7],
          tryInverted: true,
          minContrast: 14,
        });
      }

      if (!hit) continue;

      // Checksummed formats (Code 128, EAN-13, EAN-8) are accepted immediately
      if (hit.verified) {
        return {
          text: hit.text,
          format: hit.format,
          engine: 'subpixel-1d',
          verified: true,
        };
      }

      // Non-checksummed formats (Code 39, ITF, Codabar) require >= 2 agreeing scanlines
      const key = `${hit.format}:${hit.text}`;
      const count = (consensusMap.get(key) || 0) + 1;
      consensusMap.set(key, count);
      if (count >= 2) {
        return {
          text: hit.text,
          format: hit.format,
          engine: 'subpixel-1d',
          verified: true,
        };
      }
    }
  }

  return null;
}
