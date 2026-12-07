// The Sullivan Nest: shared weekly organizer for Ady and Adam.
(async () => {
const C = window.CASA;
const FB_VER = "13.4.0";
const $ = (s, el = document) => el.querySelector(s);
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const money = n => new Intl.NumberFormat("en-AU", { style: "currency", currency: C.currency }).format(n || 0);
const pad = n => String(n).padStart(2, "0");
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseYmd = s => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const mondayOf = d => { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); return addDays(x, -((x.getDay() + 6) % 7)); };
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const COLS = ["expenses", "fixed", "todos", "reminders", "shopping"];

/* ---------------- Stores ---------------- */
class LocalStore {
  constructor() {
    this.subs = {};
    try { this.bc = new BroadcastChannel("casa"); this.bc.onmessage = e => this.emit(e.data, false); } catch { this.bc = null; }
  }
  read(col) { try { return JSON.parse(localStorage.getItem("casa:" + col)) || []; } catch { return []; } }
  write(col, arr) { try { localStorage.setItem("casa:" + col, JSON.stringify(arr)); } catch {} this.emit(col, true); }
  emit(col, broadcast) { (this.subs[col] || []).forEach(f => f(this.read(col))); if (broadcast && this.bc) this.bc.postMessage(col); }
  subscribe(col, fn) { (this.subs[col] ||= []).push(fn); fn(this.read(col)); }
  async add(col, doc) { const a = this.read(col); a.push({ id: doc.id || uid(), ...doc }); this.write(col, a); }
  async update(col, id, patch) { this.write(col, this.read(col).map(d => d.id === id ? { ...d, ...patch } : d)); }
  async remove(col, id) { this.write(col, this.read(col).filter(d => d.id !== id)); }
}

class FireStore {
  constructor(fs, db) { this.fs = fs; this.db = db; this.shared = true; }
  ref(col) { return this.fs.collection(this.db, "households", C.household, col); }
  subscribe(col, fn) {
    this.fs.onSnapshot(this.ref(col), snap => fn(snap.docs.map(d => ({ id: d.id, ...d.data() }))),
      err => toast("Couldn't load " + col + ": " + err.code));
  }
  async add(col, doc) { const { id, ...rest } = doc; id ? await this.fs.setDoc(this.fs.doc(this.ref(col), id), rest) : await this.fs.addDoc(this.ref(col), rest); }
  async update(col, id, patch) { await this.fs.updateDoc(this.fs.doc(this.ref(col), id), patch); }
  async remove(col, id) { await this.fs.deleteDoc(this.fs.doc(this.ref(col), id)); }
}

/* ---------------- State ---------------- */
const S = { me: null, week: mondayOf(new Date()), view: null, data: Object.fromEntries(COLS.map(c => [c, []])) };
let store;
const person = name => C.people.find(p => p.name === name) || { name: name || "?", color: "#8a8296" };
const tag = id => C.tags.find(t => t.id === id) || C.tags[C.tags.length - 1];
const thisWeek = () => ymd(S.week);
const inWeek = dateStr => { const d = parseYmd(dateStr); return d >= S.week && d < addDays(S.week, 7); };
const stamp = () => ({ by: S.me, at: Date.now() });
const COL_LABEL = { expenses: "Money", fixed: "Fixed expenses", todos: "To-do", reminders: "Reminders", shopping: "Shopping" };
function sendPush(topic, body) {
  const q = new URLSearchParams({ title: C.appName, click: C.appUrl || location.href, tags: "house" });
  return fetch(`${C.ntfyServer}/${encodeURIComponent(topic)}?${q}`, { method: "POST", body });
}
async function testPush() {
  const me = person(S.me);
  if (!me.ntfyTopic) return toast("No ntfy channel set for you.");
  try { const r = await sendPush(me.ntfyTopic, `Test for ${S.me}: notifications are working!`); toast(r.ok ? `Test sent to ${me.ntfyTopic}` : "ntfy refused: " + r.status); }
  catch (e) { toast("Couldn't reach ntfy: " + e.message); }
}
function notifyOthers(col, data) {
  if (!C.ntfyServer || !store.shared) return;
  const what = data.desc || data.name || data.text || "something";
  const extra = data.amount != null ? ` (${money(data.amount)})` : "";
  for (const p of C.people) {
    if (p.name === S.me || !p.ntfyTopic) continue;
    sendPush(p.ntfyTopic, `${S.me} added "${what}"${extra} to ${COL_LABEL[col]}`).catch(() => {});
  }
}

/* ---------------- "New" markers ---------------- */
const TAB_COLS = { money: ["expenses", "fixed"], todo: ["todos"], rem: ["reminders"], shop: ["shopping"] };
const seenKey = v => `casa:seen:${S.me}:${v}`;
const getSeen = v => { try { return +localStorage.getItem(seenKey(v)) || 0; } catch { return 0; } };
const setSeen = v => { try { localStorage.setItem(seenKey(v), Date.now()); } catch {} };
const holdSeen = {}; // seen-time to use for highlights while a tab is open
const isNew = (item, v) => item.by && item.by !== S.me && (item.at || 0) > (holdSeen[v] ?? getSeen(v));
const newPill = (item, v) => isNew(item, v) ? `<span class="pill new">New</span>` : "";
function renderBadges() {
  document.querySelectorAll("#tabs a").forEach(a => {
    const v = a.dataset.v, cols = TAB_COLS[v];
    let n = 0;
    if (cols && v !== S.view) for (const c of cols) n += S.data[c].filter(i => isNew(i, v)).length;
    let b = a.querySelector(".badge");
    if (n && !b) { b = document.createElement("span"); b.className = "badge"; a.querySelector(".ti").append(b); }
    if (b) { b.textContent = n; b.hidden = !n; }
  });
}

/* ---------------- Toast with undo ---------------- */
let toastTimer;
function toast(msg, action, label = "Undo") {
  const t = $("#toast");
  const acts = Array.isArray(action) ? action : action ? [[label, action]] : [];
  t.innerHTML = `<span>${esc(msg)}</span>` + acts.map(([l]) => `<button>${esc(l)}</button>`).join("");
  t.hidden = false;
  t.querySelectorAll("button").forEach((b, i) => b.onclick = () => { t.hidden = true; acts[i][1](); });
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.hidden = true, 5000);
}
async function removeWithUndo(col, item, label) {
  await store.remove(col, item.id);
  toast(`Deleted "${label}"`, () => store.add(col, item));
}

/* ---------------- Rendering ---------------- */
const whoDot = by => `<i class="who" style="background:${esc(person(by).color)}" title="Added by ${esc(by)}"></i>`;
const empty = t => `<li class="empty">${t}</li>`;

function renderHeader() {
  const end = addDays(S.week, 6);
  const f = d => d.toLocaleDateString("en-AU", { day: "numeric", month: "short" });
  const isNow = thisWeek() === ymd(mondayOf(new Date()));
  $("#wk-label").textContent = isNow ? "This week" : `${f(S.week)} – ${f(end)}`;
  $("#wk-label").title = `${f(S.week)} – ${f(end)}`;
  const me = person(S.me);
  $("#me").textContent = (me.name || "?")[0];
  $("#me").style.background = me.color;
}

function renderCalendar() {
  const a = ymd(S.week).replaceAll("-", ""), b = ymd(addDays(S.week, 7)).replaceAll("-", "");
  const src = `https://calendar.google.com/calendar/embed?src=${encodeURIComponent(C.calendarId)}&ctz=${encodeURIComponent(C.timezone)}&mode=WEEK&wkst=2&showTitle=0&showPrint=0&showTabs=0&showCalendars=0&dates=${a}/${b}`;
  const cal = $("#cal"); if (cal.dataset.src !== src) { cal.src = src; cal.dataset.src = src; }
  $("#cal-open").href = `https://calendar.google.com/calendar/r/week/${S.week.getFullYear()}/${S.week.getMonth() + 1}/${S.week.getDate()}`;
}

function weekExpenses() { return S.data.expenses.filter(e => e.date && inWeek(e.date)); }

function renderTiles() {
  const spent = weekExpenses().reduce((s, e) => s + (+e.amount || 0), 0);
  const todos = S.data.todos.filter(t => t.week === thisWeek());
  const left = todos.filter(t => !t.done).length;
  const end = ymd(addDays(S.week, 6));
  const rem = S.data.reminders.filter(r => !r.done && (!r.date || r.date <= end)).length;
  const shop = S.data.shopping.filter(s => !s.done).length;
  $("#tiles").innerHTML = [
    ["#money", money(spent), "spent this week", ""],
    ["#todo", `${left}<small style="font-size:14px;font-weight:600"> / ${todos.length}</small>`, "to-dos left", ""],
    ["#reminders", rem, "reminders", rem ? "warn" : ""],
    ["#shopping", shop, "to buy", ""]
  ].map(([h, v, l, c]) => `<a class="tile ${c}" href="${h}"><b>${v}</b><span>${l}</span></a>`).join("");
}

function renderMoney() {
  const ex = weekExpenses().sort((a, b) => b.date.localeCompare(a.date) || (b.at || 0) - (a.at || 0));
  const total = ex.reduce((s, e) => s + (+e.amount || 0), 0);
  $("#week-total").textContent = money(total);
  const max = Math.max(1, ...C.tags.map(t => ex.filter(e => e.tag === t.id).reduce((s, e) => s + +e.amount, 0)));
  $("#bars").innerHTML = C.tags.map(t => {
    const v = ex.filter(e => e.tag === t.id).reduce((s, e) => s + +e.amount, 0);
    return `<div class="bar"><span>${esc(t.label)}</span><div class="track"><div class="fill" style="width:${(v / max) * 100}%;background:${t.color}"></div></div><span class="v">${money(v)}</span></div>`;
  }).join("");
  let html = "", lastDay = "";
  for (const e of ex) {
    if (e.date !== lastDay) { lastDay = e.date; html += `<li class="dayh">${esc(parseYmd(e.date).toLocaleDateString("en-AU", { weekday: "long", day: "numeric", month: "short" }))}</li>`; }
    const t = tag(e.tag);
    html += `<li>${whoDot(e.by)}<div class="main"><span class="txt">${newPill(e, "money")}${esc(e.desc)}</span><span class="sub"><span class="pill" style="background:${t.color}">${esc(t.label)}</span>${esc(e.by || "")}</span></div><span class="amt">${money(+e.amount)}</span><button class="del" data-del="expenses" data-id="${esc(e.id)}" aria-label="Delete">×</button></li>`;
  }
  $("#l-exp").innerHTML = html || empty("Nothing spent this week yet.");

  const per = { weekly: 52, fortnightly: 26, monthly: 12, quarterly: 4, yearly: 1 };
  const fx = [...S.data.fixed].sort((a, b) => (a.name || "").localeCompare(b.name || ""));
  const year = fx.reduce((s, f) => s + (+f.amount || 0) * (per[f.freq] || 12), 0);
  $("#fixed-total").textContent = money(year / 12) + "/mo";
  $("#fixed-hint").textContent = fx.length ? `About ${money(year / 52)} a week, ${money(year)} a year.` : "";
  $("#l-fixed").innerHTML = fx.map(f => `<li>${whoDot(f.by)}<div class="main"><span class="txt">${newPill(f, "money")}${esc(f.name)}</span><span class="sub">${esc(f.freq)}${f.due ? " · due " + esc(f.due) : ""}</span></div><span class="amt">${money(+f.amount)}</span><button class="del" data-del="fixed" data-id="${esc(f.id)}" aria-label="Delete">×</button></li>`).join("")
    || empty("Add rent, bills and subscriptions here.");
}

function renderTodos() {
  const items = S.data.todos.filter(t => t.week === thisWeek()).sort((a, b) => (a.done - b.done) || (a.at || 0) - (b.at || 0));
  $("#l-todo").innerHTML = items.map(t => `<li class="${t.done ? "done" : ""}"><button class="chk ${t.done ? "on" : ""}" data-tog="todos" data-id="${esc(t.id)}" aria-label="Done"></button><div class="main"><span class="txt">${newPill(t, "todo")}${esc(t.text)}</span><span class="sub">${esc(t.by || "")}</span></div>${whoDot(t.by)}<button class="del" data-del="todos" data-id="${esc(t.id)}" aria-label="Delete">×</button></li>`).join("")
    || empty("Nothing to do this week. Lucky you!");
}

function renderReminders() {
  const today = ymd(new Date());
  const items = [...S.data.reminders].sort((a, b) => (a.done - b.done) || (a.date || "9999").localeCompare(b.date || "9999") || (a.at || 0) - (b.at || 0));
  $("#l-rem").innerHTML = items.map(r => {
    const over = !r.done && r.date && r.date < today;
    const when = r.date ? parseYmd(r.date).toLocaleDateString("en-AU", { weekday: "short", day: "numeric", month: "short" }) : "No date";
    return `<li class="${r.done ? "done" : ""} ${over ? "overdue" : ""}"><button class="chk ${r.done ? "on" : ""}" data-tog="reminders" data-id="${esc(r.id)}" aria-label="Done"></button><div class="main"><span class="txt">${newPill(r, "rem")}${esc(r.text)}</span><span class="sub">${over ? "Overdue · " : ""}${esc(when)} · ${esc(r.by || "")}</span></div>${whoDot(r.by)}<button class="del" data-del="reminders" data-id="${esc(r.id)}" aria-label="Delete">×</button></li>`;
  }).join("") || empty("No reminders. Add anything you don't want to forget.");
}

function renderShopping() {
  const items = [...S.data.shopping].sort((a, b) => (a.done - b.done) || (a.at || 0) - (b.at || 0));
  $("#l-shop").innerHTML = items.map(s => `<li class="${s.done ? "done" : ""}"><button class="chk ${s.done ? "on" : ""}" data-tog="shopping" data-id="${esc(s.id)}" aria-label="Got it"></button><div class="main"><span class="txt">${newPill(s, "shop")}${esc(s.text)}${s.qty ? ` <span class="sub">× ${esc(s.qty)}</span>` : ""}</span></div>${whoDot(s.by)}<button class="del" data-del="shopping" data-id="${esc(s.id)}" aria-label="Delete">×</button></li>`).join("")
    || empty("The list is empty.");
}

function render() {
  renderHeader(); renderTiles();
  if (S.view === "week") renderCalendar();
  renderMoney(); renderTodos(); renderReminders(); renderShopping(); renderBadges();
}

/* ---------------- Routing ---------------- */
const ROUTES = { week: "week", money: "money", todo: "todo", reminders: "rem", shopping: "shop" };
function route() {
  const v = ROUTES[location.hash.slice(1)] || "week";
  if (S.view && S.view !== v && TAB_COLS[S.view]) { setSeen(S.view); delete holdSeen[S.view]; }
  if (TAB_COLS[v]) { holdSeen[v] = getSeen(v); setSeen(v); }
  S.view = v;
  document.querySelectorAll(".view").forEach(el => el.hidden = el.id !== "v-" + v);
  document.querySelectorAll("#tabs a").forEach(a => a.classList.toggle("on", a.dataset.v === v));
  if (v === "week") renderCalendar();
  if (S.me) render();
  window.scrollTo(0, 0);
}

/* ---------------- Events ---------------- */
function bind() {
  $("#tag-sel").innerHTML = C.tags.map(t => `<option value="${esc(t.id)}">${esc(t.label)}</option>`).join("");
  const resetDate = () => { const f = $("#f-exp"); const today = new Date(); f.date.value = inWeek(ymd(today)) ? ymd(today) : ymd(S.week); };
  resetDate();

  const onSubmit = (id, build) => $(id).addEventListener("submit", async e => {
    e.preventDefault();
    const f = e.target, doc = build(f);
    if (!doc) return;
    try { await store.add(doc.col, { ...doc.data, ...stamp() }); notifyOthers(doc.col, doc.data); f.reset(); if (id === "#f-exp") resetDate(); f.querySelector("input").focus(); }
    catch (err) { toast("Couldn't save: " + (err.code || err.message)); }
  });
  onSubmit("#f-exp", f => ({ col: "expenses", data: { desc: f.desc.value.trim(), amount: Math.round(parseFloat(f.amount.value) * 100) / 100, tag: f.tag.value, date: f.date.value } }));
  onSubmit("#f-fixed", f => ({ col: "fixed", data: { name: f.name.value.trim(), amount: Math.round(parseFloat(f.amount.value) * 100) / 100, freq: f.freq.value, due: f.due.value.trim() } }));
  onSubmit("#f-todo", f => ({ col: "todos", data: { text: f.text.value.trim(), done: false, week: thisWeek() } }));
  onSubmit("#f-rem", f => ({ col: "reminders", data: { text: f.text.value.trim(), date: f.date.value || "", done: false } }));
  onSubmit("#f-shop", f => ({ col: "shopping", data: { text: f.text.value.trim(), qty: f.qty.value.trim(), done: false } }));

  document.body.addEventListener("click", async e => {
    const del = e.target.closest("[data-del]"), tog = e.target.closest("[data-tog]");
    if (del) {
      const col = del.dataset.del, item = S.data[col].find(d => d.id === del.dataset.id);
      if (item) removeWithUndo(col, item, item.desc || item.name || item.text);
    } else if (tog) {
      const col = tog.dataset.tog, item = S.data[col].find(d => d.id === tog.dataset.id);
      if (item) store.update(col, item.id, { done: !item.done, doneBy: S.me });
    }
  });

  $("#prev").onclick = () => { S.week = addDays(S.week, -7); resetDate(); render(); };
  $("#next").onclick = () => { S.week = addDays(S.week, 7); resetDate(); render(); };
  $("#wk-label").onclick = () => { S.week = mondayOf(new Date()); resetDate(); render(); };

  $("#carry").onclick = async () => {
    const next = ymd(addDays(S.week, 7));
    const open = S.data.todos.filter(t => t.week === thisWeek() && !t.done);
    if (!open.length) return toast("Nothing unfinished to move.");
    await Promise.all(open.map(t => store.update("todos", t.id, { week: next })));
    toast(`Moved ${open.length} to next week`, () => Promise.all(open.map(t => store.update("todos", t.id, { week: t.week }))));
  };
  $("#clear-shop").onclick = async () => {
    const done = S.data.shopping.filter(s => s.done);
    if (!done.length) return toast("Nothing ticked yet.");
    await Promise.all(done.map(s => store.remove("shopping", s.id)));
    toast(`Cleared ${done.length} items`, () => Promise.all(done.map(s => store.add("shopping", s))));
  };
  window.addEventListener("hashchange", route);
}

function startApp(meName, onMe) {
  S.me = meName;
  $("#gate").hidden = $("#who").hidden = true;
  $("#app").hidden = false;
  $("#me").onclick = onMe;
  COLS.forEach(c => store.subscribe(c, docs => { S.data[c] = docs; render(); }));
  route(); render();
}

/* ---------------- Boot ---------------- */
document.querySelectorAll(".app-name").forEach(el => el.textContent = C.appName);
bind();

if (!C.firebase) {
  // Demo mode
  store = new LocalStore();
  $("#demo-bar").hidden = false;
  const pick = () => {
    $("#app").hidden = true; $("#who").hidden = false;
    $("#who-row").innerHTML = C.people.map(p => `<button class="btn person" style="border-color:${esc(p.color)}" data-p="${esc(p.name)}">${esc(p.name)}</button>`).join("");
    $("#who-row").onclick = e => {
      const b = e.target.closest("[data-p]"); if (!b) return;
      try { localStorage.setItem("casa:me", b.dataset.p); } catch {}
      if (S.me) { S.me = b.dataset.p; $("#who").hidden = true; $("#app").hidden = false; render(); }
      else startApp(b.dataset.p, () => toast(`You're ${S.me}`, pick, "Switch"));
    };
  };
  let saved = null; try { saved = localStorage.getItem("casa:me"); } catch {}
  saved ? startApp(saved, () => toast(`You're ${S.me}`, pick, "Switch")) : pick();
} else {
  // Shared mode with Firebase
  const base = `https://www.gstatic.com/firebasejs/${FB_VER}/`;
  const [{ initializeApp }, auth, fs] = await Promise.all([
    import(base + "firebase-app.js"), import(base + "firebase-auth.js"), import(base + "firebase-firestore.js")
  ]);
  const app = initializeApp(C.firebase);
  const a = auth.getAuth(app);
  const db = fs.initializeFirestore(app, { localCache: fs.persistentLocalCache({ tabManager: fs.persistentMultipleTabManager() }) });
  store = new FireStore(fs, db);
  const sha = async t => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)))].map(b => b.toString(16).padStart(2, "0")).join("");
  const allowed = C.people.map(p => p.emailHash).filter(Boolean);
  $("#signin").onclick = async () => {
    const provider = new auth.GoogleAuthProvider();
    provider.setCustomParameters({ prompt: "select_account" });
    try { await auth.signInWithPopup(a, provider); }
    catch (err) {
      if (err.code === "auth/popup-blocked" || err.code === "auth/operation-not-supported-in-this-environment") await auth.signInWithRedirect(a, provider);
      else $("#gate-msg").textContent = "Couldn't sign in: " + err.code;
    }
  };
  let started = false;
  auth.onAuthStateChanged(a, async user => {
    if (!user) { $("#app").hidden = true; $("#gate").hidden = false; return; }
    const email = await sha((user.email || "").toLowerCase());
    if (allowed.length && !allowed.includes(email)) {
      $("#gate-msg").textContent = `${user.email} isn't on the guest list for this house.`;
      auth.signOut(a); return;
    }
    const p = C.people.find(p => p.emailHash === email);
    const name = p ? p.name : (user.displayName || "").split(" ")[0] || "Me";
    if (!started) { started = true; startApp(name, () => toast(`Signed in as ${name}`, [["Test alert", testPush], ["Sign out", () => auth.signOut(a).then(() => location.reload())]])); }
  });
}
})();
