// Rule-based document analyzer.
// Works fully offline with no API key. It is also used as a safety net next to the AI:
// any red flag it finds is added to the AI's answer if the AI missed it.

const SEVERITY_ORDER = { red: 0, yellow: 1, green: 2 };

const DOC_TYPES = {
  loan: { hi: 'लोन / कर्ज़ का कागज़', en: 'Loan agreement' },
  rent: { hi: 'किराये का कागज़', en: 'Rent agreement' },
  insurance: { hi: 'बीमा पॉलिसी', en: 'Insurance policy' },
  consent: { hi: 'अस्पताल का सहमति पत्र', en: 'Hospital consent form' },
  bank: { hi: 'बैंक का फ़ॉर्म', en: 'Bank form' },
  notice: { hi: 'सरकारी नोटिस', en: 'Government notice' },
  job: { hi: 'नौकरी का कागज़', en: 'Employment agreement' },
  other: { hi: 'एक कागज़', en: 'A document' }
};

const TYPE_KEYWORDS = {
  loan: /\b(loan|borrower|lender|emi|instalment|installment|repay|principal|interest)\b|ऋण|कर्ज/gi,
  rent: /\b(rent|tenant|landlord|lease|licensor|licensee|lock-in)\b|किराय/gi,
  insurance: /\b(insurance|insured|insurer|premium|policy ?holder|sum assured|nominee)\b|बीमा/gi,
  consent: /\b(surgery|anaesthesia|anesthesia|patient|procedure|hospital|consent)\b|शल्य|अस्पताल/gi,
  bank: /\b(account opening|kyc|savings account|cheque|debit card|branch)\b/gi,
  notice: /\b(hereby notified|government|municipal|tehsil|notice is hereby|collector)\b|सूचना/gi,
  job: /\b(employee|employer|salary|probation|resignation|appointment letter)\b/gi
};

function t(lang, hi, en) {
  return lang === 'en' ? en : hi;
}

function inr(n) {
  if (n === null || n === undefined || isNaN(n)) return '';
  return '₹' + Math.round(n).toLocaleString('en-IN');
}

function parseAmount(str) {
  if (!str) return null;
  const n = parseFloat(String(str).replace(/,/g, ''));
  return isNaN(n) ? null : n;
}

const MONEY = '(?:Rs\\.?|₹|INR|रु\\.?|रुपये)\\s*([\\d,]+(?:\\.\\d+)?)';

function firstMoney(sentence) {
  const m = new RegExp(MONEY, 'i').exec(sentence);
  return m ? parseAmount(m[1]) : null;
}

function splitSentences(text) {
  const out = [];
  String(text || '')
    .split(/\n+/)
    .forEach((line) => {
      line
        .split(/(?<!\b(?:Rs|Mr|Mrs|Ms|Dr|No|Sr|Jr|St|vs|etc|Ltd|Pvt|Co|M\/s|S\/o|D\/o|W\/o|i\.e|e\.g)\.)(?<=[.;।])\s+(?=[A-Z0-9ऀ-ॿ(])/)
        .forEach((s) => {
          const clean = s.replace(/\s+/g, ' ').trim();
          if (clean.length > 3) out.push(clean);
        });
    });
  return out;
}

function detectType(text) {
  let best = 'other';
  let bestScore = 0;
  for (const [type, re] of Object.entries(TYPE_KEYWORDS)) {
    const hits = (String(text).match(re) || []).length;
    if (hits > bestScore) {
      best = type;
      bestScore = hits;
    }
  }
  return bestScore >= 2 ? best : 'other';
}

function detectParties(text) {
  const parties = [];
  const m = /between\s+(?:Mr\.?\s+|Mrs\.?\s+|Ms\.?\s+|M\/s\.?\s+)?([^,(\n]+)[\s\S]*?\band\s+(?:Mr\.?\s+|Mrs\.?\s+|Ms\.?\s+)?([^,(\n]+)/i.exec(text);
  if (m) {
    parties.push(m[1].trim(), m[2].trim());
  } else {
    const h = /Hospital:\s*([^,\n]+)/i.exec(text);
    if (h) parties.push(h[1].trim());
    const p = /Patient Name:\s*([A-Za-z .]+?)(?:\s{2,}|\s+Age|\n|$)/i.exec(text);
    if (p) parties.push(p[1].trim());
  }
  return parties.filter(Boolean).slice(0, 3);
}

function detectDuration(text) {
  const m = /(?:period of|for a period of|for|within)\s+(\d+)\s*(months?|years?|days?)/i.exec(text);
  if (!m) return null;
  return { value: parseInt(m[1], 10), unit: m[2].toLowerCase().replace(/s$/, '') };
}

function durationText(d, lang) {
  if (!d) return '';
  const unitHi = { month: 'महीने', year: 'साल', day: 'दिन' }[d.unit] || d.unit;
  return t(lang, `${d.value} ${unitHi}`, `${d.value} ${d.unit}${d.value > 1 ? 's' : ''}`);
}

function findAmounts(sentences) {
  const amounts = {};
  const rules = [
    ['loan', /(loan amount|principal|loan of|sum of)/i],
    ['rent', /(monthly rent|rent shall be|rent of)/i],
    ['deposit', /(security deposit|advance deposit|deposit of|advance)/i],
    ['cost', /(estimated cost|total cost|cost of the treatment|charges? of)/i],
    ['premium', /(premium)/i],
    ['cover', /(sum insured|sum assured|cover of)/i]
  ];
  for (const s of sentences) {
    for (const [key, re] of rules) {
      if (!amounts[key] && re.test(s)) {
        const v = firstMoney(s);
        if (v) amounts[key] = v;
      }
    }
  }
  return amounts;
}

// ---------- Risk rules ----------
// Each rule looks at one sentence and may return a risk.

function makeRisk(rule, severity, sentence, lang, hi, en) {
  return { rule, severity, plain_explanation: t(lang, hi, en), source_line: sentence };
}

const RULES = [
  function monthlyInterest(s, lang) {
    const m = /(\d+(?:\.\d+)?)\s*%\s*(?:per month|p\.?\s?m\.?\b|a month|monthly|per mensem|प्रति माह|महीना)/i.exec(s);
    if (!m) return null;
    const r = parseFloat(m[1]);
    const y = Math.round(r * 12);
    const sev = y >= 24 ? 'red' : 'yellow';
    return makeRisk('monthly_interest', sev, s, lang,
      `ब्याज ${r}% महीना लिखा है, मतलब साल का लगभग ${y}%। ${y >= 24 ? 'ये बहुत महँगा कर्ज़ है।' : ''}`,
      `Interest is ${r}% per month, which is about ${y}% per year. ${y >= 24 ? 'This is a very expensive loan.' : ''}`);
  },
  function yearlyInterest(s, lang) {
    const m = /(\d+(?:\.\d+)?)\s*%\s*(?:per annum|p\.?\s?a\.?\b|per year|a year|annually|yearly|प्रति वर्ष)/i.exec(s);
    if (!m) return null;
    const r = parseFloat(m[1]);
    const sev = r >= 24 ? 'red' : r >= 15 ? 'yellow' : 'green';
    return makeRisk('yearly_interest', sev, s, lang,
      `ब्याज ${r}% साल का लिखा है।${r >= 24 ? ' ये बहुत ज़्यादा है।' : ''}`,
      `Interest is ${r}% per year.${r >= 24 ? ' This is very high.' : ''}`);
  },
  function dailyPenalty(s, lang) {
    if (!/(penalty|late fee|late payment|fine|charge)/i.test(s)) return null;
    const amt = firstMoney(s);
    const daily = /(per day|each day|every day|daily|प्रति दिन|रोज़)/i.test(s);
    if (daily && amt) {
      return makeRisk('daily_penalty', 'red', s, lang,
        `देर होने पर ${inr(amt)} रोज़ का जुर्माना। सिर्फ़ 10 दिन की देरी = ${inr(amt * 10)}।`,
        `Late payment costs ${inr(amt)} every day. Just 10 days late = ${inr(amt * 10)}.`);
    }
    if (/(penalty|late fee|fine)/i.test(s) && amt) {
      return makeRisk('penalty', 'yellow', s, lang,
        `देर होने पर ${inr(amt)} जुर्माना लिखा है।`,
        `There is a penalty of ${inr(amt)} for late payment.`);
    }
    return null;
  },
  function upfrontFee(s, lang) {
    if (!/(processing fee|file charge|documentation charge|login fee|deducted)/i.test(s)) return null;
    const amt = firstMoney(s);
    if (!amt) return null;
    return makeRisk('upfront_fee', 'yellow', s, lang,
      `${inr(amt)} फ़ीस पहले ही काट ली जाएगी, यानी हाथ में पूरा कर्ज़ नहीं आएगा।`,
      `${inr(amt)} fee is cut upfront, so you will not receive the full loan in hand.`);
  },
  function securityTaken(s, lang) {
    const items = [];
    if (/\b(gold|ornaments?|jewell?ery)\b/i.test(s)) items.push(t(lang, 'सोना/गहने', 'gold/jewellery'));
    if (/\b(land|title deed|property|house|plot)\b/i.test(s)) items.push(t(lang, 'ज़मीन/घर के कागज़', 'land/property papers'));
    if (/\b(vehicle|tractor|bike|car|two-wheeler|scooter)\b/i.test(s) || /\bRC\b/.test(s)) items.push(t(lang, 'गाड़ी', 'vehicle'));
    if (!items.length) return null;
    if (/(sell|auction|take possession|seize|without (any )?(further )?notice)/i.test(s)) {
      return makeRisk('seize', 'red', s, lang,
        `किस्त न देने पर वो आपका ${items.join(' और ')} बेच या ले सकते हैं${/without/i.test(s) ? ', बिना नोटिस के' : ''}।`,
        `If you miss payments, they can sell or take your ${items.join(' and ')}${/without/i.test(s) ? ', without notice' : ''}.`);
    }
    if (/(security|pledge|mortgage|collateral|hypothecat|keep .* with)/i.test(s)) {
      return makeRisk('security', 'red', s, lang,
        `आपका ${items.join(' और ')} गिरवी रखे जाएँगे।`,
        `Your ${items.join(' and ')} will be kept as security.`);
    }
    return null;
  },
  function waiver(s, lang) {
    if (/(court|forum|legal action|sue)/i.test(s) && /(waive|shall not|cannot|no right|not be entitled)/i.test(s)) {
      return makeRisk('waiver_court', 'red', s, lang,
        'आप इस मामले में कोर्ट या उपभोक्ता फ़ोरम नहीं जा सकेंगे, ऐसा लिखा है। आप अपना हक़ छोड़ रहे हैं।',
        'It says you cannot go to court or a consumer forum. You are giving up your rights.');
    }
    if (/(not be (held )?liable|no liability|not responsible for any)/i.test(s)) {
      return makeRisk('waiver_liability', 'red', s, lang,
        'लिखा है कि कुछ भी गलत हुआ तो वो ज़िम्मेदार नहीं होंगे। ये लाइन ध्यान से पूछिए।',
        'It says they will not be responsible if anything goes wrong. Ask about this line.');
    }
    if (/\b(waive|waiver)\b/i.test(s)) {
      return makeRisk('waiver', 'red', s, lang,
        'इस लाइन में आप अपना कोई हक़ छोड़ रहे हैं।',
        'In this line you are giving up one of your rights.');
    }
    return null;
  },
  function blankField(s, lang) {
    // Underscores, dots or empty brackets, or (after OCR, which drops underscores) a money label with nothing after the colon.
    const emptyLabel = /^\s*(\d+\.\s*)?[A-Za-z][^:]{2,40}:\s*$/.test(s) && /(charge|fee|amount|rate|interest|other|extra|additional|penalty|rent|deposit)/i.test(s);
    if (!/_{4,}|\.{6,}|\[\s*\]/.test(s) && !emptyLabel) return null;
    if (/(signature|sign|thumb|witness|name of|relationship|date|place)/i.test(s)) return null;
    const label = s.replace(/[:\s]*(_{4,}|\.{6,}|\[\s*\]).*$/, '').replace(/:\s*$/, '').replace(/^\d+\.\s*/, '').trim();
    return makeRisk('blank', 'red', s, lang,
      `कागज़ में खाली जगह है${label ? ` ("${label}")` : ''}। साइन करने से पहले भरवाइए या कटवा दीजिए।`,
      `There is a blank space${label ? ` ("${label}")` : ''}. Get it filled or crossed out before signing.`);
  },
  function lockIn(s, lang) {
    if (!/lock[- ]?in/i.test(s)) return null;
    const forfeit = /(forfeit|not be refunded|non[- ]?refundable)/i.test(s);
    return makeRisk('lock_in', forfeit ? 'red' : 'yellow', s, lang,
      forfeit ? 'लॉक-इन से पहले छोड़ा तो पूरा डिपॉज़िट डूब जाएगा।' : 'लॉक-इन है: इस समय से पहले आप ये कागज़ नहीं छोड़ सकते।',
      forfeit ? 'If you leave before the lock-in ends, you lose your whole deposit.' : 'There is a lock-in: you cannot exit before this period.');
  },
  function forfeit(s, lang) {
    if (/lock[- ]?in/i.test(s)) return null;
    if (!/(non[- ]?refundable|forfeit|not be refunded)/i.test(s)) return null;
    const amt = firstMoney(s);
    return makeRisk('non_refundable', 'red', s, lang,
      `${amt ? inr(amt) + ' का' : 'ये'} पैसा वापस नहीं मिलेगा, चाहे कुछ भी हो।`,
      `${amt ? inr(amt) : 'This money'} will not be returned, whatever happens.`);
  },
  function autoRenew(s, lang) {
    if (!/(automatic(ally)?\s*(be\s*)?renew|auto[- ]?renew)/i.test(s)) return null;
    const inc = /(\d+(?:\.\d+)?)\s*%\s*increase/i.exec(s);
    const notice = /notice\s*(\d+)\s*(months?|days?)|(\d+)\s*(months?|days?)\s*(?:written\s*)?(?:notice|before)/i.exec(s);
    const n = notice ? (notice[1] || notice[3]) + ' ' + (notice[2] || notice[4]) : null;
    return makeRisk('auto_renew', 'yellow', s, lang,
      `ये अपने आप आगे बढ़ जाएगा${inc ? `, ${inc[1]}% ज़्यादा पैसे के साथ` : ''}। रोकना है तो${n ? ` ${n.replace(/months?/, 'महीने').replace(/days?/, 'दिन')} पहले` : ' पहले से'} लिखकर बताना होगा।`,
      `This renews automatically${inc ? ` with a ${inc[1]}% increase` : ''}. To stop it you must give written notice${n ? ` ${n} before` : ' in advance'}.`);
  },
  function preClosure(s, lang) {
    if (!/(pre[- ]?closure|foreclos|prepayment|pre[- ]?payment)/i.test(s)) return null;
    const pct = /(\d+(?:\.\d+)?)\s*%/.exec(s);
    const after = /after\s+(\d+)\s*months?/i.exec(s);
    return makeRisk('pre_closure', 'yellow', s, lang,
      `कर्ज़ जल्दी चुकाना हो तो${after ? ` ${after[1]} महीने बाद ही,` : ''}${pct ? ` ${pct[1]}% चार्ज लगेगा` : ' चार्ज लग सकता है'}।`,
      `To close early${after ? ` you must wait ${after[1]} months, and` : ''}${pct ? ` you pay a ${pct[1]}% charge` : ' there may be a charge'}.`);
  },
  function oneSidedTermination(s, lang) {
    if (!/(landlord|lender|company|bank|employer|insurer|hospital).{0,40}(terminate|cancel|end this)/i.test(s)) return null;
    if (!/(any time|anytime|at its discretion|without reason)/i.test(s)) return null;
    const notice = /(\d+)\s*days?/i.exec(s);
    return makeRisk('one_sided_exit', 'yellow', s, lang,
      `दूसरी पार्टी कभी भी${notice ? ` ${notice[1]} दिन के नोटिस पर` : ''} कागज़ ख़त्म कर सकती है।`,
      `The other side can end this at any time${notice ? ` with ${notice[1]} days notice` : ''}.`);
  },
  function blanketConsent(s, lang) {
    if (!/(any additional procedure|any other procedure|any further procedure)/i.test(s)) return null;
    return makeRisk('blanket_consent', 'yellow', s, lang,
      'डॉक्टर ऑपरेशन के दौरान कोई और प्रक्रिया भी कर सकते हैं, बिना दोबारा पूछे। पूछिए कि क्या हो सकता है।',
      'Doctors may do extra procedures during surgery without asking again. Ask what these could be.');
  },
  function costMayRise(s, lang) {
    if (!/(may be higher|may increase|subject to change|may vary|final bill)/i.test(s)) return null;
    const amt = firstMoney(s);
    return makeRisk('cost_may_rise', 'yellow', s, lang,
      `${amt ? `अनुमानित खर्च ${inr(amt)} है, लेकिन ` : ''}असली बिल इससे ज़्यादा हो सकता है।`,
      `${amt ? `Estimated cost is ${inr(amt)}, but ` : ''}the final bill can be higher.`);
  },
  function repairsOnYou(s, lang) {
    if (!/(bear|pay)\s+(the\s+)?(cost of\s+)?(all\s+)?(repairs|maintenance|painting)/i.test(s)) return null;
    return makeRisk('repairs', 'yellow', s, lang,
      'हर मरम्मत, पेंट और रख-रखाव का खर्च आपको देना होगा।',
      'You must pay for all repairs, painting and maintenance.');
  },
  function dataUse(s, lang) {
    if (!/(photograph|records|images|data).{0,60}(teaching|research|publication|publish|marketing)/i.test(s)) return null;
    return makeRisk('data_use', 'yellow', s, lang,
      'आपकी फ़ोटो और रिकॉर्ड पढ़ाई या रिसर्च में इस्तेमाल हो सकते हैं। मना करना है तो ये लाइन कटवाइए।',
      'Your photos and records may be used for teaching or research. Ask to strike this line if you object.');
  },
  function normalMedicalRisk(s, lang) {
    if (!/(complications?|risk to life|risk of death|side effects?)/i.test(s)) return null;
    return makeRisk('medical_risk', 'green', s, lang,
      'ऑपरेशन के आम ख़तरे बताए गए हैं। ये सामान्य है, फिर भी डॉक्टर से समझ लीजिए।',
      'The usual risks of the operation are listed. This is normal, but ask the doctor to explain.');
  }
];

function findRisks(sentences, lang) {
  const risks = [];
  const seen = new Set();
  for (const s of sentences) {
    for (const rule of RULES) {
      const r = rule(s, lang);
      if (r && !seen.has(r.rule + '|' + s)) {
        seen.add(r.rule + '|' + s);
        risks.push(r);
      }
    }
  }
  // Keep one risk per rule (the most severe), except blank spaces, which can each matter.
  const kept = new Set();
  return sortRisks(risks).filter((r) => {
    if (r.rule === 'blank') return true;
    if (kept.has(r.rule)) return false;
    kept.add(r.rule);
    return true;
  });
}

function sortRisks(risks) {
  return risks
    .map((r, i) => ({ r, i }))
    .sort((a, b) => (SEVERITY_ORDER[a.r.severity] - SEVERITY_ORDER[b.r.severity]) || (a.i - b.i))
    .map((x) => x.r);
}

function buildSummary(ctx, lang) {
  const { type, parties, amounts, duration, risks, sentences } = ctx;
  const parts = [];
  const typeName = DOC_TYPES[type][lang === 'en' ? 'en' : 'hi'];
  parts.push(t(lang,
    `ये ${typeName} है${parties[0] ? `, ${parties[0]} का` : ''}।`,
    `This is a ${typeName.toLowerCase()}${parties[0] ? ` from ${parties[0]}` : ''}.`));

  if (type === 'loan' && amounts.loan) {
    parts.push(t(lang, `कर्ज़ की रकम ${inr(amounts.loan)} है।`, `The loan amount is ${inr(amounts.loan)}.`));
    const mi = risks.find((r) => r.rule === 'monthly_interest');
    if (mi) {
      const rate = parseFloat(/(\d+(?:\.\d+)?)\s*%/.exec(mi.source_line)[1]);
      const perMonth = amounts.loan * rate / 100;
      parts.push(t(lang,
        `हर महीने सिर्फ़ ब्याज ही ${inr(perMonth)} बनता है${duration ? `, यानी ${durationText(duration, lang)} में ${inr(perMonth * (duration.unit === 'year' ? duration.value * 12 : duration.value))} सिर्फ़ ब्याज` : ''}।`,
        `Interest alone is ${inr(perMonth)} every month${duration ? `, so ${inr(perMonth * (duration.unit === 'year' ? duration.value * 12 : duration.value))} in ${durationText(duration, lang)}` : ''}.`));
    }
  } else if (type === 'rent' && amounts.rent) {
    parts.push(t(lang,
      `किराया ${inr(amounts.rent)} महीना${amounts.deposit ? `, डिपॉज़िट ${inr(amounts.deposit)}` : ''}।`,
      `Rent is ${inr(amounts.rent)} a month${amounts.deposit ? `, deposit ${inr(amounts.deposit)}` : ''}.`));
  } else if (type === 'consent') {
    if (amounts.cost) parts.push(t(lang, `अनुमानित खर्च ${inr(amounts.cost)}।`, `Estimated cost ${inr(amounts.cost)}.`));
    if (amounts.deposit) parts.push(t(lang, `ऑपरेशन से पहले ${inr(amounts.deposit)} जमा करना है।`, `${inr(amounts.deposit)} must be paid before surgery.`));
    parts.push(t(lang, 'साइन करके आप ऑपरेशन और बेहोशी की दवा के लिए हाँ कह रहे हैं।', 'By signing you agree to the surgery and anaesthesia.'));
  } else {
    const anyAmount = Object.values(amounts)[0] || firstMoney(sentences.join(' '));
    if (anyAmount) parts.push(t(lang, `कागज़ में रकम ${inr(anyAmount)} लिखी है।`, `The document mentions ${inr(anyAmount)}.`));
  }

  if (duration && type !== 'consent') parts.push(t(lang, `समय: ${durationText(duration, lang)}।`, `Duration: ${durationText(duration, lang)}.`));

  const consequences = risks.filter((r) => ['daily_penalty', 'penalty', 'seize', 'security'].includes(r.rule));
  if (consequences.length) {
    parts.push(t(lang, 'अगर पैसे समय पर नहीं दिए तो: ', 'If you do not pay on time: ') +
      consequences.slice(0, 2).map((r) => r.plain_explanation).join(' '));
  }

  const exits = risks.filter((r) => ['pre_closure', 'lock_in', 'auto_renew', 'one_sided_exit'].includes(r.rule));
  if (exits.length) {
    parts.push(t(lang, 'बाहर निकलना: ', 'Exiting: ') + exits[0].plain_explanation);
  } else if (type !== 'consent') {
    parts.push(t(lang, 'बाहर निकलने का तरीका कागज़ में साफ़ नहीं लिखा, देने वाले से पूछिए।', 'The document does not clearly say how to exit. Ask the person giving it.'));
  }

  if (type === 'other') {
    parts.push(t(lang, 'जो जानना है, माइक दबाकर पूछिए।', 'Press the mic and ask anything you want to know.'));
  }
  return parts.join(' ');
}

// ---------- Money card: "Paise ka hisaab" ----------
function months(d) {
  if (!d) return null;
  if (d.unit === 'year') return d.value * 12;
  if (d.unit === 'month') return d.value;
  return null;
}

function moneyCard(ctx, lang) {
  const { type, amounts, duration, risks, text } = ctx;
  const rows = [];
  const add = (hi, en, value, tone = 'neutral') => value && rows.push({ label: t(lang, hi, en), value: inr(value), tone });
  if (type === 'loan' && amounts.loan) {
    add('कर्ज़ लिखा है', 'Loan amount', amounts.loan);
    const fee = risks.find((r) => r.rule === 'upfront_fee');
    const feeAmt = fee && firstMoney(fee.source_line);
    if (feeAmt) add('हाथ में मिलेगा', 'In your hand', amounts.loan - feeAmt, 'red');
    const m = /(\d+(?:\.\d+)?)\s*%\s*(?:per month|p\.?\s?m\.?\b|a month|monthly)/i.exec(text);
    const y = /(\d+(?:\.\d+)?)\s*%\s*(?:per annum|p\.?\s?a\.?\b|per year|annually|yearly)/i.exec(text);
    const n = months(duration);
    let monthlyRate = m ? parseFloat(m[1]) : y ? parseFloat(y[1]) / 12 : null;
    if (monthlyRate && n) {
      const interest = amounts.loan * monthlyRate / 100 * n;
      add('कुल ब्याज', 'Total interest', interest, 'red');
      add('कुल लौटाना होगा', 'Total to pay back', amounts.loan + interest, 'red');
      add('हर महीने लगभग', 'About every month', (amounts.loan + interest) / n);
    }
    const pc = risks.find((r) => r.rule === 'pre_closure');
    const pct = pc && /(\d+(?:\.\d+)?)\s*%/.exec(pc.source_line);
    if (pct) add('जल्दी बंद करने का चार्ज', 'Early closure charge', amounts.loan * parseFloat(pct[1]) / 100);
  } else if (type === 'rent' && amounts.rent) {
    add('महीने का किराया', 'Monthly rent', amounts.rent);
    if (amounts.deposit) add('डिपॉज़िट', 'Deposit', amounts.deposit);
    const n = months(duration);
    if (n) add(`${n} महीने का कुल किराया`, `Total rent for ${n} months`, amounts.rent * n);
    if (amounts.deposit && risks.some((r) => r.rule === 'lock_in' && r.severity === 'red')) {
      add('जल्दी छोड़ा तो डूबेगा', 'At risk if you leave early', amounts.deposit, 'red');
    }
  } else if (type === 'consent' || type === 'insurance') {
    add('अनुमानित खर्च', 'Estimated cost', amounts.cost || amounts.premium);
    add('पहले जमा', 'Pay upfront', amounts.deposit, risks.some((r) => r.rule === 'non_refundable') ? 'red' : 'neutral');
    add('बीमा राशि', 'Cover amount', amounts.cover);
  } else {
    Object.entries(amounts).slice(0, 3).forEach(([k, v]) => add(k, k, v));
  }
  const daily = risks.find((r) => r.rule === 'daily_penalty');
  if (daily) {
    const amt = firstMoney(daily.source_line);
    if (amt) add('30 दिन देर = जुर्माना', '30 days late = penalty', amt * 30, 'red');
  }
  return rows;
}

// ---------- Questions to ask before signing ----------
const QUESTIONS = {
  monthly_interest: ['क्या आप ब्याज साल के हिसाब से लिखकर दे सकते हैं?', 'Can you write the interest as a yearly rate?'],
  yearly_interest: ['क्या ये ब्याज कम हो सकता है?', 'Can this interest rate be lowered?'],
  daily_penalty: ['देर होने पर जुर्माने की कोई ऊपरी सीमा है क्या?', 'Is there a maximum limit on the late penalty?'],
  penalty: ['जुर्माना कब और कैसे लगेगा?', 'When exactly is the penalty charged?'],
  security: ['मेरा सोना/कागज़ किसके पास और कहाँ रखा जाएगा? उसकी रसीद मिलेगी?', 'Where will my gold or papers be kept? Will I get a receipt?'],
  seize: ['कुछ भी बेचने से पहले मुझे लिखित नोटिस मिलेगा क्या?', 'Will I get a written notice before anything is sold?'],
  waiver_court: ['ये लाइन कि मैं कोर्ट नहीं जा सकता, क्या हटाई जा सकती है?', 'Can the line saying I cannot go to court be removed?'],
  waiver_liability: ['अगर गलती आपकी हो, तब भी आप ज़िम्मेदार नहीं होंगे?', 'Even if it is your mistake, you will not be responsible?'],
  waiver: ['मैं इस लाइन में कौन सा हक़ छोड़ रहा हूँ?', 'Which right am I giving up in this line?'],
  blank: ['ये खाली जगह साइन से पहले भर दीजिए या काट दीजिए।', 'Please fill or cross out this blank space before I sign.'],
  lock_in: ['ज़रूरत पड़ने पर लॉक-इन से पहले छोड़ना हो तो क्या रास्ता है?', 'If I must leave before the lock-in, what are my options?'],
  non_refundable: ['किस हालत में ये पैसा वापस मिलेगा?', 'In what situation will this money be returned?'],
  auto_renew: ['क्या अपने-आप बढ़ने वाली लाइन हटा सकते हैं?', 'Can the automatic renewal line be removed?'],
  upfront_fee: ['फ़ीस काटने के बाद हाथ में कितना मिलेगा? क्या फ़ीस कम हो सकती है?', 'How much will I get in hand after the fee? Can the fee be reduced?'],
  pre_closure: ['जल्दी चुकाने पर चार्ज माफ़ हो सकता है?', 'Can the early closure charge be waived?'],
  one_sided_exit: ['क्या मुझे भी उतना ही नोटिस मिलेगा जितना मुझे देना है?', 'Will I get the same notice period that I must give?'],
  blanket_consent: ['ऑपरेशन के दौरान और क्या-क्या करना पड़ सकता है?', 'What extra procedures might be needed during the operation?'],
  cost_may_rise: ['बिल ज़्यादा से ज़्यादा कितना हो सकता है? लिखकर दीजिए।', 'What is the maximum the bill can be? Please write it down.'],
  repairs: ['बड़ी मरम्मत का खर्च कौन देगा?', 'Who pays for major repairs?'],
  data_use: ['क्या मैं फ़ोटो और रिकॉर्ड के इस्तेमाल से मना कर सकता हूँ?', 'Can I refuse the use of photos and records?']
};

function askBeforeSign(risks, lang) {
  const seen = new Set();
  const out = [];
  for (const r of risks) {
    const q = QUESTIONS[r.rule];
    if (q && !seen.has(r.rule) && r.severity !== 'green') {
      seen.add(r.rule);
      out.push(t(lang, q[0], q[1]));
    }
  }
  return out.slice(0, 5);
}

function riskLevel(risks) {
  const reds = risks.filter((r) => r.severity === 'red').length;
  const yellows = risks.filter((r) => r.severity === 'yellow').length;
  if (reds >= 2) return 'high';
  if (reds === 1 || yellows >= 2) return 'medium';
  return 'low';
}

function analyze(text, lang = 'hi') {
  const L = lang === 'en' ? 'en' : 'hi';
  const sentences = splitSentences(text);
  const type = detectType(text);
  const parties = detectParties(text);
  const amounts = findAmounts(sentences);
  const duration = detectDuration(text);
  const risks = findRisks(sentences, L);
  const summary = buildSummary({ type, parties, amounts, duration, risks, sentences }, L);
  return {
    doc_type: type,
    doc_type_label: DOC_TYPES[type][L],
    parties,
    amount: amounts.loan || amounts.rent || amounts.cost || amounts.premium || null,
    amounts,
    duration: duration ? durationText(duration, L) : null,
    risks,
    risk_level: riskLevel(risks),
    money: moneyCard({ type, amounts, duration, risks, text }, L),
    ask_before_sign: askBeforeSign(risks, L),
    summary,
    lang: L
  };
}

// ---------- Offline question answering ----------

const TOPICS = [
  { re: /(byaa?j|ब्याज|व्याज|sood|सूद|interest|rate|সুদ|వడ్డీ|વ્યાજ|ସୁଧ|ಬಡ್ಡಿ|ਵਿਆਜ|പലിശ|வட்டி)/i, doc: /(interest|%\s*per|ब्याज)/i },
  { re: /(penalty|jurmana|जुर्माना|दंड|late|der\b|देर|fine|জরিমানা|జరిమానా|દંડ|ଜୋରିମାନା|ದಂಡ|ਜੁਰਮਾਨਾ|പിഴ|அபராத)/i, doc: /(penalty|late fee|late payment|fine)/i },
  { re: /(বন্ধ|ఆపా|બંધ|ବନ୍ଦ|ನಿಲ್ಲಿಸ|ਬੰਦ|നിർത്ത|நிறுத்த|band|बंद|close|chhod|छोड़|exit|terminate|jaldi|जल्दी|nikal|निकल|cancel|khatam|ख़त्म|खत्म)/i, doc: /(pre[- ]?closure|terminat|lock[- ]?in|leaves? before|giv\w* .{0,30}notice|notice period|cancel)/i },
  { re: /(জমা|డిపాజిట్|ડિપોઝિટ|ଜମା|ಠೇವಣಿ|ਡਿਪਾਜ਼ਿਟ|ഡെപ്പോസിറ്റ്|டெபாசிட்|डिपॉझिट|deposit|jama|जमा|advance|एडवांस|वापस|wapas|refund)/i, doc: /(deposit|advance|refund)/i },
  { re: /(kisht na|किस्त न|किश्त न|nahi di|नहीं दी|नहीं दिया|miss|chhoot|छूट|fail)/i, doc: /(fails? to pay|not paid|possession|sell)/i },
  { re: /(sona|सोना|gold|zameen|ज़मीन|जमीन|land|girvi|गिरवी|gehne|गहने|gaadi|gadi|गाड़ी|गाडी|bike|बाइक|vehicle|scooty|स्कूटी|ghar|घर|house|\bRC\b|le sakte|ले सकते|छीन|chheen)/i, doc: /(gold|ornament|land|title deed|security|possession|vehicle|\bRC\b)/i },
  { re: /(fee|fees|फीस|फ़ीस|processing|प्रोसेसिंग|kat|कट|काट|haath|हाथ|in hand|insurance|बीमा|bima)/i, doc: /(fee|deducted|insurance)/i },
  { re: /(court|कोर्ट|case|shikayat|शिकायत|forum|zimmedar|ज़िम्मेदार|liable)/i, doc: /(court|forum|liable|waive)/i },
  { re: /(renew|badh|बढ़|increase)/i, doc: /(renew|increase)/i },
  { re: /(repair|marammat|मरम्मत|paint)/i, doc: /(repair|maintenance|painting)/i },
  { re: /(khatra|ख़तरा|खतरा|risk|operation|ऑपरेशन|surgery)/i, doc: /(risk|complication|procedure|surgery)/i },
  { re: /(photo|फ़ोटो|फोटो|record|रिकॉर्ड)/i, doc: /(photograph|record)/i },
  { re: /(bijli|बिजली|electricity)/i, doc: /(electricity|unit)/i },
  { re: /(kitna|कितना|कितनी|amount|raqam|रकम|paisa|पैसा|kharcha|खर्च|cost|rent|kiraya|किराया|bill|बिल)/i, doc: /(Rs\.?|₹|cost|rent|amount|bill)/i },
  { re: /(kab|कब|mahin|महीन|saal|साल|duration|period|samay|समय|date|tarikh|तारीख)/i, doc: /(month|year|period|date|days?)/i }
];

const ADVICE = /(what should i|should i (sign|do|take)|what (do|can) i do|next step|kya karu|kya karoon|kya karna chahiye|sign karu|sign karoon|salah|advice|क्या करूँ|क्या करूं|क्या करना चाहिए|साइन करूँ|साइन करूं|सलाह|काय करू|என்ன செய்ய|ఏమి చేయాలి|શું કરું|କଣ କରିବି|ಏನು ಮಾಡಲಿ|ਕੀ ਕਰਾਂ|എന്ത് ചെയ്യണം|কী করব)/i;

function answerOffline(question, text, lang = 'hi') {
  const L = lang === 'en' ? 'en' : 'hi';
  const sentences = splitSentences(text);
  const analysis = analyze(text, L);
  // "What should I do?" / "Should I sign?": never decide for the user, but give real guidance.
  if (ADVICE.test(question)) {
    const reds = analysis.risks.filter((r) => r.severity === 'red');
    const top = analysis.risks[0];
    const q = analysis.ask_before_sign[0];
    return {
      answer: t(L,
        `साइन करना है या नहीं, ये मैं नहीं बता सकता, फ़ैसला आपका है। ${reds.length ? `लेकिन इस कागज़ में ${reds.length} लाल ख़तरे हैं। सबसे बड़ा: ${top.plain_explanation}` : 'कोई बड़ा ख़तरा नहीं मिला।'} ${q ? `साइन से पहले पूछिए: ${q}` : ''} घर वालों को भेजकर उनकी राय भी ले लीजिए।`,
        `I cannot tell you whether to sign. The decision is yours. ${reds.length ? `But this document has ${reds.length} red warnings. The biggest: ${top.plain_explanation}` : 'No major danger was found.'} ${q ? `Before signing, ask: ${q}` : ''} Also send it to your family for their opinion.`),
      source_line: top ? top.source_line : null,
      found: true
    };
  }
  const topic = TOPICS.find((tp) => tp.re.test(question));
  if (!topic) {
    return {
      answer: t(L, 'इस कागज़ में ये नहीं लिखा, देने वाले से पूछिए।', 'The document does not say this. Ask the person who gave it to you.'),
      source_line: null,
      found: false
    };
  }
  const hasRisk = (x) => analysis.risks.some((r) => r.source_line === x);
  const hits = sentences
    .filter((x) => topic.doc.test(x) && !/^signature/i.test(x) && !(x === x.toUpperCase() && x.length < 60))
    .sort((a, b) => hasRisk(b) - hasRisk(a))
    .slice(0, 2);
  if (!hits.length) {
    return {
      answer: t(L, 'इस कागज़ में ये नहीं लिखा, देने वाले से पूछिए।', 'The document does not say this. Ask the person who gave it to you.'),
      source_line: null,
      found: false
    };
  }
  const explained = hits.map((h) => {
    const risk = analysis.risks.find((r) => r.source_line === h);
    return risk ? risk.plain_explanation : t(L, `कागज़ की लाइन है: "${h}"`, `The document says: "${h}"`);
  });
  return { answer: explained.join(' '), source_line: hits[0], found: true };
}

module.exports = { analyze, answerOffline, splitSentences, sortRisks, riskLevel, DOC_TYPES };
