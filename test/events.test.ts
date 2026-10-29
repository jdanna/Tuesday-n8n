import { describe, expect, it } from 'vitest';
import { simplifyEvent, wanted } from '../nodes/TuesdayTrigger/events';
import row from './fixtures/row.json';

const updated = {
	id: 'e1',
	event: 'row.updated',
	occurred_at: '2026-10-28T10:00:00+00:00',
	workspace_id: 'w',
	actor: { type: 'api', user_id: 'me', name: 'Dev User · n8n' },
	data: {
		changes: [
			{
				field_id: 'status',
				field_name: 'Status',
				field_type: 'single_select',
				old: 'opt_1',
				new: 'opt_2',
				old_text: 'Working on it',
				new_text: 'Done',
			},
		],
	},
	board: { id: row.board_id, name: 'Product roadmap', kind: 'board' },
	row,
};

describe('wanted', () => {
	it('keeps updates to the chosen columns only', () => {
		expect(wanted(updated, { columns: ['status'] })).toBe(true);
		expect(wanted(updated, { columns: ['due'] })).toBe(false);
		expect(wanted({ ...updated, event: 'row.created' }, { columns: ['due'] })).toBe(true);
	});

	it('skips the credential’s own API changes when asked', () => {
		expect(wanted(updated, { ignoreUserId: 'me' })).toBe(false);
		expect(
			wanted({ ...updated, actor: { type: 'user', user_id: 'me' } }, { ignoreUserId: 'me' }),
		).toBe(true);
		expect(wanted(updated, { ignoreUserId: 'someone' })).toBe(true);
	});

	it('keeps one button’s clicks', () => {
		const click = {
			...updated,
			event: 'button.clicked',
			data: { field_id: 'b1', field_name: 'Approve', label: 'Approve' },
		};
		expect(wanted(click, { button: 'b1' })).toBe(true);
		expect(wanted(click, { button: 'b2' })).toBe(false);
	});
});

describe('simplifyEvent', () => {
	it('shapes the item and names what changed', () => {
		const out = simplifyEvent(updated, 'https://t.example', '42');
		expect(out).toMatchObject({
			event: 'row.updated',
			delivery_id: '42',
			actor: { type: 'api', name: 'Dev User · n8n' },
			board: { name: 'Product roadmap' },
			item: { id: row.id, title: 'Dark mode polish', Status: 'Blocked' },
			changes: [{ column: 'Status', column_id: 'status', old: 'Working on it', new: 'Done' }],
		});
	});

	it('adds comments, button clicks and moves', () => {
		const comment = simplifyEvent(
			{ ...updated, event: 'comment.created', data: { comment_id: 'c1', body: 'hi' } },
			'https://t.example',
		);
		expect(comment.comment).toEqual({ id: 'c1', body: 'hi', parent_id: null });
		expect(
			simplifyEvent({ ...updated, event: 'row.moved', data: { to_board_id: 'b2' } }, '').moved,
		).toEqual({ to_board_id: 'b2' });
	});
});
