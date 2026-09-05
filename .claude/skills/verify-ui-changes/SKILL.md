---
name: verify-ui-changes
description: >
  Use after editing any .tsx or .css file to verify the change renders correctly
  in a real browser. Triggers on UI edits — never skip this step.
triggers:
  - edited a .tsx file
  - edited a .css file
  - changed a component
  - made a UI change
---

# verify-ui-changes

After any `.tsx` or `.css` edit, verify in a real browser before declaring done.

## Steps

1. Check if dev server is running on port 2100:

   ```bash
   lsof -ti:2100
   ```

   If not running, start it in background:

   ```bash
   pnpm dev &
   # wait ~3s for Vite to boot
   ```

2. Navigate to the relevant page:

   ```
   mcp__playwright__browser_navigate { url: "http://localhost:2100/<relevant-path>" }
   ```

3. Capture accessibility snapshot:

   ```
   mcp__playwright__browser_snapshot {}
   ```

   Check: is the changed element present? Any obvious layout errors?

4. Interact with the changed UI element (click, fill, hover as appropriate):

   ```
   mcp__playwright__browser_click { element: "<description>", ref: "<ref-from-snapshot>" }
   ```

5. Take a screenshot for visual confirmation:

   ```
   mcp__playwright__browser_take_screenshot {}
   ```

6. Close browser:
   ```
   mcp__playwright__browser_close {}
   ```

## Report

After closing, report:

- Screenshot path
- Observed behaviour (what you saw)
- Anything that LOOKS wrong even if tests pass (layout, overflow, missing text, wrong colour)

## Gotchas

- Port 2100 is this project's dev port (`pnpm dev` passes `--port 2100`).
- The app is a single page; state lives entirely in the URL. To reach a specific
  region or setting, put it in the query string rather than clicking there.
- The relief renders in a WebGL canvas, so `browser_snapshot` shows the panel and
  overlay but not the terrain. Judge the 3D itself from the screenshot.
- The first load fetches tiles from AWS and OSM. Wait for the overlay's elevation
  range to appear before asserting; a blank canvas usually means tiles in flight.
