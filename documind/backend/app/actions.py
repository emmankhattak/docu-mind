"""Document shortcuts ("Summarize this document", "Create flashcards", ...).

Each action is an ordinary /query request: the same retrieval, the same Groq
model and the same evidence rules. Two things differ:

* retrieval takes excerpts spread across each whole document instead of the
  passages most similar to the question, because "summarize this" has no
  topic to search for;
* the action's instruction below is added to the system prompt.
"""

from typing import Literal

Action = Literal[
    "summary",
    "simplify",
    "key_points",
    "study_notes",
    "quiz",
    "flashcards",
    "facts",
]

INSTRUCTIONS: dict[str, str] = {
    "summary": (
        "Summarize the selected document(s): purpose, approach or methods, main "
        "findings, and conclusions or limitations. Use short headings."
    ),
    "simplify": (
        "Explain the selected document(s) in plain language for a non-expert. "
        "Avoid jargon, and define any technical term you have to use."
    ),
    "key_points": (
        "Extract the most important points as a bulleted list. Cite every point."
    ),
    "study_notes": (
        "Write structured study notes: headings, key concepts with short "
        "definitions, and a brief recap at the end. Cite the notes."
    ),
    "quiz": (
        "Write 5 multiple-choice questions that test understanding of the "
        "excerpts. Give options A to D for each question. After all the "
        "questions, add an 'Answers' section with the correct letter, a "
        "one-line explanation, and a citation for each."
    ),
    "flashcards": (
        "Create 8 flashcards as a Markdown table with the columns Front and "
        "Back. Each Back must be supported by a cited excerpt."
    ),
    "facts": (
        "Extract important dates, names (people, organizations, places), and "
        "statistics or numerical findings, under those three headings. Quote "
        "numbers exactly as written. If a category has nothing in the "
        "excerpts, say so instead of guessing."
    ),
}

COVERAGE_NOTE = (
    "The excerpts are spread evenly across the selected document(s) rather "
    "than chosen for one topic. Base the response only on them and say so if "
    "they are too sparse to cover something."
)
