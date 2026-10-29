import type {
	IExecuteFunctions,
	INodeExecutionData,
	INodeType,
	INodeTypeDescription,
	JsonObject,
} from 'n8n-workflow';
import { NodeApiError, NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';
import { board, boardDescription } from './descriptions/board';
import { column, columnDescription } from './descriptions/column';
import { comment, commentDescription } from './descriptions/comment';
import type { Operation } from './descriptions/common';
import { file, fileDescription } from './descriptions/file';
import { group, groupDescription } from './descriptions/group';
import { item, itemDescription } from './descriptions/item';
import { notebook, notebookDescription } from './descriptions/notebook';
import { subitem, subitemDescription } from './descriptions/subitem';
import {
	member,
	memberDescription,
	workspace,
	workspaceDescription,
} from './descriptions/workspace';
import { listSearch, loadOptions, resourceMapping } from './methods';
import { Lookups } from './transport';

const RESOURCES: Record<string, Record<string, Operation>> = {
	board,
	column,
	comment,
	file,
	group,
	item,
	member,
	notebook,
	subitem,
	workspace,
};

export class Tuesday implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Tuesday',
		name: 'tuesday',
		icon: { light: 'file:tuesday.svg', dark: 'file:tuesday.dark.svg' },
		group: ['transform'],
		version: 1,
		subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
		description:
			'Read and change boards, items, columns, groups, comments, files and notebooks in Tuesday',
		defaults: { name: 'Tuesday' },
		usableAsTool: true,
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		credentials: [{ name: 'tuesdayApi', required: true }],
		properties: [
			{
				displayName: 'Resource',
				name: 'resource',
				type: 'options',
				noDataExpression: true,
				options: [
					{ name: 'Board', value: 'board' },
					{ name: 'Column', value: 'column' },
					{ name: 'Comment', value: 'comment' },
					{ name: 'File', value: 'file' },
					{ name: 'Group', value: 'group' },
					{ name: 'Item', value: 'item' },
					{ name: 'Member', value: 'member' },
					{ name: 'Notebook', value: 'notebook' },
					{ name: 'Subitem', value: 'subitem' },
					{ name: 'Workspace', value: 'workspace' },
				],
				default: 'item',
			},
			...boardDescription,
			...columnDescription,
			...commentDescription,
			...fileDescription,
			...groupDescription,
			...itemDescription,
			...memberDescription,
			...notebookDescription,
			...subitemDescription,
			...workspaceDescription,
		],
	};

	methods = { listSearch, loadOptions, resourceMapping };

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const out: INodeExecutionData[] = [];
		const lookups = new Lookups(this);
		for (let i = 0; i < items.length; i++) {
			try {
				const resource = this.getNodeParameter('resource', i) as string;
				const operation = this.getNodeParameter('operation', i) as string;
				const run = RESOURCES[resource]?.[operation];
				if (!run)
					throw new NodeOperationError(
						this.getNode(),
						`Unknown operation ${resource}: ${operation}`,
						{ itemIndex: i },
					);
				out.push(...(await run.call(this, i, lookups)));
			} catch (error) {
				if (this.continueOnFail()) {
					out.push({ json: { error: (error as Error).message }, pairedItem: { item: i } });
					continue;
				}
				// Both error classes hand back an error of their own kind as it is: this only adds the item's index.
				if (error instanceof NodeApiError) {
					error.context.itemIndex = i;
					throw new NodeApiError(this.getNode(), error as unknown as JsonObject);
				}
				if (error instanceof NodeOperationError) error.context.itemIndex = i;
				throw new NodeOperationError(this.getNode(), error as Error, { itemIndex: i });
			}
		}
		return [out];
	}
}
