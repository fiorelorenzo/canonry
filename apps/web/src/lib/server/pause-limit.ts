/**
 * LOR-1317: how often one GM's pauses may ask the model (B408). A pause comes every few seconds of
 * writing and, once the operation is priced, each one asked is a paid call. Counted in this
 * process, a cancelled call included, and only the model part is held back.
 */
const HOUR = 3_600_000;
const LIMITS = [
	{ window: 60_000, most: 10 },
	{ window: HOUR, most: 120 }
];
const asked = new Map<string, number[]>();

export function admitPauseReading(userId: string, now = Date.now()): boolean {
	const times = (asked.get(userId) ?? []).filter((at) => now - at < HOUR);
	const admitted = LIMITS.every(
		({ window, most }) => times.filter((at) => now - at < window).length < most
	);
	if (admitted) times.push(now);
	asked.set(userId, times);
	return admitted;
}
