/** What production runs: adapter-node's server, with a deadline for each request rather than
 * one for all of them (`deadline.js`), and with the script that reads uploads named, which
 * the build puts beside it (`vite.reader.config.ts`). */
import { fileURLToPath } from 'node:url';
import { server } from '../build/index.js';
import { limitRequestTime } from './deadline.js';
import { keepFonts } from './fonts.js';

process.env.UPLOAD_READER_ENTRY ??= fileURLToPath(
	new URL('../build/reader/reader-child.js', import.meta.url)
);
limitRequestTime(server);
keepFonts(server, fileURLToPath(new URL('../build/client/fonts', import.meta.url)));
