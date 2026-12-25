import type { Json } from "../mcp.ts";
import { GUIDE_TOPICS, guideStep, MCP_GUIDE, PLAN_PROMPT, READ_SCOPE, SAVED_COPY } from "./text.ts";

// These are choices a person makes in the host. Reading one never selects a
// profile, loads a project, follows a link or invokes a RightNow tool.
export const GUIDE_CAPABILITIES = {
  resources: { listChanged: false, subscribe: false },
  prompts: { listChanged: false },
};

const prompts = [
  {
    name: "rightnow_plan",
    title: "Plan an optimization",
    description: "Plan with only the details you share. No tools or service calls.",
    text: PLAN_PROMPT,
  },
  {
    name: "rightnow_continue",
    title: "Check an existing run",
    description: "Recover the original run and workspace without submitting another request.",
    text: [
      "Help me check a RightNow run. Ask one question at a time. Confirm the exact run ID and original workspace with me.",
      "Never repeat Start, list runs, change workspaces or guess an ID. Show what would be sent and ask before any service read.",
      "With my permission, check rightnow_whoami. Stop unless data.kit_key is null and the original workspace matches.",
      READ_SCOPE.replaceAll("--", ""),
      "Only with my approval for that run, use rightnow_run once with status-only true, workspace-id and workspace. Keep all original checks.",
      "Report the status and stop. Do not infer a gain, authorize payment, stop the run or download a kit.",
    ].join(" "),
  },
  {
    name: "rightnow_review_kit",
    title: "Review a saved kit check",
    description: "Read an earlier local result without measuring again or sending it.",
    text: [
      "Help me review a saved RightNow kit check. Ask one question at a time. Confirm the same kit and model folders on the original machine.",
      "Describe the local reads and ask before inspecting anything. With my permission use only rightnow_kit_verify with dir, model and last:true. Omit post.",
      "If a check is running, report its status and stop. A saved result describes an earlier measurement.",
      SAVED_COPY,
      "Never start a check, send a report, download, serve or switch anything.",
    ].join(" "),
  },
];

const mimeType = "text/markdown";
const stepUri = (n: string) => "rightnow://guide/" + n;
const resources = GUIDE_TOPICS.map(([n, topic]) => ({
  name: "guide-step-" + n, title: n + ". " + topic, uri: stepUri(n), mimeType,
}));

const invalid = () => ({ error: { code: -32602, message: "Invalid guide request." } });
const object = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);

/**
 * Only bundled, exact names are readable. No URI resolution. `said` turns each command line of a step into its tool
 * call (src/mcp.ts).
 */
export function guideRequest(method: string, params?: Record<string, unknown>, said: (text: string) => string = (t) => t): { result: Json } | { error: Json } | undefined {
  switch (method) {
    case "resources/list":
    case "resources/templates/list":
    case "prompts/list":
      // All entries fit in one reply. We never issue a cursor.
      if (params !== undefined && (!object(params) || params.cursor !== undefined)) return invalid();
      if (method === "resources/list") return { result: { resources } };
      if (method === "resources/templates/list") return { result: { resourceTemplates: [] } };
      return { result: { prompts: prompts.map(({ name, title, description }) => ({ name, title, description, arguments: [] })) } };
    case "resources/read": {
      const uri = params?.uri;
      if (typeof uri !== "string") return invalid();
      const step = GUIDE_TOPICS.find(([n]) => stepUri(n) === uri);
      const text = step && guideStep(Number(step[0]), MCP_GUIDE);
      if (!text) return { error: { code: -32002, message: "Guide step not found." } };
      return { result: { contents: [{ uri, mimeType, text: said(text) }] } };
    }
    case "prompts/get": {
      const prompt = prompts.find(p => p.name === params?.name);
      const args = params?.arguments;
      if (!prompt || (args !== undefined && (!object(args) || Object.keys(args).length))) return invalid();
      return { result: { description: prompt.description, messages: [
        { role: "user", content: { type: "text", text: prompt.text } },
      ] } };
    }
  }
}
