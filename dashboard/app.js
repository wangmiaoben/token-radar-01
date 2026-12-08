// Launch Radar's page. It renders window.RADAR, the dataset main.ts writes beside this page from
// the same board it hands in: the figures, the farm plans and the model parts below are the
// board's own values, carried in the data, so what the page shows and what board.json says can
// never drift apart. No network, no fetch, no framework.
(function () {
  'use strict';

  var DATA = window.RADAR;
  var app = document.getElementById('app');
  if (!DATA || !app) return;

  var state = { q: '', category: 'all', chain: 'all', verdict: 'all', wl: 'all', tab: 'board', sort: 'rank', dir: 1 };

  /* ---------- formatting ---------- */
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return '$' + Math.round(n);
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(1) + '%';
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.round(days) + 'd';
  }
  function fmtMult(n) { return 'x' + Number(n).toFixed(2); }
  function fmtOdds(n) { return Math.round(n * 100) + '%'; }

  /* ---------- tiny DOM helper ---------- */
  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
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
      if (Array.isArray(c)) c.forEach(function (x) { if (x) node.appendChild(x); });
      else node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    }
    return node;
  }

  /* ---------- masthead + ledger ---------- */
  var meta = document.getElementById('masthead-meta');
  meta.appendChild(el('div', null, el('b', { text: 'Snapshot ' }), document.createTextNode(DATA.as_of)));
  meta.appendChild(el('div', null, el('b', { text: 'Model ' }), document.createTextNode(DATA.model_version)));
  meta.appendChild(el('div', null, el('b', { text: 'Universe ' }), document.createTextNode(DATA.universe_total + ' protocols')));

  var ledger = document.getElementById('ledger');
  DATA.ledger.forEach(function (lane) {
    var label = lane.lane === 'ranked' ? 'Ranked on this board' : lane.lane === 'live' ? 'Already trade a token' : 'Held out: ' + lane.reason.split(';')[0];
    if (lane.lane === 'held out' && lane.reason.indexOf('rankable') >= 0) label = 'Rankable, past the cap';
    if (lane.lane === 'held out' && ['exchange', 'wrapped-or-staked product', 'versioned pool'].indexOf(lane.reason) >= 0) label = 'Held out: ' + lane.reason;
    ledger.appendChild(el('div', { class: 'lane' + (lane.lane === 'ranked' ? ' ranked' : '') },
      el('div', { class: 'n', text: String(lane.count) }),
      el('div', { class: 't', text: label })));
  });

  var foot = document.getElementById('foot');
  foot.appendChild(el('p', { text: 'Data: ' + DATA.source + '. A protocol here "records no token" in that record; that is not proof it has none. Implied values are this board\u2019s own claim, worked out by the model stated above from the snapshot\u2019s figures alone; they are not a prediction that a token will be issued, or when.' }));
  foot.appendChild(el('p', { text: 'Farm plans are starting positions for one wallet, with the cash, capital and time each step takes. Scenario values assume one wallet captures ' + (DATA.model.capture_share * 100) + '% of the implied value if a launch happens, weighted by the launch odds; they compare plans, they do not promise returns.' }));

  /* ---------- board view ---------- */
  function categories() {
    var seen = {};
    DATA.rows.forEach(function (r) { if (r.category) seen[r.category] = 1; });
    return Object.keys(seen).sort();
  }
  function chains() {
    var seen = {};
    DATA.rows.forEach(function (r) { r.chains.forEach(function (c) { seen[c] = 1; }); });
    return Object.keys(seen).sort();
  }
  function rowBySlug(slug) {
    var found = null;
    DATA.rows.forEach(function (r) { if (r.slug === slug) found = r; });
    return found;
  }

  function filtered() {
    var q = state.q.trim().toLowerCase();
    return DATA.rows.filter(function (r) {
      if (state.wl === 'wl' && !r.watchlist) return false;
      if (state.category !== 'all' && r.category !== state.category) return false;
      if (state.chain !== 'all' && r.chains.indexOf(state.chain) < 0) return false;
      if (state.verdict !== 'all' && r.farm.verdict !== state.verdict) return false;
      if (q && r.name.toLowerCase().indexOf(q) < 0 && r.slug.indexOf(q) < 0) return false;
      return true;
    });
  }

  var SORTS = {
    rank: function (r) { return r.rank; },
    name: function (r) { return r.name.toLowerCase(); },
    tvl: function (r) { return r.tvl_usd; },
    change: function (r) { return r.change_7d === null ? -Infinity : r.change_7d; },
    multiple: function (r) { return r.model.peer_multiple; },
    odds: function (r) { return r.launch_odds; },
    implied: function (r) { return r.implied_value_usd; },
    opportunity: function (r) { return r.opportunity_usd; },
    readiness: function (r) { return r.readiness; },
    cost: function (r) { return r.farm.cash_cost_usd; }
  };

  function sortedRows(rows) {
    var key = SORTS[state.sort] || SORTS.rank;
    return rows.slice().sort(function (a, b) {
      var x = key(a), y = key(b);
      if (x < y) return -state.dir;
      if (x > y) return state.dir;
      return a.rank - b.rank;
    });
  }

  function statCards() {
    var v = DATA.validation;
    var wrap = el('section', { class: 'stat-cards' });
    wrap.appendChild(el('div', { class: 'stat-card hot' },
      el('div', { class: 'k', text: 'Priority farm' }),
      el('div', { class: 'v', text: DATA.priority_count + ' protocols' }),
      el('div', { class: 's', text: 'combined implied ' + fmtUsd(DATA.priority_implied_usd) })));
    wrap.appendChild(el('div', { class: 'stat-card' },
      el('div', { class: 'k', text: 'Board' }),
      el('div', { class: 'v', text: DATA.board_size + ' ranked' }),
      el('div', { class: 's', text: DATA.watchlist_size + ' watchlist + ' + DATA.early_size + ' early radar' })));
    wrap.appendChild(el('div', { class: 'stat-card' },
      el('div', { class: 'k', text: 'Model, held out' }),
      el('div', { class: 'v', text: 'x' + Math.pow(10, v.loo_median_abs_log10).toFixed(1) + ' median error' }),
      el('div', { class: 's', text: 'leave-one-out on ' + v.peers_tested + ' live peers; flat baseline x' + Math.pow(10, v.loo_baseline_abs_log10).toFixed(1) })));
    wrap.appendChild(el('div', { class: 'stat-card' },
      el('div', { class: 'k', text: 'Launch odds' }),
      el('div', { class: 'v', text: 'AUC ' + v.odds_auc.toFixed(2) }),
      el('div', { class: 's', text: 'separates launched from pre-token; split-half ' + v.odds_split_half_auc.toFixed(2) })));
    return wrap;
  }

  function priorityStrip() {
    var wrap = el('section', { class: 'panel priority' });
    wrap.appendChild(el('div', { class: 'priority-head' },
      el('h2', { text: 'Start here — highest opportunity value' }),
      el('p', { class: 'small', text: 'Opportunity = implied value x launch odds x readiness weight. Board rank stays implied value; this strip answers "what do I farm first?"' })));
    var cards = el('div', { class: 'priority-cards' });
    DATA.priority.forEach(function (slug, i) {
      var r = rowBySlug(slug);
      if (!r) return;
      var card = el('button', { class: 'pcard', onclick: function () { location.hash = '#/p/' + r.slug; } },
        el('div', { class: 'pcard-top' }, el('span', { class: 'pnum', text: String(i + 1) }), el('span', { class: 'verdict ' + (r.farm.verdict === 'Priority farm' ? 'pri' : ''), text: r.farm.verdict })),
        el('div', { class: 'pname', text: r.name }),
        el('div', { class: 'psub', text: (r.category || 'uncategorised') + ' · board #' + r.rank }),
        el('div', { class: 'pfigs' },
          el('span', null, document.createTextNode('implied '), el('b', { text: fmtUsd(r.implied_value_usd) })),
          el('span', null, document.createTextNode('odds '), el('b', { text: fmtOdds(r.launch_odds) })),
          el('span', null, document.createTextNode('cost '), el('b', { text: '$' + r.farm.cash_cost_usd }))),
        el('div', { class: 'psig', text: r.signals.join(' · ') }));
      cards.appendChild(card);
    });
    wrap.appendChild(cards);
    return wrap;
  }

  function methodStrip() {
    var m = DATA.model;
    var v = DATA.validation;
    var box = el('section', { class: 'panel method' });
    var left = el('div', null,
      el('h2', { text: 'The value model' }),
      el('p', { text: 'Each protocol is priced off its own category\u2019s live peers, shrunk toward the global median when the category has few peers, then scaled by a size curve: bigger protocols trade at lower multiples of TVL. No name is priced by hand.' }),
      el('div', { class: 'formula', text: 'implied = TVL x peer multiple (shrunk, size-scaled) x (1 + clamp(7d, -50, 100)% x ' + m.growth_weight + ') x (' + m.season_floor + ' + ' + m.season_range + ' x age/4y)' }));
    var mid = el('div', null,
      el('h2', { text: 'Tested held out, twice' }),
      el('p', { text: 'Leave-one-out on the snapshot\u2019s ' + v.peers_tested + ' live peers: median error x' + Math.pow(10, v.loo_median_abs_log10).toFixed(1) + ' vs x' + Math.pow(10, v.loo_baseline_abs_log10).toFixed(1) + ' for a flat multiple, ' + Math.round(v.loo_within_3x_share * 100) + '% within 3x. Walk-forward (fit on earlier listings, score later ones): x' + Math.pow(10, v.walkforward_median_abs_log10).toFixed(1) + ' vs x' + Math.pow(10, v.walkforward_baseline_abs_log10).toFixed(1) + '. Peer multiples are clamped to x' + m.peer_multiple_min + '\u2013x' + m.peer_multiple_max + ' before fitting, so one wild peer cannot price a sector.' }));
    var right = el('div', null,
      el('h2', { text: 'Odds, ranges, verdicts' }),
      el('p', { text: 'Launch odds score how live the launch question looks (category token rate, years with no token, scale, momentum, chain breadth; AUC ' + v.odds_auc.toFixed(2) + ' on this snapshot). Each row\u2019s rank range comes from bootstrapping its peers. Verdicts weigh readiness and odds against the farm plan\u2019s cash cost: Priority farm, Worth farming, or Watchlist only.' }));
    box.appendChild(left); box.appendChild(mid); box.appendChild(right);
    return box;
  }

  function controls() {
    var wrap = el('div', { class: 'controls' });
    var search = el('input', { type: 'search', placeholder: 'Search name or slug', value: state.q, 'aria-label': 'Search protocols' });
    search.addEventListener('input', function () { state.q = search.value; renderTable(); });
    wrap.appendChild(search);

    function select(key, options, allLabel) {
      var s = el('select', { 'aria-label': allLabel });
      s.appendChild(el('option', { value: 'all', text: allLabel }));
      options.forEach(function (o) { s.appendChild(el('option', { value: o, text: o })); });
      s.value = state[key];
      s.addEventListener('change', function () { state[key] = s.value; renderTable(); });
      return s;
    }
    wrap.appendChild(select('category', categories(), 'All categories'));
    wrap.appendChild(select('chain', chains(), 'All chains'));
    wrap.appendChild(select('verdict', ['Priority farm', 'Worth farming', 'Watchlist only'], 'All verdicts'));

    var wl = el('div', { class: 'toggle', role: 'group', 'aria-label': 'Watchlist filter' },
      el('button', { class: state.wl === 'all' ? 'on' : '', text: 'Whole board', onclick: function () { state.wl = 'all'; renderBoard(); } }),
      el('button', { class: state.wl === 'wl' ? 'on' : '', text: 'Watchlist ' + DATA.watchlist_size, onclick: function () { state.wl = 'wl'; renderBoard(); } }));
    wrap.appendChild(wl);

    var tabs = el('div', { class: 'toggle', role: 'group', 'aria-label': 'Board or live tokens' },
      el('button', { class: state.tab === 'board' ? 'on' : '', text: 'Pre-token board', onclick: function () { state.tab = 'board'; renderBoard(); } }),
      el('button', { class: state.tab === 'live' ? 'on' : '', text: 'Live, set aside', onclick: function () { state.tab = 'live'; renderBoard(); } }));
    wrap.appendChild(tabs);

    wrap.appendChild(el('span', { class: 'count-note', id: 'count-note' }));
    return wrap;
  }

  function th(label, key) {
    var node = el('th', { class: 'sortable' }, document.createTextNode(label));
    if (state.sort === key) node.appendChild(el('span', { class: 'dir', text: state.dir === 1 ? ' \u25B2' : ' \u25BC' }));
    node.addEventListener('click', function () {
      if (state.sort === key) state.dir = -state.dir;
      else { state.sort = key; state.dir = key === 'name' || key === 'rank' ? 1 : -1; }
      renderBoard();
    });
    return node;
  }

  function boardTable(rows) {
    var maxImplied = rows.reduce(function (m, r) { return Math.max(m, r.implied_value_usd); }, 1);
    var table = el('table', { class: 'board' });
    var head = el('tr', null,
      th('#', 'rank'), th('Protocol', 'name'), th('TVL', 'tvl'), th('7d', 'change'),
      th('Peer x', 'multiple'), th('Odds', 'odds'), th('Implied value', 'implied'), th('Opportunity', 'opportunity'),
      th('Ready', 'readiness'), th('Farm cost', 'cost'), el('th', { text: 'Verdict' }));
    head.children[1].style.textAlign = 'left';
    table.appendChild(el('thead', null, head));
    var body = el('tbody', null);
    rows.forEach(function (r) {
      var readyClass = r.readiness >= 60 ? 'hi' : r.readiness >= 40 ? 'mid' : '';
      var verdictClass = r.farm.verdict === 'Priority farm' ? 'pri' : r.farm.verdict === 'Watchlist only' ? 'watch' : '';
      var nameCell = el('td', { class: 'name-cell' },
        el('span', { class: 'pname', text: r.name }),
        r.watchlist ? el('span', { class: 'chip wl', text: 'watchlist' }) : null,
        el('div', { class: 'psub', text: (r.category || 'uncategorised') + ' \u00B7 ' + (r.chains.slice(0, 3).join(', ') || 'no chain recorded') + ' \u00B7 ' + fmtAge(r.age_days) + ' no token' }),
        r.signals.length ? el('div', { class: 'sigline', text: r.signals.join(' \u00B7 ') }) : null);
      var changeCell = el('td', null,
        el('span', { class: r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg', text: fmtPct(r.change_7d) }),
        r.change_7d === null ? null : el('div', { class: 'minibar' }, el('i', { class: r.change_7d >= 0 ? 'up' : 'down', style: 'width:' + Math.min(100, Math.max(4, Math.round(Math.abs(r.change_7d) * 2))) + '%' })));
      var impliedCell = el('td', null,
        document.createTextNode(fmtUsd(r.implied_value_usd)),
        el('div', { class: 'bar' }, el('i', { style: 'width:' + Math.max(2, Math.round(100 * r.implied_value_usd / maxImplied)) + '%' })),
        el('div', { class: 'range-note', text: fmtUsd(r.implied_low_usd) + '\u2013' + fmtUsd(r.implied_high_usd) }));
      var oddsCell = el('td', null,
        document.createTextNode(fmtOdds(r.launch_odds)),
        el('div', { class: 'minibar' }, el('i', { class: 'odds', style: 'width:' + Math.round(r.launch_odds * 100) + '%' })));
      var tr = el('tr', { onclick: function () { location.hash = '#/p/' + r.slug; } },
        el('td', { text: String(r.rank) }),
        nameCell,
        el('td', { text: fmtUsd(r.tvl_usd) }),
        changeCell,
        el('td', { text: fmtMult(r.model.peer_multiple) }),
        oddsCell,
        impliedCell,
        el('td', { text: fmtUsd(r.opportunity_usd) }),
        el('td', null, el('span', { class: 'ready ' + readyClass }, el('span', { class: 'dot' }), document.createTextNode(String(r.readiness)))),
        el('td', { text: '$' + r.farm.cash_cost_usd }),
        el('td', { class: 'verdict ' + verdictClass, text: r.farm.verdict }));
      body.appendChild(tr);
    });
    table.appendChild(body);
    return table;
  }

  function liveTable() {
    var table = el('table', { class: 'board' });
    var head = el('tr', null,
      el('th', { text: 'Protocol' }), el('th', { text: 'Market cap' }), el('th', { text: 'TVL' }), el('th', { text: 'Mcap / TVL' }), el('th', { text: '7d' }));
    head.children[0].style.textAlign = 'left';
    table.appendChild(el('thead', null, head));
    var body = el('tbody', null);
    DATA.live.forEach(function (r) {
      body.appendChild(el('tr', null,
        el('td', { class: 'name-cell' }, el('span', { class: 'pname', text: r.name }), el('div', { class: 'psub', text: (r.category || 'uncategorised') + ' \u00B7 ' + (r.chains.slice(0, 3).join(', ') || '') })),
        el('td', { text: fmtUsd(r.mcap_usd) }),
        el('td', { text: fmtUsd(r.tvl_usd) }),
        el('td', { text: r.multiple === null ? 'n/a' : fmtMult(r.multiple) }),
        el('td', { class: r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg', text: fmtPct(r.change_7d) })));
    });
    table.appendChild(body);
    return table;
  }

  var tableHost = null;
  var countNote = null;
  function renderTable() {
    if (!tableHost) return;
    while (tableHost.firstChild) tableHost.removeChild(tableHost.firstChild);
    if (state.tab === 'live') {
      tableHost.appendChild(liveTable());
      if (countNote) countNote.textContent = DATA.live.length + ' largest of the live set, at market values';
      return;
    }
    var rows = sortedRows(filtered());
    if (rows.length === 0) tableHost.appendChild(el('div', { class: 'empty', text: 'No protocol matches that filter. Loosen a filter and the board comes back.' }));
    else tableHost.appendChild(boardTable(rows));
    if (countNote) countNote.textContent = rows.length + ' of ' + DATA.rows.length + ' rows';
  }

  function renderBoard() {
    while (app.firstChild) app.removeChild(app.firstChild);
    app.appendChild(statCards());
    app.appendChild(priorityStrip());
    var panel = el('section', { class: 'panel' });
    panel.appendChild(controls());
    tableHost = el('div', { class: 'board-wrap' });
    panel.appendChild(tableHost);
    app.appendChild(panel);
    app.appendChild(methodStrip());
    countNote = document.getElementById('count-note');
    renderTable();
    app.setAttribute('aria-busy', 'false');
  }

  /* ---------- detail view ---------- */
  function factor(label, points, max, note) {
    var pct = Math.max(0, Math.min(100, Math.round(100 * points / max)));
    return el('div', { class: 'factor' },
      el('div', { class: 'fl' }, el('span', { text: label }), el('b', { text: '+' + points.toFixed(1) + '  ' + note })),
      el('div', { class: 'bar' }, el('i', { style: 'width:' + pct + '%' })));
  }

  function renderDetail(slug) {
    var row = rowBySlug(slug);
    while (app.firstChild) app.removeChild(app.firstChild);
    if (!row) {
      app.appendChild(el('div', { class: 'empty', text: 'That protocol is not on the board.' }));
      return;
    }
    app.appendChild(el('button', { class: 'back', text: '\u2190 Back to the board', onclick: function () { location.hash = '#/'; } }));

    var panel = el('section', { class: 'panel' });
    var head = el('div', { class: 'detail-head' },
      el('div', null,
        el('h2', { text: row.name }),
        el('p', { class: 'small', text: (row.category || 'Uncategorised') + ' \u00B7 ' + (row.chains.join(', ') || 'no chain recorded') + ' \u00B7 records no token in the ' + DATA.as_of + ' snapshot' }),
        row.signals.length ? el('p', { class: 'sigline big', text: row.signals.join(' \u00B7 ') }) : null),
      el('div', { class: 'mono', text: 'rank #' + row.rank + ' (range #' + row.rank_low + '\u2013#' + row.rank_high + ')' + (row.watchlist ? ' \u00B7 watchlist' : ' \u00B7 early radar') }));
    panel.appendChild(head);

    var stats = el('div', { class: 'stat-grid' },
      stat('Implied value', fmtUsd(row.implied_value_usd), fmtUsd(row.implied_low_usd) + '\u2013' + fmtUsd(row.implied_high_usd) + ' bootstrap range'),
      stat('Opportunity value', fmtUsd(row.opportunity_usd), 'implied x odds x readiness'),
      stat('Launch odds', fmtOdds(row.launch_odds), 'readiness ' + row.readiness + ' / 99'),
      stat('Verdict', row.farm.verdict, row.farm.gas_tier),
      stat('TVL', fmtUsd(row.tvl_usd), 'snapshot figure'),
      stat('7-day TVL change', fmtPct(row.change_7d), row.change_7d === null ? 'not reported' : 'momentum input'),
      stat('On record since', row.listed_at || 'unknown', fmtAge(row.age_days) + ' with no token'),
      stat('Farm cost', '$' + row.farm.cash_cost_usd + ' cash', '$' + row.farm.capital_usd + ' capital \u00B7 ' + row.farm.attention_hours + 'h attention'));
    panel.appendChild(stats);
    app.appendChild(panel);

    var cols = el('div', { class: 'cols' });
    var modelBox = el('section', { class: 'panel box' }, el('h3', { text: 'How the value is worked out' }));
    modelBox.appendChild(multRow('TVL', fmtUsd(row.tvl_usd)));
    modelBox.appendChild(multRow('x peer multiple (' + (row.category || 'global') + ', size-scaled)', fmtMult(row.model.peer_multiple)));
    modelBox.appendChild(multRow('x growth (' + fmtPct(row.model.growth_pct) + ' clamped)', 'x' + row.model.growth_multiplier.toFixed(2)));
    modelBox.appendChild(multRow('x seasoning (' + fmtAge(row.age_days) + ' on record)', 'x' + row.model.season_multiplier.toFixed(2)));
    var total = multRow('= implied value', fmtUsd(row.implied_value_usd));
    total.className += ' total';
    modelBox.appendChild(total);

    modelBox.appendChild(el('h3', { text: 'The peers behind the multiple', style: 'margin-top:16px' }));
    if (row.model.peers.length) {
      var pt = el('table', { class: 'peers' });
      pt.appendChild(el('thead', null, el('tr', null, el('th', { text: 'Live peer' }), el('th', { text: 'Mcap' }), el('th', { text: 'TVL' }), el('th', { text: 'Mcap/TVL' }))));
      var pb = el('tbody', null);
      row.model.peers.forEach(function (p) {
        pb.appendChild(el('tr', null,
          el('td', { text: p.name }), el('td', { text: fmtUsd(p.mcap_usd) }), el('td', { text: fmtUsd(p.tvl_usd) }), el('td', { text: fmtMult(p.multiple) })));
      });
      pt.appendChild(pb);
      modelBox.appendChild(pt);
    }
    var shrinkText = row.model.peer_count === 0
      ? 'This category has no live peers in the snapshot, so the multiple is the global median ' + fmtMult(row.model.global_multiple) + ', then size-scaled by x' + row.model.size_factor.toFixed(2) + ' (size slope ' + row.model.size_slope.toFixed(2) + ').'
      : 'Category median ' + fmtMult(row.model.category_median) + ' from ' + row.model.peer_count + ' live peers, shrunk toward the global median ' + fmtMult(row.model.global_multiple) + ' with weight ' + row.model.shrink_weight.toFixed(2) + (row.model.peer_count < 3 ? ' \u2014 few peers, so the global median carries most of the weight' : '') + ', then size-scaled by x' + row.model.size_factor.toFixed(2) + ' (size slope ' + row.model.size_slope.toFixed(2) + '). Peer multiples are clamped to x' + DATA.model.peer_multiple_min + '\u2013x' + DATA.model.peer_multiple_max + ' before fitting. Recompute: median of the peers above, shrink, scale, multiply by TVL, growth and seasoning.';
    modelBox.appendChild(el('p', { class: 'small', text: shrinkText }));

    modelBox.appendChild(el('h3', { text: 'Readiness ' + row.readiness + ' / 99 \u00B7 launch odds ' + fmtOdds(row.launch_odds), style: 'margin-top:16px' }));
    modelBox.appendChild(factor('Category token rate', row.readiness_parts.category_token_rate, 55, 'of 55'));
    modelBox.appendChild(factor('Years with no token', row.readiness_parts.age_points, 20, 'of 20'));
    modelBox.appendChild(factor('Scale', row.readiness_parts.scale_points, 15, 'of 15'));
    modelBox.appendChild(factor('7-day momentum', row.readiness_parts.momentum_points, 10, 'of 10'));
    cols.appendChild(modelBox);

    var planBox = el('section', { class: 'panel box' }, el('h3', { text: 'Farm plan \u2014 ' + row.farm.verdict }));
    var list = el('ol', { class: 'plan' });
    row.farm_steps.forEach(function (s) { list.appendChild(el('li', { text: s })); });
    planBox.appendChild(list);
    planBox.appendChild(el('div', { class: 'plan-total' },
      el('span', null, document.createTextNode('Capital at work '), el('b', { text: '$' + row.farm.capital_usd })),
      el('span', null, document.createTextNode('Cash cost '), el('b', { text: '$' + row.farm.cash_cost_usd })),
      el('span', null, document.createTextNode('Hold '), el('b', { text: row.farm.hold_days + ' days' })),
      el('span', null, document.createTextNode('Attention '), el('b', { text: row.farm.attention_hours + 'h' }))));
    planBox.appendChild(el('div', { class: 'scenario' },
      el('div', { class: 'k', text: 'Scenario value (one stated assumption)' }),
      el('p', { text: 'If a launch happens and one wallet captures ' + (DATA.model.capture_share * 100) + '% of the implied value, weighted by the ' + fmtOdds(row.launch_odds) + ' launch odds, this plan\u2019s scenario value is ' + fmtUsd(row.farm.scenario_ev_usd) + ' after cash costs \u2014 about $' + row.farm.scenario_per_hour_usd + ' per attention hour. Scenario arithmetic for comparing plans, not a promise: most farms pay nothing.' })));
    cols.appendChild(planBox);
    app.appendChild(cols);
    app.setAttribute('aria-busy', 'false');
    window.scrollTo(0, 0);
  }

  function stat(k, v, s) {
    return el('div', { class: 'stat' }, el('div', { class: 'k', text: k }), el('div', { class: 'v', text: v }), el('div', { class: 's', text: s }));
  }
  function multRow(k, v) {
    return el('div', { class: 'mult-row' }, el('span', { text: k }), el('span', { text: v }));
  }

  /* ---------- routing ---------- */
  function route() {
    var hash = location.hash || '#/';
    var detail = hash.match(/^#\/p\/([A-Za-z0-9._-]+)/);
    if (detail) { renderDetail(detail[1]); return; }
    state.category = 'all'; state.verdict = 'all'; state.wl = 'all'; state.sort = 'rank'; state.dir = 1;
    var q = hash.match(/[?&]cat=([A-Za-z0-9%20-]+)/);
    if (q) state.category = decodeURIComponent(q[1]);
    var vd = hash.match(/[?&]verdict=([A-Za-z%20]+)/);
    if (vd) state.verdict = decodeURIComponent(vd[1]);
    if (/[?&]wl=1/.test(hash)) state.wl = 'wl';
    var s = hash.match(/[?&]sort=([a-z]+)/);
    if (s && SORTS[s[1]]) { state.sort = s[1]; state.dir = s[1] === 'rank' || s[1] === 'name' ? 1 : -1; }
    renderBoard();
  }
  window.addEventListener('hashchange', route);
  route();
})();
