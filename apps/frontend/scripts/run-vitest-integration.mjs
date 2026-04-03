import { spawn } from 'node:child_process'
import { readdir } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

const projectRoot = path.resolve(__dirname, '..')
const integrationRoot = path.join(projectRoot, 'src', 'test')
const vitestCliPath = path.join(projectRoot, 'node_modules', 'vitest', 'vitest.mjs')
const vitestConfigPath = path.join(projectRoot, 'vitest.integration.config.ts')

const passthroughArgs = process.argv.slice(2)
const shouldBatch =
  passthroughArgs.includes('--run') || process.env.CI === 'true' || process.env.VITEST === 'true'
const hasExplicitTestTargets = passthroughArgs.some((arg) => !arg.startsWith('-'))

if (!shouldBatch || hasExplicitTestTargets) {
  process.exitCode = await runVitest(passthroughArgs)
} else {
  const batchSize = parseBatchSize(process.env.VITEST_INTEGRATION_BATCH_SIZE)
  const testFiles = await collectIntegrationTestFiles(integrationRoot)

  if (testFiles.length === 0) {
    console.error('No frontend integration test files were found under src/test.')
    process.exitCode = 1
  } else {
    const totalBatches = Math.ceil(testFiles.length / batchSize)

    for (let batchIndex = 0; batchIndex < totalBatches; batchIndex += 1) {
      const batchStart = batchIndex * batchSize
      const batchFiles = testFiles
        .slice(batchStart, batchStart + batchSize)
        .map((filePath) => path.relative(projectRoot, filePath))

      console.log(
        `[vitest:integration] batch ${batchIndex + 1}/${totalBatches} (${batchFiles.length} files)`,
      )

      const exitCode = await runVitest([...passthroughArgs, ...batchFiles])
      if (exitCode !== 0) {
        process.exitCode = exitCode
        break
      }
    }
  }
}

async function collectIntegrationTestFiles(rootDirectory) {
  const discoveredFiles = []
  const pendingDirectories = [rootDirectory]

  while (pendingDirectories.length > 0) {
    const currentDirectory = pendingDirectories.pop()
    if (!currentDirectory) {
      continue
    }

    const entries = await readdir(currentDirectory, { withFileTypes: true })
    for (const entry of entries) {
      const entryPath = path.join(currentDirectory, entry.name)

      if (entry.isDirectory()) {
        pendingDirectories.push(entryPath)
        continue
      }

      if (!entry.isFile()) {
        continue
      }

      if (entry.name.endsWith('.test.ts') || entry.name.endsWith('.test.tsx')) {
        discoveredFiles.push(entryPath)
      }
    }
  }

  return discoveredFiles.sort((left, right) => left.localeCompare(right))
}

function parseBatchSize(value) {
  const parsed = Number(value)
  if (!Number.isInteger(parsed) || parsed <= 0) {
    return 1
  }
  return parsed
}

function runVitest(args) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [vitestCliPath, '--config', vitestConfigPath, ...args], {
      cwd: projectRoot,
      stdio: 'inherit',
      env: process.env,
    })

    child.on('close', (code, signal) => {
      if (signal) {
        console.error(`Vitest integration batch exited from signal: ${signal}`)
        resolve(1)
        return
      }

      resolve(code ?? 1)
    })
  })
}
