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
.photo { position: relative; width: 100%; border-radius: 18px; overflow: hidden; background: #0b0b0f; }
.photo img { display: block; width: 100%; height: auto; }
.photo svg { position: absolute; inset: 0; width: 100%; height: 100%; }
.marker { cursor: pointer; }
.marker:focus { outline: none; }
.marker:focus-visible .chip-bg { stroke: var(--ss-accent); stroke-width: 3; }
.summary { display: grid; grid-template-columns: auto 1fr; gap: 16px; align-items: center; }
.ring { width: 84px; height: 84px; }
.ring text { font-weight: 700; }
.params { display: grid; gap: 10px; }
.param { display: grid; grid-template-columns: 110px 1fr 34px; gap: 10px; align-items: center; font-size: 14px; }
.bar { height: 8px; background: var(--ss-soft); border-radius: 99px; overflow: hidden; }
.bar > i { display: block; height: 100%; border-radius: 99px; background: var(--ss-accent); }
.concern-list { display: grid; gap: 8px; }
.concern-row { display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 12px 14px; border: 1px solid var(--ss-line); border-radius: 12px; background: var(--ss-bg); text-align: left; color: inherit; width: 100%; }
.sev { font-size: 12px; font-weight: 700; padding: 3px 8px; border-radius: 99px; white-space: nowrap; }
.sev.mild { background: #ecfccb; color: #3f6212; }
.sev.moderate { background: #fef3c7; color: #92400e; }
.sev.severe { background: #fee2e2; color: #991b1b; }
.strengths li::marker { content: "✓  "; color: #16a34a; }
.sticky { position: sticky; bottom: 0; padding: 12px 20px calc(12px + env(safe-area-inset-bottom)); background: linear-gradient(to top, var(--ss-bg) 70%, transparent); }
.card-sheet { position: fixed; inset: auto 0 0 0; z-index: 2147483002; background: var(--ss-bg); border-radius: 20px 20px 0 0; padding: 20px 20px calc(20px + env(safe-area-inset-bottom)); box-shadow: 0 -10px 40px rgba(0,0,0,.25); display: grid; gap: 10px; max-height: 70vh; overflow-y: auto; }
@media (min-width: 640px) { .card-sheet { left: 50%; right: auto; bottom: 24px; width: 440px; transform: translateX(-50%); border-radius: 20px; } }
.chips { display: flex; flex-wrap: wrap; gap: 6px; }
.chip { font-size: 12px; padding: 4px 9px; border-radius: 99px; background: var(--ss-soft); color: var(--ss-ink); }
.tier { display: grid; gap: 10px; }
.product { display: grid; grid-template-columns: 76px 1fr; gap: 12px; padding: 12px; border: 1px solid var(--ss-line); border-radius: 14px; }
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
.sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
`;
