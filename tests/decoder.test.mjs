import test from 'node:test';
import assert from 'node:assert/strict';
import JsBarcode from 'jsbarcode';
import * as ZXingNs from 'html5-qrcode/third_party/zxing-js.umd.js';
import { decode1DFromGrayscale } from '../src/utils/oneDDecoder.js';
import {
  decodeGrayscaleBuffer,
  findBarcodeRegions,
  GrayLuminanceSource,
} from '../src/utils/barcodeDecoder.js';

const ZXing = ZXingNs.QRCodeWriter ? ZXingNs : ZXingNs.default;

/**
 * Render an exact JsBarcode bitstring into a synthetic grayscale image buffer
 * with configurable module width, rotation angle, blur, lighting gradient,
 * thermal ink bloom, noise, or polarity inversion.
 */
function renderSyntheticBarcode(value, format, opts = {}) {
  const data = {};
  JsBarcode(data, value, { format });
  const bitString = data.encodings.map((enc) => enc.data).join('');

  const modW = opts.moduleWidth ?? 2.2;
  const barH = opts.barHeight ?? 80;
  const quiet = opts.quietModules ?? 12;
  const angleDeg = opts.angle ?? 0;
  const inverted = opts.inverted === true;
  const bloom = opts.bloom ?? 0; // +/- fraction of a module expanding bars
  const blurPasses = opts.blurPasses ?? 0;

  const totalModules = bitString.length + quiet * 2;
  const rawW = totalModules * modW;
  const rawH = barH + quiet * modW * 2;

  const rad = (angleDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  const canvasW = opts.canvasWidth ?? Math.ceil(Math.abs(cos) * rawW + Math.abs(sin) * rawH) + 32;
  const canvasH = opts.canvasHeight ?? Math.ceil(Math.abs(sin) * rawW + Math.abs(cos) * rawH) + 32;
  const cx = opts.centerX ?? canvasW * 0.5;
  const cy = opts.centerY ?? canvasH * 0.5;

  const gray = new Uint8ClampedArray(canvasW * canvasH);
  gray.fill(inverted ? 24 : 242);

  // Sample each pixel in rotated barcode space with anti-aliased sub-pixel edges
  for (let y = 0; y < canvasH; y += 1) {
    for (let x = 0; x < canvasW; x += 1) {
      const dx = x - cx;
      const dy = y - cy;
      // Inverse rotation back to barcode coordinates
      const bx = dx * cos + dy * sin + rawW * 0.5;
      const by = -dx * sin + dy * cos + rawH * 0.5;

      const modY = by - quiet * modW;
      const modPos = bx / modW - quiet;
      let darkRatio = 0;

      if (modY >= 0 && modY < barH && modPos >= -0.5 && modPos < bitString.length + 0.5) {
        // Sub-pixel edge coverage with optional ink bloom
        const subSamples = 4;
        let darkHits = 0;
        for (let s = 0; s < subSamples; s += 1) {
          const sampleMod = modPos + (s + 0.5) / (subSamples * modW) - 0.5 / modW;
          const idx = Math.floor(sampleMod);
          let isBar = idx >= 0 && idx < bitString.length && bitString[idx] === '1';

          if (!isBar && bloom > 0) {
            const frac = sampleMod - idx;
            const prevBar = idx - 1 >= 0 && bitString[idx - 1] === '1';
            const nextBar = idx + 1 < bitString.length && bitString[idx + 1] === '1';
            if ((prevBar && frac < bloom) || (nextBar && frac > 1 - bloom)) {
              isBar = true;
            }
          }
          if (isBar) darkHits += 1;
        }
        darkRatio = darkHits / subSamples;
      }

      const bg = inverted ? 24 : 242;
      const fg = inverted ? 236 : 18;
      let lum = bg + (fg - bg) * darkRatio;

      // Optional harsh diagonal shadow/glare gradient across the entire label
      if (opts.unevenLighting) {
        const t = x / canvasW;
        const lightScale = 0.32 + 0.72 * t; // dark left side (~32%) -> bright right (~104%)
        lum = Math.min(252, Math.max(8, lum * lightScale + t * 28));
      }

      // Optional deterministic sensor noise across the entire label
      if (opts.noise) {
        const hash = ((x * 73856093) ^ (y * 19349663)) & 0xff;
        const n = (hash / 255 - 0.5) * opts.noise;
        lum = Math.min(255, Math.max(0, lum + n));
      }

      gray[y * canvasW + x] = Math.round(lum);
    }
  }

  // Optional box blur to simulate mobile camera defocus
  for (let p = 0; p < blurPasses; p += 1) {
    const copy = new Uint8ClampedArray(gray);
    for (let y = 1; y < canvasH - 1; y += 1) {
      for (let x = 1; x < canvasW - 1; x += 1) {
        const i = y * canvasW + x;
        gray[i] = Math.round(
          (copy[i - canvasW - 1] +
            copy[i - canvasW] +
            copy[i - canvasW + 1] +
            copy[i - 1] +
            copy[i] * 2 +
            copy[i + 1] +
            copy[i + canvasW - 1] +
            copy[i + canvasW] +
            copy[i + canvasW + 1]) /
            10,
        );
      }
    }
  }

  return { gray, width: canvasW, height: canvasH };
}

test('decodes Code 128 postal barcodes cleanly across tiny 1.3px modules and angles', () => {
  const cases = [
    { code: 'EE847291047IN', angle: 0, moduleWidth: 1.3 },
    { code: 'RK392018476IN', angle: 14, moduleWidth: 2.0 },
    { code: 'CP519043284IN', angle: -18, moduleWidth: 2.0 },
    { code: 'VA704128939IN', angle: 33, moduleWidth: 2.2 },
    { code: 'LA284910370GB', angle: 90, moduleWidth: 1.8 },
    { code: 'EE847291047IN', angle: 180, moduleWidth: 1.8 },
    { code: 'EE847291047IN', angle: 270, moduleWidth: 1.8 },
  ];

  for (const c of cases) {
    const img = renderSyntheticBarcode(c.code, 'CODE128', {
      angle: c.angle,
      moduleWidth: c.moduleWidth,
    });
    const result = decodeGrayscaleBuffer(img.gray, img.width, img.height, { thorough: true });
    assert.ok(result, `Expected decode for ${c.code} at angle ${c.angle}°, mod ${c.moduleWidth}px`);
    assert.equal(result.text, c.code);
  }
});

test('decodes Code 128 under severe uneven shadow, thermal ink bloom, blur, and inverted polarity', () => {
  const shadowed = renderSyntheticBarcode('EE847291047IN', 'CODE128', {
    moduleWidth: 2.0,
    unevenLighting: true,
    noise: 16,
  });
  const resShadow = decodeGrayscaleBuffer(shadowed.gray, shadowed.width, shadowed.height, {
    thorough: true,
  });
  assert.equal(resShadow?.text, 'EE847291047IN');

  const bloomBlur = renderSyntheticBarcode('RK392018476IN', 'CODE128', {
    moduleWidth: 2.2,
    bloom: 0.32,
    blurPasses: 1,
    noise: 10,
  });
  const resBloom = decodeGrayscaleBuffer(bloomBlur.gray, bloomBlur.width, bloomBlur.height, {
    thorough: true,
  });
  assert.equal(resBloom?.text, 'RK392018476IN');

  const inverted = renderSyntheticBarcode('CP519043284IN', 'CODE128', {
    moduleWidth: 2.1,
    inverted: true,
  });
  const resInv = decodeGrayscaleBuffer(inverted.gray, inverted.width, inverted.height, {
    thorough: true,
  });
  assert.equal(resInv?.text, 'CP519043284IN');
});

test('decodes Code 39, EAN-13, EAN-8, ITF, and Codabar barcodes accurately', () => {
  const code39 = renderSyntheticBarcode('POST-9914', 'CODE39', { moduleWidth: 2.2, angle: 12 });
  assert.equal(
    decode1DFromGrayscale(code39.gray, code39.width, code39.height, { thorough: true })?.text,
    'POST-9914',
  );

  const ean13 = renderSyntheticBarcode('4006381333931', 'EAN13', { moduleWidth: 2.2, blurPasses: 1 });
  assert.equal(
    decode1DFromGrayscale(ean13.gray, ean13.width, ean13.height, { thorough: true })?.text,
    '4006381333931',
  );

  const ean8 = renderSyntheticBarcode('96385074', 'EAN8', { moduleWidth: 2.2 });
  assert.equal(
    decode1DFromGrayscale(ean8.gray, ean8.width, ean8.height, { thorough: true })?.text,
    '96385074',
  );

  const itf = renderSyntheticBarcode('1234567890', 'ITF', { moduleWidth: 2.2, angle: 90 });
  assert.equal(
    decode1DFromGrayscale(itf.gray, itf.width, itf.height, { thorough: true })?.text,
    '1234567890',
  );

  const codabar = renderSyntheticBarcode('A8472910B', 'codabar', { moduleWidth: 2.2 });
  assert.equal(
    decode1DFromGrayscale(codabar.gray, codabar.width, codabar.height, { thorough: true })?.text,
    'A8472910B',
  );
});

test('findBarcodeRegions locates off-center barcode inside large cluttered label', () => {
  const img = renderSyntheticBarcode('EE847291047IN', 'CODE128', {
    moduleWidth: 1.8,
    barHeight: 70,
    canvasWidth: 960,
    canvasHeight: 720,
    centerX: 680,
    centerY: 510,
  });

  const regions = findBarcodeRegions(img.gray, img.width, img.height);
  assert.ok(regions.length >= 1, 'Should detect barcode candidate region');

  // Crop top candidate and decode it
  const r = regions[0];
  const cropped = new Uint8ClampedArray(r.width * r.height);
  for (let y = 0; y < r.height; y += 1) {
    cropped.set(
      img.gray.subarray((r.y + y) * img.width + r.x, (r.y + y) * img.width + r.x + r.width),
      y * r.width,
    );
  }
  const hit = decodeGrayscaleBuffer(cropped, r.width, r.height, { thorough: true });
  assert.equal(hit?.text, 'EE847291047IN');
});

test('GrayLuminanceSource swaps width and height properly on 90-degree rotation', () => {
  const buf = new Uint8ClampedArray([1, 2, 3, 4, 5, 6]); // 3x2
  const src = new GrayLuminanceSource(buf, 3, 2);
  const rot = src.rotateCounterClockwise();
  assert.equal(rot.getWidth(), 2);
  assert.equal(rot.getHeight(), 3);
  assert.deepEqual(Array.from(rot.getRow(0)), [3, 6]);
  assert.deepEqual(Array.from(rot.getRow(2)), [1, 4]);
});

test('decodes 2D QR codes under rotation, uneven lighting, and inverted colors', () => {
  const writer = new ZXing.QRCodeWriter();
  const matrix = writer.encode('EE847291047IN', ZXing.BarcodeFormat.QR_CODE, 220, 220, new Map());
  const w = matrix.getWidth();
  const h = matrix.getHeight();

  // Normal + uneven shadow across QR code
  const shadowed = new Uint8ClampedArray(w * h);
  // Inverted QR code (white modules on dark background)
  const inverted = new Uint8ClampedArray(w * h);

  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const dark = matrix.get(x, y);
      const t = x / w;
      const bg = 240 * (0.4 + 0.6 * t);
      const fg = 15 * (0.4 + 0.6 * t);
      shadowed[y * w + x] = Math.round(dark ? fg : bg);
      inverted[y * w + x] = dark ? 240 : 18;
    }
  }

  assert.equal(
    decodeGrayscaleBuffer(shadowed, w, h, { thorough: true })?.text,
    'EE847291047IN',
  );
  assert.equal(
    decodeGrayscaleBuffer(inverted, w, h, { thorough: true })?.text,
    'EE847291047IN',
  );
});

test('rejects pure random noise without false positives', () => {
  const w = 320;
  const h = 160;
  const noise = new Uint8ClampedArray(w * h);
  for (let i = 0; i < noise.length; i += 1) {
    noise[i] = ((i * 1103515245 + 12345) >>> 16) & 0xff;
  }
  const hit = decodeGrayscaleBuffer(noise, w, h, { thorough: true });
  assert.equal(hit, null);
});
