# Repository rules

- Format and lint all Biome-supported files with `npm run format` after changes.
  Use the root `biome.json`; do not introduce competing formatters or hand-format
  generated files, dependency lockfiles, build output, or the vendored shadcn
  components in `apps/web/src/components/ui/`. This includes Markdown documentation.
- Before every commit, run `npm run format:check`, `npm run typecheck`, `npm test`,
  and `npm run build`.
- Commit progress in coherent, tested increments.
- For implementation phases, follow `docs/plans/README.md` and the relevant plan.
