/** What production runs: adapter-node's server, with a deadline for each request rather than
 * one for all of them (`deadline.js`). */
import { server } from '../build/index.js';
import { limitRequestTime } from './deadline.js';

limitRequestTime(server);
