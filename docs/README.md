# Documentation

- [`STABILITY.md`](STABILITY.md): current runtime paths, removal decisions, and tracking issues.
- [`BROWSER-STORAGE.md`](BROWSER-STORAGE.md): credential-bearing browser storage and the deferred BFF plan.
- [`ANALYTICS.md`](ANALYTICS.md): the formal Google Analytics 4 (`gtag.js` + Consent Mode v2) integration and verification checks.
- [`ccxp-import-url.md`](ccxp-import-url.md): the CCXP-to-NTHUMods timetable import URL contract.
- [`design/LANGUAGE.md`](design/LANGUAGE.md): executable design-language rules.
- [`design/PHILOSOPHY.md`](design/PHILOSOPHY.md): the reasoning behind the design language.
- [`../packages/database/indexes/search_fallback.sql`](../packages/database/indexes/search_fallback.sql): SQL indexes used by the API search fallback.

## Rules

- Plans and specs live in GitHub issues, not in `docs/`.
- Agent work reports are not committed.
- A document that describes behaviour is updated in the same PR that changes the behaviour, or deleted.
