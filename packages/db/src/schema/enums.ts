import { pgEnum } from 'drizzle-orm/pg-core';

// A revision is either made by a human directly, or is AI-generated text a human
// explicitly accepted. There is no third path: nothing else ever creates a revision,
// which is guardrail 1 (SPEC.md §3.1) enforced at the schema level.
export const authorKindEnum = pgEnum('author_kind', ['human', 'ai_accepted']);
export type AuthorKind = (typeof authorKindEnum.enumValues)[number];

export const universeKindEnum = pgEnum('universe_kind', ['homebrew', 'derived']);
export type UniverseKind = (typeof universeKindEnum.enumValues)[number];

export const universeMemberRoleEnum = pgEnum('universe_member_role', ['owner', 'editor', 'viewer']);
export type UniverseMemberRole = (typeof universeMemberRoleEnum.enumValues)[number];

// Guardrail 6: a `revealable` entry still needs a `revelation` row (players' wiki, not
// built in this wave) to actually reach players. `gm_only` can never be revealed at all.
export const entityVisibilityEnum = pgEnum('entity_visibility', ['gm_only', 'revealable']);
export type EntityVisibility = (typeof entityVisibilityEnum.enumValues)[number];

export const relationCardinalityEnum = pgEnum('relation_cardinality', [
	'one_to_one',
	'one_to_many',
	'many_to_one',
	'many_to_many'
]);
export type RelationCardinality = (typeof relationCardinalityEnum.enumValues)[number];

// LOR-1231: what a predicate's object is. An `entity` predicate points at another entry
// (every relation type before this issue, and the default); a `literal` one holds a value
// (`status: dead`, `title: Queen of Valdris`) and so has a value type where the other has a
// range of kinds. A claim of an entity predicate has an entry as its object and a claim of a
// literal predicate has a value (`claim_check_trigger` refuses the other pairing).
export const predicateObjectKindEnum = pgEnum('predicate_object_kind', ['entity', 'literal']);
export type PredicateObjectKind = (typeof predicateObjectKindEnum.enumValues)[number];

export const predicateValueTypeEnum = pgEnum('predicate_value_type', ['text', 'number', 'boolean']);
export type PredicateValueType = (typeof predicateValueTypeEnum.enumValues)[number];

// Matches @canonry/ai's ModelPurpose union exactly (shared contract for this wave).
export const modelPurposeEnum = pgEnum('model_purpose', [
	'cheap',
	'premium',
	'multimodal',
	'embedding',
	'image',
	'rerank',
	// LOR-1792: reading imported documents, apart from the cheap work of a save.
	'import',
	// LOR-1321: writing out what was said at a played session.
	'transcription'
]);
export type ModelPurpose = (typeof modelPurposeEnum.enumValues)[number];

// SPEC.md §11.5 lists loremaster, propagate, warm and indexing. 'media' is the fifth and
// it is not in that list because §11.5 was written about text: a GM pressing Generate is
// none of the other four, and attributing an image to 'warm' would corrupt the warm hit
// rate of §14 with calls nobody pre-computed. 'import' is the sixth (issue #133): every
// model call an import job makes writes its own model_call row here, one per call rather
// than a job-level total, so "which playbook step is expensive" stays answerable - see
// packages/import/src/job-runner.ts's handleEvent. Priced at zero credits regardless of
// the row's real cost_eur: the user-facing charge for an import stays the flat
// operation_price('import.document') spend it already was, applied once per document, so
// writing these rows never charges twice - see spendCredits's modelCallId parameter for
// how the existing charge now points at one of them.
export const modelCallAgentEnum = pgEnum('model_call_agent', [
	'loremaster',
	'propagate',
	'warm',
	'indexing',
	'media',
	'import',
	// LOR-1321: a played session's transcription and recap.
	'session'
]);
export type ModelCallAgent = (typeof modelCallAgentEnum.enumValues)[number];

// SPEC.md §15, issue #113: what a priced operation is, for the admin panel's grouping
// and for the seeded catalogue - reading stays at zero, generation and import are what
// actually gets priced.
export const operationPriceKindEnum = pgEnum('operation_price_kind', [
	'generation',
	'reading',
	'import'
]);
export type OperationPriceKind = (typeof operationPriceKindEnum.enumValues)[number];

// SPEC.md §5: the four modes of the Loremaster all produce a proposal, so the trigger says
// which mode produced this one. 'import' is the fifth producer (SPEC.md §6), and it lands
// in the same accept flow on purpose: one shape, one instrumentation.
//
// 'ask' is the sixth (issue #256's two propose tools, issue #270): a GM asking the copilot
// in Ask to create or change an entry. It exists because nothing else in this list is true
// of it - the value is read, not decorative. `normalizeEvidence` keys the forced-open
// evidence popover off it, the proposals inbox and the plan header name it in their
// provenance line, and §14's accept rate is sliced by it, so borrowing 'table' (as this
// path did until #270) makes an Ask proposal indistinguishable from one a quick action
// fired mid-session and tells the GM about a mode they were never in.
//
// 'manual' is the seventh (LOR-1231): a GM writing a predicate on the relations page. It goes
// through the same proposal queue as the import's vocabulary questions so that vocabulary has
// one path to canon, and it is its own trigger for the reason 'ask' is: it is not a table
// quick action and not an import, and borrowing either would tell the GM about a mode they
// were never in. No model ran, so it carries no price and no credits line.
//
// 'tool' is the eighth (LOR-1313): a proposal filed by a propose tool of `@canonry/tools`
// (`propose_entry`, `propose_edit`, `propose_claim`), whoever called it. Who that was is not the
// trigger's to say, it is `proposal.origin` (the Loremaster, an assistant connected over MCP, a
// session or an import's own loop), so a call from an external assistant is not written down as
// "a question in Ask" and the accept rate can still be cut by either. The model that drafted the
// text ran in the caller, not in Canonry, so it carries no price and no credits line.
//
// 'rules' is the ninth (LOR-1306): a constraint flag the rule engine raised over claims, with no
// model anywhere (so no price and no credits), written by `refreshConstraintFlags` and by nothing
// else. It is a `flag` like the audit's and is dismissed the same way, but it is its own trigger
// because the two are measured apart (the dismiss rate of a rule against a model's) and because
// a rule's flag has no plan to belong to.
export const proposalTriggerEnum = pgEnum('proposal_trigger', [
	'save',
	'complete',
	'audit',
	'import',
	'table',
	'ask',
	'manual',
	'tool',
	'rules'
]);
export type ProposalTrigger = (typeof proposalTriggerEnum.enumValues)[number];

// SPEC.md §4.4 lists create, update, relation and draft_entity. 'flag' is the fifth and it
// is the odd one out on purpose: an audit flag (§5.2) is not a change waiting to be applied,
// it is a question about two statements that disagree, so it has no patch and there is
// nothing to write to canon. Giving it its own kind rather than storing it as an 'update'
// with an empty patch means the accept path can refuse it outright, and means the accept
// rate of §14 does not have to remember to filter by trigger to stay honest.
//
// Decision K1 and issue #190: 'relation_type_reuse', 'relation_type_widen' and
// 'relation_type_new' are the three non-'existing' outcomes of
// `@canonry/copilot`'s `resolveRelationType` (issue #189). A relation type is
// vocabulary for a whole world, a bigger act than one edge, so guardrail 1 puts a human
// on the write - these three kinds are that write's proposal, never the type itself
// appearing as a side effect of an import. Each carries its patch as one vocabulary
// question plus the relation(s) waiting on its answer (job-runner.ts's own comment on
// `materializeDocumentProposals` has the shape); accepting is the only path that ever
// creates or widens a `relation_type` row from an import, and it never writes a
// `relation` row directly either - it unblocks the waiting relation(s) into their own
// pending `relation`-kind proposals, so each still gets its own accept and the
// allowed_from/allowed_to check on that accept path (issue #191) is never bypassed.
//
// 'value_claim' (LOR-1313, decision B15's promise): a proposal to assert a claim whose object is
// a value (`statement`, a title, a status) and not an entry. `relation` has always meant "an edge
// between two entries" and stays that; this is the same act for the claim that has no second
// entry, so the accept path writes one claim either way and the evidence on the proposal is what
// the claim's source reads (guardrail 3). Its subject is `target_entity_id`, its predicate
// `relation_type_id`, its value and optional interval are in the patch.
export const proposalKindEnum = pgEnum('proposal_kind', [
	'create',
	'update',
	'relation',
	'draft_entity',
	'flag',
	'relation_type_reuse',
	'relation_type_widen',
	'relation_type_new',
	'value_claim'
]);
export type ProposalKind = (typeof proposalKindEnum.enumValues)[number];

// 'superseded' is for a proposal whose target changed underneath it before anyone decided:
// it is neither accepted nor rejected, and counting it as a rejection would poison the
// accept rate that SPEC.md §14 makes the deciding metric.
export const proposalOutcomeEnum = pgEnum('proposal_outcome', [
	'pending',
	'accepted',
	'rejected',
	'superseded'
]);
export type ProposalOutcome = (typeof proposalOutcomeEnum.enumValues)[number];

// A plan is planned, then ready for review, then spent once its diffs exist, or dismissed
// if the GM dropped everything in it.
export const proposalPlanStatusEnum = pgEnum('proposal_plan_status', [
	'planning',
	'ready',
	'spent',
	'dismissed'
]);
export type ProposalPlanStatus = (typeof proposalPlanStatusEnum.enumValues)[number];

// SPEC.md §4.3: "a oneshot, a campaign module, a long campaign, a short story or a novel".
export const workTypeEnum = pgEnum('work_type', [
	'oneshot',
	'module',
	'campaign',
	'story',
	'novel'
]);
export type WorkType = (typeof workTypeEnum.enumValues)[number];

export const workStatusEnum = pgEnum('work_status', [
	'planning',
	'running',
	'finished',
	'abandoned'
]);
export type WorkStatus = (typeof workStatusEnum.enumValues)[number];

// SPEC.md §4.3: "an ordered tree of work_node (act / chapter / scene / encounter)".
export const workNodeKindEnum = pgEnum('work_node_kind', ['act', 'chapter', 'scene', 'encounter']);
export type WorkNodeKind = (typeof workNodeKindEnum.enumValues)[number];

// What was revealed. An entry, or a claim: LOR-1233 folded `fact` and `relation` into `claim`, so
// what a player can learn that is finer than an entry is one kind of row now. Decision E5 still
// needs the finer grain: a party can learn that Aldric was dismissed without learning everything
// about him. Whether the claim reads as a fact (its object is a value) or as a relation (its
// object is an entry) is the claim's own predicate, not a second kind here.
export const revelationKindEnum = pgEnum('revelation_kind', ['entity', 'claim']);
export type RevelationKind = (typeof revelationKindEnum.enumValues)[number];

// LOR-1233, design "Claims": where a claim comes from, which is what guardrails 1 to 3 read.
//   gm        asserted by the GM in the interface (author_kind `human`).
//   proposal  an AI proposal the GM accepted, outside an import (Ask, propagation, a tool).
//   import    an AI proposal of an import job the GM accepted.
//   reading   the machine's reading of a sentence the GM wrote, anchored to its span
//             (`source_revision_id`, `span_start`, `span_end`). Guardrail 1's second exception.
//   session   read from a played session's transcript (LOR-1234: nothing writes it yet).
//   derived   a rule applied to other claims (LOR-1236): `rule` says which and `claim_premise` the
//             claims it stands on. Never AI-authored, never a revelation, never counted as
//             something the GM said.
// `session` is in the set so the card that fills it adds rows, not a type.
export const claimSourceKindEnum = pgEnum('claim_source_kind', [
	'gm',
	'proposal',
	'import',
	'reading',
	'session',
	'derived'
]);
export type ClaimSourceKind = (typeof claimSourceKindEnum.enumValues)[number];

// Design "Claims": `active` is canon as far as the GM's text goes; `superseded` was true and a
// later claim replaced it; `retracted` was read or asserted and withdrawn (a reading the GM
// rejected, an entry that was deleted). Every reader below filters on `active`.
export const claimStatusEnum = pgEnum('claim_status', ['active', 'superseded', 'retracted']);
export type ClaimStatus = (typeof claimStatusEnum.enumValues)[number];

// SPEC.md §4.5: "warm_artifact holds pre-computed material: brief, npc_draft,
// ambient_pack, portrait, context_pack".
export const warmArtifactKindEnum = pgEnum('warm_artifact_kind', [
	'brief',
	'npc_draft',
	'ambient_pack',
	'portrait',
	'context_pack'
]);
export type WarmArtifactKind = (typeof warmArtifactKindEnum.enumValues)[number];

// SPEC.md §9: one active image model per feature. 'variants' is the batch case, which is
// the only place the four-image model is used.
export const imageFeatureEnum = pgEnum('image_feature', ['portrait', 'variants', 'scene']);
export type ImageFeature = (typeof imageFeatureEnum.enumValues)[number];

export const mediaKindEnum = pgEnum('media_kind', ['image', 'audio']);
export type MediaKind = (typeof mediaKindEnum.enumValues)[number];

// SPEC.md §6.7 and §6.1: a job waits in the queue, runs, and then either finishes, stops
// at its ceiling with its proposals intact, is cancelled, or fails. 'stopped_at_ceiling' is
// its own state because it is resumable and a failure is not.
export const importJobStatusEnum = pgEnum('import_job_status', [
	'queued',
	'running',
	'finished',
	'stopped_at_ceiling',
	'cancelled',
	'failed'
]);
export type ImportJobStatus = (typeof importJobStatusEnum.enumValues)[number];

// SPEC.md §7: "data_source rows track type (wiki | pdf | text)".
export const dataSourceTypeEnum = pgEnum('data_source_type', ['wiki', 'pdf', 'text']);
export type DataSourceType = (typeof dataSourceTypeEnum.enumValues)[number];

// 'licence_review_pending' is deliberately a status rather than a boolean: SPEC.md §7 wants
// the review to happen before indexing, so an unreviewed source has to be unindexable by
// state rather than by convention.
export const dataSourceStatusEnum = pgEnum('data_source_status', [
	'licence_review_pending',
	'pending',
	'indexing',
	'indexed',
	'failed',
	'excluded'
]);
export type DataSourceStatus = (typeof dataSourceStatusEnum.enumValues)[number];

export const creditTransactionKindEnum = pgEnum('credit_transaction_kind', [
	'grant',
	'spend',
	'refund',
	'expiry'
]);
export type CreditTransactionKind = (typeof creditTransactionKindEnum.enumValues)[number];

// SPEC.md §17. Where `entity.language` came from, which the language itself cannot express:
// null with 'detected' means nobody has established a language yet and the next save may try
// again, while null with 'human' means the GM looked at it and said the entry is mixed or
// unknown, which must stick forever. A boolean flag would carry the same information and say
// less: this records provenance, so a future re-detection pass can safely revisit every
// 'detected' row and must never touch a 'human' one.
export const languageSourceEnum = pgEnum('language_source', ['detected', 'human']);
export type LanguageSource = (typeof languageSourceEnum.enumValues)[number];

// SPEC.md §5's five detail levels, matching @canonry/copilot's `AskDetailLevel` union
// exactly. Stored on a kept answer (issue #290) because the same question answered at
// '1_line' and at 'full' are two different answers, and a history that recorded only the
// text would make every short one look like a bad answer.
export const askDetailLevelEnum = pgEnum('ask_detail_level', [
	'1_line',
	'short',
	'normal',
	'detailed',
	'full'
]);
export type AskDetailLevel = (typeof askDetailLevelEnum.enumValues)[number];

// The two retrieval layers `runAsk` cites from, which store differently: own canon is an
// entity reference, an indexed page is a corpus reference plus the page's own title and
// URL. Kept as a column rather than derived from which foreign key is populated, because
// an own-canon citation whose entry was later deleted has a null entity id and still has
// to read as an own-canon citation.
export const keptAnswerSourceKindEnum = pgEnum('kept_answer_source_kind', ['own_canon', 'indexed']);
export type KeptAnswerSourceKind = (typeof keptAnswerSourceKindEnum.enumValues)[number];

// LOR-1315: how one `tools/call` over MCP ended, for `mcp_call`. `in_flight`: admitted and not
// finished, which is how a call counts against the rate limit while it runs (and what a row stays
// at if the process died under it). `ok`: the tool answered. `tool_error`: the tool refused or
// could not answer and said why (`error_code` carries which: `not_found`, `forbidden`,
// `invalid_input`, or `cancelled` when the client went away before it had its answer). `refused`: the endpoint did not let the call reach a tool (a universe or scope
// the assistant was not handed, or none named when several were). `error`: something threw that
// should not have. A call the rate limit turned away has no row at all.
export const mcpCallOutcomeEnum = pgEnum('mcp_call_outcome', [
	'in_flight',
	'ok',
	'tool_error',
	'refused',
	'error'
]);
export type McpCallOutcome = (typeof mcpCallOutcomeEnum.enumValues)[number];

// LOR-1263: where a recording's words come from: a device recording now, a whole sound file, one
// file per voice (a Craig zip), or a transcript somebody else's tool wrote.
export const recordingSourceEnum = pgEnum('recording_source', [
	'live',
	'audio',
	'tracks',
	'transcript'
]);
export type RecordingSource = (typeof recordingSourceEnum.enumValues)[number];

// LOR-1263: the states of a recording. `draft` and `awaiting_consent` come before any sound;
// `queued` to `in_review` are the server's work and the GM's; the sound is deleted on entering
// `naming_speakers`, `proposing`, `discarded`, `expired` or `deleted`, whichever comes first.
export const recordingStateEnum = pgEnum('recording_state', [
	'draft',
	'awaiting_consent',
	'recording',
	'paused',
	'interrupted',
	'finishing',
	'waiting_for_device',
	'queued',
	'transcribing',
	'naming_speakers',
	'proposing',
	'in_review',
	'done',
	'failed',
	'discarded',
	'expired',
	'deleted'
]);
export type RecordingState = (typeof recordingStateEnum.enumValues)[number];

export const recordingConsentHowEnum = pgEnum('recording_consent_how', [
	'own_device',
	'said_aloud',
	'gm_attests'
]);
export type RecordingConsentHow = (typeof recordingConsentHowEnum.enumValues)[number];

export const recordingWithdrawEnum = pgEnum('recording_withdraw', ['remove_lines', 'delete_all']);
export type RecordingWithdraw = (typeof recordingWithdrawEnum.enumValues)[number];
