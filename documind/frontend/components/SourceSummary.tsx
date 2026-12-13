"use client";

import { FileText } from "lucide-react";
import type { Source } from "../lib/types";
import { normalizeCitations } from "../lib/utils";

type Props = {
  citations: Source[];
  content: string;
  onOpenPage: (documentId: number, page: number) => void;
};

/** Numbers of the sources the answer text actually cites ([n] markers that match a real source). */
function citedNumbers(content: string, citations: Source[]): Set<number> {
  const cited = new Set<number>();
  for (const match of content.matchAll(/\[(\d+)\]/g)) {
    const n = Number(match[1]);
    if (citations[n - 1]?.marker === match[0]) cited.add(n);
  }
  return cited;
}

/**
 * Which documents and pages an answer drew on, grouped by document. Built only
 * from the sources the API returned: nothing is inferred or invented. Pages the
 * answer cites inline are highlighted; the rest were retrieved as context.
 */
export default function SourceSummary({ citations, content, onOpenPage }: Props) {
  const cited = citedNumbers(normalizeCitations(content), citations);
  const documents: { id: number; filename: string; pages: { page: number; cited: boolean; markers: string[] }[] }[] = [];

  citations.forEach((source, index) => {
    let doc = documents.find(d => d.id === source.document_id);
    if (!doc) {
      doc = { id: source.document_id, filename: source.filename, pages: [] };
      documents.push(doc);
    }
    let page = doc.pages.find(p => p.page === source.page);
    if (!page) {
      page = { page: source.page, cited: false, markers: [] };
      doc.pages.push(page);
    }
    page.markers.push(source.marker);
    if (cited.has(index + 1)) page.cited = true;
  });
  documents.forEach(doc => doc.pages.sort((a, b) => a.page - b.page));

  return (
    <div className="source-summary">
      <div className="source-summary-head">
        <span>Sources</span>
        <small>
          {cited.size > 0
            ? "Highlighted pages are cited in this answer; the others were retrieved as context."
            : "Pages retrieved as context for this answer."}
        </small>
      </div>
      {documents.map(doc => (
        <div className="source-doc" key={doc.id}>
          <span className="source-doc-name" title={doc.filename}>
            <FileText size={14} aria-hidden="true" />
            {doc.filename}
          </span>
          <span className="page-chips">
            {doc.pages.map(p => (
              <button
                key={p.page}
                type="button"
                className={"page-chip" + (p.cited ? " cited" : "")}
                title={`Open ${doc.filename} at page ${p.page} (${p.markers.join(" ")})`}
                aria-label={`Open ${doc.filename} at page ${p.page}${p.cited ? ", cited in this answer" : ""}`}
                onClick={() => onOpenPage(doc.id, p.page)}
              >
                p. {p.page}
              </button>
            ))}
          </span>
        </div>
      ))}
    </div>
  );
}
