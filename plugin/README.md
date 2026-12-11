# Reading map: Claude Code plugin and skill upload

- `reading-map/`: the Claude Code plugin (`.claude-plugin/plugin.json`, `.mcp.json` with the remote connector, `skills/reading-map-helper/`).
- `.claude-plugin/marketplace.json`: makes this folder a one-plugin marketplace.
- `skill-upload/reading-map-helper/`: the skill alone, zip-ready for Claude (Customize, Skills, upload a zip of the `reading-map-helper` folder). `./sync.sh --zip` writes `reading-map-helper.zip`.
- `sync.sh`: copies the canonical `../skill/reading-map-helper/SKILL.md` into both places. Run it after editing the skill.

**Before use:** open `reading-map/.mcp.json` and replace `https://reading-map-mcp.<account>.workers.dev/mcp` with the URL printed by `wrangler deploy` (see `../connector/README.md`). Until then the plugin's skill still works by building links by hand.

Install from this folder:

```sh
claude plugin validate ./plugin
claude plugin marketplace add ./plugin
claude plugin install reading-map@reading-map
```
