# Changelog

## 0.1.1 — 2026-12-13

- Document data handling in `PRIVACY.md` (requests stay on `{GITEA_URL}/api/v1`; no vendor telemetry or model training).
- Link support, privacy, and listing screenshots from the README.

## 0.1.0 — 2026-08-26

- Initial Cursor plugin: MCP server, skills, agents, and commands.
- Per-user self-hosted Gitea URL and access token (`GITEA_URL`, `GITEA_TOKEN`).
- Semantic tools for repositories, issues, pull requests, git, Actions, releases, orgs, and more.
- Default curated toolset: admin APIs, raw `gitea_request`, secrets, and token tools are opt-in flags.
- HTTPS required except localhost; redirects must stay under `{GITEA_URL}/api/v1`.
- Commands for create-issue, create-pull-request, review, Actions status, triage, and create-release.
- Plugin id `maksit-gitea-cursor` (MaksIT Gitea), hosted at https://github.com/MAKS-IT-COM/maksit-gitea-cursor.
