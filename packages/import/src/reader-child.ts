/** The entry of the process that reads one upload. The web app builds it on its own
 * (`apps/web/vite.reader.config.ts`). */
import { serveReader } from './reader-serve.js';

serveReader();
