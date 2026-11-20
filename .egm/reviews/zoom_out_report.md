# Stage 5 Review Report: Zoom Out & Inventive Catalyst

**Target:** [docs/designs/grill.md](docs/designs/grill.md) (`lines 1-580`)
**Reviewers:** `egm-zoom-out`, `egm-inventive-catalyst`
**Date:** 2026-11-20

## Reviewer Status

| Reviewer | Status |
| --- | --- |
| `egm-zoom-out` | completed |
| `egm-inventive-catalyst` | completed |

---

## Architectural Minimalism & YAGNI Evaluation

1. **Core Value Proposition vs. Scope Inflation:**
   The fundamental value proposition of "grill" is in-situ active recall interrogation and grounded citation synthesis over academic literature using hybrid AI (on-device Gemini Nano for rapid Socratic probing + cloud Gemini 2.5 Flash for multi-paper synthesis).
2. **YAGNI Violations Identified:**
   - **Firestore Cross-Device Replication:** Building bi-directional Firestore sync with Google Sign-In (`chrome.identity.launchWebAuthFlow`) and Last-Write-Wins conflict resolution introduces significant surface area (auth token refresh, network partition handling, schema migrations). For a tool explicitly defined as an individual cognitive aid with built-in Anki/Markdown export, full multi-device database synchronization adds maintenance overhead without advancing the core interrogation loop.
   - **Standalone Regex Document Glossary Engine:** Running document-wide regex parsing on load to extract acronym definitions adds bespoke extraction logic that duplicates capabilities native to modern LLM prompts.
3. **Architectural Under-Specification:**
   - While cloud database sync is over-specified, the data model for the primary entity specified in user requirements - grounded academic citations with author, DOI, locator, and topic-queryable indices for NotebookLM-style inline chips - is entirely omitted.

---

## TRIZ Contradiction Analysis & Ideal Final Result (IFR)

*   **Ideal Final Result (IFR):** The reader highlights any claim across any paper, and the system instantly anchors it to an immutable, queryable academic citation key with zero manual metadata entry, ready for immediate Socratic testing and multi-paper synthesis with verifiable inline source chips.
*   **Contradiction 1: Citation Permanence vs. Failure-Only Flashcards**
   - *Technical Contradiction:* The system only creates persistent records on comprehension failure (`missed` verdict), yet users need to retain, query, and synthesize grounded citations that they understood.
   - *TRIZ Principle:* **Principle 2 (Taking Out / Separation)**. Separate the *Citation / Claim Record* (immutable knowledge asset stored on capture) from the *Flashcard Review Item* (transient scheduling state generated on cognitive failure).
*   **Contradiction 2: Rigorous Multi-Paper Grounding vs. Local Memory / Context Limits**
   - *Technical Contradiction:* NotebookLM-style cross-paper synthesis requires deep multi-source context, but local browser extension environments have strict token and memory constraints.
   - *TRIZ Principle:* **Principle 17 (Another Dimension) & Principle 24 (Intermediary)**. Use structured citation keys (`[Smith2024]`, `[Vaswani2017]`) and localized chunk retrieval in IndexedDB before escalating compact citation packs to Gemini 2.5 Flash, returning synthesis with interactive inline citation chips.
*   **Contradiction 3: Layout Geometry Parsing vs. Academic Web Standards**
   - *Technical Contradiction:* Parsing two-column PDFs via spatial bounding boxes is prone to layout heuristics failures, yet reading preprints must remain seamless.
   - *TRIZ Principle:* **Principle 25 (Self-Service) & Principle 13 (The Other Way Round)**. For repositories like arXiv, intercept the document ID and leverage the structured HTML version (`arxiv.org/html/<id>`) or DOM metadata directly, bypassing coordinate geometry calculations whenever structured source markup is available.

---

## Prioritized Findings (Blockers -> Major -> Nits)

### 1. Storage Schema Lacks First-Class Academic Citation Entity - Severity: Blocker
* **Reviewer Lens:** `egm-zoom-out` / `egm-inventive-catalyst`
* **Affected Scope:** [docs/designs/grill.md](docs/designs/grill.md#L274-L298) (Section 5: Storage) & [docs/designs/grill.md](docs/designs/grill.md#L422-L426) (Types)
* **Discrepancy Description**:
  The system specification requires that quotes represent grounded academic citations (document title, authors, DOI/URL, page/paragraph locator, citation key) queryable by research topic or paper title for NotebookLM-style grounded synthesis. However, the schema in Section 5 only defines `documents`, `cards`, and `reviews`. Quotes only persist inside `cards.sourceQuote` when a user fails a Socratic evaluation (`missed` verdict). There is no independent object store for captured quotes/citations. Consequently, quotes cannot be captured without failing a quiz, cannot store author/DOI/citation keys, and cannot be queried for cross-paper synthesis.
* **Rationale & Recommendation**:
  Decouple Citations from Flashcards. Add a dedicated `citations` store in IndexedDB (`grill_db`):
  ```typescript
  interface GroundedCitation {
    id: string; // UUID v4
    documentId: string;
    citationKey: string; // e.g. "Vaswani2017" or generated hash
    paperTitle: string;
    authors: string[];
    doi?: string;
    sourceUrl: string;
    locator: { page?: number; paragraph?: number; section?: string };
    text: string;
    topics: string[];
    createdAt: string;
  }
  ```
  Update `cards` to reference `citationId` rather than duplicating raw text.

---

### 2. Over-Engineered Cloud Sync vs. Local-First Hackathon Scope - Severity: Major
* **Reviewer Lens:** `egm-zoom-out`
* **Affected Scope:** [docs/designs/grill.md](docs/designs/grill.md#L83-L88) (CUJ 6), [docs/designs/grill.md](docs/designs/grill.md#L136-L141), [docs/designs/grill.md](docs/designs/grill.md#L295-L298), [docs/designs/grill.md](docs/designs/grill.md#L517-L541)
* **Discrepancy Description**:
  The design specifies full Firebase Auth Google Sign-In, App Check debug-token lifecycles, and a Cloud Firestore differential replication engine (`sync-engine.ts`) with Last-Write-Wins conflict resolution. However, Section 3 Non-Goals explicitly rules out collaborative learning, and Section 5 already provides local Anki `.apkg`, TSV, and Markdown exports. Introducing full database sync into a Manifest V3 extension creates substantial implementation complexity that does not serve the hybrid AI interrogation workflow.
* **Rationale & Recommendation**:
  Apply YAGNI and simplify the architecture. Remove bi-directional Cloud Firestore deck replication from the core specification. Retain Firebase AI Logic and Gemini 2.5 Flash as stateless compute endpoints for cross-quote synthesis and remote config, keeping all persistence local-first in IndexedDB. If cloud backup is needed, provide a simple one-click manual JSON/Anki backup or export rather than a real-time sync engine.

---

### 3. Missing Retrieval Pipeline & Citation Chip Protocol for Cross-Quote Synthesis - Severity: Major
* **Reviewer Lens:** `egm-inventive-catalyst`
* **Affected Scope:** [docs/designs/grill.md](docs/designs/grill.md#L83-L88) (CUJ 6), [docs/designs/grill.md](docs/designs/grill.md#L122-L127) (AISubsystem), [docs/designs/grill.md](docs/designs/grill.md#L467-L481)
* **Discrepancy Description**:
  CUJ 6 and the Hybrid AI Router describe cross-quote synthesis across separate research papers via Cloud Gemini 2.5 Flash, but the technical plan omits the retrieval mechanism and synthesis schema. There is no specification for querying quotes by paper title or topic, nor is there an output contract requiring inline citation chips (e.g., `[1]`, `[Smith2024]`) mapped to grounded sources.
* **Rationale & Recommendation**:
  Define the synthesis retrieval contract and prompt output schema:
  1. Add an IndexedDB multi-entry index on `topics` and `paperTitle` in `src/storage/db.ts`.
  2. In `src/ai/prompts.ts`, define a structured response schema for synthesis:
     ```typescript
     interface CrossQuoteSynthesisResponse {
       summary: string; // Markdown with inline chips: "Transformers replace recurrence [1]."
       sources: Array<{
         chipIndex: number;
         citationId: string;
         citationKey: string;
         paperTitle: string;
         doi?: string;
         locator: string;
       }>;
       contrastingClaims: Array<{ claimA: string; claimB: string; tension: string }>;
     }
     ```
  3. Specify that the UI renders source chips as interactive click targets linking back to the original document location.

---

### 4. Fragile Document-Wide Regex Glossary Extractor - Severity: Nit
* **Reviewer Lens:** `egm-zoom-out`
* **Affected Scope:** [docs/designs/grill.md](docs/designs/grill.md#L113-L114), [docs/designs/grill.md](docs/designs/grill.md#L190-L194), [docs/designs/grill.md](docs/designs/grill.md#L452-L456) (`glossary-extractor.ts`)
* **Discrepancy Description**:
  The design specifies scanning entire multi-page documents on load using regex heuristics to build an acronym dictionary in memory (`glossary-extractor.ts`). In academic papers, regex acronym matching frequently fails on non-standard formatting, tables, and nested math symbols, adding parsing latency to the main Side Panel thread.
* **Rationale & Recommendation**:
  Eliminate `glossary-extractor.ts`. Instead, pass the immediate surrounding paragraph context (300-500 tokens) directly to Gemini Nano or Cloud Gemini during claim evaluation. Modern language models reliably resolve defined acronyms from immediate context without maintaining an in-memory glossary regex table.

---

### 5. Omission of Structured HTML Fallback for Open Access Papers (e.g. arXiv) - Severity: Nit
* **Reviewer Lens:** `egm-inventive-catalyst`
* **Affected Scope:** [docs/designs/grill.md](docs/designs/grill.md#L59-L64) (CUJ 2), [docs/designs/grill.md](docs/designs/grill.md#L175-L185) (Tier 2 PDF)
* **Discrepancy Description**:
  When a user opens an arXiv paper PDF, the system defaults to streaming raw PDF bytes and running column-gutter spatial sorting. However, arXiv offers structured HTML versions (`https://arxiv.org/html/<id>`), and preprint landing pages expose machine-readable Dublin Core / Highwire Press metadata tags (`citation_title`, `citation_author`, `citation_doi`).
* **Rationale & Recommendation**:
  Add a URL pre-check in Tier 1 / Tier 2: when encountering `arxiv.org/abs/<id>` or `arxiv.org/pdf/<id>`, automatically ingest page metadata from the header tags (`citation_author`, `citation_title`) and prioritize the HTML paper representation if available. This avoids PDF coordinate extraction errors and automatically populates accurate citation keys.

---

## Summary of Recommendations

1. **Adopt First-Class Citation Architecture:** Add the `citations` store to decouple ground-truth academic citations from the failure-only SM-2 flashcard deck.
2. **Prune Firestore Sync Overhead:** Focus the hackathon MVP on hybrid inference (Nano + Cloud Flash via Firebase AI Logic) and local-first IndexedDB storage; drop Google Auth and Firestore differential sync.
3. **Formalize Synthesis Schema:** Implement structured synthesis responses with explicit citation chip mappings `[1]` to satisfy the NotebookLM-style grounded interaction requirement.
