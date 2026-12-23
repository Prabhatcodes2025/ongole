import sharp from "sharp";

for (const source of [
  "real-estate-agents-in-ongole-ongoleproperty",
  "hero/apartment",
  "hero/villa",
  "hero/open-plot",
  "hero/commercial",
  "hero/agricultural",
  "paying-guest/ram-tej-pg-men",
  "paying-guest/ram-tej-pg-women",
  "paying-guest/ram-tej-co-living",
]) {
  const base = `public/images/${source}`;
  const image = sharp(`${base}.webp`).resize({ width: 1120, withoutEnlargement: true });
  await image.clone().avif({ quality: 49, effort: 5 }).toFile(`${base}-mobile-v1.avif`);
  await image.webp({ quality: 75, effort: 5 }).toFile(`${base}-mobile-v1.webp`);
}
