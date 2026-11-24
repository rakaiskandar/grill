# grill v2

- **Author** rakaiskandar
- **Date** 2026-11-24
- **Status** Implementation specification
- **Predecessor** [grill v1](grill.md)

## Overview

Readers should be able to interrogate a claim on the tab they are reading, then find the original passage when revisiting a card. V2 replaces the side panel with a toolbar popup, a floating session overlay, and a full-page workspace. Permanent data stays in IndexedDB.

## Goals and scope

- Detect the active tab on popup open and ingest its article, documentation, or PDF automatically when opening Grill or Deep Dive.
- Offer five ranked claims when enough eligible text exists. Limit each session to two probes of at most 25 words and provide a manual understanding override.
- Maintain editable active and archived flashcards, source-level citations, and a searchable annotated reading view.
- Keep scanned PDF OCR, paywall circumvention, and multi-user collaboration outside scope. The annotated reader supports passage navigation and highlighting with the bundled PDF.js worker.

## User journeys

- Opening the popup shows the active source title, the expected inference route, and the size of the active deck. A local PDF without file access shows a shortcut to extension settings.
- Grill Me mounts an iframe inside a closed shadow root on the source tab. When Chrome restricts the iframe, the overlay entry runs a dedicated reader in that same tab, with browser Back and an original-source link. Deep Dive can launch Grill on its selected source by focusing an existing matching tab or opening the original link. Any ranked claim can start a session. A missed answer commits a grounded card before showing Saved to Deck.
- Deck & References opens the deck and links to the library. Deck users can filter by source and status, flip with Space, edit question or answer, archive or restore, and export the filtered cards as Anki TSV or Markdown. The library exposes metadata and quotes with APA and BibTeX copy actions.
- Deep Dive opens the captured tab in the source reader. The passage list, topic search, and synthesis use the document shown in the reader. Select another saved document to search its passages. Matched passages highlight in the article or PDF, and numbered synthesis citations select their passage.

## Technical plan

### Extension boundaries

Vite builds three HTML entries. The popup uses the active tab ID and captures its URL at launch. The tabs permission lets it identify a local PDF and display the file-access prompt. Reading the PDF requires Chrome's separate file-access setting. The content script handles page capture on the top frame and mounts an isolated iframe. The background worker verifies the overlay mount token and resolves its sender tab. It owns no durable state. PDF parsing and rendering and the Socratic session run in extension documents. The iframe requests the language-model permissions policy and checks Nano availability in its own context. When Chrome restricts Nano, the overlay uses the configured cloud route with the user's consent. The standalone overlay reader requires a tab-bound launch record in extension session storage. This record holds the original source address and can point to an IndexedDB capture when a web page was readable before navigation.

Firebase AI Logic requests default to `gemini-3.5-flash-lite` through the Gemini Developer API. Remote Config normalizes legacy model defaults to that model and preserves other configured models and the `max_local_tokens` routing threshold. The popup reports the configured cloud model. Deep Dive sends numbered passages to the model for synthesis and resolves the numbers in the returned summary against the supplied passages. Extension code, the PDF.js worker, and the existing export assets are bundled locally.

### Capture, indexing, and reading

Prefer documentation containers before Readability. Wait up to 600 ms for a sparse SPA body, remove navigation and other chrome, and serialize headings, fenced code with language tags, and Markdown tables to plain text. Academic metadata takes priority, followed by Open Graph, headings, JSON-LD, and site or hostname fallbacks. Store a year for generic sources and use headings as locators.

Check `%PDF-` before parsing local or remote PDF bytes. Fall back to DOM capture if a remote fetch yields a challenge or an access error. Order page text spatially by column, remove front matter when a first-page heading identifies the body, and stop body extraction at end-matter headings. Filter citation-heavy lines out of the ranking features and keep original passage text for display and citation. Store the captured PDF bytes with the source. To highlight a passage in the reader, match the stored quote against the selected page's text items and paint highlights over page coordinates.

Normalize text before calculating SHA-256 hashes. Bound paragraph chunks to a target of 150 to 300 words with a maximum of 300 and 60 chunks per document. Short documents and final or section-boundary fragments may be shorter. Progress through words once and use the first block's locator. A normalized source URL and document hash identify a capture. A single IndexedDB transaction writes the document and its unique passages. Concurrent captures reuse the committed records. On source edits, preserve earlier captures for card provenance.

References lists one capture per source URL, ignoring URL fragments. It prefers bounded v2 captures, then the newest capture with passages. The library lists up to 60 unique passages per source, with 10 shown initially. Saved cards continue to resolve their original citation IDs.

References, Grill and the source reader render a readable version of each passage. Formatting joins wrapped prose and normalizes spacing and common PDF ligatures. Fenced code, math blocks, lists and tables keep their structure. Stored citation text supplies exact copies and PDF highlight matching. Model prompts use the readable text with standalone navigation labels, DOI boilerplate and recognizable inline reference markers removed.

Grill reports question-generation errors and keeps the selected passage available for retry. A reader can enable cloud fallback before retrying. The session displays the route used to generate its question and offers the manual understanding override even if question generation fails.

Cloud requests have a 20-second timeout for Grill and a 30-second timeout for Deep Dive. If Flash-Lite returns a server error, the client can try Gemini 3.8 Flash once with a 10-second timeout. A timeout offers a manual retry. Requests continue to require App Check.

### Card storage and compatibility

IndexedDB version 3 removes the due-date index and migrates existing cards to `createdAt` and `archived` fields. Existing review rows remain available to the legacy sync service as historical records. The card contains `id`, `documentId`, `citationId`, `front`, `back`, `cachedQuote`, `createdAt`, and `archived`, plus the existing sync update timestamp. The miss handler saves the card and citation atomically using the original question and grounded explanation. This uses the verdict response directly, so the save needs no additional inference. Deck writes are transactional, and existing opt-in sync reads both legacy and v2 card rows.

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
