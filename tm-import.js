/*!
 * TM-Import 1.1  |  lokalny parser tekstu skopiowanego z Transfermarkt i podobnych serwisów.
 * Działa w całości w przeglądarce (lub w Node), bez AI i bez połączenia z internetem.
 *
 * TMImport.parse(text, ctx) -> { fn, ln, birth, pos, nats, clubs, nt, val, league, lc, warnings, stats }
 * TMImport.parseSquad(text, ctx) -> [{ fn, ln, birth, pos, nats, val }]   (import całej kadry klubu z jednej tabeli)
 *
 * ctx (wszystko opcjonalne):
 *   countries  : [[nazwa, kod], ...]       nazwy krajów w dowolnych językach (kody ISO-2, ENG/SCT/WLS/NIR)
 *   clubCountry: (nazwaKlubu) => kod|''    "pamięć" kraju klubu (uczy się z bazy)
 *   leagueOf   : (nazwaKlubu) => {league, lc}|null
 */
(function (root) {
  'use strict';

  const strip = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ł/g, 'l').replace(/Ł/g, 'L');
  const norm = s => strip(s).toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();

  const ALIASES = {
    'stany zjednoczone': 'US', 'united states': 'US', 'usa': 'US', 'korea poludniowa': 'KR', 'south korea': 'KR', 'korea south': 'KR',
    'korea polnocna': 'KP', 'north korea': 'KP', 'turkiye': 'TR', 'turkey': 'TR', 'turcja': 'TR', 'czech republic': 'CZ', 'czechy': 'CZ',
    'ivory coast': 'CI', 'cote d ivoire': 'CI', 'wybrzeze kosci sloniowej': 'CI', 'holland': 'NL', 'netherlands': 'NL', 'holandia': 'NL',
    'dr congo': 'CD', 'dr konga': 'CD', 'bosnia herzegovina': 'BA', 'bosnia and herzegovina': 'BA', 'bosnia i hercegowina': 'BA',
    'north macedonia': 'MK', 'macedonia polnocna': 'MK', 'england': 'ENG', 'anglia': 'ENG', 'szkocja': 'SCT', 'scotland': 'SCT',
    'walia': 'WLS', 'wales': 'WLS', 'irlandia polnocna': 'NIR', 'northern ireland': 'NIR', 'republic of ireland': 'IE', 'irlandia': 'IE',
    'polen': 'PL', 'deutschland': 'DE', 'frankreich': 'FR', 'italien': 'IT', 'spanien': 'ES', 'marokko': 'MA', 'poland': 'PL', 'germany': 'DE',
    'italy': 'IT', 'france': 'FR', 'spain': 'ES', 'morocco': 'MA', 'ukraine': 'UA', 'ukraina': 'UA', 'cape verde': 'CV', 'kap verde': 'CV'
  };

  const MONTHS = {
    jan: 1, january: 1, sty: 1, stycznia: 1, januar: 1, feb: 2, february: 2, lut: 2, lutego: 2, februar: 2, mar: 3, march: 3, marca: 3, mrz: 3, marz: 3,
    apr: 4, april: 4, kwi: 4, kwietnia: 4, may: 5, maj: 5, maja: 5, mai: 5, jun: 6, june: 6, cze: 6, czerwca: 6, juni: 6,
    jul: 7, july: 7, lip: 7, lipca: 7, juli: 7, aug: 8, august: 8, sie: 8, sierpnia: 8, sep: 9, sept: 9, september: 9, wrz: 9, wrzesnia: 9,
    oct: 10, october: 10, paz: 10, pazdziernika: 10, okt: 10, oktober: 10, nov: 11, november: 11, lis: 11, listopada: 11,
    dec: 12, december: 12, gru: 12, grudnia: 12, dez: 12, dezember: 12
  };

  const pad = n => (n < 10 ? '0' : '') + n;
  function iso(y, m, d) {
    y = +y; m = +m; d = +d;
    if (y < 1960 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return '';
    return y + '-' + pad(m) + '-' + pad(d);
  }
  function parseDate(s) {
    s = String(s || '').trim();
    let m = s.match(/(\d{1,2})[.\/-](\d{1,2})[.\/-](\d{4})/);
    if (m) return iso(m[3], m[2], m[1]);
    m = s.match(/(\d{4})-(\d{2})-(\d{2})/);
    if (m) return iso(m[1], m[2], m[3]);
    m = strip(s).toLowerCase().match(/([a-z]+)\.?\s+(\d{1,2}),?\s+(\d{4})/);
    if (m && MONTHS[m[1]]) return iso(m[3], MONTHS[m[1]], m[2]);
    m = strip(s).toLowerCase().match(/(\d{1,2})\.?\s+([a-z]+)\.?,?\s+(\d{4})/);
    if (m && MONTHS[m[2]]) return iso(m[3], MONTHS[m[2]], m[1]);
    return '';
  }
  const isDateTok = t => /^(\d{1,2}[.\/-]\d{1,2}[.\/-]\d{4}|\d{4}-\d{2}-\d{2})$/.test(t) || (!!parseDate(t) && /^[A-Za-zÀ-ž.]+\s+\d{1,2},?\s+\d{4}$/.test(t));

  const LABELS = /^(pozycja|position|spielposition|wzrost|height|gr[oö][sß]e|noga|foot|fu[sß]|agent|berater|obywatelstwo|citizenship|nationalit|data urodzenia|date of birth|geburtsdatum|miejsce urodzenia|place of birth|geburtsort|aktualny klub|current club|aktueller verein|w klubie od|joined|im verein seit|umowa do|contract expires|vertrag bis|warto[sś][cć] rynkowa|market value|marktwert|ostatnia aktualizacja|dostawca|outfitter|ausr[uü]ster|wiek|age|alter|numer|imi[eę] i nazwisko|full name|name in home country|kraj urodzenia|country of birth|social|reprezentant|current international|aktueller nationalspieler|dru[zż]yna|stats|statystyki|historia|transfery)\b/i;

  function tokens(text) {
    return String(text || '').replace(/\r/g, '').replace(/\u00a0/g, ' ').split('\n')
      .flatMap(l => l.split(/\t+/)).map(s => s.replace(/\s+/g, ' ').trim()).filter(Boolean);
  }

  function field(tk, labelRe, maxTok) {
    const re = new RegExp('^(?:' + labelRe + ')\\s*(?:\\/\\s*[A-Za-zÀ-ž]+)?\\s*:?\\s*(.*)$', 'i');
    for (let i = 0; i < tk.length; i++) {
      const m = tk[i].match(re);
      if (!m) continue;
      const hasColon = /:/.test(tk[i]) || m[1] === '' || tk[i].length < 40;
      if (!hasColon) continue;
      const out = [];
      if (m[1]) out.push(m[1]);
      for (let j = i + 1; j < tk.length && out.length < (maxTok || 1) + (m[1] ? 0 : 0) && j < i + 12; j++) {
        if (/:\s*$/.test(tk[j]) || LABELS.test(tk[j])) break;
        out.push(tk[j]);
        if ((maxTok || 1) === 1) break;
      }
      if (out.length) return out.join(' ');
    }
    return '';
  }

  function mapPos(s) {
    const t = strip(s).toLowerCase();
    if (/bramkarz|goalkeeper|torwart|keeper/.test(t)) return 'Bramkarz';
    if (/obro|defen|abwehr|\bback\b|stoper|centre-back|center-back/.test(t)) return 'Obrońca';
    if (/pomoc|midfield|mittelfeld|defensive mid|attacking mid/.test(t)) return 'Pomocnik';
    if (/atak|napast|forward|striker|sturm|skrzyd|winger|angriff|fl[uü]gel|attack/.test(t)) return 'Napastnik';
    return '';
  }

  function buildCountryIndex(list) {
    const idx = {};
    Object.keys(ALIASES).forEach(k => { idx[k] = ALIASES[k]; });
    (list || []).forEach(([n, c]) => { const k = norm(n); if (k) idx[k] = c; });
    return idx;
  }
  function scanCountries(text, idx) {
    const w = norm(text).split(' ').filter(Boolean), out = [];
    for (let i = 0; i < w.length;) {
      let hit = 0;
      for (let len = Math.min(5, w.length - i); len >= 1; len--) {
        const k = w.slice(i, i + len).join(' ');
        if (idx[k]) { if (!out.includes(idx[k])) out.push(idx[k]); hit = len; break; }
      }
      i += hit || 1;
    }
    return out;
  }

  const NOCLUB = /^(free agent|wolny zawodnik|unattached|bez klubu|without club|vereinslos|zako[nń]czenie kariery|career break|retired|zakonczenie kariery|pause|przerwa|unknown|nieznany|kontuzja)$/i;
  const MONEY = /(€|\$|£|\bmln\b|\btys\b|\bmio\b|\btsd\b|\bm\b$|\bk\b$|bez op[łl]aty|free transfer|abl[oö]sefrei|^\?$|^-$|^\u2013$|^\u2014$|^\d+([.,]\d+)?$|bezp[łl]atnie)/i;
  const FEEWORD = /(wypo[żz]yczen|\bwyp\.|loan|leih|koniec|end of|powr[oó]t|transfer|op[łl]ata|fee|ablose|ablöse)/i;
  const LOANRE = /(wypo[żz]yczen|\bwyp\.|\bloan\b|leih)/i;
  const ENDLOAN = /(koniec wypo[żz]yczenia|end of loan|leihende|loan return|powr[oó]t z wypo)/i;

  function parseTransfers(tk) {
    const rows = [];
    for (let i = 0; i < tk.length; i++) {
      if (!isDateTok(tk[i])) continue;
      const prev = tk[i - 1] || '';
      if (/:\s*$/.test(prev) || /(urodzenia|birth|geburts|umowa|contract|vertrag|joined|w klubie|im verein)/i.test(prev)) continue;
      const T = [];
      for (let j = i + 1; j < tk.length && T.length < 14; j++) {
        if (isDateTok(tk[j]) || /^\d{2}\/\d{2}$/.test(tk[j])) break;
        if (/:\s*$/.test(tk[j]) && j > i + 1) break;
        T.push(tk[j]);
      }
      const clubs = [], rest = [];
      T.forEach(t => {
        if (clubs.length < 2 && !MONEY.test(t) && !FEEWORD.test(t) && t.length <= 60 && !/:\s*$/.test(t)) clubs.push(t);
        else rest.push(t);
      });
      if (clubs.length < 2) continue;
      const fee = rest.join(' ');
      rows.push({ date: parseDate(tk[i]), from: clubs[0], to: clubs[1], loan: LOANRE.test(fee) && !ENDLOAN.test(fee), end: ENDLOAN.test(fee) });
    }
    const seen = new Set();
    return rows.filter(r => r.date).filter(r => { const k = r.date + r.from + r.to; if (seen.has(k)) return false; seen.add(k); return true; })
      .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  }

  function stintsFrom(rows) {
    const st = [];
    let open = null;
    rows.forEach(r => {
      const y = r.date.slice(0, 4);
      if (!NOCLUB.test(r.from)) {
        if (!open) { open = { club: r.from, from: '', to: y, loan: false }; st.push(open); }
        else if (norm(open.club) === norm(r.from)) open.to = y;
        else open.to = y;
        if (r.end) open.loan = true;
      } else if (open) open.to = y;
      open = null;
      if (!NOCLUB.test(r.to)) { open = { club: r.to, from: y, to: '', loan: r.loan }; st.push(open); }
    });
    return st;
  }

  // Fallback dla Wikipedii, Soccerway itp.: "2019-2021  Legia Warszawa  25 (3)"
  function parseCareerTable(tk) {
    const st = [];
    for (let i = 0; i < tk.length; i++) {
      const m = tk[i].match(/^(\d{4})\s*[-–]\s*(\d{4}|obecnie|present|teraz|now)?\s*(.*)$/i);
      if (!m) continue;
      let club = m[3].trim();
      if (!club) { const n = tk[i + 1]; if (n && !/^\d/.test(n)) club = n; }
      club = club.replace(/\s+\d+\s*\(\d+\)\s*$/, '').replace(/\s+\d+\s*$/, '').trim();
      if (!club || club.length > 60) continue;
      const loan = /\((on )?loan\)|\(wyp\.?\)|\(wypo[żz]yczony\)/i.test(club);
      club = club.replace(/\s*\((on )?loan\)|\s*\(wyp\.?\)|\s*\(wypo[żz]yczony\)/ig, '').trim();
      st.push({ club, from: m[1], to: /^\d{4}$/.test(m[2] || '') ? m[2] : '', loan });
    }
    return st;
  }

  function parseNT(tk, idx) {
    const start = tk.findIndex(t => /(kariera reprezentacyjna|national team career|nationalmannschaftskarriere|national team|reprezentacja|nationalmannschaft)/i.test(t) && t.length < 60 && !/:\s*$/.test(t));
    if (start < 0) return [];
    const out = [];
    for (let i = start + 1; i < Math.min(tk.length, start + 80); i++) {
      const t = tk[i];
      if (/^(statystyki|stats|transfery|transfers|historia|kontuzje|injur|osi[aą]gni[eę]cia|achievements|dane|data)/i.test(t) && out.length) break;
      let m = t.match(/^(.*?)\s+(\d+|-)\s+(\d+|-)$/);
      let name = t, caps, goals;
      if (m && scanCountries(m[1], idx).length) { name = m[1]; caps = m[2]; goals = m[3]; }
      else {
        const cs = scanCountries(t, idx);
        if (!cs.length || t.length > 40 || /\d{2}[.\/]\d{2}/.test(t)) continue;
        const nums = [];
        for (let j = i + 1; j < Math.min(tk.length, i + 6); j++) { if (isDateTok(tk[j])) continue; if (/^(\d+|-)$/.test(tk[j])) nums.push(tk[j]); else if (nums.length) break; }
        if (nums.length < 2) continue;
        caps = nums[0]; goals = nums[1];
      }
      const cs2 = scanCountries(name, idx);
      if (!cs2.length) continue;
      const lv = name.match(/\bU\s?-?(\d{2})\b/i);
      const lvl = lv ? 'U' + lv[1] : (/olimp|olympic/i.test(name) ? 'U23' : 'A');
      const key = cs2[0] + lvl;
      if (out.some(o => o.c + o.lvl === key)) continue;
      out.push({ c: cs2[0], lvl, caps: caps === '-' ? 0 : +caps, goals: goals === '-' ? 0 : +goals });
    }
    return out;
  }

  const YOUTH = /\b(u ?\d{2}|ii|iii|b|youth|jugend|juniors?|primavera|reserves?|academy|akademia|mlodziezowa|sub ?\d{2}|olimpijska|team)\b/g;
  const clubKey = s => norm(s).replace(YOUTH, ' ').replace(/\b(fc|cf|sc|ac|as|sk|kf|fk|bk|if|sv|afc|ssc|ca|cd|cs)\b/g, ' ').replace(/\s+/g, ' ').trim();


  function parseMoney(t) {
    t = String(t || '');
    const m = t.match(/([\d][\d.,\s]*)\s*(mln|mio|m\b|tys|tsd|k\b)/i);
    if (!m) return 0;
    let n = m[1].replace(/\s/g, '');
    if (n.indexOf(',') > -1 && n.indexOf('.') > -1) n = n.replace(/\./g, '').replace(',', '.'); else n = n.replace(',', '.');
    const v = parseFloat(n);
    if (isNaN(v)) return 0;
    return Math.round(v * (/^(mln|mio|m)/i.test(m[2]) ? 1e6 : 1e3));
  }
  const POSWORD = /^(bramkarz|obro|pomocnik|napastnik|atak|goalkeeper|defen|midfield|forward|striker|winger|skrzyd|prawy|lewy|srodkowy|defensywny|ofensywny|centre|central|left|right|attacking|defensive|torwart|abwehr|mittelfeld|sturm)/i;
  const isNameLike = t => /^[A-ZÀ-ŽŁŚŻŹĆŃ][\p{L}'’.-]+(\s+[\p{L}'’.-]+){0,4}$/u.test(t) && t.length <= 45 && !POSWORD.test(strip(t));

  function parseSquad(text, ctx) {
    ctx = ctx || {};
    const tk = tokens(text), idx = buildCountryIndex(ctx.countries), rows = [], seen = new Set();
    for (let i = 0; i < tk.length; i++) {
      const m = tk[i].match(/^(\d{1,2}[.\/-]\d{1,2}[.\/-]\d{4})(?:\s*\(\d+\))?$/);
      if (!m) continue;
      let pos = '', name = '';
      for (let j = i - 1; j >= 0 && i - j <= 6; j--) {
        const t = tk[j];
        if (POSWORD.test(strip(t)) && t.length < 40) { if (!pos) pos = mapPos(t); continue; }
        if (/^#?\d{1,2}$/.test(t) || /^(kapitan|captain)$/i.test(t)) continue;
        if (isNameLike(t)) { name = t; }
        break;
      }
      if (!name) continue;
      const nats = []; let val = 0;
      for (let k = i + 1; k < Math.min(tk.length, i + 9); k++) {
        const t = tk[k];
        if (/^[-?]$/.test(t)) continue;
        const v = parseMoney(t);
        if (v || /[€$£]/.test(t)) { val = v; break; }
        if (/^#?\d{1,2}$/.test(t) || /^(\d{1,2}[.\/-]\d{1,2}[.\/-]\d{4})/.test(t)) break;
        const cs = scanCountries(t, idx);
        if (cs.length && t.length < 45) { cs.forEach(c => { if (!nats.includes(c)) nats.push(c); }); continue; }
        if (isNameLike(t) || POSWORD.test(strip(t))) break;
      }
      const parts = name.replace(/^#\s*\d+\s*/, '').split(/\s+/);
      const birth = parseDate(m[1]);
      const key = norm(name) + birth;
      if (seen.has(key)) continue;
      seen.add(key);
      rows.push({ fn: parts[0], ln: parts.slice(1).join(' '), birth, pos, nats, val });
    }
    return rows;
  }

  function parse(text, ctx) {
    ctx = ctx || {};
    const tk = tokens(text), idx = buildCountryIndex(ctx.countries), warnings = [];
    const res = { fn: '', ln: '', birth: '', pos: '', val: 0, nats: [], clubs: [], nt: [], league: '', lc: '', warnings, stats: {} };
    if (!tk.length) { warnings.push('Brak tekstu do analizy.'); return res; }

    // imię i nazwisko
    let name = field(tk, 'imi[eę] i nazwisko|full name|name in home country|vollst[aä]ndiger name', 1);
    if (!name) {
      for (let i = 0; i < Math.min(tk.length, 25); i++) {
        const t = tk[i].replace(/^#\s*\d+\s*/, '').trim();
        if (/^[A-ZÀ-ŽŁŚŻŹĆŃ][\p{L}'’.-]+(\s+[\p{L}'’.-]+){1,3}$/u.test(t) && !LABELS.test(t) && !/transfermarkt|google|cookie|menu|wartość|market|profil|szukaj|search/i.test(t) && t.length <= 40) { name = t; break; }
      }
    }
    name = name.replace(/^#\s*\d+\s*/, '').replace(/\s*\(.*\)\s*$/, '').trim();
    if (name) { const p = name.split(/\s+/); res.fn = p[0]; res.ln = p.slice(1).join(' '); }
    else warnings.push('Nie znaleziono imienia i nazwiska.');

    // data urodzenia
    const bs = field(tk, 'data urodzenia|date of birth|geburtsdatum|born|urodzony', 2);
    res.birth = parseDate(bs);
    if (!res.birth) warnings.push('Nie znaleziono daty urodzenia.');

    // wartość rynkowa
    res.val = parseMoney(field(tk, 'warto[sś][cć] rynkowa|market value|marktwert', 3));

    // pozycja
    res.pos = mapPos(field(tk, 'pozycja|position|spielposition|main position', 2));
    if (!res.pos) warnings.push('Nie rozpoznano pozycji.');

    // obywatelstwa
    const cz = field(tk, 'obywatelstwo|citizenship|nationality|nationalit[aä]t', 8);
    res.nats = scanCountries(cz, idx).filter(c => c !== 'PL');
    res.hasPL = scanCountries(cz, idx).includes('PL');
    if (!cz) warnings.push('Nie znaleziono obywatelstw.');

    // historia klubowa
    const rows = parseTransfers(tk);
    let stints = stintsFrom(rows);
    if (!stints.length) stints = parseCareerTable(tk);
    if (!stints.length) {
      const cur = field(tk, 'aktualny klub|current club|aktueller verein|klub', 1);
      if (cur) stints = [{ club: cur, from: '', to: '', loan: false }];
      warnings.push(cur ? 'Brak tabeli transferów. Dodano tylko aktualny klub.' : 'Nie znaleziono historii transferów.');
    }
    const cc = ctx.clubCountry || (() => '');
    let unknown = 0;
    res.clubs = stints.map(s => ({ club: s.club, cc: cc(s.club) || '', from: s.from, to: s.to, loan: !!s.loan }));
    res.clubs.forEach((c, i) => {
      if (c.cc) return;
      const a = res.clubs[i - 1], b = res.clubs[i + 1];
      if (a && b && a.cc && a.cc === b.cc) { c.cc = a.cc; c.guess = true; }
      else unknown++;
    });
    if (res.clubs.some(c => c.guess)) warnings.push('Kraj części klubów został zgadnięty na podstawie sąsiednich klubów. Sprawdź go.');
    if (unknown) warnings.push('Nie znam kraju dla ' + unknown + ' klub' + (unknown === 1 ? 'u' : unknown < 5 ? 'ów' : 'ów') + '. Uzupełnij ręcznie, system zapamięta wybór.');

    // reprezentacje
    res.nt = parseNT(tk, idx);

    // liga na podstawie aktualnego klubu (pamięć bazy)
    const last = res.clubs[res.clubs.length - 1];
    if (last && ctx.leagueOf) { const L = ctx.leagueOf(last.club); if (L) { res.league = L.league || ''; res.lc = L.lc || ''; } }

    res.stats = { transfers: rows.length, clubs: res.clubs.length, nt: res.nt.length, nats: res.nats.length };
    return res;
  }

  const api = { parse, parseSquad, parseMoney, clubKey, norm, version: '1.1' };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.TMImport = api;
})(typeof window !== 'undefined' ? window : this);
