/* Calculator page: reads the form, calls the engine, renders the result and posts leads. */
(function () {
  'use strict';
  var form = document.getElementById('calc'), leadForm = document.getElementById('lead');
  var out = {}; document.querySelectorAll('[data-out]').forEach(function (el) { out[el.dataset.out] = el; });
  var state = { type: 'private' }, last = null, firm = {}, kb = [];
  var VERSION = (((document.currentScript || {}).src || '').match(/\?v=\w+/) || [''])[0];   /* set by cloudflare/build.sh */
  var BASE = (window.TDSR_BASE || '..').replace(/\/$/, '');

  function $(n) { return form.elements[n]; }
  function v(n) { var el = $(n); return el ? el.value : ''; }
  function money(x) { return '$' + Math.round(x || 0).toLocaleString('en-SG'); }
  function pct(x, d) { return (x * 100).toFixed(d == null ? 1 : d).replace(/\.0$/, '') + '%'; }
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); }

  function readInput() {
    var borrowers = [{ age: v('age1'), fixed: v('fixed1'), variableAnnual: v('var1') }];
    if ($('joint').checked) borrowers.push({ age: v('age2'), fixed: v('fixed2'), variableAnnual: v('var2') });
    return {
      type: state.type, loanType: v('loanType'), household: v('household'), borrowers: borrowers,
      debts: { creditCard: v('creditCard'), car: v('car'), other: v('other'), propertyLoans: v('propertyLoans') },
      outstandingHomeLoans: v('outstandingHomeLoans'), cash: v('cash'), cpf: v('cpf'), price: v('price'), grants: v('grants'),
      residency: v('residency'), propertiesOwned: v('propertiesOwned'), tenureMode: v('tenureMode'),
      rate: v('rate') === '' ? '' : Number(v('rate')) / 100, pledgedAssets: v('pledgedAssets'), unpledgedAssets: v('unpledgedAssets')
    };
  }

  function row(k, val, cls) { return '<tr' + (cls ? ' class="' + cls + '"' : '') + '><td>' + k + '</td><td>' + val + '</td></tr>'; }
  function meter(label, used, limit) {
    var w = Math.min(100, used / limit * 100);
    return '<div class="meter"><div class="meter-head"><span>' + label + '</span><span><strong>' + pct(used) + '</strong> of ' + pct(limit, 0) + ' limit</span></div>' +
      '<div class="meter-bar"><div class="meter-fill' + (used > limit + 1e-9 ? ' over' : '') + '" style="width:' + w + '%"></div></div></div>';
  }

  /* One month's income as a bar: repayments you have, the largest new home loan, and what is left. */
  function split(used, home, income) {
    used = Math.min(1, used); home = Math.min(1 - used, home);
    var parts = [['debt', 'Repayments now', used], ['home', 'New home loan', home], ['rest', 'Left for you', 1 - used - home]];
    return '<div class="split"><p>Where ' + money(income) + ' a month could go</p><div class="split-bar">' +
      parts.map(function (x) { return '<i class="' + x[0] + '" style="width:' + (x[2] * 100).toFixed(2) + '%"></i>'; }).join('') + '</div><ul>' +
      parts.map(function (x) { return '<li class="' + x[0] + '">' + x[1] + '<strong>' + money(x[2] * income) + '</strong></li>'; }).join('') + '</ul></div>';
  }

  function render() {
    var input = readInput(), r = TDSR.calculate(input), c = r.chosen, p = r.profile, isHdb = r.type === 'hdb';
    last = { input: input, result: r };
    out.maxPrice.textContent = money(Math.floor(c.maxPrice / 1000) * 1000);
    out.peek.textContent = out.maxPrice.textContent;
    document.querySelector('.result-label').textContent = c.limitedBy === 'funds' ? 'With the cash and CPF you entered, you could buy up to' : 'You could buy up to';
    out.summary.innerHTML = c.maxLoan > 0 && c.limitedBy === 'funds'
      ? 'Your income supports a loan of up to <strong>' + money(c.maxLoan) + '</strong> over <strong>' + c.years + ' years</strong>, enough for a home of about <strong>' + money(Math.floor(c.maxPriceByLoan / 1000) * 1000) + '</strong>. But the ' + money(c.fundsEntered) + ' of cash and CPF you entered covers the down payment, stamp duty and legal fees only up to the price above. With about <strong>' + money(Math.ceil(c.fundsGap / 1000) * 1000) + '</strong> more' + (c.cashGap > 0 ? ' (at least ' + money(Math.ceil(c.cashGap / 1000) * 1000) + ' of it in cash)' : '') + ', you could reach ' + money(Math.floor(c.maxPriceByLoan / 1000) * 1000) + '. At ' + money(Math.floor(c.maxPrice / 1000) * 1000) + ' you would borrow only about ' + money(c.ltv * c.maxPrice) + '.'
      : c.maxLoan > 0
      ? 'with a loan of up to <strong>' + money(c.maxLoan) + '</strong> over <strong>' + c.years + ' years</strong>' +
        (c.maxPriceByFunds != null && c.maxPriceByFunds > c.maxPriceByLoan + 1000 ? ', plus your own cash and CPF.' : '.')
      : 'Enter your income to see what you could borrow.';

    var m = '';
    if (r.plan) {
      m += meter('TDSR with this home', r.plan.tdsr, r.limits.tdsr);
      if (isHdb) m += meter('MSR with this home', r.plan.msr, r.limits.msr);
    } else {
      m += p.income > 0 ? split(r.usedTdsr, c.maxInstalment / p.income, p.income) : '';
    }
    out.meters.innerHTML = m;

    var t = row('Income a lender counts', money(p.income) + ' / month');
    if ($('joint').checked) t += row('Income-weighted average age', p.age.toFixed(1));
    t += row('Room for a new instalment (' + c.binding + ')', money(c.maxInstalment) + ' / month');
    t += row('Tested at', pct(c.stressRate) + ' interest, ' + c.years + ' years');
    t += row('Maximum loan', money(c.maxLoan));
    t += row('Loan-to-value limit', pct(c.ltv, 0));
    t += row('Price your loan supports at ' + pct(c.ltv, 0) + ' loan', money(c.maxPriceByLoan));
    if (c.maxPriceByFunds != null) t += row('Price with your cash and CPF', money(c.maxPriceByFunds));
    out.table.innerHTML = t;

    var pl = r.plan, h = '';
    if (pl) {
      h += '<div class="plan-head"><h3>Buying at ' + money(pl.price) + '</h3><span class="badge ' + pl.verdict + '">' +
        (pl.verdict === 'pass' ? 'Within reach' : 'Shortfall') + '</span></div><table class="kv">';
      h += row('Down payment (' + pct(1 - c.ltv, 0) + ')', money(pl.downPayment));
      h += row('Cash (at least ' + pct(c.minCash, 0) + ')', money(pl.cashMin), 'sub');
      h += row('Cash or CPF', money(pl.cpfOrCash), 'sub');
      h += row("Buyer's stamp duty", money(pl.bsd));
      if (pl.absd > 0) h += row("Additional buyer's stamp duty", money(pl.absd));
      h += row('Legal fees (estimate)', money(pl.legal));
      h += row('Total upfront', money(pl.totalUpfront), 'total');
      h += row('Loan (' + pct(c.ltv, 0) + ')', money(pl.loanWanted));
      if (pl.loanShortfall >= 1) h += row('Loan shortfall to cover in cash', money(pl.loanShortfall), 'sub');
      h += row('Monthly instalment at ' + pct(c.rate, 2), money(pl.instalment));
      h += row('Instalment as share of income', pct(pl.mortgageToSalary));
      if (num(input.cash) + num(input.cpf) > 0) {
        h += row('Cash you need on hand', money(pl.cashRequired));
        h += row(pl.cashShortfall >= 1 ? 'Cash shortfall' : 'Cash left after purchase', money(pl.cashShortfall >= 1 ? pl.cashShortfall : pl.remainingCash));
        if (pl.cashShortfall < 1 && pl.remainingCash > 0) h += row('That reserve covers instalments for', pl.reserveYears.toFixed(1) + ' years');
      }
      h += '</table>';
    }
    out.plan.innerHTML = h;
    out.notes.innerHTML = r.notes.map(function (n) { return '<li>' + esc(n) + '</li>'; }).join('');
    if (isHdb && c.binding === 'MSR' && c.maxLoan > 0) out.summary.innerHTML += ' <a class="why-link" href="#hdb-vs-private">Why is HDB lower than private?</a>';
    renderCompare(input);
    document.dispatchEvent(new CustomEvent('tdsr:result', { detail: last }));
  }
  /* Same buyer, both property types, loan only (no cash or CPF), for the "why is HDB lower" note. */
  function renderCompare(input) {
    function run(type) { return TDSR.calculate(Object.assign({}, input, { type: type, cash: '', cpf: '', grants: '', price: '' })); }
    var h = run('hdb'), p = run('private'), a = h.chosen, b = p.chosen;
    if (h.profile.income <= 0) { out.compare.innerHTML = ''; return; }
    function r3(k, x, y) { return '<tr><td>' + k + '</td><td>' + x + '</td><td>' + y + '</td></tr>'; }
    function k(x) { return money(Math.floor(x / 1000) * 1000); }
    var top = Math.max(a.maxPriceByLoan, b.maxPriceByLoan, 1);
    function bar(cls, name, x) { return '<div class="cmp ' + cls + '"><span>' + name + '</span><strong>' + k(x) + '</strong><i style="width:' + (x / top * 100).toFixed(1) + '%"></i></div>'; }
    out.compare.innerHTML = '<p class="cmp-title">Price your income supports</p>' + bar('hdb', 'HDB flat', a.maxPriceByLoan) + bar('private', 'Private property', b.maxPriceByLoan) + '<table><caption>Your figures side by side, before cash and CPF</caption><tr><th></th><th>HDB flat (' + (h.scheme === 'hdbLoan' ? 'HDB loan' : 'bank loan') + ')</th><th>Private property</th></tr>' +
      r3('Most you can pay each month', money(a.maxInstalment), money(b.maxInstalment)) +
      r3('Loan length', a.years + ' years', b.years + ' years') +
      r3('Interest rate used for the test', pct(a.stressRate), pct(b.stressRate)) +
      r3('Maximum loan', k(a.maxLoan), k(b.maxLoan)) + '</table>';
  }
  function num(x) { x = Number(x); return isFinite(x) && x > 0 ? x : 0; }

  function setType(type) {
    state.type = type === 'hdb' ? 'hdb' : 'private';
    document.querySelectorAll('.tab').forEach(function (b) {
      var on = b.dataset.type === state.type; b.classList.toggle('is-on', on); b.setAttribute('aria-selected', on);
    });
    document.querySelectorAll('.hdb-only').forEach(function (el) { el.hidden = state.type !== 'hdb'; });
    $('household').closest('label').hidden = v('loanType') !== 'hdb';
    $('rate').placeholder = state.type === 'hdb' && v('loanType') === 'hdb' ? '2.6' : '2.4';
  }

  document.querySelectorAll('.tab').forEach(function (b) { b.addEventListener('click', function () { setType(b.dataset.type); render(); }); });
  form.addEventListener('input', function () {
    document.querySelector('.joint-only').hidden = !$('joint').checked;
    setType(state.type); render();
  });
  form.addEventListener('submit', function (e) { e.preventDefault(); });

  /* ---- leads ---- */
  function validMobile(s) { return /^(\+?65)?[689]\d{7}$/.test(String(s).replace(/[\s-]/g, '')); }
  function submitLead(lead) {
    var r = last ? last.result : null, c = r ? r.chosen : null;
    var score = TDSR.leadScore(r, lead);
    var payload = {
      name: lead.name, mobile: String(lead.mobile).replace(/[\s-]/g, ''), email: lead.email || '', timeline: lead.timeline || '',
      consent: !!lead.consent, source: lead.source || 'calculator-form', page: location.pathname,
      propertyType: r ? r.type : '', scheme: r ? r.scheme : '', income: r ? Math.round(r.profile.income) : '',
      maxLoan: c ? Math.round(c.maxLoan) : '', maxPrice: c ? Math.round(c.maxPrice) : '',
      targetPrice: r && r.plan ? r.plan.price : '', verdict: r && r.plan ? r.plan.verdict : '',
      score: score.score, band: score.band, reasons: score.reasons.join('; '), notes: lead.notes || ''
    };
    if (firm.demo) {                       /* static public demo: show the flow, send nothing */
      document.dispatchEvent(new CustomEvent('tdsr:lead', { detail: payload }));
      return Promise.resolve({ ok: true, demo: true });
    }
    return fetch(BASE + '/api/lead', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) })
      .then(function (res) { if (!res.ok) throw new Error('HTTP ' + res.status); return res.json(); });
  }
  leadForm.addEventListener('submit', function (e) {
    e.preventDefault();
    var f = leadForm.elements, msg = leadForm.querySelector('.lead-msg');
    function fail(t) { msg.className = 'lead-msg err'; msg.textContent = t; }
    if (!f.name.value.trim()) return fail('Please enter your name.');
    if (!validMobile(f.mobile.value)) return fail('Please enter a Singapore mobile number, for example 9123 4567.');
    if (!f.consent.checked) return fail('Please tick the box so we may contact you.');
    msg.className = 'lead-msg'; msg.textContent = 'Sending...';
    submitLead({ name: f.name.value.trim(), mobile: f.mobile.value, email: f.email.value.trim(), timeline: f.timeline.value, consent: true })
      .then(function () {
        msg.className = 'lead-msg ok';
        if (firm.demo) { msg.textContent = 'Demo only: nothing was saved or sent. On a live site, an adviser would now receive this enquiry.'; return; }
        msg.textContent = 'Thank you. An adviser will contact you ' + (firm.responseTime || 'within one working day') + '.';
        leadForm.querySelector('button').disabled = true;
      })
      .catch(function () { fail('We could not send that just now. Please try again' + (firm.phoneDisplay ? ' or call ' + firm.phoneDisplay : '') + '.'); });
  });

  /* ---- config, branding, FAQ ---- */
  function getJSON(path) { return fetch(BASE + path + VERSION).then(function (r) { if (!r.ok) throw new Error(path); return r.json(); }); }
  function applyFirm(f) {
    firm = f || {};
    document.querySelectorAll('[data-firm]').forEach(function (el) { if (firm[el.dataset.firm]) el.textContent = firm[el.dataset.firm]; });
    if (firm.demo) {
      var bar = document.createElement('p'); bar.className = 'demo-bar';
      bar.textContent = 'Demo site. ' + firm.name + ' is a demo brand, not a licensed property agency. Contact details entered here are not saved or sent.';
      document.body.insertBefore(bar, document.body.firstChild);
    }
    document.querySelectorAll('.logo-img').forEach(function (el) { if (firm.logo) el.src = firm.logo; el.hidden = !firm.logo; });
    document.querySelectorAll('.logo-mark').forEach(function (el) { el.hidden = !!firm.logo; });
    if (!firm.logo) document.getElementById('favicon').remove();
    if (window.TDSRTheme) TDSRTheme.setFirmColors(firm.colors);
  }
  function applyRates(r) {
    TDSR.configure(r);
    var d = r.lastReviewed ? new Date(r.lastReviewed + 'T00:00:00') : null;
    document.querySelectorAll('[data-rates="reviewed"]').forEach(function (el) { if (d) el.textContent = d.getFullYear(); });
    document.querySelectorAll('[data-rates="reviewedFull"]').forEach(function (el) { if (d) el.textContent = d.toLocaleDateString('en-SG', { day: 'numeric', month: 'long', year: 'numeric' }); });
  }
  function renderFaq(items) {
    kb = items || [];
    var shown = kb.filter(function (x) { return x.showOnPage; });
    out.faq.innerHTML = shown.map(function (x) { return '<details><summary>' + esc(x.q) + '</summary><p>' + esc(x.a) + '</p></details>'; }).join('');
    var ld = document.createElement('script'); ld.type = 'application/ld+json';
    ld.textContent = JSON.stringify({ '@context': 'https://schema.org', '@type': 'FAQPage',
      mainEntity: shown.map(function (x) { return { '@type': 'Question', name: x.q, acceptedAnswer: { '@type': 'Answer', text: x.a } }; }) });
    document.head.appendChild(ld);
  }

  var ready = Promise.all([
    getJSON('/config/rates.json').then(applyRates).catch(function () {}),
    getJSON('/config/firm.json').then(applyFirm).catch(function () {}),
    getJSON('/knowledge/faq.json').then(function (d) { renderFaq(d.items); }).catch(function () {})
  ]).then(function () { setType('private'); render(); });

  /* Phones: the figure stays in view at the bottom until the result itself is on screen. */
  if (window.IntersectionObserver) new IntersectionObserver(function (e) { document.body.classList.toggle('result-seen', e[e.length - 1].isIntersecting || e[e.length - 1].boundingClientRect.top < 0); }).observe(document.querySelector('.result-big'));

  /* Public hooks used by the chat bot, the embed and the recorded demo. */
  window.TDSRApp = {
    ready: ready,
    firm: function () { return firm; }, kb: function () { return kb; },
    last: function () { return last; }, submitLead: submitLead, validMobile: validMobile, money: money,
    set: function (values) {
      if (values.type) setType(values.type);
      Object.keys(values).forEach(function (k) {
        var el = $(k); if (!el) return;
        if (el.type === 'checkbox') el.checked = !!values[k]; else el.value = values[k];
      });
      document.querySelector('.joint-only').hidden = !$('joint').checked;
      setType(state.type); render(); return last;
    }
  };
})();
