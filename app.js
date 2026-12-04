import { firebaseConfig, ADMIN_CODE_SHA256 } from "./config.js?v=8";

// Firebase is loaded on demand so the page (and its error message) still shows if it cannot be reached.
let doc, getDoc, onSnapshot, runTransaction, updateDoc, deleteDoc;

{
  const PEOPLE = [
    ["anne","Anne"],["christophe","Christophe"],["emile","Émile"],["alexia","Alexia"],
    ["louis-g","Louis G"],["edouard","Édouard"],["nicole","Nicole"],["jacques","Jacques"],
    ["beatrice","Béatrice"],["vincent","Vincent"],["louis-l","Louis L"],["paul","Paul"],
    ["alexandre","Alexandre"]
  ];
  const NAME = Object.fromEntries(PEOPLE);
  const $ = id => document.getElementById(id);
  const state = { db:null, myId:null, admin:false, parts:{}, plan:null, selected:null, current:null, busy:false };

  // ---------- Decorations ----------
  (() => {
    const colors = ["r","y","g","b"]; const box = $("bulbs");
    const n = Math.max(8, Math.min(18, Math.round(window.innerWidth / 52)));
    for (let i = 0; i < n; i++) {
      const b = document.createElement("span");
      const x = (i + .5) / n; // follow the wire's wave roughly
      const y = 6 + Math.abs(Math.sin(x * Math.PI * 4)) * 12;
      b.className = "bulb " + colors[i % 4];
      b.style.setProperty("--y", y + "px"); b.style.setProperty("--d", (i * .37 % 2.4) + "s");
      box.append(b);
    }
  })();

  (() => {
    const c = $("snow"), ctx = c.getContext("2d");
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let w, h, flakes = [];
    const color = () => getComputedStyle(document.documentElement).getPropertyValue("--snow").trim() || "#fff";
    function size(){
      const r = c.getBoundingClientRect(), dpr = Math.min(2, devicePixelRatio || 1);
      w = r.width; h = r.height; c.width = w * dpr; c.height = h * dpr; ctx.setTransform(dpr,0,0,dpr,0,0);
      const count = Math.round(w * h / 5000);
      flakes = Array.from({length: count}, () => ({ x: Math.random()*w, y: Math.random()*h, r: .8 + Math.random()*2.2, s: .25 + Math.random()*.7, o: Math.random()*Math.PI*2 }));
    }
    function frame(){
      ctx.clearRect(0,0,w,h); ctx.fillStyle = color();
      for (const f of flakes) {
        if (!reduce) { f.y += f.s; f.o += .01; f.x += Math.sin(f.o) * .3; if (f.y > h + 4) { f.y = -4; f.x = Math.random()*w; } }
        ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, Math.PI*2); ctx.fill();
      }
      if (!reduce) requestAnimationFrame(frame);
    }
    size(); frame(); addEventListener("resize", () => { size(); if (reduce) frame(); });
  })();


  // ---------- Name matching ----------
  const norm = s => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z]+/g, " ").trim();
  function matchName(raw){
    const n = norm(raw); if (!n) return { error: "Écris ton prénom dans la case." };
    const compact = n.replace(/ /g, "");
    for (const [slug, name] of PEOPLE) if (norm(name).replace(/ /g, "") === compact) return { slug };
    if (n === "louis" || compact === "louis") return { error: "Il y a deux Louis. Écris « Louis G » ou « Louis L »." };
    return { error: "Ce prénom n'est pas dans la liste. Vérifie et réessaie." };
  }

  // Plan encoding: lightly scrambled so nobody reads the pairs by accident.
  const encode = obj => btoa(unescape(encodeURIComponent(JSON.stringify(obj)))).split("").reverse().join("");
  const decode = s => { try { return JSON.parse(decodeURIComponent(escape(atob(s.split("").reverse().join(""))))); } catch { return null; } };
  function makePlan(){
    // A single cycle through a random order: nobody draws themselves, no dead ends.
    const order = PEOPLE.map(p => p[0]);
    for (let i = order.length - 1; i > 0; i--) {
      const r = crypto.getRandomValues(new Uint32Array(1))[0] % (i + 1);
      [order[i], order[r]] = [order[r], order[i]];
    }
    const plan = {}; order.forEach((s, i) => plan[s] = order[(i + 1) % order.length]); return plan;
  }
  const isMine = slug => !!state.parts[slug]?.claimedBy && state.parts[slug].claimedBy === state.myId;
  
  // ---------- Rendering ----------
  function renderBoard(){
    const tags = $("tags"); tags.textContent = "";
    for (const [slug, name] of PEOPLE) {
      const li = document.createElement("li"); li.textContent = name;
      if (state.parts[slug]?.claimedBy) li.className = "done";
      tags.append(li);
    }
    $("pairs-table").hidden = !state.showPairs;
    const box = $("board"); box.textContent = "";
    const cell = (text, cls) => { const td = document.createElement("td"); td.textContent = text; if (cls) td.className = cls; return td; };
    for (const [slug, name] of PEOPLE) {
      const tr = document.createElement("tr");
      const drawn = !!state.parts[slug]?.claimedBy;
      const to = state.plan?.[slug];
      const hint = (state.parts[slug]?.hint || "").trim();
      tr.append(
        cell(name),
        cell(drawn ? "✓ Oui" : "Pas encore", drawn ? "yes" : "no"),
        !state.plan ? cell("Pas de tirage", "no") : cell(NAME[to] || "?", "to"),
        cell(hint || "—", hint ? "" : "no")
      );
      box.append(tr);
    }
  }

  function setStatus(id, text, err){ const el = $(id); el.textContent = text; el.className = "status" + (err ? " err" : ""); }

  function onName(ev){
    ev.preventDefault();
    state.selected = null;
    if (!state.db) { setStatus("name-status", "Le site se connecte encore. Réessaie dans un instant.", true); return; }
    const m = matchName($("name-input").value);
    if (m.error) { setStatus("name-status", m.error, true); return; }
    const slug = m.slug;
    if (isMine(slug)) { setStatus("name-status", ""); showResult(slug); return; }
    if (state.parts[slug]?.claimedBy) {
      setStatus("name-status", `${NAME[slug]} a déjà tiré sur un autre appareil. Demande de l'aide à Alexia.`, true); return;
    }
    setStatus("name-status", "");
    state.selected = slug; draw();
  }

  let lastAnimated = null;
  function renderResult(){
    const me = state.current; if (!me || !state.plan) return;
    const to = state.plan[me];
    $("tag-to").textContent = NAME[to];
    if (lastAnimated !== me) { const t = $("tag-holder"); t.classList.remove("reveal"); void t.offsetWidth; t.classList.add("reveal"); lastAnimated = me; }
    $("their-hint-title").textContent = `Ce que ${NAME[to]} aimerait`;
    const h = (state.parts[to]?.hint || "").trim();
    $("their-hint").hidden = !h; $("their-hint").textContent = h;
    $("their-hint-empty").hidden = !!h;
    $("their-hint-empty").textContent = `${NAME[to]} n'a pas encore écrit d'idée. Reviens voir plus tard.`;
  }

  function showResult(slug){
    state.current = slug; state.selected = null;
    $("pick").hidden = true; $("result").hidden = false;
    $("hint-input").value = state.parts[slug]?.hint || ""; updateCount(); setStatus("hint-status", "");
    setHintMode(!(state.parts[slug]?.hint || "").trim());
    renderResult(); window.scrollTo({top:0, behavior:"smooth"});
  }

  function backToList(){
    state.current = null; $("result").hidden = true; $("pick").hidden = false;
    $("name-input").value = ""; setStatus("name-status", ""); renderBoard();
  }

  function renderAll(){
    renderBoard();
    if (state.current && !$("result").hidden) { if (!isMine(state.current)) backToList(); else renderResult(); }
    renderAdmin();
  }

  function renderAdmin(){
    const wantsAdmin = location.hash === "#organisatrice";
    $("admin-login").hidden = !wantsAdmin || state.admin;
    const adminView = wantsAdmin && state.admin && !!state.db;
    $("admin").hidden = !adminView; if (adminView) $("admin").open = true;
    const sel = $("release-select"); const prev = sel.value; sel.textContent = "";
    const claimed = PEOPLE.filter(([s]) => state.parts[s]?.claimedBy);
    if (!claimed.length) { const o = document.createElement("option"); o.textContent = "Personne n'a encore tiré"; o.value = ""; sel.append(o); }
    for (const [s, n] of claimed) { const o = document.createElement("option"); o.value = s; o.textContent = n; sel.append(o); }
    if (claimed.some(([s]) => s === prev)) sel.value = prev;
  }
  function setHintMode(editing){
    const h = (state.parts[state.current]?.hint || "").trim();
    $("my-hint").textContent = h;
    $("my-hint-view").hidden = editing || !h; $("my-hint-edit").hidden = !editing && !!h;
  }
  function updateCount(){ $("hint-count").textContent = `${$("hint-input").value.length} / 280`; }

  // ---------- Actions ----------
  async function ensurePlan(){
    const ref = doc(state.db, "tirage", "plan");
    const complete = p => p && PEOPLE.every(([slug]) => p[slug]);
    if (complete(state.plan)) return state.plan;
    try {
      return (state.plan = await runTransaction(state.db, async t => {
        const snap = await t.get(ref);
        if (!(snap.exists() && snap.data().code)) {
          const plan = makePlan();
          t.set(ref, { code: encode(plan), createdAt: new Date().toISOString() });
          return plan;
        }
        const plan = decode(snap.data().code);
        if (complete(plan)) return plan;
        // Someone was added after the draw started: slot each newcomer into the circle
        // right after a person who has not drawn yet, so no one who already saw their result is affected.
        const claimed = {};
        for (const [slug] of PEOPLE) { const d = await t.get(doc(state.db, "participants", slug)); claimed[slug] = !!(d.exists() && d.data().claimedBy); }
        for (const [m] of PEOPLE) {
          if (plan[m]) continue;
          const givers = Object.keys(plan).filter(g => !claimed[g]);
          const pool = givers.length ? givers : Object.keys(plan);
          const g = pool[crypto.getRandomValues(new Uint32Array(1))[0] % pool.length];
          plan[m] = plan[g]; plan[g] = m;
        }
        t.set(ref, { code: encode(plan), createdAt: snap.data().createdAt || new Date().toISOString() });
        return plan;
      }));
    } catch (e) {
      // If the plan cannot be completed yet (e.g. security rules not updated), people already in it can still draw.
      const snap = await getDoc(ref).catch(() => null);
      const plan = snap && snap.exists() && snap.data().code ? decode(snap.data().code) : null;
      if (plan && plan[state.selected]) return (state.plan = plan);
      throw e;
    }
  }

  async function draw(){
    const slug = state.selected; if (!slug || state.busy) return;
    state.busy = true; $("go").disabled = true; setStatus("name-status", "Le Père Noël mélange les noms…");
    try {
      await ensurePlan();
      const ref = doc(state.db, "participants", slug);
      const next = await runTransaction(state.db, async t => {
        const snap = await t.get(ref); const cur = snap.exists() ? snap.data() : {};
        if (cur.claimedBy && cur.claimedBy !== state.myId) throw new Error("taken");
        const n = { claimedBy: state.myId, drawnAt: new Date().toISOString(), hint: typeof cur.hint === "string" ? cur.hint : "" };
        t.set(ref, n); return n;
      });
      remember(slug);
      state.parts[slug] = next; setStatus("name-status", "");
      renderBoard(); showResult(slug);
    } catch (e) {
      setStatus("name-status",
        e.message === "taken" ? `${NAME[slug]} a déjà tiré sur un autre appareil. Demande de l'aide à Alexia.` :
        e.message === "busy" ? "Quelqu'un tire ce prénom en ce moment. Réessaie dans quelques secondes." :
        "Le tirage n'a pas pu être enregistré. Vérifie ta connexion et réessaie.", true);
    } finally { state.busy = false; $("go").disabled = false; }
  }

  async function saveHint(ev){
    ev.preventDefault();
    const slug = state.current; if (!slug) return;
    const hint = $("hint-input").value.trim().slice(0, 280);
    $("save-hint").disabled = true; setStatus("hint-status", "Enregistrement…");
    try {
      await updateDoc(doc(state.db, "participants", slug), { hint, hintAt: new Date().toISOString() });
      state.parts[slug] = { ...(state.parts[slug] || {}), hint };
      setStatus("hint-status", hint ? "🎁 Ton idée a bien été transmise à ton Père Noël secret !" : "Ton idée a été effacée.");
      setHintMode(!hint);
    } catch { setStatus("hint-status", "Pas enregistré. Vérifie ta connexion et réessaie.", true); }
    finally { $("save-hint").disabled = false; }
  }

  async function release(){
    const s = $("release-select").value; if (!s) return;
    try {
      await updateDoc(doc(state.db, "participants", s), { claimedBy: null });
      $("admin-status").textContent = `${NAME[s]} est libéré : son tirage reste le même, il pourra le revoir en retapant son prénom.`;
    } catch { $("admin-status").textContent = "Impossible de libérer ce prénom pour l'instant."; }
  }

  async function resetAll(){
    $("reset-yes").disabled = true;
    try {
      for (const [s] of PEOPLE) await deleteDoc(doc(state.db, "participants", s));
      await deleteDoc(doc(state.db, "tirage", "plan"));
      state.plan = null; state.parts = {}; backToList();
      $("admin-status").textContent = "Le tirage a été remis à zéro.";
    } catch { $("admin-status").textContent = "La remise à zéro a échoué. Réessaie."; }
    finally { $("reset-yes").disabled = false; $("reset-confirm").hidden = true; $("reset").hidden = false; }
  }

  // ---------- Wiring ----------
  $("name-form").addEventListener("submit", onName);
  addEventListener("hashchange", renderAdmin);
  $("hint-form").addEventListener("submit", saveHint);
  $("edit-hint").addEventListener("click", () => { setStatus("hint-status", ""); setHintMode(true); $("hint-input").focus(); });
  $("hint-input").addEventListener("input", updateCount);
  $("release").addEventListener("click", release);
  $("reset").addEventListener("click", () => { $("reset").hidden = true; $("reset-confirm").hidden = false; });
  $("reset-no").addEventListener("click", () => { $("reset").hidden = false; $("reset-confirm").hidden = true; });
  $("reset-yes").addEventListener("click", resetAll);
  $("toggle-pairs").addEventListener("click", () => {
    state.showPairs = !state.showPairs; renderEye(); renderBoard();
  });
  function renderEye(){
    const b = $("toggle-pairs"), label = state.showPairs ? "Masquer le tableau" : "Afficher le tableau";
    b.setAttribute("aria-pressed", String(state.showPairs)); b.setAttribute("aria-label", label); b.title = label;
    b.innerHTML = state.showPairs
      ? '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>'
      : '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7c2 0 3.7.7 5.1 1.6M22 12s-3.6 7-10 7c-2 0-3.7-.7-5.1-1.6"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/><path d="M3 3l18 18"/></svg>';
  }
  renderEye();
  $("admin-login").addEventListener("submit", async ev => {
    ev.preventDefault();
    const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode($("admin-code").value.trim().toUpperCase()));
    const hex = [...new Uint8Array(bytes)].map(b => b.toString(16).padStart(2, "0")).join("");
    if (hex !== ADMIN_CODE_SHA256) { setStatus("admin-login-status", "Ce n'est pas le bon code.", true); return; }
    state.admin = true; try { sessionStorage.setItem("ss-admin", "1"); } catch {}
    $("admin-code").value = ""; setStatus("admin-login-status", ""); renderAdmin();
  });

  renderBoard();

  // This device's identity: remembered in the browser so the person can come back to their result.
  function remember(slug){ try { const l = JSON.parse(localStorage.getItem("ss-mine") || "[]"); if (!l.includes(slug)) { l.push(slug); localStorage.setItem("ss-mine", JSON.stringify(l)); } } catch {} }

  async function start(){
    const offline = $("offline");
    try { state.admin = sessionStorage.getItem("ss-admin") === "1"; } catch {}
    if (!firebaseConfig || !firebaseConfig.apiKey || firebaseConfig.apiKey.startsWith("A_REMPLIR")) {
      offline.hidden = false; offline.textContent = "Le site n'est pas encore configuré : il manque la connexion à Firebase (fichier config.js).";
      renderAdmin(); return;
    }
    try {
      const [{ initializeApp }, fs] = await Promise.all([
        import("https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js"),
        import("https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js")
      ]);
      ({ doc, getDoc, onSnapshot, runTransaction, updateDoc, deleteDoc } = fs);
      state.db = fs.getFirestore(initializeApp(firebaseConfig));
    } catch {
      offline.hidden = false; offline.textContent = "Impossible de charger le site. Vérifie ta connexion Internet et recharge la page.";
      renderAdmin(); return;
    }
    state.myId = (() => {
      try { let id = localStorage.getItem("ss-device"); if (!id) { id = "dev-" + crypto.randomUUID(); localStorage.setItem("ss-device", id); } return id; }
      catch { return "dev-" + crypto.randomUUID(); }
    })();

    const timer = setTimeout(() => { offline.hidden = false; offline.textContent = "Connexion lente : la page n'est peut-être pas à jour."; }, 10000);
    // One listener per person (the security rules only allow reading the 12 known names).
    for (const [slug] of PEOPLE) onSnapshot(doc(state.db, "participants", slug), snap => {
      if (!snap.metadata.fromCache) { clearTimeout(timer); offline.hidden = true; }
      if (snap.exists()) state.parts[slug] = snap.data(); else delete state.parts[slug];
      renderAll();
    }, e => console.warn("participants/" + slug, e.code || e));
    onSnapshot(doc(state.db, "tirage", "plan"), snap => {
      state.plan = snap.exists() && snap.data().code ? decode(snap.data().code) : null;
      renderAll();
    }, () => {});
    renderAdmin();
  }
  start();
}
