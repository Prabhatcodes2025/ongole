type MediaWithVariants = {
  storage_path: string;
  variants?: unknown;
};

export function mediaVariantPath(
  media: MediaWithVariants,
  variant: "display" | "card" | "thumbnail"
) {
  if (
    media.variants &&
    typeof media.variants === "object" &&
    !Array.isArray(media.variants)
  ) {
    const candidate = (media.variants as Record<string, unknown>)[variant];
    if (candidate && typeof candidate === "object" && !Array.isArray(candidate)) {
      const path = (candidate as Record<string, unknown>).path;
      if (typeof path === "string" && path.length > 0) return path;
    }
  }
  return media.storage_path;
}

export function mediaVariant(
  media: MediaWithVariants,
  variant: "display" | "card" | "thumbnail"
) {
  const fallback: { path: string; width?: number; height?: number } = { path: media.storage_path };
  if (!media.variants || typeof media.variants !== "object" || Array.isArray(media.variants)) return fallback;
  const candidate = (media.variants as Record<string, unknown>)[variant];
  if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) return fallback;
  const value = candidate as Record<string, unknown>;
  if (typeof value.path !== "string" || !value.path) return fallback;
  return {
    path: value.path,
    width: typeof value.width === "number" ? value.width : undefined,
    height: typeof value.height === "number" ? value.height : undefined,
  };
}
