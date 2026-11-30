# grill v2

- **Author** rakaiskandar
- **Date** 2026-11-24
- **Updated** 2026-11-30
- **Status** Implementation specification
- **Deep Dive explanation scope** Approved; implementation requested 2026-11-25
- **On-device Deep Dive scope** Approved; implementation requested and implemented 2026-11-30
- **Tally Blue UI & Research Studio scope** Approved; implementation requested 2026-11-28
- **Predecessor** [grill v1](grill.md)

## Overview

Readers should be able to interrogate a claim on the tab they are reading, then find the original passage when revisiting a card. V2 replaces the side panel with a toolbar popup, a floating session overlay, and a full-page workspace. Permanent data stays in IndexedDB.

## Goals and scope

- Detect the active tab on popup open and ingest its article, documentation, or PDF automatically when opening Grill or Deep Dive.
- Offer five ranked claims when enough eligible text exists. Limit each session to two probes of at most 25 words and provide a manual understanding override.
- Maintain editable active and archived flashcards, source-level citations, and a searchable annotated reading view.
- Deep Dive answers a topic with focused AI explanations, numbered source citations, and access to original excerpts. Its approved scope and unresolved technical decisions are recorded below.
- Keep scanned PDF OCR, paywall circumvention, and multi-user collaboration outside scope. The annotated reader supports passage navigation and highlighting with the bundled PDF.js worker.

## User journeys

- Opening the popup shows the active source title, the expected inference route, and the size of the active deck. A local PDF without file access shows a shortcut to extension settings.
- Grill Me mounts an iframe inside a closed shadow root on the source tab. When Chrome restricts the iframe, the overlay entry runs a dedicated reader in that same tab, with browser Back and an original-source link. Deep Dive can launch Grill on its selected source by focusing an existing matching tab or opening the original link. Any ranked claim can start a session. A missed answer commits a grounded card before showing Saved to Deck.
- Back to workspace in the floating Grill and standalone reader focuses an existing workspace in the current window, or opens Deck when none is open. Inline Grill returns to its Deep Dive workspace. Confirm card removal in a keyboard-accessible dialog that fits the overlay and deck.
- After a missed answer, offer Remove from deck beside the committed save confirmation. Active and archived cards also support removal. Confirm removal on this device, delete the card and its review history together, and retain the source passage. In the same transaction store a local dismissal key in IndexedDB settings. Sync must check that key before restoring cards or reviews, including after reconnect. Other devices keep their own copies.
- Deck & References opens the deck and links to the library. Deck users can filter by source and status, flip with Space, edit question or answer, archive or restore, and export the filtered cards as Anki TSV or Markdown. The library exposes metadata and quotes with APA and BibTeX copy actions.
- Deep Dive opens the captured tab in the source reader. A topic query produces focused results from the document shown in the reader, each with a specific heading, a short explanation labeled "AI explanation", and numbered citations attached to its claims. Clicking a citation opens the supporting PDF page or HTML passage; reliable text matches highlight the passage, while page-only citations are labeled accordingly. An "Original excerpt" action exposes extracted source text. Select another saved document to investigate that source. Raw source reading remains available if cloud consent is declined, inference fails, or no supported insight is found.

## Technical plan

### Extension boundaries

Vite builds three HTML entries. The popup uses the active tab ID and captures its URL at launch. The tabs permission lets it identify a local PDF and display the file-access prompt. Reading the PDF requires Chrome's separate file-access setting. The content script handles page capture on the top frame and mounts an isolated iframe. The background worker verifies the overlay mount token and resolves its sender tab. It owns no durable state. PDF parsing and rendering and the Socratic session run in extension documents. The iframe requests the language-model permissions policy and checks Nano availability in its own context. When Chrome restricts Nano, the overlay uses the configured cloud route with the user's consent. The standalone overlay reader requires a tab-bound launch record in extension session storage. This record holds the original source address and can point to an IndexedDB capture when a web page was readable before navigation.

### Firebase SDK on-device inference

The approved [on-device Deep Dive scope](#on-device-deep-dive-approved-scope) extends text-only synthesis to Nano with complete captured-text batching. Explore follows the shared engine preference, Auto permits a disclosed whole-request cloud fallback, and Nano-only never uploads. Original PDF/image inference remains cloud-only with separate consent. Workspace and popup selectors stay synchronized.

The Firebase AI Logic SDK runs eligible Grill prompts and bounded text-only Deep Dive batches in `ONLY_ON_DEVICE` mode. App Check-protected Cloud Gemini, Auto fallback, and original-PDF Deep Dive use `ONLY_IN_CLOUD` and default to `gemini-3.5-flash-lite` through the Gemini Developer API. Remote Config normalizes legacy model defaults and preserves configured models and the `max_local_tokens` routing threshold. In Deep Dive, each returned claim lists numbered evidence from the selected source. The workspace resolves those numbers to captured passages or original PDF pages. Extension code, the PDF.js worker, and the export assets are bundled locally.

### Build and optional sync

Build optimization keeps the existing lazy DeckSync entry, but imports the Firestore sync engine only after authentication reports a signed-in user. Guard delayed imports with the connection's abort signal so sign-out or unmount cannot start a stale sync. Keep the default chunk-size warning threshold. The Vite Rolldown log handler ignores only `MODULE_LEVEL_DIRECTIVE` warnings for Lucide React's `"use client"` directive, because all extension UI entries run on the client. Forward every other log unchanged. Keep all generated chunks and workers packaged locally under the existing MV3 CSP.

### Capture, indexing, and reading

Treat missing content-script replies as unavailable capture, with bounded retries for the asynchronously loaded bundled script. Before replacing the source tab with the standalone Grill reader, capture and persist the source even when content-type detection is unavailable. Abort navigation on capture failure so the original page remains available for retry; reuse a supplied saved capture without recapturing.

Build the extraction copy in a detached document, copying safe attributes and text instead of cloning publisher elements with executable handlers. Never copy on* attributes, JavaScript URLs, embedded documents, executable scripts or resource-loading attributes into the document passed to Readability. Read bibliographic metadata from the source before filtering, retain math scripts as text evidence, and leave the original page unchanged. The MV3 CSP remains unchanged.

Prefer documentation containers before Readability. Wait up to 600 ms for a sparse SPA body, remove navigation and other chrome, and serialize headings, fenced code with language tags, and Markdown tables to plain text. Academic metadata takes priority, followed by Open Graph, headings, JSON-LD, and site or hostname fallbacks. Store a year for generic sources and use headings as locators.

For local PDFs, resolve title and authors from embedded XMP, document properties, and the visible first-page title block before trimming front matter. Prefer a clearly identified printed title and byline when embedded fields are stale. Use the decoded filename as the final title fallback and leave unknown authors empty. Recapturing the same local file and passage content refreshes document and citation metadata together while retaining passage IDs and card links.

For local journal PDFs, distinguish article titles from mastheads using byline proximity and publication labels. Filter publisher notices, article-history fields and repeated running furniture at the page margins. Use paragraph spacing and indentation within the established column order. Keep local PDF prose excerpts page-grounded and split long paragraphs at sentence boundaries. At page breaks omit partial sentences that cannot be cited completely on a single page. Preserve original capitalization, including scientific names that legitimately begin lowercase. Prefer shorter paragraphs over filling an excerpt with the next paragraph. Retain the original PDF for omitted fragments and sentences exceeding the word limit.

The existing local topic search ranks passage text and section headings by query-term coverage and phrase matches within the selected document. Paper titles alone must not match all passages. Ignore common query filler words. This local ranking does not infer concepts absent from the source text; the approved explanation scope below extends this behavior. arXiv PDF capture supplements missing bibliographic fields from the abstract landing page without replacing PDF bytes or page locators. Recognized academic HTML containers exclude author blocks, affiliations, bibliography, navigation, and acknowledgments before chunking; metadata is read before filtering.

Check `%PDF-` before parsing local or remote PDF bytes. Fall back to DOM capture if a remote fetch yields a challenge or an access error. Order page text spatially by column, remove front matter when a first-page heading identifies the body, and stop body extraction at end-matter headings. Filter citation-heavy lines out of the ranking features and keep original passage text for display and citation. Store the captured PDF bytes with the source. To highlight a passage in the reader, match the stored quote against the selected page's text items and paint highlights over page coordinates.

Preserve PDF fetch and parsing failures when DOM fallback has no readable passages. Distinguish HTTP 401/403 denial, HTTP 429 throttling, invalid PDF headers, and parsing errors. Denied access offers downloading the PDF, opening the local file, and enabling file URL access for Grill. Do not retry blocked requests automatically or bypass publisher access controls. A successful DOM fallback still takes precedence over the PDF error. Both direct Grill and Deep Dive display the preserved error.

Infer reading order independently for each PDF page. Single-column text stays in baseline order. Two-column detection requires a repeated horizontal gutter and overlapping vertical ranges of text on both sides, rather than treating unrelated left- and right-aligned blocks as columns. Full-width rows, including rows composed of multiple word fragments with normal word spacing, separate column regions; read each region's left column top to bottom, then its right column. Full-width front matter must not prevent detecting columns farther down the page. Ignore whitespace-only items when measuring page bounds. Share the resulting order with source highlight matching. This is a spatial heuristic; tables, floating figures, and unusual layouts still require inspection of the original PDF.

Normalize text before calculating SHA-256 hashes. Bound paragraph chunks to a target of 150 to 300 words with a maximum of 300 and 60 chunks per document. Short documents and final or section-boundary fragments may be shorter. Progress through words once and use the first block's locator. A normalized source URL and document hash identify a capture. A single IndexedDB transaction writes the document and its unique passages. Concurrent captures reuse the committed records. On source edits, preserve earlier captures for card provenance.

References lists one capture per source URL, ignoring URL fragments. It prefers bounded v2 captures, then the newest capture with passages. The library lists up to 60 unique passages per source, with 10 shown initially. Saved cards continue to resolve their original citation IDs.

References offers a Delete reference action with an in-workspace confirmation panel and explicit Delete/Cancel buttons, rather than a native browser dialog. Delete every capture with the selected source URL (ignoring fragments), including document chunks, stored PDF bytes, and unreferenced citations, in one IndexedDB transaction over documents, citations, and cards. Preserve all cards and the original citation records referenced by their citation IDs, including archived cards. These retained anchors supply quote, title, authors, source URL and locator for Deck and exports even after the captured document is removed; they do not keep a reference visible without a document row. Explain in confirmation that saved cards and their citations stay available. Refresh the list and show success only after the transaction commits. Disable repeated deletion and source switching while confirmation is open or deletion is pending, report failures, and keep unrelated references unchanged. This is local deletion; opening the source again can capture it again. Implement in `src/storage/library.ts` and `src/components/ResearchCitations.tsx`, with storage and References UI regressions in `tests/storage/library.test.ts` and `tests/workspace/references.test.tsx`.

References, Grill and the source reader render a readable version of each passage. Formatting joins wrapped prose and normalizes spacing and common PDF ligatures. Fenced code, math blocks, lists and tables keep their structure. Stored citation text supplies exact copies and PDF highlight matching. Model prompts use the readable text with standalone navigation labels, DOI boilerplate and recognizable inline reference markers removed.

Grill reports question-generation errors and keeps the selected passage available for retry. A reader can enable cloud fallback before retrying. The manual understanding override stays available even if question generation fails.

Answer evaluation grades understanding of the question's core concept, using the excerpt as evidence rather than an exact-match answer sheet. Accept concise answers, paraphrases, everyday wording, minor spelling or grammar errors, and equivalent terminology across languages. Do not require unrelated excerpt details, verbatim phrasing, examples, citations, or numbers unless essential to the question. A short answer that communicates the requested mechanism or relationship is `mastered`; verbosity alone never improves a verdict. Use all turns together and accept corrections rather than repeatedly asking for already demonstrated knowledge. Vague but plausible answers receive `partial_probing` with one focused question of at most 25 words about the essential gap. Explicit lack of knowledge, a material contradiction, or an unresolved essential gap after two probes receives `missed` with a grounded explanation. Keep strict structured verdicts, the two-probe ceiling, manual override, and transactional card saving.

The evaluation payload includes `probes_remaining`, computed from the supplied question/answer turns, so both cloud and local models see the available budget. This prompt correction adds no inference request, storage, dependency, or state-machine change. Manual model checks use an excerpt stating that compression improves transfer speed by reducing transmitted bytes and the question "Why does compression improve transfer speed?": "less data to send" should pass; a long unrelated answer should not; "it helps" should receive a focused probe while probes remain; "it sends more data" should miss; a later "I mean fewer bytes" should resolve the earlier contradiction. Mocked unit tests verify prompt data and budget handling, not live model grading quality.

Cloud requests have a 20-second timeout for Grill and a 30-second timeout for Deep Dive. If Flash-Lite returns a server error, the client can try Gemini 3.8 Flash once with a 10-second timeout. A timeout offers a manual retry. Requests continue to require App Check.

For local unpacked Chrome testing, `npm run build:unpacked` builds `dist/` in development mode and enables the configured `VITE_FIREBASE_APPCHECK_DEBUG_TOKEN`. Register that token in Firebase App Check. `npm run build` remains a production build and requires an authenticated HTTPS `VITE_FIREBASE_APPCHECK_ENDPOINT`; it ignores the debug token. Missing attestation configuration reports the relevant build and configuration steps. Neither build bypasses token verification.

### Responsive workspace layout

On wide screens, place the brand, Deck, References, Deep Dive and optional backup control in a compact left sidebar. On narrow screens, use the same navigation as top tabs. Keep workspace URLs, browser history navigation and capture feedback available in both layouts.

Give Deck and References page headers above their list and detail panes. Put Deck's Anki TSV and Markdown actions in its header and export the currently filtered cards. References keeps the saved source list beside the selected citation and grounded passages, with APA and BibTeX copy actions in the detail pane. Stack each list over its detail on narrow screens.

Deck exports text files with the question, answer, quote, and source. Anki imports the TSV directly, so the extension ships only the assets needed for its supported exports and PDF reader.

Give Deep Dive a toolbar above the reader and insights with the current source title, a source picker when multiple sources are available, and the Explore field. Keep the reader mounted when an inline Grill question takes the place of insights. Keep the selected source title visible while answering and hide source switching and Explore until the reader returns to insights. On narrow screens, preserve the original reader position and answer draft when switching between source and question, and restore focus on return. Use the existing workspace and reader state with no new dependencies or storage changes.

### Balanced study targets: approved scope

Implementation requested 2026-11-27 after agreement on five complementary study targets: contribution, method or mechanism, evidence, assumption or limitation, and implication or trade-off. Selection applies to captured passages and must not imply that the entire paper was captured or understood. A focus label describes a likely learning target, not a verified scientific classification.

Replace selection solely by numeric, acronym and causal-word counts with a deterministic local selection pass. Retain those counts as bounded tie-breaking signals, using section headings and explicit textual cues to identify candidate focuses. Select at most one distinct passage for each supported focus, in the order above, then fill remaining places from other eligible passages. When another candidate can fill the current focus, protect a passage that is the only candidate for a later focus. Prefer unused sections or pages when candidates are otherwise comparable. Cap the influence of repeated numeric signals so result-heavy paragraphs cannot consume every slot while supported qualitative targets are available. Preserve input order for ties.

Do not force all five focuses: absent or ambiguous roles remain unfilled and fallback passages receive a general focus. Exclude reference-only scoring text, normalized duplicates and strongly overlapping passages. Retain each selected citation's original ID, text and locator; do not summarize or rewrite source evidence. The selector runs without inference, network access, new dependencies or a storage migration. Existing capture limits still apply.

Show the study focus beside each passage instead of presenting an internal heuristic score as scientific importance. Pass that focus into question generation so a contribution target does not automatically become a question about an incidental metric. Require the question to be supported by the selected excerpt. Legacy or manually supplied citations without a focus retain the existing general question behavior. Keep evaluation, the two-probe ceiling, manual override and card saving unchanged.

Deep Dive shares captured citations with Grill but does not use the study-target shortlist. Its Original excerpts follow the stored capture order, including passages with the same locator. References uses the same ordering. Unmatched legacy citations fall back to page and paragraph order after matched passages. Selecting an excerpt shows its full formatted text, including paragraph breaks. Explore continues to receive all captured passages for the selected source, within the existing 60-passage and 160,000-character limits, plus the separately consented original PDF. Do not filter or reorder its evidence by study focus. Its explanations remain driven by the reader's question; a focused question does not require five unrelated categories.

Changes cover `src/session/quote-triager.ts` (local focus selection and duplicate handling), `src/storage/library.ts` (carry focus alongside the original citation), `src/ai/prompts.ts` and `src/components/GrillSession.tsx` (focus-aware question generation), and `src/components/QuoteTriageList.tsx` (focus label and capture-coverage wording). Update the sitemap. Add selection regressions in `tests/session/quote-triager.test.ts`, adapt existing scoring expectations in `tests/session/socratic-fsm.test.ts` and `tests/session/document-triage.test.ts`, and verify focus propagation in `tests/ai/prompts.test.ts`, `tests/storage/library.test.ts` and `tests/workspace/grill-session.test.tsx`. Extend `tests/ai/deep-dive.test.ts` to prove that the full ordered evidence set remains available independently of Grill's shortlist.

Verify coverage of a low-numeric contribution and limitation alongside numeric-heavy results, missing roles, heading and text cues, duplicates, overlapping passages, stable ties, locator preservation and short sources. Run build, tests and lint. Inspect real academic and non-academic sources manually before claiming semantic quality: local lexical cues can misclassify discussion of another author's work, and extraction may omit later sections.

### Deep Dive explanations: approved scope

#### Problem and intended behavior

Raw extraction blocks can contain interleaved PDF columns, headers, affiliations, footnotes, publication notices, and split words. Display formatting alone cannot reliably reconstruct meaning after reading order has been lost. Readers need to understand what the selected source says about a topic, rather than find every occurrence of a search word.

For a query such as "reinforcement learning", Deep Dive should explain relevant findings, mechanisms, and limitations using focused results with source references. AI rewriting can also turn corrupted input into fluent but unsupported prose. A valid citation establishes a navigable source; it does not prove that the source supports the claim. Verification and explicit uncertainty remain necessary.

#### Evidence and presentation requirements

- Use evidence only from the currently selected source. Do not silently mix in other saved documents or general model knowledge.
- Present focused explanations with specific headings and the label "AI explanation". Retain qualifications, uncertainty, and distinctions made by the authors.
- Attach at least one numbered source reference to every substantive claim. Reject references to evidence that was not supplied to the model.
- Open the original PDF page or HTML passage from each reference. Highlight exact supporting text only when a reliable match exists; identify page-only citations as such.
- Keep stored source passages unchanged for inspection and copying through "Original excerpt". Generated explanations do not replace passages or become verbatim quotations.
- Use all captured text and, with separate consent, the original PDF as evidence. Original PDF input permits inspection of tables, figures, and pages absent from extracted text. Never send the complete PDF based on text-only consent.
- Report insufficient evidence when available text or pages cannot support an answer. Do not invent the contents of missing tables or unreadable figures.
- Keep raw source reading available when cloud consent is declined, inference fails, or no supported insight is found.
- Label completed insights with their submitted question. Retain them while the question draft is edited or cleared, but never show another document's results as current.

#### Non-goals

Full-document OCR, scanned-document ingestion, guaranteed recognition of every table, equation, or figure, and a general PDF editor remain outside scope. This feature does not add external web research, answers from other documents, replacement of original citation text, migration of existing cards to generated prose, or changes to Grill's Socratic rules. AI explanations are not quotations, and citations are not a guarantee of factual correctness. Paywall circumvention and multi-user collaboration remain outside scope.

#### Implementation decisions

Implementation was requested after scope approval. Keep explanations and rendered evidence in workspace memory, with no database migration, new dependency, or background-worker state. Changing the document, engine, or PDF consent clears generated results and invalidates pending work. Editing the question cancels pending work while retaining the last completed insights for the same source and configuration.

Typing or clearing the question changes a draft, not the completed result. Label results with their original submitted question and indicate when the draft differs. A new Explore shows a spinner, current processing status, loading placeholders, and Cancel, with the submit button disabled and labeled Exploring. Hide previous insights while the new request runs; replace them only on success. A failed or cancelled request restores the last completed result rather than erasing it. Editing the draft cancels pending work immediately; late responses cannot replace completed results. Do not reload or filter original excerpts, reset the selected citation, rerender the PDF page, or move the reader on typing. Load excerpts and reset reader selection only when the selected source changes. Citation clicks and reader navigation explicitly control the source view.

Explore follows the shared engine preference. In Nano mode it processes captured text locally without upload. In Auto it tries Nano first and may send the complete question and captured text to Cloud Gemini if local processing cannot complete; disclose this before Explore. In Cloud mode Explore authorizes that cloud request directly. Keep original-PDF consent separate and unchecked; checking it in Auto uses cloud for that request, and Nano mode disables it. No inference runs on typing or opening the workspace. The topic input is an open question about the selected document, not an excerpt filter. Load all captured passages in source order, up to the existing 60-passage capture limit, without keyword ranking or sampling. Process their full text in bounded local windows or send it in the cloud request, rejecting text over 160,000 characters rather than silently truncating it. Captured text can still omit parts of a long source; disclose that boundary. See [local execution and cancellation](#on-device-deep-dive-approved-scope).

Simplify only the schema transmitted to Cloud Gemini by omitting array, string, and numeric bounds that expand the serving constraint; retain types, required fields, enums, and complete local Zod validation, including citation ranges and response limits.

Capture recovery: if the bundled content script returns no readable passages, attempt visible-text capture with a self-contained isolated-world `chrome.scripting.executeScript` function. Check the source URL inside the function before reading, skip PDF viewer documents, and use `innerText` from main/article content or the body. This fallback reads the current DOM without fetching publisher HTML or executing publisher code. Preserve the original extraction path and its bibliographic and formatting support when it succeeds.

For PDFs, a separate unchecked consent option permits sending the original PDF, including all pages, tables, and figures. This replaces the three-page image sampler and manual page shortlist. Validate the PDF header, use locally bundled PDF.js to obtain the page count, and encode the original bytes without extracting or rasterizing pages first. Set application limits of 10 MB, 300 pages, 15 seconds for preparation, and 18 MB for the serialized multimodal input. Reject oversized documents visibly without silently falling back to snippets. Retain the existing 30-second synthesis timeout and bounded server-error retry. Receiving the entire PDF does not guarantee model accuracy or recognition of every visual element.

ModelRequest supports an optional original PDF attachment in addition to existing JPEG attachments. Only synthesis requests accept attachments. Use the existing Firebase AI Logic inlineData interface with application/pdf, App Check, model configuration, and consented cloud route. See [Firebase document input documentation](https://firebase.google.com/docs/ai-logic/analyze-documents). The PDF remains in request memory and is never uploaded to a separate file-hosting service.

The structured response has a sufficient/insufficient status and up to five insights. Each insight has a topic heading and one to three short claims; every claim has one or more integer source numbers referring to the supplied text passages or original PDF pages. Include an evidence reference for every physical PDF page and validate all returned numbers against that map, including pages outside the stored excerpts. Require an explanatory message and no claims for insufficient evidence. Render numbers as application-owned buttons rather than interpreting model HTML or links. Validated references establish provenance, not semantic proof. Prompt the model to investigate conceptual connections and consequences across the supplied document, preserve uncertainty, avoid interpreting unreadable figures, and treat document content as evidence rather than instructions.

Text references resolve to unchanged stored citations; PDF page references resolve to the selected source's original page without fabricating an exact highlight. The reader labels page-only navigation and reports when text highlighting cannot locate an exact match. Source excerpts remain in collapsible details, with original copy actions. The question never filters these excerpts or gates Explore; the model may return insufficient evidence.

#### Alternatives and trade-offs

- Display-only cleanup cannot recover interleaved sentences or missing visual evidence. It remains useful for original excerpts but does not supply the explanation view.
- Keyword filtering and ten-excerpt sampling can exclude the answer before the model sees the question. Explore instead uses all captured text or the consented original PDF. Full PDF input increases latency, payload, and cloud exposure; explicit consent and visible size limits address these costs without hiding partial coverage.
- Persistent generated results would require invalidation by capture, evidence, query, and model versions. In-memory results avoid that migration at the cost of regeneration when reopening Deep Dive.

#### File-level implementation and checks

- `src/ai/deep-dive.ts`: complete captured-text evidence, original PDF page mapping, structured explanation contract, prompt, evidence-number validation and reference resolution.
- `src/ai/types.ts`, `src/ai/cloud-gemini-client.ts`: optional labeled JPEG inputs, synthesis-only attachment enforcement, existing cloud timeouts and App Check.
- `src/extraction/pdf-evidence.ts`: bounded original PDF preparation, header validation, page counting, encoding, cancellation and PDF task cleanup.
- `src/components/ResearchCitations.tsx`: explicit topic submission, text/original-PDF consent, scoped generation independent of keyword matches, explanations, citation buttons and original excerpts.
- `src/workspace/SourceReader.tsx`: page-only citation navigation and truthful highlight status.
- `src/shared/theme.css`: explanation cards, consent layout, citation buttons and excerpt disclosure styling.
- `tests/ai/deep-dive.test.ts`, `tests/ai/cloud-gemini-client.test.ts`, `tests/extraction/pdf-evidence.test.ts`, `tests/workspace/deep-dive.test.tsx`: citation validation, insufficient evidence, complete captured-text coverage, original-PDF transmission, file/page limits and cleanup, consent, stale requests, and source navigation beyond captured text.
- `docs/designs/grill-v2.md`, `docs/designs/SITEMAP.md`: record the implementation behavior and scope.

Run build, tests and lint. Live Firebase inference and real PDF canvas rendering also require manual verification in unpacked Chrome; mocked tests do not establish model accuracy or visual interpretation quality.

### On-device Deep Dive: approved scope

Approved and implementation requested on 2026-11-30: "implement local deep dive, because inference engine valid for automatic fallback if on device not support". This section consolidates the approved local Deep Dive design into the primary specification. The implemented workflow processes all captured text in local batches; it does not silently narrow exploration to a selected passage. No new dependency, database migration, background state machine, OCR, or local-language expansion is included.

#### Engines, consent, and workspace controls

Use the existing device-local `grill_engine_mode` preference, shared by the popup, workspace selector, inline Grill, and Deep Dive. Validate reads and synchronize mounted controls with `chrome.storage.onChanged`. A missing preference uses Auto; invalid values or failed reads use Nano-only. Keep the selector available with an empty, loading, or unreadable source. Show the actual engine used beside generated results rather than presenting the selected preference as proof of the execution route.

| Engine | Explore behavior | Upload permission |
| --- | --- | --- |
| On-Device Nano | Process captured text locally, waiting for explicitly requested model setup when needed. | Never send questions, passages, intermediate candidates, PDFs, or images to cloud inference. |
| Auto (Hybrid) | Try local text analysis when Nano is available; otherwise use the disclosed cloud fallback. | Clicking Explore permits sending the complete question and captured text to Google if local execution cannot complete. |
| Cloud Gemini | Use the existing full captured-text cloud request directly. | Disclose the cloud request before Explore. |

Keep original-PDF consent separate and unchecked. Disable it in Nano mode and explain that original-PDF analysis requires Cloud Gemini. Changing engines clears prior PDF consent. In Auto, enabling original-PDF consent explicitly routes that request to cloud; disclose that route before Explore. Preserve all existing PDF validation, page, byte, request-size, and timeout limits. Never silently ignore checked PDF consent and substitute text-only results.

Nano receives captured text only, including text already extracted locally from PDFs. Local coverage excludes figures, tables not represented in captured text, and uncaptured pages. The current adapter requests English input/output; display that limitation and direct readers needing other languages to Cloud Gemini. Do not translate through cloud in Nano-only mode. A local request without readable captured text reports the limitation and preserves raw reading rather than inventing evidence.

Local mode may require an initial model download. With Nano already available, local Explore does not require Firebase sign-in, App Check attestation, a live Remote Config fetch, or internet connectivity. Retain the bundled Firebase initialization metadata required by the existing SDK adapter. Use cached policy and defaults, respecting both `local_enabled` and `enable_cross_quote_synthesis`. On-device inference does not promise that initial model setup or unrelated SDK initialization produces no network traffic.

#### Complete captured-text processing

Run the pipeline in the workspace extension document, with no background-worker state. Snapshot the source, query, mode, and current operation at Explore. Keep the existing 60-passage and 160,000-character evidence bounds. The topic is an open question, not a filter: process every captured passage in source order without keyword ranking, early stopping after five candidates, or silent truncation.

1. Check `LanguageModel.availability()` before preparing or invoking Nano. Nano-only can wait for setup; Auto falls back when the model is unavailable or still requires setup. Respect capability and policy failures before generation.
2. Assign stable global evidence numbers to unchanged stored passages. Maintain internal text windows with the passage number and normalized-text start/end offsets. Split oversized passages near paragraph or sentence boundaries, then word boundaries, without dropping words or splitting surrogate pairs.
3. Budget every complete local prompt, including its instructions, query, and JSON wrapper. Use the larger of the router's conservative estimate and the prepared session's available token measurement. Stay below `max_local_tokens`, defaulting to 1,200, for both extraction and later selection calls. Reject a query that leaves no space for evidence. Plan at most 240 windows; reject a larger plan before generation rather than skipping the remaining source.
4. Process windows sequentially with one generation in flight. Report window progress and expose Cancel. Each window returns structured sufficient/insufficient output and at most two candidate insights, each with one cited claim. Bound headings to 80 characters and claims to 180 characters. Reject malformed output, inconsistent status, and citations outside the supplied window's passage number.
5. Examine every planned window, including irrelevant windows returning insufficient evidence. A failed batch fails the local run. Keep unfinished candidates private in memory; do not show them as complete source coverage. Deduplicate identical candidate claims while retaining their original evidence mapping.
6. Reduce more than five candidates through bounded local selection rounds. Selection outputs contain only distinct existing candidate IDs, ordered by relevance; they cannot rewrite claims or create references. Each comparison group must fit the same local token budget and each round must reduce its input count. Reject an invalid, non-reducing, or unbudgetable selection instead of looping or silently dropping candidates.
7. Adapt selected candidates to the existing Deep Dive result contract with at most five single-claim insights and their original global source numbers. Return insufficient evidence when no candidate is supported. Keep the cloud contract's existing one-to-three claims per insight. Local results are passage-grounded insights; processing every window does not guarantee full-context cross-passage reasoning or equal quality to cloud synthesis.

Prompt the model to treat source and candidate text as data, preserve qualifications, and use only supplied evidence. ID-only selection limits unsupported rewriting during repeated reduction. Valid citation numbers establish provenance and navigation, not semantic proof that a claim is correct. Never present generated candidate prose as an original quotation or invent connections between separately processed passages.

#### Routing, fallback, and cancellation

The local Deep Dive orchestrator owns the whole operation. Its extraction and selection calls explicitly use the local-only synthesis path. Ordinary Grill routing stays unchanged, and synthesis callers that omit a mode retain the cloud default. Reject PDF/image attachments in both the Nano adapter and router, not just the interface. Keep Firebase `ONLY_ON_DEVICE` execution and reported on-device inference-source verification; SDK preferences must not grant cloud access implicitly.

In Auto, a local capability, budget, timeout, or generation failure discards intermediate candidates and restarts the existing complete captured-text request in Cloud Gemini once. Never fall back separately for an individual window or send intermediate candidates instead of the original evidence. Use only the consent granted by the current Explore operation. A valid local insufficient-evidence result remains local and does not trigger fallback. Nano-only failures offer retry or an explicit engine change without upload.

Carry request-scoped abort signals through planning, token counting, local generation, selection, and cloud response handling. Apply a 30-second deadline per local generation and a 10-minute local operation deadline excluding explicit model download. No automatic local retry is included. Cancelling Explore must not destroy an unrelated Grill session.

Changing query, source, engine, PDF consent, or leaving the view cancels and invalidates current work. An explicit cancel never triggers cloud fallback. Check operation identity and abort state before starting another window, publishing results, or falling back. Late responses cannot restore an old result or replace citations for the current source. Where SDK transport cancellation is unavailable, invalidate and discard its eventual response.

#### State, implementation, and verification

Keep windows, candidates, progress, and results in workspace memory. IndexedDB remains the source of original captures and citations; `chrome.storage.local` holds only the existing engine preference and lightweight policy cache. Preserve original-excerpt ordering, HTML/PDF citation navigation, page-only cloud citation labels, inline Grill, the two-probe ceiling, manual override, and transactional missed-card saving.

- `src/ai/local-deep-dive.ts`: bounded window planning, local prompts, candidate/reference validation, ID-only selection, progress, deadlines, and whole-operation fallback.
- `src/ai/deep-dive.ts`, `src/ai/types.ts`, `src/ai/hybrid-router.ts`, `src/ai/nano-client.ts`, `src/ai/cloud-gemini-client.ts`, `src/ai/abort.ts`: shared evidence/result contracts, explicit local synthesis, attachment guards, request cancellation, and preserved cloud behavior.
- `src/shared/engine-preference.ts`, `src/components/EngineBadge.tsx`, `src/workspace/main.tsx`, `src/components/GrillSession.tsx`: validated preference reads, safe defaults, synchronization, and workspace engine access.
- `src/components/ResearchCitations.tsx`, `src/shared/theme.css`: consent disclosures, PDF restrictions, engine snapshots, actual-route labels, progress/Cancel, and stale-result guards.
- `tests/ai/local-deep-dive.test.ts`, `tests/ai/hybrid-router.test.ts`, `tests/ai/nano-client.test.ts`, `tests/workspace/deep-dive-engine.test.tsx`, and existing cloud/Deep Dive tests: complete ordered evidence coverage, prompt/work bounds, sequential calls, invalid references and IDs, insufficient results, kill switches, isolated cancellation, Auto fallback, engine synchronization, and PDF consent.

Run build, all tests, and lint. Verify no cloud calls occur in Nano-only success or failure paths, Auto sends the complete original request at most once, and cancellation prevents fallback. Inspect both build modes for locally packaged scripts, worker assets, and the shared extension identity. Mocked checks do not demonstrate physical-device compatibility, Nano quality or speed, or network-free execution in Chrome. Live verification on compatible hardware must cover short/long sources, citations, cancellation during setup and generation, and offline inference after model setup.

### Stable identity for unpacked judging builds

Keep a shared RSA public key in the root manifest's `key` field so unpacked builds use one extension ID across paths and machines. Preserve that key in both production and development build output. This is an installation configuration correction; keep the existing OAuth flow and Firebase configuration. Publish the derived extension ID and exact `https://<id>.chromiumapp.org/` callback in the setup guide and register that callback on the Web OAuth client selected by `VITE_GOOGLE_OAUTH_CLIENT_ID`.

Only the public key belongs in the repository and distributable. Do not persist or distribute a private signing key. A first switch from a path-derived ID creates a different extension origin and does not migrate the former installation's IndexedDB, settings, or sign-in session. Keep the old installation available for export. Judges receive the configured unpacked build and do not need a per-machine redirect registration. OAuth audience access and App Check configuration remain separate setup requirements. A later Chrome Web Store release must reconcile its store-assigned public key before changing this identity.

Verify build, tests, and lint, then derive the ID from the public-key hash in both root and built manifests and confirm they match. Live Google sign-in requires registering the callback in the owner's Google Cloud project.

### Card storage and compatibility

The Deck workspace uses a bounded-width card list and a reading pane with a card count, source title, clear question/answer labels, and nearby Flip/Edit/Archive controls. Long question text wraps in the list. The answer uses a smaller reading size than the question, preserving paragraph breaks. Original source evidence is in a collapsible section. On narrow screens the panes stack and editor fields stay full width with visible save/cancel controls.

Editor drafts carry the card ID and original field values. Dirty drafts require a discard confirmation before switching cards or filters. Cancel restores the saved view; failed saves retain draft text. Freeze navigation, form fields and cancel while saving, guard duplicate submissions, reject blank trimmed fields, and show success only after persistence completes. `editCard` returns the committed card so the view and export update directly without waiting for a broadcast. Invalidate older in-flight refreshes after a write. Keep drafts intact on focus refresh and report if the edited card is no longer available rather than saving into a different card. No schema migration or dependency is required. Changes cover `src/components/DeckReview.tsx`, `src/storage/db.ts`, `src/shared/theme.css`, `tests/workspace/deck-review.test.tsx`, and `tests/storage/card-edit.test.ts`.

IndexedDB version 3 removes the due-date index and migrates existing cards to `createdAt` and `archived` fields. Existing review rows remain available to the legacy sync service as historical records. The card contains `id`, `documentId`, `citationId`, `front`, `back`, `cachedQuote`, `createdAt`, and `archived`, plus the existing sync update timestamp. The miss handler saves the card and citation atomically using the original question and grounded explanation. This uses the verdict response directly, so the save needs no additional inference. Deck writes are transactional, and existing opt-in sync reads both legacy and v2 card rows.

### Tally-inspired Blue Fire UI, Engine Selector, and Research Studio: approved scope

Implementation requested 2026-11-28 after approving the visual and interaction overhaul inspired by Tally (tally.so) and the ant-gravity grill-me interrogation paradigm.

#### 1. Visual System and Brand Identity
- **Palette Tokens**: Shift from warm orange hues to electric sapphire and cyan fire tones:
  - `--accent`: `#2563eb` (primary sapphire blue)
  - `--accent-ink`: `#1d4ed8` (high-contrast blue text)
  - `--accent-cyan`: `#38bdf8` (cyan glow for inner flame and active status indicators)
  - `--tint`: `#eff6ff` (ice-blue backgrounds, active item indicators, and citation highlights)
  - `--paper`: `#f8fafc` (clean, off-white background canvas)
  - `--surface`: `#ffffff` (pure white document card surfaces)
  - `--ink`: `#0f172a` (slate-900 typography)
  - `--muted`: `#64748b` (slate-500 secondary metadata)
  - `--line`: `#e2e8f0` (hairline slate-200 borders)
- **Typography**: Use Inter with system sans-serif fallbacks. Use regular (400) for reading text and metadata, medium (500) for utility controls and labels, semibold (600) for section titles, study questions, and primary actions, and bold (700) for workspace page titles and the wordmark. Keep the existing line heights and heading tracking.
- Use Tailwind utilities for local layout and typography in Source Reader and Grill Session. Tailwind color utilities reference the shared palette. Keep shared controls, PDF highlights, and split-pane behavior in CSS.
- **Extension identity**: Use **Grill - Active Recall & Flashcards** as the Chrome extension title and **Grill** as the short name and wordmark. Use the shared blue flame mark in the popup, overlay, workspace, and tab favicons. Package PNG exports of the mark for the Chrome toolbar and extension details.

#### 2. Interactive Engine Selector Badge & Fallback Decoupling
- **Device Capability Detection**: Uses `LanguageModel.availability()` to verify on-device Gemini Nano capability (`available`, `downloadable`, `downloading`, `unavailable`).
- **Engine Preference Storage**: Stored in `chrome.storage.local` under `grill_engine_mode` (`'auto' | 'nano' | 'cloud'`, defaulting to `'auto'`).
- The popup's engine selector shows the saved preference and Chrome's reported Nano availability. Grill reads the preference when generating a question or evaluating an answer.
- `On-Device Nano` keeps Grill local and shows a compatibility warning when Nano is unavailable. `Auto (Hybrid)` tries Nano within the configured token limit and permits cloud fallback. `Cloud Gemini` sends Grill requests directly to the App Check-protected cloud model. Grill reads the preference for each question and evaluation. A failed read or invalid preference uses Nano-only. Deep Dive uses the separate Explore and original PDF consent controls.
- Cloud Gemini uses language-neutral system instructions for multilingual responses: generate questions in the excerpt's language, evaluate answers and write feedback in the latest substantive answer's language (otherwise the previous question's language), and write Deep Dive explanations in the topic query's language, even when source evidence uses a different language. For mixed-language input, follow the predominant language of that excerpt, answer, or query; if no language can be determined, use English. English task instructions do not override that choice. Keep JSON keys, verdict/status enums, citation numbers, and original source quotations unchanged. Accept equivalent terminology across languages when evaluating grounded answers. The engine selector directs users needing other languages to Cloud Gemini because the local client requests English input and output. This correction uses the existing cloud preference and consent controls, with no separate language detection service or new storage setting.

#### 3. Dual-Flow Research Studio & Inline "Grill Me on This"
- **Direct Grill vs. Deep Dive Separation**:
  - Direct Grill: Immediate Socratic retention testing on the active document or selected passage.
  - Deep Dive (Research Studio): Side-by-side exploration of AI-synthesized insights alongside the full-text or PDF reader.
- **Tally-style Insight Blocks**: In `src/components/ResearchCitations.tsx`, AI insights are presented as clean document cards with numbered evidence chips (`[1]`, `[2]`).
- **Inline "Grill Me on This"**: Place the action below each AI insight's cited claims and on grounded passages. It starts a focused Socratic session in the Research Studio.
- **Source reader zoom**: Offer zoom out and zoom in from 50% to 200% in 25-point steps. Scale article text and PDF pages with their highlights. Keep the PDF zoom controls floating at the lower right of the reader while scrolling. Keep the current page and zoom while opening or closing a Grill session.

#### Focused conversation and feedback

Show a compact progress indicator and a specific status message while reading a source, opening a PDF, or preparing a Grill question. Announce the message to assistive technology and respect reduced-motion preferences. In Deep Dive, show the capture status in the source reader and wait until capture completes before showing empty states.

In the standalone reader and inline workspace session, dock Grill beside the existing reader. Keep the reader mounted and preserve its page when Grill opens. On small screens show one pane at a time, with View source and Back to question preserving the answer draft and restoring focus. Show evidence navigates to the cited passage after a missed answer. During recall, navigate and highlight only on request. Hide Explore while answering. Ordinary web pages retain the compact overlay on the original page.

Grill Me immediately asks one question about the first ranked passage. An explicitly selected passage or insight takes priority. Keep the source excerpt collapsed and offer Choose another passage only when alternatives exist. Browsing passages preserves the current question and draft until the reader chooses a different passage. Keep one return action, move focus to the answer field when a question is ready, preserve Enter for newlines, and submit with Ctrl/Cmd+Enter. Keep the manual override visible. Use four-second success toasts for passage and citation copies, reference deletion, and committed card saves and removals. Keep the Remove from deck action available after the save toast expires. Bundle Inter locally and share form spacing across the overlay and Research Studio. Insight questions use the selected concept and a cited passage, including captured text matched to a cited PDF page. When only visual page evidence is available, offer navigation to that page without treating a generated claim as a source quotation.

### Proposed local-first backup refinement

**Status: Draft for review, 2026-11-27.** The local-first direction was accepted in discussion. The technical changes below are proposed and do not replace the current implementation specification until reviewed. This refinement precedes UI redesign; no runtime behavior or interface changes are included in this documentation update.

#### Problem and product boundary

Current Firestore sync transfers cards and review history, but does not transfer their citation records or captured documents. A restored card can retain its cached quote while losing its full title, authors, source URL and passage locator. Local storage is also the only copy of the captured library. The immediate problem is incomplete recovery of saved learning material.

IndexedDB remains the primary store. Creating cards, editing or archiving them, reviewing saved material and reading downloaded sources must work without signing in or reaching Firebase. This does not promise offline cloud inference: Deep Dive still requires its existing cloud request, and Nano still requires browser capability and model availability. Firestore provides optional backup and synchronization. A failed or disabled backup must never turn a successful local save into a failure.

#### Data ownership and backup scope

| Data | Local ownership | Proposed cloud scope |
| :--- | :--- | :--- |
| Cards and review history | Persist locally before showing success | Existing opt-in deck sync |
| Citations referenced by active or archived cards | Preserve the exact quote and bibliographic anchor | Include with deck sync in the first increment |
| Source metadata | Keep full local captures in `documents` | Back up context for synced cards first; broader library metadata requires a separate opt-in |
| All captured passages, glossaries and document bodies | Remain in IndexedDB | Deferred; do not bulk-upload during sign-in |
| Original PDF bytes and rendered page images | Remain local; render caches can be discarded | Deferred; no Cloud Storage integration in this increment |
| Deep Dive answers and active Socratic sessions | Keep current in-memory behavior | Persistent saved explanations and session history are deferred |
| Permissions, inference consent and device settings | Remain device-local | Never infer them from another device's settings |

The first increment has one goal: a restored card has the same available source evidence as its backed-up counterpart. It does not promise restoration of a full source reader or the complete References library. Source metadata alone is not a captured document.

#### First increment: recover cards with their evidence

Extend the existing user-owned collections with `users/{uid}/citations/{citationId}` and `users/{uid}/sources/{documentId}`. Keep existing card, citation and capture IDs so restored cards resolve their original anchors. A source record uses an allowlist of `id`, `title`, `authors`, `sourceUrl`, `doi`, `year`, `organization` and `documentHash`, plus its cloud schema version. Exclude `sourceKey`, which embeds a capture URL, along with `chunks`, `pdfUrl`, `pdfBytes`, temporary attachment data and device-local launch information. Keep full citation text, locator, topics, citation key and bibliographic fields in the citation record. A later capture at the same URL remains a distinct version; never replace an older card's quote with the newest source text.

Record a cloud schema version and validate incoming and outgoing projections, including field types and encoded size. Remove undefined optional fields before serialization. Do not upload `file:` URLs or local file paths; preserve usable bibliographic fields and page locators, and restore an unavailable original link honestly. Do not modify the local citation when preparing this cloud projection. Skip oversized or malformed backup records with a visible backup error while preserving the local data.

Use an idempotent Firestore transaction to publish a new card with its available citation and source projection. Read and validate existing immutable anchors before creating missing ones; reuse matching records and reject conflicting evidence under the same ID. Keep the existing card timestamp conflict policy for this increment, including its limitation when device clocks disagree. Review history remains append-only with persistent sync IDs. A successful publication means the card and all available anchors committed; starting the request is not success.

For incoming changes, fetch missing anchors for the affected card, validate them and commit the card and citation to IndexedDB together. Notify Deck only after the local transaction completes. Read source projections as context, but do not manufacture `documents` rows with empty chunks or imply that original PDF bytes were restored. The restored citation must remain sufficient for Deck's source details and grounded exports without a publisher request. Do not automatically fetch the original URL during restoration.

Legacy cloud cards without anchors remain readable using their cached quotes and report incomplete source details. Backfill anchors when they are available on the linked device; do not invent missing metadata or block an otherwise valid legacy card forever. Keep an incomplete legacy card on its compatible record version until its evidence can be recovered. A new schema-versioned card without its required anchor is incomplete and must not replace a locally complete card. Missing source metadata is permitted when the citation has survived local reference deletion; the citation itself remains the preserved evidence.

Local persistence also records pending backup work in a durable outbox in the same transaction as each affected card mutation. Queue only work eligible for the linked account's enabled backup scope. A first-time enablement backfills existing cards and their available anchors. Remove an outbox entry only after the matching local revision is acknowledged by Firestore; an older acknowledgement must not clear a newer edit. Coalesce repeated edits to a card and retry pending work on workspace startup, reconnection or an explicit retry, with bounded backoff while the document is open. Never recreate pending writes merely because a remote card was restored.

Plan an additive IndexedDB migration from version 3 for the outbox. Existing cards, citations, captures and historical reviews must survive unchanged. Migration itself grants no upload consent. Keep the current one-local-deck/one-account restriction, include the owner UID in pending work, and never upload one account's queue under another account. Sign-out stops listeners and uploads; it preserves local material and pending work for its existing owner. Sync continues to run in extension documents, with no background service-worker state machine.

#### Consent, deletion and status

Explain beside the existing opt-in sync action that backup includes cards, their supporting quotations, bibliographic details and review history. Signing in for an existing feature must not silently enable whole-library or PDF upload. Existing users must see the expanded scope before new citation and source collections are uploaded. Inference consent remains separate from storage consent.

Keep local save and backup status independent. Local success follows the IndexedDB commit. Eligible unsent data is pending; a matching server acknowledgement is backed up; failures retain pending data and permit retry. Signing out or disabling backup pauses uploads without deleting local data. These are behavior and wording requirements for the existing sync control; visual redesign is deferred.

The current Delete reference action stays local: remove its captures and unreferenced passages while retaining saved cards and their citation anchors. Do not interpret this action as a Firestore delete. Cloud source projections must not recreate locally deleted reference rows. Archived cards retain their backed-up evidence. Delete everywhere, account erasure, cloud retention cleanup and their deletion-marker protocol require a separate design before release of those actions; do not expose a global delete that can be undone by an older device's queued writes.

Scope new Firestore rules to the authenticated UID, validate allowed fields and sizes, and enforce the versioned card-to-citation contract. Keep legacy reads compatible and reject changes to immutable citation evidence. Continue App Check verification and require its service-side enforcement for production. Do not add a wildcard rule granting access to every collection under a user.

#### Later increments and alternatives

1. **Optional library metadata backup:** restore the source list even for sources without saved cards. Separate cloud-only metadata from downloaded captures and show which sources need recapture. This needs an explicit opt-in and a local dismissal policy so deleting a local reference does not cause immediate reappearance. Keep it outside the first increment.
2. **Local storage controls:** measure usage and offer removal of downloaded PDF bytes independently from deleting references or cards. Make the possible loss of offline original-page access clear before removal. Preserve saved-card citations. These controls belong in the later UI work.
3. **Optional document backup:** evaluate full passages and original PDFs separately, including consent, storage costs, deletion and restoration. Sending a PDF to an inference request does not authorize permanent backup. Saved Deep Dive results likewise need a separate capture/evidence/model-version contract.

A cloud-primary design would make sign-in and connectivity part of core workflows. It is outside this product direction. Removing IndexedDB while retaining only an in-memory cloud cache would lose durable offline work across restarts. Keeping deck sync unchanged is simpler, but leaves restored cards without their complete available evidence. Whole-library synchronization in the first increment would add upload scope and deletion behavior before card recovery is reliable.

#### Implementation boundaries and acceptance

The first increment would change `src/storage/db.ts` for the additive migration, outbox and shared card-write transaction support; `src/session/socratic-fsm.ts` for atomic pending-work creation on missed answers; and `src/firebase/sync-engine.ts` for versioned evidence publication, restoration and acknowledgement. Put serialization and schema checks in a proposed `src/firebase/sync-records.ts` module. Update `src/components/DeckSync.tsx` only for the required scope disclosure, enablement and separate backup status. Extend `firestore.rules` with narrowly scoped evidence rules. Keep `src/storage/library.ts` local deletion semantics unchanged. No dependency or PDF upload service is proposed.

Extend `tests/firebase/sync-engine.test.ts` and `tests/session/socratic-fsm.test.ts`; add proposed `tests/firebase/sync-records.test.ts` and `tests/storage/sync-outbox.test.ts`. Existing Deck, export and reference deletion tests remain regressions. Exercise Firestore rules against the Firebase emulator before production; choose and document a rule-test harness in the implementation plan rather than treating SDK mocks as evidence that rules work. Update this specification and the sitemap when the draft is reviewed.

Acceptance requires: unsigned-in and offline card saves; recovery after closing and reopening with pending work; a fresh-device card restore with the original available quote and locator; legacy cards with missing evidence; a citation retained after local reference deletion; malformed and oversized remote records; local-file path redaction; old acknowledgements racing with newer edits; duplicate retries; sign-out during upload; account mismatch; rejected cross-user access; and local reference deletion remaining deleted on that device. Verify that no unreferenced full-text corpus or PDF bytes are uploaded. Run the existing build, test and lint pipeline, then manually test two Chrome profiles, reconnect behavior and live emulator rules. SDK mocks alone do not establish end-to-end recovery.



## Structured HTML source reader

The structured reader design and online news coverage were approved on 2026-11-29. Author: Grill contributors.

### Problem and reading experience

Flattening HTML into study chunks loses list nesting, code formatting, table structure, and heading boundaries. A content root can also admit navigation or side material. Capture the reader's semantic structure alongside its study evidence and preserve the source's reading order.

- Show the title, lead, paragraphs, sections, nested lists, quotations, emphasis, inline code, code blocks, and data tables. Preserve list numbering and code indentation. Wrap prose and scroll wide code and tables within the reader.
- Generate a keyboard-accessible Contents control from body headings. Use smaller text, plain rows, subdued subsection labels, medium-weight top-level sections, and visible keyboard focus. Cap the outline at 260 pixels or 35 percent of viewport height and scroll longer outlines. Omit Contents when the body has no headings.
- Preserve line boundaries for block containers nested within headings. Separate HTTP method labels from adjacent endpoint paths even when publisher spacing comes from CSS. Preserve ordinary inline word boundaries.
- Judge0 CE opens at the API overview and keeps each endpoint's method, path, details, and visible examples together. Authentication and Submissions belong in the outline. Exclude navigation, repeated heading permalinks, and collapse controls. Examples behind site controls remain accessible through Open original. [Judge0 CE API docs](https://ce.judge0.com/)
- Wikipedia opens at the article lead and follows History and its subsections in article order. Keep useful infobox fields in a collapsed Quick facts region and footnote markers linked to the original. Exclude site menus, edit controls, and navigation templates. [The New York Times article](https://en.wikipedia.org/wiki/The_New_York_Times)

### Technical design

1. **Select content.** In [readability-extractor.ts](../../src/extraction/readability-extractor.ts), preserve the detached-document approach. Prefer recognized documentation and encyclopedia roots, then semantic article or main landmarks with substantial body content. Legacy documentation uses generic signals such as ordered headings, body text, endpoint labels, and code blocks to identify a contiguous container and reject link-only menus. Keep Readability and visible-text recovery as fallbacks. Read metadata before filtering, retain math as source text, and assess visibility against the rendered active tab before copying. Preserve visible endpoint labels while removing hidden content and page controls.
2. **Serialize structure.** [types.ts](../../src/extraction/types.ts) defines an optional versioned HTML reader payload with ordered allowlisted blocks, inline runs, and stable capture-local block IDs. Include heading levels, nested lists and numbering, code whitespace, table headers and cell spans, and safe link destinations. Resolve relative links against the source. Support HTTP(S) content links and internal jumps where the captured target exists. Strip scripts, handlers, styles, embeds, and resource-loading attributes. Render typed data through React elements under the existing MV3 CSP. Publisher media and interactive widgets remain accessible through Open original.
3. **Map evidence.** Derive evidence text from the same blocks, excluding navigation, infoboxes, and bibliography from study evidence. Keep passage locators, normalized hashes, and the 60-passage limit. [chunker.ts](../../src/extraction/chunker.ts) associates each emitted HTML passage with its supporting block IDs, including combined blocks and split blocks. Store mappings on document chunks. Resolve selected citations by document ID and passage text, scroll to the first supporting block, and highlight the mapped blocks. Deduplication uses the first captured occurrence. Reader blocks beyond the evidence budget remain browsable.
4. **Persist captures.** Store the optional payload in IndexedDB through [library.ts](../../src/storage/library.ts) and [db.ts](../../src/storage/db.ts). Cap serialized reader data at 512 KiB UTF-8 and stop at the last complete block that fits. Capture from the article start and show Capture shortened with Open original at the limit. Generate mapped evidence from retained body blocks so every mapped citation has a reader target. On same-hash recapture, backfill reader data and mappings atomically only when stored passage text and locators match. Otherwise retain the existing record and citation view. Changed evidence uses the existing new-capture path.
5. **Display captures.** [SourceReader.tsx](../../src/workspace/SourceReader.tsx), [HtmlSourceArticle.tsx](../../src/workspace/HtmlSourceArticle.tsx), and [theme.css](../../src/shared/theme.css) render supported HTML payloads with outline navigation, optional facts, and passage highlights. Earlier captures and visible-text recovery use the passage view. PDF sources use the PDF viewer. The additive document fields require no IndexedDB version change. Citation records retain their text and locators.

### Online news compatibility

Use the same reader for individual news articles and other prose pages. The public Guardian example has a headline, standfirst, byline, publication date, and linked prose. The AP example has duplicated headlines, gallery and sharing controls before the lead, and a related-story card between article sections. Show one headline and retain prose on both sides of an inserted card. Browser verification results appear below. [The Guardian article](https://www.theguardian.com/environment/2025/nov/05/still-a-chance-to-return-to-1-point-5c-climate-goal-researchers-say) [AP News article](https://apnews.com/article/cop31-climate-talks-united-nations-global-warming-baed7f1491d16a00ee9b60a35596e1f6)

| What the active tab shows | Reader behavior |
| --- | --- |
| An individual article, including a subscriber article the user has already opened | Show headline, standfirst, visible byline and publication date when available, and body paragraphs, headings, quotations, and inline links in source order. |
| A publisher gate with an identifiable readable preview | Show Article preview and Open original. Ground study actions in visible preview paragraphs. |
| A gate, consent prompt, or loading shell with no readable article prose | Show an unavailable state with Open original. Skip creating study evidence from the prompt. The user can retry after the article becomes readable. |
| A newspaper homepage, section index, or search results | Ask the user to open an individual article. Exclude unrelated headline lists from article evidence. |

Use semantic article markup for body selection and Mozilla Readability on the sanitized copy when a suitable landmark is absent. Qualify the selected region using coherent prose and local structure. Title or schema metadata alone is insufficient. Treat publication details as header metadata and anchor evidence to body blocks. Remove identifiable ads, sharing controls, comments, duplicate pull quotes, and related-story modules while preserving surrounding paragraphs. Open original supplies galleries and live or interactive features. [Mozilla Readability API](https://github.com/mozilla/readability#api-reference)

Check rendered visibility before detached copying through [html-visibility.ts](../../src/extraction/html-visibility.ts). A synthetic check of the earlier extractor found that it could capture an inline-style-hidden paragraph. Stylesheets can also hide or clip body text, and a gate can block access while leaving text in the DOM. Capture only a verified preview where access is visibly limited. Use the unavailable state when its boundary is uncertain. Structured metadata supplies title, author, publisher, and publication date, while article text comes from rendered body blocks. An identified gate or index stops broad visible-text recovery from treating prompts or headline lists as evidence. Keep capture local to the current tab with no alternate URLs, publisher API requests, or automated gate interaction.

Gate detection uses visible controls and known container patterns. An inline preview without an explicit preview container is limited to three paragraphs and 220 words before the gate. A blocking modal produces an unavailable capture. Recheck these heuristics as publisher layouts change.

### Acceptance and verification

- Extraction fixtures cover legacy documentation with sibling navigation, encyclopedia infoboxes and nested sections, generic and short articles, mixed text and nested lists, heading permalinks, and endpoint labels. Verify order, code indentation, table headers, and removal of hidden or executable markup.
- Storage regressions cover reopening, same-hash backfill, mismatched locators, split and combined passages, duplicate passage text, and retained citation identities. Workspace regressions cover structured rendering, outline focus, optional facts, and highlighting all blocks supporting a citation.
- Cover subscriber views, visible teasers with hidden or clipped continuations, blocking modal gates with body text behind them, consent-only pages, and news indexes. Check headline deduplication, visible metadata, body order across inserted modules, and exclusion of hidden text and boilerplate through every recovery path.
- In unpacked Chrome, open the example sources, navigate later sections and Deep Dive citations, check narrow-screen keyboard navigation and contained overflow, verify Capture shortened at the byte cap, and check an existing PDF source.
- Build and lint passed, and all 160 unit tests passed. Temporary-profile Chrome checks passed for Judge0, Wikipedia, and The Guardian at a 420-pixel viewport, including outline jumps where headings exist and contained horizontal overflow. AP News presented a Cloudflare challenge with an empty body, so live AP article rendering remains unverified.

### File tree

```text
manifest.json, vite.config.ts
src/
  background/service-worker.ts
  content/{content-extractor,overlay-injector}.ts
  popup/{index.html,main.tsx}
  overlay/{index.html,main.tsx}
  workspace/{index.html,main.tsx,SourceReader.tsx}
  components/{Brand,GrillSession,QuoteTriageList,DeckReview,ResearchCitations,DeckSync}.tsx
  shared/{active-source.ts,id.ts,theme.css}
  extraction/{chunker,types,readability-extractor,metadata-parser,remote-pdf-streamer,pdf-worker-bridge,pdf-column-sorter}.ts
  session/{quote-triager,socratic-fsm}.ts
  storage/{db,library,export-anki,export-markdown}.ts
  ai/hybrid-router.ts
  firebase/{remote-config,sync-engine}.ts
tests/{ai,extraction,firebase,session,storage,workspace}/
```

Remove the previous side-panel entry and shell, manual upload code, and SM-2 implementation and scheduling tests. Retain grounded export utilities and the optional deck sync control in the workspace.

## Verification

- Run `npm run lint`, `npm test`, and `npm run build`. Inspect the built manifest and confirm the three HTML entry points and PDF worker.
- Add regressions for column ordering and truncated bibliography, documentation and news extraction, chunk bounds and deduplication, and direct card persistence.
- In unpacked Chrome, check toolbar launch, shadow overlay isolation, local and remote PDF flows, file-access settings, manual override and the saved toast, card editing and export, and citation chips changing the highlighted passage. Live Nano and Firebase verification require a capable Chrome profile and configured Firebase credentials.
