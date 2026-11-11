# Workspace design audit

Reviewed the live nine primary interfaces before editing: Overview, My Work,
Teams, Projects, Relationships, Calendar, Meetings & Decisions, Documents, and
Administration. Current record pages, drawers, form dialogs and the membership
report were also inspected in source. Baseline captures are `before-*-light.png`; Overview was captured in Dark as `before-overview-dark.png`.

## Findings

The existing information architecture, database-backed records, canonical detail
routes and permission boundaries are the foundation to preserve. The presentation
has insufficient hierarchy: similar surfaces and separators everywhere, small
metadata, mostly neutral badges, generic empty states and too little distinction
between navigation, work surfaces and contextual properties. Density is generally
appropriate, but spacing alone has been asked to do too much visual work.

| Interface | Main presentation gap | Redesign response |
| --- | --- | --- |
| Overview | Metrics and lists carry similar weight; temporal content is visually static | Clear metric hierarchy, distinctive overdue treatment, independent attention/activity columns and a compact upcoming sequence |
| My Work | Weak status/priority scanning and generic first-use state | Semantic task states, readable due dates, task-oriented empty guidance and calmer view controls |
| Teams | Repetitive initials and weak focus/lead hierarchy | Stable identity color, clearer team/name/focus hierarchy and readable membership metadata |
| Projects | Status, ownership and dates visually merge | Stronger project identity, semantic states, owner emphasis and a defined collection surface |
| Relationships | Dense secondary text lacks a clear rhythm | Refined directory controls, identity/owner treatment, more legible metadata and polished contextual inspection |
| Calendar | Weak temporal hierarchy; calendar types look identical | Current-day emphasis, separate event/meeting/deadline tones and a readable upcoming sequence |
| Meetings | Outcomes are visually indistinct | Stronger note/title hierarchy, clearer decisions/actions and consistent contextual record sections |
| Documents | Generic record appearance and empty state | Document-specific identity/type treatment and helpful resource-oriented first-use guidance |
| Administration | Roles and access controls do not clearly communicate hierarchy | Semantic role/status styling, deliberate access drawer composition and clearer SQL-report summaries |

## Research and direction

- [Boiler Blockchain](https://www.boilerblockchain.org/): inspected the rendered
  site, typography and computed colors. The brand uses black/white, vivid violet
  (`#a855f7`), geometric Tomorrow headings, and Inter body text. Preserve that
  identity while retaining IBM Plex for long-session workspace readability.
- [Awwwards Clean gallery](https://www.awwwards.com/websites/clean/): inspected the
  live gallery for deliberate composition, typographic contrast and intentional
  space. Adapt those qualities to operational UI; do not transplant scroll-driven
  marketing interactions into a daily work application.
- [Linear: A calmer interface for a product in motion](https://linear.app/now/behind-the-latest-design-refresh):
  use perceptual hierarchy, quiet navigation and softened structural separators
  so task content stays prominent.
- [Linear: How we redesigned the UI](https://linear.app/now/how-we-redesigned-the-linear-ui):
  consistent page/view/property layers and coherent light/dark themes.
- [Attio](https://attio.com/): connected records and readable contextual information
  remain useful product references for the existing directory/detail architecture.

Design direction: a violet-led, editorial workspace with a composed canvas,
distinct surface levels, confident but readable typography, stable record identity
colors, and semantic status colors. Corners follow a defined scale: small controls,
medium working surfaces, larger overlay/shell boundaries. Motion communicates
navigation, entry and interaction feedback; reduced motion is respected.

This is a frontend redesign. Preserve routes, visible capabilities, field names,
database semantics, authentication, authorization, membership CRUD and SQL reports.
Do not invent charts, records, integrations or inert controls to fill space.
