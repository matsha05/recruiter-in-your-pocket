# Chrome extension

Follow the [root instructions](../AGENTS.md) and [extension setup](../README.md#extension-development). Run commands below in `extension/`. This is a Vite and CRXJS build with React 18. Use the popup's own components and [tokens](src/styles/tokens.css).

- For a recent-jobs change, trace `GET_JOBS` from [App](src/popup/App.tsx) through the [service worker](src/background/service-worker.ts) to [storage](src/background/storage.ts) and the [API client](src/background/api.ts). Preserve local-only saves and account isolation. The popup fetches the recent page. The website follows the cursor for older jobs.
- For API changes, also read [web guidance](../web/AGENTS.md) and check the [server route](../web/app/api/extension/saved-jobs/route.ts). Keep development permissions scoped to the local origin in [Vite](vite.config.ts). Production builds use the canonical site.
- `npm test` checks storage, sync and release configuration. The popup suite `npm run test:ui` uses the web dependencies and Chromium. It rebuilds `dist/` in production mode and tests with [local fixtures](tests/popup-ui.mjs). Restart `npm run dev` before loading the unpacked extension against localhost.
