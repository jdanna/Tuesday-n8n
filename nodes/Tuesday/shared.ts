/** Pure helpers shared by the Tuesday nodes: column mapping, filters, output shaping and error text. No n8n runtime here, so
 *  test/*.test.ts covers it directly. */
import type {
	FieldType,
	IDataObject,
	INodePropertyOptions,
	ResourceMapperField,
} from 'n8n-workflow';
import type { components } from './api-types';

type Schemas = components['schemas'];
export type Field = Schemas['Field'];
export type Group = Schemas['Group'];
export type BoardDetail = Schemas['BoardDetail'];
export type FieldTypeMeta = Pick<
	Schemas['FieldTypeMeta'],
	'key' | 'computed' | 'has_value' | 'accepts_uploads' | 'clickable'
>;
export type Output = 'simple' | 'raw' | 'both';

/** The API's `format` for each output choice. */
export const FORMATS: Record<Output, string> = { simple: 'named', raw: 'values', both: 'full' };

/** Tuesday's named colors (tuesday/palette.json, from Tuesday's backend/tests/shared; checked by test/shared.test.ts). */
export const PALETTE = [
	'teal',
	'blue',
	'violet',
	'pink',
	'red',
	'orange',
	'amber',
	'lime',
	'green',
	'cyan',
	'slate',
];

/** Filter operators the API knows (`/meta` lists each column type's). The server refuses one a column doesn't take. */
export const OPERATORS: INodePropertyOptions[] = [
	{ name: 'Is', value: 'eq' },
	{ name: 'Is Not', value: 'neq' },
	{ name: 'Contains', value: 'contains' },
	{ name: 'Does Not Contain', value: 'not_contains' },
	{ name: 'Greater Than', value: 'gt' },
	{ name: 'Greater Than or Equal', value: 'gte' },
	{ name: 'Less Than', value: 'lt' },
	{ name: 'Less Than or Equal', value: 'lte' },
	{ name: 'Is Empty', value: 'empty' },
	{ name: 'Is Not Empty', value: 'not_empty' },
];
const NO_VALUE = new Set(['empty', 'not_empty']);

/** Pseudo-columns every board can filter on (`filters.ROW_META` and `$group` in the API). */
export const ROW_META: INodePropertyOptions[] = [
	{ name: 'Group', value: '$group', description: 'Group name or ID' },
	{ name: 'Created At', value: '$created_at' },
	{ name: 'Last Updated At', value: '$updated_at' },
	{ name: 'Created By', value: '$created_by' },
	{ name: 'Last Updated By', value: '$updated_by' },
];

/** Column types the mapper writes: not computed ones, buttons or files (those go through File → Upload). Types this node
 *  doesn't know yet count as text. */
export function writable(field: Field, types: Map<string, FieldTypeMeta>): boolean {
	const t = types.get(field.type);
	return !t || (!t.computed && t.has_value && !t.accepts_uploads);
}

const MAPPER_TYPES: Record<string, FieldType> = {
	number: 'number',
	rating: 'number',
	checkbox: 'boolean',
	date: 'dateTime',
	single_select: 'options',
};
/** What a column takes when that isn't obvious from its type. */
const HINTS: Record<string, string> = {
	multi_select: 'labels, comma-separated',
	people: 'emails or names, comma-separated',
	connection: 'item names or IDs, comma-separated',
	time_tracking: 'e.g. 1h 30m',
	record: 'record ID or name',
};
/** Types whose `eq` filter matches a written value exactly, so an upsert can match on them. */
const MATCHABLE = new Set([
	'text',
	'long_text',
	'email',
	'phone',
	'url',
	'number',
	'date',
	'single_select',
]);

export function selectOptions(field: Field): Array<{ id: string; label: string }> {
	const options = field.config.options;
	return Array.isArray(options) ? (options as Array<{ id: string; label: string }>) : [];
}

/** A board's writable columns as resource mapper fields, keyed by column id so a rename never breaks a saved workflow. */
export function mapperFields(
	fields: Field[],
	types: Map<string, FieldTypeMeta>,
): ResourceMapperField[] {
	return fields
		.filter((f) => writable(f, types))
		.map((f) => {
			// n8n refuses a value missing from an options field's list, so a select that adds new labels takes text
			const adds = f.type === 'single_select' && f.config.auto_create !== false;
			const type = adds ? 'string' : (MAPPER_TYPES[f.type] ?? 'string');
			const hint = adds ? 'a label; new ones are added' : HINTS[f.type];
			const field: ResourceMapperField = {
				id: f.id,
				displayName: hint ? `${f.name} (${hint})` : f.name,
				required: false,
				defaultMatch: false,
				canBeUsedToMatch: MATCHABLE.has(f.type),
				display: true,
				type,
			};
			if (type === 'options')
				field.options = selectOptions(f).map((o) => ({ name: o.label, value: o.label }));
			return field;
		});
}

export interface MapperValue {
	mappingMode: string;
	value: IDataObject | null;
}

function isEmpty(v: unknown): boolean {
	return v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0);
}

/** A date column takes `YYYY-MM-DD` unless it shows times: n8n's date picker and Luxon values carry a time, which would turn a
 *  plain date into a UTC timestamp. */
export function dateValue(v: unknown, includeTime: boolean): unknown {
	if (v && typeof v === 'object' && typeof (v as { toISO?: unknown }).toISO === 'function') {
		const d = v as { toISO(): string; toISODate(): string };
		return includeTime ? d.toISO() : d.toISODate();
	}
	if (v instanceof Date) return includeTime ? v.toISOString() : v.toISOString().slice(0, 10);
	if (typeof v === 'string' && !includeTime) {
		const day = /^(\d{4}-\d{2}-\d{2})T/.exec(v.trim());
		if (day) return day[1];
	}
	return v;
}

/** The `values` body of a row write, keyed by column id. "Map automatically" matches input keys to column ids or names
 *  (ignoring case) and leaves other keys out; empty values are skipped unless `clearEmpty` sends them as clears. */
export function columnValues(
	mapper: MapperValue,
	input: IDataObject,
	fields: Field[],
	types: Map<string, FieldTypeMeta>,
	clearEmpty = false,
): IDataObject {
	const byId = new Map(fields.map((f) => [f.id, f]));
	const byName = new Map(fields.map((f) => [f.name.toLowerCase(), f]));
	const pairs: Array<[Field, unknown]> = [];
	if (mapper.mappingMode === 'autoMapInputData') {
		for (const [key, v] of Object.entries(input)) {
			const f = byId.get(key) ?? byName.get(key.toLowerCase());
			if (f && writable(f, types)) pairs.push([f, v]);
		}
	} else {
		for (const [id, v] of Object.entries(mapper.value ?? {})) {
			const f = byId.get(id);
			if (!f) throw new Error(`Column ${id} is no longer on this board: refresh the column list`);
			pairs.push([f, v]);
		}
	}
	const values: IDataObject = {};
	for (const [f, raw] of pairs) {
		const v = f.type === 'date' ? dateValue(raw, f.config.include_time === true) : raw;
		if (!isEmpty(v)) values[f.id] = v as IDataObject[string];
		else if (clearEmpty) values[f.id] = null;
	}
	return values;
}

export interface FilterCondition {
	column: string;
	operator: string;
	value?: string;
	join?: string;
}

/** The API's flat filter list. A condition without a value would be dropped by the server (a half-built filter), which could
 *  quietly match every item, so it's refused here. `$group` takes group names as well as ids. */
export function buildFilters(conditions: FilterCondition[], groups: Group[] = []): IDataObject[] {
	return conditions.map((c, i) => {
		const filter: IDataObject = { field: c.column, op: c.operator };
		if (!NO_VALUE.has(c.operator)) {
			const value = (c.value ?? '').trim();
			if (!value) throw new Error(`Filter ${i + 1} needs a value (or use "Is Empty")`);
			filter.value = c.column === '$group' ? groupIds(value, groups) : value;
		}
		if (i > 0 && c.join === 'or') filter.join = 'or';
		return filter;
	});
}

function groupIds(value: string, groups: Group[]): string[] {
	return value
		.split(',')
		.map((v) => v.trim())
		.filter(Boolean)
		.map(
			(v) => groups.find((g) => g.id === v || g.name.toLowerCase() === v.toLowerCase())?.id ?? v,
		);
}

const ROW_KEYS = ['id', 'number', 'title', 'board_id', 'group_id', 'group', 'parent_row_id', 'url'];
const ROW_TAIL = [
	'created_at',
	'updated_at',
	'created_by',
	'updated_by',
	'subitem_count',
	'comment_count',
	'deleted',
];

/** An item as the API returns it, shaped for the chosen output. Simple flattens `fields` (column name → plain value) beside the
 *  item's own keys; a column named like one of those stays under `fields`. */
export function shapeRow(
	row: IDataObject,
	output: Output,
	ctx: { baseUrl: string; groups?: Map<string, string> },
): IDataObject {
	const url = row.url ?? `${ctx.baseUrl}/rows/${row.id as string}`;
	const group =
		ctx.groups && typeof row.group_id === 'string'
			? (ctx.groups.get(row.group_id) ?? null)
			: undefined;
	if (output !== 'simple') {
		const { fields, ...rest } = row;
		return {
			...rest,
			...(output === 'both' && fields !== undefined ? { fields } : {}),
			url,
			...(group !== undefined ? { group } : {}),
		};
	}
	const out: IDataObject = {};
	const extra: IDataObject = { url, group };
	for (const key of ROW_KEYS) {
		const v = key in extra ? extra[key] : row[key];
		if (v !== undefined) out[key] = v;
	}
	const clashes: IDataObject = {};
	for (const [name, v] of Object.entries((row.fields as IDataObject | undefined) ?? {})) {
		if (name in out || ROW_TAIL.includes(name)) clashes[name] = v;
		else out[name] = v;
	}
	for (const key of ROW_TAIL) if (row[key] !== undefined) out[key] = row[key];
	if (Object.keys(clashes).length) out.fields = clashes;
	return out;
}

/** Ids in Tuesday links: `/boards/<id>`, `/rows/<id>` (or a board link opened on an item, `?row=<id>`), `/notebooks/<id>`. */
const UUID = '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}';
export const URL_PATTERNS = {
	board: `https?://.+/boards/(${UUID})`,
	item: `https?://.+(?:/rows/|[?&]row=)(${UUID})`,
	notebook: `https?://.+/notebooks/(${UUID})`,
};
export const ID_PATTERN = `^${UUID}$`;

export function idFromUrl(kind: keyof typeof URL_PATTERNS, url: string): string | undefined {
	return new RegExp(URL_PATTERNS[kind]).exec(url)?.[1];
}

/** A readable message and detail for an API error response (`{detail, errors}`; see backend/app/main.py). */
export function describeError(
	status: number,
	body: unknown,
): { message: string; description?: string } {
	const data = (body && typeof body === 'object' ? body : {}) as {
		detail?: unknown;
		errors?: unknown;
	};
	const detail =
		typeof data.detail === 'string'
			? data.detail
			: typeof body === 'string' && body
				? body
				: undefined;
	const errors = data.errors as
		| { fields?: Record<string, string>; limit?: number }
		| Array<{ loc?: unknown[]; msg?: string }>
		| undefined;
	if (status === 401)
		return {
			message: 'Tuesday refused the API key',
			description: 'Check the key in the credential: it may have been revoked.',
		};
	if (status === 404)
		return {
			message: detail ?? 'Not found',
			description: "It doesn't exist, or this API key's user can't see it.",
		};
	if (status === 403 && detail?.includes('read-only'))
		return { message: detail, description: 'Use a key that can write.' };
	if (status === 403 && detail?.includes('one workspace'))
		return { message: detail, description: 'Use a key that is not limited to one workspace.' };
	if (status === 422 && errors && !Array.isArray(errors) && errors.fields) {
		const lines = Object.entries(errors.fields).map(([column, msg]) => `${column}: ${msg}`);
		return {
			message: lines.length === 1 ? lines[0] : (detail ?? 'Some values are invalid'),
			description: lines.join('\n'),
		};
	}
	if (status === 422 && errors && !Array.isArray(errors) && errors.limit) {
		return {
			message: detail ?? 'This board is full',
			description: `Boards hold up to ${errors.limit} items.`,
		};
	}
	if (status === 422 && Array.isArray(errors)) {
		const lines = errors.map(
			(e) => `${(e.loc ?? []).filter((p) => p !== 'body').join('.')}: ${e.msg ?? ''}`,
		);
		return { message: detail ?? 'Invalid request', description: lines.join('\n') };
	}
	return { message: detail ?? `Tuesday returned HTTP ${status}` };
}

/** The file name in a download's Content-Disposition (`filename*=UTF-8''…`, or a plain `filename=`). */
export function fileNameFrom(disposition: unknown): string | undefined {
	const header = Array.isArray(disposition) ? disposition[0] : disposition;
	if (typeof header !== 'string') return undefined;
	const encoded = /filename\*=UTF-8''([^;]+)/i.exec(header);
	if (encoded) return decodeURIComponent(encoded[1].trim());
	return /filename="?([^";]+)"?/i.exec(header)?.[1];
}

/** A comment body with mentions first: Tuesday notifies people named as `{{user:<id>}}` (backend/app/services/mentions.py). */
export function withMentions(body: string, userIds: string[]): string {
	const mentions = userIds.filter(Boolean).map((id) => `{{user:${id}}}`);
	return mentions.length ? `${mentions.join(' ')} ${body}` : body;
}
