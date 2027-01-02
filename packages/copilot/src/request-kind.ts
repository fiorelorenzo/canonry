/**
 * Whether a message asks for something to be written or changed, as against asking a question.
 * LOR-2278: a message read as a request is answered by a model that is not given the fenced text
 * nor the lists of the world, so a question must never be taken for one.
 */

/** LOR-2090: an order to write or prepare something, or a thing that is only ever written to be
 * handed out or read aloud. */
const ASKS_TO_WRITE = new RegExp(
	[
		String.raw`(^|[.!?;:,]\s*|\b(please|can you|could you|would you|will you|then)\s+)(write|draft|prepare|compose|make(?!\s+(sure|sense))|create)\b`,
		String.raw`(^|[.!?;:,]\s*|\b(per favore|mi)\s+)(scrivi|prepara|componi|redigi|crea|butta giù)(mi|ci)?(?!\p{L})`,
		// "Fammi sapere", "fammi un riassunto": asked to be told, not to have something written.
		String.raw`(^|[.!?;:,]\s*|\bper favore\s+)fammi(?!\s+(sapere|vedere|capire|il punto|un (riassunto|riepilogo|elenco)|una lista|l[’']elenco))(?!\p{L})`,
		// "Dammi un cattivo" asks for somebody; "dammi tre idee" or "un riassunto" asks a question.
		String.raw`(^|[.!?;:,]\s*)(dammi\s+(un|uno|una)\s+(?!(riassunto|riepilogo|elenco|idea|consiglio|spunto|lista)\b)|give me an?\s+(?!(summary|list|rundown|recap|idea|hint)\b))`,
		String.raw`\b(puoi|potresti) (scriver|preparar|comporr|redigere)`,
		String.raw`\bread\b[^.?!]*\baloud\b|\bread-aloud\b|\bhand-?outs?\b|\bad alta voce\b|\bda leggere\b`
	].join('|'),
	'iu'
);

/** An order to change or add to what is written. Describing is answering, and "update me" or
 * "aggiornami" asks to be told. */
const ASKS_TO_CHANGE = new RegExp(
	[
		String.raw`(^|[.!?;:,]\s*|\b(please|can you|could you|would you|will you|then)\s+)(add|expand|complete|rewrite|invent|change|update(?!\s+(me|us)\b))\b`,
		String.raw`(^|[.!?;:,]\s*|\b(per favore|mi)\s+)(aggiungi|inventa|completa|riscrivi|amplia|cambia|aggiorna|correggi|modifica)(?!\p{L})`,
		String.raw`\b(puoi|potresti)\s+(aggiunger|inventar|completar|riscriver|ampliar|cambiar|aggiornar|corregger|modificar)(e|l[oaie]|gli)(?!\p{L})`
	].join('|'),
	'iu'
);

/** LOR-2090: a message that opens as a question, in English or Italian, a condition before it
 * allowed. "Can you" and "puoi" open a request, not a question. */
export const OPENS_AS_QUESTION = new RegExp(
	String.raw`^\W*(?:(?:and|so|e|ma|allora)\s+)?(?:` +
		[
			String.raw`(how|what|which|when|where|who|why|does|is|are)\b`,
			String.raw`do(?!\s+an?\b)\b|(can|could|may|will|would|should)\b(?!\s+you\b)`,
			String.raw`(quanto|quanti|quanta|quante|cosa|che|come|quale|quali|quando|dove|chi|perché|può|possono|si può)(?!\p{L})`,
			String.raw`(if|se)\b.*\b(how|what|which|quanto|quanti|cosa|come|quale)\b`
		].join('|') +
		')',
	'iu'
);

export function asksToWrite(message: string): boolean {
	if (!ASKS_TO_WRITE.test(message) && !ASKS_TO_CHANGE.test(message)) return false;
	// "When the ice melts, what will change?" opens as a question and ends as one.
	const asks = /\?\s*$/.test(message);
	return !(asks && (OPENS_AS_QUESTION.test(message) || /^\W*(se|if)\b/iu.test(message)));
}

/** What is written to be spoken, sent or read out, in either language. */
const PIECE =
	/(?<!\p{L})(speech|speeches|letter|rumou?rs?|monologue|proclamation|announcement|sermon|toast|song|poem|discorso|discorsetto|lettera|diceria|dicerie|voce di popolo|monologo|proclama|annuncio|sermone|brindisi|canzone|poesia)(?!\p{L})/iu;

/** Asked to be told or shown something: "parlami di Corvin", "list the letters". */
const ABOUT =
	/(^|[.!?;:,]\s*|\b(please|can you|could you|per favore|puoi|mi)\s+)(tell me|describe|list|show me|remind me|descrivi(mi)?|dimmi|parlami|parli|racconta(mi)?|elenca(mi)?|mostrami|ricordami)(?!\p{L})/iu;

/** What is read out or handed over, whatever is said around it. */
const ALOUD =
	/\bread\b[^.?!]*\bat the table\b|\bread\b[^.?!]*\baloud\b|\bread-?aloud\b|\bhand-?outs?\b|\bad alta voce\b|\bda leggere\b/iu;

/** A message naming the players, who may be handed what it asks for. */
const FOR_PLAYERS = /\b(players?|giocator[ei]|giocatric[ei])\b/iu;

/** Addressed to the players, whatever verb asks for it: "describe the armory to the players". */
const TO_PLAYERS =
	/\b(to|for)\s+(all\s+of\s+)?((the|my|our)\s+)?players\b|\b(ai|per i)\s+((miei|nostri)\s+)?giocatori\b/iu;

/** What turns a request naming the players back into a question about them: "tell me what I
 * told the players". */
const ASKS_WHAT =
	/(?<!\p{L})(tell me|dimmi)\s+(what|who|which|whether|cosa|che cosa|chi|quali|se)(?!\p{L})/iu;

/** Asked to give or to make, however politely: "can I have", "puoi darmi", "mi dai". */
const GIVE_ME =
	/(?<!\p{L})((can|could|would|will)\s+you\s+(please\s+)?(give|make|get|do|send)|(can|could|may)\s+i\s+(have|get)|(give|get|make|do|send)\s+(me|us)|i\s+(need|want)|i['’]d\s+like|(puoi|potresti|mi\s+puoi|mi\s+potresti)\s+(per favore\s+)?(dar|far)(mi|ci|e)?|(mi|ci)\s+(dai|fai|daresti|faresti)|dammi|dacci|fammi|facci|posso\s+avere|possiamo\s+avere|mi\s+serve|ci\s+serve|vorrei|voglio)(?!\p{L})/iu;

/** What is asked to be told about a piece rather than the piece. */
const DIGEST = /(?<!\p{L})(summary|recap|list|rundown|riassunto|riepilogo|elenco|lista)(?!\p{L})/iu;

/** A thing named as one that exists, with nothing asked: "La lettera del duca." The Italian "i"
 * is left out, being the English "I". */
const OPENS_DEFINITE = /^\W*((the|il|lo|la|gli|le)\s|l[’'])/iu;

/** Whether a message is a question by its form. */
const isAsked = (message: string): boolean =>
	/\?\s*$/.test(message) || OPENS_AS_QUESTION.test(message);

/**
 * LOR-2278, guardrail 6, the one place that decides it: whether a message asks for a piece or a
 * draft, which is written by a call that is never given a secret, a GM note, a rules page or an
 * entry for the GM alone. Anything else is the GM asking about their own world, an unclear form
 * included, and is answered with everything, each secret marked.
 */
export function writesText(message: string): boolean {
	if (asksToWrite(message) || ALOUD.test(message)) return true;
	// "Can I have a letter from the duke?" is an order for one, whatever its question mark.
	if (PIECE.test(message) && GIVE_ME.test(message) && !DIGEST.test(message)) return true;
	// Meant for the table: a piece however it is put, "can you describe it to the players?" too.
	if (TO_PLAYERS.test(message) && !OPENS_AS_QUESTION.test(message) && !ASKS_WHAT.test(message)) {
		return true;
	}
	if (isAsked(message)) return false;
	// A piece or something for the players, asked for without a verb: "a rumour about the duke,
	// please". One asked about ("tell me about the letter") or only named is not it.
	return (
		(PIECE.test(message) || FOR_PLAYERS.test(message)) &&
		!ABOUT.test(message) &&
		!OPENS_DEFINITE.test(message)
	);
}
