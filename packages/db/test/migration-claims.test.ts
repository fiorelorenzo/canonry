/**
 * LOR-1233's migration folds `fact` and `relation` into `claim` and collapses `revelation.kind`
 * to `claim`. What it must not do is change what any of them meant: every relation is the claim
 * with its id, between the same two entries, by the same predicate, from the same author; every
 * fact is a `statement` claim with its sentence and its span; every revelation points at the same
 * thing it did and keeps its session, its confirmation and its note, so nothing a player could
 * read before is gone and nothing they could not is there. So this replays the first four
 * migrations into a scratch database, fills it the way that schema allowed (a GM's own
 * relations, relations an AI proposed and a GM accepted from an import and from Ask, one no
 * proposal owns, facts including two that say the same thing from the same span, and every shape
 * of revelation, confirmed and queued), applies `0004` in one transaction with what a later
 * migration would do straight after it, and compares row by row.
 */
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readMigrationFiles } from 'drizzle-orm/migrator';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TEST_DATABASE_URL } from './env.js';

const migrationsFolder = path.join(
	path.dirname(fileURLToPath(import.meta.url)),
	'..',
	'migrations'
);

type Row = Record<string, unknown>;

describe('migrating a database that holds facts and relations to claims', () => {
	let admin: postgres.Sql;
	let name: string;
	let raw: postgres.Sql;

	beforeAll(async () => {
		const adminUrl = new URL(TEST_DATABASE_URL);
		adminUrl.pathname = '/postgres';
		admin = postgres(adminUrl.toString(), { max: 1 });
		name = `canonry_claimmig_${randomUUID().slice(0, 8)}`;
		await admin.unsafe(`create database "${name}"`);
		const url = new URL(TEST_DATABASE_URL);
		url.pathname = `/${name}`;
		raw = postgres(url.toString(), { max: 1, onnotice: () => {} });
	});

	afterAll(async () => {
		await raw.end();
		await admin.unsafe(
			'select pg_terminate_backend(pid) from pg_stat_activity where datname = $1 and pid <> pg_backend_pid()',
			[name]
		);
		await admin.unsafe(`drop database if exists "${name}"`);
		await admin.end();
	});

	async function apply(index: 0 | 1 | 2 | 3): Promise<void> {
		const migration = readMigrationFiles({ migrationsFolder })[index];
		if (!migration) throw new Error(`no migration at ${index}`);
		for (const statement of migration.sql) await raw.unsafe(statement);
	}

	const kindOf = (key: string) =>
		`(select id from entity_kind where universe_id is null and key = '${key}')`;

	it('carries every relation, fact and revelation over with the same meaning', async () => {
		await apply(0);
		await apply(1);
		await apply(2);
		await apply(3);

		await raw.unsafe(
			`insert into "user" (id, name, email) values ('mig-user', 'GM', 'mig@canonry.invalid')`
		);
		const [{ id: universeId }] = await raw.unsafe<{ id: string }[]>(
			`insert into universe (owner_user_id, name, slug, kind) values ('mig-user', 'Valdoria', 'valdoria-claims', 'homebrew') returning id`
		);
		const [{ id: otherUniverse }] = await raw.unsafe<{ id: string }[]>(
			`insert into universe (owner_user_id, name, slug, kind) values ('mig-user', 'Elsewhere', 'elsewhere-claims', 'homebrew') returning id`
		);
		const entities: Record<string, string> = {};
		for (const [entityName, kind, language, visibility] of [
			['Aldric', 'character', 'en', 'revealable'],
			['Sennah', 'character', 'it', 'revealable'],
			['The Rat', 'place', null, 'revealable'],
			['The Watch', 'faction', 'en', 'revealable'],
			['Session 1', 'session', null, 'revealable'],
			['Session 2', 'session', null, 'revealable'],
			['The Concord', 'faction', null, 'gm_only']
		] as const) {
			const [{ id }] = await raw.unsafe<{ id: string }[]>(
				`insert into entity (universe_id, kind_id, name, slug, language, visibility)
				 values ($1, ${kindOf(kind)}, $2, $3, $4, $5::entity_visibility) returning id`,
				[universeId, entityName, entityName.toLowerCase().replace(/ /g, '-'), language, visibility]
			);
			entities[entityName] = id;
		}
		const [{ id: stranger }] = await raw.unsafe<{ id: string }[]>(
			`insert into entity (universe_id, kind_id, name, slug) values ($1, ${kindOf('character')}, 'Stranger', 'stranger') returning id`,
			[otherUniverse]
		);

		// One predicate of the universe's own, one shipped.
		const [{ id: ownType }] = await raw.unsafe<{ id: string }[]>(
			`insert into relation_type (universe_id, label, inverse_label, cardinality, allowed_from, allowed_to)
			 values ($1, 'drinks at', 'hosts', 'many_to_many', '{character}', '{place}') returning id`,
			[universeId]
		);
		const typeId = async (key: string) =>
			(
				await raw.unsafe<{ id: string }[]>(
					`select id from relation_type where key = $1 and universe_id is null`,
					[key]
				)
			)[0]!.id;
		const [memberOf, employs, locatedIn, protects] = await Promise.all([
			typeId('member_of'),
			typeId('employs'),
			typeId('located_in'),
			typeId('protects')
		]);

		const [{ id: importPlan }] = await raw.unsafe<{ id: string }[]>(
			`insert into proposal_plan (universe_id, trigger, status) values ($1, 'import', 'ready') returning id`,
			[universeId]
		);
		const [{ id: askPlan }] = await raw.unsafe<{ id: string }[]>(
			`insert into proposal_plan (universe_id, trigger, status) values ($1, 'ask', 'ready') returning id`,
			[universeId]
		);
		const accepted = async (
			plan: string,
			trigger: string,
			type: string,
			from: string,
			to: string
		) =>
			(
				await raw.unsafe<{ id: string }[]>(
					`insert into proposal (universe_id, plan_id, trigger, kind, target_entity_id, relation_type_id, related_entity_id, patch, outcome, decided_at, author_kind)
					 values ($1, $2, $3::proposal_trigger, 'relation', $4, $5, $6, '{}'::jsonb, 'accepted', now(), 'ai_accepted') returning id`,
					[universeId, plan, trigger, entities[from]!, type, entities[to]!]
				)
			)[0]!.id;
		const importProposal = await accepted(importPlan, 'import', memberOf, 'Sennah', 'The Watch');
		const askProposal = await accepted(askPlan, 'ask', employs, 'The Watch', 'Aldric');
		// A proposal that was never accepted writes nothing, and must not become a claim.
		await raw.unsafe(
			`insert into proposal (universe_id, plan_id, trigger, kind, target_entity_id, relation_type_id, related_entity_id, patch, outcome, author_kind)
			 values ($1, $2, 'import', 'relation', $3, $4, $5, '{}'::jsonb, 'pending', 'ai_accepted')`,
			[universeId, importPlan, entities['The Rat']!, locatedIn, entities['Aldric']!]
		);

		const relations: Record<string, string> = {};
		const link = async (label: string, type: string, from: string, to: string, author: string) => {
			const [{ id }] = await raw.unsafe<{ id: string }[]>(
				`insert into relation (universe_id, relation_type_id, from_entity_id, to_entity_id, author_kind)
				 values ($1, $2, $3, $4, $5::author_kind) returning id`,
				[universeId, type, entities[from]!, entities[to]!, author]
			);
			relations[label] = id;
		};
		await link('gm', ownType, 'Aldric', 'The Rat', 'human');
		await link('gm-two', locatedIn, 'Aldric', 'The Rat', 'human');
		await link('import', memberOf, 'Sennah', 'The Watch', 'ai_accepted');
		await link('ask', employs, 'The Watch', 'Aldric', 'ai_accepted');
		await link('orphan', protects, 'Sennah', 'Aldric', 'ai_accepted');
		// A relation under the old rules that its own type no longer admits would be refused today
		// (a place cannot be a member of a faction). It was written before there was a rule, and it
		// has to come through anyway: the migration moves what was said, it does not judge it.
		await link('legacy', memberOf, 'The Rat', 'The Watch', 'human');
		await link('hidden', protects, 'The Concord', 'Aldric', 'human');

		const [{ id: revision1 }] = await raw.unsafe<{ id: string }[]>(
			`insert into revision (universe_id, entity_id, author_kind, name, aliases, body)
			 values ($1, $2, 'human', 'Aldric', '{}', 'He drinks at the Rat. Nobody asks him to leave.') returning id`,
			[universeId, entities['Aldric']!]
		);
		const facts: Record<string, string> = {};
		const addFact = async (
			label: string,
			entityName: string,
			statement: string,
			start: number,
			end: number,
			author: string,
			minutesAgo = 1
		) => {
			const [{ id }] = await raw.unsafe<{ id: string }[]>(
				`insert into fact (universe_id, entity_id, statement, source_revision_id, span_start, span_end, author_kind, created_at)
				 values ($1, $2, $3, $4, $5, $6, $7::author_kind, now() - $8::interval) returning id`,
				[
					universeId,
					entities[entityName]!,
					statement,
					revision1,
					start,
					end,
					author,
					`${minutesAgo} minutes`
				]
			);
			facts[label] = id;
		};
		await addFact('drinks', 'Aldric', 'Aldric drinks at the Rat.', 0, 21, 'human');
		await addFact('leave', 'Aldric', 'Nobody asks Aldric to leave.', 22, 48, 'ai_accepted');
		// Two facts that say the same thing from the same span: `fact` allowed it, `claim` does not.
		await addFact('twin-a', 'Sennah', 'Sennah keeps the Rat.', 0, 21, 'human', 10);
		await addFact('twin-bb', 'Sennah', 'Sennah keeps the Rat.', 0, 21, 'human', 5);

		let revelationIndex = 0;
		const reveal = async (
			column: 'entity_id' | 'fact_id' | 'relation_id',
			kind: string,
			target: string,
			session: string,
			confirmed: boolean
		) => {
			revelationIndex += 1;
			await raw.unsafe(
				`insert into revelation (universe_id, kind, ${column}, session_entity_id, confirmed_at, note)
				 values ($1, $2::revelation_kind, $3, $4, ${confirmed ? "'2026-08-01T20:00:00Z'" : 'null'}, $5)`,
				[universeId, kind, target, entities[session]!, `r${revelationIndex}`]
			);
		};
		await reveal('entity_id', 'entity', entities['Aldric']!, 'Session 1', true);
		await reveal('relation_id', 'relation', relations['gm']!, 'Session 1', true);
		await reveal('relation_id', 'relation', relations['import']!, 'Session 2', true);
		await reveal('relation_id', 'relation', relations['ask']!, 'Session 2', false);
		await reveal('relation_id', 'relation', relations['hidden']!, 'Session 1', true);
		await reveal('relation_id', 'relation', relations['gm']!, 'Session 2', true);
		await reveal('fact_id', 'fact', facts['drinks']!, 'Session 1', true);
		await reveal('fact_id', 'fact', facts['leave']!, 'Session 2', false);
		// The twin that is about to be folded away was revealed in the session its keeper was too.
		await reveal('fact_id', 'fact', facts['twin-a']!, 'Session 1', false);
		await reveal('fact_id', 'fact', facts['twin-bb']!, 'Session 1', true);
		await reveal('fact_id', 'fact', facts['twin-bb']!, 'Session 2', true);

		const before = {
			relation: await raw.unsafe<Row[]>(`select * from relation order by id`),
			fact: await raw.unsafe<Row[]>(`select * from fact order by id`),
			revelation: await raw.unsafe<Row[]>(`select * from revelation order by note`),
			shipped: await raw.unsafe<Row[]>(
				`select id, key, label, inverse_label, cardinality, allowed_from, allowed_to, "symmetric", transitive, functional, temporal, inverse_of from relation_type where universe_id is null order by key`
			)
		};
		expect(before.relation).toHaveLength(7);
		expect(before.fact).toHaveLength(4);
		expect(before.revelation).toHaveLength(11);

		// One transaction, as the migrator runs it, with what a later migration would do to the
		// tables this one touches straight after: an ALTER TABLE fails with "pending trigger
		// events" if the migration left a deferred trigger queued, and the shipped predicate it
		// inserts queues the inverse check.
		const migration = readMigrationFiles({ migrationsFolder })[4];
		if (!migration) throw new Error('no migration at 4');
		await raw.begin(async (tx) => {
			for (const statement of migration.sql) await tx.unsafe(statement);
			for (const table of ['relation_type', 'claim', 'revelation']) {
				await tx.unsafe(`alter table ${table} add column later_migration_probe integer`);
				await tx.unsafe(`alter table ${table} drop column later_migration_probe`);
			}
		});

		const tables = await raw.unsafe<{ t: string | null }[]>(
			`select to_regclass('relation')::text as t union all select to_regclass('fact')::text union all select to_regclass('_fact_keeper')::text`
		);
		expect(tables.map((row) => row.t)).toEqual([null, null, null]);

		// Every relation is the claim with its id, and says the same thing.
		const claims = await raw.unsafe<Row[]>(
			`select * from claim where object_entity_id is not null order by id`
		);
		expect(claims).toHaveLength(before.relation.length);
		for (const old of before.relation) {
			const claim = claims.find((row) => row.id === old.id);
			expect(claim, `relation ${String(old.id)} became a claim`).toBeDefined();
			expect(claim).toMatchObject({
				universe_id: old.universe_id,
				subject_entity_id: old.from_entity_id,
				predicate_id: old.relation_type_id,
				object_entity_id: old.to_entity_id,
				author_kind: old.author_kind,
				status: 'active'
			});
			expect(claim!.created_at).toEqual(old.created_at);
			expect(claim!.updated_at).toEqual(old.updated_at);
		}
		// Where each one says it came from.
		const bySource = (label: string) => claims.find((row) => row.id === relations[label]);
		expect(bySource('gm')).toMatchObject({ source_kind: 'gm', proposal_id: null });
		expect(bySource('gm-two')).toMatchObject({ source_kind: 'gm', proposal_id: null });
		expect(bySource('legacy')).toMatchObject({ source_kind: 'gm' });
		expect(bySource('import')).toMatchObject({
			source_kind: 'import',
			proposal_id: importProposal
		});
		expect(bySource('ask')).toMatchObject({ source_kind: 'proposal', proposal_id: askProposal });
		expect(bySource('orphan')).toMatchObject({ source_kind: 'proposal', proposal_id: null });
		// The pending proposal wrote nothing.
		expect(
			claims.some(
				(row) =>
					row.subject_entity_id === entities['The Rat'] &&
					row.object_entity_id === entities['Aldric']
			)
		).toBe(false);

		// Every distinct fact is a `statement` claim with its sentence, language and span; the
		// duplicate is folded into the one that was written first.
		const statement = (
			await raw.unsafe<{ id: string }[]>(
				`select id from relation_type where key = 'statement' and universe_id is null`
			)
		)[0]!.id;
		const literals = await raw.unsafe<Row[]>(
			`select * from claim where object_literal is not null order by id`
		);
		expect(literals).toHaveLength(3);
		const literalOf = (label: string) => literals.find((row) => row.id === facts[label]);
		expect(literalOf('drinks')).toMatchObject({
			subject_entity_id: entities['Aldric'],
			predicate_id: statement,
			object_literal: { value: 'Aldric drinks at the Rat.', lang: 'en' },
			source_kind: 'reading',
			source_revision_id: revision1,
			span_start: 0,
			span_end: 21,
			author_kind: 'human'
		});
		expect(literalOf('leave')).toMatchObject({
			author_kind: 'ai_accepted',
			span_start: 22,
			span_end: 48
		});
		expect(literalOf('twin-a')).toMatchObject({
			object_literal: { value: 'Sennah keeps the Rat.', lang: 'it' }
		});
		expect(literalOf('twin-bb')).toBeUndefined();

		// Every revelation points at the same thing, with its session, its confirmation and its note.
		const revelations = await raw.unsafe<Row[]>(`select * from revelation order by note`);
		const old = (note: string) => before.revelation.find((row) => row.note === note)!;
		const now = (note: string) => revelations.find((row) => row.note === note);
		for (const row of before.revelation) {
			const target = now(row.note as string);
			if (row.note === 'r11' || row.note === 'r10' || row.note === 'r9') continue; // the twin, below
			expect(target, `revelation ${String(row.note)} survived`).toBeDefined();
			expect(target).toMatchObject({
				universe_id: row.universe_id,
				kind: row.kind === 'entity' ? 'entity' : 'claim',
				session_entity_id: row.session_entity_id,
				confirmed_at: row.confirmed_at,
				entity_id: row.entity_id,
				claim_id: row.kind === 'entity' ? null : (row.relation_id ?? row.fact_id)
			});
		}
		// The twin's two revelations in Session 1 met on the keeper: the one confirmed first stays,
		// and the Session 2 one, which never collided, now points at the keeper.
		expect(now('r9')).toBeUndefined();
		expect(now('r10')).toMatchObject({
			claim_id: facts['twin-a'],
			session_entity_id: entities['Session 1']
		});
		expect(old('r10').fact_id).toBe(facts['twin-bb']);
		expect(now('r11')).toMatchObject({
			claim_id: facts['twin-a'],
			session_entity_id: entities['Session 2']
		});
		expect(revelations).toHaveLength(10);

		// The kind is only `entity` or `claim` now.
		const kinds = await raw.unsafe<{ v: string }[]>(
			`select unnest(enum_range(null::revelation_kind))::text as v`
		);
		expect(kinds.map((row) => row.v)).toEqual(['entity', 'claim']);

		// The shipped catalogue kept the ten, unchanged, and gained the one.
		const after = await raw.unsafe<Row[]>(
			`select id, key, label, inverse_label, cardinality, allowed_from, allowed_to, "symmetric", transitive, functional, temporal, inverse_of from relation_type where universe_id is null and object_kind = 'entity' order by key`
		);
		expect(after).toEqual(before.shipped);
		expect(
			await raw.unsafe<Row[]>(
				`select key, object_kind, value_type from relation_type where universe_id is null and object_kind = 'literal'`
			)
		).toEqual([{ key: 'statement', object_kind: 'literal', value_type: 'text' }]);

		// The rules apply from now on and not backwards: a claim that predates them can still be
		// retracted, and a new one that breaks them is refused.
		await raw.unsafe(`update claim set status = 'retracted' where id = $1`, [relations['legacy']!]);
		await expect(
			raw.unsafe(
				`insert into claim (universe_id, subject_entity_id, predicate_id, object_entity_id, source_kind, author_kind)
				 values ($1, $2, $3, $4, 'gm', 'human')`,
				[universeId, entities['The Rat']!, memberOf, entities['The Watch']!]
			)
		).rejects.toMatchObject({ constraint_name: 'claim_subject_in_domain' });
		await expect(
			raw.unsafe(
				`insert into claim (universe_id, subject_entity_id, predicate_id, object_entity_id, source_kind, author_kind)
				 values ($1, $2, $3, $4, 'gm', 'human')`,
				[universeId, entities['Aldric']!, memberOf, stranger]
			)
		).rejects.toMatchObject({ constraint_name: 'claim_entities_in_universe' });
	});

	it('migrates an empty database, and one with no facts', async () => {
		// The other end of "non-empty": a fresh database (nothing to carry) is what a deploy of a
		// new stack runs, and it must not need a row of anything to get through.
		const fresh = `canonry_claimmig_${randomUUID().slice(0, 8)}`;
		await admin.unsafe(`create database "${fresh}"`);
		const url = new URL(TEST_DATABASE_URL);
		url.pathname = `/${fresh}`;
		const scratch = postgres(url.toString(), { max: 1, onnotice: () => {} });
		try {
			await scratch.begin(async (tx) => {
				for (const migration of readMigrationFiles({ migrationsFolder })) {
					for (const statement of migration.sql) await tx.unsafe(statement);
				}
			});
			const [{ n }] = await scratch.unsafe<{ n: number }[]>(`select count(*)::int as n from claim`);
			expect(n).toBe(0);
		} finally {
			await scratch.end();
			await admin.unsafe(`drop database "${fresh}"`);
		}
	});
});
