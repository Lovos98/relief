/**
 * Bench entry point, main thread and worker thread both.
 *
 * Vite in middleware mode is the TypeScript loader: no port is opened, no HMR, no dev server —
 * `ssrLoadModule` just gives this process the same module graph `src/` compiles to, with
 * extensionless imports resolved. That keeps the harness free of a build step and of any
 * dependency the app does not already have.
 *
 *   pnpm bench:pipeline                 # every phase
 *   pnpm bench:pipeline build export    # only these phases
 *
 * Phases: verify (load-insensitive) · build · export · texture · coalesce · boundary · split
 */
import { isMainThread, parentPort } from 'node:worker_threads'
import { createServer } from 'vite'

const server = await createServer({
  configFile: false,
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  logLevel: 'error',
  optimizeDeps: { noDiscovery: true },
})

if (isMainThread) {
  const { main } = await server.ssrLoadModule('/test/bench/pipeline.ts')
  await main(process.argv.slice(2))
  await server.close()
  process.exit(0)
} else {
  const { serve } = await server.ssrLoadModule('/test/bench/worker-body.ts')
  serve(parentPort)
  parentPort.postMessage({ ready: true })
}
