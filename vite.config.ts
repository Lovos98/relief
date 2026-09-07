import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  worker: { format: 'es' },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'test/**/*.test.ts'],
    passWithNoTests: false,
    coverage: {
      include: ['src/core/**', 'src/store/**', 'src/worker/**'],
      // Glob keys are matched with picomatch against the path relative to the config root,
      // and a glob that matches no file reports 100% and passes silently — so every glob here
      // must stay in step with `include` above.
      thresholds: {
        'src/core/**': { lines: 100, statements: 100, functions: 100, branches: 100 },
        'src/store/**': { lines: 95, statements: 95, functions: 95, branches: 95 },
        'src/worker/**': { lines: 95, statements: 95, functions: 95, branches: 95 },
      },
    },
  },
})
