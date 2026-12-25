import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join, normalize, extname, resolve as resolvePath, sep } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
// MAT_PORT: another port, so two checkouts can run their tests at the same time.
const PORT = Number(process.env.MAT_PORT) || 4173;

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".mp4": "video/mp4",
};

function send(res, status, body, type = "text/plain; charset=utf-8") {
  res.writeHead(status, { "Content-Type": type, "Cache-Control": "no-store" });
  res.end(body);
}

async function serve(root, req, res) {
  try {
    let pathname = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
    if (pathname.endsWith("/")) pathname += "index.html";
    const file = normalize(join(root, pathname));
    if (file !== root && !file.startsWith(root + sep)) return send(res, 403, "Forbidden");
    const info = await stat(file);
    if (!info.isFile()) return send(res, 404, "Not found");
    const body = await readFile(file);
    const type = TYPES[extname(file)] || "application/octet-stream";
    // A video in the parts it is asked for: WebKit plays none from a server that sends only the whole.
    const part = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || "");
    if (part && Number(part[1]) < body.length) {
      const [from, to] = [Number(part[1]), Math.min(part[2] ? Number(part[2]) : Infinity, body.length - 1)];
      res.writeHead(206, { "Content-Type": type, "Cache-Control": "no-store", "Content-Range": "bytes " + from + "-" + to + "/" + body.length });
      return res.end(body.subarray(from, to + 1));
    }
    send(res, 200, body, type);
  } catch {
    send(res, 404, "Not found");
  }
}

// root: the folder it serves, this repository unless another is given.
export function startServer(port, root = ROOT) {
  const server = createServer((req, res) => serve(resolvePath(root), req, res));
  // Never closes a connection by itself (Node does after 5 s without a request). One closed just as a page asks for
  // something is a lost request to a browser: suspected, not shown, in GitHub run 51716054620.
  server.keepAliveTimeout = 0;
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "localhost", () => {
      server.off("error", reject);
      resolve(server);
    });
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const server = await startServer(PORT);
  console.log(`Serving ${ROOT} at http://localhost:${server.address().port}`);
}
