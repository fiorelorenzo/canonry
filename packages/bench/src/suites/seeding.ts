/** A universe of a suite's own, so no suite reads what another seeded. */
import { eq } from '@canonry/db';
import { universe, universeMember } from '@canonry/db/schema';
import type { BenchContext } from '../suite.js';

export async function freshUniverse(
	ctx: BenchContext,
	slug: string,
	name: string
): Promise<string> {
	await ctx.db.delete(universe).where(eq(universe.slug, slug));
	const [made] = await ctx.db
		.insert(universe)
		.values({ ownerUserId: ctx.userId, name, slug, kind: 'homebrew' })
		.returning({ id: universe.id });
	if (!made) throw new Error(`universe insert for ${slug} returned no row`);
	await ctx.db
		.insert(universeMember)
		.values({ universeId: made.id, userId: ctx.userId, role: 'owner' });
	return made.id;
}
