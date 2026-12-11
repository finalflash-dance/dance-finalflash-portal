/** QR Model 2, version 6-L, byte mode, mask 0. Sized for HTTPS recovery URLs. */
const SIZE = 41;
const DATA_WORDS = 136;
const BLOCK_DATA_WORDS = 68;
const ECC_WORDS = 18;
const QUIET_ZONE = 4;
export const QR_MAX_BYTES = 134;

function fieldProduct(a: number, b: number) {
  let result = 0;
  while (b > 0) {
    if (b & 1) result ^= a;
    a = (a << 1) ^ (a & 0x80 ? 0x11d : 0);
    b >>>= 1;
  }
  return result;
}

function eccGenerator() {
  let polynomial = [1];
  let root = 1;
  for (let degree = 0; degree < ECC_WORDS; degree++) {
    const next = Array<number>(polynomial.length + 1).fill(0);
    for (const [index, coefficient] of polynomial.entries()) {
      next[index] ^= coefficient;
      next[index + 1] ^= fieldProduct(coefficient, root);
    }
    polynomial = next;
    root = fieldProduct(root, 2);
  }
  return polynomial;
}

function errorCorrection(block: number[], generator: number[]) {
  const remainder = [...block, ...Array<number>(ECC_WORDS).fill(0)];
  for (let index = 0; index < block.length; index++) {
    const leading = remainder[index];
    for (const [offset, coefficient] of generator.entries()) {
      remainder[index + offset] ^= fieldProduct(leading, coefficient);
    }
  }
  return remainder.slice(-ECC_WORDS);
}

function codewords(text: string) {
  const bytes = new TextEncoder().encode(text);
  if (bytes.length > QR_MAX_BYTES) throw new RangeError("Recovery URL is too long for the QR version");

  const bits: number[] = [];
  const append = (value: number, length: number) => {
    for (let index = length - 1; index >= 0; index--) bits.push((value >>> index) & 1);
  };
  append(0b0100, 4); // Byte-mode indicator
  append(bytes.length, 8);
  for (const byte of bytes) append(byte, 8);
  append(0, 4); // Terminator, on a byte boundary for this mode and version
  while (bits.length < DATA_WORDS * 8) {
    append(0xec, 8);
    if (bits.length < DATA_WORDS * 8) append(0x11, 8);
  }

  const words = [];
  for (let index = 0; index < bits.length; index += 8) {
    words.push(bits.slice(index, index + 8).reduce((word, bit) => (word << 1) | bit, 0));
  }
  const first = words.slice(0, BLOCK_DATA_WORDS);
  const second = words.slice(BLOCK_DATA_WORDS);
  const generator = eccGenerator();
  const firstEcc = errorCorrection(first, generator);
  const secondEcc = errorCorrection(second, generator);

  return [...first.flatMap((word, i) => [word, second[i]]), ...firstEcc.flatMap((word, i) => [word, secondEcc[i]])];
}

export function recoveryQrMatrix(text: string): boolean[][] {
  const modules = Array.from({ length: SIZE }, () => Array<boolean | null>(SIZE).fill(null));
  const set = (x: number, y: number, dark: boolean) => {
    if (x >= 0 && x < SIZE && y >= 0 && y < SIZE) modules[y][x] = dark;
  };

  for (let index = 0; index < SIZE; index++) {
    set(6, index, index % 2 === 0);
    set(index, 6, index % 2 === 0);
  }
  for (const [centerX, centerY] of [[3, 3], [SIZE - 4, 3], [3, SIZE - 4]]) {
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const distance = Math.max(Math.abs(dx), Math.abs(dy));
        set(centerX + dx, centerY + dy, distance !== 4 && distance !== 2);
      }
    }
  }
  // Version 6's only alignment pattern that does not overlap a finder.
  for (let dy = -2; dy <= 2; dy++) {
    for (let dx = -2; dx <= 2; dx++) {
      set(34 + dx, 34 + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    }
  }

  // BCH-encoded format bits for error correction level L and mask 0.
  const format = (index: number) => ((0x77c4 >>> index) & 1) === 1;
  for (let i = 0; i < 6; i++) set(8, i, format(i));
  set(8, 7, format(6));
  set(8, 8, format(7));
  set(7, 8, format(8));
  for (let i = 9; i < 15; i++) set(14 - i, 8, format(i));
  for (let i = 0; i < 8; i++) set(SIZE - 1 - i, 8, format(i));
  for (let i = 8; i < 15; i++) set(8, SIZE - 15 + i, format(i));
  set(8, SIZE - 8, true);

  const words = codewords(text);
  let bitIndex = 0;
  let upward = true;
  for (let right = SIZE - 1; right > 0; right -= 2) {
    if (right === 6) right--;
    for (let row = 0; row < SIZE; row++) {
      const y = upward ? SIZE - 1 - row : row;
      for (const x of [right, right - 1]) {
        if (modules[y][x] !== null) continue;
        const word = words[Math.floor(bitIndex / 8)] ?? 0;
        const dark = ((word >>> (7 - bitIndex % 8)) & 1) === 1;
        set(x, y, dark !== ((x + y) % 2 === 0));
        bitIndex++;
      }
    }
    upward = !upward;
  }
  return modules.map((row) => row.map((module) => module === true));
}

export function recoveryQrSvg(text: string) {
  const matrix = recoveryQrMatrix(text);
  const commands = matrix.flatMap((row, y) => row.flatMap((dark, x) =>
    dark ? [`M${x + QUIET_ZONE} ${y + QUIET_ZONE}h1v1h-1z`] : [],
  ));
  return { size: SIZE + QUIET_ZONE * 2, path: commands.join("") };
}
