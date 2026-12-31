/** The one part of Vite's `import.meta` this package uses: the pictures as asset URLs. */
interface ImportMeta {
	glob(
		pattern: string,
		options: { eager: true; query: string; import: 'default' }
	): Record<string, string>;
}
