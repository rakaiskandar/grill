# grill: Socratic Paper Interrogation and Active Recall Chrome Extension

* **Author:** rakaiskandar
* **Date:** 2026-11-19

## Overview

"grill" is a local-first Manifest V3 Chrome Extension operating inside the Chrome Side Panel for the #BuildHybridAI 2026 hackathon. It extracts and prioritizes claims from research papers, PDFs, and technical documentation, conducts rapid Socratic interrogation sessions (inspired by Matt Pocock's `/grill-me`), and converts verified comprehension gaps into active-recall flashcards.

The extension implements a hybrid inference architecture using Firebase AI Logic:
1. On-device Gemini Nano (via Chrome Built-in AI) handles single-quote triage, atomic Socratic interrogation, and failure flashcard generation locally with zero network latency and complete user privacy.
2. Cloud Gemini 2.5 Flash handles cross-quote synthesis, full-document dependency mapping, and hardware fallback.
3. Firebase Remote Config supplies dynamic token-threshold routing, while Firebase App Check (with debug token support) and Firebase Auth safeguard backend resources and sync local IndexedDB decks to Cloud Firestore.

## Analysis

The review swarm assessed the concept across seven architectural and operational lenses, incorporating concrete technical resolutions for layout reconstruction, domain terminology, and network boundaries:

### 1. UX and Ergonomics (`egm-design`)
- **Reading Flow Preservation:** In-situ extraction avoids multi-step dialogs. Text selection surfaces a floating action chip to start a grill session directly in the side panel.
- **Probe Caps:** Socratic interrogation caps follow-up probes at two turns. If the user does not resolve the claim within two probes, the engine marks the concept as missed, presents the grounded answer from the text, and ends the turn to eliminate interrogation fatigue.
- **Manual Escape Hatch:** Users retain agency with a keyboard-accessible ("Mark as Understood", `Cmd/Ctrl + Enter`) override button to bypass false negatives caused by model phrasing bias.
- **Side Panel Review Deck:** Flashcard reviews execute inside a dedicated "Deck" tab in the side panel using standard spaced-repetition key controls (Space to reveal, 1-4 for SM-2 ratings), supplemented with one-click export to Anki (.apkg/TSV) and Markdown.

### 2. Manifest V3 & Low-Level Mechanics (`egm-codebase-details`)
- **Lifecycle Placement:** MV3 background service workers terminate after 30 seconds of inactivity. PDF parsing, model state machines, and Socratic loops execute within the Side Panel document context, which remains continuously active while open.
- **Bundled Dependencies & CSP Compliance:** Chrome extension Content Security Policy forbids remote script execution. The `pdfjs-dist` worker is bundled locally inside the extension and loaded via `chrome.runtime.getURL('vendor/pdf.worker.mjs')`.
- **Paywall & Anti-Bot Graceful Degradation:** The side panel attempts a credentialed session fetch on the PDF URL and validates the `%PDF-` file signature. If a publisher blocks direct PDF access (returning 401/403 status or an HTML challenge page), the pipeline automatically falls back to DOM article capture on the active page and surfaces the Side Panel's drag-and-drop zone without throwing hard errors.
- **Storage Subsystem:** Chrome `storage.local` has a default quota limit of 10MB. Large paper text chunks and flashcard history reside in IndexedDB, reserving `chrome.storage.local` for lightweight settings and Remote Config caches.

### 3. Cognitive Framing & Privacy Transparency (`egm-zoom-out`)
- **Co-Pilot vs. Chore Trap:** The tool positions itself as an active comprehension accelerator rather than an administrative exam. Top-K triage caps candidate quotes to the top five high-leverage points per document.
- **Privacy Badging:** Because academic preprints often contain unreleased findings, the side panel surfaces explicit routing badges ("Local Nano" in green vs. "Cloud Gemini" in blue) so users know when data leaves their machine.

### 4. Epistemic Limits & Small-Model Behavior (`egm-comprehension`)
- **Document Glossary Guardrail:** During ingestion, a lightweight document-wide glossary of defined acronyms, variables, and symbols is extracted. When a 150-300 word excerpt is grilled, only matching glossary entries are injected alongside the quote context.
- **Out-of-Excerpt Clarification Instructions:** System prompts explicitly instruct Nano to evaluate strictly against the context and glossary. If the user invokes valid terminology or notation from outside the immediate excerpt, Nano issues a targeted clarification probe (`partial_probing`) rather than defaulting to a `missed` classification.
- **Inverted Question Formulation:** Failure-generated flashcards avoid trivial factoids. They frame the front as a structural mechanism or trade-off question and the back as the direct grounded explanation from the text.

### 5. Layout Handling & Integration Readiness (`egm-implementation-readiness`)
- **Spatial Bounding-Box Sorting:** The text extraction engine applies column-gutter detection and top-to-bottom bounding-box sorting to PDF text streams. Two-column academic papers are reconstructed into logical reading order before chunking, glossary extraction, or quote scoring.
- **LaTeX Preservation:** HTML versions of papers (arXiv HTML, ScienceDirect web) are prioritized over raw PDFs, using DOM selectors to preserve raw LaTeX equations.
- **App Check and Test Stubs:** Development builds utilize App Check debug tokens. A clean interface abstraction (`ModelClient`) decouples Chrome Built-in AI from Cloud Gemini, enabling automated unit testing without on-device model dependencies.

### 6. System Integrity & State Synchronization (`egm-structural`)
- **Source of Truth:** IndexedDB remains the local authority. Sync to Cloud Firestore runs opportunistically when authenticated. Card changes use Last-Write-Wins (LWW) resolution, while review logs use append-only event logs to avoid SM-2 scheduling corruption.
- **Hardware Availability State Engine:** Model availability is tracked as an explicit finite state machine (`UNCHECKED -> CHECKING -> [AVAILABLE | DOWNLOADING | UNAVAILABLE]`). When downloading, background progress displays in the UI while queries temporarily route to Cloud Gemini Flash.

### 7. Inventive Contradictions & TRIZ Transforms (`egm-inventive-catalyst`)
- **Contradiction 1 (Interrogation Rigor vs. Reading Friction):** Resolved via TRIZ Principle 10 (Prior Action) and Principle 15 (Dynamism). Background triage pre-scores claims on upcoming sections, and probe depth adapts dynamically based on vocabulary match.
- **Contradiction 2 (Edge Model Size vs. Technical Depth):** Resolved via TRIZ Principle 2 (Separation) and Principle 24 (Intermediary). Nano extracts claims and runs initial verification against a structured keyword rubric and injected glossary; deep conceptual deadlocks route to Cloud Gemini 2.5.
- **Contradiction 3 (Local-First Resilience vs. Multi-Device Sync):** Resolved via TRIZ Principle 22 (Convert Harm to Good). Cloud Firestore functions strictly as a replication bus; local operations are completely decoupled from network reachability.
- **Ideal Final Result (IFR):** The reading material challenges and verifies reader comprehension in real time without cognitive friction, isolating core breakthroughs and filing persistent memory gaps with zero manual card creation.

## Goals vs. Non-Goals

* **In-Scope Goals:**
  - Manifest V3 Chrome Extension with a responsive Side Panel UI.
  - Three-tier extraction pipeline: DOM scraping, remote PDF streaming via bundled `pdfjs-dist`, and local drag-and-drop PDF ingestion.
  - Two-column spatial bounding-box sorting and LaTeX equation preservation.
  - Document-wide glossary extraction with targeted context injection.
  - Credentialed PDF fetching with `%PDF-` signature verification and graceful fallback to DOM capture and drag-and-drop.
  - Local Socratic interrogation loop powered by on-device Gemini Nano with three-state structured JSON output (`mastered`, `partial_probing`, `missed`) and a two-probe hard cap.
  - Manual "Mark as Understood" override.
  - Failure-only flashcard generation stored in local IndexedDB with SM-2 spaced repetition metadata.
  - In-panel daily review deck and one-click export to Anki (.apkg/TSV) and Markdown.
  - Dynamic routing via Firebase Remote Config, with fallback to Cloud Gemini 2.5 Flash via Firebase AI Logic.
  - App Check with debug token support and optional Google Auth via `chrome.identity.launchWebAuthFlow` for Firestore deck sync.

* **Out-of-Scope Non-Goals:**
  - Full in-browser PDF rendering and annotation suite (e.g., competing with Acrobat or Zotero readers).
  - Automated OCR on scanned image-only PDFs (users must use text-encoded PDFs or HTML).
  - Autonomous web scraping of paywalled journals behind bot-detection gates.
  - Multi-user collaborative live interrogation sessions.

## Alternatives Weighed

* **Background Service Worker State Machine vs. Side Panel Execution:**
  - Rejected by author: MV3 terminates service workers after 30 seconds of inactivity, which would interrupt active Socratic sessions and PDF stream parsing.
* **Remote CDN PDF.js Worker vs. Bundled Worker:**
  - Rejected by author: Chrome MV3 Content Security Policy strictly blocks external script execution.
* **All-Claim Flashcard Generation vs. Failure-Only Generation:**
  - Rejected by author: Generating flashcards for all claims clutters review decks with trivial concepts. Generating cards strictly on `missed` states ensures decks only contain verified cognitive gaps.
* **Cloud-Only Architecture vs. Hybrid Local-First:**
  - Rejected by author: On-device Gemini Nano provides zero-cost, offline-capable, and private extraction for basic reading workflows without network roundtrips.
* **chrome.storage.local vs. IndexedDB:**
  - Rejected by author: `chrome.storage.local` has a 10MB quota ceiling; IndexedDB handles large text excerpts and binary export assets without storage quota errors.
* **Naive Text Stream Extraction vs. Spatial Bounding-Box Sorting:**
  - Rejected by author: Naive text concatenation interleaves text across two-column academic layouts, producing scrambled sentences.
* **Global Context Prompting vs. Dynamic Glossary Injection:**
  - Rejected by author: Passing entire papers to Nano exceeds the 1200-token local constraint; dynamic glossary injection resolves domain acronyms while staying within the local budget.

## Key Decisions & Staging for Next Steps

1. **Extraction Pipeline (`src/extraction/`):** Implement spatial bounding-box text sorting, credentialed PDF fetching with `%PDF-` verification, and regex/NLP glossary extraction.
2. **AI Inference & Routing (`src/ai/`):** Implement `ModelClient` interface wrapping `window.ai.languageModel` and Firebase Cloud Gemini 2.5 Flash with Remote Config threshold evaluation.
3. **Socratic Session Engine (`src/session/`):** Build the three-state finite state machine with a two-probe ceiling, glossary injection, and manual override.
4. **Storage & Spaced Repetition (`src/storage/`):** Configure IndexedDB schema for cards, decks, and review logs with SM-2 scheduling and Anki/Markdown exporters.
5. **Security & Sync (`src/firebase/`):** Configure Firebase App Check with debug provider, optional Google Auth via `chrome.identity.launchWebAuthFlow`, and Firestore LWW deck sync.
