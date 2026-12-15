-- The baseline: the 58 migrations this project grew (0000 to 0057) squashed into the schema and
-- the seed rows they left behind, written once, from the end state (LOR-1224).
--
-- Every statement of the schema below is the end state of that chain, in the column order
-- the chain's ALTERs gave it, so a database built from this file and one built from the old
-- chain have the same `pg_dump --schema-only`. Indexes and foreign keys are created in the
-- order the chain created them, not alphabetically as pg_dump lists them: Postgres checks a
-- table's unique indexes in that order, so a row that breaks two of them names the first, and
-- callers have seen which one that is. The rows at the end are the catalogue and price tables
-- the old seed migrations inserted, after every later migration had updated or replaced them;
-- ids and timestamps are left to their defaults, as the old inserts did.
--
-- A database that recorded the old chain in drizzle.__drizzle_migrations cannot take this
-- file and has to be recreated (src/migrate.ts says so). The old files, and the comments
-- that explained each seed row, are in git history: the commit that added this file has them
-- in its parent, `git log --diff-filter=A --format=%H -- packages/db/migrations/0000_baseline.sql`.
-- The comments in the source that cite a migration by number (0011, 0025, 0044...) mean that chain.

CREATE TYPE public.ask_detail_level AS ENUM (
    '1_line',
    'short',
    'normal',
    'detailed',
    'full'
);
--> statement-breakpoint
CREATE TYPE public.author_kind AS ENUM (
    'human',
    'ai_accepted'
);
--> statement-breakpoint
CREATE TYPE public.canon_save_job_status AS ENUM (
    'pending',
    'claimed',
    'done',
    'failed'
);
--> statement-breakpoint
CREATE TYPE public.credit_transaction_kind AS ENUM (
    'grant',
    'spend',
    'refund',
    'expiry'
);
--> statement-breakpoint
CREATE TYPE public.data_source_status AS ENUM (
    'licence_review_pending',
    'pending',
    'indexing',
    'indexed',
    'failed',
    'excluded'
);
--> statement-breakpoint
CREATE TYPE public.data_source_type AS ENUM (
    'wiki',
    'pdf',
    'text'
);
--> statement-breakpoint
CREATE TYPE public.entity_type AS ENUM (
    'character',
    'place',
    'faction',
    'item',
    'event',
    'session'
);
--> statement-breakpoint
CREATE TYPE public.entity_visibility AS ENUM (
    'gm_only',
    'revealable'
);
--> statement-breakpoint
CREATE TYPE public.image_feature AS ENUM (
    'portrait',
    'variants',
    'scene'
);
--> statement-breakpoint
CREATE TYPE public.import_job_status AS ENUM (
    'queued',
    'running',
    'finished',
    'stopped_at_ceiling',
    'cancelled',
    'failed'
);
--> statement-breakpoint
CREATE TYPE public.kept_answer_source_kind AS ENUM (
    'own_canon',
    'indexed'
);
--> statement-breakpoint
CREATE TYPE public.language_source AS ENUM (
    'detected',
    'human'
);
--> statement-breakpoint
CREATE TYPE public.media_kind AS ENUM (
    'image',
    'audio'
);
--> statement-breakpoint
CREATE TYPE public.model_call_agent AS ENUM (
    'loremaster',
    'propagate',
    'warm',
    'indexing',
    'media',
    'import'
);
--> statement-breakpoint
CREATE TYPE public.model_purpose AS ENUM (
    'cheap',
    'premium',
    'multimodal',
    'embedding',
    'image'
);
--> statement-breakpoint
CREATE TYPE public.operation_price_kind AS ENUM (
    'generation',
    'reading',
    'import'
);
--> statement-breakpoint
CREATE TYPE public.proposal_kind AS ENUM (
    'create',
    'update',
    'relation',
    'draft_entity',
    'flag',
    'relation_type_reuse',
    'relation_type_widen',
    'relation_type_new'
);
--> statement-breakpoint
CREATE TYPE public.proposal_outcome AS ENUM (
    'pending',
    'accepted',
    'rejected',
    'superseded'
);
--> statement-breakpoint
CREATE TYPE public.proposal_plan_status AS ENUM (
    'planning',
    'ready',
    'spent',
    'dismissed'
);
--> statement-breakpoint
CREATE TYPE public.proposal_trigger AS ENUM (
    'save',
    'complete',
    'audit',
    'import',
    'table',
    'ask'
);
--> statement-breakpoint
CREATE TYPE public.relation_cardinality AS ENUM (
    'one_to_one',
    'one_to_many',
    'many_to_one',
    'many_to_many'
);
--> statement-breakpoint
CREATE TYPE public.revelation_kind AS ENUM (
    'entity',
    'fact',
    'relation'
);
--> statement-breakpoint
CREATE TYPE public.universe_index_backfill_status AS ENUM (
    'pending',
    'claimed',
    'done',
    'failed'
);
--> statement-breakpoint
CREATE TYPE public.universe_kind AS ENUM (
    'homebrew',
    'derived'
);
--> statement-breakpoint
CREATE TYPE public.universe_member_role AS ENUM (
    'owner',
    'editor',
    'viewer'
);
--> statement-breakpoint
CREATE TYPE public.warm_artifact_kind AS ENUM (
    'brief',
    'npc_draft',
    'ambient_pack',
    'portrait',
    'context_pack'
);
--> statement-breakpoint
CREATE TYPE public.work_node_kind AS ENUM (
    'act',
    'chapter',
    'scene',
    'encounter'
);
--> statement-breakpoint
CREATE TYPE public.work_status AS ENUM (
    'planning',
    'running',
    'finished',
    'abandoned'
);
--> statement-breakpoint
CREATE TYPE public.work_type AS ENUM (
    'oneshot',
    'module',
    'campaign',
    'story',
    'novel'
);
--> statement-breakpoint
CREATE FUNCTION public.relation_type_derive_key() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
	IF NEW.key IS NULL OR NEW.key = '' THEN
		NEW.key := trim(both '_' from regexp_replace(lower(trim(NEW.label)), '[^a-z0-9]+', '_', 'g'));
	END IF;
	RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION public.relation_type_label_owned_only() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
	IF NOT EXISTS (
		SELECT 1 FROM relation_type
		WHERE id = NEW.relation_type_id AND universe_id IS NOT NULL
	) THEN
		RAISE EXCEPTION 'relation_type_label: relation_type % is not a universe''s own type', NEW.relation_type_id;
	END IF;
	RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TABLE public.account (
    id text NOT NULL,
    user_id text NOT NULL,
    account_id text NOT NULL,
    provider_id text NOT NULL,
    access_token text,
    refresh_token text,
    id_token text,
    access_token_expires_at timestamp with time zone,
    refresh_token_expires_at timestamp with time zone,
    scope text,
    password text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE public.byo_key (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id text NOT NULL,
    provider text NOT NULL,
    ciphertext text NOT NULL,
    last_four text NOT NULL,
    active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    last_used_at timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE public.canon_save_job (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    universe_id uuid NOT NULL,
    entity_id uuid NOT NULL,
    entity_name text NOT NULL,
    user_id text NOT NULL,
    old_body text NOT NULL,
    new_body text NOT NULL,
    trigger_revision_id uuid,
    run_after timestamp with time zone DEFAULT now() NOT NULL,
    status public.canon_save_job_status DEFAULT 'pending'::public.canon_save_job_status NOT NULL,
    lease_holder text,
    lease_expires_at timestamp with time zone,
    attempt_count integer DEFAULT 0 NOT NULL,
    last_error text,
    propagation_outcome jsonb,
    audit_outcome jsonb,
    started_at timestamp with time zone,
    finished_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    locale text,
    index_outcome jsonb
);
--> statement-breakpoint
CREATE TABLE public.credit_transaction (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id text NOT NULL,
    universe_id uuid,
    kind public.credit_transaction_kind NOT NULL,
    credits numeric(12,4) NOT NULL,
    operation text,
    model_call_id uuid,
    idempotency_key text,
    note text DEFAULT ''::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE public.data_source (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    universe_id uuid,
    type public.data_source_type NOT NULL,
    name text NOT NULL,
    url text,
    config jsonb DEFAULT '{}'::jsonb NOT NULL,
    status public.data_source_status DEFAULT 'licence_review_pending'::public.data_source_status NOT NULL,
    licence text,
    licence_url text,
    licence_reviewed_at timestamp with time zone,
    licence_reviewed_by text,
    licence_notes text DEFAULT ''::text NOT NULL,
    attribution text DEFAULT ''::text NOT NULL,
    last_indexed_at timestamp with time zone,
    chunk_count integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    last_error text
);
--> statement-breakpoint
CREATE TABLE public.data_source_exclusion (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    data_source_id uuid,
    url_pattern text NOT NULL,
    reason text DEFAULT ''::text NOT NULL,
    requested_by text DEFAULT ''::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE public.entity (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    universe_id uuid NOT NULL,
    type public.entity_type NOT NULL,
    name text NOT NULL,
    slug text NOT NULL,
    aliases text[] DEFAULT '{}'::text[] NOT NULL,
    body text DEFAULT ''::text NOT NULL,
    visibility public.entity_visibility DEFAULT 'revealable'::public.entity_visibility NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    image_prompt_modifier text,
    language text,
    language_source public.language_source DEFAULT 'detected'::public.language_source NOT NULL,
    cover_asset_id uuid
);
--> statement-breakpoint
CREATE TABLE public.entity_source_ref (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    entity_id uuid NOT NULL,
    source_system text NOT NULL,
    external_id text,
    source_url text,
    content_hash text NOT NULL,
    missing_in_source boolean DEFAULT false NOT NULL,
    last_import_job_id uuid,
    last_seen_at timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE public.fact (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    universe_id uuid NOT NULL,
    entity_id uuid NOT NULL,
    statement text NOT NULL,
    source_revision_id uuid NOT NULL,
    span_start integer NOT NULL,
    span_end integer NOT NULL,
    author_kind public.author_kind NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT fact_span_valid CHECK ((span_end > span_start))
);
--> statement-breakpoint
CREATE TABLE public.image_model_config (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    feature public.image_feature NOT NULL,
    provider text DEFAULT 'replicate'::text NOT NULL,
    model_id text NOT NULL,
    active boolean DEFAULT true NOT NULL,
    params jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE public.image_style (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    universe_id uuid,
    name text NOT NULL,
    prompt_modifier text NOT NULL,
    notes text DEFAULT ''::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    slug text,
    description text,
    example_path text,
    sort_order integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE public.image_style_label (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    image_style_id uuid NOT NULL,
    locale text NOT NULL,
    name text NOT NULL,
    description text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE public.import_job (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    universe_id uuid NOT NULL,
    created_by text,
    source_type text NOT NULL,
    playbook text NOT NULL,
    playbook_version integer NOT NULL,
    artefact_path text NOT NULL,
    artefact_bytes integer DEFAULT 0 NOT NULL,
    artefact_sha256 text NOT NULL,
    document_count integer DEFAULT 0 NOT NULL,
    budget_credits numeric(12,4) DEFAULT 0 NOT NULL,
    spent_credits numeric(12,4) DEFAULT 0 NOT NULL,
    input_tokens integer DEFAULT 0 NOT NULL,
    output_tokens integer DEFAULT 0 NOT NULL,
    checkpoint jsonb DEFAULT '{}'::jsonb NOT NULL,
    status public.import_job_status DEFAULT 'queued'::public.import_job_status NOT NULL,
    outcome_note text DEFAULT ''::text NOT NULL,
    proposals_emitted integer DEFAULT 0 NOT NULL,
    started_at timestamp with time zone,
    finished_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE public.kept_answer (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    universe_id uuid NOT NULL,
    kept_by text NOT NULL,
    question text NOT NULL,
    answer text NOT NULL,
    detail_level public.ask_detail_level NOT NULL,
    locale text NOT NULL,
    asked_from_path text NOT NULL,
    provider text,
    model_id text,
    kept_at timestamp with time zone DEFAULT now() NOT NULL,
    conversation_id uuid DEFAULT gen_random_uuid() NOT NULL,
    truncated boolean,
    lost_proposals integer,
    CONSTRAINT kept_answer_answer_present CHECK ((length(btrim(answer)) > 0)),
    CONSTRAINT kept_answer_asked_from_path_relative CHECK (((asked_from_path ~~ '/%'::text) AND (asked_from_path !~~ '//%'::text))),
    CONSTRAINT kept_answer_loss_shape CHECK (((truncated IS NULL) = (lost_proposals IS NULL))),
    CONSTRAINT kept_answer_lost_proposals_non_negative CHECK (((lost_proposals IS NULL) OR (lost_proposals >= 0))),
    CONSTRAINT kept_answer_question_present CHECK ((length(btrim(question)) > 0))
);
--> statement-breakpoint
CREATE TABLE public.kept_answer_source (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    kept_answer_id uuid NOT NULL,
    rank integer NOT NULL,
    kind public.kept_answer_source_kind NOT NULL,
    entity_id uuid,
    data_source_id uuid,
    page_title text,
    url text,
    statement text NOT NULL,
    CONSTRAINT kept_answer_source_indexed_shape CHECK (((kind <> 'indexed'::public.kept_answer_source_kind) OR ((entity_id IS NULL) AND (page_title IS NOT NULL) AND (url IS NOT NULL)))),
    CONSTRAINT kept_answer_source_own_canon_shape CHECK (((kind <> 'own_canon'::public.kept_answer_source_kind) OR ((data_source_id IS NULL) AND (page_title IS NULL) AND (url IS NULL))))
);
--> statement-breakpoint
CREATE TABLE public.media_asset (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    universe_id uuid NOT NULL,
    entity_id uuid,
    kind public.media_kind NOT NULL,
    path text NOT NULL,
    mime_type text NOT NULL,
    bytes integer DEFAULT 0 NOT NULL,
    prompt text,
    provider text,
    model_id text,
    generated boolean DEFAULT false NOT NULL,
    gm_only boolean DEFAULT false CONSTRAINT media_asset_published_to_players_not_null NOT NULL,
    similarity_key text,
    credits numeric(12,4) DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE public.model_call (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id text,
    universe_id uuid,
    agent public.model_call_agent NOT NULL,
    operation text NOT NULL,
    provider text NOT NULL,
    model_id text NOT NULL,
    input_tokens integer DEFAULT 0 NOT NULL,
    output_tokens integer DEFAULT 0 NOT NULL,
    embedding_tokens integer DEFAULT 0 NOT NULL,
    credits numeric(12,4) DEFAULT 0 NOT NULL,
    cost_eur numeric(14,10) DEFAULT 0 NOT NULL,
    latency_ms integer NOT NULL,
    request_id text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    provider_credits integer
);
--> statement-breakpoint
CREATE TABLE public.model_config (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    purpose public.model_purpose NOT NULL,
    provider text NOT NULL,
    model_id text NOT NULL,
    active boolean DEFAULT true NOT NULL,
    params jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE public.narration_style (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    universe_id uuid,
    slug text,
    name text NOT NULL,
    description text,
    prompt_clause text NOT NULL,
    example_sentence text,
    sort_order integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE public.narration_style_label (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    narration_style_id uuid NOT NULL,
    locale text NOT NULL,
    name text NOT NULL,
    description text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    example_sentence text
);
--> statement-breakpoint
CREATE TABLE public.operation_price (
    operation text NOT NULL,
    label text NOT NULL,
    credits numeric(12,4) DEFAULT 0 NOT NULL,
    kind public.operation_price_kind NOT NULL,
    notes text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_by text,
    CONSTRAINT operation_price_credits_non_negative CHECK ((credits >= (0)::numeric))
);
--> statement-breakpoint
CREATE TABLE public.operation_price_change (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    operation text NOT NULL,
    old_credits numeric(12,4) NOT NULL,
    new_credits numeric(12,4) NOT NULL,
    changed_by text,
    changed_at timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE public.proposal (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    universe_id uuid NOT NULL,
    plan_id uuid,
    trigger public.proposal_trigger NOT NULL,
    kind public.proposal_kind NOT NULL,
    target_entity_id uuid,
    relation_type_id uuid,
    related_entity_id uuid,
    patch jsonb NOT NULL,
    rationale text DEFAULT ''::text NOT NULL,
    evidence jsonb DEFAULT '{}'::jsonb NOT NULL,
    rank integer DEFAULT 0 NOT NULL,
    provider text,
    model_id text,
    credits numeric(12,4) DEFAULT 0 NOT NULL,
    outcome public.proposal_outcome DEFAULT 'pending'::public.proposal_outcome NOT NULL,
    reject_reason text,
    decided_at timestamp with time zone,
    decided_by text,
    applied_revision_id uuid,
    author_kind public.author_kind DEFAULT 'ai_accepted'::public.author_kind NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    locale text,
    target_entity_proposal_id uuid,
    related_entity_proposal_id uuid
);
--> statement-breakpoint
CREATE TABLE public.proposal_plan (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    universe_id uuid NOT NULL,
    trigger public.proposal_trigger NOT NULL,
    trigger_entity_id uuid,
    trigger_revision_id uuid,
    summary text DEFAULT ''::text NOT NULL,
    status public.proposal_plan_status DEFAULT 'planning'::public.proposal_plan_status NOT NULL,
    estimated_credits numeric(12,4) DEFAULT 0 NOT NULL,
    candidate_cap integer DEFAULT 10,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    import_job_id uuid
);
--> statement-breakpoint
CREATE TABLE public.relation (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    universe_id uuid NOT NULL,
    relation_type_id uuid NOT NULL,
    from_entity_id uuid NOT NULL,
    to_entity_id uuid NOT NULL,
    author_kind public.author_kind NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT relation_from_ne_to CHECK ((from_entity_id <> to_entity_id))
);
--> statement-breakpoint
CREATE TABLE public.relation_type (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    universe_id uuid,
    label text NOT NULL,
    inverse_label text NOT NULL,
    cardinality public.relation_cardinality NOT NULL,
    allowed_from public.entity_type[] NOT NULL,
    allowed_to public.entity_type[] NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    key text DEFAULT ''::text NOT NULL
);
--> statement-breakpoint
CREATE TABLE public.relation_type_label (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    relation_type_id uuid NOT NULL,
    locale text NOT NULL,
    label text NOT NULL,
    inverse_label text NOT NULL,
    author_kind public.author_kind NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE public.revelation (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    universe_id uuid NOT NULL,
    kind public.revelation_kind NOT NULL,
    entity_id uuid,
    fact_id uuid,
    relation_id uuid,
    session_entity_id uuid,
    confirmed_at timestamp with time zone,
    confirmed_by text,
    note text DEFAULT ''::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE public.revision (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    universe_id uuid NOT NULL,
    entity_id uuid NOT NULL,
    parent_revision_id uuid,
    author_kind public.author_kind NOT NULL,
    author_user_id text,
    proposal_id uuid,
    name text NOT NULL,
    aliases text[] DEFAULT '{}'::text[] NOT NULL,
    body text DEFAULT ''::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE public.session (
    id text NOT NULL,
    user_id text NOT NULL,
    token text NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    ip_address text,
    user_agent text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE public.session_context (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    universe_id uuid NOT NULL,
    place_entity_id uuid,
    session_entity_id uuid,
    moment text DEFAULT ''::text NOT NULL,
    situation text DEFAULT ''::text NOT NULL,
    started_at timestamp with time zone DEFAULT now() NOT NULL,
    ended_at timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE public.supersede (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    universe_id uuid NOT NULL,
    entity_id uuid NOT NULL,
    data_source_id uuid NOT NULL,
    source_url text NOT NULL,
    note text DEFAULT ''::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE public.universe (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    owner_user_id text NOT NULL,
    name text NOT NULL,
    slug text NOT NULL,
    kind public.universe_kind NOT NULL,
    base_universe_id uuid,
    image_style_id uuid,
    ai_enabled boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    propagation_cap integer,
    narration_style_id uuid,
    CONSTRAINT universe_derived_has_base CHECK ((((kind = 'derived'::public.universe_kind) AND (base_universe_id IS NOT NULL)) OR ((kind = 'homebrew'::public.universe_kind) AND (base_universe_id IS NULL)))),
    CONSTRAINT universe_propagation_cap_positive CHECK (((propagation_cap IS NULL) OR (propagation_cap > 0)))
);
--> statement-breakpoint
CREATE TABLE public.universe_index_backfill (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    universe_id uuid NOT NULL,
    reason text NOT NULL,
    status public.universe_index_backfill_status DEFAULT 'pending'::public.universe_index_backfill_status NOT NULL,
    requested_at timestamp with time zone DEFAULT now() NOT NULL,
    run_after timestamp with time zone DEFAULT now() NOT NULL,
    lease_holder text,
    lease_expires_at timestamp with time zone,
    attempt_count integer DEFAULT 0 NOT NULL,
    last_error text,
    entities_total integer,
    entities_missing integer,
    entities_scheduled integer DEFAULT 0 NOT NULL,
    started_at timestamp with time zone,
    finished_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE public.universe_member (
    universe_id uuid NOT NULL,
    user_id text NOT NULL,
    role public.universe_member_role NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE public."user" (
    id text NOT NULL,
    name text NOT NULL,
    email text NOT NULL,
    email_verified boolean DEFAULT false NOT NULL,
    image text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    locale text,
    handle text,
    CONSTRAINT user_handle_format CHECK (((handle IS NULL) OR ((lower(handle) ~ '^[a-z0-9]+(-[a-z0-9]+)*$'::text) AND ((char_length(handle) >= 2) AND (char_length(handle) <= 30))))),
    CONSTRAINT user_handle_not_reserved CHECK (((handle IS NULL) OR (lower(handle) <> ALL (ARRAY['new'::text, 'settings'::text, 'me'::text, 'admin'::text, 'api'::text, 'login'::text, 'signup'::text, 'signin'::text, 'logout'::text, 'about'::text, 'help'::text, 'support'::text, 'privacy'::text, 'terms'::text, 'pricing'::text, 'docs'::text, 'blog'::text, 'u'::text, 'w'::text, 'dev'::text, 'static'::text, 'assets'::text]))))
);
--> statement-breakpoint
CREATE TABLE public.user_billing (
    user_id text NOT NULL,
    subscription_credits numeric(12,4) DEFAULT 0 NOT NULL,
    purchased_credits numeric(12,4) DEFAULT 0 NOT NULL,
    warm_budget_credits numeric(12,4) DEFAULT 0 NOT NULL,
    warm_budget_spent numeric(12,4) DEFAULT 0 NOT NULL,
    period_start timestamp with time zone DEFAULT now() NOT NULL,
    period_end timestamp with time zone,
    plan text DEFAULT 'free'::text NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    import_jobs_quota integer,
    import_documents_quota integer
);
--> statement-breakpoint
CREATE TABLE public.verification (
    id text NOT NULL,
    identifier text NOT NULL,
    value text NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE public.warm_artifact (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    universe_id uuid NOT NULL,
    kind public.warm_artifact_kind NOT NULL,
    subject_entity_id uuid,
    payload jsonb NOT NULL,
    fingerprint text NOT NULL,
    stale boolean DEFAULT false NOT NULL,
    credits numeric(12,4) DEFAULT 0 NOT NULL,
    consumed_count integer DEFAULT 0 NOT NULL,
    last_consumed_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE public.work (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    universe_id uuid NOT NULL,
    type public.work_type NOT NULL,
    status public.work_status DEFAULT 'planning'::public.work_status NOT NULL,
    name text NOT NULL,
    slug text NOT NULL,
    summary text DEFAULT ''::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE public.work_node (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    work_id uuid NOT NULL,
    parent_id uuid,
    kind public.work_node_kind NOT NULL,
    title text NOT NULL,
    body text DEFAULT ''::text NOT NULL,
    "position" integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE public.work_node_entity (
    node_id uuid NOT NULL,
    entity_id uuid NOT NULL,
    note text DEFAULT ''::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE ONLY public.universe
    ADD CONSTRAINT universe_pkey PRIMARY KEY (id);
--> statement-breakpoint
ALTER TABLE ONLY public.universe_member
    ADD CONSTRAINT universe_member_universe_id_user_id_pk PRIMARY KEY (universe_id, user_id);
--> statement-breakpoint
ALTER TABLE ONLY public.entity
    ADD CONSTRAINT entity_pkey PRIMARY KEY (id);
--> statement-breakpoint
ALTER TABLE ONLY public.relation
    ADD CONSTRAINT relation_pkey PRIMARY KEY (id);
--> statement-breakpoint
ALTER TABLE ONLY public.relation_type
    ADD CONSTRAINT relation_type_pkey PRIMARY KEY (id);
--> statement-breakpoint
ALTER TABLE ONLY public.revision
    ADD CONSTRAINT revision_pkey PRIMARY KEY (id);
--> statement-breakpoint
ALTER TABLE ONLY public.fact
    ADD CONSTRAINT fact_pkey PRIMARY KEY (id);
--> statement-breakpoint
ALTER TABLE ONLY public.model_call
    ADD CONSTRAINT model_call_pkey PRIMARY KEY (id);
--> statement-breakpoint
ALTER TABLE ONLY public.model_config
    ADD CONSTRAINT model_config_pkey PRIMARY KEY (id);
--> statement-breakpoint
ALTER TABLE ONLY public.universe
    ADD CONSTRAINT universe_base_universe_id_universe_id_fk FOREIGN KEY (base_universe_id) REFERENCES public.universe(id);
--> statement-breakpoint
ALTER TABLE ONLY public.universe_member
    ADD CONSTRAINT universe_member_universe_id_universe_id_fk FOREIGN KEY (universe_id) REFERENCES public.universe(id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE ONLY public.entity
    ADD CONSTRAINT entity_universe_id_universe_id_fk FOREIGN KEY (universe_id) REFERENCES public.universe(id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE ONLY public.relation
    ADD CONSTRAINT relation_universe_id_universe_id_fk FOREIGN KEY (universe_id) REFERENCES public.universe(id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE ONLY public.relation
    ADD CONSTRAINT relation_relation_type_id_relation_type_id_fk FOREIGN KEY (relation_type_id) REFERENCES public.relation_type(id);
--> statement-breakpoint
ALTER TABLE ONLY public.relation
    ADD CONSTRAINT relation_from_entity_id_entity_id_fk FOREIGN KEY (from_entity_id) REFERENCES public.entity(id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE ONLY public.relation
    ADD CONSTRAINT relation_to_entity_id_entity_id_fk FOREIGN KEY (to_entity_id) REFERENCES public.entity(id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE ONLY public.relation_type
    ADD CONSTRAINT relation_type_universe_id_universe_id_fk FOREIGN KEY (universe_id) REFERENCES public.universe(id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE ONLY public.revision
    ADD CONSTRAINT revision_universe_id_universe_id_fk FOREIGN KEY (universe_id) REFERENCES public.universe(id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE ONLY public.revision
    ADD CONSTRAINT revision_entity_id_entity_id_fk FOREIGN KEY (entity_id) REFERENCES public.entity(id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE ONLY public.revision
    ADD CONSTRAINT revision_parent_revision_id_revision_id_fk FOREIGN KEY (parent_revision_id) REFERENCES public.revision(id);
--> statement-breakpoint
ALTER TABLE ONLY public.fact
    ADD CONSTRAINT fact_universe_id_universe_id_fk FOREIGN KEY (universe_id) REFERENCES public.universe(id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE ONLY public.fact
    ADD CONSTRAINT fact_entity_id_entity_id_fk FOREIGN KEY (entity_id) REFERENCES public.entity(id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE ONLY public.fact
    ADD CONSTRAINT fact_source_revision_id_revision_id_fk FOREIGN KEY (source_revision_id) REFERENCES public.revision(id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE ONLY public.model_call
    ADD CONSTRAINT model_call_universe_id_universe_id_fk FOREIGN KEY (universe_id) REFERENCES public.universe(id) ON DELETE SET NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX entity_universe_slug_key ON public.entity USING btree (universe_id, slug);
--> statement-breakpoint
CREATE INDEX entity_aliases_gin_idx ON public.entity USING gin (aliases);
--> statement-breakpoint
CREATE UNIQUE INDEX relation_type_from_to_key ON public.relation USING btree (relation_type_id, from_entity_id, to_entity_id);
--> statement-breakpoint
CREATE INDEX model_call_universe_created_idx ON public.model_call USING btree (universe_id, created_at);
--> statement-breakpoint
CREATE INDEX model_call_user_created_idx ON public.model_call USING btree (user_id, created_at);
--> statement-breakpoint
CREATE UNIQUE INDEX model_config_active_purpose_key ON public.model_config USING btree (purpose) WHERE (active = true);
--> statement-breakpoint
ALTER TABLE ONLY public.relation_type
    ADD CONSTRAINT relation_type_universe_label_key UNIQUE NULLS NOT DISTINCT (universe_id, label);
--> statement-breakpoint
ALTER TABLE ONLY public.operation_price
    ADD CONSTRAINT operation_price_pkey PRIMARY KEY (operation);
--> statement-breakpoint
ALTER TABLE ONLY public.operation_price_change
    ADD CONSTRAINT operation_price_change_pkey PRIMARY KEY (id);
--> statement-breakpoint
ALTER TABLE ONLY public.operation_price_change
    ADD CONSTRAINT operation_price_change_operation_operation_price_operation_fk FOREIGN KEY (operation) REFERENCES public.operation_price(operation);
--> statement-breakpoint
CREATE INDEX operation_price_change_operation_changed_idx ON public.operation_price_change USING btree (operation, changed_at);
--> statement-breakpoint
ALTER TABLE ONLY public.account
    ADD CONSTRAINT account_pkey PRIMARY KEY (id);
--> statement-breakpoint
ALTER TABLE ONLY public.session
    ADD CONSTRAINT session_pkey PRIMARY KEY (id);
--> statement-breakpoint
ALTER TABLE ONLY public."user"
    ADD CONSTRAINT user_pkey PRIMARY KEY (id);
--> statement-breakpoint
ALTER TABLE ONLY public."user"
    ADD CONSTRAINT user_email_unique UNIQUE (email);
--> statement-breakpoint
ALTER TABLE ONLY public.verification
    ADD CONSTRAINT verification_pkey PRIMARY KEY (id);
--> statement-breakpoint
ALTER TABLE ONLY public.proposal
    ADD CONSTRAINT proposal_pkey PRIMARY KEY (id);
--> statement-breakpoint
ALTER TABLE ONLY public.proposal_plan
    ADD CONSTRAINT proposal_plan_pkey PRIMARY KEY (id);
--> statement-breakpoint
ALTER TABLE ONLY public.work
    ADD CONSTRAINT work_pkey PRIMARY KEY (id);
--> statement-breakpoint
ALTER TABLE ONLY public.work_node
    ADD CONSTRAINT work_node_pkey PRIMARY KEY (id);
--> statement-breakpoint
ALTER TABLE ONLY public.work_node_entity
    ADD CONSTRAINT work_node_entity_node_id_entity_id_pk PRIMARY KEY (node_id, entity_id);
--> statement-breakpoint
ALTER TABLE ONLY public.revelation
    ADD CONSTRAINT revelation_pkey PRIMARY KEY (id);
--> statement-breakpoint
ALTER TABLE ONLY public.session_context
    ADD CONSTRAINT session_context_pkey PRIMARY KEY (id);
--> statement-breakpoint
ALTER TABLE ONLY public.warm_artifact
    ADD CONSTRAINT warm_artifact_pkey PRIMARY KEY (id);
--> statement-breakpoint
ALTER TABLE ONLY public.image_model_config
    ADD CONSTRAINT image_model_config_pkey PRIMARY KEY (id);
--> statement-breakpoint
ALTER TABLE ONLY public.image_style
    ADD CONSTRAINT image_style_pkey PRIMARY KEY (id);
--> statement-breakpoint
ALTER TABLE ONLY public.media_asset
    ADD CONSTRAINT media_asset_pkey PRIMARY KEY (id);
--> statement-breakpoint
ALTER TABLE ONLY public.data_source
    ADD CONSTRAINT data_source_pkey PRIMARY KEY (id);
--> statement-breakpoint
ALTER TABLE ONLY public.data_source_exclusion
    ADD CONSTRAINT data_source_exclusion_pkey PRIMARY KEY (id);
--> statement-breakpoint
ALTER TABLE ONLY public.entity_source_ref
    ADD CONSTRAINT entity_source_ref_pkey PRIMARY KEY (id);
--> statement-breakpoint
ALTER TABLE ONLY public.import_job
    ADD CONSTRAINT import_job_pkey PRIMARY KEY (id);
--> statement-breakpoint
ALTER TABLE ONLY public.supersede
    ADD CONSTRAINT supersede_pkey PRIMARY KEY (id);
--> statement-breakpoint
ALTER TABLE ONLY public.byo_key
    ADD CONSTRAINT byo_key_pkey PRIMARY KEY (id);
--> statement-breakpoint
ALTER TABLE ONLY public.credit_transaction
    ADD CONSTRAINT credit_transaction_pkey PRIMARY KEY (id);
--> statement-breakpoint
ALTER TABLE ONLY public.user_billing
    ADD CONSTRAINT user_billing_pkey PRIMARY KEY (user_id);
--> statement-breakpoint
ALTER TABLE ONLY public.account
    ADD CONSTRAINT account_user_id_user_id_fk FOREIGN KEY (user_id) REFERENCES public."user"(id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE ONLY public.session
    ADD CONSTRAINT session_user_id_user_id_fk FOREIGN KEY (user_id) REFERENCES public."user"(id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE ONLY public.proposal
    ADD CONSTRAINT proposal_universe_id_universe_id_fk FOREIGN KEY (universe_id) REFERENCES public.universe(id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE ONLY public.proposal
    ADD CONSTRAINT proposal_plan_id_proposal_plan_id_fk FOREIGN KEY (plan_id) REFERENCES public.proposal_plan(id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE ONLY public.proposal
    ADD CONSTRAINT proposal_target_entity_id_entity_id_fk FOREIGN KEY (target_entity_id) REFERENCES public.entity(id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE ONLY public.proposal
    ADD CONSTRAINT proposal_relation_type_id_relation_type_id_fk FOREIGN KEY (relation_type_id) REFERENCES public.relation_type(id) ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE ONLY public.proposal
    ADD CONSTRAINT proposal_related_entity_id_entity_id_fk FOREIGN KEY (related_entity_id) REFERENCES public.entity(id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE ONLY public.proposal
    ADD CONSTRAINT proposal_decided_by_user_id_fk FOREIGN KEY (decided_by) REFERENCES public."user"(id) ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE ONLY public.proposal
    ADD CONSTRAINT proposal_applied_revision_id_revision_id_fk FOREIGN KEY (applied_revision_id) REFERENCES public.revision(id) ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE ONLY public.proposal_plan
    ADD CONSTRAINT proposal_plan_universe_id_universe_id_fk FOREIGN KEY (universe_id) REFERENCES public.universe(id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE ONLY public.proposal_plan
    ADD CONSTRAINT proposal_plan_trigger_entity_id_entity_id_fk FOREIGN KEY (trigger_entity_id) REFERENCES public.entity(id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE ONLY public.proposal_plan
    ADD CONSTRAINT proposal_plan_trigger_revision_id_revision_id_fk FOREIGN KEY (trigger_revision_id) REFERENCES public.revision(id) ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE ONLY public.work
    ADD CONSTRAINT work_universe_id_universe_id_fk FOREIGN KEY (universe_id) REFERENCES public.universe(id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE ONLY public.work_node
    ADD CONSTRAINT work_node_work_id_work_id_fk FOREIGN KEY (work_id) REFERENCES public.work(id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE ONLY public.work_node_entity
    ADD CONSTRAINT work_node_entity_node_id_work_node_id_fk FOREIGN KEY (node_id) REFERENCES public.work_node(id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE ONLY public.work_node_entity
    ADD CONSTRAINT work_node_entity_entity_id_entity_id_fk FOREIGN KEY (entity_id) REFERENCES public.entity(id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE ONLY public.revelation
    ADD CONSTRAINT revelation_universe_id_universe_id_fk FOREIGN KEY (universe_id) REFERENCES public.universe(id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE ONLY public.revelation
    ADD CONSTRAINT revelation_entity_id_entity_id_fk FOREIGN KEY (entity_id) REFERENCES public.entity(id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE ONLY public.revelation
    ADD CONSTRAINT revelation_fact_id_fact_id_fk FOREIGN KEY (fact_id) REFERENCES public.fact(id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE ONLY public.revelation
    ADD CONSTRAINT revelation_relation_id_relation_id_fk FOREIGN KEY (relation_id) REFERENCES public.relation(id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE ONLY public.revelation
    ADD CONSTRAINT revelation_session_entity_id_entity_id_fk FOREIGN KEY (session_entity_id) REFERENCES public.entity(id) ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE ONLY public.revelation
    ADD CONSTRAINT revelation_confirmed_by_user_id_fk FOREIGN KEY (confirmed_by) REFERENCES public."user"(id) ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE ONLY public.session_context
    ADD CONSTRAINT session_context_universe_id_universe_id_fk FOREIGN KEY (universe_id) REFERENCES public.universe(id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE ONLY public.session_context
    ADD CONSTRAINT session_context_place_entity_id_entity_id_fk FOREIGN KEY (place_entity_id) REFERENCES public.entity(id) ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE ONLY public.session_context
    ADD CONSTRAINT session_context_session_entity_id_entity_id_fk FOREIGN KEY (session_entity_id) REFERENCES public.entity(id) ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE ONLY public.warm_artifact
    ADD CONSTRAINT warm_artifact_universe_id_universe_id_fk FOREIGN KEY (universe_id) REFERENCES public.universe(id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE ONLY public.warm_artifact
    ADD CONSTRAINT warm_artifact_subject_entity_id_entity_id_fk FOREIGN KEY (subject_entity_id) REFERENCES public.entity(id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE ONLY public.image_style
    ADD CONSTRAINT image_style_universe_id_universe_id_fk FOREIGN KEY (universe_id) REFERENCES public.universe(id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE ONLY public.media_asset
    ADD CONSTRAINT media_asset_universe_id_universe_id_fk FOREIGN KEY (universe_id) REFERENCES public.universe(id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE ONLY public.media_asset
    ADD CONSTRAINT media_asset_entity_id_entity_id_fk FOREIGN KEY (entity_id) REFERENCES public.entity(id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE ONLY public.data_source
    ADD CONSTRAINT data_source_universe_id_universe_id_fk FOREIGN KEY (universe_id) REFERENCES public.universe(id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE ONLY public.data_source
    ADD CONSTRAINT data_source_licence_reviewed_by_user_id_fk FOREIGN KEY (licence_reviewed_by) REFERENCES public."user"(id) ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE ONLY public.data_source_exclusion
    ADD CONSTRAINT data_source_exclusion_data_source_id_data_source_id_fk FOREIGN KEY (data_source_id) REFERENCES public.data_source(id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE ONLY public.entity_source_ref
    ADD CONSTRAINT entity_source_ref_entity_id_entity_id_fk FOREIGN KEY (entity_id) REFERENCES public.entity(id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE ONLY public.entity_source_ref
    ADD CONSTRAINT entity_source_ref_last_import_job_id_import_job_id_fk FOREIGN KEY (last_import_job_id) REFERENCES public.import_job(id) ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE ONLY public.import_job
    ADD CONSTRAINT import_job_universe_id_universe_id_fk FOREIGN KEY (universe_id) REFERENCES public.universe(id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE ONLY public.import_job
    ADD CONSTRAINT import_job_created_by_user_id_fk FOREIGN KEY (created_by) REFERENCES public."user"(id) ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE ONLY public.supersede
    ADD CONSTRAINT supersede_universe_id_universe_id_fk FOREIGN KEY (universe_id) REFERENCES public.universe(id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE ONLY public.supersede
    ADD CONSTRAINT supersede_entity_id_entity_id_fk FOREIGN KEY (entity_id) REFERENCES public.entity(id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE ONLY public.supersede
    ADD CONSTRAINT supersede_data_source_id_data_source_id_fk FOREIGN KEY (data_source_id) REFERENCES public.data_source(id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE ONLY public.byo_key
    ADD CONSTRAINT byo_key_user_id_user_id_fk FOREIGN KEY (user_id) REFERENCES public."user"(id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE ONLY public.credit_transaction
    ADD CONSTRAINT credit_transaction_user_id_user_id_fk FOREIGN KEY (user_id) REFERENCES public."user"(id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE ONLY public.credit_transaction
    ADD CONSTRAINT credit_transaction_universe_id_universe_id_fk FOREIGN KEY (universe_id) REFERENCES public.universe(id) ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE ONLY public.credit_transaction
    ADD CONSTRAINT credit_transaction_model_call_id_model_call_id_fk FOREIGN KEY (model_call_id) REFERENCES public.model_call(id) ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE ONLY public.user_billing
    ADD CONSTRAINT user_billing_user_id_user_id_fk FOREIGN KEY (user_id) REFERENCES public."user"(id) ON DELETE CASCADE;
--> statement-breakpoint
CREATE UNIQUE INDEX session_token_key ON public.session USING btree (token);
--> statement-breakpoint
CREATE INDEX proposal_universe_outcome_idx ON public.proposal USING btree (universe_id, outcome, created_at);
--> statement-breakpoint
CREATE INDEX proposal_plan_rank_idx ON public.proposal USING btree (plan_id, rank);
--> statement-breakpoint
CREATE INDEX proposal_target_idx ON public.proposal USING btree (target_entity_id);
--> statement-breakpoint
CREATE INDEX proposal_outcome_decided_idx ON public.proposal USING btree (outcome, decided_at) WHERE (decided_at IS NOT NULL);
--> statement-breakpoint
CREATE INDEX proposal_plan_universe_created_idx ON public.proposal_plan USING btree (universe_id, created_at);
--> statement-breakpoint
CREATE UNIQUE INDEX work_universe_slug_key ON public.work USING btree (universe_id, slug);
--> statement-breakpoint
CREATE INDEX work_node_work_parent_idx ON public.work_node USING btree (work_id, parent_id, "position");
--> statement-breakpoint
CREATE UNIQUE INDEX work_node_sibling_position_key ON public.work_node USING btree (work_id, parent_id, "position");
--> statement-breakpoint
CREATE INDEX work_node_entity_entity_idx ON public.work_node_entity USING btree (entity_id);
--> statement-breakpoint
CREATE INDEX revelation_universe_idx ON public.revelation USING btree (universe_id, created_at);
--> statement-breakpoint
CREATE INDEX revelation_session_idx ON public.revelation USING btree (session_entity_id);
--> statement-breakpoint
CREATE UNIQUE INDEX revelation_entity_session_key ON public.revelation USING btree (entity_id, session_entity_id);
--> statement-breakpoint
CREATE UNIQUE INDEX revelation_fact_session_key ON public.revelation USING btree (fact_id, session_entity_id);
--> statement-breakpoint
CREATE UNIQUE INDEX revelation_relation_session_key ON public.revelation USING btree (relation_id, session_entity_id);
--> statement-breakpoint
CREATE INDEX session_context_universe_started_idx ON public.session_context USING btree (universe_id, started_at);
--> statement-breakpoint
CREATE UNIQUE INDEX session_context_running_key ON public.session_context USING btree (universe_id) WHERE (ended_at IS NULL);
--> statement-breakpoint
CREATE INDEX warm_artifact_lookup_idx ON public.warm_artifact USING btree (universe_id, kind, subject_entity_id);
--> statement-breakpoint
CREATE UNIQUE INDEX warm_artifact_fingerprint_key ON public.warm_artifact USING btree (kind, subject_entity_id, fingerprint);
--> statement-breakpoint
CREATE UNIQUE INDEX image_model_active_feature_key ON public.image_model_config USING btree (feature) WHERE (active = true);
--> statement-breakpoint
CREATE INDEX media_asset_entity_idx ON public.media_asset USING btree (entity_id);
--> statement-breakpoint
CREATE INDEX media_asset_universe_kind_idx ON public.media_asset USING btree (universe_id, kind);
--> statement-breakpoint
CREATE INDEX media_asset_similarity_idx ON public.media_asset USING btree (similarity_key);
--> statement-breakpoint
CREATE INDEX data_source_universe_idx ON public.data_source USING btree (universe_id, status);
--> statement-breakpoint
CREATE INDEX data_source_exclusion_source_idx ON public.data_source_exclusion USING btree (data_source_id);
--> statement-breakpoint
CREATE UNIQUE INDEX entity_source_ref_external_key ON public.entity_source_ref USING btree (source_system, external_id);
--> statement-breakpoint
CREATE INDEX entity_source_ref_entity_idx ON public.entity_source_ref USING btree (entity_id);
--> statement-breakpoint
CREATE INDEX import_job_universe_created_idx ON public.import_job USING btree (universe_id, created_at);
--> statement-breakpoint
CREATE INDEX import_job_status_idx ON public.import_job USING btree (status);
--> statement-breakpoint
CREATE UNIQUE INDEX supersede_universe_url_key ON public.supersede USING btree (universe_id, source_url);
--> statement-breakpoint
CREATE UNIQUE INDEX byo_key_user_provider_key ON public.byo_key USING btree (user_id, provider);
--> statement-breakpoint
CREATE INDEX credit_transaction_user_created_idx ON public.credit_transaction USING btree (user_id, created_at);
--> statement-breakpoint
CREATE UNIQUE INDEX credit_transaction_idempotency_key ON public.credit_transaction USING btree (kind, idempotency_key) WHERE (idempotency_key IS NOT NULL);
--> statement-breakpoint
ALTER TABLE ONLY public.universe
    ADD CONSTRAINT universe_owner_user_id_user_id_fk FOREIGN KEY (owner_user_id) REFERENCES public."user"(id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE ONLY public.universe
    ADD CONSTRAINT universe_image_style_id_image_style_id_fk FOREIGN KEY (image_style_id) REFERENCES public.image_style(id) ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE ONLY public.universe_member
    ADD CONSTRAINT universe_member_user_id_user_id_fk FOREIGN KEY (user_id) REFERENCES public."user"(id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE ONLY public.revision
    ADD CONSTRAINT revision_proposal_id_proposal_id_fk FOREIGN KEY (proposal_id) REFERENCES public.proposal(id) ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE ONLY public.model_call
    ADD CONSTRAINT model_call_user_id_user_id_fk FOREIGN KEY (user_id) REFERENCES public."user"(id) ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE ONLY public.proposal_plan
    ADD CONSTRAINT proposal_plan_import_job_id_import_job_id_fk FOREIGN KEY (import_job_id) REFERENCES public.import_job(id) ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE ONLY public.canon_save_job
    ADD CONSTRAINT canon_save_job_pkey PRIMARY KEY (id);
--> statement-breakpoint
ALTER TABLE ONLY public.canon_save_job
    ADD CONSTRAINT canon_save_job_universe_id_universe_id_fk FOREIGN KEY (universe_id) REFERENCES public.universe(id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE ONLY public.canon_save_job
    ADD CONSTRAINT canon_save_job_entity_id_entity_id_fk FOREIGN KEY (entity_id) REFERENCES public.entity(id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE ONLY public.canon_save_job
    ADD CONSTRAINT canon_save_job_user_id_user_id_fk FOREIGN KEY (user_id) REFERENCES public."user"(id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE ONLY public.canon_save_job
    ADD CONSTRAINT canon_save_job_trigger_revision_id_revision_id_fk FOREIGN KEY (trigger_revision_id) REFERENCES public.revision(id) ON DELETE SET NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX canon_save_job_pending_key ON public.canon_save_job USING btree (universe_id, entity_id) WHERE (status = 'pending'::public.canon_save_job_status);
--> statement-breakpoint
CREATE INDEX canon_save_job_claim_idx ON public.canon_save_job USING btree (status, run_after);
--> statement-breakpoint
CREATE INDEX canon_save_job_lease_idx ON public.canon_save_job USING btree (status, lease_expires_at);
--> statement-breakpoint
CREATE INDEX canon_save_job_finished_idx ON public.canon_save_job USING btree (finished_at);
--> statement-breakpoint
CREATE UNIQUE INDEX universe_slug_key ON public.universe USING btree (slug);
--> statement-breakpoint
CREATE UNIQUE INDEX data_source_universe_own_canon_key ON public.data_source USING btree (universe_id) WHERE (name = 'Own canon'::text);
--> statement-breakpoint
ALTER TABLE ONLY public.relation_type
    ADD CONSTRAINT relation_type_universe_key_key UNIQUE NULLS NOT DISTINCT (universe_id, key);
--> statement-breakpoint
ALTER TABLE ONLY public.relation_type_label
    ADD CONSTRAINT relation_type_label_pkey PRIMARY KEY (id);
--> statement-breakpoint
ALTER TABLE ONLY public.relation_type_label
    ADD CONSTRAINT relation_type_label_type_locale_key UNIQUE (relation_type_id, locale);
--> statement-breakpoint
ALTER TABLE ONLY public.relation_type_label
    ADD CONSTRAINT relation_type_label_relation_type_id_relation_type_id_fk FOREIGN KEY (relation_type_id) REFERENCES public.relation_type(id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE ONLY public.entity
    ADD CONSTRAINT entity_cover_asset_id_media_asset_id_fk FOREIGN KEY (cover_asset_id) REFERENCES public.media_asset(id) ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE ONLY public.kept_answer
    ADD CONSTRAINT kept_answer_pkey PRIMARY KEY (id);
--> statement-breakpoint
ALTER TABLE ONLY public.kept_answer_source
    ADD CONSTRAINT kept_answer_source_pkey PRIMARY KEY (id);
--> statement-breakpoint
ALTER TABLE ONLY public.kept_answer
    ADD CONSTRAINT kept_answer_universe_id_universe_id_fk FOREIGN KEY (universe_id) REFERENCES public.universe(id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE ONLY public.kept_answer
    ADD CONSTRAINT kept_answer_kept_by_user_id_fk FOREIGN KEY (kept_by) REFERENCES public."user"(id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE ONLY public.kept_answer_source
    ADD CONSTRAINT kept_answer_source_kept_answer_id_kept_answer_id_fk FOREIGN KEY (kept_answer_id) REFERENCES public.kept_answer(id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE ONLY public.kept_answer_source
    ADD CONSTRAINT kept_answer_source_entity_id_entity_id_fk FOREIGN KEY (entity_id) REFERENCES public.entity(id) ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE ONLY public.kept_answer_source
    ADD CONSTRAINT kept_answer_source_data_source_id_data_source_id_fk FOREIGN KEY (data_source_id) REFERENCES public.data_source(id) ON DELETE SET NULL;
--> statement-breakpoint
CREATE INDEX kept_answer_universe_kept_by_idx ON public.kept_answer USING btree (universe_id, kept_by, kept_at);
--> statement-breakpoint
CREATE UNIQUE INDEX kept_answer_source_rank_key ON public.kept_answer_source USING btree (kept_answer_id, rank);
--> statement-breakpoint
CREATE INDEX kept_answer_source_entity_idx ON public.kept_answer_source USING btree (entity_id);
--> statement-breakpoint
ALTER TABLE ONLY public.image_style_label
    ADD CONSTRAINT image_style_label_pkey PRIMARY KEY (id);
--> statement-breakpoint
ALTER TABLE ONLY public.image_style_label
    ADD CONSTRAINT image_style_label_style_locale_key UNIQUE (image_style_id, locale);
--> statement-breakpoint
ALTER TABLE ONLY public.image_style_label
    ADD CONSTRAINT image_style_label_image_style_id_image_style_id_fk FOREIGN KEY (image_style_id) REFERENCES public.image_style(id) ON DELETE CASCADE;
--> statement-breakpoint
CREATE UNIQUE INDEX image_style_universe_idx ON public.image_style USING btree (universe_id);
--> statement-breakpoint
ALTER TABLE ONLY public.image_style
    ADD CONSTRAINT image_style_slug_unique UNIQUE (slug);
--> statement-breakpoint
CREATE INDEX kept_answer_conversation_idx ON public.kept_answer USING btree (universe_id, kept_by, conversation_id, kept_at);
--> statement-breakpoint
ALTER TABLE ONLY public.narration_style
    ADD CONSTRAINT narration_style_pkey PRIMARY KEY (id);
--> statement-breakpoint
ALTER TABLE ONLY public.narration_style
    ADD CONSTRAINT narration_style_slug_unique UNIQUE (slug);
--> statement-breakpoint
ALTER TABLE ONLY public.narration_style_label
    ADD CONSTRAINT narration_style_label_pkey PRIMARY KEY (id);
--> statement-breakpoint
ALTER TABLE ONLY public.narration_style_label
    ADD CONSTRAINT narration_style_label_style_locale_key UNIQUE (narration_style_id, locale);
--> statement-breakpoint
ALTER TABLE ONLY public.narration_style
    ADD CONSTRAINT narration_style_universe_id_universe_id_fk FOREIGN KEY (universe_id) REFERENCES public.universe(id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE ONLY public.narration_style_label
    ADD CONSTRAINT narration_style_label_narration_style_id_narration_style_id_fk FOREIGN KEY (narration_style_id) REFERENCES public.narration_style(id) ON DELETE CASCADE;
--> statement-breakpoint
CREATE UNIQUE INDEX narration_style_universe_idx ON public.narration_style USING btree (universe_id);
--> statement-breakpoint
ALTER TABLE ONLY public.universe
    ADD CONSTRAINT universe_narration_style_id_narration_style_id_fk FOREIGN KEY (narration_style_id) REFERENCES public.narration_style(id) ON DELETE SET NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX user_handle_lower_key ON public."user" USING btree (lower(handle));
--> statement-breakpoint
ALTER TABLE ONLY public.proposal
    ADD CONSTRAINT proposal_target_entity_proposal_id_proposal_id_fk FOREIGN KEY (target_entity_proposal_id) REFERENCES public.proposal(id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE ONLY public.proposal
    ADD CONSTRAINT proposal_related_entity_proposal_id_proposal_id_fk FOREIGN KEY (related_entity_proposal_id) REFERENCES public.proposal(id) ON DELETE CASCADE;
--> statement-breakpoint
CREATE INDEX proposal_target_entity_proposal_idx ON public.proposal USING btree (target_entity_proposal_id) WHERE (target_entity_proposal_id IS NOT NULL);
--> statement-breakpoint
CREATE INDEX proposal_related_entity_proposal_idx ON public.proposal USING btree (related_entity_proposal_id) WHERE (related_entity_proposal_id IS NOT NULL);
--> statement-breakpoint
ALTER TABLE ONLY public.universe_index_backfill
    ADD CONSTRAINT universe_index_backfill_pkey PRIMARY KEY (id);
--> statement-breakpoint
ALTER TABLE ONLY public.universe_index_backfill
    ADD CONSTRAINT universe_index_backfill_universe_id_universe_id_fk FOREIGN KEY (universe_id) REFERENCES public.universe(id) ON DELETE CASCADE;
--> statement-breakpoint
CREATE UNIQUE INDEX universe_index_backfill_active_key ON public.universe_index_backfill USING btree (universe_id) WHERE (status = ANY (ARRAY['pending'::public.universe_index_backfill_status, 'claimed'::public.universe_index_backfill_status]));
--> statement-breakpoint
CREATE INDEX universe_index_backfill_claim_idx ON public.universe_index_backfill USING btree (status, run_after);
--> statement-breakpoint
CREATE INDEX universe_index_backfill_lease_idx ON public.universe_index_backfill USING btree (status, lease_expires_at);
--> statement-breakpoint
CREATE INDEX universe_index_backfill_universe_idx ON public.universe_index_backfill USING btree (universe_id, requested_at);
--> statement-breakpoint
CREATE INDEX canon_save_job_no_embedding_model_idx ON public.canon_save_job USING btree (universe_id, finished_at) WHERE ((index_outcome ->> 'status'::text) = 'no-embedding-model'::text);
--> statement-breakpoint
CREATE TRIGGER relation_type_derive_key_trigger BEFORE INSERT ON public.relation_type FOR EACH ROW EXECUTE FUNCTION public.relation_type_derive_key();
--> statement-breakpoint
CREATE TRIGGER relation_type_label_owned_only_trigger BEFORE INSERT OR UPDATE ON public.relation_type_label FOR EACH ROW EXECUTE FUNCTION public.relation_type_label_owned_only();
--> statement-breakpoint
INSERT INTO "relation_type" ("universe_id", "label", "inverse_label", "cardinality", "allowed_from", "allowed_to", "key")
VALUES
	(NULL, 'ally of', 'ally of', 'many_to_many', '{character,faction}', '{character,faction}', 'ally_of'),
	(NULL, 'appointed', 'appointed by', 'one_to_many', '{character,faction}', '{character}', 'appointed'),
	(NULL, 'commands', 'commanded by', 'one_to_many', '{character,faction}', '{character,faction}', 'commands'),
	(NULL, 'employs', 'employed by', 'one_to_many', '{character,faction}', '{character}', 'employs'),
	(NULL, 'located in', 'contains', 'many_to_one', '{character,faction,item,event}', '{place}', 'located_in'),
	(NULL, 'member of', 'has member', 'many_to_many', '{character}', '{faction}', 'member_of'),
	(NULL, 'owns', 'owned by', 'one_to_many', '{character,faction}', '{item,place}', 'owns'),
	(NULL, 'parent of', 'child of', 'one_to_many', '{character}', '{character}', 'parent_of'),
	(NULL, 'part of', 'contains', 'many_to_one', '{place,faction}', '{place,faction}', 'part_of'),
	(NULL, 'protects', 'protected by', 'many_to_many', '{character,faction}', '{character,faction}', 'protects');
--> statement-breakpoint
INSERT INTO "operation_price" ("operation", "label", "credits", "kind", "notes", "updated_by")
VALUES
	('ask.answer', 'Ask''s generated answer', '2.0000', 'generation', '2 credits, on par with a drafted entry since both are one generated passage of prose.', NULL),
	('ask.retrieval', 'Retrieval behind an Ask answer', '0.0000', 'reading', 'Reading is free: the retrieval half of an Ask answer is search, not generation; only the model call that writes the answer is priced.', NULL),
	('audio.layer', 'Ambient audio layer, per layer', '3.0000', 'generation', 'An ambient pack costs 3 credits per generated layer.', NULL),
	('audio.layers_parse', 'Ambient layer decomposition', '0.0000', 'generation', 'Free to the user: only the generation of each resulting layer is priced, at 3 credits per layer. Kind is generation rather than reading because a model does write something here, it just is not what gets billed.', NULL),
	('audit.flag', 'Audit flag draft', '1.0000', 'generation', '1 credit, a short flag-and-reason rather than a full drafted passage.', NULL),
	('entry.complete', 'Drafted entry', '2.0000', 'generation', '2 credits, same as a generated Ask answer - both are one full generated passage.', NULL),
	('image.portrait', 'Portrait image', '3.0000', 'generation', 'A portrait costs 3 credits.', NULL),
	('image.scene', 'Scene image', '4.0000', 'generation', 'Issue #258: one wide (16:9) image for an entry body. 4 credits rather than image.portrait''s 3 because the measured model costs EUR 0.0259 an image against a portrait''s EUR 0.0043; same figure image.variants uses. See docs/models.md.', NULL),
	('image.variants', 'Extra portrait variant set', '4.0000', 'generation', '4 credits for a batch of up to 4 alternates, priced above a single portrait because it renders more images per call.', NULL),
	('import.document', 'Import extraction, per document', '0.1916', 'import', 'Importing 214 documents cost 41 credits, i.e. 41 / 214 = 0.1916 credits per document - only representable because credits is numeric, not an integer column.', NULL),
	('import.match.embed', 'Import matching embedding', '0.0000', 'reading', 'Reading is free. A re-import has to tell an update from a duplicate before it writes anything, and the semantic half of that decision embeds an entity''s name and context to compare it against what the world already has. It reads canon rather than drafting any.', NULL),
	('index.embed', 'Embedding a saved entry', '0.0000', 'reading', 'Reading is free: indexing a save is what makes search possible at all, charging for it would tax the act of saving.', NULL),
	('index.wiki.embed', 'Wiki chunk batch embedding', '0.0000', 'reading', 'Reading is free: batch embedding of the chunks produced while indexing, the same rationale as embedding a single saved entry.', NULL),
	('index.wiki.extract', 'Wiki chunk metadata pass', '0.0000', 'reading', 'Reading is free: one cheap LLM call per chunk to extract a summary, the questions it can answer and its keywords, recorded at its real cost.', NULL),
	('media.similarity_check', 'Embedding a prompt to check the media similarity cache', '0.0000', 'reading', 'Reading is free: checking for a cached duplicate before generating is what makes avoiding a double charge possible, and is not itself a generation.', NULL),
	('mention.suggest', 'Mention / relation-type suggestion', '0.0000', 'reading', 'Reading is free: a mention suggestion only reads the existing graph, it drafts nothing.', NULL),
	('propagate.diff', 'Propagation diff, per entry', '1.0000', 'generation', '1 credit per drafted diff. See the propagation plan price above for the ten-entry fixture total this reproduces.', NULL),
	('propagate.plan', 'Propagation plan', '1.0000', 'generation', '1 credit for the candidate-identification pass. Combined with the per-entry diff price below, a ten-entry propagation plan totals 1 + 10x1 = 11 credits, matching the agreed fixture.', NULL),
	('search.semantic', 'Semantic search query', '0.0000', 'reading', 'Reading is free, and charging for search would make searching your own canon feel expensive.', NULL),
	('warm.brief', 'Warm scene brief', '1.0000', 'generation', '1 credit, a short pre-computed brief.', NULL),
	('warm.npc_draft', 'Warm NPC draft', '1.0000', 'generation', '1 credit, priced with the warm scene brief since both are pre-computed material rather than an on-demand answer.', NULL);
--> statement-breakpoint
INSERT INTO "model_config" ("purpose", "provider", "model_id", "active", "params")
VALUES
	('cheap', 'anthropic', 'claude-haiku-4.5', 'false', '{"currency": "USD", "pricePerInputMTok": 1.00, "pricePerOutputMTok": 5.00, "pricePerCacheWriteMTok": 1.25, "pricePerCachedInputMTok": 0.10}'),
	('cheap', 'google', 'gemini-3.1-flash-lite', 'true', '{"currency": "USD", "pricePerInputMTok": 0.25, "pricePerOutputMTok": 1.50, "pricePerCachedInputMTok": 0.03}'),
	('premium', 'anthropic', 'claude-opus-4.8', 'false', '{"currency": "USD", "pricePerInputMTok": 5.00, "pricePerOutputMTok": 25.00, "pricePerCacheWriteMTok": 6.25, "pricePerCachedInputMTok": 0.50}'),
	('premium', 'openai', 'gpt-5.4', 'true', '{"currency": "USD", "pricePerInputMTok": 2.50, "pricePerOutputMTok": 15.00, "pricePerCachedInputMTok": 0.25}'),
	('multimodal', 'google', 'gemini-3.1-flash-lite', 'true', '{"currency": "USD", "pricePerInputMTok": 0.25, "pricePerOutputMTok": 1.50, "pricePerCachedInputMTok": 0.03}'),
	('embedding', 'alibaba', 'qwen3-embedding-4b', 'true', '{"currency": "USD", "pricePerEmbeddingMTok": 0.02}');
--> statement-breakpoint
INSERT INTO "image_model_config" ("feature", "provider", "model_id", "active", "params")
VALUES
	('portrait', 'replicate', 'prunaai/p-image', 'true', '{"currency": "USD", "aspectRatio": "3:2", "pricePerImage": 0.005, "imagesPerRequest": 1}'),
	('variants', 'replicate', 'black-forest-labs/flux-schnell', 'true', '{"currency": "USD", "aspectRatio": "3:2", "pricePerImage": 0.003, "imagesPerRequest": 4}'),
	('scene', 'replicate', 'bytedance/seedream-4', 'true', '{"currency": "USD", "aspectRatio": "16:9", "pricePerImage": 0.03, "imagesPerRequest": 1}');
--> statement-breakpoint
INSERT INTO "image_style" ("universe_id", "slug", "name", "description", "prompt_modifier", "notes", "example_path", "sort_order")
VALUES
	(NULL, 'ink-wash', 'Ink Wash', 'Loose ink and wash, like a plate from a sourcebook: expressive strokes, a muted parchment palette.', 'loose ink wash illustration, visible brush strokes, muted parchment palette, tabletop RPG sourcebook style', '', '/style-examples/ink-wash.webp', '1'),
	(NULL, 'woodcut', 'Woodcut', 'A bold monochrome engraving with heavy crosshatching, like a page torn from an old atlas.', 'monochrome woodcut engraving, heavy crosshatching, high contrast, antique print texture', '', '/style-examples/woodcut.webp', '2'),
	(NULL, 'painterly-fantasy', 'Painterly Fantasy', 'Rich, painterly fantasy art with dramatic light - the classic look of a hardcover setting book.', 'painterly digital fantasy art, dramatic lighting, rich color, detailed brushwork, oil painting texture', '', '/style-examples/painterly-fantasy.webp', '3'),
	(NULL, 'parchment-sketch', 'Parchment Sketch', 'A hand-drawn sketch on aged parchment, as if a cartographer paused to draw what they saw.', 'pencil and ink sketch on aged parchment, cross-hatched shading, hand-drawn cartographer notebook style', '', '/style-examples/parchment-sketch.webp', '4'),
	(NULL, 'stained-glass', 'Stained Glass', 'Bold leading and jewel-toned glass, the way a cathedral window remembers a legend.', 'stained glass window illustration, bold black leading, jewel-toned glass panels, backlit glow', '', '/style-examples/stained-glass.webp', '5'),
	(NULL, 'low-poly-diorama', 'Low-Poly Diorama', 'A miniature diorama rendered in clean low-poly shapes, like a painted tabletop model.', 'low-poly 3D diorama render, simplified geometric shapes, soft studio lighting, miniature tabletop model aesthetic', '', '/style-examples/low-poly-diorama.webp', '6');
--> statement-breakpoint
INSERT INTO "image_style_label" ("image_style_id", "locale", "name", "description")
VALUES
	((SELECT "id" FROM "image_style" WHERE "slug" = 'ink-wash' AND "universe_id" IS NULL), 'it', 'Inchiostro e Acquerello', 'Inchiostro sciolto e acquerello, come una tavola da manuale: pennellate espressive, tavolozza di pergamena smorzata.'),
	((SELECT "id" FROM "image_style" WHERE "slug" = 'woodcut' AND "universe_id" IS NULL), 'it', 'Xilografia', 'Un''incisione monocromatica marcata, dal tratteggio fitto, come una pagina strappata da un vecchio atlante.'),
	((SELECT "id" FROM "image_style" WHERE "slug" = 'painterly-fantasy' AND "universe_id" IS NULL), 'it', 'Fantasy Pittorico', 'Arte fantasy pittorica e ricca, con luce drammatica: l''aspetto classico di un manuale di ambientazione rilegato.'),
	((SELECT "id" FROM "image_style" WHERE "slug" = 'parchment-sketch' AND "universe_id" IS NULL), 'it', 'Schizzo su Pergamena', 'Uno schizzo a mano su pergamena invecchiata, come se un cartografo si fosse fermato a disegnare ciò che vedeva.'),
	((SELECT "id" FROM "image_style" WHERE "slug" = 'stained-glass' AND "universe_id" IS NULL), 'it', 'Vetrata Istoriata', 'Piombature marcate e vetri dai toni gemma, come una vetrata di cattedrale che ricorda una leggenda.'),
	((SELECT "id" FROM "image_style" WHERE "slug" = 'low-poly-diorama' AND "universe_id" IS NULL), 'it', 'Diorama Low-Poly', 'Un diorama in miniatura reso con forme low-poly pulite, come una miniatura da tavolo dipinta.');
--> statement-breakpoint
INSERT INTO "narration_style" ("universe_id", "slug", "name", "description", "prompt_clause", "example_sentence", "sort_order")
VALUES
	(NULL, 'warm-companion', 'Warm Companion', 'Encouraging and easy to like - the Loremaster as the friend at the table who wants everyone having a good time.', 'Warm and encouraging, speaking like a friend at the table who wants everyone to have fun - plain words, short sentences, quick with a joke.', 'Aldric''s not proud of it, but the watch let him go clean - no hard feelings, and he still buys the first round at the Gilded Rat.', '1'),
	(NULL, 'dry-archivist', 'Dry Archivist', 'Terse and formal, like a filed report - no jokes, no flourishes, just the record.', 'Dry and formal, like an archivist reading from a file: complete sentences, no embellishment, no jokes, third person throughout.', 'Aldric Vane was dismissed from the Valdoria Watch following the events of the Sable Winter; no further disciplinary record exists.', '2'),
	(NULL, 'grim-chronicler', 'Grim Chronicler', 'Dark and weighty, favoring dread and consequence over comfort.', 'Grim and weighty, favoring short, ominous sentences and the language of consequence - nothing is ever simply fine.', 'The Watch cast Aldric out after the Sable Winter, and the city has not forgiven him for surviving it.', '3'),
	(NULL, 'hype-herald', 'Hype Herald', 'Loud and theatrical, like a tournament announcer who believes every detail is thrilling.', 'Loud and theatrical, like a herald announcing a tournament - short punchy sentences, real enthusiasm, the occasional exclamation.', 'Aldric Vane! Once the Watch''s own, cast out after the Sable Winter - and still standing, still drinking at the Gilded Rat!', '4'),
	(NULL, 'plainspoken-neighbor', 'Plainspoken Neighbor', 'Casual and direct, like a local who has seen it all and tells it straight, dry humor included.', 'Plain and conversational, like a neighbor who has lived here a while - short, direct sentences, a little dry humor, no big words when a small one works.', 'Aldric got let go from the Watch after that whole Sable Winter mess. Still drinks at the Gilded Rat though, same corner every night.', '5');
--> statement-breakpoint
INSERT INTO "narration_style_label" ("narration_style_id", "locale", "name", "description", "example_sentence")
VALUES
	((SELECT "id" FROM "narration_style" WHERE "slug" = 'warm-companion' AND "universe_id" IS NULL), 'it', 'Compagno Caloroso', 'Incoraggiante e simpatico - il Loremaster come l''amico al tavolo che vuole che tutti si divertano.', 'Aldric non ne va fiero, ma la guardia lo ha lasciato andare pulito - nessun rancore, e offre ancora il primo giro al Ratto Dorato.'),
	((SELECT "id" FROM "narration_style" WHERE "slug" = 'dry-archivist' AND "universe_id" IS NULL), 'it', 'Archivista Asciutto', 'Secco e formale, come un rapporto archiviato - niente battute, niente fioriture, solo i fatti.', 'Aldric Vane è stato congedato dalla Guardia di Valdoria in seguito agli eventi dell''Inverno Sabbia; non risultano ulteriori annotazioni disciplinari.'),
	((SELECT "id" FROM "narration_style" WHERE "slug" = 'grim-chronicler' AND "universe_id" IS NULL), 'it', 'Cronista Cupo', 'Buio e pesante, che preferisce la minaccia e le conseguenze al conforto.', 'La Guardia ha cacciato Aldric dopo l''Inverno Sabbia, e la città non gli ha mai perdonato di esserne sopravvissuto.'),
	((SELECT "id" FROM "narration_style" WHERE "slug" = 'hype-herald' AND "universe_id" IS NULL), 'it', 'Banditore Esaltato', 'Chiassoso e teatrale, come un banditore da torneo convinto che ogni dettaglio sia emozionante.', 'Aldric Vane! Un tempo uomo della Guardia, cacciato dopo l''Inverno Sabbia - e ancora in piedi, ancora a bere al Ratto Dorato!'),
	((SELECT "id" FROM "narration_style" WHERE "slug" = 'plainspoken-neighbor' AND "universe_id" IS NULL), 'it', 'Vicino Diretto', 'Casuale e diretto, come un abitante del posto che ha visto di tutto e lo racconta senza girarci intorno, con un pizzico di umorismo secco.', 'Aldric è stato cacciato dalla Guardia dopo tutto quel casino dell''Inverno Sabbia. Beve ancora al Ratto Dorato, però, stesso angolo ogni sera.');
