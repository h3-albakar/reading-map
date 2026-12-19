import { describe, expect, it } from "vitest";
import { registerMapTools } from "../src/tools";

type Tool = { name: string; config: any };
function toolsFor(chatgpt: boolean): Tool[] {
  const out: Tool[] = [];
  const server = { registerTool: (name: string, config: unknown) => out.push({ name, config }) };
  registerMapTools(server as never, {}, chatgpt);
  return out;
}
const names = (t: Tool[]) => t.map((x) => x.name);

describe("tool list", () => {
  it("hides search and fetch from non-ChatGPT clients", () => {
    expect(names(toolsFor(false))).not.toContain("search");
    expect(names(toolsFor(false))).not.toContain("fetch");
    expect(names(toolsFor(false))).toContain("suggest_path");
  });
  it("shows search and fetch on the ChatGPT route", () => {
    expect(names(toolsFor(true))).toEqual(expect.arrayContaining(["search", "fetch"]));
  });
  it("puts the title inside every tool's annotations", () => {
    for (const t of toolsFor(true)) {
      expect(t.config.annotations.title, t.name).toBe(t.config.title);
    }
  });
  it("save_my_progress has no remove or note, and may overwrite", () => {
    const save = toolsFor(false).find((t) => t.name === "save_my_progress")!;
    expect(save.config.annotations.destructiveHint).toBe(true);
    const ops = JSON.stringify(save.config.inputSchema.toJSONSchema?.() ?? {});
    expect(ops).toContain("undone");
    expect(ops).not.toMatch(/"remove"|"note"/);
  });
  it("suggest_path is the first stop for 'where do I start'", () => {
    const d = toolsFor(false).find((t) => t.name === "suggest_path")!.config.description;
    expect(d.startsWith("Use first")).toBe(true);
  });
});
