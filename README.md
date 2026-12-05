# n8n-nodes-tuesday

[n8n](https://n8n.io) community nodes for [Tuesday](https://github.com/jdanna/Tuesday), the self-hosted work manager.

- **Tuesday** reads and writes boards, columns, groups, items, subitems, comments, files, notebooks, workspaces and members.
- **Tuesday Trigger** starts a workflow when items change. It subscribes to Tuesday's outgoing webhooks for you and checks
  their signatures.

Both nodes can be used as tools by n8n's AI Agent.

## Requirements

- A Tuesday server and an API key from it (Settings → API keys).
- n8n 2.x. The nodes are tested with n8n 2.50.

## Install

The package is not on npm yet, so n8n's Community Nodes screen can't install it. Install it by hand from this
repository.

### Build the package

Use Node 22.13 or later.

```bash
git clone https://github.com/jdanna/Tuesday-n8n.git
cd Tuesday-n8n
npm install
npm run build
npm pack        # writes n8n-nodes-tuesday-0.1.0.tgz
```

### Install it into n8n

n8n loads community nodes from the `nodes` folder in its data folder (`~/.n8n/nodes`).

**n8n installed with npm:**

1. Copy the package into the folder:

   ```bash
   mkdir -p ~/.n8n/nodes
   cp n8n-nodes-tuesday-0.1.0.tgz ~/.n8n/nodes/
   ```

2. Install it:

   ```bash
   cd ~/.n8n/nodes
   npm install --omit=dev --legacy-peer-deps ./n8n-nodes-tuesday-0.1.0.tgz
   ```

3. Restart n8n.

**n8n in Docker** (the official image; replace `n8n` with your container's name):

1. Copy the package into the container:

   ```bash
   docker exec n8n mkdir -p /home/node/.n8n/nodes
   docker cp n8n-nodes-tuesday-0.1.0.tgz n8n:/home/node/.n8n/nodes/
   ```

2. Install it:

   ```bash
   docker exec -w /home/node/.n8n/nodes n8n npm install --omit=dev --legacy-peer-deps ./n8n-nodes-tuesday-0.1.0.tgz
   ```

3. Restart the container: `docker restart n8n`.

Keep `/home/node/.n8n` on a volume, or the node is gone when the container is recreated.

`--legacy-peer-deps` is necessary. n8n already provides `n8n-workflow`, the package's peer dependency. Without the
flag, npm tries to install it again, with native modules that fail to build.

After the restart, search for **Tuesday** in the node panel. To update, build and pack a newer version, then repeat the
steps.

### For development: load the build folder

Point n8n at `dist/` instead: set `N8N_CUSTOM_EXTENSIONS=/path/to/Tuesday-n8n/dist`, or in Docker mount `dist/` at
`/custom/n8n-nodes-tuesday` and set `N8N_CUSTOM_EXTENSIONS=/custom`. Run `npm run build` and restart n8n after each
change.

## Credential

| Field | |
|---|---|
| Tuesday URL | Where people open Tuesday, e.g. `https://tuesday.example.com` (the node adds `/api/v1`). Inside a Docker network, the API's address works too, e.g. `http://api:8000`. |
| API Key | A key from Tuesday's Settings → API keys (`tsk_…`). The node acts as the key's owner, with their access. A read-only key works for reads only, and a key limited to one workspace sees only that workspace. |
| Ignore SSL Issues | For self-signed certificates. |

The HTTP Request node can use this credential as a predefined credential type (*Tuesday API*). Use it for any endpoint
the node doesn't cover, such as automations, the inbox, panes or exports.

## Operations

Items are Tuesday's rows. Boards, items and notebooks can be picked from a list, pasted as a Tuesday link, or given by ID.

| Resource | Operations |
|---|---|
| Board | Create (from a template or a copy of another board, in a folder, shared or private), Delete (to the trash), Get, Get Many, Update |
| Column | Create (labels for status and tag columns, the linked board for connections, other settings as JSON), Delete, Get Many, Update |
| Group | Create, Delete (its items go to the trash), Get Many, Update |
| Item | Create, Create or Update, Delete (to the trash), Duplicate, Get, Get Many, Get History, Move (to a group, or to another board), Update, Click Button |
| Subitem | Create, Get Many. Subitems are items, so the Item operations update, move and delete them. |
| Comment | Create (with mentions, which notify people, and replies), Delete, Get Many, Update |
| File | Upload (to a Files column), Download (one file, or every file in an item's column) |
| Notebook | Create, Delete, Get, Get Many, Update (rename; replace the text, or add to its start or end) |
| Workspace | Get Many, Search Items (by name, across boards) |
| Member | Get Many, Get Me |

Restoring from the trash isn't offered; do that in Tuesday.

### Column values

Item Create, Update and Create or Update, and Subitem Create, list the board's columns as fields. **Map Automatically**
matches input fields to columns by name, ignoring case. **Map Each Column Manually** sets each column on its own.
Values are sent by column ID, so renaming a column doesn't break a workflow. Columns Tuesday computes (formulas, lookups,
auto numbers, created/updated, buttons) aren't listed; File → Upload fills Files columns.

| Column | Value |
|---|---|
| Status, dropdown | A label. Unknown labels are added unless the column's settings turn that off; when they do, the field is a list of the labels. |
| Tags | Labels, comma-separated, or a list. |
| People | Emails, names or user IDs, comma-separated. `me` is the key's owner. |
| Connection | Names or IDs of items on the linked board, comma-separated. |
| Date | A date, or a range as `start/end`. A date column without times keeps the day the value names. |
| Time tracking | `1h 30m`, `1:30` or hours; `start` or `stop` runs the timer. |
| Checkbox, number, rating | As is. |

An empty value leaves the column alone. Turn on **Clear Empty Values** to clear it instead. When Tuesday refuses a
value, the error names the column and the reason, e.g. `Owner: 'x@example.com' is not a member of this workspace`.

**Create or Update** finds the item whose match column equals the incoming value. It updates that item, or creates one if
none matches. If several match, it fails unless **Update All Matches** is on. Each output item has
`_action: created | updated`.

### Reading items

**Output** chooses the shape:

- **Simple** (the default): each column by name, with readable values (labels, people's names, linked items' names),
  next to the item's `id`, `number`, `title`, `group`, `url` and times.
- **Raw**: values keyed by column ID, as Tuesday stores them.
- **Both**: the raw values plus the readable fields.

**Get Many** options:

- **Filters**: conditions on a column, joined by *and* or *or*. A condition can also test the item's group, its times
  and who created or last updated it. Dates take `2026-05-20` or days counted from today (`today`, `today-7`,
  `today+3`), read in the **Timezone** option (UTC by default).
- **Sort**, **Search** and **Group**.
- **Return All** pages through a large board 500 items at a time.

When an item comes from a list, its `url` is built from the credential's Tuesday URL. With `http://api:8000` that link
won't open in a browser, so use the public address when the links matter.

### Notebooks

A notebook's text is Markdown. `{{row:<item id>}}` and `{{board:<board id>}}` link items and boards: Tuesday shows each
by name to people who can see it. Adding to the start or end re-reads the text and retries if someone else saved in the
meantime, so concurrent edits aren't lost.

## Tuesday Trigger

| Parameter | |
|---|---|
| Scope | **One Board**, or **Whole Workspace** (workspace admins only; private boards are left out). |
| Events | Item Created, Updated, Deleted, Restored, Moved; Button Clicked; Comment Created; Record Changed (integration records). |
| Only When These Columns Change | For Item Updated. |
| Button | For Button Clicked: only this button. |
| Ignore Changes Made by This Credential | Skips events caused through the API by the key's owner, so a workflow that writes back to the board doesn't trigger itself. |
| Output | **Simple**: the event, who did it, the board, the item as Simple output shows it, and `changes` (column, old, new). **Raw**: the payload as Tuesday sends it. |

Activating the workflow creates a webhook in Tuesday (Settings → Webhooks, named "n8n: <workflow>"). Deactivating
deletes it. Tuesday must be able to reach n8n's production webhook URL; set n8n's `WEBHOOK_URL` if n8n is behind a
proxy.

**Permissions.**

- Workspace admins can subscribe to any board or to the whole workspace.
- A member who can edit a board can subscribe to that board with their own key.
- Restricted members can't subscribe, because a payload holds the whole item. Ask an admin instead.
- A member's webhook stops delivering if they lose access to the board.

**Delivery.** Each request is signed (`X-Tuesday-Signature`, HMAC-SHA256 with the webhook's secret), and the trigger
refuses unsigned or altered requests with 401. Delivery is at least once, so each run carries `delivery_id` for
deduplication. Events the options filter out are acknowledged without running the workflow, and so are Tuesday's test
pings.

## Development

```bash
npm install
npm run build          # n8n-node build → dist/
npm test               # Vitest: mapping, filters, output, signatures, descriptions, API types
npm run typecheck
npm run lint           # n8n's community node rules (strict mode)
npm run dev            # n8n with these nodes, reloading on change (n8n-node dev)
```

To try the nodes against a Tuesday dev stack, check out Tuesday next to this repository (`../Tuesday`) and run
`scripts/dev.sh n8n` there. It builds this package and starts n8n at http://localhost:5678. The credential's Tuesday
URL is then `http://api:8000`.

### Files shared with Tuesday

`tuesday/` holds copies of three files from Tuesday's `backend/tests/shared/`:

| File | Used for |
|---|---|
| `openapi.json` | Tuesday's API schema. `nodes/Tuesday/api-types.ts` is generated from it. |
| `webhook_signatures.json` | Signature test cases. The trigger's `signature.ts` must agree with Tuesday's `services/webhooks.py`. |
| `palette.json` | Tuesday's named colors. |

After a Tuesday change to the API, webhooks or palette, run `npm run sync:tuesday`. It copies the files from `../Tuesday`
(or from `TUESDAY_DIR`) and regenerates the API types. Then run `npm test`.

## License

MIT
