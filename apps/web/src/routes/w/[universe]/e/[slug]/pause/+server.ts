/**
 * LOR-1317: what the margin says about the paragraph the GM paused on. Answered in lines of JSON
 * as each part is ready: first what needs no model (the entries it names that the rules hold to
 * be over, and the new names the GM has already said no to), then, only with `LIVE_CHIPS` set and
 * generation on, what the cheap model would read in it, at most so often per GM. Writes nothing; a part that fails is left
 * out, and leaving the request cancels the call.
 */
import { error } from '@sveltejs/kit';
import { endedEntries, rejectedNames, universeAccessBySlug } from '@canonry/db';
import { eq, entityWithKindBySlug, inArray, and } from '@canonry/db';
import { entity } from '@canonry/db/schema';
import { readParagraph } from '@canonry/copilot';
import { stripMentionSyntax } from '#lib/markdown.ts';
import { db } from '#lib/server/db.ts';
import { identityGateway, modelFactory } from '#lib/server/copilot.ts';
import { env } from '#lib/server/runtime-env.ts';
import { admitPauseReading } from '#lib/server/pause-limit.ts';
import { messages } from '#lib/i18n/index.ts';
import { PARAGRAPH_LIMIT, pauseRequest, type PauseLine } from '#lib/pause.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ params, locals, request }) => {
	const t = messages(locals.locale).entry.errors;
	if (!locals.user) error(404, t.universeNotFound(params.universe));
	const conn = db();
	const access = await universeAccessBySlug(conn, params.universe, locals.user.id);
	if (!access || access.role === 'viewer') error(404, t.universeNotFound(params.universe));
	const world = access.universe;
	const current = await entityWithKindBySlug(conn, world.id, params.slug);
	if (!current) error(404, t.entryNotFound(params.slug, world.name));
	const asked = pauseRequest(await request.json().catch(() => null));
	if (!asked) error(400, `A paragraph of at most ${PARAGRAPH_LIMIT} characters is expected`);

	const userId = locals.user.id;
	const abort = new AbortController();
	request.signal.addEventListener('abort', () => abort.abort());
	const encoder = new TextEncoder();

	const lines = new ReadableStream<Uint8Array>({
		async start(controller) {
			const send = (line: PauseLine) => {
				if (!abort.signal.aborted) controller.enqueue(encoder.encode(`${JSON.stringify(line)}\n`));
			};
			try {
				const named = asked.entries.length
					? await conn
							.select({ id: entity.id })
							.from(entity)
							.where(and(eq(entity.universeId, world.id), inArray(entity.slug, asked.entries)))
					: [];
				const ended = await endedEntries(conn, {
					universeId: world.id,
					entityIds: named.map((row) => row.id).filter((id) => id !== current.id),
					session: current.sessionOrdinal
				});
				send({
					type: 'rules',
					ended: ended.map(({ name, value, since, quote }) => ({
						name,
						value,
						since,
						quote: quote === null ? null : stripMentionSyntax(quote)
					})),
					rejected: await rejectedNames(conn, world.id, asked.names)
				});
				if (
					env.LIVE_CHIPS === '1' &&
					world.aiEnabled &&
					asked.paragraph.trim() &&
					admitPauseReading(userId)
				) {
					const reading = await readParagraph({
						db: conn,
						userId,
						universeId: world.id,
						entityId: current.id,
						paragraph: asked.paragraph,
						locale: locals.locale,
						modelFactory,
						gateway: identityGateway,
						signal: abort.signal
					});
					if (reading) send({ type: 'reading', ...reading });
				}
			} catch (err) {
				if (!abort.signal.aborted)
					console.error('pause: what is left of the answer is dropped', err);
			} finally {
				if (!abort.signal.aborted) controller.close();
			}
		},
		cancel() {
			abort.abort();
		}
	});
	return new Response(lines, {
		headers: { 'content-type': 'application/x-ndjson', 'cache-control': 'no-store' }
	});
};
