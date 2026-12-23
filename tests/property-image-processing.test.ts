import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import test from "node:test";
import sharp from "sharp";
import {
  detectPropertyImageFormat,
  processPropertyImage,
  PROPERTY_IMAGE,
  PROPERTY_WATERMARK_TEXT,
  propertyWatermarkLayout,
  watermarkSvg,
} from "../src/lib/images/property-image";
import { mediaVariantPath } from "../src/lib/images/media-variant";

test("watermark uses self-contained outlines in a proportional bottom panel", () => {
  assert.equal(PROPERTY_WATERMARK_TEXT, "www.ongoleproperty.com , call : 7788998459");
  const visibleCharacters = PROPERTY_WATERMARK_TEXT.replaceAll(" ", "").length;
  for (const [width, height] of [[1600, 900], [600, 1000], [240, 160]]) {
    const overlay = watermarkSvg(width, height);
    const svg = overlay.input.toString();
    assert.equal((svg.match(/<path\b/g) ?? []).length, visibleCharacters);
    assert.doesNotMatch(svg, /<text\b|font-|href=|url\(/i);
    assert.ok(overlay.left >= 0 && overlay.top >= 0);
    assert.ok(overlay.left + overlay.width <= width);
    assert.ok(overlay.top + overlay.height <= height);
  }
});

type Sample = {
  width: number;
  height: number;
  format: "jpeg" | "png" | "webp";
  orientation?: number;
};

async function sampleBuffer(sample: Sample) {
  let pipeline = sharp({
    create: {
      width: sample.width,
      height: sample.height,
      channels: sample.format === "png" ? 4 : 3,
      background: { r: 178, g: 192, b: 206, alpha: 0.7 },
    },
  });
  if (sample.orientation) pipeline = pipeline.withMetadata({ orientation: sample.orientation });
  if (sample.format === "png") return pipeline.png().toBuffer();
  if (sample.format === "webp") return pipeline.webp({ quality: 90 }).toBuffer();
  return pipeline.jpeg({ quality: 90 }).toBuffer();
}

async function verifyVariant(
  data: Buffer,
  width: number,
  height: number,
  maxWidth: number,
) {
  const metadata = await sharp(data).metadata();
  assert.equal(metadata.format, "webp");
  assert.equal(metadata.width, width);
  assert.equal(metadata.height, height);
  assert.ok(width <= maxWidth);
  assert.match(metadata.xmp?.toString() ?? "", /ongoleproperty:WatermarkVersion="1"/);

  const layout = propertyWatermarkLayout(width, height);
  const region = await sharp(data).extract({
    left: layout.left,
    top: layout.top,
    width: layout.width,
    height: layout.height,
  }).toBuffer();
  const stats = await sharp(region).stats();
  assert.ok(stats.channels.slice(0, 3).some((channel) => channel.max > 235));
}

test("processor preserves aspect ratio, strips source metadata and never upscales", async () => {
  const samples: Sample[] = [
    { width: 2400, height: 1350, format: "jpeg" },
    { width: 700, height: 1400, format: "png" },
    { width: 900, height: 900, format: "webp" },
    { width: 240, height: 160, format: "jpeg" },
    { width: 800, height: 1200, format: "jpeg", orientation: 6 },
  ];
  for (const sample of samples) {
    const result = await processPropertyImage(await sampleBuffer(sample));
    const displayedWidth = sample.orientation === 6 ? sample.height : sample.width;
    const displayedHeight = sample.orientation === 6 ? sample.width : sample.height;
    for (const [variant, maxWidth] of [
      [result.display, PROPERTY_IMAGE.display.width],
      [result.card, PROPERTY_IMAGE.card.width],
      [result.thumbnail, PROPERTY_IMAGE.thumbnail.width],
    ] as const) {
      await verifyVariant(variant.data, variant.width, variant.height, maxWidth);
      assert.ok(variant.width <= displayedWidth, "smaller images must not be enlarged");
      assert.ok(Math.abs(variant.width / variant.height - displayedWidth / displayedHeight) < 0.015);
    }
  }
});

test("processor validates signatures and rejects corrupt or unsupported content", async () => {
  assert.equal(detectPropertyImageFormat(Buffer.from("not an image")), null);
  await assert.rejects(() => processPropertyImage(Buffer.from("not an image")), /signature is unsupported/);
  const fakeJpeg = Buffer.from([0xff, 0xd8, 0xff, 0, 1, 2, 3]);
  await assert.rejects(() => processPropertyImage(fakeJpeg), /could not be decoded/);
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"/>');
  await assert.rejects(() => processPropertyImage(svg), /signature is unsupported/);
  await assert.rejects(
    () => processPropertyImage(Buffer.alloc(PROPERTY_IMAGE.maxSourceBytes + 1)),
    /smaller than 15 MB/,
  );
});

test("actual HEIC fixture is decoded, resized, watermarked and emitted as WebP", async () => {
  const source = await readFile(resolve("tests/fixtures/iphone-sample.heic"));
  assert.equal(detectPropertyImageFormat(source), "heic");
  const result = await processPropertyImage(source);
  assert.equal(result.source.format, "heic");
  assert.ok(result.source.width > 0 && result.source.height > 0);
  await verifyVariant(result.display.data, result.display.width, result.display.height, 1600);
  await verifyVariant(result.thumbnail.data, result.thumbnail.width, result.thumbnail.height, 600);
});

test("large HEIC container bodies still decode actual HEVC pixels", async () => {
  const original = await readFile(resolve("tests/fixtures/iphone-sample.heic"));
  for (const mib of [5, 10, 15]) {
    // A valid ISO-BMFF free box tests byte limits while retaining the genuine
    // test image. This does not simulate a higher-resolution iPhone capture.
    const size = mib * 1024 * 1024;
    const input = Buffer.alloc(size);
    original.copy(input);
    input.writeUInt32BE(size - original.length, original.length);
    input.write("free", original.length + 4, "ascii");
    const result = await processPropertyImage(input);
    assert.equal(result.source.format, "heic");
    await verifyVariant(result.thumbnail.data, result.thumbnail.width, result.thumbnail.height, 600);
  }
});

test("only trusted provenance can skip watermark application", async () => {
  const first = await processPropertyImage(await sampleBuffer({ width: 1200, height: 800, format: "jpeg" }));
  await assert.rejects(() => processPropertyImage(first.display.data), /already processed/);
  const trusted = await processPropertyImage(first.display.data, { trustedWatermark: true });
  assert.equal(trusted.source.alreadyWatermarked, true);
  assert.equal(trusted.source.format, "webp");
});

test("two uploads are processed concurrently without shared mutable image state", async () => {
  const results = await Promise.all([
    processPropertyImage(await sampleBuffer({ width: 1600, height: 900, format: "jpeg" })),
    processPropertyImage(await sampleBuffer({ width: 700, height: 1200, format: "png" })),
    processPropertyImage(await sampleBuffer({ width: 1000, height: 1000, format: "webp" })),
  ]);
  assert.equal(results.length, 3);
  assert.deepEqual(results.map((item) => item.source.format), ["jpeg", "png", "webp"]);
});

test("variant selection preserves legacy storage-path fallback", () => {
  const media = {
    storage_path: "owner/property/image.webp",
    variants: {
      display: { path: "owner/property/image-display.webp" },
      card: { path: "owner/property/image-card.webp" },
      thumbnail: { path: "owner/property/image-thumbnail.webp" },
    },
  };
  assert.equal(mediaVariantPath(media, "display"), "owner/property/image-display.webp");
  assert.equal(mediaVariantPath(media, "card"), "owner/property/image-card.webp");
  assert.equal(mediaVariantPath(media, "thumbnail"), "owner/property/image-thumbnail.webp");
  assert.equal(mediaVariantPath({ storage_path: "legacy/image.webp" }, "thumbnail"), "legacy/image.webp");
});
