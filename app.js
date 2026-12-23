import { initializeApp } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js";
import { getAuth, signInWithEmailAndPassword, signOut, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";
import {
  getFirestore, collection, addDoc, getDocs, doc, getDoc, updateDoc, deleteDoc,
  query, orderBy, limit, serverTimestamp, runTransaction, setDoc
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js";
import { getMessaging, register, onRegistered, onMessage, isSupported } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-messaging.js";

const CONFIG = window.FIREBASE_CONFIG || {};
const WORKSPACE = "main";
const ROOT = `workspace/${WORKSPACE}`;
const loginView = document.getElementById("loginView");
const appView = document.getElementById("appView");
const pageContent = document.getElementById("pageContent");
const modalRoot = document.getElementById("modalRoot");
const toastEl = document.getElementById("toast");
let app, auth, db, currentUser = null, memberProfile = null, currentPage = "dashboard";
let cached = { hatchBatches: [], eggSales: [], businessSales: [] };
let toastTimer;

const configured = CONFIG.apiKey && !CONFIG.apiKey.includes("PASTE_") && CONFIG.projectId && !CONFIG.projectId.includes("YOUR_");
if (configured) {
  app = initializeApp(CONFIG);
  auth = getAuth(app);
  db = getFirestore(app);
  onAuthStateChanged(auth, async (user) => {
    currentUser = user;
    if (!user) { showLogin(); return; }
    try {
      const memberRef = doc(db, "workspaceMembers", user.uid);
      const memberSnap = await getDoc(memberRef);
      if (!memberSnap.exists() || memberSnap.data().active !== true || (memberSnap.data().workspaceId || WORKSPACE) !== WORKSPACE) {
        await signOut(auth);
        document.getElementById("loginError").textContent = "This account has not been added to the FarmDesk workspace. Ask the administrator to activate it.";
        return;
      }
      memberProfile = memberSnap.data();
      showApp();
    } catch (error) {
      showLogin();
      document.getElementById("loginError").textContent = readableError(error);
    }
  });
} else {
  document.getElementById("loginError").textContent = "Setup is not complete yet. Add your Firebase project settings before signing in. See SETUP.md.";
}

function showLogin() {
  loginView.classList.remove("hidden");
  appView.classList.add("hidden");
}
function showApp() {
  loginView.classList.add("hidden");
  appView.classList.remove("hidden");
  const email = currentUser?.email || "Team member";
  document.getElementById("userEmail").textContent = email;
  document.getElementById("userInitial").textContent = email.slice(0, 1).toUpperCase();
  document.getElementById("todayLabel").textContent = new Date().toLocaleDateString("en-NG", { weekday: "long", day: "numeric", month: "long", year: "numeric" }).toUpperCase();
  renderPage("dashboard");
}
function showToast(message) {
  toastEl.textContent = message;
  toastEl.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove("show"), 3000);
}
function readableError(error) {
  const code = error?.code || "";
  if (code.includes("invalid-credential") || code.includes("wrong-password") || code.includes("user-not-found")) return "Email or password is incorrect.";
  if (code.includes("network-request-failed")) return "Network problem. Check your internet connection and try again.";
  if (code.includes("permission-denied")) return "Access was blocked by the database rules. Check the workspace setup.";
  return error?.message || "Something went wrong. Please try again.";
}
function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
function money(value) {
  return new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: 0 }).format(Number(value || 0));
}
function dateText(value, withTime = false) {
  if (!value) return "—";
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleString("en-NG", withTime ? { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" } : { day: "numeric", month: "short", year: "numeric" });
}
function localDateString(d) {
  const y = d.getFullYear(); const m = String(d.getMonth() + 1).padStart(2, "0"); const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}
function todayInput() { return localDateString(new Date()); }
function nowDateTimeInput() {
  const d = new Date();
  const y = d.getFullYear(); const m = String(d.getMonth()+1).padStart(2,"0"); const day = String(d.getDate()).padStart(2,"0");
  const h = String(d.getHours()).padStart(2,"0"); const min = String(d.getMinutes()).padStart(2,"0");
  return `${y}-${m}-${day}T${h}:${min}`;
}
function moneyBalance(record) { return Math.max(0, Number(record.totalAmount || 0) - Number(record.paidAmount || 0)); }
function col(name) { return collection(db, ROOT, name); }
async function loadCollection(name) {
  const snap = await getDocs(query(col(name), orderBy("createdAt", "desc"), limit(300)));
  return snap.docs.map(d => ({ id: d.id, ...d.data() }));
}
async function loadAll() {
  const [hatchBatches, eggSales, businessSales] = await Promise.all([
    loadCollection("hatchBatches"), loadCollection("eggSales"), loadCollection("businessSales")
  ]);
  cached = { hatchBatches, eggSales, businessSales };
}
function setActiveNav(page) {
  document.querySelectorAll(".nav-item[data-page]").forEach(b => b.classList.toggle("active", b.dataset.page === page));
}
async function renderPage(page) {
  currentPage = page;
  setActiveNav(page);
  const titles = { dashboard: "Overview", hatchery: "Hatchery planner", eggs: "Egg buyers & payments", sales: "Other sales", records: "All records" };
  document.getElementById("pageTitle").textContent = titles[page] || "Overview";
  pageContent.innerHTML = `<div class="empty-state">Loading your shared records…</div>`;
  try {
    await loadAll();
    if (page === "dashboard") renderDashboard();
    else if (page === "hatchery") renderHatchery();
    else if (page === "eggs") renderEggs();
    else if (page === "sales") renderSales();
    else renderRecords();
  } catch (error) {
    pageContent.innerHTML = `<div class="panel"><b>Could not load records</b><p class="muted">${esc(readableError(error))}</p><button class="btn btn-primary" id="retryLoad">Try again</button></div>`;
    document.getElementById("retryLoad")?.addEventListener("click", () => renderPage(currentPage));
  }
}

function renderDashboard() {
  const activeHatches = cached.hatchBatches.filter(x => ["incubating", "lockdown"].includes(x.status));
  const unpaidEggs = cached.eggSales.reduce((sum, x) => sum + moneyBalance(x), 0);
  const unpaidSales = cached.businessSales.reduce((sum, x) => sum + moneyBalance(x), 0);
  const dueTotal = unpaidEggs + unpaidSales;
  const month = todayInput().slice(0, 7);
  const monthSales = [...cached.eggSales, ...cached.businessSales].filter(x => String(x.saleDate || "").startsWith(month)).reduce((sum, x) => sum + Number(x.totalAmount || 0), 0);
  const upcoming = [];
  const today = todayInput();
  for (const h of cached.hatchBatches) if (h.status === "incubating" && h.lockdownDate >= today) upcoming.push({ date: h.lockdownDate, title: `${h.batchRef || "Hatch batch"} lockdown`, detail: `${h.species} · ${h.eggCount} eggs`, kind: "Lockdown" });
  for (const s of [...cached.eggSales, ...cached.businessSales]) if (moneyBalance(s) > 0 && s.dueDate && s.dueDate >= today) upcoming.push({ date: s.dueDate, title: `${s.buyerName || "Customer"} payment due`, detail: `${money(moneyBalance(s))} outstanding`, kind: "Payment" });
  upcoming.sort((a,b) => a.date.localeCompare(b.date));
  const recent = [...cached.eggSales.map(x => ({...x, recordType:"Egg sale"})), ...cached.businessSales.map(x => ({...x, recordType:"Other sale"}))].sort((a,b) => String(b.saleDate || "").localeCompare(String(a.saleDate || ""))).slice(0,5);
  pageContent.innerHTML = `
    <div class="welcome-row"><div><h3>Good work. Your records are together.</h3><p>Keep the farm moving with clear hatchery dates and customer balances.</p></div><div class="toolbar"><button class="btn btn-primary" data-open="hatch">＋ New hatch batch</button></div></div>
    <div class="stats-grid">
      <div class="stat-card"><span class="stat-icon">◉</span><div class="stat-label">Active hatch batches</div><div class="stat-value">${activeHatches.length}</div><div class="stat-foot">Incubating or in lockdown</div></div>
      <div class="stat-card"><span class="stat-icon">▤</span><div class="stat-label">Egg buyer balances</div><div class="stat-value">${money(unpaidEggs)}</div><div class="stat-foot">Money still to collect</div></div>
      <div class="stat-card"><span class="stat-icon">↗</span><div class="stat-label">Other sales balances</div><div class="stat-value">${money(unpaidSales)}</div><div class="stat-foot">Chicks, birds, supplies and more</div></div>
      <div class="stat-card"><span class="stat-icon">₦</span><div class="stat-label">Sales this month</div><div class="stat-value">${money(monthSales)}</div><div class="stat-foot">Recorded sales value</div></div>
    </div>
    <div class="two-col">
      <section class="panel"><div class="panel-head"><div><h3>Quick actions</h3><p>Record work as it happens.</p></div></div>
        <div class="quick-actions">
          <button class="quick-action" data-open="hatch"><i>◉</i><b>Record eggs in incubator</b><span>Hatchery</span></button>
          <button class="quick-action" data-open="egg"><i>▤</i><b>Record egg buyer</b><span>Egg ledger</span></button>
          <button class="quick-action" data-open="sale"><i>↗</i><b>Record other sale</b><span>Business</span></button>
        </div>
      </section>
      <section class="panel"><div class="panel-head"><div><h3>Upcoming reminders</h3><p>Next scheduled hatchery and payment dates.</p></div></div>
        ${upcoming.length ? upcoming.slice(0,6).map(x => `<div class="list-row"><div class="list-main"><b>${esc(x.title)}</b><span>${esc(x.detail)} · ${dateText(x.date)}</span></div><span class="badge ${x.kind === "Payment" ? "amber" : ""}">${x.kind}</span></div>`).join("") : `<div class="empty-state"><strong>No upcoming reminders yet</strong>New lockdown and payment dates will appear here.</div>`}
      </section>
    </div>
    <section class="panel"><div class="panel-head"><div><h3>Recent sales</h3><p>Your latest egg and other business entries.</p></div><button class="btn btn-soft" data-page="records">View all records</button></div>
      ${recent.length ? `<div class="table-wrap"><table><thead><tr><th>Date</th><th>Type</th><th>Customer</th><th>Amount</th><th>Balance</th></tr></thead><tbody>${recent.map(x => `<tr><td>${dateText(x.saleDate)}</td><td>${x.recordType}</td><td><strong>${esc(x.buyerName || "Walk-in customer")}</strong></td><td>${money(x.totalAmount)}</td><td>${money(moneyBalance(x))}</td></tr>`).join("")}</tbody></table></div>` : `<div class="empty-state">No sales have been recorded yet.</div>`}
    </section>`;
}

function renderHatchery() {
  const rows = cached.hatchBatches.slice().sort((a,b) => String(b.setAtIso || "").localeCompare(String(a.setAtIso || "")));
  pageContent.innerHTML = `<div class="page-heading"><div><h3>Hatchery planner</h3><p>Track setting time, lockdown date and expected hatch date.</p></div><button class="btn btn-primary" data-open="hatch">＋ Add hatch batch</button></div>
    <div class="alert-box">Enter the actual date and time you set each batch. Incubation days are editable because they vary by species, machine conditions and your operating procedure. Lockdown is calculated as 3 days before the expected hatch date; check your hatchery protocol before acting.</div>
    <div class="table-panel"><div class="table-wrap"><table><thead><tr><th>Batch</th><th>Species</th><th>Eggs</th><th>Set date & time</th><th>Lockdown</th><th>Expected hatch</th><th>Status</th><th>Actions</th></tr></thead><tbody>
    ${rows.length ? rows.map(x => `<tr><td><strong>${esc(x.batchRef || "—")}</strong></td><td>${esc(x.species)}</td><td>${Number(x.eggCount || 0)}</td><td>${dateText(x.setAtIso, true)}</td><td>${dateText(x.lockdownAtIso, true)}</td><td>${dateText(x.expectedHatchAtIso, true)}</td><td><span class="badge ${x.status === "lockdown" ? "amber" : x.status === "hatched" ? "" : ""}">${esc(x.status || "incubating")}</span></td><td><div class="actions-cell">${x.status === "incubating" ? `<button class="mini-btn" data-action="set-lockdown" data-id="${x.id}">Lockdown</button>` : ""}${x.status !== "hatched" ? `<button class="mini-btn" data-action="set-hatched" data-id="${x.id}">Hatched</button>` : ""}<button class="mini-btn danger" data-action="delete-hatch" data-id="${x.id}">Delete</button></div></td></tr>`).join("") : `<tr><td colspan="8"><div class="empty-state"><strong>No hatch batches yet</strong>Add a batch when you load eggs into the incubator.</div></td></tr>`}
    </tbody></table></div></div>`;
}

function renderEggs() {
  const rows = cached.eggSales.slice().sort((a,b) => String(b.saleDate || "").localeCompare(String(a.saleDate || "")));
  const total = rows.reduce((s,x) => s + Number(x.totalAmount || 0), 0);
  const balance = rows.reduce((s,x) => s + moneyBalance(x), 0);
  pageContent.innerHTML = `<div class="page-heading"><div><h3>Egg buyers & payments</h3><p>Record crates supplied, payment promises and money received.</p></div><button class="btn btn-primary" data-open="egg">＋ Record egg sale</button></div>
    <div class="stats-grid"><div class="stat-card"><div class="stat-label">Recorded egg sales</div><div class="stat-value">${money(total)}</div><div class="stat-foot">Total value of recorded entries</div></div><div class="stat-card"><div class="stat-label">Outstanding balance</div><div class="stat-value">${money(balance)}</div><div class="stat-foot">Across all egg buyers</div></div></div>
    <div class="table-panel"><div class="table-wrap"><table><thead><tr><th>Date</th><th>Buyer</th><th>Crates</th><th>Total</th><th>Paid</th><th>Balance</th><th>Due date</th><th>Actions</th></tr></thead><tbody>
    ${rows.length ? rows.map(x => `<tr><td>${dateText(x.saleDate)}</td><td><strong>${esc(x.buyerName)}</strong><br><span class="muted">${esc(x.buyerPhone || "")}</span></td><td>${Number(x.crates || 0)}</td><td>${money(x.totalAmount)}</td><td>${money(x.paidAmount)}</td><td><strong>${money(moneyBalance(x))}</strong></td><td>${dateText(x.dueDate)}</td><td><div class="actions-cell"><button class="mini-btn" data-action="receipt-egg" data-id="${x.id}">Receipt</button>${moneyBalance(x)>0?`<button class="mini-btn" data-action="payment-egg" data-id="${x.id}">Add payment</button>`:""}<button class="mini-btn danger" data-action="delete-egg" data-id="${x.id}">Delete</button></div></td></tr>`).join("") : `<tr><td colspan="8"><div class="empty-state"><strong>No egg sales recorded</strong>Record the buyer, number of crates and agreed payment date.</div></td></tr>`}
    </tbody></table></div></div>`;
}

function renderSales() {
  const rows = cached.businessSales.slice().sort((a,b) => String(b.saleDate || "").localeCompare(String(a.saleDate || "")));
  const total = rows.reduce((s,x) => s + Number(x.totalAmount || 0), 0);
  const balance = rows.reduce((s,x) => s + moneyBalance(x), 0);
  pageContent.innerHTML = `<div class="page-heading"><div><h3>Other sales</h3><p>Track day-old chicks, older birds, medicines, feed, equipment and other products or services.</p></div><button class="btn btn-primary" data-open="sale">＋ Record a sale</button></div>
    <div class="stats-grid"><div class="stat-card"><div class="stat-label">Total recorded sales</div><div class="stat-value">${money(total)}</div><div class="stat-foot">All non-egg sales</div></div><div class="stat-card"><div class="stat-label">Outstanding balance</div><div class="stat-value">${money(balance)}</div><div class="stat-foot">Customer balances to collect</div></div></div>
    <div class="table-panel"><div class="table-wrap"><table><thead><tr><th>Date</th><th>Item / service</th><th>Customer</th><th>Quantity</th><th>Total</th><th>Paid</th><th>Balance</th><th>Actions</th></tr></thead><tbody>
    ${rows.length ? rows.map(x => `<tr><td>${dateText(x.saleDate)}</td><td><strong>${esc(x.itemName)}</strong><br><span class="muted">${esc(x.category || "Other")}</span></td><td>${esc(x.buyerName || "Walk-in")}</td><td>${Number(x.quantity || 0)} ${esc(x.unit || "units")}</td><td>${money(x.totalAmount)}</td><td>${money(x.paidAmount)}</td><td><strong>${money(moneyBalance(x))}</strong></td><td><div class="actions-cell"><button class="mini-btn" data-action="receipt-sale" data-id="${x.id}">Receipt</button>${moneyBalance(x)>0?`<button class="mini-btn" data-action="payment-sale" data-id="${x.id}">Add payment</button>`:""}<button class="mini-btn danger" data-action="delete-sale" data-id="${x.id}">Delete</button></div></td></tr>`).join("") : `<tr><td colspan="8"><div class="empty-state"><strong>No other sales recorded</strong>Use this page for chicks, birds, medicines, feed and other services.</div></td></tr>`}
    </tbody></table></div></div>`;
}

function renderRecords() {
  const rows = [
    ...cached.hatchBatches.map(x => ({ date: x.setAtIso, type: "Hatch batch", name: x.batchRef || x.species, detail: `${x.eggCount} eggs · ${x.status}` })),
    ...cached.eggSales.map(x => ({ date: x.saleDate, type: "Egg sale", name: x.buyerName, detail: `${x.crates} crates · ${money(x.totalAmount)} · balance ${money(moneyBalance(x))}` })),
    ...cached.businessSales.map(x => ({ date: x.saleDate, type: "Other sale", name: x.itemName, detail: `${x.buyerName || "Walk-in"} · ${money(x.totalAmount)} · balance ${money(moneyBalance(x))}` }))
  ].sort((a,b) => String(b.date || "").localeCompare(String(a.date || "")));
  pageContent.innerHTML = `<div class="page-heading"><div><h3>All records</h3><p>A combined view of hatchery batches and sales activities.</p></div><button class="btn btn-outline" id="refreshRecords">↻ Refresh</button></div>
    <div class="table-panel"><div class="table-wrap"><table><thead><tr><th>Date</th><th>Record type</th><th>Name / reference</th><th>Details</th></tr></thead><tbody>${rows.length ? rows.map(x => `<tr><td>${dateText(x.date, x.type === "Hatch batch")}</td><td>${x.type}</td><td><strong>${esc(x.name)}</strong></td><td>${esc(x.detail)}</td></tr>`).join("") : `<tr><td colspan="4"><div class="empty-state">No records yet. Add a hatch batch or sale to begin.</div></td></tr>`}</tbody></table></div></div>`;
  document.getElementById("refreshRecords")?.addEventListener("click", () => renderPage("records"));
}

function openModal(title, body) {
  modalRoot.innerHTML = `<div class="modal-backdrop" id="modalBackdrop"><section class="modal" role="dialog" aria-modal="true"><div class="modal-head"><h3>${title}</h3><button class="modal-close" type="button" id="closeModal" aria-label="Close">×</button></div><div class="modal-body">${body}</div></section></div>`;
  document.getElementById("closeModal").addEventListener("click", closeModal);
  document.getElementById("modalBackdrop").addEventListener("click", e => { if (e.target.id === "modalBackdrop") closeModal(); });
}
function closeModal() { modalRoot.innerHTML = ""; }
function formButtonRow(label = "Save record") { return `<div class="modal-actions"><button class="btn btn-outline" type="button" id="cancelModal">Cancel</button><button class="btn btn-primary" type="submit">${label}</button></div>`; }
function openHatchForm() {
  openModal("Record a hatchery batch", `<form id="hatchForm"><div class="form-grid">
    <div class="field"><label for="batchRef">Batch reference</label><input id="batchRef" required placeholder="e.g. NO-DEC-01"></div>
    <div class="field"><label for="species">Bird type</label><select id="species"><option value="Noiler">Noiler</option><option value="Chicken / broiler">Chicken / broiler</option><option value="Layer">Layer</option><option value="Turkey">Turkey</option><option value="Guinea fowl">Guinea fowl</option><option value="Other">Other</option></select></div>
    <div class="field"><label for="eggCount">Number of eggs set</label><input id="eggCount" type="number" min="1" step="1" required placeholder="e.g. 102"></div>
    <div class="field"><label for="incubationDays">Incubation days</label><input id="incubationDays" type="number" min="1" max="60" value="21" required><span class="form-help">Editable. Confirm the duration for the species and your hatchery process.</span></div>
    <div class="field full"><label for="setAt">Date and time eggs entered incubator</label><input id="setAt" type="datetime-local" value="${nowDateTimeInput()}" required></div>
    <div class="field full"><label for="hatchNotes">Notes (optional)</label><textarea id="hatchNotes" placeholder="Machine, tray, egg source or other notes"></textarea></div>
    </div><div class="alert-box" style="margin-top:14px">FarmDesk calculates lockdown as 3 days before the expected hatch date. This is a planning reminder, not a replacement for your hatchery procedure.</div>${formButtonRow()}</form>`);
  document.getElementById("cancelModal").addEventListener("click", closeModal);
  document.getElementById("species").addEventListener("change", e => { const days = { "Noiler":21, "Chicken / broiler":21, "Layer":21, "Turkey":28, "Guinea fowl":27, "Other":21 }; document.getElementById("incubationDays").value = days[e.target.value]; });
  document.getElementById("hatchForm").addEventListener("submit", async e => {
    e.preventDefault();
    const setAt = new Date(document.getElementById("setAt").value);
    const days = Number(document.getElementById("incubationDays").value);
    const expected = new Date(setAt.getTime() + days * 86400000);
    const lockdown = new Date(expected.getTime() - 3 * 86400000);
    if (Number.isNaN(setAt.getTime()) || days < 1) return showToast("Check the setting date and incubation days.");
    try {
      await addDoc(col("hatchBatches"), {
        batchRef: document.getElementById("batchRef").value.trim(), species: document.getElementById("species").value,
        eggCount: Number(document.getElementById("eggCount").value), incubationDays: days,
        setAtIso: setAt.toISOString(), expectedHatchAtIso: expected.toISOString(), lockdownAtIso: lockdown.toISOString(),
        lockdownDate: localDateString(lockdown), expectedHatchDate: localDateString(expected), status: "incubating",
        notes: document.getElementById("hatchNotes").value.trim(), createdBy: currentUser.uid, createdAt: serverTimestamp(),
        reminderSentOn: ""
      });
      closeModal(); showToast("Hatch batch saved to the shared workspace."); renderPage("hatchery");
    } catch (error) { showToast(readableError(error)); }
  });
}
function openEggForm() {
  openModal("Record an egg sale", `<form id="eggForm"><div class="form-grid">
    <div class="field"><label for="eggBuyer">Buyer name</label><input id="eggBuyer" required placeholder="Customer name"></div>
    <div class="field"><label for="eggPhone">Phone number (optional)</label><input id="eggPhone" type="tel" placeholder="Phone / WhatsApp"></div>
    <div class="field"><label for="eggCrates">Number of crates</label><input id="eggCrates" type="number" min="0.1" step="0.1" required placeholder="e.g. 8"></div>
    <div class="field"><label for="eggPerCrate">Eggs per crate</label><input id="eggPerCrate" type="number" min="1" value="30" required></div>
    <div class="field"><label for="eggPrice">Price per crate (₦)</label><input id="eggPrice" type="number" min="0" step="0.01" required placeholder="e.g. 4500"></div>
    <div class="field"><label for="eggPaid">Amount received now (₦)</label><input id="eggPaid" type="number" min="0" step="0.01" value="0" required></div>
    <div class="field"><label for="eggSaleDate">Date supplied</label><input id="eggSaleDate" type="date" value="${todayInput()}" required></div>
    <div class="field"><label for="eggDue">Promised payment date</label><input id="eggDue" type="date"><span class="form-help">Leave blank if fully paid or no promise was made.</span></div>
    <div class="field full"><label for="eggNotes">Notes (optional)</label><textarea id="eggNotes" placeholder="Delivery details or payment agreement"></textarea></div>
    </div><div class="alert-box" id="eggCalculation">Enter crates and price to calculate the total.</div>${formButtonRow("Save sale & receipt")}</form>`);
  document.getElementById("cancelModal").addEventListener("click", closeModal);
  const calculate = () => { const crates=Number(document.getElementById("eggCrates").value||0); const price=Number(document.getElementById("eggPrice").value||0); document.getElementById("eggCalculation").textContent = `Sale total: ${money(crates*price)} · ${Math.round(crates*Number(document.getElementById("eggPerCrate").value||30))} eggs (estimated from crate count).`; };
  ["eggCrates","eggPrice","eggPerCrate"].forEach(id => document.getElementById(id).addEventListener("input",calculate));
  document.getElementById("eggForm").addEventListener("submit", async e => {
    e.preventDefault();
    const crates=Number(document.getElementById("eggCrates").value), price=Number(document.getElementById("eggPrice").value), total=crates*price, paid=Number(document.getElementById("eggPaid").value);
    if (paid > total) return showToast("Amount received cannot be greater than the sale total.");
    const dueDate=document.getElementById("eggDue").value;
    try {
      const ref=await addDoc(col("eggSales"), { buyerName:document.getElementById("eggBuyer").value.trim(), buyerPhone:document.getElementById("eggPhone").value.trim(), crates, eggsPerCrate:Number(document.getElementById("eggPerCrate").value), totalEggs:Math.round(crates*Number(document.getElementById("eggPerCrate").value)), pricePerCrate:price, totalAmount:total, paidAmount:paid, saleDate:document.getElementById("eggSaleDate").value, dueDate, notes:document.getElementById("eggNotes").value.trim(), createdBy:currentUser.uid, createdAt:serverTimestamp(), dueReminderSentOn:"" });
      closeModal(); showToast("Egg sale saved. You can print or share its receipt."); await renderPage("eggs");
      const saved=cached.eggSales.find(x=>x.id===ref.id); if(saved) openReceipt(saved,"Egg sale");
    } catch (error) { showToast(readableError(error)); }
  });
}
function openSaleForm() {
  openModal("Record another business sale", `<form id="saleForm"><div class="form-grid">
    <div class="field"><label for="saleItem">Item or service</label><input id="saleItem" required placeholder="e.g. Noiler growers, day-old chicks"></div>
    <div class="field"><label for="saleCategory">Category</label><select id="saleCategory"><option>Day-old chicks</option><option>Growers / older birds</option><option>Table birds</option><option>Medicine / poultry supplies</option><option>Feed</option><option>Incubation service</option><option>Other agro service</option><option>Other</option></select></div>
    <div class="field"><label for="saleBuyer">Customer (optional)</label><input id="saleBuyer" placeholder="Customer name"></div>
    <div class="field"><label for="saleQuantity">Quantity</label><input id="saleQuantity" type="number" min="0.01" step="0.01" value="1" required></div>
    <div class="field"><label for="saleUnit">Unit</label><input id="saleUnit" value="units" required placeholder="birds, bags, packs, service"></div>
    <div class="field"><label for="saleTotal">Total amount (₦)</label><input id="saleTotal" type="number" min="0" step="0.01" required></div>
    <div class="field"><label for="salePaid">Amount received now (₦)</label><input id="salePaid" type="number" min="0" step="0.01" value="0" required></div>
    <div class="field"><label for="saleDate">Sale date</label><input id="saleDate" type="date" value="${todayInput()}" required></div>
    <div class="field"><label for="saleDue">Promised payment date</label><input id="saleDue" type="date"></div>
    <div class="field full"><label for="saleNotes">Notes (optional)</label><textarea id="saleNotes"></textarea></div>
    </div>${formButtonRow("Save sale & receipt")}</form>`);
  document.getElementById("cancelModal").addEventListener("click", closeModal);
  document.getElementById("saleForm").addEventListener("submit", async e => {
    e.preventDefault(); const total=Number(document.getElementById("saleTotal").value), paid=Number(document.getElementById("salePaid").value);
    if (paid>total) return showToast("Amount received cannot be greater than the sale total.");
    try {
      const ref=await addDoc(col("businessSales"), { itemName:document.getElementById("saleItem").value.trim(), category:document.getElementById("saleCategory").value, buyerName:document.getElementById("saleBuyer").value.trim(), quantity:Number(document.getElementById("saleQuantity").value), unit:document.getElementById("saleUnit").value.trim(), totalAmount:total, paidAmount:paid, saleDate:document.getElementById("saleDate").value, dueDate:document.getElementById("saleDue").value, notes:document.getElementById("saleNotes").value.trim(), createdBy:currentUser.uid, createdAt:serverTimestamp(), dueReminderSentOn:"" });
      closeModal(); showToast("Sale saved to the shared workspace."); await renderPage("sales"); const saved=cached.businessSales.find(x=>x.id===ref.id); if(saved) openReceipt(saved,"Business sale");
    } catch (error) { showToast(readableError(error)); }
  });
}
function openPaymentForm(collectionName, record) {
  const balance=moneyBalance(record);
  openModal("Record payment received", `<div class="alert-box">${esc(record.buyerName || record.itemName || "Customer")} · Outstanding balance: <b>${money(balance)}</b></div><form id="paymentForm"><div class="field"><label for="paymentAmount">Amount received now (₦)</label><input id="paymentAmount" type="number" min="1" max="${balance}" step="0.01" required></div><div class="field" style="margin-top:13px"><label for="paymentNote">Payment note (optional)</label><input id="paymentNote" placeholder="Cash, transfer, date or reference"></div>${formButtonRow("Save payment")}</form>`);
  document.getElementById("cancelModal").addEventListener("click", closeModal);
  document.getElementById("paymentForm").addEventListener("submit", async e => {
    e.preventDefault(); const amount=Number(document.getElementById("paymentAmount").value);
    if (amount<=0 || amount>balance) return showToast("Enter an amount up to the outstanding balance.");
    try {
      const ref=doc(db,ROOT,collectionName,record.id);
      await runTransaction(db, async tx => { const snap=await tx.get(ref); if(!snap.exists()) throw new Error("This record no longer exists."); const data=snap.data(); const newPaid=Number(data.paidAmount||0)+amount; tx.update(ref,{paidAmount:newPaid,lastPaymentNote:document.getElementById("paymentNote").value.trim(),lastPaymentAt:serverTimestamp(),dueReminderSentOn:newPaid>=Number(data.totalAmount||0)?"paid":(data.dueReminderSentOn||"")}); });
      closeModal(); showToast("Payment updated. The shared balance has been changed."); renderPage(currentPage);
    } catch(error) { showToast(readableError(error)); }
  });
}
function openReceipt(record, type) {
  const isEgg=type==="Egg sale"; const title=isEgg?"EGG SALE RECEIPT":"BUSINESS SALE RECEIPT";
  const what=isEgg?`${Number(record.crates||0)} crate(s) of eggs · ${Number(record.totalEggs||0)} eggs`:`${Number(record.quantity||0)} ${esc(record.unit||"units")} · ${esc(record.itemName||"")}`;
  const body=`<div class="receipt-head"><div class="brand-mark" style="margin:auto;width:39px;height:39px;border-radius:12px;font-size:13px">FD</div><h2>FarmDesk</h2><div class="muted small">Poultry & Agro Business</div><p><b>${title}</b></p></div><div class="receipt-meta"><span>Receipt date</span><b>${dateText(record.saleDate)}</b></div><div class="receipt-meta"><span>Customer</span><b>${esc(record.buyerName||"Walk-in customer")}</b></div>${record.buyerPhone?`<div class="receipt-meta"><span>Phone</span><b>${esc(record.buyerPhone)}</b></div>`:""}<div class="receipt-meta"><span>Description</span><b>${what}</b></div><div class="receipt-meta"><span>Total amount</span><b>${money(record.totalAmount)}</b></div><div class="receipt-meta"><span>Paid</span><b>${money(record.paidAmount)}</b></div><div class="receipt-meta"><span>Outstanding</span><b>${money(moneyBalance(record))}</b></div><div class="receipt-meta"><span>Payment due</span><b>${dateText(record.dueDate)}</b></div><p class="muted small" style="text-align:center;margin-top:20px">Thank you for your business.</p>`;
  openModal("Receipt preview", `<div id="receiptContent">${body}</div><div class="modal-actions"><button class="btn btn-outline" id="shareReceipt">Share text</button><button class="btn btn-primary" id="printReceipt">Print receipt</button></div>`);
  document.getElementById("printReceipt").addEventListener("click", () => {
    const win=window.open("","_blank","width=480,height=650"); if(!win) return showToast("Allow pop-ups to print the receipt.");
    win.document.write(`<!doctype html><html><head><title>FarmDesk receipt</title><style>body{font:14px Arial,sans-serif;padding:25px;color:#17251e;max-width:420px;margin:auto}.receipt-head{text-align:center;border-bottom:1px dashed #999;padding-bottom:15px}.receipt-head h2{margin:6px 0}.receipt-meta{display:flex;justify-content:space-between;gap:10px;padding:10px 0;border-bottom:1px solid #ddd;font-size:13px}.muted{color:#66756c}.small{font-size:11px}</style></head><body>${document.getElementById("receiptContent").innerHTML}<script>window.onload=()=>window.print()<\/script></body></html>`); win.document.close();
  });
  document.getElementById("shareReceipt").addEventListener("click", async () => {
    const text=`FarmDesk receipt\n${type}\nCustomer: ${record.buyerName||"Walk-in"}\nDate: ${record.saleDate||""}\nAmount: ${money(record.totalAmount)}\nPaid: ${money(record.paidAmount)}\nBalance: ${money(moneyBalance(record))}`;
    try { if(navigator.share) await navigator.share({title:"FarmDesk receipt",text}); else { await navigator.clipboard.writeText(text); showToast("Receipt summary copied. Paste it into WhatsApp."); } } catch(e) { if(e.name!=="AbortError") showToast("Sharing was not available on this device."); }
  });
}
async function deleteRecord(collectionName,id) {
  if(!confirm("Delete this record permanently? This action cannot be undone.")) return;
  try { await deleteDoc(doc(db,ROOT,collectionName,id)); showToast("Record deleted."); renderPage(currentPage); }
  catch(error) { showToast(readableError(error)); }
}
async function updateHatchStatus(id,status) {
  try { await updateDoc(doc(db,ROOT,"hatchBatches",id),{status,updatedAt:serverTimestamp()}); showToast(`Batch marked as ${status}.`); renderPage("hatchery"); }
  catch(error) { showToast(readableError(error)); }
}

async function enableReminders() {
  try {
    if (!("Notification" in window) || !("serviceWorker" in navigator)) return showToast("This browser does not support web notifications.");
    if (!window.FARM_VAPID_KEY || window.FARM_VAPID_KEY.includes("PASTE_")) return showToast("Push reminders need the Firebase VAPID key added during setup.");
    const supported=await isSupported(); if(!supported) return showToast("Push notifications are not supported by this browser.");
    const permission=await Notification.requestPermission(); if(permission!=="granted") return showToast("Notifications were not allowed. Enable them in your browser settings.");
    const registration=await navigator.serviceWorker.register("/firebase-messaging-sw.js");
    const messaging=getMessaging(app);
    onRegistered(messaging, async (fid) => {
      const id=fid.replace(/[^a-zA-Z0-9_-]/g,"").slice(0,120);
      await setDoc(doc(db,ROOT,"devices",id),{uid:currentUser.uid,fid,isFid:true,updatedAt:serverTimestamp(),platform:navigator.userAgent.slice(0,140)},{merge:true});
    });
    await register(messaging,{vapidKey:window.FARM_VAPID_KEY,serviceWorkerRegistration:registration});
    onMessage(messaging,payload=>{const title=payload.notification?.title||"FarmDesk reminder"; const body=payload.notification?.body||"You have a farm task due."; showToast(`${title}: ${body}`);});
    showToast("Reminders enabled on this device.");
  } catch(error) { showToast(readableError(error)); }
}

// Login and navigation
const loginForm=document.getElementById("loginForm");
loginForm.addEventListener("submit",async e=>{
  e.preventDefault(); if(!configured) return;
  const button=loginForm.querySelector("button[type=submit]"); button.disabled=true; button.textContent="Signing in…";
  try { await signInWithEmailAndPassword(auth,document.getElementById("loginEmail").value.trim(),document.getElementById("loginPassword").value); document.getElementById("loginError").textContent=""; }
  catch(error) { document.getElementById("loginError").textContent=readableError(error); }
  finally { button.disabled=false; button.textContent="Sign in"; }
});
document.querySelectorAll(".nav-item[data-page]").forEach(btn=>btn.addEventListener("click",()=>{renderPage(btn.dataset.page);document.getElementById("sidebar").classList.remove("open");}));
document.getElementById("menuBtn").addEventListener("click",()=>document.getElementById("sidebar").classList.toggle("open"));
document.getElementById("signOutBtn").addEventListener("click",()=>signOut(auth));
document.getElementById("enableAlertsBtn").addEventListener("click",enableReminders);

document.addEventListener("click",e=>{
  const open=e.target.closest("[data-open]"); if(open){const type=open.dataset.open;if(type==="hatch")openHatchForm();if(type==="egg")openEggForm();if(type==="sale")openSaleForm();return;}
  const page=e.target.closest("[data-page]");if(page&&page.dataset.page){renderPage(page.dataset.page);return;}
  const act=e.target.closest("[data-action]");if(!act)return;const id=act.dataset.id;
  if(act.dataset.action==="set-lockdown")updateHatchStatus(id,"lockdown");
  if(act.dataset.action==="set-hatched")updateHatchStatus(id,"hatched");
  if(act.dataset.action==="delete-hatch")deleteRecord("hatchBatches",id);
  if(act.dataset.action==="delete-egg")deleteRecord("eggSales",id);
  if(act.dataset.action==="delete-sale")deleteRecord("businessSales",id);
  if(act.dataset.action==="payment-egg"){const r=cached.eggSales.find(x=>x.id===id);if(r)openPaymentForm("eggSales",r);}
  if(act.dataset.action==="payment-sale"){const r=cached.businessSales.find(x=>x.id===id);if(r)openPaymentForm("businessSales",r);}
  if(act.dataset.action==="receipt-egg"){const r=cached.eggSales.find(x=>x.id===id);if(r)openReceipt(r,"Egg sale");}
  if(act.dataset.action==="receipt-sale"){const r=cached.businessSales.find(x=>x.id===id);if(r)openReceipt(r,"Business sale");}
});

if ("serviceWorker" in navigator && location.protocol === "https:") {
  navigator.serviceWorker.register("/sw.js").catch(()=>{});
}
