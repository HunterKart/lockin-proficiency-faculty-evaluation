const metaWithVitest = import.meta as ImportMeta & { vitest?: unknown }
const nodeProcess =
  typeof globalThis !== 'undefined'
    ? (globalThis as { process?: { env?: Record<string, string | undefined> } }).process
    : undefined
const isNodeTestEnv = nodeProcess?.env?.VITEST === 'true'

export const IS_TEST_ENV =
  Boolean(metaWithVitest?.vitest) ||
  isNodeTestEnv ||
  import.meta.env.MODE === 'test' ||
  import.meta.env?.VITEST === 'true'

export function resolveTestUiDelay(delayMs: number, testDelayMs = 50): number {
  if (!IS_TEST_ENV) {
    return delayMs
  }
  return Math.min(delayMs, testDelayMs)
}
