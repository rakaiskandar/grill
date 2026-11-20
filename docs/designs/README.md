# Design Documents

This directory contains the Living Technical Specifications for **grill**, managed under the Elephant-Goldfish Model (EGM) Spec-Driven Development framework.

## Document Index

See [SITEMAP.md](SITEMAP.md) for the active registry of all approved design documents.

*   [grill.md](grill.md) - Manifest V3 Chrome Extension Side Panel for Socratic interrogation and active recall flashcards using Firebase AI Logic hybrid inference.

## Lifecycle & Contribution Rules
1.  **Drafting**: New designs originate from `/egm:egm-brainstorm` and are compiled via `/egm:egm-draft` into `design_draft.md`.
2.  **Review**: Designs undergo multi-stage Goldfish review via `/egm:egm-review <path>` across independent auditor lenses before implementation.
3.  **Approval & Archival**: Approved specifications are checked in under `docs/designs/<feature>.md` and registered in `SITEMAP.md`.
4.  **Implementation**: All code changes in Stage 2 PRs must adhere strictly to the target files and verification plan documented in the approved design document.
