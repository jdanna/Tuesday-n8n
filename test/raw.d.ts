/** Vite's `?raw` imports: a file's text (test/apiTypes.test.ts reads the generated types this way). */
declare module '*?raw' {
	const text: string;
	export default text;
}
