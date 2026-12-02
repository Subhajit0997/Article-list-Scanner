const COUNTRY_CODES = {
  IN: 'India',
  US: 'United States',
  GB: 'United Kingdom',
  UK: 'United Kingdom',
  DE: 'Germany',
  FR: 'France',
  AU: 'Australia',
  CA: 'Canada',
  JP: 'Japan',
  SG: 'Singapore',
  AE: 'UAE',
  CN: 'China',
  NL: 'Netherlands',
  CH: 'Switzerland',
  IT: 'Italy',
  ES: 'Spain',
};

const S10_SERVICE_PREFIXES = [
  { prefix: 'E', service: 'Speed Post / EMS' },
  { prefix: 'R', service: 'Registered Article' },
  { prefix: 'C', service: 'Postal Parcel' },
  { prefix: 'V', service: 'Insured Article' },
  { prefix: 'L', service: 'Tracked Letter' },
  { prefix: 'U', service: 'Economy Mail' },
  { prefix: 'A', service: 'Domestic Tracked' },
  { prefix: 'B', service: 'Business Post' },
];

const S10_WEIGHTS = [8, 6, 4, 2, 3, 5, 9, 7];

/**
 * Clean a raw scanned or pasted barcode string.
 */
export function normalizeBarcodeValue(raw) {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[\u200B-\u200D\uFEFF\x00-\x1F\x7F]/g, '')
    .trim()
    .replace(/\s+/g, ' ');
}

/**
 * Verify standard UPU S10 13-character check digit (e.g., EE123456785IN).
 * Returns null if not an S10 pattern, true if check digit matches, false if mismatch.
 */
export function verifyS10CheckDigit(code) {
  const upper = normalizeBarcodeValue(code).toUpperCase();
  if (!/^[A-Z]{2}\d{9}[A-Z]{2}$/.test(upper)) {
    return null;
  }

  const digits = upper.slice(2, 11).split('').map(Number);
  const sum = S10_WEIGHTS.reduce((acc, weight, idx) => acc + digits[idx] * weight, 0);
  const remainder = 11 - (sum % 11);
  const expected = remainder === 10 ? 0 : remainder === 11 ? 5 : remainder;
  return digits[8] === expected;
}

/**
 * Compute a valid UPU S10 check digit for an 8-digit serial number.
 */
export function computeS10CheckDigit(eightDigits) {
  const clean = String(eightDigits).padStart(8, '0').slice(0, 8);
  const sum = S10_WEIGHTS.reduce((acc, w, idx) => acc + Number(clean[idx]) * w, 0);
  const remainder = 11 - (sum % 11);
  return remainder === 10 ? 0 : remainder === 11 ? 5 : remainder;
}

/**
 * Classify a postal barcode into human-friendly service metadata.
 */
export function classifyPostalCode(rawCode) {
  const cleaned = normalizeBarcodeValue(rawCode);
  const upper = cleaned.toUpperCase();

  if (/^[A-Z]{2}\d{9}[A-Z]{2}$/.test(upper)) {
    const firstLetter = upper[0];
    const countryCode = upper.slice(11, 13);
    const serviceMatch = S10_SERVICE_PREFIXES.find((item) => item.prefix === firstLetter);
    const service = serviceMatch ? serviceMatch.service : 'UPU S10 Article';
    const countryName = COUNTRY_CODES[countryCode] || countryCode;
    const s10Valid = verifyS10CheckDigit(upper);

    return {
      code: upper,
      service,
      countryCode,
      defaultLabel: `${service} (${countryName})`,
      isS10: true,
      s10Valid,
    };
  }

  if (/^1Z[0-9A-Z]{16}$/.test(upper)) {
    return {
      code: upper,
      service: 'Express Parcel',
      countryCode: null,
      defaultLabel: 'Express Carrier Parcel',
      isS10: false,
      s10Valid: null,
    };
  }

  if (/^\d{12,18}$/.test(cleaned)) {
    return {
      code: cleaned,
      service: 'Numeric Parcel',
      countryCode: null,
      defaultLabel: 'Numeric Postal Article',
      isS10: false,
      s10Valid: null,
    };
  }

  return {
    code: cleaned,
    service: 'Postal Article',
    countryCode: null,
    defaultLabel: 'Postal Article',
    isS10: false,
    s10Valid: null,
  };
}

/**
 * Parse multiline or comma-separated article codes from bulk paste.
 */
export function parseBulkCodes(text) {
  if (!text) return [];
  return text
    .split(/[\r\n,;]+/)
    .map((line) => normalizeBarcodeValue(line))
    .filter(Boolean);
}

export const SAMPLE_POSTAL_ARTICLES = [
  {
    code: 'EE847291047IN',
    label: 'Speed Post — Mumbai GPO',
    notes: 'Priority Bag #A14',
  },
  {
    code: 'RK392018476IN',
    label: 'Registered Letter — New Delhi',
    notes: 'Signature Required',
  },
  {
    code: 'CP519043284IN',
    label: 'Postal Parcel — Bengaluru Hub',
    notes: 'Wt: 1.45 kg',
  },
  {
    code: 'VA704128939IN',
    label: 'Insured Article — Chennai RMS',
    notes: 'High Value Seal',
  },
  {
    code: 'LA284910370GB',
    label: 'Tracked International — London',
    notes: 'Air Mail Dispatch',
  },
];
