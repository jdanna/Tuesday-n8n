import type {
	IDataObject,
	IExecuteFunctions,
	IHookFunctions,
	IHttpRequestMethods,
	IHttpRequestOptions,
	ILoadOptionsFunctions,
	IWebhookFunctions,
	JsonObject,
} from 'n8n-workflow';
import { NodeApiError } from 'n8n-workflow';
import type { BoardDetail, FieldTypeMeta } from './shared';
import { describeError } from './shared';

export type Context =
	| IExecuteFunctions
	| ILoadOptionsFunctions
	| IHookFunctions
	| IWebhookFunctions;

interface Credentials {
	url: string;
	ignoreSslIssues?: boolean;
}

export async function baseUrl(ctx: Context): Promise<string> {
	const { url } = await ctx.getCredentials<Credentials>('tuesdayApi');
	return url.trim().replace(/\/+$/, '');
}

function decode(body: unknown): unknown {
	if (body instanceof ArrayBuffer || ArrayBuffer.isView(body)) {
		const text = new TextDecoder().decode(body as ArrayBuffer);
		try {
			return JSON.parse(text);
		} catch {
			return text;
		}
	}
	return body;
}

/** One call to Tuesday's API (`path` under /api/v1). Error responses become a NodeApiError naming what went wrong, per column
 *  for invalid values. With an `encoding` (a download) it resolves to the whole response. */
export async function api<T = IDataObject>(
	ctx: Context,
	method: IHttpRequestMethods,
	path: string,
	body?: IDataObject | IDataObject[] | FormData,
	qs?: IDataObject,
	extra: Partial<IHttpRequestOptions> = {},
): Promise<T> {
	const credentials = await ctx.getCredentials<Credentials>('tuesdayApi');
	const options: IHttpRequestOptions = {
		method,
		url: `${credentials.url.trim().replace(/\/+$/, '')}/api/v1${path}`,
		qs,
		body,
		json: !(body instanceof FormData) && extra.encoding === undefined,
		skipSslCertificateValidation: credentials.ignoreSslIssues === true,
		ignoreHttpStatusErrors: true,
		returnFullResponse: true,
		...extra,
	};
	const res = (await ctx.helpers.httpRequestWithAuthentication.call(
		ctx,
		'tuesdayApi',
		options,
	)) as {
		statusCode: number;
		body: unknown;
		headers: IDataObject;
	};
	if (res.statusCode >= 400) {
		const data = decode(res.body);
		const { message, description } = describeError(res.statusCode, data);
		throw new NodeApiError(
			ctx.getNode(),
			(data && typeof data === 'object' ? data : { message: data }) as JsonObject,
			{
				message,
				description,
				httpCode: String(res.statusCode),
			},
		);
	}
	// Binary downloads (an `encoding`) need the headers too: the file's name and type.
	return (extra.encoding ? res : res.body) as T;
}

/** Items matching a row query, `limit` at most (all with `limit` undefined), a page at a time. */
export async function queryRows(
	ctx: Context,
	boardId: string,
	query: IDataObject,
	limit?: number,
): Promise<IDataObject[]> {
	const pageSize = 500;
	const rows: IDataObject[] = [];
	for (let offset = 0; ; offset += pageSize) {
		const want = limit === undefined ? pageSize : Math.min(pageSize, limit - rows.length);
		const page = await api(ctx, 'POST', `/boards/${boardId}/rows/query`, {
			...query,
			limit: want,
			offset,
		});
		const got = (page.rows as IDataObject[]) ?? [];
		rows.push(...got);
		if (
			got.length < want ||
			rows.length >= ((page.total as number) ?? 0) ||
			(limit !== undefined && rows.length >= limit)
		) {
			return rows;
		}
	}
}

/** Lookups an execution repeats for every input item: column types and board layouts, fetched once. */
export class Lookups {
	private meta?: Promise<Map<string, FieldTypeMeta>>;
	private boards = new Map<string, Promise<BoardDetail>>();
	private base?: Promise<string>;

	constructor(private ctx: Context) {}

	fieldTypes(): Promise<Map<string, FieldTypeMeta>> {
		this.meta ??= api(this.ctx, 'GET', '/meta').then(
			(meta) => new Map((meta.field_types as FieldTypeMeta[]).map((t) => [t.key, t])),
		);
		return this.meta;
	}

	board(id: string): Promise<BoardDetail> {
		let board = this.boards.get(id);
		if (!board) {
			board = api<BoardDetail>(this.ctx, 'GET', `/boards/${id}`);
			this.boards.set(id, board);
		}
		return board;
	}

	forget(id: string): void {
		this.boards.delete(id);
	}

	async groupNames(boardId: string): Promise<Map<string, string>> {
		return new Map((await this.board(boardId)).groups.map((g) => [g.id, g.name]));
	}

	baseUrl(): Promise<string> {
		this.base ??= baseUrl(this.ctx);
		return this.base;
	}
}
