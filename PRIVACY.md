# Privacy

MaksIT Gitea (`maksit-gitea-cursor`) is a local Cursor plugin. It does not operate a cloud service for this plugin. Maks IT does not receive your Gitea token, repository contents, issues, or pull requests.

## Data the plugin uses

You configure these values in Cursor (plugin variables or environment):

| Value | Purpose |
| --- | --- |
| `GITEA_URL` | Base URL of **your** Gitea instance |
| `GITEA_TOKEN` | Personal access token for that instance |
| Optional flags | Read-only, admin, raw API, secrets, allow HTTP |

Cursor stores those values in its plugin configuration on your machine. This repository never contains tokens.

## Where requests go

The bundled MCP server runs as a **local stdio process** on the machine that runs Cursor. HTTP calls go only to:

```text
{GITEA_URL}/api/v1/...
```

The token is sent as `Authorization: token …` to that API. The plugin does not proxy traffic through Maks IT servers, gitea.com, or any other host.

Paths that look like absolute URLs, contain `..`, or redirect outside `{GITEA_URL}/api/v1` are rejected. HTTPS is required except localhost (override with `GITEA_ALLOW_HTTP=true` only on a trusted network).

## Cursor and language models

Cursor may include tool results in the chat or agent context you already use with Cursor. This plugin does **not** send data to an LLM provider on its own. Maks IT does **not** use plugin data or user content to train models.

## Support and security

- Product questions: [GitHub Issues](https://github.com/MAKS-IT-COM/maksit-gitea-cursor/issues)
- Plugin security: see [SECURITY.md](SECURITY.md) — private advisory or [maksym.sadovnychyy@gmail.com](mailto:maksym.sadovnychyy@gmail.com)
- How Cursor loads plugins: [security-reports@cursor.com](mailto:security-reports@cursor.com)
