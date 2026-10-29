import type {
	IDataObject,
	ILoadOptionsFunctions,
	INodeListSearchItems,
	INodeListSearchResult,
	INodePropertyOptions,
	ResourceMapperFields,
} from 'n8n-workflow';
import type { BoardDetail, Field } from './shared';
import { mapperFields, ROW_META } from './shared';
import { api, baseUrl, Lookups } from './transport';

type Workspace = { id: string; name: string };

function param(ctx: ILoadOptionsFunctions, name: string): string {
	try {
		const value = ctx.getCurrentNodeParameter(name, { extractValue: true });
		return typeof value === 'string' ? value.trim() : '';
	} catch {
		return '';
	}
}

async function workspaces(ctx: ILoadOptionsFunctions): Promise<Workspace[]> {
	return ((await api(ctx, 'GET', '/me')).workspaces as Workspace[]) ?? [];
}

/** Something from each workspace the key can reach, skipping ones it can't read (a key limited to one workspace). */
async function fromEach<T>(
	ctx: ILoadOptionsFunctions,
	path: (ws: Workspace) => string,
): Promise<Array<[Workspace, T[]]>> {
	const all = await workspaces(ctx);
	const lists = await Promise.all(
		all.map((ws) => api<T[]>(ctx, 'GET', path(ws)).catch(() => [] as T[])),
	);
	return all.map((ws, n) => [ws, lists[n]]);
}

function matches(name: string, filter?: string): boolean {
	return !filter || name.toLowerCase().includes(filter.toLowerCase());
}

/** The board an item-based parameter (or a board one) points at. */
async function boardOf(
	ctx: ILoadOptionsFunctions,
	lookups: Lookups,
	...params: string[]
): Promise<BoardDetail | undefined> {
	for (const name of params) {
		const id = param(ctx, name);
		if (!id) continue;
		if (name.toLowerCase().includes('board')) return lookups.board(id);
		const row = await api(ctx, 'GET', `/rows/${id}`, undefined, { format: 'values' });
		return lookups.board(row.board_id as string);
	}
	return undefined;
}

function columnOptions(fields: Field[]): INodePropertyOptions[] {
	return fields.map((f) => ({ name: f.name, value: f.id, description: f.type }));
}

async function boardList(
	ctx: ILoadOptionsFunctions,
	filter?: string,
): Promise<INodeListSearchItems[]> {
	const base = await baseUrl(ctx);
	const lists = await fromEach<IDataObject>(ctx, (ws) => `/workspaces/${ws.id}/boards`);
	const several = lists.length > 1;
	return lists.flatMap(([ws, boards]) =>
		boards
			.filter((b) => matches(b.name as string, filter))
			.map((b) => ({
				name: several ? `${b.name as string} (${ws.name})` : (b.name as string),
				value: b.id as string,
				url: `${base}/boards/${b.id as string}`,
			})),
	);
}

export const listSearch = {
	async searchWorkspaces(
		this: ILoadOptionsFunctions,
		filter?: string,
	): Promise<INodeListSearchResult> {
		return {
			results: (await workspaces(this))
				.filter((ws) => matches(ws.name, filter))
				.map((ws) => ({ name: ws.name, value: ws.id })),
		};
	},

	async searchBoards(this: ILoadOptionsFunctions, filter?: string): Promise<INodeListSearchResult> {
		return { results: await boardList(this, filter) };
	},

	async searchItems(this: ILoadOptionsFunctions, filter?: string): Promise<INodeListSearchResult> {
		if (!filter?.trim()) return { results: [] };
		const base = await baseUrl(this);
		const lists = await fromEach<IDataObject>(
			this,
			(ws) => `/workspaces/${ws.id}/search?q=${encodeURIComponent(filter)}&limit=50`,
		);
		return {
			results: lists.flatMap(([, rows]) =>
				rows.map((r) => ({
					name: `${(r.title as string) || 'Untitled'} (${r.board_name as string})`,
					value: r.id as string,
					url: `${base}/rows/${r.id as string}`,
				})),
			),
		};
	},

	async searchNotebooks(
		this: ILoadOptionsFunctions,
		filter?: string,
	): Promise<INodeListSearchResult> {
		const base = await baseUrl(this);
		const lists = await fromEach<IDataObject>(this, (ws) => `/workspaces/${ws.id}/notebooks`);
		const several = lists.length > 1;
		return {
			results: lists.flatMap(([ws, notebooks]) =>
				notebooks
					.filter((n) => matches(n.name as string, filter))
					.map((n) => ({
						name: several ? `${n.name as string} (${ws.name})` : (n.name as string),
						value: n.id as string,
						url: `${base}/notebooks/${n.id as string}`,
					})),
			),
		};
	},
};

export const loadOptions = {
	async getBoards(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
		return (await boardList(this)).map(({ name, value }) => ({ name, value }));
	},

	async getButtonColumns(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
		const lookups = new Lookups(this);
		const [board, types] = await Promise.all([
			boardOf(this, lookups, 'itemId', 'boardId'),
			lookups.fieldTypes(),
		]);
		return columnOptions((board?.fields ?? []).filter((f) => types.get(f.type)?.clickable));
	},

	async getColumns(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
		return columnOptions((await boardOf(this, new Lookups(this), 'boardId'))?.fields ?? []);
	},

	async getColumnTypes(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
		const meta = await api(this, 'GET', '/meta');
		return (meta.field_types as IDataObject[])
			.filter((t) => t.key !== 'record' && t.key !== 'record_field')
			.map((t) => ({
				name: t.label as string,
				value: t.key as string,
				description: t.description as string,
			}));
	},

	async getFileColumns(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
		const lookups = new Lookups(this);
		const [board, types] = await Promise.all([
			boardOf(this, lookups, 'itemId'),
			lookups.fieldTypes(),
		]);
		return columnOptions((board?.fields ?? []).filter((f) => types.get(f.type)?.accepts_uploads));
	},

	async getFilterColumns(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
		const lookups = new Lookups(this);
		const [board, types] = await Promise.all([
			boardOf(this, lookups, 'boardId'),
			lookups.fieldTypes(),
		]);
		const columns = (board?.fields ?? []).filter((f) => types.get(f.type)?.has_value !== false);
		return [...columnOptions(columns), ...ROW_META];
	},

	async getFolders(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
		const workspace =
			param(this, 'workspaceId') ||
			(await boardOf(this, new Lookups(this), 'boardId'))?.workspace_id;
		if (!workspace) return [];
		const folders = await api<IDataObject[]>(this, 'GET', `/workspaces/${workspace}/folders`);
		return [
			{ name: '(None)', value: '' },
			...folders.map((f) => ({ name: f.name as string, value: f.id as string })),
		];
	},

	async getGroups(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
		const board = await boardOf(this, new Lookups(this), 'boardId', 'itemId');
		return (board?.groups ?? []).map((g) => ({ name: g.name, value: g.id }));
	},

	async getMembers(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
		const seen = new Map<string, INodePropertyOptions>();
		for (const [, members] of await fromEach<IDataObject>(
			this,
			(ws) => `/workspaces/${ws.id}/members`,
		)) {
			for (const m of members) {
				if (!m.deactivated)
					seen.set(m.id as string, {
						name: m.name as string,
						value: m.id as string,
						description: m.email as string,
					});
			}
		}
		return [...seen.values()];
	},

	async getPresets(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
		const board = await boardOf(this, new Lookups(this), 'boardId');
		return [
			{ name: '(None)', value: '' },
			...(board?.presets ?? []).map((p) => ({ name: p.name, value: p.id })),
		];
	},

	async getTargetGroups(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
		const board = await boardOf(this, new Lookups(this), 'targetBoardId');
		return [
			{ name: '(First Group)', value: '' },
			...(board?.groups ?? []).map((g) => ({ name: g.name, value: g.id })),
		];
	},

	async getTemplates(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
		const meta = await api(this, 'GET', '/meta');
		return (meta.board_templates as IDataObject[]).map((t) => ({
			name: t.label as string,
			value: t.key as string,
			description: (t.columns as string[]).join(', ') || 'Just a name column',
		}));
	},
};

const NO_COLUMNS = 'This board has no columns to set besides the name';

export const resourceMapping = {
	/** Columns of the item's board: by Board (create, create or update) or by Item (update). A new item's name has its own
	 *  parameter, so create leaves the name column out. */
	async getItemColumns(this: ILoadOptionsFunctions): Promise<ResourceMapperFields> {
		const lookups = new Lookups(this);
		const operation = param(this, 'operation');
		const board = await boardOf(
			this,
			lookups,
			...(operation === 'update' ? ['itemId'] : ['boardId']),
		);
		if (!board) return { fields: [], emptyFieldsNotice: 'Choose a board first' };
		const fields =
			operation === 'create' ? board.fields.filter((f) => !f.is_primary) : board.fields;
		return {
			fields: mapperFields(fields, await lookups.fieldTypes()),
			emptyFieldsNotice: NO_COLUMNS,
		};
	},

	async getSubitemColumns(this: ILoadOptionsFunctions): Promise<ResourceMapperFields> {
		const lookups = new Lookups(this);
		const parent = await boardOf(this, lookups, 'parentId');
		if (!parent) return { fields: [], emptyFieldsNotice: 'Choose the parent item first' };
		if (!parent.subitems_board) {
			return {
				fields: [],
				emptyFieldsNotice:
					'Items on this board have no subitems yet: the first one is created with just its name, after which its other columns show here',
			};
		}
		const board = await lookups.board(parent.subitems_board.id);
		return {
			fields: mapperFields(
				board.fields.filter((f) => !f.is_primary),
				await lookups.fieldTypes(),
			),
			emptyFieldsNotice: NO_COLUMNS,
		};
	},
};
