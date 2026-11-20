# Stage 6 Review Report: Comprehension Test

**Target:** [docs/designs/grill.md](docs/designs/grill.md) (`lines 1-580`)
**Reviewer:** `egm-comprehension`
**Date:** 2026-11-20

## High-Level Feature Paraphrase

grill is a local-first Manifest V3 Chrome Extension hosted in the Chrome Side Panel designed to counter passive reading habits when reading technical papers, preprints, and documentation. Rather than generating passive summaries that do the thinking for the user, the extension extracts text from web pages, direct PDF streams, or locally dropped PDF files, sorts two-column academic layouts into logical reading order, and identifies the most critical claims. It then engages the user in a rapid, on-device Socratic interrogation loop powered by Gemini Nano, strictly limited to two follow-up probes. When the user fails to explain a concept or admits ignorance, the system generates an active-recall flashcard directly grounded in the source text and queues it into an on-device spaced repetition (SM-2) deck stored in IndexedDB. For token-heavy cross-document synthesis or when on-device models are unavailable, queries escalate to Cloud Gemini 2.5 Flash via Firebase AI Logic, with optional Google Sign-In syncing card decks to Cloud Firestore.

## Detailed Implementation Paraphrase

The implementation structures this workflow into a modular TypeScript and React application built with Vite and CRXJS. The background service worker is kept completely stateless, delegating all long-lived document parsing, state machines, and inference sessions to the persistent Side Panel DOM lifecycle (`sidepanel.html`). Document extraction uses three distinct layers: HTML readability parsing in content scripts, a remote PDF streaming fetcher that validates `%PDF-` file headers and clusters column coordinates in a bundled Web Worker, and a local drag-and-drop input for paywalled documents. An in-memory glossary extractor detects acronyms to inject contextual definitions into structured prompt templates, which enforce a deterministic three-verdict JSON output (`mastered`, `partial_probing`, `missed`). A finite state machine coordinates turn counts and triggers card generation in IndexedDB (`grill_db`) on failure, while an SM-2 scheduling module and export utilities handle card intervals and Anki `.apkg` / Markdown exports.

---

## Findings

### Finding 1
* **Severity**: Major
* **Affected Scope**: [Future Improvements](docs/designs/grill.md#L372-L375) (`Horizon 3 synthesis`, line 373)
* **Discrepancy Description & Rationale**: The document introduces the term "Horizon 3 synthesis" ("Expand Horizon 3 synthesis to detect when a newly read Paper B contradicts claims...") without defining what "Horizon 3" means. The rest of the document never mentions Horizon 1, Horizon 2, or any phased horizon taxonomy. A fresh reader cannot determine whether this refers to a specific product roadmap phase, an architectural tier, or an external planning document.
* **Recommendation**: Replace "Horizon 3 synthesis" with "future multi-document synthesis" or explicitly define the roadmap horizon phases earlier in the document.

### Finding 2
* **Severity**: Major
* **Affected Scope**: [src/session/quote-triager.ts](docs/designs/grill.md#L492-L496) (lines 492-496) & [System Architecture & Component Topology](docs/designs/grill.md#L117) (line 117)
* **Discrepancy Description & Rationale**: The specification notes that `quote-triager.ts` "Scores candidate claims on Claim Density and Non-Obviousness, selecting the Top 5" and implements "scoring heuristics and rank extracted paragraphs." However, it never defines how Claim Density or Non-Obviousness are quantified. A reader cannot determine whether this uses rule-based heuristics (e.g., keyword density, sentence length, technical vocabulary list), an on-device Gemini Nano zero-shot ranking prompt, or statistical analysis. If it uses an LLM, it is missing from the Hybrid Router token accounting; if it uses heuristics, the algorithm is unspecified.
* **Recommendation**: Clarify the exact heuristic formula or prompt mechanism used to score and rank candidate claims.

### Finding 3
* **Severity**: Major
* **Affected Scope**: [SM-2 Algorithm Specifications](docs/designs/grill.md#L286-L294) (lines 286-294) & [src/storage/sm2.ts](docs/designs/grill.md#L502-L506) (lines 502-506)
* **Discrepancy Description & Rationale**: The document establishes a user rating scale of 1 to 4 ("1-4 to grade" on line 81, "rating (1-4)" on line 284, and "ratings 1 through 4" on line 560), while citing the standard SM-2 formula: `EF' = EF + (0.1 - (5 - rating) * (0.08 + (5 - rating) * 0.02))`. In canonical SuperMemo-2, ratings are on a 0-5 scale, where scores < 3 reset the repetition count and interval, while scores >= 3 advance the interval. The document does not define the semantic labels for ratings 1-4 (e.g., Again, Hard, Good, Easy) nor does it specify how the 1-4 scale maps to SM-2 pass/fail boundaries or repetition reset conditions.
* **Recommendation**: Define the 1-4 rating scale mapping explicitly (e.g., 1 = Again/Fail [reset repetition], 2 = Hard, 3 = Good, 4 = Easy) and state how each rating feeds into the interval and repetition state transitions.

### Finding 4
* **Severity**: Nit
* **Affected Scope**: [src/storage/export-anki.ts](docs/designs/grill.md#L507-L511) (line 509)
* **Discrepancy Description & Rationale**: Line 509 states that the Anki export utility generates files "with source DOI and URL links." However, in the Extraction Pipeline (lines 168-194) and the IndexedDB schema for `documents` (lines 274-276), only `source URL/file hash, title, and extracted glossary` are captured; there is no mention of extracting or storing a DOI (Digital Object Identifier). A reader cannot determine where the DOI originates.
* **Recommendation**: Add a note in the extraction pipeline and `documents` schema detailing whether DOI is parsed via regex from the DOM/PDF header or left optional when only a URL exists.

### Finding 5
* **Severity**: Nit
* **Affected Scope**: [CUJ 3](docs/designs/grill.md#L65-L70) (lines 65-70) & [Extraction Pipeline Details](docs/designs/grill.md#L178) (line 178)
* **Discrepancy Description & Rationale**: The document states that when remote PDF streaming encounters a 401/403 or HTML challenge, it "falls back to capturing the visible abstract and body text from the active tab's DOM, and displays the local drag-and-drop zone so the user can drop their downloaded .pdf file without receiving an error modal." It is ambiguous whether the Side Panel proceeds immediately to triage and interrogation on the captured DOM text while showing a non-blocking drop zone, or halts awaiting a manual PDF drop.
* **Recommendation**: Clarify that the side panel immediately presents the extracted DOM text for interrogation while keeping the drop zone visible as an optional prompt to ingest the full PDF.
