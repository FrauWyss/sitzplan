/* ===========================================================
   Bereich für die Lehrperson
   =========================================================== */
(function () {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const T = SP.TYP_KURZ;

  let klassen = [], k = null, wRows = [], wMap = {};
  let tab = "klasse", sel = null, moveMode = false, moveSel = null;

  /* ---------------- Start ---------------- */
  async function init() {
    if (DB.konfigFehler) banner(DB.konfigFehler, true);
    else if (!DB.online) banner("🧪 <b>Demo-Modus:</b> Alles wird nur in diesem Browser gespeichert und die Schüler:innen können noch nicht von ihren Geräten aus antworten. Zum Ausprobieren perfekt. Für den echten Einsatz: <a href='anleitung.html#einrichten'>Supabase einrichten</a>.");
    const s = await DB.session();
    if (!s) { $("#login").hidden = false; return; }
    $("#login").hidden = true;
    // Ist das Konto freigeschaltet?
    let st;
    try { st = await DB.status(); } catch (e) { banner("Status konnte nicht geladen werden: " + esc(e.message) + ". Ist das Datenbank-Update ausgeführt?", true); st = { freigeschaltet: true, name: "" }; }
    if (!st.freigeschaltet) {
      const meta = (s.user && s.user.user_metadata) || {};
      if (meta.registrierungscode) {
        try { await DB.freischalten(meta.registrierungscode, meta.anzeige_name); st = await DB.status(); } catch (e) {}
      }
      if (!st.freigeschaltet) {
        $("#fName").value = meta.anzeige_name || "";
        $("#freischalten").hidden = false;
        $("#btnLogout").hidden = false;
        return;
      }
    }
    meinName = st.name || "";
    $("#freischalten").hidden = true;
    $("#btnLogout").hidden = !DB.online;
    $("#btnPw").hidden = !DB.online;
    if (DB.online && s.user) { $("#lpUser").textContent = s.user.email; $("#lpUser").hidden = false; }
    $("#app").hidden = false;
    await ladeKlassen(localStorage.getItem("sp_lp_klasse"));
  }
  let meinName = "";

  // Anmelden / Konto erstellen umschalten
  $$("[data-lt]").forEach((b) => b.addEventListener("click", () => {
    $$("[data-lt]").forEach((x) => x.classList.toggle("aktiv", x === b));
    $("#loginForm").hidden = b.dataset.lt !== "anmelden";
    $("#regForm").hidden = b.dataset.lt !== "registrieren";
  }));
  $("#regForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    $("#regFehler").textContent = "";
    const name = $("#rName").value.trim(), email = $("#rEmail").value.trim(), pw = $("#rPw").value, code = $("#rCode").value.trim();
    if (!name || !email || pw.length < 6 || !code) return ($("#regFehler").textContent = "Bitte alle Felder ausfüllen (Passwort mindestens 6 Zeichen).");
    try {
      const r = await DB.registrieren(email, pw, code, name);
      if (r.bestaetigen) {
        $("#regForm").innerHTML = `<h2>Fast geschafft</h2><p>Wir haben dir eine E-Mail an <b>${esc(email)}</b> geschickt. Klicke auf den Link darin und melde dich danach hier an.</p>`;
        return;
      }
      location.reload();
    } catch (err) { $("#regFehler").textContent = err.message; }
  });
  $("#freiForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    $("#freiFehler").textContent = "";
    try { await DB.freischalten($("#fCode").value.trim(), $("#fName").value.trim()); location.reload(); }
    catch (err) { $("#freiFehler").textContent = err.message; }
  });
  // Passwort ändern
  $("#btnPw").addEventListener("click", () => { $("#pwFehler").textContent = ""; $("#pwForm").reset(); $("#pwOverlay").hidden = false; });
  $("#pwAbbr").addEventListener("click", () => ($("#pwOverlay").hidden = true));
  $("#pwForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const a = $("#pwNeu").value, b = $("#pwNeu2").value;
    if (a !== b) return ($("#pwFehler").textContent = "Die beiden Passwörter sind nicht gleich.");
    try { await DB.passwortAendern(a); $("#pwOverlay").hidden = true; toast("Passwort geändert"); }
    catch (err) { $("#pwFehler").textContent = err.message; }
  });

  $("#loginForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    $("#loginFehler").textContent = "";
    try {
      await DB.login($("#email").value.trim(), $("#pw").value);
      $("#login").hidden = true;
      init();
    } catch (err) { $("#loginFehler").textContent = err.message; }
  });
  $("#btnLogout").addEventListener("click", async () => { await DB.logout(); location.reload(); });

  function banner(html, err) {
    const b = $("#banner"); b.innerHTML = html; b.hidden = false; b.classList.toggle("error", !!err);
  }
  let toastTimer;
  function toast(msg) {
    const t = $("#toast"); t.textContent = msg; t.classList.add("show");
    clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove("show"), 2200);
  }

  /* ---------------- Klassen ---------------- */
  async function ladeKlassen(waehleId) {
    try { klassen = await DB.klassen(); } catch (e) { banner("Klassen konnten nicht geladen werden: " + esc(e.message), true); return; }
    const sel = $("#klasseWahl");
    sel.innerHTML = klassen.map((x) => `<option value="${x.id}">${esc(x.name)} (${esc(x.code)})</option>`).join("");
    $("#leer").hidden = klassen.length > 0;
    $("#klassenInhalt").hidden = klassen.length === 0;
    sel.hidden = klassen.length === 0;
    if (!klassen.length) { k = null; return; }
    const id = klassen.some((x) => x.id === waehleId) ? waehleId : klassen[klassen.length - 1].id;
    sel.value = id;
    await waehleKlasse(id);
  }
  $("#klasseWahl").addEventListener("change", (e) => waehleKlasse(e.target.value));

  async function waehleKlasse(id) {
    const x = klassen.find((x) => x.id === id);
    k = JSON.parse(JSON.stringify(x));
    k.raum = Object.assign(SP.standardRaum(), k.raum || {});
    k.raum.regeln = Object.assign({ vorne: [], getrennt: [], tisch: {} }, k.raum.regeln || {});
    if (!k.raum.zimmer) {
      k.raum.zimmer = SP.standardZimmer();
      (k.raum.tische || []).forEach((t) => { t.col = null; t.row = null; });
      if ((k.raum.tische || []).length) SP.platziere(k.raum);
    } else if (k.raum.zimmer.v !== SP.ZIMMER_VERSION) {
      SP.zimmerUmrechnen(k.raum); // altes Raster (1 Feld = 1 Tisch) übernehmen
    }
    localStorage.setItem("sp_lp_klasse", id);
    sel = null; moveSel = null; moveMode = false;
    await ladeWuensche();
    renderAlles();
  }

  async function ladeWuensche() {
    try { wRows = await DB.wuensche(k.id); } catch (e) { wRows = []; toast("Wünsche konnten nicht geladen werden"); }
    wMap = {};
    wRows.forEach((w) => { if (k.schueler.includes(w.name)) wMap[w.name] = w.daten; });
  }

  function neuerCode(name) {
    const z = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    const basis = String(name || "KL").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 5) || "KL";
    return basis + "-" + z[(Math.random() * z.length) | 0] + z[(Math.random() * z.length) | 0];
  }

  async function neueKlasse() {
    const name = prompt("Name der neuen Klasse (z. B. B1a):");
    if (!name) return;
    try {
      const neu = await DB.klasseSpeichern({ name: name.trim(), code: neuerCode(name), schueler: [], offen: true, raum: Object.assign(SP.standardRaum(), { zimmer: SP.standardZimmer() }), plan: null });
      await ladeKlassen(neu.id);
      zeigeTab("klasse");
      $("#kListe").focus();
      toast("Klasse erstellt. Jetzt die Namen eintragen.");
    } catch (e) { alert(e.message); }
  }
  $("#btnNeu").addEventListener("click", neueKlasse);
  $("#btnBeispiel").addEventListener("click", beispielKlasse);
  $$("#leer [data-act]").forEach((b) => b.addEventListener("click", () => (b.dataset.act === "neu" ? neueKlasse() : beispielKlasse())));

  let speichernTimer;
  function speichereStill() {
    clearTimeout(speichernTimer);
    speichernTimer = setTimeout(async () => {
      try {
        await DB.klasseSpeichern(k);
        const i = klassen.findIndex((x) => x.id === k.id);
        if (i >= 0) klassen[i] = JSON.parse(JSON.stringify(k));
      } catch (e) { toast("⚠ Nicht gespeichert: " + e.message); }
    }, 500);
  }

  /* ---------------- Tabs ---------------- */
  $$("#tabs button").forEach((b) => b.addEventListener("click", () => zeigeTab(b.dataset.tab)));
  function zeigeTab(t) {
    tab = t;
    $$("#tabs button").forEach((b) => b.classList.toggle("active", b.dataset.tab === t));
    $$("section.tab").forEach((s) => (s.hidden = s.dataset.tab !== t));
    renderTab();
    window.scrollTo({ top: 0 });
  }
  function renderAlles() {
    renderKlasse();
    renderBadge();
    renderTab();
  }
  function renderTab() {
    if (!k) return;
    if (tab === "wuensche") renderWuensche();
    if (tab === "zimmer") renderZimmer();
    if (tab === "tische") renderTische();
    if (tab === "plan") renderPlan();
  }
  function renderBadge() {
    const n = k.schueler.length, a = Object.keys(wMap).length;
    $("#badgeW").textContent = `${a}/${n}`;
  }

  /* ---------------- TAB 1: Klasse ---------------- */
  function renderKlasse() {
    $("#lpName").value = meinName;
    $("#kName").value = k.name;
    $("#kCode").value = k.code;
    $("#kListe").value = k.schueler.join("\n");
    $("#kOffen").checked = !!k.offen;
    zaehleNamen();
    renderShare();
  }
  function parseNamen() {
    const seen = new Set();
    return $("#kListe").value.split(/\n/).map((s) => s.trim().replace(/\s+/g, " ")).filter((s) => s && !seen.has(s) && seen.add(s));
  }
  function zaehleNamen() { $("#kAnzahl").textContent = parseNamen().length + " Schüler:innen"; }
  $("#kListe").addEventListener("input", zaehleNamen);
  $("#btnCodeNeu").addEventListener("click", () => ($("#kCode").value = neuerCode($("#kName").value)));

  $("#btnSpeichern").addEventListener("click", async () => {
    $("#kFehler").textContent = "";
    const namen = parseNamen();
    const code = $("#kCode").value.trim().toUpperCase();
    if (!$("#kName").value.trim()) return ($("#kFehler").textContent = "Bitte einen Namen für die Klasse eingeben.");
    if (!/^[A-Z0-9-]{3,20}$/.test(code)) return ($("#kFehler").textContent = "Der Code darf nur Buchstaben, Zahlen und - enthalten (3 bis 20 Zeichen).");
    const alt = k.schueler.join("|");
    k.name = $("#kName").value.trim(); k.code = code; k.schueler = namen; k.offen = $("#kOffen").checked;
    if (alt !== namen.join("|")) {
      // Regeln aufräumen; Sitzplan nur behalten, wenn er noch passt
      k.raum.regeln.vorne = k.raum.regeln.vorne.filter((n) => namen.includes(n));
      k.raum.regeln.getrennt = k.raum.regeln.getrennt.filter((p) => namen.includes(p[0]) && namen.includes(p[1]));
      Object.keys(k.raum.regeln.tisch || {}).forEach((n) => { if (!namen.includes(n)) delete k.raum.regeln.tisch[n]; });
      if (k.plan) k.plan = null;
    }
    try {
      const nn = $("#lpName").value.trim();
      if (nn !== meinName) { await DB.profilSetzen(nn); meinName = nn; }
      const gespeichert = await DB.klasseSpeichern(k);
      k.id = gespeichert.id;
      await ladeKlassen(k.id);
      toast("Gespeichert ✓");
    } catch (e) { $("#kFehler").textContent = e.message; }
  });

  $("#btnLoeschen").addEventListener("click", async () => {
    if (!confirm(`Klasse «${k.name}» mit allen Wünschen und dem Sitzplan endgültig löschen?`)) return;
    try { await DB.klasseLoeschen(k.id); await ladeKlassen(); toast("Klasse gelöscht"); } catch (e) { alert(e.message); }
  });

  function schuelerLink() {
    const basis = location.href.split(/[?#]/)[0].replace(/lehrperson\.html$/, "");
    return basis + "index.html?k=" + encodeURIComponent(k.code);
  }
  function qrSvg(text) {
    try { const q = qrcode(0, "M"); q.addData(text); q.make(); return q.createSvgTag({ cellSize: 4, margin: 2, scalable: true }); }
    catch (e) { return ""; }
  }
  function renderShare() {
    $("#shareCode").textContent = k.code;
    $("#shareLink").textContent = schuelerLink();
    $("#qr").innerHTML = qrSvg(schuelerLink());
  }
  $("#btnKopieren").addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(schuelerLink()); toast("Link kopiert ✓"); }
    catch (e) { prompt("Link kopieren:", schuelerLink()); }
  });
  $("#btnBeamer").addEventListener("click", () => {
    $("#ovTitel").textContent = `Sitzplan-Wünsche ${k.name}`;
    $("#ovQr").innerHTML = qrSvg(schuelerLink());
    $("#ovLink").textContent = schuelerLink().replace(/\?k=.*$/, "");
    $("#ovCode").textContent = k.code;
    $("#overlay").hidden = false;
  });
  $("#overlayZu").addEventListener("click", () => ($("#overlay").hidden = true));
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") $("#overlay").hidden = true; });

  /* ---------------- TAB 2: Wünsche ---------------- */
  $("#btnAktualisieren").addEventListener("click", async () => { await ladeWuensche(); renderBadge(); renderWuensche(); toast("Aktualisiert"); });
  $("#zeigeGeheim").addEventListener("change", () => { renderWuensche(); if (tab === "plan") renderDetail(); });
  const geheim = () => !$("#zeigeGeheim").checked;

  function tag(t, leicht) { return t ? `<span class="tag ${t} ${leicht ? "leicht" : ""}">${T[t]}</span>` : ""; }

  function renderWuensche() {
    const n = k.schueler.length, da = k.schueler.filter((x) => wMap[x]);
    $("#meterW").style.width = n ? (da.length / n) * 100 + "%" : "0";
    $("#wInfo").innerHTML = n ? `<b>${da.length} von ${n}</b> haben geantwortet.` + (da.length < n ? " Es fehlen noch:" : " Alle sind dabei! 🎉") : "Noch keine Schüler:innen eingetragen (Tab 1).";
    $("#fehlende").innerHTML = k.schueler.filter((x) => !wMap[x]).map((x) => `<span class="namechip missing">${esc(x)}</span>`).join("");

    const vorne = new Set(k.raum.regeln.vorne);
    const rowByName = {}; wRows.forEach((w) => (rowByName[w.name] = w));
    const blur = geheim() ? "secret" : "";
    let html = `<thead><tr><th>Name</th><th>Tischform</th><th>Wunschnachbar:innen</th><th>Lieber nicht 🔒</th><th>Platz</th><th>Bemerkung</th><th title="Muss vorne sitzen">vorne</th><th></th></tr></thead><tbody>`;
    k.schueler.forEach((name) => {
      const d = wMap[name], r = rowByName[name];
      if (!d) {
        html += `<tr class="fehlt"><td><b>${esc(name)}</b></td><td colspan="5">noch keine Antwort</td><td><input type="checkbox" data-vorne="${esc(name)}" ${vorne.has(name) ? "checked" : ""}></td><td></td></tr>`;
        return;
      }
      const wl = (d.wunsch || []).map((w) => {
        const gegen = wMap[w] && (wMap[w].wunsch || []).includes(name);
        return `${esc(w)}${gegen ? ' <span class="mutual" title="gegenseitig">↔</span>' : ""}`;
      }).join("<br>");
      const tl = (d.tabu || []).map(esc).join("<br>") || "–";
      html += `<tr>
        <td><b>${esc(name)}</b>${r && r.anzahl > 1 ? `<div class="small muted">${r.anzahl}× gesendet</div>` : ""}</td>
        <td>${tag(d.tisch && d.tisch.erste)}${((d.tisch && d.tisch.auch) || []).map((a) => tag(a, true)).join("")}${k.raum.regeln.tisch[name] ? `<div class="small" style="color:var(--blue-2);font-weight:600">Vorgabe: ${SP.TYP_LABEL[k.raum.regeln.tisch[name]]}</div>` : ""}</td>
        <td>${wl || "–"}</td>
        <td class="tabu-cell"><span class="${d.tabu && d.tabu.length ? blur : ""}">${tl}</span></td>
        <td>${SP.ORT_LABEL[d.ort] || "–"}<br><span class="muted small">${SP.REIHE_LABEL[d.reihe] || ""}</span></td>
        <td class="small">${esc(d.bemerkung || "")}</td>
        <td><input type="checkbox" data-vorne="${esc(name)}" ${vorne.has(name) ? "checked" : ""}></td>
        <td>${r ? `<button class="btn small ghost" data-del="${r.id}" title="Antwort löschen">✕</button>` : ""}</td></tr>`;
    });
    // Antworten von Namen, die nicht (mehr) in der Liste sind
    wRows.filter((w) => !k.schueler.includes(w.name)).forEach((w) => {
      html += `<tr class="fehlt"><td>${esc(w.name)}</td><td colspan="6">nicht mehr in der Klassenliste, wird ignoriert</td><td><button class="btn small ghost" data-del="${w.id}">✕</button></td></tr>`;
    });
    $("#wTabelle").innerHTML = html + "</tbody>";

    $$("#wTabelle [data-vorne]").forEach((c) => c.addEventListener("change", () => {
      const set = new Set(k.raum.regeln.vorne);
      c.checked ? set.add(c.dataset.vorne) : set.delete(c.dataset.vorne);
      k.raum.regeln.vorne = [...set];
      speichereStill(); renderRegeln();
    }));
    $$("#wTabelle [data-del]").forEach((b) => b.addEventListener("click", async () => {
      if (!confirm("Diese Antwort löschen?")) return;
      try { await DB.wunschLoeschen(b.dataset.del); await ladeWuensche(); renderBadge(); renderWuensche(); } catch (e) { alert(e.message); }
    }));
    renderRegeln();
  }

  function renderRegeln() {
    const R = k.raum.regeln;
    const opts = '<option value="">Person …</option>' + k.schueler.map((n) => `<option>${esc(n)}</option>`).join("");
    ["#p1", "#g1", "#g2", "#v1"].forEach((id) => ($(id).innerHTML = opts));
    const leer = '<li class="leer muted small">keine</li>';
    $("#pflichtListe").innerHTML = Object.entries(R.tisch).map(([n, t]) =>
      `<li><span><b>${esc(n)}</b> an ${SP.TYP_LABEL[t]}</span><button class="btn small ghost" data-rmp="${esc(n)}">entfernen</button></li>`).join("") || leer;
    $("#getrenntListe").innerHTML = R.getrennt.map((p, i) =>
      `<li><span><b>${esc(p[0])}</b> und <b>${esc(p[1])}</b></span><button class="btn small ghost" data-rm="${i}">entfernen</button></li>`).join("") || leer;
    $("#vorneListe").innerHTML = R.vorne.map((n) =>
      `<li><span><b>${esc(n)}</b></span><button class="btn small ghost" data-rmv="${esc(n)}">entfernen</button></li>`).join("") || leer;
    $$("#pflichtListe [data-rmp]").forEach((b) => b.addEventListener("click", () => { delete R.tisch[b.dataset.rmp]; regelGeaendert(); }));
    $$("#getrenntListe [data-rm]").forEach((b) => b.addEventListener("click", () => { R.getrennt.splice(+b.dataset.rm, 1); regelGeaendert(); }));
    $$("#vorneListe [data-rmv]").forEach((b) => b.addEventListener("click", () => { R.vorne = R.vorne.filter((n) => n !== b.dataset.rmv); regelGeaendert(); renderWuensche(); }));
  }
  function regelGeaendert() { speichereStill(); renderWuensche(); }
  $("#btnPflicht").addEventListener("click", () => {
    const n = $("#p1").value, t = $("#pTyp").value;
    if (!n) return toast("Bitte eine Person wählen");
    k.raum.regeln.tisch[n] = t; regelGeaendert();
    const fehlt = SP.vorgabenPruefen(k.raum, k.schueler);
    if (k.raum.tische.length && fehlt.length) toast(`Achtung: zu wenig Plätze an ${SP.TYP_LABEL[fehlt[0].typ]}en, im Tab «Tische» ergänzen`);
  });
  $("#btnGetrennt").addEventListener("click", () => {
    const a = $("#g1").value, b = $("#g2").value;
    if (!a || !b || a === b) return toast("Bitte zwei verschiedene Personen wählen");
    if (k.raum.regeln.getrennt.some((p) => (p[0] === a && p[1] === b) || (p[0] === b && p[1] === a))) return;
    k.raum.regeln.getrennt.push([a, b]); regelGeaendert();
  });
  $("#btnVorne").addEventListener("click", () => {
    const n = $("#v1").value;
    if (!n || k.raum.regeln.vorne.includes(n)) return;
    k.raum.regeln.vorne.push(n); regelGeaendert(); renderWuensche();
  });

  /* ---------------- TAB 3: Tische ---------------- */
  function renderTische() {
    const r = k.raum;
    $("#oGG").value = String(r.gruppengroesse);
    $("#oMaxE").value = r.maxEinzel; $("#oMaxT").value = r.maxTische;
    $("#oAnordnung").value = r.anordnung;
    $("#lblGG").textContent = r.gruppengroesse;
    $("#vGruppen").textContent = r.gruppen; $("#vPartner").textContent = r.partner; $("#vEinzel").textContent = r.einzel;

    const v = SP.vorschlag(k.schueler, wMap, r);
    if (v && !(+r.gruppen + +r.partner + +r.einzel)) { setzeTische(v.gruppen, v.partner, v.einzel); return; }
    const antw = Object.keys(wMap).length;
    if (!k.schueler.length) $("#vorschlag").innerHTML = "<b>Zuerst die Klassenliste eintragen (Tab 1).</b>";
    else if (!v) $("#vorschlag").innerHTML = "Mit diesen Einschränkungen finde ich keine passende Aufteilung. Bitte «Max. Tische» oder «Max. Einzeltische» lockern.";
    else {
      const gleich = v.gruppen === +r.gruppen && v.partner === +r.partner && v.einzel === +r.einzel;
      $("#vorschlag").innerHTML = `
        <h3>Vorschlag: ${v.gruppen} Gruppentische, ${v.partner} Partnertische, ${v.einzel} Einzeltische</h3>
        <div>Gewünscht bzw. von dir vorgegeben (1. Wahl): ${v.anzahl.gruppe}× Gruppe, ${v.anzahl.partner}× Partner, ${v.anzahl.einzel}× Einzel${antw < k.schueler.length ? `, ${k.schueler.length - antw} ohne Antwort` : ""}.</div>
        <div>Damit bekommen <b>${v.erste}</b> ihre erste Wahl${v.auch ? `, <b>${v.auch}</b> eine Tischform, die für sie auch okay ist` : ""}${v.nein ? `, <b>${v.nein}</b> leider nicht` : ""}. ${v.plaetze} Plätze für ${v.n} Personen.</div>
        <div class="btnrow">${gleich ? '<span class="tag partner">✓ übernommen</span>' : '<button class="btn teal small" id="btnVorschlag">Vorschlag übernehmen</button>'}</div>`;
      const b = $("#btnVorschlag");
      if (b) b.addEventListener("click", () => setzeTische(v.gruppen, v.partner, v.einzel));
    }
    const p = SP.plaetze(r), n = k.schueler.length;
    const pi = $("#platzinfo");
    pi.textContent = `${p} Plätze für ${n} Schüler:innen` + (p < n ? `: es fehlen ${n - p} Plätze!` : p > n ? ` (${p - n} frei)` : " ✓");
    pi.classList.toggle("warn", p < n);
    const fehlt = SP.vorgabenPruefen(r, k.schueler);
    if (fehlt.length) {
      pi.innerHTML = esc(pi.textContent) + "<br>Deine Vorgaben passen nicht: " + fehlt.map((f) => `${f.muss} Personen müssen an ${SP.TYP_LABEL[f.typ]}e, es gibt aber nur ${f.hat} Plätze`).join(", ") + ".";
      pi.classList.add("warn");
    }
    $("#btnWeiterPlan").disabled = p < n || n === 0;
    renderRaum($("#vorschau"), { vorschau: true });
  }

  function setzeTische(g, p, e) {
    const r = k.raum;
    r.gruppen = Math.max(0, g); r.partner = Math.max(0, p); r.einzel = Math.max(0, e);
    neuesLayout();
  }
  function neuesLayout() {
    const gewachsen = SP.layout(k.raum);
    if (gewachsen) toast("Zimmer um " + gewachsen + " Reihe(n) vergrössert, damit alle Tische Platz haben");
    else if (k.plan) toast("Tische geändert: Sitzplan neu ausknobeln");
    k.plan = null;
    speichereStill(); renderTische();
  }
  $$(".stepper button").forEach((b) => b.addEventListener("click", () => {
    const r = k.raum, key = b.dataset.st;
    r[key] = Math.max(0, (+r[key] || 0) + +b.dataset.d);
    neuesLayout();
  }));
  $("#oGG").addEventListener("change", (e) => { k.raum.gruppengroesse = +e.target.value; neuesLayout(); });
  $("#oMaxE").addEventListener("change", (e) => { k.raum.maxEinzel = e.target.value; speichereStill(); renderTische(); });
  $("#oMaxT").addEventListener("change", (e) => { k.raum.maxTische = e.target.value; speichereStill(); renderTische(); });
  $("#oAnordnung").addEventListener("change", (e) => { k.raum.anordnung = e.target.value; neuesLayout(); });
  $("#btnWeiterPlan").addEventListener("click", () => zeigeTab("plan"));

  /* ---------------- Raum zeichnen ---------------- */
  // o: { vorschau, edit, auswertung }
  function renderRaum(el, o) {
    o = o || {};
    const r = k.raum, z = r.zimmer;
    const cols = z.spalten, rows = z.reihen;
    const plan = o.vorschau || o.edit ? null : k.plan;
    const ausw = o.auswertung;
    const fix = new Set((plan && plan.fixiert) || []);
    const byPos = {};
    (r.tische || []).forEach((t) => { if (t.col != null) byPos[t.col + ":" + t.row] = t; });
    const pos = (c, rr) => `grid-column:${c};grid-row:${rr}`;
    let h = "";

    // Ecken
    [[1, 1], [cols + 2, 1], [1, rows + 2], [cols + 2, rows + 2]].forEach(([c, rr]) => (h += `<div class="ecke" style="${pos(c, rr)}"></div>`));
    // Wände
    SP.SEITEN.forEach((seite) => {
      const arr = z.waende[seite];
      arr.forEach((typ, i) => {
        const start = i === 0 || arr[i - 1] !== typ, ende = i === arr.length - 1 || arr[i + 1] !== typ;
        const label = typ !== "wand" && start ? SP.WAND[typ] : "";
        const p = seite === "oben" ? pos(i + 2, 1) : seite === "unten" ? pos(i + 2, rows + 2) : seite === "links" ? pos(1, i + 2) : pos(cols + 2, i + 2);
        h += `<div class="wseg ${seite} w-${typ}${start ? " s" : ""}${ende ? " e" : ""}" data-wand="${seite}:${i}" style="${p}" title="${esc(SP.WAND[typ])}"><span>${esc(label)}</span></div>`;
      });
    });
    // Boden: zuerst Tische (über mehrere Felder), dann alle freien Felder
    const bedeckt = new Set();
    (r.tische || []).forEach((t) => {
      if (t.col == null) return;
      const m = SP.mass(t);
      SP.felder(t, t.col, t.row).forEach((kk) => bedeckt.add(kk));
      let sitze = "";
      for (let i = 0; i < t.plaetze; i++) {
        const sp = SP.sitzFeld(t, i);
        const name = plan && plan.sitze && plan.sitze[t.id] ? plan.sitze[t.id][i] : null;
        const skey = t.id + ":" + i;
        let cls = "sitz" + (name ? "" : " frei") + (fix.has(skey) ? " fix" : "") + (sel && sel.t === t.id && sel.i === i ? " sel" : "");
        let marks = "";
        if (name && ausw && ausw.pro[name]) {
          const d = ausw.pro[name];
          if (d.stufe >= 0) cls += " lv" + d.stufe;
          const ok = d.wuensche.filter((w) => w.ok).length;
          if (ok) marks += `<i>♥${ok}</i>`;
          if (d.tabus.some((x) => x.lvl === 2)) marks += "<i class=\"bad\">⚠</i>";
          if (d.vorne === false || d.pflicht === false || (d.getrenntVerletzt || []).length) marks += "<i class=\"bad\">Vorgabe ✗</i>";
          if (sel && plan.sitze[sel.t]) {
            const sd = ausw.pro[plan.sitze[sel.t][sel.i]];
            if (sd && sd.wuensche && sd.wuensche.some((w) => w.name === name)) cls += " hl";
            if (sd && sd.tabus && !geheim() && sd.tabus.some((x) => x.name === name)) cls += " hl-bad";
          }
        }
        sitze += `<button class="${cls}" style="grid-column:${sp.x + 1};grid-row:${sp.y + 1}" data-t="${t.id}" data-i="${i}">${name ? esc(name) : o.vorschau || o.edit ? "" : "frei"}${marks ? `<span class="marks">${marks}</span>` : ""}</button>`;
      }
      const dreh = moveMode && !o.vorschau && !o.edit && t.typ !== "einzel" ? `<button class="dreh" data-dreh="${t.id}" title="Tisch drehen">↻</button>` : "";
      h += `<div class="tisch ${t.typ} ${t.rot ? "rot" : ""} ${moveSel === t.id ? "selected" : ""}" data-tisch="${t.id}"
        style="grid-column:${t.col + 2} / span ${m.w};grid-row:${t.row + 2} / span ${m.h}">
        <div class="sitze" style="grid-template-columns:repeat(${m.w},1fr);grid-template-rows:repeat(${m.h},1fr)">${sitze}</div>${dreh}</div>`;
    });
    for (let rr = 0; rr < rows; rr++)
      for (let c = 0; c < cols; c++) {
        const key = c + ":" + rr;
        if (bedeckt.has(key)) continue;
        const b = z.boden[key], p = pos(c + 2, rr + 2);
        if (b) {
          // Beschriftung nur im ersten Feld einer zusammenhängenden Fläche
          const label = z.boden[(c - 1) + ":" + rr] !== b && z.boden[c + ":" + (rr - 1)] !== b;
          const txt = b === "pult" ? "Pult" : o.edit ? "gesperrt" : "";
          h += `<div class="zelle ${b} ${z.boden[(c + 1) + ":" + rr] === b ? "nr" : ""} ${z.boden[c + ":" + (rr + 1)] === b ? "nb" : ""}" data-zelle="${key}" style="${p}">${label ? `<span>${txt}</span>` : ""}</div>`;
        } else h += `<div class="zelle leer" data-zelle="${key}" style="${p}"></div>`;
      }

    el.innerHTML = `<div class="raum ${moveMode && !o.vorschau && !o.edit ? "move-mode" : ""} ${o.edit ? "edit-mode" : ""}"
      style="grid-template-columns:26px repeat(${cols},minmax(0,1fr)) 26px;grid-template-rows:26px repeat(${rows},58px) 26px">${h}</div>`;

    if (o.vorschau) return;
    if (o.edit) {
      $$(".wseg", el).forEach((d) => d.addEventListener("click", () => zimmerKlickWand(d.dataset.wand)));
      $$(".zelle", el).forEach((d) => d.addEventListener("click", () => zimmerKlickBoden(d.dataset.zelle)));
      return;
    }
    $$(".sitz", el).forEach((b) => b.addEventListener("click", (e) => {
      if (moveMode) return;
      e.stopPropagation();
      klickSitz(b.dataset.t, +b.dataset.i);
    }));
    if (moveMode) {
      $$(".tisch", el).forEach((d) => d.addEventListener("click", (e) => { e.stopPropagation(); klickTisch(d.dataset.tisch); }));
      $$(".zelle.leer", el).forEach((d) => d.addEventListener("click", () => klickSlot(d.dataset.zelle)));
      $$(".dreh", el).forEach((d) => d.addEventListener("click", (e) => { e.stopPropagation(); drehen(d.dataset.dreh); }));
    }
  }

  /* ---------------- TAB 3: Zimmer ---------------- */
  let wz = "fenster";
  const WAND_WZ = Object.keys(SP.WAND), BODEN_WZ = ["pult", "sperr", "leer"];
  $$(".wz").forEach((b) => b.addEventListener("click", () => { wz = b.dataset.wz; renderWerkzeug(); }));
  function renderWerkzeug() { $$(".wz").forEach((b) => b.classList.toggle("aktiv", b.dataset.wz === wz)); }

  function renderZimmer() {
    const z = k.raum.zimmer;
    $("#zBreite").textContent = z.spalten;
    $("#zTiefe").textContent = z.reihen;
    renderWerkzeug();
    const andere = klassen.filter((x) => x.id !== k.id && x.raum && x.raum.zimmer);
    $("#zimmerKopieren").innerHTML = `<option value="">Zimmer übernehmen von …</option>` +
      andere.map((x) => `<option value="${x.id}">${esc(x.name)}</option>`).join("");
    $("#zimmerKopieren").hidden = !andere.length;
    renderRaum($("#zimmerEditor"), { edit: true });
  }
  function zimmerGeaendert(msg) {
    const tischeVorher = JSON.stringify((k.raum.tische || []).map((t) => [t.col, t.row]));
    SP.platziere(k.raum);
    const umgestellt = tischeVorher !== JSON.stringify((k.raum.tische || []).map((t) => [t.col, t.row]));
    speichereStill(); renderZimmer();
    if (umgestellt) toast("Ein Tisch wurde auf ein freies Feld umgestellt");
    else if (msg) toast(msg);
  }
  function zimmerKlickWand(ref) {
    if (!WAND_WZ.includes(wz)) return toast("Dieses Werkzeug ist für den Boden. Klicke auf ein Feld im Zimmer.");
    const [seite, i] = ref.split(":");
    k.raum.zimmer.waende[seite][+i] = wz;
    zimmerGeaendert();
  }
  function zimmerKlickBoden(key) {
    if (!BODEN_WZ.includes(wz)) return toast("Dieses Werkzeug ist für die Wände. Klicke auf den Rand des Zimmers.");
    const z = k.raum.zimmer;
    if (wz === "leer") delete z.boden[key];
    else {
      z.boden[key] = wz;
    }
    zimmerGeaendert();
  }
  $$("[data-gr]").forEach((b) => b.addEventListener("click", () => {
    const ok = SP.zimmerAendern(k.raum.zimmer, k.raum.tische, b.dataset.gr, +b.dataset.d);
    if (!ok) return toast("Kleiner geht nicht");
    zimmerGeaendert();
  }));
  $("#zReset").addEventListener("click", () => {
    if (!confirm("Zimmer auf den Standard zurücksetzen? Wände, Pult und Sperrflächen gehen verloren.")) return;
    k.raum.zimmer = SP.standardZimmer(k.raum.zimmer.spalten, k.raum.zimmer.reihen);
    zimmerGeaendert("Zurückgesetzt");
  });
  $("#zimmerKopieren").addEventListener("change", (e) => {
    const x = klassen.find((x) => x.id === e.target.value);
    if (!x) return;
    k.raum.zimmer = JSON.parse(JSON.stringify(x.raum.zimmer));
    zimmerGeaendert("Zimmer von " + x.name + " übernommen");
  });
  $("#btnWeiterTische").addEventListener("click", () => zeigeTab("tische"));

  /* ---------------- TAB 5: Sitzplan ---------------- */
  function kontext() { return SP.kontext(k.raum, k.schueler, wMap); }

  function renderPlan() {
    if (!k.raum.tische || !k.raum.tische.length) {
      $("#raum").innerHTML = `<div class="empty-state"><h2>Noch keine Tische</h2><p>Lege zuerst im Tab «Tische» fest, wie viele Tische es gibt.</p><button class="btn primary" id="zuTischen">Zu den Tischen</button></div>`;
      $("#zuTischen").addEventListener("click", () => zeigeTab("tische"));
      $("#statsCard").innerHTML = ""; $("#detailCard").innerHTML = ""; $("#legende").hidden = true;
      return;
    }
    const beamer = $("#beamerAnsicht").checked;
    const ctx = kontext();
    const ausw = k.plan ? SP.auswerten(ctx, k.plan.sitze) : null;
    $("#raum").className = beamer ? "beamer" : "analyse";
    renderRaum($("#raum"), { auswertung: beamer ? null : ausw });
    $("#legende").hidden = beamer || !k.plan;
    $(".panel").hidden = beamer;
    $("#printTitle").textContent = `Sitzplan Klasse ${k.name}, ${new Date().toLocaleDateString("de-CH")}`;
    $("#btnVerschieben").textContent = moveMode ? "Fertig verschoben" : "Tische verschieben";
    $("#btnVerschieben").classList.toggle("teal", moveMode);
    $("#planHinweis").textContent = moveMode
      ? "Verschiebe-Modus: Tippe auf einen Tisch und dann auf ein freies Feld (dort kommt die linke obere Ecke hin) oder auf einen gleich grossen Tisch (tauschen). Mit ↻ drehst du einen Tisch."
      : "Tipp: Tippe auf zwei Plätze, um sie zu tauschen. Fixierte Plätze (📌) bleiben beim nächsten Ausknobeln, wo sie sind.";
    renderStats(ausw);
    renderDetail(ausw);
  }
  $("#beamerAnsicht").addEventListener("change", renderPlan);
  $("#btnDrucken").addEventListener("click", () => {
    const war = $("#beamerAnsicht").checked;
    $("#beamerAnsicht").checked = true; sel = null; renderPlan();
    setTimeout(() => { window.print(); $("#beamerAnsicht").checked = war; renderPlan(); }, 100);
  });

  function renderStats(a) {
    const c = $("#statsCard");
    if (!a) {
      c.innerHTML = `<h3>Noch kein Sitzplan</h3><p class="small muted">Klicke auf «Sitzplan ausknobeln». Das Programm probiert tausende Varianten aus und nimmt die, bei der am meisten Wünsche erfüllt sind.</p>`;
      return;
    }
    const s = a.stats;
    const zeile = (lab, val, bad) => `<div class="stat ${bad ? "bad" : ""}"><span>${lab}</span><b>${val}</b></div>`;
    const mitTisch = k.schueler.filter((n) => wMap[n] && wMap[n].tisch).length;
    c.innerHTML = `<h3>Auswertung</h3>
      ${zeile("Tischform: 1. Wahl", `${s.tischErste}/${mitTisch}`)}
      ${zeile("Tischform: ginge auch", `${s.tischAuch}`)}
      ${zeile("mind. 1 Wunschnachbar:in", `${s.minEinWunsch}/${s.mitWunsch}`)}
      ${zeile("beide Wünsche erfüllt", `${s.beideWuensche}/${s.mitWunsch}`)}
      ${zeile("«Lieber nicht» verletzt", s.tabuKonflikte, s.tabuKonflikte > 0)}
      ${zeile("Deine Vorgaben verletzt", s.lpKonflikte, s.lpKonflikte > 0)}
      ${s.lpKonflikte ? `<div class="warnbox small"><b>Verletzt:</b><ul>${s.verletzt.map((v) => `<li>${esc(v)}</li>`).join("")}</ul>
        Das passiert, wenn du eine Vorgabe nach dem Ausknobeln hinzugefügt oder Plätze von Hand getauscht hast. Einfach <b>nochmals ausknobeln</b>, fixierte Plätze (📌) bleiben. Klappt es dann immer noch nicht, gibt es zu wenig passende Tische (Tab «Tische») oder fixierte Plätze stehen im Weg.</div>` : ""}
      <p class="small muted" style="margin-bottom:0">Nicht zufrieden? Einfach nochmals ausknobeln, es gibt oft mehrere gute Lösungen.</p>`;
  }

  function renderDetail(a) {
    const c = $("#detailCard");
    if (a === undefined) a = k.plan ? SP.auswerten(kontext(), k.plan.sitze) : null;
    const name = sel && k.plan && k.plan.sitze[sel.t] ? k.plan.sitze[sel.t][sel.i] : null;
    if (!sel) {
      c.innerHTML = `<h3>Platz antippen</h3><p class="small muted" style="margin:0">Dann siehst du hier, welche Wünsche erfüllt sind. Tippe danach auf einen zweiten Platz zum Tauschen.</p>`;
      return;
    }
    const key = sel.t + ":" + sel.i;
    const fix = k.plan && (k.plan.fixiert || []).includes(key);
    if (!name) {
      c.innerHTML = `<h3>Freier Platz</h3><p class="small muted">Tippe auf eine Person, um sie hierhin zu setzen.</p><button class="btn small ghost" id="btnAbbr">Auswahl aufheben</button>`;
      $("#btnAbbr").addEventListener("click", () => { sel = null; renderPlan(); });
      return;
    }
    const d = a && a.pro[name], w = wMap[name];
    const ic = (v) => (v === true ? '<span class="ok">✓</span>' : v === false ? '<span class="nok">✗</span>' : '<span class="neutral">–</span>');
    let html = `<h3>${esc(name)}</h3>`;
    // Vorgaben zuerst
    const vg = [];
    if (d && d.pflicht !== null) vg.push(`<li>${ic(d.pflicht)} muss an ${SP.TYP_LABEL[d.pflichtTyp]}</li>`);
    if (d && d.vorne !== null) vg.push(`<li>${ic(d.vorne)} muss vorne sitzen</li>`);
    (k.raum.regeln.getrennt || []).filter((p) => p.includes(name)).forEach((p) => {
      const anderer = p[0] === name ? p[1] : p[0];
      const ok = !(a && a.pro[anderer] && k.plan && nebenIn(name, anderer));
      vg.push(`<li>${ic(ok)} nicht neben ${esc(anderer)}</li>`);
    });
    if (vg.length) html += `<div class="vg-box"><div class="wz-titel">Deine Vorgaben</div><ul class="detail-list">${vg.join("")}</ul></div>`;
    if (!w) html += `<p class="small muted">Hat (noch) keine Wünsche abgegeben.</p>`;
    else {
      html += `<div class="wz-titel" style="margin-top:8px">Wünsche</div><ul class="detail-list">
        <li>${ic(d.tisch === "erste" ? true : d.tisch === "auch" ? null : false)} Tisch: wünscht ${tag(w.tisch.erste)}, sitzt am ${tag(d.typ_seat)}${d.tisch === "auch" ? ' <span class="small muted">(ginge auch)</span>' : ""}</li>
        ${d.wuensche.map((x, i) => `<li>${ic(x.ok)} ${i + 1}. Wunsch: ${esc(x.name)}</li>`).join("")}
        ${d.tabus.length ? (geheim()
          ? `<li>${ic(!d.tabus.some((x) => x.lvl === 2))} «Lieber nicht»: ${d.tabus.some((x) => x.lvl === 2) ? "Konflikt" : "eingehalten"} <span class="small muted">(Namen im Tab Wünsche einblenden)</span></li>`
          : d.tabus.map((x) => `<li>${ic(x.lvl === 0 ? true : x.lvl === 1 ? null : false)} nicht neben ${esc(x.name)}${x.lvl === 1 ? ' <span class="small muted">(Nachbartisch)</span>' : ""}</li>`).join("")) : ""}
        <li>${ic(d.ort)} Platz: ${SP.ORT_LABEL[w.ort] || "–"}</li>
        <li>${ic(d.reihe)} Reihe: ${SP.REIHE_LABEL[w.reihe] || "–"}</li>
      </ul>`;
      if (w.bemerkung) html += `<div class="hint small">${esc(w.bemerkung)}</div>`;
    }
    html += `<div class="btnrow"><button class="btn small" id="btnFix">${fix ? "📌 Lösen" : "📌 Fixieren"}</button><button class="btn small ghost" id="btnAbbr">Auswahl aufheben</button></div>`;
    c.innerHTML = html;
    $("#btnFix").addEventListener("click", () => {
      const f = new Set(k.plan.fixiert || []);
      f.has(key) ? f.delete(key) : f.add(key);
      k.plan.fixiert = [...f]; speichereStill(); renderPlan();
    });
    $("#btnAbbr").addEventListener("click", () => { sel = null; renderPlan(); });
  }

  function nebenIn(x, y) {
    const ctx = kontext(), so = SP.seatOfAusSitze(ctx, k.plan.sitze);
    const a = so[ctx.idx[x]], b = so[ctx.idx[y]];
    return a >= 0 && b >= 0 && !!ctx.neben[a][b];
  }

  function klickSitz(t, i) {
    if (!k.plan) { toast("Zuerst den Sitzplan ausknobeln"); return; }
    if (!sel) { sel = { t, i }; renderPlan(); return; }
    if (sel.t === t && sel.i === i) { sel = null; renderPlan(); return; }
    const A = k.plan.sitze[sel.t][sel.i] ?? null, B = k.plan.sitze[t][i] ?? null;
    if (!A && !B) { sel = { t, i }; renderPlan(); return; }
    k.plan.sitze[sel.t][sel.i] = B; k.plan.sitze[t][i] = A;
    // Fixierung wandert mit der Person
    const f = new Set(k.plan.fixiert || []), ka = sel.t + ":" + sel.i, kb = t + ":" + i;
    const fa = f.has(ka), fb = f.has(kb);
    f.delete(ka); f.delete(kb);
    if (fa && A) f.add(kb);
    if (fb && B) f.add(ka);
    k.plan.fixiert = [...f];
    sel = null; speichereStill(); renderPlan();
    const nachher = SP.auswerten(kontext(), k.plan.sitze).stats;
    toast(nachher.lpKonflikte ? "Getauscht. Achtung: Jetzt ist eine deiner Vorgaben verletzt" : "Getauscht");
  }

  $("#btnVerschieben").addEventListener("click", () => {
    moveMode = !moveMode; moveSel = null; sel = null;
    if (!moveMode) speichereStill();
    renderPlan();
  });
  function klickTisch(id) {
    if (!moveSel) { moveSel = id; renderPlan(); return; }
    if (moveSel === id) { moveSel = null; renderPlan(); return; }
    // zwei Tische tauschen (wenn beide am Platz des anderen Platz haben)
    const T_ = k.raum.tische, z = k.raum.zimmer;
    const a = T_.find((t) => t.id === moveSel), b = T_.find((t) => t.id === id);
    const pa = [a.col, a.row], pb = [b.col, b.row];
    a.col = null; b.col = null;
    const okA = SP.passt(z, T_, a, pb[0], pb[1], false);
    if (okA) { a.col = pb[0]; a.row = pb[1]; }
    const okB = okA && SP.passt(z, T_, b, pa[0], pa[1], false);
    if (okA && okB) { b.col = pa[0]; b.row = pa[1]; moveSel = null; speichereStill(); }
    else { a.col = pa[0]; a.row = pa[1]; b.col = pb[0]; b.row = pb[1]; toast("Die Tische sind verschieden gross und passen so nicht. Verschiebe sie auf freie Felder."); }
    renderPlan();
  }
  function klickSlot(pos) {
    if (!moveSel) return;
    const [c, r] = pos.split(":").map(Number);
    const t = k.raum.tische.find((t) => t.id === moveSel);
    if (!SP.passt(k.raum.zimmer, k.raum.tische, t, c, r, false)) return toast("Hier hat der Tisch keinen Platz");
    t.col = c; t.row = r;
    moveSel = null; speichereStill(); renderPlan();
  }
  function drehen(id) {
    const t = k.raum.tische.find((t) => t.id === id), z = k.raum.zimmer;
    t.rot = t.rot ? 0 : 1;
    if (!SP.passt(z, k.raum.tische, t, t.col, t.row, false)) {
      // versuchen, den Tisch beim Drehen etwas zu verschieben
      const m = SP.mass(t);
      const alt = [[0, 0], [-1, 0], [0, -1], [-1, -1], [1, 0], [0, 1]].map(([dx, dy]) => [t.col + dx, t.row + dy])
        .concat([[t.col - m.w + 1, t.row], [t.col, t.row - m.h + 1]]);
      const p = alt.find(([c, r]) => SP.passt(z, k.raum.tische, t, c, r, false));
      if (!p) { t.rot = t.rot ? 0 : 1; toast("Kein Platz zum Drehen. Zuerst den Tisch etwas verschieben."); return; }
      t.col = p[0]; t.row = p[1];
    }
    speichereStill(); renderPlan();
  }

  $("#btnKnobeln").addEventListener("click", () => {
    if (!k.raum.tische.length) return zeigeTab("tische");
    const ctx = kontext();
    if (ctx.seats.length < k.schueler.length) return toast("Zu wenig Plätze: im Tab «Tische» ergänzen");
    // fixierte Personen sammeln
    const fixiert = {};
    if (k.plan) (k.plan.fixiert || []).forEach((key) => {
      const [t, i] = key.split(":");
      const n = k.plan.sitze[t] && k.plan.sitze[t][+i];
      const a = SP.seatIndex(ctx, t, +i);
      if (n && a >= 0) fixiert[n] = a;
    });
    const b = $("#btnKnobeln");
    b.disabled = true; b.textContent = "Knoble …";
    setTimeout(() => {
      try {
        const res = SP.optimieren(ctx, fixiert);
        const sitze = SP.contentZuSitze(ctx, res.content);
        const fixKeys = Object.values(fixiert).map((a) => ctx.seats[a].t + ":" + ctx.seats[a].i);
        k.plan = { sitze, fixiert: fixKeys, datum: new Date().toISOString() };
        sel = null; speichereStill(); renderPlan();
        toast("Neuer Sitzplan ✓");
      } catch (e) { alert(e.message); }
      b.disabled = false; b.textContent = "Nochmals ausknobeln";
    }, 30);
  });

  /* ---------------- Beispielklasse ---------------- */
  async function beispielKlasse() {
    const namen = ["Lena M.", "Noah B.", "Mia K.", "Luca S.", "Elin R.", "Leon H.", "Sara T.", "Gian F.", "Lea W.", "Elias Z.", "Nora P.", "Levin A.", "Alina G.", "Jan D.", "Emma V.", "Nico L.", "Lara J.", "Dario C."];
    const cliquen = [[0, 2, 4, 8], [1, 3, 7], [5, 9, 11, 15], [6, 10, 12], [13, 14, 16, 17]];
    const rnd = (a) => a[(Math.random() * a.length) | 0];
    const typen = ["gruppe", "gruppe", "gruppe", "partner", "partner", "partner", "einzel", "einzel"];
    const liste = [];
    namen.forEach((n, i) => {
      if (i === 7 || i === 16) return; // zwei haben noch nicht geantwortet
      const clique = cliquen.find((c) => c.includes(i)).filter((j) => j !== i);
      const andere = namen.map((_, j) => j).filter((j) => j !== i && !clique.includes(j));
      const w1 = rnd(clique);
      const w2 = Math.random() < 0.7 ? rnd(clique.filter((j) => j !== w1).concat(clique.length > 1 ? [] : andere)) : rnd(andere);
      const tabu = Math.random() < 0.6 ? [rnd(andere.filter((j) => j !== w2))] : [];
      if (tabu.length && Math.random() < 0.3) tabu.push(rnd(andere.filter((j) => j !== w2 && j !== tabu[0])));
      const erste = rnd(typen);
      const auch = ["gruppe", "partner", "einzel"].filter((t) => t !== erste && Math.random() < 0.45);
      liste.push({ name: n, daten: {
        tisch: { erste, auch },
        wunsch: [namen[w1], namen[w2 ?? rnd(andere)]].filter((x, idx, arr) => x && arr.indexOf(x) === idx),
        tabu: tabu.map((j) => namen[j]),
        ort: rnd(["fenster", "schrank", "egal", "egal"]),
        reihe: rnd(["vorne", "hinten", "egal", "egal"]),
        bemerkung: i === 4 ? "Ich sehe von hinten schlecht an die Wandtafel." : i === 9 ? "Am Fenster werde ich schnell abgelenkt." : ""
      } });
    });
    try {
      const nr = klassen.filter((x) => /^Beispiel/.test(x.name)).length + 1;
      const neu = await DB.klasseSpeichern({ name: "Beispiel " + nr, code: neuerCode("BSP" + nr), schueler: namen, offen: true, raum: Object.assign(SP.standardRaum(), { zimmer: SP.standardZimmer() }), plan: null });
      await DB.beispielWuensche(neu.id, liste);
      await ladeKlassen(neu.id);
      zeigeTab("wuensche");
      toast("Beispielklasse mit 16 Antworten erstellt");
    } catch (e) { alert(e.message); }
  }

  init();
})();
