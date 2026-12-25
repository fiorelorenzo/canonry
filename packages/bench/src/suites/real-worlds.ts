/**
 * The worlds several suites read, each seeded from its own source and indexed as a save indexes
 * an entry. `shared` seeds one per run for the suites that leave canon as it was (ask, search,
 * create); `edit`, which saves over entries, seeds its own.
 */
import { valdoriaReach } from '@canonry/eval';
import type { Db } from '@canonry/db';
import { topUpCredits } from '../fixture.js';
import { indexCorpus } from '../index-corpus.js';
import { labelledWorld, seedBuiltWorld, type BuiltWorld } from '../labelled-world.js';
import type { BenchContext } from '../suite.js';
import { freshUniverse } from './seeding.js';

export interface SeededWorld {
	universeId: string;
	built: BuiltWorld;
	idByName: Map<string, string>;
}

/** The sample world the propagation cases are written against. */
export function sampleWorld(): BuiltWorld {
	const name = new Map(valdoriaReach.entities.map((e) => [e.slug, e.name]));
	return {
		entries: valdoriaReach.entities.map((e) => ({
			name: e.name,
			kind: e.type,
			aliases: e.aliases ?? [],
			body: e.body,
			pages: []
		})),
		relations: valdoriaReach.relations.map((r) => ({
			subject: name.get(r.from)!,
			predicate: r.label.replace(/ /g, '_'),
			object: name.get(r.to)!,
			literal: false
		}))
	};
}

export async function seedOwn(
	ctx: BenchContext,
	slug: string,
	built: BuiltWorld
): Promise<SeededWorld> {
	const universeId = await freshUniverse(ctx, slug, 'Bench world');
	const { idByName } = await seedBuiltWorld(ctx.db, universeId, built);
	await topUpCredits(ctx.db);
	await indexCorpus(ctx.db, universeId, { concurrency: 8 });
	return { universeId, built, idByName };
}

export const builtWorld = (world: string): Promise<BuiltWorld> =>
	world === 'luca' ? labelledWorld('onenote-luca') : Promise.resolve(sampleWorld());

const seeded = new WeakMap<Db, Map<string, Promise<SeededWorld>>>();

export function shared(ctx: BenchContext, world: string): Promise<SeededWorld> {
	const worlds = seeded.get(ctx.db) ?? new Map<string, Promise<SeededWorld>>();
	seeded.set(ctx.db, worlds);
	let one = worlds.get(world);
	if (!one) {
		one = builtWorld(world).then((built) => seedOwn(ctx, `bench-${world}`, built));
		worlds.set(world, one);
	}
	return one;
}
