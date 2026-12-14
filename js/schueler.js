/* ===========================================================
   Formular für die Schüler:innen
   =========================================================== */
(function () {
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];
  const C = window.SP_CONFIG || {};
  let code = "", klasse = null;
  const setzeLp = (n) => $$(".lp-name").forEach((el) => (el.textContent = n || "deine Lehrperson"));
  setzeLp("deine Lehrperson");

  if (DB.konfigFehler) zeigeBanner(DB.konfigFehler, true);
  else if (!DB.online) zeigeBanner("🧪 <b>Demo-Modus:</b> Antworten werden nur in diesem Browser gespeichert. Für den Einsatz in der Klasse Supabase einrichten (siehe Anleitung).");

  function zeigeBanner(html, err) {
    const b = $("#banner");
    b.innerHTML = html; b.hidden = false; b.classList.toggle("error", !!err);
  }

  // ---------- Code ----------
  const urlCode = new URLSearchParams(location.search).get("k");
  if (urlCode) { $("#code").value = urlCode; oeffnen(); }
  $("#btnCode").addEventListener("click", oeffnen);
  $("#code").addEventListener("keydown", (e) => { if (e.key === "Enter") oeffnen(); });

  async function oeffnen() {
    const c = $("#code").value.trim().toUpperCase();
    $("#codeFehler").textContent = "";
    if (!c) { $("#codeFehler").textContent = "Bitte den Klassencode eingeben."; return; }
    $("#btnCode").disabled = true;
    try {
      const k = await DB.klasseOeffnen(c);
      if (!k) throw new Error("Diesen Klassencode gibt es nicht. Nochmals genau abschreiben.");
      if (!k.offen) throw new Error("Die Umfrage für diese Klasse ist geschlossen.");
      code = c; klasse = k;
      setzeLp(k.lp_name);
      starteFormular();
    } catch (e) {
      $("#codeFehler").textContent = e.message;
    } finally { $("#btnCode").disabled = false; }
  }

  // ---------- Formular aufbauen ----------
  function starteFormular() {
    $("#start").hidden = true; $("#formular").hidden = false; $("#danke").hidden = true;
    $("#klassenName").textContent = klasse.name;
    const sel = $("#name");
    sel.innerHTML = '<option value="">Namen wählen …</option>' +
      klasse.schueler.map((n) => `<option>${esc(n)}</option>`).join("");
    fuellePersonen();
    update();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function esc(s) { return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }

  function fuellePersonen() {
    const ich = $("#name").value;
    $$("select.personen").forEach((s) => {
      const alt = s.value;
      s.innerHTML = '<option value="">– niemand –</option>' +
        klasse.schueler.filter((n) => n !== ich).map((n) => `<option>${esc(n)}</option>`).join("");
      s.value = klasse.schueler.includes(alt) && alt !== ich ? alt : "";
    });
    sperreDoppelte();
  }

  // gleiche Person nicht zweimal wählbar
  function sperreDoppelte() {
    const sels = $$("select.personen");
    const gewaehlt = sels.map((s) => s.value);
    sels.forEach((s, i) => {
      [...s.options].forEach((o) => {
        o.disabled = !!o.value && gewaehlt.some((v, j) => j !== i && v === o.value);
      });
    });
  }

  $("#name").addEventListener("change", () => {
    fuellePersonen();
    ladeVorherigeAntwort();
    update();
  });
  $$("select.personen").forEach((s) => s.addEventListener("change", () => { sperreDoppelte(); update(); }));
  $$("input[name=tisch]").forEach((r) => r.addEventListener("change", () => {
    $$("input[name=auch]").forEach((c) => {
      const gleich = c.value === r.value;
      c.disabled = gleich; if (gleich) c.checked = false;
    });
    update();
  }));
  $$("#formular input, #formular textarea").forEach((el) => el.addEventListener("change", update));

  // ---------- Fortschritt ----------
  function update() {
    const done = {
      name: !!$("#name").value,
      tisch: !!$("input[name=tisch]:checked"),
      wunsch: !!$("#w1").value && !!$("#w2").value,
      tabu: true,
      platz: !!$("input[name=ort]:checked") && !!$("input[name=reihe]:checked"),
      weiteres: true
    };
    $$(".step").forEach((s) => s.classList.toggle("done", !!done[s.dataset.step] && (s.dataset.step !== "tabu" && s.dataset.step !== "weiteres" || done.name)));
    const pflicht = ["name", "tisch", "wunsch", "platz"];
    $("#progress").style.width = (pflicht.filter((k) => done[k]).length / pflicht.length) * 100 + "%";
  }

  // ---------- Antworten auf diesem Gerät merken ----------
  const merkKey = () => "sitzplan_antwort_" + code + "_" + $("#name").value;
  function ladeVorherigeAntwort() {
    let d = null;
    try { d = JSON.parse(localStorage.getItem(merkKey())); } catch (e) {}
    if (!d) return;
    const setR = (n, v) => { const el = $(`input[name=${n}][value="${v}"]`); if (el) { el.checked = true; el.dispatchEvent(new Event("change")); } };
    if (d.tisch) { setR("tisch", d.tisch.erste); (d.tisch.auch || []).forEach((v) => { const c = $(`input[name=auch][value="${v}"]`); if (c && !c.disabled) c.checked = true; }); }
    ["w1", "w2"].forEach((id, i) => ($("#" + id).value = (d.wunsch || [])[i] || ""));
    ["t1", "t2"].forEach((id, i) => ($("#" + id).value = (d.tabu || [])[i] || ""));
    setR("ort", d.ort); setR("reihe", d.reihe);
    $("#bemerkung").value = d.bemerkung || "";
    sperreDoppelte();
  }

  // ---------- Abschicken ----------
  $("#formular").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = $("#formFehler");
    f.textContent = "";
    const name = $("#name").value;
    const erste = ($("input[name=tisch]:checked") || {}).value;
    const w = [$("#w1").value, $("#w2").value].filter(Boolean);
    const t = [$("#t1").value, $("#t2").value].filter(Boolean);
    const ort = ($("input[name=ort]:checked") || {}).value;
    const reihe = ($("input[name=reihe]:checked") || {}).value;
    const fehlt = (msg, step) => {
      f.textContent = msg;
      const el = $(`.step[data-step=${step}]`);
      if (el) el.scrollIntoView({ behavior: "smooth", block: "center" });
    };
    if (!name) return fehlt("Bitte zuerst deinen Namen wählen.", "name");
    if (!erste) return fehlt("Bitte eine Tischform wählen.", "tisch");
    if (w.length < 2) return fehlt("Bitte zwei Wunschpersonen wählen.", "wunsch");
    if (!ort || !reihe) return fehlt("Bitte wählen, wo im Zimmer du sitzen möchtest.", "platz");

    const daten = {
      tisch: { erste, auch: $$("input[name=auch]:checked").map((c) => c.value) },
      wunsch: w, tabu: t, ort, reihe,
      bemerkung: $("#bemerkung").value.trim().slice(0, 500)
    };
    $("#btnSenden").disabled = true;
    try {
      await DB.wunschSenden(code, name, daten);
      try { localStorage.setItem(merkKey(), JSON.stringify(daten)); } catch (e) {}
      zeigeDanke(name, daten);
    } catch (err) {
      f.textContent = "Das hat nicht geklappt: " + err.message;
    } finally { $("#btnSenden").disabled = false; }
  });

  function zeigeDanke(name, d) {
    const L = { gruppe: "Gruppentisch", partner: "Partnertisch", einzel: "Einzeltisch", fenster: "Fensterseite", schrank: "Schrankwand", egal: "egal", vorne: "vorne", hinten: "hinten" };
    $("#formular").hidden = true; $("#danke").hidden = false;
    $("#dankeName").textContent = name.split(" ")[0];
    $("#zusammenfassung").innerHTML = `
      <dt>Tischform</dt><dd>${L[d.tisch.erste]}${d.tisch.auch.length ? " (ginge auch: " + d.tisch.auch.map((a) => L[a]).join(", ") + ")" : ""}</dd>
      <dt>Wunschnachbar:innen</dt><dd>${d.wunsch.map(esc).join(", ")}</dd>
      <dt>Lieber nicht neben</dt><dd>${d.tabu.length ? d.tabu.length + " Person(en) 🔒" : "–"}</dd>
      <dt>Platz</dt><dd>${L[d.ort]}, ${L[d.reihe]}</dd>`;
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  $("#btnNochmal").addEventListener("click", () => {
    $("#danke").hidden = true; $("#formular").hidden = false;
  });
})();
