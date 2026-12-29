/** The export, as `apps/web/src/lib/server/export.ts` writes it. */
import type { Locale } from '#lib/i18n.ts';

const en = {
	title: 'Exporting your world: Canonry',
	description:
		'What the markdown export contains, what it leaves out, and what still works with generation turned off.',
	heading: 'Exporting your world',
	lead: 'Every world exports as a zip, at any time, from the settings of your account, under Export. Without asking anybody.',
	treeLabel: 'What the zip looks like',
	includes: [
		{ strong: 'One markdown file per entry', rest: ', with its name, type and aliases at the top' },
		{ strong: 'The wikilinks', rest: ' between entries' },
		{ strong: 'A README', rest: ' with the name of the world and the date' }
	],
	excludes: [
		'Relations and facts are not in the zip',
		'What you have revealed to players is not in the zip',
		'Images are not in the zip',
		'The proposals you have not accepted stay out'
	],
	flat: 'Entries sit together at the top, with no folders split by type. Rules pages, if you have any, are in rules/.',
	lockInHeading: 'No lock-in',
	lockIn: {
		before:
			'Plain markdown with wikilinks reads directly in Obsidian or in any tool that understands the ',
		code: '[[wikilink]]',
		after:
			' syntax, and as plain text everywhere else. It is a file on your disk, not a format only Canonry can open.'
	},
	offHeading: 'If you switch generation off',
	off: 'Switching it off for a world does not touch this export and does not touch the canon underneath. Search, browsing, entries, relations and this same zip keep working. Only the writing stops: drafts, propagation, images and everything else a model writes.'
};

const it: typeof en = {
	title: 'Esportare il tuo mondo: Canonry',
	description:
		'Cosa contiene l’esportazione in markdown, cosa lascia fuori, e cosa continua a funzionare a generazione spenta.',
	heading: 'Esportare il tuo mondo',
	lead: 'Ogni mondo si esporta come zip, in qualsiasi momento, dalle impostazioni del tuo account, in Esportazione. Senza chiedere niente a nessuno.',
	treeLabel: 'Come è fatto lo zip',
	includes: [
		{ strong: 'Un file markdown per voce', rest: ', con nome, tipo e alias in testa' },
		{ strong: 'I wikilink', rest: ' tra le voci' },
		{ strong: 'Un README', rest: ' con il nome del mondo e la data' }
	],
	excludes: [
		'Relazioni e fatti non sono nello zip',
		'Quello che hai rivelato ai giocatori non è nello zip',
		'Le immagini non sono nello zip',
		'Le proposte che non hai accettato restano fuori'
	],
	flat: 'Le voci stanno tutte insieme, senza cartelle divise per tipo. Le pagine di regole, se ne hai, sono in rules/.',
	lockInHeading: 'Niente lock-in',
	lockIn: {
		before:
			'Markdown semplice con wikilink si legge direttamente in Obsidian o in qualunque strumento che capisca la sintassi ',
		code: '[[wikilink]]',
		after:
			', e come testo semplice ovunque altro. È un file sul tuo disco, non un formato che solo Canonry sa aprire.'
	},
	offHeading: 'Se spegni la generazione',
	off: 'Spegnerla per un mondo non tocca questa esportazione e non tocca il canone che c’è sotto. Ricerca, navigazione, voci, relazioni e questo stesso zip continuano a funzionare. Si ferma solo la scrittura: bozze, propagazione, immagini e tutto il resto che scrive un modello.'
};

export const EXPORT: Record<Locale, typeof en> = { en, it };
