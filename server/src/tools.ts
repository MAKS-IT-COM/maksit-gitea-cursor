import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { GiteaClient, GiteaError, jsonResult } from "./client.js";
import { catalog, searchCatalog, summarizeOp } from "./catalog.js";
import { callOperation } from "./invoke.js";
import { denyOperation } from "./policy.js";

const paramsSchema = z.record(z.unknown()).optional();
const bodySchema = z.unknown().optional();

type ToolResult = {
  content: Array<{ type: "text"; text: string }>;
  isError?: boolean;
};

function ok(data: unknown): ToolResult {
  return { content: [{ type: "text", text: jsonResult(data) }] };
}

function fail(error: unknown): ToolResult {
  if (error instanceof GiteaError) {
    return {
      isError: true,
      content: [
        {
          type: "text",
          text: jsonResult({
            error: error.message,
            status: error.status,
            body: tryParse(error.body),
          }),
        },
      ],
    };
  }
  const message = error instanceof Error ? error.message : String(error);
  return { isError: true, content: [{ type: "text", text: jsonResult({ error: message }) }] };
}

function tryParse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

async function run(client: GiteaClient, operationId: string, params?: Record<string, unknown>, body?: unknown) {
  const result = await callOperation(client, { operationId, params, body });
  return ok({
    status: result.status,
    operationId,
    data: result.data,
  });
}

async function runOp(
  client: GiteaClient,
  operationId: string,
  params?: Record<string, unknown>,
  body?: unknown,
): Promise<ToolResult> {
  try {
    return await run(client, operationId, params, body);
  } catch (error) {
    return fail(error);
  }
}

export function registerTools(server: McpServer, client: GiteaClient): void {
  server.tool(
    "gitea_whoami",
    "Verify the configured Gitea instance and return the authenticated user plus instance version. Call this first when Gitea URL or token might be wrong.",
    {},
    async () => {
      try {
        const [user, version] = await Promise.all([
          client.request("GET", "/user"),
          client.request("GET", "/version"),
        ]);
        return ok({
          instance: client.baseUrl,
          version: version.data,
          user: user.data,
        });
      } catch (error) {
        return fail(error);
      }
    },
  );

  const policy = client.policy;
  const allowOp = (op: { operationId: string; method: string; path: string; tag: string }) =>
    denyOperation(op, policy) === null;

  server.tool(
    "gitea_catalog",
    "Search the bundled Gitea REST catalog. Use this to find an operationId, then call gitea_call. Admin, secret, and token operations are hidden unless the matching env flag is set. Filter by keyword, tag, or HTTP method.",
    {
      query: z.string().optional().describe("Keyword(s) to match against operationId, path, and summary"),
      tag: z
        .enum([
          "activitypub",
          "admin",
          "issue",
          "miscellaneous",
          "notification",
          "organization",
          "package",
          "repository",
          "settings",
          "user",
        ])
        .optional(),
      method: z.enum(["GET", "POST", "PUT", "PATCH", "DELETE"]).optional(),
      limit: z.number().int().min(1).max(100).optional(),
    },
    async ({ query, tag, method, limit }) => {
      const hits = searchCatalog({ query, tag, method, limit, allow: allowOp });
      return ok({
        totalCatalog: catalog.length,
        count: hits.length,
        operations: hits.map(summarizeOp),
        flags: {
          readOnly: policy.readOnly,
          admin: policy.enableAdmin,
          raw: policy.enableRaw,
          secrets: policy.enableSecrets,
        },
      });
    },
  );

  server.tool(
    "gitea_call",
    "Invoke a Gitea REST operation by operationId from gitea_catalog. Put path and query fields in params (owner, repo, index, page, ...). Put JSON payload in body when the operation has a request body. Admin/secret/token operationIds are blocked unless GITEA_ENABLE_ADMIN or GITEA_ENABLE_SECRETS is set.",
    {
      operationId: z.string().describe("Gitea swagger operationId, e.g. repoGet, issueCreateIssue, repoMergePullRequest"),
      params: paramsSchema.describe("Path and query parameters"),
      body: bodySchema.describe("JSON request body when required"),
    },
    async ({ operationId, params, body }) => runOp(client, operationId, params, body),
  );

  if (policy.enableRaw) {
    server.tool(
      "gitea_request",
      "Raw Gitea REST call relative to /api/v1. Disabled unless GITEA_ENABLE_RAW=true. Path must be relative (e.g. /user or /repos/owner/repo). Requests stay on the configured GITEA_URL; admin and secret paths still require their flags.",
      {
        method: z.enum(["GET", "POST", "PUT", "PATCH", "DELETE"]),
        path: z.string().describe("Path under /api/v1, e.g. /repos/owner/repo/issues"),
        query: paramsSchema,
        body: bodySchema,
      },
      async ({ method, path, query, body }) => {
        try {
          const result = await client.request(method, path, { query, body });
          return ok({ status: result.status, data: result.data });
        } catch (error) {
          return fail(error);
        }
      },
    );
  }

  server.tool(
    "gitea_repo",
    "Repository operations: search, list, get, create, fork, edit, delete, migrate, topics, collaborators, webhooks, keys, stars, and watches.",
    {
      action: z.enum([
        "search",
        "list_mine",
        "list_user",
        "list_org",
        "get",
        "create",
        "create_org",
        "fork",
        "edit",
        "delete",
        "migrate",
        "languages",
        "topics",
        "set_topics",
        "collaborators",
        "add_collaborator",
        "remove_collaborator",
        "hooks",
        "create_hook",
        "keys",
        "star",
        "unstar",
        "watch",
        "unwatch",
        "transfer",
      ]),
      owner: z.string().optional(),
      repo: z.string().optional(),
      params: paramsSchema,
      body: bodySchema,
    },
    async (input) => {
      const map: Record<string, string> = {
        search: "repoSearch",
        list_mine: "userCurrentListRepos",
        list_user: "userListRepos",
        list_org: "orgListRepos",
        get: "repoGet",
        create: "createCurrentUserRepo",
        create_org: "createOrgRepo",
        fork: "createFork",
        edit: "repoEdit",
        delete: "repoDelete",
        migrate: "repoMigrate",
        languages: "repoGetLanguages",
        topics: "repoListTopics",
        set_topics: "repoUpdateTopics",
        collaborators: "repoListCollaborators",
        add_collaborator: "repoAddCollaborator",
        remove_collaborator: "repoDeleteCollaborator",
        hooks: "repoListHooks",
        create_hook: "repoCreateHook",
        keys: "repoListKeys",
        star: "userCurrentPutStar",
        unstar: "userCurrentDeleteStar",
        watch: "userCurrentPutSubscription",
        unwatch: "userCurrentDeleteSubscription",
        transfer: "repoTransfer",
      };
      const params: Record<string, unknown> = { owner: input.owner, repo: input.repo, ...input.params };
      if (input.action === "list_user" && input.owner) params.username = input.owner;
      if (input.action === "list_org" && input.owner) params.org = input.owner;
      if (input.action === "create_org" && input.owner) params.org = input.owner;
      return runOp(client, map[input.action], params, input.body);
    },
  );

  server.tool(
    "gitea_contents",
    "Read and write repository files and trees. Use get/list for contents, create/update/delete for commits through the Contents API, and tree/blob for git objects.",
    {
      action: z.enum(["list", "get", "create", "update", "delete", "change_files", "raw", "tree", "blob"]),
      owner: z.string(),
      repo: z.string(),
      filepath: z.string().optional().describe("File path inside the repository"),
      ref: z.string().optional().describe("Branch, tag, or commit SHA"),
      sha: z.string().optional(),
      params: paramsSchema,
      body: bodySchema,
    },
    async (input) => {
      const params = {
        owner: input.owner,
        repo: input.repo,
        filepath: input.filepath,
        ref: input.ref,
        sha: input.sha,
        ...input.params,
      };
      const map: Record<string, string> = {
        list: "repoGetContentsList",
        get: "repoGetContents",
        create: "repoCreateFile",
        update: "repoUpdateFile",
        delete: "repoDeleteFile",
        change_files: "repoChangeFiles",
        raw: "repoGetRawFile",
        tree: "GetTree",
        blob: "GetBlob",
      };
      return runOp(client, map[input.action], params, input.body);
    },
  );

  server.tool(
    "gitea_git",
    "Branches, tags, commits, refs, compare, and commit statuses.",
    {
      action: z.enum([
        "list_branches",
        "get_branch",
        "create_branch",
        "delete_branch",
        "list_tags",
        "get_tag",
        "create_tag",
        "delete_tag",
        "list_commits",
        "get_commit",
        "compare",
        "list_refs",
        "list_statuses",
        "create_status",
      ]),
      owner: z.string(),
      repo: z.string(),
      params: paramsSchema,
      body: bodySchema,
    },
    async (input) => {
      const params = { owner: input.owner, repo: input.repo, ...input.params };
      const map: Record<string, string> = {
        list_branches: "repoListBranches",
        get_branch: "repoGetBranch",
        create_branch: "repoCreateBranch",
        delete_branch: "repoDeleteBranch",
        list_tags: "repoListTags",
        get_tag: "repoGetTag",
        create_tag: "repoCreateTag",
        delete_tag: "repoDeleteTag",
        list_commits: "repoGetAllCommits",
        get_commit: "repoGetSingleCommit",
        compare: "repoCompareDiff",
        list_refs: "repoListAllGitRefs",
        list_statuses: "repoListStatuses",
        create_status: "repoCreateStatus",
      };
      return runOp(client, map[input.action], params, input.body);
    },
  );

  server.tool(
    "gitea_issue",
    "Issues, comments, labels, milestones, reactions, time tracking, dependencies, and subscriptions.",
    {
      action: z.enum([
        "search",
        "list",
        "get",
        "create",
        "edit",
        "delete",
        "comments",
        "add_comment",
        "edit_comment",
        "delete_comment",
        "timeline",
        "labels",
        "add_label",
        "replace_labels",
        "remove_label",
        "list_repo_labels",
        "create_label",
        "list_milestones",
        "create_milestone",
        "edit_milestone",
      ]),
      owner: z.string().optional(),
      repo: z.string().optional(),
      index: z.union([z.number(), z.string()]).optional().describe("Issue number"),
      params: paramsSchema,
      body: bodySchema,
    },
    async (input) => {
      const params = { owner: input.owner, repo: input.repo, index: input.index, ...input.params };
      const map: Record<string, string> = {
        search: "issueSearchIssues",
        list: "issueListIssues",
        get: "issueGetIssue",
        create: "issueCreateIssue",
        edit: "issueEditIssue",
        delete: "issueDelete",
        comments: "issueGetComments",
        add_comment: "issueCreateComment",
        edit_comment: "issueEditComment",
        delete_comment: "issueDeleteComment",
        timeline: "issueGetCommentsAndTimeline",
        labels: "issueGetLabels",
        add_label: "issueAddLabel",
        replace_labels: "issueReplaceLabels",
        remove_label: "issueRemoveLabel",
        list_repo_labels: "issueListLabels",
        create_label: "issueCreateLabel",
        list_milestones: "issueGetMilestonesList",
        create_milestone: "issueCreateMilestone",
        edit_milestone: "issueEditMilestone",
      };
      return runOp(client, map[input.action], params, input.body);
    },
  );

  server.tool(
    "gitea_pull",
    "Pull requests: list/get/create/edit/merge, files, commits, diff, reviews, and requested reviewers. Gitea uses pull requests (not GitHub-only review APIs).",
    {
      action: z.enum([
        "list",
        "get",
        "create",
        "edit",
        "merge",
        "is_merged",
        "update_branch",
        "diff",
        "files",
        "commits",
        "reviews",
        "create_review",
        "submit_review",
        "delete_review",
        "review_comments",
        "request_reviewers",
        "remove_reviewers",
        "dismiss_review",
      ]),
      owner: z.string(),
      repo: z.string(),
      index: z.union([z.number(), z.string()]).optional().describe("Pull request number"),
      params: paramsSchema,
      body: bodySchema,
    },
    async (input) => {
      const params = { owner: input.owner, repo: input.repo, index: input.index, ...input.params };
      const map: Record<string, string> = {
        list: "repoListPullRequests",
        get: "repoGetPullRequest",
        create: "repoCreatePullRequest",
        edit: "repoEditPullRequest",
        merge: "repoMergePullRequest",
        is_merged: "repoPullRequestIsMerged",
        update_branch: "repoUpdatePullRequest",
        diff: "repoDownloadPullDiffOrPatch",
        files: "repoGetPullRequestFiles",
        commits: "repoGetPullRequestCommits",
        reviews: "repoListPullReviews",
        create_review: "repoCreatePullReview",
        submit_review: "repoSubmitPullReview",
        delete_review: "repoDeletePullReview",
        review_comments: "repoGetPullReviewComments",
        request_reviewers: "repoCreatePullReviewRequests",
        remove_reviewers: "repoDeletePullReviewRequests",
        dismiss_review: "repoDismissPullReview",
      };
      return runOp(client, map[input.action], params, input.body);
    },
  );

  server.tool(
    "gitea_release",
    "Releases and release assets.",
    {
      action: z.enum([
        "list",
        "get",
        "latest",
        "get_by_tag",
        "create",
        "edit",
        "delete",
        "delete_by_tag",
        "assets",
        "create_asset",
        "delete_asset",
      ]),
      owner: z.string(),
      repo: z.string(),
      params: paramsSchema,
      body: bodySchema,
    },
    async (input) => {
      const params = { owner: input.owner, repo: input.repo, ...input.params };
      const map: Record<string, string> = {
        list: "repoListReleases",
        get: "repoGetRelease",
        latest: "repoGetLatestRelease",
        get_by_tag: "repoGetReleaseByTag",
        create: "repoCreateRelease",
        edit: "repoEditRelease",
        delete: "repoDeleteRelease",
        delete_by_tag: "repoDeleteReleaseByTag",
        assets: "repoListReleaseAttachments",
        create_asset: "repoCreateReleaseAttachment",
        delete_asset: "repoDeleteReleaseAttachment",
      };
      return runOp(client, map[input.action], params, input.body);
    },
  );

  server.tool(
    "gitea_actions",
    "Gitea Actions: variables, workflow runs, artifacts, and dispatch. Actions secrets and runner registration tokens require GITEA_ENABLE_SECRETS=true.",
    {
      action: z.enum([
        "repo_secrets",
        "set_repo_secret",
        "delete_repo_secret",
        "repo_variables",
        "set_repo_variable",
        "delete_repo_variable",
        "org_secrets",
        "org_variables",
        "runner_token_repo",
        "runner_token_org",
        "runner_token_user",
        "list_runs",
        "get_run",
        "rerun",
        "list_tasks",
        "list_artifacts",
        "dispatch",
      ]),
      owner: z.string().optional(),
      repo: z.string().optional(),
      org: z.string().optional(),
      params: paramsSchema,
      body: bodySchema,
    },
    async (input) => {
      const secretActions = new Set([
        "repo_secrets",
        "set_repo_secret",
        "delete_repo_secret",
        "org_secrets",
        "runner_token_repo",
        "runner_token_org",
        "runner_token_user",
      ]);
      if (secretActions.has(input.action) && !policy.enableSecrets) {
        return fail(new Error(`Action "${input.action}" requires GITEA_ENABLE_SECRETS=true.`));
      }
      const params = {
        owner: input.owner,
        repo: input.repo,
        org: input.org,
        ...input.params,
      };
      const map: Record<string, string> = {
        repo_secrets: "repoListActionsSecrets",
        set_repo_secret: "updateRepoSecret",
        delete_repo_secret: "deleteRepoSecret",
        repo_variables: "getRepoVariablesList",
        set_repo_variable: "updateRepoVariable",
        delete_repo_variable: "deleteRepoVariable",
        org_secrets: "orgListActionsSecrets",
        org_variables: "getOrgVariablesList",
        runner_token_repo: "repoGetRunnerRegistrationToken",
        runner_token_org: "orgGetRunnerRegistrationToken",
        runner_token_user: "userGetRunnerRegistrationToken",
        list_runs: "repoListActionRuns",
        get_run: "repoGetActionRun",
        rerun: "repoRerunActionRun",
        list_tasks: "repoListActionTasks",
        list_artifacts: "repoListActionArtifacts",
        dispatch: "repoDispatchWorkflow",
      };
      return runOp(client, map[input.action], params, input.body);
    },
  );

  server.tool(
    "gitea_org",
    "Organizations, teams, members, org repos, and org labels.",
    {
      action: z.enum([
        "list",
        "list_mine",
        "get",
        "create",
        "edit",
        "delete",
        "repos",
        "members",
        "teams",
        "create_team",
        "get_team",
        "edit_team",
        "delete_team",
        "add_team_member",
        "remove_team_member",
        "labels",
      ]),
      org: z.string().optional(),
      params: paramsSchema,
      body: bodySchema,
    },
    async (input) => {
      const params = { org: input.org, ...input.params };
      const map: Record<string, string> = {
        list: "orgGetAll",
        list_mine: "orgListCurrentUserOrgs",
        get: "orgGet",
        create: "orgCreate",
        edit: "orgEdit",
        delete: "orgDelete",
        repos: "orgListRepos",
        members: "orgListMembers",
        teams: "orgListTeams",
        create_team: "orgCreateTeam",
        get_team: "orgGetTeam",
        edit_team: "orgEditTeam",
        delete_team: "orgDeleteTeam",
        add_team_member: "orgAddTeamMember",
        remove_team_member: "orgRemoveTeamMember",
        labels: "orgListLabels",
      };
      return runOp(client, map[input.action], params, input.body);
    },
  );

  server.tool(
    "gitea_user",
    "Users, emails, followers, SSH/GPG keys, starred repos, and settings. Personal access token create/list/delete requires GITEA_ENABLE_SECRETS=true.",
    {
      action: z.enum([
        "get",
        "search",
        "emails",
        "followers",
        "following",
        "follow",
        "unfollow",
        "keys",
        "add_key",
        "starred",
        "settings",
        "update_settings",
        "tokens",
        "create_token",
        "delete_token",
        "heatmap",
      ]),
      username: z.string().optional(),
      params: paramsSchema,
      body: bodySchema,
    },
    async (input) => {
      if (
        (input.action === "tokens" ||
          input.action === "create_token" ||
          input.action === "delete_token") &&
        !policy.enableSecrets
      ) {
        return fail(new Error(`Action "${input.action}" requires GITEA_ENABLE_SECRETS=true.`));
      }
      const params = { username: input.username, ...input.params };
      const map: Record<string, string> = {
        get: input.username ? "userGet" : "userGetCurrent",
        search: "userSearch",
        emails: "userListEmails",
        followers: input.username ? "userListFollowers" : "userCurrentListFollowers",
        following: input.username ? "userListFollowing" : "userCurrentListFollowing",
        follow: "userCurrentPutFollow",
        unfollow: "userCurrentDeleteFollow",
        keys: input.username ? "userListKeys" : "userCurrentListKeys",
        add_key: "userCurrentPostKey",
        starred: input.username ? "userListStarred" : "userCurrentListStarred",
        settings: "getUserSettings",
        update_settings: "updateUserSettings",
        tokens: "userGetTokens",
        create_token: "userCreateToken",
        delete_token: "userDeleteAccessToken",
        heatmap: "userGetHeatmapData",
      };
      return runOp(client, map[input.action], params, input.body);
    },
  );

  server.tool(
    "gitea_wiki",
    "Repository wiki pages and revisions.",
    {
      action: z.enum(["pages", "get", "create", "edit", "delete", "revisions"]),
      owner: z.string(),
      repo: z.string(),
      pageName: z.string().optional(),
      params: paramsSchema,
      body: bodySchema,
    },
    async (input) => {
      const params = {
        owner: input.owner,
        repo: input.repo,
        pageName: input.pageName,
        ...input.params,
      };
      const map: Record<string, string> = {
        pages: "repoGetWikiPages",
        get: "repoGetWikiPage",
        create: "repoCreateWikiPage",
        edit: "repoEditWikiPage",
        delete: "repoDeleteWikiPage",
        revisions: "repoGetWikiPageRevisions",
      };
      return runOp(client, map[input.action], params, input.body);
    },
  );

  server.tool(
    "gitea_package",
    "Package registry: list packages, get a version, list files, delete a version.",
    {
      action: z.enum(["list", "get", "files", "delete"]),
      owner: z.string(),
      params: paramsSchema,
    },
    async (input) => {
      const params = { owner: input.owner, ...input.params };
      const map: Record<string, string> = {
        list: "listPackages",
        get: "getPackage",
        files: "listPackageFiles",
        delete: "deletePackage",
      };
      return runOp(client, map[input.action], params);
    },
  );

  server.tool(
    "gitea_notification",
    "Notification threads: list, mark read, and inspect a thread.",
    {
      action: z.enum(["list", "mark_all_read", "new", "get_thread", "mark_thread", "list_repo", "mark_repo"]),
      owner: z.string().optional(),
      repo: z.string().optional(),
      params: paramsSchema,
    },
    async (input) => {
      const params = { owner: input.owner, repo: input.repo, ...input.params };
      const map: Record<string, string> = {
        list: "notifyGetList",
        mark_all_read: "notifyReadList",
        new: "notifyNewAvailable",
        get_thread: "notifyGetThread",
        mark_thread: "notifyReadThread",
        list_repo: "notifyGetRepoList",
        mark_repo: "notifyReadRepoList",
      };
      return runOp(client, map[input.action], params);
    },
  );

  if (policy.enableAdmin) {
    server.tool(
      "gitea_admin",
      "Site admin operations (requires an admin token and GITEA_ENABLE_ADMIN=true): users, orgs, cron, hooks, unadopted repos.",
      {
        action: z.enum([
          "list_users",
          "create_user",
          "edit_user",
          "delete_user",
          "list_orgs",
          "cron",
          "run_cron",
          "hooks",
          "unadopted",
        ]),
        params: paramsSchema,
        body: bodySchema,
      },
      async (input) => {
        const map: Record<string, string> = {
          list_users: "adminSearchUsers",
          create_user: "adminCreateUser",
          edit_user: "adminEditUser",
          delete_user: "adminDeleteUser",
          list_orgs: "adminGetAllOrgs",
          cron: "adminCronList",
          run_cron: "adminCronRun",
          hooks: "adminListHooks",
          unadopted: "adminUnadoptedList",
        };
        return runOp(client, map[input.action], input.params, input.body);
      },
    );
  }

  server.resource(
    "gitea-catalog",
    "gitea://catalog",
    { mimeType: "application/json", description: "Full Gitea REST operation catalog" },
    async () => ({
      contents: [
        {
          uri: "gitea://catalog",
          mimeType: "application/json",
          text: jsonResult(catalog.filter(allowOp).map(summarizeOp)),
        },
      ],
    }),
  );
}

export function registerPrompts(server: McpServer): void {
  server.prompt(
    "gitea_review_pr",
    "Review a Gitea pull request",
    {
      owner: z.string(),
      repo: z.string(),
      index: z.string().describe("Pull request number"),
    },
    async ({ owner, repo, index }) => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text: `Review Gitea pull request ${owner}/${repo}#${index}. Fetch the PR, files, commits, and existing reviews with gitea_pull. Summarize intent, list bugs/risks, and suggest a review action (comment, request changes, or approve). Do not merge unless I explicitly ask.`,
          },
        },
      ],
    }),
  );

  server.prompt(
    "gitea_triage_issues",
    "Triage open Gitea issues in a repository",
    {
      owner: z.string(),
      repo: z.string(),
    },
    async ({ owner, repo }) => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text: `Triage open issues in ${owner}/${repo} on the configured Gitea instance. List them with gitea_issue, group by theme, and suggest labels or next actions. Do not close or edit issues unless I ask.`,
          },
        },
      ],
    }),
  );
}
