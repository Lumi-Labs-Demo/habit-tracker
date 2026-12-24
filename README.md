## Build Habit Tracker in Notion

Copy this prompt into your coding agent. Fill in **Context** or let the agent ask for the missing details. [View the source repository](https://github.com/Lumi-Labs-Demo/habit-tracker).

```text
Build and deploy a custom block in Notion. If I haven’t described what to build, ask first.

Context
- Block: Habit Tracker
- Workspace ID: <your Notion workspace ID>
- Target: <existing custom block or custom page URL>
- Parent for any new databases: <Notion page URL, if needed>

Read all seven steps before starting. Use the repository in Step 7 as the source of truth, not the starter UI. Ask for missing context before making changes.

1. Set up
   Read https://developers.notion.com/custom-blocks/quickstart.
   Install the Notion CLI (ntn) if missing. Otherwise run `ntn update`.

2. Log in to the workspace
   Use `ntn login` with the workspace ID in Context. Confirm the active workspace and use it for every CLI command.

3. Build
   Create a new Worker from the custom template in a fresh directory:
   ntn workers new habit-tracker --template custom
   cd habit-tracker
   Read AGENTS.md in both projects. Bring over the repository’s Worker declaration, frontend, assets and required dependencies. Keep the new Worker identity. Never reuse another workspace’s workers.json, IDs, credentials or private data.
   Inspect src/index.ts and the UI for the schema and permissions. Reuse compatible databases I identify. Create any missing databases under the approved parent and bind each key to the correct data source and property IDs. Do not overwrite existing data.

4. Verify locally
   Run the project checks and `ntn workers customblocks dev`. Test the main workflow, empty states and applicable data interactions in the dev shell using local test data.

5. Deploy
   Run `ntn workers deploy` from the new project. Connect the deployed definition to the existing target in Context and attach all required bindings. Preserve unrelated bindings and permissions.

6. Verify deploy
   Read back the deployed definition and instance bindings. Test the main workflow in Notion with the actual data sources. Use disposable records for authorized write tests and remove them afterward. Report the Notion URL, verified behavior and any remaining setup.

7. Build from this repository and verify completeness
   https://github.com/Lumi-Labs-Demo/habit-tracker
   Confirm the deployed Habit Tracker matches this repository’s implementation, not the template. Check that all necessary databases and pages are connected. Fix any gaps and repeat verification after changes.
   Required Notion data sources (binding key → database):
   - habits → Habits
   - log → Habits Log
   Match property names, types and select options to the code. Create relation targets before wiring relations. Do not assume an external sync is connected.

Guides
SDK: https://developers.notion.com/custom-blocks/overview
Dev shell: https://developers.notion.com/custom-blocks/guides/preview
```

---

<!-- Generated from workers/templates/custom-blocks/README.template.md. Run npm run agents:sync to update. -->

# Habit tracker custom block

Build your own interface inside Notion with this template.

## Prerequisites

- Node.js 22+ and npm 10+.
- The [Notion CLI (`ntn`)](https://developers.notion.com/cli/get-started/installation).
- A Notion workspace.

## Set up

pnpm is recommended for new projects; npm also works.

From this template’s directory, install dependencies:

```sh
pnpm install
```

## Deploy and share

Deploy the block to use it in Notion:

```sh
ntn login
ntn workers deploy --name habit-tracker
```

Insert the deployed block into a Notion page. Share the page so others can
use the block.

Deploy again to publish later changes.

## Develop locally

Use the dev shell to verify changes locally with sample data before you deploy:

```sh
ntn workers customblocks dev
```

The CLI fetches the dev shell as needed. Open the shell URL printed by the command.

## Agent instructions

The full custom block guide ships in `@notionhq/workers`, so updating that
package updates the guidance.
