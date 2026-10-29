import type { IDataObject, INodeProperties } from 'n8n-workflow';
import type { BoardDetail } from '../shared';
import { api } from '../transport';
import type { Operation } from './common';
import { itemParam, json, locator, operations, outputParam, show } from './common';
import { format, itemOut, mappedValues, primaryId } from './item';

const R = 'subitem';

export const subitemDescription: INodeProperties[] = [
	operations(
		R,
		[
			['Create', 'create', 'Create a subitem'],
			['Get Many', 'getAll', 'Get many subitems', 'Get an item’s subitems'],
		],
		'create',
	),
	{
		displayName:
			'Subitems are items: get, update, move or delete one with the Item operations, using its ID',
		name: 'subitemNotice',
		type: 'notice',
		default: '',
		displayOptions: show(R, 'create', 'getAll'),
	},
	itemParam(show(R, 'create', 'getAll'), { name: 'parentId', displayName: 'Parent Item' }),
	{
		displayName: 'Name',
		name: 'name',
		type: 'string',
		required: true,
		default: '',
		displayOptions: show(R, 'create'),
	},
	{
		displayName: 'Columns',
		name: 'columns',
		type: 'resourceMapper',
		noDataExpression: true,
		default: { mappingMode: 'defineBelow', value: null },
		required: true,
		typeOptions: {
			loadOptionsDependsOn: ['parentId.value'],
			resourceMapper: {
				resourceMapperMethod: 'getSubitemColumns',
				mode: 'add',
				valuesLabel: 'Other Columns',
				fieldWords: { singular: 'column', plural: 'columns' },
				addAllFields: true,
				multiKeyMatch: false,
				supportAutoMap: true,
			},
		},
		displayOptions: show(R, 'create'),
	},
	{
		displayName: 'Options',
		name: 'options',
		type: 'collection',
		placeholder: 'Add option',
		default: {},
		displayOptions: show(R, 'create'),
		options: [
			{
				displayName: 'Clear Empty Values',
				name: 'clearEmpty',
				type: 'boolean',
				default: false,
				description:
					'Whether a mapped column left empty is sent as a clear. Otherwise it’s left out.',
			},
		],
	},
	outputParam(show(R, 'create', 'getAll')),
];

export const subitem: Record<string, Operation> = {
	async create(i, lookups) {
		const parentId = locator(this, 'parentId', i);
		const parent = await api(this, 'GET', `/rows/${parentId}`, undefined, { format: 'values' });
		let subBoard = (await lookups.board(parent.board_id as string)).subitems_board?.id;
		if (!subBoard) {
			// The parent board's first subitem: make its subitems board now, to learn which column holds the name.
			subBoard = (
				await api<BoardDetail>(this, 'POST', `/boards/${parent.board_id as string}/subitems-board`)
			).id;
			lookups.forget(parent.board_id as string);
		}
		const values = await mappedValues(this, i, subBoard, lookups);
		values[await primaryId(lookups, subBoard)] = this.getNodeParameter('name', i) as string;
		const row = await api(this, 'POST', `/rows/${parentId}/subitems`, { values });
		return json(await itemOut(this, row, i, lookups), i);
	},

	async getAll(i, lookups) {
		const page = await api(
			this,
			'GET',
			`/rows/${locator(this, 'parentId', i)}/subitems`,
			undefined,
			{ format: format(this, i) },
		);
		const out: IDataObject[] = [];
		for (const row of (page.rows as IDataObject[]) ?? [])
			out.push(await itemOut(this, row, i, lookups));
		return json(out, i);
	},
};
