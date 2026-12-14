/* ===========================================================
   Sitzplan-Logik: Tisch-Vorschlag, Raum-Layout, Ausknobeln
   =========================================================== */
(function () {
  const SP = {};
  SP.TYP_LABEL = { gruppe: "Gruppentisch", partner: "Partnertisch", einzel: "Einzeltisch" };
  SP.TYP_KURZ = { gruppe: "Gruppe", partner: "Partner", einzel: "Einzel" };
  SP.ORT_LABEL = { fenster: "Fensterseite", schrank: "Schrankwand", egal: "egal" };
  SP.REIHE_LABEL = { vorne: "vorne", hinten: "hinten", egal: "egal" };

  // Punkte (Gewichtung) – hier kannst du die Prioritäten anpassen
  SP.W = {
    // 1. Tischform (Einzel/Partner/Gruppe) zählt am meisten
    tischErste: 20, tischAuch: 8, tischNein: -15,
    // 3. Wunschnachbar:innen zählen am wenigsten
    wunsch1: 7, wunsch2: 5, keinWunsch: -4,
    // 2. «Lieber nicht» zählt mehr als die Wünsche
    tabuNeben: -30, tabuNah: -8,
    ort: 2, reihe: 2,
    // Vorgaben der Lehrperson: gehen vor allem anderen
    lpTisch: -1000, lpVorne: -1000, lpGetrenntNeben: -1000, lpGetrenntNah: -20
  };

  SP.standardRaum = () => ({
    gruppengroesse: 4, gruppen: 0, partner: 0, einzel: 0,
    anordnung: "einzel-vorne", maxEinzel: "", maxTische: "",
    regeln: { vorne: [], getrennt: [], tisch: {} }, tische: [], zimmer: null
  });

  /* ---------- 1. Vorschlag: wie viele Tische von welcher Art ---------- */
  function matchWert(prefs, cap) {
    cap = Object.assign({}, cap);
    let erste = 0, auch = 0, nein = 0;
    const rest = [];
    prefs.forEach((p) => {
      if (!p || !p.erste) return;
      if (cap[p.erste] > 0) { cap[p.erste]--; erste++; } else rest.push(p);
    });
    rest.forEach((p) => {
      const t = (p.auch || []).find((t) => cap[t] > 0);
      if (t) { cap[t]--; auch++; } else nein++;
    });
    return { erste, auch, nein, wert: SP.W.tischErste * erste + SP.W.tischAuch * auch + SP.W.tischNein * nein };
  }

  SP.vorschlag = function (namen, wMap, raum) {
    const N = namen.length;
    const k = +raum.gruppengroesse || 4;
    const maxE = raum.maxEinzel === "" || raum.maxEinzel == null ? N : +raum.maxEinzel;
    const maxT = raum.maxTische === "" || raum.maxTische == null ? Infinity : +raum.maxTische;
    const pflicht = (raum.regeln && raum.regeln.tisch) || {};
    const prefs = namen.map((n) => (pflicht[n] ? { erste: pflicht[n], auch: [] } : (wMap[n] && wMap[n].tisch) || null));
    const muss = { gruppe: 0, partner: 0, einzel: 0 };
    namen.forEach((n) => { if (pflicht[n]) muss[pflicht[n]]++; });
    const anzahl = { gruppe: 0, partner: 0, einzel: 0 };
    prefs.forEach((p) => p && p.erste && anzahl[p.erste]++);
    let best = null;
    for (let g = 0; g <= Math.ceil(N / k) + 1; g++)
      for (let p = 0; p <= Math.ceil(N / 2) + 1; p++)
        for (let e = 0; e <= Math.min(Math.max(maxE, muss.einzel), N); e++) {
          const plaetze = g * k + 2 * p + e;
          if (plaetze < N || plaetze > N + Math.max(2, k - 1)) continue;
          if (g + p + e > maxT) continue;
          if (g * k < muss.gruppe || 2 * p < muss.partner || e < muss.einzel) continue;
          const m = matchWert(prefs, { gruppe: g * k, partner: 2 * p, einzel: e });
          // leere Plätze und viele Tische (Platzbedarf) leicht bestrafen
          const wert = m.wert - (plaetze - N) * 2 - (g + p + e) * 0.6;
          if (!best || wert > best.wert) best = { gruppen: g, partner: p, einzel: e, plaetze, wert, ...m, n: N, anzahl };
        }
    return best;
  };

  // Prüft, ob die Tisch-Vorgaben mit den vorhandenen Tischen überhaupt erfüllbar sind
  SP.vorgabenPruefen = function (raum, namen) {
    const pflicht = (raum.regeln && raum.regeln.tisch) || {};
    const muss = { gruppe: 0, partner: 0, einzel: 0 };
    namen.forEach((n) => { if (pflicht[n]) muss[pflicht[n]]++; });
    const hat = { gruppe: (+raum.gruppen || 0) * (+raum.gruppengroesse || 4), partner: (+raum.partner || 0) * 2, einzel: +raum.einzel || 0 };
    return Object.keys(muss).filter((t) => muss[t] > hat[t]).map((t) => ({ typ: t, muss: muss[t], hat: hat[t] }));
  };

  SP.plaetze = (raum) => (+raum.gruppen || 0) * (+raum.gruppengroesse || 4) + (+raum.partner || 0) * 2 + (+raum.einzel || 0);

  /* ---------- 2. Zimmer: Wände, Boden, Tischplätze ---------- */
  // Ein Feld = ein Sitzplatz. Ein 4er-Tisch belegt 2x2 Felder, ein 2er 2x1, ein Einzeltisch 1x1.
  SP.WAND = {
    wand: "Wand", wandtafel: "Wandtafel", fenster: "Fenster", fensterInnen: "Fenster ins Haus",
    tuer: "Tür", tuerGruppe: "Tür Gruppenraum", schrank: "Schrank", lavabo: "Lavabo"
  };
  SP.BODEN = { pult: "Lehrerpult", sperr: "kein Sitzplatz" };
  SP.SEITEN = ["oben", "unten", "links", "rechts"];
  SP.ZIMMER_VERSION = 2;

  SP.standardZimmer = function (cols, rows) {
    cols = Math.max(4, cols || 11); rows = Math.max(4, rows || 9);
    const boden = {};
    [[cols - 3, 0], [cols - 2, 0]].forEach(([c, r]) => (boden[c + ":" + r] = "pult"));
    return {
      v: SP.ZIMMER_VERSION, spalten: cols, reihen: rows,
      waende: {
        oben: Array.from({ length: cols }, (_, i) => (i >= Math.floor(cols / 4) && i < cols - Math.floor(cols / 4) ? "wandtafel" : "wand")),
        unten: Array.from({ length: cols }, (_, i) => (i >= cols - 2 ? "tuer" : "wand")),
        links: Array(rows).fill("fenster"),
        rechts: Array(rows).fill("schrank")
      },
      boden
    };
  };

  // altes, grobes Zimmer (1 Feld = 1 Tisch) in das feine Raster umrechnen
  SP.zimmerUmrechnen = function (raum) {
    const z = raum.zimmer, f = 3;
    const neu = { v: SP.ZIMMER_VERSION, spalten: z.spalten * f, reihen: z.reihen * f, waende: {}, boden: {} };
    SP.SEITEN.forEach((w) => { neu.waende[w] = []; (z.waende[w] || []).forEach((t) => { for (let i = 0; i < f; i++) neu.waende[w].push(t); }); });
    Object.entries(z.boden || {}).forEach(([k, v]) => {
      const [c, r] = k.split(":").map(Number);
      for (let dc = 0; dc < f; dc++) for (let dr = 0; dr < f; dr++) neu.boden[(c * f + dc) + ":" + (r * f + dr)] = v;
    });
    raum.zimmer = neu;
    (raum.tische || []).forEach((t) => { if (t.col != null) { t.col = t.col * f; t.row = t.row * f; } t.rot = t.rot || 0; });
    SP.platziere(raum);
  };

  // Wo ist vorne? Dort, wo die Wandtafel hängt.
  SP.front = (z) => SP.SEITEN.find((w) => (z.waende[w] || []).includes("wandtafel")) || "oben";
  const tiefe = (z, c, r, w) => (w === "oben" ? r : w === "unten" ? z.reihen - 1 - r : w === "links" ? c : z.spalten - 1 - c);
  const quer = (c, r, w) => (w === "oben" || w === "unten" ? c : r);
  const extent = (z, w) => (w === "oben" || w === "unten" ? z.reihen : z.spalten);

  // Grösse eines Tisches in Feldern
  SP.mass = function (t) {
    if (t.typ === "einzel") return { w: 1, h: 1 };
    const lang = t.typ === "partner" ? 2 : Math.ceil(t.plaetze / 2), kurz = t.typ === "partner" ? 1 : 2;
    return t.rot ? { w: kurz, h: lang } : { w: lang, h: kurz };
  };
  // Feld eines Sitzplatzes innerhalb des Tisches
  SP.sitzFeld = function (t, i) {
    const m = SP.mass(t);
    if (t.typ === "einzel") return { x: 0, y: 0 };
    return t.rot ? { x: Math.floor(i / m.h), y: i % m.h } : { x: i % m.w, y: Math.floor(i / m.w) };
  };
  SP.felder = function (t, col, row) {
    const m = SP.mass(t), out = [];
    for (let dy = 0; dy < m.h; dy++) for (let dx = 0; dx < m.w; dx++) out.push((col + dx) + ":" + (row + dy));
    return out;
  };
  function belegung(tische, ausser) {
    const set = new Set();
    (tische || []).forEach((t) => { if (t !== ausser && t.col != null) SP.felder(t, t.col, t.row).forEach((k) => set.add(k)); });
    return set;
  }
  // Passt Tisch t an (col,row)? margin: 1 = Abstand zu anderen Tischen lassen
  SP.passt = function (z, tische, t, col, row, margin) {
    const m = SP.mass(t);
    if (col < 0 || row < 0 || col + m.w > z.spalten || row + m.h > z.reihen) return false;
    const bel = belegung(tische, t);
    for (const k of SP.felder(t, col, row)) if (z.boden[k] || bel.has(k)) return false;
    if (margin) {
      for (let y = row - 1; y <= row + m.h; y++)
        for (let x = col - 1; x <= col + m.w; x++) if (bel.has(x + ":" + y)) return false;
    }
    return true;
  };

  function verschiebe(z, tische, dc, dr) {
    const nb = {};
    Object.entries(z.boden).forEach(([k, v]) => { const [c, r] = k.split(":").map(Number); nb[(c + dc) + ":" + (r + dr)] = v; });
    z.boden = nb;
    (tische || []).forEach((t) => { if (t.col != null) { t.col += dc; t.row += dr; } });
  }

  // Zimmer vergrössern/verkleinern. seite: "unten"|"oben"|"links"|"rechts", d: +1 / -1
  SP.zimmerAendern = function (z, tische, seite, d) {
    const W = z.waende;
    const horiz = seite === "oben" || seite === "unten";
    if (d > 0) {
      if (horiz) {
        z.reihen++;
        if (seite === "unten") { W.links.push(W.links[W.links.length - 1]); W.rechts.push(W.rechts[W.rechts.length - 1]); }
        else { W.links.unshift(W.links[0]); W.rechts.unshift(W.rechts[0]); verschiebe(z, tische, 0, 1); }
      } else {
        z.spalten++;
        if (seite === "rechts") { W.oben.push(W.oben[W.oben.length - 1] === "wandtafel" ? "wand" : W.oben[W.oben.length - 1]); W.unten.push("wand"); }
        else { W.oben.unshift(W.oben[0] === "wandtafel" ? "wand" : W.oben[0]); W.unten.unshift("wand"); verschiebe(z, tische, 1, 0); }
      }
      return true;
    }
    if (horiz ? z.reihen <= 3 : z.spalten <= 3) return false;
    if (horiz) {
      if (seite === "unten") { z.reihen--; W.links.pop(); W.rechts.pop(); }
      else { W.links.shift(); W.rechts.shift(); verschiebe(z, tische, 0, -1); z.reihen--; }
    } else {
      if (seite === "rechts") { z.spalten--; W.oben.pop(); W.unten.pop(); }
      else { W.oben.shift(); W.unten.shift(); verschiebe(z, tische, -1, 0); z.spalten--; }
    }
    Object.keys(z.boden).forEach((k) => { const [c, r] = k.split(":").map(Number); if (c < 0 || r < 0 || c >= z.spalten || r >= z.reihen) delete z.boden[k]; });
    return true;
  };

  // erste passende Position (von vorne nach hinten)
  function suchePlatz(z, tische, t, margin) {
    const f = SP.front(z), kand = [];
    for (let r = 0; r < z.reihen; r++) for (let c = 0; c < z.spalten; c++) kand.push({ c, r });
    kand.sort((a, b) => tiefe(z, a.c, a.r, f) - tiefe(z, b.c, b.r, f) || quer(a.c, a.r, f) - quer(b.c, b.r, f));
    return kand.find((p) => SP.passt(z, tische, t, p.c, p.r, margin));
  }

  // Jeder Tisch bekommt einen gültigen Platz; falls zu wenig Platz: Zimmer nach hinten vergrössern
  SP.platziere = function (raum) {
    const z = raum.zimmer, tische = raum.tische || [];
    const ok = [];
    tische.forEach((t) => {
      t.rot = t.rot || 0;
      if (t.col != null && SP.passt(z, ok, t, t.col, t.row, false)) ok.push(t);
      else { t.col = null; t.row = null; }
    });
    let gewachsen = 0;
    const hinten = { oben: "unten", unten: "oben", links: "rechts", rechts: "links" }[SP.front(z)];
    for (const t of tische) {
      if (t.col != null) continue;
      let p = suchePlatz(z, tische, t, true) || suchePlatz(z, tische, t, false);
      while (!p && gewachsen < 40) { SP.zimmerAendern(z, tische, hinten, 1); gewachsen++; p = suchePlatz(z, tische, t, true); }
      if (p) { t.col = p.c; t.row = p.r; }
    }
    return gewachsen;
  };

  SP.layout = function (raum) {
    const k = +raum.gruppengroesse || 4;
    const typen = {
      gruppe: Array.from({ length: +raum.gruppen || 0 }, () => ({ typ: "gruppe", plaetze: k })),
      partner: Array.from({ length: +raum.partner || 0 }, () => ({ typ: "partner", plaetze: 2 })),
      einzel: Array.from({ length: +raum.einzel || 0 }, () => ({ typ: "einzel", plaetze: 1 }))
    };
    let liste;
    if (raum.anordnung === "gruppen-vorne") liste = [...typen.gruppe, ...typen.partner, ...typen.einzel];
    else if (raum.anordnung === "gemischt") {
      liste = [];
      const q = [typen.einzel, typen.partner, typen.gruppe].map((a) => a.slice());
      while (q.some((a) => a.length)) q.forEach((a) => a.length && liste.push(a.shift()));
    } else liste = [...typen.einzel, ...typen.partner, ...typen.gruppe];
    const zaehler = { gruppe: 0, partner: 0, einzel: 0 };
    liste.forEach((t) => { t.id = t.typ[0] + ++zaehler[t.typ]; t.col = null; t.row = null; t.rot = 0; });
    raum.tische = liste;
    return SP.platziere(raum);
  };

  /* ---------- 3. Kontext für die Bewertung ---------- */
  SP.kontext = function (raum, namen, wMap) {
    const z = raum.zimmer, f = SP.front(z);
    const n = extent(z, f), drittel = Math.max(1, Math.round(n / 3));
    const zoneReihe = (c, r) => {
      const d = tiefe(z, c, r, f);
      return n === 1 ? "vorne" : d < drittel ? "vorne" : d >= n - drittel ? "hinten" : "mitte";
    };
    const abstand = (c, r, typ) => {
      let m = Infinity;
      SP.SEITEN.forEach((w) => (z.waende[w] || []).forEach((v, i) => {
        if (v !== typ) return;
        const d = w === "oben" ? r + 0.5 * Math.abs(c - i) : w === "unten" ? z.reihen - 1 - r + 0.5 * Math.abs(c - i)
          : w === "links" ? c + 0.5 * Math.abs(r - i) : z.spalten - 1 - c + 0.5 * Math.abs(r - i);
        m = Math.min(m, d);
      }));
      return m;
    };
    const lim = Math.max(2, Math.round(Math.min(z.spalten, z.reihen) / 3));
    const zoneOrt = (c, r) => {
      const dF = abstand(c, r, "fenster"), dS = abstand(c, r, "schrank");
      if (dF < dS && dF < lim) return "fenster";
      if (dS < dF && dS < lim) return "schrank";
      return "mitte";
    };
    const lateral = f === "oben" || f === "unten" ? "x" : "y";

    const seats = [];
    (raum.tische || []).forEach((t) => {
      if (t.col == null) return;
      for (let i = 0; i < t.plaetze; i++) {
        const p = SP.sitzFeld(t, i), c = t.col + p.x, r = t.row + p.y;
        seats.push({ t: t.id, i, typ: t.typ, col: c, row: r, ort: zoneOrt(c, r), reihe: zoneReihe(c, r) });
      }
    });
    const S = seats.length;
    const neben = [], nah = [];
    for (let a = 0; a < S; a++) {
      neben.push(new Uint8Array(S)); nah.push(new Uint8Array(S));
      for (let b = 0; b < S; b++) {
        if (a === b) continue;
        const A = seats[a], B = seats[b];
        const gleich = A.t === B.t;
        const dc = Math.abs(A.col - B.col), dr = Math.abs(A.row - B.row);
        // an verschiedenen Tischen «nebeneinander» = direkt seitlich angrenzend
        const seitlich = lateral === "x" ? dr === 0 && dc === 1 : dc === 0 && dr === 1;
        neben[a][b] = (gleich && A.typ !== "einzel") || (!gleich && seitlich) ? 1 : 0;
        nah[a][b] = gleich || Math.max(dc, dr) <= 2 ? 1 : 0;
      }
    }
    const idx = {};
    namen.forEach((n, i) => (idx[n] = i));
    const regeln = raum.regeln || { vorne: [], getrennt: [] };
    const vorneSet = new Set((regeln.vorne || []).filter((n) => n in idx).map((n) => idx[n]));
    const getrennt = (regeln.getrennt || []).filter((p) => p[0] in idx && p[1] in idx).map((p) => [idx[p[0]], idx[p[1]]]);
    const tischPflicht = new Array(namen.length).fill(null);
    Object.entries(regeln.tisch || {}).forEach(([n, typ]) => { if (n in idx && typ) tischPflicht[idx[n]] = typ; });
    const studs = namen.map((n) => {
      const d = wMap[n] || {};
      const t = d.tisch || {};
      return {
        name: n, hatDaten: !!wMap[n],
        erste: t.erste || null, auch: new Set(t.auch || []),
        wunsch: (d.wunsch || []).filter((x) => x && x in idx && x !== n).map((x) => idx[x]),
        tabu: (d.tabu || []).filter((x) => x && x in idx && x !== n).map((x) => idx[x]),
        ort: d.ort && d.ort !== "egal" ? d.ort : null,
        reihe: d.reihe && d.reihe !== "egal" ? d.reihe : null
      };
    });
    return { seats, neben, nah, studs, namen, idx, vorneSet, getrennt, tischPflicht };
  };

  /* ---------- 4. Bewertung ---------- */
  function score(ctx, seatOf) {
    const W = SP.W, { seats, neben, nah, studs, vorneSet, getrennt, tischPflicht } = ctx;
    let total = 0;
    for (let s = 0; s < studs.length; s++) {
      const st = studs[s], a = seatOf[s], seat = seats[a];
      if (st.erste) total += seat.typ === st.erste ? W.tischErste : st.auch.has(seat.typ) ? W.tischAuch : W.tischNein;
      if (st.wunsch.length) {
        let any = false;
        for (let j = 0; j < st.wunsch.length; j++)
          if (neben[a][seatOf[st.wunsch[j]]]) { total += j === 0 ? W.wunsch1 : W.wunsch2; any = true; }
        if (!any) total += W.keinWunsch;
      }
      for (let j = 0; j < st.tabu.length; j++) {
        const b = seatOf[st.tabu[j]];
        if (neben[a][b]) total += W.tabuNeben; else if (nah[a][b]) total += W.tabuNah;
      }
      if (st.ort && seat.ort === st.ort) total += W.ort;
      if (st.reihe && seat.reihe === st.reihe) total += W.reihe;
      if (vorneSet.has(s) && seat.reihe !== "vorne") total += W.lpVorne;
      if (tischPflicht[s] && seat.typ !== tischPflicht[s]) total += W.lpTisch;
    }
    for (const [x, y] of getrennt) {
      const a = seatOf[x], b = seatOf[y];
      if (neben[a][b]) total += W.lpGetrenntNeben; else if (nah[a][b]) total += W.lpGetrenntNah;
    }
    return total;
  }

  /* ---------- 5. Ausknobeln (Simulated Annealing) ---------- */
  // fixiert: { name: seatIndex }
  SP.optimieren = function (ctx, fixiert, opt) {
    opt = opt || {};
    const S = ctx.seats.length, N = ctx.studs.length;
    if (N > S) throw new Error(`Zu wenig Plätze: ${N} Schüler:innen, aber nur ${S} Plätze.`);
    const iters = opt.iter || 60000, restarts = opt.restarts || 8;
    const T0 = 14, T1 = 0.05, alpha = Math.pow(T1 / T0, 1 / iters);
    const fixSeats = new Set(), fixStuds = new Set();
    Object.entries(fixiert || {}).forEach(([n, a]) => {
      if (n in ctx.idx && a < S && !fixSeats.has(a)) { fixSeats.add(a); fixStuds.add(ctx.idx[n]); }
    });
    const frei = [];
    for (let a = 0; a < S; a++) if (!fixSeats.has(a)) frei.push(a);
    const F = frei.length;

    let best = null, bestScore = -Infinity;
    for (let r = 0; r < restarts; r++) {
      const content = new Int16Array(S).fill(-1);
      const seatOf = new Int16Array(N);
      Object.entries(fixiert || {}).forEach(([n, a]) => {
        if (n in ctx.idx && fixSeats.has(a)) { content[a] = ctx.idx[n]; seatOf[ctx.idx[n]] = a; }
      });
      const beweglich = [];
      for (let s = 0; s < N; s++) if (!fixStuds.has(s)) beweglich.push(s);
      const pos = frei.slice();
      for (let i = pos.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [pos[i], pos[j]] = [pos[j], pos[i]]; }
      // Personen mit Tisch-Vorgabe zuerst an einen passenden Tisch setzen
      const genommen = new Set();
      const reihenfolge = beweglich.filter((s) => ctx.tischPflicht[s]).concat(beweglich.filter((s) => !ctx.tischPflicht[s]));
      reihenfolge.forEach((s) => {
        const typ = ctx.tischPflicht[s];
        let a = typ ? pos.find((x) => !genommen.has(x) && ctx.seats[x].typ === typ) : undefined;
        if (a === undefined) a = pos.find((x) => !genommen.has(x));
        genommen.add(a); content[a] = s; seatOf[s] = a;
      });

      let cur = score(ctx, seatOf), T = T0;
      for (let it = 0; it < iters; it++, T *= alpha) {
        const a = frei[(Math.random() * F) | 0], b = frei[(Math.random() * F) | 0];
        if (a === b) continue;
        const sa = content[a], sb = content[b];
        if (sa < 0 && sb < 0) continue;
        content[a] = sb; content[b] = sa;
        if (sa >= 0) seatOf[sa] = b;
        if (sb >= 0) seatOf[sb] = a;
        const ns = score(ctx, seatOf), d = ns - cur;
        if (d >= 0 || Math.random() < Math.exp(d / T)) cur = ns;
        else {
          content[a] = sa; content[b] = sb;
          if (sa >= 0) seatOf[sa] = a;
          if (sb >= 0) seatOf[sb] = b;
        }
      }
      if (cur > bestScore) { bestScore = cur; best = Array.from(content); }
    }
    return { content: best, score: bestScore };
  };

  /* ---------- Umwandeln Plan <-> Sitzindex ---------- */
  SP.contentZuSitze = function (ctx, content) {
    const sitze = {};
    ctx.seats.forEach((st, a) => {
      (sitze[st.t] = sitze[st.t] || [])[st.i] = content[a] >= 0 ? ctx.namen[content[a]] : null;
    });
    return sitze;
  };
  SP.seatIndex = function (ctx, tid, i) {
    return ctx.seats.findIndex((s) => s.t === tid && s.i === i);
  };
  SP.seatOfAusSitze = function (ctx, sitze) {
    const seatOf = new Int16Array(ctx.studs.length).fill(-1);
    ctx.seats.forEach((st, a) => {
      const n = sitze && sitze[st.t] && sitze[st.t][st.i];
      if (n != null && n in ctx.idx) seatOf[ctx.idx[n]] = a;
    });
    return seatOf;
  };

  /* ---------- 6. Auswertung (für die Anzeige) ---------- */
  SP.auswerten = function (ctx, sitze) {
    const seatOf = SP.seatOfAusSitze(ctx, sitze);
    const { seats, neben, nah, studs, vorneSet, getrennt, tischPflicht } = ctx;
    const pro = {};
    const stats = { n: studs.length, mitDaten: 0, tischErste: 0, tischAuch: 0, minEinWunsch: 0, beideWuensche: 0, mitWunsch: 0, tabuKonflikte: 0, lpKonflikte: 0, ohnePlatz: 0 };
    studs.forEach((st, s) => {
      const a = seatOf[s];
      if (a < 0) { stats.ohnePlatz++; pro[st.name] = { ohnePlatz: true }; return; }
      const seat = seats[a];
      if (st.hatDaten) stats.mitDaten++;
      const d = { tisch: null, wuensche: [], tabus: [], ort: null, reihe: null, vorne: null, pflicht: null, pflichtTyp: tischPflicht[s] };
      if (st.erste) {
        d.tisch = seat.typ === st.erste ? "erste" : st.auch.has(seat.typ) ? "auch" : "nein";
        if (d.tisch === "erste") stats.tischErste++;
        if (d.tisch === "auch") stats.tischAuch++;
      }
      st.wunsch.forEach((w) => {
        const b = seatOf[w];
        d.wuensche.push({ name: ctx.namen[w], ok: b >= 0 && !!neben[a][b] });
      });
      st.tabu.forEach((w) => {
        const b = seatOf[w];
        const lvl = b < 0 ? 0 : neben[a][b] ? 2 : nah[a][b] ? 1 : 0;
        d.tabus.push({ name: ctx.namen[w], lvl });
        if (lvl === 2) stats.tabuKonflikte++;
      });
      if (st.ort) d.ort = seat.ort === st.ort;
      if (st.reihe) d.reihe = seat.reihe === st.reihe;
      if (vorneSet.has(s)) { d.vorne = seat.reihe === "vorne"; if (!d.vorne) stats.lpKonflikte++; }
      if (tischPflicht[s]) { d.pflicht = seat.typ === tischPflicht[s]; if (!d.pflicht) stats.lpKonflikte++; }
      const wOk = d.wuensche.filter((w) => w.ok).length;
      if (st.wunsch.length) {
        stats.mitWunsch++;
        if (wOk >= 1) stats.minEinWunsch++;
        if (wOk >= 2 || (wOk >= 1 && st.wunsch.length === 1)) stats.beideWuensche++;
      }
      d.hatDaten = st.hatDaten; d.wOk = wOk;
      d.ort_seat = seat.ort; d.reihe_seat = seat.reihe; d.typ_seat = seat.typ;
      pro[st.name] = d;
    });
    // Liste aller verletzten Vorgaben (für die Anzeige)
    stats.verletzt = [];
    studs.forEach((st) => {
      const d = pro[st.name];
      if (!d || d.ohnePlatz) return;
      if (d.pflicht === false) stats.verletzt.push(`${st.name} sitzt nicht am ${SP.TYP_LABEL[d.pflichtTyp]}`);
      if (d.vorne === false) stats.verletzt.push(`${st.name} sitzt nicht vorne`);
    });
    getrennt.forEach(([x, y]) => {
      const a = seatOf[x], b = seatOf[y];
      if (a >= 0 && b >= 0 && neben[a][b]) {
        stats.lpKonflikte++;
        stats.verletzt.push(`${ctx.namen[x]} und ${ctx.namen[y]} sitzen nebeneinander`);
        [[x, y], [y, x]].forEach(([p, q]) => {
          const d = pro[ctx.namen[p]];
          if (d && !d.ohnePlatz) (d.getrenntVerletzt = d.getrenntVerletzt || []).push(ctx.namen[q]);
        });
      }
    });
    // Farbe: grün = Tischform oder Wunschperson erfüllt, gelb = teilweise, rot = nichts erfüllt
    const getrenntPers = new Set(getrennt.flat().map((i) => ctx.namen[i]));
    studs.forEach((st) => {
      const d = pro[st.name];
      if (!d || d.ohnePlatz) return;
      const k = [];
      if (st.hatDaten) {
        if (d.tisch !== null) k.push(d.tisch !== "nein");
        if (d.wuensche.length) k.push(d.wOk > 0);
        if (d.tabus.length) k.push(!d.tabus.some((t) => t.lvl === 2));
        if (d.ort !== null) k.push(d.ort);
        if (d.reihe !== null) k.push(d.reihe);
      }
      if (d.pflicht !== null) k.push(d.pflicht);
      if (d.vorne !== null) k.push(d.vorne);
      if (getrenntPers.has(st.name)) k.push(!(d.getrenntVerletzt || []).length);
      const ok = k.filter(Boolean).length;
      // Grün, sobald die Wunsch-Tischform ODER eine Wunschperson erfüllt ist
      // (ausser «lieber nicht» oder eine Vorgabe ist verletzt: dann höchstens gelb)
      const hauptwunsch = d.tisch === "erste" || d.wOk > 0;
      const verletzt = d.tabus.some((t) => t.lvl === 2) || d.pflicht === false || d.vorne === false || (d.getrenntVerletzt || []).length > 0;
      if (!k.length) d.stufe = -1;
      else if ((hauptwunsch || ok === k.length) && !verletzt) d.stufe = 3;
      else if (ok === 0) d.stufe = 0;
      else d.stufe = 2;
    });
    stats.score = score(ctx, Array.from(seatOf).map((v) => (v < 0 ? 0 : v)));
    return { pro, stats };
  };

  window.SP = SP;
})();
