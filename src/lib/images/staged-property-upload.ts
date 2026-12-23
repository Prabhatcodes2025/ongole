import "server-only";
import { NextResponse } from "next/server";
import { z } from "zod";
import { createSupabaseServiceClient } from "@/src/lib/supabase/service";
import { processPropertyImage, PROPERTY_IMAGE, PropertyImageError } from "./property-image";

const staging = "property-upload-staging";
const finalBucket = "property-media";
let activeFinalizations = 0;
type Service = NonNullable<ReturnType<typeof createSupabaseServiceClient>>;
const ticketPath = (actor: string, ticket: string) => `${actor}/${ticket}`;
const controlRequest = z.discriminatedUnion("action", [
  z.object({ action: z.literal("prepare"), name: z.string().min(1).max(255), bytes: z.number().int().min(1).max(PROPERTY_IMAGE.maxSourceBytes) }),
  z.object({ action: z.literal("finish"), ticket: z.string().uuid() }),
]);

function reply(body: Record<string, unknown>, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}

async function downloadSource(service: Service, path: string, size: number) {
  const signed = await service.storage.from(staging).createSignedUrl(path, 60);
  if (signed.error || !signed.data) throw new Error("source_unavailable");
  const response = await fetch(signed.data.signedUrl, { cache: "no-store", signal: AbortSignal.timeout(12_000), redirect: "error" });
  if (!response.ok || !response.body) throw new Error("source_unavailable");
  const buffer = Buffer.allocUnsafe(size);
  let bytes = 0;
  const reader = response.body.getReader();
  try {
    while (true) {
      const next = await reader.read();
      if (next.done) break;
      if (bytes + next.value.byteLength > size) throw new PropertyImageError("The uploaded file size changed. Select the photo again.");
      buffer.set(next.value, bytes);
      bytes += next.value.byteLength;
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  if (bytes !== size) throw new PropertyImageError("The uploaded file is incomplete. Select the photo again.");
  return buffer;
}

export async function handleStagedPropertyUpload(input: {
  request: Request; actor: string; propertyId: string; pg: boolean; successUrl: string;
  onSaved: (ticket: string) => Promise<void>;
}) {
  const { request, actor, propertyId, pg } = input;
  const service = createSupabaseServiceClient();
  if (!service) return reply({ error: "Photo processing is temporarily unavailable." }, 503);
  const raw = await request.text().catch(() => "");
  let value: unknown;
  try { if (raw.length <= 2048) value = JSON.parse(raw); } catch { /* Invalid request */ }
  const parsed = controlRequest.safeParse(value);
  if (!parsed.success) return reply({ error: "Invalid photo request. Select an image up to 15 MiB." }, 400);

  if (parsed.data.action === "prepare") {
    const count = await service.from("property_media").select("id", { count: "exact", head: true })
      .eq("property_id", propertyId).eq("media_type", "image");
    if (count.error) return reply({ error: "Could not check photo availability. Please retry." }, 503);
    if ((count.count ?? 0) >= 6) return reply({ error: "This property already has six photos." }, 409);
    const issued = await service.rpc("issue_property_upload_ticket", {
      p_actor: actor, p_property: propertyId, p_pg: pg, p_name: parsed.data.name, p_bytes: parsed.data.bytes,
    });
    if (issued.error || typeof issued.data !== "string") {
      const limited = issued.error?.message === "photo_ticket_limit";
      return reply({ error: limited ? "Photo upload limit reached. Try again later." : "Could not start the upload. Please retry." }, limited ? 429 : 503);
    }
    return reply({ ticket: issued.data, objectPath: ticketPath(actor, issued.data) }, 201);
  }

  if (activeFinalizations >= 2) return reply({ error: "Photo processing is busy. Retry shortly." }, 429);
  activeFinalizations += 1;
  try {
    return await finishStagedUpload(service, { ...input, id: parsed.data.ticket });
  } finally {
    activeFinalizations -= 1;
  }
}

async function finishStagedUpload(service: Service, input: {
  id: string; actor: string; propertyId: string; pg: boolean; successUrl: string;
  onSaved: (ticket: string) => Promise<void>;
}) {
  const { id, actor, propertyId, pg, successUrl, onSaved } = input;
  const stagingPath = ticketPath(actor, id);
  const bound = () => service.from("property_upload_tickets").select("id,source_bytes,completed,expires_at")
    .eq("id", id).eq("actor", actor).eq("property_id", propertyId).eq("pg_context", pg).maybeSingle();
  const available = await bound();
  if (available.error) return reply({ error: "Could not check the upload. Please retry." }, 503);
  if (!available.data) return reply({ error: "This upload is unavailable." }, 404);
  if (available.data.completed) return reply({ result: "uploaded", redirectTo: successUrl });
  if (Date.parse(available.data.expires_at) <= Date.now()) return reply({ error: "The upload expired. Please retry." }, 410);
  const attempt = crypto.randomUUID();
  const now = new Date();
  const claim = await service.from("property_upload_tickets")
    .update({ attempt, leased_until: new Date(now.getTime() + 90_000).toISOString() })
    .eq("id", id).eq("actor", actor).eq("property_id", propertyId).eq("pg_context", pg)
    .eq("completed", false).gt("expires_at", now.toISOString())
    .or(`leased_until.is.null,leased_until.lt.${now.toISOString()}`).select("id").maybeSingle();
  if (claim.error) return reply({ error: "Could not start processing. Please retry." }, 503);
  if (!claim.data) return reply({ error: "The upload is processing or has expired. Retry shortly." }, 409);

  const storedPaths: string[] = [];
  let committing = false;
  let databaseMessage: string | undefined;
  try {
    const source = await downloadSource(service, stagingPath, available.data.source_bytes);
    const image = await processPropertyImage(source);
    const variants = {
      processing_version: PROPERTY_IMAGE.processingVersion,
      watermark_version: PROPERTY_IMAGE.watermarkVersion,
      source: { format: image.source.format, width: image.source.width, height: image.source.height },
    };
    const saved: Record<string, { path: string; width: number; height: number; format: string; byte_size: number }> = {};
    for (const variant of ["display", "card", "thumbnail"] as const) {
      const path = `${actor}/${propertyId}/${id}-${attempt}-v${PROPERTY_IMAGE.processingVersion}-${variant}.webp`;
      const part = image[variant];
      storedPaths.push(path);
      const result = await service.storage.from(finalBucket).upload(path, part.data, {
        contentType: "image/webp", cacheControl: "31536000", upsert: false,
      });
      if (result.error) throw result.error;
      saved[variant] = { path, width: part.width, height: part.height, format: "webp", byte_size: part.byteSize };
    }
    committing = true;
    const result = await service.rpc("finish_property_upload_ticket", {
      p_ticket: id, p_attempt: attempt, p_media: {
        storage_path: saved.display.path, byte_size: image.display.byteSize,
        width: image.display.width, height: image.display.height, variants: { ...variants, ...saved },
      },
    });
    if (result.error) {
      databaseMessage = result.error.message;
      throw result.error;
    }
  } catch (error) {
    const verified = committing ? await bound() : null;
    if (verified?.data?.completed) return reply({ result: "uploaded", redirectTo: successUrl });
    if (!committing || (verified && !verified.error)) {
      if (storedPaths.length) await service.storage.from(finalBucket).remove(storedPaths);
      await service.from("property_upload_tickets").update({ leased_until: null }).eq("id", id).eq("attempt", attempt);
    }
    if (error instanceof PropertyImageError) return reply({ error: error.message }, 422);
    if (databaseMessage && /photo_listing_limit|IMAGE_LIMIT_REACHED/.test(databaseMessage)) {
      return reply({ error: "This listing has reached its photo limit. Remove a photo before adding another." }, 409);
    }
    if (databaseMessage === "photo_listing_unavailable") {
      return reply({ error: "This listing no longer accepts photo changes." }, 403);
    }
    return reply({ error: "The photo could not be saved. Retry this upload or refresh to check whether it was saved." }, 503);
  }
  await service.storage.from(staging).remove([stagingPath]);
  await onSaved(id).catch(() => {});
  return reply({ result: "uploaded", redirectTo: successUrl });
}

export async function cleanExpiredPropertyUploads(service: Service) {
  const cutoff = new Date(Date.now() - 60 * 60_000).toISOString();
  const expired = await service.from("property_upload_tickets").select("id,actor")
    .lt("expires_at", cutoff).order("expires_at").limit(300);
  if (expired.error || !expired.data?.length) return;
  const removed = await service.storage.from(staging).remove(expired.data.map((ticket) => ticketPath(ticket.actor, ticket.id)));
  if (!removed.error) await service.from("property_upload_tickets").delete().in("id", expired.data.map((ticket) => ticket.id));
}
