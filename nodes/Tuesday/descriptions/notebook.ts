import type { IDataObject, INodeProperties, JsonObject } from 'n8n-workflow';
import { NodeApiError } from 'n8n-workflow';
import { api } from '../transport';
import type { Operation } from './common';
import { json, locator, notebookParam, operations, show, workspaceParam } from './common';

const R = 'notebook';

const BODY_HINT =
	'Markdown. Link items and pages with {{row:&lt;item ID&gt;}}, {{board:&lt;board ID&gt;}} or {{notebook:&lt;notebook ID&gt;}}: readers see their current names.';

export const notebookDescription: INodeProperties[] = [
	operations(
		R,
		[
			['Create', 'create', 'Create a notebook'],
			['Delete', 'delete', 'Delete a notebook', 'Move a notebook to the trash'],
			['Get', 'get', 'Get a notebook', 'Get a notebook’s text and the names of what it links'],
			['Get Many', 'getAll', 'Get many notebooks', 'Get a workspace’s notebooks'],
			['Update', 'update', 'Update a notebook', 'Rename a notebook, or replace or add to its text'],
		],
		'get',
	),
	workspaceParam(show(R, 'create', 'getAll')),
	notebookParam(show(R, 'get', 'update', 'delete')),
	{
		displayName: 'Name',
		name: 'name',
		type: 'string',
		required: true,
		default: '',
		displayOptions: show(R, 'create'),
	},
	{
		displayName: 'Text',
		name: 'body',
		type: 'string',
		typeOptions: { rows: 6 },
		default: '',
		description: BODY_HINT,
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
		displayName: 'Text',
		name: 'content',
		type: 'options',
		options: [
			{ name: 'Keep', value: 'keep' },
			{ name: 'Add to the End', value: 'append' },
			{ name: 'Add to the Start', value: 'prepend' },
			{ name: 'Replace', value: 'replace' },
		],
		default: 'append',
		displayOptions: show(R, 'update'),
	},
	{
		displayName: 'New Text',
		name: 'body',
		type: 'string',
		typeOptions: { rows: 6 },
		default: '',
		description: BODY_HINT,
		displayOptions: {
			show: { resource: [R], operation: ['update'], content: ['append', 'prepend', 'replace'] },
		},
	},
	{
		displayName: 'Update Fields',
		name: 'updateFields',
		type: 'collection',
		placeholder: 'Add field',
		default: {},
		displayOptions: show(R, 'update'),
		options: [{ displayName: 'Name', name: 'name', type: 'string', default: '' }],
	},
];

/** Text added to a notebook goes in as its own paragraph. */
function combine(current: string, added: string, how: string): string {
	if (how === 'replace' || !current.trim()) return added;
	return how === 'prepend'
		? `${added}\n\n${current}`
		: `${current.replace(/\s+$/, '')}\n\n${added}`;
}

export const notebook: Record<string, Operation> = {
	async create(i) {
		const options = this.getNodeParameter('options', i, {}) as IDataObject;
		const body: IDataObject = {
			name: this.getNodeParameter('name', i),
			body: this.getNodeParameter('body', i, ''),
			visibility: options.visibility ?? 'workspace',
		};
		if (options.folderId) body.folder_id = options.folderId;
		return json(
			await api(this, 'POST', `/workspaces/${locator(this, 'workspaceId', i)}/notebooks`, body),
			i,
		);
	},

	async delete(i) {
		const id = locator(this, 'notebookId', i);
		await api(this, 'DELETE', `/notebooks/${id}`);
		return json({ id, deleted: true }, i);
	},

	async get(i) {
		return json(await api(this, 'GET', `/notebooks/${locator(this, 'notebookId', i)}`), i);
	},

	async getAll(i) {
		return json(
			await api<IDataObject[]>(
				this,
				'GET',
				`/workspaces/${locator(this, 'workspaceId', i)}/notebooks`,
			),
			i,
		);
	},

	async update(i) {
		const id = locator(this, 'notebookId', i);
		const how = this.getNodeParameter('content', i) as string;
		const fields = this.getNodeParameter('updateFields', i, {}) as IDataObject;
		const patch: IDataObject = {};
		if (fields.name) patch.name = fields.name;
		if (how === 'keep') return json(await api(this, 'PATCH', `/notebooks/${id}`, patch), i);
		const added = this.getNodeParameter('body', i, '') as string;
		// Saves name the version they're based on; someone else saving first gets a 409, so read again and retry.
		for (let attempt = 1; ; attempt++) {
			const current = await api(this, 'GET', `/notebooks/${id}`);
			const body = {
				...patch,
				body: combine(current.body as string, added, how),
				version: current.version,
			};
			try {
				return json(await api(this, 'PATCH', `/notebooks/${id}`, body), i);
			} catch (e) {
				if (!(e instanceof NodeApiError) || e.httpCode !== '409' || attempt >= 3) {
					throw new NodeApiError(this.getNode(), e as JsonObject);
				}
			}
		}
	},
};
