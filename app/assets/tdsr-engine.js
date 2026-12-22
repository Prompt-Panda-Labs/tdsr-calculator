/* TDSR engine: one set of pure functions shared by the calculator UI, the chat bot and the test suite.
   Private-property logic follows the firm's planning workbook ("Plan 1 (Don't Sell)" + "Bio Data" tabs).
   HDB logic follows MAS MSR/TDSR rules and HDB loan rules. All numbers come from config/rates.json. */
(function (root) {
  'use strict';

  var RATES = {
    tdsrLimit: 0.55, msrLimit: 0.30, variableIncomeHaircut: 0.30,
    assetAmortisationMonths: 48, pledgedAssetHaircut: 0, unpledgedAssetHaircut: 0.70, guarantorShare: 0.20,
    stressRate: { privateProperty: 0.045, bankResidential: 0.04, hdbLoanFloor: 0.03 },
    indicativeRate: { bank: 0.024, hdbLoan: 0.026 },
    tenure: {
      'private': { standard: { maxYears: 30, ageCap: 65 }, extended: { maxYears: 35, ageCap: 75 } },
      hdbBank: { standard: { maxYears: 25, ageCap: 65 }, extended: { maxYears: 30, ageCap: 75 } },
      hdbLoan: { standard: { maxYears: 25, ageCap: 65 } }
    },
    ltv: { standard: [0.75, 0.45, 0.35], extended: [0.55, 0.25, 0.15], hdbLoan: 0.75 },
    minCash: { standard: [0.05, 0.25, 0.25], extended: [0.10, 0.25, 0.25], hdbLoan: 0 },
    bsdTiers: [[180000, 0.01], [180000, 0.02], [640000, 0.03], [500000, 0.04], [1500000, 0.05], [null, 0.06]],
    absd: { SC: [0, 0.20, 0.30], PR: [0.05, 0.30, 0.35], FR: [0.60, 0.60, 0.60] },
    legalFees: { 'private': 4000, hdb: 2500 },
    hdbLoanIncomeCeiling: { family: 14000, extended: 21000, single: 7000 },
    cpf: { ordinaryWageCeiling: 8000, oaRateByAge: [[35, 0.23], [45, 0.21], [50, 0.19], [55, 0.15], [60, 0.12], [65, 0.035], [200, 0.01]] }
  };

  function configure(r) {
    if (!r) return RATES;
    Object.keys(r).forEach(function (k) {
      if (k.charAt(0) === '_' || k === 'sources' || k === 'lastReviewed') return;
      RATES[k] = r[k];
    });
    return RATES;
  }

  function num(v) { v = Number(v); return isFinite(v) && v > 0 ? v : 0; }

  /* Excel PMT / PV equivalents (payment in arrears, monthly compounding). */
  function pmt(annualRate, years, principal) {
    var n = Math.round(years * 12), i = annualRate / 12;
    if (n <= 0 || principal <= 0) return 0;
    if (i === 0) return principal / n;
    return principal * i / (1 - Math.pow(1 + i, -n));
  }
  function pv(annualRate, years, payment) {
    var n = Math.round(years * 12), i = annualRate / 12;
    if (n <= 0 || payment <= 0) return 0;
    if (i === 0) return payment * n;
    return payment * (1 - Math.pow(1 + i, -n)) / i;
  }

  function bsd(price) {
    var left = num(price), duty = 0;
    for (var t = 0; t < RATES.bsdTiers.length && left > 0; t++) {
      var band = RATES.bsdTiers[t][0], slice = band === null ? left : Math.min(left, band);
      duty += slice * RATES.bsdTiers[t][1];
      left -= slice;
    }
    return Math.floor(duty);
  }
  function absdRate(residency, propertiesOwned) {
    var row = RATES.absd[residency] || RATES.absd.SC;
    return row[Math.min(num(propertiesOwned), row.length - 1)];
  }
  function cpfOaRate(age) {
    var t = RATES.cpf.oaRateByAge;
    for (var k = 0; k < t.length; k++) if (age <= t[k][0]) return t[k][1];
    return 0;
  }

  /* Income and debts as a lender assesses them. */
  function profile(input) {
    var h = RATES.variableIncomeHaircut, wAge = 0, wInc = 0, fixed = 0, variableCounted = 0, oa = 0, firstAge = 0;
    (input.borrowers || []).forEach(function (b) {
      var age = num(b.age); if (!age) return;
      if (!firstAge) firstAge = age;
      var f = num(b.fixed), v = num(b.variableAnnual) / 12 * (1 - h) + num(b.rental) * (1 - h), inc = f + v;
      fixed += f; variableCounted += v; wAge += age * inc; wInc += inc;
      oa += Math.min(f, RATES.cpf.ordinaryWageCeiling) * cpfOaRate(age);
    });
    var m = RATES.assetAmortisationMonths;
    var assetIncome = num(input.pledgedAssets) * (1 - RATES.pledgedAssetHaircut) / m +
                      num(input.unpledgedAssets) * (1 - RATES.unpledgedAssetHaircut) / m;
    var d = input.debts || {};
    var propertyDebt = num(d.propertyLoans) + num(d.guaranteed) * RATES.guarantorShare;
    var otherDebt = num(d.creditCard) + num(d.car) + num(d.other);
    return {
      age: wInc > 0 ? wAge / wInc : firstAge,          /* income-weighted average age (IWAA) */
      income: wInc + assetIncome,
      fixedIncome: fixed, variableCounted: variableCounted, assetIncome: assetIncome,
      propertyDebt: propertyDebt, otherDebt: otherDebt, debts: propertyDebt + otherDebt,
      oaMonthly: oa
    };
  }

  function scheme(input) {
    if (input.type === 'hdb') return input.loanType === 'hdb' ? 'hdbLoan' : 'hdbBank';
    return 'private';
  }

  function fees(input, price) {
    var legal = input.legalFees != null && input.legalFees !== '' ? num(input.legalFees)
      : RATES.legalFees[input.type === 'hdb' ? 'hdb' : 'private'];
    var b = bsd(price), a = price * absdRate(input.residency || 'SC', input.propertiesOwned);
    return { bsd: b, absd: a, legal: legal, total: b + a + legal };
  }

  /* One loan structure (standard or extended tenure) worked out end to end. */
  function option(input, p, key, mode) {
    var t = RATES.tenure[key][mode]; if (!t) return null;
    var n = Math.min(2, num(input.outstandingHomeLoans));
    var isHdbLoan = key === 'hdbLoan';
    var years = Math.max(0, Math.floor(Math.min(t.maxYears, t.ageCap - p.age) + 1e-9));
    var ltv = isHdbLoan ? RATES.ltv.hdbLoan : RATES.ltv[mode][n];
    var minCash = isHdbLoan ? RATES.minCash.hdbLoan : RATES.minCash[mode][n];
    var stress = isHdbLoan ? Math.max(RATES.stressRate.hdbLoanFloor, RATES.indicativeRate.hdbLoan)
      : (input.stressRate != null && input.stressRate !== '' ? num(input.stressRate) : (key === 'private' && RATES.stressRate.privateProperty ? RATES.stressRate.privateProperty : RATES.stressRate.bankResidential));
    var actual = input.rate != null && input.rate !== '' ? num(input.rate)
      : (isHdbLoan ? RATES.indicativeRate.hdbLoan : RATES.indicativeRate.bank);

    var tdsrRoom = p.income * RATES.tdsrLimit - p.debts;
    var msrRoom = p.income * RATES.msrLimit - p.propertyDebt;
    var room, binding;
    if (key === 'private') { room = tdsrRoom; binding = 'TDSR'; }
    else if (isHdbLoan) { room = msrRoom; binding = 'MSR'; }
    else { room = Math.min(tdsrRoom, msrRoom); binding = msrRoom <= tdsrRoom ? 'MSR' : 'TDSR'; }
    room = Math.max(0, room);

    var maxLoan = pv(stress, years, room);
    var maxPriceByLoan = ltv > 0 ? maxLoan / ltv : 0;

    var cash = num(input.cash), cpf = num(input.cpf) + (input.type === 'hdb' ? num(input.grants) : 0);
    var fundsKnown = cash + cpf > 0, maxPriceByFunds = null;
    if (fundsKnown) {
      var lo = 0, hi = 5e7;
      for (var k = 0; k < 60; k++) {
        var mid = (lo + hi) / 2, loan = Math.min(ltv * mid, maxLoan);
        var ok = cash >= minCash * mid && cash + cpf >= mid - loan + fees(input, mid).total;
        if (ok) lo = mid; else hi = mid;
      }
      maxPriceByFunds = lo;
    }
    /* With funds entered, the answer is the loan plus the buyer's own cash and CPF (already solved above, within the
       loan and loan-to-value limits). Savings beyond the minimum down payment raise the price; they are not capped at loan / LTV. */
    var maxPrice = fundsKnown ? maxPriceByFunds : maxPriceByLoan;

    /* If savings, not the loan, are the limit: how much more cash or CPF would unlock the full loan-based price. */
    var fundsGap = 0;
    if (fundsKnown && maxPriceByFunds < maxPriceByLoan) {
      fundsGap = Math.max(maxPriceByLoan - maxLoan + fees(input, maxPriceByLoan).total - (cash + cpf), minCash * maxPriceByLoan - cash, 0);
    }
    return {
      fundsGap: fundsGap, cashGap: fundsGap ? Math.max(0, minCash * maxPriceByLoan - cash) : 0, fundsEntered: cash + cpf,
      mode: mode, scheme: key, years: years, ltv: ltv, minCash: minCash, stressRate: stress, rate: actual,
      maxInstalment: room, binding: binding, maxLoan: maxLoan,
      maxPriceByLoan: maxPriceByLoan, maxPriceByFunds: maxPriceByFunds, maxPrice: maxPrice,
      limitedBy: fundsKnown && maxPriceByFunds < maxPriceByLoan ? 'funds' : 'loan'
    };
  }

  /* The workbook's "New Purchase" + "Cash Flow and Affordability Analysis" blocks for a target price. */
  function purchasePlan(input, p, o) {
    var P = num(input.price); if (!P) return null;
    var cash = num(input.cash), cpf = num(input.cpf) + (input.type === 'hdb' ? num(input.grants) : 0);
    var f = fees(input, P);
    var loanWanted = o.ltv * P, loan = Math.min(loanWanted, o.maxLoan), loanShortfall = loanWanted - loan;
    var down = P - loanWanted, cashMin = o.minCash * P, cpfOrCash = down - cashMin;
    var cpfUsage = cpfOrCash + f.total;
    var cashTopUp = Math.max(0, cpfUsage - cpf);
    var cashRequired = cashTopUp + cashMin + loanShortfall;
    var cashShortfall = Math.max(0, cashRequired - cash), remainingCash = Math.max(0, cash - cashRequired);
    var instalment = pmt(o.rate, o.years, loan), stressInstalment = pmt(o.stressRate, o.years, loan);
    return {
      price: P, loanWanted: loanWanted, loan: loan, loanShortfall: loanShortfall,
      downPayment: down, cashMin: cashMin, cpfOrCash: cpfOrCash,
      bsd: f.bsd, absd: f.absd, legal: f.legal, totalUpfront: down + f.total,
      cpfUsage: cpfUsage, cpfRemaining: Math.max(0, cpf - cpfUsage), cashTopUp: cashTopUp,
      cashRequired: cashRequired, cashShortfall: cashShortfall, remainingCash: remainingCash,
      instalment: instalment, stressInstalment: stressInstalment,
      tdsr: p.income > 0 ? (stressInstalment + p.debts) / p.income : 0,
      msr: p.income > 0 ? (stressInstalment + p.propertyDebt) / p.income : 0,
      mortgageToSalary: p.income > 0 ? instalment / p.income : 0,
      reserveYears: instalment > 0 ? remainingCash / instalment / 12 : 0,
      cashInstalmentTopUp: Math.max(0, instalment - p.oaMonthly),
      /* If no cash or CPF was entered, judge the target on the loan alone. */
      verdict: loanShortfall < 1 && (cash + cpf <= 0 || cashShortfall < 1) ? 'pass' : 'shortfall'
    };
  }

  function calculate(input) {
    input = input || {};
    var p = profile(input), key = scheme(input), notes = [];
    var std = option(input, p, key, 'standard'), ext = option(input, p, key, 'extended');
    var want = input.tenureMode === 'extended' && ext ? 'extended' : 'standard';
    if (want === 'standard' && std.years < 1 && ext && ext.years >= 1) {
      want = 'extended';
      notes.push('A standard-tenure loan would run past age 65, so the longer-tenure structure with a lower loan-to-value limit is shown.');
    }
    var chosen = want === 'extended' ? ext : std;

    if (p.income <= 0) notes.push('Enter a monthly income to see a result.');
    if (chosen.years < 1) notes.push('No loan tenure is available at this age under the current rules.');
    if (key === 'hdbLoan') {
      var cap = RATES.hdbLoanIncomeCeiling[input.household || 'family'];
      if (p.fixedIncome + p.variableCounted > cap) notes.push('Household income is above the $' + cap.toLocaleString('en-SG') + ' ceiling for an HDB housing loan. Switch to "Bank loan" to see what a bank may lend.');
    }
    if (num(input.outstandingHomeLoans) > 0 && key !== 'hdbLoan') notes.push('With an existing housing loan, the loan-to-value limit drops to ' + Math.round(chosen.ltv * 100) + '% and the minimum cash down payment rises to ' + Math.round(chosen.minCash * 100) + '%.');

    return {
      type: input.type === 'hdb' ? 'hdb' : 'private', scheme: key,
      profile: p, chosen: chosen, options: { standard: std, extended: ext },
      plan: purchasePlan(input, p, chosen),
      limits: { tdsr: RATES.tdsrLimit, msr: key === 'private' ? null : RATES.msrLimit },
      usedTdsr: p.income > 0 ? Math.min(1.5, p.debts / p.income) : 0,
      notes: notes
    };
  }

  /* Simple, explainable lead score used by both the form and the bot. */
  function leadScore(result, lead) {
    var s = 0, why = [];
    var price = result && result.chosen ? result.chosen.maxPrice : 0;
    if (price >= 1500000) { s += 30; why.push('budget 1.5m+'); } else if (price >= 800000) { s += 22; why.push('budget 800k+'); } else if (price >= 400000) { s += 14; why.push('budget 400k+'); }
    var t = (lead && lead.timeline) || '';
    if (/0-3|now|asap|3 months/i.test(t)) { s += 35; why.push('buying within 3 months'); }
    else if (/3-6|6 months/i.test(t)) { s += 25; why.push('buying within 6 months'); }
    else if (/6-12|year/i.test(t)) { s += 12; why.push('buying within a year'); }
    if (result && result.plan) { s += 15; why.push('has a target price'); if (result.plan.verdict === 'pass') { s += 10; why.push('target is affordable'); } }
    if (lead && lead.mobile) { s += 5; } if (lead && lead.email) { s += 5; }
    s = Math.min(100, s);
    return { score: s, band: s >= 70 ? 'hot' : s >= 40 ? 'warm' : 'cold', reasons: why };
  }

  var api = { configure: configure, rates: function () { return RATES; }, pmt: pmt, pv: pv, bsd: bsd, absdRate: absdRate,
    cpfOaRate: cpfOaRate, profile: profile, calculate: calculate, leadScore: leadScore };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.TDSR = api;
})(typeof window !== 'undefined' ? window : this);
