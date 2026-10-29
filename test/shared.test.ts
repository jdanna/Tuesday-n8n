import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { BoardDetail, FieldTypeMeta } from '../nodes/Tuesday/shared';
import {
	PALETTE,
	buildFilters,
	columnValues,
	dateValue,
	describeError,
	fileNameFrom,
	idFromUrl,
	mapperFields,
	shapeRow,
	withMentions,
} from '../nodes/Tuesday/shared';
import row from './fixtures/row.json';

const board = JSON.parse(
	readFileSync(new URL('./fixtures/board.json', import.meta.url), 'utf8'),
) as BoardDetail;
const types = new Map(
	(
		JSON.parse(
			readFileSync(new URL('./fixtures/field-types.json', import.meta.url), 'utf8'),
		) as FieldTypeMeta[]
	).map((t) => [t.key, t]),
);
const col = (name: string) => board.fields.find((f) => f.name === name)!;

describe('mapperFields', () => {
	const fields = mapperFields(board.fields, types);
	const byName = Object.fromEntries(fields.map((f) => [f.displayName.replace(/ \(.*\)$/, ''), f]));

	it('lists writable columns by id, leaving computed ones out', () => {
		expect(byName.Cost).toBeUndefined(); // formula
		expect(byName.Name.id).toBe(col('Name').id);
		expect(fields.every((f) => !f.required && f.display)).toBe(true);
	});

	it('gives each column an n8n type, labels for statuses and hints where the type is unclear', () => {
		expect(byName.Estimate.type).toBe('number');
		expect(byName.Done.type).toBe('boolean');
		expect(byName['Due date'].type).toBe('dateTime');
		expect(byName.Status.type).toBe('string'); // adds new labels, which n8n's options field would refuse
		const fixed = mapperFields(
			[{ ...col('Status'), config: { ...col('Status').config, auto_create: false } }],
			types,
		)[0];
		expect(fixed.type).toBe('options');
		expect(fixed.options?.map((o) => o.value)).toContain('In progress');
		expect(byName.Owner.type).toBe('string');
		expect(fields.find((f) => f.id === col('Owner').id)?.displayName).toBe(
			'Owner (emails or names, comma-separated)',
		);
	});

	it('matches only on columns an equality filter finds exactly', () => {
		expect(byName.Name.canBeUsedToMatch).toBe(true);
		expect(byName.Status.canBeUsedToMatch).toBe(true);
		expect(byName.Owner.canBeUsedToMatch).toBe(false);
		expect(byName.Tags.canBeUsedToMatch).toBe(false);
	});

	it('treats a type it does not know as text', () => {
		const [f] = mapperFields([{ ...col('Name'), type: 'hologram' }], types);
		expect(f.type).toBe('string');
	});
});

describe('columnValues', () => {
	const status = col('Status');
	const due = col('Due date');

	it('sends manually mapped values by column id and skips empty ones', () => {
		const values = columnValues(
			{
				mappingMode: 'defineBelow',
				value: { [status.id]: 'Done', [due.id]: '', [col('Tags').id]: [] },
			},
			{},
			board.fields,
			types,
		);
		expect(values).toEqual({ [status.id]: 'Done' });
	});

	it('clears empty values when asked', () => {
		const values = columnValues(
			{ mappingMode: 'defineBelow', value: { [due.id]: null } },
			{},
			board.fields,
			types,
			true,
		);
		expect(values).toEqual({ [due.id]: null });
	});

	it('maps input keys to columns by name or id, ignoring case and unknown or computed keys', () => {
		const values = columnValues(
			{ mappingMode: 'autoMapInputData', value: null },
			{ status: 'Blocked', [due.id]: '2026-01-05', Cost: 9, id: 'x', Unrelated: 1 },
			board.fields,
			types,
		);
		expect(values).toEqual({ [status.id]: 'Blocked', [due.id]: '2026-01-05' });
	});

	it('refuses a mapped column that is gone', () => {
		expect(() =>
			columnValues({ mappingMode: 'defineBelow', value: { nope: 1 } }, {}, board.fields, types),
		).toThrow(/no longer on this board/);
	});

	it('keeps a date column without times to the day', () => {
		const values = columnValues(
			{ mappingMode: 'defineBelow', value: { [due.id]: '2026-03-04T00:00:00.000-05:00' } },
			{},
			board.fields,
			types,
		);
		expect(values[due.id]).toBe('2026-03-04');
	});
});

describe('dateValue', () => {
	const luxonLike = { toISO: () => '2026-03-04T09:30:00.000+01:00', toISODate: () => '2026-03-04' };

	it('reads Luxon dates and ISO strings', () => {
		expect(dateValue(luxonLike, false)).toBe('2026-03-04');
		expect(dateValue(luxonLike, true)).toBe('2026-03-04T09:30:00.000+01:00');
		expect(dateValue('2026-03-04T09:30:00Z', true)).toBe('2026-03-04T09:30:00Z');
		expect(dateValue('2026-03-04/2026-03-08', false)).toBe('2026-03-04/2026-03-08');
	});
});

describe('buildFilters', () => {
	it('builds the API list, joining with or only after the first condition', () => {
		expect(
			buildFilters([
				{ column: 'Status', operator: 'eq', value: 'Done', join: 'or' },
				{ column: 'Due date', operator: 'lt', value: 'today', join: 'or' },
				{ column: 'Owner', operator: 'empty', value: 'ignored', join: 'and' },
			]),
		).toEqual([
			{ field: 'Status', op: 'eq', value: 'Done' },
			{ field: 'Due date', op: 'lt', value: 'today', join: 'or' },
			{ field: 'Owner', op: 'empty' },
		]);
	});

	it('refuses a condition without a value, which the server would drop and match everything', () => {
		expect(() => buildFilters([{ column: 'Status', operator: 'eq', value: '  ' }])).toThrow(
			/needs a value/,
		);
	});

	it('takes group names for the group pseudo-column', () => {
		const [backlog] = board.groups.filter((g) => g.name === 'Backlog');
		expect(
			buildFilters([{ column: '$group', operator: 'eq', value: 'backlog, 123' }], board.groups),
		).toEqual([{ field: '$group', op: 'eq', value: [backlog.id, '123'] }]);
	});
});

describe('shapeRow', () => {
	const ctx = { baseUrl: 'https://t.example', groups: new Map([[row.group_id, 'This sprint']]) };

	it('flattens readable fields beside the item’s own keys', () => {
		const out = shapeRow(row, 'simple', ctx);
		expect(out).toMatchObject({
			id: row.id,
			title: 'Dark mode polish',
			group: 'This sprint',
			Status: 'Blocked',
			Owner: ['Priya Shah'],
		});
		expect(out.url).toBe(`https://t.example/rows/${row.id}`);
		expect(out.values).toBeUndefined();
		expect(Object.keys(out).slice(0, 4)).toEqual(['id', 'number', 'title', 'board_id']);
	});

	it('keeps a column named like an item key under fields', () => {
		const out = shapeRow({ ...row, fields: { title: 'clash', Status: 'Done' } }, 'simple', ctx);
		expect(out.title).toBe('Dark mode polish');
		expect(out.fields).toEqual({ title: 'clash' });
	});

	it('returns raw values or both', () => {
		expect(shapeRow(row, 'raw', ctx).fields).toBeUndefined();
		expect(shapeRow(row, 'raw', ctx).values).toEqual(row.values);
		expect(shapeRow(row, 'both', ctx).fields).toEqual(row.fields);
	});
});

describe('links, files, mentions and errors', () => {
	it('reads ids from Tuesday links', () => {
		const id = '68083ca2-6108-4fc7-a8bc-b975a40a87a8';
		expect(idFromUrl('item', `https://t.example/rows/${id}`)).toBe(id);
		expect(
			idFromUrl('item', `https://t.example/boards/e1091213-bede-4ed6-b6fa-e92bfab8d13d?row=${id}`),
		).toBe(id);
		expect(idFromUrl('board', `https://t.example/boards/${id}?row=x`)).toBe(id);
		expect(idFromUrl('notebook', `https://t.example/boards/${id}`)).toBeUndefined();
	});

	it('reads download file names', () => {
		expect(fileNameFrom("attachment; filename*=UTF-8''Q3%20plan%20%C3%A9.pdf")).toBe(
			'Q3 plan é.pdf',
		);
		expect(fileNameFrom('attachment; filename="a.txt"')).toBe('a.txt');
		expect(fileNameFrom(undefined)).toBeUndefined();
	});

	it('puts mentions first', () => {
		expect(withMentions('Ship it', ['u1', 'u2'])).toBe('{{user:u1}} {{user:u2}} Ship it');
		expect(withMentions('Ship it', [])).toBe('Ship it');
	});

	it('names each invalid column', () => {
		const e = describeError(422, {
			detail: 'Some values are invalid',
			errors: { fields: { Status: 'Unknown label', Due: 'Bad date' } },
		});
		expect(e).toEqual({
			message: 'Some values are invalid',
			description: 'Status: Unknown label\nDue: Bad date',
		});
		expect(describeError(422, { errors: { fields: { Status: 'Unknown label' } } }).message).toBe(
			'Status: Unknown label',
		);
		expect(describeError(404, { detail: 'Board not found' }).description).toMatch(/can't see it/);
		expect(
			describeError(422, { detail: 'This board is full', errors: { limit: 5000 } }).description,
		).toMatch(/5000/);
		expect(describeError(500, 'boom').message).toBe('boom');
	});
});

describe('palette', () => {
	it('matches the server’s', () => {
		const shared = JSON.parse(
			readFileSync(new URL('../../backend/tests/shared/palette.json', import.meta.url), 'utf8'),
		);
		expect(PALETTE).toEqual(shared.palette);
	});
});
