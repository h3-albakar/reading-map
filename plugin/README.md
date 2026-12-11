# Reading map: Claude Code plugin and skill upload

- `reading-map/`: the Claude Code plugin (`.claude-plugin/plugin.json`, `.mcp.json` with the remote connector, `skills/reading-map-helper/`).
- `.claude-plugin/marketplace.json`: makes this folder a one-plugin marketplace.
- `skill-upload/reading-map-helper/`: the skill alone, zip-ready for Claude (Customize, Skills, upload a zip of the `reading-map-helper` folder). `./sync.sh --zip` writes `reading-map-helper.zip`.
- `sync.sh`: copies the canonical `../skill/reading-map-helper/SKILL.md` into both places. Run it after editing the skill.

The connector is live at `https://reading-map-mcp.h3-albakar.workers.dev/mcp` (no sign-in; stores nothing unless you turn on sync). To use it in the Claude app: Customize → Connectors → Add custom connector, paste that URL. In ChatGPT (Plus and up, developer mode): add a custom MCP server with that URL and no auth.

Install from this folder:

```sh
claude plugin validate ./plugin
claude plugin marketplace add ./plugin
claude plugin install reading-map@reading-map
```
