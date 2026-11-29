# Grill

Grill is a Chrome extension that helps students and self-directed learners check what they remember from a web page or PDF. It asks questions tied to the source. A missed answer becomes a flashcard with the original question, a grounded explanation, and a link back to the evidence.

Built for the **Web (Chrome)** track of [#BuildHybridAI 2026](https://firebasehybridaihackathon.devpost.com/).

## What Grill does

- **Grill Me** opens a recall question about a captured passage and can ask up to two follow-ups. Use **Mark as Understood** to override a verdict.
- **Deep Dive** answers a topic question with numbered citations. Select a citation to find the supporting passage or PDF page. Use **Grill Me on This** to practice an insight backed by a captured passage.
- **Deck and References** let you review and edit saved flashcards, revisit source excerpts, copy APA or BibTeX citations, and export cards as Anki TSV or Markdown.

## Run the hackathon build

Use desktop Google Chrome, Node.js 24.12 or newer, and a Firebase test project. For on-device inference, Chrome must support the Prompt API and have Gemini Nano ready. Check Chrome's model status at `chrome://on-device-internals`. [Firebase Chrome setup](https://firebase.google.com/docs/ai-logic/hybrid/web/get-started)

1. Register a web app in your Firebase test project and enable **Firebase AI Logic** with the **Gemini Developer API**.
2. Copy [.env.example](.env.example) to `.env.local`. Set `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_PROJECT_ID`, and `VITE_FIREBASE_APP_ID` from that web app's config. Set `VITE_FIREBASE_APPCHECK_DEBUG_TOKEN=true` to generate a debug token for the browser profile.
3. From the repository root, run the following commands.
```sh
npm ci
npm run build:unpacked
```
4. Open `chrome://extensions`, turn on **Developer mode**, choose **Load unpacked**, and select `dist`. Pin Grill to the toolbar. After rebuilding, reload Grill from the extensions page and refresh the source tab. [Chrome installation guide](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world#load-unpacked)
5. Open **Deep Dive** on a source and open DevTools in the workspace. Enter a topic and click **Explore** to trigger App Check. In the Firebase console, open **App Check**, select your web app, and register the token from the console log under **Manage debug tokens**. Retry **Explore** after registration. A fresh Chrome profile can generate a different token. Keep tokens and local configuration out of public source, builds, and recordings. [Firebase debug provider guide](https://firebase.google.com/docs/app-check/web/debug-provider)

## Walkthrough

Start with the [MDN guide to HTTP caching](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/Caching). To try an academic source, use one of the full-text examples below.

1. **Try on-device recall.** On a Chrome profile with Gemini Nano ready, select **On-Device Nano** from the popup's engine menu. Choose **Grill Me**, then answer the question. Open **View source** or **View source excerpt** to check the passage. To verify offline grading, let the question load before disconnecting, then submit your answer.
2. **Verify the cloud path.** With App Check configured and the network connected, select **Cloud Gemini** and open **Grill Me** again. Select **Auto (Hybrid)** on a profile where Nano is unavailable to exercise the fallback path.
3. **Follow the evidence.** Open **Deep Dive** on the caching guide and explore `How does cache revalidation work?`. Click a numbered citation, then use **Grill Me on This** to ask a question about a supported insight.
4. **Find a missed question.** In a Grill session, submit an incomplete answer and respond to any follow-ups. When the answer is graded as missed, open **Deck** after the save confirmation and inspect **Original source** on the saved card.

## How Grill uses Firebase

| Mode | Behavior |
| --- | --- |
| **On-Device Nano** | Firebase AI Logic runs eligible Grill questions and evaluations in `ONLY_ON_DEVICE` mode. The extension needs Firebase web app configuration at build time. Once Chrome has the model, prompt generation can run offline. |
| **Auto (Hybrid)** | Grill checks Nano availability and the local prompt budget before trying on-device inference. If the local route is unavailable, over budget, or fails, Grill can fall back to the App Check-protected cloud route. |
| **Cloud Gemini** | Grill skips Nano and sends questions and evaluations through Firebase AI Logic in `ONLY_IN_CLOUD` mode. |
| **Deep Dive** | Clicking **Explore** authorizes sending captured source text and the topic to Cloud Gemini. Sending the original PDF requires the separate PDF opt-in. |

The default cloud model is Gemini 3.5 Flash-Lite. Firebase Remote Config can update that model and the local prompt budget, which defaults to 1,200 tokens. Grill rereads the saved engine preference for questions and evaluations. If it cannot read the preference or the value is invalid, Grill uses Nano-only mode. [Inference router](src/ai/hybrid-router.ts) · [On-device SDK call](src/ai/nano-client.ts) · [Cloud SDK call](src/ai/cloud-gemini-client.ts)

Grill stores source captures, PDF files, and cards in IndexedDB. Optional Google sign-in enables Firestore sync for deck cards, their cached quotes, and review records. [Deck sync implementation](src/firebase/sync-engine.ts)

## Read a research paper

| Source | Example | What to expect |
| --- | --- | --- |
| Full-text HTML | [Attention Is All You Need on ar5iv](https://ar5iv.labs.arxiv.org/html/1706.03762) or [an open-access PLOS Medicine article](https://journals.plos.org/plosmedicine/article?id=10.1371/journal.pmed.0020124) | Open the article and choose **Deep Dive**. Full-text pages usually yield more evidence than an abstract. On recognized `arxiv.org` abstract and HTML URLs, Grill tries the corresponding PDF first. |
| Remote PDF | [Attention Is All You Need, arXiv PDF](https://arxiv.org/pdf/1706.03762v7) | Open a direct PDF link. Embedded viewers, access checks, and rate limits can block PDF capture. If the fetch fails, Grill tries readable text from the active page. |
| Local PDF | Download the arXiv PDF above and open it from disk in Chrome | In `chrome://extensions`, open Grill's **Details** and enable **Allow access to file URLs**. Use a PDF with selectable text. |

### Extraction limits

- Grill stores up to 60 passages per capture, so long papers may have uncaptured sections. **Original excerpts** follows capture order. Select a passage to expand it and navigate to the source.
- PDF.js supplies the text layer and positions. Grill estimates column and paragraph order from those positions. Tables, figures, footnotes, equations, and unusual layouts can cause incomplete or out-of-order excerpts. Image-only scans need a text layer or an external OCR pass. Some PDF citations can jump only to a page.
- Deep Dive caps captured source text at 160,000 characters. The opt-in to send an already captured original PDF has a separate limit of 10 MB and 300 pages.

### Future improvements

- Use section and layout cues to separate body text from captions, footnotes, and tables.
- Show how much of the paper was captured and flag passages with uncertain reading order.
- Expand extraction tests across publishers and PDF layouts, with fixtures for equations, multi-column pages, and paragraphs split at page breaks.

## Development and production

Grill uses Manifest V3, TypeScript, React, Vite, and Tailwind. The content script captures readable page text, and extension documents handle PDF parsing, rendering, and Grill sessions. The service worker handles extension events. PDF.js and its worker are bundled with the extension. See the [active design specification](docs/designs/grill-v2.md) and [design index](docs/designs/SITEMAP.md).

```sh
npm run build
npm test
npm run lint
```

For production cloud inference, deploy a provider that verifies the caller and issues App Check tokens, then set `VITE_FIREBASE_APPCHECK_ENDPOINT` to its HTTPS URL before running `npm run build`. The production build ignores the debug token setting. [App Check client](src/firebase/app-check.ts) · [Firebase custom provider guide](https://firebase.google.com/docs/app-check/custom-provider)

## License

[Apache License 2.0](LICENSE)
