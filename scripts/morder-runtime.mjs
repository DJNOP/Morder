// Serves the built game from one process. The shared screen and its files stay on
// this computer. Only the phone page and the game server may also use one chosen
// private address. Started by morder-session.ps1, never by a development command.
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join } from "node:path";

export const LOOPBACK = "127.0.0.1";
const ROOT = join(import.meta.dirname, "..");
const PORTS = { game: 3101, host: 5183, phone: 5184 };
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".webp": "image/webp",
  ".glb": "model/gltf-binary",
};
const TEXT = new Set([".html", ".js", ".css"]);

// Reads index.html and only the assets it leads to. Requests look up this map and
// never touch the disk, so no path can reach another file.
export const loadBuiltApp = (dist) => {
  const assets = readdirSync(join(dist, "assets"), { withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => `assets/${entry.name}`);
  const files = new Map();
  const queue = ["index.html"];
  for (const path of queue) {
    const type = TYPES[extname(path)];
    if (!type) throw new Error(`The built app uses a file type that may not be served: ${path}`);
    const body = readFileSync(join(dist, path));
    files.set(`/${path}`, { body, type });
    if (!TEXT.has(extname(path))) continue;
    for (const asset of assets) {
      if (!queue.includes(asset) && body.includes(asset.slice("assets/".length))) queue.push(asset);
    }
  }
  const index = files.get("/index.html");
  for (const [, path] of index.body.toString().matchAll(/(?:src|href)="(\/[^"]+)"/g)) {
    if (!files.has(path)) throw new Error(`The built app is incomplete. Missing ${path}`);
  }
  return files.set("/", index);
};

const refuse = (response, status, headers = {}) => {
  response.writeHead(status, { "Cache-Control": "no-store", "Content-Type": "text/plain; charset=utf-8", ...headers });
  response.end();
};

const serveFiles = (files) => (request, response) => {
  if (request.method !== "GET" && request.method !== "HEAD") return refuse(response, 405, { Allow: "GET, HEAD" });
  const file = files.get(request.url.split("?", 1)[0]);
  if (!file) return refuse(response, 404);
  response.writeHead(200, {
    // Vite puts a hash of the content in every asset name.
    "Cache-Control": file.type.startsWith("text/html") ? "no-store" : "public, max-age=31536000, immutable",
    "Content-Length": file.body.byteLength,
    "Content-Type": file.type,
    "Cross-Origin-Resource-Policy": "same-origin",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
  });
  response.end(file.body);
};

// The exact Host stops another site from reaching the game under its own name.
const hasHost = (request, address) => {
  const names = address === LOOPBACK ? [LOOPBACK, "localhost"] : [address];
  return names.some((name) => request.headers.host === `${name}:${request.socket.localPort}`);
};

const listen = (server, port, address) => new Promise((resolve, reject) => {
  server.once("error", reject);
  server.listen({ port, host: address, exclusive: true }, () => {
    server.off("error", reject);
    resolve(server.address().port);
  });
});

export const startRuntime = async ({ phoneAddress = LOOPBACK, ports = PORTS, hostFiles, phoneFiles, discover } = {}) => {
  const { createRealtimeServer } = await import("../apps/server/dist/create-server.js");
  const { discoverLocalNetworkAddresses } = await import("../apps/server/dist/network-address.js");
  const candidates = (discover ?? discoverLocalNetworkAddresses)();
  if (phoneAddress !== LOOPBACK && !candidates.some(({ address, isPrivate }) => isPrivate && address === phoneAddress)) {
    throw new Error("The chosen address is not a private IPv4 address on this computer.");
  }
  hostFiles ??= loadBuiltApp(join(ROOT, "apps/host/dist"));
  phoneFiles ??= loadBuiltApp(join(ROOT, "apps/controller/dist"));

  // This server never listens itself. Every address hands its checked requests to it,
  // so the shared screen and the phones meet in one Socket.IO instance.
  const game = createServer();
  const { io, dispose } = createRealtimeServer(game, {
    getNetworkAddresses: () => [{ address: phoneAddress, isPrivate: true }],
  });
  game.on("request", (request, response) => {
    if (!response.writableEnded && !request.url.startsWith("/socket.io/")) refuse(response, 404);
  });

  const origins = new Set();
  const mayPlay = (request, address) =>
    hasHost(request, address) && (request.headers.origin === undefined || origins.has(request.headers.origin));
  const createGameServer = (address) => createServer((request, response) => {
    if (!mayPlay(request, address)) return refuse(response, 403);
    if (!/^\/(?:socket\.io|rooms)\//.test(request.url)) return refuse(response, 404);
    game.emit("request", request, response);
  }).on("upgrade", (request, socket, head) => {
    if (mayPlay(request, address) && request.url.startsWith("/socket.io/")) return game.emit("upgrade", request, socket, head);
    socket.on("error", () => {});
    socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
  });
  const createFileServer = (address, files) => {
    const serve = serveFiles(files);
    return createServer((request, response) => (hasHost(request, address) ? serve(request, response) : refuse(response, 403)));
  };

  const servers = [];
  const open = (server, port, address) => {
    servers.push(server);
    return listen(server, port, address);
  };
  const close = async () => {
    await io.close();
    dispose();
    await Promise.all(servers.map((server) => new Promise((resolve) => {
      server.close(resolve);
      server.closeAllConnections();
    })));
  };

  try {
    const gamePort = await open(createGameServer(LOOPBACK), ports.game, LOOPBACK);
    if (phoneAddress !== LOOPBACK) await open(createGameServer(phoneAddress), gamePort, phoneAddress);
    const phonePort = await open(createFileServer(phoneAddress, phoneFiles), ports.phone, phoneAddress);
    const hostPort = await open(createFileServer(LOOPBACK, hostFiles), ports.host, LOOPBACK);
    for (const name of [LOOPBACK, "localhost"]) origins.add(`http://${name}:${hostPort}`);
    for (const name of phoneAddress === LOOPBACK ? [LOOPBACK, "localhost"] : [phoneAddress]) origins.add(`http://${name}:${phonePort}`);
    return { ports: { game: gamePort, host: hostPort, phone: phonePort }, close };
  } catch (error) {
    await close();
    throw error;
  }
};

if (process.argv[2] === "serve") {
  // The window is hidden, so the launcher reads the reason for a failure here.
  const report = (error) => writeFileSync(join(ROOT, ".morder-runtime/runtime.log"), `${error?.stack ?? error}\n`);
  process.on("uncaughtExceptionMonitor", report);
  try {
    await startRuntime({ phoneAddress: process.argv[3] });
  } catch (error) {
    report(error);
    process.exit(1);
  }
}
