import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyPostalCode,
  computeS10CheckDigit,
  normalizeBarcodeValue,
  parseBulkCodes,
  SAMPLE_POSTAL_ARTICLES,
  verifyS10CheckDigit,
} from '../src/utils/postal.js';
import { resolveBarcodeFormat } from '../src/utils/barcode.js';

test('normalizeBarcodeValue trims and strips zero-width characters', () => {
  assert.equal(normalizeBarcodeValue('  \u200BEE847291047IN\uFEFF  '), 'EE847291047IN');
  assert.equal(normalizeBarcodeValue('  CP  5190  '), 'CP 5190');
});

test('UPU S10 check digit calculation and verification work accurately', () => {
  assert.equal(computeS10CheckDigit('84729104'), 7);
  assert.equal(verifyS10CheckDigit('EE847291047IN'), true);
  assert.equal(verifyS10CheckDigit('EE847291045IN'), false);
  assert.equal(verifyS10CheckDigit('CUSTOM-12345'), null);
});

test('all sample postal articles have valid S10 check digits', () => {
  for (const sample of SAMPLE_POSTAL_ARTICLES) {
    assert.equal(
      verifyS10CheckDigit(sample.code),
      true,
      `Expected valid S10 check digit for ${sample.code}`,
    );
  }
});

test('classifyPostalCode identifies Speed Post, Registered, Parcel, and generic codes', () => {
  const speed = classifyPostalCode('ee847291047in');
  assert.equal(speed.code, 'EE847291047IN');
  assert.equal(speed.service, 'Speed Post / EMS');
  assert.equal(speed.countryCode, 'IN');
  assert.equal(speed.isS10, true);
  assert.equal(speed.s10Valid, true);

  const reg = classifyPostalCode('RK392018476IN');
  assert.equal(reg.service, 'Registered Article');

  const parcel = classifyPostalCode('CP519043284IN');
  assert.equal(parcel.service, 'Postal Parcel');

  const generic = classifyPostalCode('BAG-9981-A');
  assert.equal(generic.service, 'Postal Article');
  assert.equal(generic.isS10, false);
});

test('parseBulkCodes parses newline, comma, and semicolon lists', () => {
  const parsed = parseBulkCodes('EE847291047IN\nRK392018476IN, CP519043284IN;  LA284910370GB\n');
  assert.deepEqual(parsed, [
    'EE847291047IN',
    'RK392018476IN',
    'CP519043284IN',
    'LA284910370GB',
  ]);
});

test('resolveBarcodeFormat validates symbology constraints and falls back safely to CODE128', () => {
  assert.equal(resolveBarcodeFormat('EE847291047IN', 'AUTO'), 'CODE128');
  assert.equal(resolveBarcodeFormat('EE847291047IN', 'CODE39'), 'CODE39');
  assert.equal(resolveBarcodeFormat('EE847291047IN', 'EAN13'), 'CODE128');
  assert.equal(resolveBarcodeFormat('4006381333931', 'EAN13'), 'EAN13');
  assert.equal(resolveBarcodeFormat('123456', 'ITF'), 'ITF');
  assert.equal(resolveBarcodeFormat('12345', 'ITF'), 'CODE128');
});
