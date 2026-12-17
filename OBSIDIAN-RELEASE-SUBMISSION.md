---
file-role: arcadia
status: draft
notebook: The Study
created: 2026-05-28
updated: 2026-06-10
---

# Obsidian Community Plugins Submission

This file contains the entry to add to `community-plugins.json` in the
`obsidianmd/obsidian-releases` repository. Submit as a PR when ready.

## Steps

1. Fork https://github.com/obsidianmd/obsidian-releases
2. Edit `community-plugins.json`: add the entry below to the array (alphabetical by id)
3. Open a PR titled: "Add plugin: Arcadia Connect"
4. Wait for review (typically 1 to 4 weeks)

The plugin must have:
- [x] `manifest.json` at repo root
- [x] A release tagged with the bare version (for example `1.2.14`, no `v` prefix) with `main.js`, `manifest.json`, `styles.css` attached
- [x] README with description and usage instructions
- [x] No `main.js` hardcoded in the repo root required (release assets serve as the source)

## community-plugins.json Entry

```json
{
  "id": "arcadia-connect",
  "name": "Arcadia Connect",
  "author": "Peter J. Carter",
  "description": "Personal CRM: @-mention contacts in notes, log interactions, manage a deal pipeline, and get AI-powered follow-up suggestions.",
  "repo": "Arcadia-Studio/obsidian-arcadia-connect"
}
```

Add this entry into the array in `community-plugins.json`, maintaining alphabetical order by `id`.

## PR Template

**Title:** Add plugin: Arcadia Connect

**Body:**
```
## Plugin submission: Arcadia Connect

**Plugin ID:** arcadia-connect
**Name:** Arcadia Connect
**Author:** Peter J. Carter
**Repo:** Arcadia-Studio/obsidian-arcadia-connect

### Description
Personal CRM layer for your vault. Link people across notes with @-mentions, log interactions,
manage a deal pipeline, and get AI-powered follow-up suggestions without leaving your notes.

### Checklist
- [x] I have read the plugin developer guidelines
- [x] manifest.json is at the repo root
- [x] A release exists with main.js, manifest.json, and styles.css attached
- [x] The plugin does not use eval() or other prohibited APIs
- [x] The plugin does not phone home (AI calls go directly from user's Obsidian to their chosen AI provider using their own API key)
```
