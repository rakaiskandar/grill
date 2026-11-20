# Goldfish Annotated Review Report

**Status:** resolved
**Target:** `docs/designs/grill.md` (`lines 1-377`)
**Review Stage:** Stage 7 (Critic Review Resolution)
**Date:** 2026-11-20
**Resolution Summary:** 10 PROPOSE FIX items accepted and applied. 0 contested. 0 escalated. 0 declined.

## Prioritized Findings & AI Suggestions

### 1. SM-2 Ease Factor Depreciation Lock & Undefined Failure Behavior [`egm-design`] - Severity: Blocker
*   **Status:** RESOLVED - Applied 1-4 scale mapping (`rating_sm2 = rating + 1`) and reset conditions ($n=0, I=1$) to Section 5.2.

### 2. Absence of Academic Citation Schema and Grounded Quote Query Model [`egm-design`] - Severity: Blocker
*   **Status:** RESOLVED - Added first-class `citations` store in IndexedDB schema, metadata extraction in extraction pipeline, and NotebookLM-style "Research & Citations" workspace with `CrossQuoteSynthesisResponse`.

### 3. Missing Manual Override Escape Hatch in Socratic FSM Diagram [`egm-design` / `egm-structural`] - Severity: Major
*   **Status:** RESOLVED - Updated Mermaid state diagram with "Mark as Understood" override transitions from all questioning and failure states to Mastered.

### 4. Underspecified Pre-Inference Token Counting for Local Routing [`egm-design`] - Severity: Major
*   **Status:** RESOLVED - Documented pre-inference character heuristic (`Math.ceil(length / 4)`) validated against cached session `countPromptTokens()` in Section 4.

### 5. App Check Production Attestation Strategy Undefined for Chrome MV3 [`egm-design`] - Severity: Major
*   **Status:** RESOLVED - Documented App Check Debug Provider for development and Custom Provider with token exchange backend for production in Section 1.

### 6. Resolved Items Placed in Open Questions Section [`egm-structural`] - Severity: Major
*   **Status:** RESOLVED - Moved Session Lifecycle and App Check Token Refresh to Architectural Decisions; populated Open Questions with forward-looking gutter detection and token API items.

### 7. Storage Quota & Eviction Policy Inaccuracy [`egm-design`] - Severity: Major
*   **Status:** RESOLVED - Corrected IndexedDB description to reflect Chromium origin storage limits and added `navigator.storage.persist()` initialization requirement.

### 8. Use of Decorative and Promotional Adjectives (Plain-English Rule Violations) [`egm-style`] - Severity: Nit
*   **Status:** RESOLVED - Replaced promotional terminology with objective technical phrasing throughout.

### 9. Ambiguous Claim Density Scoring Heuristic [`egm-style` / `egm-design`] - Severity: Nit
*   **Status:** RESOLVED - Defined explicit mathematical density formula $S = 2 N_{\text{terms}} + 3 N_{\text{metrics}} + 1.5 N_{\text{causal}}$ in Section 2.

### 10. Subjective Prompt Length Directive [`egm-style`] - Severity: Nit
*   **Status:** RESOLVED - Bounded probe length to a maximum of 25 words in Section 3.
