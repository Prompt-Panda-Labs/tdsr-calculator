/* Chat window. Two modes, chosen automatically:
   - "live": the server has an AI key, so messages go to POST /api/chat (Claude) and tool calls run here in the browser.
   - "scripted": no key, so the built-in BotBrain answers. Same window, same lead capture. */
(function () {
  'use strict';
  var App = window.TDSRApp, Brain = window.BotBrain;
  if (!App || !Brain) return;
  var BASE = (window.TDSR_BASE || '..').replace(/\/$/, '');
  var mode = 'scripted', brain = null, history = [], lastResult = null, busy = false, opened = false;
  var panel, log, chipsEl, input, launch;

  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function add(role, text) { var m = el('div', 'cw-msg ' + role, text); log.appendChild(m); log.scrollTop = log.scrollHeight; return m; }
  function chips(list) {
    chipsEl.innerHTML = '';
    (list || []).forEach(function (c) { var b = el('button', 'cw-chip', c); b.type = 'button'; b.onclick = function () { send(c); }; chipsEl.appendChild(b); });
  }
  function show(res) { (res.messages || []).forEach(function (m) { if (m) add('bot', m); }); chips(res.chips); }

  function fillCalculator(s) {
    var vals = { type: s.type, loanType: s.loanType || 'bank', age1: s.age, fixed1: s.income, var1: 0, joint: !!s.age2,
      creditCard: 0, car: 0, other: s.debts || 0, propertyLoans: 0, price: s.price || '',
      /* the bot's figures assume nothing else, so clear anything left on the form */
      cash: '', cpf: '', grants: '', outstandingHomeLoans: 0, propertiesOwned: 0, residency: 'SC', tenureMode: 'standard', rate: '', pledgedAssets: '', unpledgedAssets: '' };
    if (s.age2) { vals.age2 = s.age2; vals.fixed2 = s.income2; vals.var2 = 0; }
    App.set(vals);
  }

  /* ---- tools the AI model can call (run in the browser) ---- */
  function runTool(name, args) {
    try {
      if (name === 'calculate_affordability') {
        lastResult = TDSR.calculate(Brain.toEngineInput(args));
        return Promise.resolve(Brain.summarise(lastResult));
      }
      if (name === 'search_knowledge_base') {
        return Promise.resolve({ results: Brain.searchKb(App.kb(), args.query || '', 3).map(function (h) { return { question: h.item.q, answer: h.item.a, source: h.item.source }; }) });
      }
      if (name === 'capture_lead') {
        if (args.consent !== true) return Promise.resolve({ ok: false, error: 'Consent not given. Ask the visitor to agree to be contacted first.' });
        if (!Brain.validMobile(args.mobile || '')) return Promise.resolve({ ok: false, error: 'Mobile is not a valid Singapore number (8 digits starting 6, 8 or 9). Ask again.' });
        if (!args.name) return Promise.resolve({ ok: false, error: 'Name missing.' });
        return App.submitLead({ name: args.name, mobile: args.mobile, email: args.email, timeline: args.timeline, consent: true, source: 'chat-bot-ai', notes: args.notes })
          .then(function () { return { ok: true, response_time: App.firm().responseTime }; }, function () { return { ok: false, error: 'Could not save. Ask the visitor to use the form on the page.' }; });
      }
      if (name === 'handoff_to_adviser') {
        var f = App.firm();
        return Promise.resolve({ office_hours: f.officeHours, phone: f.phoneDisplay, email: f.email, response_time: f.responseTime, next_step: 'Offer to take name, mobile and consent with capture_lead so an adviser calls back.' });
      }
    } catch (e) { return Promise.resolve({ error: String(e.message || e) }); }
    return Promise.resolve({ error: 'Unknown tool ' + name });
  }

  function liveLoop(depth) {
    return fetch(BASE + '/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(history) })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(function (res) {
        if (!res || !Array.isArray(res.content)) throw new Error('bad response');
        history.push({ role: 'assistant', content: res.content });
        res.content.forEach(function (b) { if (b.type === 'text' && b.text.trim()) add('bot', b.text.trim()); });
        var uses = res.content.filter(function (b) { return b.type === 'tool_use'; });
        if (res.stop_reason !== 'tool_use' || !uses.length) return;
        if (depth >= 6) throw new Error('too many tool rounds');
        return Promise.all(uses.map(function (u) { return runTool(u.name, u.input || {}); })).then(function (results) {
          history.push({ role: 'user', content: results.map(function (r, i) { return { type: 'tool_result', tool_use_id: uses[i].id, content: JSON.stringify(r) }; }) });
          return liveLoop(depth + 1);
        });
      });
  }

  function send(text) {
    text = String(text || '').trim(); if (!text || busy) return Promise.resolve();
    open(); busy = true; add('user', text); chips([]); input.value = '';
    var typing = add('bot typing', '...');
    var p;
    if (mode === 'live') {
      var mark = history.length;
      history.push({ role: 'user', content: text });
      p = liveLoop(0).catch(function () {
        history.length = mark; mode = 'scripted';               /* AI unreachable: carry on with the scripted bot */
        return brain.reply(text).then(show);
      });
    } else p = brain.reply(text).then(show);
    return p.then(function () { typing.remove(); busy = false; log.scrollTop = log.scrollHeight; }, function () { typing.remove(); busy = false; add('bot', 'Sorry, something went wrong. Please use the form on this page.'); });
  }

  function open() {
    if (!panel) build();
    panel.hidden = false; launch.hidden = true;
    if (!opened) { opened = true; show(brain.greet()); }
    setTimeout(function () { input.focus(); }, 0);
  }
  function close() { panel.hidden = true; launch.hidden = false; }

  function build() {
    var f = App.firm(), name = f.botName || 'Hana';
    brain = Brain.create({
      firm: f, kb: App.kb(), calculate: TDSR.calculate, fillCalculator: fillCalculator,
      submitLead: function (lead) { return App.submitLead(lead); }
    });
    panel = el('section', 'cw-panel'); panel.hidden = true; panel.setAttribute('aria-label', 'Chat with ' + name);
    var head = el('div', 'cw-head'), id = el('div', 'cw-id'), title = el('div');
    if (f.logo) { var av = el('img', 'cw-avatar'); av.src = f.logo; av.alt = ''; id.appendChild(av); }
    title.appendChild(el('strong', null, name + ' · ' + (f.shortName || f.name || '')));
    title.appendChild(el('small', null, 'Virtual assistant · estimates only'));
    var x = el('button', 'cw-close', '×'); x.type = 'button'; x.setAttribute('aria-label', 'Close chat'); x.onclick = close;
    id.appendChild(title); head.appendChild(id); head.appendChild(x);
    log = el('div', 'cw-log'); log.setAttribute('aria-live', 'polite');
    chipsEl = el('div', 'cw-chips');
    var form = el('form', 'cw-form'); input = el('input'); input.placeholder = 'Type your question'; input.maxLength = 500; input.setAttribute('aria-label', 'Message');
    var go = el('button', 'btn', 'Send'); go.type = 'submit';
    form.appendChild(input); form.appendChild(go);
    form.onsubmit = function (e) { e.preventDefault(); send(input.value); };
    panel.appendChild(head); panel.appendChild(log); panel.appendChild(chipsEl); panel.appendChild(form);
    panel.appendChild(el('p', 'cw-note', 'Automated assistant. Please do not share NRIC or bank details.'));
    document.body.appendChild(panel);
  }

  App.ready.then(function () {
    launch = el('button', 'cw-launch', 'Chat with ' + (App.firm().botName || 'Hana')); launch.type = 'button'; launch.onclick = open;
    document.body.appendChild(launch);
    build();
    if (!App.firm().demo) fetch(BASE + '/api/health').then(function (r) { return r.json(); }).then(function (h) { if (h && h.llm) mode = 'live'; }).catch(function () {});
  });

  window.TDSRChat = { open: open, close: close, send: send, mode: function () { return mode; } };
})();
