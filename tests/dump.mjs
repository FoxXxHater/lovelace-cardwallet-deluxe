/**
 * Encode a set of sample values and print them as JSON, so the Python side can
 * render and decode them with a real barcode reader.
 */
import { encodeBarcode, gtinCheckDigit, BarcodeError, formatFromScanner, isMatrixFormat } from '../src/lib/barcode.js';
import { encodeQr, QrError } from '../src/lib/qr.js';

const samples = [
  ['EAN13', '4006381333931'],
  ['EAN13', '5901234123457'],
  ['EAN13', '9780306406157'],
  ['EAN8', '96385074'],
  ['EAN8', '73513537'],
  ['UPC', '036000291452'],
  ['UPC', '012345678905'],
  ['CODE128', '1234567890'],
  ['CODE128', '9901234567890123'],
  ['CODE128', 'ABC-1234'],
  ['CODE128', 'Kundenkarte 42'],
  ['CODE128', 'A1B2C3D4E5'],
  ['CODE128B', 'Hello-World'],
  ['CODE128C', '12345678'],
  ['CODE39', 'ABC123'],
  ['CODE39', 'FOXCO-42'],
  ['ITF', '1234567890'],
  ['ITF14', '10012345678902'],
  ['QR', 'https://example.org/card/42'],
  ['QR', '4006381333931'],
  ['QR', 'FOXCO-PFERDESPORT-KUNDENKARTE-000042'],
  ['QR', 'A'.repeat(60)],
  ['QR', 'B'.repeat(100)],
];

// ---- structural self-checks (things a reader cannot tell us) --------------
const structural = [];

function check(label, ok, detail = '') {
  structural.push({ label, ok, detail });
}

{
  // Every CODE 128 symbol is 11 modules wide, the stop pattern 13.
  const mod = await import('../src/lib/barcode.js');
  const enc = mod.encodeBarcode('12345678', 'CODE128C');
  check('CODE128C module count', enc.modules.length === 11 * (1 + 4 + 1) + 13);
  check('EAN13 is 95 modules', mod.encodeBarcode('4006381333931', 'EAN13').modules.length === 95);
  check('EAN8 is 67 modules', mod.encodeBarcode('96385074', 'EAN8').modules.length === 67);
  check('UPC is 95 modules', mod.encodeBarcode('036000291452', 'UPC').modules.length === 95);
  check('check digit of 400638133393', gtinCheckDigit('400638133393') === 1);

  // What the browser's detector reports must map onto a format we can draw.
  check('scanner qr_code -> QR', formatFromScanner('qr_code') === 'QR');
  check('scanner ean_13 -> EAN13', formatFromScanner('ean_13') === 'EAN13');
  check('scanner code_128 -> CODE128', formatFromScanner('code_128') === 'CODE128');
  check('scanner upc_a -> UPC', formatFromScanner('upc_a') === 'UPC');
  check('scanner pdf417 stays unknown', formatFromScanner('pdf417') === null);
  check('scanner undefined stays unknown', formatFromScanner(undefined) === null);
  check('QR is a matrix format', isMatrixFormat('QR') && !isMatrixFormat('EAN13'));
}

// ---- error cases ---------------------------------------------------------
const errors = [];
for (const [format, value, why] of [
  ['EAN13', '4006381333932', 'bad check digit'],
  ['EAN13', '400638133393', 'too short'],
  ['EAN8', 'abcdefgh', 'not numeric'],
  ['CODE128C', '123', 'odd digit count'],
  ['CODE39', 'lower#case', 'unsupported character'],
  ['ITF', '12345', 'odd digit count'],
  ['DATAMATRIX', '123', 'format not drawable'],
]) {
  let raised = null;
  try {
    encodeBarcode(value, format);
  } catch (err) {
    raised = err instanceof BarcodeError ? err.message : `wrong error type: ${err}`;
  }
  errors.push({ format, value, why, raised });
}

// ---- the actual samples --------------------------------------------------
const out = [];
for (const [format, value] of samples) {
  try {
    if (format === 'QR') {
      const qr = encodeQr(value);
      out.push({ format, value, kind: 'qr', size: qr.size, version: qr.version, matrix: qr.matrix.map((row) => row.map((v) => (v ? 1 : 0)).join('')) });
    } else {
      const enc = encodeBarcode(value, format);
      out.push({ format, value, kind: '1d', modules: enc.modules });
    }
  } catch (err) {
    out.push({ format, value, kind: 'error', message: String(err && err.message) });
  }
}

console.log(JSON.stringify({ structural, errors, samples: out }));
