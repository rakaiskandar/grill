# Stage 8 Review Report: Intermediate Zoom Out Review

**Target:** `docs/designs/grill.md` (`lines 1-665`)  
**Mode:** REVIEW  
**Stage:** 8 (Intermediate Zoom Out)  
**Standard:** Zoom Out Standard (high-altitude simplicity, architectural minimalism, YAGNI, ecosystem reuse, fundamental trade-offs)  
**Reviewer:** `egm-zoom-out`  
**Date:** 2026-11-20

---

## Reviewer Status

| Reviewer | Status |
| --- | --- |
| `egm-zoom-out` | completed |

---

## High-Altitude Architectural Evaluation

The updated specification in `docs/designs/grill.md` represents a significant architectural improvement over the Stage 5 baseline:
1. **Decoupled Knowledge Asset Model:** Introducing the first-class `citations` store in IndexedDB alongside the negative-reinforcement `cards` store successfully resolves the core TRIZ contradiction. Grounded literature assets are captured immutably without requiring cognitive failure.
2. **Cohesive Hybrid Escalation:** The "Research & Citations" workspace (`CrossQuoteSynthesisResponse`) provides an authentic, high-value rationale for routing to Cloud Gemini 2.5 Flash via Firebase AI Logic, establishing a clean boundary between fast, atomic on-device probing (<200ms) and cloud multi-paper literature synthesis.
3. **Streamlined SM-2 & FSM Control:** The explicit 1-4 UI scale mapping to SM-2 formula parameters ($n=0, I=1$ failure reset) and the "Mark as Understood" FSM escape hatch eliminate state-machine deadlocks and unnecessary prompting cycles.
4. **Pruned Bespoke Code:** Dropping `glossary-extractor.ts` in favor of passing immediate paragraph context directly to the language model removes fragile regex heuristics and saves main-thread parsing latency.

---

## Prioritized Findings (Blockers -> Major -> Nits)

### 1. Lingering Cloud Firestore Sync vs. Local-First Hackathon Scope - Severity: Major
* **Reviewer Lens:** `egm-zoom-out`
* **Affected Scope:** `docs/designs/grill.md#L16-L17`, `L36-L37`, `L140-L142`, `L164-L165`, `L349-L352`, `L581-L585`, `L591-L595` (`src/firebase/auth.ts`, `src/firebase/sync-engine.ts`)
* **Discrepancy Description**:
  Despite the design explicitly declaring "grill" as an individual cognitive aid (Non-Goal #4) and providing comprehensive local export formats (Anki `.apkg`, TSV, Markdown tables in `src/storage/export-*`), the architecture still retains full Google Sign-In (`chrome.identity.launchWebAuthFlow`) and a bi-directional Cloud Firestore replication engine (`src/firebase/sync-engine.ts`) with Last-Write-Wins conflict resolution.
  In Chrome Manifest V3, implementing OAuth2 identity web flows, managing Firestore client connection lifecycles within an ephemeral Side Panel DOM, and handling offline reconciliation loops introduces substantial architectural surface area and external failure modes. This maintenance overhead does not advance the core hybrid AI interrogation and citation synthesis loops for the #BuildHybridAI 2026 hackathon MVP.
* **Rationale & Recommendation**:
  Apply YAGNI and prune `src/firebase/auth.ts` and `src/firebase/sync-engine.ts` from the core Phase 1 hackathon target files.
  - Keep Firebase AI Logic (Cloud Gemini 2.5 Flash), Firebase Remote Config, and Firebase App Check as the cloud foundation.
  - Maintain all primary persistence in IndexedDB (`grill_db`) with local Anki/JSON exports for cross-device portability.
  - Move bi-directional Firestore cloud synchronization to Section "Future Improvements".

---

### 2. Ghost Reference to Document Glossary Extractor in CUJ 1 - Severity: Nit
* **Reviewer Lens:** `egm-zoom-out`
* **Affected Scope:** `docs/designs/grill.md#L60` (CUJ 1)
* **Discrepancy Description**:
  CUJ 1 still states: *"extracts matching definitions from the document glossary, and prompts the user..."*. However, `glossary-extractor.ts` was deliberately removed from the file list and architecture in accordance with Alternative G (relying on immediate paragraph context).
* **Rationale & Recommendation**:
  Update CUJ 1 wording to maintain internal consistency: change *"extracts matching definitions from the document glossary"* to *"captures immediate surrounding paragraph context to resolve domain terminology"*.

---

### 3. App Check Custom Token Provider Server Dependency - Severity: Nit
* **Reviewer Lens:** `egm-zoom-out`
* **Affected Scope:** `docs/designs/grill.md#L16-L17`, `L140`, `L172-L173`, `L577-L580` (`src/firebase/app-check.ts`)
* **Discrepancy Description**:
  The architecture specifies a "Firebase App Check Custom Provider validating an extension-signed token exchange backend for production builds." Building and hosting a bespoke token exchange backend server introduces an external infrastructure dependency for a client-only Chrome Extension hackathon submission.
* **Rationale & Recommendation**:
  Clarify in Section 1 and `src/firebase/app-check.ts` that development and hackathon demonstrations rely on the App Check Debug Provider, and mark the custom server-side token exchange backend as an optional enterprise production deployment target.

---

## Ideal Final Result (IFR) Scorecard

| IFR Dimension | Status | Notes |
| --- | :---: | --- |
| **Zero Manual Ingestion Overhead** | ✅ Strong | PDF streamer, arXiv HTML pre-check, and DOM selection extract text & metadata automatically. |
| **Frictionless Active Recall** | ✅ Strong | On-device Gemini Nano (<200ms) with strict 2-probe cap and manual override. |
| **Knowledge Asset Permanence** | ✅ Strong | Grounded citations are stored independently in IndexedDB with multi-entry topic indexing. |
| **Grounded Literature Synthesis** | ✅ Strong | Cloud Gemini 2.5 Flash synthesizes topics with verifiable interactive citation chips `[1]`. |
| **Architectural Minimalism** | 🟡 Acceptable (with Major fix) | Cleaned up glossary regex; eliminating Firestore sync engine will achieve optimal hackathon minimalism. |

---

## Summary & Handoff
- **Reviewers:** `egm-zoom-out` (completed)
- **Severity Breakdown:** 0 Blocker, 1 Major (Firestore sync engine pruning), 2 Nits (CUJ 1 glossary mention, App Check custom provider clarification).
- **Readiness:** The architecture is structurally sound, highly cohesive, and ready for Stage 9 upon pruning the redundant cloud sync engine.
