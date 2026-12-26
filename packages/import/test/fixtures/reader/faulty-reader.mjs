// The reader's process with a parser that misbehaves on entries of these names.
import '../../../src/reader-hooks.mjs';

const { serveReader } = await import('../../../src/reader-serve.ts');
const { ArchiveSourceReader } = await import('../../../src/archive.ts');

/** Never returns, and never lets the process do anything else. */
function hang() {
	console.log(`hanging ${process.pid}`);
	for (;;);
}

/** Memory outside the JavaScript heap, which no heap limit counts. Stops at 1 GiB, past the
 * limit a test sets, so that a reader with no limit does not take the machine. */
function hoard() {
	const held = [];
	while (held.length < 64) held.push(Buffer.alloc(16 * 1024 * 1024, 1));
	hang();
}

serveReader((bytes, fileName) => {
	if (fileName === 'hang.zip') hang();
	const reader = ArchiveSourceReader.openUpload(bytes, fileName);
	const read = reader.read.bind(reader);
	let reads = 0;
	reader.read = (path) => {
		if (path === 'loop.txt') hang();
		if (path === 'offheap.txt') hoard();
		if (path === 'crash.md') process.exit(1);
		// Read for its hash and then under the model: the reading that writes the cards ends it.
		if (path === 'exits-on-third.md' && ++reads === 3) process.exit(1);
		// What a taken-over parser might send in place of an answer.
		if (path === 'garbled.txt') process.send('not a reply');
		if (path === 'pid.txt')
			return Promise.resolve({ content: String(process.pid), truncated: false });
		return read(path);
	};
	return reader;
});
