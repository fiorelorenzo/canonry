// SPEC.md §17. Two ideas, kept apart on purpose: a locale belongs to a person and is what the
// interface and the copilot's speech use; a content language belongs to an entry and is what
// the copilot writes in when its output lands inside that entry.
export {
	LOCALES,
	DEFAULT_LOCALE,
	LOCALE_NAMES,
	isLocale,
	toLocale,
	parseAcceptLanguage,
	negotiateLocale,
	type Locale
} from './locale.js';
export { contractArticles, withArticle } from './italian.js';
/** LOR-1972: an entry's own text, which every draft, plan and audit sends to a model at a flat
 * price. */
export const MAX_ENTRY_BODY_CHARS = 100_000;
// LOR-1232: an alias carries the language its text is in.
export {
	ALIAS_LANGUAGE_PATTERN,
	aliasKey,
	aliasLanguageOf,
	aliasTexts,
	entriesNamed,
	bareNameKey,
	withoutArticle,
	isArticle,
	isDeterminer,
	isNegation,
	isPronoun,
	mergeAliasTexts,
	nameKey,
	normalizeAliases,
	readAliases,
	untaggedAliases,
	type EntityAlias
} from './aliases.js';
export { guessLanguage, detectLanguage, canonLanguageFor, type LanguageGuess } from './detect.js';
// #346: which words in a locale carry no meaning of their own. Language data by
// definition, so it lives here for the same reason the relation catalogue below does, and
// it is data rather than a search: the tokenizer that compares it against canon belongs to
// whoever is searching.
export { functionWords, LOCALES_WITH_FUNCTION_WORDS } from './function-words.js';
// #197, and moved here in the same wave: the shipped relation catalogue's per-locale
// display strings are language data, and `apps/web`'s i18n bundle is imported by ordinary
// components that ship to the browser. It lived in `packages/copilot` for one afternoon and
// that dragged the copilot's whole server graph (the AI SDK, model routing, env secrets)
// into the client bundle through the barrel, which broke hydration on every page. This
// package has no dependencies at all, which is exactly why it is the right home.
// `normalizeRelationLabel` joined them in #669, for the same reason one layer along: rung 1
// (`packages/copilot`) and the vocabulary dedupe key (`packages/db`) both have to answer "are
// these two labels the same question", and they were answering it differently. `packages/db`
// cannot depend on `packages/copilot` and this package is what both already depend on.
export {
	RELATION_TYPE_CATALOGUE,
	wordPredicates,
	shippedRelationKey,
	relationTypeMatchCandidates,
	localizedRelationLabel,
	preferredRelationTypeByKey,
	normalizeRelationLabel,
	tieKey,
	opposesRelationType,
	isFunctionWordLabel,
	isLocationLabel,
	type RelationTypeCatalogueEntry,
	type RelationTypeIdentity
} from './relation-catalogue.js';
// #306, and moved here from `apps/web/src/lib/markdown-secrets.ts` in that issue: the one
// definition of what a `:::secret` / `:::gmnote` fence hides. It has to be readable both by
// a component that ships to the browser and by `@canonry/db`'s players query, which is the
// same argument the relation catalogue above makes, and a second fence parser next to the
// fact query is exactly the drift guardrail 6 cannot afford. See the module's own doc.
export {
	splitSecretBlocks,
	stripSecretsForPlayers,
	isPlayerVisibleSpan,
	splitFences,
	fenceWritten,
	withoutOpening,
	saysSomething,
	secretSpans,
	withoutSecretLines,
	type SecretBlockKind,
	type BodySegment,
	type SecretSegment,
	type SourceSegment,
	maskSecretBlocks,
	asSecretBlock,
	hiddenBlocks,
	OPEN_FENCE,
	CLOSE_FENCE,
	type MaskedBody
} from './secret-blocks.js';
export { hideGiven, openSecret, secretSentences, type SecretSentence } from './secret-out.js';
// #545: the mention-syntax counterpart to the fence definition above, needed by
// `packages/copilot`'s Ask (its AI-off answer quotes canon directly, no component in
// between) as well as by `apps/web` components. See the module's own doc for why it
// moved here rather than staying `apps/web`-only.
export {
	stripMentionSyntax,
	mentionNames,
	mentionKey,
	wholeMentions,
	resolveMentionName,
	type MentionTarget
} from './mentions.js';
// LOR-1319: the mentions of a deleted entry, kept as plain text or removed with their sentence.
export {
	mentionSentences,
	removeMentionSentences,
	unlinkMentions,
	type MentionMatch
} from './mention-removal.js';
// LOR-1601: a copy of only some of an entry's sentences.
export {
	composeRevealed,
	keptHeadings,
	keptSentences,
	revealParts,
	type RevealHeading,
	type RevealSentence
} from './partial.js';
// LOR-1979: what a draft takes from a secret stays in a secret.
export {
	hiddenSentences,
	inSecret,
	keepHidden,
	keepPlot,
	secretLines,
	saysBeyond,
	stillOpen,
	pointsAt,
	plotUnits,
	keepsAll,
	namedOnlyInSecret,
	openKept,
	openSentences,
	withSecret,
	type HiddenSentence,
	type Kept,
	type KeepInput,
	type KeptSentence,
	type NamedEntry
} from './kept.js';
export {
	locateVisibleSentence,
	newlyFenced,
	opensFenced,
	redactWithdrawn,
	spanWithdrawn,
	visibleSpans
} from './withdrawal.js';
// LOR-1311: the tokenizer, the sentence splitter and the overlap measures Ask, the audit and the
// read tools of `@canonry/tools` share, moved here from `packages/copilot`.
export {
	contentTokens,
	fenceSafeSentences,
	functionTokens,
	jaccard,
	isDelimiterRow,
	locateSpan,
	plainPassages,
	playersParagraphs,
	plainWords,
	type PlainPassage,
	quotedSentenceFromChunk,
	boundedMarks,
	SENTENCE_SPLIT_RE,
	sentenceKey,
	sentenceSpans,
	wholeTableSpans,
	sharedWithQuestion,
	splitIntoSentences,
	tableLines,
	tokenize,
	type SentenceSpan
} from './sentences.js';
export { kindLedName, SHIPPED_KIND_WORDS } from './kind-words.js';
// LOR-2090: the url a rules page is indexed and cited under.
export { RULES_PAGE_URL_PREFIX, rulesPageIdOfUrl, rulesPageUrl } from './rules-url.js';
export { isNotAName, wordsOfLongerNames, writtenRuns } from './common-nouns.js';
export {
	ADDRESS_ID_LENGTH,
	addressKey,
	playerAddress,
	slugifyEntityName
} from './player-address.js';
