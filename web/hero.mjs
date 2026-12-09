// Landing hero: a dotted night globe that flies between real tip trails, with a HUD readout per scene.
// Everything drawn is from data.json (SEBI / SEC case files); no video, no stock footage.
import * as d3 from "https://cdn.jsdelivr.net/npm/d3@7.9.0/+esm";
import * as topo from "https://cdn.jsdelivr.net/npm/topojson-client@3.1.0/+esm";
import { MARKETS } from "./ripple.mjs";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
const CY = "#22d3ee", AM = "#f5b942", RD = "#ff6b6b", GR = "#3ddc97";
const MUMBAI = [72.88, 19.07], NY = [-74.0, 40.71];
const LBL = { HIT_TARGET: "TARGET HIT", HIT_STOPLOSS: "STOP-LOSS HIT", EXPIRED: "EXPIRED", NO_LEVELS: "DIRECTION ONLY" };

function scenes(D, market) {
  const h = D.headline, us = h.us, ch = Object.fromEntries(D.channels.map(c => [c.name, c]));
  const rbl = D.postings.filter(p => p.tip_id === "AS21"), v21 = D.verdicts.find(v => v.id === "AS21") ?? {}, t21 = D.tips.find(t => t.id === "AS21") ?? {};
  const members = rbl.reduce((a, p) => a + (+ch[p.channel]?.members || 0), 0);
  const ring = (c, n, r, seed) => Array.from({ length: n }, (_, k) => { const a = 2 * Math.PI * k / n + seed; return [c[0] + r * Math.cos(a) * (1 + .25 * Math.sin(k * 2.3)), c[1] + r * .7 * Math.sin(a) * (1 + .2 * Math.cos(k * 1.7))]; });
  const e = D.early.find(x => x.influencer === "Avadhut Sathe"), warn = e?.regulator.find(r => r.kind === "warning");
  const asGroups = [...new Set(D.postings.filter(p => p.tip_id.startsWith("AS")).map(p => p.channel))];
  const list = [
    { key: "IN", place: "MUMBAI", sub: "NSE · PAID TIP GROUPS", at: MUMBAI, zoom: 1.55, col: AM, from: MUMBAI, to: ring([78, 22], rbl.length || 10, 9, .4), tag: `RBL BANK “TO 40” · ${v21.result ? LBL[v21.result] ?? v21.result : "EXPIRED"}`,
      rows: [["TIP", "AS21"], ["POSTED", `${t21.posted_date ?? "2022-06-17"} ${t21.posted_time ?? ""}`], ["GROUPS", rbl.length], ["MEMBERS", members.toLocaleString("en-IN")], ["SOURCE", "SEBI ORDER P.61"]] },
    { key: "US", place: "NEW YORK", sub: "SEC COMPLAINT · ALLEGED, NOT PROVEN", at: NY, zoom: 1.45, col: RD, from: NY, to: ring([-96, 38], 8, 13, 1.1), tag: `${us.postsSold} OF ${us.posts} POSTS · OWN SALE ≤10 MIN`, rev: true,
      rows: [["INFLUENCERS", 8], ["POSTS", us.posts], ["SOLD ≤10 MIN", us.postsSold], ["TIPS", us.tips], ["STATUS", "ALLEGED"]] },
    { key: "W", place: "WORLD", sub: "WORLD RIPPLE · 10 INDEXES", at: [10, 25], zoom: .92, col: CY, from: NY, to: MARKETS.filter(m => m.sym !== "^GSPC").map(m => m.at), tag: "ONE BIG DAY · EVERY MARKET'S NEXT MOVE",
      rows: [["MARKETS", MARKETS.length], ["SINCE", "2020"], ["ENGINE", "RELATE WASM"], ["SERVERS", 0], ["MODE", "HISTORY"]] },
    { key: "EW", place: "EARLY WARNING", sub: "GRAPH FLAG VS REGULATOR", at: MUMBAI, zoom: 1.8, col: RD, from: MUMBAI, to: ring([77, 21], Math.min(14, asGroups.length || 10), 7, 2.2), tag: `FLAGGED ${warn?.months_earlier ?? 17} MONTHS BEFORE SEBI`,
      rows: [["GRAPH FLAG", e?.flag ?? "2022-09-19"], ["SEBI WARNING", warn?.date ?? "2024-03-01"], ["EARLIER", `${warn?.months_earlier ?? 17} MO`], ["TIPS AFTER", e?.tipsAfter ?? 41], ["ORDERS AFTER", e?.memberOrdersAfter ?? 230]] },
  ];
  const order = market === "IN" ? ["IN", "EW", "W", "US"] : ["US", "W", "IN", "EW"];
  return order.map(k => list.find(s => s.key === k));
}

export async function initHero(D) {
  const cv = $("hero-cv"); if (!cv) return;
  const world = await fetch("https://cdn.jsdelivr.net/npm/world-atlas@2.0.2/land-110m.json").then(r => r.json());
  const land = topo.feature(world, world.objects.land);
  const dots = []; for (let lat = -58; lat <= 78; lat += 1.7) { const step = 1.7 / Math.max(.25, Math.cos(lat * Math.PI / 180)); for (let lon = -180; lon < 180; lon += step) if (d3.geoContains(land, [lon, lat])) dots.push([lon, lat]); }
  const ctx = cv.getContext("2d"), dpr = Math.min(1.6, devicePixelRatio || 1);
  let W = 0, H = 0; const size = () => { const b = cv.getBoundingClientRect(); W = b.width; H = b.height; cv.width = W * dpr; cv.height = H * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); };
  size(); addEventListener("resize", size);
  let SC = scenes(D, document.documentElement.dataset.market), k = 0, t0 = performance.now(), cam = { rot: [-SC[0].at[0], -SC[0].at[1] * .6], zoom: SC[0].zoom }, from = { ...cam };
  const DUR = 7000, FLY = 1800;
  const hud = (s) => {
    $("hx-place").textContent = s.place; $("hx-sub").textContent = s.sub;
    $("hx-rows").innerHTML = s.rows.map(([a, b], i) => `<div style="animation-delay:${.15 + i * .12}s"><span>${esc(a)}</span><b>${esc(b)}</b></div>`).join("");
    $("hx-hud").classList.remove("in"); void $("hx-hud").offsetWidth; $("hx-hud").classList.add("in");
    if ($("hx-n")) $("hx-n").textContent = `${String(k % SC.length + 1).padStart(2, "0")}/${String(SC.length).padStart(2, "0")}`;
  };
  addEventListener("tt-market", () => { SC = scenes(D, document.documentElement.dataset.market); k = 0; t0 = performance.now(); from = { ...cam }; hud(SC[0]); });
  hud(SC[0]); captures(D);
  const ease = d3.easeCubicInOut;
  function frame(now) {
    if (!reduced) requestAnimationFrame(frame);
    if (document.hidden || cv.getBoundingClientRect().bottom < 0) return;
    let el = now - t0; if (el > DUR) { k++; t0 = now; el = 0; from = { ...cam }; hud(SC[k % SC.length]); }
    const s = SC[k % SC.length], p = reduced ? 1 : ease(Math.min(1, el / FLY)), drift = reduced ? 0 : el / 1000 * 1.2;
    const tgt = { rot: [-s.at[0] + 8 - drift, -s.at[1] * .6], zoom: s.zoom * (1 + (reduced ? 0 : .04 * el / DUR)) };
    cam = { rot: [from.rot[0] + (tgt.rot[0] - from.rot[0]) * p, from.rot[1] + (tgt.rot[1] - from.rot[1]) * p], zoom: from.zoom + (tgt.zoom - from.zoom) * p };
    const R = Math.min(W, H) * .5 * cam.zoom, cx = W * .5, cy = H * .56;
    const proj = d3.geoOrthographic().rotate([cam.rot[0], cam.rot[1], 0]).scale(R).translate([cx, cy]).clipAngle(90), path = d3.geoPath(proj, ctx);
    ctx.clearRect(0, 0, W, H);
    // sphere + rim glow
    const g = ctx.createRadialGradient(cx - R * .3, cy - R * .35, R * .1, cx, cy, R); g.addColorStop(0, "#0c2229"); g.addColorStop(1, "#05090b");
    ctx.beginPath(); path({ type: "Sphere" }); ctx.fillStyle = g; ctx.fill();
    ctx.strokeStyle = "rgba(34,211,238,.35)"; ctx.lineWidth = 1.2; ctx.stroke();
    ctx.beginPath(); path(d3.geoGraticule10()); ctx.strokeStyle = "rgba(34,211,238,.06)"; ctx.lineWidth = .6; ctx.stroke();
    // outer ring with ticks, slowly turning
    if (R < Math.max(W, H)) { ctx.save(); ctx.translate(cx, cy); ctx.rotate(now / 40000); ctx.strokeStyle = "rgba(154,163,168,.22)"; ctx.beginPath(); ctx.arc(0, 0, R * 1.07, 0, 2 * Math.PI); ctx.stroke();
      for (let i = 0; i < 120; i++) { const a = i * Math.PI / 60, l = i % 10 ? 4 : 10; ctx.beginPath(); ctx.moveTo(Math.cos(a) * R * 1.07, Math.sin(a) * R * 1.07); ctx.lineTo(Math.cos(a) * (R * 1.07 + l), Math.sin(a) * (R * 1.07 + l)); ctx.stroke(); } ctx.restore(); }
    // land dots
    const c0 = [-cam.rot[0], -cam.rot[1]];
    for (const d of dots) { const dist = d3.geoDistance(d, c0); if (dist > 1.55) continue; const q = proj(d); if (!q) continue; ctx.fillStyle = `rgba(130,215,230,${.2 + .65 * Math.cos(dist)})`; ctx.fillRect(q[0], q[1], 1.9, 1.9); }
    // trails
    const show = Math.max(0, (el - FLY * .6) / 1400);
    s.to.forEach((to, i) => {
      const a = s.rev ? to : s.from, b = s.rev ? s.from : to, f = d3.geoInterpolate(a, b), pr = Math.min(1, Math.max(0, show - i * .06));
      if (pr <= 0) return;
      const pts = d3.range(0, pr + 1e-6, .02).map(f);
      ctx.beginPath(); path({ type: "LineString", coordinates: pts }); ctx.strokeStyle = s.col; ctx.globalAlpha = .7; ctx.lineWidth = 1.8; ctx.stroke(); ctx.globalAlpha = 1;
      const c = proj(f(pr < 1 ? pr : ((now / 1800 + i * .19) % 1))); if (c && d3.geoDistance(f(pr), c0) < 1.55) { ctx.beginPath(); ctx.arc(c[0], c[1], 2.4, 0, 7); ctx.fillStyle = "#fff"; ctx.shadowColor = s.col; ctx.shadowBlur = 10; ctx.fill(); ctx.shadowBlur = 0; }
      const e2 = proj(to); if (e2 && pr >= 1 && d3.geoDistance(to, c0) < 1.55) { ctx.beginPath(); ctx.arc(e2[0], e2[1], 2.2, 0, 7); ctx.fillStyle = s.col; ctx.fill(); }
    });
    // scan ring + bracket on the scene's centre
    const tp = proj(s.from);
    if (tp && d3.geoDistance(s.from, c0) < 1.5) {
      const ph = (now % 2600) / 2600;
      ctx.save(); ctx.translate(tp[0], tp[1]); ctx.scale(1, .42);
      for (const o of [0, .5]) { const q = (ph + o) % 1; ctx.beginPath(); ctx.arc(0, 0, 18 + q * R * .35, 0, 7); ctx.strokeStyle = `rgba(34,211,238,${.55 * (1 - q)})`; ctx.lineWidth = 3 * (1 - q) + .5; ctx.stroke(); }
      ctx.restore();
      const z = 16, x = tp[0], y = tp[1], l = 6; ctx.strokeStyle = s.col; ctx.lineWidth = 1.4; ctx.beginPath();
      ctx.moveTo(x - z, y - z + l); ctx.lineTo(x - z, y - z); ctx.lineTo(x - z + l, y - z); ctx.moveTo(x + z - l, y - z); ctx.lineTo(x + z, y - z); ctx.lineTo(x + z, y - z + l);
      ctx.moveTo(x + z, y + z - l); ctx.lineTo(x + z, y + z); ctx.lineTo(x + z - l, y + z); ctx.moveTo(x - z + l, y + z); ctx.lineTo(x - z, y + z); ctx.lineTo(x - z, y + z - l); ctx.stroke();
      ctx.font = "700 11px JetBrains Mono, monospace"; ctx.fillStyle = s.col; if (Math.abs(x - W / 2) > 330 || y > H * .9) ctx.fillText(s.tag, x + z + 8, y - z + 9);
    }
  }
  requestAnimationFrame(frame);
}

// Right-hand "captures": real quotes from the case files fill in one by one.
function captures(D) {
  const box = $("hx-caps"); if (!box) return;
  const q = D.tips.filter(t => t.quote).slice(0, 24);
  box.innerHTML = q.map(t => `<div title="${esc(t.id)}"><i>${esc(t.id)}</i>${esc(t.quote.slice(0, 70))}</div>`).join("");
  let i = 0; const cells = [...box.children];
  const tick = () => { cells[i % cells.length].classList.add("on"); $("hx-cn").textContent = `${String(Math.min(i + 1, cells.length)).padStart(2, "0")}/${String(D.headline.tips + D.headline.us.tips).padStart(2, "0")}`; i++; if (i < cells.length) setTimeout(tick, reduced ? 0 : 650); };
  tick();
}
