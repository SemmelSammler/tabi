/* Tabi – Reise-App. Reisedaten (Plan, Hotels, Flüge …) kommen NICHT aus dem Code, sondern werden einmal als Datei
   geladen und danach verschlüsselt zwischen den Geräten abgeglichen. Im Code steht nur der öffentliche Aktivitäten-Katalog. */
(function () {
  "use strict";
  var CFG = window.APP_CONFIG || { name: "Tabi", id: "tabi", server: "" };
  var STORE = CFG.id + ".daten.v1", SYNC_CFG = CFG.id + ".sync", UI_STORE = CFG.id + ".ui";
  var DEMO = window.APP_DEMO || null;
  var KAT = window.TABI_KATALOG || [];
  var CAT = {}; KAT.forEach(function (c) { CAT[c.id] = c; });

  var CATS = ["Verpflegung", "Transport", "Aktivitäten", "Unterkünfte", "Sonstiges"];
  var CITIES = ["Tokio", "Kamakura", "Hakone", "Kyoto", "Nara", "Taipeh", "Hualien"];
  var KANJI = { Tokio: "東京", Kamakura: "鎌倉", Hakone: "箱根", Kyoto: "京都", Nara: "奈良", Taipeh: "台北", Hualien: "花蓮" };
  var SLOTS = [["Morgens", "09:00"], ["Mittags", "12:00"], ["Nachmittags", "15:00"], ["Abends", "19:00"]];
  var WD = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"];
  var CUR = { JPY: "¥", TWD: "NT$", EUR: "€" };

  /* ================= Hilfen ================= */
  var nf0 = new Intl.NumberFormat("de-DE", { maximumFractionDigits: 0 });
  function fmtE(v, d) { d = d || 0; return new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR", maximumFractionDigits: d, minimumFractionDigits: d }).format(v); }
  function fmtE2(v) { return fmtE(v, Math.abs(v) < 100 && v % 1 ? 2 : 0); }
  function fmtN(v) { return nf0.format(v); }
  function fmtL(v, w) { return v ? fmtN(v) + " " + CUR[w] : "gratis"; }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function dObj(iso) { return new Date(iso + "T12:00:00"); }
  function isoOf(d) { return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); }
  function dShort(iso) { var d = dObj(iso); return d.getDate() + "." + (d.getMonth() + 1) + "."; }
  function dLabel(iso) { return WD[dObj(iso).getDay()] + " " + dShort(iso); }
  function daysBetween(a, b) { return Math.round((dObj(b) - dObj(a)) / 86400000); }
  function cityOf(ort) { return CITIES.find(function (c) { return ort.indexOf(c) !== -1; }) || "Taipeh"; }
  function landCls(city) { return city === "Taipeh" || city === "Hualien" ? "tw" : "jp"; }
  function hrs(h) { return (h % 1 ? String(h).replace(".", ",") : h) + " h"; }
  function sum(rows, f) { f = f || function (r) { return r.e; }; return rows.reduce(function (a, r) { return a + f(r); }, 0); }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
  function now() { return Date.now(); }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  /* ================= Daten =================
     Abgeglichen (alle Geräte): reise, ausgaben, todos, mods, adds, kurse, puffer.
     Jede Änderung trägt einen Zeitstempel u – so lassen sich Änderungen von zwei Handys zusammenführen.
     Nur auf diesem Gerät (ui): Tab, Filter, Testdatum, Darstellung. */
  function leer() { return { version: 1, reise: null, ausgaben: [], todos: {}, mods: {}, adds: [], kurse: { jpy: 174.4, twd: 35.6, u: 0 }, puffer: 15, pufferU: 0 }; }
  function normal(s) { var b = leer(); s = Object.assign(b, s || {}); if (!s.kurse) s.kurse = b.kurse; return s; }
  var state = (function () { try { return JSON.parse(localStorage.getItem(STORE)); } catch (e) { return null; } })();
  state = state ? normal(state) : DEMO ? normal(clone(DEMO)) : leer();
  var ui = (function () { try { return JSON.parse(localStorage.getItem(UI_STORE)) || {}; } catch (e) { return {}; } })();
  ui = Object.assign({ tab: "heute", geld: "budget", akt: { city: null, f: "alle" }, simDate: null, mode: "system", lastPayer: "J" }, ui);
  var saveErr = null;
  function saveUi() { try { localStorage.setItem(UI_STORE, JSON.stringify(ui)); } catch (e) {} }
  function save() {
    var json = JSON.stringify(state);
    try { localStorage.setItem(STORE, json); saveErr = null; } catch (e) { saveErr = e.message; }
    saveUi(); syncChanged(json);
  }

  function mergeList(x, y) { var m = {}; (x || []).concat(y || []).forEach(function (e) { var o = m[e.id]; if (!o || (e.u || 0) > (o.u || 0)) m[e.id] = e; }); return Object.keys(m).map(function (k) { return m[k]; }); }
  function mergeMap(x, y) { var m = Object.assign({}, x || {}); Object.keys(y || {}).forEach(function (k) { if (!m[k] || (y[k].u || 0) > (m[k].u || 0)) m[k] = y[k]; }); return m; }
  function merge(a, b) {
    a = normal(a); b = normal(b);
    return { version: 1,
      reise: b.reise && (!a.reise || (b.reise.version || 0) > (a.reise.version || 0)) ? b.reise : a.reise,
      ausgaben: mergeList(a.ausgaben, b.ausgaben), adds: mergeList(a.adds, b.adds),
      todos: mergeMap(a.todos, b.todos), mods: mergeMap(a.mods, b.mods),
      kurse: (b.kurse.u || 0) > (a.kurse.u || 0) ? b.kurse : a.kurse,
      puffer: (b.pufferU || 0) > (a.pufferU || 0) ? b.puffer : a.puffer, pufferU: Math.max(a.pufferU || 0, b.pufferU || 0) };
  }

  var R = function () { return state.reise; };
  function people() { var p = (R() && R().personen) || { J: "Person 1", L: "Person 2" }; return { J: p.J, L: p.L, G: "Gemeinschaftskonto" }; }
  function today() { return ui.simDate || isoOf(new Date()); }
  function rate(w) { return w === "JPY" ? state.kurse.jpy : w === "TWD" ? state.kurse.twd : 1; }
  function eurCat(c) { return c.p / rate(c.w); }
  function eurOf(a) { return a.b / rate(a.w); }
  function ausgaben() { return state.ausgaben.filter(function (a) { return !a.del; }); }
  function spending() { return ausgaben().filter(function (a) { return a.typ !== "ausgleich"; }); }
  function adds() { return state.adds.filter(function (a) { return !a.del; }); }
  function modOf(key) { var m = state.mods[key]; return m && !m.clear ? m : null; }

  /* ================= Meldung ================= */
  var toastRoot, sheetRoot, mainEl;
  function toast(msg, undo) {
    toastRoot.innerHTML = '<div class="toast" role="status"><span>' + esc(msg) + "</span>" + (undo ? '<button id="undoBtn">Rückgängig</button>' : "") + "</div>";
    if (undo) toastRoot.querySelector("#undoBtn").onclick = function () { undo(); toastRoot.innerHTML = ""; };
    clearTimeout(toast.t); toast.t = setTimeout(function () { toastRoot.innerHTML = ""; }, undo ? 5000 : 2000);
  }
  function changePlan(fn, msg) {
    var snap = JSON.stringify({ mods: state.mods, adds: state.adds });
    fn(); save(); closeSheet(); render();
    toast(msg, function () { var s = JSON.parse(snap), t = now(); state.mods = s.mods; state.adds = s.adds;
      Object.keys(state.mods).forEach(function (k) { state.mods[k].u = t; }); state.adds.forEach(function (a) { a.u = t; }); save(); render(); });
  }

  /* ================= Plan mit euren Änderungen ================= */
  var baseDayCache = null;
  function BASEDAY() {
    if (baseDayCache && baseDayCache.r === R()) return baseDayCache.m;
    var m = {}; (R() ? R().plan : []).forEach(function (r) { if (!m[r.d]) m[r.d] = { o: r.o, r: r.r }; });
    baseDayCache = { r: R(), m: m }; return m;
  }
  function actRow(c) { return { t: c.n, k: "Aktivitäten", e: eurCat(c), l: fmtL(c.p, c.w), n: c.note, s: true, a: c.id }; }
  function effPlan() {
    var out = [], BD = BASEDAY();
    R().plan.forEach(function (r) {
      var key = r.d + "|" + r.t, m = modOf(key);
      if (m && m.x) return;
      var row = Object.assign({}, r, { key: key });
      if (m) {
        if (m.a && CAT[m.a]) Object.assign(row, actRow(CAT[m.a]), { orig: r.t });
        if (m.d && m.d !== r.d && BD[m.d]) Object.assign(row, { d: m.d }, BD[m.d]);
        if (m.z) row.z = m.z;
        row.mod = true;
      }
      out.push(row);
    });
    adds().forEach(function (ad) {
      var c = CAT[ad.a];
      if (c && BD[ad.d]) out.push(Object.assign(actRow(c), { d: ad.d, z: ad.z }, BD[ad.d], { key: "add:" + ad.id, add: true, mod: true }));
    });
    return out;
  }
  function getDays(plan) {
    plan = plan || effPlan(); var BD = BASEDAY();
    return Object.keys(BD).map(function (d) {
      var items = plan.filter(function (r) { return r.d === d; });
      return { d: d, items: items, ort: BD[d].o, reise: BD[d].r, city: cityOf(BD[d].o), kosten: sum(items),
        mod: items.some(function (r) { return r.mod; }) || R().plan.some(function (r) { return r.d === d && modOf(r.d + "|" + r.t); }) };
    });
  }
  function order(z) { return z === "tagsüber" ? "00" : z === "–" ? "zz" : z; }
  function byTime(a, b) { return order(a.z).localeCompare(order(b.z)); }
  function plannedMap(plan) { var m = {}; (plan || effPlan()).forEach(function (r) { if (r.a) (m[r.a] = m[r.a] || []).push(r); }); return m; }
  function findRow(key) { return effPlan().find(function (r) { return r.key === key; }); }
  function isAct(r) { return r.k === "Aktivitäten" && r.z !== "–"; }

  /* ================= Geld ================= */
  function budget() {
    var plan = effPlan(), p = state.puffer / 100, P = R().posten;
    var paid = sum(P.filter(function (r) { return r.st === "bezahlt"; }));
    var open = P.filter(function (r) { return r.st !== "bezahlt"; });
    var byLand = {};
    ["Japan", "Taiwan"].forEach(function (land) {
      var po = open.filter(function (r) { return r.r === land; }), pl = plan.filter(function (r) { return r.r === land; });
      var x = { base: sum(po) + sum(pl), puffer: (sum(po.filter(function (r) { return r.st === "Schätzung"; })) + sum(pl)) * p };
      x.tot = x.base + x.puffer; byLand[land] = x;
    });
    var cats = {};
    ["Flüge", "Unterkünfte", "Verpflegung", "Transport", "Aktivitäten", "Sonstiges"].forEach(function (c) {
      var po = P.filter(function (r) { return r.k === c; }), pl = plan.filter(function (r) { return r.k === c; });
      function part(land) { return sum(po.filter(function (r) { return r.st !== "bezahlt" && r.r === land; })) + sum(pl.filter(function (r) { return r.r === land; })); }
      cats[c] = { paid: sum(po.filter(function (r) { return r.st === "bezahlt"; })), jp: part("Japan"), tw: part("Taiwan") };
    });
    var offen = byLand.Japan.tot + byLand.Taiwan.tot;
    return { paid: paid, offen: offen, gesamt: paid + offen, byLand: byLand, cats: cats, pufferSum: byLand.Japan.puffer + byLand.Taiwan.puffer, delta: sum(plan) - sum(R().plan) };
  }
  function settle() {
    var paid = { J: 0, L: 0 }, share = { J: 0, L: 0 }, by = { J: 0, L: 0, G: 0 };
    ausgaben().forEach(function (a) {
      var v = eurOf(a);
      if (a.payer === "G") { paid.J += v / 2; paid.L += v / 2; } else paid[a.payer] += v;
      if (a.typ !== "ausgleich") by[a.payer] += v;
      if (a.fuer === "beide") { share.J += v / 2; share.L += v / 2; } else share[a.fuer] += v;
    });
    return { netJ: paid.J - share.J, by: by, share: share };
  }

  /* ================= Bausteine ================= */
  function card(title, meta, body) { return '<div class="card"><div class="card-h"><h2>' + title + "</h2>" + (meta ? "<span>" + meta + "</span>" : "") + "</div>" + body + "</div>"; }
  function li(o) {
    var tag = o.tag || "div", lead = o.lead == null ? "" : o.lead;
    return "<" + tag + ' class="li ' + (lead === "" ? "no-lead " : "") + (o.cls || "") + '" ' + (o.attrs || "") + ">" +
      (lead !== "" ? '<div class="li-lead">' + lead + "</div>" : "") +
      '<div class="li-main"><span class="t">' + o.t + "</span>" + (o.s ? '<span class="s">' + o.s + "</span>" : "") + "</div>" +
      '<div class="li-trail">' + (o.v ? '<span class="v">' + o.v + "</span>" : "") + (o.vs ? '<span class="s">' + o.vs + "</span>" : "") + "</div></" + tag + ">";
  }
  function todoDone(t) { var x = state.todos[t.id]; return x ? !!x.v : !!t.doneDefault; }
  function todoLi(t) {
    var done = todoDone(t), n = daysBetween(today(), t.due);
    var cls = done ? "" : n < 0 ? "bad" : n <= 3 ? "warn" : "";
    return li({ lead: '<input type="checkbox" data-todo="' + esc(t.id) + '" ' + (done ? "checked" : "") + ' aria-label="' + esc(t.t) + '">', t: esc(t.t), s: esc(t.sub || ""), v: '<span class="pill ' + cls + '">' + dShort(t.due) + "</span>", cls: done ? "off" : "", tag: "label" });
  }
  function rowLi(r) {
    var sw = isAct(r);
    var note = r.orig ? "statt " + r.orig : [r.l !== "gratis" && r.l !== fmtE(r.e) ? r.l : "", r.n].filter(Boolean).join(" · ");
    var area = r.a && CAT[r.a] ? CAT[r.a].a : "";
    return li({ lead: r.z === "–" ? "&nbsp;" : esc(r.z === "tagsüber" ? "Tag" : r.z), t: esc(r.t) + (sw ? ' <span class="accent" aria-hidden="true">⇄</span>' : ""),
      s: esc([area, note].filter(Boolean).join(" · ")), v: r.e ? fmtE(r.e) : "gratis", vs: esc(r.k), tag: sw ? "button" : "div", attrs: sw ? 'data-row="' + esc(r.key) + '"' : "" });
  }
  function dayList(day) { return '<div class="list">' + day.items.slice().sort(byTime).map(rowLi).join("") + "</div>"; }
  function aktLi(c, pm, day) {
    var when = pm[c.id] ? '<span class="accent">Im Plan ' + pm[c.id].map(function (r) { return dShort(r.d); }).join(", ") + "</span> · " : "";
    return li({ t: esc(c.n), s: when + esc([c.typ.join(", "), "ca. " + hrs(c.h), c.in ? "drinnen" : "draußen"].join(" · ")), v: fmtL(c.p, c.w), vs: c.p ? fmtE(eurCat(c)) : "", tag: "button", attrs: 'data-akt="' + c.id + '"' + (day ? ' data-akday="' + day + '"' : "") });
  }
  function seg(name, opts, cur) { return '<div class="seg" role="group">' + opts.map(function (o) { return '<button type="button" data-' + name + '="' + o[0] + '" aria-pressed="' + (o[0] === cur) + '">' + o[1] + "</button>"; }).join("") + "</div>"; }

  /* ================= Ansichten ================= */
  function viewWillkommen() {
    return '<section class="view"><div class="card hero"><h2>Willkommen bei Tabi</h2><p class="hint">Lade einmal die Reisedatei (reise.json). Auf allen weiteren Handys reicht danach „Mit Schlüssel verbinden“ – dann kommt alles automatisch.</p>' +
      '<button class="btn" data-act="reiseLaden">Reisedatei laden</button><button class="btn ghost" data-act="syncVerbinden">Mit Schlüssel verbinden</button><button class="btn ghost" data-act="backupLaden">Backup laden</button></div></section>';
  }
  function viewHeute() {
    var t = today(), b = budget(), days = getDays(), start = R().start, ende = R().ende;
    if (t < start) {
      var n = daysBetween(t, start), weeks = Math.max(1, n / 7);
      var offen = R().todos.filter(function (x) { return !todoDone(x); }).sort(function (a, c) { return a.due.localeCompare(c.due); });
      return '<section class="view"><div class="card hero"><span class="label">Noch ' + n + " " + (n === 1 ? "Tag" : "Tage") + ' bis zum Abflug</span><span class="big">' + fmtE(b.offen) + '</span><span class="sub">pro Person noch zu zahlen, inkl. ' + state.puffer + " % Puffer · " + fmtE(b.offen / weeks) + " pro Woche</span></div>" +
        card("Als Nächstes", offen.length + " offen", '<div class="list">' + (offen.slice(0, 5).map(todoLi).join("") || '<div class="empty">Alles erledigt.</div>') + "</div>" + (offen.length > 5 ? '<button class="btn ghost" data-go="mehr">Alle To-dos</button>' : "")) +
        (days[0] ? card("Erster Tag", dLabel(days[0].d), dayList(days[0])) : "") + "</section>";
    }
    if (t > ende) return '<section class="view"><div class="card hero"><span class="label">Reise vorbei</span><span class="big">' + fmtE(sum(spending(), eurOf)) + '</span><span class="sub">unterwegs ausgegeben, zu zweit</span></div></section>';
    var day = days.find(function (x) { return x.d === t; });
    var ist = sum(spending().filter(function (a) { return a.d === t; }), eurOf) / 2;
    var planT = day ? day.kosten : 0, pct = planT ? Math.min(100, ist / planT * 100) : 0, city = day ? day.city : "Tokio";
    return '<section class="view"><div class="card hero"><div class="title-row"><span class="badge ' + landCls(city) + '">' + KANJI[city] + '</span><div><span class="label">Tag ' + (daysBetween(start, t) + 1) + " von " + (daysBetween(start, ende) + 1) + "</span><h2>" + esc(day ? day.ort : "Unterwegs") + "</h2></div></div>" +
      '<div class="kv"><span>Heute ausgegeben p. P.</span><b>' + fmtE2(ist) + ' <span class="muted">von ' + fmtE(planT) + '</span></b></div><div class="bar"><i class="' + (ist > planT ? "over" : "") + '" style="width:' + pct + '%"></i></div></div>' +
      card("Plan B", city, '<p class="hint">Wetter schlecht, keine Lust oder zu teuer? Tippe im Tagesplan auf eine Aktivität mit ⇄ – oder such hier:</p><div class="chips"><button class="chip" data-aktgo="' + city + '|drinnen">Regen: drinnen</button><button class="chip" data-aktgo="' + city + '|guenstig">Günstig</button><button class="chip" data-aktgo="' + city + '|frei">Noch nicht geplant</button></div>') +
      (day ? card("Tagesplan", fmtE(day.kosten) + " p. P.", dayList(day) + '<button class="btn ghost" data-addto="' + day.d + '">Aktivität hinzufügen</button>') : "") + "</section>";
  }
  function viewPlan() {
    var t = today(), days = getDays();
    var html = '<section class="view"><p class="hint">Pro Person, ohne Puffer. Tippe auf einen Tag, um Aktivitäten zu tauschen, zu verschieben oder hinzuzufügen.</p>';
    ["Japan", "Taiwan"].forEach(function (land) {
      var ds = days.filter(function (d) { return d.reise === land; });
      if (!ds.length) return;
      html += '<div class="group"><span class="dot ' + (land === "Japan" ? "jp" : "tw") + '"></span>' + land + " · " + ds.length + " Tage · " + fmtE(sum(ds, function (d) { return d.kosten; })) + '</div><div class="card"><div class="list">';
      ds.forEach(function (d) {
        var hi = d.items.filter(isAct).sort(byTime).slice(0, 3).map(function (r) { return r.t.split(/[:(]/)[0].trim(); }).join(" · ");
        html += li({ lead: "<b>" + dObj(d.d).getDate() + "</b>" + WD[dObj(d.d).getDay()], t: esc(d.ort), s: esc(hi || "Reisetag"), v: fmtE(d.kosten), vs: d.mod ? '<span class="accent">geändert</span>' : "", tag: "button", attrs: 'data-day="' + d.d + '"', cls: d.d === t ? "now" : "" });
      });
      html += "</div></div>";
    });
    return html + "</section>";
  }
  function aktFilter(city, f, pm) {
    return KAT.filter(function (c) { return c.c === city && (f === "alle" || (f === "drinnen" && c.in) || (f === "guenstig" && eurCat(c) <= 10) || (f === "frei" && !pm[c.id])); });
  }
  function viewAkt() {
    var dT = getDays().find(function (d) { return d.d === today(); });
    var city = ui.akt.city || (dT ? dT.city : "Tokio"), f = ui.akt.f, pm = plannedMap(), list = aktFilter(city, f, pm);
    var areas = list.map(function (c) { return c.a; }).filter(function (v, i, a) { return a.indexOf(v) === i; });
    var inPlan = KAT.filter(function (c) { return c.c === city && pm[c.id]; }).length;
    return '<section class="view"><div class="chips scroll">' + CITIES.map(function (c) { return '<button class="chip" data-city="' + c + '" aria-pressed="' + (c === city) + '">' + c + "</button>"; }).join("") + "</div>" +
      seg("af", [["alle", "Alle"], ["drinnen", "Drinnen"], ["guenstig", "≤ 10 €"], ["frei", "Nicht geplant"]], f) +
      '<p class="hint">' + list.length + " Aktivitäten · " + inPlan + " davon im Plan. Preise pro Person.</p>" +
      (areas.map(function (a) {
        return card(esc(a), "", '<div class="list">' + list.filter(function (c) { return c.a === a; }).sort(function (x, y) { return (!!pm[y.id] - !!pm[x.id]) || x.n.localeCompare(y.n); }).map(function (c) { return aktLi(c, pm); }).join("") + "</div>");
      }).join("") || '<div class="empty">Nichts gefunden. Anderen Filter wählen.</div>') + "</section>";
  }
  function viewGeld() {
    var g = ui.geld;
    return '<section class="view">' + seg("geld", [["budget", "Budget"], ["ausgaben", "Ausgaben"], ["abrechnung", "Abrechnung"]], g) + (g === "budget" ? viewBudget() : g === "ausgaben" ? viewAusgaben() : viewAbrechnung()) + "</section>";
  }
  function viewBudget() {
    var b = budget(), n = Math.max(0, daysBetween(today(), R().start));
    var rows = Object.keys(b.cats).map(function (c) { var x = b.cats[c]; return "<tr><td>" + c + "</td><td>" + (x.paid ? fmtE(x.paid) : "–") + "</td><td>" + (x.jp ? fmtE(x.jp) : "–") + "</td><td>" + (x.tw ? fmtE(x.tw) : "–") + "</td></tr>"; }).join("");
    return '<div class="card hero"><span class="label">Pro Person noch zu zahlen</span><span class="big">' + fmtE(b.offen) + '</span><span class="sub">' + (state.puffer ? "inkl. " + fmtE(b.pufferSum) + " Puffer" : "ohne Puffer") + (n ? " · " + fmtE(b.offen / Math.max(1, n / 7)) + " pro Woche bis zum Abflug" : "") + "</span>" +
      seg("puffer", [[0, "0 % Puffer"], [10, "10 % Puffer"], [15, "15 % Puffer"]].map(function (o) { return [String(o[0]), o[1]]; }), String(state.puffer)) +
      '<div class="stats"><div class="stat"><b>' + fmtE(b.paid) + '</b><span>schon bezahlt</span></div><div class="stat"><b>' + fmtE(b.byLand.Japan.tot) + '</b><span>offen Japan</span></div><div class="stat"><b>' + fmtE(b.byLand.Taiwan.tot) + "</b><span>offen Taiwan</span></div></div>" +
      '<div class="kv"><span>Reise gesamt</span><b>' + fmtE(b.gesamt) + "</b></div>" +
      (Math.abs(b.delta) >= 1 ? '<div class="kv"><span>durch eure Plan-Änderungen</span><b class="' + (b.delta > 0 ? "" : "accent") + '">' + (b.delta > 0 ? "+" : "−") + fmtE(Math.abs(b.delta)) + "</b></div>" : "") + "</div>" +
      card("Nach Kategorie", "", '<div class="scroll-x"><table class="t"><thead><tr><th>Kategorie</th><th>bezahlt</th><th>offen JP</th><th>offen TW</th></tr></thead><tbody>' + rows +
        "<tr><td>Puffer " + state.puffer + " %</td><td>–</td><td>" + fmtE(b.byLand.Japan.puffer) + "</td><td>" + fmtE(b.byLand.Taiwan.puffer) + "</td></tr>" +
        '<tr class="sum"><td>Summe</td><td>' + fmtE(b.paid) + "</td><td>" + fmtE(b.byLand.Japan.tot) + "</td><td>" + fmtE(b.byLand.Taiwan.tot) + "</td></tr></tbody></table></div>" +
        '<p class="hint">Puffer nur auf Schätzungen, nicht auf gebuchte Hotels. Kurs: 1 € = ' + fmtN(state.kurse.jpy) + " ¥ · " + String(state.kurse.twd).replace(".", ",") + " NT$.</p>");
  }
  function expLi(a) {
    var P = people();
    var who = a.typ === "ausgleich" ? P[a.payer] + " → " + P[a.fuer] : (a.payer === "G" ? "Gemeinsam" : P[a.payer]) + " · " + (a.fuer === "beide" ? "für beide" : "nur " + P[a.fuer]);
    return li({ t: esc(a.typ === "ausgleich" ? "Ausgleich" : a.n || a.k), s: esc(who + " · " + fmtN(a.b) + " " + CUR[a.w]), v: fmtE(eurOf(a), 2), vs: esc(a.typ === "ausgleich" ? "Ausgleich" : a.k), tag: "button", attrs: 'data-edit="' + a.id + '"' });
  }
  function viewAusgaben() {
    var plan = effPlan(), sp = spending(), ist = sum(sp, eurOf) / 2, planVar = {}, istCat = {};
    CATS.forEach(function (c) {
      planVar[c] = sum(plan.filter(function (r) { return r.k === c; })) + sum(R().posten.filter(function (r) { return r.k === c && r.st !== "bezahlt"; }));
      istCat[c] = sum(sp.filter(function (a) { return a.k === c; }), eurOf) / 2;
    });
    var planSum = CATS.reduce(function (s, c) { return s + planVar[c]; }, 0);
    var list = ausgaben().sort(function (a, b) { return (b.d + b.ts).localeCompare(a.d + a.ts); }), groups = {}, keys = [];
    list.forEach(function (a) { if (!groups[a.d]) { groups[a.d] = []; keys.push(a.d); } groups[a.d].push(a); });
    return '<div class="card hero"><span class="label">Unterwegs ausgegeben · pro Person</span><span class="big">' + fmtE2(ist) + '</span><span class="sub">zu zweit ' + fmtE2(ist * 2) + " · geplant " + fmtE(planSum) + " p. P. ohne Puffer</span></div>" +
      card("Plan und Ist", "pro Person", CATS.map(function (c) { var p = planVar[c], i = istCat[c]; return '<div class="field"><div class="kv"><span>' + c + "</span><b>" + fmtE(i) + ' <span class="muted">/ ' + fmtE(p) + '</span></b></div><div class="bar"><i class="' + (i > p ? "over" : "") + '" style="width:' + (p ? Math.min(100, i / p * 100) : 0) + '%"></i></div></div>'; }).join("")) +
      (keys.length ? keys.map(function (d) { var arr = groups[d]; return card(dLabel(d), fmtE(sum(arr.filter(function (a) { return a.typ !== "ausgleich"; }), eurOf), 2), '<div class="list">' + arr.map(expLi).join("") + "</div>"); }).join("")
        : '<div class="card"><div class="empty">Noch nichts eingetragen. Tippe auf +, zum Beispiel für ein Bento für 1.200 ¥.</div></div>');
  }
  function viewAbrechnung() {
    var s = settle(), P = people(), owe = Math.abs(s.netJ) >= 0.01;
    var debtor = s.netJ > 0 ? "L" : "J", creditor = s.netJ > 0 ? "J" : "L";
    var ausgl = ausgaben().filter(function (a) { return a.typ === "ausgleich"; });
    function back(p) { return sum(ausgl.filter(function (a) { return a.fuer === p; }), eurOf); }
    return '<div class="card hero"><span class="label">' + (owe ? esc(P[debtor]) + " schuldet " + esc(P[creditor]) : "Stand") + '</span><span class="big">' + (owe ? fmtE(Math.abs(s.netJ), 2) : "Alles ausgeglichen") + '</span><span class="sub">in Euro zum aktuellen Kurs, über alle Einträge</span>' + (owe ? '<button class="btn" data-act="ausgleich">Ausgleich eintragen</button>' : "") + "</div>" +
      card("Wer hat bezahlt", "", '<div class="list">' + li({ t: esc(P.J), v: fmtE(s.by.J, 2) }) + li({ t: esc(P.L), v: fmtE(s.by.L, 2) }) + li({ t: "Gemeinschaftskonto", v: fmtE(s.by.G, 2) }) + "</div>") +
      card("Wem gehört was", "Anteil am Verbrauch", '<div class="list">' + li({ t: esc(P.J), v: fmtE(s.share.J - back("J"), 2) }) + li({ t: esc(P.L), v: fmtE(s.share.L - back("L"), 2) }) + "</div>") +
      (ausgl.length ? card("Ausgleichszahlungen", "", '<div class="list">' + ausgl.map(expLi).join("") + "</div>") : "") +
      '<p class="hint">So wird gerechnet: Was „für beide“ ist, zählt je zur Hälfte. Das Gemeinschaftskonto gehört euch beiden je zur Hälfte – zahlt es etwas nur für eine Person, schuldet diese der anderen die Hälfte. Ausgleichszahlungen zählen nicht als Ausgabe.</p>';
  }
  function viewMehr() {
    var t = today(), mode = ui.mode || "system", r = R(), parts = [];
    if (r) {
      var sorted = r.todos.slice().sort(function (a, b) { return (todoDone(a) - todoDone(b)) || a.due.localeCompare(b.due); });
      parts.push(card("To-dos", r.todos.filter(function (x) { return !todoDone(x); }).length + " offen", '<div class="list">' + sorted.map(todoLi).join("") + "</div>"));
      parts.push(card("Flüge", "", '<div class="list">' + r.flights.map(function (f) { var d = f.ab.slice(0, 10); return li({ lead: "<b>" + dObj(d).getDate() + "</b>" + WD[dObj(d).getDay()], t: esc(f.von) + " → " + esc(f.nach), s: esc(f.ab.slice(11) + " → " + f.an + " · " + f.info), v: esc(f.t) }); }).join("") + "</div>"));
      parts.push(card("Hotels", "", '<div class="list">' + r.hotels.map(function (h) { var live = t >= h.von && t < h.bis; return li({ t: esc(h.n) + (live ? ' <span class="accent">· jetzt</span>' : ""), s: esc(h.o + " · " + dShort(h.von) + "–" + dShort(h.bis) + " · " + daysBetween(h.von, h.bis) + " Nächte · " + fmtE(h.p) + " zu zweit") + "<br>" + esc(h.info), v: '<span class="pill ' + (h.st === "bezahlt" ? "ok" : "") + '">' + esc(h.st) + "</span>" }); }).join("") + "</div>"));
      parts.push(card("Wechselkurse", "", '<div class="btn-row"><label class="field"><span>1 € in Yen</span><input id="kJpy" type="number" inputmode="decimal" step="0.1" value="' + state.kurse.jpy + '"></label><label class="field"><span>1 € in NT$</span><input id="kTwd" type="number" inputmode="decimal" step="0.1" value="' + state.kurse.twd + '"></label></div><p class="hint">Gilt für Ausgaben, Aktivitätspreise und die Abrechnung.</p>'));
    }
    parts.push(syncCard());
    parts.push(card("Darstellung", "", seg("mode", [["system", "System"], ["hell", "Hell"], ["dunkel", "Dunkel"]], mode)));
    parts.push(card("Daten", "", '<p class="hint">Ein Backup ist eine Datei mit allem (Ausgaben, Änderungen, To-dos). Die Reisedatei lädst du nur neu, wenn es eine neue Version gibt.</p>' +
      '<div class="btn-row"><button class="btn ghost" data-act="backupSpeichern">Backup speichern</button><button class="btn ghost" data-act="backupLaden">Backup laden</button></div>' +
      '<button class="btn ghost" data-act="reiseLaden">Reisedatei laden</button>' + (r ? '<button class="btn ghost" data-act="resetPlan">Plan-Änderungen zurücksetzen</button>' : "") +
      (saveErr ? '<p class="hint warn">Speichern hat nicht geklappt: ' + esc(saveErr) + "</p>" : "")));
    if (r) parts.push(card("Testmodus", "", '<label class="field"><span>Datum simulieren</span><input id="simDate" type="date" value="' + (ui.simDate || "") + '"></label><div class="chips"><button class="chip" data-sim="">Echtes Datum</button>' +
      [r.start, getDays()[Math.min(3, getDays().length - 1)].d].filter(Boolean).map(function (d) { return '<button class="chip" data-sim="' + d + '">' + dLabel(d) + "</button>"; }).join("") + "</div>"));
    return '<section class="view">' + parts.join("") + "</section>";
  }

  /* ================= Rahmen + Zeichnen ================= */
  var ICON = {
    heute: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
    plan: '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="17" rx="2"/><path d="M3 9h18M8 2v4M16 2v4"/></svg>',
    akt: '<svg viewBox="0 0 24 24"><path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/></svg>',
    geld: '<svg viewBox="0 0 24 24"><path d="M3 7h15a3 3 0 0 1 3 3v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M3 7l12-4v4M16 14h2"/></svg>',
    mehr: '<svg viewBox="0 0 24 24"><circle cx="5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="19" cy="12" r="1.3"/></svg>'
  };
  var TABS = [["heute", "Heute"], ["plan", "Plan"], ["akt", "Aktivitäten"], ["geld", "Geld"], ["mehr", "Mehr"]];
  document.getElementById("app").innerHTML = '<div class="app"><header class="top"><h1>' + esc(CFG.name) + ' <span>· ' + '<span id="tripName"></span></span></h1><div class="today" id="todayChip"></div></header><main class="main" id="main"></main>' +
    '<nav class="tabs" role="tablist" aria-label="Bereiche">' + TABS.map(function (t) { return '<button class="tab" role="tab" data-tab="' + t[0] + '">' + ICON[t[0]] + t[1] + "</button>"; }).join("") + '</nav></div><div id="sheetRoot"></div><div id="toastRoot"></div>';
  mainEl = document.getElementById("main"); sheetRoot = document.getElementById("sheetRoot"); toastRoot = document.getElementById("toastRoot");

  var VIEWS = { heute: viewHeute, plan: viewPlan, akt: viewAkt, geld: viewGeld, mehr: viewMehr };
  function render(keepScroll) {
    document.documentElement.dataset.mode = ui.mode && ui.mode !== "system" ? ui.mode : "";
    var t = today(), chip = document.getElementById("todayChip");
    chip.textContent = (ui.simDate ? "Test · " : "") + dLabel(t); chip.classList.toggle("sim", !!ui.simDate);
    document.getElementById("tripName").textContent = R() ? R().name || "" : "";
    document.querySelectorAll(".tab").forEach(function (b) { b.setAttribute("aria-selected", String(b.dataset.tab === ui.tab)); });
    var top = mainEl.scrollTop;
    mainEl.innerHTML = !R() && ui.tab !== "mehr" ? viewWillkommen() : VIEWS[ui.tab]();
    mainEl.scrollTop = keepScroll ? top : 0;
    var fab = document.getElementById("fab"); if (fab) fab.remove();
    if (R() && ((ui.tab === "heute" && t >= R().start) || (ui.tab === "geld" && ui.geld !== "budget"))) {
      var b = document.createElement("button"); b.className = "fab"; b.id = "fab"; b.setAttribute("aria-label", "Ausgabe eintragen"); b.textContent = "+";
      b.onclick = function () { openExpense(); }; document.body.appendChild(b);
    }
  }

  /* ================= Fenster von unten ================= */
  function openSheet(title, body, onMount) {
    sheetRoot.innerHTML = '<div class="sheet-back" data-close></div><div class="sheet" role="dialog" aria-modal="true" aria-label="' + esc(title.replace(/<[^>]+>/g, "")) + '"><div class="sheet-h"><h2>' + title + '</h2><button class="x" data-close aria-label="Schließen">×</button></div><div class="sheet-b">' + body + "</div></div>";
    sheetRoot.querySelectorAll("[data-close]").forEach(function (el) { el.onclick = closeSheet; });
    if (onMount) onMount(sheetRoot);
  }
  function closeSheet() { sheetRoot.innerHTML = ""; }

  function openDay(iso) {
    var day = getDays().find(function (d) { return d.d === iso; });
    var ist = sum(spending().filter(function (a) { return a.d === iso; }), eurOf) / 2;
    openSheet(dLabel(iso) + " · " + esc(day.ort), '<div class="stats"><div class="stat"><b>' + fmtE(day.kosten) + '</b><span>geplant p. P.</span></div><div class="stat"><b>' + fmtE2(ist) + '</b><span>ausgegeben p. P.</span></div><div class="stat"><b>' + day.items.filter(isAct).length + "</b><span>Aktivitäten</span></div></div>" +
      dayList(day) + '<button class="btn ghost" data-addto="' + iso + '">Aktivität hinzufügen</button>');
  }
  function catLines(c) {
    return '<div class="kv"><span>Ort</span><b>' + esc(c.a) + ", " + esc(c.c) + '</b></div><div class="kv"><span>Preis p. P.</span><b>' + fmtL(c.p, c.w) + (c.p ? " · " + fmtE(eurCat(c)) : "") + "</b></div>" +
      '<div class="kv"><span>Dauer</span><b>ca. ' + hrs(c.h) + " · " + (c.in ? "drinnen" : "draußen") + '</b></div><div class="kv"><span>Art</span><b>' + esc(c.typ.join(", ")) + "</b></div>" +
      (c.note ? '<p class="hint">' + esc(c.note) + "</p>" : "") + '<div class="field"><span>Adresse</span><span class="addr">' + esc(c.adr) + "</span></div>" +
      '<a class="btn ghost" href="https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(c.n.split(/[:(&]/)[0] + " " + c.adr + " " + c.c) + '" target="_blank" rel="noopener">In Google Maps öffnen</a>';
  }
  function openRow(key) {
    var r = findRow(key); if (!r) return;
    var c = r.a ? CAT[r.a] : null, k = esc(key);
    openSheet(esc(r.t), '<div class="kv"><span>Wann</span><b>' + dLabel(r.d) + (r.z !== "–" && r.z !== "tagsüber" ? " · " + esc(r.z) : "") + "</b></div>" +
      (r.orig ? '<div class="kv"><span>Ursprünglich</span><b>' + esc(r.orig) + "</b></div>" : "") +
      (c ? catLines(c) : '<div class="kv"><span>Kosten p. P.</span><b>' + (r.e ? fmtE(r.e) : "gratis") + "</b></div>" + (r.n ? '<p class="hint">' + esc(r.n) + "</p>" : "")) +
      '<button class="btn" data-swap="' + k + '">Alternative finden</button><div class="btn-row"><button class="btn ghost" data-move="' + k + '">Zeit / Tag ändern</button><button class="btn ghost" data-drop="' + k + '">Streichen</button></div>' +
      (r.mod && !r.add ? '<button class="btn ghost" data-restore="' + k + '">Original wiederherstellen</button>' : ""));
  }

  var REASONS = [["egal", "In der Nähe"], ["regen", "Regen"], ["lust", "Keine Lust"], ["teuer", "Zu teuer"], ["voll", "Zu voll / zu"]];
  function closedWarn(c, iso) {
    var w = [];
    if (/Mo (zu|geschlossen)|Mo oft zu/.test(c.note) && dObj(iso).getDay() === 1) w.push("montags zu");
    var y = iso.slice(0, 4), m = iso.slice(5);
    if (/Jahresende/.test(c.note) && (m >= "12-28" || m <= "01-03")) w.push("Jahresende: evtl. zu");
    if (/meist ausverkauft|Nur mit Ticket/.test(c.note)) w.push("nur mit Ticket");
    return w.join(", ");
  }
  function alternatives(r, reason) {
    var cur = r.a ? CAT[r.a] : null, city = cityOf(BASEDAY()[r.d].o), pm = plannedMap();
    var curE = r.e || 0, curTyp = cur ? cur.typ : [], curArea = cur ? cur.a : "";
    function shared(c) { return c.typ.filter(function (t) { return curTyp.indexOf(t) !== -1; }).length; }
    var list = KAT.filter(function (c) { return c.c === city && c.id !== r.a && !pm[c.id]; });
    if (reason === "regen") list = list.filter(function (c) { return c.in; });
    if (reason === "lust" && curTyp.length) list = list.filter(function (c) { return !shared(c); });
    if (reason === "teuer") list = list.filter(function (c) { return eurCat(c) < curE || (curE === 0 && c.p === 0); });
    if (reason === "voll" && curTyp.length) list = list.filter(function (c) { return shared(c); });
    function score(c) { return (c.a === curArea ? 3 : 0) + (reason !== "lust" ? 4 * shared(c) : 0) + (closedWarn(c, r.d) ? -20 : 0) + (reason === "teuer" ? -eurCat(c) / 5 : 0); }
    return list.sort(function (a, b) { return score(b) - score(a) || eurCat(a) - eurCat(b); }).slice(0, 12);
  }
  function openSwap(key, reason) {
    reason = reason || "egal";
    var r = findRow(key); if (!r) return;
    var alts = alternatives(r, reason), cur = r.a ? CAT[r.a] : null, k = esc(key);
    openSheet("Alternative finden", '<p class="hint">Statt <b class="strong">' + esc(r.t) + "</b> · " + dLabel(r.d) + (cur ? " · " + esc(cur.a) : "") + " · " + (r.e ? fmtE(r.e) : "gratis") + "</p>" +
      '<div class="chips">' + REASONS.map(function (o) { return '<button class="chip" data-reason="' + o[0] + '" data-key="' + k + '" aria-pressed="' + (o[0] === reason) + '">' + o[1] + "</button>"; }).join("") + "</div>" +
      '<div class="list">' + (alts.map(function (c) {
        var dif = eurCat(c) - (r.e || 0), w = closedWarn(c, r.d);
        return li({ t: esc(c.n), s: esc([cur && c.a === cur.a ? "gleiches Viertel" : c.a, c.typ.join(", "), c.in ? "drinnen" : "draußen"].join(" · ")) + (w ? ' · <span class="warn">' + esc(w) + "</span>" : ""),
          v: fmtL(c.p, c.w), vs: Math.abs(dif) < 0.5 ? "gleich teuer" : (dif > 0 ? "+" : "−") + fmtE(Math.abs(dif)), tag: "button", attrs: 'data-pick="' + c.id + '" data-key="' + k + '"' });
      }).join("") || '<div class="empty">Keine passende Alternative. Anderen Grund wählen.</div>') + "</div>");
  }
  function setMod(key, patch) {
    var t = now();
    if (key.indexOf("add:") === 0) { var id = key.slice(4); state.adds = state.adds.map(function (a) { return a.id === id ? Object.assign({}, a, patch, { u: t }) : a; }); return; }
    var m = Object.assign({}, modOf(key) || {}, patch, { u: t }); delete m.clear; state.mods[key] = m;
  }
  function pickAlt(key, id) { changePlan(function () { setMod(key, { a: id }); }, "Getauscht: " + CAT[id].n); }
  function dropRow(key) { changePlan(function () { if (key.indexOf("add:") === 0) setMod(key, { del: true }); else setMod(key, { x: true }); }, "Gestrichen"); }
  function restoreRow(key) { changePlan(function () { state.mods[key] = { clear: true, u: now() }; }, "Original wiederhergestellt"); }

  function whenPicker(city, d0, z0) {
    var days = getDays(), own = days.filter(function (d) { return d.city === city; }), pool = own.length ? own : days;
    return '<div class="field"><span>Tag' + (own.length ? " (in " + esc(city) + ")" : "") + '</span><div class="chips">' + pool.map(function (d) { return '<button type="button" class="chip" data-pd="' + d.d + '" aria-pressed="' + (d.d === d0) + '">' + dLabel(d.d) + "</button>"; }).join("") + "</div></div>" +
      '<div class="field"><span>Uhrzeit</span><div class="chips">' + SLOTS.map(function (s) { return '<button type="button" class="chip" data-pz="' + s[1] + '" aria-pressed="' + (s[1] === z0) + '">' + s[0] + " " + s[1] + "</button>"; }).join("") + '</div><input id="pTime" type="time" value="' + (/^\d/.test(z0) ? z0 : "") + '" aria-label="Eigene Uhrzeit"></div>';
  }
  function mountPicker(root, st) {
    root.querySelectorAll("[data-pd]").forEach(function (b) { b.onclick = function () { st.d = b.dataset.pd; root.querySelectorAll("[data-pd]").forEach(function (x) { x.setAttribute("aria-pressed", String(x === b)); }); }; });
    root.querySelectorAll("[data-pz]").forEach(function (b) { b.onclick = function () { st.z = b.dataset.pz; root.querySelector("#pTime").value = st.z; root.querySelectorAll("[data-pz]").forEach(function (x) { x.setAttribute("aria-pressed", String(x === b)); }); }; });
    root.querySelector("#pTime").oninput = function (e) { st.z = e.target.value; root.querySelectorAll("[data-pz]").forEach(function (x) { x.setAttribute("aria-pressed", String(x.dataset.pz === st.z)); }); };
  }
  function openMove(key) {
    var r = findRow(key); if (!r) return;
    var st = { d: r.d, z: /^\d/.test(r.z) ? r.z : "15:00" };
    openSheet("Zeit / Tag ändern", '<p class="hint">' + esc(r.t) + "</p>" + whenPicker(cityOf(BASEDAY()[r.d].o), st.d, st.z) + '<button class="btn" id="mvOk">Übernehmen</button>', function (root) {
      mountPicker(root, st);
      root.querySelector("#mvOk").onclick = function () { changePlan(function () { setMod(key, { d: st.d, z: st.z || r.z }); }, "Verschoben auf " + dLabel(st.d)); };
    });
  }
  function openAkt(id, day) {
    var c = CAT[id], rows = plannedMap()[id] || [], days = getDays(), own = days.filter(function (d) { return d.city === c.c; });
    var st = { d: day || (own.find(function (d) { return d.d >= today(); }) || own[0] || days[0]).d, z: "15:00" };
    openSheet(esc(c.n), catLines(c) +
      (rows.length ? card("Im Plan", "", '<div class="list">' + rows.map(function (r) { return li({ t: dLabel(r.d) + (/^\d/.test(r.z) ? " · " + esc(r.z) : ""), s: r.orig ? "statt " + esc(r.orig) : "", tag: "button", attrs: 'data-row="' + esc(r.key) + '"', v: "›" }); }).join("") + "</div>") : "") +
      card(rows.length ? "Noch einmal einplanen" : "Einplanen", "", whenPicker(c.c, st.d, st.z) + '<button class="btn" id="addOk">Zum Plan hinzufügen</button>'), function (root) {
      mountPicker(root, st);
      root.querySelector("#addOk").onclick = function () { changePlan(function () { state.adds.push({ id: uid(), a: id, d: st.d, z: st.z || "15:00", u: now() }); }, "Eingeplant: " + dLabel(st.d)); };
    });
  }
  function openAddTo(iso) {
    var city = cityOf(BASEDAY()[iso].o), pm = plannedMap();
    var list = KAT.filter(function (c) { return c.c === city; }).sort(function (a, b) { return (!!pm[a.id] - !!pm[b.id]) || a.n.localeCompare(b.n); });
    openSheet("Hinzufügen · " + dLabel(iso), '<p class="hint">' + esc(city) + " · tippe eine Aktivität an, dann Uhrzeit wählen.</p><div class=\"list\">" + list.map(function (c) { return aktLi(c, pm, iso); }).join("") + "</div>");
  }

  function previewDebt(v, payer, fuer) {
    var P = people();
    if (payer !== "G" && fuer === "beide") return " · " + P[payer === "J" ? "L" : "J"] + " schuldet " + P[payer] + " " + fmtE(v / 2, 2);
    if (payer !== "G" && fuer !== payer) return " · " + P[fuer] + " schuldet " + P[payer] + " " + fmtE(v, 2);
    if (payer === "G" && fuer !== "beide") return " · " + P[fuer] + " schuldet " + P[fuer === "J" ? "L" : "J"] + " " + fmtE(v / 2, 2);
    return " · keine Schulden";
  }
  function upsertAusgabe(entry) {
    var i = state.ausgaben.findIndex(function (x) { return x.id === entry.id; });
    if (i >= 0) state.ausgaben[i] = entry; else state.ausgaben.push(entry);
  }
  function armDelete(root, a) {
    var del = root.querySelector("#eDel"), armed = false;
    if (del) del.onclick = function () {
      if (!armed) { armed = true; del.textContent = "Wirklich löschen?"; del.className = "btn danger"; return; }
      upsertAusgabe({ id: a.id, del: true, u: now() }); save(); closeSheet(); render(true); toast("Gelöscht");
    };
  }
  function openExpense(id) {
    var a = id ? state.ausgaben.find(function (x) { return x.id === id; }) : null;
    if (a && a.typ === "ausgleich") return openSettle(a);
    var t = today(), dd = getDays().find(function (d) { return d.d === t; }), land = dd && dd.reise, P = people();
    var st = { w: a ? a.w : land === "Taiwan" ? "TWD" : land === "Japan" ? "JPY" : "EUR", k: a ? a.k : "Verpflegung", payer: a ? a.payer : ui.lastPayer, fuer: a ? a.fuer : "beide" };
    openSheet(a ? "Ausgabe ändern" : "Neue Ausgabe", '<form id="expForm" class="view" novalidate style="padding:0">' +
      '<div class="amount"><input id="eBetrag" type="number" inputmode="decimal" min="0" step="any" placeholder="0" value="' + (a ? a.b : "") + '" aria-label="Betrag">' + seg("w", [["JPY", "¥"], ["TWD", "NT$"], ["EUR", "€"]], st.w) + "</div>" +
      '<div class="field"><span>Wer hat bezahlt?</span>' + seg("payer", [["J", esc(P.J)], ["L", esc(P.L)], ["G", "Gemeinsam"]], st.payer) + "</div>" +
      '<div class="field"><span>Für wen?</span>' + seg("fuer", [["beide", "Für beide"], ["J", esc(P.J)], ["L", esc(P.L)]], st.fuer) + "</div>" +
      '<div class="field"><span>Kategorie</span><div class="chips">' + CATS.map(function (c) { return '<button type="button" class="chip" data-k="' + c + '" aria-pressed="' + (c === st.k) + '">' + c + "</button>"; }).join("") + "</div></div>" +
      '<label class="field"><span>Wofür</span><input id="eNotiz" type="text" maxlength="60" placeholder="z. B. Ramen in Shinjuku" value="' + esc(a ? a.n : "") + '"></label>' +
      '<label class="field"><span>Datum</span><input id="eDatum" type="date" value="' + (a ? a.d : t) + '"></label>' +
      '<p class="hint" id="ePreview"></p><button class="btn" type="submit">' + (a ? "Speichern" : "Eintragen") + "</button>" + (a ? '<button class="btn ghost" type="button" id="eDel">Löschen</button>' : "") + "</form>", function (root) {
      var inp = root.querySelector("#eBetrag");
      function prev() { var b = parseFloat(inp.value), out = root.querySelector("#ePreview"); if (!(b > 0)) { out.textContent = ""; return; } var v = b / rate(st.w); out.textContent = "= " + fmtE(v, 2) + previewDebt(v, st.payer, st.fuer); }
      ["w", "payer", "fuer", "k"].forEach(function (name) {
        root.querySelectorAll("[data-" + name + "]").forEach(function (b) { b.onclick = function () { st[name] = b.dataset[name]; root.querySelectorAll("[data-" + name + "]").forEach(function (x) { x.setAttribute("aria-pressed", String(x === b)); }); prev(); }; });
      });
      inp.oninput = prev; prev();
      if (!a) setTimeout(function () { inp.focus(); }, 50);
      root.querySelector("#expForm").onsubmit = function (e) {
        e.preventDefault();
        var b = parseFloat(inp.value);
        if (!(b > 0)) { inp.focus(); root.querySelector("#ePreview").textContent = "Bitte einen Betrag eingeben."; return; }
        upsertAusgabe({ id: a ? a.id : uid(), b: b, w: st.w, k: st.k, payer: st.payer, fuer: st.fuer, n: root.querySelector("#eNotiz").value.trim(), d: root.querySelector("#eDatum").value || t, ts: a ? a.ts : new Date().toISOString(), u: now() });
        ui.lastPayer = st.payer; save(); closeSheet(); render(true); toast(a ? "Gespeichert" : "Eingetragen");
      };
      armDelete(root, a);
    });
  }
  function openSettle(a) {
    var s = settle(), P = people();
    var from = a ? a.payer : s.netJ > 0 ? "L" : "J", to = from === "J" ? "L" : "J";
    var amt = a ? a.b : Math.round(Math.abs(s.netJ) * 100) / 100;
    openSheet("Ausgleich", '<p class="hint">' + esc(P[from]) + " zahlt " + esc(P[to]) + ' zurück. Das zählt nicht als Ausgabe.</p><label class="field"><span>Betrag in Euro</span><input id="sBetrag" type="number" inputmode="decimal" step="0.01" value="' + amt + '"></label>' +
      '<label class="field"><span>Datum</span><input id="sDatum" type="date" value="' + (a ? a.d : today()) + '"></label><button class="btn" id="sOk">' + (a ? "Speichern" : "Eintragen") + "</button>" + (a ? '<button class="btn ghost" id="eDel">Löschen</button>' : ""), function (root) {
      root.querySelector("#sOk").onclick = function () {
        var b = parseFloat(root.querySelector("#sBetrag").value); if (!(b > 0)) return;
        upsertAusgabe({ id: a ? a.id : uid(), typ: "ausgleich", b: b, w: "EUR", k: "Sonstiges", payer: from, fuer: to, n: "", d: root.querySelector("#sDatum").value || today(), ts: a ? a.ts : new Date().toISOString(), u: now() });
        save(); closeSheet(); render(true); toast("Ausgleich eingetragen");
      };
      armDelete(root, a);
    });
  }

  /* ================= Dateien: Reisedatei + Backup ================= */
  var fileIn = document.createElement("input"); fileIn.type = "file"; fileIn.accept = ".json,application/json"; fileIn.hidden = true; document.body.appendChild(fileIn);
  var fileMode = null;
  fileIn.addEventListener("change", function () {
    var f = fileIn.files[0]; fileIn.value = ""; if (!f) return;
    f.text().then(function (txt) {
      var d = JSON.parse(txt);
      if (fileMode === "reise") {
        if (!d || d.typ !== "tabi-reise" || !Array.isArray(d.plan)) throw new Error("Das ist keine Tabi-Reisedatei.");
        if (R() && (d.version || 0) < (R().version || 0)) throw new Error("Diese Reisedatei ist älter als die geladene.");
        state.reise = d; save(); render(); toast("Reisedaten geladen: " + (d.name || "Reise"));
      } else {
        if (!d || !Array.isArray(d.ausgaben)) throw new Error("Das ist kein Backup dieser App.");
        state = normal(d); save(); render(); toast("Backup geladen.");
      }
    }).catch(function (e) { toast("Nicht geladen: " + e.message); });
  });
  var TAURI = window.__TAURI__ && window.__TAURI__.core ? window.__TAURI__ : null;
  function backupSpeichern() {
    var name = CFG.id + "-backup-" + isoOf(new Date()) + ".json", text = JSON.stringify(state, null, 1);
    if (TAURI) { TAURI.core.invoke("save_file_dialog", { contents: text, defaultName: name }).then(function (p) { if (p) toast("Backup gespeichert."); }, function (e) { toast("Nicht gespeichert: " + e); }); return; }
    var a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([text], { type: "application/json" })); a.download = name;
    document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    toast("Backup wird gespeichert (Downloads).");
  }

  /* ================= Abgleich zwischen Geräten (verschlüsselt) =================
     Wie in der Vorlage, aber bei zwei gleichzeitigen Ständen wird zusammengeführt statt gefragt. */
  var SY = window.AppSync;
  var syncCfg = (function () { try { return JSON.parse(localStorage.getItem(SYNC_CFG)) || {}; } catch (e) { return {}; } })();
  var syncRun = { busy: false, err: null, timer: null, pending: null };
  var sameOrigin = /^https?:$/.test(location.protocol) && location.hostname !== "tauri.localhost";
  function server() { return syncCfg.server || (sameOrigin ? "" : CFG.server || ""); }
  function syncSaveCfg() { try { localStorage.setItem(SYNC_CFG, JSON.stringify(syncCfg)); } catch (e) {} }
  function syncReady() { return !!(SY && syncCfg.key && (sameOrigin || server())); }
  function syncChanged(json) {
    var h = SY && SY.hash(json);
    if (!syncReady() || h === syncCfg.hash || h === syncRun.pending) return;
    syncRun.pending = h; clearTimeout(syncRun.timer); syncRun.timer = setTimeout(function () { syncRun.pending = null; syncPush(); }, 3000);
  }
  function persist() { try { localStorage.setItem(STORE, JSON.stringify(state)); } catch (e) {} }
  function mergeRemote(r) { state = merge(state, r.data); syncCfg.v = r.v; syncCfg.at = r.at; syncCfg.hash = null; syncSaveCfg(); persist(); render(true); }
  function syncPush(tries) {
    tries = tries || 0;
    if (!syncReady() || syncRun.busy) return;
    var json = JSON.stringify(state); if (SY.hash(json) === syncCfg.hash) return;
    syncRun.busy = true;
    SY.push(server(), syncCfg.key, syncCfg.v || 0, JSON.parse(json)).then(function (r) {
      syncRun.busy = false; syncRun.err = null;
      if (r.ok) { syncCfg.v = r.v; syncCfg.at = r.at; syncCfg.hash = SY.hash(json); syncSaveCfg(); if (ui.tab === "mehr") render(true); return; }
      if (r.conflict && tries < 3) { mergeRemote(r.remote); syncPush(tries + 1); }
    }, function (e) { syncRun.busy = false; syncRun.err = e.message; if (ui.tab === "mehr") render(true); });
  }
  function syncPull(manuell) {
    if (!syncReady() || syncRun.busy) return;
    syncRun.busy = true;
    SY.pull(server(), syncCfg.key).then(function (r) {
      syncRun.busy = false; syncRun.err = null;
      var lokal = SY.hash(JSON.stringify(state)) !== syncCfg.hash;
      if (!r) { syncPush(); return; }
      if (r.v === syncCfg.v) { if (lokal) syncPush(); else if (manuell) toast("Alles aktuell."); return; }
      if (!lokal) { syncApply(r); if (manuell) toast("Neuer Stand geladen."); return; }
      mergeRemote(r); syncPush(); if (manuell) toast("Zusammengeführt.");
    }, function (e) { syncRun.busy = false; syncRun.err = e.message; if (manuell) toast("Abgleich: " + e.message); });
  }
  function syncApply(r) { state = normal(r.data); syncCfg.v = r.v; syncCfg.at = r.at; syncCfg.hash = SY.hash(JSON.stringify(state)); syncSaveCfg(); persist(); render(true); }
  function syncCard() {
    var inner;
    if (!syncCfg.key) inner = '<p class="hint">Gleicht alles verschlüsselt zwischen euren Handys ab. Auf dem ersten Gerät „Neu einrichten“, auf dem zweiten mit dem Schlüssel verbinden.</p><div class="btn-row"><button class="btn" data-act="syncNeu">Neu einrichten</button><button class="btn ghost" data-act="syncVerbinden">Mit Schlüssel verbinden</button></div>';
    else inner = '<p class="hint">' + (syncRun.err ? '<span class="warn">Fehler: ' + esc(syncRun.err) + "</span>" : syncCfg.at ? "Zuletzt abgeglichen: " + new Date(syncCfg.at).toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short" }) : "Noch nicht abgeglichen.") + "</p>" +
      (ui.zeigeKey ? '<div class="key">' + esc(syncCfg.key) + '</div><button class="btn ghost" data-act="keyCopy">Schlüssel kopieren</button>' : "") +
      '<button class="btn" data-act="syncJetzt">Jetzt abgleichen</button><div class="btn-row"><button class="btn ghost" data-act="syncKey">' + (ui.zeigeKey ? "Schlüssel verbergen" : "Schlüssel zeigen") + '</button><button class="btn ghost" data-act="syncAus">Trennen</button></div>';
    var srv = sameOrigin ? "" : '<label class="field"><span>Server</span><input id="f-server" value="' + esc(syncCfg.server || "") + '" placeholder="' + esc(CFG.server || "https://tabi.pages.dev") + '" autocomplete="off" spellcheck="false"></label>';
    return card("Abgleich zwischen Geräten", "", inner + srv);
  }
  function openSyncVerbinden() {
    openSheet("Mit Schlüssel verbinden", '<p class="hint">Den Schlüssel findest du auf dem anderen Handy unter Mehr → Abgleich → Schlüssel zeigen.</p><label class="field"><span>Schlüssel</span><input id="f-key" placeholder="XXXX-XXXX-XXXX-XXXX-XXXX" autocomplete="off" autocapitalize="characters" spellcheck="false"></label>' +
      (sameOrigin ? "" : '<label class="field"><span>Server</span><input id="f-server2" value="' + esc(server()) + '" autocomplete="off" spellcheck="false"></label>') + '<button class="btn" id="kOk">Verbinden</button>', function (root) {
      root.querySelector("#kOk").onclick = function () {
        var key = root.querySelector("#f-key").value, s2 = root.querySelector("#f-server2");
        if (s2) syncCfg.server = s2.value.trim().replace(/\/+$/, "");
        if (!SY.valid(key)) { toast("Der Schlüssel hat 20 Zeichen, z. B. ABCD-EFGH-…"); return; }
        if (!sameOrigin && !server()) { toast("Bitte die Server-Adresse eintragen."); return; }
        SY.pull(server(), key).then(function (r) {
          syncCfg = { key: SY.pretty(key), server: syncCfg.server, v: 0 }; closeSheet();
          if (r) { mergeRemote(r); syncPush(); toast("Verbunden. Eure Daten sind da."); } else { syncSaveCfg(); save(); syncPush(); toast("Verbunden."); }
        }, function (e) { toast(e.message); });
      };
    });
  }

  /* ================= Klicks ================= */
  document.querySelectorAll(".tab").forEach(function (b) { b.onclick = function () { ui.tab = b.dataset.tab; saveUi(); render(); }; });
  var armedId = null;
  function act(el) {
    var k = el.dataset;
    if (k.pick) return pickAlt(k.key, k.pick);
    if (k.reason) return openSwap(k.key, k.reason);
    if (k.swap) return openSwap(k.swap);
    if (k.move) return openMove(k.move);
    if (k.drop) return dropRow(k.drop);
    if (k.restore) return restoreRow(k.restore);
    if (k.row) return openRow(k.row);
    if (k.akt) return openAkt(k.akt, k.akday);
    if (k.addto) return openAddTo(k.addto);
    if (k.day) return openDay(k.day);
    if (k.edit) return openExpense(k.edit);
    if (k.go) { ui.tab = k.go; saveUi(); return render(); }
    if (k.geld) { ui.geld = k.geld; saveUi(); return render(); }
    if (k.city) { ui.akt = { city: k.city, f: ui.akt.f }; saveUi(); return render(true); }
    if (k.af) { ui.akt = { city: ui.akt.city, f: k.af }; saveUi(); return render(true); }
    if (k.aktgo) { var p = k.aktgo.split("|"); ui.akt = { city: p[0], f: p[1] }; ui.tab = "akt"; saveUi(); return render(); }
    if (k.puffer !== undefined) { state.puffer = Number(k.puffer); state.pufferU = now(); save(); return render(true); }
    if (k.mode) { ui.mode = k.mode; saveUi(); return render(true); }
    if (k.sim !== undefined) { ui.simDate = k.sim || null; ui.akt.city = null; saveUi(); render(true); return toast(ui.simDate ? "Testdatum gesetzt" : "Echtes Datum"); }
    var a = k.act;
    if (a === "ausgleich") return openSettle();
    if (a === "reiseLaden") { fileMode = "reise"; return fileIn.click(); }
    if (a === "backupLaden") { fileMode = "backup"; return fileIn.click(); }
    if (a === "backupSpeichern") return backupSpeichern();
    if (a === "resetPlan") {
      if (armedId !== a) { armedId = a; el.textContent = "Wirklich zurücksetzen?"; el.className = "btn danger"; return; }
      armedId = null;
      return changePlan(function () { var t = now(); Object.keys(state.mods).forEach(function (key) { state.mods[key] = { clear: true, u: t }; }); state.adds = state.adds.map(function (x) { return Object.assign({}, x, { del: true, u: t }); }); }, "Plan zurückgesetzt");
    }
    if (a === "syncNeu") {
      var s1 = document.getElementById("f-server"); if (s1) syncCfg.server = s1.value.trim().replace(/\/+$/, "");
      if (!sameOrigin && !server()) return toast("Bitte die Server-Adresse eintragen.");
      syncCfg = { key: SY.newKey(), server: syncCfg.server, v: 0 }; syncSaveCfg(); ui.zeigeKey = true; save(); syncPush(); render(true); return toast("Eingerichtet. Schlüssel gut aufbewahren!");
    }
    if (a === "syncVerbinden") return openSyncVerbinden();
    if (a === "syncJetzt") return syncPull(true);
    if (a === "syncKey") { ui.zeigeKey = !ui.zeigeKey; return render(true); }
    if (a === "keyCopy") { var key = syncCfg.key; return navigator.clipboard.writeText(key).then(function () { toast("Schlüssel kopiert"); }, function () { toast("Bitte den Schlüssel markieren und kopieren."); }); }
    if (a === "syncAus") { syncCfg = { server: syncCfg.server }; syncSaveCfg(); ui.zeigeKey = false; render(true); return toast("Abgleich auf diesem Gerät beendet."); }
  }
  var SEL = "[data-act],[data-day],[data-go],[data-puffer],[data-sim],[data-edit],[data-geld],[data-city],[data-af],[data-aktgo],[data-row],[data-akt],[data-addto],[data-mode],[data-swap],[data-move],[data-drop],[data-restore],[data-reason],[data-pick]";
  mainEl.addEventListener("click", function (e) { var el = e.target.closest(SEL); if (el) act(el); });
  sheetRoot.addEventListener("click", function (e) { var el = e.target.closest(SEL); if (el && !el.closest("form") && !el.hasAttribute("data-pd") && !el.hasAttribute("data-pz")) act(el); });
  mainEl.addEventListener("change", function (e) {
    var el = e.target;
    if (el.dataset.todo) { state.todos[el.dataset.todo] = { v: el.checked, u: now() }; save(); render(true); }
    else if (el.id === "simDate") { ui.simDate = el.value || null; ui.akt.city = null; saveUi(); render(true); }
    else if (el.id === "kJpy" || el.id === "kTwd") { var v = parseFloat(el.value); if (v > 0) { state.kurse = Object.assign({}, state.kurse, el.id === "kJpy" ? { jpy: v } : { twd: v }, { u: now() }); save(); toast("Kurs gespeichert"); } }
    else if (el.id === "f-server") { syncCfg.server = el.value.trim().replace(/\/+$/, ""); syncSaveCfg(); }
  });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape") closeSheet(); });

  render();
  setTimeout(function () { syncPull(); }, 400);
  document.addEventListener("visibilitychange", function () { if (!document.hidden) syncPull(); });
  setInterval(function () { if (!document.hidden) syncPull(); }, 60000);
})();
