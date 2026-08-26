import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { denyOperation, denyRequest, isLoopbackHost, loadPolicy } from "./policy.js";
import { loadConfig, normalizeApiPath, parseGiteaUrl, resolveSameOriginRedirect } from "./client.js";

describe("policy flags", () => {
  it("defaults to a curated, writable toolset", () => {
    const policy = loadPolicy({});
    assert.equal(policy.readOnly, false);
    assert.equal(policy.enableAdmin, false);
    assert.equal(policy.enableRaw, false);
    assert.equal(policy.enableSecrets, false);
    assert.equal(policy.allowHttp, false);
  });

  it("accepts common truthy env values", () => {
    const policy = loadPolicy({ GITEA_READ_ONLY: "true", GITEA_ENABLE_ADMIN: "1" });
    assert.equal(policy.readOnly, true);
    assert.equal(policy.enableAdmin, true);
  });

  it("blocks mutating methods in read-only mode", () => {
    const policy = loadPolicy({ GITEA_READ_ONLY: "true" });
    assert.match(denyRequest("POST", "/repos/o/r/issues", policy) || "", /Read-only/);
    assert.equal(denyRequest("GET", "/repos/o/r", policy), null);
  });

  it("blocks admin and secret paths unless flagged", () => {
    const closed = loadPolicy({});
    assert.match(denyRequest("GET", "/admin/users", closed) || "", /Admin/);
    assert.match(denyRequest("PUT", "/repos/o/r/actions/secrets/x", closed) || "", /Secret/);
    assert.match(denyRequest("GET", "/users/alice/tokens", closed) || "", /Secret/);

    const open = loadPolicy({ GITEA_ENABLE_ADMIN: "true", GITEA_ENABLE_SECRETS: "true" });
    assert.equal(denyRequest("GET", "/admin/users", open), null);
    assert.equal(denyRequest("GET", "/users/alice/tokens", open), null);
  });

  it("blocks admin catalog operations", () => {
    const policy = loadPolicy({});
    const reason = denyOperation(
      { operationId: "adminDeleteUser", method: "DELETE", path: "/admin/users/{username}", tag: "admin" },
      policy,
    );
    assert.match(reason || "", /Admin/);
  });
});

describe("GITEA_URL parsing", () => {
  it("requires https except localhost", () => {
    assert.equal(parseGiteaUrl("https://git.example.com/", false), "https://git.example.com");
    assert.throws(() => parseGiteaUrl("http://git.example.com", false), /https/);
    assert.equal(parseGiteaUrl("http://localhost:3000", false), "http://localhost:3000");
    assert.equal(parseGiteaUrl("http://git.example.com", true), "http://git.example.com");
  });

  it("rejects credentials in the URL", () => {
    assert.throws(() => parseGiteaUrl("https://user:pass@git.example.com", false), /credentials/);
  });

  it("loadConfig requires URL and token", () => {
    assert.throws(() => loadConfig({}), /GITEA_URL/);
    assert.throws(() => loadConfig({ GITEA_URL: "https://git.example.com" }), /GITEA_TOKEN/);
    const cfg = loadConfig({ GITEA_URL: "https://git.example.com/gitea/", GITEA_TOKEN: "t" });
    assert.equal(cfg.baseUrl, "https://git.example.com/gitea");
  });
});

describe("path and redirect guards", () => {
  it("rejects absolute URLs and parent segments", () => {
    assert.throws(() => normalizeApiPath("https://evil.example/api"), /absolute/);
    assert.throws(() => normalizeApiPath("/repos/../admin"), /\.\./);
    assert.equal(normalizeApiPath("/api/v1/user"), "/user");
    assert.equal(normalizeApiPath("user"), "/user");
  });

  it("allows same-origin API redirects only", () => {
    const prefix = "https://git.example.com/api/v1";
    const current = new URL(`${prefix}/user`);
    const next = resolveSameOriginRedirect(prefix, current, "/api/v1/user/");
    assert.equal(next.origin, "https://git.example.com");
    assert.throws(
      () => resolveSameOriginRedirect(prefix, current, "https://evil.example/steal"),
      /Refusing redirect/,
    );
    assert.throws(
      () => resolveSameOriginRedirect(prefix, current, "https://git.example.com/other-app"),
      /Refusing redirect/,
    );
  });

  it("treats loopback hosts as local", () => {
    assert.equal(isLoopbackHost("localhost"), true);
    assert.equal(isLoopbackHost("127.0.0.1"), true);
    assert.equal(isLoopbackHost("[::1]"), true);
    assert.equal(isLoopbackHost("git.example.com"), false);
  });
});
