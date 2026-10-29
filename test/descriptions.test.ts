import type { INodeProperties, INodePropertyCollection } from 'n8n-workflow';
import { describe, expect, it } from 'vitest';
import { Tuesday } from '../nodes/Tuesday/Tuesday.node';
import { TuesdayTrigger } from '../nodes/TuesdayTrigger/TuesdayTrigger.node';

type Nested = INodeProperties | INodePropertyCollection;

/** displayOptions keys inside a collection or fixedCollection that name a top-level parameter without the leading `/`. */
function relativeToRoot(properties: INodeProperties[]): string[] {
	const top = new Set(properties.map((p) => p.name));
	const found: string[] = [];
	const walk = (items: Nested[], path: string, siblings: Set<string>) => {
		for (const item of items) {
			const here = `${path}.${item.name}`;
			const shown = 'displayOptions' in item ? item.displayOptions : undefined;
			for (const key of Object.keys({ ...shown?.show, ...shown?.hide })) {
				if (top.has(key) && !siblings.has(key)) found.push(`${here}: ${key}`);
			}
			const options = 'options' in item ? item.options : 'values' in item ? item.values : undefined;
			if (
				Array.isArray(options) &&
				options.some((o) => typeof o === 'object' && 'name' in o && !('value' in o))
			) {
				const inner = options as Nested[];
				walk(inner, here, new Set(inner.map((o) => o.name)));
			}
		}
	};
	for (const p of properties) {
		if (p.type === 'collection' || p.type === 'fixedCollection') {
			const inner = (p.options ?? []) as Nested[];
			walk(inner, p.name, new Set(inner.map((o) => o.name)));
		}
	}
	return found;
}

describe('node descriptions', () => {
	// n8n reads these relative to the collection: a hidden option's value is dropped before the node sees it
	it.each([
		['Tuesday', new Tuesday()],
		['Tuesday Trigger', new TuesdayTrigger()],
	])('%s: options inside collections name top-level parameters as /name', (_, node) => {
		expect(relativeToRoot(node.description.properties)).toEqual([]);
	});
});
