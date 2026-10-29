import type { IDataObject, INodeProperties } from 'n8n-workflow';
import { api } from '../transport';
import type { Operation } from './common';
import { json, locator, operations, show, workspaceParam } from './common';

export const workspaceDescription: INodeProperties[] = [
	operations(
		'workspace',
		[
			['Get Many', 'getAll', 'Get many workspaces', 'Get the workspaces the API key can reach'],
			[
				'Search Items',
				'search',
				'Search items in a workspace',
				'Find items by name across a workspace’s boards',
			],
		],
		'getAll',
	),
	workspaceParam(show('workspace', 'search')),
	{
		displayName: 'Search',
		name: 'query',
		type: 'string',
		required: true,
		default: '',
		description: 'Text in the item’s name',
		displayOptions: show('workspace', 'search'),
	},
	{
		displayName: 'Limit',
		name: 'limit',
		type: 'number',
		typeOptions: { minValue: 1, maxValue: 100 },
		default: 50,
		description: 'Max number of results to return',
		displayOptions: show('workspace', 'search'),
	},
];

export const workspace: Record<string, Operation> = {
	async getAll(i) {
		return json(((await api(this, 'GET', '/me')).workspaces as IDataObject[]) ?? [], i);
	},

	async search(i, lookups) {
		const found = await api<IDataObject[]>(
			this,
			'GET',
			`/workspaces/${locator(this, 'workspaceId', i)}/search`,
			undefined,
			{
				q: this.getNodeParameter('query', i),
				limit: this.getNodeParameter('limit', i),
			},
		);
		const base = await lookups.baseUrl();
		return json(
			found.map((r) => ({ ...r, url: `${base}/rows/${r.id as string}` })),
			i,
		);
	},
};

export const memberDescription: INodeProperties[] = [
	operations(
		'member',
		[
			[
				'Get Many',
				'getAll',
				'Get many members',
				'Get a workspace’s members, with their emails and IDs',
			],
			['Get Me', 'getMe', 'Get the API key’s user'],
		],
		'getAll',
	),
	workspaceParam(show('member', 'getAll')),
];

export const member: Record<string, Operation> = {
	async getAll(i) {
		return json(
			await api<IDataObject[]>(
				this,
				'GET',
				`/workspaces/${locator(this, 'workspaceId', i)}/members`,
			),
			i,
		);
	},

	async getMe(i) {
		const me = await api(this, 'GET', '/me');
		return json({ ...(me.user as IDataObject), workspaces: me.workspaces }, i);
	},
};
