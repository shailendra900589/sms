"use client";

import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { fillApplicationFormTemplate } from "../lib/applicationFormPdfFill";

function fileName(doc) {
  const id = doc?.values?.loanId || doc?.values?.memberId || "application";
  return `Application-Form-${String(id).replace(/[^\w.-]+/g, "_")}.pdf`;
}

const ApplicationFormDoc = forwardRef(function ApplicationFormDoc({ doc }, ref) {
  const frameRef = useRef(null);
  const [source, setSource] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(true);
  const valueKey = useMemo(() => JSON.stringify(doc?.values || {}), [doc?.values]);

  useImperativeHandle(ref, () => ({
    print() {
      const win = frameRef.current?.contentWindow;
      if (win) {
        win.focus();
        win.print();
        return true;
      }
      if (source) {
        const opened = window.open(source, "_blank");
        opened?.addEventListener("load", () => opened.print());
        return Boolean(opened);
      }
      return false;
    },
  }));

  useEffect(() => {
    let live = true;
    let objectUrl = "";
    (async () => {
      setBusy(true);
      try {
        const response = await fetch(doc.templateUrl || "/forms/ND_FROM.pdf");
        if (!response.ok) throw new Error("Application form template missing");
        const templateBytes = await response.arrayBuffer();
        const filled = await fillApplicationFormTemplate(templateBytes, doc.values || {}, {
          textFields: doc.textFields || [],
          checkFields: doc.checkFields || [],
        });
        objectUrl = URL.createObjectURL(new Blob([filled], { type: "application/pdf" }));
        if (live) {
          setSource(objectUrl);
          setError("");
          setBusy(false);
        }
      } catch (err) {
        if (live) {
          setSource("");
          setError(err.message || "Could not prepare the application form");
          setBusy(false);
        }
      }
    })();
    return () => {
      live = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [doc.templateUrl, doc.textFields, doc.checkFields, valueKey]);

  function openTab() {
    if (!source) return;
    window.open(source, "_blank", "noopener,noreferrer");
  }

  function download() {
    if (!source) return;
    const anchor = document.createElement("a");
    anchor.href = source;
    anchor.download = fileName(doc);
    anchor.rel = "noopener";
    anchor.click();
  }

  if (error) return <p className="loan-card-note">{error}</p>;

  const title = doc.title || "Application Form";
  const viewSrc = source ? `${source}#view=FitH&zoom=page-width` : "";

  return (
    <section className="application-form-viewer" aria-label={title}>
      <header className="application-form-toolbar no-print">
        <div className="application-form-toolbar-title">
          <strong>{title}</strong>
          <span>Super Bond application — 2 pages</span>
        </div>
        <div className="application-form-toolbar-actions">
          <button type="button" className="btn ghost" disabled={!source} onClick={openTab}>
            Open in new tab
          </button>
          <button type="button" className="btn ghost" disabled={!source} onClick={download}>
            Download PDF
          </button>
        </div>
      </header>
      <div className="application-form-stage">
        {busy && <p className="application-form-status no-print">Preparing application form…</p>}
        {viewSrc && (
          <iframe
            ref={frameRef}
            className="application-form-pdf"
            src={viewSrc}
            title={title}
            loading="lazy"
          />
        )}
      </div>
    </section>
  );
});

export default ApplicationFormDoc;