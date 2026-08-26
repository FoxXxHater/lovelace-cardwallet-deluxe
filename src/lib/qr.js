/**
 * Dependency-free QR encoder — byte mode, error correction level M,
 * versions 1 to 6 (up to 106 bytes of payload).
 *
 * That ceiling is deliberate: a wallet card holds a number or a short URL, and
 * every extra version makes the modules smaller and harder for a till scanner
 * to pick off a phone screen.
 */

export class QrError extends Error {}

const EC_LEVEL_M = 0b00;

/** [total codewords, EC codewords per block, block count, data codewords per block] */
const VERSIONS_M = {
  1: { total: 26, ecPerBlock: 10, blocks: 1, dataPerBlock: 16 },
  2: { total: 44, ecPerBlock: 16, blocks: 1, dataPerBlock: 28 },
  3: { total: 70, ecPerBlock: 26, blocks: 1, dataPerBlock: 44 },
  4: { total: 100, ecPerBlock: 18, blocks: 2, dataPerBlock: 32 },
  5: { total: 134, ecPerBlock: 24, blocks: 2, dataPerBlock: 43 },
  6: { total: 172, ecPerBlock: 16, blocks: 4, dataPerBlock: 27 },
};

const ALIGNMENT = {
  1: [],
  2: [6, 18],
  3: [6, 22],
  4: [6, 26],
  5: [6, 30],
  6: [6, 34],
};

const REMAINDER_BITS = { 1: 0, 2: 7, 3: 7, 4: 7, 5: 7, 6: 7 };

/* ---------------------------- Galois field ---------------------------- */

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);

(function buildTables() {
  let x = 1;
  for (let i = 0; i < 255; i += 1) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i += 1) GF_EXP[i] = GF_EXP[i - 255];
})();

function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGenerator(degree) {
  let poly = [1];
  for (let i = 0; i < degree; i += 1) {
    const next = new Array(poly.length + 1).fill(0);
    for (let j = 0; j < poly.length; j += 1) {
      next[j] ^= gfMul(poly[j], 1);
      next[j + 1] ^= gfMul(poly[j], GF_EXP[i]);
    }
    poly = next;
  }
  return poly;
}

function rsEncode(data, ecLength) {
  const generator = rsGenerator(ecLength);
  const remainder = new Array(ecLength).fill(0);

  for (const byte of data) {
    const factor = byte ^ remainder[0];
    remainder.shift();
    remainder.push(0);
    for (let i = 0; i < ecLength; i += 1) {
      remainder[i] ^= gfMul(generator[i + 1], factor);
    }
  }
  return remainder;
}

/* ---------------------------- bit stream ------------------------------ */

class BitBuffer {
  constructor() {
    this.bits = [];
  }

  put(value, length) {
    for (let i = length - 1; i >= 0; i -= 1) {
      this.bits.push((value >>> i) & 1);
    }
  }

  get length() {
    return this.bits.length;
  }

  toBytes() {
    const bytes = [];
    for (let i = 0; i < this.bits.length; i += 8) {
      let byte = 0;
      for (let k = 0; k < 8; k += 1) byte = (byte << 1) | (this.bits[i + k] || 0);
      bytes.push(byte);
    }
    return bytes;
  }
}

function toUtf8Bytes(text) {
  return Array.from(new TextEncoder().encode(text));
}

/* ---------------------------- matrix ---------------------------------- */

function emptyMatrix(size) {
  return Array.from({ length: size }, () => new Array(size).fill(null));
}

function placeFinder(matrix, row, col) {
  for (let r = -1; r <= 7; r += 1) {
    for (let c = -1; c <= 7; c += 1) {
      const rr = row + r;
      const cc = col + c;
      if (rr < 0 || cc < 0 || rr >= matrix.length || cc >= matrix.length) continue;
      const onRing = (r >= 0 && r <= 6 && (c === 0 || c === 6)) || (c >= 0 && c <= 6 && (r === 0 || r === 6));
      const inCore = r >= 2 && r <= 4 && c >= 2 && c <= 4;
      matrix[rr][cc] = onRing || inCore ? 1 : 0;
    }
  }
}

function placeAlignment(matrix, version) {
  const centers = ALIGNMENT[version];
  for (const row of centers) {
    for (const col of centers) {
      // Skip the three corners occupied by finder patterns.
      if (matrix[row][col] !== null) continue;
      for (let r = -2; r <= 2; r += 1) {
        for (let c = -2; c <= 2; c += 1) {
          const ring = Math.max(Math.abs(r), Math.abs(c));
          matrix[row + r][col + c] = ring === 1 ? 0 : 1;
        }
      }
    }
  }
}

function placeTiming(matrix) {
  const size = matrix.length;
  for (let i = 8; i < size - 8; i += 1) {
    const value = i % 2 === 0 ? 1 : 0;
    if (matrix[6][i] === null) matrix[6][i] = value;
    if (matrix[i][6] === null) matrix[i][6] = value;
  }
}

function reserveFormatAreas(matrix, version) {
  const size = matrix.length;
  for (let i = 0; i < 9; i += 1) {
    if (matrix[8][i] === null) matrix[8][i] = 0;
    if (matrix[i][8] === null) matrix[i][8] = 0;
  }
  for (let i = 0; i < 8; i += 1) {
    if (matrix[8][size - 1 - i] === null) matrix[8][size - 1 - i] = 0;
    if (matrix[size - 1 - i][8] === null) matrix[size - 1 - i][8] = 0;
  }
  matrix[4 * version + 9][8] = 1; // the always-dark module
}

const MASKS = [
  (r, c) => (r + c) % 2 === 0,
  (r) => r % 2 === 0,
  (r, c) => c % 3 === 0,
  (r, c) => (r + c) % 3 === 0,
  (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
  (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
  (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
  (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
];

function formatBits(mask) {
  const data = (EC_LEVEL_M << 3) | mask;
  let value = data << 10;
  for (let i = 4; i >= 0; i -= 1) {
    if (value & (1 << (i + 10))) value ^= 0b10100110111 << i;
  }
  return ((data << 10) | value) ^ 0b101010000010010;
}

function placeFormat(matrix, mask) {
  const size = matrix.length;
  const bits = formatBits(mask);

  for (let i = 0; i < 15; i += 1) {
    const bit = (bits >> i) & 1;

    // Copy 1: down column 8, beside the top-left finder, skipping the timing row.
    if (i < 6) matrix[i][8] = bit;
    else if (i < 8) matrix[i + 1][8] = bit;
    else matrix[size - 15 + i][8] = bit;

    // Copy 2: along row 8, from the bottom-right of the top-right finder leftwards.
    if (i < 8) matrix[8][size - 1 - i] = bit;
    else if (i === 8) matrix[8][7] = bit;
    else matrix[8][15 - i - 1] = bit;
  }
}

function placeData(matrix, bits) {
  const size = matrix.length;
  let index = 0;
  let upward = true;

  for (let right = size - 1; right > 0; right -= 2) {
    if (right === 6) right -= 1; // the vertical timing column is skipped
    for (let step = 0; step < size; step += 1) {
      const row = upward ? size - 1 - step : step;
      for (let offset = 0; offset < 2; offset += 1) {
        const col = right - offset;
        if (matrix[row][col] !== null) continue;
        matrix[row][col] = index < bits.length ? bits[index] : 0;
        index += 1;
      }
    }
    upward = !upward;
  }
}

function applyMask(matrix, reserved, mask) {
  const size = matrix.length;
  const out = matrix.map((row) => row.slice());
  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      if (reserved[r][c]) continue;
      if (MASKS[mask](r, c)) out[r][c] ^= 1;
    }
  }
  return out;
}

function penalty(matrix) {
  const size = matrix.length;
  let score = 0;

  // Rule 1 — runs of five or more equal modules.
  const runScore = (get) => {
    let total = 0;
    for (let a = 0; a < size; a += 1) {
      let run = 1;
      for (let b = 1; b < size; b += 1) {
        if (get(a, b) === get(a, b - 1)) {
          run += 1;
        } else {
          if (run >= 5) total += 3 + (run - 5);
          run = 1;
        }
      }
      if (run >= 5) total += 3 + (run - 5);
    }
    return total;
  };
  score += runScore((r, c) => matrix[r][c]);
  score += runScore((c, r) => matrix[r][c]);

  // Rule 2 — 2x2 blocks of one colour.
  for (let r = 0; r < size - 1; r += 1) {
    for (let c = 0; c < size - 1; c += 1) {
      const v = matrix[r][c];
      if (v === matrix[r][c + 1] && v === matrix[r + 1][c] && v === matrix[r + 1][c + 1]) {
        score += 3;
      }
    }
  }

  // Rule 3 — finder-like patterns.
  const pattern = [1, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0];
  const reversed = pattern.slice().reverse();
  const matches = (values, start, needle) => {
    for (let i = 0; i < needle.length; i += 1) {
      if (values[start + i] !== needle[i]) return false;
    }
    return true;
  };
  for (let a = 0; a < size; a += 1) {
    const row = matrix[a];
    const col = matrix.map((line) => line[a]);
    for (let start = 0; start + pattern.length <= size; start += 1) {
      if (matches(row, start, pattern) || matches(row, start, reversed)) score += 40;
      if (matches(col, start, pattern) || matches(col, start, reversed)) score += 40;
    }
  }

  // Rule 4 — deviation from a 50/50 light-dark balance.
  let dark = 0;
  for (const row of matrix) for (const v of row) dark += v;
  const percent = (dark * 100) / (size * size);
  score += Math.floor(Math.abs(percent - 50) / 5) * 10;

  return score;
}

/* ---------------------------- public API ------------------------------ */

/**
 * Encode text as a QR code.
 *
 * @returns {{matrix: number[][], size: number, version: number}}
 * @throws {QrError} when the text does not fit into version 6
 */
export function encodeQr(text) {
  const bytes = toUtf8Bytes(String(text ?? ''));
  if (bytes.length === 0) throw new QrError('nothing to encode');

  const version = Object.keys(VERSIONS_M)
    .map(Number)
    .find((v) => {
      const spec = VERSIONS_M[v];
      const capacity = spec.blocks * spec.dataPerBlock;
      return bytes.length + 2 <= capacity; // 4 bits mode + 8 bits length = 2 bytes
    });

  if (!version) throw new QrError('too long for a QR code this card can draw');

  const spec = VERSIONS_M[version];
  const dataCodewords = spec.blocks * spec.dataPerBlock;

  const buffer = new BitBuffer();
  buffer.put(0b0100, 4); // byte mode
  buffer.put(bytes.length, 8); // count indicator, 8 bits for versions 1-9
  for (const byte of bytes) buffer.put(byte, 8);

  const capacityBits = dataCodewords * 8;
  buffer.put(0, Math.min(4, capacityBits - buffer.length)); // terminator
  while (buffer.length % 8 !== 0) buffer.put(0, 1);

  const payload = buffer.toBytes();
  const padding = [0xec, 0x11];
  let padIndex = 0;
  while (payload.length < dataCodewords) {
    payload.push(padding[padIndex % 2]);
    padIndex += 1;
  }

  // Split into blocks, compute EC, then interleave.
  const dataBlocks = [];
  const ecBlocks = [];
  for (let b = 0; b < spec.blocks; b += 1) {
    const block = payload.slice(b * spec.dataPerBlock, (b + 1) * spec.dataPerBlock);
    dataBlocks.push(block);
    ecBlocks.push(rsEncode(block, spec.ecPerBlock));
  }

  const interleaved = [];
  for (let i = 0; i < spec.dataPerBlock; i += 1) {
    for (const block of dataBlocks) if (i < block.length) interleaved.push(block[i]);
  }
  for (let i = 0; i < spec.ecPerBlock; i += 1) {
    for (const block of ecBlocks) interleaved.push(block[i]);
  }

  const bits = [];
  for (const byte of interleaved) {
    for (let i = 7; i >= 0; i -= 1) bits.push((byte >> i) & 1);
  }
  for (let i = 0; i < REMAINDER_BITS[version]; i += 1) bits.push(0);

  const size = version * 4 + 17;
  const matrix = emptyMatrix(size);
  placeFinder(matrix, 0, 0);
  placeFinder(matrix, 0, size - 7);
  placeFinder(matrix, size - 7, 0);
  placeAlignment(matrix, version);
  placeTiming(matrix);
  reserveFormatAreas(matrix, version);

  // Everything filled so far is function patterning and must not be masked.
  const reserved = matrix.map((row) => row.map((cell) => cell !== null));

  placeData(matrix, bits);

  let best = null;
  for (let mask = 0; mask < 8; mask += 1) {
    const candidate = applyMask(matrix, reserved, mask);
    placeFormat(candidate, mask);
    const score = penalty(candidate);
    if (!best || score < best.score) best = { score, mask, matrix: candidate };
  }

  return { matrix: best.matrix, size, version };
}
