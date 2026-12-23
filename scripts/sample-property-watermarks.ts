import { mkdir, readFile, writeFile } from "node:fs/promises";
import sharp from "sharp";
import { processPropertyImage } from "../src/lib/images/property-image";

const output = "outputs/property-watermark-samples";
const source = await readFile("public/images/hero/apartment.webp");
const size = await sharp(source).metadata();
if (!size.width || !size.height) throw new Error("Sample dimensions unavailable");
await mkdir(output, { recursive: true });
for (const [shape, width] of [
  ["landscape", size.width], ["portrait", Math.round(size.height * 0.75)], ["square", size.height],
] as const) {
  const input = width === size.width ? source : await sharp(source)
    .extract({ left: Math.round((size.width - width) / 2), top: 0, width, height: size.height })
    .webp().toBuffer();
  const image = await processPropertyImage(input);
  for (const variant of ["display", "card", "thumbnail"] as const) {
    const value = image[variant];
    const path = `${output}/${shape}-${variant}-${value.width}x${value.height}.webp`;
    await writeFile(path, value.data);
    console.log(path);
  }
}
