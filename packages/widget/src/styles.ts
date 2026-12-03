export const STYLES = /* css */ `
:host {
  --ss-accent: #7c3aed;
  --ss-accent-ink: #fff;
  --ss-bg: #fff;
  --ss-ink: #18181b;
  --ss-muted: #71717a;
  --ss-line: #e4e4e7;
  --ss-soft: #f4f4f5;
  --ss-radius: 16px;
  --ss-font: ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
  all: initial;
  display: block;
  font-family: var(--ss-font);
  color: var(--ss-ink);
  -webkit-font-smoothing: antialiased;
}
*, *::before, *::after { box-sizing: border-box; }
button { font: inherit; cursor: pointer; }
.launcher, .btn {
  display: inline-flex; align-items: center; justify-content: center; gap: 8px;
  border: 0; border-radius: 999px; padding: 14px 22px; min-height: 48px;
  background: var(--ss-accent); color: var(--ss-accent-ink); font-weight: 600; font-size: 15px;
  transition: transform .15s ease, opacity .15s ease;
}
.btn:active, .launcher:active { transform: scale(.98); }
.btn[disabled] { opacity: .45; cursor: not-allowed; }
.btn.secondary { background: var(--ss-soft); color: var(--ss-ink); }
.btn.ghost { background: transparent; color: var(--ss-ink); padding: 10px 14px; min-height: 40px; }
.btn.block { width: 100%; }
.link { background: none; border: 0; color: var(--ss-muted); text-decoration: underline; font-size: 13px; padding: 6px; }
.floating { position: fixed; z-index: 2147483000; bottom: 20px; right: 20px; box-shadow: 0 10px 30px rgba(0,0,0,.2); }
.floating.left { right: auto; left: 20px; }
.inline-card { border: 1px solid var(--ss-line); border-radius: var(--ss-radius); padding: 20px; background: var(--ss-bg); }
.overlay {
  position: fixed; inset: 0; z-index: 2147483001; background: rgba(9,9,11,.55);
  display: flex; align-items: stretch; justify-content: center;
}
.sheet {
  position: relative; background: var(--ss-bg); width: 100%; max-width: 100%; height: 100%;
  overflow-y: auto; -webkit-overflow-scrolling: touch; display: flex; flex-direction: column;
}
.inline .sheet { height: auto; border-radius: var(--ss-radius); border: 1px solid var(--ss-line); overflow: visible; }
@media (min-width: 640px) {
  .overlay { align-items: center; padding: 24px; }
  .overlay .sheet { max-width: 480px; height: auto; max-height: 92vh; border-radius: 20px; }
}
.topbar { display: flex; align-items: center; justify-content: space-between; padding: 10px 12px 0 16px; min-height: 52px; }
.topbar .title { font-weight: 600; font-size: 15px; }
.icon-btn { width: 40px; height: 40px; border-radius: 999px; border: 0; background: var(--ss-soft); color: var(--ss-ink); font-size: 20px; line-height: 1; }
.body { padding: 8px 20px 24px; display: flex; flex-direction: column; gap: 16px; flex: 1; }
h2 { font-size: 22px; line-height: 1.25; margin: 0; font-weight: 700; letter-spacing: -.01em; }
h3 { font-size: 16px; margin: 0; font-weight: 650; }
p { margin: 0; line-height: 1.5; font-size: 15px; }
.muted { color: var(--ss-muted); font-size: 13px; }
.check { display: flex; gap: 12px; align-items: flex-start; font-size: 15px; line-height: 1.4; padding: 12px; border: 1px solid var(--ss-line); border-radius: 12px; }
.check input { width: 22px; height: 22px; margin: 0; accent-color: var(--ss-accent); flex: none; }
ul.bullets { margin: 0; padding-left: 18px; display: grid; gap: 6px; font-size: 15px; line-height: 1.45; }
.stage { position: relative; width: 100%; border-radius: 18px; overflow: hidden; background: #0b0b0f; aspect-ratio: 3 / 4; }
.stage video, .stage canvas, .stage img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.stage video.mirror { transform: scaleX(-1); }
.hint {
  position: absolute; left: 50%; bottom: 14px; transform: translateX(-50%);
  background: rgba(0,0,0,.6); color: #fff; border-radius: 999px; padding: 8px 14px; font-size: 14px; white-space: nowrap;
}
.hint.ok { background: rgba(22,163,74,.85); }
.status { text-align: center; font-weight: 600; min-height: 24px; }
.progress { height: 6px; border-radius: 99px; background: var(--ss-soft); overflow: hidden; }
.progress > i { display: block; height: 100%; background: var(--ss-accent); transition: width .6s ease; }
.error { background: #fef2f2; color: #991b1b; border-radius: 12px; padding: 12px 14px; font-size: 14px; }
.warn { background: #fffbeb; color: #92400e; border-radius: 12px; padding: 12px 14px; font-size: 14px; }
.derm { background: #fff7ed; border: 1px solid #fed7aa; border-radius: 14px; padding: 14px; display: grid; gap: 6px; }
.badge { display: inline-block; font-size: 11px; font-weight: 700; letter-spacing: .04em; text-transform: uppercase; padding: 3px 8px; border-radius: 99px; background: var(--ss-soft); color: var(--ss-muted); }
.strengths li::marker { content: "✓  "; color: #16a34a; }
.sticky { position: sticky; bottom: 0; padding: 12px 20px calc(12px + env(safe-area-inset-bottom)); background: linear-gradient(to top, var(--ss-bg) 70%, transparent); }
.chips { display: flex; flex-wrap: wrap; gap: 6px; }
.chip { font-size: 12px; padding: 4px 9px; border-radius: 99px; background: var(--ss-soft); color: var(--ss-ink); }
.tier { display: grid; gap: 10px; }
.product { display: grid; grid-template-columns: 76px 1fr; gap: 12px; padding: 12px; border: 1px solid var(--ss-line); border-radius: 14px; }
.product .rank { grid-column: 1 / -1; justify-self: start; font-size: 12px; font-weight: 700; padding: 3px 9px; border-radius: 99px; background: var(--ss-soft); color: var(--ss-ink); }
.product .rank.best { background: var(--ss-accent); color: var(--ss-accent-ink); }
.picked-for { font-size: 14px; color: var(--ss-muted); line-height: 1.5; }
.product img { width: 76px; height: 76px; object-fit: cover; border-radius: 10px; background: var(--ss-soft); }
.product .meta { display: grid; gap: 6px; min-width: 0; }
.product .row { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
.product .title { font-weight: 600; font-size: 15px; line-height: 1.3; }
.price { font-weight: 600; font-size: 14px; }
.product .row .btn { white-space: nowrap; flex: none; }
.product .row .muted { min-width: 0; }
.tod { font-size: 11px; font-weight: 700; padding: 2px 7px; border-radius: 6px; background: #eef2ff; color: #3730a3; }
.tabs { display: flex; gap: 6px; background: var(--ss-soft); padding: 4px; border-radius: 999px; }
.tabs button { flex: 1; border: 0; background: transparent; padding: 8px; border-radius: 999px; font-weight: 600; font-size: 14px; color: var(--ss-muted); }
.tabs button[aria-selected="true"] { background: var(--ss-bg); color: var(--ss-ink); box-shadow: 0 1px 3px rgba(0,0,0,.08); }
.routine { display: grid; gap: 8px; counter-reset: step; }
.routine-step { display: grid; grid-template-columns: 28px 1fr; gap: 10px; align-items: center; font-size: 14px; }
.routine-step::before { counter-increment: step; content: counter(step); width: 28px; height: 28px; border-radius: 99px; display: grid; place-items: center; background: var(--ss-accent); color: var(--ss-accent-ink); font-weight: 700; font-size: 13px; }
.spinner { width: 28px; height: 28px; border-radius: 99px; border: 3px solid var(--ss-soft); border-top-color: var(--ss-accent); animation: spin 0.9s linear infinite; margin: 24px auto; }
@keyframes spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { * { animation: none !important; transition: none !important; } }
/* ---- results: header, carousel, tabs, recommendation ---- */
.res-title { display: grid; gap: 10px; min-width: 0; }
.res-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.res-head h2 { font-size: 22px; min-width: 0; }
.res-sub { color: var(--ss-muted); font-size: 15px; line-height: 1.55; }
.btn.outline { background: var(--ss-bg); color: var(--ss-accent); border: 1.5px solid var(--ss-accent); border-radius: 10px; padding: 8px 12px; min-height: 40px; font-size: 14px; white-space: nowrap; flex: none; }
.viewer { background: #111827; border-radius: 18px; overflow: hidden; color: #fff; }
.track-wrap { position: relative; }
.track { display: flex; overflow-x: auto; scroll-snap-type: x mandatory; scrollbar-width: none; -webkit-overflow-scrolling: touch; overscroll-behavior-x: contain; }
.track::-webkit-scrollbar { display: none; }
.slide { flex: 0 0 100%; scroll-snap-align: center; scroll-snap-stop: always; max-height: 72vh; width: 100%; display: flex; }
.slide svg { width: 100%; height: 100%; display: block; }
.layer.pick { cursor: pointer; }
.nav { position: absolute; top: 50%; transform: translateY(-50%); width: 44px; height: 44px; border-radius: 999px; border: 0; background: rgba(255,255,255,.95); color: #111827; font-size: 28px; line-height: 1; display: grid; place-items: center; padding: 0 0 3px; box-shadow: 0 2px 10px rgba(0,0,0,.25); }
.nav.prev { left: 10px; } .nav.next { right: 10px; }
.nav[disabled] { background: rgba(255,255,255,.35); color: rgba(17,24,39,.6); cursor: default; }
.scorebar { display: flex; align-items: baseline; gap: 10px; padding: 12px 18px 14px; min-height: 62px; }
.scorebar .facts { min-width: 0; }
.scorebar.hidden > * { visibility: hidden; }
.scorebar .big { font-size: 34px; font-weight: 700; line-height: 1; }
.scorebar .facts { font-size: 16px; color: #e5e7eb; }
.scorebar .big.ga { color: #22c55e; } .scorebar .big.gb { color: #facc15; } .scorebar .big.gc { color: #fb923c; } .scorebar .big.gd { color: #f87171; }
.detail { display: grid; gap: 10px; margin-top: 4px; }
.detail-title { font-size: 20px; }
.detail-sub { display: flex; align-items: center; gap: 12px; min-height: 30px; }
.muted-line { color: var(--ss-muted); font-size: 15px; }
.grade { font-size: 14px; font-weight: 600; padding: 5px 12px; border-radius: 8px; }
.word { font-size: 14px; font-weight: 600; }
.grade.ga { background: #dcfce7; color: #15803d; } .word.ga { color: #15803d; }
.grade.gb { background: #fef9c3; color: #a16207; } .word.gb { color: #a16207; }
.grade.gc { background: #ffedd5; color: #c2410c; } .word.gc { color: #c2410c; }
.grade.gd { background: #fee2e2; color: #b91c1c; } .word.gd { color: #b91c1c; }
.tabs-wrap { display: grid; gap: 10px; margin: 0 -20px; }
.tablist { display: flex; gap: 10px; overflow-x: auto; scrollbar-width: none; padding: 2px 20px; scroll-padding: 0 20px; }
.tablist::-webkit-scrollbar { display: none; }
.tab { flex: none; border: 1.5px solid var(--ss-ink); background: var(--ss-bg); color: var(--ss-ink); border-radius: 999px; padding: 9px 16px; font-weight: 600; font-size: 14px; white-space: nowrap; }
.tab.ga { border-color: #15803d; color: #15803d; } .tab.gb { border-color: #a16207; color: #a16207; }
.tab.gc { border-color: #c2410c; color: #c2410c; } .tab.gd { border-color: #b91c1c; color: #b91c1c; }
.tab[aria-selected="true"] { background: #f1ecfb; background: color-mix(in srgb, var(--ss-accent) 13%, #fff); }
.tab:focus-visible { outline: 2px solid var(--ss-accent); outline-offset: 2px; }
.tab-indicator { height: 4px; margin: 0 20px; background: var(--ss-soft); border-radius: 99px; overflow: hidden; }
.tab-indicator > i { display: block; height: 100%; background: #d4d4d8; border-radius: 99px; transition: margin-left .15s ease; }
.panel { display: grid; gap: 14px; }
.observations { margin: 0; padding-left: 18px; color: var(--ss-muted); font-size: 14px; line-height: 1.5; display: grid; gap: 4px; }
.reco { background: #f0f9fa; border-left: 4px solid #14b8a6; border-radius: 4px 14px 14px 4px; padding: 16px 18px; display: grid; gap: 10px; }
.reco h3 { font-size: 18px; }
.reco ul { margin: 0; padding-left: 20px; display: grid; gap: 8px; font-size: 15px; line-height: 1.55; }
.doing-well { display: grid; gap: 8px; }
.sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
`;
