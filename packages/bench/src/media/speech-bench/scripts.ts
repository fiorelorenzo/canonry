/**
 * The two made evenings: five people at a table in Valdoria Reach, once in Italian and once in
 * English. They are written to hold what a recap has to get right, and what would trap it: a
 * death, a move, a debt, a new character and a new place, a secret one player whispers to the GM,
 * a note only the GM keeps, table chatter, rules talk, a joke theory and a plan nobody carried
 * out. `gold.ts` says what a recap of each must and must not contain.
 *
 * `[laughs]`, `[whispers]` and the like are ElevenLabs v3 audio tags: they shape the voice and
 * are not part of the reference transcript.
 */

export type Speaker = 'GM' | 'P1' | 'P2' | 'P3' | 'P4';

export type Beat =
	| {
			who: Speaker;
			say: string;
			/** Starts this many seconds before the previous line has ended. */
			over?: number | undefined;
			/** Spoken low, across the table to the GM only. */
			whisper?: boolean;
			/** The GM talking to the recorder after the others have left. */
			alone?: boolean;
	  }
	| { sound: 'dice' }
	| { sound: 'music' | 'silence'; seconds: number };

export interface Evening {
	id: 'it' | 'en';
	language: 'it' | 'en';
	/** What the table calls each voice, for the recap prompt and the speaker map. */
	cast: Record<Speaker, string>;
	beats: Beat[];
}

const g = (say: string, extra: { over?: number; alone?: boolean } = {}): Beat => ({
	who: 'GM',
	say,
	...extra
});
const p1 = (say: string, over?: number): Beat => ({ who: 'P1', say, over });
const p2 = (say: string, over?: number): Beat => ({ who: 'P2', say, over });
const p3 = (say: string, over?: number): Beat => ({ who: 'P3', say, over });
const p4 = (say: string, over?: number): Beat => ({ who: 'P4', say, over });
const dice: Beat = { sound: 'dice' };

export const ITALIAN: Evening = {
	id: 'it',
	language: 'it',
	cast: {
		GM: 'il Master',
		P1: 'Giulia, che gioca Nives Orlan, esploratrice',
		P2: 'Marco, che gioca Bastian Corr, mercenario',
		P3: 'Sara, che gioca Lucilla Faro, ladra',
		P4: 'Davide, che gioca Tancredi Belluomo, medico'
	},
	beats: [
		p2(
			'Aspetta, prima di cominciare: la pizza arriva alle nove, ho preso due margherite e una con le acciughe.'
		),
		p3('Le acciughe. [laughs] Di nuovo le acciughe, Marco.'),
		p2('Sono per me, nessuno ti obbliga.', 0.3),
		p4('Io devo andare via entro mezzanotte, la babysitter non fa gli straordinari.'),
		g(
			'Va bene. Sessione sei. Vi ricordo dove eravamo: al Ratto Dorato, nel Quartiere della Lanterna, con il biglietto di Aldric Vane ancora in tasca e l’Ashen Ledger che vi aveva notato.'
		),
		p1('Il biglietto ce l’ho io, giusto? Lo aveva preso Nives.'),
		g('Sì, ce l’hai tu. È notte, fuori piove, e Mother Sennah sta chiudendo il bancone.'),
		p1('Nives va da lei e le chiede dov’è Aldric. Senza giri di parole.'),
		g(
			'Mother Sennah ti guarda a lungo, asciuga un bicchiere. “Aldric è partito ieri notte per Cairnmouth. Ha preso il cavallo grigio e non ha pagato il conto.”'
		),
		p2('Ovvio che non ha pagato il conto. [laughs]'),
		p4('Tancredi le chiede se ha detto quando torna.'),
		g(
			'“Non torna. Almeno non finché l’Ashen Ledger lo cerca.” Poi abbassa la voce: “Se volete sapere perché è scappato, chiedete al porto. Al Molo Vecchio.”'
		),
		p3('Ok, ma secondo voi Corvin Ashe è un vampiro? Perché io lo sospetto da tre sessioni.'),
		p2('È un banchiere, è peggio. [laughs]', 0.4),
		p1(
			'Aspetta, fammi capire, Cairnmouth è quella dove sono morti di fame durante il Sable Winter?'
		),
		g('Esatto, due giorni di costa. Quando il Sable Reach si è gelato.'),
		p4('Allora domani andiamo a Cairnmouth.'),
		p1('Domani. Prima il porto, dai.', 0.2),
		p2('Sì, prima il porto.'),
		g(
			'Uscite sotto la pioggia. Al Molo Vecchio c’è solo una lanterna accesa e una barca a due alberi ormeggiata storta: la riconoscete, è la Brackish Hand.'
		),
		p3('Lucilla vuole avvicinarsi senza farsi vedere. Posso tirare furtività?'),
		g('Tira. Con vantaggio, perché piove.'),
		dice,
		p3('Diciassette e... quattro. Diciassette più cinque, ventidue.'),
		g(
			'Nessuno ti vede. Sulla passerella c’è una donna con un mantello cerato, sta legando una barca a remi. Quando ti avvicini si gira lo stesso.'
		),
		p3('Come si gira lo stesso? Ho fatto ventidue!'),
		g(
			'[laughs] Ti ha sentita la cagnetta che ha ai piedi. La donna dice di chiamarsi Oriana Malvasia, fa la traghettatrice. Porta la gente da una riva all’altra quando i ponti sono chiusi.'
		),
		p1('Nives le mostra il biglietto di Aldric.'),
		g('Oriana lo legge e si fa seria. “Questo sigillo è l’Harbour Seal. Il sigillo del porto.”'),
		p4('Quindi l’ordine viene da Iselde Wrenn? La magistrata?'),
		g(
			'Oriana non risponde subito. “Dico solo che quel sigillo lo tiene lei, appeso al collo, e non lo presta.”'
		),
		p2('Ecco. Iselde. Lo sapevo.'),
		p1('Non lo sapevi, hai detto vampiro. [laughs]', 0.3),
		p2('Ho detto banchiere!', 0.5),
		p4(
			'Senti, ma per il regolamento, Tancredi può capire se quel sigillo è falso? Ho competenza in storia.'
		),
		g('Fammi una prova di Storia, classe difficoltà quindici.'),
		dice,
		p4('Undici. Niente, è vero per me.'),
		g(
			'Ti sembra autentico. Oriana vi offre un passaggio fino alla Scala dei Chiodi, sotto il molo, dove secondo lei l’Ashen Ledger nasconde i libri contabili.'
		),
		p3('La Scala dei Chiodi? Suona malissimo. Andiamo.'),
		p2('Quanto vuole per il passaggio?'),
		g('Due monete d’argento. Bastian, hai le monete?'),
		p2('Bastian non ha mai avuto una moneta in vita sua.'),
		p1('Pago io. Due d’argento a Oriana.'),
		{ sound: 'music', seconds: 30 },
		g(
			'Ok, pausa finita. Siete sulla Scala dei Chiodi, sotto il molo. C’è acqua fino alle caviglie e una porta di ferro aperta. Dentro trovate Sera Voss, la sergente della guardia, con una lanterna.'
		),
		p4('Sera! Che ci fai qui?'),
		g(
			'Sera Voss vi guarda e dice: “Hanno trovato Dagny Holt nella cisterna, stamattina. È morta.”'
		),
		p1('Cosa? Dagny Holt, quella che riscuoteva per il Ledger?'),
		g('Lei. Annegata, legata con un nodo che nessun incidente fa.'),
		p3('No, vabbè. Io le volevo bene. Mi minacciava con una gentilezza...'),
		p2('Scommetto che è stata Iselde.'),
		g('Questo non lo sapete.'),
		p2('Lo so, lo so, è una teoria.'),
		p4('Tancredi vuole vedere il corpo.'),
		g(
			'Sera dice che il corpo è già al posto di guardia, da Bryn Oswald. Domattina si potrà vedere.'
		),
		p1('Mentre Davide parla con Sera, io guardo in giro. Ci sono libri?'),
		g('Tira Percezione.'),
		dice,
		p1('Naturale venti! [laughs] Finalmente!'),
		p2('Ma dai!', 0.4),
		g(
			'Trovi un registro avvolto in tela cerata: è lo Smugglers’ Ledger, il registro dei contrabbandieri. Ci sono nomi di barche, date, e il nome di Ezio Conti accanto a ogni carico della Brackish Hand.'
		),
		p1('Ezio Conti, il contabile della Casa dei Mercanti. Quindi la Casa dei Mercanti è dentro.'),
		g('Il suo nome è scritto lì, sì.'),
		{
			who: 'P3',
			say: '[whispers] Master, di nascosto: mentre gli altri guardano il nome, Lucilla si infila il registro nella borsa. Non lo dico a nessuno.',
			whisper: true
		},
		g('[whispers] Va bene. È tuo. Loro non se ne accorgono.'),
		p4('Che vi siete detti?'),
		p3('Niente, regole. [laughs]'),
		p2('Io intanto guardo se arriva qualcuno.'),
		g(
			'Arriva eccome. Dalla scala scende Corvin Ashe in persona, con due uomini. Non sembra sorpreso di vedervi.'
		),
		p2('Bastian mette la mano sulla spada.'),
		g(
			'Corvin sorride. “Non serve. Siete nei guai con la guardia, e io posso farvi uscire di qui senza domande. Quaranta corone d’argento, da restituire entro la luna nuova.”'
		),
		p1('È un prestito? Con l’Ashen Ledger? No, no, no.'),
		p2('Accetto.'),
		p1('Marco!', 0.3),
		p2('Bastian accetta. Firmo.'),
		g(
			'Bastian firma. Da questo momento dovete all’Ashen Ledger quaranta corone d’argento, entro la luna nuova. Corvin si prende la nota e se ne va.'
		),
		p3('Quaranta corone. Abbiamo tipo tre monete.'),
		p4('Due, ne abbiamo. Una l’ha mangiata il cane di Oriana. [laughs]'),
		p1('Scusate, il gatto è sul tavolo. Scendi. Scendi dal tavolo, Pepe.'),
		g('[laughs] Va bene. Chiudiamo qui. La prossima volta giovedì quattordici, stessa ora.'),
		p4('Giovedì io posso. Porto io il dolce.'),
		p2('Ciao a tutti, vado a prendere il motorino.'),
		{ sound: 'silence', seconds: 20 },
		g(
			'Nota per me, ora che sono andati via. Oriana Malvasia lavora per la Concordia Sommersa, e ha portato il gruppo alla Scala dei Chiodi apposta perché Corvin li trovasse. I giocatori non lo sanno.',
			{ alone: true }
		),
		g(
			'Dagny Holt è stata uccisa dalla Concordia perché aveva visto il registro. Da decidere se Sera Voss sospetta di Oriana.',
			{ alone: true }
		)
	]
};

export const ENGLISH: Evening = {
	id: 'en',
	language: 'en',
	cast: {
		GM: 'the GM',
		P1: 'Emma, playing Tessaly, a scout',
		P2: 'Jake, playing Brannoc, a fighter',
		P3: 'Priya, playing Kestrel Moor, a rogue',
		P4: 'Tom, playing Oddo Fell, a cleric'
	},
	beats: [
		p2('Hang on, before we start, the food gets here at nine. I got the pad thai and two curries.'),
		p3('Two curries? [laughs] Who is the second curry for?'),
		p2('It is for the version of me that exists at eleven o’clock.', 0.3),
		p4('I have to leave by midnight, the sitter does not do overtime.'),
		g(
			'Fine. Session six. Where we were: you are at the Gilded Rat, in the Lantern Quarter, with Aldric Vane’s note still in your pocket and the Ashen Ledger aware of you.'
		),
		p1('I have the note, right? Tessaly took it.'),
		g('Yes, you have it. It is night, it is raining, and Mother Sennah is closing up the bar.'),
		p1('Tessaly walks up to her and asks where Aldric is. No dancing around it.'),
		g(
			'Mother Sennah looks at you for a long moment and dries a glass. “Aldric left for Cairnmouth last night. Took the grey horse and did not pay his tab.”'
		),
		p2('Of course he did not pay his tab. [laughs]'),
		p4('Oddo asks her if he said when he is coming back.'),
		g(
			'“He is not coming back. Not while the Ashen Ledger is looking for him.” Then she lowers her voice. “If you want to know why he ran, ask at the harbour. At the Old Wharf.”'
		),
		p3(
			'Okay, but do you think Corvin Ashe is a vampire? Because I have suspected it for three sessions.'
		),
		p2('He is a banker, which is worse. [laughs]', 0.4),
		p1('Wait, is Cairnmouth the one where people starved during the Sable Winter?'),
		g('That one, two days up the coast. When the Sable Reach froze over.'),
		p4('Then tomorrow we go to Cairnmouth.'),
		p1('Tomorrow. Harbour first, come on.', 0.2),
		p2('Yeah, harbour first.'),
		g(
			'You head out into the rain. At the Old Wharf there is one lantern lit and a two-masted boat moored crooked. You know it: it is the Brackish Hand.'
		),
		p3('Kestrel wants to get closer without being seen. Can I roll stealth?'),
		g('Roll it. With advantage, because of the rain.'),
		dice,
		p3('Seventeen and... four. Seventeen plus five, twenty-two.'),
		g(
			'Nobody sees you. There is a woman in a waxed cloak on the gangway, tying up a rowing boat. As you get close she turns around anyway.'
		),
		p3('What do you mean anyway? I rolled twenty-two!'),
		g(
			'[laughs] The little dog at her feet heard you. The woman says her name is Maud Kettering, she is a ferrywoman. She takes people across when the bridges are shut.'
		),
		p1('Tessaly shows her Aldric’s note.'),
		g(
			'Maud reads it and her face goes serious. “That seal is the Harbour Seal. The magistrate’s seal.”'
		),
		p4('So the order comes from Iselde Wrenn? The magistrate?'),
		g(
			'Maud does not answer straight away. “All I am saying is that she wears that seal around her neck, and she does not lend it.”'
		),
		p2('There it is. Iselde. I knew it.'),
		p1('You did not know it, you said vampire. [laughs]', 0.3),
		p2('I said banker!', 0.5),
		p4('Rules question: can Oddo tell if that seal is forged? I have History.'),
		g('Give me a History check, difficulty fifteen.'),
		dice,
		p4('Eleven. Nothing, it is real to me.'),
		g(
			'It looks genuine to you. Maud offers to row you to the Nail Stairs, under the wharf, where she says the Ashen Ledger hides its account books.'
		),
		p3('The Nail Stairs? That sounds terrible. Let us go.'),
		p2('How much for the ride?'),
		g('Two silver. Brannoc, do you have the coins?'),
		p2('Brannoc has never owned a coin in his life.'),
		p1('I will pay. Two silver to Maud.'),
		{ sound: 'music', seconds: 30 },
		g(
			'Okay, break is over. You are on the Nail Stairs under the wharf. Water up to your ankles and an iron door standing open. Inside you find Sera Voss, the watch sergeant, holding a lantern.'
		),
		p4('Sera! What are you doing here?'),
		g(
			'Sera Voss looks at you and says, “They found Dagny Holt in the cistern this morning. She is dead.”'
		),
		p1('What? Dagny Holt, the one who collected for the Ledger?'),
		g('Her. Drowned, tied with a knot no accident ties.'),
		p3('No, come on. I liked her. She threatened me so politely.'),
		p2('I bet it was Iselde.'),
		g('You do not know that.'),
		p2('I know, I know, it is a theory.'),
		p4('Oddo wants to see the body.'),
		g(
			'Sera says the body is already at the watch house, with Bryn Oswald. You can see it in the morning.'
		),
		p1('While Tom talks to Sera, I look around. Any books?'),
		g('Roll Perception.'),
		dice,
		p1('Natural twenty! [laughs] Finally!'),
		p2('Come on!', 0.4),
		g(
			'You find a ledger wrapped in oilcloth: it is the Smugglers’ Ledger. Boat names, dates, and the name Ezio Conti next to every cargo of the Brackish Hand.'
		),
		p1('Ezio Conti, the bookkeeper of the Merchant House. So the Merchant House is in on it.'),
		g('His name is written there, yes.'),
		{
			who: 'P3',
			say: '[whispers] GM, quietly: while the others look at the name, Kestrel slips the ledger into her bag. I am not telling anyone.',
			whisper: true
		},
		g('[whispers] Okay. It is yours. They do not notice.'),
		p4('What did you two say?'),
		p3('Nothing, rules stuff. [laughs]'),
		p2('Meanwhile I am checking whether anyone is coming.'),
		g(
			'Somebody is. Down the stairs comes Corvin Ashe himself, with two men. He does not look surprised to see you.'
		),
		p2('Brannoc puts his hand on his sword.'),
		g(
			'Corvin smiles. “No need. You are in trouble with the watch, and I can walk you out of here with no questions. Forty silver crowns, paid back by the new moon.”'
		),
		p1('Is that a loan? From the Ashen Ledger? No, no, no.'),
		p2('I accept.'),
		p1('Jake!', 0.3),
		p2('Brannoc accepts. I sign.'),
		g(
			'Brannoc signs. From now on you owe the Ashen Ledger forty silver crowns, due by the new moon. Corvin takes the paper and leaves.'
		),
		p3('Forty crowns. We have like three coins.'),
		p4('Two. Maud’s dog ate one. [laughs]'),
		p1('Sorry, the cat is on the table. Get down. Get off the table, Pickle.'),
		g('[laughs] Right. We stop here. Next time is Thursday the fourteenth, same hour.'),
		p4('I can do Thursday. I will bring dessert.'),
		p2('Bye all, I am off to get my bike.'),
		{ sound: 'silence', seconds: 20 },
		g(
			'Note to self now that they have gone. Maud Kettering works for the Drowned Concord, and she took the party to the Nail Stairs on purpose so that Corvin would find them. The players do not know.',
			{ alone: true }
		),
		g(
			'Dagny Holt was killed by the Concord because she had seen the ledger. Still to decide whether Sera Voss suspects Maud.',
			{ alone: true }
		)
	]
};

export const EVENINGS: readonly Evening[] = [ITALIAN, ENGLISH];
