// Copies the files this package shares with Tuesday from a Tuesday checkout into tuesday/:
// the API schema (api-types.ts is generated from it), the webhook signature cases and the palette.
// Usage: npm run sync:tuesday   (TUESDAY_DIR defaults to ../Tuesday)
import { copyFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(process.env.TUESDAY_DIR ?? '../Tuesday');
const shared = join(root, 'backend/tests/shared');
if (!existsSync(shared)) {
	console.error(`No Tuesday checkout at ${root}: set TUESDAY_DIR to one.`);
	process.exit(1);
}
for (const name of ['openapi.json', 'webhook_signatures.json', 'palette.json']) {
	copyFileSync(join(shared, name), join('tuesday', name));
	console.log(`tuesday/${name} ← ${join(shared, name)}`);
}
