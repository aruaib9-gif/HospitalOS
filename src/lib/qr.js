// QR code for one short link: version 5, error level L, byte mode, mask 0.
// Fixed on purpose: it holds 106 characters, and one size prints predictably.
const SIZE = 37;
const DATA = 108;
const ECC = 26;

const EXP = [];
const LOG = [];
for (let i = 0, x = 1; i < 255; i += 1) {
  EXP[i] = x;
  LOG[x] = i;
  x = x & 128 ? (x << 1) ^ 0x11d : x << 1;
}
const mul = (a, b) => (a && b ? EXP[(LOG[a] + LOG[b]) % 255] : 0);

function errorCodewords(data) {
  let generator = [1];
  for (let i = 0; i < ECC; i += 1) {
    const next = new Array(generator.length + 1).fill(0);
    generator.forEach((g, j) => {
      next[j] ^= g;
      next[j + 1] ^= mul(g, EXP[i]);
    });
    generator = next;
  }
  const rest = [...data, ...new Array(ECC).fill(0)];
  for (let i = 0; i < data.length; i += 1) {
    const factor = rest[i];
    generator.forEach((g, j) => (rest[i + j] ^= mul(g, factor)));
  }
  return rest.slice(data.length);
}

export function qrMatrix(text) {
  const bytes = [...new TextEncoder().encode(text)];
  if (bytes.length > 106) throw new Error("This link is too long for the ticket's QR code.");
  let bits = "0100" + bytes.length.toString(2).padStart(8, "0") + bytes.map((b) => b.toString(2).padStart(8, "0")).join("") + "0000";
  bits = bits.padEnd(Math.ceil(bits.length / 8) * 8, "0");
  const data = bits.match(/.{8}/g).map((b) => parseInt(b, 2)).slice(0, DATA);
  for (let pad = 0; data.length < DATA; pad += 1) data.push(pad % 2 ? 0x11 : 0xec);
  const stream = [...data, ...errorCodewords(data)].map((b) => b.toString(2).padStart(8, "0")).join("");

  const cells = Array.from({ length: SIZE }, () => new Array(SIZE).fill(null));
  const square = (row, col, dark) => {
    if (row >= 0 && col >= 0 && row < SIZE && col < SIZE) cells[row][col] = dark;
  };
  for (const [r, c] of [[0, 0], [0, SIZE - 7], [SIZE - 7, 0]]) {
    for (let y = -1; y <= 7; y += 1) {
      for (let x = -1; x <= 7; x += 1) {
        const ring = Math.max(Math.abs(y - 3), Math.abs(x - 3));
        square(r + y, c + x, ring !== 2 && ring < 4);
      }
    }
  }
  for (let y = -2; y <= 2; y += 1) for (let x = -2; x <= 2; x += 1) square(30 + y, 30 + x, Math.max(Math.abs(y), Math.abs(x)) !== 1);
  for (let i = 8; i < SIZE - 8; i += 1) cells[6][i] = cells[i][6] = i % 2 === 0;

  // Format information for level L, mask 0.
  const format = 0b111011111000100;
  const bit = (i) => ((format >> i) & 1) === 1;
  for (let i = 0; i <= 5; i += 1) cells[i][8] = bit(i);
  cells[7][8] = bit(6);
  cells[8][8] = bit(7);
  cells[8][7] = bit(8);
  for (let i = 9; i < 15; i += 1) cells[8][14 - i] = bit(i);
  for (let i = 0; i < 8; i += 1) cells[8][SIZE - 1 - i] = bit(i);
  for (let i = 8; i < 15; i += 1) cells[SIZE - 15 + i][8] = bit(i);
  cells[SIZE - 8][8] = true;

  let index = 0;
  let up = true;
  for (let right = SIZE - 1; right > 0; right -= 2) {
    if (right === 6) right = 5;
    for (let n = 0; n < SIZE; n += 1) {
      const row = up ? SIZE - 1 - n : n;
      for (const col of [right, right - 1]) {
        if (cells[row][col] !== null) continue;
        const dark = stream[index] === "1";
        index += 1;
        cells[row][col] = (row + col) % 2 === 0 ? !dark : dark;
      }
    }
    up = !up;
  }
  return cells;
}

// One SVG path with a four-cell quiet border.
export function qrSvg(text) {
  const path = qrMatrix(text)
    .flatMap((row, y) => row.map((dark, x) => (dark ? `M${x + 4} ${y + 4}h1v1h-1z` : "")))
    .join("");
  const side = SIZE + 8;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${side} ${side}" shape-rendering="crispEdges"><rect width="${side}" height="${side}" fill="#fff"/><path d="${path}" fill="#000"/></svg>`;
}
