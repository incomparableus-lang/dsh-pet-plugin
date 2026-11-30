/** Host half of the pet bundle.
 *
 *  The Client card renders loop videos from this package's `assets/` directory.
 *  The browser cannot reach those files by itself: the DSH module loader only
 *  serves plugin client bundles (and image assets), and `/api/file` requires an
 *  absolute Host path the browser does not know. This Host half bridges the gap:
 *  it registers a small `/pet-assets/<file>` route on the app origin that serves
 *  the package's own mp4 files wherever the package happens to be installed.
 *  The Client half probes that route first and keeps the `/api/file` fallbacks
 *  for installs that expose the directory another way.
 */
import { createReadStream, existsSync } from "node:fs";
import { stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ASSET_SEGMENT = "pet-assets";
const ASSET_DIR = join(dirname(fileURLToPath(import.meta.url)), "assets");

const KNOWN_FILES = new Set([
  "loop_idle.mp4",
  "loop_waiting.mp4",
  "loop_thinking.mp4",
  "loop_tool.mp4",
  "loop_done.mp4",
  "loop_error.mp4",
  "loop_sleep.mp4",
]);

function fileForName(name) {
  const decoded = typeof name === "string" ? name : "";
  if (KNOWN_FILES.has(decoded)) return join(ASSET_DIR, decoded);
  return null;
}

function notFound() {
  return new Response("pet asset not found", {
    status: 404,
    headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" },
  });
}

export const inject = ["webServer"];

export function apply(ctx) {
  let unreg = null;
  try {
    const server = ctx.webServer;
    if (server && typeof server.register === "function") {
      const route = {
        kind: "prefix",
        path: "/" + ASSET_SEGMENT,
        resource: async (request) => {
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
          if (!info.isFile()) return notFound();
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
        },
      };
      try {
        unreg = server.register(route);
      } catch (e) {
        try { ctx.logger?.warn?.("pet: asset route registration failed: " + (e && e.message)); } catch {}
      }
    }
  } catch (e) {
    try { ctx.logger?.warn?.("pet: asset route setup failed: " + (e && e.message)); } catch {}
  }
  return () => {
    if (typeof unreg === "function") {
      try { unreg(); } catch {}
    }
  };
}