# Contributing

## Local development

Requires Node 18+.

```bash
cd server
npm install
npm test
npm run build
npm run smoke
node ../scripts/validate-plugin.mjs
```

`npm run smoke` lists MCP tools over stdio. Set `GITEA_URL` and `GITEA_TOKEN` in the environment to also call `gitea_whoami`, `gitea_repo`, and `gitea_issue` against a real instance.

Load the plugin in Cursor:

1. Symlink this repo to `~/.cursor/plugins/local/maksit-gitea-cursor`
2. Reload the window
3. Set `GITEA_URL` and `GITEA_TOKEN` on the plugin

Windows PowerShell:

```powershell
New-Item -ItemType Junction -Path "$env:USERPROFILE\.cursor\plugins\local\maksit-gitea-cursor" -Target "<path-to-this-repo>"
```

## Before a public release

1. Confirm this tree is on [MAKS-IT-COM/maksit-gitea-cursor](https://github.com/MAKS-IT-COM/maksit-gitea-cursor) (Cursor resolves plugin logos via `raw.githubusercontent.com`).
2. Confirm `homepage`, `repository`, and `author.email` in `.cursor-plugin/plugin.json`.
3. Confirm `server/dist/index.js` is built and committed (source maps are gitignored).
4. Run `npm test`, `npm run build`, and `node scripts/validate-plugin.mjs`.
5. Confirm [PRIVACY.md](PRIVACY.md) still matches how the MCP server sends requests.
6. Submit at [cursor.com/marketplace/publish](https://cursor.com/marketplace/publish) while signed in to Cursor. Official listing is curated.
7. Also list on [cursor.directory/plugins/new](https://cursor.directory/plugins/new) (GitHub or Google sign-in). Auto-detect from the public repo URL below.
8. After a listed plugin changes, bump `version` in `.cursor-plugin/plugin.json` and request a re-index on the same publish form.

Repository URL for both forms:

```text
https://github.com/MAKS-IT-COM/maksit-gitea-cursor
```

Suggested listing text:

- **Name:** MaksIT Gitea (`maksit-gitea-cursor`)
- **Contact:** maksym.sadovnychyy@gmail.com
- **Summary:** Cursor plugin for self-hosted Gitea: MCP tools plus skills, agents, and commands for repos, issues, pull requests, Actions, and releases. Each user sets their own `GITEA_URL` and token. Traffic stays on `{GITEA_URL}/api/v1`. Admin, raw, and secret APIs are opt-in. Privacy: [PRIVACY.md](PRIVACY.md).

Keep examples generic (`https://git.example.com`). Do not commit instance hostnames, tokens, or local user paths.

## License

Contributions are accepted under Apache-2.0.
