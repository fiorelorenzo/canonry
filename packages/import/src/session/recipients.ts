/** LOR-1263: who a recording's sound and text are sent to: the models the engine calls. */
import { resolveModel, type ResolvedModel } from '@canonry/ai';
import type { Db } from '@canonry/db';

export interface Recipient {
	provider: string;
	model: string;
}

/** Who gets the sound, to write it out, and who gets the text, to read it. */
export interface Recipients {
	sound: Recipient;
	text: Recipient;
}

const recipient = ({ provider, modelId }: ResolvedModel): Recipient => ({
	provider,
	model: modelId.slice(modelId.indexOf('/') + 1)
});

export async function recipientsOf(db: Db): Promise<Recipients> {
	const [sound, text] = await Promise.all([
		resolveModel(db, 'transcription'),
		resolveModel(db, 'premium')
	]);
	return { sound: recipient(sound), text: recipient(text) };
}

/** What a yes is kept with: a yes to other recipients than today's is asked again. */
export const recipientsKey = ({ sound, text }: Recipients): string =>
	`${sound.provider}/${sound.model} ${text.provider}/${text.model}`;

export const currentRecipients = async (db: Db): Promise<string> =>
	recipientsKey(await recipientsOf(db));
