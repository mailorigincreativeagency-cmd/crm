#!/usr/bin/env node
/**
 * Release verification check: simulates Phusion Passenger indirect startup
 * by loading `server.js` via `require()` from a separate loader script
 * (so `require.main !== server.js`) and verifies `/health` returns 200.
 *
 * Usage:
 *   node server/scripts/verify-passenger-boot.js <path-to-extracted-app-dir>
 */
const fs = require("fs");
const os = require("os");
const path = require("path");
const net = require("net");
const { spawn } = require("child_process");

const appDir = path.resolve(process.argv[2] || path.join(__dirname, "..", "dist"));
const serverEntry = path.join(appDir, "server.js");

if (!fs.existsSync(serverEntry)) {
  console.error(`ERROR: server.js not found at ${serverEntry}`);
  process.exit(1);
}

const serverSource = fs.readFileSync(serverEntry, "utf8");
const codeWithoutComments = serverSource
  .replace(/\/\*[\s\S]*?\*\//g, "")
  .replace(/\/\/.*$/gm, "");
if (/require\.main\s*===\s*module/.test(codeWithoutComments)) {
  console.error(
    "ERROR: server.js contains `require.main === module`, which breaks indirect loading under Phusion Passenger.",
  );
  process.exit(1);
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      srv.close(() => resolve(addr.port));
    });
    srv.on("error", reject);
  });
}

async function waitForHealth(baseUrl, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${baseUrl}/health`);
      if (res.status === 200) {
        const json = await res.json();
        if (json && json.status === "ok") return json;
      }
    } catch {
      // still booting
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Timed out waiting for ${baseUrl}/health to return 200 OK`);
}

async function runCheck({ label, extraEnv, expectWellKnownStatus }) {
  const port = await getFreePort();
  const loaderPath = path.join(
    os.tmpdir(),
    `passenger-sim-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}.js`,
  );

  // Separate loader script calls require(serverEntry) indirectly (just like Passenger's loader.js)
  fs.writeFileSync(
    loaderPath,
    `const path = require("path");\n` +
      `const target = ${JSON.stringify(serverEntry)};\n` +
      `if (require.main === module && path.resolve(target) === path.resolve(__filename)) {\n` +
      `  throw new Error("Loader must not be the same file as server.js");\n` +
      `}\n` +
      `require(target);\n`,
    "utf8",
  );

  const env = {
    ...process.env,
    NODE_ENV: "production",
    PORT: String(port),
    FRONTEND_URL: "https://taskflow.origincreativeagency.com",
    JWT_SECRET: process.env.JWT_SECRET || "release-check-jwt-secret",
    JWT_REFRESH_SECRET: process.env.JWT_REFRESH_SECRET || "release-check-refresh-secret",
    DB_HOST: process.env.DB_HOST || "127.0.0.1",
    DB_USER: process.env.DB_USER || "probe",
    DB_PASSWORD: process.env.DB_PASSWORD || "probe",
    DB_NAME: process.env.DB_NAME || "probe",
    SMTP_HOST: "mail.example.test",
    SMTP_PORT: "465",
    SMTP_USER: "probe@example.test",
    SMTP_PASS: "probe-pass",
    MAIL_FROM_EMAIL: "noreply@example.test",
    ...extraEnv,
  };
  if (!("MCP_ENABLED" in extraEnv)) delete env.MCP_ENABLED;

  const logs = [];
  const child = spawn(process.execPath, [loaderPath], {
    cwd: appDir,
    env,
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout.on("data", (d) => logs.push(d.toString()));
  child.stderr.on("data", (d) => logs.push(d.toString()));

  try {
    const baseUrl = `http://127.0.0.1:${port}`;
    const health = await waitForHealth(baseUrl);

    const opt = await fetch(`${baseUrl}/api/auth/login`, {
      method: "OPTIONS",
      headers: {
        Origin: "https://taskflow.origincreativeagency.com",
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "content-type,authorization",
      },
    });
    const myDay = await fetch(`${baseUrl}/api/dashboard/my-day`, {
      headers: { Origin: "https://taskflow.origincreativeagency.com" },
    });
    const evil = await fetch(`${baseUrl}/api/tasks`, {
      headers: { Origin: "https://evil.example" },
    });
    const wk = await fetch(`${baseUrl}/.well-known/oauth-protected-resource`);

    if (opt.status !== 200 || opt.headers.get("access-control-allow-origin") !== "https://taskflow.origincreativeagency.com") {
      throw new Error(`${label}: OPTIONS live origin failed (${opt.status})`);
    }
    if (myDay.status !== 401) {
      throw new Error(`${label}: expected 401 for unauth /api/dashboard/my-day, got ${myDay.status}`);
    }
    if (evil.status !== 403) {
      throw new Error(`${label}: expected 403 for unknown origin, got ${evil.status}`);
    }
    if (wk.status !== expectWellKnownStatus) {
      throw new Error(`${label}: expected well-known ${expectWellKnownStatus}, got ${wk.status}`);
    }

    console.log(
      `PASS [${label}] indirect require() -> /health=200 (${health.timestamp}) OPTIONS=${opt.status} /my-day=${myDay.status} evil=${evil.status} well-known=${wk.status}`,
    );
  } catch (err) {
    console.error(`FAIL [${label}]:`, err.message);
    if (logs.length > 0) {
      console.error("--- child logs ---\n" + logs.join(""));
    }
    throw err;
  } finally {
    child.kill();
    await new Promise((r) => setTimeout(r, 300));
    try {
      fs.unlinkSync(loaderPath);
    } catch {}
  }
}

(async () => {
  await runCheck({
    label: "MCP_ENABLED unset",
    extraEnv: {},
    expectWellKnownStatus: 404,
  });
  await runCheck({
    label: "MCP_ENABLED=true",
    extraEnv: {
      MCP_ENABLED: "true",
      MCP_API_BASE_URL: "https://taskflowapi.origincreativeagency.com",
    },
    expectWellKnownStatus: 200,
  });
  console.log("PASSENGER INDIRECT-BOOT CHECK PASSED!");
})().catch(() => {
  process.exit(1);
});
