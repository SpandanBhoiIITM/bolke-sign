const test = require('node:test');
const assert = require('node:assert');
const { analyze, answerOffline } = require('../lib/analyzer');
const { samples } = require('../lib/samples');

const byId = (id) => samples.find((s) => s.id === id).text;

test('loan: finds hidden 36% yearly interest and puts it first', () => {
  const r = analyze(byId('loan'), 'hi');
  assert.equal(r.doc_type, 'loan');
  assert.equal(r.risks[0].rule, 'monthly_interest');
  assert.match(r.risks[0].plain_explanation, /36%/);
});

test('loan: flags daily penalty, gold/land security, court waiver and blank field', () => {
  const rules = analyze(byId('loan'), 'en').risks.map((x) => x.rule);
  ['daily_penalty', 'security', 'waiver_court', 'blank'].forEach((k) => assert.ok(rules.includes(k), k));
});

test('rent: flags lock-in with deposit loss as red, and auto-renewal', () => {
  const r = analyze(byId('rent'), 'hi');
  assert.equal(r.doc_type, 'rent');
  const lock = r.risks.find((x) => x.rule === 'lock_in');
  assert.equal(lock.severity, 'red');
  assert.ok(r.risks.find((x) => x.rule === 'auto_renew'));
  assert.equal(r.amounts.rent, 9000);
});

test('consent: flags liability waiver and non-refundable deposit', () => {
  const rules = analyze(byId('consent'), 'hi').risks.map((x) => x.rule);
  assert.ok(rules.includes('waiver_liability'));
  assert.ok(rules.includes('non_refundable'));
});

test('every risk quotes a real line from the document', () => {
  for (const s of samples) {
    for (const risk of analyze(s.text, 'hi').risks) {
      assert.ok(s.text.replace(/\s+/g, ' ').includes(risk.source_line), risk.source_line);
    }
  }
});

test('Q&A answers from the document, and admits when it is not written', () => {
  assert.equal(answerOffline('penalty kitni hai', byId('loan')).found, true);
  const none = answerOffline('kya mujhe free laptop milega', byId('loan'), 'hi');
  assert.equal(none.found, false);
  assert.match(none.answer, /नहीं लिखा/);
});
