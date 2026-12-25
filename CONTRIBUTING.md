# Contributing to Antigravity Chinese Companion

Thank you for helping improve localization quality for Google Antigravity.

## Adding or Improving Translations (`locales/zh-CN/`)

Each locale pack lives in `locales/<locale-id>/` and is divided into focused, easy-to-review modules:

- `manifest.json` — Locale metadata (`locale`, `displayName`, `matchPrefixes`, `targetLiveLang`, and file mappings)
- `slash-commands.json` — Official built-in `/slash` command descriptions
- `builtin-skills.json` — Built-in Antigravity skill descriptions
- `native-gaps.json` — UI strings that remain untranslated in the official locale catalog
- `native-polish.json` — Terminology alignment and phrasing improvements for awkward native translations
- `plugin-descriptions.json` — Curated summaries for official and partner marketplace plugins
- `native-shell.json` — Desktop native menu, tray, and isolated iframe (`Swarm` / `Apps`) labels

### Translation Guidelines

1. **Natural target-language phrasing**: Favor idiomatic phrasing over literal word-for-word translation.
2. **Consistent technical terminology**: Keep core terms aligned (e.g. `Agent` → `智能体`, `Subagent` → `子智能体`, `Workspace` → `工作区`, `Artifact` → `产物`).
3. **Strict content boundaries**: Never add ambiguous short strings to global gap tables if they could collide with user chat messages, project names, or code identifiers.

## Adding a New Locale

To add support for another locale (such as `zh-TW`, `ja`, or `ko`):

1. Create `locales/<locale-id>/` following the structure of `locales/zh-CN/`.
2. Define `manifest.json` with accurate `locale`, `matchPrefixes`, and `targetLiveLang`.
3. Add or extend unit tests in `test/companion.test.js`.
4. Run `npm test` and ensure all tests pass before opening a pull request.
