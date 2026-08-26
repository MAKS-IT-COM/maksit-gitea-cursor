---
name: gitea-triage-issues
description: Triage open issues on a Gitea repository
---

Triage open issues for the Gitea `owner/repo` the user names.

1. `gitea_issue` action `list` with `state=open`.
2. Group by theme, label, or assignee.
3. Suggest next actions. Do not close or edit unless asked.
