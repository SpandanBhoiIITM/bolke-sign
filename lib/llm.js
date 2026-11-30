// Optional AI layer. If no key is set, the app runs on the offline rule-based analyzer.
// Supported:
//   GEMINI_API_KEY                      -> Google Gemini (default model gemini-2.5-flash)
//   OPENAI_API_KEY [+ OPENAI_BASE_URL]  -> any OpenAI-compatible API (OpenAI, Groq, OpenRouter, Sarvam, a local model...)

const { analyze, sortRisks, riskLevel } = require('./analyzer');

const LANG_NAMES = {
  hi: 'simple everyday Hindi in Devanagari script (Hinglish words are fine)',
  en: 'very simple Indian English',
  mr: 'simple everyday Marathi in Devanagari script',
  ta: 'simple everyday Tamil in Tamil script',
  bn: 'simple everyday Bengali in Bengali script',
  te: 'simple everyday Telugu in Telugu script',
  gu: 'simple everyday Gujarati in Gujarati script',
  or: 'simple everyday Odia in Odia script',
  kn: 'simple everyday Kannada in Kannada script',
  pa: 'simple everyday Punjabi in Gurmukhi script',
  ml: 'simple everyday Malayalam in Malayalam script'
};

// Without an AI key, explanations come from the rule engine in Hindi or English.
// South Indian languages fall back to English, the rest to Hindi.
const OFFLINE_LANG = { hi: 'hi', en: 'en', mr: 'hi', gu: 'hi', pa: 'hi', bn: 'hi', or: 'hi', ta: 'en', te: 'en', kn: 'en', ml: 'en' };
const offlineLang = (l) => OFFLINE_LANG[l] || 'hi';

const FALLBACK_NOT_FOUND = {
  hi: 'इस कागज़ में ये नहीं लिखा, देने वाले से पूछिए।',
  en: 'The document does not say this. Ask the person who gave it to you.',
  mr: 'या कागदात हे लिहिलेले नाही, देणाऱ्याला विचारा.',
  ta: 'இந்த ஆவணத்தில் இது எழுதப்படவில்லை, கொடுத்தவரிடம் கேளுங்கள்.',
  bn: 'এই কাগজে এটা লেখা নেই, যিনি দিয়েছেন তাঁকে জিজ্ঞেস করুন।',
  te: 'ఈ కాగితంలో ఇది రాయలేదు, ఇచ్చిన వారిని అడగండి.',
  gu: 'આ કાગળમાં આ લખ્યું નથી, આપનારને પૂછો.',
  or: 'ଏହି କାଗଜରେ ଏହା ଲେଖାନାହିଁ, ଦେଇଥିବା ଲୋକଙ୍କୁ ପଚାରନ୍ତୁ।',
  kn: 'ಈ ಕಾಗದದಲ್ಲಿ ಇದು ಬರೆದಿಲ್ಲ, ಕೊಟ್ಟವರನ್ನು ಕೇಳಿ.',
  pa: 'ਇਸ ਕਾਗਜ਼ ਵਿੱਚ ਇਹ ਨਹੀਂ ਲਿਖਿਆ, ਦੇਣ ਵਾਲੇ ਨੂੰ ਪੁੱਛੋ।',
  ml: 'ഈ കടലാസിൽ ഇത് എഴുതിയിട്ടില്ല, തന്നയാളോട് ചോദിക്കൂ.'
};

function provider() {
  if (process.env.GEMINI_API_KEY) return 'gemini';
  if (process.env.OPENAI_API_KEY) return 'openai';
  return null;
}

// Models sometimes wrap JSON in ``` fences or add text around it.
function parseJson(raw) {
  const txt = String(raw || '').replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
  try { return JSON.parse(txt); } catch (e) {
    const a = txt.indexOf('{');
    const b = txt.lastIndexOf('}');
    if (a >= 0 && b > a) return JSON.parse(txt.slice(a, b + 1));
    throw new Error('AI reply was not valid JSON');
  }
}

async function callModel(system, user) {
  const p = provider();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Number(process.env.AI_TIMEOUT_MS || 90000));
  try {
    if (p === 'gemini') {
      const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${process.env.GEMINI_API_KEY}`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents: [{ role: 'user', parts: [{ text: user }] }],
          generationConfig: { responseMimeType: 'application/json', temperature: 0.2, maxOutputTokens: 8192, ...(/2\.5-flash/.test(model) ? { thinkingConfig: { thinkingBudget: 0 } } : {}) }
        })
      });
      if (!res.ok) throw new Error(`Gemini ${res.status}: ${(await res.text()).slice(0, 200)}`);
      const data = await res.json();
      const cand = data.candidates && data.candidates[0];
      if (!cand || !cand.content) throw new Error('Gemini returned no answer (' + ((cand && cand.finishReason) || (data.promptFeedback && data.promptFeedback.blockReason) || 'empty') + ')');
      return parseJson(cand.content.parts.map((x) => x.text || '').join(''));
    }
    if (p === 'openai') {
      const base = (process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, '');
      const res = await fetch(`${base}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
        signal: controller.signal,
        body: JSON.stringify({
          model: process.env.OPENAI_MODEL || 'gpt-4o-mini',
          temperature: 0.2,
          response_format: { type: 'json_object' },
          messages: [{ role: 'system', content: system }, { role: 'user', content: user }]
        })
      });
      if (!res.ok) throw new Error(`OpenAI-compatible ${res.status}: ${(await res.text()).slice(0, 200)}`);
      const data = await res.json();
      return parseJson(data.choices[0].message.content);
    }
    throw new Error('No AI key set');
  } finally {
    clearTimeout(timer);
  }
}

const ANALYZE_SYSTEM = (lang) => `You are Bolke Sign, a careful assistant that explains documents to people in India who cannot read them well (farmers, daily-wage workers, elderly people, small shopkeepers).
Reply ONLY with JSON of this shape:
{"doc_type": "loan|rent|insurance|consent|bank|notice|job|other",
 "doc_type_label": string, "parties": [string], "amount": number|null, "duration": string|null,
 "risks": [{"severity": "red|yellow|green", "plain_explanation": string, "source_line": string}],
 "summary": string,
 "ask_before_sign": [string]}
Rules:
- Write doc_type_label, plain_explanation and summary in ${LANG_NAMES[lang] || LANG_NAMES.hi}. Use respectful "aap" form. Short sentences. No legal jargon. Warm, never scary.
- Say amounts the way people speak them (for Hindi: "पचास हज़ार रुपये" style is fine, or ₹50,000).
- Look especially for: monthly interest that hides a high yearly rate (always convert to a yearly figure), big or daily penalties, gold/land/property kept as security or seizure, auto-renewal, blank spaces left to fill, a signature line with no text above it, waiver of rights (court, consumer forum, liability), lock-in periods, non-refundable money, one-sided termination, blanket consent.
- red = can cost money, property or rights; yellow = check before signing; green = normal.
- source_line MUST be copied exactly, word for word, from the document.
- Order risks by severity. Give at most 8.
- summary: under 60 seconds when spoken. Cover the amount, the duration, what the person must do, what happens if they don't, and how to exit.
- ask_before_sign: up to 5 short, polite questions the person can ask the other party before signing, one per serious risk.
- NEVER tell the person whether to sign. Only explain and warn.
- If a key number is unreadable, say so instead of guessing.`;

const ASK_SYSTEM = (lang) => `You are Bolke Sign. Answer the user's spoken question using ONLY the document text given.
Reply ONLY with JSON: {"answer": string, "source_line": string|null, "found": boolean}
- Answer in ${LANG_NAMES[lang] || LANG_NAMES.hi}, in 1 to 3 short sentences, respectful "aap" form.
- Convert monthly interest to a yearly figure when relevant. Do simple arithmetic for the user if it helps.
- ALWAYS reply in the language above, whatever language the question was asked in.
- If the question is about a general word or idea (for example "what is interest?", "what is a lock-in?", "what does guarantor mean?"), explain it simply in general terms, then link it to what this document says. Start with "आम तौर पर / In general".
- Facts about this particular deal (amounts, dates, rules) must come ONLY from the document.
- If the question asks for a fact about this deal that the document does not contain, set found=false and answer exactly: "${FALLBACK_NOT_FOUND[lang] || FALLBACK_NOT_FOUND.hi}"
- source_line must be copied exactly from the document, or null.
- If they ask what to do or whether to sign: say kindly that the decision is theirs, then give the number of serious risks, the biggest one, one question to ask before signing, and suggest sending it to family. Set found=true.
- Never tell the person whether to sign.`;

function normalise(s) {
  return String(s || '').toLowerCase().replace(/[^a-z0-9ऀ-ॿ஀-௿]+/g, ' ').trim();
}

// Two-layer safety net: add any red flag the rules found that the AI missed.
function mergeSafetyNet(aiResult, text, lang) {
  const rules = analyze(text, offlineLang(lang));
  const aiLines = (aiResult.risks || []).map((r) => normalise(r.source_line));
  const extra = rules.risks.filter((r) => r.severity === 'red' &&
    !aiLines.some((l) => l && (l.includes(normalise(r.source_line).slice(0, 40)) || normalise(r.source_line).includes(l.slice(0, 40)))));
  extra.forEach((r) => { r.added_by = 'safety_net'; });
  return sortRisks([...(aiResult.risks || []), ...extra]);
}

function cleanAnalysis(r, text, lang) {
  const risks = Array.isArray(r.risks) ? r.risks : [];
  const out = {
    doc_type: r.doc_type || 'other',
    doc_type_label: r.doc_type_label || '',
    parties: Array.isArray(r.parties) ? r.parties : [],
    amount: typeof r.amount === 'number' ? r.amount : null,
    duration: r.duration || null,
    risks: risks
      .filter((x) => x && x.plain_explanation)
      .map((x) => ({
        severity: ['red', 'yellow', 'green'].includes(x.severity) ? x.severity : 'yellow',
        plain_explanation: String(x.plain_explanation),
        source_line: String(x.source_line || '')
      })),
    summary: String(r.summary || ''),
    lang
  };
  out.risks = mergeSafetyNet(out, text, lang);
  const rules = analyze(text, offlineLang(lang));
  out.risk_level = riskLevel(out.risks);
  out.money = rules.money;
  out.ask_before_sign = Array.isArray(r.ask_before_sign) && r.ask_before_sign.length
    ? r.ask_before_sign.map(String).slice(0, 5)
    : rules.ask_before_sign;
  return out;
}

async function analyzeDocument(text, lang = 'hi') {
  if (!provider()) return { ...analyze(text, offlineLang(lang)), mode: 'offline' };
  try {
    const raw = await callModel(ANALYZE_SYSTEM(lang), `Document text:\n"""\n${text.slice(0, 20000)}\n"""`);
    return { ...cleanAnalysis(raw, text, lang), mode: 'ai', provider: provider() };
  } catch (err) {
    console.error('[ai] analyze failed, using offline rules:', err.message);
    return { ...analyze(text, offlineLang(lang)), mode: 'offline', ai_error: true, ai_error_message: err.name === 'AbortError' ? 'AI took too long (timeout)' : err.message };
  }
}

async function askDocument(question, text, lang = 'hi') {
  const { answerOffline } = require('./analyzer');
  if (!provider()) return { ...answerOffline(question, text, offlineLang(lang)), mode: 'offline', lang: offlineLang(lang) };
  try {
    const raw = await callModel(ASK_SYSTEM(lang), `Document text:\n"""\n${text.slice(0, 20000)}\n"""\n\nQuestion: ${question}`);
    return {
      answer: String(raw.answer || FALLBACK_NOT_FOUND[lang] || FALLBACK_NOT_FOUND.hi),
      source_line: raw.source_line || null,
      found: raw.found !== false,
      mode: 'ai',
      lang
    };
  } catch (err) {
    console.error('[ai] ask failed, using offline rules:', err.message);
    return { ...answerOffline(question, text, offlineLang(lang)), mode: 'offline', ai_error: true, ai_error_message: err.message, lang: offlineLang(lang) };
  }
}

module.exports = { analyzeDocument, askDocument, provider };
