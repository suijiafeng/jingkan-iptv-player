/**
 * Minimal ISO/IEC 18004 QR Code encoder (Byte mode, EC Level L, Versions 1–4).
 * Zero external dependencies; handles up to 78 UTF-8 bytes (LAN URLs are ~38 bytes).
 */

interface VersionSpec {
  version: number;
  size: number;
  dataCodewords: number;
  ecCodewords: number;
  alignment: number[];
}

const VERSIONS: readonly VersionSpec[] = [
  { version: 1, size: 21, dataCodewords: 19, ecCodewords: 7, alignment: [] },
  { version: 2, size: 25, dataCodewords: 34, ecCodewords: 10, alignment: [6, 18] },
  { version: 3, size: 29, dataCodewords: 55, ecCodewords: 15, alignment: [6, 22] },
  { version: 4, size: 33, dataCodewords: 80, ecCodewords: 20, alignment: [6, 26] },
];

// GF(256) with primitive polynomial x^8 + x^4 + x^3 + x^2 + 1 (0x11d)
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let value = 1;
  for (let idx = 0; idx < 255; idx++) {
    GF_EXP[idx] = value;
    GF_LOG[value] = idx;
    value <<= 1;
    if (value & 0x100) value ^= 0x11d;
  }
  for (let idx = 255; idx < 512; idx++) GF_EXP[idx] = GF_EXP[idx - 255];
})();

function gfMul(lhs: number, rhs: number): number {
  if (lhs === 0 || rhs === 0) return 0;
  return GF_EXP[GF_LOG[lhs] + GF_LOG[rhs]];
}

function rsGeneratorPoly(degree: number): Uint8Array {
  let poly = new Uint8Array([1]);
  for (let term = 0; term < degree; term++) {
    const next = new Uint8Array(poly.length + 1);
    const root = GF_EXP[term];
    for (let pos = 0; pos < poly.length; pos++) {
      next[pos] ^= poly[pos];
      next[pos + 1] ^= gfMul(poly[pos], root);
    }
    poly = next;
  }
  return poly;
}

function rsComputeEc(data: Uint8Array, ecCount: number): Uint8Array {
  const gen = rsGeneratorPoly(ecCount);
  const rem = new Uint8Array(ecCount);
  for (let idx = 0; idx < data.length; idx++) {
    const factor = data[idx] ^ rem[0];
    rem.copyWithin(0, 1);
    rem[ecCount - 1] = 0;
    if (factor !== 0) {
      for (let pos = 0; pos < ecCount; pos++) {
        rem[pos] ^= gfMul(gen[pos + 1], factor);
      }
    }
  }
  return rem;
}

function encodeUtf8(text: string): number[] {
  const out: number[] = [];
  for (let idx = 0; idx < text.length; idx++) {
    let code = text.charCodeAt(idx);
    if (code >= 0xd800 && code <= 0xdbff && idx + 1 < text.length) {
      const next = text.charCodeAt(idx + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        code = 0x10000 + ((code - 0xd800) << 10) + (next - 0xdc00);
        idx++;
      }
    }
    if (code < 0x80) {
      out.push(code);
    } else if (code < 0x800) {
      out.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else if (code < 0x10000) {
      out.push(
        0xe0 | (code >> 12),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f),
      );
    } else {
      out.push(
        0xf0 | (code >> 18),
        0x80 | ((code >> 12) & 0x3f),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f),
      );
    }
  }
  return out;
}

function pushBits(bits: number[], value: number, length: number): void {
  for (let shift = length - 1; shift >= 0; shift--) {
    bits.push((value >> shift) & 1);
  }
}

function encodeCodewords(bytes: number[], spec: VersionSpec): Uint8Array {
  const bits: number[] = [];
  // Byte mode indicator: 0100
  pushBits(bits, 0b0100, 4);
  // Character count indicator (8 bits for versions 1–9 in byte mode)
  pushBits(bits, bytes.length, 8);
  for (const byte of bytes) pushBits(bits, byte, 8);

  const maxBits = spec.dataCodewords * 8;
  const terminator = Math.min(4, maxBits - bits.length);
  pushBits(bits, 0, terminator);
  while (bits.length % 8 !== 0) bits.push(0);

  const data = new Uint8Array(spec.dataCodewords);
  let idx = 0;
  for (let offset = 0; offset < bits.length; offset += 8) {
    let byte = 0;
    for (let bit = 0; bit < 8; bit++) byte = (byte << 1) | bits[offset + bit];
    data[idx++] = byte;
  }
  // Pad codewords alternating 0xEC and 0x11
  const pads = [0xec, 0x11];
  let padIdx = 0;
  while (idx < spec.dataCodewords) {
    data[idx++] = pads[padIdx++ & 1];
  }

  const ec = rsComputeEc(data, spec.ecCodewords);
  const full = new Uint8Array(data.length + ec.length);
  full.set(data, 0);
  full.set(ec, data.length);
  return full;
}

// Precomputed 15-bit format string for EC level L (01) and mask 0 (000): 0x77c4
const FORMAT_BITS_L_MASK0 = 0x77c4;

export function encodeQrMatrix(text: string): boolean[][] {
  const bytes = encodeUtf8(text);
  // 4 mode bits + 8 count bits + 8*bytes bits <= dataCodewords * 8
  const spec = VERSIONS.find(
    (entry) => entry.dataCodewords * 8 >= 12 + bytes.length * 8,
  );
  if (!spec) {
    throw new Error(`QR payload too long (${bytes.length} bytes, max 78)`);
  }

  const { size } = spec;
  const modules: boolean[][] = Array.from({ length: size }, () =>
    Array<boolean>(size).fill(false),
  );
  const reserved: boolean[][] = Array.from({ length: size }, () =>
    Array<boolean>(size).fill(false),
  );

  const setModule = (row: number, col: number, dark: boolean, isFunc = true) => {
    if (row < 0 || col < 0 || row >= size || col >= size) return;
    modules[row][col] = dark;
    if (isFunc) reserved[row][col] = true;
  };

  // Finder patterns + separators
  const drawFinder = (tr: number, tc: number) => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const inside = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        const border = dr === 0 || dr === 6 || dc === 0 || dc === 6;
        const center = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
        setModule(tr + dr, tc + dc, inside && (border || center));
      }
    }
  };
  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  // Alignment pattern (Versions 2–4 have one center outside finder regions)
  if (spec.alignment.length > 0) {
    const ar = spec.alignment[1];
    const ac = spec.alignment[1];
    for (let dr = -2; dr <= 2; dr++) {
      for (let dc = -2; dc <= 2; dc++) {
        const dark =
          Math.abs(dr) === 2 || Math.abs(dc) === 2 || (dr === 0 && dc === 0);
        setModule(ar + dr, ac + dc, dark);
      }
    }
  }

  // Timing patterns
  for (let pos = 8; pos < size - 8; pos++) {
    setModule(6, pos, pos % 2 === 0);
    setModule(pos, 6, pos % 2 === 0);
  }

  // Dark module
  setModule(size - 8, 8, true);

  // Reserve format info areas and place format bits
  const drawFormat = (bits: number) => {
    const bit = (shift: number) => ((bits >> shift) & 1) === 1;
    // Top-left horizontal & vertical
    for (let idx = 0; idx <= 5; idx++) setModule(8, idx, bit(14 - idx));
    setModule(8, 7, bit(8));
    setModule(8, 8, bit(7));
    setModule(7, 8, bit(6));
    for (let idx = 9; idx <= 14; idx++) setModule(14 - idx, 8, bit(14 - idx));

    // Bottom-left vertical & top-right horizontal
    for (let idx = 0; idx <= 6; idx++) setModule(size - 1 - idx, 8, bit(14 - idx));
    for (let idx = 0; idx <= 7; idx++) setModule(8, size - 8 + idx, bit(7 - idx));
  };
  drawFormat(FORMAT_BITS_L_MASK0);

  // Place data + EC bits in zigzag order with mask 0 ((row + col) % 2 === 0)
  const codewords = encodeCodewords(bytes, spec);
  let bitIndex = 0;
  const totalBits = codewords.length * 8;
  let upward = true;
  for (let col = size - 1; col >= 1; col -= 2) {
    if (col === 6) col--; // skip timing column
    for (let step = 0; step < size; step++) {
      const row = upward ? size - 1 - step : step;
      for (let dx = 0; dx < 2; dx++) {
        const targetCol = col - dx;
        if (reserved[row][targetCol]) continue;
        let dark = false;
        if (bitIndex < totalBits) {
          const byte = codewords[bitIndex >> 3];
          dark = ((byte >> (7 - (bitIndex & 7))) & 1) === 1;
          bitIndex++;
        }
        // Apply mask pattern 0
        if ((row + targetCol) % 2 === 0) dark = !dark;
        modules[row][targetCol] = dark;
      }
    }
    upward = !upward;
  }

  return modules;
}
