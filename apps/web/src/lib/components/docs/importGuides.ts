/**
 * Content for the import guides (issue #110, SPEC.md §6.6, §6.8, §6.9, §6.10), one
 * entry per source, in the same order the spec's source table does. Kept as data
 * rather than seven near-identical Svelte files: the chrome (`DocPage.svelte`) is
 * one component, the export steps are the only thing that actually differs per
 * source, and a shared shape keeps that difference reviewable as prose rather than
 * as seven copies of the same markup drifting apart.
 *
 * The Italian is `importGuides.it.ts`, sentence for sentence (LOR-1607).
 *
 * D1 = C, detect then confirm (docs/design/DECISIONS.md): Canonry never makes a GM pick
 * a source before uploading, it guesses from what was uploaded and asks for
 * confirmation. Every "what it recognises" section below is written to match that
 * flow, not a source picker.
 */

export type GuideBlock =
	| { kind: 'p'; text: string }
	| { kind: 'list'; ordered?: boolean; items: string[] }
	/** Something to copy as it is, such as an address. */
	| { kind: 'code'; text: string }
	| { kind: 'callout'; tone: 'note' | 'warn'; text: string };

export interface GuideSection {
	heading: string;
	blocks: GuideBlock[];
}

export interface ImportGuide {
	slug: string;
	label: string;
	/** One line, shown on the `/docs/import` index next to the link. */
	summary: string;
	sections: GuideSection[];
}

export function p(text: string): GuideBlock {
	return { kind: 'p', text };
}

export function code(text: string): GuideBlock {
	return { kind: 'code', text };
}

export function warn(text: string): GuideBlock {
	return { kind: 'callout', tone: 'warn', text };
}

export const IMPORT_GUIDES: readonly ImportGuide[] = [
	{
		slug: 'obsidian',
		label: 'Obsidian',
		summary: 'A zip of your vault; wikilinks become links',
		sections: [
			{
				heading: 'What to upload',
				blocks: [
					p(
						'A zip of your vault folder, the one that contains the .obsidian folder. There is nothing to export first.'
					)
				]
			},
			{
				heading: 'What it recognises',
				blocks: [
					p(
						'The .obsidian folder. Canonry shows how many notes it counted and asks you to confirm Obsidian. Without it, a zip of only Markdown files is still proposed as Obsidian; say no and you can pick another format.'
					)
				]
			},
			{
				heading: 'What it reads',
				blocks: [
					p(
						'Every [[wikilink]] becomes a proposed link, including aliases, heading and block links and embeds. Dataview fields written as Key:: value are read as facts.'
					)
				]
			}
		]
	},
	{
		slug: 'kanka',
		label: 'Kanka',
		summary: 'Campaign export, also on the free tier, once a day',
		sections: [
			{
				heading: 'What to upload',
				blocks: [
					p(
						'The campaign export from your Kanka account: open the campaign, run the export and download the zip. Images are included. The free tier allows one a day.'
					)
				]
			},
			{
				heading: 'Why not the API',
				blocks: [
					p(
						'Kanka’s terms restrict commercial use of its API on your behalf, so Canonry reads the export you download yourself.'
					)
				]
			},
			{
				heading: 'What it recognises',
				blocks: [p('Canonry recognises a Kanka export and asks you to confirm before reading it.')]
			},
			{
				heading: 'What to check yourself',
				blocks: [
					p(
						'What Kanka hides from players stays hidden, with one exception: the export does not say which family memberships are private, so players can see them. Newer exports record dead, destroyed and the like as unexplained status numbers, so those are not read.'
					)
				]
			}
		]
	},
	{
		slug: 'world-anvil',
		label: 'World Anvil',
		summary: 'Full World Export, guild members only',
		sections: [
			{
				heading: 'What to upload',
				blocks: [p('The zip of the Full World Export, which World Anvil gives to guild members.')]
			},
			{
				heading: 'If you’re on the free tier',
				blocks: [
					warn(
						'Free World Anvil accounts have no full export: it needs guild membership, and the API needs a Grandmaster subscription and a reviewed app key. Export what you can to PDF or DOCX and import that.'
					)
				]
			},
			{
				heading: 'What it recognises',
				blocks: [
					p(
						'Article templates (person, settlement, organisation, item and so on) become entry kinds, headings become sections and links between articles become proposed links.'
					)
				]
			}
		]
	},
	{
		slug: 'onenote',
		label: 'OneNote',
		summary: 'A notebook or a section in OneNote’s own format, from the desktop app',
		sections: [
			{
				heading: 'What to upload',
				blocks: [
					p(
						'In the OneNote desktop app, use File > Export: save a section as OneNote Section (.one) or a notebook as OneNote Package (.onepkg). Upload the file, alone or zipped. Only this export keeps where each page sits, so subpages stay subpages.'
					),
					warn(
						'File > Export is in the desktop app sold with Microsoft 365 (OneNote 2016). The newer OneNote app in Windows exports only PDF: with it, export one section at a time as below. OneNote on the web exports .onepkg only for personal Microsoft accounts.'
					),
					p(
						'Otherwise export one section at a time as Single File Web Page (.mht) and upload each file, alone or zipped. Every page becomes its own entry, but the hierarchy is lost.'
					),
					warn(
						'If you export a whole notebook as .mht, PDF or DOCX, OneNote leaves pages out of the file, and nothing in it says which. Export one section at a time. The .onepkg export does not have this problem.'
					),
					p(
						'A folder of pages exported one by one keeps the same hierarchy as .one. OneNote has no menu for it: you need a script such as meichthys/onenote-html-export. Zip the folder and upload the zip.'
					),
					p(
						'As a last option, print one section at a time to PDF, or export it to DOCX. It becomes one long document and subpages become headings. Canonry warns you when a PDF was printed by OneNote or covers more than one section.'
					),
					p('XPS (.xps) is refused before the import starts, even if renamed. Use PDF.')
				]
			},
			{
				heading: 'What it recognises',
				blocks: [
					p(
						'A page exported by OneNote, or a tree of HTML pages with attachment folders named after the page plus _files. Canonry shows how many pages it counted and asks you to confirm.'
					)
				]
			},
			{
				heading: 'What it reads',
				blocks: [
					p(
						'Every page becomes an entry named after its title. Links to other exported pages become proposed links, and images stay attached to their entry.'
					),
					p(
						'In a page tree, a page in a folder named after another page is proposed as its subpage, with the folder as evidence.'
					)
				]
			},
			{
				heading: 'Limits worth knowing',
				blocks: [
					warn(
						'A .mht export has no hierarchy: no section names and no subpages. To keep them, use .one or .onepkg.'
					),
					warn(
						'A .mht file does not say whether it holds one section or a whole notebook, so export one section at a time. A .one or .onepkg names its sections.'
					),
					warn(
						'The newer OneNote app in Windows has no File > Export, only PDF. You can install the classic desktop app next to it: it opens the same notebooks.'
					),
					warn(
						'OneNote on a Mac exports only the page you are viewing. Sync the notebook and export it from Windows or from OneNote on the web, or export page by page to PDF.'
					)
				]
			}
		]
	},
	{
		slug: 'pdf',
		label: 'PDF',
		summary: 'Any PDF, scanned pages read as images',
		sections: [
			{
				heading: 'What to upload',
				blocks: [p('Any PDF. Whatever can print to PDF can be imported this way.')]
			},
			{
				heading: 'How it’s read',
				blocks: [
					p(
						'Text is read as text. A scanned page goes as an image to the AI provider, which reads it. There is no separate OCR service.'
					)
				]
			}
		]
	},
	{
		slug: 'docx',
		label: 'DOCX',
		summary: 'Word document: structure kept, styling dropped',
		sections: [
			{ heading: 'What to upload', blocks: [p('A Word document (.docx).')] },
			{
				heading: 'What is kept',
				blocks: [p('Headings, paragraphs and lists. Fonts, colours and layout are dropped.')]
			}
		]
	},
	{
		slug: 'generic',
		label: 'Something else',
		summary: 'Any other files',
		sections: [
			{
				heading: 'What to upload',
				blocks: [
					p(
						'One file, or a zip of a folder of mixed files. If Canonry does not recognise a source, it reads it as plain files.'
					),
					p(
						'Canonry reads a file by its content, not its extension. If the file picker does not let you choose it, show all files or zip it.'
					)
				]
			},
			{
				heading: 'What counts as a document',
				blocks: [
					p(
						'Every file that reads as text is one document, with its own cost in the estimate: text, Markdown, HTML, RTF, CSV, JSON, and PDF or Word files.'
					),
					p(
						'Skipped: audio, video, archives and other non-text files; files and folders starting with a dot; empty files; and scanned PDFs inside a folder. Upload a scanned PDF on its own.'
					),
					warn('If nothing reads as text, Canonry says so before you spend anything.')
				]
			},
			{
				heading: 'What to expect',
				blocks: [
					p(
						'Canonry proposes entries from the text it finds. A PNG, JPEG or WebP picture a file shows goes to that file’s entry when you accept it; the result names every picture that is not kept. HTML, RTF and CSV are read as they are, markup included.'
					),
					p(
						'This is slower and less precise than reading a known source. If yours is listed, follow its guide, or pick it on the confirmation screen.'
					)
				]
			}
		]
	}
];
