import { appendFile, mkdir, readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { createClient } from "@supabase/supabase-js";
import sharp from "sharp";
import { processPropertyImage, PROPERTY_IMAGE } from "../src/lib/images/property-image";

type MediaRow = {
  id: string;
  property_id: string;
  storage_path: string;
  byte_size: number;
  variants: Record<string, unknown> | null;
  processing_status: string;
};
type Checkpoint = {
  at: string;
  batchId: string;
  mediaId: string;
  status: "prepared" | "success" | "failed" | "rollback";
  paths?: string[];
  previousVariants?: Record<string, unknown> | null;
  error?: string;
};

const args = new Map(process.argv.slice(2).map((value) => {
  const [key, ...rest] = value.replace(/^--/, "").split("=");
  return [key, rest.length ? rest.join("=") : "true"];
}));
const execute = args.has("execute");
const verify = args.has("verify");
const rollback = args.has("rollback");
const allowUnmarked = args.has("allow-unmarked");
const limit = Math.max(1, Number(args.get("limit") || 10_000));
const concurrency = Math.min(2, Math.max(1, Number(args.get("concurrency") || 1)));
const checkpointPath = resolve(args.get("checkpoint") || "outputs/property-image-backfill.jsonl");
const requestedIds = new Set((args.get("ids") || "").split(",").filter(Boolean));
const batchId = args.get("batch-id") || new Date().toISOString().replace(/[.:]/g, "-");
if (!/^[a-zA-Z0-9_-]{1,80}$/.test(batchId)) throw new Error("Invalid batch ID.");
if (allowUnmarked && !requestedIds.size) throw new Error("--allow-unmarked requires explicitly reviewed --ids.");

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !serviceKey) {
  throw new Error("NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required. Load them from an approved environment; never pass them on the command line.");
}
const supabase = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

async function checkpoints() {
  try {
    const content = await readFile(checkpointPath, "utf8");
    return content.split(/\r?\n/).filter(Boolean).map((line) => JSON.parse(line) as Checkpoint);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
}

async function log(entry: Checkpoint) {
  await mkdir(dirname(checkpointPath), { recursive: true });
  await appendFile(checkpointPath, `${JSON.stringify(entry)}\n`, { encoding: "utf8", flush: true });
}

async function listMedia() {
  const rows: MediaRow[] = [];
  for (let from = 0; ; from += 500) {
    const { data, error } = await supabase.from("property_media")
      .select("id,property_id,storage_path,byte_size,variants,processing_status")
      .eq("media_type", "image").order("id").range(from, from + 499);
    if (error) throw error;
    rows.push(...((data || []) as MediaRow[]));
    if ((data || []).length < 500) break;
  }
  return rows;
}

function isCurrent(row: MediaRow) {
  return Number(row.variants?.processing_version || 0) >= PROPERTY_IMAGE.processingVersion &&
    Number(row.variants?.watermark_version || 0) >= PROPERTY_IMAGE.watermarkVersion;
}

async function rollbackBatch(entries: Checkpoint[]) {
  if (!args.get("batch-id")) throw new Error("Rollback requires --batch-id=<exact batch id>.");
  const successes = entries.filter((entry) => entry.batchId === batchId && entry.status === "prepared");
  let restoredRecords = 0;
  for (const entry of successes) {
    const { data, error } = await supabase.from("property_media").update({ variants: entry.previousVariants || {} })
      .eq("id", entry.mediaId).eq("variants->display->>path", entry.paths?.[0] ?? "").select("id").maybeSingle();
    if (error) throw error;
    if (!data) continue;
    restoredRecords += 1;
    await log({ at: new Date().toISOString(), batchId, mediaId: entry.mediaId, status: "rollback", paths: entry.paths });
  }
  console.log(JSON.stringify({ mode: "rollback", batchId, restoredRecords, optimizedObjectsPreserved: true }, null, 2));
}

async function verifyRows(rows: MediaRow[]) {
  const current = rows.filter((row) => isCurrent(row) && (!requestedIds.size || requestedIds.has(row.id)));
  let missing = 0;
  for (const row of current.slice(0, limit)) {
    const variants = row.variants || {};
    for (const name of ["display", "card", "thumbnail"]) {
      const value = variants[name] as { path?: string; width?: number; height?: number; byte_size?: number } | undefined;
      if (!value?.path) { missing += 1; continue; }
      const { data, error } = await supabase.storage.from("property-media").download(value.path);
      if (error || !data?.size || data.size !== value.byte_size || data.size > PROPERTY_IMAGE.maxSourceBytes) {
        missing += 1;
        continue;
      }
      const meta = await sharp(Buffer.from(await data.arrayBuffer()), { limitInputPixels: PROPERTY_IMAGE.maxInputPixels })
        .metadata().catch(() => null);
      if (meta?.format !== "webp" || meta.width !== value.width || meta.height !== value.height ||
          (meta.width ?? Infinity) > PROPERTY_IMAGE[name as "display" | "card" | "thumbnail"].width) missing += 1;
    }
  }
  console.log(JSON.stringify({ mode: "verify", checkedRecords: Math.min(current.length, limit), missingOrInvalidVariants: missing }, null, 2));
  if (missing) process.exitCode = 1;
}

async function processRow(row: MediaRow) {
  const prefix = `${row.storage_path.replace(/\.[^.]+$/, "")}-backfill-${batchId}-${crypto.randomUUID()}-v${PROPERTY_IMAGE.processingVersion}`;
  const paths = [`${prefix}-display.webp`, `${prefix}-card.webp`, `${prefix}-thumb.webp`];
  const uploaded: string[] = [];
  let updateAttempted = false;
  try {
    const { data, error } = await supabase.storage.from("property-media").download(row.storage_path);
    if (error || !data) throw error || new Error("Source object is empty.");
    if (data.size > PROPERTY_IMAGE.maxSourceBytes) throw new Error("Source exceeds the processing size limit.");
    const image = await processPropertyImage(Buffer.from(await data.arrayBuffer()), {
      trustedWatermark: Number(row.variants?.watermark_version) === PROPERTY_IMAGE.watermarkVersion,
    });
    const outputs = [image.display, image.card, image.thumbnail];
    for (let index = 0; index < outputs.length; index += 1) {
      const { error: uploadError } = await supabase.storage.from("property-media").upload(paths[index], outputs[index].data, {
        contentType: "image/webp", cacheControl: "31536000", upsert: false,
      });
      if (uploadError) throw uploadError;
      uploaded.push(paths[index]);
      const result = await supabase.storage.from("property-media").download(paths[index]);
      if (result.error || !result.data || !Buffer.from(await result.data.arrayBuffer()).equals(outputs[index].data)) {
        throw new Error("Stored image verification failed.");
      }
    }
    const nextVariants = {
      processing_version: PROPERTY_IMAGE.processingVersion,
      watermark_version: PROPERTY_IMAGE.watermarkVersion,
      source: { path: row.storage_path, format: image.source.format, width: image.source.width, height: image.source.height },
      display: { path: paths[0], width: image.display.width, height: image.display.height, format: "webp", byte_size: image.display.byteSize },
      card: { path: paths[1], width: image.card.width, height: image.card.height, format: "webp", byte_size: image.card.byteSize },
      thumbnail: { path: paths[2], width: image.thumbnail.width, height: image.thumbnail.height, format: "webp", byte_size: image.thumbnail.byteSize },
    };
    await log({ at: new Date().toISOString(), batchId, mediaId: row.id, status: "prepared", paths, previousVariants: row.variants });
    updateAttempted = true;
    const { data: updated, error: updateError } = await supabase.from("property_media").update({ variants: nextVariants })
      .eq("id", row.id).eq("storage_path", row.storage_path).eq("variants", JSON.stringify(row.variants || {})).select("id").maybeSingle();
    if (updateError || !updated) throw updateError || new Error("Media changed during backfill.");
    await log({ at: new Date().toISOString(), batchId, mediaId: row.id, status: "success", paths, previousVariants: row.variants });
    return { ok: true };
  } catch (error) {
    if (!updateAttempted && uploaded.length) await supabase.storage.from("property-media").remove(uploaded);
    await log({ at: new Date().toISOString(), batchId, mediaId: row.id, status: "failed", paths, previousVariants: row.variants, error: error instanceof Error ? error.message : String(error) });
    return { ok: false };
  }
}

async function main() {
  const history = await checkpoints();
  if (rollback) return rollbackBatch(history);
  const rows = await listMedia();
  if (verify) return verifyRows(rows);
  let candidates = rows.filter((row) => row.processing_status === "ready" && !isCurrent(row));
  if (requestedIds.size) candidates = candidates.filter((row) => requestedIds.has(row.id));
  if (args.has("resume-failed")) {
    const failed = new Set(history.filter((item) => item.status === "failed").map((item) => item.mediaId));
    const succeeded = new Set(history.filter((item) => item.status === "success").map((item) => item.mediaId));
    candidates = candidates.filter((row) => failed.has(row.id) && !succeeded.has(row.id));
  }
  const uncertain = candidates.filter((row) => !row.variants?.watermark_version);
  const eligible = (allowUnmarked ? candidates : candidates.filter((row) => row.variants?.watermark_version)).slice(0, limit);
  const sourceBytes = candidates.reduce((sum, row) => sum + Number(row.byte_size || 0), 0);
  console.log(JSON.stringify({
    mode: execute ? "execute" : "dry-run", batchId, totalImages: rows.length,
    alreadyCurrent: rows.filter(isCurrent).length, candidates: candidates.length,
    uncertainLegacyWatermark: uncertain.length, reviewMediaIds: uncertain.slice(0, limit).map((row) => row.id), eligibleThisRun: eligible.length,
    sourceBytes, heuristicOptimizedBytes: Math.round(sourceBytes * 0.35),
    note: uncertain.length && !allowUnmarked ? "Unmarked legacy records were not processed. Review them and pass --ids plus --allow-unmarked only for approved records." : undefined,
  }, null, 2));
  if (!execute || !eligible.length) return;
  let cursor = 0;
  const results = await Promise.all(Array.from({ length: concurrency }, async () => {
    const worker: Array<{ ok: boolean }> = [];
    while (cursor < eligible.length) worker.push(await processRow(eligible[cursor++]));
    return worker;
  }));
  const flattened = results.flat();
  console.log(JSON.stringify({ completed: flattened.filter((item) => item.ok).length, failed: flattened.filter((item) => !item.ok).length, checkpointPath }, null, 2));
  if (flattened.some((item) => !item.ok)) process.exitCode = 1;
}

await main();
