// Adapted from pi/apps/p2/plugins/mcp/tools.ts (MIT).
// MCP tools as Durable tools, as pi exposes them by default: one tool per tool of the conversation's servers, named
// `mcp__<server>__<tool>`, callable only from code mode scripts. Each server is its own extension with its code mode
// namespace (`mcp__<server>`), whose description is the server's one-line summary; the full instructions come from
// `describeNamespace()`. A conversation works in one folder, so its tools are its lease's.
import {
  defineExtension,
  type Extension,
  type ToolRegistration,
} from "@earendil-works/pi-durable";
import {
  type CallToolResult,
  createMcpResultSchema,
  createMcpToolName,
  mcpNamespace,
  mcpServerSummary,
  normalizeMcpInputSchema,
  toMcpModelContent,
} from "@earendil-works/pi-mcp";
import type { Context } from "@alex/app/v1/node";
import type { Instance, Json } from "./contract.ts";

/** A call of `server`'s `tool` through the conversation's lease. */
export type McpCall = (
  request: {
    readonly server: string;
    readonly instance: string;
    readonly tool: string;
    readonly args: Record<string, Json>;
  },
  context: Context,
) => Promise<CallToolResult>;

/** The longest summary a server's namespace shows, as in pi. */
const MAX_SUMMARY_CHARS = 250;

/** The extensions of `instances`' tools, by key: one per server. */
export function mcpExtensions(
  instances: readonly Pick<
    Instance,
    "id" | "server" | "oauth" | "tools" | "instructions" | "description"
  >[],
  call: McpCall,
): Record<string, Extension> {
  const sorted = [...instances].sort((a, b) =>
    a.server < b.server ? -1 : a.server > b.server ? 1 : 0,
  );
  // Tools of several servers (or names) that sanitize to one name all get pi's hash suffix.
  const owners = new Map<string, Set<string>>();
  for (const { server, tools } of sorted)
    for (const tool of tools) {
      const plain = createMcpToolName(server, tool.name);
      const set = owners.get(plain) ?? new Set();
      set.add(JSON.stringify([server, tool.name]));
      owners.set(plain, set);
    }
  const nameOf = (server: string, tool: string) => {
    const plain = createMcpToolName(server, tool);
    return (owners.get(plain)?.size ?? 0) > 1
      ? createMcpToolName(server, tool, () => true)
      : plain;
  };
  return Object.fromEntries(
    sorted.map((instance) => {
      const { server } = instance;
      const summary = summaryOf(instance);
      const where = `Tools of the MCP server "${server}" (look them up with api("${mcpNamespace(server)}")).`;
      const signIn =
        instance.oauth && instance.tools.length === 0
          ? " It needs the user's sign-in: if it has no tools, ask the user to sign in from Settings, MCP servers."
          : "";
      return [
        `mcp:${server}`,
        defineExtension({
          name: `mcp:${server}`,
          namespace: {
            name: mcpNamespace(server),
            description: summary
              ? `${summary}\n${where}${signIn}`
              : `${where}${signIn}`,
            ...(instance.instructions === undefined
              ? {}
              : { instructions: instance.instructions }),
          },
          tools: instance.tools.map((tool): ToolRegistration => ({
            name: nameOf(server, tool.name),
            description:
              tool.description?.trim() ||
              tool.title ||
              `MCP tool ${tool.name} from server ${server}`,
            parameters: normalizeMcpInputSchema(tool.inputSchema),
            deferred: true,
            callers: ["tools"],
            // An interrupted call isn't repeated: the server may have acted on it.
            replay: "unsafe",
            structuredOutputSchema: createMcpResultSchema(tool.outputSchema),
            async execute(args, _api, context) {
              const result = await call(
                // Durable checked `args` against `parameters`, an object schema.
                {
                  server,
                  // Bound to the instance that listed the tool: a replacement refuses it.
                  instance: instance.id,
                  tool: tool.name,
                  args: args as Record<string, Json>,
                },
                context,
              );
              const content = await toMcpModelContent(server, result);
              if (
                result.isError &&
                !content.some((b) => b.type === "text" && b.text.trim() !== "")
              )
                content.push({
                  type: "text",
                  text: `MCP tool ${server}/${tool.name} returned an error`,
                });
              const { _meta: _dropped, ...whole } = result;
              return {
                output: content,
                isError: result.isError === true,
                details: { server, tool: tool.name },
                // The result arrived as JSON; its types are interfaces, without the index signature JsonValue asks for.
                structuredOutput: whole as unknown as Json,
              };
            },
          })),
        }),
      ];
    }),
  );
}

/** The server's summary as pi shows it: its first line, at most `MAX_SUMMARY_CHARS` characters. */
function summaryOf(
  instance: Pick<Instance, "description" | "instructions">,
): string {
  const characters = [
    ...mcpServerSummary(instance.description, instance.instructions),
  ];
  if (characters.length <= MAX_SUMMARY_CHARS) return characters.join("");
  return `${characters
    .slice(0, MAX_SUMMARY_CHARS - 1)
    .join("")
    .trimEnd()}…`;
}
