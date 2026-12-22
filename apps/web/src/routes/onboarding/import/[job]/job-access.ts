import { error } from '@sveltejs/kit';
import { eq, universeAccessBySlug, type UniverseAccess } from '@canonry/db';
import { universe } from '@canonry/db/schema';
import { messages, type Locale } from '#lib/i18n/index.ts';
import { db } from '#lib/server/db.ts';
import { getImportJobRow, type ImportJobRow } from '#lib/server/onboarding.ts';

/** A job and this account's access to its world. A job of a world the account cannot see and a
 * job that does not exist are the same 404, and so is one for a viewer: a job's proposals are the
 * GM's unaccepted drafts, and these routes are keyed by job, outside the gate on `/w/`
 * (LOR-1661). */
export async function requireJobAccess(
	userId: string,
	jobId: string,
	locale: Locale
): Promise<{ job: ImportJobRow; access: UniverseAccess }> {
	const notFound = messages(locale).import.job.errors.jobNotFound;
	// A hand-typed id that is no uuid would fail in Postgres rather than match nothing.
	const job = /^[0-9a-f-]{36}$/i.test(jobId) ? await getImportJobRow(db(), jobId) : null;
	if (!job) error(404, notFound);
	const [row] = await db()
		.select({ slug: universe.slug })
		.from(universe)
		.where(eq(universe.id, job.universeId))
		.limit(1);
	const access = row ? await universeAccessBySlug(db(), row.slug, userId) : null;
	if (!access || access.role === 'viewer') error(404, notFound);
	return { job, access };
}
