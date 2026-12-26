// A server whose reader is inside a parse that never returns, for a test to kill.
import { fileURLToPath } from 'node:url';
import '../../../src/reader-hooks.mjs';

const { openUploadReader } = await import('../../../src/reader-process.ts');

await openUploadReader(new Uint8Array(1), 'hang.zip', {
	entry: fileURLToPath(new URL('faulty-reader.mjs', import.meta.url))
});
