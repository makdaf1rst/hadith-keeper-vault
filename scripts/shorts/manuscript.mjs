// Manuscript look for HyperFrames: manuscriptHtml(d) -> index.html. Audio is mixed afterwards by shorts.mjs.
const bnDigits = (v) => String(v).replace(/\d/g, (d) => "০১২৩৪৫৬৭৮৯"[d]);
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const r2 = (x) => Math.round(x * 1000) / 1000;

// 8-point star (two squares) as an SVG path centred on cx,cy.
function star(cx, cy, R, r, points = 8) {
  const pts = [];
  for (let i = 0; i < points * 2; i++) {
    const a = (Math.PI * i) / points - Math.PI / 2, rad = i % 2 ? r : R;
    pts.push(`${r2(cx + rad * Math.cos(a))},${r2(cy + rad * Math.sin(a))}`);
  }
  return `M${pts.join("L")}Z`;
}

// Seeded PRNG so every render of the same hadith is identical.
function rng(seed) {
  return () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

export function manuscriptHtml(d) {
  const bn = d.lang === "bn", end = d.lead + d.narration, total = r2(end + d.outro);
  const T = bn
    ? { hadith: `হাদিস ${bnDigits(d.n)}${d.parts > 1 ? ` · পর্ব ${bnDigits(d.part)}/${bnDigits(d.parts)}` : ""}`, book: `কিতাব ${bnDigits(d.book.book_number)}`, credit: "আবৃত্তি: সাদমান", outro: ["সকল ১৬,৫৪৬ হাদিস বিনামূল্যে পড়ুন", "পরবর্তী হাদিসের জন্য ফলো করুন"] }
    : { hadith: `Hadith ${d.n}${d.parts > 1 ? ` · Part ${d.part}/${d.parts}` : ""}`, book: `Book ${d.book.book_number} · ${d.book.title_en.replace(/^(?:Book\s+)?\d+\s*[—–-]\s*/i, "")}`, credit: "Recited by Sadman", outro: ["Read all 16,546 hadith free", "Follow for the next hadith"] };

  const starts = d.pages.map((lines, p) => (p === 0 ? 0 : d.lead + lines[0][0].start));
  const pages = d.pages.map((lines, p) => {
    const stop = p + 1 < d.pages.length ? starts[p + 1] : end;
    const words = lines.flat().map((t) => `<span class="w" data-t="${r2(d.lead + t.start)}" data-e="${r2(d.lead + t.end)}">${esc(t.text).replace(/ﷺ/g, '<span class="saw">ﷺ</span>')}</span>`);
    return `<div id="page-${p}" class="clip page" data-start="${r2(starts[p])}" data-duration="${r2(stop - starts[p])}" data-track-index="5"><div class="page-in">${words.join(" ")}</div></div>`;
  });

  const rand = rng(d.n);
  const dust = Array.from({ length: 22 }, (_, i) => {
    const x = Math.round(rand() * 1080), y = Math.round(400 + rand() * 1500), s = r2(2 + rand() * 4), o = r2(0.25 + rand() * 0.5);
    return `<i class="dust" id="dust-${i}" style="left:${x}px;top:${y}px;width:${s}px;height:${s}px;opacity:${o}" data-rise="${Math.round(160 + rand() * 360)}" data-sway="${Math.round(-40 + rand() * 80)}"></i>`;
  });

  const tile = 216, half = tile / 2;
  const patternSvg = `<svg width="1700" height="2700" viewBox="0 0 1700 2700" xmlns="http://www.w3.org/2000/svg"><defs><pattern id="girih" width="${tile}" height="${tile}" patternUnits="userSpaceOnUse">
    <path d="${star(half, half, 74, 34)}" fill="none" stroke="#C9A24A" stroke-width="1.6"/>
    <path d="${star(half, half, 40, 18)}" fill="none" stroke="#C9A24A" stroke-width="1"/>
    <path d="${star(0, 0, 40, 18)} ${star(tile, 0, 40, 18)} ${star(0, tile, 40, 18)} ${star(tile, tile, 40, 18)}" fill="none" stroke="#C9A24A" stroke-width="1"/>
    <path d="M${half} ${half - 74}V0M${half} ${half + 74}V${tile}M${half - 74} ${half}H0M${half + 74} ${half}H${tile}" stroke="#C9A24A" stroke-width="1"/>
  </pattern></defs><rect width="1700" height="2700" fill="url(#girih)"/></svg>`;
  const rosette = `<svg viewBox="-200 -200 400 400" width="400" height="400"><path d="${star(0, 0, 190, 120, 16)}" fill="none" stroke="#E2B65A" stroke-width="2"/><path d="${star(0, 0, 150, 70, 8)}" fill="none" stroke="#E2B65A" stroke-width="2.5"/><circle r="58" fill="none" stroke="#E2B65A" stroke-width="1.5"/><circle r="196" fill="none" stroke="#E2B65A" stroke-width="1" opacity=".5"/></svg>`;
  const divider = `<svg width="380" height="24" viewBox="0 0 380 24"><path d="M0 12H160M220 12H380" stroke="#C9A24A" stroke-width="1.2" opacity=".7"/><path d="${star(190, 12, 11, 5)}" fill="#C9A24A"/><circle cx="168" cy="12" r="2" fill="#C9A24A"/><circle cx="212" cy="12" r="2" fill="#C9A24A"/></svg>`;
  const grain = `url("data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300"><filter id="n"><feTurbulence type="fractalNoise" baseFrequency=".9" numOctaves="2" stitchTiles="stitch"/><feColorMatrix values="0 0 0 0 1 0 0 0 0 .95 0 0 0 0 .85 0 0 0 .55 0"/></filter><rect width="300" height="300" filter="url(#n)"/></svg>')}")`;
  const body = bn ? "'Noto Serif Bengali', serif" : "'Lora', serif";

  return `<!doctype html>
<html lang="${d.lang}">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=1080, height=1920" />
<script src="https://cdn.jsdelivr.net/npm/gsap@3.14.2/dist/gsap.min.js"></script>
<style>
@font-face { font-family: "Lora"; src: url("assets/fonts/Lora.ttf"); font-weight: 400 700; }
@font-face { font-family: "Noto Serif Bengali"; src: url("assets/fonts/NotoSerifBengali.ttf"); font-weight: 100 900; }
@font-face { font-family: "Amiri"; src: url("assets/fonts/Amiri-Regular.ttf"); }
@font-face { font-family: "EB Garamond"; src: url("assets/fonts/EBGaramond.ttf"); font-weight: 400 800; }
@font-face { font-family: "EB Garamond"; src: url("assets/fonts/EBGaramond-Italic.ttf"); font-weight: 400 800; font-style: italic; }
:root { --green: #0A2219; --gold: #C9A24A; --gold-hi: #F0CF7C; --cream: #EFE6D2; --body: ${body}; }
* { margin: 0; padding: 0; box-sizing: border-box; }
html, body { width: 1080px; height: 1920px; overflow: hidden; background: var(--green); }
#root { position: relative; width: 100%; height: 100%; overflow: hidden; font-family: var(--body); color: var(--cream); }
.layer { position: absolute; inset: 0; pointer-events: none; }
#bg { background: radial-gradient(ellipse 95% 60% at 50% 34%, #154030 0%, #0C281D 42%, #061711 78%, #040F0B 100%); }
#rays { inset: auto; left: -560px; top: -1300px; width: 2200px; height: 2200px; opacity: .16;
  background: repeating-conic-gradient(from 0deg at 50% 50%, rgba(240,207,124,.55) 0deg 2.2deg, transparent 2.2deg 9deg);
  -webkit-mask-image: radial-gradient(circle at 50% 50%, #000 0%, rgba(0,0,0,.5) 34%, transparent 60%); mask-image: radial-gradient(circle at 50% 50%, #000 0%, rgba(0,0,0,.5) 34%, transparent 60%); }
#pattern { inset: auto; left: -310px; top: -390px; opacity: .13; }
#vignette { background: radial-gradient(ellipse 80% 70% at 50% 45%, transparent 45%, rgba(2,8,6,.72) 100%); }
#grain { background-image: ${grain}; opacity: .07; mix-blend-mode: overlay; }
.dust { position: absolute; border-radius: 50%; background: #F6DC92; }
#frame { inset: 46px; border: 1.5px solid rgba(201,162,74,.38); }
#frame::after { content: ""; position: absolute; inset: 10px; border: 1px solid rgba(201,162,74,.18); }
#header { position: absolute; top: 206px; left: 0; width: 1080px; text-align: center; }
#wordmark { font-family: "Lora", serif; font-weight: 600; font-size: 30px; letter-spacing: .42em; padding-left: .42em; color: var(--gold); }
#divider { margin: 18px auto 14px; display: block; }
#hadith-no { font-family: ${bn ? "var(--body)" : "'EB Garamond', serif"}; font-size: 58px; font-weight: 500; color: var(--cream); line-height: 1.1; }
#book { margin-top: 10px; font-family: ${bn ? "var(--body)" : "'EB Garamond', serif"}; font-style: ${bn ? "normal" : "italic"}; font-size: 32px; color: rgba(239,230,210,.62); padding: 0 120px; line-height: 1.25; }
#stage { position: absolute; left: 90px; width: 840px; top: 500px; height: 690px; }
.page { position: absolute; inset: 0; display: flex; align-items: center; }
.page-in { font-size: ${bn ? 58 : 62}px; line-height: ${bn ? 1.62 : 1.48}; font-weight: 400; text-wrap: pretty; }
.w { color: rgba(239,230,210,.5); }
.saw { font-family: "Amiri", serif; font-size: 1.05em; }
#progress { position: absolute; left: 90px; top: 1222px; width: 840px; height: 2px; background: rgba(201,162,74,.18); }
#progress-fill { position: absolute; inset: 0; background: linear-gradient(90deg, #8E6E2C, var(--gold-hi)); transform-origin: 0 50%; }
#footer { position: absolute; top: 1252px; left: 0; width: 1080px; text-align: center; font-size: 28px; letter-spacing: .04em; color: rgba(239,230,210,.6); }
#footer b { color: var(--gold); font-weight: 500; }
#outro { position: absolute; left: 0; top: 520px; width: 1080px; height: 700px; text-align: center; }
#rosette { position: absolute; left: 340px; top: 0; opacity: .55; }
#outro-1 { position: absolute; top: 430px; width: 100%; font-size: ${bn ? 46 : 50}px; color: var(--cream); }
#outro-2 { position: absolute; top: 510px; width: 100%; font-family: "Lora", serif; font-size: 66px; font-weight: 600; color: var(--gold-hi); text-shadow: 0 0 28px rgba(226,182,90,.35); }
#outro-3 { position: absolute; top: 610px; width: 100%; font-size: ${bn ? 34 : 36}px; color: rgba(239,230,210,.7); }
</style>
</head>
<body>
<div id="root" data-composition-id="main" data-start="0" data-duration="${total}" data-width="1080" data-height="1920">
  <div id="bg" class="layer" data-layout-ignore></div>
  <div id="rays" class="layer" data-layout-ignore></div>
  <div id="pattern" class="layer" data-layout-ignore>${patternSvg}</div>
  <div id="dust" class="layer" data-layout-ignore>${dust.join("")}</div>
  <div id="vignette" class="layer" data-layout-ignore></div>
  <div id="frame" class="layer" data-layout-ignore></div>
  <div id="header">
    <div id="wordmark">JAMI AL-KAMIL</div>
    <svg id="divider" data-layout-ignore width="380" height="24" viewBox="0 0 380 24">${divider.replace(/^<svg[^>]*>|<\/svg>$/g, "")}</svg>
    <div id="hadith-no">${esc(T.hadith)}</div>
    <div id="book">${esc(T.book)}</div>
  </div>
  <div id="stage">${pages.join("\n")}</div>
  <div id="progress" data-layout-ignore><div id="progress-fill"></div></div>
  <div id="footer">${esc(T.credit)} &nbsp;·&nbsp; <b>jami-al-kamil.com</b></div>
  <div id="outro" class="clip" data-start="${r2(end)}" data-duration="${r2(d.outro)}" data-track-index="6">
    <div id="rosette" data-layout-ignore>${rosette}</div>
    <div id="outro-1">${esc(T.outro[0])}</div>
    <div id="outro-2">jami-al-kamil.com</div>
    <div id="outro-3">${esc(T.outro[1])}</div>
  </div>
  <div id="grain" class="layer" data-layout-ignore></div>
</div>
<script>
  const total = ${total}, end = ${r2(end)};
  const tl = gsap.timeline({ paused: true });
  // Background: everything drifts once across the whole video (no infinite repeats, seek-safe).
  tl.fromTo("#pattern", { x: 0, y: 0 }, { x: -108, y: -216, duration: total, ease: "none" }, 0);
  tl.fromTo("#rays", { rotation: -5 }, { rotation: 5, duration: total, ease: "sine.inOut" }, 0);
  tl.fromTo("#rays", { opacity: .1 }, { opacity: .2, duration: 3.2, ease: "sine.inOut", yoyo: true, repeat: Math.max(1, Math.floor(total / 3.2) - 1) }, 0);
  document.querySelectorAll(".dust").forEach((el) => {
    tl.fromTo(el, { y: 0, x: 0 }, { y: -Number(el.dataset.rise), x: Number(el.dataset.sway), duration: total, ease: "none" }, 0);
  });
  // Words: dim cream -> glowing gold on the spoken word, glow settles after it ends.
  document.querySelectorAll(".w").forEach((el) => {
    const t = Number(el.dataset.t), e = Math.max(Number(el.dataset.e), t + 0.15);
    tl.fromTo(el, { color: "rgba(239,230,210,0.5)", textShadow: "0 0 0px rgba(240,207,124,0)" }, { color: "#F0CF7C", textShadow: "0 0 22px rgba(240,207,124,0.55)", duration: 0.14, ease: "power2.out" }, t);
    tl.to(el, { color: "#E2B65A", textShadow: "0 0 0px rgba(240,207,124,0)", duration: 0.5, ease: "power1.out" }, e);
  });
  // Pages: rise in (except page 0, which is the frame-0 hook), lift out before the next.
  document.querySelectorAll(".page").forEach((el, i) => {
    const s = Number(el.dataset.start), stop = s + Number(el.dataset.duration), inner = el.querySelector(".page-in");
    if (i > 0) tl.fromTo(inner, { opacity: 0, y: 26 }, { opacity: 1, y: 0, duration: 0.45, ease: "power3.out" }, s);
    tl.to(inner, { opacity: 0, y: -18, duration: 0.28, ease: "power2.in" }, stop - 0.28);
  });
  // Spoken "Hadith N." prefix: the number lights up while it is read, so frame 0..first word isn't static.
  tl.fromTo("#hadith-no", { color: "#EFE6D2", textShadow: "0 0 0px rgba(240,207,124,0)" }, { color: "#F0CF7C", textShadow: "0 0 26px rgba(240,207,124,0.5)", duration: 0.5, ease: "power2.out" }, ${d.lead});
  tl.to("#hadith-no", { color: "#EFE6D2", textShadow: "0 0 0px rgba(240,207,124,0)", duration: 0.8, ease: "power1.inOut" }, ${r2(Math.max(d.lead + 0.6, d.lead + d.pages[0][0][0].start - 0.4))});
  tl.fromTo("#divider", { scaleX: 0.6, opacity: 0.4 }, { scaleX: 1, opacity: 1, duration: 1.4, ease: "power3.out" }, 0);
  tl.fromTo("#progress-fill", { scaleX: 0 }, { scaleX: 1, duration: end - ${d.lead}, ease: "none" }, ${d.lead});
  tl.to(["#progress", "#footer"], { opacity: 0, duration: 0.3 }, end - 0.3);
  // Outro CTA.
  tl.fromTo("#rosette", { opacity: 0, scale: 0.7, rotation: -30 }, { opacity: 0.55, scale: 1, rotation: 0, duration: 1.2, ease: "power3.out" }, end);
  tl.fromTo("#rosette", { rotation: 0 }, { rotation: 22, duration: ${d.outro} - 1.2, ease: "none", immediateRender: false }, end + 1.2);
  ["#outro-1", "#outro-2", "#outro-3"].forEach((id, i) => tl.fromTo(id, { opacity: 0, y: 20 }, { opacity: 1, y: 0, duration: 0.5, ease: "power3.out" }, end + 0.25 + i * 0.22));
  window.__timelines["main"] = tl;
  tl.seek(0);
</script>
</body>
</html>
`;
}

