/**
 * What an import's page says it found, as a receipt: every line names what it counts, so each
 * one opens what it says. Read from the job's own cards; nothing here is decided.
 */
import { listEntityKindsForUniverse, readCardPictures, SAME_AS, worldNames } from '@canonry/db';
import { importJobRemarks } from '@canonry/import';
import { db } from '#lib/server/db.ts';
import type { ProposalRow } from '#lib/server/onboarding.ts';

/** One card of the queue, by what it is about. */
export interface ReceiptCard {
	id: string;
	name: string;
}

export interface ImportReceipt {
	/** The pages something came of, with what. */
	pages: { path: string; name: string; cards: ReceiptCard[] }[];
	/** New entries, by kind, in the world's order of kinds. */
	entries: { kind: string; label: string; cards: ReceiptCard[] }[];
	updates: ReceiptCard[];
	/** Ties between entries, those waiting on a new or wider type included: the type is asked
	 * inside the link that needs it. */
	links: number;
	/** The entries with words only the GM reads, or sentences marked as giving a plot away. */
	secrets: ReceiptCard[];
	/** New entries that may be another, with what each may be. */
	lookalikes: (ReceiptCard & { others: string[] })[];
	/** What the model wrote about the notes, which went into no card, by page. */
	removed: { page: string; sentences: string[] }[];
	/** The pictures the upload's cards attach: `path` names the file in the upload. */
	pictures: (ReceiptCard & { asset: string; path: string })[];
}

interface CardPatch {
	type?: unknown;
	name?: unknown;
	body?: unknown;
	after?: unknown;
	visibility?: unknown;
	plot?: string[];
}

interface CardEvidence {
	sourceRef?: { path?: string };
	foldedSources?: { sourceRef?: { path?: string } }[];
	ambiguousCandidateIds?: string[];
}

const HIDDEN = /^:::(?:secret|gmnote)/m;

export async function importReceipt(
	universeId: string,
	proposals: ProposalRow[],
	checkpoint: unknown
): Promise<ImportReceipt> {
	const receipt: ImportReceipt = {
		pages: [],
		entries: [],
		updates: [],
		links: 0,
		secrets: [],
		lookalikes: [],
		removed: importJobRemarks(checkpoint).map(({ path, sentences }) => ({
			page: path.slice(path.lastIndexOf('/') + 1).replace(/\.[a-z0-9]{1,8}$/i, ''),
			sentences
		})),
		pictures: []
	};
	const byKind = new Map<string, ReceiptCard[]>();
	const doubtful: { card: ReceiptCard; ids: string[] }[] = [];
	const byPage = new Map<string, ReceiptCard[]>();
	for (const row of proposals) {
		// A mention folded into its thing is no card of its own.
		if (row.rejectReason === SAME_AS) continue;
		const { kind } = row;
		if (kind === 'relation') receipt.links += 1;
		else if (kind.startsWith('relation_type_')) {
			receipt.links += (row.patch as { relations?: unknown[] }).relations?.length ?? 0;
		}
		if (kind !== 'create' && kind !== 'draft_entity' && kind !== 'update') continue;
		const patch = row.patch as CardPatch;
		const card = { id: row.id, name: String(patch.name ?? '') };
		const { sourceRef, foldedSources = [] } = (row.evidence ?? {}) as CardEvidence;
		for (const path of new Set(
			[sourceRef, ...foldedSources.map((one) => one.sourceRef)].flatMap((ref) => ref?.path ?? [])
		)) {
			const cards = byPage.get(path);
			if (cards) cards.push(card);
			else byPage.set(path, [card]);
		}
		if (kind === 'update') receipt.updates.push(card);
		else {
			const type = String(patch.type);
			const cards = byKind.get(type);
			if (cards) cards.push(card);
			else byKind.set(type, [card]);
			const asked = (row.evidence as CardEvidence | null)?.ambiguousCandidateIds;
			if (row.outcome === 'pending' && asked?.length) doubtful.push({ card, ids: asked });
		}
		const text = patch.after ?? patch.body;
		// A sentence marked as giving a plot away waits for the GM's choice on the card.
		if (
			patch.visibility === 'gm_only' ||
			patch.plot?.length ||
			(typeof text === 'string' && HIDDEN.test(text))
		) {
			receipt.secrets.push(card);
		}
		for (const { assetId, path } of readCardPictures(patch)) {
			receipt.pictures.push({ ...card, asset: assetId, path });
		}
	}
	receipt.pages = [...byPage]
		.map(([path, cards]) => {
			const name = path.slice(path.lastIndexOf('/') + 1).replace(/\.[a-z0-9]{1,8}$/i, '');
			// The page's own card first: it is what the line opens.
			cards.sort((a, b) => Number(b.name === name) - Number(a.name === name));
			return { path, name, cards };
		})
		.sort((a, b) => a.path.localeCompare(b.path));
	if (byKind.size > 0) {
		for (const { key, label } of await listEntityKindsForUniverse(db(), universeId)) {
			const cards = byKind.get(key);
			if (cards) receipt.entries.push({ kind: key, label, cards });
		}
	}
	if (doubtful.length > 0) {
		const known = await worldNames(db(), universeId);
		const names = new Map([...known.entries, ...known.cards].map((one) => [one.id, one.name]));
		receipt.lookalikes = doubtful.flatMap(({ card, ids }) => {
			const others = ids.flatMap((id) => (id === card.id ? [] : (names.get(id) ?? [])));
			return others.length > 0 ? [{ ...card, others }] : [];
		});
	}
	return receipt;
}
