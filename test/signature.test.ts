import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { sign, TOLERANCE_SECONDS, verify } from '../nodes/TuesdayTrigger/signature';

/** Shared with the backend (tests/test_webhook_signatures.py). */
const shared = JSON.parse(
	readFileSync(
		new URL('../../backend/tests/shared/webhook_signatures.json', import.meta.url),
		'utf8',
	),
) as {
	cases: Array<{ secret: string; t: number; body: string; header: string }>;
};

describe('webhook signatures', () => {
	it.each(shared.cases)('signs $body like the server', ({ secret, t, body, header }) => {
		expect(sign(secret, body, t)).toBe(header);
		expect(sign(secret, Buffer.from(body, 'utf8'), t)).toBe(header);
		expect(verify(secret, Buffer.from(body, 'utf8'), header, t + 1)).toBe(true);
	});

	const { secret, t, body, header } = shared.cases[1];

	it('refuses a changed body, another secret or a bad header', () => {
		expect(verify(secret, `${body} `, header, t)).toBe(false);
		expect(verify(`${secret}x`, body, header, t)).toBe(false);
		expect(verify(secret, body, undefined, t)).toBe(false);
		expect(verify(secret, body, 'v1=abc', t)).toBe(false);
		expect(verify(secret, body, header.replace(/v1=../, 'v1=zz'), t)).toBe(false);
	});

	it('refuses old or future timestamps', () => {
		expect(verify(secret, body, header, t + TOLERANCE_SECONDS)).toBe(true);
		expect(verify(secret, body, header, t + TOLERANCE_SECONDS + 1)).toBe(false);
		expect(verify(secret, body, header, t - TOLERANCE_SECONDS - 1)).toBe(false);
	});
});
