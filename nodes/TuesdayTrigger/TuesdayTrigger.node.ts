import type {
	IDataObject,
	IHookFunctions,
	INodeType,
	INodeTypeDescription,
	IWebhookFunctions,
	IWebhookResponseData,
} from 'n8n-workflow';
import { NodeApiError, NodeConnectionTypes } from 'n8n-workflow';
import { boardParam, workspaceParam } from '../Tuesday/descriptions/common';
import { listSearch, loadOptions } from '../Tuesday/methods';
import { api, baseUrl } from '../Tuesday/transport';
import { EVENTS, simplifyEvent, wanted } from './events';
import { verify } from './signature';

interface Subscription {
	webhookId?: string;
	secret?: string;
	workspaceId?: string;
	userId?: string;
}

const boardScope = { show: { scope: ['board'] } };
/** The same, inside Options: paths there are relative to the collection, so the top-level parameter takes a slash. */
const boardScopeOption = { show: { '/scope': ['board'] } };

/** The workspace and board (none for the whole workspace) the trigger's settings name. */
async function target(
	ctx: IHookFunctions,
): Promise<{ workspaceId: string; boardId: string | null }> {
	if (ctx.getNodeParameter('scope') === 'workspace') {
		return {
			workspaceId: ctx.getNodeParameter('workspaceId', '', { extractValue: true }) as string,
			boardId: null,
		};
	}
	const boardId = ctx.getNodeParameter('boardId', '', { extractValue: true }) as string;
	const board = await api(ctx, 'GET', `/boards/${boardId}`);
	return { workspaceId: board.workspace_id as string, boardId };
}

function sameEvents(a: string[], b: string[]): boolean {
	return a.length === b.length && a.every((e) => b.includes(e));
}

export class TuesdayTrigger implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Tuesday Trigger',
		name: 'tuesdayTrigger',
		icon: { light: 'file:tuesday.svg', dark: 'file:tuesday.dark.svg' },
		group: ['trigger'],
		version: 1,
		subtitle: '={{$parameter["events"].join(", ")}}',
		description: 'Starts the workflow when items, comments or buttons change in Tuesday',
		defaults: { name: 'Tuesday Trigger' },
		inputs: [],
		outputs: [NodeConnectionTypes.Main],
		credentials: [{ name: 'tuesdayApi', required: true }],
		webhooks: [
			{ name: 'default', httpMethod: 'POST', responseMode: 'onReceived', path: 'webhook' },
		],
		properties: [
			{
				displayName:
					'Tuesday sends events to this workflow’s webhook while it is active (or listening for a test event), signed so nothing else can trigger it',
				name: 'notice',
				type: 'notice',
				default: '',
			},
			{
				displayName: 'Watch',
				name: 'scope',
				type: 'options',
				options: [
					{
						name: 'One Board',
						value: 'board',
						description: 'Anyone who can edit the board can set this up',
					},
					{
						name: 'Whole Workspace',
						value: 'workspace',
						description:
							'Every shared board (private boards need a board trigger). Needs a workspace admin’s API key.',
					},
				],
				default: 'board',
			},
			boardParam(boardScope),
			workspaceParam({ show: { scope: ['workspace'] } }),
			{
				displayName: 'Events',
				name: 'events',
				type: 'multiOptions',
				options: EVENTS,
				required: true,
				default: ['row.created'],
			},
			{
				displayName: 'Options',
				name: 'options',
				type: 'collection',
				placeholder: 'Add option',
				default: {},
				options: [
					{
						displayName: 'Button Column Name or ID',
						name: 'button',
						type: 'options',
						typeOptions: {
							loadOptionsMethod: 'getButtonColumns',
							loadOptionsDependsOn: ['boardId.value'],
						},
						default: '',
						description:
							'For Button Clicked: only this button. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
						displayOptions: boardScopeOption,
					},
					{
						displayName: 'Ignore Changes Made by This Credential',
						name: 'ignoreOwn',
						type: 'boolean',
						default: false,
						description:
							'Whether to skip events caused through the API by the credential’s user, e.g. a Tuesday node later in this workflow, so the workflow doesn’t trigger itself',
					},
					{
						displayName: 'Only When These Columns Change Names or IDs',
						name: 'columns',
						type: 'multiOptions',
						typeOptions: {
							loadOptionsMethod: 'getColumns',
							loadOptionsDependsOn: ['boardId.value'],
						},
						default: [],
						description:
							'For Item Updated: only changes to these columns. Choose from the list, or specify IDs using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
						displayOptions: boardScopeOption,
					},
					{
						displayName: 'Output',
						name: 'output',
						type: 'options',
						options: [
							{
								name: 'Simple',
								value: 'simple',
								description: 'The event, the item with readable column values, and what changed',
							},
							{ name: 'Raw', value: 'raw', description: 'The payload as Tuesday sends it' },
						],
						default: 'simple',
					},
				],
			},
		],
	};

	methods = { listSearch, loadOptions };

	webhookMethods = {
		default: {
			async checkExists(this: IHookFunctions): Promise<boolean> {
				const data = this.getWorkflowStaticData('node') as Subscription;
				if (!data.webhookId || !data.workspaceId || !data.secret) return false;
				const { workspaceId, boardId } = await target(this);
				const hooks = await api<IDataObject[]>(
					this,
					'GET',
					`/workspaces/${data.workspaceId}/webhooks`,
				);
				const hook = hooks.find((h) => h.id === data.webhookId);
				if (!hook) return false;
				const current =
					hook.url === this.getNodeWebhookUrl('default') &&
					hook.workspace_id === workspaceId &&
					(hook.board_id ?? null) === boardId &&
					sameEvents(hook.events as string[], this.getNodeParameter('events') as string[]);
				if (current) return true;
				// Settings changed since: replace it.
				await api(this, 'DELETE', `/webhooks/${data.webhookId}`).catch(() => undefined);
				return false;
			},

			async create(this: IHookFunctions): Promise<boolean> {
				const { workspaceId, boardId } = await target(this);
				const me = await api(this, 'GET', '/me');
				const hook = await api(this, 'POST', `/workspaces/${workspaceId}/webhooks`, {
					name: `n8n: ${this.getWorkflow().name ?? 'workflow'}`.slice(0, 200),
					url: this.getNodeWebhookUrl('default'),
					board_id: boardId,
					events: this.getNodeParameter('events') as string[],
				});
				const data = this.getWorkflowStaticData('node') as Subscription;
				data.webhookId = hook.id as string;
				data.secret = hook.secret as string;
				data.workspaceId = workspaceId;
				data.userId = (me.user as IDataObject).id as string;
				return true;
			},

			async delete(this: IHookFunctions): Promise<boolean> {
				const data = this.getWorkflowStaticData('node') as Subscription;
				if (data.webhookId) {
					try {
						await api(this, 'DELETE', `/webhooks/${data.webhookId}`);
					} catch (e) {
						if (!(e instanceof NodeApiError) || e.httpCode !== '404') return false;
					}
				}
				delete data.webhookId;
				delete data.secret;
				delete data.workspaceId;
				delete data.userId;
				return true;
			},
		},
	};

	async webhook(this: IWebhookFunctions): Promise<IWebhookResponseData> {
		const req = this.getRequestObject();
		const res = this.getResponseObject();
		const data = this.getWorkflowStaticData('node') as Subscription;
		const raw =
			(req as { rawBody?: Buffer }).rawBody ?? Buffer.from(JSON.stringify(this.getBodyData()));
		if (!data.secret || !verify(data.secret, raw, req.headers['x-tuesday-signature'])) {
			res.status(401).json({
				error: data.secret
					? 'Invalid signature'
					: 'Unknown webhook: turn the workflow off and on again',
			});
			return { noWebhookResponse: true };
		}
		const payload = this.getBodyData() as IDataObject;
		const options = this.getNodeParameter('options', {}) as IDataObject;
		const keep =
			payload.event !== 'ping' &&
			wanted(payload, {
				columns: options.columns as string[] | undefined,
				button: options.button as string | undefined,
				ignoreUserId: options.ignoreOwn ? data.userId : undefined,
			});
		if (!keep) {
			res.status(200).json({ ok: true, skipped: true });
			return { noWebhookResponse: true };
		}
		const delivery = req.headers['x-tuesday-delivery'];
		const deliveryId = typeof delivery === 'string' ? delivery : undefined;
		const json =
			options.output === 'raw'
				? { ...payload, delivery_id: deliveryId }
				: simplifyEvent(payload, await baseUrl(this), deliveryId);
		return { workflowData: [this.helpers.returnJsonArray([json])] };
	}
}
