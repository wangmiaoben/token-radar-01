// Launch Radar v3 page: renders window.RADAR from the board main.ts hands in. Verdicts reprice live from the board's fields when the sliders move; the integrity bar recomputes the checksum, totals, ranks, ledger and both model refits from the data on this page. No network, no fetch, no framework.
// Launch Radar's page, v3. It renders window.RADAR, the dataset main.ts writes beside this page
// from the same board it hands in. The figures are the board's own; the farm verdicts reprice
// live from the board's fields when a reader moves the position, drop-share or horizon sliders,
// and the integrity bar recomputes the checksum, totals, ranks, ledger and both model refits
// from the data on this page. No network, no fetch, no framework.
(function() {
'use strict';
var DATA = window.RADAR;
var TN = function(t) { return document.createTextNode(t); };
var app = document.getElementById('app');
if (!DATA || !app) return;
var D = DATA.farm_defaults;
var settings = { position: D.position_usd, dropShare: D.drop_share, weeks: D.weeks };
var state = { q: '', category: 'all', chain: 'all', verdict: 'all', tab: 'board', sort: 'rank', dir: 1, lane: 'all', lq: '' };
function fmtUsd(n) {
 if (n === null || n === undefined || !isFinite(n)) return 'n/a';
 if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
 if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
 if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
 return '$' + Math.round(n);
}
function fmtMoney(n) { return (n < 0 ? '-$' : '$') + Math.abs(n).toFixed(2); }
function fmtPct(n) {
 if (n === null || n === undefined || !isFinite(n)) return 'n/a';
 return (n > 0 ? '+' : '') + n.toFixed(1) + '%';
}
function fmtAge(days) {
 if (days === null || days === undefined) return 'unknown';
 if (days >= 365) return (days / 365).toFixed(1) + 'y';
 return Math.round(days) + 'd';
}
function fmtOdds(n) { return Math.round(n * 100) + '%'; }
function el(tag, attrs) {
 var node = document.createElement(tag);
 if (attrs) Object.keys(attrs).forEach(function(k) {
   var v = attrs[k];
   if (v === null || v === undefined) return;
   if (k === 'class') node.className = v;
   else if (k === 'text') node.textContent = v;
   else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), v);
   else node.setAttribute(k, v);
 });
 for (var i = 2; i < arguments.length; i++) {
   var c = arguments[i];
   if (c === null || c === undefined) continue;
   if (Array.isArray(c)) c.forEach(function(x) { if (x) node.appendChild(x); });
   else node.appendChild(typeof c === 'string' ? TN(c) : c);
 }
 return node;
}
function econ(r) {
 var gas = r.farm.gas_per_tx_usd;
 var fees = Math.round(gas * (4 + settings.weeks) * 100) / 100;
 var share = Math.min(settings.position / Math.max(r.tvl_usd, 1), 0.05);
 var drop = Math.round(r.implied_value_usd * settings.dropShare * share * 100) / 100;
 var carry = Math.round(settings.position * D.carry_rate * (settings.weeks / 52) * 100) / 100;
 var hours = Math.round((0.75 + settings.weeks * (10 / 60) + 0.25) * 100) / 100;
 var net = Math.round((drop - fees - carry) * 100) / 100;
 var perHour = Math.round((net / hours) * 100) / 100;
 var verdict = perHour >= D.wage_per_hour ? 'Farm now' : drop > fees ? 'Marginal' : 'Skip';
 return { fees: fees, drop: drop, carry: carry, hours: hours, net: net, perHour: perHour, verdict: verdict };
}
function verdictClass(v) { return v === 'Farm now' ? 'farm' : v === 'Marginal' ? 'marg' : 'skip'; }
function fnv1a(text) {
 var h = 2166136261;
 for (var i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
 return (h >>> 0).toString(16).padStart(8, '0');
}
function solveLinear(A, b) {
 var n = b.length;
 var M = A.map(function(row, i) { return row.concat([b[i]]); });
 for (var i = 0; i < n; i++) {
   var piv = i;
   for (var r = i + 1; r < n; r++) if (Math.abs(M[r][i]) > Math.abs(M[piv][i])) piv = r;
   var tmp = M[i]; M[i] = M[piv]; M[piv] = tmp;
   var d = M[i][i] || 1e-12;
   for (var r2 = i + 1; r2 < n; r2++) {
     var f = M[r2][i] / d;
     for (var c = i; c <= n; c++) M[r2][c] -= f * M[i][c];
   }
 }
 var x = new Array(n).fill(0);
 for (var i2 = n - 1; i2 >= 0; i2--) {
   var s = M[i2][n];
   for (var c2 = i2 + 1; c2 < n; c2++) s -= M[i2][c2] * x[c2];
   x[i2] = s / (M[i2][i2] || 1e-12);
 }
 return x;
}
function refitValue() {
 var comps = DATA.comps;
 var center = comps.reduce(function(s, c) { return s + Math.log10(c.tvl_usd); }, 0) / comps.length;
 var X = comps.map(function(c) { return [1, Math.log10(c.tvl_usd) - center]; });
 var y = comps.map(function(c) { return Math.log10(c.mcap_usd); });
 var A = [[0, 0], [0, 0]], b = [0, 0];
 X.forEach(function(row, r) {
   for (var i = 0; i < 2; i++) { for (var j = 0; j < 2; j++) A[i][j] += row[i] * row[j]; b[i] += row[i] * y[r]; }
 });
 A[0][0] += 1e-8; A[1][1] += 1e-8;
 var beta = solveLinear(A, b);
 var resid = {};
 comps.forEach(function(c, i) {
   if (!c.category) return;
   var pred = beta[0] + beta[1] * X[i][1];
   (resid[c.category] = resid[c.category] || []).push(y[i] - pred);
 });
 var eff = {};
 Object.keys(resid).forEach(function(cat) {
   var rs = resid[cat];
   eff[cat] = (rs.length / (rs.length + DATA.value.cat_shrink_k)) * (rs.reduce(function(a, v) { return a + v; }, 0) / rs.length);
 });
 return { intercept: beta[0], slope: beta[1], center: center, eff: eff };
}
function integrityChecks() {
 var rows = DATA.rows;
 var checks = [];
 var canon = rows.slice().sort(function(a, b) { return a.rank - b.rank; }).map(function(r) { return r.rank + ':' + r.slug + ':' + r.implied_value_usd; }).join('|');
 var sum = fnv1a(canon);
 checks.push({ ok: sum === DATA.integrity.checksum, text: 'checksum ' + sum + ' = board.json' });
 var ranksOk = rows.every(function(r, i) { return r.rank === i + 1; });
 checks.push({ ok: ranksOk, text: 'ranks 1-' + rows.length + ' in order' });
 var mono = rows.every(function(r, i) { return i === 0 || r.implied_value_usd <= rows[i - 1].implied_value_usd; });
 checks.push({ ok: mono, text: 'implied values never rise' });
 var total = rows.reduce(function(s, r) { return s + r.implied_value_usd; }, 0);
 checks.push({ ok: total === DATA.integrity.total_implied_usd, text: 'totals equal ' + fmtUsd(total) });
 var wl = rows.filter(function(r) { return r.watchlist; }).length;
 checks.push({ ok: wl === DATA.watchlist_size, text: 'watchlist ' + wl + '/' + DATA.watchlist_size + ' covered' });
 var ledgerSum = DATA.accounting.reduce(function(s, l) { return s + l.count; }, 0);
 checks.push({ ok: ledgerSum === DATA.universe_total && DATA.ledger_all.length === DATA.universe_total, text: 'ledger ' + ledgerSum + '/' + DATA.universe_total + ' accounted once' });
 var fit = refitValue();
 var coefOk = Math.abs(fit.intercept - DATA.value.intercept) < 0.02 && Math.abs(fit.slope - DATA.value.slope) < 0.02;
 var rederived = 0;
 rows.forEach(function(r) {
   var v = Math.pow(10, fit.intercept + fit.slope * (Math.log10(Math.max(r.tvl_usd, 1)) - fit.center) + (r.category ? (fit.eff[r.category] || 0) : 0));
   if (Math.abs(v - r.conditional_value_usd) / r.conditional_value_usd < 0.02) rederived++;
 });
 checks.push({ ok: coefOk && rederived === rows.length, text: 'value refit matches (a=' + fit.intercept.toFixed(3) + ', b=' + fit.slope.toFixed(3) + '); ' + rederived + '/' + rows.length + ' values re-derive' });
 var oddsOk = rows.every(function(r) {
   var z = DATA.odds.intercept + r.odds_parts.reduce(function(s, p) { return s + p.contribution; }, 0);
   var o = 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, z))));
   return Math.abs(o - r.launch_odds) < 0.01;
 });
 checks.push({ ok: oddsOk, text: 'every odds re-derives from its contributions' });
 var placeboOk = DATA.value.terms.every(function(t) { return t.term.indexOf('Placebo') < 0 || !t.kept; }) && DATA.odds.terms.every(function(t) { return t.term.indexOf('Placebo') < 0 || !t.kept; });
 checks.push({ ok: placeboOk, text: 'placebos rejected' });
 return checks;
}
var meta = document.getElementById('masthead-meta');
meta.appendChild(el('div', null, el('b', { text: 'Snapshot ' }), TN(DATA.as_of + ' · ' + DATA.universe_total + ' protocols ≥ $5M TVL')));
meta.appendChild(el('div', null, el('b', { text: 'Model ' }), TN(DATA.model_version)));
meta.appendChild(el('div', null, el('b', { text: 'Board ' }), TN(DATA.board_size + ' ranked · checksum ' + DATA.integrity.checksum)));
var v = DATA.value, o = DATA.odds, rh = DATA.range_honesty;
var fl = document.getElementById('formula-line');
fl.appendChild(el('span', null,
 el('b', { text: 'Implied value' }),
 TN(' = value if it launches (10^(' + v.intercept.toFixed(3) + '+' + v.slope.toFixed(3) + ' x log10 TVL + shrunk category) on ' + v.comps_n + ' comps) x '),
 el('b', { text: 'token odds' }),
 TN(' (fitted logistic: age, size, growth, family, off-list). Every coefficient is fitted here and tested held out; the tables below show what survived.')));
var foot = document.getElementById('foot');
foot.appendChild(el('p', { text: 'Data: ' + DATA.source + '. "Records no token" in that record is not proof a protocol has none. Implied values are this board\u2019s own claim from the snapshot\u2019s figures alone, not a prediction that a token will be issued.' }));
foot.appendChild(el('p', { text: 'Verdicts are scenario arithmetic (position, drop share, horizon changeable on the board): drop = implied x drop share x your TVL share, minus fees and carry. Most farms pay nothing; verdicts compare plans, they do not promise returns.' }));
function tile(k, val, s, hot) {
 return el('div', { class: 'tile' + (hot ? ' hot' : '') },
   el('div', { class: 'k', text: k }), el('div', { class: 'v', text: val }), el('div', { class: 's', text: s }));
}
function tiles() {
 var wf = DATA.worth_farming;
 var wrap = el('section', { class: 'tiles' });
 wrap.appendChild(tile('Out-of-sample miss', 'x' + v.wf_miss_x.toFixed(2), 'walk-forward median · LOO x' + v.loo_miss_x.toFixed(2) + ' · flat x' + v.flat_wf_miss_x.toFixed(2), true));
 wrap.appendChild(tile('Range honesty', Math.round(rh.band50_measured_wf * 100) + '% / ' + Math.round(rh.band90_measured_wf * 100) + '%', 'real caps inside printed 50% / 80% bands (leave-one-out)'));
 wrap.appendChild(tile('Token odds · Brier / AUC', o.brier_10fold.toFixed(3) + ' / ' + o.auc_10fold.toFixed(3), '10-fold · walk-fwd ' + o.brier_wf.toFixed(3) + ' / ' + o.auc_wf.toFixed(3) + ' · base ' + o.base_brier_10fold.toFixed(3)));
 wrap.appendChild(tile('Terms survived', v.terms_survived + '/' + v.terms_tested + ' · ' + o.terms_survived + '/' + o.terms_tested, 'value · odds — kept only if it won held out on both folds'));
 wrap.appendChild(tile('Worth farming', wf.farm_now + ' of ' + DATA.board_size, 'clear carry + $' + D.wage_per_hour + '/hr · ' + wf.marginal + ' marginal · ' + wf.skip + ' skip'));
 wrap.appendChild(tile('Watchlist covered', DATA.watchlist_size + '/' + DATA.watchlist_size, '+' + (DATA.board_size - DATA.watchlist_size) + ' pre-token rows beyond the list'));
 return wrap;
}
var LANE_COLORS = {
 'ranked-watchlist': '#2dd4bf', 'ranked-offlist': '#f5b544', 'ranked-early': '#3f7f78',
 comps: '#5b7a99', 'live-nocap': '#33475e', 'out-exchange': '#fb7185', 'out-wrapped': '#9a5a6b', 'out-versioned': '#6e4a56'
};
function accountingPanel() {
 var ranked = DATA.accounting.filter(function(l) { return l.key.indexOf('ranked') === 0; }).reduce(function(s, l) { return s + l.count; }, 0);
 var live = DATA.accounting.filter(function(l) { return l.key === 'comps' || l.key === 'live-nocap'; }).reduce(function(s, l) { return s + l.count; }, 0);
 var out = DATA.universe_total - ranked - live;
 var box = el('section', { class: 'panel acct' });
 box.appendChild(el('h2', { text: 'Protocol accounting · all accounted for' }));
 box.appendChild(el('div', { class: 'sum', text: DATA.universe_total + ' = ' + ranked + ' ranked + ' + live + ' live-token + ' + out + ' set aside' }));
 var stack = el('div', { class: 'stack' });
 DATA.accounting.forEach(function(l) {
   var seg = el('i', { style: 'width:' + (100 * l.count / DATA.universe_total) + '%;background:' + LANE_COLORS[l.key], title: l.label + ': ' + l.count });
   stack.appendChild(seg);
 });
 box.appendChild(stack);
 var lanes = el('div', { class: 'lanes' });
 DATA.accounting.forEach(function(l) {
   lanes.appendChild(el('div', { class: 'lane-row' },
     el('span', { class: 'sw', style: 'background:' + LANE_COLORS[l.key] }),
     el('span', { class: 't', text: l.label }),
     el('span', { class: 'n', text: String(l.count) })));
 });
 box.appendChild(lanes);
 return box;
}
function neverPanel() {
 var box = el('section', { class: 'panel never' });
 box.appendChild(el('h2', { text: 'Never ranked · ' + DATA.accounting.filter(function(l) { return l.key.indexOf('out') === 0; }).reduce(function(s, l) { return s + l.count; }, 0) + ' set aside' }));
 var names = DATA.never_ranked.map(function(n) { return n.name + ' (' + fmtUsd(n.tvl_usd) + ')'; }).join(' · ');
 box.appendChild(el('p', null,
   el('b', { text: names }),
   TN(' and the rest: exchanges, wrapped/staked products of traded tokens, versioned pools. Ranking these as pre-token is not a working radar.')));
 var off = el('div', { class: 'offlist' });
 off.appendChild(el('h3', { text: 'Ranked, not on the watchlist · ' + DATA.off_list_names.length + ' off-list' }));
 off.appendChild(el('p', { text: DATA.off_list_names.slice(0, 8).join(', ') + (DATA.off_list_names.length > 8 ? ' and ' + (DATA.off_list_names.length - 8) + ' more' : '') + ' — above the $50M floor, off the house list via the parent record this snapshot does not carry. Same size curve, measured odds step-down; early rows sit under the floor.' }));
 box.appendChild(off);
 return box;
}
function integrityBar() {
 var bar = el('div', { class: 'integrity' });
 integrityChecks().forEach(function(c) {
   bar.appendChild(el('span', null, el('span', { class: c.ok ? 'ok' : 'bad', text: c.ok ? '\u2713 ' : '\u2717 ' }), TN(c.text)));
 });
 return bar;
}
function termTable(rows, cols) {
 var table = el('table', { class: 'terms' });
 var head = el('tr', null, cols.map(function(c) { return el('th', { text: c.label }); }));
 table.appendChild(el('thead', null, head));
 var body = el('tbody', null);
 rows.forEach(function(r) {
   var tr = el('tr', null, cols.map(function(c) {
     var td = el('td', { text: c.get(r) });
     if (c.cls) td.className = c.cls(r);
     return td;
   }));
   body.appendChild(tr);
 });
 table.appendChild(body);
 return table;
}
function evidencePanels() {
 var wrap = el('section', { class: 'evidence' });
 var vb = el('div', { class: 'panel' });
 vb.appendChild(el('h2', { text: 'Value model · terms added in order' }));
 vb.appendChild(el('div', { class: 'sub', text: 'Held-out RMSE and median miss · ' + v.comps_n + ' clean comps' }));
 vb.appendChild(termTable(v.terms, [
   { label: 'Term', get: function(r) { return r.term; } },
   { label: 'LOO miss', get: function(r) { return 'x' + r.loo_miss_x.toFixed(2); } },
   { label: 'LOO RMSE', get: function(r) { return r.loo_rmse.toFixed(3); } },
   { label: 'Walk-fwd miss', get: function(r) { return 'x' + r.wf_miss_x.toFixed(2); } },
   { label: 'WF RMSE', get: function(r) { return r.wf_rmse.toFixed(3); } },
   { label: '', get: function(r) { return r.note === 'baseline' ? 'baseline' : r.kept ? 'kept' : r.term.indexOf('Placebo') === 0 ? 'rejected' : 'not kept'; }, cls: function(r) { return r.kept ? 'kept' : r.term.indexOf('Placebo') === 0 ? 'rejected' : 'notkept'; } }
 ]));
 vb.appendChild(el('p', { class: 'foot-note', text: 'Comps: live protocols with a usable cap whose category resembles the board (not Bridge, Liquid Staking/Restaking, Restaked BTC or CEX; no exchange prefix or version marker). A term survives only if RMSE falls on both folds; the placebo must not help, and does not.' }));
 wrap.appendChild(vb);
 var ob = el('div', { class: 'panel' });
 ob.appendChild(el('h2', { text: 'Token odds · terms added in order' }));
 ob.appendChild(el('div', { class: 'sub', text: 'Brier / AUC (lower Brier wins) · ' + o.labelled_n + ' labelled' }));
 ob.appendChild(termTable(o.terms, [
   { label: 'Term', get: function(r) { return r.term; } },
   { label: 'Brier', get: function(r) { return r.brier_10fold.toFixed(3); } },
   { label: 'AUC', get: function(r) { return r.auc_10fold.toFixed(3); } },
   { label: 'Walk-fwd Brier', get: function(r) { return r.brier_wf.toFixed(3); } },
   { label: '', get: function(r) { return r.note === 'baseline' ? 'baseline' : r.kept ? 'kept' : r.term.indexOf('Placebo') === 0 ? 'rejected' : 'not kept'; }, cls: function(r) { return r.kept ? 'kept' : r.term.indexOf('Placebo') === 0 ? 'rejected' : 'notkept'; } }
 ]));
 ob.appendChild(el('p', { class: 'foot-note', text: 'Live protocols (launched) against rankable pre-token ones, each with its listing date. A term survives only if Brier falls on both folds.' }));
 wrap.appendChild(ob);
 var rb = el('div', { class: 'panel' });
 rb.appendChild(el('h2', { text: 'Range honesty · do the bands mean what they say?' }));
 rb.appendChild(el('div', { class: 'sub', text: 'Held-out residual bands, measured leave-one-out' }));
 function rangeRow(band, stated, measured) {
   return el('div', { class: 'range-row' }, el('span', { text: band }), el('span', null, TN('stated ' + stated + '% · measured '), el('b', { text: Math.round(measured * 100) + '%' })));
 }
 rb.appendChild(rangeRow('P25-P75 band', rh.band50_stated, rh.band50_measured_wf));
 rb.appendChild(rangeRow('P10-P90 band', rh.band90_stated, rh.band90_measured_wf));
 rb.appendChild(el('div', { class: 'range-row' }, el('span', { text: 'Within 3x of the real cap (LOO)' }), el('b', { text: Math.round(rh.within_3x_share * 100) + '%' })));
 rb.appendChild(el('div', { class: 'range-row' }, el('span', { text: 'Rank ranges' }), el('b', { text: '200 bootstrap refits' })));
 rb.appendChild(el('p', { class: 'foot-note', text: 'The size curve is the signal — growth, age and chain count did not earn a place pricing launches. The bands are honest but wide: a x' + v.wf_miss_x.toFixed(2) + ' median miss is what the snapshot supports, and every row shows its range.' }));
 wrap.appendChild(rb);
 return wrap;
}
function rowBySlug(slug) {
 var found = null;
 DATA.rows.forEach(function(r) { if (r.slug === slug) found = r; });
 return found;
}
function categories() {
 var seen = {};
 DATA.rows.forEach(function(r) { if (r.category) seen[r.category] = 1; });
 return Object.keys(seen).sort();
}
function chains() {
 var seen = {};
 DATA.rows.forEach(function(r) { r.chains.forEach(function(c) { seen[c] = 1; }); });
 return Object.keys(seen).sort();
}
function verdictCounts() {
 var counts = { 'Farm now': 0, Marginal: 0, Skip: 0 };
 DATA.rows.forEach(function(r) { counts[econ(r).verdict]++; });
 return counts;
}
function filtered() {
 var q = state.q.trim().toLowerCase();
 return DATA.rows.filter(function(r) {
   if (state.category !== 'all' && r.category !== state.category) return false;
   if (state.chain !== 'all' && r.chains.indexOf(state.chain) < 0) return false;
   if (state.verdict !== 'all' && econ(r).verdict !== state.verdict) return false;
   if (q && r.name.toLowerCase().indexOf(q) < 0 && r.slug.indexOf(q) < 0 && (r.category || '').toLowerCase().indexOf(q) < 0) return false;
   return true;
 });
}
var SORTS = {
 rank: function(r) { return r.rank; },
 name: function(r) { return r.name.toLowerCase(); },
 tvl: function(r) { return r.tvl_usd; },
 change: function(r) { return r.change_7d === null ? -Infinity : r.change_7d; },
 odds: function(r) { return r.launch_odds; },
 conditional: function(r) { return r.conditional_value_usd; },
 implied: function(r) { return r.implied_value_usd; },
 perHour: function(r) { return econ(r).perHour; }
};
function sortedRows(rows) {
 var key = SORTS[state.sort] || SORTS.rank;
 return rows.slice().sort(function(a, b) {
   var x = key(a), y = key(b);
   if (x < y) return -state.dir;
   if (x > y) return state.dir;
   return a.rank - b.rank;
 });
}
function farmFirstStrip() {
 var ranked = DATA.rows.map(function(r) { return { r: r, e: econ(r) }; })
   .filter(function(x) { return x.e.verdict !== 'Skip'; })
   .sort(function(a, b) { return b.e.perHour - a.e.perHour || a.r.rank - b.r.rank; })
   .slice(0, 5);
 var wrap = el('section', { class: 'panel strip' });
 wrap.appendChild(el('div', { class: 'strip-head' },
   el('h2', { text: 'Farm first — highest net per hour' }),
   el('p', { class: 'small', text: 'At $' + settings.position.toLocaleString('en-US') + ', ' + (settings.dropShare * 100).toFixed(1) + '% drop, ' + settings.weeks + ' weeks. Rank stays implied value; this answers "what do I farm first?"' })));
 var cards = el('div', { class: 'cards' });
 ranked.forEach(function(x, i) {
   var r = x.r, e = x.e;
   cards.appendChild(el('button', { class: 'card', onclick: function() { location.hash = '#/p/' + r.slug; } },
     el('div', { class: 'card-top' }, el('span', { class: 'cnum', text: String(i + 1) }), el('span', { class: 'verdict ' + verdictClass(e.verdict), text: e.verdict })),
     el('div', { class: 'pname', text: r.name }),
     el('div', { class: 'psub', text: (r.category || 'uncategorised') + ' · board #' + r.rank + ' · ' + r.farm.chain }),
     el('div', { class: 'cfigs' },
       el('span', null, TN('net/h '), el('b', { text: fmtMoney(e.perHour) })),
       el('span', null, TN('implied '), el('b', { text: fmtUsd(r.implied_value_usd) })),
       el('span', null, TN('odds '), el('b', { text: fmtOdds(r.launch_odds) }))),
     r.signals.length ? el('div', { class: 'sigline', text: r.signals.join(' · ') }) : null));
 });
 wrap.appendChild(cards);
 return wrap;
}
function neverFarmStrip() {
 var worst = DATA.rows.map(function(r) { return { r: r, e: econ(r) }; })
   .sort(function(a, b) { return a.e.perHour - b.e.perHour || a.r.rank - b.r.rank; }).slice(0, 5);
 var counts = verdictCounts();
 return el('div', { class: 'neverfarm' },
   el('b', { text: 'Never farm ' }),
   TN(worst.map(function(x) { return x.r.name + ' ' + fmtMoney(x.e.perHour) + '/h'; }).join(' · ') +
     ' — worst per hour once carry is charged (mainnet gas and dilution do the damage). The bar is a wage: $' + D.wage_per_hour + '/hr after carry; only ' + counts['Farm now'] + ' rows clear it here.'));
}
function download(name, text, type) {
 var blob = new Blob([text], { type: type });
 var a = document.createElement('a');
 a.href = URL.createObjectURL(blob);
 a.download = name;
 document.body.appendChild(a);
 a.click();
 a.remove();
}
var tableHost = null;
var countNote = null;
var stripHost = null;
var neverHost = null;
function controls() {
 var wrap = el('div', null);
 var row = el('div', { class: 'controls' });
 var counts = verdictCounts();
 var chips = el('div', { class: 'chips', role: 'group', 'aria-label': 'Verdict filter' });
 [['all', 'All ' + DATA.board_size], ['Farm now', 'Farm now ' + counts['Farm now']], ['Marginal', 'Marginal ' + counts.Marginal], ['Skip', 'Skip ' + counts.Skip]].forEach(function(pair) {
   chips.appendChild(el('button', { class: state.verdict === pair[0] ? 'on' : '', text: pair[1], onclick: function() { state.verdict = pair[0]; renderBoard(); } }));
 });
 row.appendChild(chips);
 var search = el('input', { type: 'search', placeholder: 'Search name, slug, category', value: state.q, 'aria-label': 'Search protocols' });
 search.addEventListener('input', function() { state.q = search.value; renderTable(); });
 row.appendChild(search);
 function select(key, options, allLabel) {
   var s = el('select', { 'aria-label': allLabel });
   s.appendChild(el('option', { value: 'all', text: allLabel }));
   options.forEach(function(o) { s.appendChild(el('option', { value: o, text: o })); });
   s.value = state[key];
   s.addEventListener('change', function() { state[key] = s.value; renderTable(); });
   return s;
 }
 row.appendChild(select('category', categories(), 'All categories'));
 row.appendChild(select('chain', chains(), 'All chains'));
 var sortSel = el('select', { 'aria-label': 'Sort' });
 [['rank', 'Rank (implied value)'], ['perHour', 'Net per hour'], ['conditional', 'Value if it launches'], ['odds', 'Launch odds'], ['tvl', 'TVL'], ['change', '7-day change'], ['name', 'Name']].forEach(function(pair) {
   sortSel.appendChild(el('option', { value: pair[0], text: 'Sort: ' + pair[1] }));
 });
 sortSel.value = state.sort;
 sortSel.addEventListener('change', function() { state.sort = sortSel.value; state.dir = state.sort === 'rank' || state.sort === 'name' ? 1 : -1; renderBoard(); });
 row.appendChild(sortSel);
 row.appendChild(el('button', { class: 'dl', text: 'Reset', onclick: function() { state.q = ''; state.category = 'all'; state.chain = 'all'; state.verdict = 'all'; state.sort = 'rank'; state.dir = 1; settings = { position: D.position_usd, dropShare: D.drop_share, weeks: D.weeks }; renderBoard(); } }));
 row.appendChild(el('button', { class: 'dl', text: 'CSV', onclick: function() {
   var rows = sortedRows(filtered());
   var lines = ['rank,slug,name,category,tvl_usd,change_7d,launch_odds,conditional_value_usd,implied_value_usd,verdict,net_usd,net_per_hour_usd'];
   rows.forEach(function(r) { var e = econ(r); lines.push([r.rank, r.slug, '"' + r.name.replace(/"/g, '""') + '"', '"' + (r.category || '') + '"', r.tvl_usd, r.change_7d === null ? '' : r.change_7d, r.launch_odds, r.conditional_value_usd, r.implied_value_usd, e.verdict, e.net, e.perHour].join(',')); });
   download('launch-radar-board.csv', lines.join('\n'), 'text/csv');
 } }));
 row.appendChild(el('button', { class: 'dl', text: 'JSON', onclick: function() {
   download('launch-radar-board.json', JSON.stringify({ rows: sortedRows(filtered()) }, null, 1), 'application/json');
 } }));
 row.appendChild(el('span', { class: 'count-note', id: 'count-note' }));
 wrap.appendChild(row);
 var sliders = el('div', { class: 'sliders' });
 function slider(label, min, max, step, value, fmt, apply) {
   var val = el('span', { class: 'val', text: fmt(value) });
   var input = el('input', { type: 'range', min: String(min), max: String(max), step: String(step), value: String(value), 'aria-label': label });
   input.addEventListener('input', function() { apply(Number(input.value)); val.textContent = fmt(Number(input.value)); refreshEconomics(); });
   return el('label', null, TN(label), input, val);
 }
 sliders.appendChild(slider('Position', 1000, 25000, 500, settings.position, function(x) { return '$' + x.toLocaleString('en-US'); }, function(x) { settings.position = x; }));
 sliders.appendChild(slider('Drop share', 1, 15, 0.5, settings.dropShare * 100, function(x) { return x.toFixed(1) + '%'; }, function(x) { settings.dropShare = x / 100; }));
 sliders.appendChild(slider('Horizon', 4, 26, 1, settings.weeks, function(x) { return x + ' wk'; }, function(x) { settings.weeks = x; }));
 sliders.appendChild(el('span', { text: 'Gas on each protocol\u2019s cheapest chain · 45 min setup + exit, 10 min/week · carry ' + (D.carry_rate * 100).toFixed(0) + '%/yr' }));
 wrap.appendChild(sliders);
 return wrap;
}
function th(label, key) {
 var node = el('th', { class: 'sortable' }, TN(label));
 if (state.sort === key) node.appendChild(el('span', { class: 'dir', text: state.dir === 1 ? ' \u25B2' : ' \u25BC' }));
 node.addEventListener('click', function() {
   if (state.sort === key) state.dir = -state.dir;
   else { state.sort = key; state.dir = key === 'name' || key === 'rank' ? 1 : -1; }
   renderBoard();
 });
 return node;
}
function boardTable(rows) {
 var maxImplied = rows.reduce(function(m, r) { return Math.max(m, r.implied_value_usd); }, 1);
 var table = el('table', { class: 'board' });
 var head = el('tr', null,
   th('# · range', 'rank'), th('Protocol', 'name'), th('TVL', 'tvl'), th('7d', 'change'),
   el('th', { text: 'Age' }), th('Token odds', 'odds'), th('If it launches', 'conditional'), th('Implied · P25-P75', 'implied'),
   el('th', { text: 'Verdict · net of fees' }), th('Net/hour', 'perHour'));
 head.children[1].style.textAlign = 'left';
 table.appendChild(el('thead', null, head));
 var body = el('tbody', null);
 rows.forEach(function(r) {
   var e = econ(r);
   var nameCell = el('td', { class: 'name-cell' },
     el('span', { class: 'pname', text: r.name }),
     r.watchlist ? el('span', { class: 'chip wl', text: 'watchlist' }) : r.off_list ? el('span', { class: 'chip off', text: 'off-list' }) : null,
     el('div', { class: 'psub', text: (r.category || 'uncategorised') + ' · ' + (r.chains.slice(0, 3).join(', ') || 'no chain recorded') + ' · cat ' + (r.model.category_effect >= 0 ? 'x' + Math.pow(10, r.model.category_effect).toFixed(2) : 'x' + Math.pow(10, r.model.category_effect).toFixed(2)) }),
     r.signals.length ? el('div', { class: 'sigline', text: r.signals.join(' · ') }) : null);
   var changeCell = el('td', null,
     el('span', { class: r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg', text: fmtPct(r.change_7d) }),
     r.change_7d === null ? null : el('div', { class: 'minibar' }, el('i', { class: r.change_7d >= 0 ? 'up' : 'down', style: 'width:' + Math.min(100, Math.max(4, Math.round(Math.abs(r.change_7d) * 2))) + '%' })));
   var oddsCell = el('td', null,
     TN(fmtOdds(r.launch_odds)),
     el('div', { class: 'minibar' }, el('i', { class: 'odds', style: 'width:' + Math.round(r.launch_odds * 100) + '%' })));
   var condCell = el('td', null,
     TN(fmtUsd(r.conditional_value_usd)),
     el('div', { class: 'band-note', text: fmtUsd(r.band50_low_usd) + '-' + fmtUsd(r.band50_high_usd) }));
   var impliedCell = el('td', null,
     TN(fmtUsd(r.implied_value_usd)),
     el('div', { class: 'bar' }, el('i', { style: 'width:' + Math.max(2, Math.round(100 * r.implied_value_usd / maxImplied)) + '%' })),
     el('div', { class: 'band-note', text: fmtUsd(Math.round(r.band50_low_usd * r.launch_odds)) + '-' + fmtUsd(Math.round(r.band50_high_usd * r.launch_odds)) + ' · P10-P90 ' + fmtUsd(Math.round(r.band90_low_usd * r.launch_odds)) + '-' + fmtUsd(Math.round(r.band90_high_usd * r.launch_odds)) }));
   var verdictCell = el('td', null,
     el('span', { class: 'verdict ' + verdictClass(e.verdict), text: e.verdict }),
     el('div', { class: 'net-note', text: 'drop ' + fmtMoney(e.drop) + ' · fees ' + fmtMoney(e.fees) }));
   var tr = el('tr', { onclick: function() { location.hash = '#/p/' + r.slug; } },
     el('td', null, el('div', { text: '#' + r.rank }), el('div', { class: 'band-note', text: 'range ' + r.rank_low + '-' + r.rank_high })),
     nameCell,
     el('td', { text: fmtUsd(r.tvl_usd) }),
     changeCell,
     el('td', { text: fmtAge(r.age_days) }),
     oddsCell,
     condCell,
     impliedCell,
     verdictCell,
     el('td', { class: e.perHour >= 0 ? 'pos' : 'neg', text: fmtMoney(e.perHour) }));
   body.appendChild(tr);
 });
 table.appendChild(body);
 return table;
}
function renderTable() {
 if (!tableHost) return;
 while (tableHost.firstChild) tableHost.removeChild(tableHost.firstChild);
 var rows = sortedRows(filtered());
 if (rows.length === 0) tableHost.appendChild(el('div', { class: 'empty', text: 'No protocol matches that filter. Loosen a filter and the board comes back.' }));
 else tableHost.appendChild(boardTable(rows));
 if (countNote) {
   var totalTvl = rows.reduce(function(s, r) { return s + r.tvl_usd; }, 0);
   var totalImp = rows.reduce(function(s, r) { return s + r.implied_value_usd; }, 0);
   countNote.textContent = rows.length + ' of ' + DATA.rows.length + ' rows · ' + fmtUsd(totalTvl) + ' TVL · ' + fmtUsd(totalImp) + ' implied';
 }
}
function refreshEconomics() {
 if (stripHost) { while (stripHost.firstChild) stripHost.removeChild(stripHost.firstChild); stripHost.appendChild(farmFirstStrip()); }
 if (neverHost) { while (neverHost.firstChild) neverHost.removeChild(neverHost.firstChild); neverHost.appendChild(neverFarmStrip()); }
 renderTable();
}
function ledgerView() {
 var box = el('div', null);
 var counts = {};
 DATA.ledger_all.forEach(function(r) { counts[r.lane] = (counts[r.lane] || 0) + 1; });
 var row = el('div', { class: 'controls' });
 var chips = el('div', { class: 'chips', role: 'group', 'aria-label': 'Lane filter' });
 chips.appendChild(el('button', { class: state.lane === 'all' ? 'on' : '', text: 'All ' + DATA.universe_total, onclick: function() { state.lane = 'all'; renderBoard(); } }));
 DATA.accounting.forEach(function(l) {
   chips.appendChild(el('button', { class: state.lane === l.key ? 'on' : '', text: l.label + ' ' + l.count, onclick: function() { state.lane = l.key; renderBoard(); } }));
 });
 row.appendChild(chips);
 var search = el('input', { type: 'search', placeholder: 'Search the ledger', value: state.lq, 'aria-label': 'Search ledger' });
 search.addEventListener('input', function() { state.lq = search.value; renderLedgerTable(); });
 row.appendChild(search);
 row.appendChild(el('span', { class: 'count-note', id: 'ledger-count' }));
 box.appendChild(row);
 var host = el('div', { class: 'board-wrap', id: 'ledger-host' });
 box.appendChild(host);
 return box;
}
function renderLedgerTable() {
 var host = document.getElementById('ledger-host');
 if (!host) return;
 while (host.firstChild) host.removeChild(host.firstChild);
 var q = state.lq.trim().toLowerCase();
 var rows = DATA.ledger_all.filter(function(r) {
   if (state.lane !== 'all' && r.lane !== state.lane) return false;
   if (q && r.name.toLowerCase().indexOf(q) < 0 && r.slug.indexOf(q) < 0) return false;
   return true;
 });
 var table = el('table', { class: 'board' });
 table.appendChild(el('thead', null, el('tr', null,
   el('th', { text: 'Protocol', style: 'text-align:left' }), el('th', { text: 'Category' }), el('th', { text: 'TVL' }), el('th', { text: 'Lane' }), el('th', { text: 'Why' }))));
 var body = el('tbody', null);
 rows.slice(0, 300).forEach(function(r) {
   var lane = DATA.accounting.filter(function(l) { return l.key === r.lane; })[0];
   body.appendChild(el('tr', null,
     el('td', { class: 'name-cell' }, el('span', { class: 'pname', text: r.name }), el('div', { class: 'psub', text: r.slug })),
     el('td', { text: r.category || 'uncategorised' }),
     el('td', { text: fmtUsd(r.tvl_usd) }),
     el('td', null, el('span', { class: 'chip', text: lane ? lane.label : r.lane })),
     el('td', { class: 'name-cell', text: r.reason })));
 });
 table.appendChild(body);
 host.appendChild(table);
 var note = document.getElementById('ledger-count');
 if (note) note.textContent = rows.length + ' protocols' + (rows.length > 300 ? ' (first 300 by TVL shown)' : '');
}
function compsView() {
 var box = el('div', null);
 box.appendChild(el('div', { class: 'controls' },
   el('span', { class: 'small', text: DATA.comps.length + ' clean priced comps the value model fits on. Fitted values and misses here are in-sample; held-out misses are on the cover.' })));
 var host = el('div', { class: 'board-wrap' });
 var table = el('table', { class: 'board' });
 table.appendChild(el('thead', null, el('tr', null,
   el('th', { text: 'Protocol', style: 'text-align:left' }), el('th', { text: 'Market cap' }), el('th', { text: 'TVL' }), el('th', { text: 'Mcap / TVL' }), el('th', { text: 'Fitted' }), el('th', { text: 'Miss' }), el('th', { text: 'Listed' }))));
 var body = el('tbody', null);
 DATA.comps.forEach(function(c) {
   body.appendChild(el('tr', null,
     el('td', { class: 'name-cell' }, el('span', { class: 'pname', text: c.name }), el('div', { class: 'psub', text: (c.category || 'uncategorised') })),
     el('td', { text: fmtUsd(c.mcap_usd) }),
     el('td', { text: fmtUsd(c.tvl_usd) }),
     el('td', { text: 'x' + c.multiple.toFixed(2) }),
     el('td', { text: fmtUsd(c.fitted_usd) }),
     el('td', { text: 'x' + c.miss_x.toFixed(2) }),
     el('td', { text: c.listed_at || 'unknown' })));
 });
 table.appendChild(body);
 host.appendChild(table);
 box.appendChild(host);
 return box;
}
function modelView() {
 var box = el('div', { class: 'doc' });
 box.appendChild(el('h2', { text: 'The value model' }));
 box.appendChild(el('p', { text: 'Log market cap regressed on log TVL over ' + v.comps_n + ' clean priced comps, plus a shrunk category effect (mean residual per category, weighted n/(n+' + v.cat_shrink_k + ')). Bigger protocols trade at lower multiples of TVL; the curve says by how much. No name is priced by hand; this page refits the curve from the comps tab and checks every row against it.' }));
 box.appendChild(el('div', { class: 'formula', text: 'value if it launches = 10^(' + v.intercept.toFixed(3) + ' + ' + v.slope.toFixed(3) + ' x (log10 TVL - ' + v.center_log_tvl.toFixed(3) + ') + category) · implied = conditional x odds' }));
 box.appendChild(el('p', { text: 'Tested held out twice: leave-one-out median miss x' + v.loo_miss_x.toFixed(2) + ' (' + Math.round(v.within_3x_share * 100) + '% within 3x); walk-forward x' + v.wf_miss_x.toFixed(2) + ' against x' + v.flat_wf_miss_x.toFixed(2) + ' for a flat multiple. The cover term table shows every term tried, in order: 7-day growth, no-token age and chain count did not lower RMSE on both folds as value terms, so they do not price a launch here — they live in the odds model, where they survive.' }));
 box.appendChild(el('h2', { text: 'The odds model' }));
 box.appendChild(el('p', { text: 'A logistic regression on the snapshot\u2019s ' + o.labelled_n + ' labelled protocols (live = launched, rankable pre-token = not; base rate ' + Math.round(o.base_rate * 100) + '%). Features: no-token age (the clock), size, 7-day growth, family already tokenized, off-list above the floor (the parent signal this snapshot cannot show directly), category token rate, chain count. A term survives only if Brier falls on both 10-fold and walk-forward folds. Final: Brier ' + o.brier_10fold.toFixed(3) + ' / AUC ' + o.auc_10fold.toFixed(3) + ' (10-fold), ' + o.brier_wf.toFixed(3) + ' / ' + o.auc_wf.toFixed(3) + ' (walk-forward). Each detail view shows the row\u2019s term contributions; they sum to its odds.' }));
 box.appendChild(el('p', { text: 'One limit: the snapshot records when DefiLlama began tracking a protocol, not when its token launched, so a live protocol\u2019s age is its tracked age. It is the snapshot\u2019s only clock; the walk-forward fold keeps it honest.' }));
 box.appendChild(el('h2', { text: 'Ranges' }));
 box.appendChild(el('p', { text: 'Each band is the point value times held-out residual quantiles (P25-P75, P10-P90) convolved with bootstrap parameter spread — a prediction interval, widened by a walk-forward conformal adjustment calibrated in-train. Counted leave-one-out over all ' + v.comps_n + ' comps (each band calibrated without its own comp), the 50% band covers ' + Math.round(rh.band50_measured_wf * 100) + '% of real caps, the 80% band ' + Math.round(rh.band90_measured_wf * 100) + '%. Rank ranges: 200 bootstrap refits.' }));
 box.appendChild(el('h2', { text: 'Farm verdicts, net of fees' }));
 box.appendChild(el('div', { class: 'formula', text: 'drop = implied x drop share x min(position / TVL, 5%) · net = drop - fees - carry · net/hour = net / hours' }));
 box.appendChild(el('p', { text: 'Defaults: $' + D.position_usd.toLocaleString('en-US') + ' position, ' + (D.drop_share * 100).toFixed(1) + '% drop share, ' + D.weeks + ' weeks, carry ' + (D.carry_rate * 100).toFixed(0) + '%/yr. Your share of the drop pool is your share of qualifying TVL — that dilution is why the largest protocols are mostly Marginal: the drop is real but thin. Fees: per-transaction gas on each protocol\u2019s cheapest chain (Solana $0.25, cheap L2s ~$0.50, Ethereum $3.00), four fixed transactions plus one a week. Hours: 45 min setup + exit, 10 min/week. Farm now = $' + D.wage_per_hour + '/hour or more after fees and carry; Marginal = drop beats fees, not the wage; Skip = fees eat the drop. The sliders reprice every verdict from the board\u2019s own fields. Scenario arithmetic, never a promise: most farms pay nothing.' }));
 box.appendChild(el('h2', { text: 'What this board does not claim' }));
 box.appendChild(el('p', { text: 'A protocol here records no token in the ' + DATA.as_of + ' snapshot; that is not proof it has none. The snapshot carries no parent-protocol field, so the 20 off-list protocols are ranked on the record available, with the odds step-down the labelled data supports. Implied values price a launch that may never happen; the odds say how live the question looks, not whether or when a token will be issued.' }));
 return box;
}
function tabsBar() {
 var bar = el('div', { class: 'tabs', role: 'tablist' });
 [['board', 'Board'], ['ledger', 'Ledger · all ' + DATA.universe_total + ' protocols'], ['comps', 'Live tokens · priced comps'], ['model', 'Model & validation']].forEach(function(pair) {
   bar.appendChild(el('button', { class: state.tab === pair[0] ? 'on' : '', text: pair[1], onclick: function() { state.tab = pair[0]; renderBoard(); } }));
 });
 return bar;
}
function renderBoard() {
 while (app.firstChild) app.removeChild(app.firstChild);
 app.appendChild(tiles());
 var acctGrid = el('div', { class: 'acct-grid' });
 acctGrid.appendChild(accountingPanel());
 acctGrid.appendChild(neverPanel());
 app.appendChild(acctGrid);
 app.appendChild(integrityBar());
 app.appendChild(evidencePanels());
 stripHost = el('div', null);
 stripHost.appendChild(farmFirstStrip());
 app.appendChild(stripHost);
 neverHost = el('div', null);
 neverHost.appendChild(neverFarmStrip());
 app.appendChild(neverHost);
 app.appendChild(tabsBar());
 var panel = el('section', { class: 'panel tabbody' });
 if (state.tab === 'ledger') {
   panel.appendChild(ledgerView());
   app.appendChild(panel);
   renderLedgerTable();
 } else if (state.tab === 'comps') {
   panel.appendChild(compsView());
   app.appendChild(panel);
 } else if (state.tab === 'model') {
   panel.appendChild(modelView());
   app.appendChild(panel);
 } else {
   panel.appendChild(controls());
   tableHost = el('div', { class: 'board-wrap' });
   panel.appendChild(tableHost);
   app.appendChild(panel);
   countNote = document.getElementById('count-note');
   renderTable();
 }
 app.setAttribute('aria-busy', 'false');
}
function stat(k, val, s) {
 return el('div', { class: 'stat' }, el('div', { class: 'k', text: k }), el('div', { class: 'v', text: val }), el('div', { class: 's', text: s }));
}
function multRow(k, val) {
 return el('div', { class: 'mult-row' }, el('span', { text: k }), el('span', { text: val }));
}
function renderDetail(slug) {
 var row = rowBySlug(slug);
 while (app.firstChild) app.removeChild(app.firstChild);
 if (!row) {
   app.appendChild(el('div', { class: 'empty', text: 'That protocol is not on the board.' }));
   return;
 }
 var e = econ(row);
 app.appendChild(el('button', { class: 'back', text: '\u2190 Back to the board', onclick: function() { location.hash = '#/'; } }));
 var panel = el('section', { class: 'panel' });
 panel.appendChild(el('div', { class: 'detail-head' },
   el('div', null,
     el('h2', { text: row.name }),
     el('p', { class: 'small', text: (row.category || 'Uncategorised') + ' · ' + (row.chains.join(', ') || 'no chain recorded') + ' · records no token in the ' + DATA.as_of + ' snapshot' }),
     row.signals.length ? el('p', { class: 'sigline', text: row.signals.join(' · ') }) : null),
   el('div', { class: 'mono', text: 'rank #' + row.rank + ' (range #' + row.rank_low + '-#' + row.rank_high + ')' + (row.watchlist ? ' · watchlist' : row.off_list ? ' · off-list' : ' · early radar') })));
 var stats = el('div', { class: 'stat-grid' },
   stat('Implied value', fmtUsd(row.implied_value_usd), fmtUsd(Math.round(row.band50_low_usd * row.launch_odds)) + '-' + fmtUsd(Math.round(row.band50_high_usd * row.launch_odds)) + ' P25-P75'),
   stat('If it launches', fmtUsd(row.conditional_value_usd), fmtUsd(row.band50_low_usd) + '-' + fmtUsd(row.band50_high_usd) + ' · P10-P90 ' + fmtUsd(row.band90_low_usd) + '-' + fmtUsd(row.band90_high_usd)),
   stat('Launch odds', fmtOdds(row.launch_odds), 'fitted logistic, contributions below'),
   stat('Verdict · net of fees', e.verdict, fmtMoney(e.net) + ' net · ' + fmtMoney(e.perHour) + '/hour at current settings'),
   stat('TVL', fmtUsd(row.tvl_usd), 'snapshot figure'),
   stat('7-day TVL change', fmtPct(row.change_7d), row.change_7d === null ? 'not reported' : 'odds input'),
   stat('On record since', row.listed_at || 'unknown', fmtAge(row.age_days) + ' with no token'),
   stat('Farm chain', row.farm.chain, '$' + row.farm.gas_per_tx_usd.toFixed(2) + ' a transaction · fees ' + fmtMoney(e.fees)));
 panel.appendChild(stats);
 app.appendChild(panel);
 var cols = el('div', { class: 'cols' });
 var modelBox = el('section', { class: 'panel box' }, el('h3', { text: 'How the value is worked out' }));
 modelBox.appendChild(multRow('TVL', fmtUsd(row.tvl_usd)));
 modelBox.appendChild(multRow('x size multiple at this TVL (curve ' + v.intercept.toFixed(3) + ' + ' + v.slope.toFixed(3) + ' x log TVL)', 'x' + row.model.size_multiple.toFixed(3)));
 modelBox.appendChild(multRow('x category effect (' + (row.category || 'global') + ', ' + row.model.category_comps + (row.model.category_comps === 1 ? ' comp' : ' comps') + ', shrunk)', 'x' + Math.pow(10, row.model.category_effect).toFixed(2)));
 var total = multRow('= value if it launches', fmtUsd(row.conditional_value_usd));
 total.className += ' total';
 modelBox.appendChild(total);
 modelBox.appendChild(multRow('x launch odds', fmtOdds(row.launch_odds)));
 var total2 = multRow('= implied value (board rank)', fmtUsd(row.implied_value_usd));
 total2.className += ' total';
 modelBox.appendChild(total2);
 modelBox.appendChild(el('h3', { text: 'The comps behind the category effect', style: 'margin-top:15px' }));
 if (row.model.peers.length) {
   var pt = el('table', { class: 'peers' });
   pt.appendChild(el('thead', null, el('tr', null, el('th', { text: 'Live comp' }), el('th', { text: 'Mcap' }), el('th', { text: 'TVL' }), el('th', { text: 'Mcap/TVL' }), el('th', { text: 'Fitted' }), el('th', { text: 'Miss' }))));
   var pb = el('tbody', null);
   row.model.peers.forEach(function(p) {
     pb.appendChild(el('tr', null,
       el('td', { text: p.name }), el('td', { text: fmtUsd(p.mcap_usd) }), el('td', { text: fmtUsd(p.tvl_usd) }),
       el('td', { text: 'x' + p.multiple.toFixed(2) }), el('td', { text: fmtUsd(p.fitted_usd) }), el('td', { text: 'x' + p.miss_x.toFixed(2) })));
   });
   pt.appendChild(pb);
   modelBox.appendChild(pt);
   modelBox.appendChild(el('p', { class: 'small', text: 'Recompute: log10 value = ' + v.intercept.toFixed(3) + ' + ' + v.slope.toFixed(3) + ' x (log10 TVL - ' + v.center_log_tvl.toFixed(3) + ') + category effect ' + row.model.category_effect.toFixed(3) + ' (mean comp residual, shrunk ' + row.model.category_comps + '/(' + row.model.category_comps + '+' + v.cat_shrink_k + ')). The comps tab lists all ' + v.comps_n + ' comps; this page refits the curve from them (integrity bar).' }));
 } else {
   modelBox.appendChild(el('p', { class: 'small', text: 'No clean comps in this category: size curve alone. Recompute: log10 value = ' + v.intercept.toFixed(3) + ' + ' + v.slope.toFixed(3) + ' x (log10 TVL - ' + v.center_log_tvl.toFixed(3) + ').' }));
 }
 modelBox.appendChild(el('h3', { text: 'Launch odds ' + fmtOdds(row.launch_odds) + ' · term contributions', style: 'margin-top:15px' }));
 var maxAbs = Math.max.apply(null, row.odds_parts.map(function(p) { return Math.abs(p.contribution); }).concat([0.1]));
 row.odds_parts.forEach(function(p) {
   var pct = Math.round(100 * Math.abs(p.contribution) / maxAbs);
   modelBox.appendChild(el('div', { class: 'factor' },
     el('div', { class: 'fl' }, el('span', { text: p.term }), el('b', { text: (p.contribution >= 0 ? '+' : '') + p.contribution.toFixed(2) })),
     el('div', { class: 'bar' }, el('i', { style: 'width:' + pct + '%;background:' + (p.contribution >= 0 ? 'var(--signal)' : 'var(--rose)') }))));
 });
 modelBox.appendChild(el('p', { class: 'small', text: 'Standardized weights x this protocol\u2019s standardized features; with the intercept (' + o.intercept.toFixed(2) + ') they sum to the logit behind the ' + fmtOdds(row.launch_odds) + ' odds.' }));
 cols.appendChild(modelBox);
 var planBox = el('section', { class: 'panel box' }, el('h3', { text: 'Farm plan — ' + e.verdict }));
 var list = el('ol', { class: 'plan' });
 row.farm_steps.forEach(function(s) { list.appendChild(el('li', { text: s })); });
 planBox.appendChild(list);
 var et = el('table', { class: 'econ-table' });
 function erow(k, val, cls) { return el('tr', cls ? { class: cls } : null, el('td', { text: k }), el('td', { text: val })); }
 et.appendChild(erow('Expected drop (' + (settings.dropShare * 100).toFixed(1) + '% of implied x your TVL share)', fmtMoney(e.drop)));
 et.appendChild(erow('Fees (' + (4 + settings.weeks) + ' transactions on ' + row.farm.chain + ')', fmtMoney(-e.fees)));
 et.appendChild(erow('Carry ($' + settings.position.toLocaleString('en-US') + ' at ' + (D.carry_rate * 100).toFixed(0) + '% for ' + settings.weeks + ' weeks)', fmtMoney(-e.carry)));
 et.appendChild(erow('Net over ' + e.hours + ' hours', fmtMoney(e.net) + ' · ' + fmtMoney(e.perHour) + '/hour', 'total'));
 planBox.appendChild(et);
 planBox.appendChild(el('p', { class: 'small', text: 'At current settings ($' + settings.position.toLocaleString('en-US') + ', ' + (settings.dropShare * 100).toFixed(1) + '%, ' + settings.weeks + ' wk); steps are written at the defaults ($' + D.position_usd.toLocaleString('en-US') + ', ' + (D.drop_share * 100).toFixed(1) + '%, ' + D.weeks + ' wk). Scenario arithmetic, not a promise: most farms pay nothing.' }));
 cols.appendChild(planBox);
 app.appendChild(cols);
 app.setAttribute('aria-busy', 'false');
 window.scrollTo(0, 0);
}
function route() {
 var hash = location.hash || '#/';
 var detail = hash.match(/^#\/p\/([A-Za-z0-9._-]+)/);
 if (detail) { renderDetail(detail[1]); return; }
 state.category = 'all'; state.verdict = 'all'; state.sort = 'rank'; state.dir = 1; state.tab = 'board';
 if (hash.indexOf('#/ledger') === 0) state.tab = 'ledger';
 if (hash.indexOf('#/comps') === 0) state.tab = 'comps';
 if (hash.indexOf('#/model') === 0) state.tab = 'model';
 var q = hash.match(/[?&]cat=([A-Za-z0-9%20-]+)/);
 if (q) state.category = decodeURIComponent(q[1]);
 var vd = hash.match(/[?&]verdict=([A-Za-z%20]+)/);
 if (vd) state.verdict = decodeURIComponent(vd[1]);
 var s = hash.match(/[?&]sort=([a-zA-Z]+)/);
 if (s && SORTS[s[1]]) { state.sort = s[1]; state.dir = s[1] === 'rank' || s[1] === 'name' ? 1 : -1; }
 renderBoard();
}
window.addEventListener('hashchange', route);
route();
})();
