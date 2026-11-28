# Technical Design: grill - Socratic Paper Interrogation and Active Recall Chrome Extension

*   **Author:** rakaiskandar
*   **Status:** Archived. See [grill v2](grill-v2.md) for the current implementation specification.
*   **Date:** 2026-11-20

--------------------------------------------------------------------------------

## Overview

"grill" is a local-first Manifest V3 Chrome Extension operating inside the Chrome Side Panel for the #BuildHybridAI 2026 hackathon. It extracts and prioritizes claims from research papers, PDFs, and technical documentation, conducts rapid Socratic interrogation sessions (inspired by Matt Pocock's `/grill-me`), and converts verified comprehension gaps into active-recall flashcards. In addition, it anchors extracted quotes as first-class academic citations queryable by topic or title for NotebookLM-style grounded literature synthesis with interactive citation chips.

The extension implements a hybrid inference architecture using Firebase AI Logic:
1. On-device Gemini Nano (via Chrome Built-in AI) handles single-quote triage, atomic Socratic interrogation, and failure flashcard generation locally with sub-200ms feedback and local execution.
2. Cloud Gemini 3.5 Flash-Lite handles cross-quote synthesis, full-document dependency mapping, multi-paper citation synthesis, and hardware fallback.
3. Firebase Remote Config supplies dynamic token-threshold routing, while Firebase App Check (with debug token support for development) and Firebase Auth safeguard backend resources and sync local IndexedDB decks to Cloud Firestore.

## The Problem

Researchers, engineers, and technical readers face a structural comprehension problem when reading research papers, whitepapers, and documentation:

1. **The Illusion of Competence from Passive Reading:** Standard reading workflows rely on highlighting, bookmarking, and skimming. While readers feel they understand the material during consumption, passive exposure does not build active retrieval paths. Readers frequently fail to explain core mechanisms, trade-offs, or constraints when prompted.
2. **Superficial LLM Summarization:** Existing AI reading assistants generate passive summaries or long chat answers. These tools exacerbate comprehension deficits by doing the thinking for the user rather than challenging the user's mental model.
3. **High Friction of Flashcard Creation:** Spaced repetition (e.g., Anki) is proven to prevent retention decay, but manually formulating prompt-and-answer flashcards while reading disrupts cognitive flow. As a result, readers capture dozens of highlights but generate zero flashcards.
4. **Unanchored Literature Notes:** When taking notes or writing survey papers, readers lose the precise connection between high-level claims and original source passages, leading to ungrounded or hallucinated citations.
5. **Privacy and Latency Vulnerabilities:** Academic preprints, internal design documents, and proprietary whitepapers cannot safely be streamed to unvetted cloud endpoints. Furthermore, waiting several seconds for cloud LLM roundtrips disrupts reading rhythm.

## Goals

*   **Direct In-Situ Extraction:** Extract readable text from web documents, direct PDF URLs, and local files directly within the Chrome Side Panel without breaking browser navigation.
*   **Enforced Active Comprehension:** Run focused Socratic interrogation sessions (150-300 word atomic claim contexts) with a strict two-probe ceiling to verify reader understanding without cognitive fatigue.
*   **Failure-Only Card Generation:** Generate active-recall flashcards strictly when the reader demonstrates a verified comprehension gap (`missed` verdict), eliminating flashcard inbox bloat.
*   **Grounded Academic Citations:** Anchor every extracted quote as an immutable academic citation record (with document title, authors, DOI/URL, locator, and citation key) queryable across papers by topic or title.
*   **NotebookLM-Style Literature Synthesis:** Enable multi-source cross-quote synthesis via Cloud Gemini 3.5 Flash-Lite, generating literature summaries with interactive, clickable citation chips (`[1]`, `[@Vaswani2017]`) linked back to exact source text.
*   **Local-First Privacy and Speed:** Execute all single-paper triage, Socratic interrogation, and SM-2 scheduling on-device via Gemini Nano and IndexedDB without transmitting data to external servers.
*   **Adaptive Hybrid Escalation:** Dynamically route cross-quote synthesis and remote deck backup to Cloud Gemini 3.5 Flash-Lite and Firestore via Firebase Remote Config and App Check debug-ready policies.

## Non-Goals

*   **In-Browser Document Reader Replacement:** "grill" is not an annotation editor, PDF viewer, or replacement for dedicated readers like Zotero or Acrobat.
*   **Scanned Document OCR:** "grill" will not execute optical character recognition on image-only scanned PDFs; inputs must contain accessible text streams or DOM structures.
*   **Paywall Circumvention:** "grill" will not attempt to bypass paywalls, bot detection, or CAPTCHA challenges; paywalled documents gracefully degrade to active-tab DOM scraping or local file drop.
*   **Collaborative Social Learning:** "grill" is an individual cognitive tool, not a multi-user shared deck platform or social study network.

## Open Questions

*   **Question 1: Two-Column Gutter Detection Variance in Scanned Preprints:**
    *   *Description:* How does the spatial bounding-box sorter handle irregular margins or multi-column figures spanning both columns in non-standard academic templates?
    *   *Planned Investigation:* Benchmark the coordinate clustering algorithm against a test suite of 50 varied conference templates (IEEE, ACM, NeurIPS) during unit testing.
*   **Question 2: Prompt API Token Counting Evolution:**
    *   *Description:* As Chrome Built-in AI evolves across Chrome releases, will a static `LanguageModel.countPromptTokens()` API become available prior to session creation?
    *   *Planned Investigation:* Maintain the fast character-based heuristic (`Math.ceil(length / 4)`) with an adapter check that automatically adopts native static counting when supported by the host browser.

## Critical User Journeys (CUJs)

### CUJ 1: Reading an Academic Web Paper & In-Situ Quote Grill

*   **Given**: The user has the "grill" Side Panel open while viewing an HTML technical document (e.g., an arXiv HTML paper or MDN reference).
*   **When**: The user highlights a complex paragraph and clicks the floating "Grill Claim" action chip.
*   **Then**: The Side Panel captures the highlighted selection and surrounding paragraph context, parses metadata (authors, title, DOI/URL), extracts matching definitions from immediate context, and prompts the user with an adversarial comprehension question powered by on-device Gemini Nano in under 200ms.

### CUJ 2: Reading a Remote Two-Column PDF & Column Reordering

*   **Given**: The user navigates to a two-column research paper hosted on an open PDF endpoint (e.g., `https://arxiv.org/pdf/2401.00000.pdf`).
*   **When**: The user opens the Side Panel or clicks "Extract Page".
*   **Then**: The Side Panel checks for structured HTML / metadata equivalents, streams the PDF bytes directly via `fetch(tab.url)`, verifies the `%PDF-` signature, runs the spatial bounding-box sorter in a bundled worker to reconstruct proper column reading order, scores the top 5 high-density claims, and presents them in the Triage List.

### CUJ 3: Paywalled PDF Fallback to Local File Drop

*   **Given**: The user navigates to an academic publisher (e.g., IEEE or ScienceDirect) where direct PDF download is blocked by a 401/403 or HTML challenge page.
*   **When**: The Side Panel attempts to fetch the PDF URL and encounters a non-PDF file signature.
*   **Then**: The Side Panel silently aborts the remote stream, immediately displays extracted visible DOM text for interrogation, and surfaces a non-blocking local drag-and-drop zone so the user can drop their downloaded `.pdf` file without receiving an error modal.

### CUJ 4: Socratic Multi-Turn Probing and Negative-Reinforcement Flashcard Generation

*   **Given**: The user is being grilled on an atomic claim regarding gradient clipping in a neural network.
*   **When**: The user provides a partially accurate answer mentioning only norm thresholds.
*   **Then**: Gemini Nano evaluates the response as `partial_probing` (Turn 1) and asks a single follow-up probe question limited to a maximum of 25 words about explosion mitigation. If the user answers incorrectly or admits ignorance, Nano emits a `missed` verdict, presents the grounded explanation from the text, and automatically compiles an inverted conceptual flashcard into the local IndexedDB deck linked to the underlying citation record.

### CUJ 5: In-Panel Spaced Repetition Review Deck & Anki Export

*   **Given**: The user opens the Side Panel during reading downtime.
*   **When**: The user switches to the "Deck" tab.
*   **Then**: The local SM-2 scheduler displays due cards generated from prior failed grill sessions. The user reviews each card using keyboard hotkeys (Space to flip, 1-4 to grade), updates their intervals locally according to the mapped SM-2 formulas, and optionally clicks "Export to Anki" to download a standard `.apkg` or TSV file with embedded citation metadata.

### CUJ 6: NotebookLM-Style Research Topic Querying & Grounded Synthesis

*   **Given**: The user is drafting a literature review or researching a topic across multiple previously read papers.
*   **When**: The user opens the "Research & Citations" tab in the Side Panel and types a research topic (e.g., *"routing instability in mixture of experts"*).
*   **Then**: The extension queries the local IndexedDB multi-entry topic index to retrieve matching citations, passes them to Cloud Gemini 3.5 Flash-Lite via Firebase AI Logic, and renders a synthesized overview with interactive, clickable citation chips (`[1]`, `[2]`) that highlight the original quote and allow one-click BibTeX/APA citation copying.

--------------------------------------------------------------------------------

## Technical Plan (Architecture)

### 1. System Architecture & Component Topology

"grill" runs primarily within the privileged Chrome Side Panel context (`chrome-extension://<id>/sidepanel.html`). Because Manifest V3 background service workers terminate after 30 seconds of inactivity, long-lived state machines, PDF parsing workers, and Socratic evaluation loops are hosted directly inside the side panel DOM lifecycle.

```mermaid
flowchart TD
    subgraph BrowserContext["Browser & Web Tab"]
        Tab["Active Tab (HTML / PDF / arXiv)"]
        CS["Content Script (Readability + Selection + Meta Tags)"]
    end

    subgraph SidePanel["Chrome Side Panel Context (sidepanel.html)"]
        UI["Side Panel UI (React + Tailwind)"]
        
        subgraph ExtractionSubsystem["Extraction Pipeline"]
            T1["Tier 1: DOM Reader & Meta Tag Extractor"]
            T2["Tier 2: Remote PDF Streamer & arXiv HTML Check"]
            T3["Tier 3: Local File Drop Zone"]
            SpatialSorter["Spatial Bounding-Box Sorter"]
            PDFWorker["Bundled pdf.worker.mjs"]
            MetadataParser["Academic Citation Metadata Parser"]
        end

        subgraph SessionSubsystem["Socratic Engine"]
            Triage["Top-K Claim Triager (Density Formula)"]
            FSM["Socratic FSM (2-Probe Ceiling + Override)"]
            Override["Mark as Understood Escape Hatch"]
        end

        subgraph AISubsystem["Hybrid AI Engine (Firebase AI Logic)"]
            Router["Hybrid Routing Decider"]
            NanoClient["On-Device Client (window.ai.languageModel)"]
            CloudClient["Cloud Client (Gemini 3.5 Flash-Lite)"]
            RC["Remote Config Cache"]
        end

        subgraph StorageSubsystem["Storage & Spaced Repetition"]
            IDB[("Local IndexedDB: Citations, Cards, Documents, Reviews")]
            SM2["SM-2 Scheduler Engine (1-4 Mapped Scale)"]
            Exporter["Export Engine (Anki .apkg / TSV / Markdown)"]
        end
    end

    subgraph CloudSubsystem["Google Cloud & Firebase Backend"]
        AppCheck["Firebase App Check (Debug Provider)"]
        Auth["Firebase Auth (Google Sign-In)"]
        Firestore[("Cloud Firestore: Decks Sync")]
        CloudGemini["Vertex AI / Cloud Gemini 3.5 Flash-Lite"]
    end

    Tab -->|"Selection / Page Events"| CS
    CS -->|"DOM Text / Selection / Metadata"| T1
    Tab -.->|"Raw PDF URL"| T2
    T2 --> SpatialSorter
    SpatialSorter --> PDFWorker
    T3 --> PDFWorker
    T1 --> MetadataParser
    PDFWorker --> MetadataParser
    MetadataParser -->|"Store Citations"| IDB
    MetadataParser --> Triage
    Triage --> FSM
    FSM --> Router
    Router --> FSM
    Router -->|"Token <= 1200 & Available"| NanoClient
    Router -->|"Token > 1200 or Synthesis"| CloudClient
    CloudClient -.->|"App Check Verified"| CloudGemini
    FSM -->|"Missed Verdict"| SM2
    SM2 --> IDB
    IDB -.->|"Opportunistic Sync"| Firestore
    Firestore -.-> Auth
    AppCheck -.-> CloudGemini
    AppCheck -.-> Firestore
```

#### Architectural Decisions
1. **Prompt API Session Lifecycle**: `window.ai.languageModel.create()` is managed as a singleton `ModelClient` lifecycle manager inside `src/ai/nano-client.ts`, which explicitly invokes `session.destroy()` before creating new contexts or upon panel unmount to prevent GPU memory leaks.
2. **App Check Multi-Environment Strategy**: Uses the Firebase App Check Debug Provider for development builds, local testing, and hackathon demonstrations. Production environments rely on Firebase API key scoping and authenticated user tokens.

### 2. Extraction Pipeline Details

The extraction subsystem reconstructs logical text and academic metadata from three distinct sources:

1. **Tier 1 (HTML Web Pages):**
   - Injected content script uses `@mozilla/readability` to parse the main article body.
   - Listens to `window.getSelection()` to capture user-selected paragraphs and their surrounding structural context.
   - Extracts academic metadata from HTML header tags (`<meta name="citation_title">`, `<meta name="citation_author">`, `<meta name="citation_doi">`, `<meta name="dc.identifier">`).
   - Preserves inline LaTeX markup from `<math>`, `.katex`, and `.MathJax` DOM nodes.

2. **Tier 2 (Remote PDFs):**
   - Reads `tab.url` matching `.pdf` or `application/pdf`.
   - **Preprint URL Check**: For `arxiv.org/pdf/<id>` or `arxiv.org/abs/<id>`, inspects the structured HTML landing page (`arxiv.org/html/<id>`) to prioritize direct HTML extraction and metadata harvesting.
   - Executes a credentialed `fetch(tab.url)` inside the side panel with `host_permissions: ["<all_urls>"]`.
   - Validates file header: checks for the `%PDF-` signature within the first 5 bytes. If a publisher returns a 401/403 or HTML challenge page, the pipeline aborts remote fetch without throwing hard errors, immediately serves extracted DOM text, and surfaces the local file drop zone.
   - Processes PDF bytes via a bundled Web Worker (`pdfjs-dist/build/pdf.worker.mjs`) declared under `web_accessible_resources`.
   - **Spatial Bounding-Box Sorter**: Reconstructs logical reading order from two-column text streams:
     - Extracts text items with spatial coordinates `(x, y, width, height)`.
     - Analyzes X-coordinate distribution to detect page gutter boundaries.
     - Clusters items into Column 1 and Column 2, sorting each column top-to-bottom (`y` descending).
     - Merges lines within columns before concatenating columns.

3. **Tier 3 (Local Files):**
   - Provides a drag-and-drop file target `<input type="file" accept=".pdf">` directly inside the Side Panel DOM.
   - Ingests file as an `ArrayBuffer` directly into the bundled `pdfjs-dist` worker, completely bypassing Chrome's file URL security boundaries.

4. **Claim Density Scoring Heuristic:**
   - Candidate quotes (150-300 words) are ranked for Socratic triage using a deterministic density formula:
     $$S = 2 \times N_{\text{terms}} + 3 \times N_{\text{metrics}} + 1.5 \times N_{\text{causal}}$$
     where $N_{\text{terms}}$ is the count of domain glossary terms, $N_{\text{metrics}}$ is the count of numerical/statistical values, and $N_{\text{causal}}$ is the frequency of causal connectives ("because", "demonstrates", "yields", "therefore"). The top 5 ranked excerpts form the initial triage queue.

### 3. Socratic Interrogation Engine & FSM

The Socratic interrogation engine operates as a deterministic finite state machine (FSM) enforcing a two-probe limit and a manual override escape hatch:

```mermaid
stateDiagram-v2
    [*] --> Idle
    Idle --> Triaging: Ingest Document / Selection
    Triaging --> Ready: Top-K Quotes Selected (Max 5)
    Ready --> Questioning: Select Quote
    Questioning --> Evaluating: User Submits Answer
    
    Evaluating --> Mastered: Verdict = mastered
    Evaluating --> Probing1: Verdict = partial_probing (Turn 1)
    Evaluating --> Missed: Verdict = missed
    Evaluating --> Mastered: Manual Override ("Mark as Understood")
    
    Probing1 --> Evaluating: User Answers Probe 1
    Probing1 --> Mastered: Manual Override ("Mark as Understood")
    
    Evaluating --> Probing2: Verdict = partial_probing (Turn 2)
    Probing2 --> Evaluating: User Answers Probe 2
    Probing2 --> Mastered: Manual Override ("Mark as Understood")
    
    Evaluating --> Missed: Verdict = partial_probing after Turn 2
    Missed --> Mastered: Manual Override ("Mark as Understood")
    
    Mastered --> [*]: User Comprehension Confirmed
    Missed --> CardGenerated: Trigger Failure Card Generation
    CardGenerated --> [*]: Saved to IndexedDB
```

#### Evaluation Schema & Strict Model Guardrails
To eliminate hallucinated scoring and sycophancy in Gemini Nano, prompt inputs are strictly bounded:
- **Input Scope:** Target claim quote (150-300 words), single target claim mechanism, and immediate surrounding paragraph context.
- **Output Constraint:** Structured JSON schema enforced via `responseSchema`:

```typescript
interface SocraticEvaluationResponse {
  verdict: 'mastered' | 'partial_probing' | 'missed';
  reasoning: string;
  probe_question?: string; // Limited to a maximum of 25 words
  grounded_explanation?: string;
}
```

- **Verdict Rules:**
  - `mastered`: The user accurately explains the mechanism, constraint, or trade-off stated in the quote.
  - `partial_probing`: The user is directionally correct, uses colloquial phrasing, or cites valid out-of-excerpt terminology. Nano outputs a single follow-up probe question limited to a maximum of 25 words. Capped at 2 probes maximum.
  - `missed`: The user explicitly expresses ignorance ("I don't know"), contradicts the text, or fails to resolve the claim after 2 probes. Nano outputs the grounded explanation directly extracted from the text.
- **Manual Escape Hatch:** A persistent UI button ("Mark as Understood", hotkey `Cmd/Ctrl + Enter`) allows the user to manually override false failures and discard the pending card.

### 4. Hybrid Routing and Fallback Matrix

Routing decisions are calculated locally before every inference call:

```mermaid
flowchart TD
    Req["Inference Request"] --> CheckTask{"Task Type?"}
    CheckTask -->|"Cross-Quote / Topic Synthesis"| Cloud["Route: Cloud Gemini 3.5 Flash-Lite"]
    CheckTask -->|"Single Quote / Triage / Socratic"| CheckTokens{"Estimated Tokens > max_local_tokens?"}
    CheckTokens -->|"Yes (> 1200)"| Cloud
    CheckTokens -->|"No (<= 1200)"| CheckHardware{"LanguageModel.availability()?"}
    CheckHardware -->|"available"| Nano["Route: On-Device Gemini Nano"]
    CheckHardware -->|"downloading / downloadable"| TriggerDL["Trigger LanguageModel.create & Fallback to Cloud"]
    TriggerDL --> Cloud
    CheckHardware -->|"unavailable"| Cloud
    Cloud --> AppCheckValid{"App Check Token Valid?"}
    AppCheckValid -->|"Yes"| ExecuteCloud["Execute Cloud Request"]
    AppCheckValid -->|"No / Offline"| OfflineError["Display Offline & Cloud Unavailable Warning"]
    Nano --> ExecuteNano["Execute On-Device Session"]
```

- **Pre-Inference Token Estimation:** Prior to session creation, the Hybrid Router estimates token count using the fast heuristic `Math.ceil(promptText.length / 4)`. When a cached `LanguageModel` session is active in `ModelClient`, `await session.countPromptTokens(promptText)` provides exact token verification before query dispatch.
- **Remote Config Routing Policy (`routing_config`):**
  - `max_local_tokens`: `1200` (default)
  - `local_enabled`: `true`
  - `cloud_model`: `"gemini-3.5-flash-lite"`
  - `enable_cross_quote_synthesis`: `true`
- **Cross-Quote Synthesis Contract (`CrossQuoteSynthesisResponse`):**
  When querying by research topic or paper title in the Research tab, Cloud Gemini 3.5 Flash-Lite returns structured JSON:
  ```typescript
  interface CrossQuoteSynthesisResponse {
    summary: string; // Markdown summary with inline citation chips (e.g., "[1]")
    sources: Array<{
      chipIndex: number; // e.g. 1, 2
      citationId: string;
      citationKey: string; // e.g. "@Vaswani2017"
      paperTitle: string;
      authors: string[];
      doi?: string;
      locator: string; // e.g. "Page 4, ¶2"
      quoteText: string;
    }>;
    keyThemes: string[];
  }
  ```

### 5. Storage, Spaced Repetition, and Cloud Sync

1. **Local IndexedDB Database (`grill_db`):**
   - On initialization, the Side Panel calls `navigator.storage.persist()` to request persistent storage and prevent browser cache eviction under disk pressure. Storage operates within Chromium origin storage limits (up to 60% of disk space).
   - `documents`: Stores document metadata, source URL/file hash, title, authors, DOI, and publication year.
   - `citations`: Stores first-class grounded academic citations:
     - `id`: UUID v4
     - `documentId`: Foreign key to `documents`
     - `citationKey`: BibTeX-style key (e.g., `Vaswani2017`)
     - `paperTitle`: Canonical document title
     - `authors`: Array of author strings
     - `doi`: Digital Object Identifier (optional)
     - `sourceUrl`: URL of the paper
     - `locator`: `{ page?: number; paragraph?: number; section?: string }`
     - `text`: Verbatim quote text
     - `topics`: Array of topic strings (indexed via multi-entry)
     - `createdAt`: ISO timestamp
   - `cards`: Stores failure-generated flashcards:
     - `id`: UUID v4
     - `documentId`: Foreign key to `documents`
     - `citationId`: Foreign key to `citations`
     - `cachedQuote`: Verbatim excerpt snippet
     - `front`: Inverted conceptual question
     - `back`: Grounded explanation directly quoting the paper
     - `sm2`: `{ interval: number, repetition: number, easeFactor: number, nextReviewDate: string }`
     - `updatedAt`: Monotonic ISO timestamp
   - `reviews`: Append-only review history log: `{ cardId, reviewedAt, rating (1-4), latencyMs }`.

2. **SM-2 Algorithm Specifications (1-4 Scale Mapping):**
   - **Rating Scale Mapping (UI 1-4 to SM-2 Scale):**
     - Rating 1 ("Again" / Fail): Mapped to SM-2 grade `2`. Repetition count resets to `0`, interval resets to `1` day. Ease Factor decreases.
     - Rating 2 ("Hard" / Pass): Mapped to SM-2 grade `3`. Repetition increments. Interval advances with reduced Ease Factor.
     - Rating 3 ("Good" / Pass): Mapped to SM-2 grade `4`. Repetition increments. Interval advances with stable Ease Factor.
     - Rating 4 ("Easy" / Pass): Mapped to SM-2 grade `5`. Repetition increments. Interval advances with increased Ease Factor.
   - **Interval Progression:**
     - If rating = 1: `interval = 1 day`, `repetition = 0`.
     - If rating >= 2:
       - Repetition 0 -> 1: `interval = 1 day`
       - Repetition 1 -> 2: `interval = 6 days`
       - Repetition n: `interval = Math.round(interval * easeFactor)`
   - **Ease Factor Update Formula:**
     $$EF' = EF + \left(0.1 - (5 - \text{rating\_sm2}) \times (0.08 + (5 - \text{rating\_sm2}) \times 0.02)\right)$$
   - **Boundary Clamping:**
     Minimum Ease Factor is clamped at `1.3` to avoid interval deadlocks.
   - Calculation uses actual elapsed days rather than session counts to prevent interval acceleration.

3. **Cloud Firestore Replication:**
   - Synchronizes when user signs in with Google via `chrome.identity.launchWebAuthFlow`.
   - Conflict resolution: Last-Write-Wins (LWW) based on `updatedAt` for card documents. Review logs are append-only to guarantee historical integrity.

--------------------------------------------------------------------------------

## Alternatives Considered

### Alternative A: Background Service Worker State Machine vs. Side Panel Execution

*   **Pros**: Centralized event hub, decoupled from UI window visibility.
*   **Cons**: Chrome MV3 terminates background service workers after 30 seconds of inactivity or when async operations suspend, disrupting active PDF streaming and multi-turn Socratic interrogation.
*   **Reason for Rejection**: Rejected by author: Side Panel document provides a persistent execution lifecycle for the duration of the reading session.

### Alternative B: Remote CDN PDF.js Worker vs. Bundled Worker

*   **Pros**: Smaller initial extension bundle size.
*   **Cons**: Chrome MV3 Content Security Policy (`script-src 'self'`) strictly forbids loading remote code at runtime; breaks offline functionality.
*   **Reason for Rejection**: Rejected by author: Bundling `vendor/pdf.worker.mjs` directly in the package ensures CSP compliance, eliminates external network dependencies, and guarantees offline operation.

### Alternative C: All-Claim Flashcard Generation vs. Failure-Only Generation

*   **Pros**: Builds exhaustive card decks without active interrogation.
*   **Cons**: Clutters review decks with dozens of low-priority highlights, reproducing the administrative chore of traditional spaced repetition.
*   **Reason for Rejection**: Rejected by author: Constraining card generation strictly to verified cognitive failures (`missed` states) ensures that daily decks contain only high-leverage knowledge gaps.

### Alternative D: Cloud-Only Architecture vs. Hybrid Local-First

*   **Pros**: Avoids on-device model dependencies and hardware compatibility variance.
*   **Cons**: High network latency (2-5s per question), transmits sensitive pre-publication drafts to cloud APIs, and breaks completely when offline.
*   **Reason for Rejection**: Rejected by author: On-device Gemini Nano delivers sub-200ms feedback and local execution for reading workflows, while Cloud Gemini 3.5 Flash-Lite is reserved for token-heavy cross-document synthesis.

### Alternative E: chrome.storage.local vs. IndexedDB

*   **Pros**: Simple key-value storage API.
*   **Cons**: Imposes a 10MB default quota ceiling across the entire extension, risking silent data corruption for large text excerpts and deck histories.
*   **Reason for Rejection**: Rejected by author: IndexedDB provides high-capacity, structured indexed storage within Chromium origin storage limits (up to 60% of disk space) and avoids silent quota exhaustion.

### Alternative F: Naive Text Stream Extraction vs. Spatial Bounding-Box Sorting

*   **Pros**: Simpler extraction implementation without coordinate geometry calculations.
*   **Cons**: Interleaves text across adjacent columns in two-column academic papers, scrambling sentences into unreadable fragments.
*   **Reason for Rejection**: Rejected by author: Spatial bounding-box clustering and column-gutter sorting reconstruct proper reading order before text is triaged.

### Alternative G: Global Document Prompting vs. Dynamic Glossary Injection

*   **Pros**: Supplies full document context to the model.
*   **Cons**: Exceeds Gemini Nano's 1200-token local budget, triggering token truncation and severe reasoning degradation.
*   **Reason for Rejection**: Rejected by author: Passing immediate surrounding paragraph context directly resolves domain acronyms while staying strictly within local token budgets.

--------------------------------------------------------------------------------

## Non-Functional Requirements

### 1. Security & Privacy
*   **On-Device Processing by Default:** Single-quote triage, Socratic evaluation, and flashcard generation execute 100% on-device via Gemini Nano. No document text or user responses are transmitted over the network unless the user initiates cloud synthesis or signs in for deck backup.
*   **Firebase App Check Integrity:** All cloud requests to Cloud Gemini 3.5 Flash-Lite and Cloud Firestore require valid Firebase App Check tokens (using Debug Provider for development and local testing).
*   **Manifest V3 CSP Compliance:** No remote script injection, `eval()`, or unbundled workers. All dependencies are bundled and packaged locally.

### 2. Performance & Latency
*   **Sub-200ms On-Device Evaluation:** Gemini Nano Socratic evaluation turns complete in under 200ms on compatible hardware, providing instant feedback without interrupting reading flow.
*   **Local Token Budget Enforcement:** Local prompt contexts are strictly capped at 1200 tokens via Remote Config heuristics, preventing prompt truncation or degraded reasoning.
*   **Efficient PDF Streaming:** Bundled `pdfjs-dist` worker executes on a background thread, preventing UI freezing during multi-page PDF decompression.

### 3. Rollout & Rollback
*   **Dynamic Remote Config Routing:** The routing threshold (`max_local_tokens`) and cloud model targets can be updated dynamically via Firebase Remote Config without requiring an extension update.
*   **Graceful Offline & Hardware Degradation:** If Gemini Nano is unavailable or downloading, the system falls back automatically to Cloud Gemini (when online) or surfaces a clear, actionable offline notice without throwing unhandled exceptions.

--------------------------------------------------------------------------------

## Additional Resources

*   [How to Build Hybrid On-Device + Cloud AI Apps with Firebase AI Logic](https://www.youtube.com/watch?v=lEsZMYkftiU) - Official Firebase walkthrough for hybrid web routing, fallback architectures, and App Check integration.
*   [Chrome Built-in AI Documentation](https://developer.chrome.com/docs/ai/built-in) - Specifications for `window.ai.languageModel` and `LanguageModel.availability()` APIs.
*   [Manifest V3 Extensions Documentation](https://developer.chrome.com/docs/extensions/develop) - Chrome Side Panel API guidelines and Service Worker lifecycle rules.

## Future Improvements

*   **Cross-Paper Conceptual Contradiction Engine:** Expand future multi-document synthesis to detect when a newly read Paper B contradicts claims verified in Paper A two weeks prior, surfacing an unprompted comparative Socratic challenge.
*   **Voice Interrogation Mode:** Support direct audio interrogation via Web Speech API or Chrome on-device speech-to-text for hands-free paper reading.

--------------------------------------------------------------------------------

## Detailed Implementation Plan

### Target Files to Create/Modify

#### 1. `manifest.json` (Create)
*   **Type / Scope**: Extension Manifest Configuration
*   **Rationale**: Defines extension metadata, Side Panel entry point, MV3 permissions (`sidePanel`, `storage`, `activeTab`, `identity`), `host_permissions: ["<all_urls>"]`, and `web_accessible_resources` for `vendor/pdf.worker.mjs`.
*   **Proposed Changes**: Configure Manifest V3 schema with side panel default path, background service worker, and CSP rules.

#### 2. `package.json` (Create)
*   **Type / Scope**: Build & Dependency Configuration
*   **Rationale**: Declares runtime dependencies (`react`, `react-dom`, `lucide-react`, `pdfjs-dist`, `@mozilla/readability`, `zod`, `idb`, `firebase`, `clsx`, `tailwind-merge`, `jszip`, `sql.js`) and development tools (`vite`, `@crxjs/vite-plugin`, `vite-plugin-static-copy`, `typescript`, `tailwindcss`, `postcss`, `autoprefixer`, `vitest`, `@vitest/coverage-v8`, `happy-dom`).
*   **Proposed Changes**: Configure scripts for `dev`, `build`, `lint`, and `test`. Use TypeScript 7 for `tsc` and expose the TypeScript 6 compatibility API to typescript-eslint through an npm alias. Use `@tailwindcss/postcss` to compile Tailwind 4 styles.

#### 3. `vite.config.ts` (Create)
*   **Type / Scope**: Bundler Configuration
*   **Rationale**: Integrates `@crxjs/vite-plugin` for Chrome MV3 compilation and uses `vite-plugin-static-copy` to transfer `vendor/pdf.worker.mjs` to `dist/vendor/`.
*   **Proposed Changes**: Define Vite plugins, worker format settings, and static copy destinations.

#### 4. `src/background/service-worker.ts` (Create)
*   **Type / Scope**: Background Script
*   **Rationale**: Registers declarative Side Panel behavior on toolbar action click via `chrome.sidePanel.setPanelBehavior` during `chrome.runtime.onInstalled`.
*   **Proposed Changes**: Listen to `chrome.runtime.onInstalled` and set `openPanelOnActionClick: true`.

#### 5. `src/content/content-extractor.ts` (Create)
*   **Type / Scope**: Content Script
*   **Rationale**: Extracts body text using `@mozilla/readability`, captures selection context from `window.getSelection()`, extracts Dublin Core/arXiv header metadata, and preserves LaTeX from MathJax/KaTeX elements.
*   **Proposed Changes**: Implement message listener for `EXTRACT_PAGE` and `GET_SELECTION` commands.

#### 6. `src/sidepanel/index.html` (Create)
*   **Type / Scope**: HTML Shell
*   **Rationale**: Hosts the persistent Side Panel UI and state machine lifecycle.
*   **Proposed Changes**: Standard HTML5 container with root div and script module link.

#### 7. `src/sidepanel/index.css` (Create)
*   **Type / Scope**: Styling Entry Point
*   **Rationale**: Imports the Tailwind 4 stylesheet and explicitly loads the Side Panel theme configuration.
*   **Proposed Changes**: Define core Tailwind directives and custom scrollbar styling.

#### 8. `src/sidepanel/sidepanel.tsx` (Create)
*   **Type / Scope**: React Mounting Entry
*   **Rationale**: Mounts the React component tree into the Side Panel DOM.
*   **Proposed Changes**: Initialize React 19 createRoot and render `<App />`.

#### 9. `src/sidepanel/App.tsx` (Create)
*   **Type / Scope**: UI Application Shell
*   **Rationale**: Houses header status, privacy badging, and primary tab views (Active Session, Review Deck, Research & Citations, Settings).
*   **Proposed Changes**: Manage active view state and coordinate document ingestion events.

#### 10. `src/extraction/types.ts` (Create)
*   **Type / Scope**: TypeScript Data Contracts
*   **Rationale**: Centralizes data types for documents, quotes, citations, and bounding-box coordinates.
*   **Proposed Changes**: Export `RawDocument`, `ExtractedQuote`, `GroundedCitation`, and `BoundingBoxItem` interfaces.

#### 11. `src/extraction/readability-extractor.ts` (Create)
*   **Type / Scope**: Extraction Engine Module
*   **Rationale**: Sanitizes and extracts core article text and academic metadata tags on HTML pages.
*   **Proposed Changes**: Wrap `@mozilla/readability` with DOM selection context and metadata helpers.

#### 12. `src/extraction/remote-pdf-streamer.ts` (Create)
*   **Type / Scope**: Extraction Engine Module
*   **Rationale**: Fetches PDF bytes via `fetch(tab.url)`, checks for preprint HTML equivalents, verifies `%PDF-` signature, and gracefully falls back on 401/403 or HTML challenge pages.
*   **Proposed Changes**: Implement streaming fetch, byte header check, and fallback dispatch.

#### 13. `src/extraction/pdf-column-sorter.ts` (Create)
*   **Type / Scope**: Layout Geometry Module
*   **Rationale**: Reconstructs reading order from two-column PDF text streams via column-gutter detection and spatial coordinate sorting.
*   **Proposed Changes**: Implement clustering algorithm grouping text items into columns sorted top-to-bottom.

#### 14. `src/extraction/pdf-worker-bridge.ts` (Create)
*   **Type / Scope**: Worker Bridge Module
*   **Rationale**: Initializes `GlobalWorkerOptions.workerSrc = chrome.runtime.getURL('vendor/pdf.worker.mjs')` and provides high-level parsing wrappers over `pdfjsLib.getDocument()`.
*   **Proposed Changes**: Configure PDF.js worker URL and export document extraction functions.

#### 15. `src/extraction/file-drop-extractor.ts` (Create)
*   **Type / Scope**: Local File Ingestion Module
*   **Rationale**: Ingests local drag-and-drop PDF files as `ArrayBuffer` directly into the worker.
*   **Proposed Changes**: Handle `drop` events on file input, read bytes, and pass to worker bridge.

#### 16. `src/extraction/metadata-parser.ts` (Create)
*   **Type / Scope**: Citation Metadata Module
*   **Rationale**: Parses document headers, arXiv identifiers, and PDF metadata dictionaries to construct `GroundedCitation` records.
*   **Proposed Changes**: Extract DOI, title, authors, publication date, and format canonical citation keys.

#### 17. `src/ai/types.ts` (Create)
*   **Type / Scope**: AI Subsystem Interfaces
*   **Rationale**: Defines standard contracts for model clients, evaluation responses, synthesis responses, and routing policies.
*   **Proposed Changes**: Export `ModelClient`, `SocraticEvaluationResponse`, `CrossQuoteSynthesisResponse`, and `RoutingConfig` types.

#### 18. `src/ai/nano-client.ts` (Create)
*   **Type / Scope**: Model Client Implementation
*   **Rationale**: Implements `ModelClient` wrapping Chrome Built-in AI (`window.ai.languageModel` / `LanguageModel.create()`).
*   **Proposed Changes**: Manage session lifecycle singleton, structured schema enforcement, and JSON parsing.

#### 19. `src/ai/cloud-gemini-client.ts` (Create)
*   **Type / Scope**: Model Client Implementation
*   **Rationale**: Implements `ModelClient` wrapping Firebase AI Logic SDK targeting Gemini 3.5 Flash-Lite.
*   **Proposed Changes**: Initialize Firebase AI service and handle cloud inference and synthesis queries.

#### 20. `src/ai/hybrid-router.ts` (Create)
*   **Type / Scope**: Routing Controller
*   **Rationale**: Evaluates token lengths, task complexity, and hardware readiness to route between Nano and Cloud.
*   **Proposed Changes**: Implement decision tree checking `routing_config`, heuristic token counts, and `LanguageModel.availability()`.

#### 21. `src/ai/prompts.ts` (Create)
*   **Type / Scope**: Prompt Catalog & Schemas
*   **Rationale**: Houses system prompts, few-shot examples, and Zod schemas for quote triage, Socratic evaluation, flashcard generation, and literature synthesis.
*   **Proposed Changes**: Define structured prompts enforcing 3-state output (`mastered`, `partial_probing` [<= 25 words], `missed`) and synthesis with citation chips (`[1]`).

#### 22. `src/session/types.ts` (Create)
*   **Type / Scope**: Session State Types
*   **Rationale**: Type-checks Socratic FSM states, transitions, and probe histories.
*   **Proposed Changes**: Export `SessionState`, `Verdict`, and `ProbeTurn` interfaces.

#### 23. `src/session/socratic-fsm.ts` (Create)
*   **Type / Scope**: Session Controller
*   **Rationale**: Manages the Socratic loop, enforcing a 2-probe limit, manual overrides, and failure transitions.
*   **Proposed Changes**: Implement state transitions, track turn count, and trigger card creation on `missed`.

#### 24. `src/session/quote-triager.ts` (Create)
*   **Type / Scope**: Triage Engine
*   **Rationale**: Scores candidate claims using the density formula $S = 2 N_{\text{terms}} + 3 N_{\text{metrics}} + 1.5 N_{\text{causal}}$, selecting the Top 5.
*   **Proposed Changes**: Implement scoring heuristics and rank extracted paragraphs.

#### 25. `src/storage/db.ts` (Create)
*   **Type / Scope**: Local Storage Module
*   **Rationale**: Configures IndexedDB schema (`grill_db`) with stores for `documents`, `citations`, `cards`, and `reviews` using the `idb` library, requesting persistent storage on init.
*   **Proposed Changes**: Define stores, multi-entry indices on `topics` and `paperTitle`, implement normalized token search + in-memory title filtering, and provide versioned `onupgradeneeded` migration logic.

#### 26. `src/storage/sm2.ts` (Create)
*   **Type / Scope**: Spaced Repetition Engine
*   **Rationale**: Implements SM-2 algorithm with 1-4 UI mapping, failure resets ($n=0, I=1$), Ease Factor adjustments, and clamping at 1.3.
*   **Proposed Changes**: Export `calculateNextReview(card, rating)` based on elapsed calendar days.

#### 27. `src/storage/export-anki.ts` (Create)
*   **Type / Scope**: Export Utility
*   **Rationale**: Generates standard Anki `.apkg` packages (using `sql.js` and `jszip`) and TSV export files with embedded citation metadata and source URLs.
*   **Proposed Changes**: Format card records into Anki deck package or tab-separated string.

#### 28. `src/storage/export-markdown.ts` (Create)
*   **Type / Scope**: Export Utility
*   **Rationale**: Formats decks into structured Markdown review tables for note-taking apps.
*   **Proposed Changes**: Transform card records into GitHub Flavored Markdown tables.

#### 29. `src/firebase/config.ts` (Create)
*   **Type / Scope**: Firebase Client
*   **Rationale**: Initializes Firebase App with App Check, Auth, Remote Config, and Firestore.
*   **Proposed Changes**: Export initialized service instances.

#### 30. `src/firebase/app-check.ts` (Create)
*   **Type / Scope**: App Check Module
*   **Rationale**: Configures App Check with debug token support in development and extension contexts.
*   **Proposed Changes**: Initialize App Check Debug Provider.

#### 31. `src/firebase/auth.ts` (Create)
*   **Type / Scope**: Authentication Module
*   **Rationale**: Implements Google Sign-In via `chrome.identity.launchWebAuthFlow` with `indexedDBLocalPersistence`.
*   **Proposed Changes**: Execute OAuth2 web flow, obtain credential, and initialize auth with IndexedDB session persistence.

#### 32. `src/firebase/remote-config.ts` (Create)
*   **Type / Scope**: Remote Config Module
*   **Rationale**: Fetches `routing_config` and caches values in `chrome.storage.local`.
*   **Proposed Changes**: Fetch remote values, apply defaults (`max_local_tokens: 1200`), and sync to local storage.

#### 33. `src/firebase/sync-engine.ts` (Create)
*   **Type / Scope**: Sync Engine Module
*   **Rationale**: Manages differential synchronization between IndexedDB and Cloud Firestore using LWW.
*   **Proposed Changes**: Stream local card mutations to Firestore and pull remote updates.

#### 34. `src/components/Header.tsx` (Create)
*   **Type / Scope**: UI Component
*   **Rationale**: Displays extension branding, active tab title, privacy badging (Local Nano vs Cloud Gemini), and hardware download progress banners.
*   **Proposed Changes**: Render responsive header bar.

#### 35. `src/components/GrillSession.tsx` (Create)
*   **Type / Scope**: UI Component
*   **Rationale**: Renders active Socratic card, target quote context, probe dialogue bubbles, user response input, and "Mark as Understood" button.
*   **Proposed Changes**: Deliver primary Socratic interrogation view.

#### 36. `src/components/DeckReview.tsx` (Create)
*   **Type / Scope**: UI Component
*   **Rationale**: Renders daily flashcard review queue with card flip animations and keyboard grading buttons (1: Again, 2: Hard, 3: Good, 4: Easy).
*   **Proposed Changes**: Enable rapid in-panel active recall sessions.

#### 37. `src/components/ResearchCitations.tsx` (Create)
*   **Type / Scope**: UI Component
*   **Rationale**: Renders the NotebookLM-style research workspace with topic/title query input, citation drawer, and grounded synthesis view with interactive chips.
*   **Proposed Changes**: Implement topic search, trigger Cloud Gemini synthesis, and render clickable citation chips.

#### 38. `src/components/QuoteTriageList.tsx` (Create)
*   **Type / Scope**: UI Component
*   **Rationale**: Displays Top 5 prioritized quotes with density metrics, allowing users to select quotes or trigger a grill session.
*   **Proposed Changes**: Provide visibility into extracted claims and session queue.

#### 39. `src/components/FileDropZone.tsx` (Create)
*   **Type / Scope**: UI Component
*   **Rationale**: Implements drag-and-drop target for local PDF files.
*   **Proposed Changes**: Handle drag-and-drop file ingestion.

#### 40. `tailwind.config.js` (Create)
*   **Type / Scope**: Build Configuration
*   **Rationale**: Configures content paths and color themes for Tailwind CSS compilation.
*   **Proposed Changes**: Export theme extensions for Side Panel dark/light modes.

#### 41. `postcss.config.js` (Create)
*   **Type / Scope**: Build Configuration
*   **Rationale**: Compiles styles through the Tailwind 4 PostCSS adapter, which also handles vendor prefixes.
*   **Proposed Changes**: Export standard PostCSS configuration.

#### 42. `tsconfig.json` (Create)
*   **Type / Scope**: TypeScript Configuration
*   **Rationale**: Configures compiler options (`ES2022`, React JSX, DOM, WebWorker types).
*   **Proposed Changes**: Set strict type checking and path aliases.

#### 43. `vitest.config.ts` (Create)
*   **Type / Scope**: Test Runner Configuration
*   **Rationale**: Configures Vitest with `happy-dom` environment and `@vitest/coverage-v8`.
*   **Proposed Changes**: Define test include patterns, environment globals, and coverage thresholds.

#### 44. `tests/extraction/pdf-column-sorter.test.ts` (Create)
*   **Type / Scope**: Unit Test Suite
*   **Rationale**: Tests spatial bounding-box column sorting against multi-column text coordinate streams.
*   **Proposed Changes**: Assert correct sentence reconstruction on synthetic two-column layouts.

#### 45. `tests/extraction/readability-extractor.test.ts` (Create)
*   **Type / Scope**: Unit Test Suite
*   **Rationale**: Tests DOM article cleaning, LaTeX node preservation, and meta tag extraction.
*   **Proposed Changes**: Assert clean text and metadata extraction against mock HTML fixtures.

#### 46. `tests/ai/hybrid-router.test.ts` (Create)
*   **Type / Scope**: Unit Test Suite
*   **Rationale**: Tests routing decisions across token thresholds, task types, and hardware availability states.
*   **Proposed Changes**: Assert routing to Nano vs Cloud Gemini Flash under various token and readiness conditions.

#### 47. `tests/ai/prompts.test.ts` (Create)
*   **Type / Scope**: Unit Test Suite
*   **Rationale**: Validates Zod response schemas and prompt interpolation logic.
*   **Proposed Changes**: Test schema parsing against valid and malformed JSON model outputs.

#### 48. `tests/session/socratic-fsm.test.ts` (Create)
*   **Type / Scope**: Unit Test Suite
*   **Rationale**: Tests Socratic FSM transitions, 2-probe cap, manual override, and failure card triggering.
*   **Proposed Changes**: Validate state machine invariants across mocked user responses.

#### 49. `tests/storage/sm2.test.ts` (Create)
*   **Type / Scope**: Unit Test Suite
*   **Rationale**: Tests SM-2 mathematical progression, interval updates, mapped 1-4 scale, and Ease Factor clamping.
*   **Proposed Changes**: Assert expected intervals for ratings 1 through 4 across multiple review repetitions.

### Verification Plan

*   **Compilation/Build**: `npm run build` must successfully compile the extension into `dist/` with valid `manifest.json`, bundled `vendor/pdf.worker.mjs`, and zero TypeScript compilation errors (`tsc --noEmit`).
*   **Unit Tests**: `npm test` (via Vitest with `happy-dom`) must pass 100% of tests in `tests/` covering:
    - Column sorting geometry reconstruction (`pdf-column-sorter.test.ts`).
    - Readability DOM and metadata parsing (`readability-extractor.test.ts`).
    - Hybrid routing decision tree logic (`hybrid-router.test.ts`).
    - Prompt Zod schema validation (`prompts.test.ts`).
    - Socratic FSM probe count enforcement and manual override (`socratic-fsm.test.ts`).
    - SM-2 mapped 1-4 interval formulas and boundary clamping (`sm2.test.ts`).
*   **Static Analysis & Linting**: `npm run lint` (via ESLint) must complete with zero warnings or errors.
*   **Test Coverage Requirement**: Minimum 85% branch coverage verified via `npm run test:coverage` (using `@vitest/coverage-v8`) across `src/extraction/`, `src/ai/`, `src/session/`, and `src/storage/`.
*   **E2E/Integration**: Manual loading of unpacked extension in Chrome 139+ with:
    - Side panel opens declaratively on toolbar action click.
    - PDF drag-and-drop extracts text in under 500ms on a 10-page two-column PDF under 2MB.
    - Socratic interrogation with Gemini Nano produces valid 3-state structured JSON output.
    - "Research & Citations" tab queries citations by topic and renders synthesis with interactive citation chips.
    - Anki `.apkg` export downloads successfully with source URL back-links.

--------------------------------------------------------------------------------

*Drafted with EGM*
