
import { NextRequest, NextResponse } from "next/server";
import { env } from "@/src/lib/env";
import { createSupabaseServerClient } from "@/src/lib/supabase/server";
import { checkRateLimit } from "@/src/lib/security/rate-limit";
import { requestIp } from "@/src/lib/request";
import { canManagePropertyMedia } from "@/src/lib/properties/media-authorization";
import { handleStagedPropertyUpload } from "@/src/lib/images/staged-property-upload";
import {
  processPropertyImage,
  PROPERTY_IMAGE,
  PropertyImageError,
} from "@/src/lib/images/property-image";

export const runtime = "nodejs";
export const maxDuration = 60;

function dashboardUrl(
  request: NextRequest,
  propertyId: string,
  result: string
) {
  if (request.nextUrl.searchParams.get("returnTo") === "admin") {
    return new URL(
      `/admin/properties/${propertyId}/edit?media=${result}`,
      request.url
    );
  }

  const pgId =
    request.nextUrl.searchParams.get("context") === "pg"
      ? request.nextUrl.searchParams.get("pgId")
      : null;

  if (pgId && /^[0-9a-f-]{36}$/i.test(pgId)) {
    return new URL(
      `/dashboard/pg/${pgId}?media=${result}`,
      request.url
    );
  }

  return new URL(
    `/dashboard/properties/${propertyId}?media=${result}`,
    request.url
  );
}

type MediaResult =
  | "uploaded"
  | "invalid"
  | "limit"
  | "processing-failed"
  | "storage-failed"
  | "record-failed"
  | "failed";

function mediaResponse(
  request: NextRequest,
  propertyId: string,
  result: MediaResult,
  status = 200,
  error?: string
) {
  const destination = dashboardUrl(request, propertyId, result);
  if (request.headers.get("accept")?.includes("application/json")) {
    return NextResponse.json(
      {
        propertyId,
        result,
        ...(error ? { error } : {}),
        redirectTo: `${destination.pathname}${destination.search}`,
      },
      { status }
    );
  }
  return NextResponse.redirect(destination, 303);
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;

  const isPg = request.nextUrl.searchParams.get("context") === "pg";
  const staged = request.headers.get("content-type")?.split(";")[0] === "application/json";

  const rate = await checkRateLimit(
    `upload:${requestIp(request)}`,
    staged ? 80 : 20,
    60 * 60_000
  );

  if (!rate.allowed) {
    return NextResponse.json(
      { error: "Upload limit reached. Try again later." },
      { status: 429 }
    );
  }

  if (!env.isSupabaseConfigured) {
    return NextResponse.json(
      { error: "Supabase storage is not configured." },
      { status: 503 }
    );
  }

  const origin = request.headers.get("origin");

  if (origin && origin !== request.nextUrl.origin) {
    return NextResponse.json(
      { error: "Invalid request origin." },
      { status: 403 }
    );
  }

  const supabase = await createSupabaseServerClient();

  const { data: auth } = await supabase.auth.getUser();

  if (!auth.user) {
    if (request.headers.get("accept")?.includes("application/json")) {
      return NextResponse.json(
        {
          error: "Authentication required.",
          redirectTo: `/login?returnTo=${encodeURIComponent(`/dashboard/properties/${id}`)}`,
        },
        { status: 401 }
      );
    }
    return NextResponse.redirect(
      new URL(`/login?returnTo=/dashboard/properties/${id}`, request.url),
      303
    );
  }

  if (!auth.user.email_confirmed_at) {
    return NextResponse.json(
      {
        error:
          "Verify your email address before uploading property images.",
      },
      { status: 403 }
    );
  }

  const { data: ownedProperty } = await supabase
    .from("properties")
    .select("id,status,owner_id")
    .eq("id", id)
    .eq("owner_id", auth.user.id)
    .maybeSingle();

  let property = ownedProperty;

  let canManage = canManagePropertyMedia({
    isOwner: Boolean(ownedProperty),
    ownerEditable: Boolean(
      ownedProperty &&
        ["draft", "changes_requested"].includes(ownedProperty.status)
    ),
    hasPropertiesManage: false,
    hasPgManage: false,
    isPgListing: false,
    requestedPgContext: isPg,
  });

  // Do not let ownership short-circuit staff permissions. An administrator may
  // also own a listing and must still be evaluated under properties.manage.
  if (!property || !canManage) {
    const [
      { data: adminProperty },
      { data: propertiesManage },
      { data: pgManage },
      { data: pgListing },
    ] = await Promise.all([
      supabase
        .from("properties")
        .select("id,status,owner_id")
        .eq("id", id)
        .maybeSingle(),

      supabase.rpc("has_permission", {
        required_permission: "properties.manage",
      }),

      supabase.rpc("has_permission", {
        required_permission: "pg.manage",
      }),

      supabase
        .from("pg_listings")
        .select("id")
        .eq("property_id", id)
        .maybeSingle(),
    ]);

    canManage = canManagePropertyMedia({
      isOwner: false,
      ownerEditable: false,
      hasPropertiesManage: propertiesManage === true,
      hasPgManage: pgManage === true,
      isPgListing: Boolean(pgListing),
      requestedPgContext: isPg,
    });

    property =
      adminProperty ||
      (pgListing ? { id, status: "", owner_id: "" } : null);
  }

  if (!property || !canManage) {
    return NextResponse.json(
      { error: "This property cannot accept uploads." },
      { status: 403 }
    );
  }

  if (staged) {
    const destination = dashboardUrl(request, id, "uploaded");
    return handleStagedPropertyUpload({
      request, actor: auth.user.id, propertyId: id, pg: isPg,
      successUrl: `${destination.pathname}${destination.search}`,
      onSaved: async (ticket) => {
        const audit = await supabase.rpc("record_audit_event", {
          event_action: "media.upload", event_type: "property_media", event_reference: id,
          event_new: { media_ids: [ticket], count: 1, context: isPg ? "pg" : "property" },
        });
        if (audit.error) console.warn("Staged property image audit unavailable");
      },
    });
  }

  const maxBodyBytes = 4_000_000;
  if (!request.body || Number(request.headers.get("content-length")) > maxBodyBytes) {
    return mediaResponse(request, id, "invalid", 413, "The photo batch is too large. Select fewer photos.");
  }
  let form: FormData;
  let receivedBytes = 0;
  try {
    const stream = request.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        receivedBytes += chunk.byteLength;
        if (receivedBytes > maxBodyBytes) {
          controller.error(new Error("Upload limit exceeded"));
        } else {
          controller.enqueue(chunk);
        }
      },
    }));
    form = await new Response(stream, {
      headers: { "content-type": request.headers.get("content-type") || "" },
    }).formData();
  } catch {
    return mediaResponse(request, id, "invalid", 400, "The upload was too large or could not be read.");
  }

  const files = form
    .getAll("image")
    .filter(
      (item): item is File =>
        item instanceof File && item.size > 0
    );

  if (
    !files.length ||
    files.length > 6 ||
    files.some(
      (file) =>
        file.size > PROPERTY_IMAGE.maxSourceBytes
    )
  ) {
    return mediaResponse(request, id, "invalid", 400);
  }

  const { count, error: countError } = await supabase
    .from("property_media")
    .select("id", { count: "exact", head: true })
    .eq("property_id", id)
    .eq("media_type", "image");
  if (countError || count === null) {
    return mediaResponse(request, id, "record-failed", 503, "Photo availability could not be checked. Please retry.");
  }

  const limit = 6;

  if ((count ?? 0) + files.length > limit) {
    return mediaResponse(request, id, "limit", 409);
  }

  const storedPaths: string[] = [];
  const storedIds: string[] = [];
  const records: Record<string, unknown>[] = [];
  let stage: "processing" | "storage" | "record" = "processing";

  try {
    for (const [index, file] of files.entries()) {
      stage = "processing";
      const source = Buffer.from(await file.arrayBuffer());
      const image = await processPropertyImage(source);
      const processed = image.display.data;
      const card = image.card.data;
      const thumbnail = image.thumbnail.data;

      const mediaId = crypto.randomUUID();

      const version = `v${PROPERTY_IMAGE.processingVersion}`;
      const path =
        `${auth.user.id}/${id}/${mediaId}-${version}-display.webp`;

      const thumbnailPath =
        `${auth.user.id}/${id}/${mediaId}-${version}-thumb.webp`;

      const cardPath =
        `${auth.user.id}/${id}/${mediaId}-${version}-card.webp`;

      // Upload display image.
      stage = "storage";
      const { error: uploadError } = await supabase.storage
        .from("property-media")
        .upload(path, processed, {
          contentType: "image/webp",
          cacheControl: "31536000",
          upsert: false,
        });

      if (uploadError) {
        throw uploadError;
      }

      storedPaths.push(path);

      // Cards have a wider frame than galleries. Upload an independently
      // cropped and watermarked variant so CSS never crops the watermark.
      const { error: cardUploadError } = await supabase.storage
        .from("property-media")
        .upload(cardPath, card, {
          contentType: "image/webp",
          cacheControl: "31536000",
          upsert: false,
        });

      if (cardUploadError) {
        throw cardUploadError;
      }

      storedPaths.push(cardPath);

      // Upload thumbnail.
      const { error: thumbnailUploadError } = await supabase.storage
        .from("property-media")
        .upload(thumbnailPath, thumbnail, {
          contentType: "image/webp",
          cacheControl: "31536000",
          upsert: false,
        });

      if (thumbnailUploadError) {
        throw thumbnailUploadError;
      }

      storedPaths.push(thumbnailPath);

      records.push({
          id: mediaId,
          property_id: id,
          storage_path: path,
          original_filename: file.name.slice(0, 255),
          mime_type: "image/webp",
          byte_size: processed.byteLength,
          width: image.display.width,
          height: image.display.height,
          processing_status: "ready",
          is_cover: (count ?? 0) === 0 && index === 0,
          sort_order: (count ?? 0) + index,
          variants: {
            processing_version: PROPERTY_IMAGE.processingVersion,
            watermark_version: PROPERTY_IMAGE.watermarkVersion,
            source: {
              format: image.source.format,
              width: image.source.width,
              height: image.source.height,
            },
            display: {
              path,
              width: image.display.width,
              height: image.display.height,
              format: "webp",
              byte_size: image.display.byteSize,
            },
            card: {
              path: cardPath,
              width: image.card.width,
              height: image.card.height,
              format: "webp",
              byte_size: image.card.byteSize,
            },
            thumbnail: {
              path: thumbnailPath,
              width: image.thumbnail.width,
              height: image.thumbnail.height,
              format: "webp",
              byte_size: image.thumbnail.byteSize,
            },
          },
        });

      storedIds.push(mediaId);
    }

    stage = "record";
    const { error: recordError } = await supabase.from("property_media").insert(records);
    if (recordError) throw recordError;

    await supabase.rpc("record_audit_event", {
      event_action: "media.upload",
      event_type: "property_media",
      event_reference: id,
      event_new: {
        media_ids: storedIds,
        count: storedIds.length,
        context: isPg ? "pg" : "property",
      },
    }).then(undefined, () => console.warn("Property image upload audit unavailable"));

    return mediaResponse(request, id, "uploaded");
  } catch (error) {
    // A transport failure can leave a committed batch. Preserve objects whenever
    // the database cannot confirm that no references were saved.
    let canCleanUp = stage !== "record";
    if (!canCleanUp && storedIds.length) {
      const verification = await supabase.from("property_media").select("id").in("id", storedIds);
      canCleanUp = !verification.error && verification.data?.length === 0;
    }
    if (canCleanUp && storedPaths.length) {
      await supabase.storage
        .from("property-media")
        .remove(storedPaths);
    }

    console.error("Property image processing failed", {
      propertyId: id,
      stage,
    });

    if (error instanceof PropertyImageError) {
      return mediaResponse(request, id, "processing-failed", 400, error.message);
    }

    const result = stage === "storage" ? "storage-failed" : stage === "record" ? "record-failed" : "failed";
    const message = stage === "storage"
      ? "The processed image could not be uploaded to storage. Please retry."
      : stage === "record"
        ? "The upload could not be confirmed. Refresh the listing before retrying."
        : "The image could not be processed or saved. No existing images were changed.";
    return mediaResponse(request, id, result, 500, message);
  }
}
