import fs from "fs";
import path from "path";
import dotenv from "dotenv";

export interface LoadEnvResult {
  loadedSources: string[];
  missing: string[];
  ok: boolean;
}

/**
 * Parse Apache/server `.htaccess` `SetEnv KEY value` directives without
 * executing anything or overriding variables already present in `process.env`.
 *
 * The server's "Setup Node.js App" UI stores environment variables as `SetEnv`
 * directives in `.htaccess`, which Passenger passes to the web app but server
 * Cron Jobs do NOT inherit automatically.
 */
export function parseHtaccessSetEnv(content: string): Record<string, string> {
  const vars: Record<string, string> = {};
  const lines = content.split(/\r?\n/);

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;

    // Matches: SetEnv KEY "quoted value" | SetEnv KEY 'quoted value' | SetEnv KEY barevalue
    const match = line.match(
      /^SetEnv\s+([A-Za-z_][A-Za-z0-9_]*)\s+(.+)$/,
    );
    if (!match) continue;

    const key = match[1];
    let val = match[2].trim();

    if (
      (val.startsWith('"') && val.endsWith('"') && val.length >= 2) ||
      (val.startsWith("'") && val.endsWith("'") && val.length >= 2)
    ) {
      const quote = val[0];
      val = val.slice(1, -1);
      if (quote === '"') {
        val = val.replace(/\\(["\\])/g, "$1");
      }
    }

    vars[key] = val;
  }

  return vars;
}

/**
 * Resolve the application root directory (works from both `src/` under ts-node
 * and compiled `dist/` / live flat `scripts/` layout on the server).
 */
export function resolveAppRoot(startDir: string = __dirname): string {
  let dir = path.resolve(startDir);
  for (let i = 0; i < 4; i += 1) {
    if (
      fs.existsSync(path.join(dir, "package.json")) ||
      fs.existsSync(path.join(dir, ".env")) ||
      fs.existsSync(path.join(dir, ".htaccess"))
    ) {
      return dir;
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return process.cwd();
}

export function getRequiredEnvMissing(
  env: NodeJS.ProcessEnv = process.env,
): string[] {
  const missing: string[] = [];

  const alwaysRequired = [
    "JWT_SECRET",
    "JWT_REFRESH_SECRET",
    "SMTP_HOST",
    "SMTP_PORT",
    "SMTP_USER",
    "SMTP_PASS",
    "MAIL_FROM_EMAIL",
  ];

  for (const key of alwaysRequired) {
    if (!env[key] || !String(env[key]).trim()) {
      missing.push(key);
    }
  }

  const hasDatabaseUrl = Boolean(env.DATABASE_URL && env.DATABASE_URL.trim());
  const hasSplitDb = Boolean(
    env.DB_HOST?.trim() && env.DB_USER?.trim() && env.DB_NAME?.trim(),
  );

  if (!hasDatabaseUrl && !hasSplitDb) {
    missing.push("DATABASE_URL (or DB_HOST, DB_USER, DB_NAME)");
  }

  return missing;
}

/**
 * Load environment variables from:
 *   1. Existing `process.env` (highest priority — never overridden)
 *   2. Explicit `envFile` / `ORIGIN_CRM_ENV_FILE` (if provided)
 *   3. `<appRoot>/.env` (if present)
 *   4. `<appRoot>/.htaccess` `SetEnv` lines (server Setup Node.js App)
 *
 * Returns names of loaded sources and any missing required variable names.
 * Never prints or returns secret values.
 */
export function loadAppEnv(options?: {
  appRoot?: string;
  envFile?: string;
  env?: NodeJS.ProcessEnv;
}): LoadEnvResult {
  const env = options?.env ?? process.env;
  const appRoot = options?.appRoot ?? resolveAppRoot();
  const loadedSources: string[] = [];

  const applyMissing = (parsed: Record<string, string>) => {
    for (const [k, v] of Object.entries(parsed)) {
      if (env[k] === undefined || env[k] === "") {
        env[k] = v;
      }
    }
  };

  const explicitFile = options?.envFile || env.ORIGIN_CRM_ENV_FILE;
  if (explicitFile && fs.existsSync(explicitFile)) {
    const parsed = dotenv.parse(fs.readFileSync(explicitFile, "utf8"));
    applyMissing(parsed);
    loadedSources.push(path.basename(explicitFile));
  }

  const dotenvPath = path.join(appRoot, ".env");
  if (fs.existsSync(dotenvPath)) {
    const parsed = dotenv.parse(fs.readFileSync(dotenvPath, "utf8"));
    applyMissing(parsed);
    loadedSources.push(".env");
  }

  const htaccessPath = path.join(appRoot, ".htaccess");
  if (fs.existsSync(htaccessPath)) {
    const parsed = parseHtaccessSetEnv(fs.readFileSync(htaccessPath, "utf8"));
    if (Object.keys(parsed).length > 0) {
      applyMissing(parsed);
      loadedSources.push(".htaccess(SetEnv)");
    }
  }

  const missing = getRequiredEnvMissing(env);
  return {
    loadedSources,
    missing,
    ok: missing.length === 0,
  };
}
