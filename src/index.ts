import { McpServer } from "@modelcontextprotocol/sdk/server/mcp";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio";
import { z } from "zod";
import { appConfig } from "./config";
import { FileBrowserClient } from "./filebrowserClient";

const server = new McpServer(
  {
    name: "raspi-filebrowser",
    version: "1.0.0",
    description: "Expose Raspberry Pi File Browser storage over MCP tools",
  },
  {
    capabilities: { logging: {} },
  },
);

const client = new FileBrowserClient(appConfig);

const pathSchema = z
  .string()
  .describe("Path relative to agenctic_storage (omit leading slash)")
  .min(1);

server.registerTool(
  "list_pi_objects",
  {
    title: "List Raspberry Pi Objects",
    description: "List files and folders under agenctic_storage",
    inputSchema: z
      .object({
        path: z
          .string()
          .describe("Optional path relative to root; defaults to agenctic_storage")
          .optional(),
      })
      .default({}),
  },
  async ({ path }) => {
    const entries = await client.list(path);
    const body = entries
      .map((entry) => `${entry.isDir ? "DIR " : "FILE"} ${entry.path} ${entry.size ?? "?"}`)
      .join("\n");

    return {
      content: [
        {
          type: "text",
          text: body || "(empty)",
        },
      ],
    };
  },
);

server.registerTool(
  "read_pi_file",
  {
    title: "Read Raspberry Pi File",
    description: "Download a file from the Raspberry Pi storage",
    inputSchema: z.object({
      path: pathSchema,
    }),
  },
  async ({ path }) => {
    const file = await client.download(path);
    return {
      content: [
        {
          type: "text",
          text: JSON.stringify(file, null, 2),
        },
      ],
    };
  },
);

server.registerTool(
  "write_pi_file",
  {
    title: "Write Raspberry Pi File",
    description: "Create or overwrite a file using UTF-8 or base64 content",
    inputSchema: z.object({
      path: pathSchema,
      content: z.string().describe("File content"),
      encoding: z
        .enum(["utf8", "utf-8", "base64"])
        .default("utf8")
        .describe("utf8 (default) or base64"),
      override: z.boolean().default(true).describe("Allow overwriting existing files"),
    }),
  },
  async ({ path, content, encoding, override }) => {
    const normalizedEncoding = encoding === "utf-8" ? "utf8" : encoding;
    const entry = await client.upload(path, content, normalizedEncoding as BufferEncoding | "base64", override);
    return {
      content: [
        {
          type: "text",
          text: `Stored ${entry.path}`,
        },
      ],
    };
  },
);

server.registerTool(
  "create_pi_directory",
  {
    title: "Create Raspberry Pi Directory",
    description: "Create a folder under agenctic_storage",
    inputSchema: z.object({
      path: pathSchema.describe("Directory path relative to root"),
    }),
  },
  async ({ path }) => {
    const entry = await client.createDirectory(path);
    return {
      content: [
        {
          type: "text",
          text: `Created directory ${entry.path}`,
        },
      ],
    };
  },
);

server.registerTool(
  "delete_pi_path",
  {
    title: "Delete Raspberry Pi Path",
    description: "Delete a file or folder",
    inputSchema: z.object({
      path: pathSchema,
    }),
  },
  async ({ path }) => {
    const result = await client.delete(path);
    return {
      content: [
        {
          type: "text",
          text: result.status,
        },
      ],
    };
  },
);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((error) => {
  console.error("MCP server failed", error);
  process.exit(1);
});
