/**
 * LOR-1263: the words of consent, drafted in the capture study and waiting for a lawyer before
 * anything is turned on. No age is asked: Canonry limits nothing by age. The version stored with
 * each answer carries a hash of the words, so a changed sentence is a new version.
 *
 * Who gets the sound and who gets the text is said here alone, from the `model_config` rows the
 * engine calls: moving a row to another model changes the words, and with them the version.
 *
 * `{gm}` and `{campaign}` are filled by whoever shows them.
 */
import { createHash } from 'node:crypto';
import { recipientsKey, type Recipients } from '@canonry/import';

type Language = 'en' | 'it';

/** The company behind each provider a row can name. Every call reaches it through Vercel's AI
 * Gateway (`@canonry/ai`'s `createGateway`). */
const COMPANIES: Record<string, string> = {
	alibaba: 'Alibaba',
	anthropic: 'Anthropic',
	google: 'Google',
	groq: 'Groq',
	microsoft: 'Microsoft',
	mistral: 'Mistral',
	openai: 'OpenAI',
	xai: 'xAI'
};

const company = (provider: string) => COMPANIES[provider] ?? provider;

/** What is asked of both companies, on every call (`@canonry/ai`'s `createGateway`). */
const ASKED: Record<Language, string> = {
	en: 'Both are asked not to train models on it and not to keep it.',
	it: 'A tutti e due chiediamo di non usarli per addestrare modelli e di non conservarli.'
};

/** The companies alone: what is read aloud at the table and what a player reads on a phone. */
const companies: Record<Language, (to: Recipients) => string> = {
	en: ({ sound, text }) =>
		`The sound goes through Vercel to ${company(sound.provider)}, which writes it out. The text of what was said goes through Vercel to ${company(text.provider)}, which drafts the recap.`,
	it: ({ sound, text }) =>
		`L’audio passa da Vercel e arriva a ${company(sound.provider)}, che lo trascrive. Il testo di quello che è stato detto passa da Vercel e arriva a ${company(text.provider)}, che scrive il riassunto.`
};

/** With the models, for the full notice and the GM's own text. */
const whoGets: Record<Language, (to: Recipients) => string> = {
	en: ({ sound, text }) =>
		`The sound goes through Vercel to ${company(sound.provider)}, whose model ${sound.model} writes it out. The text of what was said goes through Vercel to ${company(text.provider)}, whose model ${text.model} reads it to draft the recap.`,
	it: ({ sound, text }) =>
		`L’audio passa da Vercel e arriva a ${company(sound.provider)}, che lo trascrive con il modello ${sound.model}. Il testo di quello che è stato detto passa da Vercel e arriva a ${company(text.provider)}, che lo legge con il modello ${text.model} per scrivere il riassunto.`
};

export interface ConsentWords {
	/** What the GM reads before asking the table. */
	gm: {
		title: string;
		what: string;
		kept: string;
		recipients: string;
		later: string;
		ask: string;
	};
	/** What a player reads on their own device. */
	player: {
		title: string;
		what: string;
		audio: string;
		who: string;
		notice: string;
		choice: string;
		keep: string;
		again: string;
		name: string;
		yes: string;
		no: string;
	};
	/** For one phone and no links: read aloud, and answered in turn. */
	saidAloud: { gm: string; each: string };
	whileRecording: string;
	lateJoiner: string;
	withdraw: { question: string; lines: string; all: string };
}

const words = (language: Language, to: Recipients): ConsentWords => {
	const write = language === 'it' ? italian : english;
	return write(
		`${whoGets[language](to)} ${ASKED[language]}`,
		`${companies[language](to)} ${ASKED[language]}`
	);
};

const italian = (recipients: string, short: string): ConsentWords => ({
	gm: {
		title: 'Registrare la sessione',
		what: 'Canonry registra le voci del tavolo, le trascrive e ne ricava proposte per il riassunto e per il tuo mondo. Niente entra nel mondo senza il tuo sì.',
		kept: 'L’audio viene cancellato appena è trascritto, al massimo entro 7 giorni se qualcosa va storto. La trascrizione la vedi solo tu e puoi cancellarla quando vuoi.',
		recipients,
		later: 'Chiederò il consenso a chiunque arrivi dopo.',
		ask: 'Chiedi il consenso al tavolo'
	},
	player: {
		title: '{gm} vuole registrare la sessione di “{campaign}”',
		what: 'Che cosa succede: la tua voce viene registrata, trascritta e usata per scrivere il riassunto e gli appunti di gioco di {gm}. Possono restare, come prova di una nota, singole frasi che hai detto.',
		audio: 'L’audio viene cancellato dopo la trascrizione. Non creiamo un’impronta della tua voce.',
		who: `Chi tratta i dati: Canonry (Rebase S.r.l., privacy@canonry.io). ${short}`,
		notice: 'Informativa completa',
		choice:
			'Puoi dire di no: in quel caso la sessione non si registra. Puoi cambiare idea in qualsiasi momento, da questa pagina.',
		keep: 'Per cambiare idea più avanti, conserva questo link:',
		again: 'Da quando hai risposto sono cambiati i modelli. Rileggi e rispondi di nuovo.',
		name: 'Il tuo nome al tavolo',
		yes: 'Sì, registrami',
		no: 'No, non registrare'
	},
	saidAloud: {
		gm: `Sto per registrare la sessione con Canonry. L’audio viene trascritto e poi cancellato. ${short} Chi non vuole lo dica adesso, e non registriamo. A turno: nome, personaggio, e “accetto”.`,
		each: 'Sono {name}, gioco {character} e accetto di essere registrato.'
	},
	whileRecording: 'Stiamo registrando. Chi vuole fermare lo dica.',
	lateJoiner: 'È arrivato qualcuno? La registrazione è in pausa finché non dà il consenso.',
	withdraw: {
		question: 'Vuoi ritirare il consenso? La registrazione si ferma subito. Poi puoi chiedere:',
		lines: 'di togliere le mie frasi',
		all: 'di cancellare tutta la sessione'
	}
});

const english = (recipients: string, short: string): ConsentWords => ({
	gm: {
		title: 'Record this session',
		what: 'Canonry records the voices at the table, writes them down and drafts a recap and changes to your world. Nothing enters your world unless you accept it.',
		kept: 'The audio is deleted as soon as it is written out, and within 7 days at the latest if something fails. Only you can see the transcript, and you can delete it at any time.',
		recipients,
		later: 'I will ask anyone who joins later.',
		ask: 'Ask the table for consent'
	},
	player: {
		title: '{gm} wants to record a session of “{campaign}”',
		what: 'What happens: your voice is recorded, written down and used to write {gm}’s recap and game notes. Single sentences you said may be kept as the source of a note.',
		audio: 'The audio is deleted after it is written out. We do not make a voiceprint of you.',
		who: `Who handles it: Canonry (Rebase S.r.l., privacy@canonry.io). ${short}`,
		notice: 'Full notice',
		choice:
			'You can say no: then the session is not recorded. You can change your mind at any time, on this page.',
		keep: 'To change your mind later, keep this link:',
		again: 'The models have changed since you answered. Please read this again and answer.',
		name: 'Your name at the table',
		yes: 'Yes, record me',
		no: 'No, do not record'
	},
	saidAloud: {
		gm: `I am about to record this session with Canonry. The audio is written out and then deleted. ${short} If you do not want that, say so now and we will not record. In turn: name, character, and ‘I agree’.`,
		each: 'I am {name}, I play {character} and I agree to be recorded.'
	},
	whileRecording: 'We are recording. Anyone can ask to stop.',
	lateJoiner: 'Someone new? Recording is paused until they agree.',
	withdraw: {
		question: 'Withdraw your consent? Recording stops now. You can then ask to:',
		lines: 'remove what I said',
		all: 'delete the whole session'
	}
});

export function consentWording(
	language: Language,
	recipients: Recipients
): { version: string; recipients: string; words: ConsentWords } {
	const said = words(language, recipients);
	const hash = createHash('sha256').update(JSON.stringify(said)).digest('hex').slice(0, 12);
	return { version: `2027-01-01/${hash}`, recipients: recipientsKey(recipients), words: said };
}

/** The privacy notice's sentences on recorded sessions, prepared and not published: they wait
 * for a lawyer and for the feature to be turned on. */
export function preparedPrivacySentences(language: Language, recipients: Recipients): string[] {
	const to = whoGets[language](recipients);
	return language === 'it'
		? [
				'Se chi conduce il gioco registra una sessione e i presenti acconsentono, le voci vengono registrate, trascritte e usate per scrivere il riassunto e proporre modifiche al mondo. L’audio è cifrato e viene cancellato appena è trascritto, al massimo dopo 7 giorni.',
				`${to} ${ASKED.it} Il trattamento può avvenire fuori dall’Unione europea.`,
				'La trascrizione è visibile solo a chi conduce, che può cancellarla. I nomi e le risposte sul consenso restano finché esiste la registrazione. Chi ha dato il consenso può ritirarlo dal proprio link.'
			]
		: [
				'If the game master records a session and those at the table agree, their voices are recorded, written down and used to draft the recap and suggest changes to the world. The audio is encrypted and deleted as soon as it is written out, after 7 days at the latest.',
				`${to} ${ASKED.en} Processing may happen outside the European Union.`,
				'Only the game master can see the transcript, and can delete it. Names and consent answers are kept as long as the recording exists. Anyone who agreed can withdraw from their own link.'
			];
}
