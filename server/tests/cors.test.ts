import { test, describe, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";

process.env.JWT_SECRET ||= "test-jwt-secret";
process.env.JWT_REFRESH_SECRET ||= "test-jwt-refresh-secret";
process.env.SMTP_HOST ||= "mail.example.test";
process.env.SMTP_PORT ||= "465";
process.env.SMTP_USER ||= "sender@example.test";
process.env.SMTP_PASS ||= "secret-pass";
process.env.MAIL_FROM_EMAIL ||= "noreply@example.test";

import {
  app,
  buildAllowedOrigins,
  normalizeOrigin,
  resetFrontendUrlWarningForTesting,
} from "../src/server";

let server: http.Server;
let baseUrl = "";
const prevEnv = {
  NODE_ENV: process.env.NODE_ENV,
  FRONTEND_URL: process.env.FRONTEND_URL,
};

function request(
  method: string,
  reqPath: string,
  headers: Record<string, string> = {},
) {
  return new Promise<{
    status: number;
    headers: http.IncomingHttpHeaders;
    body: string;
  }>((resolve, reject) => {
    const u = new URL(baseUrl + reqPath);
    const req = http.request(
      {
        hostname: u.hostname,
        port: u.port,
        path: u.pathname + u.search,
        method,
        headers,
      },
      (res) => {
        let body = "";
        res.on("data", (c) => (body += c.toString()));
        res.on("end", () =>
          resolve({ status: res.statusCode || 0, headers: res.headers, body }),
        );
      },
    );
    req.on("error", reject);
    req.end();
  });
}

describe("CORS origin normalization, defaults, production gating & 403 rejection", () => {
  before(async () => {
    await new Promise<void>((resolve) => {
      server = app.listen(0, "127.0.0.1", () => {
        const addr = server.address() as { port: number };
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  beforeEach(() => {
    resetFrontendUrlWarningForTesting();
  });

  after(async () => {
    if (prevEnv.NODE_ENV === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevEnv.NODE_ENV;
    if (prevEnv.FRONTEND_URL === undefined) delete process.env.FRONTEND_URL;
    else process.env.FRONTEND_URL = prevEnv.FRONTEND_URL;
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  test("normalizeOrigin trims whitespace, quotes, and trailing slashes", () => {
    assert.equal(
      normalizeOrigin('  "https://taskflow.origincreativeagency.com///"  '),
      "https://taskflow.origincreativeagency.com",
    );
    assert.equal(
      normalizeOrigin(" 'https://app.example.com/' "),
      "https://app.example.com",
    );
    assert.equal(normalizeOrigin("   "), "");
  });

  test("buildAllowedOrigins handles comma-separated values, always includes live domain, and gates localhost:5173 outside production", () => {
    const prod = buildAllowedOrigins({
      NODE_ENV: "production",
      FRONTEND_URL: ' "https://a.example.com/" , \'https://b.example.com///\' , https://taskflow.origincreativeagency.com/ ',
    });
    assert.deepEqual(prod.sort(), [
      "https://a.example.com",
      "https://b.example.com",
      "https://taskflow.origincreativeagency.com",
    ]);
    assert.equal(prod.includes("http://localhost:5173"), false);

    const dev = buildAllowedOrigins({
      NODE_ENV: "development",
      FRONTEND_URL: "https://staging.example.com/",
    });
    assert.ok(dev.includes("https://taskflow.origincreativeagency.com"));
    assert.ok(dev.includes("https://staging.example.com"));
    assert.ok(dev.includes("http://localhost:5173"));
  });

  test("warns once when FRONTEND_URL is empty in production", () => {
    const warnings: string[] = [];
    const origWarn = console.warn;
    console.warn = (...args: any[]) => {
      warnings.push(args.join(" "));
    };
    try {
      const a = buildAllowedOrigins({ NODE_ENV: "production", FRONTEND_URL: "" });
      const b = buildAllowedOrigins({ NODE_ENV: "production", FRONTEND_URL: "   " });
      assert.deepEqual(a, ["https://taskflow.origincreativeagency.com"]);
      assert.deepEqual(b, ["https://taskflow.origincreativeagency.com"]);
      const corsWarns = warnings.filter((w) => w.includes("[CORS_WARNING]"));
      assert.equal(corsWarns.length, 1, "Must log warning only once");
    } finally {
      console.warn = origWarn;
    }
  });

  test("HTTP OPTIONS and GET: always allows live domain even when FRONTEND_URL is empty/trailing-slash, allows comma-separated extra origins, blocks localhost in prod, and returns 403 (not 500)", async () => {
    process.env.NODE_ENV = "production";
    process.env.FRONTEND_URL = ' "https://extra.example.com/" , https://other.example.com ';

    // Live domain always allowed
    const liveOpt = await request("OPTIONS", "/api/tasks", {
      Origin: "https://taskflow.origincreativeagency.com",
      "Access-Control-Request-Method": "GET",
      "Access-Control-Request-Headers": "authorization,content-type,x-workspace-id",
    });
    assert.equal(liveOpt.status, 200);
    assert.equal(
      liveOpt.headers["access-control-allow-origin"],
      "https://taskflow.origincreativeagency.com",
    );

    // Extra origin from comma-separated FRONTEND_URL allowed after trimming quotes/slashes
    const extraOpt = await request("OPTIONS", "/api/tasks", {
      Origin: "https://extra.example.com",
      "Access-Control-Request-Method": "GET",
    });
    assert.equal(extraOpt.status, 200);
    assert.equal(
      extraOpt.headers["access-control-allow-origin"],
      "https://extra.example.com",
    );

    // Empty FRONTEND_URL still allows live domain
    process.env.FRONTEND_URL = "";
    const emptyLiveGet = await request("GET", "/api/dashboard/my-day", {
      Origin: "https://taskflow.origincreativeagency.com",
    });
    assert.equal(emptyLiveGet.status, 401);
    assert.equal(
      emptyLiveGet.headers["access-control-allow-origin"],
      "https://taskflow.origincreativeagency.com",
    );

    // localhost:5173 blocked in production with 403 (NOT 500)
    const localInProd = await request("OPTIONS", "/api/tasks", {
      Origin: "http://localhost:5173",
      "Access-Control-Request-Method": "GET",
    });
    assert.equal(localInProd.status, 403);
    const localBody = JSON.parse(localInProd.body);
    assert.equal(localBody.error?.code, "CORS_FORBIDDEN");
    assert.equal(localInProd.headers["access-control-allow-origin"], undefined);

    // Unknown origin blocked with 403 (NOT 500)
    const evilRes = await request("GET", "/api/tasks", {
      Origin: "https://evil.example.com",
    });
    assert.equal(evilRes.status, 403);
    assert.equal(JSON.parse(evilRes.body).error?.code, "CORS_FORBIDDEN");
    assert.equal(evilRes.headers["access-control-allow-origin"], undefined);

    // No Origin header still allowed
    const noOrigin = await request("GET", "/api/dashboard/my-day");
    assert.equal(noOrigin.status, 401);

    // Outside production, localhost:5173 IS allowed
    process.env.NODE_ENV = "development";
    const localInDev = await request("OPTIONS", "/api/tasks", {
      Origin: "http://localhost:5173",
      "Access-Control-Request-Method": "GET",
    });
    assert.equal(localInDev.status, 200);
    assert.equal(
      localInDev.headers["access-control-allow-origin"],
      "http://localhost:5173",
    );
  });
});
