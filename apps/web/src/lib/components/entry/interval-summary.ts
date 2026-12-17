import type { Messages } from '#lib/i18n/index.ts';

/** LOR-1234: one relationship's interval as a GM reads it, "from session 3 until session 5" and
 * the in-world date after a middle dot, or null for an open-ended relationship with no date,
 * which says nothing (what every relationship said before time existed). */
export function intervalSummary(
	t: Messages['entry']['relations'],
	interval: { validFrom: number | null; validTo: number | null; validLabel: string | null }
): string | null {
	const parts: string[] = [];
	if (interval.validFrom !== null && interval.validTo !== null)
		parts.push(t.intervalFromUntil(interval.validFrom, interval.validTo));
	else if (interval.validFrom !== null) parts.push(t.intervalFrom(interval.validFrom));
	else if (interval.validTo !== null) parts.push(t.intervalUntil(interval.validTo));
	if (interval.validLabel) parts.push(interval.validLabel);
	return parts.length > 0 ? parts.join(' \u00b7 ') : null;
}
