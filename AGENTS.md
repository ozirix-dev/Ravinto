# Ravinto project instructions

## Purpose and ownership

- Ravinto primarily supports `ozirix-dev/Reseptit` with nutrition-source
  inventory, evidence, comparisons, and explanations. Reseptit owns recipe
  calculation, source approval, language publication, and consumer releases.
- Treat Reseptit, Jeesitiimi, and other repositories as read-only unless a
  separate owner-approved task names that repository. Never use another pull
  request or unfinished branch as the implementation branch.
- Ravinto's secondary deliverable is the static FI/EN/TH Jekyll wiki. It must
  remain compatible with the existing site, `/Ravinto/` base path, and current
  article/audio/navigation behavior.
- One implementer owns a bounded task at a time. Record the exact HEAD/base and
  do not take over another writer's branch or worktree.

## Source integrity

- Bind each observation to source, release, native identifier, revision,
  original value, unit, basis, state, and method when those facts are known.
- Preserve `null`, missing, zero, trace, censored, unknown, and conflict as
  distinct states. Never infer a value merely to make a report or calculation
  complete.
- Do not mix source packages, brands, raw/cooked forms, or date variants by
  name alone. A source match is not publication approval and never authorizes
  automatic replacement in a consumer repository.
- Keep comparison runs deterministic and offline-capable. Record input bytes
  and SHA-256 values; generated reports belong in the ignored `tmp/nutrition/`
  area and must not enter `_site`.
- Use THL Fineli attribution and licence terms when applicable. State
  transformations and do not imply THL approval of Ravinto.

## Wiki

- Use one stable concept identifier across languages and one canonical URL per
  `concept_id` and language. Preserve controlled links, `relative_url`,
  canonical, language, and anchor checks.
- Draft, unapproved, or source-incomplete content must not leak into built
  HTML, search data, JSON-LD, sitemaps, or public links.
- A new wiki page needs a short answer, relevant food form/unit/state, source,
  review state, and an explicit next path. Missing translations stay draft.
- Keep the reader path usable without JavaScript; do not add a service, database,
  authentication, or new production dependency for a static-site need.

## Validation and approval gates

- Test the highest impact of the change: metadata/content validation,
  deterministic source comparison, production Jekyll build, sitemap/content
  checks, and browser/accessibility checks when their affected surfaces change.
- Do not weaken assertions, replace a test expectation, suppress a failure, or
  publish a partial nutrition value to obtain a green result.
- `npm run test:nutrition` covers the local R1 comparison. `npm test` preserves
  the existing article and sitemap checks.
- Data PR use follows the
  [public Master Data PR standard](https://github.com/ozirix-dev/Master/blob/main/handbook/data-pr.md)
  when the owner explicitly starts one. This file does not activate that
  workflow.
- Push, PR creation/Ready, hosted CI dispatch, auto-merge, merge, deployment,
  publication, and production changes require the owner's explicit
  case-specific authority. Merge is never permitted by agent autonomy.
