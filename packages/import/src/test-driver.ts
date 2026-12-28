import type { GatewayDriver } from './gateway-driver.js';

/** The driver that only reads, for a test whose scripted model counts its calls: without the
 * question of what gives a plot away (LOR-2085, `job-runner-plot.test.ts`) and without the one
 * for what a reading left out (LOR-2093, `gateway-driver-dense.test.ts`). */
export const readingOnly = (driver: GatewayDriver) =>
	Object.assign(driver, { plotSentences: undefined, asksForMore: false });
