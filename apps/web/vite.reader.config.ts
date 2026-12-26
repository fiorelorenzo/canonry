// The process that reads uploads (LOR-1983), built on its own into `build/reader/` after the
// app: it is started as a script, so it cannot be a chunk of the server.
import { defineConfig } from 'vite';

export default defineConfig({
	publicDir: false,
	build: {
		ssr: '../../packages/import/src/reader-child.ts',
		outDir: 'build/reader',
		target: 'node26',
		sourcemap: true,
		rolldownOptions: { output: { entryFileNames: 'reader-child.js' } }
	},
	// Everything in one place but pdf.js, which finds its worker and `@napi-rs/canvas` from
	// where it is installed.
	ssr: { noExternal: true, external: ['pdfjs-dist'] }
});
