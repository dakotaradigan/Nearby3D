import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { connect } from "node:net";
import { once } from "node:events";
import { fileURLToPath } from "node:url";

function rawRequest(port, target) {
  return new Promise((resolve, reject) => {
    const socket = connect({ host: "127.0.0.1", port });
    let body = "";
    socket.setEncoding("utf8");
    socket.setTimeout(2000, () => socket.destroy(new Error("HTTP test timed out")));
    socket.on("connect", () => socket.write(`GET ${target} HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n`));
    socket.on("data", chunk => { body += chunk; });
    socket.on("end", () => resolve(body));
    socket.on("error", reject);
  });
}

test("real Node server survives malformed raw HTTP targets and serves the next request", { timeout: 10000 }, async t => {
  // An OS-selected loopback port avoids every existing server. Provider URLs are
  // loopback-only too; these requests must never invoke an external provider.
  const child = spawn(process.execPath, ["scripts/serve-demo.mjs", "--host", "127.0.0.1", "--port", "0"], {
    cwd: fileURLToPath(new URL("../", import.meta.url)),
    env: { ...process.env, NEARBY3D_GEOCODER_URL: "http://127.0.0.1:1/", NEARBY3D_OVERPASS_URL: "http://127.0.0.1:1/" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const exited = once(child, "exit");
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) child.kill();
    await exited;
  });
  let stderr = "";
  child.stderr.on("data", chunk => { stderr += chunk; });
  const port = await new Promise((resolve, reject) => {
    let output = "";
    child.stdout.on("data", chunk => {
      output += chunk;
      const match = output.match(/http:\/\/127\.0\.0\.1:(\d+)/);
      if (match) resolve(Number(match[1]));
    });
    child.once("error", reject);
    child.once("exit", code => reject(new Error(`Demo exited before listening (${code}): ${stderr}`)));
  });
  for (const target of ["//", "http://["]) {
    assert.match(await rawRequest(port, target), /^HTTP\/1\.1 400 /);
    const next = await rawRequest(port, "/");
    assert.match(next, /^HTTP\/1\.1 200 /);
    assert.match(next, /Nearby3D/);
  }
  assert.equal(child.exitCode, null);
  assert.equal(stderr, "");
});
