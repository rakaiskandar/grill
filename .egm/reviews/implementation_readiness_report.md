# Stage 9 Implementation Readiness Review Report: docs/designs/grill.md (Lines 432-665)

**Target:** [grill.md](docs/designs/grill.md) (`lines 432-665`)
**Mode:** REVIEW
**Stage:** 9 (Implementation Readiness Test)
**Reviewers:** `egm-implementation-readiness`, `egm-codebase-details`, `egm-style`
**Date:** 2026-11-20

## Reviewer Status

| Reviewer | Status |
| --- | --- |
| `egm-implementation-readiness` | completed |
| `egm-codebase-details` | completed |
| `egm-style` | completed |

## Severity Breakdown
- 🔴 **Blocker**: 3
- 🟡 **Major**: 4
- 🟢 **Nit**: 2
- **Total**: 9

---

## Prioritized Findings (Blockers -> Major -> Nits)

### 1. Anki APKG Export Lacks Required Binary Packaging Dependencies - Severity: Blocker
* **Reviewer Lens:** `egm-implementation-readiness` / `egm-codebase-details`
* **Affected Scope:** Lines 441-445 (`package.json`), Lines 561-565 (`src/storage/export-anki.ts`), Lines 661-662 (`Verification Plan`)
* **Discrepancy Description**: File 26 and the Verification Plan require exporting standard Anki `.apkg` packages. An `.apkg` file is a ZIP archive containing an SQLite 3 database (`collection.anki2`) and a media manifest. However, File 2 (`package.json`) lists no ZIP generation library (such as `jszip` or `fflate`) and no SQLite client (such as `sql.js` or an `.apkg` generator package). Generating binary `.apkg` files directly in client-side TypeScript is impossible without these dependencies.
* **Rationale & Recommendation**: Either add the necessary packaging dependencies (`jszip`, `sql.js`, or a dedicated helper library) to `package.json`, or limit the MVP export scope strictly to TSV and Markdown tables, deferring binary `.apkg` bundling.

### 2. App Check Custom Provider Contradicts Client-Only Architecture - Severity: Blocker
* **Reviewer Lens:** `egm-codebase-details` / `egm-implementation-readiness`
* **Affected Scope:** Lines 576-580 (`src/firebase/app-check.ts`), Line 172
* **Discrepancy Description**: File 29 specifies configuring Firebase App Check with a "custom provider in production", and Line 172 notes that it validates "an extension-signed token exchange backend for production builds." However, the project goals and architectural invariants explicitly declare that `grill` operates client-side only with no custom backend server. A Firebase App Check Custom Provider requires a secure server running the Firebase Admin SDK to verify caller authenticity and mint App Check tokens. Without a dedicated backend server, a client-side Chrome extension cannot mint or exchange its own custom App Check tokens.
* **Rationale & Recommendation**: Resolve the architectural contradiction. For extension-only execution without a backend server, specify using the Debug Provider for development and document the production posture (e.g. relying on Firebase Auth ID tokens and API key restrictions, or documenting the minimal Cloud Function token broker required).

### 3. Chrome MV3 Side Panel API Usage Misconfiguration in Service Worker - Severity: Blocker
* **Reviewer Lens:** `egm-codebase-details`
* **Affected Scope:** Lines 451-455 (`src/background/service-worker.ts`)
* **Discrepancy Description**: File 4 specifies: "Stateless worker to open the Side Panel on toolbar icon click via `chrome.sidePanel.setPanelBehavior`. Proposed Changes: Register `chrome.action.onClicked` listener to open side panel." In Chrome Manifest V3, `chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true })` configures the browser to open the side panel declaratively on toolbar click. When this behavior is enabled, the `chrome.action.onClicked` event is suppressed by the browser and does not fire. Additionally, `setPanelBehavior` should be registered once on `chrome.runtime.onInstalled`, not imperatively inside a click handler.
* **Rationale & Recommendation**: Update File 4 to state that `chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true })` is executed during `chrome.runtime.onInstalled`. Remove the contradictory `chrome.action.onClicked` listener instructions.

### 4. File Catalog Omits Essential Tooling, CSS Entry, and Test Environment Manifests - Severity: Major
* **Reviewer Lens:** `egm-implementation-readiness`
* **Affected Scope:** Lines 434-645 (`Detailed Implementation Plan`)
* **Discrepancy Description**: The file catalog enumerates 42 files but omits mandatory configuration and stylesheet files required for the build and verification commands to succeed:
  1. `tailwind.config.js` and `postcss.config.js` for Tailwind CSS processing.
  2. `src/sidepanel/index.css` (imported by `App.tsx` or `index.html`) containing `@tailwind` directives.
  3. `tsconfig.json` and `tsconfig.node.json` required for `tsc --noEmit` build verification.
  4. `vitest.config.ts` configured with a DOM environment (`happy-dom` or `jsdom`), which is required to test React components and `@mozilla/readability`.
  5. Static asset copy plugin (e.g., `vite-plugin-static-copy`) in `vite.config.ts` to transfer `vendor/pdf.worker.mjs` to `dist/vendor/`.
* **Rationale & Recommendation**: Add entries 43 through 48 to the catalog covering root build, TypeScript, Tailwind, and test environment configuration files.

### 5. Custom Worker Bridge Conflicts with Standard PDF.js Worker Configuration - Severity: Major
* **Reviewer Lens:** `egm-codebase-details`
* **Affected Scope:** Lines 496-500 (`src/extraction/pdf-worker-bridge.ts`)
* **Discrepancy Description**: File 13 describes implementing a custom `Worker` wrapper that dispatches page parsing tasks and handles promise resolutions directly to `vendor/pdf.worker.mjs`. In `pdfjs-dist`, worker communication and RPC protocol handling are managed internally by the library once `GlobalWorkerOptions.workerSrc` is set to `chrome.runtime.getURL('vendor/pdf.worker.mjs')`. Writing a custom message-passing layer bypasses or duplicates PDF.js's internal worker communication protocol.
* **Rationale & Recommendation**: Clarify File 13's scope: `pdf-worker-bridge.ts` should initialize `GlobalWorkerOptions.workerSrc` with the extension runtime URL and provide high-level utility wrappers over `pdfjsLib.getDocument()`, rather than implementing a manual raw `Worker` task dispatcher.

### 6. IndexedDB Topic/Title Query Strategy and Schema Migration Strategy Undefined - Severity: Major
* **Reviewer Lens:** `egm-implementation-readiness`
* **Affected Scope:** Lines 551-555 (`src/storage/db.ts`), Lines 611-615 (`src/components/ResearchCitations.tsx`)
* **Discrepancy Description**: File 36 specifies querying citations by research topic or paper title. File 24 defines multi-entry indices on `topics` and `paperTitle`. However, IndexedDB multi-entry indices only support exact token matches or prefix key ranges; they cannot perform case-insensitive substring search across paper titles. The design does not specify whether `db.ts` uses exact index range queries, normalized token sets, or in-memory filtering. Furthermore, File 24 does not define the schema versioning and migration structure (`onupgradeneeded` handler) to prevent data loss across extension updates.
* **Rationale & Recommendation**: Specify the search execution model in `src/storage/db.ts` (e.g. multi-entry index token query for topics combined with in-memory substring filtering for paper titles) and specify the `onupgradeneeded` migration structure.

### 7. Verification Plan Benchmarks and Test Suites Lack Concrete Specifications - Severity: Major
* **Reviewer Lens:** `egm-implementation-readiness`
* **Affected Scope:** Lines 647-662 (`Verification Plan`)
* **Discrepancy Description**:
  1. The verification plan mandates 85% branch coverage, but `@vitest/coverage-v8` is missing from `package.json` devDependencies in File 2.
  2. Line 658 requires "PDF drag-and-drop extracts text in under 500ms" without specifying benchmark conditions (number of pages, document byte size, hardware profile).
  3. The plan lists only 4 unit test files, omitting tests for `src/extraction/readability-extractor.ts`, `src/ai/prompts.ts`, and `src/firebase/sync-engine.ts`, despite the 85% branch coverage requirement across those directories.
* **Rationale & Recommendation**: Add `@vitest/coverage-v8` to dependencies, qualify benchmark conditions (e.g., "10-page two-column PDF under 2MB"), and add unit test specifications for extraction, prompts, and synchronization.

### 8. Firebase Auth Persistence Invariant in Chrome MV3 Underspecified - Severity: Nit
* **Reviewer Lens:** `egm-codebase-details`
* **Affected Scope:** Lines 581-585 (`src/firebase/auth.ts`)
* **Discrepancy Description**: In Chrome extensions, default Firebase Auth initialization (`getAuth()`) defaults to `browserLocalPersistence`, which can fail or behave intermittently across extension restarts and service worker terminations.
* **Rationale & Recommendation**: Explicitly specify that `src/firebase/auth.ts` must use `initializeAuth(app, { persistence: indexedDBLocalPersistence })` to guarantee session persistence across side panel re-opens.

### 9. Phrasing Precision in Implementation Rationale - Severity: Nit
* **Reviewer Lens:** `egm-style`
* **Affected Scope:** Line 453, Line 609
* **Discrepancy Description**: Line 453 states "Stateless worker to open the Side Panel on toolbar icon click via `chrome.sidePanel.setPanelBehavior`", which conflates declarative settings with imperative action handling. Line 609 uses the subjective descriptor "Enable rapid in-panel active recall sessions."
* **Rationale & Recommendation**: Replace with objective mechanism descriptions: "Registers declarative side panel opening behavior on action click" and "Renders daily flashcard queue with keyboard-driven SM-2 rating inputs."
