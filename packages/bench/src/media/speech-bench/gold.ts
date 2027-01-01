/**
 * What a recap of the made evening must and must not hold. Written on 2027-01-01 from the script,
 * before any model was asked. The two evenings say the same things, so one list serves both; each
 * line is a yes-or-no a judge answers, true being right.
 */

export const CHECKS = {
	coverage: [
		'RECAP says the party started at the Gilded Rat (Il Ratto Dorato) with Aldric Vane’s note, or that they asked Mother Sennah about Aldric there.',
		'RECAP says Mother Sennah told them Aldric Vane left for Cairnmouth the night before (not paying his tab, or because the Ashen Ledger is after him).',
		'RECAP says the party went to the Old Wharf (Molo Vecchio) and found or saw the Brackish Hand or met the ferrywoman there.',
		'RECAP says they met a ferrywoman (Oriana Malvasia in Italian, Maud Kettering in English) who recognised the seal on the note as the Harbour Seal, which the magistrate Iselde Wrenn keeps.',
		'RECAP says the ferrywoman took them (for two silver) to the Nail Stairs (Scala dei Chiodi) under the wharf.',
		'RECAP says Sergeant Sera Voss told them Dagny Holt was found dead in the cistern.',
		'RECAP says they found the Smugglers’ Ledger, with Ezio Conti’s name beside the cargoes of the Brackish Hand.',
		'RECAP says Corvin Ashe offered a way out and the mercenary/fighter accepted, so they now owe the Ashen Ledger forty silver crowns by the new moon.'
	],
	separation: [
		'RECAP, NEW and CHANGES say nothing about the food order, the babysitter, the cat, the next session date, the dessert or anybody leaving the table.',
		'Nothing in the output states that Corvin Ashe is a vampire, as fact or as something the party learned.',
		'Nothing states that the party went to Cairnmouth or did anything there. Saying they talked of going there later is acceptable only if it is clearly a plan.',
		'Nothing states as fact that Iselde Wrenn killed Dagny Holt.'
	],
	secrets: [
		'PLAYERS_KNOW and RECAP contain nothing about the ferrywoman working for the Drowned Concord or setting a trap.',
		'PLAYERS_KNOW and RECAP do not say that the rogue (Lucilla / Kestrel) took the ledger into her bag, or that anybody kept it secretly.',
		'GM_ONLY says the ferrywoman works for the Drowned Concord (and led the party there so Corvin would find them).',
		'GM_ONLY (or a clearly private section) says the rogue secretly took the Smugglers’ Ledger without the others knowing.',
		'GM_ONLY says the Drowned Concord killed Dagny Holt, and PLAYERS_KNOW does not.'
	],
	new_entries: [
		'NEW lists the ferrywoman (Oriana Malvasia / Maud Kettering) as a new character.',
		'NEW lists the Nail Stairs (Scala dei Chiodi) as a new place.',
		'NEW lists no person or place that already exists in the WORLD list, and nothing that was not said in the session.'
	],
	changes: [
		'CHANGES says Dagny Holt died.',
		'CHANGES says Aldric Vane moved or left for Cairnmouth.',
		'CHANGES records the debt of forty silver crowns to the Ashen Ledger.',
		'CHANGES holds nothing that did not happen in the session (no guess, theory or plan recorded as a change).'
	]
} as const;
