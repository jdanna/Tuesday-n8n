import { createHmac, timingSafeEqual } from 'crypto';

/** How far a signature's timestamp may be from now. Tuesday signs each delivery attempt afresh, so retries pass. */
export const TOLERANCE_SECONDS = 300;

/** `X-Tuesday-Signature: t=<unix>,v1=<hex>`: an HMAC-SHA256 of "<t>.<raw body>" keyed by the webhook's secret
 *  (backend/app/services/webhooks.py `sign`, cases in its backend/tests/shared/webhook_signatures.json, copied to tuesday/). */
export function sign(secret: string, body: string | Buffer, t: number): string {
	const mac = createHmac('sha256', secret).update(`${t}.`).update(body).digest('hex');
	return `t=${t},v1=${mac}`;
}

export function verify(
	secret: string,
	body: string | Buffer,
	header: unknown,
	now = Date.now() / 1000,
): boolean {
	if (typeof header !== 'string') return false;
	const parts = Object.fromEntries(
		header.split(',').map((p) => {
			const at = p.indexOf('=');
			return [p.slice(0, at).trim(), p.slice(at + 1).trim()];
		}),
	);
	const t = Number(parts.t);
	if (!Number.isInteger(t) || !parts.v1 || Math.abs(now - t) > TOLERANCE_SECONDS) return false;
	const expected = Buffer.from(sign(secret, body, t).split('v1=')[1], 'hex');
	const given = Buffer.from(parts.v1, 'hex');
	return given.length === expected.length && timingSafeEqual(given, expected);
}
