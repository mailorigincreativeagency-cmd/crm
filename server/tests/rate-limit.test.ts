import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import express from "express";
import { v4 as uuidv4 } from "uuid";

process.env.JWT_SECRET ||= "test-jwt-secret-rate-limit";
process.env.JWT_REFRESH_SECRET ||= "test-jwt-refresh-secret-rate-limit";

import { generateTokens } from "../src/utils/jwt";
import {
  anonymousIpLimiter,
  authenticatedUserLimiter,
  createStrictAuthLimiter,
  getRateLimitIp,
  resetProxyIpWarningForTesting,
  RATE_LIMIT_CONFIG,
} from "../src/middlewares/rateLimit.middleware";

let server: http.Server;
let baseUrl = "";

function buildTestApp() {
  const testApp = express();
  testApp.set("trust proxy", 1);
  testApp.use(express.json());
  testApp.use((req, res, next) => {
    if (req.method === "OPTIONS") {
      res.setHeader("Access-Control-Allow-Origin", "https://origin-crm.example.test");
      res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
      res.setHeader("Access-Control-Allow-Headers", "Authorization,Content-Type,x-workspace-id");
    }
    next();
  });
  testApp.use(authenticatedUserLimiter);
  testApp.use(anonymousIpLimiter);

  testApp.options("/api/dashboard/my-day", (_req, res) => res.sendStatus(200));
  testApp.get("/api/dashboard/my-day", (_req, res) => res.json({ success: true }));
  testApp.get("/api/public", (_req, res) => res.json({ ok: true }));

  const authLimiter = createStrictAuthLimiter();
  testApp.post("/api/auth/login", authLimiter, (_req, res) => res.status(401).json({ success: false }));
  testApp.post("/api/auth/forgot-password", authLimiter, (_req, res) => res.json({ success: true }));
  testApp.post("/api/auth/reset-password", authLimiter, (_req, res) => res.json({ success: true }));

  return testApp;
}

describe("Tiered Rate Limiting (per verified user, OPTIONS skipped, strict auth & anon)", () => {
  before(async () => {
    const testApp = buildTestApp();
    server = testApp.listen(0);
    await new Promise<void>((resolve) => server.once("listening", () => resolve()));
    const addr = server.address() as any;
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(() => {
    server?.close();
  });

  test("OPTIONS preflights are never counted against rate limits", async () => {
    const sharedIp = "203.0.113.50";
    // Send 80 OPTIONS (> anonymous limit 60)
    const opts = await Promise.all(
      Array.from({ length: 80 }, () =>
        fetch(`${baseUrl}/api/dashboard/my-day`, {
          method: "OPTIONS",
          headers: { "X-Forwarded-For": sharedIp },
        }),
      ),
    );
    assert.ok(opts.every((r) => r.status === 200), "All OPTIONS preflights should pass");

    // Next anonymous GET from the exact same IP must still succeed
    const res = await fetch(`${baseUrl}/api/public`, {
      headers: { "X-Forwarded-For": sharedIp },
    });
    assert.equal(res.status, 200);
  });

  test("Multiple signed-in users behind one shared proxy IP load dashboard together without 429", async () => {
    const sharedOfficeIp = "198.51.100.10";
    const users = Array.from({ length: 6 }, (_, i) => ({
      id: uuidv4(),
      token: "",
      email: `office-${i}@test.local`,
    }));
    for (const u of users) {
      u.token = generateTokens({
        userId: u.id,
        email: u.email,
        workspaceId: "ws-shared",
        role: "Employee",
      }).accessToken;
    }

    // Each of 6 users fires 25 dashboard requests (= 150 total > old 100/min shared IP limit!)
    const allResults = await Promise.all(
      users.flatMap((u) =>
        Array.from({ length: 25 }, () =>
          fetch(`${baseUrl}/api/dashboard/my-day`, {
            headers: {
              Authorization: `Bearer ${u.token}`,
              "X-Forwarded-For": sharedOfficeIp,
            },
          }),
        ),
      ),
    );

    const status429 = allResults.filter((r) => r.status === 429).length;
    assert.equal(status429, 0, "6 concurrent users behind one IP must NOT hit 429");
    assert.equal(allResults.length, 150);
  });

  test("Single signed-in user is still capped at authenticated limit (rate limiting NOT removed)", async () => {
    const userId = uuidv4();
    const token = generateTokens({
      userId,
      email: "burst@test.local",
      workspaceId: "ws-burst",
      role: "Employee",
    }).accessToken;

    let lastStatus = 200;
    let body429: any = null;
    for (let i = 0; i < RATE_LIMIT_CONFIG.authenticatedMax + 1; i++) {
      const res = await fetch(`${baseUrl}/api/dashboard/my-day`, {
        headers: {
          Authorization: `Bearer ${token}`,
          "X-Forwarded-For": "198.51.100.77",
        },
      });
      lastStatus = res.status;
      if (res.status === 429) {
        assert.ok(res.headers.get("retry-after"), "429 must include Retry-After header");
        body429 = await res.json();
        break;
      }
    }

    assert.equal(lastStatus, 429);
    assert.equal(body429?.error?.code, "RATE_LIMITED");
    assert.ok(body429?.error?.retryAfterSeconds > 0);
  });

  test("Anonymous and forged-token requests share strict per-IP limit (60/min)", async () => {
    const anonIp = "192.0.2.99";
    let hit429 = false;
    for (let i = 0; i < RATE_LIMIT_CONFIG.anonymousMax + 2; i++) {
      const res = await fetch(`${baseUrl}/api/public`, {
        headers: {
          // Even with a forged Bearer token, must NOT bypass anonymous IP limiter
          ...(i % 2 === 0 ? { Authorization: "Bearer forged.invalid.jwt" } : {}),
          "X-Forwarded-For": anonIp,
        },
      });
      if (res.status === 429) {
        hit429 = true;
        break;
      }
    }
    assert.equal(hit429, true, "Anonymous/forged-token traffic must be strictly rate limited");
  });

  test("trust proxy=1 ignores spoofed left-most X-Forwarded-For and warns once on loopback/empty IP in prod", async () => {
    // 1. Express trust proxy=1: X-Forwarded-For: "9.9.9.9, 198.51.100.42"
    //    Client prepended 9.9.9.9; trusted proxy appended 198.51.100.42.
    //    req.ip MUST be 198.51.100.42 (NOT spoofed 9.9.9.9)!
    const spoofedApp = express();
    spoofedApp.set("trust proxy", 1);
    const seenIps: string[] = [];
    spoofedApp.get("/ip", (req, res) => {
      const ip = getRateLimitIp(req);
      seenIps.push(ip);
      res.json({ ip });
    });
    const srv = spoofedApp.listen(0);
    await new Promise<void>((resolve) => srv.once("listening", () => resolve()));
    const port = (srv.address() as any).port;
    try {
      const r1 = await fetch(`http://127.0.0.1:${port}/ip`, {
        headers: { "X-Forwarded-For": "9.9.9.9, 198.51.100.42" },
      });
      const b1 = (await r1.json()) as any;
      assert.equal(b1.ip, "198.51.100.42", "Must ignore spoofed left-most X-Forwarded-For entry");

      // Rotating spoofed left-most header with same real right-most IP must yield same IP
      const r2 = await fetch(`http://127.0.0.1:${port}/ip`, {
        headers: { "X-Forwarded-For": "8.8.8.8, 198.51.100.42" },
      });
      const b2 = (await r2.json()) as any;
      assert.equal(b2.ip, "198.51.100.42");

      // 2. Production one-time warning when IP is loopback/empty/private
      const prevNodeEnv = process.env.NODE_ENV;
      process.env.NODE_ENV = "production";
      resetProxyIpWarningForTesting();
      const warnings: string[] = [];
      const origWarn = console.warn;
      console.warn = (...args: any[]) => warnings.push(args.join(" "));
      try {
        getRateLimitIp({ ip: "127.0.0.1", socket: {} } as any);
        getRateLimitIp({ ip: "", socket: {} } as any);
        getRateLimitIp({ ip: "10.0.0.5", socket: {} } as any);
      } finally {
        console.warn = origWarn;
        process.env.NODE_ENV = prevNodeEnv;
        resetProxyIpWarningForTesting();
      }
      assert.equal(warnings.length, 1, "Proxy/loopback warning must log only once per start");
      assert.match(warnings[0], /RATE_LIMIT_PROXY_WARNING/);
    } finally {
      srv.close();
    }
  });

  test("Login, forgot-password, and reset-password keep strict 10 per 15m limit", async () => {
    const authIp = "192.0.2.200";
    let count429 = 0;
    for (let i = 0; i < RATE_LIMIT_CONFIG.strictAuthMax + 2; i++) {
      const endpoint =
        i % 3 === 0
          ? "/api/auth/login"
          : i % 3 === 1
            ? "/api/auth/forgot-password"
            : "/api/auth/reset-password";
      const res = await fetch(`${baseUrl}${endpoint}`, {
        method: "POST",
        headers: { "X-Forwarded-For": authIp, "Content-Type": "application/json" },
        body: "{}",
      });
      if (res.status === 429) count429++;
    }
    assert.equal(count429, 2, "Auth routes must allow 10 attempts then return 429");
  });
});
