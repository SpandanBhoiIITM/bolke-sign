# Bolke Sign · बोलके साइन

**Understand any document before you sign it, just by speaking and listening.**

People across India sign papers they can't read: loan agreements, rent deeds, hospital consent forms. Bolke Sign reads the document out loud in **11 Indian languages** (Hindi, English, Bengali, Marathi, Telugu, Tamil, Gujarati, Odia, Kannada, Malayalam, Punjabi), **warns about the dangerous parts first**, answers spoken questions using only what the document says, lets the family check it on WhatsApp, and saves a spoken "I understood, I agree" receipt on the phone.

Built for the Scaler × Wispr Flow **Build for Bharat** hackathon, Round 2.

![Bolke Sign screens: home, spoken risk warnings, voice Q&A with Wispr Flow, spoken consent](docs/screens.png)

| Warnings spoken first | Answers from the document |
|---|---|
| ![Risk warnings](docs/2_risks.png) | ![Voice answer](docs/5_answer.png) |

---

## Features

- 🌐 **11 languages** with a big first-run language picker: हिन्दी, English, বাংলা, मराठी, తెలుగు, தமிழ், ગુજરાતી, ଓଡ଼ିଆ, ಕನ್ನಡ, മലയാളം, ਪੰਜਾਬੀ. It switches automatically when you speak in a different script.
- 📷 **Multi-page photo OCR** in the browser (English + Hindi + the chosen language's script).
- 🚦 **Risk meter**: high, medium or low danger at a glance, with ⛔ and ⚠️ counts.
- ⛔ **Warnings spoken first**: the top 3 risks before any summary. Tap any card to hear it again and see the exact line highlighted.
- 💰 **Paise ka hisaab (money breakdown)**: total interest, total to repay, monthly outgo, deposit at risk, and what 30 days of late penalty would cost.
- ❓ **Questions to ask before signing**: polite questions generated from the risks, with a button that **plays them aloud to the lender or agent**.
- 🎙️ **Ask anything by voice** (built-in mic or Wispr Flow). Money and date questions are confirmed first ("…sahi?"). Answers come only from the document.
- ⚡ **Quick-question chips** in every language.
- 👨‍👩‍👧 **WhatsApp family check** and ✍️ **spoken consent receipt** stored only on the phone.
- 🔠 **A+ large-text mode**, slow speech, and "say again" replay.

## Run it (one command)

```bash
git clone <this-repo-url>
cd bolke-sign
docker compose up --build
```

Open **http://localhost:3000**.

- **No API key is needed.** Without a key the app runs a built-in offline analyzer. The main screen and the full demo flow work straight away.
- A `.env` file is **not** required. To turn on the AI layer, copy `.env.example` to `.env`, fill in one key, and restart.

Without Docker (Node 18+, no `npm install` needed, because there are zero dependencies):

```bash
node server.js      # then open http://localhost:3000
npm test            # runs the analyzer tests
```

> The microphone and camera need `localhost` or HTTPS. Voice input works best in **Chrome** (desktop or Android). In browsers without speech recognition, the app shows tap-able questions instead.

## Try the demo in 60 seconds

1. Open the app and pick a language (हिन्दी / English / मराठी / தமிழ்).
2. Tap a **demo document**: 💰 moneylender loan, 🏠 rent agreement, or 🏥 hospital consent form. Or tap **📷** and photograph a real document (one or several pages).
3. The app **speaks the top 3 risks first**, then a simple summary. Example for the loan: *"Ruko, teen zaroori baatein. Ek: byaaj 3% mahina likha hai, matlab saal ka lagbhag 36%…"*
4. Tap any red/yellow card to **hear it again and see the exact original line highlighted** in the document.
5. Press the 🎙️ mic and ask, for example, *"Beech mein band karna ho to?"* or *"Penalty kitni hai?"* For money and date questions, the app first repeats the question and waits for "haan" or a tap on ✓.
6. **👨‍👩‍👧 Send to family** shares the risks and summary on WhatsApp.
7. **✍️ I want to sign**: record "मैंने समझा, मैं सहमत हूँ". The voice, document photo, risks and timestamp are saved as a receipt **only on the phone** (🧾 in the top bar).

## Works with Wispr Flow 🎙️

Bolke Sign was built for the Scaler × Wispr Flow hackathon, and it works hand in hand with **Wispr Flow** dictation:

- On the result screen there is a **"Ask by speaking with Wispr Flow"** box. With Wispr Flow running, hold **Ctrl + Win** (Windows) or **Fn** (Mac), speak your question in Hindi, Hinglish, Marathi, Tamil or English, and press ▶. Wispr Flow turns the speech into clean text, and Bolke Sign answers out loud.
- This works in **any browser**, including ones without built-in speech recognition, and copes well with mixed-language speech.
- On the home screen you can also **dictate or paste a document's text** with Wispr Flow (useful when a photo is not possible).
- The built-in 🎙️ mic button (browser speech recognition) still works on phones without Wispr Flow.

## Environment variables

All of them are optional. See `.env.example`.

| Variable | What it does | Default |
|---|---|---|
| `GEMINI_API_KEY` | Turns on the AI layer using Google Gemini | not set (offline mode) |
| `GEMINI_MODEL` | Gemini model name | `gemini-2.5-flash` |
| `OPENAI_API_KEY` | Turns on the AI layer using any OpenAI-compatible API (OpenAI, Groq, OpenRouter, a local model) | not set |
| `OPENAI_BASE_URL` | Base URL for that API | `https://api.openai.com/v1` |
| `OPENAI_MODEL` | Model name | `gpt-4o-mini` |
| `AI_TIMEOUT_MS` | AI request timeout; on timeout the app falls back to offline rules | `30000` |
| `PORT` | Server port | `3000` |

If both keys are set, Gemini is used. If the AI call fails or times out, the app quietly falls back to the offline analyzer, so the user always gets an answer.

## How it works

```
📷 photo(s) ──► OCR in the browser (Tesseract.js, English + Hindi)
                 │  low confidence? → "Photo saaf nahi aayi, phir se lijiye"
                 ▼
          /api/analyze ──► AI model (optional) → JSON {doc_type, parties, amount,
                 │          duration, risks[{severity, plain_explanation, source_line}], summary}
                 │        + rule-based safety net (always on): adds any red flag the AI missed
                 ▼
🔊 speaks risks first → summary   (browser text-to-speech, hi-IN / mr-IN / ta-IN / en-IN)
🎙️ voice questions → /api/ask    (answers ONLY from the document text; otherwise
                                    "Is kaagaz mein ye nahi likha, dene wale se poochhiye")
👨‍👩‍👧 WhatsApp share · ✍️ spoken consent receipt in IndexedDB (stays on the device)
```

**What the offline analyzer catches:** monthly interest hiding a high yearly rate, daily or large penalties, gold, land or property kept as security, seizure without notice, waiver of court or consumer-forum rights, "not liable" clauses, blank spaces left to fill, lock-in periods with deposit loss, non-refundable money, auto-renewal with price increases, early-closure charges, one-sided termination, blanket surgical consent, bills that "may be higher", and use of photos or records for research.

**Safety rules built in:**
- It never tells the user whether to sign. It only explains and warns.
- Every warning links to the exact original line, so a family member can check it.
- It says so when it isn't sure: blurry photos, low-confidence numbers, noisy speech (after two failed attempts it shows tap-able questions).
- Money, date and consent steps are repeated back and confirmed before acting.
- No login. Receipts and audio stay on the device.

## Project structure

```
server.js            Node HTTP server, API routes, static files (no dependencies)
lib/analyzer.js      Offline rule-based risk detection, summary and Q&A
lib/llm.js           Optional AI layer (Gemini / OpenAI-compatible) + safety-net merge
lib/samples.js       Three demo documents with realistic traps
public/index.html    Mobile-first PWA screens
public/app.js        Voice loop, OCR, risk cards, Q&A, family share, consent receipts
public/i18n.js       All spoken and on-screen text in hi / en / mr / ta
public/styles.css    Large touch targets, red/yellow/green risk cards
public/sw.js         Offline app shell
test/                Analyzer tests (npm test)
```

## Known limits (prototype)

- Browser speech recognition quality depends on the browser and phone. A production version would use an Indic speech model for code-mixed speech and noisy places.
- Without an AI key, risk explanations come from the rule engine in Hindi (or English for Tamil, Telugu, Kannada and Malayalam). With an AI key, everything is explained in the chosen language. The interface, prompts and voice are already in all 11 languages.
- Browser speech recognition does not support every language on every device (for example, Odia). The Wispr Flow box and the quick-question chips work in all of them.
- The WhatsApp share sends text. A spoken audio summary for family is planned.

## License

MIT
