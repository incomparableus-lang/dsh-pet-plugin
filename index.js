/** Host half of the pet bundle.
 *
 *  The Client card renders loop videos from this package's `assets/` directory.
 *  The browser cannot reach those files by itself: the DSH module loader only
 *  serves plugin client bundles (and image assets), and `/api/file` requires an
 *  absolute Host path the browser does not know. This Host half bridges the gap:
 *  it registers a small `/pet-assets/<file>` route on the app origin that serves
 *  the package's own mp4 files wherever the package happens to be installed.
 *
 *  It also serves a `/pet-demo/` page that simulates all seven pet states
 *  (idle / waiting / thinking / tool / done / error / sleep): a live card that
 *  cycles the states the way the real card does, plus a grid with every loop
 *  video playing at once. No authentication is required for either route.
 */
import { createReadStream, existsSync } from "node:fs";
import { stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ASSET_SEGMENT = "pet-assets";
const ASSET_DIR = join(dirname(fileURLToPath(import.meta.url)), "assets");
const DEMO_SEGMENT = "pet-demo";

const KNOWN_FILES = new Set([
  "loop_idle.mp4",
  "loop_waiting.mp4",
  "loop_thinking.mp4",
  "loop_tool.mp4",
  "loop_done.mp4",
  "loop_error.mp4",
  "loop_sleep.mp4",
]);

const STATES = ["idle", "waiting", "thinking", "tool", "done", "error", "sleep"];

const DICT_RU = {
  idle: "Адъютант: бездействует",
  waiting: "Адъютант: ждёт вас",
  thinking: "Адъютант: думает",
  tool: "Адъютант: выполняет инструмент",
  done: "Адъютант: готово",
  error: "Адъютант: что-то пошло не так",
  sleep: "Адъютант: спит",
  unavailable: "ролик не найден",
  title: "Адъютант — все семь состояний",
  live: "Живая карточка",
  all: "Все семь состояний сразу",
  hintAuto: "Автопоказ: включить",
  hintPause: "Автопоказ: пауза",
  next: "следующее состояние через",
};

function fileForName(name) {
  const decoded = typeof name === "string" ? name : "";
  if (KNOWN_FILES.has(decoded)) return join(ASSET_DIR, decoded);
  return null;
}

function notFound() {
  return new Response("pet: not found", {
    status: 404,
    headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" },
  });
}

const htmlAttr = (value) => String(value).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function demoPage() {
  const gridCard = (state) =>
    `<article class="dsh-pet-card dsh-pet-grid-card"><video src="/pet-assets/loop_${htmlAttr(state)}.mp4" class="dsh-pet-media" muted loop playsinline autoplay onerror="this.nextElementSibling.style.display='flex'"></video><div class="dsh-pet-unavail">${htmlAttr(DICT_RU.unavailable)}</div><div class="dsh-pet-state-label">${htmlAttr(DICT_RU[state] || state)}</div></article>`;
  return `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${htmlAttr(DICT_RU.title)}</title>
<style>
  :root { color-scheme: dark; }
  body { margin: 0; font-family: -apple-system, "Segoe UI", Roboto, sans-serif; background: #0f1115; color: #e6e6e6; padding: 24px; }
  h1 { font-size: 20px; margin: 0 0 4px; }
  .dsh-pet-sub { font-size: 12px; color: #8b8fa3; margin: 0 0 20px; }
  .dsh-pet-section-title { font-size: 13px; font-weight: 600; margin: 24px 0 10px; color: #c9cdd8; }
  .dsh-pet-stage { display: flex; justify-content: center; }
  .dsh-pet-card { position: relative; width: 264px; height: 264px; border-radius: 16px; background: #1a1d24; border: 3px solid #2a2f3a; overflow: hidden; box-shadow: 0 8px 24px rgba(0,0,0,.45); }
  .dsh-pet-grid-card { width: 176px; height: 176px; }
  .dsh-pet-media { display: block; width: 100%; height: 100%; object-fit: cover; }
  .dsh-pet-unavail { position: absolute; inset: 0; display: none; align-items: center; justify-content: center; font-size: 11px; color: #8b8fa3; background: color-mix(in srgb, #1a1d24 90%, transparent); text-align: center; padding: 8px; box-sizing: border-box; }
  .dsh-pet-state-label { position: absolute; left: 8px; bottom: 6px; font-size: 11px; color: #c9cdd8; background: color-mix(in srgb, #0f1115 75%, transparent); padding: 2px 8px; border-radius: 999px; pointer-events: none; white-space: nowrap; }
  .dsh-pet-controls { display: flex; flex-wrap: wrap; gap: 8px; justify-content: center; margin-top: 14px; }
  .dsh-pet-controls button { font: inherit; font-size: 12px; padding: 7px 12px; border-radius: 999px; border: 1px solid #2a2f3a; background: #1a1d24; color: #c9cdd8; cursor: pointer; }
  .dsh-pet-controls button:hover { border-color: #3a4150; }
  .dsh-pet-controls button.active { border-color: #4f8cff; color: #e6ecff; }
  .dsh-pet-controls #dsh-pet-timer { border: none; background: transparent; color: #8b8fa3; cursor: default; }
  .dsh-pet-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(176px, 1fr)); gap: 14px; max-width: 1280px; }
  .dsh-pet-note { font-size: 12px; color: #8b8fa3; margin-top: 18px; max-width: 760px; line-height: 1.5; }
</style>
</head>
<body>
<h1>${htmlAttr(DICT_RU.title)}</h1>
<p class="dsh-pet-sub">Карточка Адъютанта из боковой колонки: семь состояний беседы в видеороликах-петлях. Открывается прямо из приложения — видео отдаёт маршрут /pet-assets.</p>

<div class="dsh-pet-stage">
  <div class="dsh-pet-card" id="dsh-pet-live-card">
    <video id="dsh-pet-video" class="dsh-pet-media" muted playsinline autoplay></video>
    <div class="dsh-pet-state-label" id="dsh-pet-label"></div>
  </div>
</div>

<div class="dsh-pet-controls">
${STATES.map((s) => `<button type="button" data-state="${htmlAttr(s)}">${htmlAttr(DICT_RU[s] || s)}</button>`).join("")}
  <button type="button" id="dsh-pet-toggle">${htmlAttr(DICT_RU.hintAuto)}</button>
  <button type="button" id="dsh-pet-next" disabled></button>
</div>

<p class="dsh-pet-section-title">${htmlAttr(DICT_RU.all)}</p>
<section class="dsh-pet-grid">
${STATES.map(gridCard).join("\n")}
</section>

<p class="dsh-pet-note">Порядок и смысл состояний — как у настоящего плагина: активность переводит карточку в «ждёт вас» (через 8 с бездействия — «бездействует», через 10 минут — «спит»), запущенная беседа — «думает» / «выполняет инструмент», окончание — «готово» на 3 с, сбой — «что-то пошло не так». Здесь каждое состояние играет свой ролик ровно один раз, и переход к следующему случается только когда текущая анимация дошла до конца; кнопки переключают состояние сразу (новый ролик тоже доигрывается до конца), автопоказ можно поставить на паузу.</p>

<script>
(function () {
  var ORDER = ${JSON.stringify(STATES)};
  var LABELS = ${JSON.stringify(DICT_RU)};
  var video = document.getElementById("dsh-pet-video");
  var label = document.getElementById("dsh-pet-label");
  var toggleBtn = document.getElementById("dsh-pet-toggle");
  var nextBtn = document.getElementById("dsh-pet-next");
  var current = "idle";
  var running = true;
  function setState(next) {
    current = next;
    var src = "/pet-assets/loop_" + next + ".mp4";
    if (video.getAttribute("src") !== src) { video.setAttribute("src", src); video.load(); }
    video.play().catch(function () {});
    label.textContent = LABELS[next] || next;
    var buttons = document.querySelectorAll(".dsh-pet-controls button[data-state]");
    buttons.forEach(function (b) { b.classList.toggle("active", b.getAttribute("data-state") === next); });
    var idx = ORDER.indexOf(next);
    nextBtn.textContent = "далее: " + (LABELS[ORDER[(idx + 1) % ORDER.length]] || ORDER[(idx + 1) % ORDER.length]);
  }
  function advance() {
    if (!running) return;
    var idx = ORDER.indexOf(current);
    setState(ORDER[(idx + 1) % ORDER.length]);
  }
  video.addEventListener("ended", advance);
  document.querySelectorAll(".dsh-pet-controls button[data-state]").forEach(function (b) {
    b.addEventListener("click", function () { setState(b.getAttribute("data-state")); });
  });
  toggleBtn.addEventListener("click", function () {
    running = !running;
    toggleBtn.textContent = running ? LABELS.hintPause : LABELS.hintAuto;
    if (running) video.play().catch(function () {});
    else video.pause();
  });
  video.addEventListener("error", function () { label.textContent = LABELS.unavailable; });
  setState("idle");
})();
<\/script>
</body>
</html>`;
}

async function assetResponse(request) {
  let name;
  try {
    const url = new URL(request.url, "http://x");
    const parts = url.pathname.split("/");
    name = decodeURIComponent(parts[parts.length - 1] || "");
  } catch (e) {
    return notFound();
  }
  const file = fileForName(name);
  if (file === null || !existsSync(file)) return notFound();
  let info;
  try {
    info = await stat(file);
  } catch (e) {
    return notFound();
  }
  if (info == null || !info.isFile()) return notFound();
  const headers = new Headers({
    "content-type": "video/mp4",
    "cache-control": "public, max-age=31536000, immutable",
    "x-content-type-options": "nosniff",
  });
  if (request.method === "HEAD") {
    headers.set("content-length", String(info.size));
    return new Response(null, { status: 200, headers });
  }
  headers.set("content-length", String(info.size));
  return new Response(createReadStream(file), { status: 200, headers });
}

export { demoPage, assetResponse, fileForName, STATES };

export const inject = ["webServer"];

export function apply(ctx) {
  let unregAssets = null;
  let unregDemo = null;
  try {
    const server = ctx.webServer;
    if (server && typeof server.register === "function") {
      try {
        unregAssets = server.register({ kind: "prefix", path: "/" + ASSET_SEGMENT, resource: assetResponse });
      } catch (e) {
        try { ctx.logger?.warn?.("pet: /pet-assets route registration failed: " + (e && e.message)); } catch {}
      }
      try {
        unregDemo = server.register({
          kind: "prefix",
          path: "/" + DEMO_SEGMENT,
          resource: () => new Response(demoPage(), {
            status: 200,
            headers: {
              "content-type": "text/html; charset=utf-8",
              "cache-control": "no-store",
              "x-content-type-options": "nosniff",
            },
          }),
        });
      } catch (e) {
        try { ctx.logger?.warn?.("pet: /pet-demo route registration failed: " + (e && e.message)); } catch {}
      }
    }
  } catch (e) {
    try { ctx.logger?.warn?.("pet: route setup failed: " + (e && e.message)); } catch {}
  }
  return () => {
    if (typeof unregAssets === "function") { try { unregAssets(); } catch {} }
    if (typeof unregDemo === "function") { try { unregDemo(); } catch {} }
  };
}