import { AsyncLocalStorage } from "node:async_hooks";

export interface McpWriteContext {
  aiAppName: string;
  clientIdHash: string;
}

const mcpContextStorage = new AsyncLocalStorage<McpWriteContext>();

export function runWithMcpContext<T>(
  ctx: McpWriteContext,
  fn: () => Promise<T>,
): Promise<T> {
  return mcpContextStorage.run(ctx, fn);
}

export function getMcpContext(): McpWriteContext | undefined {
  return mcpContextStorage.getStore();
}
