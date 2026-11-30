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
    <img src="https://img.shields.io/badge/Cloud-Gemini_3.5_Flash_Lite-4285F4?style=flat-square" alt="Cloud Gemini 3.5 Flash Lite" />
    <img src="https://img.shields.io/badge/Manifest-V3-34A853?style=flat-square" alt="Manifest V3" />
    <a href="LICENSE">
      <img src="https://img.shields.io/badge/License-Apache_2.0-blue?style=flat-square" alt="Apache 2.0 License" />
    </a>
  </p>
</div>

<img src="src/shared/brand/image-3.png" alt="image 3" />

## Why `grill`?

Reading dense research papers, whitepapers, and technical documentation often creates an **illusion of competence** highlighting passages or reading AI summaries feels productive, yet core mechanisms, trade-offs, and citations fade quickly.

Inspired by Matt Pocock's `/grill-me` workflow, `grill` flips passive reading into active verification:

* **Surface What Matters:** Automatically extracts the highest-leverage claims from the active webpage, remote PDF, or local PDF tab while ignoring front-matter and bibliographies.
* **Test Your Mental Model:** Launches an in-page Socratic overlay that challenges your explanation of each claim before revealing the answer.
* **Keep Only What You Miss:** Saves flashcards **only** when you miss a question, preventing deck bloat while supporting Anki and Markdown export.
* **Synthesize with Grounded Citations:** Lets you query topics across your reading library, inspect annotated source passages, copy formatted citations, and generate multi-source syntheses with clickable `[1]` citation links.

## Key Features

* **Automatic Active-Tab Extraction:** Detects and parses the current tab across HTML articles, technical documentation (`MDN`, `Docusaurus`, `Nextra`, `VitePress`), remote PDFs (`arXiv`), and local `file:///*.pdf` tabs with two-column spatial sorting and bibliography filtering.
* **Priority Claim Triage:** Scores extracted passages by claim density and surfaces the five highest-value claims so you focus immediately on core mechanisms and trade-offs.
* **In-Page Socratic Grill Overlay:** Injects an isolated floating card overlay directly over your reading tab—evaluating your answers with up to two targeted follow-up probes and a manual *"Mark as Understood"* override.
* **Failure-Only Flashcard Deck & Export:** Automatically saves missed concepts to local `IndexedDB` with inline card editing, keyboard flip review (`Space`), optional Cloud Firestore sync, and one-click **Anki TSV** or **Markdown** export.
* **Topic-First Deep Dive & Grounded Synthesis:** Searches your ingested library by research topic, highlights matching passages alongside a built-in PDF/article reader, copies formatted **APA** or **BibTeX** citations, and synthesizes multi-source findings with clickable `[1]` citation chips.

## Hybrid AI Overview

`grill` uses **Firebase AI Logic** to balance local speed and privacy with cloud-scale synthesis:

* **On-Device (`Gemini Nano`):** Powers claim prioritization, single-claim Socratic interrogation, and flashcard distillation locally with low latency.
* **Cloud (`Gemini 3.5 Flash Lite`):** Powers cross-document topic synthesis and serves as an automatic fallback when on-device AI is unavailable.
* **Firebase Services:** Uses **Remote Config** for routing thresholds, **App Check** for backend protection, and optional **Auth + Firestore** for multi-device deck sync.

For full system diagrams, extraction heuristics, state machines, and storage schemas, see [`docs/designs/`](docs/designs/).

## Current Limitations
* **Single-Page / Single-Tab Ingestion Scope:** Extraction operates on the currently active browser tab only. Multi-page documentation sites or sources requiring navigation across nested sidebar links, separate routes, or multiple open browser tabs cannot be crawled or ingested automatically in a single pass.
* **Title & Author Metadata Extraction:** Not all local PDFs (`file:///*.pdf`) and remote PDFs or website contain complete or standardized embedded document metadata dictionaries, which may result in fallback titles or missing author fields when academic tags are absent.
* **Remote PDF Source Coverage:** Direct remote PDF ingestion is currently optimized for open preprint endpoints like `arXiv` (`arxiv.org/pdf/*` and `arxiv.org/html/*`). Other remote PDF hosts—particularly paywalled academic publishers or session-gated endpoints—may block direct fetching and fall back to active-tab DOM capture.
* **Text-Layer Requirement:** Extraction relies on selectable text streams and DOM structures; image-only scanned PDFs without an embedded text layer are not parsed.

## Future Improvements
* **Multiple Batch Ingestion:** Support selecting and ingesting multiple local PDFs or browser tabs simultaneously into a unified workspace session for faster literature review setup.
* **OCR Pipeline for Precision Extraction:** Integrate optical character recognition (OCR) to extract clean text, mathematical notation, and layout structure from scanned PDFs and complex multi-column documents.
* **Cross-Paper Contradiction Detection:** Surface automated Socratic challenges when a newly ingested paper contradicts claims verified in previously read literature.

## Getting Started

### Prerequisites
* **Node.js** 20+ and **npm**
* **Google Chrome** 139+
* A **Firebase Project** with Firebase AI Logic, App Check, Remote Config, Authentication, and Cloud Firestore enabled

### Device requirements for on-device Gemini Nano

Use an up-to-date **desktop Chrome**, version **139 or later**, with the Prompt API available in the extension context. Grill checks `LanguageModel.availability()` before starting local inference. [Firebase platform requirements](https://firebase.google.com/docs/ai-logic/hybrid/web/get-started)

| Component | Requirement |
| --- | --- |
| Operating system | Windows 10/11, macOS 13+, Linux, or Chromebook Plus running ChromeOS platform 16389.0.0+ |
| Compute | GPU with **more than 4 GB VRAM**, or CPU with **16 GB RAM and at least 4 cores** |
| Storage | **22 GB free** on the drive containing the Chrome profile for initial setup |
| Network | An unmetered connection for the initial model download |

Chrome currently supports these foundation models on desktop and Chromebook Plus. Chrome may remove the downloaded model if free storage falls below 10 GB. Check model status in `chrome://on-device-internals`. [Chrome hardware requirements](https://developer.chrome.com/docs/ai/get-started#required_hardware)

For Firebase's local development setup, enable `chrome://flags/#prompt-api-for-gemini-nano-multimodal-input` if available, then restart Chrome. [Firebase setup instructions](https://firebase.google.com/docs/ai-logic/hybrid/web/get-started#step-1-set-up-chrome-and-the-prompt-api-for-on-device-inference)

In Grill, select **On-Device Nano** and allow the first model download to finish. Grill currently requests English text input and output. Once installed and available, Nano can generate locally offline. **Auto (Hybrid)** permits cloud fallback when local inference is unavailable. **Cloud Gemini** uses the configured Firebase cloud model. Cloud inference requires connectivity and Firebase configuration.

### 1. Clone & Install

```bash
git clone https://github.com/rakaiskandar/grill.git
cd grill
npm install
```

### 2. Configure Environment Variables

Copy `.env.example` to `.env.local` and fill in your Firebase credentials:

```bash
cp .env.example .env.local
```

### 3. Build & Load in Chrome
```bash
npm run build:unpacked
```

1. Open `chrome://extensions/` and enable **Developer mode**.
2. Click **Load unpacked** and select the generated `dist/` directory.
3. *(Optional for local `file:///*.pdf` tabs)* Open `grill` **Details** and enable **Allow access to file URLs**.
4. For local Gemini Nano, follow the device requirements and setup above, then select **On-Device Nano** in Grill. Select **Auto (Hybrid)** to permit cloud fallback.

### 4. Configure Google sign-in once for all judges

The public `key` in [manifest.json](manifest.json) keeps unpacked builds on the same extension ID across machines and folder paths. Keep this key unchanged when sharing or rebuilding Grill. [Chrome manifest key documentation](https://developer.chrome.com/docs/extensions/reference/manifest/key)

- Extension ID: `kfljphlhdhkgkeobkpjbmhedkdaoojlm`
- OAuth redirect: `https://kfljphlhdhkgkeobkpjbmhedkdaoojlm.chromiumapp.org/`

In Google Cloud Console, open **Google Auth Platform > Clients** and select the **Web application** client matching `VITE_GOOGLE_OAUTH_CLIENT_ID`. Add the exact OAuth redirect above to **Authorized redirect URIs**, including its trailing slash, and save. The callback must match exactly. [Google redirect requirements](https://developers.google.com/identity/protocols/oauth2/javascript-implicit-flow)

Build with `npm run build:unpacked` and share the resulting `dist/` folder with judges. They load that folder through `chrome://extensions`; they do not need their own OAuth client or environment file. Confirm the displayed extension ID matches the value above. Rebuild before distributing if environment configuration changes, since Vite embeds it at build time.

Configure the OAuth audience to permit the judging accounts. Keep App Check configured for the distributed build as described in [.env.example](.env.example); a stable extension ID does not grant App Check access. Only distribute a development debug token for the intended demonstration.

If you previously loaded Grill without the shared key, the new ID has separate local storage and sign-in state. Export any needed cards from the old installation before removing it. The public key is safe to distribute; no private signing key is included. A later Chrome Web Store release must reconcile the store's public key before changing this identity.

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
