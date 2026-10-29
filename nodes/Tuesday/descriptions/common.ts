import type {
	IDataObject,
	IDisplayOptions,
	IExecuteFunctions,
	INodeExecutionData,
	INodeProperties,
} from 'n8n-workflow';
import type { Lookups } from '../transport';
import { ID_PATTERN, URL_PATTERNS } from '../shared';

/** One operation of a resource: what it returns for input item `i`. */
export type Operation = (
	this: IExecuteFunctions,
	i: number,
	lookups: Lookups,
) => Promise<INodeExecutionData[]>;

export function json(data: IDataObject | IDataObject[], i: number): INodeExecutionData[] {
	return (Array.isArray(data) ? data : [data]).map((d) => ({ json: d, pairedItem: { item: i } }));
}

export function show(resource: string, ...operation: string[]): IDisplayOptions {
	return { show: { resource: [resource], operation } };
}

const idMode = (placeholder: string) => ({
	displayName: 'ID',
	name: 'id',
	type: 'string' as const,
	placeholder,
	validation: [
		{ type: 'regex' as const, properties: { regex: ID_PATTERN, errorMessage: 'Not a valid ID' } },
	],
});

const urlMode = (kind: keyof typeof URL_PATTERNS, placeholder: string) => ({
	displayName: 'By URL',
	name: 'url',
	type: 'string' as const,
	placeholder,
	validation: [
		{
			type: 'regex' as const,
			properties: { regex: URL_PATTERNS[kind], errorMessage: `Not a Tuesday ${kind} link` },
		},
	],
	extractValue: { type: 'regex' as const, regex: URL_PATTERNS[kind] },
});

export function workspaceParam(displayOptions: IDisplayOptions): INodeProperties {
	return {
		displayName: 'Workspace',
		name: 'workspaceId',
		type: 'resourceLocator',
		default: { mode: 'list', value: '' },
		required: true,
		modes: [
			{
				displayName: 'From List',
				name: 'list',
				type: 'list',
				typeOptions: { searchListMethod: 'searchWorkspaces' },
			},
			idMode('d44aedc8-52c5-46a0-87de-74bbbb5319ea'),
		],
		displayOptions,
	};
}

export function boardParam(
	displayOptions: IDisplayOptions,
	{
		name = 'boardId',
		displayName = 'Board',
		description,
	}: { name?: string; displayName?: string; description?: string } = {},
): INodeProperties {
	return {
		displayName,
		name,
		type: 'resourceLocator',
		default: { mode: 'list', value: '' },
		required: true,
		description,
		modes: [
			{
				displayName: 'From List',
				name: 'list',
				type: 'list',
				typeOptions: { searchListMethod: 'searchBoards', searchable: true },
			},
			urlMode('board', 'https://tuesday.example.com/boards/…'),
			idMode('e1091213-bede-4ed6-b6fa-e92bfab8d13d'),
		],
		displayOptions,
	};
}

export function itemParam(
	displayOptions: IDisplayOptions,
	{
		name = 'itemId',
		displayName = 'Item',
		description,
	}: { name?: string; displayName?: string; description?: string } = {},
): INodeProperties {
	return {
		displayName,
		name,
		type: 'resourceLocator',
		default: { mode: 'list', value: '' },
		required: true,
		description,
		modes: [
			{
				displayName: 'From List',
				name: 'list',
				type: 'list',
				typeOptions: {
					searchListMethod: 'searchItems',
					searchable: true,
					searchFilterRequired: true,
				},
			},
			urlMode('item', 'https://tuesday.example.com/rows/…'),
			idMode('68083ca2-6108-4fc7-a8bc-b975a40a87a8'),
		],
		displayOptions,
	};
}

export function notebookParam(displayOptions: IDisplayOptions): INodeProperties {
	return {
		displayName: 'Notebook',
		name: 'notebookId',
		type: 'resourceLocator',
		default: { mode: 'list', value: '' },
		required: true,
		modes: [
			{
				displayName: 'From List',
				name: 'list',
				type: 'list',
				typeOptions: { searchListMethod: 'searchNotebooks', searchable: true },
			},
			urlMode('notebook', 'https://tuesday.example.com/notebooks/…'),
			idMode('2b7c0a4e-1f6d-4c5e-9a8b-3d2e1f0a9b8c'),
		],
		displayOptions,
	};
}

export function outputParam(displayOptions: IDisplayOptions): INodeProperties {
	return {
		displayName: 'Output',
		name: 'output',
		type: 'options',
		default: 'simple',
		options: [
			{
				name: 'Simple',
				value: 'simple',
				description:
					'Column names with readable values (labels, names, titles) beside the item’s own fields',
			},
			{
				name: 'Raw',
				value: 'raw',
				description: 'Values keyed by column ID, as stored (option IDs, user IDs…)',
			},
			{ name: 'Both', value: 'both', description: 'Raw values and readable fields' },
		],
		displayOptions,
	};
}

export function returnAllParams(displayOptions: IDisplayOptions): INodeProperties[] {
	return [
		{
			displayName: 'Return All',
			name: 'returnAll',
			type: 'boolean',
			default: false,
			description: 'Whether to return all results or only up to a given limit',
			displayOptions,
		},
		{
			displayName: 'Limit',
			name: 'limit',
			type: 'number',
			typeOptions: { minValue: 1 },
			default: 50,
			description: 'Max number of results to return',
			displayOptions: { show: { ...displayOptions.show, returnAll: [false] } },
		},
	];
}

/** A resource locator's value (list, URL or ID mode). */
export function locator(ctx: IExecuteFunctions, name: string, i: number): string {
	return (ctx.getNodeParameter(name, i, '', { extractValue: true }) as string).trim();
}

/** Every operation and its action text, for one resource's Operation parameter. */
export function operations(
	resource: string,
	ops: Array<[name: string, value: string, action: string, description?: string]>,
	defaultOp: string,
): INodeProperties {
	return {
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: [resource] } },
		options: ops.map(([name, value, action, description]) => ({
			name,
			value,
			action,
			description: description ?? action,
		})),
		default: defaultOp,
	};
}
