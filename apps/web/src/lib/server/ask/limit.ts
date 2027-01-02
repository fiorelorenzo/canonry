/**
 * Asking is free (LOR-2285), so it is bounded quietly: the same for every account, said only when
 * it is reached. Counted from `model_call`, where every answer is recorded with what it cost us.
 */
import { and, desc, eq, gt, type Db } from '@canonry/db';
import { modelCall } from '@canonry/db/schema';

export const ASK_LIMITS = [
	{ questions: 60, windowMs: 60 * 60_000 },
	{ questions: 300, windowMs: 24 * 60 * 60_000 }
] as const;

/** When this account may ask again, or null while it still may. `ahead` counts questions being
 * answered now, which `model_call` does not hold yet. */
export async function askReopensAt(
	db: Db,
	userId: string,
	now = new Date(),
	ahead = 0
): Promise<Date | null> {
	const opens = await Promise.all(
		ASK_LIMITS.map(async ({ questions, windowMs }) => {
			const room = questions - ahead;
			// Full of questions still in the air: there is room again once one of them has aged.
			if (room <= 0) return now.getTime() + 60_000;
			// The question that has to leave the window before there is room for another.
			const [full] = await db
				.select({ at: modelCall.createdAt })
				.from(modelCall)
				.where(
					and(
						eq(modelCall.userId, userId),
						eq(modelCall.operation, 'ask.answer'),
						gt(modelCall.createdAt, new Date(now.getTime() - windowMs))
					)
				)
				.orderBy(desc(modelCall.createdAt))
				.offset(room - 1)
				.limit(1);
			return full ? full.at.getTime() + windowMs : 0;
		})
	);
	const latest = Math.max(...opens);
	return latest > 0 ? new Date(latest) : null;
}

/** Questions being answered, per account, in this process: one web container runs per stack
 * (SPEC.md §12). */
const answering = new Map<string, number>();

/** Takes a place for one question, before anything runs, so that questions sent side by side
 * count against each other. `release` once the answer is recorded or given up. */
export async function claimQuestion(
	db: Db,
	userId: string
): Promise<{ reopens: Date } | { reopens: null; release: () => void }> {
	const ahead = answering.get(userId) ?? 0;
	answering.set(userId, ahead + 1);
	const release = () => {
		const left = answering.get(userId)! - 1;
		if (left > 0) answering.set(userId, left);
		else answering.delete(userId);
	};
	const reopens = await askReopensAt(db, userId, new Date(), ahead).catch((err: unknown) => {
		release();
		throw err;
	});
	if (!reopens) return { reopens, release };
	release();
	return { reopens };
}
