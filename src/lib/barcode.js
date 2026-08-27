/**
 * Dependency-free 1D barcode encoders.
 *
 * Every encoder returns the raw module pattern — a string of "0" (space) and
 * "1" (bar), one character per module. The card turns that into SVG, which
 * scales to any screen without the blur a bitmap picks up when a phone stretches
 * it. Nothing here draws; nothing here knows about the DOM.
 */

export class BarcodeError extends Error {}

/**
 * Names a browser barcode detector reports, mapped onto our format names.
 *
 * The detector is the best source for "is this a QR or a barcode" — it read the
 * thing, after all. Everything it cannot be trusted on (or that we cannot draw)
 * is left out on purpose, so the caller keeps whatever the user chose.
 */
const SCANNER_FORMATS = {
  qr_code: 'QR',
  ean_13: 'EAN13',
  ean_8: 'EAN8',
  upc_a: 'UPC',
  code_128: 'CODE128',
  code_39: 'CODE39',
  itf: 'ITF',
};

/** Translate a detector's format name, or return null if we cannot use it. */
export function formatFromScanner(name) {
  if (typeof name !== 'string') return null;
  return SCANNER_FORMATS[name.toLowerCase().replace(/-/g, '_')] || null;
}

/** True for the formats drawn as a square matrix rather than as bars. */
export function isMatrixFormat(format) {
  return String(format || '').toUpperCase() === 'QR';
}

/** Formats this module can draw. */
export const DRAWABLE_FORMATS = [
  'CODE128',
  'CODE128A',
  'CODE128B',
  'CODE128C',
  'EAN13',
  'EAN8',
  'UPC',
  'CODE39',
  'ITF',
  'ITF14',
  'QR',
];

/* ------------------------------------------------------------------ *
 * CODE 128
 * ------------------------------------------------------------------ */

// Bar/space widths per symbol, starting with a bar. Every entry sums to 11
// modules; the stop pattern is the one exception at 13.
const CODE128_WIDTHS = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312',
  '132212', '221213', '221312', '231212', '112232', '122132', '122231', '113222',
  '123122', '123221', '223211', '221132', '221231', '213212', '223112', '312131',
  '311222', '321122', '321221', '312212', '322112', '322211', '212123', '212321',
  '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
  '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121',
  '313121', '211331', '231131', '213113', '213311', '213131', '311123', '311321',
  '331121', '312113', '312311', '332111', '314111', '221411', '431111', '111224',
  '111422', '121124', '121421', '141122', '141221', '112214', '112412', '122114',
  '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
  '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112',
  '421211', '212141', '214121', '412121', '111143', '111341', '131141', '114113',
  '114311', '411113', '411311', '113141', '114131', '311141', '411131', '211412',
  '211214', '211232', '2331112',
];

const CODE128_START_A = 103;
const CODE128_START_B = 104;
const CODE128_START_C = 105;
const CODE128_STOP = 106;
const CODE128_CODE_A = 101;
const CODE128_CODE_B = 100;
const CODE128_CODE_C = 99;

function widthsToModules(widths, startsWithBar = true) {
  let out = '';
  let bar = startsWithBar;
  for (const char of widths) {
    out += (bar ? '1' : '0').repeat(Number(char));
    bar = !bar;
  }
  return out;
}

function code128Values(value, subset) {
  const values = [];

  if (subset === 'C') {
    if (!/^\d+$/.test(value) || value.length % 2 !== 0) {
      throw new BarcodeError('CODE128C needs an even number of digits');
    }
    for (let i = 0; i < value.length; i += 2) {
      values.push(Number(value.slice(i, i + 2)));
    }
    return { start: CODE128_START_C, values };
  }

  for (const char of value) {
    const code = char.charCodeAt(0);
    if (subset === 'A') {
      if (code < 0 || code > 95) throw new BarcodeError('CODE128A cannot encode this text');
      values.push(code < 32 ? code + 64 : code - 32);
    } else {
      if (code < 32 || code > 127) throw new BarcodeError('CODE128B cannot encode this text');
      values.push(code - 32);
    }
  }
  return { start: subset === 'A' ? CODE128_START_A : CODE128_START_B, values };
}

/**
 * Encode in CODE 128, switching between subset C (digit pairs, twice as dense)
 * and subset B automatically.
 *
 * Loyalty numbers are usually all digits, where subset C halves the width — on
 * a phone screen that is the difference between a scannable code and one the
 * till refuses.
 */
function code128Auto(value) {
  const digitRun = (from) => {
    let n = 0;
    while (from + n < value.length && value[from + n] >= '0' && value[from + n] <= '9') n += 1;
    return n;
  };

  const values = [];
  let mode = null;
  let index = 0;

  const startCodeFor = (m) => (m === 'C' ? CODE128_START_C : CODE128_START_B);

  while (index < value.length) {
    const run = digitRun(index);
    // Subset C pays off from four digits (or two, at the very start/end).
    const wantC = run >= 4 || (run >= 2 && (index === 0 || index + run === value.length));
    const pairs = wantC ? Math.floor(run / 2) : 0;

    if (pairs > 0) {
      if (mode === null) {
        values.push(startCodeFor('C'));
      } else if (mode !== 'C') {
        values.push(CODE128_CODE_C);
      }
      mode = 'C';
      for (let p = 0; p < pairs; p += 1) {
        values.push(Number(value.slice(index, index + 2)));
        index += 2;
      }
      continue;
    }

    const char = value[index];
    const code = char.charCodeAt(0);
    if (code < 32 || code > 127) throw new BarcodeError('CODE128 cannot encode this text');

    if (mode === null) {
      values.push(startCodeFor('B'));
    } else if (mode !== 'B') {
      values.push(CODE128_CODE_B);
    }
    mode = 'B';
    values.push(code - 32);
    index += 1;
  }

  if (values.length === 0) throw new BarcodeError('CODE128 needs at least one character');
  return { start: values[0], values: values.slice(1) };
}

function encodeCode128(value, subset) {
  const { start, values } =
    subset === undefined ? code128Auto(value) : code128Values(value, subset);

  let checksum = start;
  values.forEach((code, position) => {
    checksum += code * (position + 1);
  });
  checksum %= 103;

  const symbols = [start, ...values, checksum, CODE128_STOP];
  return symbols.map((symbol) => widthsToModules(CODE128_WIDTHS[symbol])).join('');
}

/* ------------------------------------------------------------------ *
 * EAN / UPC
 * ------------------------------------------------------------------ */

const EAN_L = [
  '0001101', '0011001', '0010011', '0111101', '0100011',
  '0110001', '0101111', '0111011', '0110111', '0001011',
];
const EAN_G = [
  '0100111', '0110011', '0011011', '0100001', '0011101',
  '0111001', '0000101', '0010001', '0001001', '0010111',
];
const EAN_R = [
  '1110010', '1100110', '1101100', '1000010', '1011100',
  '1001110', '1010000', '1000100', '1001000', '1110100',
];
const EAN13_PARITY = [
  'LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG',
  'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL',
];

const GUARD_EDGE = '101';
const GUARD_CENTER = '01010';

/** Mod-10 check digit shared by EAN-8, EAN-13, UPC-A and ITF-14. */
export function gtinCheckDigit(payload) {
  let total = 0;
  for (let i = payload.length - 1, weight = 3; i >= 0; i -= 1, weight = weight === 3 ? 1 : 3) {
    total += Number(payload[i]) * weight;
  }
  return (10 - (total % 10)) % 10;
}

function requireDigits(value, length, format) {
  const digits = value.replace(/\s+/g, '');
  if (!/^\d+$/.test(digits)) throw new BarcodeError(`${format} accepts digits only`);
  if (digits.length !== length) {
    throw new BarcodeError(`${format} needs ${length} digits, got ${digits.length}`);
  }
  if (gtinCheckDigit(digits.slice(0, -1)) !== Number(digits[digits.length - 1])) {
    throw new BarcodeError(`${format} check digit does not match`);
  }
  return digits;
}

function encodeEan13(value) {
  const digits = requireDigits(value, 13, 'EAN13');
  const parity = EAN13_PARITY[Number(digits[0])];

  let left = '';
  for (let i = 1; i <= 6; i += 1) {
    const digit = Number(digits[i]);
    left += parity[i - 1] === 'L' ? EAN_L[digit] : EAN_G[digit];
  }

  let right = '';
  for (let i = 7; i <= 12; i += 1) right += EAN_R[Number(digits[i])];

  return GUARD_EDGE + left + GUARD_CENTER + right + GUARD_EDGE;
}

function encodeEan8(value) {
  const digits = requireDigits(value, 8, 'EAN8');
  let left = '';
  for (let i = 0; i < 4; i += 1) left += EAN_L[Number(digits[i])];
  let right = '';
  for (let i = 4; i < 8; i += 1) right += EAN_R[Number(digits[i])];
  return GUARD_EDGE + left + GUARD_CENTER + right + GUARD_EDGE;
}

function encodeUpcA(value) {
  const digits = requireDigits(value, 12, 'UPC');
  let left = '';
  for (let i = 0; i < 6; i += 1) left += EAN_L[Number(digits[i])];
  let right = '';
  for (let i = 6; i < 12; i += 1) right += EAN_R[Number(digits[i])];
  return GUARD_EDGE + left + GUARD_CENTER + right + GUARD_EDGE;
}

/* ------------------------------------------------------------------ *
 * CODE 39
 * ------------------------------------------------------------------ */

const CODE39 = {
  '0': 'nnnwwnwnn', '1': 'wnnwnnnnw', '2': 'nnwwnnnnw', '3': 'wnwwnnnnn',
  '4': 'nnnwwnnnw', '5': 'wnnwwnnnn', '6': 'nnwwwnnnn', '7': 'nnnwnnwnw',
  '8': 'wnnwnnwnn', '9': 'nnwwnnwnn', A: 'wnnnnwnnw', B: 'nnwnnwnnw',
  C: 'wnwnnwnnn', D: 'nnnnwwnnw', E: 'wnnnwwnnn', F: 'nnwnwwnnn',
  G: 'nnnnnwwnw', H: 'wnnnnwwnn', I: 'nnwnnwwnn', J: 'nnnnwwwnn',
  K: 'wnnnnnnww', L: 'nnwnnnnww', M: 'wnwnnnnwn', N: 'nnnnwnnww',
  O: 'wnnnwnnwn', P: 'nnwnwnnwn', Q: 'nnnnnnwww', R: 'wnnnnnwwn',
  S: 'nnwnnnwwn', T: 'nnnnwnwwn', U: 'wwnnnnnnw', V: 'nwwnnnnnw',
  W: 'wwwnnnnnn', X: 'nwnnwnnnw', Y: 'wwnnwnnnn', Z: 'nwwnwnnnn',
  '-': 'nwnnnnwnw', '.': 'wwnnnnwnn', ' ': 'nwwnnnwnn', $: 'nwnwnwnnn',
  '/': 'nwnwnnnwn', '+': 'nwnnnwnwn', '%': 'nnnwnwnwn', '*': 'nwnnwnwnn',
};

function encodeCode39(value) {
  const text = value.toUpperCase();
  const symbols = ['*', ...text.split(''), '*'];
  const parts = symbols.map((char) => {
    const pattern = CODE39[char];
    if (!pattern) throw new BarcodeError(`CODE39 cannot encode "${char}"`);
    return widthsToModules(pattern.split('').map((w) => (w === 'w' ? '3' : '1')).join(''));
  });
  // Characters are separated by one narrow space.
  return parts.join('0');
}

/* ------------------------------------------------------------------ *
 * Interleaved 2 of 5
 * ------------------------------------------------------------------ */

const ITF_DIGITS = [
  'nnwwn', 'wnnnw', 'nwnnw', 'wwnnn', 'nnwnw',
  'wnwnn', 'nwwnn', 'nnnww', 'wnnwn', 'nwnwn',
];

function encodeItf(value, { requireFourteen = false } = {}) {
  let digits = value.replace(/\s+/g, '');
  if (!/^\d+$/.test(digits)) throw new BarcodeError('ITF accepts digits only');

  if (requireFourteen) {
    digits = requireDigits(digits, 14, 'ITF14');
  } else if (digits.length % 2 !== 0) {
    throw new BarcodeError('ITF needs an even number of digits');
  }

  let modules = '1010'; // start
  for (let i = 0; i < digits.length; i += 2) {
    const bars = ITF_DIGITS[Number(digits[i])];
    const spaces = ITF_DIGITS[Number(digits[i + 1])];
    for (let k = 0; k < 5; k += 1) {
      modules += '1'.repeat(bars[k] === 'w' ? 3 : 1);
      modules += '0'.repeat(spaces[k] === 'w' ? 3 : 1);
    }
  }
  return `${modules}11101`; // stop
}

/* ------------------------------------------------------------------ *
 * Public entry point
 * ------------------------------------------------------------------ */

/**
 * Encode a value into a module pattern.
 *
 * @returns {{modules: string, format: string, text: string}}
 * @throws {BarcodeError} when the value does not fit the format
 */
export function encodeBarcode(value, format) {
  const raw = String(value ?? '').trim();
  if (!raw) throw new BarcodeError('nothing to encode');

  const fmt = String(format || 'CODE128').toUpperCase();
  let modules;

  switch (fmt) {
    case 'CODE128':
      modules = encodeCode128(raw);
      break;
    case 'CODE128A':
      modules = encodeCode128(raw, 'A');
      break;
    case 'CODE128B':
      modules = encodeCode128(raw, 'B');
      break;
    case 'CODE128C':
      modules = encodeCode128(raw.replace(/\s+/g, ''), 'C');
      break;
    case 'EAN13':
    case 'EAN':
      modules = encodeEan13(raw);
      break;
    case 'EAN8':
      modules = encodeEan8(raw);
      break;
    case 'UPC':
    case 'UPCA':
      modules = encodeUpcA(raw);
      break;
    case 'CODE39':
      modules = encodeCode39(raw);
      break;
    case 'ITF':
      modules = encodeItf(raw);
      break;
    case 'ITF14':
      modules = encodeItf(raw, { requireFourteen: true });
      break;
    default:
      throw new BarcodeError(`${fmt} cannot be drawn by this card`);
  }

  return { modules, format: fmt, text: raw };
}

/** Group a code into readable chunks for the caption under the barcode. */
export function groupCode(value, format) {
  const raw = String(value ?? '');
  // A QR payload is text as often as it is a number — leave it exactly as it is.
  if (isMatrixFormat(format)) return raw;
  if (format === 'EAN13' && raw.length === 13) {
    return `${raw[0]} ${raw.slice(1, 7)} ${raw.slice(7, 13)}`;
  }
  if (format === 'UPC' && raw.length === 12) {
    return `${raw[0]} ${raw.slice(1, 6)} ${raw.slice(6, 11)} ${raw[11]}`;
  }
  if (format === 'EAN8' && raw.length === 8) {
    return `${raw.slice(0, 4)} ${raw.slice(4)}`;
  }
  if (/^\d+$/.test(raw) && raw.length > 8) {
    return raw.replace(/(\d{4})(?=\d)/g, '$1 ');
  }
  return raw;
}
