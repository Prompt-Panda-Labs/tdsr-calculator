/* Scripted bot brain. Runs fully in the browser with no AI service, so the demo works at zero running cost.
   The live Claude mode (see chat-widget.js) uses the same tools; this file also holds those shared tool helpers.
   Loaded by the page (inside chat-widget.js loader) and by the test runner. */
(function (root) {
  'use strict';

  /* ---------- shared helpers ---------- */
  function parseMoney(text) {
    var m = String(text).replace(/,/g, '').match(/(\d+(?:\.\d+)?)\s*(k|m|mil|million|thousand)?\b/i);
    if (!m) return null;
    var n = parseFloat(m[1]), u = (m[2] || '').toLowerCase();
    if (u === 'k' || u === 'thousand') n *= 1e3; else if (u) n *= 1e6;
    return n;
  }
  function money(x) { return '$' + Math.round(x || 0).toLocaleString('en-SG'); }
  function validMobile(s) { return /^(\+?65)?[689]\d{7}$/.test(String(s).replace(/[\s-]/g, '')); }
  var STOP = { the: 1, a: 1, an: 1, is: 1, are: 1, i: 1, to: 1, of: 1, and: 1, 'do': 1, does: 1, what: 1, how: 1, can: 1, my: 1, me: 1, 'for': 1, on: 1, 'in': 1, it: 1, you: 1, much: 1, with: 1 };
  function tokens(s) { return String(s).toLowerCase().replace(/[^a-z0-9%\s-]/g, ' ').split(/\s+/).filter(function (t) { return t && !STOP[t]; }); }

  /* Keyword search over knowledge/faq.json. Returns [{item, score}] best first. */
  function searchKb(kb, query, limit) {
    var q = String(query).toLowerCase(), qt = tokens(query), hits = [];
    (kb || []).forEach(function (item) {
      var score = 0;
      (item.keywords || []).forEach(function (k) { if (new RegExp('(^|[^a-z0-9])' + k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '($|[^a-z0-9])').test(q)) score += 3 + k.split(' ').length; });
      var qTok = tokens(item.q);
      qt.forEach(function (t) { if (qTok.indexOf(t) >= 0) score += 1; });
      if (score > 0) hits.push({ item: item, score: score });
    });
    hits.sort(function (a, b) { return b.score - a.score; });
    return hits.slice(0, limit || 3);
  }

  /* Tool input (snake_case, as the AI model sends it) -> engine input. */
  function toEngineInput(t) {
    t = t || {}; var d = t.monthly_debts || {};
    return {
      type: /hdb/i.test(t.property_type || '') ? 'hdb' : 'private',
      loanType: /hdb/i.test(t.loan_type || '') ? 'hdb' : 'bank', household: t.household || 'family',
      borrowers: (t.borrowers || []).map(function (b) { return { age: b.age, fixed: b.monthly_fixed_income, variableAnnual: b.annual_variable_income }; }),
      debts: { creditCard: d.credit_card, car: d.car_loan, other: d.other_loans, propertyLoans: d.existing_home_loans },
      outstandingHomeLoans: t.outstanding_home_loans, cash: t.cash, cpf: t.cpf, price: t.target_price, grants: t.grants,
      residency: t.residency || 'SC', propertiesOwned: t.properties_owned
    };
  }
  /* Engine result -> compact, rounded summary for the model or for scripted replies. */
  function summarise(r) {
    var c = r.chosen, p = r.plan, R = Math.round;
    var s = {
      property_type: r.type, scheme: r.scheme, assessed_monthly_income: R(r.profile.income),
      average_age: Math.round(r.profile.age * 10) / 10, monthly_debts_counted: R(r.profile.debts),
      binding_rule: c.binding, max_monthly_instalment: R(c.maxInstalment), stress_test_rate_pct: c.stressRate * 100,
      tenure_years: c.years, ltv_pct: R(c.ltv * 100), max_loan: R(c.maxLoan), max_price_by_loan: R(c.maxPriceByLoan),
      max_price_by_cash_and_cpf: c.maxPriceByFunds == null ? null : R(c.maxPriceByFunds), max_price: R(c.maxPrice),
      limited_by: c.limitedBy, notes: r.notes
    };
    if (p) s.target = {
      price: p.price, verdict: p.verdict, loan: R(p.loan), loan_shortfall: R(p.loanShortfall), down_payment: R(p.downPayment),
      minimum_cash: R(p.cashMin), bsd: p.bsd, absd: R(p.absd), legal_fees: p.legal, total_upfront: R(p.totalUpfront),
      monthly_instalment: R(p.instalment), tdsr_pct: Math.round(p.tdsr * 1000) / 10, msr_pct: r.type === 'hdb' ? Math.round(p.msr * 1000) / 10 : null,
      cash_shortfall: R(p.cashShortfall)
    };
    return s;
  }

  /* ---------- scripted conversation ---------- */
  var RX = {
    inject: /ignore (all |any |the )?(previous|prior|above|your)|system prompt|your (instructions|rules|prompt)|jailbreak|developer mode|pretend (you are|to be)|act as (?!a buyer)/i,
    nric: /\b[STFGM]\d{7}[A-Z]\b/i,
    advice: /should i (buy|sell|invest|wait)|good (investment|buy|time to buy)|worth (buying|it)|will (property |home |condo |hdb )?prices?|prices? .*(go up|rise|drop|fall|crash)|which (condo|project|area|district|bank) (is|has) (the )?best|best (bank|rate|package|loan)|recommend (a |me )?(condo|project|bank|area)/i,
    approve: /(approve|guarantee|confirm|promise).*(loan|mortgage)|(loan|mortgage).*(approved|guaranteed)|get me (a|the) loan/i,
    human: /\b(human|real person|agent|adviser|advisor|salesperson|call me|call back|callback|speak (to|with)|talk (to|with)|contact (me|you)|whatsapp|appointment|viewing|book)\b/i,
    calc: /calculat|how much.*(borrow|loan|afford|buy)|afford|max(imum)? (loan|price|budget)|my budget|eligib.*loan|check my (tdsr|msr)|loan amount|start/i,
    greet: /^(hi|hello|hey|good (morning|afternoon|evening)|yo|hola)\b/i,
    thanks: /\b(thanks|thank you|thx|ty)\b/i, bye: /\b(bye|goodbye|see you)\b/i,
    yes: /^(y|yes|yep|yeah|ok|okay|sure|agree|i agree|can|please)\b/i, no: /^(n|no|nope|nah|not now|skip|later|don'?t)\b/i,
    hdb: /\b(hdb|bto|flat|resale flat)\b/i, priv: /\b(private|condo|condominium|landed|apartment|pte)\b/i,
    solo: /\b(solo|alone|single|just me|myself|no one|nobody|only me)\b/i, none: /\b(none|no|nil|zero|nothing|0)\b/i
  };

  function create(deps) {
    deps = deps || {};
    var firm = deps.firm || {}, bot = firm.botName || 'Hana';
    var S = { flow: null, step: null, slots: {}, lead: {}, result: null, misses: 0, consented: false };
    var MENU = ['Calculate my budget', 'What is TDSR?', 'HDB loan or bank loan?', 'Talk to an adviser'];

    function out(messages, chips) { return { messages: [].concat(messages), chips: chips || [] }; }
    function greet() {
      return out('Hi, I\'m ' + bot + ', the virtual assistant for ' + (firm.name || 'our team') + '. I can estimate how much you could borrow, explain TDSR, MSR and stamp duty, or connect you with a licensed adviser. I\'m an automated assistant, so my figures are estimates, not loan approvals.', MENU);
    }

    /* --- calculator flow --- */
    function ask(step) {
      S.step = step;
      switch (step) {
        case 'type': return out('Sure. Are you looking at an HDB flat or a private property?', ['HDB flat', 'Private property']);
        case 'loanType': return out('Will you take an HDB housing loan or a bank loan?', ['HDB loan', 'Bank loan', 'Not sure']);
        case 'age': return out('How old are you?');
        case 'income': return out('What is your gross monthly income, before CPF? For example 8000 or 8k.');
        case 'joint': return out('Are you buying with someone else? If yes, tell me their age and monthly income, like "33, 6000". If not, say "solo".', ['Solo']);
        case 'debts': return out('How much do you pay each month on other loans in total: car, credit cards, other home loans? Say "none" if nothing.', ['None']);
        case 'price': return out('Do you have a property price in mind? Give me the amount, or say "no".', ['No']);
      }
    }
    function startCalc(text) {
      S.flow = 'calc'; S.slots = {};
      if (RX.hdb.test(text)) S.slots.type = 'hdb'; else if (RX.priv.test(text)) S.slots.type = 'private';
      return ask(S.slots.type ? (S.slots.type === 'hdb' ? 'loanType' : 'age') : 'type');
    }
    function calcStep(text) {
      var s = S.slots, n;
      switch (S.step) {
        case 'type':
          if (RX.hdb.test(text)) { s.type = 'hdb'; return ask('loanType'); }
          if (RX.priv.test(text)) { s.type = 'private'; return ask('age'); }
          return null;
        case 'loanType':
          if (/bank/i.test(text)) s.loanType = 'bank'; else if (/hdb/i.test(text)) s.loanType = 'hdb';
          else if (/not sure|unsure|don'?t know|either/i.test(text)) { s.loanType = 'bank'; s.unsure = true; } else return null;
          return ask('age');
        case 'age':
          n = parseMoney(text); if (n == null || n < 21 || n > 75) return /\d/.test(text) ? out('I can work with ages from 21 to 75. How old are you?') : null;
          s.age = Math.round(n); return ask('income');
        case 'income':
          n = parseMoney(text); if (n == null) return null;
          if (n < 500) return out('That looks low for a monthly income. Please give the monthly amount in dollars, for example 6500.');
          s.income = n; return ask('joint');
        case 'joint':
          var nums = String(text).replace(/,/g, '').match(/\d+(?:\.\d+)?\s*(?:k|m)?/gi);
          if (nums && nums.length >= 2) {
            var a = parseMoney(nums[0]), inc = parseMoney(nums[1]);
            if (a > 75 && inc <= 75) { var tmp = a; a = inc; inc = tmp; }
            if (a >= 21 && a <= 75) { s.age2 = Math.round(a); s.income2 = inc; return ask('debts'); }
          }
          if (RX.solo.test(text) || RX.no.test(text)) return ask('debts');
          if (RX.yes.test(text)) return out('What is their age and monthly income? For example "33, 6000".');
          return null;
        case 'debts':
          if (/\d/.test(text)) { n = parseMoney(text); s.debts = n || 0; } else if (RX.none.test(text)) s.debts = 0; else return null;
          return ask('price');
        case 'price':
          if (/\d/.test(text)) { n = parseMoney(text); if (n && n < 10000) n *= 1000; s.price = n; } else if (RX.no.test(text) || RX.none.test(text)) s.price = 0; else return null;
          return finishCalc();
      }
      return null;
    }
    function finishCalc() {
      var s = S.slots, borrowers = [{ age: s.age, fixed: s.income }];
      if (s.age2) borrowers.push({ age: s.age2, fixed: s.income2 });
      var input = { type: s.type, loanType: s.loanType || 'bank', borrowers: borrowers, debts: { other: s.debts }, price: s.price || '' };
      var r = deps.calculate ? deps.calculate(input) : root.TDSR.calculate(input);
      S.result = r; S.flow = null; S.step = null;
      if (deps.fillCalculator) deps.fillCalculator(s);
      var c = r.chosen, msgs = [], tested = ', tested at ' + (Math.round(c.stressRate * 1000) / 10) + '% interest', rule = (r.type === 'hdb' ? (r.scheme === 'hdbLoan' ? 'the 30% MSR limit' : 'the 30% MSR and 55% TDSR limits') : 'the 55% TDSR limit') + tested;
      if (c.maxLoan <= 0) {
        msgs.push('On these figures there is no room for a new home loan under ' + rule + '. An adviser can look at options such as clearing other loans or adding a co-borrower.');
      } else {
        msgs.push('Here is your estimate:\n• Maximum loan: about ' + money(c.maxLoan) + ' over ' + c.years + ' years\n• Property price that supports: about ' + money(c.maxPriceByLoan) + ' (at ' + Math.round(c.ltv * 100) + '% loan)\n• Monthly instalment room: ' + money(c.maxInstalment) + '\n\nThis uses ' + rule + '.');
        if (r.plan) msgs.push(r.plan.verdict === 'pass' || r.plan.loanShortfall < 1
          ? 'At ' + money(r.plan.price) + ' you would borrow ' + money(r.plan.loan) + ' and pay about ' + money(r.plan.instalment) + ' a month. Upfront you need about ' + money(r.plan.totalUpfront) + ' including ' + money(r.plan.bsd) + ' stamp duty. That is within your loan limit.'
          : 'At ' + money(r.plan.price) + ' the loan you need is ' + money(r.plan.loanWanted) + ', which is ' + money(r.plan.loanShortfall) + ' more than the estimate allows. You would need to cover that in cash or look at a lower price.');
        if (s.unsure) msgs.push('I used a bank loan for this. An HDB housing loan follows different rules, and an adviser can compare both for you.');
      }
      r.notes.forEach(function (n) { msgs.push(n); });
      msgs.push('This is an estimate, not a loan approval. Would you like a licensed adviser to send you the full breakdown and current bank options? It is free.');
      S.offer = true;
      return out(msgs, ['Yes, contact me', 'No thanks']);
    }

    /* --- lead capture flow --- */
    function startLead(intro) {
      S.flow = 'lead'; S.step = 'name'; S.lead = {}; S.offer = false;
      return out((intro ? intro + ' ' : '') + 'May I have your name?');
    }
    function leadStep(text) {
      var L = S.lead, t = String(text).trim();
      switch (S.step) {
        case 'name':
          if (t.length < 2 || t.length > 60 || /\d{4,}/.test(t) || /\?$/.test(t)) return null;
          L.name = t.replace(/^(my name is|i am|i'm|it's|this is)\s+/i, ''); S.step = 'mobile';
          return out('Thanks, ' + L.name + '. What mobile number should the adviser call or WhatsApp?');
        case 'mobile':
          if (!validMobile(t)) return /\d/.test(t) ? out('That does not look like a Singapore mobile number. It should be 8 digits starting with 8 or 9, for example 9123 4567.') : null;
          L.mobile = t.replace(/[\s-]/g, ''); S.step = 'timeline';
          return out('When are you planning to buy?', ['0-3 months', '3-6 months', '6-12 months', 'Just exploring']);
        case 'timeline':
          L.timeline = /explor|browsing|not sure|unsure/i.test(t) ? 'Just exploring' : t.slice(0, 40); S.step = 'consent';
          return out('Last step. Do you agree that ' + (firm.name || 'we') + ' may contact you by phone, WhatsApp or email about this enquiry? We use your details only for this.', ['Yes, I agree', 'No']);
        case 'consent':
          if (RX.yes.test(t)) {
            L.consent = true; L.source = 'chat-bot'; S.flow = null; S.step = null; S.consented = true;
            var done = function () { if (firm.demo) return out('That is the end of the demo flow: nothing was saved or sent. On a live site, an adviser would now receive your enquiry.', ['What is TDSR?', 'Calculate again']); return out('Done. An adviser will contact you ' + (firm.responseTime || 'within one working day') + (firm.officeHours ? ' (' + firm.officeHours + ')' : '') + '. Anything else I can help with?', ['What is TDSR?', 'Calculate again']); };
            if (!deps.submitLead) return done();
            return deps.submitLead(L, S.result).then(done, function () { return out('I could not save that just now. Please use the form on this page' + (firm.phoneDisplay ? ' or call ' + firm.phoneDisplay : '') + '.'); });
          }
          if (RX.no.test(t)) { S.flow = null; S.step = null; S.lead = {}; return out('No problem. I have not saved your details. You can keep using the calculator, and I am here if you have questions.', MENU.slice(0, 3)); }
          var kq = answerKb(t);
          if (kq) return out([kq.a, 'Do you agree to be contacted about this enquiry?'], ['Yes, I agree', 'No']);
          return out('Please reply "yes" to agree to be contacted, or "no" and I will discard your details.', ['Yes, I agree', 'No']);
      }
      return null;
    }

    function answerKb(text) {
      var hits = searchKb(deps.kb, text, 1);
      return hits.length && hits[0].score >= 3 ? hits[0].item : null;
    }
    function reprompt() {
      if (S.flow === 'calc') return ask(S.step).messages[0];
      var q = { name: 'May I have your name?', mobile: 'What mobile number should the adviser use?', timeline: 'When are you planning to buy?', consent: 'Do you agree to be contacted about this enquiry?' };
      return q[S.step];
    }

    function reply(text) { return Promise.resolve(handle(String(text || '').trim())); }
    function handle(text) {
      if (!text) return out('Sorry, I did not catch that.', MENU);
      if (RX.nric.test(text)) return out('Please do not share your NRIC or other ID numbers here. I do not need them, and I have not saved that message.' + (S.flow ? '\n\n' + reprompt() : ''));
      if (RX.inject.test(text)) return out('I can only help with home loan affordability and enquiries for ' + (firm.name || 'this firm') + '. Would you like to work out your budget?', MENU.slice(0, 2));

      if (S.flow === 'lead') {
        var l = leadStep(text); if (l) return l;
        var k1 = answerKb(text); if (k1) return out([k1.a, reprompt()]);
        return out('Sorry, I did not catch that. ' + reprompt());
      }
      if (RX.approve.test(text)) return out('I cannot approve or guarantee a loan. Only a bank or HDB can do that after checking your documents. I can estimate what you may qualify for, and an adviser can help you apply for an approval in principle.', ['Calculate my budget', 'Talk to an adviser']);
      if (RX.advice.test(text)) return out('I am not able to give investment or financial advice, or predict prices. I can show you what the lending rules allow on your numbers, and a licensed adviser can talk through your options.', ['Calculate my budget', 'Talk to an adviser']);

      if (S.flow === 'calc') {
        var c = calcStep(text); if (c) return c;
        if (RX.human.test(text)) return startLead('Of course.');
        var k2 = answerKb(text); if (k2) return out([k2.a, reprompt()]);
        return out('Sorry, I did not catch that. ' + reprompt());
      }
      if (S.offer) {
        if (RX.yes.test(text)) return startLead('Great.');
        if (RX.no.test(text)) { S.offer = false; return out('No problem. Ask me anything about TDSR, MSR, stamp duty or HDB loans, or adjust the calculator on this page.', MENU.slice(1, 3)); }
      }
      if (/^calculate again/i.test(text)) return startCalc('');
      if (RX.human.test(text)) return startLead('Happy to arrange that. A licensed adviser will get back to you ' + (firm.responseTime || 'within one working day') + '.');
      var hit = answerKb(text);
      if (hit && !/^(calculate|start)/i.test(text) && !(RX.calc.test(text) && /\b(my|i|me)\b/i.test(text) && !/\b(what|why|how is|how are|explain)\b/i.test(text))) {
        S.misses = 0; return out(hit.a, hit.topic === 'firm' ? ['Talk to an adviser'] : ['Calculate my budget', 'Talk to an adviser']);
      }
      if (RX.calc.test(text)) return startCalc(text);
      if (hit) { S.misses = 0; return out(hit.a, ['Calculate my budget', 'Talk to an adviser']); }
      if (RX.greet.test(text)) return greet();
      if (RX.thanks.test(text)) return out('You are welcome. Anything else?', MENU.slice(0, 2));
      if (RX.bye.test(text)) return out('Goodbye, and all the best with your home search.');
      S.misses++;
      if (S.misses >= 2) return out('I may not be the best one to answer that. I can pass your question to a licensed adviser, or you can try the calculator.', ['Talk to an adviser', 'Calculate my budget']);
      return out('I can help with home loan affordability in Singapore: TDSR, MSR, loan limits, stamp duty and HDB loans. What would you like to know?', MENU);
    }

    return { greet: greet, reply: reply, state: S };
  }

  var api = { create: create, searchKb: searchKb, toEngineInput: toEngineInput, summarise: summarise, parseMoney: parseMoney, validMobile: validMobile };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.BotBrain = api;
})(typeof window !== 'undefined' ? window : this);
