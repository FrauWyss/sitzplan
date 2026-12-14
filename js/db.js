/* ===========================================================
   Datenzugriff: Supabase (online) oder localStorage (Demo)
   =========================================================== */
(function () {
  const C = window.SP_CONFIG || {};
  const konfiguriert = !!(C.SUPABASE_URL && C.SUPABASE_ANON_KEY);
  const online = konfiguriert && !!window.supabase;
  const sb = online ? window.supabase.createClient(C.SUPABASE_URL, C.SUPABASE_ANON_KEY) : null;

  // ---------- Demo-Speicher ----------
  const KEY = "sitzplan_demo_v1";
  function load() {
    try { return JSON.parse(localStorage.getItem(KEY)) || { klassen: [], wuensche: [] }; }
    catch (e) { return { klassen: [], wuensche: [] }; }
  }
  function save(d) { try { localStorage.setItem(KEY, JSON.stringify(d)); } catch (e) {} }
  const uid = () => (window.crypto && crypto.randomUUID ? crypto.randomUUID() : "id-" + Math.random().toString(36).slice(2) + Date.now());
  const norm = (c) => String(c || "").trim().toUpperCase();

  function fehler(error) {
    const m = (error && (error.message || error.details)) || "Unbekannter Fehler";
    if (/duplicate key|unique/i.test(m)) return new Error("Diesen Klassencode gibt es schon. Bitte einen anderen wählen.");
    if (/Failed to fetch|NetworkError/i.test(m)) return new Error("Keine Verbindung zur Datenbank. Internet prüfen.");
    return new Error(m);
  }

  const DB = {
    online,
    konfigFehler: konfiguriert && !window.supabase
      ? "Supabase ist eingetragen, aber die Supabase-Bibliothek konnte nicht geladen werden (Internet?)."
      : null,

    // ----- Schüler:innen -----
    async klasseOeffnen(code) {
      if (online) {
        const { data, error } = await sb.rpc("sp_klasse_oeffnen", { p_code: code });
        if (error) throw fehler(error);
        return data;
      }
      const k = load().klassen.find((k) => norm(k.code) === norm(code));
      let lp = null; try { lp = localStorage.getItem("sitzplan_demo_lpname"); } catch (e) {}
      return k ? { name: k.name, schueler: k.schueler, offen: k.offen, lp_name: lp } : null;
    },

    async wunschSenden(code, name, daten) {
      if (online) {
        const { error } = await sb.rpc("sp_wunsch_senden", { p_code: code, p_name: name, p_daten: daten });
        if (error) throw fehler(error);
        return;
      }
      const d = load();
      const k = d.klassen.find((k) => norm(k.code) === norm(code));
      if (!k) throw new Error("Klassencode unbekannt");
      if (!k.offen) throw new Error("Die Umfrage ist geschlossen");
      const jetzt = new Date().toISOString();
      const w = d.wuensche.find((w) => w.klasse_id === k.id && w.name === name);
      if (w) { w.daten = daten; w.anzahl++; w.updated_at = jetzt; }
      else d.wuensche.push({ id: uid(), klasse_id: k.id, name, daten, anzahl: 1, updated_at: jetzt });
      save(d);
    },

    // ----- Lehrperson -----
    async session() {
      if (!online) return { demo: true };
      const { data } = await sb.auth.getSession();
      return data.session;
    },
    async login(email, passwort) {
      const { error } = await sb.auth.signInWithPassword({ email, password: passwort });
      if (error) throw new Error(/Invalid login/i.test(error.message) ? "E-Mail oder Passwort stimmt nicht." : error.message);
    },
    async logout() { if (online) await sb.auth.signOut(); },

    // Neues Konto (für weitere Lehrpersonen)
    async registrieren(email, passwort, code, name) {
      const { data, error } = await sb.auth.signUp({ email, password: passwort, options: { data: { registrierungscode: code, anzeige_name: name } } });
      if (error) {
        if (/already registered|already been registered/i.test(error.message)) throw new Error("Für diese E-Mail gibt es schon ein Konto. Bitte anmelden.");
        if (/Password should be/i.test(error.message)) throw new Error("Das Passwort muss mindestens 6 Zeichen lang sein.");
        if (/Signups not allowed/i.test(error.message)) throw new Error("Neue Konten sind in Supabase noch ausgeschaltet (Allow new users to sign up).");
        throw new Error(error.message);
      }
      if (!data.session) return { bestaetigen: true }; // E-Mail-Bestätigung ist eingeschaltet
      await DB.freischalten(code, name);
      return { ok: true };
    },
    async freischalten(code, name) {
      const { error } = await sb.rpc("sp_freischalten", { p_code: code, p_name: name || "" });
      if (error) throw new Error(/Registrierungscode/.test(error.message) ? "Der Registrierungscode stimmt nicht." : error.message);
    },
    async status() {
      if (!online) { let n = ""; try { n = localStorage.getItem("sitzplan_demo_lpname") || ""; } catch (e) {} return { freigeschaltet: true, name: n }; }
      const { data, error } = await sb.rpc("sp_status");
      if (error) throw fehler(error);
      return data;
    },
    async profilSetzen(name) {
      if (!online) { try { localStorage.setItem("sitzplan_demo_lpname", name); } catch (e) {} return; }
      const { data: u } = await sb.auth.getUser();
      const { error } = await sb.from("sp_lehrpersonen").update({ anzeige_name: name }).eq("user_id", u.user.id);
      if (error) throw fehler(error);
    },
    async passwortAendern(pw) {
      const { error } = await sb.auth.updateUser({ password: pw });
      if (error) throw new Error(/Password should be/i.test(error.message) ? "Das Passwort muss mindestens 6 Zeichen lang sein." : error.message);
    },

    async klassen() {
      if (online) {
        const { data, error } = await sb.from("sp_klassen").select("*").order("created_at");
        if (error) throw fehler(error);
        return data;
      }
      return load().klassen;
    },

    async klasseSpeichern(k) {
      const felder = { name: k.name, code: norm(k.code), schueler: k.schueler, offen: k.offen, raum: k.raum, plan: k.plan || null };
      if (online) {
        const q = k.id
          ? sb.from("sp_klassen").update(felder).eq("id", k.id).select().single()
          : sb.from("sp_klassen").insert(felder).select().single();
        const { data, error } = await q;
        if (error) throw fehler(error);
        return data;
      }
      const d = load();
      if (d.klassen.some((x) => norm(x.code) === felder.code && x.id !== k.id))
        throw new Error("Diesen Klassencode gibt es schon. Bitte einen anderen wählen.");
      let x = k.id && d.klassen.find((x) => x.id === k.id);
      if (x) Object.assign(x, felder);
      else { x = Object.assign({ id: uid(), created_at: new Date().toISOString() }, felder); d.klassen.push(x); }
      save(d);
      return JSON.parse(JSON.stringify(x));
    },

    async klasseLoeschen(id) {
      if (online) {
        const { error } = await sb.from("sp_klassen").delete().eq("id", id);
        if (error) throw fehler(error);
        return;
      }
      const d = load();
      d.klassen = d.klassen.filter((k) => k.id !== id);
      d.wuensche = d.wuensche.filter((w) => w.klasse_id !== id);
      save(d);
    },

    async wuensche(klasseId) {
      if (online) {
        const { data, error } = await sb.from("sp_wuensche").select("*").eq("klasse_id", klasseId);
        if (error) throw fehler(error);
        return data;
      }
      return load().wuensche.filter((w) => w.klasse_id === klasseId);
    },

    async wunschLoeschen(id) {
      if (online) {
        const { error } = await sb.from("sp_wuensche").delete().eq("id", id);
        if (error) throw fehler(error);
        return;
      }
      const d = load();
      d.wuensche = d.wuensche.filter((w) => w.id !== id);
      save(d);
    },

    // nur für die Beispielklasse
    async beispielWuensche(klasseId, liste) {
      if (online) {
        const rows = liste.map((w) => ({ klasse_id: klasseId, name: w.name, daten: w.daten }));
        const { error } = await sb.from("sp_wuensche").upsert(rows, { onConflict: "klasse_id,name" });
        if (error) throw fehler(error);
        return;
      }
      const d = load();
      d.wuensche = d.wuensche.filter((w) => w.klasse_id !== klasseId);
      liste.forEach((w) => d.wuensche.push({ id: uid(), klasse_id: klasseId, name: w.name, daten: w.daten, anzahl: 1, updated_at: new Date().toISOString() }));
      save(d);
    }
  };

  window.DB = DB;
})();
