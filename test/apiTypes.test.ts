import openapiTS, { astToString } from 'openapi-typescript';
import { describe, expect, it } from 'vitest';
import generated from '../nodes/Tuesday/api-types.ts?raw';

/** api-types.ts is generated from the committed API schema (tuesday/openapi.json, copied from Tuesday by `npm run sync:tuesday`): after an API change,
 *  `npm run sync:tuesday` copies the new schema and rewrites it (`npm run gen:api` alone rewrites it). */
describe('api-types.ts', () => {
	it('is generated from the current schema', async () => {
		const schema = new URL('../tuesday/openapi.json', import.meta.url);
		const fresh = astToString(await openapiTS(schema));
		const body = (s: string) => s.replace(/^\/\*\*[\s\S]*?\*\/\s*/, '').trim();
		expect(body(generated)).toBe(body(fresh));
	}, 20_000);
});
