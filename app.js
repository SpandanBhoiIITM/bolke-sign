/* Bolke Sign: understand any document before signing, by voice.
   Flow: capture -> OCR -> analyse -> speak risks first -> summary -> voice Q&A -> family share -> spoken consent receipt. */
(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const synth = window.speechSynthesis;

  const state = {
    lang: pickInitialLang(),
    firstRun: !savedLang(),
    docText: '',
    analysis: null,
    thumbs: [],
    lowConfNumbers: [],
    speechRate: 1,
    lastSpoken: [],
    speakToken: 0,
    chain: Promise.resolve(),
    listening: false,
    recognition: null,
    failures: 0,
    greeted: false,
    aiOn: false,
    recorder: null,
    consentBlob: null
  };

  // ---------- Language ----------
  function savedLang() {
    try { return localStorage.getItem('bs_lang'); } catch (e) { return null; }
  }
  function pickInitialLang() {
    try {
      const saved = localStorage.getItem('bs_lang');
      if (saved) return saved;
    } catch (e) { /* storage may be blocked */ }
    const nav = (navigator.language || 'hi').toLowerCase();
    const two = nav.slice(0, 2);
    if (['ta', 'mr', 'bn', 'te', 'gu', 'or', 'kn', 'pa', 'ml'].includes(two)) return two;
    if (nav.startsWith('en') && !nav.endsWith('-in')) return 'en';
    return 'hi';
  }
  const getS = (lang) => Object.assign({}, window.I18N.en, window.I18N[lang] || {});
  const S = () => getS(state.lang);
  const fmt = (str, vars) => str.replace(/\{(\w+)\}/g, (_, k) => (vars[k] !== undefined ? vars[k] : ''));

  function setLang(lang, { announce = false } = {}) {
    if (!window.I18N[lang]) return;
    document.body.dataset.lang = lang;
    state.lang = lang;
    try { localStorage.setItem('bs_lang', lang); } catch (e) { /* ignore */ }
    document.documentElement.lang = lang;
    $('langSelect').value = lang;
    applyTexts();
    loadSamples();
    if (announce) speak(S().greet);
  }

  // If the user speaks in a different script, switch to that language.
  const SCRIPTS = [
    ['bn', /[\u0980-\u09FF]/], ['pa', /[\u0A00-\u0A7F]/], ['gu', /[\u0A80-\u0AFF]/], ['or', /[\u0B00-\u0B7F]/],
    ['ta', /[\u0B80-\u0BFF]/], ['te', /[\u0C00-\u0C7F]/], ['kn', /[\u0C80-\u0CFF]/], ['ml', /[\u0D00-\u0D7F]/]
  ];
  function detectLanguageSwitch(text) {
    for (const [lang, re] of SCRIPTS) {
      if (re.test(text)) { if (state.lang !== lang) setLang(lang); return; }
    }
    if (/[\u0900-\u097F]/.test(text) && !['hi', 'mr'].includes(state.lang)) setLang('hi');
  }

  function populateLangs() {
    const sel = $('langSelect');
    sel.innerHTML = '';
    const grid = $('langGrid');
    grid.innerHTML = '';
    window.LANG_ORDER.forEach((code) => {
      const o = document.createElement('option');
      o.value = code;
      o.textContent = window.I18N[code].name;
      sel.appendChild(o);
      const b = document.createElement('button');
      b.className = 'lang-tile';
      b.innerHTML = '<b></b><small></small>';
      b.querySelector('b').textContent = window.I18N[code].name;
      b.querySelector('small').textContent = getS(code).greet.split(/[!।.]/)[0];
      b.addEventListener('click', () => {
        state.firstRun = false;
        setLang(code);
        show('home');
        speak(S().greet);
      });
      grid.appendChild(b);
    });
  }

  function applyTexts() {
    const s = S();
    $('greetText').textContent = s.greet;
    $('cameraLabel').textContent = s.camera;
    $('homeMicLabel').textContent = s.homeMic;
    $('samplesTitle').textContent = s.samples;
    $('pasteSummary').textContent = s.paste;
    $('retakeBtn').textContent = s.retake;
    $('replayLabel').textContent = s.replay;
    $('speedLabel').textContent = state.speechRate < 1 ? s.normal : s.slow;
    $('risksTitle').textContent = s.risks;
    $('summaryTitle').textContent = s.summary;
    $('familyLabel').textContent = s.family;
    $('signLabel').textContent = s.sign;
    $('newDocBtn').textContent = s.newDoc;
    $('docViewLabel').textContent = s.docView;
    $('yesLabel').textContent = s.yes;
    $('noLabel').textContent = s.no;
    $('chipsTitle').textContent = s.chipsTitle;
    $('typeSummary').textContent = s.typeInstead;
    $('wisprHint').textContent = s.wisprHint;
    $('typeInput').placeholder = s.wisprPlaceholder;
    $('pasteText').placeholder = s.wisprPlaceholder;
    $('consentTitle').textContent = s.consentTitle;
    $('consentPhrase').textContent = s.consentPhrase;
    $('recordLabel').textContent = s.record;
    $('saveConsentBtn').textContent = s.save;
    $('cancelConsentBtn').textContent = s.cancel;
    $('consentFine').textContent = s.consentFine;
    $('receiptsTitle').textContent = s.receipts;
    $('chipsTitle').textContent = state.analysis ? s.quickTitle : s.chipsTitle;
    $('moneyTitle').textContent = s.moneyTitle;
    $('questionsTitle').textContent = s.questionsTitle;
    $('playQuestionsBtn').textContent = s.playQuestions;
    $('steps3').innerHTML = (s.steps || []).map((x, i) => `<div class="step3"><span>${['📷', '🔊', '🎙️'][i]}</span><b>${i + 1}</b> ${x}</div>`).join('<i>›</i>');
    renderChips();
    renderModeBadge();
  }

  // ---------- Screens ----------
  function show(screen) {
    document.querySelectorAll('.screen').forEach((el) => el.classList.remove('active'));
    $('screen-' + screen).classList.add('active');
    $('micDock').hidden = screen !== 'result';
    window.scrollTo(0, 0);
  }

  function toast(msg, ms = 3500) {
    const el = $('toast');
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => { el.hidden = true; }, ms);
  }

  // ---------- Speech output (spoken first, shown second) ----------
  function voiceFor(lang) {
    const locale = getS(lang).locale.toLowerCase();
    const voices = synth ? synth.getVoices() : [];
    return voices.find((v) => v.lang.toLowerCase().replace('_', '-') === locale) ||
      voices.find((v) => v.lang.toLowerCase().startsWith(lang));
  }

  function sayOne(text, lang, token) {
    return new Promise((resolve) => {
      if (!synth || token !== state.speakToken) return resolve();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = getS(lang).locale;
      const v = voiceFor(lang);
      if (v) u.voice = v;
      u.rate = state.speechRate;
      let done = false;
      const finish = () => { if (!done) { done = true; resolve(); } };
      u.onend = finish;
      u.onerror = finish;
      // Some browsers never fire onend: move on after a generous timeout.
      setTimeout(finish, 2500 + text.length * 110 / state.speechRate);
      synth.speak(u);
    });
  }

  function speak(text, lang = state.lang, { append = false } = {}) {
    if (!text) return Promise.resolve();
    if (!append) {
      state.speakToken += 1;
      if (synth) synth.cancel();
      state.chain = Promise.resolve();
      state.lastSpoken = [];
    }
    state.lastSpoken.push({ text, lang });
    const token = state.speakToken;
    const parts = String(text).split(/(?<=[।.?!:])\s+/).filter((p) => p.trim());
    state.chain = state.chain.then(() =>
      parts.reduce((p, part) => p.then(() => sayOne(part, lang, token)), Promise.resolve()));
    return state.chain;
  }

  function stopSpeaking() {
    state.speakToken += 1;
    if (synth) synth.cancel();
  }

  function replay() {
    const items = state.lastSpoken.slice();
    items.forEach((it, i) => speak(it.text, it.lang, { append: i > 0 }));
  }

  // ---------- Speech input ----------
  function listen(lang = state.lang) {
    return new Promise((resolve) => {
      if (!SR) return resolve(null);
      stopSpeaking();
      const rec = new SR();
      rec.lang = getS(lang).locale;
      rec.interimResults = true;
      rec.maxAlternatives = 1;
      rec.continuous = false;
      state.recognition = rec;
      let finalText = '';
      let confidence = 0;
      let settled = false;
      const settle = (v) => { if (!settled) { settled = true; state.recognition = null; resolve(v); } };
      rec.onresult = (e) => {
        let interim = '';
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const r = e.results[i];
          if (r.isFinal) { finalText += r[0].transcript; confidence = r[0].confidence; } else interim += r[0].transcript;
        }
        $('liveText').textContent = finalText || interim;
      };
      rec.onerror = (e) => {
        if (e.error === 'not-allowed' || e.error === 'service-not-allowed') toast(S().micDenied, 5000);
        settle(null);
      };
      rec.onend = () => settle(finalText.trim() ? { text: finalText.trim(), confidence } : null);
      try { rec.start(); } catch (err) { settle(null); }
    });
  }

  function setListening(on) {
    state.listening = on;
    $('micBtn').classList.toggle('listening', on);
    $('homeMicBtn').classList.toggle('listening', on);
    $('liveText').textContent = on ? S().listening : '';
  }

  async function onMic() {
    if (!SR) {
      toast(S().noMic, 5000);
      speak(S().noMic);
      $('chips').hidden = false;
      return;
    }
    if (state.listening && state.recognition) { state.recognition.stop(); return; }
    setListening(true);
    const r = await listen();
    setListening(false);
    // Low confidence: don't guess, ask again. Chrome reports 0 when it has no score.
    if (!r || (r.confidence > 0 && r.confidence < 0.45)) return failedHearing();
    state.failures = 0;
    detectLanguageSwitch(r.text);
    handleUtterance(r.text);
  }

  function failedHearing() {
    state.failures += 1;
    speak(S().noise);
    if (state.failures >= 2) $('chips').hidden = false;
  }

  function handleUtterance(text) {
    if (!state.analysis) {
      if (/(photo|फ़ोटो|फोटो|कागज|कागद|kaagaz|kagaz|camera|कैमरा|புகைப்பட|ஆவண)/i.test(text)) return $('fileInput').click();
      if (/(demo|डेमो|sample|नमूना|டெமோ)/i.test(text)) return loadSample('loan');
      return speak(S().greet);
    }
    askFlow(text);
  }

  // ---------- Capture + OCR ----------
  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src;
      s.onload = resolve;
      s.onerror = () => reject(new Error('Could not load ' + src));
      document.head.appendChild(s);
    });
  }

  function resizeImage(file, maxSide) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.round(img.width * scale);
        c.height = Math.round(img.height * scale);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(img.src);
        resolve(c);
      };
      img.onerror = reject;
      img.src = URL.createObjectURL(file);
    });
  }

  async function onFiles(files) {
    if (!files || !files.length) return;
    const s = S();
    show('processing');
    $('retakeBtn').hidden = true;
    $('thumbs').innerHTML = '';
    state.thumbs = [];
    speak(s.photoGot);
    const canvases = [];
    for (const f of files) {
      const c = await resizeImage(f, 2000);
      canvases.push(c);
      const thumb = (await resizeImage(f, 360)).toDataURL('image/jpeg', 0.6);
      state.thumbs.push(thumb);
      const im = document.createElement('img');
      im.src = thumb;
      $('thumbs').appendChild(im);
    }
    try {
      $('processingText').textContent = s.loadingOcr;
      if (!window.Tesseract) await loadScript('https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js');
      const ocrLangs = ['eng', 'hin'];
      if (window.OCR_LANG[state.lang] && !ocrLangs.includes(window.OCR_LANG[state.lang])) ocrLangs.push(window.OCR_LANG[state.lang]);
      const worker = await window.Tesseract.createWorker(ocrLangs, 1, {
        logger: (m) => {
          if (m.status === 'recognizing text') {
            $('processingText').textContent = `${S().reading}… ${Math.round(m.progress * 100)}%`;
          }
        }
      });
      const texts = [];
      const confs = [];
      state.lowConfNumbers = [];
      for (let i = 0; i < canvases.length; i++) {
        $('processingText').textContent = `${S().reading} ${i + 1}/${canvases.length}…`;
        const { data } = await worker.recognize(canvases[i]);
        texts.push(data.text);
        confs.push(data.confidence);
        (data.words || []).forEach((w) => {
          if (/\d/.test(w.text) && w.confidence < 60) state.lowConfNumbers.push(w.text);
        });
      }
      await worker.terminate();
      const text = texts.join('\n\n').trim();
      const avg = confs.reduce((a, b) => a + b, 0) / Math.max(1, confs.length);
      if (text.replace(/\s/g, '').length < 40 || avg < 45) {
        $('processingText').textContent = s.blurry;
        $('retakeBtn').hidden = false;
        speak(s.blurry);
        return;
      }
      await runAnalysis(text);
    } catch (err) {
      console.error(err);
      $('processingText').textContent = s.error;
      $('retakeBtn').hidden = false;
      speak(s.error);
    }
  }

  // ---------- Analysis ----------
  async function api(path, body) {
    const res = await fetch(path, {
      method: body ? 'POST' : 'GET',
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(data.error || 'request_failed'), { data });
    return data;
  }

  async function runAnalysis(text) {
    show('processing');
    $('processingText').textContent = S().understanding;
    state.docText = text;
    $('chat').innerHTML = '';
    $('chips').hidden = false;
    state.failures = 0;
    try {
      const result = await api('/api/analyze', { text, lang: state.lang });
      state.analysis = result;
      if (result.ai_error) toast('⚠️ AI: ' + (result.ai_error_message || 'error') + ' → offline check used', 8000);
      renderResult(result);
      show('result');
      speakResult(result);
    } catch (err) {
      const msg = err.message === 'too_short' ? S().tooShort : S().error;
      $('processingText').textContent = msg;
      $('retakeBtn').hidden = false;
      speak(msg);
    }
  }

  const SEV_ICON = { red: '⛔', yellow: '⚠️', green: '✅' };
  const DOC_ICON = { loan: '💰', rent: '🏠', insurance: '🛡️', consent: '🏥', bank: '🏦', notice: '📢', job: '💼', other: '📄' };

  function renderResult(r) {
    const s = S();
    $('docIcon').textContent = DOC_ICON[r.doc_type] || '📄';
    $('docTitle').textContent = r.doc_type_label || '';
    $('docParties').textContent = (r.parties || []).join(' · ');

    const list = $('riskList');
    list.innerHTML = '';
    (r.risks || []).forEach((risk, i) => {
      const card = document.createElement('button');
      card.className = `risk ${risk.severity}${i < 3 && risk.severity !== 'green' ? ' top' : ''}`;
      card.innerHTML = `<span class="risk-icon">${SEV_ICON[risk.severity] || '⚠️'}</span>
        <span class="risk-body"><span class="risk-text"></span><span class="risk-link"></span></span>`;
      card.querySelector('.risk-text').textContent = risk.plain_explanation;
      card.querySelector('.risk-link').textContent = risk.source_line ? s.seeLine : '';
      card.addEventListener('click', () => {
        speak(risk.plain_explanation, r.lang);
        if (risk.source_line) showSource(risk.source_line);
      });
      list.appendChild(card);
    });
    if (state.lowConfNumbers.length) {
      const warn = document.createElement('div');
      warn.className = 'risk yellow';
      warn.innerHTML = '<span class="risk-icon">🔍</span><span class="risk-body"><span class="risk-text"></span></span>';
      warn.querySelector('.risk-text').textContent = `${s.unclearNumber} (${state.lowConfNumbers.slice(0, 4).join(', ')})`;
      list.appendChild(warn);
    }

    $('summaryText').textContent = r.summary || '';
    $('chipsTitle').textContent = s.quickTitle;

    const level = r.risk_level || 'medium';
    const banner = $('riskBanner');
    banner.className = 'risk-banner ' + level;
    const reds = (r.risks || []).filter((x) => x.severity === 'red').length;
    const yellows = (r.risks || []).filter((x) => x.severity === 'yellow').length;
    banner.innerHTML = `<div class="meter"><span class="${level === 'low' ? 'on' : ''}"></span><span class="${level === 'medium' ? 'on' : ''}"></span><span class="${level === 'high' ? 'on' : ''}"></span></div>
      <div class="banner-text"><b></b><small>⛔ ${reds} · ⚠️ ${yellows}</small></div>`;
    banner.querySelector('b').textContent = { high: s.riskHigh, medium: s.riskMedium, low: s.riskLow }[level];

    const money = r.money || [];
    $('moneyWrap').hidden = !money.length;
    $('moneyGrid').innerHTML = '';
    money.forEach((m) => {
      const cell = document.createElement('div');
      cell.className = 'money-cell ' + (m.tone || '');
      cell.innerHTML = '<small></small><b></b>';
      cell.querySelector('small').textContent = m.label;
      cell.querySelector('b').textContent = m.value;
      $('moneyGrid').appendChild(cell);
    });

    const qs = r.ask_before_sign || [];
    $('askWrap').hidden = !qs.length;
    $('askList').innerHTML = '';
    qs.forEach((q) => {
      const li = document.createElement('li');
      li.textContent = q;
      li.addEventListener('click', () => speak(q, r.lang));
      $('askList').appendChild(li);
    });
    if (r.lang && r.lang !== state.lang && s.langNote) {
      const note = document.createElement('p');
      note.className = 'fine';
      note.textContent = s.langNote;
      $('summaryText').appendChild(note);
    }

    // Document view: every line is tappable/highlightable.
    const docEl = $('docText');
    docEl.innerHTML = '';
    state.docText.split('\n').forEach((line) => {
      const p = document.createElement('p');
      p.textContent = line || ' ';
      docEl.appendChild(p);
    });
    $('docView').open = false;
  }

  function norm(s) {
    return String(s || '').toLowerCase().replace(/[^a-z0-9\u0900-\u0D7F]+/g, ' ').trim();
  }

  function showSource(sourceLine) {
    const target = norm(sourceLine);
    const key = target.slice(0, 40);
    $('docView').open = true;
    let first = null;
    $('docText').querySelectorAll('p').forEach((p) => {
      const n = norm(p.textContent);
      const hit = n && key && (n.includes(key) || target.includes(n.slice(0, 40)) && n.length > 8);
      p.classList.toggle('hl', !!hit);
      if (hit && !first) first = p;
    });
    if (first) first.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function speakResult(r) {
    const s = S();
    const L = r.lang || state.lang;
    const S2 = getS(L);
    const lines = [fmt(S2.thisIs, { type: r.doc_type_label })];
    const top = (r.risks || []).filter((x) => x.severity !== 'green').slice(0, 3);
    if (top.length) {
      lines.push(fmt(S2.stopN, { n: S2.nums[top.length - 1] }));
      top.forEach((x, i) => lines.push(`${S2.nums[i]}: ${x.plain_explanation}`));
    } else {
      lines.push(S2.noRisk);
    }
    if (state.lowConfNumbers.length) lines.push(S2.unclearNumber);
    lines.push(`${S2.summaryIntro} ${r.summary}`);
    lines.push(S2.askPrompt);
    lines.forEach((line, i) => speak(line, L, { append: i > 0 }));
  }

  // ---------- Questions ----------
  const MONEY_OR_DATE = /(সুদ|জরিমানা|জমা|వడ్డీ|జరిమానా|డిపాజిట్|વ્યાજ|દંડ|ડિપોઝિટ|ସୁଧ|ଜୋରିମାନା|ଜମା|ಬಡ್ಡಿ|ದಂಡ|ಠೇವಣಿ|ਵਿਆਜ|ਜੁਰਮਾਨਾ|ਡਿਪਾਜ਼ਿਟ|പലിശ|പിഴ|ഡെപ്പോസിറ്റ്|kitna|kitni|कितना|कितनी|किती|எவ்வளவு|₹|rupa|रुपय|रुपए|paisa|पैसा|penalty|जुर्माना|दंड|byaa?j|ब्याज|व्याज|வட்டி|interest|tarikh|तारीख|तारीख|date|kab|कब|deposit|डिपॉज़िट|डिपॉझिट|டெபாசிட்|amount|cost|kharch|खर्च|अपराध|அபராத)/i;
  const YES = /(হ্যাঁ|అవును|హా|હા|ହଁ|ಹೌದು|ਹਾਂ|അതെ|haan|haa\b|हाँ|हां|हा\b|होय|yes|yeah|sahi|सही|ji\b|जी|ठीक|theek|ஆம்|சரி|aamaa)/i;
  const NO = /(না\b|కాదు|ના\b|ନା\b|ಇಲ್ಲ|ਨਹੀਂ|അല്ല|nahi|nahin|नहीं|नही|नाही|\bno\b|galat|गलत|चूक|இல்லை|illai)/i;

  function addBubble(who, text, sourceLine) {
    const b = document.createElement('div');
    b.className = 'bubble ' + who;
    b.textContent = text;
    if (sourceLine) {
      const a = document.createElement('button');
      a.className = 'bubble-link';
      a.textContent = S().seeLine;
      a.addEventListener('click', () => showSource(sourceLine));
      b.appendChild(a);
    }
    $('chat').appendChild(b);
    b.scrollIntoView({ behavior: 'smooth', block: 'end' });
    return b;
  }

  function confirmQuestion(q) {
    return new Promise((resolve) => {
      let resolved = false;
      const done = (v) => {
        if (resolved) return;
        resolved = true;
        $('confirmBar').hidden = true;
        if (state.recognition) state.recognition.abort();
        resolve(v);
      };
      const text = fmt(S().confirm, { q });
      $('confirmText').textContent = text;
      $('confirmBar').hidden = false;
      $('confirmYes').onclick = () => done(true);
      $('confirmNo').onclick = () => done(false);
      speak(text).then(async () => {
        if (resolved || !SR) return;
        setListening(true);
        const r = await listen();
        setListening(false);
        if (resolved || !r) return; // wait for a tap
        if (NO.test(r.text)) done(false);
        else if (YES.test(r.text)) done(true);
      });
    });
  }

  async function askFlow(question) {
    addBubble('user', question);
    // For money, dates and amounts: repeat back and confirm before acting.
    if (MONEY_OR_DATE.test(question)) {
      const ok = await confirmQuestion(question);
      if (!ok) return speak(S().askAgain);
    }
    const thinking = addBubble('bot', S().thinking);
    try {
      const r = await api('/api/ask', { question, text: state.docText, lang: state.lang });
      thinking.remove();
      addBubble('bot', r.answer, r.source_line);
      speak(r.answer, r.lang || state.lang);
    } catch (err) {
      thinking.textContent = S().error;
      speak(S().error);
    }
  }

  function renderChips() {
    const list = $('chipList');
    list.innerHTML = '';
    S().chips.forEach((q) => {
      const b = document.createElement('button');
      b.className = 'chip';
      b.textContent = q;
      b.addEventListener('click', () => askFlow(q));
      list.appendChild(b);
    });
  }

  // ---------- Family share ----------
  function shareWithFamily() {
    const r = state.analysis;
    if (!r) return;
    const s = S();
    const icon = { red: '🔴', yellow: '🟡', green: '🟢' };
    const risks = (r.risks || []).slice(0, 5).map((x) => `${icon[x.severity]} ${x.plain_explanation}`).join('\n');
    const text = `*${s.shareHeader}*\n📄 ${r.doc_type_label}${r.parties && r.parties.length ? ' (' + r.parties.join(', ') + ')' : ''}\n\n` +
      `*${s.shareRisks}:*\n${risks}\n\n*${s.shareSummary}:*\n${r.summary}\n\n🙏 ${s.shareFooter}`;
    if (navigator.share) {
      navigator.share({ title: s.shareHeader, text }).catch(() => {});
    } else {
      window.open('https://wa.me/?text=' + encodeURIComponent(text), '_blank');
    }
  }

  // ---------- Spoken consent receipt (stored only on this device) ----------
  const DB_NAME = 'bolke-sign';
  function db() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore('receipts', { keyPath: 'id' });
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  async function dbTx(mode, fn) {
    const d = await db();
    return new Promise((resolve, reject) => {
      const tx = d.transaction('receipts', mode);
      const out = fn(tx.objectStore('receipts'));
      tx.oncomplete = () => resolve(out && out.result !== undefined ? out.result : out);
      tx.onerror = () => reject(tx.error);
    });
  }

  function openConsent() {
    state.consentBlob = null;
    $('consentAudio').hidden = true;
    $('saveConsentBtn').hidden = true;
    $('recordLabel').textContent = S().record;
    $('consentOverlay').hidden = false;
    speak(S().consentSpeak);
  }

  async function toggleRecord() {
    if (state.recorder && state.recorder.state === 'recording') {
      state.recorder.stop();
      return;
    }
    stopSpeaking();
    if (!navigator.mediaDevices || !window.MediaRecorder) {
      // No recording support: still allow a receipt without audio.
      $('saveConsentBtn').hidden = false;
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { noiseSuppression: true, echoCancellation: true } });
      const chunks = [];
      const rec = new MediaRecorder(stream);
      state.recorder = rec;
      rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        state.consentBlob = new Blob(chunks, { type: rec.mimeType || 'audio/webm' });
        const audio = $('consentAudio');
        audio.src = URL.createObjectURL(state.consentBlob);
        audio.hidden = false;
        $('recordBtn').classList.remove('recording');
        $('recordLabel').textContent = S().rerecord;
        $('saveConsentBtn').hidden = false;
      };
      rec.start();
      $('recordBtn').classList.add('recording');
      $('recordLabel').textContent = S().stop;
      setTimeout(() => { if (rec.state === 'recording') rec.stop(); }, 8000);
    } catch (err) {
      toast(S().micDenied, 5000);
      $('saveConsentBtn').hidden = false;
    }
  }

  async function saveConsent() {
    const r = state.analysis;
    const receipt = {
      id: Date.now(),
      createdAt: new Date().toISOString(),
      docType: r.doc_type_label,
      parties: r.parties || [],
      risks: r.risks || [],
      summary: r.summary,
      text: state.docText.slice(0, 8000),
      thumbs: state.thumbs.slice(0, 3),
      audio: state.consentBlob || null,
      phrase: S().consentPhrase
    };
    try {
      await dbTx('readwrite', (store) => store.put(receipt));
      $('consentOverlay').hidden = true;
      speak(S().consentSaved);
      toast('✓ ' + S().consentSaved);
    } catch (err) {
      toast(S().error);
    }
  }

  async function showReceipts() {
    show('receipts');
    const list = $('receiptList');
    list.innerHTML = '';
    let items = [];
    try { items = await dbTx('readonly', (store) => store.getAll()); } catch (e) { /* ignore */ }
    items = (items || []).sort((a, b) => b.id - a.id);
    if (!items.length) {
      list.innerHTML = `<p class="fine">${S().noReceipts}</p>`;
      return;
    }
    items.forEach((it) => {
      const card = document.createElement('div');
      card.className = 'receipt';
      const reds = it.risks.filter((x) => x.severity === 'red').length;
      card.innerHTML = `<div class="receipt-head"><b></b><small></small></div>
        <div class="receipt-thumbs"></div><p class="receipt-meta"></p>
        <div class="receipt-actions"><button class="small-btn del"></button></div>`;
      card.querySelector('b').textContent = it.docType;
      card.querySelector('small').textContent = new Date(it.createdAt).toLocaleString();
      card.querySelector('.receipt-meta').textContent = `⛔ ${reds} · "${it.phrase}"`;
      it.thumbs.forEach((src) => {
        const im = document.createElement('img');
        im.src = src;
        card.querySelector('.receipt-thumbs').appendChild(im);
      });
      if (it.audio) {
        const a = document.createElement('audio');
        a.controls = true;
        a.src = URL.createObjectURL(it.audio);
        card.insertBefore(a, card.querySelector('.receipt-actions'));
      }
      const del = card.querySelector('.del');
      del.textContent = S().delete;
      del.addEventListener('click', async () => {
        await dbTx('readwrite', (store) => store.delete(it.id));
        showReceipts();
      });
      list.appendChild(card);
    });
  }

  // ---------- Samples + startup ----------
  let samples = [];
  async function loadSamples() {
    try { samples = await api('/api/samples'); } catch (e) { samples = []; }
    const box = $('samples');
    box.innerHTML = '';
    const icons = { loan: '💰', rent: '🏠', consent: '🏥' };
    samples.forEach((sm) => {
      const b = document.createElement('button');
      b.className = 'sample';
      b.innerHTML = `<span>${icons[sm.id] || '📄'}</span><span></span>`;
      b.lastChild.textContent = ['hi', 'mr'].includes(state.lang) ? sm.title_hi : sm.title;
      b.addEventListener('click', () => loadSample(sm.id));
      box.appendChild(b);
    });
  }

  function loadSample(id) {
    const sm = samples.find((x) => x.id === id);
    if (!sm) return;
    state.thumbs = [];
    state.lowConfNumbers = [];
    speak(S().photoGot);
    runAnalysis(sm.text);
  }

  function renderModeBadge() {
    const el = $('modeBadge');
    el.hidden = false;
    el.className = 'mode-badge ' + (state.aiOn ? 'ai' : 'offline');
    el.textContent = state.aiOn ? '✨ ' + S().modeAi : '🔌 ' + S().modeOffline;
  }

  async function checkHealth() {
    try {
      const h = await api('/api/health');
      state.aiOn = h.ai === 'on';
    } catch (e) { state.aiOn = false; }
    renderModeBadge();
  }

  function goHome() {
    stopSpeaking();
    state.analysis = null;
    state.docText = '';
    $('fileInput').value = '';
    show('home');
  }

  function bind() {
    $('langSelect').addEventListener('change', (e) => {
      state.firstRun = false;
      setLang(e.target.value, { announce: true });
      if ($('screen-lang').classList.contains('active')) show('home');
    });
    $('playQuestionsBtn').addEventListener('click', () => {
      const r = state.analysis;
      if (r) (r.ask_before_sign || []).forEach((q, i) => speak(q, r.lang, { append: i > 0 }));
    });
    $('sizeBtn').addEventListener('click', () => {
      const big = !document.body.classList.contains('big');
      document.body.classList.toggle('big', big);
      try { localStorage.setItem('bs_big', big ? '1' : ''); } catch (e) { /* ignore */ }
    });
    $('homeBtn').addEventListener('click', goHome);
    $('receiptsBtn').addEventListener('click', showReceipts);
    $('greetSpeak').addEventListener('click', () => speak(S().greet));
    $('cameraBtn').addEventListener('click', () => $('fileInput').click());
    $('retakeBtn').addEventListener('click', () => $('fileInput').click());
    $('fileInput').addEventListener('change', (e) => onFiles(Array.from(e.target.files || [])));
    $('homeMicBtn').addEventListener('click', onMic);
    $('micBtn').addEventListener('click', onMic);
    $('pasteGo').addEventListener('click', () => {
      const t = $('pasteText').value.trim();
      if (t) { state.thumbs = []; state.lowConfNumbers = []; runAnalysis(t); }
    });
    $('replayBtn').addEventListener('click', replay);
    $('speedBtn').addEventListener('click', () => {
      state.speechRate = state.speechRate < 1 ? 1 : 0.75;
      applyTexts();
      replay();
    });
    $('familyBtn').addEventListener('click', shareWithFamily);
    $('signBtn').addEventListener('click', openConsent);
    $('recordBtn').addEventListener('click', toggleRecord);
    $('saveConsentBtn').addEventListener('click', saveConsent);
    $('cancelConsentBtn').addEventListener('click', () => {
      if (state.recorder && state.recorder.state === 'recording') state.recorder.stop();
      $('consentOverlay').hidden = true;
      stopSpeaking();
    });
    $('newDocBtn').addEventListener('click', goHome);
    $('typeForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const q = $('typeInput').value.trim();
      if (q) { $('typeInput').value = ''; askFlow(q); }
    });
    // Browsers only allow speech after a tap: greet on the first tap anywhere else.
    document.addEventListener('pointerdown', (e) => {
      if (state.greeted) return;
      state.greeted = true;
      if (!state.firstRun && !e.target.closest('button, select, input, textarea, summary')) speak(S().greet);
    }, { once: false });
    if (synth) synth.onvoiceschanged = () => synth.getVoices();
  }

  function init() {
    populateLangs();
    bind();
    try { if (localStorage.getItem('bs_big')) document.body.classList.add('big'); } catch (e) { /* ignore */ }
    setLang(state.lang);
    if (!SR) $('chips').hidden = false;
    checkHealth();
    show(state.firstRun ? 'lang' : 'home');
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
  }

  document.addEventListener('DOMContentLoaded', init);
})();
