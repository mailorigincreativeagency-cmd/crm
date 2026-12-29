/**
 * Returns true when running inside an automated test runner (e.g. `node --test`,
 * `tsx --test`, or `NODE_ENV=test`), so test runs can never accidentally read or
 * send mail using real SMTP credentials from `server/.env`.
 */
export function isTestRuntime(): boolean {
  if (process.env.NODE_ENV === "test") return true;
  if (process.env.NODE_TEST_CONTEXT !== undefined) return true;
  if (process.execArgv.some((arg) => arg === "--test" || arg.startsWith("--test"))) {
    return true;
  }
  if (
    process.argv.some(
      (arg) =>
        arg === "--test" ||
        arg.endsWith(".test.ts") ||
        arg.endsWith(".test.js") ||
        arg.endsWith(".spec.ts") ||
        arg.endsWith(".spec.js"),
    )
  ) {
    return true;
  }
  return false;
}
