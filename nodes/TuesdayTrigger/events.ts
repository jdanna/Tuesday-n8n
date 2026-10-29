import type { IDataObject, INodePropertyOptions } from 'n8n-workflow';
import { shapeRow } from '../Tuesday/shared';

/** The events a webhook can subscribe to (`PUBLIC_EVENTS`, backend/app/services/events.py). */
export const EVENTS: INodePropertyOptions[] = [
	{
		name: 'Button Clicked',
		value: 'button.clicked',
		description: 'Someone clicked a button column',
	},
	{
		name: 'Comment Created',
		value: 'comment.created',
		description: 'A comment or reply was posted on an item',
	},
	{ name: 'Item Created', value: 'row.created' },
	{ name: 'Item Deleted', value: 'row.deleted', description: 'An item went to the trash' },
	{
		name: 'Item Moved',
		value: 'row.moved',
		description: 'An item moved here from another board, or from here to another',
	},
	{ name: 'Item Restored', value: 'row.restored', description: 'An item came back from the trash' },
	{
		name: 'Item Updated',
		value: 'row.updated',
		description: 'A column value or the item’s group changed',
	},
	{
		name: 'Linked Record Changed',
		value: 'record.changed',
		description: 'A record an item links in a connected app (QuickBooks…) changed',
	},
];

interface Change {
	field_id: string;
	field_name: string;
	field_type: string;
	old_text?: string;
	new_text?: string;
}

/** Which events reach the workflow, beyond the ones subscribed to. */
export interface EventFilter {
	columns?: string[];
	button?: string;
	ignoreUserId?: string;
}

export function wanted(payload: IDataObject, filter: EventFilter): boolean {
	const data = (payload.data as IDataObject | undefined) ?? {};
	const actor = (payload.actor as IDataObject | undefined) ?? {};
	if (filter.ignoreUserId && actor.type === 'api' && actor.user_id === filter.ignoreUserId)
		return false;
	if (payload.event === 'row.updated' && filter.columns?.length) {
		const changed = ((data.changes as Change[] | undefined) ?? []).map((c) => c.field_id);
		if (!changed.some((id) => filter.columns!.includes(id))) return false;
	}
	if (payload.event === 'button.clicked' && filter.button && data.field_id !== filter.button)
		return false;
	return true;
}

/** A delivered event, readable: the item as the Tuesday node's Simple output shows items, changes by column name. */
export function simplifyEvent(
	payload: IDataObject,
	baseUrl: string,
	deliveryId?: string,
): IDataObject {
	const data = (payload.data as IDataObject | undefined) ?? {};
	const actor = (payload.actor as IDataObject | undefined) ?? {};
	const out: IDataObject = {
		event: payload.event,
		occurred_at: payload.occurred_at,
		event_id: payload.id,
		...(deliveryId ? { delivery_id: deliveryId } : {}),
		actor: { type: actor.type, name: actor.name, user_id: actor.user_id },
		board: payload.board ?? null,
		item: payload.row ? shapeRow(payload.row as IDataObject, 'simple', { baseUrl }) : null,
	};
	const changes = data.changes as Change[] | undefined;
	if (changes) {
		out.changes = changes.map((c) => ({
			column: c.field_name,
			column_id: c.field_id,
			type: c.field_type,
			old: c.old_text ?? null,
			new: c.new_text ?? null,
		}));
	}
	if (payload.event === 'comment.created')
		out.comment = { id: data.comment_id, body: data.body, parent_id: data.parent_id ?? null };
	if (payload.event === 'button.clicked')
		out.button = { column: data.field_name, column_id: data.field_id, label: data.label };
	if (payload.event === 'row.moved') {
		out.moved = data.to_board_id
			? { to_board_id: data.to_board_id }
			: { from_board_id: data.from_board_id };
	}
	if (payload.event === 'record.changed') out.record = data;
	return out;
}
