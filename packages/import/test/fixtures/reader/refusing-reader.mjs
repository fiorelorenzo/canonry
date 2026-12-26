// A reader's process that starts, and then answers the opening with an ordinary error.
import '../../../src/reader-hooks.mjs';

const { serveReader } = await import('../../../src/reader-serve.ts');

serveReader(() => {
	throw new RangeError(`no room in ${process.pid}`);
});
