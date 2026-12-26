/**
 * Self-contained ISO/IEC 18004 QR Code matrix generator (Byte mode, Error Correction M)
 * Supports Versions 1–6 (up to 106 UTF-8 bytes) for deterministic vector SVG rendering.
 */

// GF(256) with primitive polynomial 0x11d
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(degree: number): number[] {
  let poly = [1];
  for (let i = 0; i < degree; i++) {
    const next = new Array(poly.length + 1).fill(0);
    const factor = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return poly;
}

function rsComputeEc(data: number[], ecCount: number): number[] {
  const gen = rsGeneratorPoly(ecCount);
  const res = new Array(data.length + ecCount).fill(0);
  for (let i = 0; i < data.length; i++) res[i] = data[i];
  for (let i = 0; i < data.length; i++) {
    const coef = res[i];
    if (coef !== 0) {
      for (let j = 0; j < gen.length; j++) {
        res[i + j] ^= gfMul(gen[j], coef);
      }
    }
  }
  return res.slice(data.length);
}

// Version 1-6 EC Level M specs: [totalDataBytes, ecBytesPerBlock, numBlocks, alignPos]
const VERSION_SPECS: Record<
  number,
  { dataBytes: number; ecPerBlock: number; blocks: number; align: number[] }
> = {
  1: { dataBytes: 16, ecPerBlock: 10, blocks: 1, align: [] },
  2: { dataBytes: 28, ecPerBlock: 16, blocks: 1, align: [6, 18] },
  3: { dataBytes: 44, ecPerBlock: 26, blocks: 1, align: [6, 22] },
  4: { dataBytes: 64, ecPerBlock: 18, blocks: 2, align: [6, 26] },
  5: { dataBytes: 86, ecPerBlock: 24, blocks: 2, align: [6, 30] },
  6: { dataBytes: 108, ecPerBlock: 16, blocks: 4, align: [6, 34] },
};

// Format info strings for EC Level M (00) + mask 0..7, BCH(15,5) masked with 0x5412
const FORMAT_INFO_M = [
  0x5412, 0x5125, 0x5e7c, 0x5b4b, 0x45f9, 0x40ce, 0x4f97, 0x4aa0,
];

function encodeByteMode(text: string): { version: number; codewords: number[] } {
  const bytes = Array.from(new TextEncoder().encode(text));
  let version = 0;
  for (let v = 1; v <= 6; v++) {
    // 4 bits mode + 8 bits len + 8*N bits data + 4 bits terminator <= dataBytes*8
    if (4 + 8 + bytes.length * 8 <= VERSION_SPECS[v].dataBytes * 8) {
      version = v;
      break;
    }
  }
  if (!version) {
    // Truncate safely if an unexpectedly long URL is passed
    version = 6;
    bytes.length = 104;
  }

  const spec = VERSION_SPECS[version];
  const bits: number[] = [];
  const pushBits = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
  };

  pushBits(0b0100, 4); // Byte mode
  pushBits(bytes.length, 8);
  for (const b of bytes) pushBits(b, 8);

  const capacityBits = spec.dataBytes * 8;
  const termLen = Math.min(4, capacityBits - bits.length);
  pushBits(0, termLen);
  while (bits.length % 8 !== 0) bits.push(0);

  const dataWords: number[] = [];
  for (let i = 0; i < bits.length; i += 8) {
    let w = 0;
    for (let j = 0; j < 8; j++) w = (w << 1) | bits[i + j];
    dataWords.push(w);
  }
  const padBytes = [0xec, 0x11];
  let padIdx = 0;
  while (dataWords.length < spec.dataBytes) {
    dataWords.push(padBytes[padIdx % 2]);
    padIdx++;
  }

  // Split into blocks and interleave
  const blockLen = Math.floor(spec.dataBytes / spec.blocks);
  const dataBlocks: number[][] = [];
  const ecBlocks: number[][] = [];
  for (let b = 0; b < spec.blocks; b++) {
    const slice = dataWords.slice(b * blockLen, (b + 1) * blockLen);
    dataBlocks.push(slice);
    ecBlocks.push(rsComputeEc(slice, spec.ecPerBlock));
  }

  const interleaved: number[] = [];
  for (let i = 0; i < blockLen; i++) {
    for (let b = 0; b < spec.blocks; b++) interleaved.push(dataBlocks[b][i]);
  }
  for (let i = 0; i < spec.ecPerBlock; i++) {
    for (let b = 0; b < spec.blocks; b++) interleaved.push(ecBlocks[b][i]);
  }

  return { version, codewords: interleaved };
}

export function buildQrMatrix(text: string): boolean[][] {
  const { version, codewords } = encodeByteMode(text);
  const size = version * 4 + 17;
  const grid: (boolean | null)[][] = Array.from({ length: size }, () =>
    Array(size).fill(null)
  );
  const reserved: boolean[][] = Array.from({ length: size }, () =>
    Array(size).fill(false)
  );

  const setModule = (r: number, c: number, dark: boolean, isReserved = true) => {
    if (r >= 0 && r < size && c >= 0 && c < size) {
      grid[r][c] = dark;
      if (isReserved) reserved[r][c] = true;
    }
  };

  const drawFinder = (top: number, left: number) => {
    for (let r = -1; r <= 7; r++) {
      for (let c = -1; c <= 7; c++) {
        const rr = top + r;
        const cc = left + c;
        if (rr < 0 || rr >= size || cc < 0 || cc >= size) continue;
        const inOuter = r >= 0 && r <= 6 && c >= 0 && c <= 6;
        const onBorder = r === 0 || r === 6 || c === 0 || c === 6;
        const inCenter = r >= 2 && r <= 4 && c >= 2 && c <= 4;
        setModule(rr, cc, inOuter && (onBorder || inCenter), true);
      }
    }
  };

  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  // Timing patterns
  for (let i = 8; i < size - 8; i++) {
    const dark = i % 2 === 0;
    setModule(6, i, dark, true);
    setModule(i, 6, dark, true);
  }

  // Alignment patterns
  const align = VERSION_SPECS[version].align;
  for (const r of align) {
    for (const c of align) {
      if (reserved[r][c]) continue;
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const dark =
            Math.abs(dr) === 2 || Math.abs(dc) === 2 || (dr === 0 && dc === 0);
          setModule(r + dr, c + dc, dark, true);
        }
      }
    }
  }

  // Dark module & reserve format info areas
  setModule(size - 8, 8, true, true);
  for (let i = 0; i < 9; i++) {
    if (i !== 6) {
      reserved[8][i] = true;
      reserved[i][8] = true;
    }
  }
  for (let i = 0; i < 8; i++) {
    reserved[8][size - 1 - i] = true;
    if (i < 7) reserved[size - 1 - i][8] = true;
  }

  // Place data bits (zigzag)
  const bitStream: number[] = [];
  for (const cw of codewords) {
    for (let b = 7; b >= 0; b--) bitStream.push((cw >> b) & 1);
  }
  let bitIdx = 0;
  let upward = true;
  for (let col = size - 1; col > 0; col -= 2) {
    if (col === 6) col--;
    for (let i = 0; i < size; i++) {
      const r = upward ? size - 1 - i : i;
      for (const c of [col, col - 1]) {
        if (!reserved[r][c]) {
          const bit = bitIdx < bitStream.length ? bitStream[bitIdx++] : 0;
          grid[r][c] = bit === 1;
        }
      }
    }
    upward = !upward;
  }

  // Use mask pattern 0: (r + c) % 2 === 0
  const maskId = 0;
  const finalGrid: boolean[][] = grid.map((row, r) =>
    row.map((val, c) => {
      const dark = Boolean(val);
      if (reserved[r][c]) return dark;
      return (r + c) % 2 === 0 ? !dark : dark;
    })
  );

  // Write format info for mask 0, EC M
  const fmt = FORMAT_INFO_M[maskId];
  for (let i = 0; i <= 5; i++) finalGrid[8][i] = ((fmt >> (14 - i)) & 1) === 1;
  finalGrid[8][7] = ((fmt >> 8) & 1) === 1;
  finalGrid[8][8] = ((fmt >> 7) & 1) === 1;
  finalGrid[7][8] = ((fmt >> 6) & 1) === 1;
  for (let i = 9; i <= 14; i++) finalGrid[14 - i][8] = ((fmt >> (14 - i)) & 1) === 1;

  for (let i = 0; i <= 6; i++) finalGrid[size - 1 - i][8] = ((fmt >> i) & 1) === 1;
  for (let i = 7; i <= 14; i++) finalGrid[8][size - 15 + i] = ((fmt >> i) & 1) === 1;

  return finalGrid;
}
