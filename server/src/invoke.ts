import { encodePathParam, type GiteaClient } from "./client.js";
import { getOperation, type CatalogOp } from "./catalog.js";
import { denyOperation } from "./policy.js";

export type CallInput = {
  operationId: string;
  params?: Record<string, unknown>;
  body?: unknown;
};

export function callOperation(client: GiteaClient, input: CallInput) {
  const op = getOperation(input.operationId);
  if (!op) {
    throw new Error(
      `Unknown operationId "${input.operationId}". Use gitea_catalog to search operations.`,
    );
  }
  const denied = denyOperation(op, client.policy);
  if (denied) throw new Error(denied);
  return invoke(client, op, input.params || {}, input.body);
}

export async function invoke(
  client: GiteaClient,
  op: CatalogOp,
  params: Record<string, unknown>,
  body?: unknown,
) {
  const remaining = { ...params };
  let path = op.path;
  for (const param of op.pathParams) {
    const value = takeParam(remaining, param.name);
    if (value === undefined || value === null || value === "") {
      if (param.required) {
        throw new Error(`Missing path parameter "${param.name}" for ${op.operationId}`);
      }
      continue;
    }
    path = path.replaceAll(`{${param.name}}`, encodePathParam(param.name, String(value)));
  }
  if (/\{[^}]+\}/.test(path)) {
    throw new Error(`Unresolved path parameters in ${path}`);
  }

  const query: Record<string, unknown> = {};
  for (const param of op.queryParams) {
    const value = takeParam(remaining, param.name);
    if (value !== undefined) query[param.name] = value;
  }
  for (const [key, value] of Object.entries(remaining)) {
    if (value !== undefined) query[key] = value;
  }

  const payload = body !== undefined ? body : undefined;
  if (op.hasBody === false && payload !== undefined) {
    // Still send if the caller provided a body; some Gitea versions accept extra fields.
  }

  return client.request(op.method, path, { query, body: payload });
}

function takeParam(params: Record<string, unknown>, name: string): unknown {
  if (name in params) {
    const value = params[name];
    delete params[name];
    return value;
  }
  const camel = name.replace(/[-_](\w)/g, (_, c: string) => c.toUpperCase());
  if (camel in params) {
    const value = params[camel];
    delete params[camel];
    return value;
  }
  return undefined;
}
