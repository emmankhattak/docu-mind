import type { Msg, Source } from "./types";
import { normalizeCitations } from "./utils";

export function sourceLines(citations: Source[] = []): string[] {
  return citations.map(s => `${s.marker} ${s.filename}, page ${s.page}`);
}

/** A whole conversation as a Markdown document: title, every question and answer, and each answer's sources. */
export function conversationToMarkdown(title: string, messages: Msg[], exportedAt = new Date()): string {
  const lines = [`# ${title}`, "", `_Exported from DocuMind on ${exportedAt.toLocaleString()}_`, ""];
  let question = 0;
  for (const message of messages) {
    const content = message.content.trim();
    if (!content) continue;
    if (message.role === "user") {
      question += 1;
      lines.push("---", "", `## Question ${question}`, "", content, "");
    } else {
      lines.push("### Answer", "", normalizeCitations(content), "");
      const sources = sourceLines(message.citations);
      if (sources.length) lines.push("**Sources**", "", ...sources.map(s => `- ${s}`), "");
    }
  }
  return lines.join("\n");
}
