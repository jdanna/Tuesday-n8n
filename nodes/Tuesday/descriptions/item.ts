import type {
	IDataObject,
	IExecuteFunctions,
	INodeProperties,
	ResourceMapperValue,
} from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';
import type { FilterCondition, Output } from '../shared';
import { FORMATS, OPERATORS, buildFilters, columnValues, shapeRow } from '../shared';
import type { Lookups } from '../transport';
import { api, queryRows } from '../transport';
import type { Operation } from './common';
import {
	boardParam,
	itemParam,
	json,
	locator,
	operations,
	outputParam,
	returnAllParams,
	show,
} from './common';

const R = 'item';

function columnsParam(
	mode: 'add' | 'upsert',
	operation: string,
	valuesLabel: string,
): INodeProperties {
	return {
		displayName: 'Columns',
		name: 'columns',
		type: 'resourceMapper',
		noDataExpression: true,
		default: { mappingMode: 'defineBelow', value: null },
		required: true,
		typeOptions: {
			loadOptionsDependsOn: ['boardId.value', 'itemId.value'],
			resourceMapper: {
				resourceMapperMethod: 'getItemColumns',
				mode,
				valuesLabel,
				fieldWords: { singular: 'column', plural: 'columns' },
				addAllFields: true,
				multiKeyMatch: false,
				supportAutoMap: true,
				matchingFieldsLabels: {
					title: 'Column to Match On',
					description:
						'The item whose value in this column matches is updated; if none matches, an item is created',
					hint: 'Text, number, date, email, link and status columns can be matched on',
				},
			},
		},
		displayOptions: show(R, operation),
	};
}

const clearEmpty: INodeProperties = {
	displayName: 'Clear Empty Values',
	name: 'clearEmpty',
	type: 'boolean',
	default: false,
	description:
		'Whether a mapped column left empty clears the cell. Otherwise empty values leave it as it is.',
};

const group: INodeProperties = {
	displayName: 'Group Name or ID',
	name: 'groupId',
	type: 'options',
	typeOptions: {
		loadOptionsMethod: 'getGroups',
		loadOptionsDependsOn: ['boardId.value', 'itemId.value'],
	},
	default: '',
	description:
		'Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>',
};
const groupOption = (description: string): INodeProperties => ({ ...group, description });

const presetOption: INodeProperties = {
	displayName: 'Preset Name or ID',
	name: 'presetId',
	type: 'options',
	typeOptions: { loadOptionsMethod: 'getPresets', loadOptionsDependsOn: ['boardId.value'] },
	default: '',
	description:
		'Start a new item from one of the board’s presets (its values and subitems). Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
};

export const itemDescription: INodeProperties[] = [
	operations(
		R,
		[
			[
				'Click Button',
				'clickButton',
				'Click a button column on an item',
				'Click a button column, running its automations',
			],
			['Create', 'create', 'Create an item'],
			[
				'Create or Update',
				'upsert',
				'Create or update an item',
				'Update the item matching a column’s value, or create one',
			],
			['Delete', 'delete', 'Delete an item', 'Move an item to the trash'],
			['Duplicate', 'duplicate', 'Duplicate an item', 'Copy an item with its values and subitems'],
			['Get', 'get', 'Get an item'],
			[
				'Get History',
				'getHistory',
				'Get an item’s history',
				'Get the changes made to an item, newest first',
			],
			['Get Many', 'getAll', 'Get many items', 'Get a board’s items, filtered and sorted'],
			['Move', 'move', 'Move an item', 'Move an item to another group or board'],
			['Update', 'update', 'Update an item', 'Change an item’s column values or group'],
		],
		'create',
	),
	boardParam(show(R, 'create', 'upsert', 'getAll')),
	itemParam(show(R, 'get', 'update', 'delete', 'duplicate', 'move', 'clickButton', 'getHistory')),
	{
		displayName: 'Name',
		name: 'name',
		type: 'string',
		required: true,
		default: '',
		description: 'The item’s name (its board’s first column)',
		displayOptions: show(R, 'create'),
	},
	columnsParam('add', 'create', 'Other Columns'),
	columnsParam('add', 'update', 'Columns to Change'),
	columnsParam('upsert', 'upsert', 'Columns'),
	{
		displayName: 'Options',
		name: 'options',
		type: 'collection',
		placeholder: 'Add option',
		default: {},
		displayOptions: show(R, 'create'),
		options: [
			clearEmpty,
			groupOption(
				'The group the item goes in (the first group if empty). Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
			),
			presetOption,
		],
	},
	{
		displayName: 'Options',
		name: 'options',
		type: 'collection',
		placeholder: 'Add option',
		default: {},
		displayOptions: show(R, 'upsert'),
		options: [
			clearEmpty,
			groupOption(
				'The group a new item goes in (the first group if empty). Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
			),
			presetOption,
			{
				displayName: 'Update All Matches',
				name: 'updateAll',
				type: 'boolean',
				default: false,
				description:
					'Whether to update every item that matches. Otherwise several matches stop with an error, since it’s unclear which one was meant.',
			},
		],
	},

	{
		displayName: 'Options',
		name: 'options',
		type: 'collection',
		placeholder: 'Add option',
		default: {},
		displayOptions: show(R, 'update'),
		options: [
			clearEmpty,
			groupOption(
				'Move the item to this group. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
			),
		],
	},

	// Get Many
	...returnAllParams(show(R, 'getAll')),
	{
		displayName: 'Filters',
		name: 'filters',
		type: 'fixedCollection',
		typeOptions: { multipleValues: true, sortable: true },
		placeholder: 'Add filter',
		default: {},
		description:
			'Items matching these conditions. Conditions joined with And bind tighter: A and B or C means (A and B) or C.',
		displayOptions: show(R, 'getAll'),
		options: [
			{
				displayName: 'Condition',
				name: 'conditions',
				values: [
					{
						displayName: 'Column Name or ID',
						name: 'column',
						type: 'options',
						typeOptions: {
							loadOptionsMethod: 'getFilterColumns',
							loadOptionsDependsOn: ['boardId.value'],
						},
						default: '',
						description:
							'Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>',
					},
					{
						displayName: 'Operator',
						name: 'operator',
						type: 'options',
						options: OPERATORS,
						default: 'eq',
					},
					{
						displayName: 'Value',
						name: 'value',
						type: 'string',
						default: '',
						description:
							'Status and dropdown labels, people’s emails or names, dates as YYYY-MM-DD or relative to today (today, today-7, today+3), group names for Group',
						displayOptions: { hide: { operator: ['empty', 'not_empty'] } },
					},
					{
						displayName: 'Combine With Previous',
						name: 'join',
						type: 'options',
						options: [
							{ name: 'And', value: 'and' },
							{ name: 'Or', value: 'or' },
						],
						default: 'and',
						description: 'How this condition joins the ones before it (ignored on the first)',
					},
				],
			},
		],
	},
	{
		displayName: 'Sort',
		name: 'sort',
		type: 'fixedCollection',
		typeOptions: { multipleValues: true, sortable: true },
		placeholder: 'Add sort',
		default: {},
		description: 'Without a sort, items come in board order (group, then position)',
		displayOptions: show(R, 'getAll'),
		options: [
			{
				displayName: 'Sort By',
				name: 'rules',
				values: [
					{
						displayName: 'Column Name or ID',
						name: 'column',
						type: 'options',
						typeOptions: {
							loadOptionsMethod: 'getFilterColumns',
							loadOptionsDependsOn: ['boardId.value'],
						},
						default: '',
						description:
							'Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>',
					},
					{
						displayName: 'Direction',
						name: 'dir',
						type: 'options',
						options: [
							{ name: 'Ascending', value: 'asc' },
							{ name: 'Descending', value: 'desc' },
						],
						default: 'asc',
					},
				],
			},
		],
	},
	{
		displayName: 'Options',
		name: 'options',
		type: 'collection',
		placeholder: 'Add option',
		default: {},
		displayOptions: show(R, 'getAll'),
		options: [
			groupOption(
				'Only items in this group. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
			),
			{
				displayName: 'Search',
				name: 'q',
				type: 'string',
				default: '',
				description: 'Only items with this text in any column',
			},
			{
				displayName: 'Timezone',
				name: 'tz',
				type: 'string',
				default: '',
				placeholder: 'Europe/Berlin',
				description: 'The timezone date filters count days in (UTC if empty), e.g. for "today"',
			},
		],
	},

	// Move
	{
		displayName: 'Destination',
		name: 'destination',
		type: 'options',
		options: [
			{ name: 'Another Group', value: 'group', description: 'A group on the item’s board' },
			{
				name: 'Another Board',
				value: 'board',
				description: 'Keeps the item’s history and subitems; its links are dropped',
			},
		],
		default: 'group',
		displayOptions: show(R, 'move'),
	},
	{
		...groupOption(
			'The group to move the item to. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
		),
		required: true,
		displayOptions: { show: { resource: [R], operation: ['move'], destination: ['group'] } },
	},
	boardParam(
		{ show: { resource: [R], operation: ['move'], destination: ['board'] } },
		{ name: 'targetBoardId', displayName: 'To Board' },
	),
	{
		displayName: 'To Group Name or ID',
		name: 'targetGroupId',
		type: 'options',
		typeOptions: {
			loadOptionsMethod: 'getTargetGroups',
			loadOptionsDependsOn: ['targetBoardId.value'],
		},
		default: '',
		description:
			'The group on the other board (its first group if empty). Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
		displayOptions: { show: { resource: [R], operation: ['move'], destination: ['board'] } },
	},
	{
		displayName: 'Columns',
		name: 'moveColumns',
		type: 'options',
		options: [
			{
				name: 'Match by Name, Add Missing',
				value: 'merge',
				description: 'Values go to the column of the same name; ones the board lacks are added',
			},
			{ name: 'Add All as New Columns', value: 'add' },
			{
				name: 'Existing Columns Only',
				value: 'existing',
				description: 'Values without a column of the same name are dropped',
			},
		],
		default: 'merge',
		displayOptions: { show: { resource: [R], operation: ['move'], destination: ['board'] } },
	},

	// Click Button
	{
		displayName: 'Button Column Name or ID',
		name: 'buttonId',
		type: 'options',
		typeOptions: { loadOptionsMethod: 'getButtonColumns', loadOptionsDependsOn: ['itemId.value'] },
		required: true,
		default: '',
		description:
			'Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>',
		displayOptions: show(R, 'clickButton'),
	},

	// Get History
	{
		displayName: 'Limit',
		name: 'limit',
		type: 'number',
		typeOptions: { minValue: 1, maxValue: 1000 },
		default: 50,
		description: 'Max number of results to return',
		displayOptions: show(R, 'getHistory'),
	},

	outputParam(show(R, 'create', 'upsert', 'get', 'getAll', 'update', 'duplicate', 'move')),
];

/** An item from the API, shaped as the node's Output parameter asks. */
export async function itemOut(
	ctx: IExecuteFunctions,
	row: IDataObject,
	i: number,
	lookups: Lookups,
): Promise<IDataObject> {
	const output = ctx.getNodeParameter('output', i, 'simple') as Output;
	const groups = row.group_id ? await lookups.groupNames(row.board_id as string) : undefined;
	return shapeRow(row, output, { baseUrl: await lookups.baseUrl(), groups });
}

export function format(ctx: IExecuteFunctions, i: number): string {
	return FORMATS[ctx.getNodeParameter('output', i, 'simple') as Output];
}

/** The mapped column values of input item `i`, for a board. */
export async function mappedValues(
	ctx: IExecuteFunctions,
	i: number,
	boardId: string,
	lookups: Lookups,
): Promise<IDataObject> {
	const mapper = ctx.getNodeParameter('columns', i) as ResourceMapperValue;
	const options = ctx.getNodeParameter('options', i, {}) as IDataObject;
	const [board, types] = await Promise.all([lookups.board(boardId), lookups.fieldTypes()]);
	try {
		return columnValues(
			mapper,
			ctx.getInputData()[i].json,
			board.fields,
			types,
			options.clearEmpty === true,
		);
	} catch (e) {
		throw new NodeOperationError(ctx.getNode(), (e as Error).message, { itemIndex: i });
	}
}

async function rowBoard(ctx: IExecuteFunctions, id: string): Promise<string> {
	return (await api(ctx, 'GET', `/rows/${id}`, undefined, { format: 'values' })).board_id as string;
}

/** The column an item's name lives in. */
export async function primaryId(lookups: Lookups, boardId: string): Promise<string> {
	const primary = (await lookups.board(boardId)).fields.find((f) => f.is_primary);
	return primary?.id ?? 'Name';
}

export const item: Record<string, Operation> = {
	async clickButton(i) {
		const id = locator(this, 'itemId', i);
		const button = this.getNodeParameter('buttonId', i) as string;
		await api(this, 'POST', `/rows/${id}/buttons/${button}`);
		return json({ id, clicked: button }, i);
	},

	async create(i, lookups) {
		const boardId = locator(this, 'boardId', i);
		const options = this.getNodeParameter('options', i, {}) as IDataObject;
		const values = await mappedValues(this, i, boardId, lookups);
		const name = this.getNodeParameter('name', i, '') as string;
		if (name) values[await primaryId(lookups, boardId)] = name;
		const body: IDataObject = { values };
		if (options.groupId) body.group_id = options.groupId;
		if (options.presetId) body.preset_id = options.presetId;
		const row = await api(this, 'POST', `/boards/${boardId}/rows`, body);
		return json(await itemOut(this, row, i, lookups), i);
	},

	async delete(i) {
		const id = locator(this, 'itemId', i);
		await api(this, 'DELETE', `/rows/${id}`);
		return json({ id, deleted: true }, i);
	},

	async duplicate(i, lookups) {
		const row = await api(this, 'POST', `/rows/${locator(this, 'itemId', i)}/duplicate`);
		return json(await itemOut(this, row, i, lookups), i);
	},

	async get(i, lookups) {
		const row = await api(this, 'GET', `/rows/${locator(this, 'itemId', i)}`, undefined, {
			format: 'full',
		});
		return json(await itemOut(this, row, i, lookups), i);
	},

	async getAll(i, lookups) {
		const boardId = locator(this, 'boardId', i);
		const returnAll = this.getNodeParameter('returnAll', i) as boolean;
		const limit = returnAll ? undefined : (this.getNodeParameter('limit', i) as number);
		const options = this.getNodeParameter('options', i, {}) as IDataObject;
		const conditions =
			((this.getNodeParameter('filters', i, {}) as IDataObject).conditions as FilterCondition[]) ??
			[];
		const rules =
			((this.getNodeParameter('sort', i, {}) as IDataObject).rules as IDataObject[]) ?? [];
		const query: IDataObject = {
			format: format(this, i),
			sort: rules.map((r) => ({ field: r.column, dir: r.dir })),
		};
		try {
			query.filters = buildFilters(
				conditions,
				conditions.length ? (await lookups.board(boardId)).groups : [],
			);
		} catch (e) {
			throw new NodeOperationError(this.getNode(), (e as Error).message, { itemIndex: i });
		}
		if (options.q) query.q = options.q;
		if (options.groupId) query.group_id = options.groupId;
		if (options.tz) query.tz = options.tz;
		const rows = await queryRows(this, boardId, query, limit);
		const out = [];
		for (const row of rows) out.push(await itemOut(this, row, i, lookups));
		return json(out, i);
	},

	async getHistory(i) {
		const id = locator(this, 'itemId', i);
		const limit = this.getNodeParameter('limit', i) as number;
		return json(
			await api<IDataObject[]>(this, 'GET', `/rows/${id}/activity`, undefined, { limit }),
			i,
		);
	},

	async move(i, lookups) {
		const id = locator(this, 'itemId', i);
		if (this.getNodeParameter('destination', i) === 'group') {
			const row = await api(this, 'PATCH', `/rows/${id}`, {
				values: {},
				group_id: this.getNodeParameter('groupId', i),
			});
			return json(await itemOut(this, row, i, lookups), i);
		}
		const body: IDataObject = {
			row_ids: [id],
			board_id: locator(this, 'targetBoardId', i),
			columns: this.getNodeParameter('moveColumns', i),
		};
		const group = this.getNodeParameter('targetGroupId', i, '') as string;
		if (group) body.group_id = group;
		await api(this, 'POST', '/rows/move', body);
		const row = await api(this, 'GET', `/rows/${id}`, undefined, { format: 'full' });
		return json(await itemOut(this, row, i, lookups), i);
	},

	async update(i, lookups) {
		const id = locator(this, 'itemId', i);
		const options = this.getNodeParameter('options', i, {}) as IDataObject;
		const values = await mappedValues(this, i, await rowBoard(this, id), lookups);
		const body: IDataObject = { values };
		if (options.groupId) body.group_id = options.groupId;
		const row = await api(this, 'PATCH', `/rows/${id}`, body);
		return json(await itemOut(this, row, i, lookups), i);
	},

	async upsert(i, lookups) {
		const boardId = locator(this, 'boardId', i);
		const mapper = this.getNodeParameter('columns', i) as ResourceMapperValue;
		const options = this.getNodeParameter('options', i, {}) as IDataObject;
		const match = mapper.matchingColumns?.[0];
		if (!match)
			throw new NodeOperationError(this.getNode(), 'Choose a column to match on', { itemIndex: i });
		const values = await mappedValues(this, i, boardId, lookups);
		const key = values[match];
		if (key === undefined || key === null || key === '') {
			const column =
				(await lookups.board(boardId)).fields.find((f) => f.id === match)?.name ?? match;
			throw new NodeOperationError(
				this.getNode(),
				`The column to match on, ${column}, needs a value`,
				{ itemIndex: i },
			);
		}
		const filters = [{ field: match, op: 'eq', value: key }];
		const found = await queryRows(
			this,
			boardId,
			{ filters, format: 'values' },
			options.updateAll ? undefined : 2,
		);
		if (found.length > 1 && !options.updateAll) {
			throw new NodeOperationError(this.getNode(), `Several items match ${String(key)}`, {
				itemIndex: i,
				description:
					'Turn on Update All Matches to update all of them, or match on a column whose values are unique.',
			});
		}
		if (!found.length) {
			const body: IDataObject = { values };
			if (options.groupId) body.group_id = options.groupId;
			if (options.presetId) body.preset_id = options.presetId;
			const row = await api(this, 'POST', `/boards/${boardId}/rows`, body);
			return json({ ...(await itemOut(this, row, i, lookups)), _action: 'created' }, i);
		}
		const out = [];
		for (const existing of found) {
			const row = await api(this, 'PATCH', `/rows/${existing.id as string}`, { values });
			out.push({ ...(await itemOut(this, row, i, lookups)), _action: 'updated' });
		}
		return json(out, i);
	},
};
