# AGENTS.md — building Canonry

Orientation for AI coding agents and human contributors. `SPEC.md` is the source of
truth for **what Canonry is**; Linear is the source of truth for **where it stands**.
Read the spec fully before implementing anything: it is long because the product's
guarantees live in the details, and most of the traps are written down there already.

## What Canonry is, in one paragraph

A wiki for a tabletop game world where an AI copilot, the **Loremaster**, works in
every flow and never writes anything the user did not accept. Change one entry and
Canonry says which other entries that touches, drafts each update, and waits. The
rest of the product exists to make that useful at a real table.

## The seven guardrails

These are product constraints, not guidelines. An implementation that violates one
is wrong even if its tests pass, and a PR that erodes one gets rejected on that
basis alone. They are stated in full in `SPEC.md` §3.

1. **Propose, never apply.** Every AI-authored change to canon content goes through an
   explicit accept, per entry. Two named exceptions, and no third. First: a field a
   re-import writes because the source changed and the user never touched it
   (`SPEC.md` §6.4) carries no proposal, because the merge engine and not a model made
   that write. Second: a reading (`SPEC.md` §4.2) of the GM's own sentence applies
   without an accept, because it writes no prose and adds nothing the GM did not say;
   it must show its span, respect every reading correction, never create an entity,
   never write into an entry's text, never reach players without a revelation, and is
   never made from anything but the GM's own entry text. A new entity is confirmed by
   one click on a chip, never created on its own. No "accept all" default beyond
   those exceptions, not behind a dialog, never for content the GM has not read.
2. **AI text is visually distinct** until accepted, and stays tracked afterwards
   (`revision.author_kind`). A reading or a rule's edge is marked as read or derived.
3. **Every proposal shows its evidence**: which entry, which sentence. Never a bare
   confidence score. A reading shows its span, a derived claim its chain, a flag its
   two claims.
4. **The AI switches off completely**, and what remains is a good wiki. Readings stop
   (they are a model call); the rule engine over existing claims keeps running.
5. **Data transparency**: which provider sees campaign content, retention, no
   training on customer data, stated plainly.
6. **Nothing unreviewed is ever published to players.**
7. **Never promise consistency.** The product says "here is what does not add up";
   it never certifies that a canon is coherent, and rules and flags do not change that.
   Copy that implies otherwise is a defect.

## Stack

SvelteKit 3 with Svelte 5 (runes), Tailwind 4, shadcn-svelte, `adapter-node`.
Postgres 18 for structure and, with `pgvector`, for the search vectors; Better Auth for sessions. AI SDK v7
through **Vercel AI Gateway** (`@ai-sdk/gateway`) for text and embeddings, with
Replicate (images) and ElevenLabs (sound) called directly, because the gateway routes
neither. pnpm monorepo, Node 26.

Packages, as `SPEC.md` §11 lays them out: `apps/web`, `packages/db`,
`packages/vector`, `packages/indexing`, `packages/ai`, `packages/import`. `packages/map` (`@canonry/map`,
MIT, shared with `apps/landing`) is the living map: the canvas engine, the layouts of the links and
places views and the shapes of the kinds. It imports nothing AGPL, so entries, links, kinds and words
come in as data, and which claims say where something is stays in `apps/web`. `packages/canon` is the rule
library (LOR-1236, decisions B70 to B82): pure TypeScript with no dependency, which derives inverse,
symmetric and transitive claims over a universe's active claims and says what each stands on, and
which `@canonry/db` depends on (`refreshDerivedClaims` is its one writer; every writer of claims calls
it in its own transaction, and a database trigger deletes a derived claim when a premise goes, so a
writer that forgets is late and never wrong). A derived claim is `source_kind = 'derived'` and is
not anything the GM said: counts, activity and the candidate graph read stated claims only, and it
is never a revelation. Two things learned: a derived claim's premises are written after the claim,
so a kept claim has to move off a premise before that premise is deleted (the trigger would delete
it); and a first derivation of a big world writes tens of thousands of rows, so every bulk write is
chunked below Postgres's 65534 parameters (`MAX_PARAMETERS_EXCEEDED` is what a 3000-entry world said). A new workspace package also fails `pnpm install --frozen-lockfile` ("specifiers in the lockfile don't match"), and `pnpm install` alone is frozen too whenever `CI` is set in the shell: run `pnpm install --no-frozen-lockfile` once and commit the lockfile with the package. Two more from the review of the same card: a `BEFORE DELETE` trigger that deletes other rows of its own table fails with "tuple to be updated was already modified" the moment a cascade (a universe's deletion) deletes those rows in the same statement, so dependents go in an `AFTER DELETE` trigger on the child row instead (`claim_premise`, migration 0008); and every writer of claims takes `lockDerivation` before its first write, not inside the refresh, because a writer that already holds a claim's row lock and then waits for the advisory lock deadlocks against one that holds the lock and inserts a premise on that claim (`derived-claims-writers.test.ts` reproduces it). The lock order is the derivation lock, then the session-ordinal lock of LOR-1234. `packages/canon` also holds the constraint rules (LOR-1306, decisions B90 to B100): `findConstraintFlags` over a universe's active claims (two overlapping values of a one-valued predicate, one entry in two places, an entry that takes part in something after a `status` that ends it, a legacy claim that breaks its predicate), the evidence a stored flag carries and the English and Italian wording written from it (`renderFlagReason`), and the guardrail 7 vocabulary check (`forbiddenFlagVocabulary`, which `text.test.ts` and the web's `flag-vocabulary.test.ts` run over every template and panel string: a new flag string that says consistent, coherent, verified or valid fails them). Its writer is `refreshConstraintFlags` in `@canonry/db`: a flag is a `flag` proposal of trigger `rules` with a `flag_key`, brought up to date by every writer of claims, because `refreshDerivedClaims` ends by calling it (a value claim calls it itself); a flag never stands on a derived claim. A new writer of claims that derives nothing has to call it, with the derivation lock taken first. Four things learned: a legacy claim for a test is written past the claim trigger in one transaction with `set local session_replication_role = replica` on a pool of one connection; `svelte-check` narrows a `'x' in p` union differently from `tsc`, so a discriminated union carries an explicit `kind`; the `uishot` shim on this box points at a Node 22 that is not installed, so run it as `node ~/.local/lib/uishot/index.mjs`; and what waits for a decision is stated once, `waitingProposalIds` in `@canonry/db` (rule flags included, one row for an undrafted candidate two saves list): the queue lists those rows and every count (rail, phone, home, list filter, face) counts them, so a new count uses it or disagrees with the list.
`packages/tokens`
is the design tokens as one stylesheet (MIT, shared with `apps/landing`). `packages/tools` is
the one tool layer for the Loremaster and MCP (LOR-1311): a tool is a name, schemas, annotations,
a scope and a transport-free `run(ctx, input)`, and only `src/adapters/` may import the AI SDK
or an MCP SDK (`boundary.test.ts` fails otherwise). It must not depend on `@canonry/copilot`,
which depends on it: Ask's tools are these (LOR-1314), with no tool defined in `packages/copilot`, and a host that
charges or announces a call passes its own `run` to `toAiSdkTools`. The propose tools (`propose_entry`, `propose_edit`, `propose_claim`, LOR-1313,
scope `canon:propose`) file a proposal through `createProposalPlan` and nothing else: they cannot reach `entity`,
`revision` or `claim`, which `propose-tools.test.ts` holds by comparing the canon tables' write counters across a
call. They refuse a call without evidence (guardrail 3: an entry's sentence or a quoted source, which has to exist),
write the call's origin on the proposal (`proposal.origin`, guardrail 2; the card shows it), and a caller outside the
GM side proposes only against what it can read (decisions B39 to B48). Two things learned building its tests: a "this never
writes" check is `pg_stat_xact_user_tables` read before and after inside one transaction, and
it has to be a difference, because the view also holds a connection's earlier unflushed writes
(the seed's own inserts showed up as the tool's); and a `prettier` run from the repo root finds
no binary, so format with `npx prettier` from inside the package. A new package also needs its own `.prettierignore` (copy `packages/copilot`'s: `node_modules/`, `dist/`, `coverage/`), or `prettier --check .` reads a local `pnpm build`'s `dist/`. And when a card moves an export out of a package, grep every workspace package for the old import before the first preflight, `packages/bench` included: moving `splitIntoSentences` out of `@canonry/copilot` failed `typecheck` and `build` in `bench` alone, after a 25-minute run, because only copilot, lang and web had been checked by hand.

**Rules pages are not entries, and are GM only (LOR-2090, `SPEC.md` 4.7).** `rules_page` is
its own table. Their index points share `lore_point` under the url `canonry://rules/<id>`
with no `entity_id`, and `@canonry/vector` reads them **only when a search passes
`rulesPagesOf`**, so a new reader gets none unless it asks; a reader that asks has to have
checked the caller is on the GM side first. `searchCanon`, Ask, `sourcesFromHits` and the table's
search by meaning are the readers today. `apps/web`'s `rules-index.ts` sweeps the pages the index
is behind on. On the table screen, which the players may see, a rules page is its name: a search
quotes nothing of it and `table/rules/[id]` loads no text until the GM presses (LOR-2092). An import
recognises them with `packages/import`'s `rules-detect.ts` (code, never a model; `sure` is
preselected to be kept, `maybe` to be read as any page, a catalogue of small things included): a document with
`rules` or `unread` in `documentPages` is read by nobody, so anything that counts pages to read,
quote or charge skips it.

**One rule about `packages/import` that is easy to break and expensive to fix:** it
exposes `startJob`/`cancel` and nothing outside it knows which driver runs behind
that interface. `GatewayDriver` is the AI SDK loop; `SpoleDriver` will delegate to
Spole. No provider or protocol type may leak past that boundary.

`GatewayDriver` reads several documents of a job at once and delivers them one at a time in the
job's order (`read-ahead.ts`, LOR-1998); only `usage` events arrive early. So a test that scripts
its model as an array of answers, over more than one document, passes `parallel: 1` or picks the
answer from the document in the prompt (`read-ahead.test.ts`): with the default the documents
take each other's lines, and the failure reads as a matching or relation bug in the runner.

**The web app reads an upload in a process of its own, and every bound is still per upload, not
per file (LOR-1971, LOR-1983).** `openUploadReader` (`packages/import/src/reader-process.ts`)
starts one process per upload or job (three at most at a time), kills it past 1 GiB of memory or
when one file takes over 60 s, and the caller closes it; the web app never calls
`ArchiveSourceReader` itself, and a new method that parses bytes is a request of
`reader-protocol.ts`. A failure of the process is an `UploadReaderError`: nothing catches it as
if a file had no content, and a new catch around a read rethrows it. A request waits 30 s for a
reader, so a new one that may be skipped passes `waitMs: 0`. A process and not a worker
thread, because a worker's `resourceLimits` count the JavaScript heap alone. The bounds give the
better message and stay: an archive holds thousands of files that are each inside a per-file
limit, so a new format or a costly step spends from the reader's one `UploadBudget`
(`packages/import/src/budget.ts`), calls `yieldToOthers` between files (which is also what
restarts the deadline), and gets a case with a time limit in `hostile.test.ts`, built as many
small files as well as one large one. A pattern that ends in `[^>]*>` or a lazy run up to a
closing tag is quadratic on unclosed tags: use `markup.ts`. In the built app the script is
`apps/web/build/reader/reader-child.js` (`vite.reader.config.ts`, named by `server/index.js`),
with `pdfjs-dist` left outside it: bundled into the server, pdf.js looks for its worker beside
the chunk, finds none and reads no PDF, which only the image boot's upload shows.

**Code that reads an uploaded file runs on the web process's one thread, so it takes time in
proportion to the file (LOR-2093).** A regular expression may not have two neighbours that can
take the same characters (`\s*\|?\s*`, `[a-z0-9]+[^<>]*`), nor a class that runs past the
character its match could start again at (`\[[^\]]*\]` over `[[[[`), and a string that grows
line by line is not tested again per line. `String.prototype.normalize` is quadratic on a run of
combining marks (6 s at 100 KB): pass it `boundedMarks(text)` from `@canonry/lang`.
`coverage-hostile.test.ts` is how to measure it: repeated characters alone and in pairs, and one
opener followed by a long run. Breaking such a guard to see its test fail makes that test run for
minutes, so whatever drives the mutation counts its own timeout as the failure and restores the
file. To print from a passing test (a measurement over a private corpus), add
`--disableConsoleIntercept`.

**`InMemorySourceReader` never closes, and the real upload reader does (LOR-2093).**
`cancelImportRun` closes it, so anything the runner reads after a GM's cancel throws
`UploadReaderClosedError`, which `startImportRun` swallows: a write that passes its test on the
in-memory reader is lost, and its page charged, in the product. Test a path that runs after a stop
with `openUploadReader` (`job-runner-stopped.test.ts`), and remember that `readAhead` delivers a
document's events late and its `usage` first.

**Which model runs which purpose is measured, not chosen.** `docs/models.md` records the
decision for `cheap`, `premium`, `multimodal` and `embedding`, with the numbers behind each
one and the cost of the alternative that was not taken. `packages/bench` is the harness that
produced it: it runs the product's own functions with a candidate swapped into
`model_config`, against a real gateway and a real Postgres, over a corpus of
the sample world rendered into every import format. It also carries the end-to-end runs for
import and the Loremaster. Do not change a `model_config` row without re-running it, and do
not add a provider to `KNOWN_PROVIDERS` without a measurement to point at.

**Running a bench case from a worktree.** `vera env with canonry-env` leaves no `.env` where
a worktree's bench reads it: export `AI_GATEWAY_API_KEY` from `vera secret get canonry-env`
instead. A full-tier import of the private notebook takes over ten minutes and its `score`
case (accept everything, two critics per labelled secret) longer still, so run it with no
deadline shorter than an hour, and name `BENCH_DATABASE_URL` (a database ending in `_bench`)
so that a run that dies leaves what it imported.

The import suite runs each case once whatever `--repeat` says (`maxRepeats: 1`): for a spread,
start the command again. And what `coverage.ts` calls left out is measured for free before any paid
run (LOR-2093): build `carriedBy` from the labelled names of a notebook page, all of them and then
the first third, and count the pages `worthAsking` asks about (each is a second paid question) and
the unread names `leftPassages` lists. A throwaway test does it, never committed, since it reads
private pages. The recall of the paid sample moves too much between runs to show a change this
small; one invented page of eight names on preview showed the silent miss it did not.

Three traps when a change to propagation is tried with the bench. `--case` takes its cases from
the `full` tier, so `edit` then drafts every planned entry instead of `standard`'s three, and
those numbers do not compare with a baseline. Most of what a notebook `edit` run costs is the
two critics judging drafts (1.26 of 1.65 USD on 27 December), which the plan's numbers do not
need: to work on the plan, replay `writePlanRationale` over the candidate graphs of a
`--keep-db` run, at a few cents for every edit of both worlds. And keep edits nobody has read for
the end: a plan prompt tuned on half the notebook's edits took its recall from 0.51 to 0.56 there
and from 0.74 to 0.56 on the other half, so it was shipped only once edits written afterwards
agreed (LOR-1978, B1089). `pnpm bench run`,
`compare` and `accept` measure quality, cost and latency against a committed baseline, on demand
and never in CI (`docs/bench.md`).
A bench run spends on the key production uses, so the credit balance's movement can include
production calls: the gateway states each call's own price in `providerMetadata.gateway.cost`,
and a `NODE_OPTIONS=--import` preload that wraps `fetch`, records that figure per call and throws
past a ceiling gives the run's exact spend and a hard stop (LOR-1297; on a quiet key its sum
matched the balance's movement to 0.0001 USD). Never pipe such a run into `head`: the broken pipe
kills the process after it has paid for its calls and before it writes its report (LOR-1297,
five Ask runs lost to `| head -3`). Send it to a file and read the file.

**Read a run's price before starting it.** A bench run prints what it billed, and the same suite
differs tenfold by world: on 2026-12-25 the edit suite cost about 0.15 USD on `valdoria` and
1.1 USD on the private notebook (`--world luca`), so two arms of two repeats on the notebook are
over 4 USD on their own. Price a comparison from a previous run's `billed` line first.

**A one-off Gemini call through the gateway needs room for its thinking.** Reasoning tokens count against
`maxOutputTokens`: a `generateObject` to `google/gemini-3.8-flash` capped at 4000 spent 3838 of them thinking and
failed with `finishReason: 'length'` and no object, paid for. Give it 16000 and
`providerOptions.google.thinkingConfig.thinkingLevel: 'low'`, and write each answer to disk as it lands.

## Working in a worktree, next to other agents

**The dev services are shared, and safe to share.** `pnpm db:up` starts Postgres (the
`pgvector/pgvector:pg18-trixie` image) on `127.0.0.1:55432` from `docker/compose.dev.yml`, once for
the machine: every worktree talks to that same one, because isolation happens inside it
rather than at the service level. The web app runs on the host, so restarting it never
touches a container. A dev Postgres still on the plain `postgres:18` image fails a migration
with `extension "vector" is not available`: `pnpm db:up` recreates it on the new image, on the
same volume.

**The dev Postgres is 18, and a volume written by 16 cannot be opened by it (LOR-1223).** A box
whose `canonry-dev_pgdata` still holds Postgres 16 shows `database files are incompatible with
server` in `docker logs canonry-dev-postgres-1` and a Postgres that never turns healthy. The
fix is to recreate the volume once, with nobody mid-run because every worktree shares it:
`docker compose -f docker/compose.dev.yml down -v && pnpm db:up`, then `pnpm db:migrate`, and the
`canonry_demo` again with `scripts/demo-reset.sh`. Every compose file in the repository sets
`PGDATA` to `/var/lib/postgresql/data`, because Postgres 18's image would otherwise keep data in
`/var/lib/postgresql/18/docker` and refuse a mount at `.../data`; the janitor below reads that
path.

**There is no `psql` on the host, and a database you expect may not exist.** `psql: command not found` is
the box, not the stack: reach the shared dev Postgres with `docker exec canonry-dev-postgres-1 psql -U canonry
-d <db> ...` (`createdb`, `pg_dump` and `pg_restore` the same way), and list what is there with
`select datname from pg_database where datname like 'canonry%' and datname not like 'canonry_test_%'` before
assuming `canonry_demo` or a sibling's `canonry_w<issue>_demo` exists. `canonry` itself can sit on an older
migration chain than your branch (it had only the baseline recorded on 2026-12-17), so a migration proof on a
"copy of the dev database" is a scratch database migrated to the migration before yours and filled by hand,
not a `createdb -T canonry`, which also fails while any dev server holds a connection to the template.

**Test state is isolated per run, by a suffix.** `packages/{db,ai,import,vector,indexing,media}`
set `TEST_DB_SUFFIX=$$` in their `test` script, and `packages/db/test/env.ts` turns that into
`canonry_test_<suffix>`. The suffix is load-bearing: the global setup drops the database,
recreates it, and terminates every other backend connected to it, so two runs sharing a
suffix kill each other mid-query, which reads like a `postgres.js` bug and is not one. The
default is `local`, so two `vitest` runs started by hand in two worktrees do collide unless
you set it. **`apps/web` does not set it for you, so pass it yourself**
(`TEST_DB_SUFFIX=w<issue> pnpm --filter web test`) whenever anything else is running: with no
suffix and no `TEST_DATABASE_URL` that suite runs against the **dev** database, migrated in
place rather than dropped, which is deliberate and also means an unsuffixed run writes where a
running dev server reads. `packages/bench` and `packages/eval` need none of this: neither has a
test that touches Postgres. CI sets `TEST_DATABASE_URL` explicitly and keeps one deterministic
name, and that variable still wins everywhere when it is set.

That last part was wrong in this file for a day, and the way it was wrong is worth keeping:
`apps/web` read only `TEST_DATABASE_URL` and `DATABASE_URL`, so the documented
`TEST_DB_SUFFIX=w<issue>` prefix was a silent no-op there and nine agents in one wave all
wrote to the dev database believing they were isolated. A convention a package ignores without
saying so is worse than no convention, which is why the app now reads the suffix too.

**And passing the suffix to those six packages is a no-op, which is fine but confusing.** A
package whose own script reads `TEST_DB_SUFFIX=$$ vitest run` reassigns the variable inside the
command, and an inline assignment beats an inherited one: `A=x sh -c 'A=y; echo $A'` prints
`y`. So `TEST_DB_SUFFIX=w<issue> pnpm --filter @canonry/db test` runs under the shell's PID
rather than under `w<issue>`, which is still a unique per-run database and therefore still
isolated. Nothing is broken; what is broken is looking for `canonry_test_w<issue>` afterwards
and not finding it. `npx vitest run` from inside the package honours an external suffix if you
actually need a named database to inspect. `apps/web` is the one that needs the prefix, because
its script does not set one.

**Nothing drops the suffix database afterwards, so a janitor does.** The global setup
drops and recreates the database it is about to use, but on purpose never drops it when
the run ends, because a failed run's database is the debugging the suffix convention
exists to enable. Left alone that means every test run in every worktree leaves a
`canonry_test_<suffix>` database behind forever, which by 2026-08-19 was 920 of them on
the shared dev Postgres. `scripts/test-db-janitor.sh` cleans that up on a schedule
instead: it drops a `canonry_test_*` database only once it has no live connection and its
data directory (`/var/lib/postgresql/data/base/<oid>` inside the container, the mtime of
which moves on every write and is the closest thing Postgres has to a per-database "last
used" signal) has not been written to in 3 days by default (`--days N` to change it,
`--dry-run` to preview). The `canonry_test_` prefix is the only thing it will ever touch:
`canonry`, `canonry_demo` and the rest of the hand-named databases in the section above,
plus every `canonry_w<issue>_demo` a worktree is using, do not match it and are never
candidates, not by a live-connection check but structurally. It runs from a cron entry
for the `dev` user on this box (`crontab -l -u dev`), once a day; nothing about it runs
in CI or touches a worktree's own database.

**The suffix is per run, not per file, and that is a second race.** Vitest's fork pool runs
a package's test files concurrently against that one database, so two files that drive the
same table through delete-all-then-insert clobber each other's rows, and the failure surfaces
as a flake in whichever file read last rather than as a collision. That is what #193 turned
out to be: `models.test.ts` and `generate.test.ts` both owning `image_model_config`, one
failure in 9365 iterations under deliberate load. The in-repo answer is a session-scoped
advisory lock the files take in `beforeAll` and release in `afterAll`
(`lockImageModelConfigForFile` in `packages/media/src/test-db.ts`, and the same shape already
existed for `model_config` in the audio tests), which works because each file's `Db` holds a
single connection for its whole run. A new test file that writes a table another file already
owns takes the same lock or inherits the same flake. The rule the four of these have earned,
since #658, #682, #691 and #737 were all found by a flake rather than by looking: an assertion
that counts rows the suite shares is a race, so scope it to something the test owns or lock it,
and prefer one that says which rows it found over one that says how many. #737 is the reminder
that owning the rows is not sufficient on its own, because its count was correctly scoped to
its own universe and still wrong, the product having scheduled those rows twice. And #764 is
the reminder that "which rows" has to mean the multiset: the fix for #737 put a set of entity
ids next to the count it had just made exact, and a set cannot see a duplicate at all, so when
the same test failed again the only assertion that noticed was the count, which says a total
moved and never which entry moved it. One row per id and how many of them is the assertion both
of those were standing in for, and it is the one to write first.

**Scoping the read is not owning the rows, and LOR-1371 is the case where every assertion was
scoped and the file still flaked.** `backfill-report.test.ts` read only the universes it
created, and failed on main's CI (`inFlight` 1 instead of 0) and under load in preflight,
because the writer was not scoped: `canon-save.test.ts`'s queues act on the whole
`universe_index_backfill` table. Its sweep inserts a `retry-after-dead-letter` row for any
universe whose newest row is `failed` and past the cooldown, its 10ms backfill poller claims any
`pending` row, and its model-swap tests settle every `embedding-model-changed` row with an
unscoped `update`. Looped 600 times in one process beside that file, the scenario failed 12 to
27 times, and the rows it left were each one of those three writes (a second row on the
universe that had given up; the `pending` row claimed, or `done` with `attempt_count` 0 and
`started_at` null, which is what an unscoped `update` leaves and what CI saw). The same
scenario holding the `model_config` session lock failed 0 in 600, and removing the lock from
either file brought it back. A file whose rows live in a table that file's queues sweep takes
`canon-save.test.ts`'s `model_config` lock, with a hook timeout longer than that file's run,
and a new test that adds a writer over a whole table is a reason to ask which other file keeps
rows there.

**The import queue takes any queued job of its database, so a file whose import has to run has a
database of its own.** `startImport` and the continue action end in `startQueuedImports`, in
whichever test process called them: a job claimed by a file that does not wait for it stays
`running` when that process ends, until its three-minute lease does. That reddened `main` on a
documentation-only commit (`first-screen.test.ts`, `running` after 20 s). A new test file that
queues an import and waits for it takes `createOwnDatabase` from
`apps/web/src/test-own-database.ts` and mocks `#lib/server/db.ts` to return it.

**A test that forces a race has two failure modes of its own, and #767 hit both in one evening.**
The technique this repo has settled on is to hold one actor at a seam, such as a row lock held
by a second connection or a hook in a test double, and drive the other one past it from there.
The first trap is that the seam is not always reached: an early return above it means the held
actor was some later one, and a test written to reproduce one write reproduces another, passes,
and still passes with the fence deleted from the code it was meant to be testing. Arm the seam
explicitly, and assert on the log line naming what was refused rather than only on the damage
not happening. "Something was held" is not the same claim as "the held observation was the one
that mattered", and only the second one is worth a test.

The second trap is the wall clock, and it is the one CI finds rather than this box. #767's fence
compares a lease's exact `lease_expires_at`, and the test that justifies comparing it rather than
the holder alone took two claims of one row back to back. Both compute `new Date(Date.now() +
60_000)`, CI's runner does both inside the same millisecond, and two identical timestamps mean
the second claim supersedes nothing: three green runs here, red on CI's first, on an assertion
that had nothing to do with the code under test. Anything that hangs off two timestamps taken in
quick succession has to make them differ by construction and then assert that they did, because
the degenerate case is a silent pass and this box is too slow to ever show it to you.

The rule that comes out of both, and #765 arrived at it independently: **prove a race test
discriminates by mutating the implementation, one clause at a time, and check each mutation kills
the test that names it.** Five mutations of #767's fence killed five different assertions, and
the first of those five is what exposed the test above as decorative. A green race test is
evidence of nothing until it has been seen to fail.

**Two more from #777, and the first one is why three agents in a row have now mis-measured a
flake in this area.** The load that produced it was **sustained concurrency against a shared dev
service**, not anything about the test, and an arm that starts a fresh process per scenario never
builds it: the single test run eight times came back 0 for 8, and 0 for 600 across parallel
single-scenario processes, both of which read as "this does not reproduce" and mean "I ran it
wrong". Forty scenarios inside one process with six processes at once reproduced it in a minute.
That service is one container for the whole box, so a wave running beside you is load you did not
add and cannot see, which is why the same command can be 1 in 8 for the agent who files an issue
and 0 in 600 for the agent who picks it up. Loop the scenario inside one process before
concluding anything, and when two arms disagree, **score both arms on the same samples**: the
before/after that settled #777 ran the old assertion and the new one over one set of 480
scenarios, which removed arm-to-arm variance from the comparison entirely.

And the other one, which is a whole class rather than a trap: **a flake can be the assertion
failing on correct behaviour, so check what the invariant actually promises before hunting the
tenth race.** #777 was filed as a sixth cell of #770's partition and was not one. `rowsPerEntity`
asserted that an entry gets at most one `canon_save_job` row; `backfill-store.ts`'s own first
restriction says an entry whose job completed without writing its point is still owed one, so a
second row there is the invariant holding. Nine fixes in this mechanism were real and the tenth
report was a comment and an assertion claiming more than the code ever did. The tell is a failure
whose captured state is _legal_ under the rules written down: dump the rows and read them against
the invariant before writing a fix, because a fix here would have been a guardrail 1 defect. The
cheap idempotency it suggested (skip the embed when the point already exists) would have fired on
the accept path, whose row is byte-identical to the backfill fan-out's, and dropped an accepted
proposal out of retrieval for good.

**`.env` is the compose stack's environment, not the test suite's.** Its `DATABASE_URL` names
the compose service (`postgres:5432`), which is correct inside that network and wrong from the
host, so the tests bypass it and default to loopback.
A fresh worktree therefore needs no `.env` to run `pnpm lint`, `pnpm check` or `pnpm test`;
it needs the dev services up, and it needs `pnpm install --frozen-lockfile` first (about
seven seconds from the shared store), because a new worktree has no `node_modules` and the
failure names the wrong thing: from `apps/web`, vitest prints
`[UNRESOLVED_IMPORT] Could not resolve 'vitest/config' in vite.config.ts`, which reads like a
broken config rather than a missing install. It needs the opposite discipline instead: a leftover exported
`DATABASE_URL` or `TEST_DATABASE_URL` outranks those defaults, so clear it rather than trust
the file.

**And "a leftover exported `DATABASE_URL`" is what an agent does to itself, because its shell
persists between steps.** The obvious way to set a demo database up is
`export DATABASE_URL=...canonry_w<issue>_demo` followed by `migrate` and `seed`, and that
export is then in the environment of every command run afterwards in the same session.
On 2026-08-24 that pointed `TEST_DB_SUFFIX=w725 pnpm --filter web test` at the demo database
instead of `canonry_test_w725`: the global setup never dropped it, so 288 fixture proposals
and 66 test-created universes shared one database, three tests in `canon-save.test.ts` failed
on counts, and the same file passed 17/17 when run alone. The failure looks exactly like the
fork-pool race two paragraphs up and is not it.

**That specific failure cannot happen any more, and the reason is worth knowing because the
habit it taught is still right for half the commands.** #759 found why it happened:
`vite.config.ts` seeded the workers with `process.env.DATABASE_URL ??= ...`, so an inherited
`DATABASE_URL` discarded the whole right-hand side and the workers ignored both `TEST_*`
variables while the global setup honoured them. Three of the eight combinations prepared one
database and queried another, and all three ran green, which is why nothing caught it for
eighteen rounds. Both consumers now call one helper, `apps/web/src/test-database-url.ts`, and
its order is `TEST_DATABASE_URL`, then `TEST_DB_SUFFIX`, then `DATABASE_URL`, then the dev
database, with an empty string counting as absent. So in the **web test suite** the suffix now
beats an export, and `TEST_DATABASE_URL` beats both, which is what CI has always assumed.
Everywhere else it still loses: `migrate`, `seed`, `pnpm dev` and every `psql` read only
`DATABASE_URL`, so set it inline per command
(`DATABASE_URL=... pnpm --filter @canonry/db migrate`) rather than exporting it. Worth knowing
that on this box you cannot see the ambient one anyway: everything the Paseo daemon starts
inherits `DATABASE_URL=...canonry`, which an agent's own tool shell does not have, so
`env | grep DATABASE_URL` there answers for the wrong process. A hub-launched `pnpm dev`
therefore ignores the repo's `.env` and uses the shared dev database. The tell that the old
trap already happened is a demo database that has grown universes nobody seeded. And the
`DATABASE_URL` rung has a sharper edge than "runs where you pointed it": the web suite's
global setup (`apps/web/src/test-global-setup.ts`) migrates in place only when the target is
literally named `canonry`, and **drop-creates any other name**, so an unsuffixed
`pnpm --filter web test` with `DATABASE_URL` pointing at a demo database does not merely
write into it, it erases it. That happened on 2026-08-25: one agent ran the full web suite
with `DATABASE_URL=...canonry_wux_demo` and no suffix, and six sibling dev servers lost
their database mid-wave. A demo database name never goes into a test run's environment;
the suffix is the only isolation a web test run needs.

**Two ways to drive the Loremaster with no gateway credential, and they cover different
things.** `COPILOT_DEV_MOCK_MODEL=1` swaps every `modelFactory` call in `apps/web` for a
`MockLanguageModelV4`, which is the one to reach for when what you want is a click-through:
Ask streams an answer, a question that asks for something to be written proposes an entry,
propagation, audit and Complete all answer too, and the table's "+ NPC here" quick action
drafts an NPC instead of always falling back to its scaffold (issue #793 - it used to build
its own model call outside this seam, so the env var never reached it).
Its own comment in `apps/web/src/lib/server/copilot.ts` lists what it does not reach, and the
short version is that every branch of it is a well-formed success, so nothing that only
happens when a model
gets it wrong can be reproduced with it. That is the second way: point `AI_GATEWAY_BASE_URL`
at a throwaway `node:http` server. `@ai-sdk/gateway` POSTs to `${baseURL}/language-model`,
says which kind of call it is in an `ai-language-model-streaming` header (`true` for
`doStream`, `false` for `doGenerate`), and for a stream pipes the SSE body straight through
as the AI SDK's own stream parts, so about thirty lines will serve a truncated answer, an
arbitrary finish reason or a malformed tool call with nothing in the app mocked at all, and
the real gateway client gets exercised on the way in. #678 and #698 both needed exactly that
and both re-derived it.

**CI is three tiers now (2026-09-06).** `python3 .github/kit/bin/preflight` (the workflow
kit's copy, so it works on any checkout; manifest at `.github/preflight.json`) runs the
expensive stuff locally before a push happens: lint,
typecheck, the full test suite against a real Postgres, the production build, the
docker image boot, the wasm reproducibility check and the four deploy-script checks, each
scoped by `preflight`'s own diff against `origin/main` so only what your branch can have
broken actually runs. The landing has two checks of its own there: `landing-test`, because the root test's scope does
not cover `apps/landing`, and `landing-links`, the external link check, which hits the network so
it never runs in CI (the root lint, typecheck and build already cover the landing).
A full preflight on a deploy-script change takes about six minutes (lint alone is over four), so
start it once with a timeout of 900 seconds or more; a default 300 second command deadline kills
it after the quick checks and the rerun costs the whole six minutes again. `python3 .github/kit/bin/preflight --list` shows what would run and
why before you trust it, and `python3 .github/kit/bin/preflight --install-hook` wires it
into `pre-push`, so a push right after a green run
costs nothing. On GitHub, a `pull_request` gets one cheap job (`gate`: lint, typecheck and
the unit tests, `pnpm --filter`-scoped to whichever of `apps/web`, `packages/db`,
`packages/vector` or `packages/import` the PR's `changes` job saw touched, or unscoped if
the lockfile or a root config did), plus `wasm`/`deploy-scripts` when their own paths moved,
plus `landing` (lint, check, unit tests and build of `apps/landing` with `pnpm --filter landing`, no
Postgres, only when the PR touches `apps/landing` and no root config), plus `kit` (the kit's
`kit.py check` and `pr_lint.py` on the PR's title and body) always.
`docker-boot` never runs on a PR at all any more. `push: main` runs every job unconditionally
-- no path filtering there, because that push is what gates the preview deploy in `deploy.yml`
and nobody is waiting on it the way a PR is. The one required status check is now the context
`ci`, an aggregate job that passes when every job it depends on either passed or was skipped:
a docs-only PR that skips every job above is exactly as green as one that ran all of them,
because `preflight` is what verified the real change before it was ever pushed.

**Regenerate the playbooks, or CI will.** `packages/import/src/playbooks.generated.ts` is
committed because the Docker image builds `apps/web` directly and never runs that package's
build. Its own `build`, `check` and `test` scripts regenerate it first; `gate`'s own
playbooks step (full-suite runs only) and `preflight`'s `playbooks` check both regenerate it
and then `git diff --exit-code` on it, so an edited `playbooks/*.md` with a stale generated
file is a red run either way.

**Scoping a check.** The root scripts are `pnpm -r --sequential`, so they cover every
package; scope with `pnpm --filter @canonry/<pkg> <script>`, because `pnpm test -- <path>`
does not scope (the root has no vitest config). `check` is `tsc` and `svelte-check`, which
read the whole graph and are whole-project by nature. A package whose tests need Postgres
pays the drop-create-migrate cost even for one test file. A vitest filter is a substring of the
path, not a glob: `'src/routes/w/\[universe\]/x.test.ts'` with escaped brackets matches nothing, and
with other filters on the line the run stays green without it, so name a route test by its file name
(`vitest run world-home`) and count the files in the summary. `gate` on a PR runs a `--filter`-
scoped lint, typecheck and test only; `push: main`, `preflight` and a PR that touched the
lockfile run the unscoped version of all three, plus build. `docker-boot` builds the image
and requests every major surface: nothing but `preflight`'s own `docker-boot` check and the
main-only CI job of the same name reproduce it, so do not report either as verified from a
`gate` run. It migrates with the image's own
`migrate/dist/migrate.js`: `packages/db/src/schema` must import no workspace package at run time
(types only), because in the image that is TypeScript under `node_modules`, which Node refuses, and
the deploy stops at the `migrate` service (27 December, #986).

**The root `typescript` is 6.x on purpose, and it is what makes `lsp` work at all.** The
eleven `packages/*` that typecheck are on `^7.0.2`, the native port, and stay there: that is
what `pnpm check` runs, and each package's `node_modules/.bin/tsc` resolves its own copy, so
the root version reaches none of them. What the root version does reach is
`node_modules/typescript/lib`, which is the only one of the three directories
`typescript-language-server` will look in that a pnpm repo actually has. TypeScript 7 ships
no `tsserver.js` at all, so with `^7.0.2` at the root every LSP consumer in this repo got
"Could not find a valid TypeScript installation" and no references, no rename and no
definition, which is what #570 hit when it wanted references before deleting an exported
field. `^6.0.3` at the root, matching `apps/web`, fixes that for any client with no
configuration file to know about. So do not "align" the root with the packages: that
reintroduces #585, and it fails silently, since an agent that gets no server falls back to
grep.

**The Svelte server's first answer costs 25 seconds, which is longer than `lsp`'s default
timeout.** `svelteserver` loads the whole `apps/web` project before it answers anything:
measured on 2026-08-24, a cold `references` on `ProposalDiffCard.svelte` took 26.0s and
25.9s and a cold `definition` on the same file 24.8s, while every request after that came
back in 0.1s to 0.2s. The default is 20 seconds, so the first call against a `.svelte` file
fails and the next one is instant, which is how #672 lost its references and mapped a
five-call-site component by hand: pass `timeout: 60` on the first request against a
`.svelte` file and nothing after it needs one. `rename` and `definition` pay the same cost
as `references`, and a timed-out `rename` writes nothing, which I checked rather than
assumed: one at the default against a cold server answered "LSP rename timed out after 20s
on svelte" and left `git status` clean. When it times out anyway, read the component graph
rather than reaching for grep, because grep misses the re-exports and the shadowing that
are the reason to ask a server in the first place, and a cross-file rename must never be
done from a text search.

**One migration per wave.** `pnpm --filter @canonry/db generate` numbers the next migration
sequentially and also writes `migrations/meta/_journal.json` and a snapshot. Two agents
generating at the same time produce the same number and both edit the journal, and no rebase
resolves that: the second waits for the first to land, then regenerates instead of
renumbering by hand.

**A migration that replaces a column cannot come out of `generate` in one step, and `--custom`
does not write the snapshot.** Dropping `entity.type` while adding `entity.kind_id` makes
`drizzle-kit generate` ask whether the new column is a rename, which needs a TTY and dies with
"Interactive prompts require a TTY" from an agent shell (piping `yes` through `script` hangs
until the deadline). `generate --custom` produces an empty `.sql` and a `meta/NNNN_snapshot.json`
that is a copy of the previous one, so the next `generate` would re-diff everything. What worked
(LOR-1230): generate the additive half first (no prompt), then the drop half as a second
migration, copy the second snapshot over the first's file with `prevId` set to the baseline's
`id`, delete the second `.sql` and its journal entry, and write the single migration by hand
(create, backfill from the old column, `SET NOT NULL`, drop). Leave a `check` constraint in the
schema before the second generate, or it is missing from the snapshot. The migration file name
is the first one's; the number is still the generated one.

**Two traps in a hand-written part of a migration (LOR-1231).** A `BEFORE` trigger runs ahead of
every `CHECK` on the row, so a rule that both a trigger and a constraint could refuse names the
trigger's constraint, not the `CHECK`'s: a transitive literal predicate came back as
`relation_type_transitive_chains` until the trigger skipped literals. And `symmetric` is a reserved
word in Postgres: drizzle quotes the column, a raw `select symmetric from ...` is a syntax error,
so quote it in a test or a psql line (`"symmetric"`).

**What a migration leaves behind for the next one in the same run.** The migrator runs every
pending migration in one transaction. A deferred constraint trigger that fired during a migration
leaves events queued, and a later migration's `ALTER TABLE` on that table then fails with "cannot
ALTER TABLE ... because it has pending trigger events": end the migration with
`SET CONSTRAINTS "<trigger>" IMMEDIATE;` (`0002` does, and `migration-predicate.test.ts` proves it).
And `ALTER TYPE ... ADD VALUE` is allowed in that transaction, but the new value cannot be read or
written until it commits: a later migration in the same run must not use `proposal_trigger`'s
`manual` (the same test pins the error), so one that needs it compares the column as text
(`"trigger"::text = 'manual'`) rather than against the enum literal. "Deployed one at a time"
is not a way out: a database left at an older migration (prod after the reset) catches up on
the whole chain in one run, which is how `0006` failed a prod rehearsal (LOR-1392).
`migration-chain.test.ts` applies everything after the baseline in one transaction on a filled
world, so a new migration that breaks the catch-up fails there.

**Moving data between tables in a migration (LOR-1233).** `drizzle-kit generate` stops on a
rename prompt whenever one table goes and another comes, and `drizzle-kit/api`'s
`generateMigration` prompts the same way; what does not prompt is `generateDrizzleJson(schema,
prevId)`, which gives the snapshot alone (write the SQL by hand, keep the journal's `when`
ahead of the last entry, and put `id` and `prevId` first as the other snapshots do). Three
more: a scratch table the migration needs across statements is a real table dropped at the end,
not `ON COMMIT DROP`, because the migration test runs one statement at a time in autocommit and the
temp table is gone before the next one; plpgsql ends an `IF` condition at the first `THEN`, so a
`CASE ... THEN` inside one has to be computed into a variable first (the error is a syntax error at
create time, position and all); and a trigger that checks a new table is created after the
`INSERT ... SELECT` that fills it, so the rows a migration moves are not judged by rules they
predate (`0003` does, and `migration-claims.test.ts` pins a relation the new rule would refuse).

**A number a trigger hands out, and a backfill that has to be provable (LOR-1234).** `entity_session_ordinal`
gives a session the next ordinal of its universe in a `BEFORE INSERT` trigger so that every writer gets one, and
three things about it are worth not rediscovering. The trigger takes `pg_advisory_xact_lock` on the universe first,
because two concurrent creations read the same maximum, and a writer that gives a claim an interval takes the
_shared_ lock on the same key (`claim_interval_lock_trigger`), so moving a session and ending a claim against it
serialise. A volatile plpgsql trigger does see the rows an earlier row of the same multi-row `INSERT` wrote, so
`insert ... values (a), (b), (c)` numbers 1, 2, 3 and no loop is needed. And a `BEFORE` trigger runs ahead of the
unique index, so a move that is both taken and crossing a claim bound answers with the trigger's constraint, not the
index's: the function that wants the plainer error (`setSessionOrdinal`) looks first. To prove a backfill rather than
assert it, the migration test reads the `UPDATE` out of the migration file and runs it against a world the real writer
produced (`migration-sessions.test.ts`), and mutating its `ORDER BY` has to fail it; do not copy the statement into
the test. Last, never hand `migrations/` paths to `prettier --write` yourself: the folder is in `.prettierignore`, but
only when prettier walks the tree, and naming `migrations/meta/*.json` on the command line reformats every snapshot
and the journal.

**Two traps in a migration test that writes jsonb or expects a constraint (LOR-1232).** A
`raw.unsafe('... $1::jsonb', [JSON.stringify(x)])` through postgres.js stores a jsonb _string_, because the
driver serialises the parameter again for the cast: a "refuses a malformed value" test written that way passes
for the wrong reason and a valid value is refused. Cast through text, `$1::text::jsonb`, and prove the accepting
case in the same file so a refusal cannot be vacuous. And `expectConstraintViolation` in `packages/db/test/helpers.ts`
takes the _promise_ (`expectConstraintViolation(db.insert(...), 'name')`), not a function returning one: a function
is awaited as a value, never throws, and the helper reports "the insert succeeded".

**Players read a copy (LOR-1583).** `/p`, its previews and a table caller of the read tools read
`revealed_entry` and `revealed_claim`, never the live entry, and
`packages/db/src/queries/revealed.ts` is their only writer. So anything new on a players' page has
to be copied at the reveal: `apps/web/src/routes/p/live-reads.test.ts` and
`packages/tools/src/live-reads.test.ts` run those reads as a Postgres role that may not select the
live columns or the kind, claim or predicate tables, and a query that reaches for one fails there.
And every writer of an entry's body calls `withdrawHiddenText` in its transaction. A raw
`update entity set body = ...` that leaves a fence in it (a demo or a test edit) does not, so the
`entity_body_secrets_pending` trigger hides the copy and the players' page reads as undiscovered,
which looks like a lost reveal and is the guard working.

**A nullable column whose old rows must stay NULL is two statements (LOR-1895).** `drizzle-kit
generate` writes `ADD COLUMN ... DEFAULT false`, which fills every existing row, so a column where
NULL means "nobody has said" (`claim.gm_only`) is edited by hand into `ADD COLUMN` followed by
`ALTER COLUMN ... SET DEFAULT`; the snapshot stays right. And a read outside the GM side may not
select `claim` at all (the `live-reads` tests run it as a Postgres role without that right,
LOR-1583), so anything a player's or a table caller's read has to know about a claim is mirrored on
`revealed_claim` (`kept`, kept in step by `syncKeptCopies`), never joined.

**The chain starts at `0000_baseline` (LOR-1224).** The first 58 migrations (0000 to 0057) were
squashed into one file that holds the schema and the seed rows they left behind, and the next
one generated is `0001`. A database that recorded the old chain cannot take it: `runMigrations`
says so and writes nothing, and the fix is to recreate the database (a dev database: drop it,
`pnpm db:migrate`; the shared dev Postgres holds `canonry`, `canonry_demo` and every
`canonry_w<issue>_demo`, so do it for each one nobody is using; deployed stacks: `docs/deploy.md`,
"Recreating a stack on the migration baseline"). A comment, a doc or a test that cites a
migration by number or file name below 0058 (`0025`, `0044_import_match_embed...`) means the
chain the baseline replaced, which is in git: `git log --diff-filter=A --format=%H --
packages/db/migrations/0000_baseline.sql` names the commit that added the baseline, and its parent
has every old file, with the comments that explained each seed row.

**A migration number is only as good as the branch's base, and `baseBranch: main` can lie.**
A worktree cut with Paseo's `create_workspace` branches off the source checkout's **local**
`main` ref, not `origin/main`, so a checkout nobody fast-forwarded hands every worktree a
stale base. On 2026-08-19 that put nine branches on a commit eleven behind, and the agent on
#290 read `packages/db/migrations` honestly, saw 0038 as the highest, and generated a 0039
that already existed on `main` as #284's. The number was wrong before a line of its migration
was written. `git fetch && git merge --ff-only origin/main` in the source checkout before
cutting a wave, and in the worktree check `git merge-base --is-ancestor origin/main HEAD`
rather than trusting the base you were given.

**Two PRs green apart can be red together, and only the merge commit says so.** With
`strict_required_status_checks_policy` false, which is deliberate because forcing eight open
PRs to rebase on every merge is real friction, nothing runs CI on the combination until it is
`main`. That happened twice in one wave: #312 renamed an export while #320 was adding a test
that imported the old name, and #314 removed two i18n keys while #319 was adding a component
that called them. Six PRs merged green and `main` had three typecheck errors, fixed in #324.
Do not turn strict on; instead, after the last merge of a wave, check the run on the merge
commit rather than on any branch, and treat a rename or an i18n key removal as a conflict
magnet even when git reports no conflict, because the collision is by name and not by line.

**`main` is guarded by one required status check, and only one merge method is allowed.**
The `protect-default-branch` ruleset's `required_status_checks` used to name two job
contexts directly (`Lint, typecheck, test, build` and `Build image and verify served
health`), which meant renaming or resharding either job meant editing the ruleset too.
Since the three-tier CI rewrite (2026-09-06) it names exactly one context, `ci`
(`strict_required_status_checks_policy: false`, deliberately, see the wave note above), and
every job upstream of it can be renamed, split or made conditional forever without a
ruleset ever changing again. `gh api repos/fiorelorenzo/canonry/rules/branches/main` reads
it back. What is not open is how a PR merges: `allow_squash_merge` is the only one true, and
both `allow_merge_commit` and `allow_rebase_merge` are false, so `gh pr merge --rebase` and
"Rebase merges are not allowed on this repository" and every commit on `main` is a squash
carrying its PR number. Write the PR body as the durable record, because a wave's individual
commit messages do not survive the merge. `delete_branch_on_merge` is on, so the remote
branch goes away by itself and `--delete-branch` is unnecessary rather than required. This
paragraph said the opposite of all of that until 2026-08-19, three methods enabled and
`delete_branch_on_merge` off, so read the repo rather than this file when it matters:

```bash
gh api repos/fiorelorenzo/canonry \
  --jq '{squash: .allow_squash_merge, merge: .allow_merge_commit, rebase: .allow_rebase_merge, delete: .delete_branch_on_merge}'
```

A green CI run on `main` deploys preview through `deploy.yml`, for the apps the merge
affected (`scripts/deploy/affected-apps.py`; `docs/deploy.md`, "Which apps a merge
deploys"): `apps/landing` reaches `landing-preview.canonry.io`, `apps/web` reaches
`preview.canonry.io`, a shared package reaches both and a docs-only merge reaches neither,
so whatever lands there reaches a real stack a few minutes later. Merging a wave one PR at a time queues one preview
deploy per merge, and `deploy.yml`'s concurrency group cancels the superseded ones, which is
expected rather than a failure to chase: 77 of the 265 preview deploys so far concluded
`cancelled`, 8 of them on 2026-08-24 alone, so the group does do what this file has always
said it does. Two things it does not say, and both cost me time on #712. It only cancels what
overlaps, so a deploy that fails in twelve seconds at the CI gate is over before the next one
starts and stays in the list as a real failure rather than being superseded away. And listing
deploy runs by `head_sha` attributes each one to `main`'s tip rather than to the commit it
actually deploys, which is how one commit looked like it had three preview deploys when the
earliest of the three was the previous commit's: the sha a run really deployed is in its own
log, on the line the resolve step prints as `deploying <version> (<sha>) to <stack>`.

**`git stash` is shared between worktrees, and it will swap two agents' work.** This is the
worst collision found so far because nothing about it looks like a collision: `refs/stash`
lives in the one `.git` directory every worktree of this repo shares, so it is a single stack
rather than one per tree. On 2026-08-20 two agents ran `git stash push` seconds apart to take
a before/after measurement, and each `pop` returned the other's diff: #412's two files landed
applied in #409's worktree and #409's four in #412's. Both noticed only because `git status`
listed files they had never touched. **Never `git stash` in a worktree while a wave is
running.** For a before/after, `git diff > /tmp/mine.patch`, then `git checkout -- <files>`,
then `git apply` to come back: purely local, no shared ref. `git show HEAD:<path>` reads the
old version without touching the tree at all, and https://preview.canonry.io is `main` a few
minutes old when what you need is a rendered baseline. If a pop has already gone wrong, the
lost entry is usually still a dangling commit: `git fsck --unreachable` and look for `WIP on
w<issue>`.

**And the worse version of the same lesson: `git reset --hard` in a worktree somebody else is
also in.** On 2026-08-22 round eighteen's #529 had two writers for most of the wave, and twice
while I was repairing the branch a `reset --hard HEAD` plus a `git merge origin/main` ran inside
that tree and threw away uncommitted repairs of mine, once silently enough that I only found out
by re-running `check` and seeing a property I had deleted come back. The reflog was the only
record: `reset: moving to HEAD` is what it looks like, and it names no author. The agent that
owned the issue denied both and its account was consistent with what it had actually run, a
scoped three-file `git checkout --`, so the honest conclusion is that a shared tree has no
attribution at all. Two rules come out of it. **Nothing uncommitted may live in a worktree while
another writer might be in it**: commit early, even a `wip` commit you amend, because a commit is
the only thing `reset --hard` cannot silently eat. And **when a tree turns out to have two
writers, take the work out of it** rather than negotiating turns: `git worktree add` a fresh one
from the pushed branch and finish there, which is what actually ended that incident after two
lost rounds of repair.

**Two more things collide between worktrees that are not the database.** The first is your own file
tools: a relative path resolves against the session's working directory, not the worktree, and
in the first parallel wave three agents wrote part of their change into the main checkout that
way. It happened again in round thirteen's two waves and again in round fourteen's, to five
more agents across the three, and every one of them caught it themselves within a few edits,
so treat it as the default failure rather than an unlucky one: absolute paths under your own
worktree for every read and edit, and check `git status --short` in your own tree after a
write when you are not sure. When it happens, say so immediately rather than reverting
somebody else's uncommitted work by reflex: on 2026-08-20 #408's whole change was sitting in
the main checkout, and the fix was one `git diff > /tmp/patch` there and one `git apply` in
the worktree, with nothing retyped. The symptom to recognise is an edit tool reporting success
while `git diff` in your worktree shows nothing: the write landed, in the other tree. And the
mechanism is not always a hand-typed relative path: twice in round sixteen it was an agent
copying `read`'s own abbreviated display header, `~/projects/personal/canonry-wNNN/...`, into an
edit header, where the tilde is not expanded and the rest reads as relative. Retype the real
absolute path rather than copying what a read printed back at you.
The orchestrator's half of that lesson is sharper: **never `git add -A` in the main checkout
while a wave is running.** On 2026-08-20 that swept three of #385's stray files into #399's
commit, and the fix was a `reset --soft`, a `restore` of the four files and a force-push on a
PR that had already been opened.

The second is the dev server: pick a port per worktree and announce it, because `vite` will
happily take the next free one and then you are reading a sibling's app. A signed-in browser
check used to be the thing that could not be parallelised at all, because cookies are scoped
by host and path and ignore the port (RFC 6265), so every dev server on `localhost` shares one
session and whoever signed in last wins. **Give each worktree its own loopback address and the
problem goes away**: `127.0.0.11`, `127.0.0.12` and so on are different hosts to the cookie
jar, they all exist on this box with no setup, and eight agents held eight independent
sessions at once through them in round thirteen. `--host 127.0.0.N --port 52NN --strictPort`,
and note that vite prints `Network:` rather than `Local:` for a non-loopback-default host, so
a readiness pattern matching `Local:` waits forever. The same goes for the port probe:
`ready.port` connects to `127.0.0.1` unless you also pass `ready.host`, so a server correctly
bound to `127.0.0.29:5220` is reported as never accepting connections while it serves 200s.
One trap in how those flags are passed:
`pnpm --filter web dev -- --host ...` works from an interactive shell, but from a supervisor
that takes an argv array the standalone `--` lands in the script's own arguments and vite
ignores everything after it, binds `localhost:5173+n`, and still prints a ready-looking
banner (hit on 2026-08-25: the server answered on the wrong host with the wrong database).
Pass the flags directly, `pnpm --filter web dev --host 127.0.0.N --port 52NN --strictPort`,
with no bare `--` anywhere in the argv.

The signed-in recipe itself, which every agent otherwise re-derives: create a
`canonry_w<issue>_demo` database, migrate and seed it, start the dev server against it (with
`BETTER_AUTH_SECRET` set to any string beside `DATABASE_URL` and `ORIGIN`: without it the server boots, but
`POST /api/auth/sign-up/email` answers a bare `500 Internal Error` and only the server's own log says why), create
the account through the app's own `POST /api/auth/sign-up/email`, grant it `owner` on the
seeded universes with one `INSERT INTO universe_member ... ON CONFLICT DO UPDATE`, then read
the `better-auth.session_token` cookie out of `curl -c -` and hand it to `uishot --cookie`.
`scripts/demo-reset.sh` is the same thing for the shared `canonry_demo`, and its ordering trap
is worth knowing: it drops the database the app is holding a pool on, so the app exits and the
script then waits for it to come back.
A dev server just started compiles each route on its first request, which outlasts a browser's
default navigation timeout: `curl` the page once before a browser opens it (LOR-1985).

**Running the MCP OAuth flow against a dev server (LOR-1246).** Better Auth is the OAuth provider
for MCP clients, and its tokens are bound to `<ORIGIN>/mcp`, so a dev server that wants to run
that flow needs `ORIGIN` set to its own URL (unset, the app assumes `http://localhost:5173`).
A client under development has no public HTTPS address for its Client ID Metadata Document, so
`CIMD_DEV_ROUTES=mcp-client.test=http://127.0.0.1:5346` answers that `.test` host from a local
server (refused outside the dev server). The MCP SDK refuses an `http` token endpoint unless it
is `localhost`, `*.localhost` or `127.0.0.1`, so a worktree on `127.0.0.N` serves itself as
`http://<name>.localhost:<port>` and `apps/web/scripts/mcp-oauth-flow.mjs` maps that name to the
loopback address for the SDK and for Chrome (`RESOLVE`). The script runs the whole flow with the
SDK's own `auth()` and a headless Chrome for the sign-in and the consent click; its header lists
the variables, and `PUPPETEER_CORE` points at the `puppeteer-core` uishot already installs.

**`/mcp` (LOR-1315) and how to prove it end to end.** `routes/mcp/+server.ts` serves the `@canonry/tools` registry through
`#lib/server/mcp/endpoint.ts` (Origin check, `withMcpAuth`, then the SDK's `createMcpHandler`, a fresh `McpServer` per
request), with the MCP adapter in `packages/tools/src/adapters/mcp.ts`. A client names the world with a `universe`
argument on each call (the protocol is stateless), a connection is limited to 60 calls and 20 proposals a minute counted
from `mcp_call`, and that table holds who, which tool, which world, how long and how it ended, never canon text
(decisions B58 to B66), for 90 days (B1070). `endpoint.test.ts` drives it with the SDK's own `Client` over the endpoint function, signing
tokens with the test auth instance, so it needs no socket. Against a running dev server, `mcp-oauth-flow.mjs` with
`TOKEN_FILE=...` runs the CIMD flow and keeps the tokens, then `mcp-client-e2e.mjs` connects with the SDK client, reads,
files `propose_claim` and finds it in the signed-in inbox (`/w/<slug>/proposals`, "From <client> (MCP)"); both read
`RESOLVE` and `CLIENT_PORT`, so a worktree uses its own loopback address and callback port. It is not Claude or ChatGPT:
whether a real custom connector completes the flow and lists the tools is a check only the owner can make. Two traps from
building it. The signed-in GM has to be an `owner` in `universe_member` (or `owner_user_id`) of the universe, which the
demo recipe's `INSERT ... ON CONFLICT` does, or the consent page offers no universe to tick. The universe also has to
have connected assistants on (Settings, Connected assistants, or `update universe set assistants_allowed = true`):
off is the default, and the consent page then shows it disabled. And a pinned
`expect(migrations).toHaveLength(n)` in an older migration test fails every time a migration is added: use
`toBeGreaterThanOrEqual(n)`, as `migration-proposal-origin.test.ts` does.

**And the recipe stops one step short of a computed-style read, which is what a state-dependent
defect needs**: #711 and #717 were both cases where the pixels were the claim and axe could not
reach the state. `uishot --cookie` takes the value and nothing else, so handing it a cookie
hides three things that bite the moment you want a `getComputedStyle`
rather than a picture. First, `curl -c` writes an `HttpOnly` cookie as
`#HttpOnly_127.0.0.27\tFALSE\t/\t...`, and the obvious way to parse a Netscape cookie jar,
skip every line starting with `#`, drops exactly the session cookie and keeps nothing.
The symptom is a signed-out 404 on a route you have already confirmed answers 200 under
`curl -b`, which reads like a missing `universe_member` grant and is not one: strip the
`#HttpOnly_` prefix rather than the line. Second, a cookie for an IP host wants `url:` and
not `domain:` in puppeteer's `setCookie`, and on a browser spawned with `app.path` that call
silently does nothing at all while CDP `Network.setCookie` works, so a spawned browser needs
the CDP one. Third, a spawn needs `--headless=new --no-sandbox` explicitly or the open times
out with no output on this box.

The reason to spawn one at all is `hover:`. Tailwind 4 wraps every `hover:` utility in
`@media (hover: hover)`, headless Chrome does not match it, and
`Emulation.setEmulatedMedia` **cannot** fake it: emulating `hover`, `any-hover` and
`pointer` together still leaves `matchMedia('(hover: hover)').matches` false, so a hover
state measured in the shared browser is silently the resting state. Only
`--blink-settings=primaryHoverType=2,availableHoverTypes=2,primaryPointerType=4,availablePointerTypes=4`
at spawn time flips it, and then `page.mouse.move` over the element's own box works and the
media query reads true. #718 found that and wrote it in a PR body, which is why #717 paid for
part of it again. The sibling trap from the same PR belongs next to it: a computed-style read
in the same tick as a forced state returns the pre-transition value on anything carrying
`transition-colors`, so wait a beat or the tinted thing you just triggered reads as
transparent.

**Formatting is a CI gate, and `pnpm check` does not stand in for `pnpm build`.** Two ways a
PR goes red after a clean `check`. The Lint job is `prettier --check .` plus `eslint .` per
package, so one unformatted file you touched is a red run on its own: run
`pnpm --filter <pkg> lint` before committing and fix with `npx prettier --write` on your own
files only, from inside `apps/web` for a Svelte file, since the plugin resolves from the
package rather than the root. And SvelteKit allows only its own named exports from
`+server.ts` and `+page.server.ts` (`GET`, `POST`, `load`, `actions`, and anything prefixed
`_`); `tsc` and `svelte-check` are happy with a helper exported for a test, and the build
fails. Two agents in round thirteen shipped that same red build within an hour of each other,
one from `ask/+server.ts` and one from the settings page's own `+page.server.ts`, where the
symptom was a 500 in the dev server rather than a type error. Run `pnpm --filter web build`
once before pushing anything that touches either kind of file.

**`eslint .` over `apps/web` takes minutes under a wide wave.** Eight worktrees linting the
same graph at once pushed one run past seven minutes and another past a 300s tool timeout,
which reads like a hang and is contention. Scope eslint to your own files while you work and
let CI run the package.

**`gh`'s PR and issue-comment commands are GraphQL, and GraphQL is a shared quota.**
`gh pr create`, `gh pr merge`, `gh pr edit` and `gh issue comment` are all GraphQL,
and the account-wide budget is 5000 points an hour, not per repo. A wave that mixes
those with other GraphQL calls can exhaust it, and every later call then fails with
"API rate limit already exceeded" while REST still has its full 5000. `gh api
rate_limit` says which budget is gone, and it is worth checking before a long PR
pass rather than after. The REST equivalents keep working when the GraphQL budget
is empty:

```bash
gh api repos/$OWNER/$REPO/pulls -f head=BRANCH -f base=main -f title='...' -F body=@body.md
gh api --method PUT repos/$OWNER/$REPO/pulls/N/merge -f merge_method=squash
gh api --method PATCH repos/$OWNER/$REPO/pulls/N -f body="$(cat body.md)"
gh api --method POST repos/$OWNER/$REPO/issues/N/comments --input comment.json
```

`--input` wants a JSON file. Note that one trap in measuring any of this: a call
refused for rate limiting still returns, and the counter moves by one, so probing
a call's cost while the budget is already gone reports 1 point for something that
normally costs far more. Measure just after a reset, never near the floor.

## The UX decisions live in `docs/ux/`

`SPEC.md` says a proposal shows its evidence and never where the evidence sits, and it
is quiet about the interface on purpose. That used to mean drawing the open questions as
59 hand-built HTML artifacts under `docs/ux/`, one per surface. That set answered every
question through round eighteen, and once it had, it was deleted rather than kept frozen
(#633): the drawn options are readable forever in git history at `c84c8f8`, and
`docs/ux/SURFACES.md` and `docs/ux/RUBRIC.md` now carry the surface inventory and the
review rubric the guardrails turn into, the two pieces of `index.html` that were still
live rather than historical. A new UX question is not built by hand here any more: it is
shown as an artifact.

**An artifact is how Lorenzo sees an option, and it is never kept.** The agent draws the
options as one self-contained HTML page on Canonry's own tokens, publishes it with
`agent-artifact publish` (`skill://publishing-artifacts`), and sends him the link he opens
on the Artifacts page in Vera. Both options have to be defensible, and the question has to
be answerable with one letter. When he answers, the decision is written where it belongs
(for a Canonry UI question, a row in `docs/design/DECISIONS.md`) and the artifact is closed
with `agent-artifact close <slug>`, which deletes it; one nobody closes is deleted after 14
days. Claude Design was retired on 2026-10-19 (LOR-619): do not open or regenerate a project
there. The `canonry · <surface>` projects and the `Canonry Design System` project that
exist are left alone, and nothing new is drawn in them.

**The answer lives here, never in a drawing.** `docs/design/DECISIONS.md` opens with a table,
one row per decision (`ID`, `Round`, `Question`, `Answer`, `Rule it creates`), and that table
is where a decision lives now. Moving one means editing that row and saying so on the issues
it blocks. `docs/ux/assets/ux.js`'s register, which used to drive the 59 artifacts' head,
breadcrumb and prev/next, was deleted with them on 2026-08-23 (#633); nothing in the tree
depends on it any more.

**Round twenty-three (rows LV1 to LV6, 2026-12-31) puts Canonry in motion and wins over round
twenty-two.** It is being built in the Linear project "Make the site and the product move": a
surface not rebuilt yet still follows the RD rows, and a rebuilt one follows the LV rows.

**Round twenty-two (rows RD1 to RD15, 2026-12-21) redesigns the whole product and wins over
any earlier row it disagrees with.** It is being built card by card in the Linear project
"Redesign every surface on one design system", so until that project closes the code still
follows the old rows where a surface has not been rebuilt: read the RD rows before touching
any page, and do not restyle a page on the old ones.

**An implementation starts from the decision row and the token layer, never from the
artifact's CSS.** An artifact is a drawing, and its stylesheet is not the product: two canvases
measured on 2026-08-23 carried 163 and 168 raw hex literals between them and zero
`var(--token)`, every one of them a colour the repo already had a token for and none invented,
which is exactly why the values transfer and the token layer does not. #621 is the standing
cost of pasting one in anyway. `uishot --axe --fail-on serious` and `uislop` still gate the
result, because an artifact was never the product.

**`docs/ux/REFERENCES.md` is the other input**, added 2026-08-22: eleven files under
`docs/ux/references/`, one per cluster of surfaces, each a list of named mechanics from real
products with the URL that was opened to check the claim, what to take, and what does not
survive our guardrails. It exists because seventeen rounds of looking at our own preview can
only ever improve what is already there. Nothing in it is a decision, and four of its
recommendations touch a decision on record, so it is read before a redesign and quoted in an
issue, never applied on its own authority.

## Design and UI

Follows the shared UI pipeline (`ui-brief-first`, `ui-design-tokens`, `ui-visual-review`;
`uishot` renders, `uislop` scores).

- Words: rows TX1 to TX3 of "The words of the product (LOR-2230)" in `docs/design/DECISIONS.md`: as few as possible, "world" (never
  "universe") in anything a person reads, and no partner named where Canonry acts through it.
  Never run `prettier --write` on `DECISIONS.md`: it realigns every table, so add rows by hand.

- `pnpm dev` (vite) needs Postgres up first: `pnpm db:up`
  (`docker/compose.dev.yml`), plus a `.env` (copy `.env.example`) with at least
  `DATABASE_URL` and `BETTER_AUTH_SECRET`, since `#lib/server/auth.ts` has no insecure
  fallback for the secret. No dev port is pinned; pick a free one per the worktree
  convention above.
- Screenshot `/dev/ui` first: it renders every shadcn-svelte component in both palettes
  side by side, needs no signed-in session or seeded universe, and is the lightest route
  once the db is up.
- Tokens: `packages/tokens/src/tokens.css`, the package `@canonry/tokens` (MIT, so the
  landing can import it), which `apps/web/src/routes/layout.css` and
  `apps/landing/src/routes/layout.css` both `@import` after `tailwindcss`. `@theme`
  declares the token names Tailwind generates utilities from, and since #738 the palette's
  literals are not in it: they live in `:root` inside `@layer theme` as `--light-*` and
  `--dark-*`, and the four scopes that declare the palette all reference those rather than
  restating a hex (`@theme` itself for the light default, `[data-theme='dark']`,
  `[data-theme='light']`, and the `prefers-color-scheme: dark` fallback). Changing a token
  there changes both apps; the landing used to hand-copy this file and the copies drifted
  (LOR-1326). What stays in `apps/web`'s own `layout.css` is shadcn plumbing only
  (`tw-animate-css`, `shadcn-svelte/tailwind.css` and the `*` border default), and `packages/tokens/test/consumers.test.ts` fails if an app restates a palette
  literal or a dark scope. A raw hex in a component is a violated rule (`I9 = C`,
  `docs/design/DECISIONS.md`), not a style choice. An app that imports the tokens serves
  `static/fonts/*.woff2`, `OFL.txt` and `OFL-inter.txt` itself, because `tokens.css` names
  them by absolute URL (both apps preload the two roman faces); the same test holds the
  copies byte equal.
- The design is round twenty-two's (RD1 to RD15). Literata (`font-serif`, `font-display`)
  is for what a person reads: entry names, page and section titles, entry prose, quoted
  sentences, diffs. Inter (`--font-sans`, the body face) is for what is pressed, filled in
  or scanned. The type roles are `text-figure`, `display`, `hero`, `page-title`, `head`, `title`,
  `prose`, `body` and `meta`; a size outside them is a violated rule. A primary action is ink
  (`bg-primary`), "you are here" is leather (`bg-selected`), and amber (`*-lore*`,
  `line-proposed`, the `lore` badge) is the Loremaster's alone:
  `packages/tokens/test/loremaster-hue.test.ts` lists the files that may use it. The line
  grammar is shared utilities: `line-name` (canon), `line-proposed` (dashed), `line-derived`
  (dotted), `highlight-selected`. LV1: surfaces are told apart by fill, never by a border or a
  shadow (`bg-panel rounded-surface` on the `bg-paper` ground, `ui/card`); a floating one takes
  `float-edge`, a rim of the ground; a control takes `bg-control`, the fill that differs from
  what it stands on; a field keeps `border-edge` (3:1). `flat.test.ts` and `contrast.test.ts`
  hold the shadows and the pairs.
- `/dev/ui` (issue #147) is the `/design` gallery: a fresh repo without one should add
  exactly this, a dev-only route enumerating every component and state, not a product
  surface.
- Dark mode is real and whole-app (`G1 = B`), toggled via `[data-theme='dark']`, so a
  light/dark screenshot pair should differ, not come back identical. The theme is also a
  cookie (`canonry_theme`), which is what a signed-in shot needs when the account has chosen
  one: `uishot --theme dark` sets the media preference, and if the app has a stored choice
  the cookie is what actually decides, so pass both rather than wondering why the pixels
  came back light. The
  table is the exception (LOR-1600): it is dark whatever `uishot --theme` or the account says, and
  `--cookie canonry_table_theme=light` is what turns it light.
- **The two darks render the same thing now, and this paragraph said the opposite until
  2026-08-25.** `tokens.css` wires the dark palette twice on purpose (#137), once under
  `[data-theme='dark']` for an explicit choice and once under a `prefers-color-scheme: dark`
  block scoped to `html:not([data-theme])` for "Match system", and the `dark:` variant named
  only the attribute for eighteen rounds, so on the media path every `dark:` utility in the
  app was inert. That was true when #730 wrote it here and #739 fixed it hours later: the
  variant carries both branches now. Measured on `/auth/sign-in` across the six states that
  matter (OS dark or light, cookie absent, `dark`, `light`), the three dark states all
  resolve the dark `--color-paper` with the field fill, and the three light states all
  resolve the light one with no fill at all. So one dark run is enough again, and the
  thing to point at is `packages/tokens/test/dark-mechanism-parity.test.ts`.
  `app.html`'s two `<meta name="theme-color">` follow the chosen theme too: the server and
  `applyThemePreference` rewrite their `media` (#740). `static/favicon.svg` keys off the
  media query alone and is right to: it is a separate document with no access to the
  attribute, so that one is not a bug to file.
- **`/dev/ui` cannot reproduce an `<html>`-level theme defect**, which is awkward because
  this section opens by telling you to shoot it first. Its two panes are
  `<section data-theme="light">` and `<section data-theme="dark">`, so the dark pane matches
  the attribute branch whatever `<html>` says, and the element that actually moves is the
  _light_ pane's, which is also the first `[data-slot="input"]` in DOM order: a
  `querySelector` on the gallery measures the right thing for the wrong reason and a reader
  cannot tell which. `/auth/sign-in` has real controls, no `data-theme` sections and no
  session, and is the cheapest honest surface for anything about the two paths.
- **An axe sweep against the vite dev server can silently audit an unstyled page.** Firing a
  run of Chrome instances back to back after touching a CSS file means some pages are
  audited before the stylesheet applies, and the two halves of the output fail differently:
  the structural findings (`region`, `skip-link`, `heading-order`) survive and every colour
  finding disappears, so the run reads as clean rather than as broken. #739's first
  before/after matrix reported zero `color-contrast` findings on a tree it had just measured
  as failing. Gate on the stylesheet rather than on the navigation: fetch the compiled CSS
  over HTTP and refuse to start until it carries the expected rule count, or under
  `pnpm dev`, where vite injects it through JS and there is no stylesheet URL to fetch,
  assert a resolved token is non-empty before every read. Then wait on a control selector
  per shot.
- **A pixel diff of this app needs `document.fonts.ready` and a same-state control, or
  Literata's own swap reads as the defect.** Literata and Inter are self-hosted with
  `font-display: swap`, so a capture taken before the woff2 lands shows the fallback face,
  and on a text-heavy surface that is 5 to 7 per cent of the pixels with near-maximum
  channel deltas: larger than most real findings. `tokens.css`'s `size-adjust`
  fallback-metrics block stops the swap _moving_ the text, which is a different thing from
  stopping it repainting, so a stable layout is not evidence of a stable image. #739 chased
  33294 differing pixels on `/auth/sign-up` as a possible second two-darks divergence, and
  the same state shot twice differed by exactly the same 33294, same bounding box, same
  maximum delta, with no computed style differing on any of the page's 86 elements. **So
  shoot the same state twice and compare against that number rather than against zero**: a
  comparison equal to its control is a difference of nothing, which is a claim worth making,
  and it is the only one available when the noise floor moves per run. Awaiting
  `document.fonts.ready` plus a `setTimeout` and two `requestAnimationFrame`s reached a hard
  zero on `/dev/ui` and `/auth/sign-up` and did not on `/auth/sign-in` in the same run, so
  the control is not optional.
- **A native `<dialog>` is not centred in this app**, and the cause is not in our code:
  Tailwind 4's preflight sets `margin: 0` on `*`, `::before`, `::after` and `::backdrop`,
  which is the margin the user-agent stylesheet centres a modal `<dialog>` with. Three of
  them shipped pinned to the top-left corner before anybody looked (round thirteen R2,
  #377). Use the vendored `ui/dialog`, which is centred, traps focus, locks the scroll and
  animates on the motion tokens, and remember that its accessible name comes from
  `Dialog.Title`: a bare `<h3>` inside it leaves the dialog unnamed and axe says so.
- Motion is a system, and `prefers-reduced-motion` is honoured at the system level
  (`Q6`, RD6): five durations named by what happened (press, change, panel, trace,
  spring), three easings, one reduced-motion rule in `tokens.css`, and
  `docs/ux/MOTION.md` as the pattern a component follows. A hardcoded `duration-200` is a violated rule the same way a raw hex
  is. Reduced motion means nothing travels, not that nothing happens, so verify it by
  emulating the preference (CDP `Emulation.setEmulatedMedia`) rather than by reading the
  media query, and expect the two runs to differ.

**The accessibility sweep is a manual gate and #719 is where it recurs.** Nothing in CI
runs axe, and that is the considered answer rather than an omission: a real audit needs a
signed-in session, a seeded database with a non-empty review queue and a real conversation
in it, and a dozen states that only exist after a click, so a CI job could only ever cover
the signed-out surfaces, which are five of the thirty. What it costs when done properly:
one `uishot --axe` per surface per viewport (the tool audits only the last viewport in
`--viewports`, which is what made every "clean at 390, 768 and 1440" in this repo's history
a 1440 run), times both palettes. It used to ask for a second pass in chosen dark on
anything with a form control in it, and #739 removed the reason: the two dark paths now
render identically, so the cookie changes nothing an audit sees. The numbers here predate that
fix and include it. That was 66 invocations and about seven minutes of wall clock for the
first pass on 2026-08-24, three passes in total, and it found four defects across three
surfaces that eighteen rounds of desktop-only runs had not. So: **re-run it at the end of a
round that reshaped a surface, and write the numbers into #719**, which stays open as the
sweep's own record. The driver, the state-seeding script and the DOM-driving scripts for
the drawer, the dock, the palette, the switcher and the dialogs are in that issue's PR
description, so the next pass starts from a recipe rather than from scratch.

**Read the whole axe output, not the exit code.** `--fail-on serious` has now been the
reason three separate defects sat unnoticed (#672's `heading-order`, and #728's `region`
and `skip-link`), because all of those are `moderate`. Use the gate to fail a script and
read the `moderate` and `minor` lines yourself before saying a surface is clean.

## Deployment

Two isolated stacks on prodbox, `preview` and `prod`: separate database, secrets and
subdomain. Two containers each (web, Postgres). Each app
releases on its own tag, `app-vX.Y.Z` for the product and `landing-vX.Y.Z` for the landing
(`apps.json` `tagPrefix`, `scripts/deploy/resolve-release.sh`); the old bare `vX.Y.Z` tags are
history and trigger nothing, never delete or move them. A tag triggers the deploy of its app
alone, which refuses a tag whose CI run is not a completed
success; a version on `/healthz` is the app's own tag, or `git describe` against its tags
(`app-v0.9.0-12-gabc1234`) on preview; `releases/<sha>` immutable with a `current` symlink, health gate comparing
the served version against the built artifact, `DEPLOYED.json` as the record of what
is live. Details in `SPEC.md` §12.

## The landing (apps/landing)

`apps/landing` is the public page at `canonry.io`: SvelteKit with `adapter-node`, in English and Italian, with the routes `/`, `/pricing`, `/docs/export`, `/privacy`, `/confirm/[token]` and `/newsletter/[token]`, and an `/it` equivalent of each except `/confirm`, plus a waitlist form. Its package name is `landing`, so `pnpm --filter landing <script>` works. It is imported from the old `canonry-landing` repository as a squash (the full history stays in that archived repo) and its releases will be tagged `landing-vX.Y.Z`, the first being `landing-v0.5.0`.

It stays MIT, with its own `LICENSE` inside the directory, while the rest of the repository is AGPL-3.0. Keep it that way: it is a marketing site meant to be reusable, and code from here must not flow into it or the other way round without a licence check. The workspace packages it may depend on are `@canonry/tokens`, which exists so the two properties share a palette, and `@canonry/map`, so the site can open with the same map. Both are MIT as well; do not add a dependency on any other workspace package, and keep both free of AGPL code.

It has its own Postgres, separate from the product's, holding the real waitlist signups. That is personal data: never reset, drop or migrate it away, and never point a test at it. `pnpm test` never touches Postgres (the waitlist tests pass a fake client). Migrations are plain SQL in `apps/landing/migrations` and are applied with `pnpm --filter landing migrate` (`scripts/migrate.mjs`, against `DATABASE_URL`) and, on every deploy, by the compose file's one-shot `migrate` service before `landing` starts (LOR-1333), so a new migration reaches a stack by shipping it; each file is recorded in `schema_migrations` and runs once. Run the local stack with `docker compose -f apps/landing/docker/compose.yml up -d --build`: its project name (`canonry-landing-dev`) and its ports (55195 for Postgres, 5195 for the app) are hardcoded, so two worktrees running it at once reattach to the same containers. Run it in one worktree at a time.

Its prod ships from this repository on `landing-vX.Y.Z` tags (LOR-1328), into the stack the old repository used (`/opt/apps/canonry-landing/prod`, project `canonry-landing-prod`, same database); the cut-over runbook is in `docs/deploy.md`. `apps/landing/scripts/deploy` is the old repository's own tooling and nothing here runs it. It listens on `127.0.0.1:5195` on prodbox behind Caddy, with `ORIGIN=https://canonry.io`; 5196 and 5296 are the product's own prod and preview web. Its preview stack ships from this repository through `deploy.yml` (LOR-1327): `https://landing-preview.canonry.io`, `/opt/apps/canonry-landing/preview`, `127.0.0.1:5295` with its Postgres on `5439`, an empty database of its own and no mail keys; the stack is described in `docs/deploy.md`. Its design tokens are `@canonry/tokens`, imported from `src/routes/layout.css`, so they are the product's by construction (LOR-1326). Its Dockerfile in `apps/landing/docker` was written for a standalone repo with no workspace dependency, which is no longer true; LOR-1328 has to account for `packages/tokens` when it rewrites that build.

## Licence and contributions

AGPL-3.0, and contributions require the CLA in `CLA.md`. Two consequences worth
holding in mind:

- Apache-2.0 code (Spole) can be consumed here; **code from here cannot flow back
  into MIT repositories** such as loombox. Anything meant to be shared between
  projects belongs in Spole, not in Canonry.
- `apps/landing`, `packages/tokens` and `packages/map` are MIT, each with its own `LICENSE`.
  Nothing AGPL may flow into any of them.
- Do not add a dependency whose licence is incompatible with AGPL-3.0
  distribution.

## Linear is the source of truth for where the work stands

Current state and future roadmap live in **Linear** (`linear.app/fiorelorenzo`,
team `Lorenzo Fiore`, identifier prefix `LOR`, so an issue is `LOR-<n>`), not in
this file, not in the spec, and not in a chat transcript. `SPEC.md` says what
Canonry is, Linear says where it stands. Keeping it current is part of doing the
work, not paperwork at the end.

**The procedure is the workflow kit's.** How a card is filed, moved and written, how a
branch, a commit and a pull request are made, and the independent review before merge are
the skills `linear-ticket`, `linear-content` and `pr-creation` in `.agents/skills/` (a
copy for Claude Code is in `.claude/skills/`). Their data (tracker, commit types and
scopes, PR sections, merge method, required check) is `.github/workflow.json`. `ci` checks
it: `kit.py check` for the copies, `pr_lint.py` for a PR's title and body. A gate
(`.github/kit/bin/linear_gate.py`) refuses a malformed Linear write in Claude Code and in
omp before it is sent. Do not edit the kit's files here; they come from
`tooling/workflow-kit/` in letsrebase/rebase and are replaced by a sync
(`.github/kit/README.md`). This repo's own steps for a PR are in
`docs/agents/pr-creation.md`.

**If you have no skills loaded, the rules in five lines:**

1. A Linear card exists, in a project and a milestone, before the branch does; move it to
   `In Progress` before writing code.
2. One card is one agent run, one worktree, one PR.
3. Conventional Commits in the first person, English, no em dash; the last line of the
   commit body is the card, `LOR-<n>.`.
4. The PR body keeps the four sections of `.github/PULL_REQUEST_TEMPLATE.md` (Screenshots
   is never deleted) and ends with `Linear: LOR-<n>.`.
5. Squash merge once `ci` is green; the card moves to `Done` only against evidence.

**What is true of this repo's board.**

- The repo is the Linear **initiative** `canonry`: permanent, the product's standing
  view. Under it, a **project** is a release or a body of work with an end, closed when
  it ships, named for the work it does: `Make the engine real` and `Make the product
sellable`. What used to be an epic issue is a **project milestone**, not an issue.
  A parent issue stays only for a deliverable that splits into sub-deliverables within a
  single agent run's reach.
- Statuses are `Backlog`, `Todo`, `In Progress`, `In Review`, `Done`, `Canceled`.
  PR automation is not configured: set `In Review` by hand when the PR opens (Linear
  links PRs through the branch name and hosts no review itself) and `Done` only when
  the change is merged and verified, not when the code is written. Merged but something
  still open: say so in a comment and leave it `In Progress`.
- Priority (`Urgent` / `High` / `Medium` / `Low`) and estimate are Linear's own fields,
  not labels. Set both on anything you file, and never invent a value that is not
  already an option.
- **File the work you discover.** When something real surfaces mid-task, open an issue
  for it instead of silently widening the current change, and say in the current issue
  that you split it out, with a link.
- **An issue is one agent run, one PR, one worktree.** That equivalence is load-bearing:
  it is what makes the worktree removable at the end of a run and the PR reviewable.
- Labels: the `repo` group's child is `canonry` on everything filed here (siblings:
  `pitchbox`, `sazio`); exactly one `type` label (`feature`, `fix`, `refactor`, `test`,
  `chore`, `ci`, `docs`, `design`, `security`, `spike`). `area:*` stays a set of flat
  labels rather than a group because this is a pnpm monorepo and one issue often needs
  more than one area. `flagship` is the only other flat label; parallel safety is two
  labels, `parallel:yes` and `parallel:no`, never a bare `parallel`: one label would
  conflate "must not run concurrently" with "never assessed", and the absence of both
  is that third state, assessed at wave time rather than assumed safe.
- `area:*` values here: `canon`, `copilot`, `import`, `index`, `media`, `table`,
  `players`, `web`, `billing`, `deploy`, `docs`. Add one only when the surface really is
  new (and add it to `.github/workflow.json` in the same change).
- **Every issue sits in a project and in a milestone, with no exceptions**, and an issue
  filed in the middle of another issue's run is not exempt. If no milestone fits, create
  one in the project that owns the work rather than leaving the issue loose.
- The old GitHub Project board and every closed GitHub issue stay where they are as a
  read-only archive. Nothing syncs between it and Linear in either direction, and a
  two-way sync must never be added.

**Pull requests, what is specific here.**

- **Scopes** for a commit or PR subject are the `area:*` labels above, plus `agents` for
  this file, `db` for `packages/db`, `ci` for the workflows, and the other package names
  and tiers listed in `commits.scopes` of `.github/workflow.json`. Scope is optional.
- **Required check**: the aggregate `ci` context, enforced by the `protect-default-branch`
  ruleset's `required_status_checks` rule; `kit` is one of its needs.
- **Merge**: `gh pr merge <n> --squash --delete-branch`, the only method
  `require-pull-request` allows (`--auto` works too, `allow_auto_merge` is on). Local
  `main` has to be reset afterwards; see `docs/agents/pr-creation.md`.

## Two metrics decide whether this product works

Instrument them from the first commit that touches their subject, because neither
can be reconstructed later:

- **Accept rate of propagation proposals.** Below a threshold the copilot is noise,
  and that matters more than the number of entries created.
- **Time from import to first accepted proposal.** The product loses to Obsidian if
  first value takes an hour.

`SPEC.md` §14 lists the rest, including the two harnesses (a corpus of test worlds
with expected propagations, and the matching benchmark of §6.4) that have to exist
early to mean anything.

## Writing style for anything repo-facing

Issues, PRs, commits, comments and reviews are written in first person as Lorenzo,
in English, in plain prose. No em dashes, no "not just X but Y", no puffery, no
emoji. Follow Conventional Commits for commit messages. Be specific: name the file,
the symbol, the observable behaviour.
