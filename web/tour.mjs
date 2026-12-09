// Command Center helpers: line icons, tooltips, and a first-visit guided tour. No libraries.
const P = {
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 4-6 8-6s8 2 8 6"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2 20c0-3.5 3-5.5 7-5.5s7 2 7 5.5M16 4.5a3.5 3.5 0 0 1 0 7M18 14.6c2.4.6 4 2.4 4 5.4"/>',
  rings: '<circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="6" r="2.5"/><circle cx="18" cy="18" r="2.5"/><path d="M8.2 10.9l7.6-3.8M8.2 13.1l7.6 3.8"/>',
  alert: '<path d="M12 3 2 20h20z"/><path d="M12 10v4M12 17v.5"/>',
  wire: '<path d="M4 6h16M4 12h16M4 18h10"/>',
  risk: '<path d="M3 12h4l3-8 4 16 3-8h4"/>',
  cpu: '<rect x="6" y="6" width="12" height="12" rx="1"/><path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .9-1 1.7M12 17v.5"/>',
  tour: '<circle cx="12" cy="12" r="9"/><path d="m15.5 8.5-2 5-5 2 2-5z"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  check: '<path d="M4 12l5 5L20 6"/>',
  shield: '<path d="M12 3l8 4v5c0 5-3.5 8-8 9-4.5-1-8-4-8-9V7z"/>',
  chat: '<path d="M4 5h16v11H9l-5 4z"/>',
  gavel: '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="m8 12 3 3 5-6"/>',
  target: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/><path d="M12 1v4M12 19v4M1 12h4M19 12h4"/>',
  pulse: '<path d="M2 12h5l2-5 4 10 2-5h7"/>',
};
// CSS zoom on <html> (the pages render at 85%): getBoundingClientRect is in screen px, style left/top in zoomed px.
const Z = () => parseFloat(getComputedStyle(document.documentElement).zoom) || 1;
export const icon = (n, s = 15) => `<svg class="ic" viewBox="0 0 24 24" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[n] ?? ""}</svg>`;
export function icons(root = document) { root.querySelectorAll("i[data-ic]").forEach(i => { i.outerHTML = icon(i.dataset.ic, +(i.dataset.s || 15)); }); }

// Tooltips: one floating box for every [data-tip], plus plain-English meanings for verdict tags.
const TAG = {
  "TARGET HIT": "The price reached the promised target before the stop-loss.", "TARGET PASSED": "The price was already past the target when you could first buy.",
  "STOP-LOSS HIT": "The price broke the stop-loss (the “won't fall below” level) first.", "BELOW STOP": "The price was already past the stop-loss when you could first buy.",
  "EXPIRED": "Neither the target nor the stop-loss was reached in the time window.", "NO LEVELS": "The tip gave a direction only; we checked if the price moved that way.",
  "NO ENTRY": "The tip's entry price was never reached, so no trade would have happened.", "NO PRICE": "No price history (usually a delisted stock).",
  "DUMP": "Alleged in the SEC complaint: the influencer posted about the stock, then sold within minutes.", "FLAG": "The day the graph raised a red flag, using only what was knowable that day.",
  "OPEN": "Too new to judge: no trading days after the tip yet.",
};
export function tooltips() {
  const tt = document.createElement("div"); tt.className = "tt"; tt.setAttribute("role", "tooltip"); document.body.appendChild(tt);
  let cur = null;
  const show = (el) => {
    const txt = el.dataset.tip ?? TAG[el.textContent.trim().toUpperCase()]; if (!txt) return;
    tt.textContent = txt; tt.style.display = "block";
    const z = Z(), b = el.getBoundingClientRect(), r = { left: b.left / z, top: b.top / z, right: b.right / z, bottom: b.bottom / z, width: b.width / z }, W = innerWidth / z, H = innerHeight / z, w = tt.offsetWidth, h = tt.offsetHeight;
    let x = r.left + r.width / 2 - w / 2, y = r.bottom + 8; if (y + h > H - 8) y = r.top - h - 8;
    tt.style.left = `${Math.max(8, Math.min(W - w - 8, x))}px`; tt.style.top = `${y}px`;
  };
  document.addEventListener("mouseover", (e) => { const el = e.target.closest("[data-tip], .tag"); if (el === cur) return; cur = el; if (el) show(el); else tt.style.display = "none"; });
  document.addEventListener("focusin", (e) => { const el = e.target.closest?.("[data-tip]"); if (el) show(el); });
  document.addEventListener("focusout", () => { tt.style.display = "none"; });
  addEventListener("scroll", () => { tt.style.display = "none"; }, true);
}

// Guided tour: spotlight one area at a time. Shown once; the Tour button replays it.
const STEPS = [
  ["#cbar", "0 · What this is", "Tip Trail tracks a stock tip like a flight. Everything on this screen is computed by Relate, a graph database running inside this browser tab. No server."],
  ["#cmd", "1 · Ask anything", "Type a stock (ALZN, TSLA), a tipster (Deel) or a case. Or paste your own tip, like “BUY TSLA target 400 SL 300”, and press Enter."],
  [".left", "2 · Real case files", "Tips quoted word for word in an SEC complaint and SEBI orders. Click one to track it like a flight."],
  ["#stage", "3 · The trail", "Amber = the tipster, cyan = the paid groups it reached, the line = the trail to the exchange. The colour shows the verdict."],
  ["#target", "4 · What was promised vs what happened", "The tip in plain words, the verdict from fixed rules, and a link to the exact source page."],
  ["#now", "5 · Now and next", "Today's price and the range of what happened in every past 20-day stretch of this stock. History, not a forecast."],
  ["#tabs", "6 · How the verdict was made", "Six rule-based checks, each a Cypher query run by Relate in this tab, then a red-team debate and your decision."],
  ['#ltabs [data-p="mine"]', "7 · Your own tips", "12 recent demo tips (one click each) and the tips you paste and save, kept in a private Relate database inside this browser. Nothing is uploaded."],
  [".dockbar", "8 · Deeper views", "Wire (event log), Risk (track record over time), Relate engine (every query) and World ripple (how a big day spreads to other markets)."],
  ["#tour-btn", "Done", "Replay this tour any time. Press ? for all commands. Not investment advice."],
];
export function tour(force = false) {
  if (!force && localStorage.getItem("tt-tour") === "done") return;
  let k = 0; const spot = document.createElement("div"), card = document.createElement("div");
  spot.className = "tour-spot"; card.className = "tour-card"; card.setAttribute("role", "dialog"); card.setAttribute("aria-label", "Guided tour");
  document.body.append(spot, card);
  const end = () => { spot.remove(); card.remove(); localStorage.setItem("tt-tour", "done"); removeEventListener("resize", draw); removeEventListener("keydown", key); };
  function draw() {
    const [sel, h, t] = STEPS[k], el = document.querySelector(sel); if (!el) { k++; return k < STEPS.length ? draw() : end(); }
    const z = Z(), b = el.getBoundingClientRect(), r = { left: b.left / z, top: b.top / z, right: b.right / z, bottom: b.bottom / z, width: b.width / z, height: b.height / z }, pad = 6, innerWidth = window.innerWidth / z, innerHeight = window.innerHeight / z;
    Object.assign(spot.style, { left: `${r.left - pad}px`, top: `${r.top - pad}px`, width: `${r.width + 2 * pad}px`, height: `${r.height + 2 * pad}px` });
    card.innerHTML = `<p class="tc-n">${k + 1} / ${STEPS.length}</p><h3>${h.replace(/^\d+ · /, "")}</h3><p>${t}</p><div class="tc-b"><button type="button" data-a="skip">Skip</button>${k ? '<button type="button" data-a="back">Back</button>' : ""}<button type="button" data-a="next" class="pri">${k === STEPS.length - 1 ? "Finish" : "Next →"}</button></div>`;
    const cw = 330, ch = card.offsetHeight || 180;
    let x = r.right + 16, y = r.top; if (x + cw > innerWidth - 12) x = r.left - cw - 16; if (x < 12) { x = Math.min(innerWidth - cw - 12, Math.max(12, r.left)); y = r.bottom + 14; }
    if (y + ch > innerHeight - 12) y = Math.max(12, innerHeight - ch - 12);
    Object.assign(card.style, { left: `${x}px`, top: `${y}px` });
    card.querySelector(".pri").focus();
    card.querySelectorAll("button").forEach(b => b.onclick = () => { const a = b.dataset.a; if (a === "skip") return end(); k += a === "back" ? -1 : 1; if (k >= STEPS.length) return end(); draw(); });
  }
  const key = (e) => { if (e.key === "Escape") end(); if (e.key === "ArrowRight") card.querySelector(".pri")?.click(); if (e.key === "ArrowLeft" && k) { k--; draw(); } };
  addEventListener("resize", draw); addEventListener("keydown", key); draw();
}
