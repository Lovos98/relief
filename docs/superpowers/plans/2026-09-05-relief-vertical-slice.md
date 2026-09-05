# Relief — Vertical Slice Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Open the app, see the Leuven stepped relief in an isometric 3D view, download a watertight STL of it — with the festilog engineering process installed and every core function under test.

**Architecture:** Pure `core/` (decode → geo → resample → columns → STL) with no browser imports, driven from a Web Worker; zustand stores for settings (URL-backed) and terrain; a React Three Fiber scene that only reads from the stores. Plan 2 adds the panel, mini-map, search, drag and tiling; plan 3 adds E2E, deploy and the portfolio card.

**Tech Stack:** Vite 7, React 19, TypeScript 5, three ^0.182, @react-three/fiber ^9.5, @react-three/drei ^10.7, zustand ^5, Tailwind v4 (`@tailwindcss/vite`), vitest ^4, pnpm.

**Spec:** `docs/spec.md` (sections referenced as §N below).

## Global Constraints

- Package manager is **pnpm**; `npm`/`yarn` are blocked by a hook (§9 phase 0, festilog §2).
- `src/core/**` never imports `react`, `three`, `zustand`, `leaflet` and never references `window` or `document` (§3.2, §8 purity guard).
- No mocks in any test; values in, values out (§8).
- Every coding agent dispatch sets `model: opus`; `architect` and `spec-verifier` run on `fable` (festilog §5).
- Geometry units are millimetres; three.js axes: X east, Y up, Z south (§7.1).
- Defaults: 50.883073 N, 4.701060 E, 8 km, 0°, step 10 m, plate 5 mm, base 3 mm, Gauss σ 1.5, footprint 297 mm, cell 0.5 mm (§4.1, §7.1).
- Elevation URL `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png`, decode `h = R*256 + G + B/256 − 32768` (§4.4).
- Licence MIT; repo will be public (§9 phase 0).

---

## File structure

```
relief/
  .claude/
    agents/            13 agents copied from festilog (see Task 0)
    hooks/             10 hook scripts + hooks.json
    rules/             testing.md, frontend.md
    agent-templates/   scoped-task.md, with-plan-excerpt.md
    skills/verify-ui-changes/
    settings.json
  CLAUDE.md
  LICENSE
  package.json  vite.config.ts  tsconfig.json  tsconfig.app.json  tsconfig.node.json  eslint.config.js  index.html
  src/
    main.tsx  App.tsx  index.css
    core/
      types.ts        shared types (Region, Raster, Mosaic, ReliefParams, ReliefGeometry)
      terrain.ts      decodeTerrarium
      geo.ts          tile maths, zoom choice, region → tile list
      mosaic.ts       assemble decoded tiles, bilinear sample
      resample.ts     mosaic → print grid raster (with rotation)
      smooth.ts       gaussianBlur
      relief.ts       buildRelief (columns)
      export/stl.ts   toStl
    worker/
      handle.ts       pure message handler
      relief.worker.ts
    store/
      settings.ts     URL ↔ settings
      terrain.ts      fetch pipeline + TerrainState + geometry
    scene/
      Relief.tsx  IsoCamera.tsx
    ui/
      Overlay.tsx  ExportButton.tsx
  test/
    purity.test.ts
    stl-utils.ts      parseStl, edge check, signed volume (test-only helpers)
```

---

### Task 0: Scaffold and process import

**Files:**
- Create: `package.json`, `vite.config.ts`, `tsconfig.json`, `tsconfig.app.json`, `tsconfig.node.json`, `eslint.config.js`, `index.html`, `src/main.tsx`, `src/App.tsx`, `src/index.css`, `LICENSE`, `.gitignore`, `CLAUDE.md`, `.claude/settings.json`, `docs/superpowers/README.md`
- Copy from `/Users/lovos/Documents/Coding/WebApps/festilog/.claude/` (or `Work/Rofox/festilog/.claude/` once moved): agents, hooks, rules, agent-templates, `skills/verify-ui-changes`

**Interfaces:**
- Produces: a repo where `pnpm typecheck`, `pnpm test`, `pnpm build` all pass on an empty app; hooks active in Claude Code sessions.

- [ ] **Step 1: Write package.json**

```json
{
  "name": "relief",
  "private": true,
  "version": "0.1.0",
  "type": "module",
  "packageManager": "pnpm@10.11.1",
  "scripts": {
    "dev": "vite --port 2100",
    "build": "tsc --project tsconfig.app.json --noEmit && vite build",
    "preview": "vite preview --port 2100",
    "typecheck": "tsc --project tsconfig.app.json --noEmit",
    "test": "vitest run",
    "test:watch": "vitest",
    "lint": "eslint ."
  },
  "dependencies": {
    "@react-three/drei": "^10.7.7",
    "@react-three/fiber": "^9.5.0",
    "react": "^19.2.3",
    "react-dom": "^19.2.3",
    "three": "^0.182.0",
    "zustand": "^5.0.11"
  },
  "devDependencies": {
    "@eslint/js": "^9.39.0",
    "@tailwindcss/vite": "^4.1.0",
    "@types/react": "^19.2.0",
    "@types/react-dom": "^19.2.0",
    "@types/three": "^0.182.0",
    "@vitejs/plugin-react": "^5.1.0",
    "eslint": "^9.39.0",
    "eslint-plugin-react-hooks": "^7.0.0",
    "eslint-plugin-react-refresh": "^0.4.24",
    "globals": "^16.5.0",
    "tailwindcss": "^4.1.0",
    "typescript": "^5.9.0",
    "typescript-eslint": "^8.46.0",
    "vite": "^7.2.0",
    "vitest": "^4.0.18"
  }
}
```

Run `pnpm install`. If a version above no longer resolves, take the latest matching major and note it in the commit message — do not downgrade a major.

- [ ] **Step 2: Write the Vite, TS and ESLint config**

`vite.config.ts`:
```ts
import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  worker: { format: 'es' },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'test/**/*.test.ts'],
    coverage: { include: ['src/core/**'], thresholds: { lines: 90 } },
  },
})
```

`tsconfig.json`:
```json
{ "files": [], "references": [{ "path": "./tsconfig.app.json" }, { "path": "./tsconfig.node.json" }] }
```

`tsconfig.app.json`:
```json
{
  "compilerOptions": {
    "target": "ES2022",
    "lib": ["ES2022", "DOM", "DOM.Iterable", "WebWorker"],
    "module": "ESNext",
    "moduleResolution": "bundler",
    "jsx": "react-jsx",
    "strict": true,
    "noUnusedLocals": true,
    "noUnusedParameters": true,
    "noUncheckedIndexedAccess": true,
    "noEmit": true,
    "skipLibCheck": true,
    "types": ["vite/client"]
  },
  "include": ["src", "test"]
}
```

`tsconfig.node.json`:
```json
{
  "compilerOptions": { "target": "ES2022", "module": "ESNext", "moduleResolution": "bundler", "strict": true, "noEmit": true, "skipLibCheck": true, "types": ["node"] },
  "include": ["vite.config.ts"]
}
```

`eslint.config.js`:
```js
import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import tseslint from 'typescript-eslint'

export default tseslint.config(
  { ignores: ['dist', 'coverage'] },
  {
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    files: ['**/*.{ts,tsx}'],
    languageOptions: { ecmaVersion: 2022, globals: globals.browser },
    plugins: { 'react-hooks': reactHooks, 'react-refresh': reactRefresh },
    rules: { ...reactHooks.configs.recommended.rules, 'react-refresh/only-export-components': ['warn', { allowConstantExport: true }] },
  },
)
```

`index.html`:
```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Relief — 3D-printable terrain from any map</title>
  </head>
  <body class="bg-neutral-950 text-neutral-200">
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
```

`src/index.css`:
```css
@import "tailwindcss";
html, body, #root { height: 100%; margin: 0; }
```

`src/main.tsx`:
```tsx
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
```

`src/App.tsx` (placeholder, replaced in Task 8):
```tsx
export default function App() {
  return <main className="h-full grid place-items-center text-neutral-500">relief</main>
}
```

`.gitignore`:
```
node_modules
dist
coverage
.playwright-mcp
.superpowers
*.tsbuildinfo
```

`LICENSE`: the MIT text with `Copyright (c) 2026 Laurens Vos`.

- [ ] **Step 3: Verify the empty app builds and tests run**

Run: `pnpm typecheck && pnpm build && pnpm test`
Expected: typecheck clean; `dist/` produced; vitest reports "No test files found" and exits 0 (add `passWithNoTests: true` under `test` in `vite.config.ts` if it exits 1).

- [ ] **Step 4: Import the festilog process files**

```bash
F=/Users/lovos/Documents/Coding/WebApps/festilog/.claude
[ -d "$F" ] || F=/Users/lovos/Documents/Coding/Work/Rofox/festilog/.claude
mkdir -p .claude/agents .claude/hooks .claude/rules .claude/agent-templates .claude/skills docs/superpowers/{specs,plans,handoffs}
for a in implementer tdd-test-writer code-reviewer adversarial-reviewer architect spec-verifier \
         spec-conformance-checker architecture-verifier boilerplate-checker react-ui-engineer \
         typescript-expert security-auditor docs-updater; do cp "$F/agents/$a.md" .claude/agents/; done
for h in block-bash-redundancies block-secrets require-agent-model post-edit-checks \
         post-edit-library-advisory pre-commit-checks pre-commit-review-recommend \
         large-batch-warning session-summary; do cp "$F/hooks/$h.sh" .claude/hooks/; done
cp "$F/hooks/session-start" .claude/hooks/ && cp "$F/hooks/run-hook.cmd" .claude/hooks/ && cp "$F/hooks/hooks.json" .claude/hooks/
cp "$F/rules/testing.md" "$F/rules/frontend.md" .claude/rules/
cp "$F/agent-templates/"*.md .claude/agent-templates/
cp -R "$F/skills/verify-ui-changes" .claude/skills/
chmod +x .claude/hooks/*.sh
# de-festilog: supabase MCP tools out of the two agents that list them
sed -i '' 's/, mcp__supabase-festilog__[a-z_]*//g' .claude/agents/spec-verifier.md .claude/agents/security-auditor.md
# model message: this repo routes opus/fable only
sed -i '' 's|Use "haiku" for single-file, "sonnet" for multi-file (default), "opus" only for architecture. See CLAUDE.md §5.|Use "opus" for every edit/test/review, "fable" for architect and spec-verifier. See CLAUDE.md §5.|' .claude/hooks/require-agent-model.sh
grep -rl -i "festilog\|supabase\|festival\|ledger" .claude/agents .claude/rules .claude/skills || echo "clean"
```

Every file the last `grep` still lists gets edited by hand: replace the festilog example with a relief one (a `core/` function, a raster, an STL) or delete the sentence. The agents' roles and review rules stay word for word.

- [ ] **Step 5: Write `.claude/settings.json`**

```json
{
  "$schema": "https://json.schemastore.org/claude-code-settings.json",
  "permissions": {
    "allow": ["mcp__playwright__*", "mcp__context7__*", "mcp__github__*"]
  },
  "hooks": {
    "PreToolUse": [
      { "matcher": "Write|Edit", "hooks": [{ "type": "command", "command": "\"$CLAUDE_PROJECT_DIR\"/.claude/hooks/block-secrets.sh" }] },
      { "matcher": "Agent|Task", "hooks": [{ "type": "command", "command": "\"$CLAUDE_PROJECT_DIR\"/.claude/hooks/require-agent-model.sh" }] },
      { "matcher": "Bash", "hooks": [
        { "type": "command", "command": "\"$CLAUDE_PROJECT_DIR\"/.claude/hooks/block-bash-redundancies.sh" },
        { "type": "command", "command": "\"$CLAUDE_PROJECT_DIR\"/.claude/hooks/large-batch-warning.sh" },
        { "type": "command", "command": "\"$CLAUDE_PROJECT_DIR\"/.claude/hooks/pre-commit-checks.sh" }
      ] }
    ],
    "PostToolUse": [
      { "matcher": "Write|Edit", "hooks": [
        { "type": "command", "command": "\"$CLAUDE_PROJECT_DIR\"/.claude/hooks/post-edit-checks.sh" },
        { "type": "command", "command": "\"$CLAUDE_PROJECT_DIR\"/.claude/hooks/post-edit-library-advisory.sh" }
      ] }
    ],
    "Stop": [ { "matcher": "*", "hooks": [{ "type": "command", "command": "\"$CLAUDE_PROJECT_DIR\"/.claude/hooks/session-summary.sh" }] } ]
  }
}
```

- [ ] **Step 6: Write `CLAUDE.md`**

Port festilog §1 (caveman lite + banned openers), §2 (tool discipline table, minus the Supabase row), §5 (model routing: fable investigates, opus codes, sonnet/haiku unused, `model:` mandatory), §6 (subagent scoping: ≤3 files, exact paths, verification step, read budget), §8 (plan injection for implementers only — reviewers get the diff and nothing else), §12 (TaskCreate for >3 steps), §14 (spec-driven loop, no-mocks test discipline, review-driven commits, Context7 before three/R3F/drei/zustand/Vite/Vitest/Playwright/Leaflet APIs). Add a §4 project map:

```
## 4. Project map
docs/spec.md                  product truth — WHAT and WHY
docs/superpowers/plans/       HOW, per feature; executors read spec + plan
src/core/                     pure TypeScript, no browser/React/three imports (test-enforced)
src/worker/                   handle.ts is pure; relief.worker.ts is the postMessage shell
src/store/                    zustand; settings.ts mirrors the URL, terrain.ts owns fetch + geometry
src/scene/                    React Three Fiber; reads stores, never touches the worker
src/ui/                       panel, toolbar, overlay
test/                         cross-cutting tests and STL test helpers
pnpm dev → http://localhost:2100 · pnpm test · pnpm typecheck · pnpm build
```

`docs/superpowers/README.md`: copy festilog's, replace the authority list with `docs/spec.md` → root `CLAUDE.md` → `.claude/rules/*` → current source/tests.

- [ ] **Step 7: Verify hooks fire and commit**

Run: `echo '{"tool_name":"Bash","tool_input":{"command":"grep foo bar"}}' | .claude/hooks/block-bash-redundancies.sh; echo "exit $?"`
Expected: non-zero exit with a message pointing to the Grep tool.

Run: `echo '{"tool_name":"Agent","tool_input":{"prompt":"x"}}' | .claude/hooks/require-agent-model.sh; echo "exit $?"`
Expected: exit 1, message mentions opus/fable.

```bash
git add -A
git commit -m "chore: Vite scaffold, festilog engineering process, MIT licence

Agents, hooks, rules, templates and CLAUDE.md sections ported from festilog
with Supabase/ledger/festival specifics removed. pnpm, vitest, Tailwind v4."
```

---

### Task 1: Shared types, purity guard, Terrarium decode

**Files:**
- Create: `src/core/types.ts`, `src/core/terrain.ts`, `src/core/terrain.test.ts`, `test/purity.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export type Region = { lat: number; lon: number; sizeKm: number; rotationDeg: number }
  export type Raster = { data: Float32Array; width: number; height: number }   // row 0 = north
  export type Mosaic = Raster & { x0: number; y0: number; z: number }           // x0,y0 = integer tile origin
  export type ReliefParams = { stepM: number; plateMM: number; baseMM: number; cellMM: number; smoothSigma: number }
  export type ReliefGeometry = { positions: Float32Array; indices: Uint32Array; uvs: Float32Array; plateauCount: number; hMin: number; hMax: number }
  export function decodeTerrarium(rgba: Uint8ClampedArray, width: number, height: number): Float32Array
  ```

- [ ] **Step 1: Write `src/core/types.ts`**

```ts
/** Square region on the globe; sizeKm is the side length. */
export type Region = { lat: number; lon: number; sizeKm: number; rotationDeg: number }

/** Row-major float grid, row 0 at the north edge. Values in metres. */
export type Raster = { data: Float32Array; width: number; height: number }

/** A raster stitched from web-mercator tiles; (x0, y0) is the top-left tile at zoom z. */
export type Mosaic = Raster & { x0: number; y0: number; z: number }

export type ReliefParams = {
  stepM: number       // elevation per plateau
  plateMM: number     // printed height per plateau
  baseMM: number      // solid base under plateau 0
  cellMM: number      // printed size of one grid cell
  smoothSigma: number // gaussian sigma in cells; 0 disables
}

/** Non-indexed-style buffers: every face has its own vertices (flat shading, easy watertight checks). */
export type ReliefGeometry = {
  positions: Float32Array  // xyz per vertex, mm; X east, Y up, Z south
  indices: Uint32Array     // 3 per triangle, outward-facing CCW
  uvs: Float32Array        // 2 per vertex; top faces map onto the region, walls are 0,0
  plateauCount: number
  hMin: number
  hMax: number
}
```

- [ ] **Step 2: Write the failing purity test**

`test/purity.test.ts`:
```ts
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const ROOT = join(__dirname, '..', 'src', 'core')
const BANNED = [/from ['"]react/, /from ['"]three/, /from ['"]zustand/, /from ['"]leaflet/, /\bwindow\b/, /\bdocument\b/]

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name)
    return statSync(p).isDirectory() ? walk(p) : p.endsWith('.ts') && !p.endsWith('.test.ts') ? [p] : []
  })
}

describe('src/core stays pure', () => {
  it('imports no UI, 3D or browser globals', () => {
    const offenders = walk(ROOT).flatMap((file) => {
      const src = readFileSync(file, 'utf8')
      return BANNED.filter((re) => re.test(src)).map((re) => `${file}: ${re}`)
    })
    expect(offenders).toEqual([])
  })
})
```

Run: `pnpm test test/purity.test.ts`
Expected: PASS (nothing in core yet) — this test is a guard, it passes now and fails the moment someone imports three into core.

- [ ] **Step 3: Write the failing decode test**

`src/core/terrain.test.ts`:
```ts
import { describe, expect, it } from 'vitest'
import { decodeTerrarium } from './terrain'

function pixels(...px: [number, number, number][]): Uint8ClampedArray {
  const out = new Uint8ClampedArray(px.length * 4)
  px.forEach(([r, g, b], i) => { out[i * 4] = r; out[i * 4 + 1] = g; out[i * 4 + 2] = b; out[i * 4 + 3] = 255 })
  return out
}

describe('decodeTerrarium', () => {
  it('decodes h = R*256 + G + B/256 - 32768', () => {
    const h = decodeTerrarium(pixels([0, 0, 0], [128, 0, 0], [128, 1, 0], [128, 0, 128], [129, 44, 64]), 5, 1)
    expect(Array.from(h)).toEqual([-32768, 0, 1, 0.5, 300.25])
  })
  it('keeps row-major order and size', () => {
    const h = decodeTerrarium(pixels([128, 0, 0], [128, 1, 0], [128, 2, 0], [128, 3, 0]), 2, 2)
    expect(h.length).toBe(4)
    expect(h[3]).toBe(3)
  })
})
```

Run: `pnpm test src/core/terrain.test.ts`
Expected: FAIL — cannot find module './terrain'.

- [ ] **Step 4: Implement `src/core/terrain.ts`**

```ts
/** Terrarium PNG encoding (Mapzen/AWS): h = R*256 + G + B/256 − 32768, metres. */
export function decodeTerrarium(rgba: Uint8ClampedArray, width: number, height: number): Float32Array {
  const out = new Float32Array(width * height)
  for (let i = 0; i < out.length; i++) {
    const o = i * 4
    out[i] = rgba[o]! * 256 + rgba[o + 1]! + rgba[o + 2]! / 256 - 32768
  }
  return out
}
```

- [ ] **Step 5: Run tests**

Run: `pnpm test`
Expected: 3 tests pass (purity + 2 decode).

- [ ] **Step 6: Commit**

```bash
git add src/core/types.ts src/core/terrain.ts src/core/terrain.test.ts test/purity.test.ts
git commit -m "feat(core): shared types, Terrarium decode, purity guard for src/core"
```

---

### Task 2: Geo maths — tiles, zoom, region coverage

**Files:**
- Create: `src/core/geo.ts`, `src/core/geo.test.ts`

**Interfaces:**
- Consumes: `Region` from `./types`
- Produces:
  ```ts
  export function lonLatToTile(lon: number, lat: number, z: number): { x: number; y: number }   // fractional tile coords
  export function tileToLonLat(x: number, y: number, z: number): { lon: number; lat: number }
  export function metersPerPixel(lat: number, z: number): number
  export function chooseZoom(lat: number, maxMetersPerPixel?: number, zMax?: number): number
  export function metersToLonLat(lat: number, lon: number, eastM: number, northM: number): { lon: number; lat: number }
  export function regionTiles(region: Region, z: number): { x0: number; y0: number; x1: number; y1: number }  // inclusive tile range
  ```

- [ ] **Step 1: Write the failing tests**

`src/core/geo.test.ts`:
```ts
import { describe, expect, it } from 'vitest'
import { chooseZoom, lonLatToTile, metersPerPixel, metersToLonLat, regionTiles, tileToLonLat } from './geo'

const LEUVEN = { lat: 50.883073, lon: 4.70106, sizeKm: 8, rotationDeg: 0 }

describe('web-mercator tile maths', () => {
  it('maps the origin and the edges of the world', () => {
    expect(lonLatToTile(0, 0, 0)).toEqual({ x: 0.5, y: 0.5 })
    expect(lonLatToTile(-180, 0, 1).x).toBeCloseTo(0, 9)
    expect(lonLatToTile(180, 0, 1).x).toBeCloseTo(2, 9)
    expect(lonLatToTile(0, 85.0511287798, 3).y).toBeCloseTo(0, 6)
  })
  it('round-trips', () => {
    const t = lonLatToTile(LEUVEN.lon, LEUVEN.lat, 12)
    const back = tileToLonLat(t.x, t.y, 12)
    expect(back.lon).toBeCloseTo(LEUVEN.lon, 9)
    expect(back.lat).toBeCloseTo(LEUVEN.lat, 9)
  })
  it('scales metres per pixel with latitude and zoom', () => {
    expect(metersPerPixel(0, 0)).toBeCloseTo(156543.03, 1)
    expect(metersPerPixel(60, 0)).toBeCloseTo(156543.03 / 2, 0)
    expect(metersPerPixel(0, 1)).toBeCloseTo(156543.03 / 2, 1)
  })
  it('chooses the smallest zoom at or under 30 m/px, capped at 14', () => {
    expect(chooseZoom(LEUVEN.lat)).toBe(12)      // z12 ≈ 24 m at 50.9°; z11 ≈ 48 m
    expect(chooseZoom(0)).toBe(13)               // z12 = 38 m at the equator, z13 = 19 m
    expect(chooseZoom(89, 0.001)).toBe(14)       // impossible target hits the cap
  })
  it('offsets in metres', () => {
    const p = metersToLonLat(LEUVEN.lat, LEUVEN.lon, 1000, 0)
    expect(p.lat).toBeCloseTo(LEUVEN.lat, 9)
    expect((p.lon - LEUVEN.lon) * 111320 * Math.cos((LEUVEN.lat * Math.PI) / 180)).toBeCloseTo(1000, 3)
    const q = metersToLonLat(LEUVEN.lat, LEUVEN.lon, 0, -1000)
    expect((q.lat - LEUVEN.lat) * 111320).toBeCloseTo(-1000, 3)
  })
  it('covers an 8 km square at z12 with a small tile range', () => {
    const r = regionTiles(LEUVEN, 12)
    expect(r.x1 - r.x0 + 1).toBeGreaterThanOrEqual(2)
    expect(r.x1 - r.x0 + 1).toBeLessThanOrEqual(4)
    expect(r.y1 - r.y0 + 1).toBeGreaterThanOrEqual(2)
    expect(r.y1 - r.y0 + 1).toBeLessThanOrEqual(4)
    const centre = lonLatToTile(LEUVEN.lon, LEUVEN.lat, 12)
    expect(centre.x).toBeGreaterThanOrEqual(r.x0)
    expect(centre.x).toBeLessThan(r.x1 + 1)
  })
  it('rotation widens the covered range, never narrows it', () => {
    const a = regionTiles(LEUVEN, 12)
    const b = regionTiles({ ...LEUVEN, rotationDeg: 45 }, 12)
    expect(b.x1 - b.x0).toBeGreaterThanOrEqual(a.x1 - a.x0)
  })
})
```

Run: `pnpm test src/core/geo.test.ts`
Expected: FAIL — cannot find module './geo'.

- [ ] **Step 2: Implement `src/core/geo.ts`**

```ts
import type { Region } from './types'

const EARTH_CIRCUMFERENCE = 40075016.686
const METERS_PER_DEG_LAT = 111320
const rad = (deg: number) => (deg * Math.PI) / 180
const deg = (r: number) => (r * 180) / Math.PI

export function lonLatToTile(lon: number, lat: number, z: number): { x: number; y: number } {
  const n = 2 ** z
  const x = ((lon + 180) / 360) * n
  const phi = rad(lat)
  const y = ((1 - Math.log(Math.tan(phi) + 1 / Math.cos(phi)) / Math.PI) / 2) * n
  return { x, y }
}

export function tileToLonLat(x: number, y: number, z: number): { lon: number; lat: number } {
  const n = 2 ** z
  const lon = (x / n) * 360 - 180
  const lat = deg(Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))))
  return { lon, lat }
}

export function metersPerPixel(lat: number, z: number): number {
  return (EARTH_CIRCUMFERENCE * Math.cos(rad(lat))) / (256 * 2 ** z)
}

/** Smallest zoom whose ground resolution at this latitude is at or under the target. */
export function chooseZoom(lat: number, maxMetersPerPixel = 30, zMax = 14): number {
  for (let z = 0; z <= zMax; z++) if (metersPerPixel(lat, z) <= maxMetersPerPixel) return z
  return zMax
}

/** Local equirectangular offset; accurate to well under a metre for ≤ 25 km regions. */
export function metersToLonLat(lat: number, lon: number, eastM: number, northM: number): { lon: number; lat: number } {
  return {
    lat: lat + northM / METERS_PER_DEG_LAT,
    lon: lon + eastM / (METERS_PER_DEG_LAT * Math.cos(rad(lat))),
  }
}

/** Inclusive tile range covering the rotated square's bounding box. */
export function regionTiles(region: Region, z: number): { x0: number; y0: number; x1: number; y1: number } {
  const half = (region.sizeKm * 1000) / 2
  const theta = rad(region.rotationDeg)
  const corners = [[-half, -half], [half, -half], [half, half], [-half, half]].map(([e, n]) => {
    const east = e! * Math.cos(theta) - n! * Math.sin(theta)
    const north = e! * Math.sin(theta) + n! * Math.cos(theta)
    const p = metersToLonLat(region.lat, region.lon, east, north)
    return lonLatToTile(p.lon, p.lat, z)
  })
  const xs = corners.map((c) => c.x)
  const ys = corners.map((c) => c.y)
  return {
    x0: Math.floor(Math.min(...xs)), y0: Math.floor(Math.min(...ys)),
    x1: Math.floor(Math.max(...xs)), y1: Math.floor(Math.max(...ys)),
  }
}
```

- [ ] **Step 3: Run tests, then commit**

Run: `pnpm test src/core/geo.test.ts`
Expected: 7 tests pass.

```bash
git add src/core/geo.ts src/core/geo.test.ts
git commit -m "feat(core): web-mercator tile maths, zoom choice, region tile coverage"
```

---

### Task 3: Mosaic assembly and resampling to the print grid

**Files:**
- Create: `src/core/mosaic.ts`, `src/core/mosaic.test.ts`, `src/core/resample.ts`, `src/core/resample.test.ts`

**Interfaces:**
- Consumes: `Raster`, `Mosaic`, `Region` from `./types`; `lonLatToTile`, `metersToLonLat` from `./geo`
- Produces:
  ```ts
  export function assembleMosaic(tiles: Map<string, Float32Array>, range: { x0: number; y0: number; x1: number; y1: number }, z: number, tileSize?: number): { mosaic: Mosaic; missing: number }
  export function sampleBilinear(r: Raster, px: number, py: number): number     // pixel coords, clamped
  export function resampleRegion(mosaic: Mosaic, region: Region, n: number): Raster   // n × n, row 0 north
  ```
  Tile map keys are `${x}/${y}`; a missing key fills that tile with 0 and counts in `missing`.

- [ ] **Step 1: Write the failing mosaic tests**

`src/core/mosaic.test.ts`:
```ts
import { describe, expect, it } from 'vitest'
import { assembleMosaic, sampleBilinear } from './mosaic'

const tile = (v: number, size = 2) => new Float32Array(size * size).fill(v)

describe('assembleMosaic', () => {
  it('stitches tiles row-major and fills missing tiles with 0', () => {
    const tiles = new Map([['10/20', tile(1)], ['11/20', tile(2)], ['10/21', tile(3)]])
    const { mosaic, missing } = assembleMosaic(tiles, { x0: 10, y0: 20, x1: 11, y1: 21 }, 12, 2)
    expect(missing).toBe(1)
    expect(mosaic.width).toBe(4)
    expect(mosaic.height).toBe(4)
    expect(Array.from(mosaic.data)).toEqual([1, 1, 2, 2, 1, 1, 2, 2, 3, 3, 0, 0, 3, 3, 0, 0])
    expect(mosaic).toMatchObject({ x0: 10, y0: 20, z: 12 })
  })
})

describe('sampleBilinear', () => {
  const r = { data: new Float32Array([0, 10, 20, 30]), width: 2, height: 2 }
  it('returns exact values at pixel centres', () => {
    expect(sampleBilinear(r, 0, 0)).toBe(0)
    expect(sampleBilinear(r, 1, 1)).toBe(30)
  })
  it('interpolates between pixels', () => {
    expect(sampleBilinear(r, 0.5, 0)).toBe(5)
    expect(sampleBilinear(r, 0.5, 0.5)).toBe(15)
  })
  it('clamps outside the raster', () => {
    expect(sampleBilinear(r, -3, -3)).toBe(0)
    expect(sampleBilinear(r, 9, 9)).toBe(30)
  })
})
```

- [ ] **Step 2: Implement `src/core/mosaic.ts`**

```ts
import type { Mosaic, Raster } from './types'

export function assembleMosaic(
  tiles: Map<string, Float32Array>,
  range: { x0: number; y0: number; x1: number; y1: number },
  z: number,
  tileSize = 256,
): { mosaic: Mosaic; missing: number } {
  const cols = range.x1 - range.x0 + 1
  const rows = range.y1 - range.y0 + 1
  const width = cols * tileSize
  const height = rows * tileSize
  const data = new Float32Array(width * height)
  let missing = 0
  for (let ty = 0; ty < rows; ty++) {
    for (let tx = 0; tx < cols; tx++) {
      const t = tiles.get(`${range.x0 + tx}/${range.y0 + ty}`)
      if (!t) { missing++; continue }
      for (let y = 0; y < tileSize; y++) {
        data.set(t.subarray(y * tileSize, (y + 1) * tileSize), (ty * tileSize + y) * width + tx * tileSize)
      }
    }
  }
  return { mosaic: { data, width, height, x0: range.x0, y0: range.y0, z }, missing }
}

export function sampleBilinear(r: Raster, px: number, py: number): number {
  const x = Math.min(Math.max(px, 0), r.width - 1)
  const y = Math.min(Math.max(py, 0), r.height - 1)
  const x0 = Math.floor(x), y0 = Math.floor(y)
  const x1 = Math.min(x0 + 1, r.width - 1), y1 = Math.min(y0 + 1, r.height - 1)
  const fx = x - x0, fy = y - y0
  const at = (i: number, j: number) => r.data[j * r.width + i]!
  const top = at(x0, y0) * (1 - fx) + at(x1, y0) * fx
  const bottom = at(x0, y1) * (1 - fx) + at(x1, y1) * fx
  return top * (1 - fy) + bottom * fy
}
```

Run: `pnpm test src/core/mosaic.test.ts` — Expected: 4 pass.

- [ ] **Step 3: Write the failing resample tests**

`src/core/resample.test.ts`:
```ts
import { describe, expect, it } from 'vitest'
import { lonLatToTile } from './geo'
import { resampleRegion } from './resample'
import type { Mosaic } from './types'

/** A mosaic whose value equals its pixel x coordinate: a pure east-west ramp. */
function rampMosaic(x0: number, y0: number, z: number, size = 64): Mosaic {
  const data = new Float32Array(size * size)
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) data[y * size + x] = x
  return { data, width: size, height: size, x0, y0, z }
}

const LAT = 50.883073, LON = 4.70106, Z = 12
const centre = lonLatToTile(LON, LAT, Z)
// Origin one tile north-west of the centre tile so the whole region sits inside the mosaic.
const mosaic = rampMosaic(Math.floor(centre.x) - 1, Math.floor(centre.y) - 1, Z, 1024)

describe('resampleRegion', () => {
  it('produces an n×n raster', () => {
    const r = resampleRegion(mosaic, { lat: LAT, lon: LON, sizeKm: 2, rotationDeg: 0 }, 8)
    expect(r.width).toBe(8)
    expect(r.height).toBe(8)
    expect(r.data.length).toBe(64)
  })
  it('an east-west ramp stays a ramp along columns, flat along rows', () => {
    const r = resampleRegion(mosaic, { lat: LAT, lon: LON, sizeKm: 2, rotationDeg: 0 }, 8)
    expect(r.data[1]! - r.data[0]!).toBeGreaterThan(0)
    expect(Math.abs(r.data[8]! - r.data[0]!)).toBeLessThan(1e-6)
  })
  it('rotating 90° turns the ramp north-south', () => {
    const r = resampleRegion(mosaic, { lat: LAT, lon: LON, sizeKm: 2, rotationDeg: 90 }, 8)
    expect(Math.abs(r.data[1]! - r.data[0]!)).toBeLessThan(1e-6)
    expect(Math.abs(r.data[8]! - r.data[0]!)).toBeGreaterThan(0)
  })
  it('the centre cell sits on the region centre', () => {
    const r = resampleRegion(mosaic, { lat: LAT, lon: LON, sizeKm: 2, rotationDeg: 0 }, 9)
    const px = (centre.x - mosaic.x0) * 256 - 0.5   // pixel centres sit at +0.5
    expect(r.data[4 * 9 + 4]).toBeCloseTo(px, 1)
  })
})
```

- [ ] **Step 4: Implement `src/core/resample.ts`**

```ts
import { lonLatToTile, metersToLonLat } from './geo'
import { sampleBilinear } from './mosaic'
import type { Mosaic, Raster, Region } from './types'

/**
 * Resample the mosaic onto an n×n grid covering the (rotated) region.
 * Cell (i, j) samples the point sizeM·((j+½)/n − ½) east, sizeM·(½ − (i+½)/n) north
 * of the centre, rotated by rotationDeg (counter-clockwise, seen from above).
 */
export function resampleRegion(mosaic: Mosaic, region: Region, n: number): Raster {
  const data = new Float32Array(n * n)
  const sizeM = region.sizeKm * 1000
  const theta = (region.rotationDeg * Math.PI) / 180
  const cos = Math.cos(theta), sin = Math.sin(theta)
  for (let i = 0; i < n; i++) {
    const north = sizeM * (0.5 - (i + 0.5) / n)
    for (let j = 0; j < n; j++) {
      const east = sizeM * ((j + 0.5) / n - 0.5)
      const e = east * cos - north * sin
      const nn = east * sin + north * cos
      const p = metersToLonLat(region.lat, region.lon, e, nn)
      const t = lonLatToTile(p.lon, p.lat, mosaic.z)
      const px = (t.x - mosaic.x0) * 256 - 0.5
      const py = (t.y - mosaic.y0) * 256 - 0.5
      data[i * n + j] = sampleBilinear(mosaic, px, py)
    }
  }
  return { data, width: n, height: n }
}
```

The `256` is the Terrarium tile size; `assembleMosaic` uses the same default.

- [ ] **Step 5: Run tests, commit**

Run: `pnpm test src/core/resample.test.ts src/core/mosaic.test.ts`
Expected: 8 pass.

```bash
git add src/core/mosaic.ts src/core/mosaic.test.ts src/core/resample.ts src/core/resample.test.ts
git commit -m "feat(core): tile mosaic assembly and rotated resampling to the print grid"
```

---

### Task 4: Smoothing and the column relief

**Files:**
- Create: `src/core/smooth.ts`, `src/core/smooth.test.ts`, `src/core/relief.ts`, `src/core/relief.test.ts`, `test/stl-utils.ts`

**Interfaces:**
- Consumes: `Raster`, `ReliefParams`, `ReliefGeometry` from `./types`
- Produces:
  ```ts
  export function gaussianBlur(r: Raster, sigma: number): Raster
  export function quantise(r: Raster, stepM: number): { plateaus: Uint16Array; hMin: number; hMax: number; plateauCount: number }
  export function buildRelief(r: Raster, params: ReliefParams): ReliefGeometry
  // test/stl-utils.ts (tests only)
  export function signedVolume(positions: Float32Array, indices: Uint32Array): number
  export function isWatertight(positions: Float32Array, indices: Uint32Array): boolean
  export function triangleCount(g: { indices: Uint32Array }): number
  ```

- [ ] **Step 1: Write the test helpers `test/stl-utils.ts`**

```ts
/** Test-only geometry checks. Positions are unshared per face, so edges are matched by rounded coordinates. */
export function triangleCount(g: { indices: Uint32Array }): number {
  return g.indices.length / 3
}

export function signedVolume(positions: Float32Array, indices: Uint32Array): number {
  let v = 0
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [indices[t]! * 3, indices[t + 1]! * 3, indices[t + 2]! * 3]
    const ax = positions[a]!, ay = positions[a + 1]!, az = positions[a + 2]!
    const bx = positions[b]!, by = positions[b + 1]!, bz = positions[b + 2]!
    const cx = positions[c]!, cy = positions[c + 1]!, cz = positions[c + 2]!
    v += ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx)
  }
  return v / 6
}

/** Every edge must appear exactly twice, once in each direction. */
export function isWatertight(positions: Float32Array, indices: Uint32Array): boolean {
  const key = (i: number) => `${positions[i * 3]!.toFixed(4)},${positions[i * 3 + 1]!.toFixed(4)},${positions[i * 3 + 2]!.toFixed(4)}`
  const edges = new Map<string, number>()
  for (let t = 0; t < indices.length; t += 3) {
    const k = [key(indices[t]!), key(indices[t + 1]!), key(indices[t + 2]!)]
    for (let e = 0; e < 3; e++) {
      const d = `${k[e]}|${k[(e + 1) % 3]}`
      edges.set(d, (edges.get(d) ?? 0) + 1)
    }
  }
  for (const [d, n] of edges) {
    if (n !== 1) return false
    const [p, q] = d.split('|')
    if (edges.get(`${q}|${p}`) !== 1) return false
  }
  return true
}
```

- [ ] **Step 2: Write the failing smoothing tests**

`src/core/smooth.test.ts`:
```ts
import { describe, expect, it } from 'vitest'
import { gaussianBlur } from './smooth'

const raster = (w: number, h: number, f: (x: number, y: number) => number) => {
  const data = new Float32Array(w * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data[y * w + x] = f(x, y)
  return { data, width: w, height: h }
}

describe('gaussianBlur', () => {
  it('leaves a constant field unchanged', () => {
    const r = gaussianBlur(raster(9, 9, () => 42), 1.5)
    r.data.forEach((v) => expect(v).toBeCloseTo(42, 6))
  })
  it('sigma 0 returns an identical copy', () => {
    const src = raster(5, 5, (x, y) => x * y)
    const r = gaussianBlur(src, 0)
    expect(Array.from(r.data)).toEqual(Array.from(src.data))
    expect(r.data).not.toBe(src.data)
  })
  it('flattens a single spike and preserves its mass', () => {
    const src = raster(21, 21, (x, y) => (x === 10 && y === 10 ? 100 : 0))
    const r = gaussianBlur(src, 2)
    expect(r.data[10 * 21 + 10]!).toBeLessThan(10)
    const sum = r.data.reduce((a, b) => a + b, 0)
    expect(sum).toBeCloseTo(100, 0)
  })
})
```

- [ ] **Step 3: Implement `src/core/smooth.ts`**

```ts
import type { Raster } from './types'

/** Separable Gaussian blur, edges clamped. sigma in cells; 0 copies. */
export function gaussianBlur(r: Raster, sigma: number): Raster {
  if (sigma <= 0) return { data: new Float32Array(r.data), width: r.width, height: r.height }
  const radius = Math.ceil(sigma * 3)
  const kernel = new Float32Array(radius * 2 + 1)
  let sum = 0
  for (let k = -radius; k <= radius; k++) { kernel[k + radius] = Math.exp(-(k * k) / (2 * sigma * sigma)); sum += kernel[k + radius]! }
  for (let k = 0; k < kernel.length; k++) kernel[k]! /= sum

  const { width, height } = r
  const tmp = new Float32Array(width * height)
  const out = new Float32Array(width * height)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    let acc = 0
    for (let k = -radius; k <= radius; k++) acc += kernel[k + radius]! * r.data[y * width + Math.min(Math.max(x + k, 0), width - 1)]!
    tmp[y * width + x] = acc
  }
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    let acc = 0
    for (let k = -radius; k <= radius; k++) acc += kernel[k + radius]! * tmp[Math.min(Math.max(y + k, 0), height - 1) * width + x]!
    out[y * width + x] = acc
  }
  return { data: out, width, height }
}
```

Run: `pnpm test src/core/smooth.test.ts` — Expected: 3 pass.

- [ ] **Step 4: Write the failing relief tests**

`src/core/relief.test.ts`:
```ts
import { describe, expect, it } from 'vitest'
import { isWatertight, signedVolume, triangleCount } from '../../test/stl-utils'
import { buildRelief, quantise } from './relief'
import type { Raster, ReliefParams } from './types'

const raster = (w: number, h: number, f: (x: number, y: number) => number): Raster => {
  const data = new Float32Array(w * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data[y * w + x] = f(x, y)
  return { data, width: w, height: h }
}
const P: ReliefParams = { stepM: 10, plateMM: 5, baseMM: 3, cellMM: 1, smoothSigma: 0 }

describe('quantise', () => {
  it('assigns floor((h - hMin) / step) and counts plateaus', () => {
    const q = quantise(raster(4, 1, (x) => x * 10), 10)
    expect(Array.from(q.plateaus)).toEqual([0, 1, 2, 3])
    expect(q).toMatchObject({ hMin: 0, hMax: 30, plateauCount: 4 })
  })
})

describe('buildRelief (columns)', () => {
  it('a flat 2×2 raster is one closed box: 12 triangles, base+plate high', () => {
    const g = buildRelief(raster(2, 2, () => 100), P)
    expect(g.plateauCount).toBe(1)
    expect(triangleCount(g)).toBe(2 * (4 + 4 + 8))   // 4 tops, 4 bottoms, 8 boundary wall segments (2 per side)
    expect(isWatertight(g.positions, g.indices)).toBe(true)
    expect(signedVolume(g.positions, g.indices)).toBeCloseTo(2 * 2 * (P.baseMM + 0), 6)
  })
  it('a two-level step adds one inner wall and the right volume', () => {
    const g = buildRelief(raster(2, 1, (x) => x * 10), P)   // plateaus 0 and 1
    expect(g.plateauCount).toBe(2)
    expect(isWatertight(g.positions, g.indices)).toBe(true)
    const expected = 1 * 1 * P.baseMM + 1 * 1 * (P.baseMM + P.plateMM)
    expect(signedVolume(g.positions, g.indices)).toBeCloseTo(expected, 6)
  })
  it('volume equals the sum of column volumes for a pyramid', () => {
    const size = 9
    const r = raster(size, size, (x, y) => 10 * Math.min(x, y, size - 1 - x, size - 1 - y))
    const g = buildRelief(r, P)
    expect(isWatertight(g.positions, g.indices)).toBe(true)
    let expected = 0
    for (let i = 0; i < size * size; i++) expected += P.cellMM * P.cellMM * (P.baseMM + Math.floor(r.data[i]! / P.stepM) * P.plateMM)
    expect(signedVolume(g.positions, g.indices)).toBeCloseTo(expected, 4)
  })
  it('positions are in millimetres with X east and Z south', () => {
    const g = buildRelief(raster(3, 2, () => 0), { ...P, cellMM: 0.5 })
    let maxX = 0, maxZ = 0
    for (let i = 0; i < g.positions.length; i += 3) { maxX = Math.max(maxX, g.positions[i]!); maxZ = Math.max(maxZ, g.positions[i + 2]!) }
    expect(maxX).toBeCloseTo(1.5, 6)
    expect(maxZ).toBeCloseTo(1.0, 6)
  })
  it('smoothing runs before quantising when sigma > 0', () => {
    const spike = raster(11, 11, (x, y) => (x === 5 && y === 5 ? 200 : 0))
    expect(buildRelief(spike, P).plateauCount).toBe(21)
    expect(buildRelief(spike, { ...P, smoothSigma: 2 }).plateauCount).toBeLessThan(5)
  })
})
```

Run: `pnpm test src/core/relief.test.ts`
Expected: FAIL — cannot find module './relief'.

- [ ] **Step 5: Implement `src/core/relief.ts`**

```ts
import { gaussianBlur } from './smooth'
import type { Raster, ReliefGeometry, ReliefParams } from './types'

export function quantise(r: Raster, stepM: number) {
  let hMin = Infinity, hMax = -Infinity
  for (const v of r.data) { if (v < hMin) hMin = v; if (v > hMax) hMax = v }
  const plateaus = new Uint16Array(r.data.length)
  for (let i = 0; i < r.data.length; i++) plateaus[i] = Math.floor((r.data[i]! - hMin) / stepM)
  return { plateaus, hMin, hMax, plateauCount: Math.floor((hMax - hMin) / stepM) + 1 }
}

/** Growable geometry sink; every quad gets four fresh vertices. */
class Sink {
  pos: number[] = []
  uv: number[] = []
  idx: number[] = []
  /** Push a quad a→b→c→d, flipping if its normal does not point along `want`. */
  quad(a: number[], b: number[], c: number[], d: number[], want: [number, number, number], uvs?: number[][]) {
    const nx = (b[1]! - a[1]!) * (c[2]! - a[2]!) - (b[2]! - a[2]!) * (c[1]! - a[1]!)
    const ny = (b[2]! - a[2]!) * (c[0]! - a[0]!) - (b[0]! - a[0]!) * (c[2]! - a[2]!)
    const nz = (b[0]! - a[0]!) * (c[1]! - a[1]!) - (b[1]! - a[1]!) * (c[0]! - a[0]!)
    const flip = nx * want[0] + ny * want[1] + nz * want[2] < 0
    const order = flip ? [a, d, c, b] : [a, b, c, d]
    const uvo = uvs ? (flip ? [uvs[0]!, uvs[3]!, uvs[2]!, uvs[1]!] : uvs) : [[0, 0], [0, 0], [0, 0], [0, 0]]
    const base = this.pos.length / 3
    for (let k = 0; k < 4; k++) { this.pos.push(...order[k]!); this.uv.push(...uvo[k]!) }
    this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3)
  }
}

/**
 * Every cell becomes a column from y=0 to its plateau top. Faces are emitted per cell and,
 * for walls, per plate level (level 0 = the base plane, level 1 = baseMM, level k+1 =
 * baseMM + k·plateMM). That segmentation is what makes the mesh watertight in the strict
 * sense: a wall next to a taller wall is split at every level the taller one is, so every
 * edge is shared by exactly two faces — no T-junctions. Side walls exist only where a
 * neighbour differs (from the lower level to the higher) and along the outer boundary
 * (from level 0). No two faces share vertices, so the result is flat-shaded.
 */
export function buildRelief(input: Raster, p: ReliefParams): ReliefGeometry {
  const r = p.smoothSigma > 0 ? gaussianBlur(input, p.smoothSigma) : input
  const { plateaus, hMin, hMax, plateauCount } = quantise(r, p.stepM)
  const { width: w, height: h } = r
  const c = p.cellMM
  /** Height of plate level k: 0 → base plane, 1 → top of the base, k → top of plateau k−1. */
  const levelY = (k: number) => (k === 0 ? 0 : p.baseMM + (k - 1) * p.plateMM)
  const level = (i: number, j: number) => plateaus[i * w + j]! + 1
  const s = new Sink()

  /** Wall in the X=x plane between z0..z1, from level a up to level b, one quad per level. */
  const wallX = (x: number, z0: number, z1: number, a: number, b: number, facing: 1 | -1) => {
    for (let k = a; k < b; k++) s.quad([x, levelY(k), z0], [x, levelY(k), z1], [x, levelY(k + 1), z1], [x, levelY(k + 1), z0], [facing, 0, 0])
  }
  /** Wall in the Z=z plane between x0..x1, from level a up to level b, one quad per level. */
  const wallZ = (z: number, x0: number, x1: number, a: number, b: number, facing: 1 | -1) => {
    for (let k = a; k < b; k++) s.quad([x0, levelY(k), z], [x1, levelY(k), z], [x1, levelY(k + 1), z], [x0, levelY(k + 1), z], [0, 0, facing])
  }

  for (let i = 0; i < h; i++) {
    for (let j = 0; j < w; j++) {
      const x0 = j * c, x1 = x0 + c, z0 = i * c, z1 = z0 + c
      const L = level(i, j), y = levelY(L)
      s.quad([x0, y, z0], [x0, y, z1], [x1, y, z1], [x1, y, z0], [0, 1, 0],
        [[j / w, 1 - i / h], [j / w, 1 - (i + 1) / h], [(j + 1) / w, 1 - (i + 1) / h], [(j + 1) / w, 1 - i / h]])
      s.quad([x0, 0, z0], [x1, 0, z0], [x1, 0, z1], [x0, 0, z1], [0, -1, 0])
      // east: interior difference → wall from the lower level to the higher, facing the lower side
      const LE = j + 1 < w ? level(i, j + 1) : 0
      if (LE !== L) wallX(x1, z0, z1, Math.min(L, LE), Math.max(L, LE), L > LE ? 1 : -1)
      // south
      const LS = i + 1 < h ? level(i + 1, j) : 0
      if (LS !== L) wallZ(z1, x0, x1, Math.min(L, LS), Math.max(L, LS), L > LS ? 1 : -1)
      // west and north boundaries
      if (j === 0) wallX(0, z0, z1, 0, L, -1)
      if (i === 0) wallZ(0, x0, x1, 0, L, -1)
    }
  }

  return {
    positions: new Float32Array(s.pos), indices: new Uint32Array(s.idx), uvs: new Float32Array(s.uv),
    plateauCount, hMin, hMax,
  }
}
```

Note the east/south handling: an interior difference produces one wall per plate level between the two tops, facing the lower side; at the last column/row the neighbour level is 0, which produces the outer east/south wall from the base plane up. West and north boundaries are handled explicitly. The bottom is one quad per cell so its edges match the per-cell wall segments above it.

- [ ] **Step 6: Run tests, commit**

Run: `pnpm test src/core/relief.test.ts`
Expected: 6 pass. If the pyramid volume test is off by a sign, one `want` vector is wrong — fix the vector, not the test.

```bash
git add src/core/smooth.ts src/core/smooth.test.ts src/core/relief.ts src/core/relief.test.ts test/stl-utils.ts
git commit -m "feat(core): gaussian smoothing and watertight column relief with volume-checked tests"
```

---

### Task 5: Binary STL export

**Files:**
- Create: `src/core/export/stl.ts`, `src/core/export/stl.test.ts`
- Modify: `test/stl-utils.ts` (add `parseStl`)

**Interfaces:**
- Consumes: `ReliefGeometry`
- Produces:
  ```ts
  export function toStl(g: { positions: Float32Array; indices: Uint32Array }, name?: string): ArrayBuffer
  // test/stl-utils.ts
  export function parseStl(buf: ArrayBuffer): { positions: Float32Array; indices: Uint32Array; count: number }
  ```

- [ ] **Step 1: Add `parseStl` to `test/stl-utils.ts`**

```ts
/** Binary STL → unshared triangle soup, same layout buildRelief produces. */
export function parseStl(buf: ArrayBuffer): { positions: Float32Array; indices: Uint32Array; count: number } {
  const view = new DataView(buf)
  const count = view.getUint32(80, true)
  const positions = new Float32Array(count * 9)
  const indices = new Uint32Array(count * 3)
  for (let t = 0; t < count; t++) {
    const o = 84 + t * 50 + 12     // skip normal
    for (let v = 0; v < 9; v++) positions[t * 9 + v] = view.getFloat32(o + v * 4, true)
    indices[t * 3] = t * 3; indices[t * 3 + 1] = t * 3 + 1; indices[t * 3 + 2] = t * 3 + 2
  }
  return { positions, indices, count }
}
```

- [ ] **Step 2: Write the failing STL tests**

`src/core/export/stl.test.ts`:
```ts
import { describe, expect, it } from 'vitest'
import { isWatertight, parseStl, signedVolume } from '../../../test/stl-utils'
import { buildRelief } from '../relief'
import { toStl } from './stl'

const raster = (w: number, h: number, f: (x: number, y: number) => number) => {
  const data = new Float32Array(w * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data[y * w + x] = f(x, y)
  return { data, width: w, height: h }
}

describe('toStl', () => {
  const g = buildRelief(raster(5, 5, (x, y) => 10 * Math.min(x, y, 4 - x, 4 - y)), { stepM: 10, plateMM: 5, baseMM: 3, cellMM: 1, smoothSigma: 0 })
  const buf = toStl(g, 'relief')

  it('writes an 80-byte header, a count and 50 bytes per triangle', () => {
    expect(buf.byteLength).toBe(84 + (g.indices.length / 3) * 50)
    expect(new TextDecoder().decode(new Uint8Array(buf, 0, 6))).toBe('relief')
  })
  it('round-trips into a watertight mesh with the same volume', () => {
    const back = parseStl(buf)
    expect(back.count).toBe(g.indices.length / 3)
    expect(isWatertight(back.positions, back.indices)).toBe(true)
    expect(signedVolume(back.positions, back.indices)).toBeCloseTo(signedVolume(g.positions, g.indices), 3)
  })
  it('writes unit normals that agree with the winding', () => {
    const view = new DataView(buf)
    const ny = view.getFloat32(84 + 4, true)   // first triangle is a top face → normal +Y
    expect(ny).toBeCloseTo(1, 5)
  })
})
```

- [ ] **Step 3: Implement `src/core/export/stl.ts`**

```ts
/** Binary STL, little-endian, millimetres. Normals are recomputed from the winding. */
export function toStl(g: { positions: Float32Array; indices: Uint32Array }, name = 'relief'): ArrayBuffer {
  const triangles = g.indices.length / 3
  const buf = new ArrayBuffer(84 + triangles * 50)
  const view = new DataView(buf)
  new Uint8Array(buf, 0, 80).set(new TextEncoder().encode(name.slice(0, 80)))
  view.setUint32(80, triangles, true)
  let o = 84
  const p = g.positions
  for (let t = 0; t < g.indices.length; t += 3) {
    const a = g.indices[t]! * 3, b = g.indices[t + 1]! * 3, c = g.indices[t + 2]! * 3
    const ux = p[b]! - p[a]!, uy = p[b + 1]! - p[a + 1]!, uz = p[b + 2]! - p[a + 2]!
    const vx = p[c]! - p[a]!, vy = p[c + 1]! - p[a + 1]!, vz = p[c + 2]! - p[a + 2]!
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx
    const len = Math.hypot(nx, ny, nz) || 1
    nx /= len; ny /= len; nz /= len
    view.setFloat32(o, nx, true); view.setFloat32(o + 4, ny, true); view.setFloat32(o + 8, nz, true)
    o += 12
    for (const i of [a, b, c]) { view.setFloat32(o, p[i]!, true); view.setFloat32(o + 4, p[i + 1]!, true); view.setFloat32(o + 8, p[i + 2]!, true); o += 12 }
    view.setUint16(o, 0, true); o += 2
  }
  return buf
}
```

- [ ] **Step 4: Run tests, commit**

Run: `pnpm test src/core/export/stl.test.ts` — Expected: 3 pass. Then `pnpm test` — all green, purity guard included.

```bash
git add src/core/export/stl.ts src/core/export/stl.test.ts test/stl-utils.ts
git commit -m "feat(core): binary STL export with round-trip watertight/volume tests"
```

---

### Task 6: Worker — pure handler and the postMessage shell

**Files:**
- Create: `src/worker/handle.ts`, `src/worker/handle.test.ts`, `src/worker/relief.worker.ts`

**Interfaces:**
- Consumes: `buildRelief`, `toStl`, types
- Produces:
  ```ts
  export type BuildRequest  = { type: 'build'; id: number; raster: Raster; params: ReliefParams }
  export type ExportRequest = { type: 'export'; id: number; raster: Raster; params: ReliefParams; name: string }
  export type WorkerRequest = BuildRequest | ExportRequest
  export type BuildResponse  = { type: 'built'; id: number; geometry: ReliefGeometry }
  export type ExportResponse = { type: 'exported'; id: number; stl: ArrayBuffer }
  export type WorkerResponse = BuildResponse | ExportResponse
  export function handle(req: WorkerRequest): WorkerResponse
  export function transferables(res: WorkerResponse): ArrayBuffer[]
  ```

- [ ] **Step 1: Write the failing handler tests**

`src/worker/handle.test.ts`:
```ts
import { describe, expect, it } from 'vitest'
import { parseStl } from '../../test/stl-utils'
import { handle, transferables } from './handle'

const raster = { data: new Float32Array([0, 10, 20, 30]), width: 2, height: 2 }
const params = { stepM: 10, plateMM: 5, baseMM: 3, cellMM: 1, smoothSigma: 0 }

describe('worker handle()', () => {
  it('builds geometry and echoes the request id', () => {
    const res = handle({ type: 'build', id: 7, raster, params })
    expect(res.type).toBe('built')
    if (res.type !== 'built') return
    expect(res.id).toBe(7)
    expect(res.geometry.plateauCount).toBe(4)
    expect(res.geometry.positions.length % 3).toBe(0)
    expect(transferables(res).length).toBe(3)
  })
  it('exports an STL buffer named after the request', () => {
    const res = handle({ type: 'export', id: 8, raster, params, name: 'leuven' })
    expect(res.type).toBe('exported')
    if (res.type !== 'exported') return
    expect(parseStl(res.stl).count).toBeGreaterThan(0)
    expect(transferables(res)).toEqual([res.stl])
  })
  it('two builds in a row both return, in order', () => {
    const a = handle({ type: 'build', id: 1, raster, params })
    const b = handle({ type: 'build', id: 2, raster, params: { ...params, stepM: 20 } })
    expect([a.id, b.id]).toEqual([1, 2])
    if (a.type === 'built' && b.type === 'built') expect(b.geometry.plateauCount).toBeLessThan(a.geometry.plateauCount)
  })
})
```

- [ ] **Step 2: Implement `src/worker/handle.ts` and the shell**

`src/worker/handle.ts`:
```ts
import { toStl } from '../core/export/stl'
import { buildRelief } from '../core/relief'
import type { Raster, ReliefGeometry, ReliefParams } from '../core/types'

export type BuildRequest = { type: 'build'; id: number; raster: Raster; params: ReliefParams }
export type ExportRequest = { type: 'export'; id: number; raster: Raster; params: ReliefParams; name: string }
export type WorkerRequest = BuildRequest | ExportRequest
export type BuildResponse = { type: 'built'; id: number; geometry: ReliefGeometry }
export type ExportResponse = { type: 'exported'; id: number; stl: ArrayBuffer }
export type WorkerResponse = BuildResponse | ExportResponse

/** Pure: no postMessage, no globals. The worker file is a two-line shell around this. */
export function handle(req: WorkerRequest): WorkerResponse {
  switch (req.type) {
    case 'build':
      return { type: 'built', id: req.id, geometry: buildRelief(req.raster, req.params) }
    case 'export':
      return { type: 'exported', id: req.id, stl: toStl(buildRelief(req.raster, req.params), req.name) }
  }
}

/** Buffers to hand over zero-copy. */
export function transferables(res: WorkerResponse): ArrayBuffer[] {
  return res.type === 'built'
    ? [res.geometry.positions.buffer as ArrayBuffer, res.geometry.indices.buffer as ArrayBuffer, res.geometry.uvs.buffer as ArrayBuffer]
    : [res.stl]
}
```

`src/worker/relief.worker.ts`:
```ts
import { handle, transferables, type WorkerRequest } from './handle'

self.onmessage = (e: MessageEvent<WorkerRequest>) => {
  const res = handle(e.data)
  self.postMessage(res, transferables(res))
}
```

- [ ] **Step 3: Run tests, typecheck, commit**

Run: `pnpm test src/worker/handle.test.ts && pnpm typecheck`
Expected: 3 pass; typecheck clean (the `WebWorker` lib is in tsconfig.app.json).

```bash
git add src/worker/handle.ts src/worker/handle.test.ts src/worker/relief.worker.ts
git commit -m "feat(worker): pure message handler with zero-copy transfer, postMessage shell"
```

---

### Task 7: Stores — URL-backed settings, terrain fetch pipeline

**Files:**
- Create: `src/store/settings.ts`, `src/store/settings.test.ts`, `src/store/url.ts`, `src/store/url.test.ts`, `src/store/terrain.ts`

**Interfaces:**
- Consumes: geo/mosaic/resample from core, worker types
- Produces:
  ```ts
  // url.ts (pure, tested)
  export type Settings = { region: Region; relief: Omit<ReliefParams, 'cellMM'>; footprintMM: number }
  export const DEFAULTS: Settings
  export function parseSettings(search: string): Settings          // missing/invalid → default, sizeKm clamped 1–25
  export function serializeSettings(s: Settings): string           // '?lat=…' with 6-decimal coords
  // settings.ts (zustand)
  export const useSettings: UseBoundStore<StoreApi<Settings & { set: (patch: Partial<Settings>) => void }>>
  // terrain.ts (zustand)
  export type TerrainState = { status: 'idle' } | { status: 'loading'; done: number; total: number } | { status: 'ready'; raster: Raster; hMin: number; hMax: number; partial: boolean } | { status: 'error'; message: string }
  export const useTerrain: UseBoundStore<StoreApi<{ terrain: TerrainState; geometry: ReliefGeometry | null; building: boolean; load: (region: Region) => Promise<void>; rebuild: () => void; exportStl: (name: string) => Promise<ArrayBuffer> }>>
  export const CELL_MM = 0.5
  ```

- [ ] **Step 1: Write the failing URL tests**

`src/store/url.test.ts`:
```ts
import { describe, expect, it } from 'vitest'
import { DEFAULTS, parseSettings, serializeSettings } from './url'

describe('settings ↔ URL', () => {
  it('empty search yields the Leuven defaults', () => {
    expect(parseSettings('')).toEqual(DEFAULTS)
    expect(parseSettings('?')).toEqual(DEFAULTS)
  })
  it('round-trips every field', () => {
    const s = { region: { lat: 46.5, lon: 7.75, sizeKm: 12, rotationDeg: 30 }, relief: { stepM: 25, plateMM: 4, baseMM: 2, smoothSigma: 1 }, footprintMM: 210 }
    expect(parseSettings(serializeSettings(s))).toEqual(s)
  })
  it('clamps size to 1–25 and ignores garbage', () => {
    expect(parseSettings('?size=99').region.sizeKm).toBe(25)
    expect(parseSettings('?size=0.2').region.sizeKm).toBe(1)
    expect(parseSettings('?step=banana').relief.stepM).toBe(DEFAULTS.relief.stepM)
  })
  it('serialises coordinates to 6 decimals', () => {
    expect(serializeSettings(DEFAULTS)).toContain('lat=50.883073')
    expect(serializeSettings(DEFAULTS)).toContain('lon=4.701060')
  })
})
```

- [ ] **Step 2: Implement `src/store/url.ts`**

```ts
import type { Region, ReliefParams } from '../core/types'

export type Settings = { region: Region; relief: Omit<ReliefParams, 'cellMM'>; footprintMM: number }

export const DEFAULTS: Settings = {
  region: { lat: 50.883073, lon: 4.70106, sizeKm: 8, rotationDeg: 0 },
  relief: { stepM: 10, plateMM: 5, baseMM: 3, smoothSigma: 1.5 },
  footprintMM: 297,
}

const num = (q: URLSearchParams, key: string, fallback: number, min = -Infinity, max = Infinity) => {
  const v = Number(q.get(key))
  return q.has(key) && Number.isFinite(v) ? Math.min(Math.max(v, min), max) : fallback
}

export function parseSettings(search: string): Settings {
  const q = new URLSearchParams(search)
  const d = DEFAULTS
  return {
    region: {
      lat: num(q, 'lat', d.region.lat, -85, 85), lon: num(q, 'lon', d.region.lon, -180, 180),
      sizeKm: num(q, 'size', d.region.sizeKm, 1, 25), rotationDeg: num(q, 'rot', d.region.rotationDeg, -180, 180),
    },
    relief: {
      stepM: num(q, 'step', d.relief.stepM, 1, 500), plateMM: num(q, 'plate', d.relief.plateMM, 0.5, 50),
      baseMM: num(q, 'base', d.relief.baseMM, 0, 50), smoothSigma: num(q, 'smooth', d.relief.smoothSigma, 0, 10),
    },
    footprintMM: num(q, 'foot', d.footprintMM, 50, 1000),
  }
}

export function serializeSettings(s: Settings): string {
  const q = new URLSearchParams({
    lat: s.region.lat.toFixed(6), lon: s.region.lon.toFixed(6), size: String(s.region.sizeKm), rot: String(s.region.rotationDeg),
    step: String(s.relief.stepM), plate: String(s.relief.plateMM), base: String(s.relief.baseMM), smooth: String(s.relief.smoothSigma),
    foot: String(s.footprintMM),
  })
  return `?${q.toString()}`
}
```

Run: `pnpm test src/store/url.test.ts` — Expected: 4 pass.

- [ ] **Step 3: Write `src/store/settings.ts`**

```ts
import { create } from 'zustand'
import { parseSettings, serializeSettings, type Settings } from './url'

type SettingsStore = Settings & { set: (patch: Partial<Settings>) => void }

let writeTimer: number | undefined

/** Hydrates from the URL once; every change is written back, debounced, with replaceState. */
export const useSettings = create<SettingsStore>((set, get) => ({
  ...parseSettings(typeof window === 'undefined' ? '' : window.location.search),
  set: (patch) => {
    set((s) => ({ ...s, ...patch, region: { ...s.region, ...patch.region }, relief: { ...s.relief, ...patch.relief } }))
    if (typeof window === 'undefined') return
    window.clearTimeout(writeTimer)
    writeTimer = window.setTimeout(() => {
      const { region, relief, footprintMM } = get()
      window.history.replaceState(null, '', serializeSettings({ region, relief, footprintMM }))
    }, 300)
  },
}))
```

- [ ] **Step 4: Write `src/store/terrain.ts`**

```ts
import { create } from 'zustand'
import { assembleMosaic } from '../core/mosaic'
import { chooseZoom, regionTiles } from '../core/geo'
import { resampleRegion } from '../core/resample'
import { decodeTerrarium } from '../core/terrain'
import type { Raster, Region, ReliefGeometry } from '../core/types'
import type { WorkerRequest, WorkerResponse } from '../worker/handle'
import { useSettings } from './settings'

export const CELL_MM = 0.5
const TILE_URL = (z: number, x: number, y: number) => `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`

export type TerrainState =
  | { status: 'idle' }
  | { status: 'loading'; done: number; total: number }
  | { status: 'ready'; raster: Raster; hMin: number; hMax: number; partial: boolean }
  | { status: 'error'; message: string }

type TerrainStore = {
  terrain: TerrainState
  geometry: ReliefGeometry | null
  building: boolean
  load: (region: Region) => Promise<void>
  rebuild: () => void
  exportStl: (name: string) => Promise<ArrayBuffer>
}

const worker = new Worker(new URL('../worker/relief.worker.ts', import.meta.url), { type: 'module' })
let nextId = 1
const pending = new Map<number, (res: WorkerResponse) => void>()
worker.onmessage = (e: MessageEvent<WorkerResponse>) => { pending.get(e.data.id)?.(e.data); pending.delete(e.data.id) }
function ask(req: Omit<WorkerRequest, 'id'>): Promise<WorkerResponse> {
  const id = nextId++
  return new Promise((resolve) => { pending.set(id, resolve); worker.postMessage({ ...req, id }) })
}

async function fetchTile(z: number, x: number, y: number, attempt = 0): Promise<Float32Array | null> {
  try {
    const res = await fetch(TILE_URL(z, x, y))
    if (res.status === 404) return null
    if (!res.ok) throw new Error(`${res.status}`)
    const bitmap = await createImageBitmap(await res.blob())
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
    const ctx = canvas.getContext('2d')!
    ctx.drawImage(bitmap, 0, 0)
    const img = ctx.getImageData(0, 0, bitmap.width, bitmap.height)
    return decodeTerrarium(img.data, img.width, img.height)
  } catch (err) {
    if (attempt < 2) { await new Promise((r) => setTimeout(r, 300 * (attempt + 1))); return fetchTile(z, x, y, attempt + 1) }
    throw err
  }
}

function params() {
  const { relief } = useSettings.getState()
  return { ...relief, cellMM: CELL_MM }
}
function gridSize() {
  return Math.round(useSettings.getState().footprintMM / CELL_MM)
}

export const useTerrain = create<TerrainStore>((set, get) => ({
  terrain: { status: 'idle' },
  geometry: null,
  building: false,

  load: async (region) => {
    const z = chooseZoom(region.lat)
    const range = regionTiles(region, z)
    const coords: [number, number][] = []
    for (let y = range.y0; y <= range.y1; y++) for (let x = range.x0; x <= range.x1; x++) coords.push([x, y])
    set({ terrain: { status: 'loading', done: 0, total: coords.length } })
    const tiles = new Map<string, Float32Array>()
    let done = 0, failed = 0
    await Promise.all(coords.map(async ([x, y]) => {
      try { const t = await fetchTile(z, x, y); if (t) tiles.set(`${x}/${y}`, t) } catch { failed++ }
      set({ terrain: { status: 'loading', done: ++done, total: coords.length } })
    }))
    if (failed === coords.length) { set({ terrain: { status: 'error', message: 'Could not reach the elevation service.' } }); return }
    const { mosaic, missing } = assembleMosaic(tiles, range, z)
    const raster = resampleRegion(mosaic, region, gridSize())
    let hMin = Infinity, hMax = -Infinity
    for (const v of raster.data) { if (v < hMin) hMin = v; if (v > hMax) hMax = v }
    set({ terrain: { status: 'ready', raster, hMin, hMax, partial: missing + failed > 0 } })
    get().rebuild()
  },

  rebuild: () => {
    const t = get().terrain
    if (t.status !== 'ready') return
    set({ building: true })
    void ask({ type: 'build', raster: t.raster, params: params() }).then((res) => {
      if (res.type === 'built') set({ geometry: res.geometry, building: false })
    })
  },

  exportStl: async (name) => {
    const t = get().terrain
    if (t.status !== 'ready') throw new Error('No terrain loaded')
    const res = await ask({ type: 'export', raster: t.raster, params: params(), name })
    if (res.type !== 'exported') throw new Error('Unexpected worker reply')
    return res.stl
  },
}))
```

- [ ] **Step 5: Typecheck, run tests, commit**

Run: `pnpm typecheck && pnpm test`
Expected: clean; all tests green (the terrain store has no unit test — it is exercised by the app in Task 8 and by E2E in plan 3; its pure parts are already tested in core).

```bash
git add src/store
git commit -m "feat(store): URL-backed settings store and terrain fetch/build pipeline"
```

---

### Task 8: Scene, overlay, export button — the app runs

**Files:**
- Create: `src/scene/Relief.tsx`, `src/scene/IsoCamera.tsx`, `src/ui/Overlay.tsx`, `src/ui/ExportButton.tsx`
- Modify: `src/App.tsx`

**Interfaces:**
- Consumes: `useTerrain`, `useSettings`, `CELL_MM`
- Produces: a running app at `pnpm dev` that shows the Leuven relief and downloads an STL.

- [ ] **Step 1: Check the current R3F/drei API before writing JSX**

Run `mcp__context7__resolve-library-id` for `@react-three/fiber` and `@react-three/drei`, then `query-docs` with topics "BufferGeometry from typed arrays" and "OrthographicCamera makeDefault OrbitControls". Quote the version-relevant lines in the commit message if anything below differs.

- [ ] **Step 2: Write `src/scene/Relief.tsx`**

```tsx
import { useMemo } from 'react'
import * as THREE from 'three'
import { useTerrain } from '../store/terrain'

/** The relief mesh; rebuilt when the worker delivers new buffers. Flat shading, plain tint. */
export function Relief() {
  const geometry = useTerrain((s) => s.geometry)
  const geo = useMemo(() => {
    if (!geometry) return null
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(geometry.positions, 3))
    g.setAttribute('uv', new THREE.BufferAttribute(geometry.uvs, 2))
    g.setIndex(new THREE.BufferAttribute(geometry.indices, 1))
    g.computeVertexNormals()
    g.computeBoundingBox()
    return g
  }, [geometry])
  if (!geo) return null
  const size = geo.boundingBox!.max.x
  return (
    <mesh geometry={geo} position={[-size / 2, 0, -size / 2]}>
      <meshStandardMaterial color="#d9d4c3" flatShading roughness={0.9} />
    </mesh>
  )
}
```

- [ ] **Step 3: Write `src/scene/IsoCamera.tsx`**

```tsx
import { OrbitControls, OrthographicCamera } from '@react-three/drei'
import { useSettings } from '../store/settings'

/** Isometric-style default view: equal azimuth, ~35° elevation, orthographic. */
export function IsoCamera() {
  const footprint = useSettings((s) => s.footprintMM)
  const d = footprint * 1.2
  return (
    <>
      <OrthographicCamera makeDefault position={[d, d * 0.8, d]} zoom={1.6} near={1} far={footprint * 10} />
      <OrbitControls makeDefault enableDamping dampingFactor={0.1} target={[0, 0, 0]} />
    </>
  )
}
```

- [ ] **Step 4: Write `src/ui/Overlay.tsx` and `src/ui/ExportButton.tsx`**

`src/ui/Overlay.tsx`:
```tsx
import { useSettings } from '../store/settings'
import { useTerrain } from '../store/terrain'

export function Overlay() {
  const region = useSettings((s) => s.region)
  const terrain = useTerrain((s) => s.terrain)
  const geometry = useTerrain((s) => s.geometry)
  const ns = region.lat >= 0 ? 'N' : 'S', ew = region.lon >= 0 ? 'E' : 'W'
  return (
    <>
      <div className="pointer-events-none absolute bottom-3 left-4 font-mono text-[11px] leading-relaxed text-neutral-400">
        {Math.abs(region.lat).toFixed(4)}° {ns} · {Math.abs(region.lon).toFixed(4)}° {ew}
        <br />
        {region.sizeKm} × {region.sizeKm} km
        {terrain.status === 'ready' && ` · ${Math.round(terrain.hMin)} – ${Math.round(terrain.hMax)} m`}
        {geometry && ` · ${geometry.plateauCount} plateaus`}
      </div>
      <div className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 text-[11px] text-neutral-600">
        Drag orbits · Scroll zooms
      </div>
      {terrain.status === 'loading' && (
        <div className="absolute left-0 top-0 h-0.5 bg-emerald-600 transition-[width]" style={{ width: `${(100 * terrain.done) / terrain.total}%` }} />
      )}
      {terrain.status === 'error' && (
        <div className="absolute left-1/2 top-4 -translate-x-1/2 rounded bg-red-900/80 px-3 py-1 text-sm">{terrain.message}</div>
      )}
      {terrain.status === 'ready' && terrain.partial && (
        <div className="absolute left-1/2 top-4 -translate-x-1/2 rounded bg-amber-900/80 px-3 py-1 text-sm">Partial data: some tiles were missing</div>
      )}
    </>
  )
}
```

`src/ui/ExportButton.tsx`:
```tsx
import { useState } from 'react'
import { useSettings } from '../store/settings'
import { useTerrain } from '../store/terrain'

export function ExportButton() {
  const [busy, setBusy] = useState(false)
  const ready = useTerrain((s) => s.terrain.status === 'ready')
  const exportStl = useTerrain((s) => s.exportStl)
  const { region, relief } = useSettings()
  const name = `relief-${region.lat.toFixed(3)}-${region.lon.toFixed(3)}-${region.sizeKm}km-${relief.stepM}m`

  async function onClick() {
    setBusy(true)
    try {
      const buf = await exportStl(name)
      const url = URL.createObjectURL(new Blob([buf], { type: 'model/stl' }))
      const a = Object.assign(document.createElement('a'), { href: url, download: `${name}.stl` })
      a.click()
      URL.revokeObjectURL(url)
    } finally {
      setBusy(false)
    }
  }
  return (
    <button onClick={onClick} disabled={!ready || busy}
      className="rounded-md bg-emerald-700 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-40">
      {busy ? 'Building STL…' : 'Download STL'}
    </button>
  )
}
```

- [ ] **Step 5: Write `src/App.tsx`**

```tsx
import { Canvas } from '@react-three/fiber'
import { useEffect } from 'react'
import { IsoCamera } from './scene/IsoCamera'
import { Relief } from './scene/Relief'
import { useSettings } from './store/settings'
import { useTerrain } from './store/terrain'
import { ExportButton } from './ui/ExportButton'
import { Overlay } from './ui/Overlay'

export default function App() {
  const region = useSettings((s) => s.region)
  const relief = useSettings((s) => s.relief)
  const load = useTerrain((s) => s.load)
  const rebuild = useTerrain((s) => s.rebuild)

  useEffect(() => { void load(region) }, [load, region])
  useEffect(() => { rebuild() }, [rebuild, relief])

  return (
    <main className="relative h-full bg-neutral-950">
      <Canvas>
        <color attach="background" args={['#161616']} />
        <ambientLight intensity={0.6} />
        <directionalLight position={[300, 500, 200]} intensity={1.2} />
        <IsoCamera />
        <Relief />
        <gridHelper args={[2000, 40, '#2a2a2a', '#222']} position={[0, -0.01, 0]} />
      </Canvas>
      <div className="absolute left-1/2 top-3 flex -translate-x-1/2 items-center gap-2 rounded-lg border border-neutral-800 bg-neutral-900/90 px-3 py-1.5">
        <span className="text-sm text-neutral-300">relief</span>
        <ExportButton />
      </div>
      <Overlay />
    </main>
  )
}
```

- [ ] **Step 6: Run it and verify in the browser**

Run: `pnpm typecheck && pnpm dev` (port 2100), then with the Playwright MCP: `browser_navigate` to `http://localhost:2100`, wait until the overlay shows "plateaus", `browser_take_screenshot`.
Expected: a stepped relief of Leuven in an isometric view; overlay reads `50.8831° N · 4.7011° E`, `8 × 8 km`, an elevation range around 10–110 m, and roughly 10 plateaus. Orbit with drag, zoom with scroll. Click **Download STL**: a file of roughly 10–30 MB downloads.

Verify the STL outside the browser: `python3 -c "import struct,sys; b=open(sys.argv[1],'rb').read(); print(struct.unpack('<I', b[80:84])[0], 'triangles')" ~/Downloads/relief-*.stl`
Expected: a triangle count equal to `(len − 84) / 50`.

- [ ] **Step 7: Commit**

```bash
git add src/App.tsx src/scene src/ui
git commit -m "feat(app): isometric relief scene, overlay, STL download — Leuven loads end to end"
```

---

## Self-review

**Spec coverage** (plan 1 scope only — §9 phases 0–3 plus the export half of phase 5):
- §3 pillars 1–6: static (Task 7 fetches from AWS, no server), pure core (Task 1 guard), worker (Task 6), URL store (Task 7), watertight columns (Task 4), print-resolution grid (Task 3 + `CELL_MM` in Task 7). ✓
- §4.1 settings types: Task 7 `Settings` carries region, relief, footprint. Print bed/tiles/view settings are plan 2 — noted there, not silently dropped.
- §4.3 terrain state incl. `partial`, retry ×2, all-failed → error: Task 7. Previous relief stays on screen: `geometry` is only replaced on a new build. ✓
- §4.4 decode formula, zoom rule: Tasks 1, 2. ✓
- §5 UC1, UC6 (rebuild without refetch: `rebuild` reads the cached raster), UC9 for 1×1, UC11, UC12 (clamp in `parseSettings`): covered. UC2–UC5, UC7, UC8, UC10 (copy button): plan 2.
- §7.1 steps 1–4: Tasks 3, 4. Step 5 (smooth edges) and 6 (contours) and 7 (map texture UVs are generated, texture applied in plan 2): later plans.
- §8 unit, export round-trip, purity guard, worker contract: Tasks 1–6. E2E: plan 3.

**Placeholder scan:** none; every step has runnable code and an expected result.

**Type consistency:** `ReliefGeometry` (Task 1) is what `buildRelief` (Task 4), `handle` (Task 6), `useTerrain` (Task 7) and `Relief.tsx` (Task 8) all use; `Raster` is `{data,width,height}` everywhere; `Settings.relief` omits `cellMM`, which `terrain.ts` adds via `CELL_MM` before calling the worker. `parseStl` lives in `test/stl-utils.ts` and is imported by Tasks 5 and 6 with the correct relative paths.
