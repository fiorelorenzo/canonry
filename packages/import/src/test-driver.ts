import type { GatewayDriver } from './gateway-driver.js';

/** The driver without the question of what gives a plot away (LOR-2085), for a test whose scripted
 * model counts its calls: `job-runner-plot.test.ts` covers that question. */
export const withoutPlot = (driver: GatewayDriver) =>
	Object.assign(driver, { plotSentences: undefined });
