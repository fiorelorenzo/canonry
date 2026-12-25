/**
 * LOR-1796: an entry as the table may show it, and what one press of "Show secrets" adds. Both
 * start from the table screen's own judgement (`offScreenClaimIds`, `knowledgeFor`), so the two
 * cannot disagree about what is secret. The view is built from what may be shown: nothing left
 * out is ever in it, so nothing can leak by a component forgetting to hide it.
 */
import {
	entityWithKindBySlug,
	gmMentionTargets,
	mediaAssetsForEntity,
	offScreenClaimIds,
	runningSessionContext,
	sessionOrdinalOf,
	type Db
} from '@canonry/db';
import {
	mentionKey,
	mentionNames,
	resolveMentionName,
	splitSecretBlocks,
	stripSecretsForPlayers,
	type MentionTarget
} from '@canonry/lang';
import { toLocale, type Locale } from '#lib/i18n/index.ts';
import type { PinKnowledge, TableEntry, TableEntrySecrets } from '#lib/components/table/types.ts';
import { knowledgeFor } from './pin-knowledge.ts';

interface Asked {
	universeId: string;
	entrySlug: string;
	/** Words a GM's own predicate. */
	locale: Locale;
}

/** The entry, its links as the table says them and all of them, and its text in both forms. */
async function read(db: Db, { universeId, entrySlug, locale }: Asked) {
	const entry = await entityWithKindBySlug(db, universeId, entrySlug);
	if (!entry) return null;
	const [context, without, targets, assets] = await Promise.all([
		runningSessionContext(db, universeId),
		offScreenClaimIds(db, universeId),
		gmMentionTargets(db, universeId),
		mediaAssetsForEntity(db, entry.id)
	]);
	const atSession = context?.sessionEntityId
		? await sessionOrdinalOf(db, context.sessionEntityId)
		: null;
	const gmOnly = entry.visibility === 'gm_only';
	const [open, all] = await Promise.all([
		gmOnly
			? new Map<string, PinKnowledge[]>()
			: knowledgeFor(db, universeId, [entry.id], { atSession, locale, without }),
		knowledgeFor(db, universeId, [entry.id], { atSession, locale, everything: true })
	]);
	const links = open.get(entry.id) ?? [];
	const said = new Set(links.map(identity));
	const keptAssets = new Set(assets.filter((asset) => asset.gmOnly).map((asset) => asset.id));
	// A GM-only entry's text is all secret. Elsewhere the fences are, and a picture only the GM
	// may see.
	const openBody = gmOnly ? '' : withoutImages(stripSecretsForPlayers(entry.body), keptAssets);
	const fences = splitSecretBlocks(entry.body).filter((segment) => segment.kind !== 'body').length;
	return {
		entry,
		gmOnly,
		openBody,
		links,
		keptLinks: (all.get(entry.id) ?? []).filter((line) => !said.has(identity(line))),
		keptTexts: gmOnly ? Number(entry.body.trim() !== '') : fences,
		targets,
		coverId:
			gmOnly || !entry.coverAssetId || keptAssets.has(entry.coverAssetId)
				? null
				: entry.coverAssetId
	};
}

const identity = (line: PinKnowledge): string =>
	`${line.kind}\n${line.label}\n${line.kind === 'fact' ? line.value : line.slug}`;

function withoutImages(body: string, assetIds: ReadonlySet<string>): string {
	if (assetIds.size === 0) return body;
	return body.replace(/!\[[^\]]*\]\(([^)]*)\)/g, (image, target: string) =>
		[...assetIds].some((id) => target.includes(id)) ? '' : image
	);
}

/** The names `body` writes, each with only the alias it was written by: the list ships with the
 * page, so it says nothing the text does not. */
function targetsNamedIn(
	body: string,
	targets: MentionTarget[],
	language: string | null
): MentionTarget[] {
	const named = new Map<string, MentionTarget>();
	for (const written of mentionNames(body)) {
		const target = resolveMentionName(written, targets, language);
		if (!target) continue;
		const alias = target.aliases.filter((a) => mentionKey(a.text) === mentionKey(written));
		const seen = named.get(target.slug);
		if (seen) seen.aliases.push(...alias);
		else named.set(target.slug, { name: target.name, slug: target.slug, aliases: alias });
	}
	return [...named.values()];
}

export async function tableEntry(db: Db, asked: Asked): Promise<TableEntry | null> {
	const found = await read(db, asked);
	if (!found) return null;
	const { entry, openBody } = found;
	const language = toLocale(entry.language);
	return {
		name: entry.name,
		slug: entry.slug,
		type: entry.type,
		language,
		onlyYou: found.gmOnly,
		body: openBody,
		mentionTargets: targetsNamedIn(openBody, found.targets, language),
		links: found.links,
		coverId: found.coverId
	};
}

export async function tableEntrySecrets(db: Db, asked: Asked): Promise<TableEntrySecrets | null> {
	const found = await read(db, asked);
	if (!found) return null;
	return {
		body: found.entry.body,
		mentionTargets: found.targets.map(({ name, slug, aliases }) => ({ name, slug, aliases })),
		links: found.keptLinks,
		hidden: found.keptTexts + found.keptLinks.length
	};
}
