import sharp, { type SharpOptions } from "sharp";
import { decodeHeicInWorker } from "./isolated-heic";
import { watermarkOutline } from "./watermark-outline";

export const PROPERTY_IMAGE = {
  display: { width: 1600, quality: 80 },
  card: { width: 900, quality: 76 },
  thumbnail: { width: 600, quality: 74 },
  maxSourceBytes: 15 * 1024 * 1024,
  maxInputPixels: 40_000_000,
  maxOutputHeight: 4800,
  processingTimeoutMs: 25_000,
  maxConcurrent: 2,
  processingVersion: 2,
  watermarkVersion: 1,
} as const;

export const PROPERTY_WATERMARK_TEXT =
  "www.ongoleproperty.com , call : 7788998459";

const outline = watermarkOutline(PROPERTY_WATERMARK_TEXT);
const PROCESSING_XMP = `<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description xmlns:ongoleproperty="https://www.ongoleproperty.com/ns/image/1.0/" ongoleproperty:ProcessingVersion="${PROPERTY_IMAGE.processingVersion}" ongoleproperty:WatermarkVersion="${PROPERTY_IMAGE.watermarkVersion}"/></rdf:RDF></x:xmpmeta>`;
const WATERMARK_XMP_MARKER = "ongoleproperty:WatermarkVersion";

type SourceFormat = "jpeg" | "png" | "webp" | "heic" | "heif";

export class PropertyImageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PropertyImageError";
  }
}

export type ProcessedPropertyImageVariant = {
  data: Buffer;
  width: number;
  height: number;
  format: "webp";
  byteSize: number;
};

export type ProcessedPropertyImage = {
  display: ProcessedPropertyImageVariant;
  card: ProcessedPropertyImageVariant;
  thumbnail: ProcessedPropertyImageVariant;
  source: {
    format: SourceFormat;
    width: number;
    height: number;
    alreadyWatermarked: boolean;
  };
};

type VariantConfig = { width: number; quality: number };
type DecodedSource = {
  input: Buffer;
  options: SharpOptions;
  format: SourceFormat;
  width: number;
  height: number;
  alreadyWatermarked: boolean;
};

let activeJobs = 0;
const waitingJobs: Array<() => void> = [];

async function withProcessingSlot<T>(job: () => Promise<T>) {
  if (activeJobs >= PROPERTY_IMAGE.maxConcurrent) {
    if (waitingJobs.length >= 4) {
      throw new PropertyImageError("Photo processing is busy. Please try again shortly.");
    }
    await new Promise<void>((resolve) => waitingJobs.push(resolve));
  }
  activeJobs += 1;
  try {
    return await job();
  } finally {
    activeJobs -= 1;
    waitingJobs.shift()?.();
  }
}

function hasBytes(source: Buffer, offset: number, bytes: readonly number[]) {
  return bytes.every((value, index) => source[offset + index] === value);
}

export function detectPropertyImageFormat(source: Buffer): SourceFormat | null {
  if (source.length >= 3 && hasBytes(source, 0, [0xff, 0xd8, 0xff])) return "jpeg";
  if (source.length >= 8 && hasBytes(source, 0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "png";
  if (source.length >= 12 && source.subarray(0, 4).toString("ascii") === "RIFF" && source.subarray(8, 12).toString("ascii") === "WEBP") return "webp";
  if (source.length >= 12 && source.subarray(4, 8).toString("ascii") === "ftyp") {
    const brands = source.subarray(8, Math.min(source.length, 64)).toString("ascii");
    if (/hei[csx]|hev[csx]/.test(brands)) return "heic";
    if (/mif1|msf1/.test(brands)) return "heif";
  }
  return null;
}

export function propertyWatermarkLayout(width: number, height: number) {
  const margin = Math.max(6, Math.round(Math.min(width, height) * 0.025));
  const availableWidth = Math.max(1, width - margin * 2);
  const boxWidth = Math.min(availableWidth, Math.round(width * 0.94));
  const horizontalPadding = Math.round(boxWidth * 0.08);
  const scale = Math.min((height - margin - 2) / (outline.height + 5),
    Math.max(0.01, (boxWidth - 2 * horizontalPadding) / outline.width));
  const verticalPadding = Math.ceil(2.5 * scale);
  const boxHeight = Math.min(height - margin, Math.ceil(outline.height * scale) + 2 * verticalPadding);

  return {
    left: Math.round((width - boxWidth) / 2),
    top: Math.max(0, height - margin - boxHeight),
    width: boxWidth,
    height: boxHeight,
    scale,
  };
}

export function watermarkSvg(width: number, height: number) {
  const layout = propertyWatermarkLayout(width, height);
  const left = (layout.width - outline.width * layout.scale) / 2;
  const top = (layout.height - outline.height * layout.scale) / 2;
  const radius = Math.max(3, Math.round(Math.min(width, height) * 0.008));
  const svg = `<svg width="${layout.width}" height="${layout.height}" xmlns="http://www.w3.org/2000/svg">
    <rect width="100%" height="100%" rx="${radius}" fill="#111827" fill-opacity="0.68"/>
    <g transform="translate(${left} ${top}) scale(${layout.scale})" fill="none" stroke="#fff" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round">${outline.paths}</g>
  </svg>`;
  return { input: Buffer.from(svg), ...layout };
}

async function decodeSource(source: Buffer, format: SourceFormat): Promise<DecodedSource> {
  if (format === "heic" || format === "heif") {
    let decoded: Awaited<ReturnType<typeof decodeHeicInWorker>>;
    try {
      decoded = await decodeHeicInWorker(source, PROPERTY_IMAGE.maxInputPixels, 18_000);
    } catch (error) {
      throw new PropertyImageError(error instanceof Error && !("code" in error)
        ? error.message : "HEIC/HEIF image content could not be decoded.");
    }
    const pixels = decoded.width * decoded.height;
    if (!decoded.width || !decoded.height || pixels > PROPERTY_IMAGE.maxInputPixels || decoded.data.byteLength !== pixels * 4) {
      throw new PropertyImageError("Image dimensions are unsupported or too large.");
    }
    return {
      input: Buffer.from(decoded.data.buffer, decoded.data.byteOffset, decoded.data.byteLength),
      options: { raw: { width: decoded.width, height: decoded.height, channels: 4 } },
      format,
      width: decoded.width,
      height: decoded.height,
      alreadyWatermarked: false,
    };
  }

  let metadata;
  try {
    metadata = await sharp(source, { failOn: "warning", limitInputPixels: PROPERTY_IMAGE.maxInputPixels })
      .timeout({ seconds: Math.ceil(PROPERTY_IMAGE.processingTimeoutMs / 1000) })
      .metadata();
  } catch {
    throw new PropertyImageError("Image content could not be decoded.");
  }
  if (!metadata.width || !metadata.height || metadata.width < 16 || metadata.height < 16 ||
      metadata.width * metadata.height > PROPERTY_IMAGE.maxInputPixels ||
      (metadata.pages ?? 1) !== 1 || metadata.format !== format) {
    throw new PropertyImageError("Image content or dimensions are unsupported.");
  }
  return {
    input: source,
    options: { failOn: "warning", limitInputPixels: PROPERTY_IMAGE.maxInputPixels },
    format,
    width: metadata.width,
    height: metadata.height,
    alreadyWatermarked: metadata.xmp?.includes(WATERMARK_XMP_MARKER) ?? false,
  };
}

function remainingSeconds(deadline: number) {
  const remaining = deadline - Date.now();
  if (remaining <= 0) throw new PropertyImageError("Photo processing timed out. Try a smaller photo.");
  return Math.ceil(remaining / 1000);
}

async function renderVariant(source: DecodedSource, config: VariantConfig, deadline: number) {
  const resized = await sharp(source.input, source.options)
    .timeout({ seconds: remainingSeconds(deadline) })
    .rotate()
    .resize({ width: config.width, height: PROPERTY_IMAGE.maxOutputHeight, withoutEnlargement: true, fit: "inside" })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width, height } = resized.info;
  const pipeline = sharp(resized.data, { raw: { width, height, channels: 4 } });
  if (!source.alreadyWatermarked) {
    const watermark = watermarkSvg(width, height);
    pipeline.composite([{ input: watermark.input, left: watermark.left, top: watermark.top }]);
  }
  const data = await pipeline
    .timeout({ seconds: remainingSeconds(deadline) })
    .webp({ quality: config.quality, effort: 5, smartSubsample: true })
    .withXmp(PROCESSING_XMP)
    .toBuffer();
  const metadata = await sharp(data).metadata();
  if (metadata.format !== "webp" || metadata.width !== width || metadata.height !== height) {
    throw new PropertyImageError("Processed image dimensions are invalid.");
  }
  return { data, width, height, format: "webp" as const, byteSize: data.byteLength };
}

async function processWithinSlot(source: Buffer, trustedWatermark: boolean): Promise<ProcessedPropertyImage> {
  try {
    const detected = detectPropertyImageFormat(source);
    if (!detected) throw new PropertyImageError("Image signature is unsupported.");
    const deadline = Date.now() + PROPERTY_IMAGE.processingTimeoutMs;
    const decoded = await decodeSource(source, detected);
    if (decoded.alreadyWatermarked && !trustedWatermark) {
      throw new PropertyImageError("This photo was already processed. Please upload the original photo.");
    }
    decoded.alreadyWatermarked = trustedWatermark;
    const display = await renderVariant(decoded, PROPERTY_IMAGE.display, deadline);
    const card = await renderVariant(decoded, PROPERTY_IMAGE.card, deadline);
    const thumbnail = await renderVariant(decoded, PROPERTY_IMAGE.thumbnail, deadline);
    return {
      display,
      card,
      thumbnail,
      source: {
        format: decoded.format,
        width: decoded.width,
        height: decoded.height,
        alreadyWatermarked: decoded.alreadyWatermarked,
      },
    };
  } catch (error) {
    if (error instanceof PropertyImageError) throw error;
    if (error instanceof Error && /timeout/i.test(error.message)) {
      throw new PropertyImageError("Image processing timed out.");
    }
    throw error;
  }
}

export async function processPropertyImage(source: Buffer, { trustedWatermark = false } = {}): Promise<ProcessedPropertyImage> {
  if (!source.byteLength || source.byteLength > PROPERTY_IMAGE.maxSourceBytes) {
    throw new PropertyImageError(`Image must be smaller than ${PROPERTY_IMAGE.maxSourceBytes / 1024 / 1024} MB.`);
  }
  return withProcessingSlot(() => processWithinSlot(source, trustedWatermark));
}
