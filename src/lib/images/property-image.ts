import sharp from "sharp";
import { watermarkOutline } from "./watermark-outline";

export const PROPERTY_IMAGE = {
  display: { width: 1200, height: 800, quality: 85 },
  card: { width: 900, height: 450, quality: 82 },
  thumbnail: { width: 600, height: 400, quality: 80 },
  maxSourceBytes: 15 * 1024 * 1024,
  maxInputPixels: 40_000_000,
} as const;

export const PROPERTY_WATERMARK_TEXT =
  "www.ongoleproperty.com , call : 7788998459";

const outline = watermarkOutline(PROPERTY_WATERMARK_TEXT);

const SUPPORTED_DECODED_FORMATS = new Set(["jpeg", "png", "webp"]);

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
    format: "jpeg" | "png" | "webp";
    width: number;
    height: number;
  };
};

type VariantConfig = {
  width: number;
  height: number;
  quality: number;
};

export function propertyWatermarkLayout(width: number, height: number) {
  const margin = Math.max(10, Math.round(Math.min(width, height) * 0.025));
  const availableWidth = width - margin * 2;
  const boxWidth = Math.min(availableWidth, Math.round(width * 0.94));
  const horizontalPadding = Math.round(boxWidth * 0.08);
  const scale = (boxWidth - 2 * horizontalPadding) / outline.width;
  const verticalPadding = Math.ceil(2.5 * scale);
  const boxHeight = Math.ceil(outline.height * scale) + 2 * verticalPadding;

  return {
    left: Math.round((width - boxWidth) / 2),
    top: height - margin - boxHeight,
    width: boxWidth,
    height: boxHeight,
    scale,
  };
}

export function watermarkSvg(width: number, height: number) {
  const layout = propertyWatermarkLayout(width, height);
  const left = (layout.width - outline.width * layout.scale) / 2;
  const top = (layout.height - outline.height * layout.scale) / 2;
  const svg = `<svg width="${layout.width}" height="${layout.height}" xmlns="http://www.w3.org/2000/svg">
    <rect width="100%" height="100%" rx="8" fill="#111827" fill-opacity="0.68"/>
    <g transform="translate(${left} ${top}) scale(${layout.scale})" fill="none" stroke="#fff" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round">${outline.paths}</g>
  </svg>`;
  return { input: Buffer.from(svg), ...layout };
}

async function renderVariant(source: Buffer, config: VariantConfig) {
  const watermark = watermarkSvg(config.width, config.height);
  const data = await sharp(source, {
    failOn: "warning",
    limitInputPixels: PROPERTY_IMAGE.maxInputPixels,
  })
    .rotate()
    .resize({
      width: config.width,
      height: config.height,
      fit: "cover",
      position: "attention",
      withoutEnlargement: false,
    })
    .composite([
      {
        input: watermark.input,
        left: watermark.left,
        top: watermark.top,
      },
    ])
    .webp({ quality: config.quality, effort: 5 })
    .toBuffer();

  const metadata = await sharp(data).metadata();
  if (
    metadata.format !== "webp" ||
    metadata.width !== config.width ||
    metadata.height !== config.height
  ) {
    throw new PropertyImageError("Processed image dimensions are invalid.");
  }

  return {
    data,
    width: metadata.width,
    height: metadata.height,
    format: "webp" as const,
    byteSize: data.byteLength,
  };
}

export async function processPropertyImage(
  source: Buffer
): Promise<ProcessedPropertyImage> {
  if (!source.byteLength || source.byteLength > PROPERTY_IMAGE.maxSourceBytes) {
    throw new PropertyImageError("Image size is invalid.");
  }

  let metadata;
  try {
    metadata = await sharp(source, {
      failOn: "warning",
      limitInputPixels: PROPERTY_IMAGE.maxInputPixels,
    }).metadata();
  } catch {
    throw new PropertyImageError("Image content could not be decoded.");
  }

  if (
    !metadata.format ||
    !SUPPORTED_DECODED_FORMATS.has(metadata.format) ||
    !metadata.width ||
    !metadata.height ||
    (metadata.pages ?? 1) !== 1
  ) {
    throw new PropertyImageError("Image content or dimensions are unsupported.");
  }

  const [display, card, thumbnail] = await Promise.all([
    renderVariant(source, PROPERTY_IMAGE.display),
    renderVariant(source, PROPERTY_IMAGE.card),
    renderVariant(source, PROPERTY_IMAGE.thumbnail),
  ]);

  return {
    display,
    card,
    thumbnail,
    source: {
      format: metadata.format as "jpeg" | "png" | "webp",
      width: metadata.width,
      height: metadata.height,
    },
  };
}
