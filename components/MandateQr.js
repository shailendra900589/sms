"use client";

import { useEffect, useState } from "react";

/** Prefer Setu-provided QR image; fallback encodes payment link. */
export default function MandateQr({ value, qrDataUrl = "" }) {
  const [src, setSrc] = useState(qrDataUrl || "");
  useEffect(() => {
    if (qrDataUrl) {
      setSrc(qrDataUrl);
      return undefined;
    }
    if (!value) {
      setSrc("");
      return undefined;
    }
    let cancelled = false;
    import("qrcode").then((mod) => {
      const QR = mod.default || mod;
      QR.toDataURL(value, { width: 280, margin: 2, errorCorrectionLevel: "M" })
        .then((url) => {
          if (!cancelled) setSrc(url);
        })
        .catch(() => {
          if (!cancelled) setSrc("");
        });
    });
    return () => {
      cancelled = true;
    };
  }, [value, qrDataUrl]);
  if (!value && !qrDataUrl) return null;
  if (!src) return <p className="muted">Preparing QR code…</p>;
  return (
    <figure className="mandate-qr">
      <img src={src} alt="Scan to approve UPI auto-debit mandate" width={280} height={280} />
      <figcaption>Scan this QR in a UPI app that supports AutoPay.</figcaption>
    </figure>
  );
}