/** The pages reached from an email link, and the pages that have nothing to show. */
import type { Locale } from '#lib/i18n.ts';

const en = {
	signUp: 'Create your account',
	home: 'Go to the home page',
	again: 'Subscribe again',
	confirmed: {
		title: 'Confirmed',
		text: 'Thanks. We will email you occasionally about what is new in Canonry.'
	},
	confirmFailed: {
		title: 'The link did not work',
		text: 'This confirmation link is not valid. That happens when the link is incomplete, or when the address was removed after that email went out.'
	},
	subscribed: {
		title: 'You are on the newsletter',
		text: 'Thanks. We will email you occasionally about what is new in Canonry, and about nothing else.'
	},
	subscribeFailed: {
		title: 'The link did not work',
		text: 'This link is not valid. It may belong to an address removed after the email went out.'
	},
	notFound: {
		title: 'Page not found',
		text: 'There is nothing at this address. It may have moved, or the link is wrong.'
	},
	failed: {
		title: 'Something went wrong',
		text: 'We could not show this page. Try again in a moment.'
	}
};

const it: typeof en = {
	signUp: 'Crea il tuo account',
	home: 'Vai alla pagina iniziale',
	again: 'Iscriviti di nuovo',
	confirmed: {
		title: 'Confermato',
		text: 'Grazie: ti scriveremo ogni tanto per le novità di Canonry.'
	},
	confirmFailed: {
		title: 'Il link non ha funzionato',
		text: 'Questo link di conferma non è valido. Succede se il link è incompleto, o se l’indirizzo è stato cancellato dopo quella email.'
	},
	subscribed: {
		title: 'Sei iscritto alla newsletter',
		text: 'Grazie: ti scriveremo ogni tanto per le novità di Canonry, e per nient’altro.'
	},
	subscribeFailed: {
		title: 'Il link non ha funzionato',
		text: 'Questo link non è valido. Potrebbe appartenere a un indirizzo cancellato dopo l’invio dell’email.'
	},
	notFound: {
		title: 'Pagina non trovata',
		text: 'Non c’è nulla a questo indirizzo. Potrebbe essere stato spostato, oppure il link è sbagliato.'
	},
	failed: {
		title: 'Qualcosa non ha funzionato',
		text: 'Non siamo riusciti a mostrare questa pagina. Riprova tra poco.'
	}
};

export const RESULTS: Record<Locale, typeof en> = { en, it };
