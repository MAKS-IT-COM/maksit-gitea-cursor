---
name: gitea-releases
description: Create and manage Gitea releases and assets. Use when the user mentions Gitea releases, tags, or shipping a version on their Gitea server.
---

# Gitea releases

Use `gitea_release`.

Typical ship flow:

1. `gitea_git` `create_tag` (or include `tag_name` on the release)
2. `gitea_release` action `create` with `tag_name`, `name`, `body`, `draft`, `prerelease`
3. Attach binaries with `create_asset` when needed

List with `list` or `latest`. Delete only when the user confirms.
