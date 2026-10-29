import type { IDataObject, INodeProperties } from 'n8n-workflow';
import type { BoardDetail } from '../shared';
import { selectOptions } from '../shared';
import { api } from '../transport';
import type { Operation } from './common';
import { boardParam, json, locator, operations, show, workspaceParam } from './common';

const R = 'board';

export const boardDescription: INodeProperties[] = [
	operations(
		R,
		[
			['Create', 'create', 'Create a board'],
			['Delete', 'delete', 'Delete a board', 'Move a board to the trash'],
			['Get', 'get', 'Get a board', 'Get a board with its columns and groups'],
			['Get Many', 'getAll', 'Get many boards', 'Get the boards of a workspace'],
			['Update', 'update', 'Update a board'],
		],
		'get',
	),
	workspaceParam(show(R, 'create', 'getAll')),
	boardParam(show(R, 'get', 'update', 'delete')),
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
		options: [
			{
				displayName: 'Copy From Board Name or ID',
				name: 'copyFrom',
				type: 'options',
				typeOptions: { loadOptionsMethod: 'getBoards' },
				default: '',
				description:
					'Start with this board’s columns, groups and views (not its items). Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
			},
			{
				displayName: 'Description',
				name: 'description',
				type: 'string',
				default: '',
			},
			{
				displayName: 'Folder Name or ID',
				name: 'folderId',
				type: 'options',
				typeOptions: {
					loadOptionsMethod: 'getFolders',
					loadOptionsDependsOn: ['workspaceId.value'],
				},
				default: '',
				description:
					'Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>',
			},
			{
				displayName: 'Template Name or ID',
				name: 'template',
				type: 'options',
				typeOptions: { loadOptionsMethod: 'getTemplates' },
				default: 'blank',
				description:
					'The columns the board starts with. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
			},
			{
				displayName: 'Visibility',
				name: 'visibility',
				type: 'options',
				options: [
					{ name: 'Workspace', value: 'workspace', description: 'Everyone in the workspace' },
					{ name: 'Private', value: 'private', description: 'Only the API key’s user' },
				],
				default: 'workspace',
				description: 'Ignored inside a folder, which decides',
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
			{
				displayName: 'Folder Name or ID',
				name: 'folderId',
				type: 'options',
				typeOptions: { loadOptionsMethod: 'getFolders', loadOptionsDependsOn: ['boardId.value'] },
				default: '',
				description:
					'Empty moves it out of its folder. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
			},
			{ displayName: 'Name', name: 'name', type: 'string', default: '' },
			{
				displayName: 'Visibility',
				name: 'visibility',
				type: 'options',
				options: [
					{ name: 'Workspace', value: 'workspace' },
					{ name: 'Private', value: 'private' },
				],
				default: 'workspace',
				description: 'Only the board’s creator can change it',
			},
		],
	},
	{
		displayName: 'Simplify',
		name: 'simplify',
		type: 'boolean',
		default: true,
		description:
			'Whether to return the board with its columns (ID, name, type, labels) and groups only',
		displayOptions: show(R, 'get', 'create'),
	},
];

/** A board with its columns and groups, without view and presentation settings. */
export function simplifyBoard(b: BoardDetail): IDataObject {
	return {
		id: b.id,
		name: b.name,
		description: b.description,
		workspace_id: b.workspace_id,
		folder_id: b.folder_id,
		visibility: b.visibility,
		subitems_board_id: b.subitems_board?.id ?? null,
		columns: b.fields.map((f) => {
			const options = selectOptions(f).map((o) => o.label);
			return { id: f.id, name: f.name, type: f.type, ...(options.length ? { options } : {}) };
		}),
		groups: b.groups.map((g) => ({ id: g.id, name: g.name, color: g.color })),
	};
}

function boardOut(b: BoardDetail, simplify: boolean): IDataObject {
	return simplify ? simplifyBoard(b) : (b as unknown as IDataObject);
}

export const board: Record<string, Operation> = {
	async create(i) {
		const options = this.getNodeParameter('options', i, {}) as IDataObject;
		const body: IDataObject = {
			name: this.getNodeParameter('name', i) as string,
			template: (options.template as string) || 'blank',
			visibility: options.visibility ?? 'workspace',
		};
		if (options.copyFrom) body.copy_from = options.copyFrom;
		if (options.folderId) body.folder_id = options.folderId;
		if (options.description) body.description = options.description;
		const b = await api<BoardDetail>(
			this,
			'POST',
			`/workspaces/${locator(this, 'workspaceId', i)}/boards`,
			body,
		);
		return json(boardOut(b, this.getNodeParameter('simplify', i) as boolean), i);
	},

	async delete(i) {
		const id = locator(this, 'boardId', i);
		await api(this, 'DELETE', `/boards/${id}`);
		return json({ id, deleted: true }, i);
	},

	async get(i, lookups) {
		const b = await lookups.board(locator(this, 'boardId', i));
		return json(boardOut(b, this.getNodeParameter('simplify', i) as boolean), i);
	},

	async getAll(i) {
		const boards = await api<IDataObject[]>(
			this,
			'GET',
			`/workspaces/${locator(this, 'workspaceId', i)}/boards`,
		);
		return json(boards, i);
	},

	async update(i, lookups) {
		const id = locator(this, 'boardId', i);
		const fields = this.getNodeParameter('updateFields', i, {}) as IDataObject;
		const body: IDataObject = {};
		for (const key of ['name', 'description', 'visibility'] as const)
			if (fields[key] !== undefined) body[key] = fields[key];
		if (fields.folderId !== undefined) body.folder_id = fields.folderId || null;
		const b = await api(this, 'PATCH', `/boards/${id}`, body);
		lookups.forget(id);
		return json(b, i);
	},
};
