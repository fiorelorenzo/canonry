/**
 * LOR-1972: a flat price buys a bounded input. Each is far above what a GM types, and every one
 * is checked on the server; the fields that can say so in advance carry it as `maxlength`.
 */
/** An entry already longer (an import carries a note as written) can still be saved as long as
 * it does not grow. */
export { MAX_ENTRY_BODY_CHARS } from '@canonry/lang';
export const MAX_QUESTION_CHARS = 8_000;
/** Where the GM was asking from: decoration on a question, so it is cut rather than refused. */
export const MAX_CONTEXT_CHARS = 300;
/** A name, an alias, a label. */
export const MAX_NAME_CHARS = 200;
/** An instruction to a generator, a voice or a style. */
export const MAX_INSTRUCTION_CHARS = 2_000;
/** What a picture is drawn from: `composePrompt` reads no further (LOR-2265). */
export const MAX_LOOK_CHARS = 600;
export const MAX_NOTE_CHARS = 10_000;
export const MAX_SEARCH_CHARS = 500;
