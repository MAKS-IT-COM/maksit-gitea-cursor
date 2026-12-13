import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const serverJs = path.join(root, "dist", "index.js");

function runMissingEnv() {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [serverJs], { cwd: root, env: { ...process.env } });
    let err = "";
    child.stderr.on("data", (chunk) => {
      err += chunk.toString();
    });
    child.on("exit", (code) => resolve({ code, err: err.trim() }));
    child.on("error", reject);
  });
}

async function withClient(extraEnv, fn) {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [serverJs],
    cwd: root,
    env: {
      ...process.env,
      GITEA_URL: extraEnv.GITEA_URL || "https://git.example.com",
      GITEA_TOKEN: extraEnv.GITEA_TOKEN || "smoke-token",
      GITEA_READ_ONLY: extraEnv.GITEA_READ_ONLY || "",
      GITEA_ENABLE_ADMIN: extraEnv.GITEA_ENABLE_ADMIN || "",
      GITEA_ENABLE_RAW: extraEnv.GITEA_ENABLE_RAW || "",
      GITEA_ENABLE_SECRETS: extraEnv.GITEA_ENABLE_SECRETS || "",
    },
    stderr: "pipe",
  });
  const client = new Client({ name: "maksit-gitea-smoke", version: "0.1.1" });
  await client.connect(transport);
  try {
    return await fn(client);
  } finally {
    await client.close();
  }
}

const missing = await runMissingEnv();
if (missing.code === 0 || !/GITEA_URL is required/.test(missing.err)) {
  throw new Error(`expected config error without env, got code=${missing.code} err=${missing.err}`);
}
console.log("ok: missing env exits with GITEA_URL required");

const defaultTools = await withClient({}, async (client) => {
  const listed = await client.listTools();
  return listed.tools.map((t) => t.name).sort();
});
if (defaultTools.includes("gitea_admin") || defaultTools.includes("gitea_request")) {
  throw new Error(`opt-in tools leaked in default set: ${defaultTools.join(",")}`);
}
for (const name of ["gitea_whoami", "gitea_repo", "gitea_issue", "gitea_catalog", "gitea_call"]) {
  if (!defaultTools.includes(name)) throw new Error(`missing ${name}`);
}
console.log(`ok: default tools (${defaultTools.length}): ${defaultTools.join(", ")}`);

const flagged = await withClient({ GITEA_ENABLE_ADMIN: "true", GITEA_ENABLE_RAW: "true" }, async (client) => {
  const listed = await client.listTools();
  return listed.tools.map((t) => t.name);
});
if (!flagged.includes("gitea_admin") || !flagged.includes("gitea_request")) {
  throw new Error(`admin/raw flags did not register tools: ${flagged.join(",")}`);
}
console.log("ok: GITEA_ENABLE_ADMIN and GITEA_ENABLE_RAW register extra tools");

const liveUrl = process.env.GITEA_URL;
const liveToken = process.env.GITEA_TOKEN;
if (liveUrl && liveToken) {
  await withClient({ GITEA_URL: liveUrl, GITEA_TOKEN: liveToken }, async (client) => {
    const who = await client.callTool({ name: "gitea_whoami", arguments: {} });
    const whoText = who.content?.[0]?.text || JSON.stringify(who);
    if (who.isError) throw new Error(`gitea_whoami failed: ${whoText.slice(0, 400)}`);
    console.log("ok: gitea_whoami", whoText.slice(0, 240));
    const repos = await client.callTool({ name: "gitea_repo", arguments: { action: "list_mine", params: { limit: 5 } } });
    if (repos.isError) throw new Error(`gitea_repo failed: ${JSON.stringify(repos).slice(0, 400)}`);
    console.log("ok: gitea_repo list_mine");
    const issues = await client.callTool({
      name: "gitea_issue",
      arguments: { action: "search", params: { limit: 5 } },
    });
    if (issues.isError) console.log("warn: gitea_issue search", JSON.stringify(issues).slice(0, 240));
    else console.log("ok: gitea_issue search");
  });
} else {
  const example = await withClient({}, async (client) =>
    client.callTool({ name: "gitea_whoami", arguments: {} }),
  );
  if (!example.isError) throw new Error("expected whoami against git.example.com to fail without a real instance");
  console.log("ok: gitea_whoami against git.example.com fails closed (no live GITEA_URL/GITEA_TOKEN in env)");
}
