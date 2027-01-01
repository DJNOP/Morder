// Run with npm.cmd run test:launcher. Listens on 127.0.0.1 and 127.0.0.2 only, both inside
// this computer. The second one plays the part of the chosen home-network address.
// Needs the built server. The launcher checks run on Windows and never build or start the game.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer, request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, afterEach, before, describe, test } from "node:test";
import { io } from "socket.io-client";
import { LOOPBACK, loadBuiltApp, startRuntime } from "./morder-runtime.mjs";

const PHONE = "127.0.0.2";
const ANY_PORT = { game: 0, host: 0, phone: 0 };
const discover = () => [{ address: PHONE, isPrivate: true }, { address: "203.0.114.7", isPrivate: false }];
const temporary = mkdtempSync(join(tmpdir(), "morder-launcher-"));
after(() => rmSync(temporary, { recursive: true, force: true }));

const buildApp = (name, extra = {}) => {
  const dist = join(temporary, name);
  mkdirSync(join(dist, "assets"), { recursive: true });
  const files = {
    "index.html": `<script type="module" src="/assets/index-1.js"></script>`,
    "assets/index-1.js": `import("./later-2.js")`,
    "assets/later-2.js": `"/assets/model-3.glb"`,
    "assets/model-3.glb": name,
    "assets/baker-4.js": "not linked from the game",
    "baker.html": "a comparison page",
    "secret.txt": "not part of the build",
    ...extra,
  };
  for (const [path, body] of Object.entries(files)) if (body !== null) writeFileSync(join(dist, path), body);
  return dist;
};

// fetch() tidies paths and sets Host itself. These checks need the raw request.
const get = (address, port, path, { method = "GET", headers = {} } = {}) => new Promise((resolve, reject) => {
  const sent = request({ host: address, port, path, method, headers, agent: false }, (response) => {
    let body = "";
    response.setEncoding("utf8").on("data", (part) => { body += part; }).on("end", () => resolve({ status: response.statusCode, headers: response.headers, body }));
  });
  sent.setTimeout(3_000, () => sent.destroy(new Error(`No answer for ${path}`)));
  sent.on("error", reject).end();
});

describe("built files", () => {
  test("are the page and only what it leads to", () => {
    const files = loadBuiltApp(buildApp("closure"));
    assert.deepEqual([...files.keys()].sort(), ["/", "/assets/index-1.js", "/assets/later-2.js", "/assets/model-3.glb", "/index.html"]);
  });
  test("are refused when incomplete, or of a type that is not allowed", () => {
    assert.throws(() => loadBuiltApp(buildApp("partial", { "assets/index-1.js": null })), /incomplete/);
    assert.throws(() => loadBuiltApp(buildApp("odd", { "assets/index-1.js": `"./run-9.exe"`, "assets/run-9.exe": "" })), /may not be served/);
  });
  test("leave out a link that leads out of the build", (context) => {
    const dist = buildApp("link", { "assets/index-1.js": `"./out-7.js"` });
    try { symlinkSync(join(dist, "secret.txt"), join(dist, "assets/out-7.js")); }
    catch { return context.skip("this account may not create symbolic links"); }
    assert.equal(loadBuiltApp(dist).has("/assets/out-7.js"), false);
  });
});

describe("the runtime with a phone address", () => {
  let runtime;
  const sockets = [];
  before(async () => {
    runtime = await startRuntime({ phoneAddress: PHONE, ports: ANY_PORT, hostFiles: loadBuiltApp(buildApp("tv")), phoneFiles: loadBuiltApp(buildApp("phone")), discover });
  });
  after(async () => {
    for (const socket of sockets) socket.disconnect();
    await runtime?.close();
  });
  const connect = (address, role, options = {}) => new Promise((resolve, reject) => {
    const socket = io(`http://${address}:${runtime.ports.game}`, { auth: { role }, forceNew: true, reconnection: false, timeout: 3_000, ...options });
    sockets.push(socket);
    socket.once("connect", () => resolve(socket)).once("connect_error", reject);
  });

  test("keeps the shared screen on this computer and the phone page on its address", async () => {
    assert.equal((await get(LOOPBACK, runtime.ports.host, "/assets/model-3.glb")).body, "tv");
    assert.equal((await get(PHONE, runtime.ports.phone, "/assets/model-3.glb")).body, "phone");
    await assert.rejects(get(PHONE, runtime.ports.host, "/"), { code: "ECONNREFUSED" });
    await assert.rejects(get(LOOPBACK, runtime.ports.phone, "/"), { code: "ECONNREFUSED" });
  });

  test("names the type of a file and ignores the room in the address", async () => {
    const page = await get(PHONE, runtime.ports.phone, "/?room=ABCD");
    assert.equal(page.status, 200);
    assert.equal(page.headers["content-type"], "text/html; charset=utf-8");
    assert.equal(page.headers["x-content-type-options"], "nosniff");
    assert.equal(page.headers["cache-control"], "no-store");
    assert.equal((await get(LOOPBACK, runtime.ports.host, "/assets/model-3.glb")).headers["content-type"], "model/gltf-binary");
    assert.equal((await get(LOOPBACK, runtime.ports.host, "/", { method: "HEAD" })).body, "");
  });

  test("serves nothing else", async () => {
    for (const path of ["/baker.html", "/assets/baker-4.js", "/assets/", "/assets", "/secret.txt", "/package.json", "/src/main.tsx", "/@vite/client", "/@fs/C:/Windows/win.ini",
      "/../package.json", "/assets/../secret.txt", "/assets/..%2fsecret.txt", "/%2e%2e/package.json", "/assets\\..\\secret.txt", "/index.html%00", "//", "/.env"]) {
      for (const [address, port] of [[LOOPBACK, runtime.ports.host], [PHONE, runtime.ports.phone], [LOOPBACK, runtime.ports.game], [PHONE, runtime.ports.game]]) {
        assert.equal((await get(address, port, path)).status, 404, `${port} ${path}`);
      }
    }
    assert.equal((await get(LOOPBACK, runtime.ports.host, "/", { method: "POST" })).status, 405);
    assert.equal((await get(PHONE, runtime.ports.game, "/rooms/nothing")).status, 404);
  });

  test("refuses another site's name and another site's page", async () => {
    for (const [address, port] of [[LOOPBACK, runtime.ports.host], [PHONE, runtime.ports.phone], [PHONE, runtime.ports.game]]) {
      assert.equal((await get(address, port, "/", { headers: { host: `evil.example:${port}` } })).status, 403);
    }
    for (const transports of [["polling"], ["websocket"]]) {
      await assert.rejects(connect(LOOPBACK, "host", { transports, extraHeaders: { origin: "http://evil.example" } }));
    }
  });

  test("lets the shared screen and a phone meet in one room through their own addresses", async () => {
    const tv = await connect(LOOPBACK, "host", { extraHeaders: { origin: `http://${LOOPBACK}:${runtime.ports.host}` } });
    assert.deepEqual(await tv.emitWithAck("host:get-network-addresses"), { ok: true, addresses: [{ address: PHONE, isPrivate: true }] });
    const { lobby } = await tv.emitWithAck("host:create-room");
    const seen = new Promise((resolve) => tv.once("host:lobby-state", resolve));
    const phone = await connect(PHONE, "player", { transports: ["websocket"], extraHeaders: { origin: `http://${PHONE}:${runtime.ports.phone}` } });
    assert.equal((await phone.emitWithAck("player:join-room", { roomCode: lobby.roomCode, displayName: "Anna" })).ok, true);
    assert.deepEqual((await seen).players.map(({ displayName }) => displayName), ["Anna"]);
  });
});

describe("starting the runtime", () => {
  const files = new Map([["/", { body: Buffer.from("page"), type: "text/html" }]]);
  const start = (options) => startRuntime({ ports: ANY_PORT, hostFiles: files, phoneFiles: files, discover, ...options });

  test("refuses every address that is not a private one on this computer", async () => {
    for (const phoneAddress of ["0.0.0.0", "::", "", "localhost", "203.0.114.7", "192.168.255.254"]) {
      await assert.rejects(start({ phoneAddress }), /not a private IPv4 address/, phoneAddress);
    }
  });

  test("leaves nothing open when a port is taken", async () => {
    const other = createServer();
    await new Promise((resolve) => other.listen(0, LOOPBACK, resolve));
    const taken = other.address().port;
    const probe = createServer();
    await new Promise((resolve) => probe.listen(0, LOOPBACK, resolve));
    const game = probe.address().port;
    await new Promise((resolve) => probe.close(resolve));
    await assert.rejects(start({ ports: { game, host: taken, phone: 0 } }), { code: "EADDRINUSE" });
    await assert.rejects(get(LOOPBACK, game, "/"), { code: "ECONNREFUSED" });
    assert.equal(other.listening, true);
    await new Promise((resolve) => other.close(resolve));
  });
});

describe("the Windows launcher", { skip: process.platform !== "win32" }, () => {
  const root = join(temporary, "project & folder");
  const sessionFile = join(root, ".morder-runtime/session.json");
  mkdirSync(join(root, ".morder-runtime"), { recursive: true });
  const launcher = (action) => new Promise((resolve) => {
    const child = spawn("powershell.exe", ["-NoLogo", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", join(import.meta.dirname, "morder-session.ps1"), "-Action", action, "-ProjectRoot", root],
      { env: { ...process.env, MORDER_LOCAL_ONLY: "1", MORDER_SKIP_BROWSER: "1" }, windowsHide: true });
    let output = "";
    child.stdout.on("data", (part) => { output += part; });
    child.stderr.on("data", (part) => { output += part; });
    child.on("close", (code) => resolve({ code, output: output.replace(/\s+/g, " ") }));
  });
  const ticksOf = (pid) => new Promise((resolve) => {
    const child = spawn("powershell.exe", ["-NoProfile", "-Command", `(Get-Process -Id ${pid}).StartTime.ToUniversalTime().Ticks`], { windowsHide: true });
    let output = "";
    child.stdout.on("data", (part) => { output += part; });
    child.on("close", () => resolve(output.trim()));
  });
  // The ticks are too large for a JavaScript number, so the record is written as text.
  const record = ({ version = 2, projectRoot = root, pid, ticks, phoneAddress = LOOPBACK }) =>
    `{"version":${version},"projectRoot":${JSON.stringify(projectRoot)},"pid":${pid},"startTimeUtcTicks":${ticks},"phoneAddress":"${phoneAddress}"}`;
  // Has the command line of the game, but only waits. It opens no port.
  const script = join(root, "scripts/morder-runtime.mjs");
  mkdirSync(join(root, "scripts"));
  writeFileSync(script, "setInterval(() => {}, 1000);");
  const waiting = [];
  const otherScript = join(temporary, "other & folder/scripts/morder-runtime.mjs");
  mkdirSync(join(otherScript, ".."), { recursive: true });
  writeFileSync(otherScript, readFileSync(script));
  const startWaiting = (phoneAddress = LOOPBACK, path = script) => {
    const child = spawn(process.execPath, [path, "serve", phoneAddress], { stdio: "ignore", windowsHide: true });
    waiting.push(child);
    return child;
  };
  const isRunning = (child) => child.exitCode === null && child.signalCode === null;
  afterEach(() => {
    for (const child of waiting.splice(0)) child.kill();
    rmSync(sessionFile, { force: true });
  });

  // Loads the launcher's functions without running it, then replaces some commands and calls one.
  const withFunctions = (body) => new Promise((resolve) => {
    const script = `$ErrorActionPreference = "Stop"; Set-StrictMode -Version Latest
      $ast = [System.Management.Automation.Language.Parser]::ParseFile($env:MORDER_TEST_SCRIPT, [ref]$null, [ref]$null)
      $ast.FindAll({ param($node) $node -is [System.Management.Automation.Language.FunctionDefinitionAst] }, $false) | ForEach-Object { . ([scriptblock]::Create($_.Extent.Text)) }
      $loopback = "127.0.0.1"; $hostUrl = "http://127.0.0.1:5183/"; $morderPorts = @(3101, 5183, 5184); $runtimeScript = "C:\\none\\morder-runtime.mjs"; $localOnly = $false; $skipBrowser = $false
      ${body}`;
    const child = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-EncodedCommand", Buffer.from(script, "utf16le").toString("base64")],
      { env: { ...process.env, MORDER_TEST_SCRIPT: join(import.meta.dirname, "morder-session.ps1") }, windowsHide: true });
    let output = "";
    child.stdout.on("data", (part) => { output += part; });
    child.on("close", () => resolve(output));
  });
  const menu = (answers) => withFunctions(`$left = New-Object System.Collections.Queue
      ${answers.map((answer) => `$left.Enqueue("${answer}")`).join("; ")}
      function Read-Host { $left.Dequeue() }
      function Get-NetIPAddress { foreach ($address in "203.0.114.7", "100.64.0.5", "169.254.1.1", "172.32.0.1", "127.0.0.1", "192.168.1.20", "10.8.0.2") { [pscustomobject]@{ InterfaceAlias = "Adapter"; IPAddress = $address } } }
      "chosen=$(Select-PhoneAddress)"`);

  test("offers private addresses only, and uses one only when its number is typed", async () => {
    const byDefault = await menu([""]);
    assert.match(byDefault, /chosen=127\.0\.0\.1/);
    assert.deepEqual(byDefault.match(/address [\d.]+/g), ["address 10.8.0.2", "address 192.168.1.20"]);
    assert.match(await menu(["0", "3", "192.168.1.20", "2"]), /chosen=192\.168\.1\.20/);
  });

  test("keeps the game and gives the link when no browser opens", async () => {
    const output = await withFunctions(`function Start-Process { throw "no browser" }
      $lock = New-Object System.IO.MemoryStream
      function Read-Host { "lock held while waiting: $($lock.CanRead)" | Write-Host }
      Show-Ready -PhoneAddress $loopback
      "went on"`);
    assert.match(output.replace(/\s+/g, " "), /Morder is running\. Open http:\/\/127\.0\.0\.1:5183\/ yourself\. Use STOP_MORDER\.cmd/);
    assert.match(output, /lock held while waiting: False/);
    assert.match(output, /went on/);
  });

  test("refuses when a hidden Node process has a game port, and not otherwise", async () => {
    const answers = await withFunctions(`function Get-CimInstance { [pscustomobject]@{ ProcessId = 77; CommandLine = $null } }
      foreach ($owner in 77, 78) {
        function Get-NetTCPConnection { [pscustomobject]@{ LocalPort = 5184; OwningProcess = $owner } }
        try { Assert-NoUnrecordedRuntime; "$owner harmless" } catch { "$owner refused" }
      }
      function Get-CimInstance { [CmdletBinding()] param($ClassName, $Filter) Write-Error "no processes" }
      try { Assert-NoUnrecordedRuntime; "harmless" } catch { "$_" }
      function Get-NetTCPConnection { [CmdletBinding()] param($State) Write-Error "no ports" }
      try { Assert-NoUnrecordedRuntime; "harmless" } catch { "$_" }`);
    assert.deepEqual(answers.trim().split(/\r?\n/), ["77 refused", "78 harmless", "no processes", "no ports"]);
  });

  test("never calls a running game stopped because its record is missing or outdated", async () => {
    const game = startWaiting();
    const outdated = record({ pid: game.pid, ticks: BigInt(await ticksOf(game.pid)) + 1n });
    for (const text of [null, outdated]) {
      for (const action of ["Stop", "Start"]) {
        if (text) writeFileSync(sessionFile, text);
        const { code, output } = await launcher(action);
        assert.equal(code, 1, output);
        assert.match(output, new RegExp(`still running from this folder as node\\.exe number ${game.pid}\\b`));
        assert.doesNotMatch(output, /already stopped|no longer running|Removing|Building/);
        assert.equal(isRunning(game), true);
        assert.equal(existsSync(sessionFile) ? readFileSync(sessionFile, "utf8") : null, text);
      }
    }
  });

  test("can stop twice when nothing runs", async () => {
    for (let time = 0; time < 2; time += 1) {
      const { code, output } = await launcher("Stop");
      assert.equal(code, 0, output);
      assert.match(output, /already stopped/);
    }
  });

  test("keeps a record it cannot trust, and never calls that stopped", async () => {
    // This test's own process is the one on record. A mistaken stop would end the test.
    const own = { pid: process.pid, ticks: await ticksOf(process.pid) };
    const good = record(own);
    const damaged = [good.slice(0, 40), "", "null", "{}", `[${good}]`, record({ ...own, version: 1 }), record({ ...own, version: 3 }), record({ ...own, pid: `"${own.pid}"` }), record({ ...own, ticks: "null" })];
    for (const [text, action] of [...damaged.map((text) => [text, "Stop"]), [damaged[0], "Start"]]) {
      writeFileSync(sessionFile, text);
      const { code, output } = await launcher(action);
      assert.equal(code, 1, `${action} ${text}: ${output}`);
      assert.match(output, /damaged or from another version/);
      assert.doesNotMatch(output, /already stopped|Building/);
      assert.equal(readFileSync(sessionFile, "utf8"), text);
    }
  });

  test("never stops a process that only has the same number", async () => {
    // Number 4 is Windows itself, which this account may not open.
    for (const pid of [process.pid, 4]) {
      writeFileSync(sessionFile, record({ pid, ticks: "630000000000000000" }));
      const { code, output } = await launcher("Stop");
      assert.equal(code, 0, output);
      assert.match(output, /no longer running/);
      assert.equal(existsSync(sessionFile), false);
    }
  });

  test("leaves another program and another folder's game alone", async () => {
    const own = { pid: process.pid, ticks: await ticksOf(process.pid) };
    for (const [text, reason] of [[record(own), /not this folder's Morder/], [record({ ...own, projectRoot: "C:/another" }), /different project path/]]) {
      for (const action of ["Start", "Stop"]) {
        writeFileSync(sessionFile, text);
        const { code, output } = await launcher(action);
        assert.equal(code, 1, output);
        assert.match(output, reason);
        assert.equal(readFileSync(sessionFile, "utf8"), text);
      }
    }
  });

  test("stops the one process on record and nobody else, also when a stranger has a port", async () => {
    const [ours, other] = [startWaiting(), startWaiting(LOOPBACK, otherScript)];
    writeFileSync(sessionFile, record({ pid: ours.pid, ticks: await ticksOf(ours.pid) }));
    const stranger = createServer();
    await new Promise((resolve) => stranger.once("error", resolve).listen(5184, LOOPBACK, resolve));
    const first = await launcher("Stop");
    assert.equal(first.code, 1, first.output);
    assert.match(first.output, /process stopped, but port\(s\).*5184.* remain in use/);
    assert.deepEqual([isRunning(ours), isRunning(other)], [false, true]);
    if (stranger.listening) await new Promise((resolve) => stranger.close(resolve));
    const second = await launcher("Stop");
    assert.equal(second.code, 0, second.output);
    assert.match(second.output, /already stopped/);
    assert.equal(isRunning(other), true);
  });

  test("does not call a session for phones a start on this computer only", async () => {
    const game = startWaiting("192.168.1.20");
    writeFileSync(sessionFile, record({ pid: game.pid, ticks: await ticksOf(game.pid), phoneAddress: "192.168.1.20" }));
    const { code, output } = await launcher("Start");
    assert.equal(code, 1, output);
    assert.match(output, /already running for phones on 192\.168\.1\.20/);
    assert.equal(isRunning(game), true);
  });

  test("starts nothing when another program has a port", async () => {
    const other = createServer();
    // Already taken by a running game is just as good for this check.
    await new Promise((resolve) => other.once("error", resolve).listen(5184, LOOPBACK, resolve));
    const { code, output } = await launcher("Start");
    if (other.listening) await new Promise((resolve) => other.close(resolve));
    assert.equal(code, 1, output);
    assert.match(output, /5184.* already in use/);
    assert.doesNotMatch(output, /Building/);
    assert.equal(existsSync(sessionFile), false);
  });
});

test("development listens on this computer only", () => {
  const read = (path) => readFileSync(join(import.meta.dirname, "..", path), "utf8");
  for (const path of ["apps/host/vite.config.ts", "apps/controller/vite.config.ts", "apps/server/src/index.ts"]) {
    assert.match(read(path), /host(?::| =) "127\.0\.0\.1"/, path);
    assert.doesNotMatch(read(path), /0\.0\.0\.0|process\.env\.HOST/, path);
  }
});
