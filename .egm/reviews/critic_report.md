# Critic Review Report (Stage 7): docs/designs/grill.md (Lines 1-377)

**Target:** [docs/designs/grill.md](docs/designs/grill.md) (`lines 1-377`)
**Reviewers:** `egm-design`, `egm-structural`, `egm-style`
**Date:** 2026-11-20

## Reviewer Status

| Reviewer | Status |
| --- | --- |
| `egm-design` | completed |
| `egm-structural` | completed |
| `egm-style` | completed |

## Severity Breakdown
- 🔴 **Blocker**: 2
- 🟡 **Major**: 5
- 🟢 **Nit**: 3

---

## Prioritized Findings (Blockers -> Major -> Nits)

### 1. SM-2 Ease Factor Depreciation Lock & Undefined Failure Behavior - Severity: Blocker
* **Reviewer Lens:** `egm-design`
* **Affected Scope:** [docs/designs/grill.md#L286-L294](docs/designs/grill.md#L286-L294) (and [docs/designs/grill.md#L81](docs/designs/grill.md#L81), [docs/designs/grill.md#L284](docs/designs/grill.md#L284))
* **Discrepancy Description**: The specification fixes the review rating UI to a 1-4 scale (`1-4 to grade` in line 81 and `rating (1-4)` in line 284), but plugs `rating` directly into the classic 6-point SuperMemo formula: `EF' = EF + (0.1 - (5 - rating) * (0.08 + (5 - rating) * 0.02))` (line 291). When a user awards a perfect rating of 4, `(5 - 4) = 1`, resulting in `EF' = EF + (0.1 - 0.10) = EF + 0.0`. Under this calculation, the Ease Factor can never increase; it can only decay or stagnate. Additionally, lines 286-294 omit what occurs when a card receives a failing grade (rating 1 or 2).
* **Rationale & Recommendation**: Spaced repetition scheduling breaks if the Ease Factor cannot reward strong recall, locking decks into perpetual interval stagnation. Explicitly define the mapping from the 4-point rating scale to the 0-5 SM-2 scale (e.g., `rating_sm2 = rating + 1`, mapping `1 -> 2`, `2 -> 3`, `3 -> 4`, `4 -> 5`) or adjust the polynomial coefficients for a 4-point domain. Furthermore, explicitly document that on failing ratings (1 or 2), `repetition` resets to `0` and `interval` resets to `1` day.

### 2. Absence of Academic Citation Schema and Grounded Quote Query Model - Severity: Blocker
* **Reviewer Lens:** `egm-design`
* **Affected Scope:** [docs/designs/grill.md#L166-L194](docs/designs/grill.md#L166-L194), [docs/designs/grill.md#L274-L285](docs/designs/grill.md#L274-L285)
* **Discrepancy Description**: Per user requirements, quotes represent grounded academic citations (document title, authors, DOI/URL, page/paragraph locator, citation key) that can be queried by research topic or paper title for NotebookLM-style cross-paper synthesis with inline citation chips. In Section 2 (Extraction Pipeline) and Section 5 (Storage Schema), there is no metadata extraction mechanism (e.g., parsing Google Scholar metadata tags, arXiv identifiers, PDF metadata dictionaries, or DOI headers). Furthermore, IndexedDB `grill_db` defines only `documents`, `cards`, and `reviews` stores; quotes are not stored as queryable entities, making topic-based retrieval and inline citation generation structurally impossible.
* **Rationale & Recommendation**: Introduce a first-class `CitationQuote` interface and a dedicated `citations` object store in IndexedDB indexed by `documentId`, `topic`, and `citationKey`. Add an academic metadata extraction step in Tier 1 and Tier 2 extraction pipelines to extract DOI, author list, paper title, and page/paragraph locators so that Cloud Gemini cross-quote synthesis can generate verified inline citation chips.

### 3. Missing Manual Override Escape Hatch in Socratic FSM Diagram - Severity: Major
* **Reviewer Lens:** `egm-design` / `egm-structural`
* **Affected Scope:** [docs/designs/grill.md#L199-L219](docs/designs/grill.md#L199-L219)
* **Discrepancy Description**: Line 239 specifies a critical manual override escape hatch ("Mark as Understood", hotkey `Cmd/Ctrl + Enter`) allowing users to override false failures and discard pending cards. However, the Socratic state diagram in lines 199-219 omits this transition entirely, showing terminal exits reachable only via model verdicts (`mastered` or `missed`).
* **Rationale & Recommendation**: Update the Mermaid state diagram to include the `Override` event transitioning from `Evaluating`, `Probing1`, `Probing2`, and `Missed` directly to `Mastered` (or an explicit `Overridden` state) before exiting to `[*]`.

### 4. Underspecified Pre-Inference Token Counting for Local Routing - Severity: Major
* **Reviewer Lens:** `egm-design`
* **Affected Scope:** [docs/designs/grill.md#L245-L260](docs/designs/grill.md#L245-L260)
* **Discrepancy Description**: The hybrid routing flow checks `Input Tokens > max_local_tokens (1200)` before inspecting `LanguageModel.availability()` and initializing Gemini Nano. However, Chrome Built-in AI Prompt API lacks a global static token counter prior to session creation; `session.countPromptTokens()` requires an existing active session. The specification does not detail how the hybrid router estimates tokens before session instantiation.
* **Rationale & Recommendation**: Document the pre-inference token estimation mechanism used by the Hybrid Router (e.g., a fast local heuristic of ~4 characters per token or a persistent pooled `ModelClient` instance calling `session.countPromptTokens()`) before dispatching to Cloud Gemini.

### 5. App Check Production Attestation Strategy Undefined for Chrome MV3 - Severity: Major
* **Reviewer Lens:** `egm-design`
* **Affected Scope:** [docs/designs/grill.md#L16](docs/designs/grill.md#L16), [docs/designs/grill.md#L137](docs/designs/grill.md#L137), [docs/designs/grill.md#L351](docs/designs/grill.md#L351)
* **Discrepancy Description**: The architecture specifies Firebase App Check with debug token support. While debug tokens function in development, standard App Check providers (Play Integrity, App Attest, reCAPTCHA Enterprise) do not natively attest Chrome Extension MV3 origin contexts in production without custom token exchange infrastructure.
* **Rationale & Recommendation**: Clarify the App Check attestation provider for production builds (e.g., Firebase App Check Custom Provider validating an extension-signed JWT, or limiting App Check enforcement to authenticated user sessions) to avoid deployment failures upon transitioning from debug builds.

### 6. Resolved Items Placed in Open Questions Section - Severity: Major
* **Reviewer Lens:** `egm-structural`
* **Affected Scope:** [docs/designs/grill.md#L42-L50](docs/designs/grill.md#L42-L50)
* **Discrepancy Description**: The "Open Questions" section lists two questions (Session Lifecycle and App Check Token Refresh), both of which are already marked as resolved with concrete implementation details. Retaining resolved questions under "Open Questions" obscures genuine unresolved architectural questions.
* **Rationale & Recommendation**: Move resolved items to Section 1 (Architecture & Component Topology) or a dedicated "Architectural Decisions" subsection, and populate "Open Questions" with genuine open questions (e.g., Prompt API token counting API evolution, high-DPI two-column gutter variance in scanned PDFs).

### 7. Storage Quota & Eviction Policy Inaccuracy - Severity: Major
* **Reviewer Lens:** `egm-design`
* **Affected Scope:** [docs/designs/grill.md#L330-L332](docs/designs/grill.md#L330-L332)
* **Discrepancy Description**: Alternative E states that IndexedDB provides storage with "zero arbitrary quota constraints." In Chromium MV3, temporary IndexedDB storage is bound by origin storage limits (up to 60% of disk space) and can be evicted under disk pressure unless persistent storage permission is acquired.
* **Rationale & Recommendation**: Correct the statement to reflect Chromium IndexedDB storage quotas accurately, and add an architectural requirement in Section 5 to request `navigator.storage.persist()` during initialization to safeguard user flashcards and review logs.

### 8. Use of Decorative and Promotional Adjectives (Plain-English Rule Violations) - Severity: Nit
* **Reviewer Lens:** `egm-style`
* **Affected Scope:** [docs/designs/grill.md#L29](docs/designs/grill.md#L29), [docs/designs/grill.md#L81](docs/designs/grill.md#L81), [docs/designs/grill.md#L325](docs/designs/grill.md#L325), [docs/designs/grill.md#L350](docs/designs/grill.md#L350), [docs/designs/grill.md#L361](docs/designs/grill.md#L361)
* **Discrepancy Description**: Several passages contain decorative adverbs or promotional descriptors: "Zero-Friction In-Situ Extraction" (line 29), "download a clean `.apkg`" (line 81), "delivers instantaneous feedback and total privacy" (line 325), "Zero Cloud Data Leakage" (line 350), and "falls back seamlessly to Cloud Gemini" (line 361).
* **Rationale & Recommendation**: Align with plain-English engineering standards by removing promotional terminology: replace "Zero-Friction" with "Direct In-Situ Extraction", "clean `.apkg`" with "standard `.apkg`", "instantaneous feedback and total privacy" with "sub-200ms feedback and local execution", "Zero Cloud Data Leakage" with "On-Device Processing by Default", and "seamlessly" with "automatically".

### 9. Ambiguous Claim Density Scoring Heuristic - Severity: Nit
* **Reviewer Lens:** `egm-style` / `egm-design`
* **Affected Scope:** [docs/designs/grill.md#L63](docs/designs/grill.md#L63), [docs/designs/grill.md#L117](docs/designs/grill.md#L117)
* **Discrepancy Description**: The triage pipeline is described as scoring claims on "Claim Density and Novelty" to select the top 5 quotes, but the scoring heuristic or criteria (e.g., presence of causal connectives, numerical metrics, glossary density, or sentence length) are not defined.
* **Rationale & Recommendation**: Provide a 1-2 sentence specification of the density scoring heuristic (e.g., weighted sum of glossary term matches, statistical citations, and causal indicators such as "because", "demonstrates", "yields").

### 10. Subjective Prompt Length Directive - Severity: Nit
* **Reviewer Lens:** `egm-style`
* **Affected Scope:** [docs/designs/grill.md#L237](docs/designs/grill.md#L237)
* **Discrepancy Description**: Line 237 states: "Nano outputs a concise follow-up probe." The descriptor "concise" is subjective and non-normative.
* **Rationale & Recommendation**: Replace with objective, measurable guidance: "Nano outputs a single follow-up probe question limited to a maximum of 25 words."
