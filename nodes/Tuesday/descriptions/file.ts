import type { IDataObject, INodeExecutionData, INodeProperties } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';
import { fileNameFrom } from '../shared';
import { api } from '../transport';
import type { Operation } from './common';
import { itemParam, locator, operations, show } from './common';

const R = 'file';

const fileColumn: INodeProperties = {
	displayName: 'Files Column Name or ID',
	name: 'columnId',
	type: 'options',
	typeOptions: { loadOptionsMethod: 'getFileColumns', loadOptionsDependsOn: ['itemId.value'] },
	required: true,
	default: '',
	description:
		'Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>',
};

export const fileDescription: INodeProperties[] = [
	operations(
		R,
		[
			[
				'Download',
				'download',
				'Download a file',
				'Download a file, or every file in an item’s Files column',
			],
			['Upload', 'upload', 'Upload a file to an item', 'Add a file to an item’s Files column'],
		],
		'upload',
	),
	{
		displayName: 'Download',
		name: 'source',
		type: 'options',
		options: [
			{
				name: 'Files in a Column',
				value: 'column',
				description: 'Every file in an item’s Files column, one output item each',
			},
			{ name: 'One File by ID', value: 'file' },
		],
		default: 'column',
		displayOptions: show(R, 'download'),
	},
	{ ...itemParam(show(R, 'upload')) },
	{ ...itemParam({ show: { resource: [R], operation: ['download'], source: ['column'] } }) },
	{ ...fileColumn, displayOptions: show(R, 'upload') },
	{
		...fileColumn,
		displayOptions: { show: { resource: [R], operation: ['download'], source: ['column'] } },
	},
	{
		displayName: 'File ID',
		name: 'fileId',
		type: 'string',
		required: true,
		default: '',
		displayOptions: { show: { resource: [R], operation: ['download'], source: ['file'] } },
	},
	{
		displayName: 'Input Binary Field',
		name: 'binaryPropertyName',
		type: 'string',
		required: true,
		default: 'data',
		hint: 'The name of the input binary field holding the file',
		displayOptions: show(R, 'upload'),
	},
	{
		displayName: 'Put Output File in Field',
		name: 'binaryPropertyName',
		type: 'string',
		required: true,
		default: 'data',
		hint: 'The name of the output binary field to put the file in',
		displayOptions: show(R, 'download'),
	},
];

export const file: Record<string, Operation> = {
	async upload(i) {
		const itemId = locator(this, 'itemId', i);
		const column = this.getNodeParameter('columnId', i) as string;
		const prop = this.getNodeParameter('binaryPropertyName', i) as string;
		const binary = this.helpers.assertBinaryData(i, prop);
		const buffer = await this.helpers.getBinaryDataBuffer(i, prop);
		const form = new FormData();
		const type = binary.mimeType || 'application/octet-stream';
		form.append('file', new Blob([new Uint8Array(buffer)], { type }), binary.fileName ?? 'file');
		const stored = await api(this, 'POST', `/rows/${itemId}/fields/${column}/files`, form);
		return [{ json: { ...stored, item_id: itemId, column_id: column }, pairedItem: { item: i } }];
	},

	async download(i) {
		const prop = this.getNodeParameter('binaryPropertyName', i) as string;
		let files: IDataObject[];
		if (this.getNodeParameter('source', i) === 'file') {
			files = [{ id: (this.getNodeParameter('fileId', i) as string).trim() }];
		} else {
			const itemId = locator(this, 'itemId', i);
			const column = this.getNodeParameter('columnId', i) as string;
			const row = await api(this, 'GET', `/rows/${itemId}`, undefined, { format: 'values' });
			const value = (row.values as IDataObject)[column];
			if (value === undefined) {
				throw new NodeOperationError(this.getNode(), 'That column isn’t on the item’s board', {
					itemIndex: i,
				});
			}
			files = (value as IDataObject[] | null) ?? [];
		}
		const out: INodeExecutionData[] = [];
		for (const f of files) {
			const res = await api<{ body: ArrayBuffer; headers: IDataObject }>(
				this,
				'GET',
				`/files/${f.id as string}`,
				undefined,
				{ download: true },
				{
					encoding: 'arraybuffer',
				},
			);
			const name =
				(f.name as string | undefined) ??
				fileNameFrom(res.headers['content-disposition']) ??
				'file';
			const type = (res.headers['content-type'] as string | undefined)?.split(';')[0];
			const data = await this.helpers.prepareBinaryData(Buffer.from(res.body), name, type);
			out.push({ json: { ...f, name }, binary: { [prop]: data }, pairedItem: { item: i } });
		}
		return out;
	},
};
