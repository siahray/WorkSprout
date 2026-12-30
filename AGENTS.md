<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## Hydration safety

Client components must render identical HTML on server and client. Rules that keep hydration clean:

- Never call `Date.now()`, `new Date()`, `Math.random()`, or locale-dependent formatting (`toLocaleString`, `Intl.*` without fixed locale/timeZone) during render in a `'use client'` component. Pass the value in as a prop from the server component instead (see `nowMs` in `app/(app)/focus/notes/page.tsx`).
- `lib/format.ts` helpers (`formatDate`, `formatTime`, `formatDateTime`) are already deterministic — always use them instead of ad-hoc `toLocale*` calls.
- Live-updating UI that legitimately differs per render (running timers) must set `suppressHydrationWarning` on the element whose text ticks (see `components/active-timer.tsx`, `app/(app)/time/timer-controls.tsx`).
- Event handlers and effects may use `new Date()`/`Date.now()` freely — they never run during hydration.
- If a hydration mismatch appears after branch switches, suspect a stale `.next` dev cache first (`rm -rf .next && bun dev`) before hunting for a code bug.
