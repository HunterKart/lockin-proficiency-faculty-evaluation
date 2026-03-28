const isTestEnv = (() => {
  if (typeof import.meta === 'undefined' || typeof import.meta.env === 'undefined') {
    return false
  }
  const raw = (import.meta.env as { TEST?: string | boolean }).TEST
  if (raw === true || raw === 'true') return true
  if (raw === false || raw === 'false') return false
  return Boolean(raw)
})()

type LogFn = (...args: unknown[]) => void

function makeLogger(fn: LogFn): LogFn {
  if (isTestEnv) {
    return (...args: unknown[]) => {
      void args
      // No-op in test environment to keep vitest output clean.
    }
  }
  return (...args: unknown[]) => fn(...args)
}

export const logger = {
  info: makeLogger((...args) => console.info(...args)),
  warn: makeLogger((...args) => console.warn(...args)),
  error: makeLogger((...args) => console.error(...args)),
  debug: makeLogger((...args) => console.debug(...args)),
}
