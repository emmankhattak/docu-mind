"use client";

import { CalendarDays, CircleHelp, FileText, Layers, Lightbulb, ListChecks, NotebookPen, type LucideIcon } from "lucide-react";

// Must match backend/app/actions.py. The backend owns the instructions; the
// prompt below is only what appears as the question in the conversation.
export type DocumentActionId = "summary" | "simplify" | "key_points" | "study_notes" | "quiz" | "flashcards" | "facts";

type ActionDef = {
  id: DocumentActionId;
  label: string;
  hint: string;
  icon: LucideIcon;
  prompt: (subject: string) => string;
};

export const DOCUMENT_ACTIONS: ActionDef[] = [
  { id: "summary", label: "Summarize", hint: "Purpose, methods and findings", icon: FileText, prompt: s => `Summarize ${s}` },
  { id: "simplify", label: "Explain simply", hint: "Plain-language overview", icon: Lightbulb, prompt: s => `Explain ${s} in simple language` },
  { id: "key_points", label: "Key points", hint: "A cited bullet list", icon: ListChecks, prompt: s => `Extract the important points from ${s}` },
  { id: "study_notes", label: "Study notes", hint: "Concepts and definitions", icon: NotebookPen, prompt: s => `Generate study notes for ${s}` },
  { id: "quiz", label: "Quiz me", hint: "5 multiple-choice questions", icon: CircleHelp, prompt: s => `Generate multiple-choice questions about ${s}` },
  { id: "flashcards", label: "Flashcards", hint: "8 question-and-answer cards", icon: Layers, prompt: s => `Create flashcards from ${s}` },
  { id: "facts", label: "Dates, names & stats", hint: "Exact figures from the text", icon: CalendarDays, prompt: s => `Extract important dates, names, and statistics from ${s}` },
];

type Props = {
  variant: "cards" | "chips";
  disabled: boolean;
  documentCount: number;
  onRun: (action: DocumentActionId, question: string) => void;
};

/** Shortcuts that run through the normal /query pipeline with an `action`. */
export default function SuggestedActions({ variant, disabled, documentCount, onRun }: Props) {
  const subject = documentCount > 1 ? "these documents" : "this document";
  const iconSize = variant === "cards" ? 17 : 14;

  return (
    <div className={`suggestions suggestions-${variant}`} role="group" aria-label="Document shortcuts">
      {variant === "cards" && documentCount === 0 && (
        <p className="suggestions-note">Select a ready document to use these shortcuts.</p>
      )}
      {DOCUMENT_ACTIONS.map(action => {
        const Icon = action.icon;
        const question = action.prompt(subject);
        return (
          <button
            key={action.id}
            type="button"
            className="suggestion"
            disabled={disabled}
            title={question}
            onClick={() => onRun(action.id, question)}
          >
            <span className="suggestion-icon" aria-hidden="true">
              <Icon size={iconSize} />
            </span>
            <span className="suggestion-text">
              <strong>{action.label}</strong>
              {variant === "cards" && <small>{action.hint}</small>}
            </span>
          </button>
        );
      })}
    </div>
  );
}
