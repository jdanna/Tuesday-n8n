import type { IDataObject, IExecuteFunctions, INodeProperties } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';
import type { Field } from '../shared';
import { api } from '../transport';
import type { Operation } from './common';
import { boardParam, json, locator, operations, show } from './common';

const R = 'column';

const columnId: INodeProperties = {
	displayName: 'Column Name or ID',
	name: 'columnId',
	type: 'options',
	typeOptions: { loadOptionsMethod: 'getColumns', loadOptionsDependsOn: ['boardId.value'] },
	required: true,
	default: '',
	description:
		'Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>',
	displayOptions: show(R, 'update', 'delete'),
};

const labels: INodeProperties = {
	displayName: 'Labels',
	name: 'labels',
	type: 'string',
	typeOptions: { multipleValues: true },
	default: [],
	placeholder: 'Done',
	description:
		'The labels a status, dropdown or tags column offers, in order. Updating replaces the column’s labels; ones kept by name keep their color and the items holding them.',
};

export const columnDescription: INodeProperties[] = [
	operations(
		R,
		[
			['Create', 'create', 'Create a column'],
			['Delete', 'delete', 'Delete a column', 'Delete a column and its values'],
			['Get Many', 'getAll', 'Get many columns', 'Get a board’s columns'],
			['Update', 'update', 'Update a column'],
		],
		'getAll',
	),
	boardParam(show(R, 'create', 'getAll', 'update', 'delete')),
	columnId,
	{
		displayName: 'Name',
		name: 'name',
		type: 'string',
		required: true,
		default: '',
		displayOptions: show(R, 'create'),
	},
	{
		displayName: 'Type Name or ID',
		name: 'type',
		type: 'options',
		typeOptions: { loadOptionsMethod: 'getColumnTypes' },
		required: true,
		default: 'text',
		description:
			'Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>',
		displayOptions: show(R, 'create'),
	},
	{
		...labels,
		displayOptions: {
			show: { resource: [R], operation: ['create'], type: ['single_select', 'multi_select'] },
		},
	},
	{
		displayName: 'Linked Board Name or ID',
		name: 'targetBoardId',
		type: 'options',
		typeOptions: { loadOptionsMethod: 'getBoards' },
		required: true,
		default: '',
		description:
			'The board a connection column links to. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
		displayOptions: { show: { resource: [R], operation: ['create'], type: ['connection'] } },
	},
	{
		displayName: 'Options',
		name: 'options',
		type: 'collection',
		placeholder: 'Add option',
		default: {},
		displayOptions: show(R, 'create'),
		options: [
			{ displayName: 'Description', name: 'description', type: 'string', default: '' },
			{
				displayName: 'Settings (JSON)',
				name: 'config',
				type: 'json',
				default: '{}',
				description:
					'The column’s other settings, as Tuesday stores them (e.g. {"include_time": true} for a date, {"expression": "{Estimate} * 150"} for a formula)',
			},
		],
	},
	{
		displayName: 'Update Fields',
		name: 'updateFields',
		type: 'collection',
		placeholder: 'Add field',
		default: {},
		displayOptions: show(R, 'update'),
		options: [
			{ displayName: 'Description', name: 'description', type: 'string', default: '' },
			labels,
			{ displayName: 'Name', name: 'name', type: 'string', default: '' },
			{
				displayName: 'Settings (JSON)',
				name: 'config',
				type: 'json',
				default: '{}',
				description: 'Settings to change, merged into the column’s current ones',
			},
		],
	},
];

function parseJson(ctx: IExecuteFunctions, value: unknown, i: number): IDataObject {
	if (value === undefined || value === '') return {};
	if (typeof value === 'object') return value as IDataObject;
	try {
		return JSON.parse(String(value)) as IDataObject;
	} catch {
		throw new NodeOperationError(ctx.getNode(), 'Settings (JSON) isn’t valid JSON', {
			itemIndex: i,
		});
	}
}

/** Labels as a select column's options: ones already there (by label, ignoring case) keep their id and color. */
function withLabels(current: IDataObject, labelList: string[]): IDataObject {
	const existing = Array.isArray(current.options) ? (current.options as IDataObject[]) : [];
	const options = labelList
		.map((l) => l.trim())
		.filter(Boolean)
		.map(
			(label) =>
				existing.find((o) => String(o.label).toLowerCase() === label.toLowerCase()) ?? { label },
		);
	return { ...current, options };
}

export const column: Record<string, Operation> = {
	async create(i) {
		const boardId = locator(this, 'boardId', i);
		const type = this.getNodeParameter('type', i) as string;
		const options = this.getNodeParameter('options', i, {}) as IDataObject;
		let config = parseJson(this, options.config, i);
		if (type === 'single_select' || type === 'multi_select') {
			config = withLabels(config, this.getNodeParameter('labels', i, []) as string[]);
		}
		if (type === 'connection') config.target_board_id = this.getNodeParameter('targetBoardId', i);
		const body: IDataObject = { name: this.getNodeParameter('name', i), type, config };
		if (options.description) body.description = options.description;
		return json(await api(this, 'POST', `/boards/${boardId}/fields`, body), i);
	},

	async delete(i, lookups) {
		const id = this.getNodeParameter('columnId', i) as string;
		await api(this, 'DELETE', `/fields/${id}`);
		lookups.forget(locator(this, 'boardId', i));
		return json({ id, deleted: true }, i);
	},

	async getAll(i, lookups) {
		return json(
			(await lookups.board(locator(this, 'boardId', i))).fields as unknown as IDataObject[],
			i,
		);
	},

	async update(i, lookups) {
		const boardId = locator(this, 'boardId', i);
		const id = this.getNodeParameter('columnId', i) as string;
		const fields = this.getNodeParameter('updateFields', i, {}) as IDataObject;
		const current = (await lookups.board(boardId)).fields.find((f: Field) => f.id === id);
		if (!current)
			throw new NodeOperationError(this.getNode(), 'That column isn’t on this board', {
				itemIndex: i,
			});
		const body: IDataObject = {};
		if (fields.name) body.name = fields.name;
		if (fields.description !== undefined) body.description = fields.description;
		if (fields.config !== undefined || fields.labels !== undefined) {
			let config: IDataObject = {
				...(current.config as IDataObject),
				...parseJson(this, fields.config, i),
			};
			if (fields.labels !== undefined) config = withLabels(config, fields.labels as string[]);
			body.config = config;
		}
		const updated = await api(this, 'PATCH', `/fields/${id}`, body);
		lookups.forget(boardId);
		return json(updated, i);
	},
};
