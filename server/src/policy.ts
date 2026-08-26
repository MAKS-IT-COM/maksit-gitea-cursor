export type Policy = {
  readOnly: boolean;
  enableAdmin: boolean;
  enableRaw: boolean;
  enableSecrets: boolean;
  allowHttp: boolean;
};

const MUTATING = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export function envFlag(name: string, env: NodeJS.ProcessEnv = process.env): boolean {
  const value = (env[name] || "").trim().toLowerCase();
  return value === "1" || value === "true" || value === "yes" || value === "on";
}

export function loadPolicy(env: NodeJS.ProcessEnv = process.env): Policy {
  return {
    readOnly: envFlag("GITEA_READ_ONLY", env),
    enableAdmin: envFlag("GITEA_ENABLE_ADMIN", env),
    enableRaw: envFlag("GITEA_ENABLE_RAW", env),
    enableSecrets: envFlag("GITEA_ENABLE_SECRETS", env),
    allowHttp: envFlag("GITEA_ALLOW_HTTP", env),
  };
}

export function isLoopbackHost(hostname: string): boolean {
  const host = hostname.replace(/^\[|\]$/g, "").toLowerCase();
  return host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "0:0:0:0:0:0:0:1";
}

export function isAdminPath(path: string): boolean {
  const p = path.toLowerCase();
  return p === "/admin" || p.startsWith("/admin/");
}

export function isSecretPath(path: string): boolean {
  const p = path.toLowerCase();
  return (
    p.includes("/actions/secrets") ||
    p.includes("/registration-token") ||
    /\/users\/[^/]+\/tokens(?:\/|$)/.test(p)
  );
}

export function isSecretOperationId(operationId: string): boolean {
  const id = operationId.toLowerCase();
  return (
    id.includes("secret") ||
    id.includes("runnerregistrationtoken") ||
    id === "usergettokens" ||
    id === "usercreatetoken" ||
    id === "userdeleteaccesstoken"
  );
}

export function denyRequest(method: string, path: string, policy: Policy): string | null {
  const m = method.toUpperCase();
  if (policy.readOnly && MUTATING.has(m)) {
    return "Read-only mode is on (GITEA_READ_ONLY). Mutating HTTP methods are disabled.";
  }
  const p = path.startsWith("/") ? path : `/${path}`;
  if (isAdminPath(p) && !policy.enableAdmin) {
    return "Admin API is disabled. Set GITEA_ENABLE_ADMIN=true to allow /admin endpoints.";
  }
  if (isSecretPath(p) && !policy.enableSecrets) {
    return "Secret and token APIs are disabled. Set GITEA_ENABLE_SECRETS=true to allow Actions secrets, runner tokens, and personal access tokens.";
  }
  return null;
}

export function denyOperation(
  op: { operationId: string; method: string; path: string; tag: string },
  policy: Policy,
): string | null {
  const fromReq = denyRequest(op.method, op.path, policy);
  if (fromReq) return fromReq;
  const tag = op.tag.toLowerCase();
  const id = op.operationId.toLowerCase();
  if (!policy.enableAdmin && (tag === "admin" || id.startsWith("admin"))) {
    return "Admin operations are disabled. Set GITEA_ENABLE_ADMIN=true.";
  }
  if (!policy.enableSecrets && isSecretOperationId(op.operationId)) {
    return "Secret and token operations are disabled. Set GITEA_ENABLE_SECRETS=true.";
  }
  return null;
}

export function formatPolicy(policy: Policy): string {
  return [
    `readOnly=${policy.readOnly}`,
    `admin=${policy.enableAdmin}`,
    `raw=${policy.enableRaw}`,
    `secrets=${policy.enableSecrets}`,
  ].join(" ");
}
