// `reader-child.ts` from source, for the dev server and the tests. A build has its own.
import './reader-hooks.mjs';

await import('./reader-child.ts');
