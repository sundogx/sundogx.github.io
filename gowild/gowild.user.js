// ==UserScript==
// @name         GoWild Seat Reader
// @namespace    https://gowild.apps.grok.bot/
// @version      0.3.7
// @description  Reads GoWild fares and seats left from a Frontier flight-select page you already have open, and hands them to the GoWild Finder.
// @match        https://booking.flyfrontier.com/Flight/*
// @grant        GM.info
// @run-at       document-idle
// ==/UserScript==
// This script makes no network requests. It only reads the page that is open in your browser.
// Install or update from the Finder install page (no remote update URL).
(function () {
  'use strict';
  // Userscript managers honor @grant and run this in an isolated world. The bookmarklet
  // build strips metadata, so it still runs in-page and needs a tiny rescan hook.
  var IS_USERSCRIPT = typeof GM !== 'undefined' && GM && typeof GM.info !== 'undefined';
  if (!IS_USERSCRIPT && window.__gowildReader) { window.__gowildReader.rescan(); return; }
  // Only this Finder host may complete the hello handshake and receive results.
  var FINDER_ALLOW = {
    'https://sundogx.github.io': 1,
    'https://gowild.apps.grok.bot': 1
  };
  var finderOrigin = null;
  var finderWin = null;
  var bindToken = null;
  function captureFinder(w) {
    if (!w || w.closed) return false;
    finderWin = w;
    try { if (window.opener) window.opener = null; } catch (e) { }
    return true;
  }
  if (window.opener && !window.opener.closed) captureFinder(window.opener);
  var OID = 'gowild-reader-overlay';
  var TIME = /\b(\d{1,2}):(\d{2})\s?([AP])\.?M\.?/i;
  var GW = /go\s*-?\s*wild/i;
  var MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function validIso(y, mo, day) {
    if (mo < 1 || mo > 12 || day < 1 || day > 31) return null;
    var d = new Date(y, mo - 1, day);
    if (d.getFullYear() !== y || d.getMonth() !== mo - 1 || d.getDate() !== day) return null;
    return y + '-' + pad(mo) + '-' + pad(day);
  }
  function toISODate(s) {
    if (!s) return null;
    s = String(s).trim();
    var m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
    if (m) return validIso(+m[1], +m[2], +m[3]);
    m = /^([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})/.exec(s);
    if (m && MON[m[1].toLowerCase()]) return validIso(+m[3], MON[m[1].toLowerCase()], +m[2]);
    m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(s);
    // Frontier booking URLs use US mm/dd/yyyy.
    if (m) return validIso(+m[3], +m[1], +m[2]);
    return null;
  }
  function fmtTime(v) {
    if (v == null) return null;
    var s = String(v), m = /(\d{1,2}):(\d{2})\s?([AP])\.?M/i.exec(s);
    if (m) return +m[1] + ':' + m[2] + ' ' + m[3].toUpperCase() + 'M';
    m = /(?:T|\s|^)(\d{1,2}):(\d{2})/.exec(s);
    if (!m) return null;
    var h = +m[1];
    return (h % 12 || 12) + ':' + m[2] + ' ' + (h < 12 ? 'AM' : 'PM');
  }
  function fmtDur(v) {
    if (v == null || v === '') return null;
    if (typeof v === 'number' && isFinite(v)) return Math.floor(v / 60) + 'h ' + (v % 60) + 'm';
    var s = String(v), m = /^(\d+):(\d{2})(?::\d{2})?$/.exec(s);
    if (m) return +m[1] + 'h ' + +m[2] + 'm';
    m = /^PT(?:(\d+)H)?(?:(\d+)M)?/i.exec(s);
    if (m) return (+m[1] || 0) + 'h ' + (+m[2] || 0) + 'm';
    return s.slice(0, 20);
  }
  function num(v) {
    if (typeof v === 'number' && isFinite(v)) return v;
    if (typeof v === 'string') { var m = /-?\d[\d,]*(?:\.\d+)?/.exec(v); if (m) return parseFloat(m[0].replace(/,/g, '')); }
    return null;
  }
  // Route and date come from the search URL (o1, d1, dd1). If the site redirected and dropped them, use the values this
  // tab saved before the redirect, then the page's own data, then the page text.
  function params() {
    var q = new URLSearchParams(location.search), g = function (k) { return q.get(k) || q.get(k.toUpperCase()) || ''; };
    var p = { o: g('o1').toUpperCase(), d: g('d1').toUpperCase(), date: toISODate(g('dd1')) };
    var ok = function (x) { return /^[A-Z]{3}$/.test(x.o) && /^[A-Z]{3}$/.test(x.d) && !!x.date; };
    var urlHasRouteBits = !!(g('o1') || g('d1') || g('dd1'));
    if (ok(p)) { try { sessionStorage.setItem('gowild-reader-route', JSON.stringify(p)); } catch (e) { } return p; }
    // Only reuse a saved route when this page has no route query at all (redirect dropped everything).
    if (!urlHasRouteBits) {
      try { var s = JSON.parse(sessionStorage.getItem('gowild-reader-route') || 'null'); if (s && ok(s)) return s; } catch (e) { }
    }
    try {
      jsonSources().forEach(function (src) {
        walkObjs(src, function (o) {
          if (Array.isArray(o)) return;
          for (var k in o) {
            var v = o[k];
            if (typeof v !== 'string') continue;
            if (!/^[A-Z]{3}$/.test(p.o) && /^(origin|originstation|departurestation|from|o1)(code)?$/i.test(k) && /^[A-Z]{3}$/.test(v)) p.o = v;
            if (!/^[A-Z]{3}$/.test(p.d) && /^(destination|destinationstation|arrivalstation|to|d1)(code)?$/i.test(k) && /^[A-Z]{3}$/.test(v)) p.d = v;
            if (!p.date && /^(departuredate|date|dd1|traveldate)$/i.test(k)) p.date = toISODate(v);
          }
        }, 12);
      });
    } catch (e) { }
    if (!/^[A-Z]{3}$/.test(p.o) || !/^[A-Z]{3}$/.test(p.d)) {
      var m = /\b([A-Z]{3})\s*(?:\u2192|->|\u2013|-|to)\s*([A-Z]{3})\b/.exec((document.title || '') + ' ' + ((document.querySelector('h1,h2') || {}).textContent || ''));
      if (m) { p.o = m[1]; p.d = m[2]; }
    }
    return p;
  }

  // ---------- (a) embedded JSON in inline scripts and window globals ----------
  function balanced(t, i) {
    var open = t[i], close = open === '{' ? '}' : ']', depth = 0, inS = false, q = '', n = Math.min(t.length, i + 3e6);
    for (var j = i; j < n; j++) {
      var c = t[j];
      if (inS) { if (c === '\\') j++; else if (c === q) inS = false; continue; }
      // JSON strings only use double quotes; treating ' as a delimiter breaks values with apostrophes.
      if (c === '"') { inS = true; q = c; } else if (c === '{' || c === '[') depth++;
      else if (c === '}' || c === ']') { depth--; if (depth === 0) return c === close ? t.slice(i, j + 1) : null; }
    }
    return null;
  }
  function jsonSources() {
    var out = [];
    Array.prototype.forEach.call(document.querySelectorAll('script:not([src])'), function (s) {
      var t = s.textContent || '';
      if (t.length < 20 || t.length > 5e6) return;
      if (/json/i.test(s.type)) { try { out.push(JSON.parse(t)); } catch (e) { } return; }
      var re = /(?:[=:(,]|^)\s*([{[])/g, m, tries = 0, last = -1;
      while ((m = re.exec(t)) && tries < 300) {
        var at = m.index + m[0].length - 1;
        if (at <= last) continue;
        var chunk = balanced(t, at);
        if (!chunk || chunk.length < 30 || chunk.indexOf('"') < 0) continue;
        tries++;
        try { out.push(JSON.parse(chunk)); last = at + chunk.length; re.lastIndex = last; } catch (e) { }
      }
      var js = /JSON\.parse\(\s*(['"])((?:\\.|(?!\1).)*)\1\s*\)/g;
      while ((m = js.exec(t))) { try { out.push(JSON.parse(JSON.parse('"' + m[2].replace(/\\'/g, "'").replace(/"/g, '\\"') + '"'))); } catch (e) { } }
    });
    Object.keys(window).forEach(function (k) {
      if (!/flight|journe|avail|fare|state|data|initial|__next|nuxt|redux|apollo|booking|search/i.test(k)) return;
      try { var v = window[k]; if (v && typeof v === 'object' && !(v instanceof Node) && v !== window) out.push(v); } catch (e) { }
    });
    return out;
  }
  var DEPK = /^(dep(art(ure)?)?|std|etd|depart(ure)?(date)?time|dep(art(ure)?)?(date)?time(local|utc)?|scheduled?departure.*|departure(date|datetime|time)?(local)?)$/i;
  var ARRK = /^(arr(ival|ive)?|sta|eta|arriv(al|e)(date)?time|arr(ival)?(date)?time(local|utc)?|scheduled?arrival.*|arrival(date|datetime|time)?(local)?)$/i;
  var hasTime = function (v) { return typeof v === 'string' && /\d{1,2}:\d{2}/.test(v); };
  function findKey(o, re) { for (var k in o) if (re.test(k)) return k; return null; }
  function walkObjs(root, fn, maxDepth) {
    var seen = new Set();
    (function go(x, depth, parents) {
      if (!x || typeof x !== 'object' || seen.has(x) || depth > maxDepth) return;
      if (typeof Node !== 'undefined' && x instanceof Node) return;
      seen.add(x);
      if (fn(x, parents) === false) return;
      var ps = parents.concat([x]);
      if (Array.isArray(x)) for (var i = 0; i < x.length && i < 2000; i++) go(x[i], depth + 1, ps);
      else for (var k in x) { var v; try { v = x[k]; } catch (e) { continue; } go(v, depth + 1, ps); }
    })(root, 0, []);
  }
  function flightFromObj(F) {
    var dk = findKey(F, DEPK), ak = findKey(F, ARRK);
    var f = { dep: fmtTime(F[dk]), arr: fmtTime(F[ak]), stops: null, duration: null, flightNos: null, gowild: false, fare: null, seats: null, soldOut: false };
    var sk = findKey(F, /^(stops|numberofstops|stopcount|stopscount|numstops|connections)$/i);
    if (sk != null) f.stops = Array.isArray(F[sk]) ? F[sk].length : num(F[sk]);
    var lk = findKey(F, /^(segments|legs|flights)$/i), segs = lk && Array.isArray(F[lk]) ? F[lk] : null;
    if (f.stops == null && segs && segs.length) f.stops = segs.length - 1;
    var vk = findKey(F, /^(via|viastations?|connectionairports?|connectionstations?|stopovers?|layovers?|stopcities)$/i), via = [];
    var code = function (x) { if (typeof x === 'string') return x.trim(); if (x && typeof x === 'object') { var ck = findKey(x, /^(code|station|stationcode|airport|airportcode|city)$/i); return ck && typeof x[ck] === 'string' ? x[ck].trim() : ''; } return ''; };
    if (vk) (Array.isArray(F[vk]) ? F[vk] : [F[vk]]).forEach(function (x) { var c = code(x); if (c) via.push(c); });
    if (!via.length && segs && segs.length > 1) segs.slice(0, -1).forEach(function (sg) { var ak2 = sg && typeof sg === 'object' && findKey(sg, /^(destination|destinationstation|arrivalstation|arrivalairport|to|arrive|arrivalcode)(code)?$/i); var c = ak2 && code(sg[ak2]); if (c && via.indexOf(c) < 0) via.push(c); });
    f.via = via.length ? via.join(', ') : null;
    f.stdFare = null;
    var duk = findKey(F, /duration|traveltime|flighttime|elapsed/i);
    if (duk) f.duration = fmtDur(F[duk]);
    var nos = [], gw = [];
    walkObjs(F, function (o, parents) {
      for (var k in o) {
        var v = o[k];
        if (/^(flightnumber|flightno|flightnum|flightdesignator|number)$/i.test(k) && (typeof v === 'string' || typeof v === 'number') && /^\s*(F9\s*)?\d{1,4}\s*$/i.test(String(v))) {
          var n = String(v).replace(/\D/g, ''); if (nos.indexOf(n) < 0) nos.push(n);
        }
        if (/^(soldout|issoldout)$/i.test(k) && v === true) f.soldOut = true;
        if (GW.test(k) && v !== false && v != null && v !== 0 && v !== '') gw.push({ o: o, k: k, v: v, parents: parents });
        else if (typeof v === 'string' && GW.test(v) && v.length < 60) gw.push({ o: o, k: k, v: v, parents: parents });
      }
    }, 30);
    if (nos.length) f.flightNos = nos.join(', ');
    var PRICE = /^(price|amount|fare|total|totalprice|fareamount|faretotal|value|basefare|farepricetotal|displayprice)$/i;
    var SEATS = /(seats?(left|remaining|available)|available(seats|count)|seatsavailable|remaining(seats)?|seatcount|gowildfareseatsremaining|availablecount)$/i;
    function pick(o, re, d) {
      var r = null;
      walkObjs(o, function (x) { if (r != null) return false; for (var k in x) if (re.test(k)) { var n = num(x[k]); if (n != null) { r = n; return false; } } }, d);
      return r;
    }
    for (var i = 0; i < gw.length; i++) {
      var g = gw[i];
      f.gowild = true;
      var fare = null, seats = null;
      if (typeof g.v === 'number' && /fare|price|amount/i.test(g.k)) fare = g.v;
      if (fare == null && g.v && typeof g.v === 'object') fare = pick(g.v, PRICE, 3);
      if (fare == null) fare = pick(g.o, PRICE, 2);
      if (g.v && typeof g.v === 'object') seats = pick(g.v, SEATS, 3);
      if (seats == null) seats = pick(g.o, SEATS, 1);
      for (var p = g.parents.length - 1; seats == null && p >= 0 && p >= g.parents.length - 2; p--) { var pk = findKey(g.parents[p], SEATS); if (pk) seats = num(g.parents[p][pk]); }
      if (f.fare == null && fare != null) f.fare = fare;
      if (f.seats == null && seats != null) f.seats = seats;
      if (g.o && (g.o.soldOut === true || g.o.isSoldOut === true || /sold\s*out/i.test(JSON.stringify(g.o).slice(0, 2000)))) f.soldOut = true;
    }
    // regular fare: lowest price found outside the GoWild parts of this flight
    var gwSet = new Set(); gw.forEach(function (g) { gwSet.add(g.o); if (g.v && typeof g.v === 'object') gwSet.add(g.v); });
    walkObjs(F, function (o, parents) {
      if (gwSet.has(o) || parents.some(function (x) { return gwSet.has(x); })) return false;
      if (Array.isArray(o)) return;
      for (var k in o) if (PRICE.test(k)) { var n = num(o[k]); if (n != null && n > 0 && (f.stdFare == null || n < f.stdFare)) f.stdFare = n; }
    }, 30);
    if (f.seats === 0) f.soldOut = true;
    if (f.soldOut) f.gowild = false; // same meaning as the page-text reader: GoWild not bookable
    return f;
  }
  function fromJSON() {
    var flights = [];
    jsonSources().forEach(function (src) {
      walkObjs(src, function (o) {
        if (Array.isArray(o)) return;
        var dk = findKey(o, DEPK), ak = findKey(o, ARRK);
        if (dk && ak && hasTime(o[dk]) && hasTime(o[ak])) { flights.push(flightFromObj(o)); return false; }
      }, 40);
    });
    return flights;
  }

  // ---------- (a2) FlightData = '...' embedded by Frontier's Select page ----------
  function seatsText(v) {
    if (v == null) return null;
    if (typeof v === 'number' && isFinite(v)) return v;
    var m = /(\d+)/.exec(String(v));
    return m ? +m[1] : null;
  }
  function fromFlightData() {
    var html = document.documentElement ? document.documentElement.innerHTML : '';
    var m = /FlightData\s*=\s*'((?:\\'|[^'])*)'/.exec(html) || /FlightData\s*=\s*"((?:\\"|[^"])*)"/.exec(html);
    if (!m) return [];
    var raw = m[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');
    var data;
    try { data = JSON.parse(raw.replace(/\\'/g, "'")); } catch (e) {
      try {
        data = JSON.parse(m[1].replace(/\\'/g, "'").replace(/\\"/g, '"').replace(/\\\\/g, '\\'));
      } catch (e2) { return []; }
    }
    if (!data || !Array.isArray(data.journeys)) return [];
    var flights = [];
    data.journeys.forEach(function (j) {
      (j.flights || []).forEach(function (F) {
        var legs = F.legs || [], first = legs[0] || {}, last = legs[legs.length - 1] || first;
        var seats = seatsText(F.goWildFareSeatsRemaining);
        var enabled = F.isGoWildFareEnabled === true && F.goWildFare != null;
        var soldOut = seats === 0 || /sold\s*out/i.test(String(F.goWildFareSeatsRemaining || ''));
        var nos = legs.map(function (l) {
          var num = l.flightNumber == null || l.flightNumber === '' ? '' : String(l.flightNumber);
          return num ? String(l.carrierCode || 'F9') + num : '';
        }).filter(Boolean).join(' / ');
        var via = (F.stops || []).map(function (s) { return s.station; }).filter(Boolean).join(', ');
        flights.push({
          dep: first.departureDateFormatted || fmtTime(first.departureDate) || null,
          arr: last.arrivalDateFormatted || fmtTime(last.arrivalDate) || null,
          stops: F.stopCount != null ? F.stopCount : (Array.isArray(F.stops) ? F.stops.length : null),
          duration: F.duration || null,
          flightNos: nos || null,
          via: via || null,
          gowild: !!(enabled && !soldOut),
          fare: typeof F.goWildFare === 'number' ? F.goWildFare : null,
          stdFare: typeof F.standardFare === 'number' ? F.standardFare : null,
          seats: seats,
          soldOut: !!(soldOut && enabled)
        });
      });
    });
    return flights;
  }

  // ---------- (b) DOM text fallback ----------
  function times(t) {
    var out = [], m, re = new RegExp(TIME.source, 'gi');
    while ((m = re.exec(String(t || '')))) out.push(m[0]);
    return out;
  }
  function inOverlay(el) { return el.closest && el.closest('#' + OID); }
  function flightCards() {
    var all = document.body ? document.body.querySelectorAll('*') : [], cand = [];
    for (var i = 0; i < all.length; i++) {
      var el = all[i];
      if (/^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|SVG|OPTION|SELECT)$/i.test(el.tagName) || inOverlay(el)) continue;
      var t = el.innerText || el.textContent || '';
      if (t.length > 4000) continue;
      if (times(t).length >= 2 && /\$\s?\d|sold\s*out|unavailable|seats?\s+left|go\s*wild/i.test(t)) cand.push(el);
    }
    // keep innermost elements that hold one flight, then grow each to the largest ancestor that still holds only that flight
    var inner = cand.filter(function (el) { return !cand.some(function (o) { return o !== el && el.contains(o); }); });
    var cards = [];
    inner.forEach(function (el) {
      var n = times(el.innerText || el.textContent).length, c = el;
      while (c.parentElement && c.parentElement !== document.body && !inOverlay(c.parentElement) && times(c.parentElement.innerText || c.parentElement.textContent || '').length === n) c = c.parentElement;
      if (cards.indexOf(c) < 0 && !cards.some(function (x) { return x.contains(c); })) cards.push(c);
    });
    return cards.filter(function (c) { return !cards.some(function (x) { return x !== c && x.contains(c); }); });
  }
  function seatsIn(t) {
    var m = /(\d+)\s+seats?\s+(?:left|remaining|available)/i.exec(t) || /only\s+(\d+)\s+(?:seats?\s+)?left/i.exec(t) || /(\d+)\s+left\s+at/i.exec(t);
    return m ? +m[1] : null;
  }
  function gwBlock(card) {
    // smallest element in the card whose text mentions GoWild and a price, seats or sold out
    var best = null, els = card.querySelectorAll('*');
    for (var i = 0; i < els.length; i++) {
      var t = els[i].innerText || els[i].textContent || '';
      if (GW.test(t) && /\$\s?\d|sold\s*out|unavailable|seats?\s+left|only\s+\d/i.test(t) && (!best || (best.innerText || best.textContent).length > t.length)) best = els[i];
    }
    return best;
  }
  function fromCard(card) {
    var t = (card.innerText || card.textContent || '').replace(/\s+/g, ' ');
    var tm = times(t);
    var f = { dep: fmtTime(tm[0]), arr: fmtTime(tm[1]), stops: null, duration: null, flightNos: null, gowild: false, fare: null, seats: null, soldOut: false };
    var m = /(\d+)\s*stops?\b/i.exec(t);
    if (/non-?\s?stop/i.test(t)) f.stops = 0; else if (m) f.stops = +m[1];
    m = /(\d+)\s*h(?:rs?|ours?)?\s*(\d+)\s*m(?:in(?:utes?)?)?\b/i.exec(t) || /(\d+)\s*h(?:rs?|ours?)?\b/i.exec(t);
    if (m) f.duration = m[1] + 'h ' + (m[2] || 0) + 'm';
    var nos = [], re = /\b(?:flight|F9)\s*(?:#|no\.?|number)?\s*(\d{2,4})\b/gi;
    while ((m = re.exec(t))) if (nos.indexOf(m[1]) < 0) nos.push(m[1]);
    if (nos.length) f.flightNos = nos.join(', ');
    f.via = null; f.stdFare = null;
    m = /\bvia\s+([A-Z]{3}(?:\s*(?:,|&|and)\s*[A-Z]{3})*)\b/.exec(t) || /\b(?:stops?|connect(?:s|ion|ing)?|layover|change planes?)\s+(?:in|at)\s+([A-Z]{3}(?:\s*(?:,|&|and)\s*[A-Z]{3})*)\b/i.exec(t);
    if (m) f.via = m[1].match(/[A-Z]{3}/g).join(', ');
    var b = gwBlock(card), bt = b ? (b.innerText || b.textContent || '').replace(/\s+/g, ' ') : '';
    if (!b) { var gi = t.search(GW); if (gi >= 0) bt = t.slice(gi, gi + 160); }
    if (bt) {
      f.gowild = !/sold\s*out|unavailable|not\s+available/i.test(bt) || /\$\s?\d/.test(bt);
      var p = /\$\s?(\d[\d,]*(?:\.\d{1,2})?)/.exec(bt);
      if (p) f.fare = parseFloat(p[1].replace(/,/g, ''));
      f.seats = seatsIn(bt);
      if (/sold\s*out|unavailable/i.test(bt)) { f.soldOut = true; f.gowild = false; }
    }
    if (f.seats == null && f.gowild) f.seats = seatsIn(t);
    if (f.seats === 0) { f.soldOut = true; f.gowild = false; }
    var rest = bt ? t.split(bt).join(' ') : t, pr = [], pm, pre = /\$\s?(\d[\d,]*(?:\.\d{1,2})?)/g;
    while ((pm = pre.exec(rest))) { var pv = parseFloat(pm[1].replace(/,/g, '')); if (pv > 0) pr.push(pv); }
    if (pr.length) f.stdFare = Math.min.apply(null, pr);
    if (!/\$\s?\d/.test(t) && /sold\s*out|unavailable/i.test(t)) { f.soldOut = true; f.gowild = false; }
    return f;
  }
  function fromDOM() { return flightCards().map(fromCard).filter(function (f) { return f.dep && f.arr; }); }

  // ---------- combine ----------
  function extract() {
    var a = [], b = [];
    var fd = [];
    try { fd = fromFlightData(); } catch (e) { }
    try { a = fromJSON(); } catch (e) { }
    try { b = fromDOM(); } catch (e) { }
    var src = fd.length ? 'FlightData' : a.length ? 'page data' : b.length ? 'page text' : 'none';
    var base = fd.length ? fd : a.length ? a : b;
    if (base.length && b.length && src !== 'page text') base.forEach(function (f) {
      var d = b.filter(function (x) { return x.dep === f.dep && x.arr === f.arr; })[0];
      if (!d) return;
      // Fill gaps from DOM text only; do not let noisy page text flip GoWild availability.
      ['stops', 'duration', 'flightNos', 'fare', 'seats', 'via', 'stdFare'].forEach(function (k) { if (f[k] == null && d[k] != null) f[k] = d[k]; });
      if (d.soldOut || f.seats === 0) { f.soldOut = true; f.gowild = false; }
      src = src + ' + text';
    });
    var seen = {}, flights = base.filter(function (f) { var k = f.dep + '|' + f.arr + '|' + f.flightNos; if (seen[k]) return false; return (seen[k] = true); });
    var p = params();
    return { result: { type: 'gowild-result', v: 1, o: p.o, d: p.d, date: p.date, url: location.href, at: Date.now(), flights: flights }, source: src };
  }

  // ---------- overlay ----------
  var VERSION = '0.3.5';
  function routeOk(r) {
    return !!(r && /^[A-Z]{3}$/.test(r.o) && /^[A-Z]{3}$/.test(r.d) && r.date);
  }
  function copy(text, btn) {
    var done = function (ok) { if (btn) { var o = btn.textContent; btn.textContent = ok ? 'Copied' : 'Copy failed'; setTimeout(function () { btn.textContent = o; }, 1500); } };
    function fallback() {
      var ta = document.createElement('textarea'); ta.value = text; ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
      document.body.appendChild(ta); ta.select(); var ok = false; try { ok = document.execCommand('copy'); } catch (e) { } ta.remove(); done(ok);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(function () { done(true); }, fallback); else fallback();
  }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  var last = null;
  function render(state, info) {
    var box = document.getElementById(OID);
    if (!box) {
      box = document.createElement('div'); box.id = OID;
      box.style.cssText = 'position:fixed;right:12px;bottom:12px;z-index:2147483647;width:340px;max-width:calc(100vw - 24px);max-height:60vh;overflow:auto;box-sizing:border-box;background:#fff;color:#1a1a1a;border:1px solid #e2e6e4;border-radius:14px;box-shadow:0 10px 30px rgba(0,0,0,.18),0 2px 6px rgba(0,0,0,.08);font:13px/1.45 system-ui,-apple-system,Segoe UI,sans-serif;padding:12px 14px;text-align:left';
      document.body.appendChild(box);
      box.addEventListener('click', function (e) {
        var a = e.target.getAttribute && e.target.getAttribute('data-a');
        if (a === 'x') box.remove();
        else if (a === 'copy' && last) copy(JSON.stringify(last), e.target);
        else if (a === 'rescan') start();
      });
      box.addEventListener('change', function (e) {
        if (e.target.getAttribute && e.target.getAttribute('data-a') === 'autoclose') { setAutoClose(e.target.checked); if (e.target.checked && lastSent) closeSoon(); else cancelClose(); }
      });
    }
    var b = 'style="font:inherit;font-size:12px;font-weight:600;padding:5px 10px;margin:8px 6px 0 0;border:1px solid #d6ddd9;border-radius:999px;background:#f3f5f4;color:#3a56d4;cursor:pointer"';
    var badge = function (txt, bg, fg) { return '<span style="display:inline-block;padding:1px 8px;border-radius:999px;font-size:12px;font-weight:600;white-space:nowrap;background:' + bg + ';color:' + fg + '">' + txt + '</span>'; };
    var h = '<div style="display:flex;justify-content:space-between;gap:8px;align-items:center;margin-bottom:2px"><span style="font-weight:700;font-size:14px"><span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:#3a56d4;margin-right:6px;vertical-align:1px"></span>GoWild seats</span><button data-a="x" aria-label="Close" style="border:0;background:none;font-size:20px;line-height:1;cursor:pointer;color:#888;padding:0 2px">&times;</button></div>';
    if (state === 'wait') h += '<div style="color:#666">Waiting for flights&hellip;</div>';
    else {
      var r = info.result, gw = r.flights.filter(function (f) { return f.gowild && !f.soldOut; });
      h += '<div style="color:#666;font-size:12px">' + esc(r.o + ' \u2192 ' + r.d + '  ' + (r.date || '')) + ' &middot; ' + r.flights.length + ' flights &middot; ' + gw.length + ' GoWild</div>';
      if (!r.flights.length) h += '<div style="margin-top:6px">No flights found on this page. Use Re-scan after the results finish loading, or Copy results and paste into the Finder.</div>';
      else h += '<table style="border-collapse:collapse;margin-top:6px;width:100%">' + r.flights.map(function (f) {
        var ok = f.gowild && !f.soldOut, s;
        if (f.soldOut) s = badge('sold out', '#ececec', '#777');
        else if (!f.gowild) s = badge('no GoWild', '#ececec', '#777');
        else if (f.seats == null) s = badge('GoWild', '#e3f1e8', '#1f6f43');
        else if (f.seats <= 0) s = badge('0 left', '#ececec', '#777');
        else if (f.seats < 4) s = badge(f.seats + ' left', '#fdf0d5', '#8a5a00');
        else s = badge(f.seats + ' left', '#e3f1e8', '#1f6f43');
        var fare = (ok && f.fare != null ? '<span style="color:#1f6f43;font-size:12px;font-weight:600;margin-right:4px" title="GoWild fare">GW $' + esc(f.fare) + '</span>' : '') + (f.stdFare != null ? '<span style="color:#888;font-size:12px;margin-right:6px" title="Regular fare">std $' + esc(f.stdFare) + '</span>' : '');
        var stopN = (typeof f.stops === 'number' && isFinite(f.stops)) ? f.stops : null;
        var stops = (stopN === 0 ? 'nonstop' : stopN != null ? esc(String(stopN)) + ' stop' + (stopN > 1 ? 's' : '') : '') + (f.via ? (stopN == null ? '' : ' ') + 'via ' + esc(f.via) : '');
        return '<tr style="border-top:1px solid #eef0ef;' + (ok ? '' : 'color:#999') + '"><td style="padding:5px 6px 5px 0;white-space:nowrap;font-variant-numeric:tabular-nums">' + esc((f.dep || '?') + ' \u2013 ' + (f.arr || '?')) + '</td><td style="padding:5px 6px 5px 0;font-size:12px;color:#777">' + stops + '</td><td style="padding:5px 0;text-align:right;white-space:nowrap">' + fare + s + '</td></tr>';
      }).join('') + '</table>';
      if (!routeOk(r)) h += '<div style="color:#8a5a00;font-size:12px;margin-top:6px">Route or date not found on this page, so the Finder will not accept these results. Open the search from the Finder.</div>';
      h += '<div style="color:#666;font-size:12px;margin-top:6px">' + (info.sent ? '&#10003; Sent to GoWild Finder.' : (info.posted && !routeOk(r) ? 'Posted, but Finder needs a valid route/date from the Finder search.' : 'Finder tab not linked: copy results and paste them into the Finder.')) + ' <span style="color:#aaa">(' + esc(info.source) + ')</span></div>';
      h += '<div><button data-a="copy" ' + b.replace('background:#f3f5f4;color:#3a56d4', 'background:#3a56d4;color:#fff;border-color:#3a56d4') + '>Copy results</button><button data-a="rescan" ' + b + '>Re-scan</button></div>';
      h += '<label style="display:flex;align-items:center;gap:6px;margin-top:8px;font-size:12px;color:#555;cursor:pointer"><input type="checkbox" data-a="autoclose"' + (getAutoClose() ? ' checked' : '') + '> Auto-close tab after sending' + (info.sent && getAutoClose() ? ' <span style="color:#aaa">(closing&hellip;)</span>' : '') + '</label>';
    }
    box.innerHTML = h;
  }
  var ACK = 'gowild-reader-autoclose', lastSent = false, closeT = null;
  function getAutoClose() { try { return localStorage.getItem(ACK) === '1'; } catch (e) { return false; } }
  function setAutoClose(on) { try { if (on) localStorage.setItem(ACK, '1'); else localStorage.removeItem(ACK); } catch (e) { } }
  function cancelClose() { clearTimeout(closeT); closeT = null; }
  function closeSoon() { cancelClose(); closeT = setTimeout(function () { if (getAutoClose() && lastSent) window.close(); }, 1500); }
  function tokenOk(t) {
    return typeof t === 'string' && t.length >= 16 && t.length <= 128 && /^[0-9a-f]+$/i.test(t);
  }
  function pingFinder() {
    var w = finderWin;
    if (!w || w.closed || !bindToken) return;
    var origins = Object.keys(FINDER_ALLOW);
    for (var i = 0; i < origins.length; i++) {
      try { w.postMessage({ type: 'gowild-hello', v: 1, token: bindToken }, origins[i]); } catch (e) { }
    }
  }
  function send(result) {
    var w = finderWin;
    if (!w || w.closed || !finderOrigin || !bindToken) return false;
    try {
      var payload = {};
      for (var k in result) if (Object.prototype.hasOwnProperty.call(result, k)) payload[k] = result[k];
      payload.token = bindToken;
      w.postMessage(payload, finderOrigin);
      return true;
    } catch (e) { return false; }
  }
  var scanning = false, lastPosted = false;
  function deliver(result, source) {
    if (scanning) return false;
    var posted = send(result);
    var accepted = posted && routeOk(result);
    lastPosted = posted;
    lastSent = accepted;
    render('done', { result: result, source: source || 'none', posted: posted, sent: accepted });
    if (accepted && getAutoClose()) closeSoon(); else cancelClose();
    return accepted;
  }
  function onFinderLinked(origin) {
    finderOrigin = origin;
    if (scanning || !last || lastSent || lastPosted) return;
    deliver(last, lastSource);
  }
  window.addEventListener('message', function (e) {
    if (!e.data || e.data.v !== 1 || !FINDER_ALLOW[e.origin]) return;
    if (e.data.type === 'gowild-bind') {
      if (!tokenOk(e.data.token) || !captureFinder(e.source)) return;
      bindToken = e.data.token;
      onFinderLinked(e.origin);
      return;
    }
    if (e.data.type !== 'gowild-hello-ack') return;
    if (!finderWin || e.source !== finderWin || !bindToken || e.data.token !== bindToken) return;
    onFinderLinked(e.origin);
  });
  var obs = null, timer = null, deadline = 0, prevKey = '', sendRetry = null, lastSource = 'none', pingN = 0;
  function finish() {
    scanning = false;
    if (obs) { obs.disconnect(); obs = null; }
    clearTimeout(timer);
    clearTimeout(sendRetry);
    var info = extract();
    last = info.result;
    lastSource = info.source || 'none';
    if (deliver(last, lastSource)) return;
    if (lastPosted || !finderWin || finderWin.closed) return;
    pingFinder();
    pingN = 0;
    (function retry() {
      pingN++;
      sendRetry = setTimeout(function () {
        if (!last || lastSent || lastPosted || scanning) return;
        if (deliver(last, lastSource)) return;
        if (lastPosted) return;
        if (pingN < 6) { pingFinder(); retry(); }
      }, 400);
    })();
  }
  function check() {
    var info = extract(), key = JSON.stringify(info.result.flights);
    if (info.result.flights.length && key === prevKey) return finish();
    prevKey = key;
    if (Date.now() > deadline) return finish();
    clearTimeout(timer); timer = setTimeout(check, 1200);
  }
  function start() {
    if (obs) obs.disconnect();
    clearTimeout(sendRetry);
    scanning = true;
    cancelClose();
    last = null; lastSent = false; lastPosted = false; finderOrigin = null; lastSource = 'none'; pingN = 0;
    prevKey = ''; deadline = Date.now() + 30000;
    pingFinder();
    render('wait');
    obs = new MutationObserver(function () { clearTimeout(timer); timer = setTimeout(check, 700); });
    obs.observe(document.body, { childList: true, subtree: true, characterData: true });
    timer = setTimeout(check, 300);
  }
  // Bookmarklet only: small in-page hook so a second click re-scans. Userscript stays sandboxed.
  if (!IS_USERSCRIPT) window.__gowildReader = { rescan: start };
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
})();
