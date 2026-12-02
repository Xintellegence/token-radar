// Token Radar's page. It reads window.RADAR, the dataset main.ts writes beside dashboard/, and renders
// three views from it: the ranked board, a detail view for any protocol, and the same board filtered and
// re-sorted. Every number on screen is a field of that dataset, and the arithmetic shown in a detail view
// is the arithmetic in lib/model.ts, so the page and the board cannot disagree.
(function () {
  'use strict';

  var DATA = window.RADAR;
  var app = document.getElementById('app');
  var foot = document.getElementById('foot');
  var meta = document.getElementById('meta');
  if (!DATA || !app) return;

  var state = { tab: 'pre', q: '', cat: 'all', chain: 'all', sort: 'implied', dir: -1, selected: null };

  // ---------------------------------------------------------------- formatting
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    var s = n < 0 ? '-' : '';
    var a = Math.abs(n);
    if (a >= 1e12) return s + '$' + (a / 1e12).toFixed(2) + 'T';
    if (a >= 1e9) return s + '$' + (a / 1e9).toFixed(2) + 'B';
    if (a >= 1e6) return s + '$' + (a / 1e6).toFixed(1) + 'M';
    if (a >= 1e3) return s + '$' + Math.round(a / 1e3) + 'K';
    return s + '$' + Math.round(a);
  }
  function fmtFull(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return '$' + Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }
  function fmtX(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return n.toFixed(2) + 'x';
  }
  function pctClass(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'flat';
    if (n > 0.005) return 'up';
    if (n < -0.005) return 'down';
    return 'flat';
  }

  // ---------------------------------------------------------------- elements
  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        var v = attrs[k];
        if (v === null || v === undefined) return;
        if (k === 'class') node.className = v;
        else if (k === 'text') node.textContent = v;
        else if (k === 'on') Object.keys(v).forEach(function (ev) { node.addEventListener(ev, v[ev]); });
        else node.setAttribute(k, v);
      });
    }
    for (var i = 2; i < arguments.length; i++) {
      var child = arguments[i];
      if (child === null || child === undefined) continue;
      if (Array.isArray(child)) child.forEach(function (c) { if (c) node.appendChild(c); });
      else if (typeof child === 'string') node.appendChild(document.createTextNode(child));
      else node.appendChild(child);
    }
    return node;
  }

  // ---------------------------------------------------------------- derived lists
  function rowsFor() {
    return state.tab === 'live' ? DATA.live.map(liveAsRow) : DATA.rows;
  }

  function liveAsRow(l) {
    return {
      rank: null,
      slug: l.slug,
      name: l.name,
      category: l.category,
      chains: l.chains,
      tvl_usd: l.tvl_usd,
      change_7d: l.change_7d,
      mcap_usd: l.mcap_usd,
      age_days: null,
      implied_value_usd: null,
      peer_multiple: null,
      category_multiple: null,
      universe_multiple: null,
      peer_count: null,
      growth_pct: null,
      growth_multiplier: null,
      patience_multiplier: null,
      early: false,
      live: true,
      multiple: l.multiple,
      farm_steps: []
    };
  }

  function categoriesOf(rows) {
    var seen = {};
    var out = [];
    rows.forEach(function (r) {
      var key = r.category || 'No category';
      if (seen[key]) return;
      seen[key] = 1;
      out.push(key);
    });
    out.sort();
    return out;
  }

  function chainsOf(rows) {
    var seen = {};
    var out = [];
    rows.forEach(function (r) {
      (r.chains || []).forEach(function (c) {
        if (seen[c]) return;
        seen[c] = 1;
        out.push(c);
      });
    });
    out.sort();
    return out;
  }

  function sortValue(r, key) {
    if (key === 'tvl') return r.tvl_usd;
    if (key === 'growth') return r.change_7d === null || r.change_7d === undefined ? -999 : r.change_7d;
    if (key === 'age') return r.age_days === null || r.age_days === undefined ? -1 : r.age_days;
    if (key === 'multiple') return state.tab === 'live' ? (r.multiple || 0) : r.peer_multiple;
    if (key === 'mcap') return r.mcap_usd === null || r.mcap_usd === undefined ? -1 : r.mcap_usd;
    if (key === 'name') return r.name.toLowerCase();
    if (key === 'rank') return r.rank === null ? 9999 : r.rank;
    return r.implied_value_usd === null ? -1 : r.implied_value_usd;
  }

  function visibleRows() {
    var rows = rowsFor();
    var q = state.q.trim().toLowerCase();
    var out = rows.filter(function (r) {
      if (state.cat !== 'all' && (r.category || 'No category') !== state.cat) return false;
      if (state.chain !== 'all' && (r.chains || []).indexOf(state.chain) < 0) return false;
      if (q.length === 0) return true;
      var hay = (r.name + ' ' + r.slug + ' ' + (r.category || '') + ' ' + (r.chains || []).join(' ')).toLowerCase();
      return hay.indexOf(q) >= 0;
    });
    out.sort(function (a, b) {
      var av = sortValue(a, state.sort);
      var bv = sortValue(b, state.sort);
      if (typeof av === 'string' || typeof bv === 'string') {
        var cmp = String(av) < String(bv) ? -1 : String(av) > String(bv) ? 1 : 0;
        return cmp * state.dir;
      }
      if (av === bv) return (a.rank || 0) - (b.rank || 0);
      return (av < bv ? -1 : 1) * state.dir;
    });
    return out;
  }

  // ---------------------------------------------------------------- header + hero
  function renderMeta() {
    meta.textContent = '';
    meta.appendChild(el('span', {}, 'snapshot ', el('b', { text: DATA.as_of })));
    meta.appendChild(el('span', {}, 'source ', el('b', { text: 'DefiLlama' })));
    meta.appendChild(el('span', {}, 'model ', el('b', { text: DATA.model_version })));
  }

  function renderHero() {
    var pre = DATA.rows.filter(function (r) { return !r.early; });
    var watchTvl = pre.reduce(function (a, r) { return a + r.tvl_usd; }, 0);
    var top = DATA.rows[0];
    return el('section', { class: 'hero' },
      el('div', {},
        el('h1', {}, DATA.watchlist_size + ' protocols hold ', el('em', { text: fmtUsd(watchTvl) }),
          ' of TVL and record no token. What would that launch be worth?'),
        el('p', { class: 'lead' },
          'Every protocol on the watchlist is ranked by an implied value built only from the snapshot: its TVL, priced at the median ',
          'market-cap-to-TVL multiple of the live protocols in its own category, then adjusted for seven-day growth and for how long it ',
          'has run without a token. ', el('b', { text: 'Implied value is this board\'s claim, not a promise' }), '.')
      ),
      el('aside', { class: 'stats' },
        el('div', { class: 'stat' }, el('div', { class: 'k', text: 'Watchlist covered' }), el('div', { class: 'v' }, DATA.watchlist_size + ' / ' + DATA.watchlist_size)),
        el('div', { class: 'stat' }, el('div', { class: 'k', text: 'Rows scored' }), el('div', { class: 'v' }, String(DATA.board_size))),
        el('div', { class: 'stat' }, el('div', { class: 'k', text: 'Below the $50M floor' }), el('div', { class: 'v' }, String(DATA.early_size))),
        el('div', { class: 'stat' }, el('div', { class: 'k', text: 'Universe multiple' }), el('div', { class: 'v' }, fmtX(DATA.universe_multiple), el('small', {}, 'mcap / TVL'))),
        el('div', { class: 'bar-cover' },
          el('div', { class: 'k' }, el('span', { text: 'Top row' }), el('span', { text: top.name + '  ' + fmtUsd(top.implied_value_usd) })),
          el('div', { class: 'track' }, el('div', { class: 'fill' }))
        )
      )
    );
  }

  // ---------------------------------------------------------------- controls
  function controlBar() {
    var rows = rowsFor();
    var cats = categoriesOf(rows);
    var chains = chainsOf(rows);

    var search = el('input', {
      type: 'search',
      placeholder: 'Search name, category or chain',
      value: state.q,
      'aria-label': 'Search the board',
      on: {
        input: function (e) { state.q = e.target.value; renderTableOnly(); }
      }
    });

    var cat = el('select', {
      'aria-label': 'Filter by category',
      on: { change: function (e) { state.cat = e.target.value; renderTableOnly(); } }
    });
    cat.appendChild(el('option', { value: 'all', text: 'All categories' }));
    cats.forEach(function (c) {
      var o = el('option', { value: c, text: c });
      if (c === state.cat) o.selected = true;
      cat.appendChild(o);
    });

    var chain = el('select', {
      'aria-label': 'Filter by chain',
      on: { change: function (e) { state.chain = e.target.value; renderTableOnly(); } }
    });
    chain.appendChild(el('option', { value: 'all', text: 'All chains' }));
    chains.forEach(function (c) {
      var o = el('option', { value: c, text: c });
      if (c === state.chain) o.selected = true;
      chain.appendChild(o);
    });

    var sort = el('select', {
      'aria-label': 'Sort the board',
      on: { change: function (e) { state.sort = e.target.value; renderTableOnly(); } }
    });
    [['implied', 'Implied value'], ['tvl', 'TVL'], ['growth', '7-day growth'], ['age', 'Age'], ['multiple', 'Peer multiple'], ['name', 'Name']].forEach(function (pair) {
      var o = el('option', { value: pair[0], text: pair[1] });
      if (pair[0] === state.sort) o.selected = true;
      sort.appendChild(o);
    });

    var dir = el('button', {
      class: 'ghost',
      type: 'button',
      id: 'dirbtn',
      title: 'Reverse the order',
      on: { click: function () { state.dir = -state.dir; renderTableOnly(); } }
    }, state.dir === -1 ? 'Desc' : 'Asc');

    var tabs = el('div', { class: 'tabs', role: 'group', 'aria-label': 'Token status' },
      el('button', {
        class: 'tab', type: 'button', 'aria-pressed': String(state.tab === 'pre'),
        on: { click: function () { state.tab = 'pre'; state.selected = null; render(); } }
      }, 'Pre-token ' + DATA.rows.length),
      el('button', {
        class: 'tab', type: 'button', 'aria-pressed': String(state.tab === 'live'),
        on: { click: function () { state.tab = 'live'; state.selected = null; render(); } }
      }, 'Live ' + DATA.live.length)
    );

    var shown = visibleRows().length;
    var count = el('div', { class: 'count', id: 'count' }, el('b', { text: String(shown) }), ' rows shown');

    return el('div', { class: 'controls' },
      el('div', { class: 'field' }, el('label', {}, 'Find'), search),
      el('div', { class: 'field' }, el('label', {}, 'Category'), cat),
      el('div', { class: 'field' }, el('label', {}, 'Chain'), chain),
      el('div', { class: 'field' }, el('label', {}, 'Sort'), sort, dir),
      tabs,
      el('div', { class: 'spacer' }),
      count
    );
  }

  // ---------------------------------------------------------------- board
  function headerCell(label, key, numeric, extraClass) {
    var active = state.sort === key;
    return el('th', {
      class: (numeric ? 'num ' : '') + (extraClass || ''),
      scope: 'col',
      'aria-sort': active ? (state.dir === -1 ? 'descending' : 'ascending') : 'none',
      on: { click: function () { if (state.sort === key) state.dir = -state.dir; else { state.sort = key; state.dir = key === 'name' ? 1 : -1; } renderTableOnly(); } }
    }, label + (active ? (state.dir === -1 ? '  \u2193' : '  \u2191') : ''));
  }

  function boardTable(rows) {
    if (rows.length === 0) return el('div', { class: 'board-wrap' }, el('div', { class: 'empty', text: 'No protocol matches that search and filter.' }));
    var live = state.tab === 'live';
    // Bars scale against the whole board, not the filtered subset, so a filtered row keeps its true size.
    var max = DATA.rows.reduce(function (a, r) { return Math.max(a, r.implied_value_usd || 0); }, 0) || 1;

    var head = el('thead', {}, el('tr', {},
      headerCell('#', 'rank', true),
      headerCell('Protocol', 'name', false),
      el('th', { scope: 'col' }, 'Category'),
      headerCell('TVL', 'tvl', true),
      live ? headerCell('Market cap', 'mcap', true) : headerCell('7-day', 'growth', true),
      live ? headerCell('mcap / TVL', 'multiple', true) : headerCell('Age', 'age', true),
      live ? el('th', { class: 'num', scope: 'col' }, 'Token') : headerCell('Peer multiple', 'multiple', true),
      live ? el('th', { scope: 'col' }, 'Status') : headerCell('Implied value', 'implied', true)
    ));

    var body = el('tbody');
    rows.forEach(function (r) {
      var growth = el('td', { class: 'num ' + pctClass(r.change_7d) }, fmtPct(r.change_7d));
      var tr = el('tr', {
        tabindex: '0',
        on: {
          click: function () { openDetail(r); },
          keydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(r); } }
        }
      },
        el('td', { class: 'rank' + (r.rank !== null && r.rank <= 3 ? ' top' : ''), text: r.rank === null ? '--' : String(r.rank) }),
        el('td', {},
          el('div', { class: 'pname' }, r.name,
            r.early ? el('span', { class: 'chip early', style: 'margin-left:8px' }, 'below floor') : null),
          el('div', { class: 'psub' }, (r.chains || []).slice(0, 3).join(' \u00b7 ') || 'chain not recorded')
        ),
        el('td', {}, el('span', { class: 'chip' }, r.category || 'No category')),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        growth,
        live
          ? el('td', { class: 'num', text: fmtUsd(r.mcap_usd) })
          : el('td', { class: 'num', text: fmtAge(r.age_days) }),
        live
          ? el('td', { class: 'num', text: fmtX(r.multiple) })
          : el('td', { class: 'num' }, el('span', { class: 'mult' }, el('b', { text: fmtX(r.peer_multiple) }), r.peer_count === null ? '' : '  ' + r.peer_count + (r.peer_count === 1 ? ' peer' : ' peers'))),
        live
          ? el('td', {}, el('span', { class: 'chip live' }, 'trades'))
          : el('td', { class: 'num' },
            el('div', { class: 'value', text: fmtUsd(r.implied_value_usd) }),
            el('div', { class: 'vbar' }, el('i', { style: 'width:' + Math.max(2, Math.round((r.implied_value_usd / max) * 100)) + '%' }))
          )
      );
      body.appendChild(tr);
    });

    return el('div', { class: 'board-wrap' }, el('table', {}, head, body));
  }

  // ---------------------------------------------------------------- detail
  function openDetail(row) {
    state.selected = row;
    if (row && row.slug) history.replaceState(null, '', '#/p/' + encodeURIComponent(row.slug));
    render();
    window.scrollTo(0, 0);
  }

  function closeDetail() {
    state.selected = null;
    history.replaceState(null, '', '#/');
    render();
  }

  function detailView(r) {
    if (r.live) return liveDetail(r);
    var growthSign = r.growth_pct > 0 ? '+' : '';
    var chainList = (r.chains || []).length > 0 ? r.chains.join(', ') : 'not recorded';
    var catKey = r.category || 'No category';
    var catMedian = DATA.category_multiple[catKey];

    var back = el('button', {
      class: 'ghost back', type: 'button',
      on: { click: closeDetail }
    }, '\u2190  Back to the board');

    var head = el('div', { class: 'dhead' },
      el('div', {},
        el('h2', {}, r.name),
        el('div', { class: 'sub' },
          el('b', { text: r.category || 'No category' }), '  \u00b7  ', chainList,
          '  \u00b7  tracked since ', el('b', { text: r.listed_at || 'unknown' }),
          '  \u00b7  ', el('b', { text: fmtAge(r.age_days) }), ' without a token on record')
      ),
      el('div', { style: 'text-align:right' },
        el('span', { class: 'chip live' }, 'records no token'),
        r.early ? el('span', { class: 'chip early', style: 'margin-left:8px' }, 'below the floor') : null,
        el('div', { class: 'rank', style: 'margin-top:10px;text-align:right;white-space:nowrap' }, '#' + r.rank + ' on the board')
      )
    );

    var valueCard = el('div', { class: 'card' },
      el('h3', {}, 'Implied value'),
      el('p', { class: 'hint' }, 'What the protocol would be worth if its record held and it launched a token priced like its peers.'),
      el('div', { class: 'big' }, fmtUsd(r.implied_value_usd), el('small', {}, fmtFull(r.implied_value_usd))),
      el('div', { class: 'calc' },
        el('div', {}, el('span', { class: 'lbl' }, 'TVL', el('em', {}, 'snapshot')), el('span', { class: 'val', text: fmtFull(r.tvl_usd) })),
        el('div', {}, el('span', { class: 'lbl' }, 'Peer multiple', el('em', {}, (r.peer_count || 0) + ((r.peer_count || 0) === 1 ? ' live peer' : ' live peers') + ', shrunk to the universe')),
          el('span', { class: 'val', text: fmtX(r.peer_multiple) })),
        el('div', {}, el('span', { class: 'lbl' }, '7-day growth', el('em', {}, 'clamped to 25%')),
          el('span', { class: 'val', text: growthSign + (r.growth_pct || 0).toFixed(2) + '%  x  ' + r.growth_multiplier.toFixed(3) })),
        el('div', {}, el('span', { class: 'lbl' }, 'Patience', el('em', {}, fmtAge(r.age_days) + ' without a token')),
          el('span', { class: 'val', text: 'x  ' + r.patience_multiplier.toFixed(3) })),
        el('div', {}, el('span', { class: 'lbl' }, 'Implied value'),
          el('span', { class: 'val hi', text: fmtFull(r.implied_value_usd) }))
      )
    );

    var readingCard = el('div', { class: 'card', style: 'margin-top:16px' },
      el('h3', {}, 'Reading this row'),
      el('p', { class: 'hint' }, 'Three things decide the number, and each is a figure the snapshot carries.'),
      el('ul', { class: 'reading' },
        el('li', {}, el('b', {}, 'TVL is the anchor. '), 'Every dollar of the protocol\'s ', fmtUsd(r.tvl_usd),
          ' is priced at ', fmtX(r.peer_multiple), ', the multiple its category\'s live peers trade at.'),
        el('li', {}, el('b', {}, 'Growth is damped. '), 'A seven-day move is clamped to ',
          DATA.model.growth_floor + '% to +' + DATA.model.growth_cap + '% and weighted ' + DATA.model.growth_weight +
          ', so one volatile week cannot make or break the rank.'),
        el('li', {}, el('b', {}, 'Patience pays for time. '), 'A protocol tracked for ', fmtAge(r.age_days),
          ' without a token sits at ', r.patience_multiplier.toFixed(3), ' on a curve that runs from ',
          DATA.model.patience_floor.toFixed(2), ' at day one to ',
          (DATA.model.patience_floor + DATA.model.patience_range).toFixed(2), ' after ' + DATA.model.patience_days + ' days.')
      )
    );

    // What moves the number: the same arithmetic with one input pushed to its edge, so a reader sees
    // how much of the rank rests on TVL, on the week and on age.
    var tvlUp = Math.round(r.implied_value_usd * 1.25);
    var tvlDown = Math.round(r.implied_value_usd * 0.75);
    var growthMax = Math.round(r.implied_value_usd / r.growth_multiplier * (1 + (DATA.model.growth_cap / 100) * DATA.model.growth_weight));
    var patienceMax = Math.round(r.implied_value_usd / r.patience_multiplier * (DATA.model.patience_floor + DATA.model.patience_range));
    var sensCard = el('div', { class: 'card', style: 'margin-top:16px' },
      el('h3', {}, 'What would move it'),
      el('p', { class: 'hint' }, 'One input at a time, the rest held where the snapshot puts them.'),
      el('div', { class: 'calc' },
        el('div', {}, el('span', { class: 'lbl' }, 'TVL up 25%'), el('span', { class: 'val', text: fmtUsd(tvlUp) })),
        el('div', {}, el('span', { class: 'lbl' }, 'TVL down 25%'), el('span', { class: 'val', text: fmtUsd(tvlDown) })),
        el('div', {}, el('span', { class: 'lbl' }, 'A +25% week'), el('span', { class: 'val', text: fmtUsd(growthMax) })),
        el('div', {}, el('span', { class: 'lbl' }, 'Five years without a token'), el('span', { class: 'val', text: fmtUsd(patienceMax) }))
      )
    );

    var kv = el('div', { class: 'kv' },
      el('div', {}, el('div', { class: 'k', text: 'Category' }), el('div', { class: 'v', text: catKey })),
      el('div', {}, el('div', { class: 'k', text: 'Chains' }), el('div', { class: 'v', text: chainList })),
      el('div', {}, el('div', { class: 'k', text: 'Category median' }), el('div', { class: 'v', text: catMedian === undefined ? 'none' : fmtX(catMedian) })),
      el('div', {}, el('div', { class: 'k', text: 'Universe median' }), el('div', { class: 'v', text: fmtX(r.universe_multiple) })),
      el('div', {}, el('div', { class: 'k', text: 'Live peers' }), el('div', { class: 'v', text: String(r.peer_count || 0) })),
      el('div', {}, el('div', { class: 'k', text: '7-day TVL' }), el('div', { class: 'v', text: fmtPct(r.change_7d) })),
      el('div', {}, el('div', { class: 'k', text: 'Token on record' }), el('div', { class: 'v', text: 'none' })),
      el('div', {}, el('div', { class: 'k', text: 'TVL rank input' }), el('div', { class: 'v', text: fmtUsd(r.tvl_usd) }))
    );

    var peerList = (DATA.peers[catKey] || []).map(function (peer) {
      return el('div', { class: 'peerrow' },
        el('span', { class: 'n' }, peer.name),
        el('span', {}, fmtUsd(peer.mcap_usd) + ' cap'),
        el('span', {}, fmtUsd(peer.tvl_usd) + ' TVL'),
        el('span', { class: 'x' }, fmtX(peer.multiple))
      );
    });

    var peerCard = el('div', { class: 'card' },
      el('h3', {}, 'Where the multiple comes from'),
      el('p', { class: 'hint' }, 'Median market cap divided by TVL among the snapshot\'s live protocols in this category, shrunk toward the whole universe by how many peers it has.'),
      kv,
      peerList.length > 0
        ? el('div', { class: 'peerlist' }, el('div', { class: 'k' }, 'The peers around that median'), peerList)
        : null,
      el('p', { class: 'note' },
        'The multiple is a yardstick, not a forecast: ', el('b', { text: catKey }),
        ' has ', String(r.peer_count || 0), (r.peer_count || 0) === 1 ? ' live protocol' : ' live protocols',
        ' in the snapshot with a market cap, and the median of their ratios is ',
        catMedian === undefined ? 'not available, so the universe median carries the row' : fmtX(catMedian),
        '. With a prior weight of ' + DATA.model.peer_prior + ', the row is priced at ', fmtX(r.peer_multiple), '.')
    );

    var plan = el('div', { class: 'card plan', style: 'margin-top:16px' },
      el('h3', {}, 'How to farm it'),
      el('p', { class: 'hint' }, 'Eight steps, each with what it costs and how long it takes. Nothing here is financial advice; it is the routine a points farmer would follow.'),
      el('ol', {}, r.farm_steps.map(function (s, i) {
        return el('li', {},
          el('span', { class: 'no', text: (i + 1 < 10 ? '0' : '') + (i + 1) }),
          el('div', { class: 'txt', text: s.text }),
          el('div', { class: 'tags' },
            el('span', { class: 'tag cost', text: 'cost: ' + s.cost }),
            el('span', { class: 'tag time', text: 'time: ' + s.time })
          )
        );
      }))
    );

    var note = el('p', { class: 'note' },
      'A record with no token is not proof a token does not exist: DefiLlama\'s index may simply not carry one. The implied value is this ',
      'board\'s own claim, built from the snapshot dated ' + DATA.as_of + ', and never a promise that a launch happens or is worth anything. ',
      'Model ' + DATA.model_version + ': peer multiple ' + fmtX(r.peer_multiple) + ', growth weight ' + DATA.model.growth_weight +
      ', patience ' + DATA.model.patience_floor + ' to ' + (DATA.model.patience_floor + DATA.model.patience_range).toFixed(2) +
      ' over ' + DATA.model.patience_days + ' days.'
    );

    return el('section', { class: 'detail' }, back, head,
      el('div', { class: 'dgrid' }, el('div', {}, valueCard, readingCard, sensCard), peerCard),
      plan, note);
  }

  // A protocol that already trades: the market prices it, so the board shows the market's own numbers.
  function liveDetail(r) {
    var back = el('button', {
      class: 'ghost back', type: 'button',
      on: { click: closeDetail }
    }, '\u2190  Back to the board');

    var head = el('div', { class: 'dhead' },
      el('div', {},
        el('h2', {}, r.name),
        el('div', { class: 'sub' },
          el('b', { text: r.category || 'No category' }), '  \u00b7  ',
          (r.chains || []).join(', ') || 'chain not recorded')
      ),
      el('span', { class: 'chip live' }, 'token trades')
    );

    var card = el('div', { class: 'card' },
      el('h3', {}, 'Market values, not the model'),
      el('p', { class: 'hint' }, 'This protocol records a token, so it is a yardstick for the board rather than a row on it.'),
      el('div', { class: 'big' }, fmtUsd(r.mcap_usd), el('small', {}, 'market cap')),
      el('div', { class: 'calc' },
        el('div', {}, el('span', { class: 'lbl' }, 'Market cap'), el('span', { class: 'val', text: fmtFull(r.mcap_usd) })),
        el('div', {}, el('span', { class: 'lbl' }, 'TVL'), el('span', { class: 'val', text: fmtFull(r.tvl_usd) })),
        el('div', {}, el('span', { class: 'lbl' }, 'mcap / TVL'), el('span', { class: 'val hi', text: fmtX(r.multiple) })),
        el('div', {}, el('span', { class: 'lbl' }, '7-day TVL'), el('span', { class: 'val', text: fmtPct(r.change_7d) }))
      )
    );

    var note = el('p', { class: 'note' },
      'Its market cap is one of the ', String(DATA.live_size), ' live records that price the pre-token rows. ',
      'The model never assigns it a value, and it is never ranked against the protocols still to come.'
    );

    return el('section', { class: 'detail' }, back, head, el('div', { class: 'dgrid' }, card), note);
  }

  // ---------------------------------------------------------------- render
  function renderFooter() {
    foot.textContent = '';
    foot.appendChild(el('p', {},
      el('b', {}, 'Method. '),
      'The board splits the snapshot into protocols that record no token and protocols that trade. The live ones give, per category, the median ',
      'market cap divided by TVL; a pre-token protocol is priced at that multiple shrunk toward the universe median by its peer count ',
      '(', DATA.model.peer_prior, ' prior weight), then multiplied by a growth factor (7-day TVL change clamped to ',
      DATA.model.growth_floor, '% to +' + DATA.model.growth_cap + '%, weighted ' + DATA.model.growth_weight + ') and a patience factor (' +
      DATA.model.patience_floor + ' at zero days rising to ' + (DATA.model.patience_floor + DATA.model.patience_range).toFixed(2) +
      ' at ' + DATA.model.patience_days + ' days without a token). Implied value = TVL x peer x growth x patience.'
    ));
    foot.appendChild(el('p', {},
      el('b', {}, 'Coverage. '), DATA.board_size, ' rows: all ', DATA.watchlist_size,
      ' watchlist protocols (at least $50M of TVL, no token recorded, not a wrapped or staked product of one that trades) plus the ',
      DATA.early_size, ' largest pre-token protocols below that floor, because the launch worth finding is often the one the floor misses.'
    ));
    foot.appendChild(el('p', {},
      el('b', {}, 'Caveat. '), 'DefiLlama\'s record is not proof: a protocol here may still have a token its index does not carry. ',
      'No protocol name is special-cased anywhere in the model; the same function scores every row. Snapshot ', DATA.as_of, ', model ', DATA.model_version, '.'
    ));
  }

  function renderTableOnly() {
    var holder = document.getElementById('board-holder');
    if (!holder) return render();
    holder.textContent = '';
    holder.appendChild(boardTable(visibleRows()));
    var count = document.getElementById('count');
    if (count) {
      count.textContent = '';
      count.appendChild(el('b', { text: String(visibleRows().length) }));
      count.appendChild(document.createTextNode(' rows shown'));
    }
    var dir = document.getElementById('dirbtn');
    if (dir) dir.textContent = state.dir === -1 ? 'Desc' : 'Asc';
  }

  function render() {
    renderMeta();
    app.textContent = '';
    if (state.selected) {
      app.appendChild(detailView(state.selected));
    } else {
      app.appendChild(renderHero());
      app.appendChild(controlBar());
      var holder = el('div', { id: 'board-holder' });
      holder.appendChild(boardTable(visibleRows()));
      app.appendChild(holder);
    }
    renderFooter();
  }

  // A hash makes a view linkable: #/p/<slug> opens a protocol, #/f/<text> opens the board filtered.
  (function fromHash() {
    var hash = window.location.hash || '';
    if (hash.indexOf('#/p/') === 0) {
      var slug = decodeURIComponent(hash.slice(4));
      var row = DATA.rows.concat(DATA.live.map(liveAsRow)).filter(function (r) { return r.slug === slug; })[0];
      if (row) { state.selected = row; return; }
    }
    if (hash.indexOf('#/f/') === 0) state.q = decodeURIComponent(hash.slice(4));
    if (hash.indexOf('#/c/') === 0) state.cat = decodeURIComponent(hash.slice(4));
  })();

  render();
})();
