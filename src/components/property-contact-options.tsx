"use client";

import {useEffect, useState} from "react";
import {siteConfig} from "@/src/config/site";

type Contact = {label: string; phone: string};

export function PropertyContactOptions({id, title, reference, isDemo}: {
  id: string;
  title: string;
  reference: string;
  isDemo?: boolean;
}) {
  const [contact, setContact] = useState<Contact | null>(null);
  useEffect(() => {
    if (isDemo) return;
    const controller = new AbortController();
    async function refresh() {
      setContact(null);
      try {
        const response = await fetch(`/api/properties/${encodeURIComponent(id)}/contact`, {
          cache: "no-store",
          signal: controller.signal,
        });
        const result: Contact | null = response.ok ? await response.json() : null;
        if (!controller.signal.aborted) setContact(result);
      } catch {
        // Company contact remains available if the lookup fails.
      }
    }
    void refresh();
    function restore(event: PageTransitionEvent) {
      if (event.persisted) void refresh();
    }
    window.addEventListener("pageshow", restore);
    return () => {
      controller.abort();
      window.removeEventListener("pageshow", restore);
    };
  }, [id, isDemo]);

  const digits = contact?.phone.replace(/\D/g, "").slice(-10);
  const showOwner = contact?.label === "Property owner" && Boolean(digits);
  const phoneHref = digits ? `tel:+91${digits}` : siteConfig.phoneHref;
  const message = encodeURIComponent(`I am interested in ${title} (${reference}).`);
  const whatsappHref = digits ? `https://wa.me/91${digits}?text=${message}` : siteConfig.whatsappHref;
  return <>
    {showOwner && <p className="owner-contact-number"><strong>+91 {digits}</strong></p>}
    <div className="contact-options">
      <a className={showOwner ? "button" : undefined} href={phoneHref}>{showOwner ? "Call Owner" : `Call ${contact?.label || "OngoleProperty"}`}</a>
      <a href={whatsappHref} target="_blank" rel="noreferrer">WhatsApp {showOwner ? "Owner" : contact?.label || "our team"}</a>
    </div>
    <div className="mobile-contact-bar">
      <a href={phoneHref}>{showOwner ? "Call Owner" : "Call Now"}</a>
      <a href={whatsappHref}>WhatsApp</a>
    </div>
  </>;
}
