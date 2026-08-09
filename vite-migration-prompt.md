# Prompt: Migrate Plex Dashboard to Vite (No Breaking Changes)

## Context
This is an existing, working Plex dashboard web app built with vanilla HTML, CSS, and JavaScript (no framework, no build step). The app currently runs by opening/serving the static files directly.

The goal of this task is **purely infrastructural**: introduce Vite as a build/dev tool. Do **not** change any visual design, layout, component structure, copy, or feature behavior in this pass. A separate task will handle the visual redesign later — this migration must produce an app that looks and behaves identically to the current one, just running through Vite.

## Goal
Migrate the project to Vite while:
1. Keeping the app 100% functional at every step — nothing should break at any point.
2. Preserving all existing HTML structure, CSS rules, and JS logic as-is (only reorganizing files/imports as required by Vite, not rewriting logic).
3. Setting up the project so future changes (responsive fixes, visual redesign, new features) are easier to make.

## Constraints — read carefully
- Do NOT introduce a frontend framework (no React/Vue/Svelte) in this pass. Stay vanilla JS with Vite as the build tool only.
- Do NOT refactor CSS into a new architecture (no Tailwind, no CSS-in-JS) yet — that's a separate future task.
- Do NOT change any API calls, Plex authentication logic, or data-fetching behavior.
- Do NOT rename existing CSS classes, HTML ids, or JS function/variable names unless strictly required by the migration (e.g., resolving a module scope conflict) — if you must rename something, log it clearly in your summary.
- If the current app relies on global scripts (e.g., functions attached to `window`, inline `onclick=""` handlers in HTML), preserve that working behavior — convert to ES module imports/exports only where it's safe and doesn't risk breaking event wiring. Flag any risky spots instead of guessing.
- Keep using plain CSS (or the existing CSS setup) — do not introduce a CSS preprocessor unless one is already in use.

## Steps

### 1. Audit before touching anything
- Map out the current file structure: HTML entry point(s), CSS files, JS files, any assets (images, fonts, icons).
- Identify how scripts are currently loaded (`<script src="">` tags, load order, any inline scripts, any inter-script dependencies via globals).
- Identify any hardcoded relative paths (to images, fonts, API endpoints) that could break when Vite changes the build/serve context.
- Note any environment-specific config (API keys, Plex server URLs) currently hardcoded in JS — flag these for migration to Vite env variables (`.env` + `import.meta.env`), but don't move secrets into anything that would get committed to git.
- Note the current state of mobile/responsive support: is there a `<meta name="viewport">` tag, are there existing media queries, does anything currently break or look wrong on a phone-sized screen? This is for awareness only — do not fix or improve mobile layout in this pass, just make sure the migration doesn't regress whatever mobile behavior already exists.
- Summarize this audit back before proceeding.

### 2. Set up Vite alongside the existing app (non-destructive)
- Initialize Vite in the project without deleting or overwriting the current working files first — work in a way that the original app remains runnable/rollback-able (e.g., via git branch/commit checkpoint) until the migration is verified.
- Install Vite as a dev dependency.
- Set up `vite.config.js` with sensible defaults for a multi-page or single-page vanilla app (confirm which this app currently is before configuring).

### 3. Reorganize files to fit Vite conventions
- Move HTML entry point(s) to the root (or `src/` per Vite convention, confirm project preference).
- Convert `<script src="...">` tags to ES module `<script type="module" src="...">` where appropriate, and update JS files to use `import`/`export` instead of relying purely on global scope — but only where this doesn't change execution order or timing in a way that breaks functionality.
- Move static assets (images, icons, fonts) into a `public/` folder or `src/assets/` per Vite convention, and update all references accordingly.
- Update any relative paths broken by the reorganization.

### 4. Wire up dev and build scripts
- Add `dev`, `build`, and `preview` scripts to `package.json`.
- Confirm `vite dev` serves the app correctly with full functionality (test every existing feature/page).
- Confirm `vite build` produces a working `dist/` output, and `vite preview` serves that build correctly.

### 5. Verify parity, not improvement
- After migration, do a feature-by-feature pass comparing pre-migration and post-migration behavior:
  - Every page/view loads
  - Every button/interaction works
  - Data fetching from Plex still works
  - No console errors introduced
  - No visual differences (layout, spacing, fonts should be pixel-identical — this is not the redesign pass)
  - Mobile/small-screen behavior is unchanged from before the migration (test at a phone-width viewport, not just desktop) — this is a regression check, not a mobile improvement pass
- Explicitly list what was tested and confirmed working in your summary.

### 6. Deployment considerations
- This app is deployed via Vercel/GitHub. Update or confirm the Vercel build settings (build command `vite build`, output directory `dist`) so deployment continues to work.
- Do not push directly to the production branch — confirm the working branch/PR strategy before finalizing.

## Deliverable
- A working Vite-based version of the app, functionally and visually identical to the current version, including on mobile-sized viewports (no regressions, but also no improvements yet).
- A clear written summary of: what was moved/renamed, any global-scope-to-module conversions made, any risky spots flagged instead of changed, and confirmation of the test pass in step 5.
- Do not proceed to any visual/responsive changes in this task — that will be a separate follow-up prompt, which will address mobile-first/responsive redesign directly.
