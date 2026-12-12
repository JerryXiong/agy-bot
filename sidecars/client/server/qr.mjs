/**
 * Zero-dependency ISO/IEC 18004 QR Code encoder & SVG renderer (Versions 1-15, Byte mode).
 * Pure Node.js ESM for Agy Bot Host Pairing QR codes.
 */

const TOTAL_CODEWORDS = [
  0,
  26, 44, 70, 100, 134, 172, 196, 242, 292, 346,
  404, 466, 532, 581, 655,
];

// Error correction tables: [ecCodewordsPerBlock, numBlocks] indexed by version (1..15)
const EC_SPECS = {
  L: {
    formatBits: 1,
    versions: [
      null,
      [7, 1], [10, 1], [15, 1], [20, 1], [26, 1],
      [18, 2], [20, 2], [24, 2], [30, 2], [18, 4],
      [20, 4], [24, 4], [26, 4], [30, 4], [22, 6],
    ],
  },
  M: {
    formatBits: 0,
    versions: [
      null,
      [10, 1], [16, 1], [26, 1], [18, 2], [24, 2],
      [16, 4], [18, 4], [22, 4], [22, 5], [26, 5],
      [30, 5], [22, 8], [22, 9], [24, 9], [24, 10],
    ],
  },
  Q: {
    formatBits: 3,
    versions: [
      null,
      [13, 1], [22, 1], [18, 2], [26, 2], [18, 4],
      [24, 4], [18, 6], [22, 6], [20, 8], [24, 8],
      [28, 8], [26, 10], [24, 12], [20, 16], [30, 12],
    ],
  },
  H: {
    formatBits: 2,
    versions: [
      null,
      [17, 1], [28, 1], [22, 2], [16, 4], [22, 4],
      [28, 4], [26, 5], [26, 6], [24, 8], [28, 8],
      [24, 11], [28, 11], [22, 16], [24, 16], [24, 18],
    ],
  },
};

const ALIGNMENT_CENTERS = [
  [],
  [],
  [6, 18],
  [6, 22],
  [6, 26],
  [6, 30],
  [6, 34],
  [6, 22, 38],
  [6, 24, 42],
  [6, 26, 46],
  [6, 28, 50],
  [6, 30, 54],
  [6, 32, 58],
  [6, 34, 62],
  [6, 26, 46, 66],
  [6, 26, 48, 70],
];

// GF(256) with primitive polynomial 0x11D
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i += 1) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i += 1) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
})();

function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(degree) {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < degree; i += 1) {
    const next = new Uint8Array(poly.length + 1);
    const factor = GF_EXP[i];
    for (let j = 0; j < poly.length; j += 1) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return poly;
}

function rsComputeRemainder(data, ecLen) {
  const gen = rsGeneratorPoly(ecLen);
  const rem = new Uint8Array(ecLen);
  for (let i = 0; i < data.length; i += 1) {
    const factor = data[i] ^ rem[0];
    rem.copyWithin(0, 1);
    rem[ecLen - 1] = 0;
    if (factor !== 0) {
      for (let j = 0; j < ecLen; j += 1) {
        rem[j] ^= gfMul(gen[j + 1], factor);
      }
    }
  }
  return rem;
}

function appendBits(bitBuf, val, len) {
  for (let i = len - 1; i >= 0; i -= 1) {
    bitBuf.push((val >>> i) & 1);
  }
}

function pickVersion(byteLen, ecLevel) {
  const spec = EC_SPECS[ecLevel];
  if (!spec) {
    throw new Error(`Unsupported QR error correction level: ${ecLevel}`);
  }
  for (let version = 1; version <= 15; version += 1) {
    const [ecPerBlock, numBlocks] = spec.versions[version];
    const dataCodewords = TOTAL_CODEWORDS[version] - ecPerBlock * numBlocks;
    const countBits = version <= 9 ? 8 : 16;
    const requiredBits = 4 + countBits + byteLen * 8;
    if (requiredBits <= dataCodewords * 8) {
      return { version, ecPerBlock, numBlocks, dataCodewords };
    }
  }
  throw new Error(`QR payload too large (${byteLen} bytes) for versions 1-15 at level ${ecLevel}`);
}

function buildCodewords(bytes, { version, ecPerBlock, numBlocks, dataCodewords }) {
  const bits = [];
  // Byte mode indicator = 0100
  appendBits(bits, 0b0100, 4);
  appendBits(bits, bytes.length, version <= 9 ? 8 : 16);
  for (let i = 0; i < bytes.length; i += 1) {
    appendBits(bits, bytes[i], 8);
  }

  const maxDataBits = dataCodewords * 8;
  const termLen = Math.min(4, maxDataBits - bits.length);
  appendBits(bits, 0, termLen);

  while (bits.length % 8 !== 0) {
    bits.push(0);
  }

  const data = new Uint8Array(dataCodewords);
  const filledBytes = bits.length / 8;
  for (let i = 0; i < filledBytes; i += 1) {
    let b = 0;
    for (let j = 0; j < 8; j += 1) {
      b = (b << 1) | bits[i * 8 + j];
    }
    data[i] = b;
  }

  for (let i = filledBytes, padIdx = 0; i < dataCodewords; i += 1, padIdx += 1) {
    data[i] = padIdx % 2 === 0 ? 0xec : 0x11;
  }

  const shortBlockLen = Math.floor(dataCodewords / numBlocks);
  const numLongBlocks = dataCodewords % numBlocks;
  const numShortBlocks = numBlocks - numLongBlocks;

  const dataBlocks = [];
  const ecBlocks = [];
  let offset = 0;
  for (let b = 0; b < numBlocks; b += 1) {
    const len = shortBlockLen + (b >= numShortBlocks ? 1 : 0);
    const slice = data.subarray(offset, offset + len);
    offset += len;
    dataBlocks.push(slice);
    ecBlocks.push(rsComputeRemainder(slice, ecPerBlock));
  }

  const result = new Uint8Array(TOTAL_CODEWORDS[version]);
  let outIdx = 0;
  const maxBlockDataLen = shortBlockLen + (numLongBlocks > 0 ? 1 : 0);
  for (let i = 0; i < maxBlockDataLen; i += 1) {
    for (let b = 0; b < numBlocks; b += 1) {
      if (i < dataBlocks[b].length) {
        result[outIdx++] = dataBlocks[b][i];
      }
    }
  }
  for (let i = 0; i < ecPerBlock; i += 1) {
    for (let b = 0; b < numBlocks; b += 1) {
      result[outIdx++] = ecBlocks[b][i];
    }
  }
  return result;
}

function makeMatrix(size) {
  return Array.from({ length: size }, () => new Uint8Array(size));
}

function cloneMatrix(src) {
  return src.map((row) => Uint8Array.from(row));
}

function setFunctionModule(modules, isFunction, r, c, dark) {
  modules[r][c] = dark ? 1 : 0;
  isFunction[r][c] = 1;
}

function drawFinderPattern(modules, isFunction, centerRow, centerCol) {
  const size = modules.length;
  for (let dr = -4; dr <= 4; dr += 1) {
    for (let dc = -4; dc <= 4; dc += 1) {
      const r = centerRow + dr;
      const c = centerCol + dc;
      if (r < 0 || r >= size || c < 0 || c >= size) continue;
      const dist = Math.max(Math.abs(dr), Math.abs(dc));
      const dark = dist !== 2 && dist !== 4;
      setFunctionModule(modules, isFunction, r, c, dark);
    }
  }
}

function drawAlignmentPattern(modules, isFunction, centerRow, centerCol) {
  for (let dr = -2; dr <= 2; dr += 1) {
    for (let dc = -2; dc <= 2; dc += 1) {
      const dist = Math.max(Math.abs(dr), Math.abs(dc));
      setFunctionModule(modules, isFunction, centerRow + dr, centerCol + dc, dist !== 1);
    }
  }
}

function computeFormatBits(ecFormatBits, mask) {
  const data = (ecFormatBits << 3) | mask;
  let rem = data;
  for (let i = 0; i < 10; i += 1) {
    rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  }
  return ((data << 10) | rem) ^ 0x5412;
}

function drawFormatBits(modules, isFunction, ecFormatBits, mask) {
  const size = modules.length;
  const bits = computeFormatBits(ecFormatBits, mask);

  // Copy 1 around top-left finder
  for (let i = 0; i <= 5; i += 1) {
    setFunctionModule(modules, isFunction, i, 8, ((bits >>> i) & 1) !== 0);
  }
  setFunctionModule(modules, isFunction, 7, 8, ((bits >>> 6) & 1) !== 0);
  setFunctionModule(modules, isFunction, 8, 8, ((bits >>> 7) & 1) !== 0);
  setFunctionModule(modules, isFunction, 8, 7, ((bits >>> 8) & 1) !== 0);
  for (let i = 9; i < 15; i += 1) {
    setFunctionModule(modules, isFunction, 8, 14 - i, ((bits >>> i) & 1) !== 0);
  }

  // Copy 2 across top-right and bottom-left
  for (let i = 0; i < 8; i += 1) {
    setFunctionModule(modules, isFunction, 8, size - 1 - i, ((bits >>> i) & 1) !== 0);
  }
  for (let i = 8; i < 15; i += 1) {
    setFunctionModule(modules, isFunction, size - 15 + i, 8, ((bits >>> i) & 1) !== 0);
  }
  // Always-dark module
  setFunctionModule(modules, isFunction, size - 8, 8, true);
}

function drawVersionBits(modules, isFunction, version) {
  if (version < 7) return;
  const size = modules.length;
  let rem = version;
  for (let i = 0; i < 12; i += 1) {
    rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
  }
  const bits = (version << 12) | rem;
  for (let i = 0; i < 18; i += 1) {
    const dark = ((bits >>> i) & 1) !== 0;
    const a = size - 11 + (i % 3);
    const b = Math.floor(i / 3);
    setFunctionModule(modules, isFunction, b, a, dark);
    setFunctionModule(modules, isFunction, a, b, dark);
  }
}

function drawFunctionPatterns(modules, isFunction, version, ecFormatBits) {
  const size = modules.length;

  // Timing patterns
  for (let i = 0; i < size; i += 1) {
    setFunctionModule(modules, isFunction, 6, i, i % 2 === 0);
    setFunctionModule(modules, isFunction, i, 6, i % 2 === 0);
  }

  // Three finder patterns + white separators
  drawFinderPattern(modules, isFunction, 3, 3);
  drawFinderPattern(modules, isFunction, 3, size - 4);
  drawFinderPattern(modules, isFunction, size - 4, 3);

  // Alignment patterns
  const centers = ALIGNMENT_CENTERS[version];
  for (let i = 0; i < centers.length; i += 1) {
    for (let j = 0; j < centers.length; j += 1) {
      const isCorner =
        (i === 0 && j === 0) ||
        (i === 0 && j === centers.length - 1) ||
        (i === centers.length - 1 && j === 0);
      if (isCorner) continue;
      drawAlignmentPattern(modules, isFunction, centers[i], centers[j]);
    }
  }

  // Reserve format & version areas (format bits overwritten after mask selection)
  drawFormatBits(modules, isFunction, ecFormatBits, 0);
  drawVersionBits(modules, isFunction, version);
}

function placeCodewords(modules, isFunction, codewords) {
  const size = modules.length;
  const totalBits = codewords.length * 8;
  let bitIdx = 0;

  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    const upward = ((right + 1) & 2) === 0;
    for (let vert = 0; vert < size; vert += 1) {
      const r = upward ? size - 1 - vert : vert;
      for (let j = 0; j < 2; j += 1) {
        const c = right - j;
        if (isFunction[r][c]) continue;
        let dark = false;
        if (bitIdx < totalBits) {
          dark = ((codewords[bitIdx >>> 3] >>> (7 - (bitIdx & 7))) & 1) !== 0;
          bitIdx += 1;
        }
        modules[r][c] = dark ? 1 : 0;
      }
    }
  }
}

function shouldFlipMask(mask, r, c) {
  switch (mask) {
    case 0: return (r + c) % 2 === 0;
    case 1: return r % 2 === 0;
    case 2: return c % 3 === 0;
    case 3: return (r + c) % 3 === 0;
    case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    case 7: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
    default: return false;
  }
}

function applyMask(baseModules, isFunction, mask) {
  const size = baseModules.length;
  const masked = cloneMatrix(baseModules);
  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      if (!isFunction[r][c] && shouldFlipMask(mask, r, c)) {
        masked[r][c] ^= 1;
      }
    }
  }
  return masked;
}

function countFinderLikePenalty(line) {
  let score = 0;
  const len = line.length;
  for (let i = 0; i <= len - 11; i += 1) {
    // 10111010000 or 00001011101
    if (
      line[i] === 1 && line[i + 1] === 0 && line[i + 2] === 1 &&
      line[i + 3] === 1 && line[i + 4] === 1 && line[i + 5] === 0 &&
      line[i + 6] === 1 && line[i + 7] === 0 && line[i + 8] === 0 &&
      line[i + 9] === 0 && line[i + 10] === 0
    ) {
      score += 40;
    }
    if (
      line[i] === 0 && line[i + 1] === 0 && line[i + 2] === 0 &&
      line[i + 3] === 0 && line[i + 4] === 1 && line[i + 5] === 0 &&
      line[i + 6] === 1 && line[i + 7] === 1 && line[i + 8] === 1 &&
      line[i + 9] === 0 && line[i + 10] === 1
    ) {
      score += 40;
    }
  }
  return score;
}

function evaluatePenalty(modules) {
  const size = modules.length;
  let penalty = 0;
  let darkCount = 0;

  // N1 (adjacent same-color runs) & N3 (finder-like patterns) along rows
  for (let r = 0; r < size; r += 1) {
    const row = modules[r];
    let runColor = row[0];
    let runLen = 1;
    if (runColor) darkCount += 1;
    for (let c = 1; c < size; c += 1) {
      if (row[c]) darkCount += 1;
      if (row[c] === runColor) {
        runLen += 1;
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5);
        runColor = row[c];
        runLen = 1;
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5);
    penalty += countFinderLikePenalty(row);
  }

  // N1 & N3 along columns
  const colBuf = new Uint8Array(size);
  for (let c = 0; c < size; c += 1) {
    let runColor = modules[0][c];
    let runLen = 1;
    colBuf[0] = runColor;
    for (let r = 1; r < size; r += 1) {
      const val = modules[r][c];
      colBuf[r] = val;
      if (val === runColor) {
        runLen += 1;
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5);
        runColor = val;
        runLen = 1;
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5);
    penalty += countFinderLikePenalty(colBuf);
  }

  // N2: 2x2 blocks of same color
  for (let r = 0; r < size - 1; r += 1) {
    for (let c = 0; c < size - 1; c += 1) {
      const v = modules[r][c];
      if (v === modules[r][c + 1] && v === modules[r + 1][c] && v === modules[r + 1][c + 1]) {
        penalty += 3;
      }
    }
  }

  // N4: dark/light balance
  const total = size * size;
  const k = Math.floor(Math.abs(darkCount * 20 - total * 10) / total);
  penalty += k * 10;

  return penalty;
}

/**
 * Encode a UTF-8 string into a QR matrix.
 * @param {string} text
 * @param {{ ecLevel?: 'L'|'M'|'Q'|'H' }} [opts]
 * @returns {{ version: number, size: number, mask: number, ecLevel: string, modules: Uint8Array[] }}
 */
export function encodeQrMatrix(text, opts = {}) {
  const ecLevel = String(opts?.ecLevel || 'M').toUpperCase();
  const bytes = Buffer.from(String(text ?? ''), 'utf8');
  const versionInfo = pickVersion(bytes.length, ecLevel);
  const { version } = versionInfo;
  const size = 17 + version * 4;
  const ecFormatBits = EC_SPECS[ecLevel].formatBits;

  const codewords = buildCodewords(bytes, versionInfo);
  const baseModules = makeMatrix(size);
  const isFunction = makeMatrix(size);

  drawFunctionPatterns(baseModules, isFunction, version, ecFormatBits);
  placeCodewords(baseModules, isFunction, codewords);

  let bestMask = 0;
  let bestPenalty = Infinity;
  let bestModules = null;

  for (let mask = 0; mask < 8; mask += 1) {
    const candidate = applyMask(baseModules, isFunction, mask);
    drawFormatBits(candidate, isFunction, ecFormatBits, mask);
    const penalty = evaluatePenalty(candidate);
    if (penalty < bestPenalty) {
      bestPenalty = penalty;
      bestMask = mask;
      bestModules = candidate;
    }
  }

  return {
    version,
    size,
    mask: bestMask,
    ecLevel,
    modules: bestModules,
  };
}

/**
 * Render a crisp, quiet-zoned inline SVG QR code using a single optimized path.
 * @param {string} text
 * @param {{ ecLevel?: 'L'|'M'|'Q'|'H', margin?: number, dark?: string, light?: string }} [opts]
 * @returns {string}
 */
export function renderQrSvg(text, opts = {}) {
  const { size, modules } = encodeQrMatrix(text, opts);
  const margin = Number.isInteger(opts?.margin) && opts.margin >= 2 ? opts.margin : 4;
  const dark = String(opts?.dark || '#0F172A').replace(/[^#a-zA-Z0-9(),.% -]/g, '');
  const light = String(opts?.light || '#FFFFFF').replace(/[^#a-zA-Z0-9(),.% -]/g, '');
  const viewSize = size + margin * 2;

  const pathParts = [];
  for (let r = 0; r < size; r += 1) {
    const row = modules[r];
    let c = 0;
    while (c < size) {
      if (!row[c]) {
        c += 1;
        continue;
      }
      const start = c;
      while (c < size && row[c]) c += 1;
      const runWidth = c - start;
      pathParts.push(`M${start + margin} ${r + margin}h${runWidth}v1h-${runWidth}z`);
    }
  }

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${viewSize} ${viewSize}" shape-rendering="crispEdges" role="img" aria-label="Agy Bot Pairing QR Code">`,
    `<rect width="100%" height="100%" fill="${light}"/>`,
    `<path d="${pathParts.join('')}" fill="${dark}"/>`,
    `</svg>`,
  ].join('');
}
