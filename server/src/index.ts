import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { GiteaClient, loadConfig } from "./client.js";
import { formatPolicy } from "./policy.js";
import { registerPrompts, registerTools } from "./tools.js";

const VERSION = "0.1.1";

async function main(): Promise<void> {
  const config = loadConfig();
  const client = new GiteaClient(config);

  const server = new McpServer({
    name: "gitea",
    version: VERSION,
  });

  registerTools(server, client);
  registerPrompts(server);

  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error(`maksit-gitea-cursor MCP ${VERSION} → ${client.baseUrl} (${formatPolicy(client.policy)})`);
}

main().catch((error) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(message);
  process.exit(1);
});
