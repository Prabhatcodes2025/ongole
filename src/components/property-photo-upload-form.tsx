"use client";

import { useRef, useState, type FormEvent } from "react";
import { propertyPhotoAccept, uploadPropertyPhotos } from "@/src/lib/images/upload-property-photos";

export function PropertyPhotoUploadForm({ action, label = "Select property photos", button = "Process & upload" }: {
  action: string; label?: string; button?: string;
}) {
  const files = useRef<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    const result = await uploadPropertyPhotos(action, files.current, setMessage);
    if (result.completed && result.destination) {
      window.location.assign(result.destination);
      return;
    }
    setError([result.uploaded ? `${result.uploaded} photo(s) saved.` : "", result.error || "Refresh to see your saved photos."].filter(Boolean).join(" "));
    setMessage("");
    setBusy(false);
  }
  return <form className="media-upload" action={action} method="post" encType="multipart/form-data" onSubmit={submit} aria-busy={busy}>
    <label>{label}<input required multiple type="file" name="image" accept={propertyPhotoAccept} disabled={busy}
      onChange={(event) => { files.current = Array.from(event.currentTarget.files ?? []); setError(""); }} /></label>
    <button className="button secondary" type="submit" disabled={busy}>{button}</button>
    <p className="form-note">JPG, PNG, WebP, HEIC or HEIF up to 15 MiB each. Up to six photos per property.</p>
    <noscript>Enable JavaScript to upload large photos.</noscript>
    {message && <p className="form-note" role="status">{message}</p>}
    {error && <p className="form-note form-message error" role="alert">{error}</p>}
  </form>;
}
