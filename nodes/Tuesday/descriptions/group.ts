import type { IDataObject, INodeProperties } from 'n8n-workflow';
import { PALETTE } from '../shared';
import { api } from '../transport';
import type { Operation } from './common';
import { boardParam, json, locator, operations, show } from './common';

const R = 'group';

const color: INodeProperties = {
	displayName: 'Color',
	name: 'color',
	type: 'options',
	options: PALETTE.map((c) => ({ name: c[0].toUpperCase() + c.slice(1), value: c })),
	default: 'blue',
};

export const groupDescription: INodeProperties[] = [
	operations(
		R,
		[
			['Create', 'create', 'Create a group'],
			['Delete', 'delete', 'Delete a group', 'Delete a group: its items go to the trash'],
			['Get Many', 'getAll', 'Get many groups', 'Get a board’s groups'],
			['Update', 'update', 'Update a group'],
		],
		'getAll',
	),
	boardParam(show(R, 'create', 'getAll', 'update', 'delete')),
	{
		displayName: 'Group Name or ID',
		name: 'groupId',
		type: 'options',
		typeOptions: { loadOptionsMethod: 'getGroups', loadOptionsDependsOn: ['boardId.value'] },
		required: true,
		default: '',
		description:
			'Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>',
		displayOptions: show(R, 'update', 'delete'),
	},
	{
		displayName:
			'Deleting a group moves its items to the trash, where they can be restored in Tuesday',
		name: 'deleteNotice',
		type: 'notice',
		default: '',
		displayOptions: show(R, 'delete'),
	},
	{
		displayName: 'Name',
		name: 'name',
		type: 'string',
		required: true,
		default: '',
		displayOptions: show(R, 'create'),
	},
	{
		displayName: 'Options',
		name: 'options',
		type: 'collection',
		placeholder: 'Add option',
		default: {},
		displayOptions: show(R, 'create'),
		options: [color],
	},
	{
		displayName: 'Update Fields',
		name: 'updateFields',
		type: 'collection',
		placeholder: 'Add field',
		default: {},
		displayOptions: show(R, 'update'),
		options: [color, { displayName: 'Name', name: 'name', type: 'string', default: '' }],
	},
];

export const group: Record<string, Operation> = {
	async create(i, lookups) {
		const boardId = locator(this, 'boardId', i);
		const options = this.getNodeParameter('options', i, {}) as IDataObject;
		const created = await api(this, 'POST', `/boards/${boardId}/groups`, {
			name: this.getNodeParameter('name', i),
			...options,
		});
		lookups.forget(boardId);
		return json(created, i);
	},

	async delete(i, lookups) {
		const boardId = locator(this, 'boardId', i);
		const id = this.getNodeParameter('groupId', i) as string;
		await api(this, 'DELETE', `/boards/${boardId}/groups/${id}`);
		lookups.forget(boardId);
		return json({ id, deleted: true }, i);
	},

	async getAll(i, lookups) {
		return json(
			(await lookups.board(locator(this, 'boardId', i))).groups as unknown as IDataObject[],
			i,
		);
	},

	async update(i, lookups) {
		const boardId = locator(this, 'boardId', i);
		const id = this.getNodeParameter('groupId', i) as string;
		const fields = this.getNodeParameter('updateFields', i, {}) as IDataObject;
		const updated = await api(this, 'PATCH', `/boards/${boardId}/groups/${id}`, fields);
		lookups.forget(boardId);
		return json(updated, i);
	},
};
