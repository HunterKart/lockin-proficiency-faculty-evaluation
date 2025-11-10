import fs from 'node:fs'
import path from 'node:path'
import type { Plugin } from 'vite'
import { defineConfig, type ViteDevServer } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const VIRTUAL_MODULE_ID = 'virtual:devtools-flags'
const RESOLVED_VIRTUAL_MODULE_ID = `\0${VIRTUAL_MODULE_ID}`
const DEVTOOLS_KEYS = ['VITE_ENABLE_QUERY_DEVTOOLS', 'VITE_ENABLE_ROUTER_DEVTOOLS'] as const

type DevtoolsFlag = (typeof DEVTOOLS_KEYS)[number]

function readEnvCandidates(mode: string): string[] {
  return ['.env', '.env.local', `.env.${mode}`, `.env.${mode}.local`, '.env.docker']
}

function parseEnvFile(filePath: string): Record<string, string> {
  const contents = fs.readFileSync(filePath, 'utf8')
  const result: Record<string, string> = {}
  const lines = contents.split(/\r?\n/)
  for (const line of lines) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) {
      continue
    }
    const delimiterIndex = trimmed.indexOf('=')
    if (delimiterIndex === -1) {
      continue
    }
    const key = trimmed.slice(0, delimiterIndex).trim()
    let value = trimmed.slice(delimiterIndex + 1).trim()
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1)
    }
    result[key] = value
  }
  return result
}

function loadDevtoolsFlags(mode: string, rootDir: string): Record<DevtoolsFlag, boolean> {
  const candidates = readEnvCandidates(mode)
  const result: Record<DevtoolsFlag, boolean> = {
    VITE_ENABLE_QUERY_DEVTOOLS: false,
    VITE_ENABLE_ROUTER_DEVTOOLS: false,
  }
  const explicit: Record<DevtoolsFlag, boolean> = {
    VITE_ENABLE_QUERY_DEVTOOLS: false,
    VITE_ENABLE_ROUTER_DEVTOOLS: false,
  }

  for (const candidate of candidates) {
    const filePath = path.resolve(rootDir, candidate)
    if (!fs.existsSync(filePath)) {
      continue
    }
    try {
      const parsed = parseEnvFile(filePath)
      DEVTOOLS_KEYS.forEach((key) => {
        if (typeof parsed[key] === 'string') {
          result[key] = String(parsed[key]).toLowerCase() === 'true'
          explicit[key] = true
        }
      })
    } catch {
      // Ignore malformed env files; fall back to previously resolved values.
    }
  }

  DEVTOOLS_KEYS.forEach((key) => {
    if (!explicit[key] && typeof process.env[key] === 'string') {
      result[key] = String(process.env[key]).toLowerCase() === 'true'
    }
  })

  return result
}

function devtoolsFlagsPlugin(mode: string): Plugin {
  let rootDir = process.cwd()

  const envPaths = () => {
    const absolute = readEnvCandidates(mode)
      .map((candidate) => path.resolve(rootDir, candidate))
      .filter((candidate) => fs.existsSync(candidate))
      .map((candidate) => path.normalize(candidate))
    return new Set(absolute)
  }

  const invalidateVirtualModule = (server: ViteDevServer) => {
    const module = server.moduleGraph.getModuleById(RESOLVED_VIRTUAL_MODULE_ID)
    if (!module) {
      return false
    }
    server.moduleGraph.invalidateModule(module)
    server.ws.send({ type: 'full-reload' })
    return true
  }

  const shouldHandle = (file: string, paths: Set<string>) => {
    const normalized = path.normalize(path.isAbsolute(file) ? file : path.resolve(rootDir, file))
    return paths.has(normalized)
  }

  return {
    name: 'devtools-flags',
    enforce: 'pre',
    configResolved(config) {
      rootDir = config.root
    },
    resolveId(id) {
      if (id === VIRTUAL_MODULE_ID) {
        return RESOLVED_VIRTUAL_MODULE_ID
      }
      return undefined
    },
    load(id) {
      if (id !== RESOLVED_VIRTUAL_MODULE_ID) {
        return null
      }
      const flags = loadDevtoolsFlags(mode, rootDir)
      const exports = [
        `export const enableQueryDevtools = ${flags.VITE_ENABLE_QUERY_DEVTOOLS ? 'true' : 'false'}`,
        `export const enableRouterDevtools = ${flags.VITE_ENABLE_ROUTER_DEVTOOLS ? 'true' : 'false'}`,
      ]
      return exports.join('\n')
    },
    configureServer(server) {
      const paths = envPaths()
      if (paths.size === 0) {
        return
      }
      server.watcher.add(Array.from(paths))
      const handleChange = (file: string) => {
        if (shouldHandle(file, paths)) {
          invalidateVirtualModule(server)
        }
      }
      server.watcher.on('change', handleChange)
      server.watcher.on('add', handleChange)
      server.httpServer?.once('close', () => {
        server.watcher.removeListener('change', handleChange)
        server.watcher.removeListener('add', handleChange)
      })
    },
    handleHotUpdate(context) {
      const paths = envPaths()
      if (!shouldHandle(context.file, paths)) {
        return
      }
      invalidateVirtualModule(context.server)
    },
  }
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => ({
  plugins: [devtoolsFlagsPlugin(mode), react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) {
            return undefined
          }
          if (id.includes('react-phone-number-input') || id.includes('libphonenumber-js')) {
            return 'phone'
          }
          if (id.includes('@tanstack/')) {
            return 'tanstack'
          }
          if (id.includes('zod') || id.includes('@hookform/resolvers')) {
            return 'forms'
          }
          if (id.includes('lucide-react')) {
            return 'icons'
          }
          return undefined
        },
      },
    },
  },
}))
