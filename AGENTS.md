# Agent Guidelines for "grill"

You are assisting development on **grill**, a local-first Manifest V3 Chrome Extension Side Panel for Socratic paper interrogation and active recall flashcards for the #BuildHybridAI 2026 hackathon.

## Contribution Boundaries & Spec-Driven Development (EGM)

- **Spec-First Engineering**: All feature development must strictly follow an approved technical design document in `docs/designs/` (primary specification: [docs/designs/grill.md](docs/designs/grill.md)). Never implement architectural changes or add dependencies without updating or drafting the design document first.
- **No Autonomous PRs**: You must never automatically open a pull request without explicit human review, testing, and approval.
- **Triage Taxonomy**:
  - `Bug Fix / Minor Patch`: Non-test diff `<= 100` lines and `< 3` core files. No new design doc required, but update existing design if applicable.
  - `Feature / Architectural Change`: Stage 1 is the Design Doc PR adding/updating `docs/designs/<feature>.md` and `docs/designs/SITEMAP.md`. Stage 2 is the Implementation PR implementing the approved specification.
- **Clear Goals vs. Non-Goals**: Maintain strict boundaries to prevent scope creep. Out-of-scope non-goals include full PDF readers, scanned document OCR, paywall circumvention, and multi-user platforms.

## Architecture & Engineering Invariants

1. **Manifest V3 Execution Context**:
   - Background service workers (`src/background/service-worker.ts`) terminate after 30 seconds of inactivity. They must remain completely stateless.
   - All long-lived state machines, PDF parsers, and Socratic evaluation loops must execute directly inside the Side Panel document context (`src/sidepanel/`).
2. **Hybrid Inference via Firebase AI Logic**:
   - Single-quote triage, atomic Socratic interrogation, and failure flashcard generation target on-device Gemini Nano (`window.ai.languageModel` / `LanguageModel.create()`).
   - Multi-quote cross-document synthesis and hardware fallbacks route to Cloud Gemini 3.5 Flash-Lite via Firebase AI Logic.
   - Dynamic token thresholds (`max_local_tokens: 1200`) are fetched from Firebase Remote Config and cached in `chrome.storage.local`.
   - Never bypass capability detection: always check `LanguageModel.availability()` before invoking on-device inference.
3. **Chrome CSP & Dependency Packaging**:
   - Chrome MV3 Content Security Policy (`script-src 'self'`) strictly blocks remote scripts and CDN execution.
   - The `pdfjs-dist` worker must be bundled locally under `vendor/pdf.worker.mjs` and declared in `web_accessible_resources`.
4. **Storage Hierarchy & Quotas**:
   - Do not use `chrome.storage.local` for large text excerpts, glossaries, or flashcard decks (10MB default quota ceiling).
   - Use IndexedDB (`idb`) via `src/storage/db.ts` for all document chunks, cards, and review history.
   - Reserve `chrome.storage.local` strictly for lightweight user settings and Remote Config caches.
5. **Socratic Interrogation & Flashcard Policies**:
   - Socratic interrogation must enforce a strict two-probe ceiling. After two probes without resolution, emit a `missed` verdict and reveal the grounded text explanation.
   - Enforce structured JSON output (`mastered`, `partial_probing`, `missed`) via `responseSchema`.
   - Flashcards are generated strictly on cognitive failure (`missed` verdict) or explicit user manual save.
   - A manual "Mark as Understood" override must always be accessible in the UI.
6. **Spaced Repetition (SM-2) Integrity**:
   - The SM-2 scheduling algorithm must clamp the minimum Ease Factor at `1.3`.
   - Intervals must be calculated using elapsed calendar days, not session counts.
7. **Extraction & Paywall Graceful Degradation**:
   - Always validate the `%PDF-` file signature within the first 5 bytes of a fetched PDF stream.
   - If blocked by 401/403 or an HTML challenge page, fall back silently to active-tab DOM capture and surface the local drag-and-drop zone without throwing unhandled exceptions.
   - Two-column academic papers must be sorted using spatial bounding-box column clustering to prevent interleaved sentences.

## Code & Communication Style

- **Plain Dashes Only**: Never write markdown em-dashes. Always use standard plain dashes (`-`).
- **Plain-English Standard**: Explain technical mechanisms directly. Do not use ungrounded promotional adjectives (e.g., *seamless*, *robust*, *blazingly fast*) or decorative adverbs.
- **No Glazing / Sycophancy**: Do not call ideas "great," "brilliant," or "smart." Lead with edge cases, failure modes, and trade-offs.
- **Link Formatting**: Always link to files using relative paths or Markdown links (`[grill.md](docs/designs/grill.md)`).

## Verification Commands

Before submitting or verifying any work, run the following verification pipeline:

- **Build Check**: `npm run build` (must compile to `dist/` with zero TypeScript errors).
- **Unit Tests**: `npm test` (must pass 100% of Vitest suites in `tests/`).
- **Linting**: `npm run lint` (must pass with zero ESLint errors or warnings).
