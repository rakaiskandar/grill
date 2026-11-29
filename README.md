<div align="center">
  <img src="src/shared/brand/grill.svg" alt="grill flame mark" width="84" height="84" />
  <h1>grill</h1>
  <p><strong>Stop skimming. Defend your understanding.</strong></p>
  <p>
    A local-first Chrome extension that turns research papers, PDFs, and technical documentation into active Socratic challenges, failure-driven flashcards, and grounded literature syntheses.
  </p>

  <p>
    <a href="https://firebasehybridaihackathon.devpost.com/">
      <img src="https://img.shields.io/badge/%23BuildHybridAI_2026-Firebase_AI_Logic-FF5A1F?style=flat-square" alt="#BuildHybridAI 2026" />
    </a>
    <img src="https://img.shields.io/badge/On--Device-Gemini_Nano-1D1D1F?style=flat-square" alt="On-Device Gemini Nano" />
    <img src="https://img.shields.io/badge/Cloud-Gemini_2.5_Flash-4285F4?style=flat-square" alt="Cloud Gemini 2.5 Flash" />
    <img src="https://img.shields.io/badge/Manifest-V3-34A853?style=flat-square" alt="Manifest V3" />
    <a href="LICENSE">
      <img src="https://img.shields.io/badge/License-Apache_2.0-blue?style=flat-square" alt="Apache 2.0 License" />
    </a>
  </p>
</div>

---

## Why `grill`?

Reading dense research papers, whitepapers, and technical documentation often creates an **illusion of competence**—highlighting passages or reading AI summaries feels productive, yet core mechanisms, trade-offs, and citations fade quickly.

Inspired by Matt Pocock's `/grill-me` workflow, `grill` flips passive reading into active verification:

* **Surface What Matters:** Automatically extracts the highest-leverage claims from the active webpage, remote PDF, or local PDF tab while ignoring front-matter and bibliographies.
* **Test Your Mental Model:** Launches an in-page Socratic overlay that challenges your explanation of each claim before revealing the answer.
* **Keep Only What You Miss:** Saves flashcards **only** when you miss a question, preventing deck bloat while supporting Anki and Markdown export.
* **Synthesize with Grounded Citations:** Lets you query topics across your reading library, inspect annotated source passages, copy formatted citations, and generate multi-source syntheses with clickable `[1]` citation links.

## Key Features

* **Automatic Active-Tab Extraction:** Detects and parses the current tab across HTML articles, technical documentation (`MDN`, `Docusaurus`, `Nextra`, `VitePress`), remote PDFs (`arXiv`), and local `file:///*.pdf` tabs with two-column spatial sorting and bibliography filtering.
* **Top-5 Priority Claim Triage:** Scores extracted passages by claim density and surfaces the five highest-value claims so you focus immediately on core mechanisms and trade-offs.
* **In-Page Socratic Grill Overlay:** Injects an isolated floating card overlay directly over your reading tab—evaluating your answers with up to two targeted follow-up probes and a manual *"Mark as Understood"* override.
* **Failure-Only Flashcard Deck & Export:** Automatically saves missed concepts to local `IndexedDB` with inline card editing, keyboard flip review (`Space`), optional Cloud Firestore sync, and one-click **Anki TSV** or **Markdown** export.
* **Topic-First Deep Dive & Grounded Synthesis:** Searches your ingested library by research topic, highlights matching passages alongside a built-in PDF/article reader, copies formatted **APA** or **BibTeX** citations, and synthesizes multi-source findings with clickable `[1]` citation chips.

## Hybrid AI Overview

`grill` uses **Firebase AI Logic** to balance local speed and privacy with cloud-scale synthesis:

* **On-Device (`Gemini Nano`):** Powers claim prioritization, single-claim Socratic interrogation, and flashcard distillation locally with low latency.
* **Cloud (`Gemini 2.5 Flash`):** Powers cross-document topic synthesis and serves as an automatic fallback when on-device AI is unavailable.
* **Firebase Services:** Uses **Remote Config** for routing thresholds, **App Check** for backend protection, and optional **Auth + Firestore** for multi-device deck sync.

For full system diagrams, extraction heuristics, state machines, and storage schemas, see [`docs/designs/`](docs/designs/).

## Getting Started

### Prerequisites
* **Node.js** 20+ and **npm**
* **Google Chrome** 139+
* A **Firebase Project** with Firebase AI Logic, App Check, Remote Config, Authentication, and Cloud Firestore enabled

### 1. Clone & Install

```bash
git clone [https://github.com/rakaiskandar/grill.git](https://github.com/rakaiskandar/grill.git)
cd grill
npm install
```

### 2. Configure Environment Variables

Copy `.env.example` to `.env.local` and fill in your Firebase credentials:

```bash
cp .env.example .env.local
```

```env
VITE_FIREBASE_API_KEY=your_api_key
VITE_FIREBASE_AUTH_DOMAIN=your_project.firebaseapp.com
VITE_FIREBASE_PROJECT_ID=your_project_id
VITE_FIREBASE_STORAGE_BUCKET=your_project.firebasestorage.app
VITE_FIREBASE_MESSAGING_SENDER_ID=your_sender_id
VITE_FIREBASE_APP_ID=your_app_id

# Optional: App Check debug token for local development and testing
VITE_FIREBASE_APPCHECK_DEBUG_TOKEN=your_debug_token
```

### 3. Build & Load in Chrome
```bash
npm run build:unpacked
```

1. Open `chrome://extensions/` and enable **Developer mode**.
2. Click **Load unpacked** and select the generated `dist/` directory.
3. *(Optional for local `file:///*.pdf` tabs)* Open `grill` **Details** and enable **Allow access to file URLs**.
4. *(Optional for local Gemini Nano)* Enable `chrome://flags/#prompt-api` and relaunch Chrome. Devices without local model support automatically fall back to Cloud Gemini 2.5 Flash.

## Scripts

```bash
npm test                # Run unit and component tests
npm run test:coverage   # Run tests with coverage report
npm run lint            # Type-check and lint
npm run build           # Build production extension bundle
```

## Documentation
* [Design Specifications & Architecture](docs/designs/)
* [Application Sitemap](docs/designs/SITEMAP.md)

## License
Open-source under the **Apache License 2.0** — see [LICENSE](LICENSE).