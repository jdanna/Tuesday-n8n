import type { IDataObject, INodeProperties } from 'n8n-workflow';
import { withMentions } from '../shared';
import { api } from '../transport';
import type { Operation } from './common';
import { itemParam, json, locator, operations, show } from './common';

const R = 'comment';

export const commentDescription: INodeProperties[] = [
	operations(
		R,
		[
			['Create', 'create', 'Create a comment', 'Comment on an item (an update)'],
			['Delete', 'delete', 'Delete a comment'],
			['Get Many', 'getAll', 'Get many comments', 'Get an item’s comments and replies'],
			['Update', 'update', 'Update a comment', 'Change a comment’s text'],
		],
		'create',
	),
	itemParam(show(R, 'create', 'getAll')),
	{
		displayName: 'Comment ID',
		name: 'commentId',
		type: 'string',
		required: true,
		default: '',
		displayOptions: show(R, 'update', 'delete'),
	},
	{
		displayName: 'Text',
		name: 'body',
		type: 'string',
		typeOptions: { rows: 4 },
		required: true,
		default: '',
		description: 'Plain text. To mention someone inline, write {{user:&lt;user ID&gt;}}.',
		displayOptions: show(R, 'create', 'update'),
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
				displayName: 'Mention Names or IDs',
				name: 'mentions',
				type: 'multiOptions',
				typeOptions: { loadOptionsMethod: 'getMembers' },
				default: [],
				description:
					'People to mention at the start of the comment: Tuesday notifies them. Choose from the list, or specify IDs using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
			},
			{
				displayName: 'Reply To Comment ID',
				name: 'parentId',
				type: 'string',
				default: '',
				description: 'Post as a reply to this comment',
			},
		],
	},
];

export const comment: Record<string, Operation> = {
	async create(i) {
		const options = this.getNodeParameter('options', i, {}) as IDataObject;
		const body: IDataObject = {
			body: withMentions(
				this.getNodeParameter('body', i) as string,
				(options.mentions as string[]) ?? [],
			),
		};
		if (options.parentId) body.parent_id = options.parentId;
		return json(await api(this, 'POST', `/rows/${locator(this, 'itemId', i)}/comments`, body), i);
	},

	async delete(i) {
		const id = this.getNodeParameter('commentId', i) as string;
		await api(this, 'DELETE', `/comments/${id}`);
		return json({ id, deleted: true }, i);
	},

	async getAll(i) {
		return json(
			await api<IDataObject[]>(this, 'GET', `/rows/${locator(this, 'itemId', i)}/comments`),
			i,
		);
	},

	async update(i) {
		const id = this.getNodeParameter('commentId', i) as string;
		return json(
			await api(this, 'PATCH', `/comments/${id}`, { body: this.getNodeParameter('body', i) }),
			i,
		);
	},
};
