// Original monoline glyphs on a 14-unit baseline. Round 1.85-unit strokes
// give the fixed watermark a bold weight without SVG text or font discovery.
const glyphs: Record<string, readonly [advance: number, path: string]> = {
  " ": [4, ""],
  ".": [4, "M1.7 13.9v.1"],
  ",": [4, "M2 13.4q0 1.7-1 2.5"],
  ":": [4, "M1.7 7.4v.1m0 5.6v.1"],
  a: [8, "M6 6v8m0-6C4 4.4 1 6 1 10s3 5.6 5 2"],
  c: [7.5, "M5.8 7.2C3.6 4.6 1 6.5 1 10s2.6 5.4 4.8 2.8"],
  e: [8, "M1.2 9.7h5.2C6.4 4.6 1 4.7 1 10c0 4.1 3 5.1 5.2 2.8"],
  g: [8, "M6 6v8.7c0 3.1-2.2 4.1-4.9 2.4M6 8C4 4.4 1 6 1 10s3 5.6 5 2"],
  l: [4, "M1.5 2v12"],
  m: [12, "M1 14V6m0 2q2.6-4 4.7 0v6m0-6q3.7-4.3 4.7.7V14"],
  n: [8.5, "M1 14V6m0 2C3.2 4.7 6.6 5.5 6.6 9v5"],
  o: [8.5, "M6.7 10c0 5.4-5.7 5.4-5.7 0s5.7-5.4 5.7 0Z"],
  p: [8.5, "M1 17.8V6m0 2c2-3.7 5.7-2.3 5.7 2S3 15.7 1 12"],
  r: [6, "M1 14V6m0 2q1.1-2.5 3.4-1.9"],
  t: [6, "M2.2 3.6v8.1q0 3.1 2.4 1.8M.8 6.4h4"],
  w: [12, "M1 6l2.1 8L6 6l2.9 8L11 6"],
  y: [8, "M1 6l2.9 7.4M6.5 6l-3 9.3q-.8 2.5-2.7 2.5"],
  "4": [9, "M6.1 14V2L1 10.3h6.5"],
  "5": [9, "M7 2H2l-.7 5.7C4.3 6 7.1 7 7.1 10.3c0 3.7-3.9 4.7-6.2 2.4"],
  "7": [8.5, "M1 2h6L2.8 14"],
  "8": [9, "M4.1 7.7C.4 7.7.4 2 4.1 2s3.7 5.7 0 5.7c4.4 0 4.4 6.3 0 6.3s-4.4-6.3 0-6.3Z"],
  "9": [9, "M6.9 7C5.8 10.1 1 9.9 1 5.5S7 1 7 5.6c0 5.3-1.9 7.9-4.5 8.4"],
};

export function watermarkOutline(text: string) {
  let width = 0;
  const paths = Array.from(text, (character) => {
    const glyph = glyphs[character];
    if (!glyph) throw new Error(`No watermark outline for ${JSON.stringify(character)}`);
    const [advance, path] = glyph;
    const left = width;
    width += advance;
    return path ? `<path transform="translate(${left} 0)" d="${path}"/>` : "";
  }).join("");

  return { width, height: 18, paths };
}
