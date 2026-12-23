"use client";

import { createSupabaseBrowserClient } from "@/src/lib/supabase/browser";

export const propertyPhotoAccept = "image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif";
const maximumBytes = 15 * 1024 * 1024;
type Ticket = { ticket: string; objectPath: string; uploaded: boolean; completed: boolean; redirectTo?: string };
const tickets = new WeakMap<File, Map<string, Ticket>>();

async function control(endpoint: string, body: Record<string, unknown>) {
  const response = await fetch(endpoint, {
    method: "POST", redirect: "error", cache: "no-store",
    headers: { accept: "application/json", "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(result.error || "Photo upload failed. Please try again.");
    throw Object.assign(error, { status: response.status });
  }
  return result;
}

function transferPhoto(origin: string, key: string, token: string, path: string, file: File, progress: (percent: number) => void) {
  return new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", new URL(`/storage/v1/object/property-upload-staging/${path.split("/").map(encodeURIComponent).join("/")}`, origin));
    xhr.timeout = 180_000;
    xhr.setRequestHeader("Authorization", `Bearer ${token}`);
    xhr.setRequestHeader("apikey", key);
    xhr.setRequestHeader("Content-Type", "application/octet-stream");
    xhr.setRequestHeader("x-upsert", "false");
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) progress(Math.min(100, Math.floor(event.loaded / event.total * 100)));
    };
    xhr.onload = () => {
      // A previous attempt may have transferred the complete file before the
      // client lost its response. Finalization validates the exact stored size.
      let duplicate = xhr.status === 409;
      if (xhr.status === 400) {
        try { duplicate = JSON.parse(xhr.responseText)?.error === "Duplicate"; } catch { /* Invalid response */ }
      }
      if ((xhr.status >= 200 && xhr.status < 300) || duplicate) resolve();
      else reject(new Error("Could not transfer the photo. Check your connection and retry."));
    };
    xhr.onerror = xhr.ontimeout = () => reject(new Error("The photo transfer was interrupted. Please retry."));
    xhr.send(file);
  });
}

export async function uploadPropertyPhotos(endpoint: string, files: File[], progress: (message: string) => void = () => {}) {
  let uploaded = 0;
  let destination: string | undefined;
  try {
    if (!files.length || files.length > 6 || files.some((file) => file.size < 1 || file.size > maximumBytes)) {
      throw new Error("Select up to six photos, each no larger than 15 MiB.");
    }
    const origin = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    const supabase = createSupabaseBrowserClient();
    const { data } = await supabase?.auth.getSession() || { data: null };
    const token = data?.session?.access_token;
    if (!origin || !key || !token) throw new Error("Sign in again before uploading photos.");

    for (const file of files) {
      const remembered = tickets.get(file) ?? new Map<string, Ticket>();
      tickets.set(file, remembered);
      let item = remembered.get(endpoint);
      if (item?.completed) {
        uploaded += 1;
        destination = item.redirectTo;
        continue;
      }
      if (!item) {
        const issued = await control(endpoint, { action: "prepare", name: file.name.slice(0, 255), bytes: file.size });
        item = { ticket: issued.ticket, objectPath: issued.objectPath, uploaded: false, completed: false };
        remembered.set(endpoint, item);
      }
      if (!item.uploaded) {
        progress(`Uploading photo ${uploaded + 1} of ${files.length}…`);
        await transferPhoto(origin, key, token, item.objectPath, file, (percent) => {
          progress(`Uploading photo ${uploaded + 1} of ${files.length} · ${percent}%`);
        });
        item.uploaded = true;
      }
      progress(`Processing photo ${uploaded + 1} of ${files.length}…`);
      try {
        const result = await control(endpoint, { action: "finish", ticket: item.ticket });
        item.completed = true;
        item.redirectTo = result.redirectTo;
        destination = result.redirectTo;
        uploaded += 1;
      } catch (error) {
        if ([404, 410, 422].includes((error as { status?: number }).status ?? 0)) remembered.delete(endpoint);
        throw error;
      }
    }
    return { completed: true, uploaded, destination };
  } catch (error) {
    return { completed: false, uploaded, destination,
      error: error instanceof Error ? error.message : "Photo upload failed. Please retry." };
  }
}
