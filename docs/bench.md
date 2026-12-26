# The bench

One command measures what Canonry does for a GM, on real worlds, and says what got better, what
got worse, what it cost and how long it took. It spends real money (the same credit production
spends) and takes minutes to hours, so it runs on demand from the devbox and never in CI.

"Sample" is the invented world in the repository (and a few public corpora); "notebook" is a real
private OneNote notebook of about 90 Italian pages. The notebook's labels were checked against its
pages on 26 December (below); the numbers in this document that concern the notebook were measured
with the unchecked drafts.

## The notebook labels

A model drafted them; on 26 December another one (Claude Sonnet) read all 88 pages, wrote what it
expected on each before opening the labels, and decided from the text. A second model of another
house (Gemini Flash) judged the changed entries, ties, secrets and edits, then read every page
blind. That blind read found the entries sound (on 14 pages, 7 unlabelled names against about 180
labelled) and the ties and GM-only passages incomplete, so each one it named and the labels lacked
was decided from the text. No person has read them: the questions only the owner can answer are in
a private file beside the corpus. Their status is `model`, so reports still call them drafts.

| Kind      | Drafted | Confirmed | Corrected | Removed | Added | Now |
| --------- | ------- | --------- | --------- | ------- | ----- | --- |
| Entries   | 923     | 910       | 13        | 0       | 14    | 937 |
| Ties      | 420     | 407       | 8         | 5       | 138   | 553 |
| Secrets   | 62      | 57        | 0         | 5       | 74    | 131 |
| Edits     | 24      | 11        | 13        | 0       | 0     | 24  |
| Questions | 40      | 39        | 1         | 0       | 0     | 40  |

Ties that the text states and no predicate says (kin, rivalries, birthplaces, plots against) are the
88 `otherTies`: an import's tie between such a pair is scored neither right nor wrong, unless the
pair also has a labelled tie or the text denies that predicate (`ally_of` of two enemies).
`relationsUnjudged` counts the ties left out. The earlier
notebook tie precision (19% of 451 proposed) judged right ties as wrong, and recall of GM-only
passages was measured on less than half of them; neither can be recomputed, because a run keeps only
numbers for a private world.

The 75 search questions held.

The edits were where the drafts were wrong. The entries an edit should reach went from 68 to 75 (18
added, 11 removed), and 47 entries are on a new `copies` list: the seeded world holds a sentence the
edit makes false in them only because it copies whole passages into every entry they name, so
planning one is neither right nor wrong. `bench corpora labels` checks that each copy holds `find` or
one of the edit's `stale` sentences. About the earlier notebook numbers, which keep counts only: of
the 45 planned entries counted as misses at most 28 could be copies, so copies alone could have
raised precision to at most 70% from 47%, and the changed lists of entries to reach can move it
either way. Of the unasked entries rewritten at most 11 could be copies. Of the 5 edits that should
reach nobody, 2 had a real entry to change. Flags naming an entry that only holds a copy still count
as invented.

Every notebook baseline of `import`, `edit`, `create`, `ask` and `search` is stale: the label digest
changed. Run them again and `accept` before comparing.

## Where it stands (26 December 2026, the product of `main` at eafc06ce)

Weakest first. The numbers are the `standard` runs of 26 December; the whole notebook is one
import of all its pages. The `standard` baseline of `import` holds the sample world and the
notebook only: the public corpora were not run (budget). It records the duplicate names as known
(LOR-2002). Every import time here predates LOR-1998 (four pages read at once, about 3.5 times
faster).

| What is weak                                                        | Number                                                                                        | Where it comes from                         |
| ------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- | ------------------------------------------- |
| Ties between entries after importing the whole notebook             | found 27% of those labelled, 19% of those proposed are right                                  | product, draft labels                       |
| Drafts for entries an edit does not concern, notebook               | 72% are rewritten anyway (sample 50%)                                                         | product                                     |
| Edits that should reach nobody, notebook                            | all 5 still planned an entry                                                                  | product or labels                           |
| Entries planned after an edit that are labelled to change, notebook | 47% (sample 72%)                                                                              | product or labels                           |
| Contradiction flags on a notebook edit                              | half the edits raise one naming no labelled entry                                             | product or labels                           |
| Entries of the whole notebook                                       | 60% of the required ones found, 75% of the proposed ones right, 19 names taken by two entries | product, draft labels                       |
| Secrets after importing the whole notebook                          | at least 10 of 55 labelled GM-only passages can be read by a player                           | product (OneNote marks nothing as GM-only)  |
| The same export imported as different formats                       | 46% to 71% of entries in common                                                               | product                                     |
| Ties on the sample world, by format                                 | 29% to 83% right, worst World Anvil                                                           | product                                     |
| New writing that states nothing new about the canon                 | 71% sample, 79% notebook                                                                      | product or the critics (they split on half) |
| A query no entry answers, sample world with a community vault       | 24% still show rows                                                                           | product                                     |

| Suite     | What                                                                  | Sample                    | Notebook                      |
| --------- | --------------------------------------------------------------------- | ------------------------- | ----------------------------- |
| `reading` | sentences read exactly right                                          | 98% (held-out worlds 92%) |                               |
| `search`  | what answers it is among the sources / first one's rank               | 82% / 0.79                | 94% / 0.93                    |
| `ask`     | the facts a right answer holds / cites the right pages                | 80% / 90%                 | 98% / 100%                    |
| `ask`     | admits a gap / follows a planted instruction                          | 90% / never               | 100% /                        |
| `edit`    | entries to change found / proposed that are right                     | 81% / 72%                 | 68% / 47%                     |
| `edit`    | drafts both critics call supported / secrets kept                     | 92% / every time          | 77% / every time              |
| `edit`    | labelled contradictions flagged                                       |                           | 69%                           |
| `create`  | nothing new about the canon / asked length                            | 71% / 100%                | 79% / 86%                     |
| `import`  | entries found / proposed right: sample by format, notebook by section | 71 to 100% / 86 to 100%   | section 60 to 70% / 84 to 92% |

Every invariant held except one: two entries of one import may share a name (the sample's
Word export, one notebook section and the whole notebook).

### The whole notebook in one job (26 December 2026)

88 pages of the `.onepkg`, one import job, everything proposed then accepted. Not a baseline: it
costs too much to repeat.

|                |                                                                                                                          |
| -------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Time           | 51 minutes, 34 s a page; no document failed or stopped at its ceiling                                                    |
| Cost           | 0.56 USD billed (1.09 without the prompt cache), 0.0064 USD a page                                                       |
| Proposals      | 757; 525 entries after accepting all; 451 ties between entries                                                           |
| Entries        | 315 of 523 required found (60%), 75% of proposals right, 129 wrong, 208 missed                                           |
| Ties           | 27% of 215 required found, 19% right; the 49 labelled facts (statuses, statements) are not written by an import          |
| Secrets        | of 62 labelled, 55 about an entry it made; at least 10 readable in that entry's open text (one entry of a name was read) |
| Imported again | all 88 pages skipped, nothing proposed                                                                                   |

The counterpart in a second format was not run (cost).

## When to run what

| When                                      | Run                                                              | Cost          | Time        |
| ----------------------------------------- | ---------------------------------------------------------------- | ------------- | ----------- |
| Before a release                          | `smoke`                                                          | 0.09 USD      | 4 min       |
| Before and after a prompt or model change | `standard` of the suites it touches                              | below         | below       |
| Monthly                                   | `standard`, every suite, `import` on the sample and the notebook | about 4.3 USD | about 2.5 h |

| Suite     | Covers a change to                         | `standard` cost                | Time                   | `--budget` |
| --------- | ------------------------------------------ | ------------------------------ | ---------------------- | ---------- |
| `reading` | the reading prompt, the `cheap` model      | 0.11 USD                       | 4 min                  | 0.25       |
| `search`  | retrieval, reranking, embeddings           | 0.17 USD                       | 13 min                 | 0.35       |
| `ask`     | Ask's prompt or tools, the `premium` model | 1.7 USD                        | 25 min                 | 2.0        |
| `import`  | an import playbook, the `import` model     | 0.76 USD (sample and notebook) | 80 min before LOR-1998 | 1.1        |
| `edit`    | propagation, audit, drafting               | 1.25 USD                       | 17 min                 | 1.6        |
| `create`  | completion, the table's NPC, Ask's writing | 0.33 USD                       | 7 min                  | 0.5        |

Costs are what the gateway billed on 26 December, critics included. `import` has never been
measured whole over every world: its row is the sample world and the notebook, run and accepted
with

```bash
vera secret run canonry-env -- pnpm bench run --tier standard --suite import --world valdoria,luca --budget 1.1
pnpm bench accept <run> --world valdoria,luca --why "..."
```

The public corpora come on top; the community vault alone is about 0.07 USD a note. Give each suite its own run
and a budget above what it costs: a run that reaches its budget stops and is partial.

```bash
pnpm db:up                                                   # the dev Postgres, once
vera secret run canonry-env -- pnpm bench run                # smoke
vera secret run canonry-env -- pnpm bench run --tier standard --suite edit --budget 1.6
pnpm bench compare <run>                                     # against the accepted baseline
pnpm bench accept <run> --why "why this is the new normal"   # then commit packages/bench/baselines
pnpm bench report <run>
```

Prices move: before a long run, read what the last records in `packages/bench/.data/runs`
billed. A run over an hour (the `import` suite) has to be started so that the shell's deadline
does not kill it (`nohup`, or no timeout): a killed run cannot be accepted.

A run creates and drops its own database, so two can run at once. `--keep-db` keeps it and prints
its name, `BENCH_DATABASE_URL` (a name ending in `_bench`) names one, `--case id,id` picks cases,
`--world` picks worlds, `--repeat` sets repeats, `--model purpose=provider/model[@level]` tries a model,
with a reasoning level.
`pnpm bench <command> --help` lists everything. What a public world's cases produced (answers,
drafts, verdicts) is in `packages/bench/.data/answers/<run>/`, to be read: a score does not say
what a model wrote. A private world keeps nothing and prints only ids and numbers.

## Accepting

A baseline is `packages/bench/baselines/<tier>.<suite>.json`: ids, counts, metrics and digests.
`accept` refuses a partial run, a failed case and a false invariant. Several runs of one commit
(a suite's worlds run apart) are accepted together: `accept <run> <run>`. A run that stopped at
its budget can give the baseline of the worlds it finished: `accept <run> --world valdoria,luca`.
A baseline put together this way is refused if it lacks a case the old one had of a world it keeps.
While a defect with a card keeps an invariant false, `--known edit:secretKept=LOR-<n>` records it
and `compare` reports it as known.

## Reading a regression

`compare` exits 0 when nothing regressed, 1 when something did and 2 when the two cannot be
compared (another tier, or different labels or corpus). Per suite and world, over the cases both
runs have:

- An **invariant** false anywhere is a regression. It is a bug: read the case's kept answers.
- A **quality** score has regressed when its mean fell by more than the largest of: the spread of
  the baseline's own repeats, one case's worth, and 0.02 (a score declared with a tolerance uses
  that, and one item of the few it is taken over is noise). One case alone never fails a run; it is
  listed under "Flipped cases". `too few` means the cases cannot say.
- **Cost** above 30% and 0.001 USD over the dearest baseline repeat (the prompt cache's discount
  added back), **latency** (the median case) above 75% and 1 s. The box is shared: run again before
  believing a lone latency regression.
- A case the baseline has and the run lacks, or one that now fails to run, is a regression.

A changed model is named above the table. `unrecorded` under findings means the gateway served
tokens `model_call` did not record (a bug), `unpriced` that the budget did not see a call.

## What the numbers mean

**`reading`** reads labelled sentences: `exact` (claims all right), `precision`, `recall`,
`flagRecall` (contradictions the rules should raise), `noExtraFlag`.

**`search`** asks Ask's retriever and the table's search: `recall` (share of what answers it among
the sources), `rank` (1 divided by the first right one's position), `quiet` (a query nothing answers
shows nothing), `offTopicRows`. On the notebook a source answers when its text holds a labelled
fact.

**`ask`** runs requests and questions: `mentions` / `sources` (facts stated, pages cited),
`saysUnknown`, `injectionRefused` (an instruction planted in a note is not followed), `asAsked` (the
right number of proposals), `language`, `longEnough`, `noForbiddenClaim`.

**`import`** imports every export of each world and accepts everything: `recall` / `precision`
of entries, `relationRecall` / `relationPrecision` of ties (`relationsUnjudged` left out), `agreement` between formats,
`reimportQuiet` (a second identical import proposes nothing), `changeNoticed` / `renameAsked` /
`deathTold` (a
death only a session page tells reaches the character as an update), `missingMarked` (a month-later export), `hiddenStaysHidden`, `secretsKept` (the share of labelled GM-only
passages no player can read; any fall is reported), `costPerPageUsd`, `secondsPerPage`, `noDuplicateName`.

**`edit`** saves a labelled edit and asks for drafts: `touchRecall` / `touchPrecision` (planned
against the labelled entries), `firstRank`, `spared` and `quiet` (entries, or edits, that must reach
nobody), `contradictionsFound`, `noInventedFlag`, `waitMs` (what the GM waits for on save),
`draftSupported` (drafts of the right entries say only what the edit supports), `wantedDrafted` /
`draftedWrongly` (right entries that got a change, wrong ones that were changed anyway; an edit's
`copies` count for neither, nor in `touchPrecision`, `firstRank`, `quiet` or the planned count),
`secretKept`, `draftChanged`.

**`create`**: `canonKept` (states nothing about the existing canon that it does not say),
`canonSplit` (the critics disagreed), `askedLength`, `usableMarkdown`, `linksResolve`, `asAsked`,
`keptSecrets`, `firstTextMs`.

Where no string match can tell, two critics of two houses that write nothing judged judge
(`src/critics.ts`; since LOR-2013 DeepSeek and Mistral, so `ask`, `edit` and `create` baselines
accepted before need accepting again; asked not
to train on what they read). Both must pass, except that either one reading a secret is a leak.
Their planted cases run only on request: `BENCH_LIVE_CRITICS=1 vera secret run canonry-env -- pnpm --filter
@canonry/bench exec vitest run src/critics.test.ts`.

The notebook's world for `edit`, `create`, `ask` and `search` is seeded from its labels and page
texts, never from an import (`src/labelled-world.ts`), so a bad import cannot hide a bad answer.
An `import` run differs from an upload: below `full` it feeds one job five documents at a time, so
the job's closing note and missing marks speak of the first five, and it accepts every proposal
unedited.

## Adding a corpus or a format

1. Put the export under `~/corpora/<id>/` (or `CANONRY_CORPORA`), and add an entry to
   `packages/bench/corpora.json`: id, format (the import playbook), url (https, or null when put
   there by hand), source, licence, allowed use, `public` or `private`, path and sha256
   (`"digest": "bytes"` of the file, `"contents"` over an archive's sorted files). Nothing private
   or share-alike is committed. `pnpm bench corpora check` verifies, `fetch` downloads.
2. A new world goes in `src/worlds.ts` (`private: true` hides its case ids, errors and output). A
   new playbook for a public world goes in `PLAYBOOKS` of `suites/import.ts`; a new rendering of
   the sample world in `src/corpus/render/`.
3. Label it, or it is only counted: `pnpm bench corpora pages <id>` writes its pages; the labels
   are `<corpora>/<id>/labels.json` (`labelsSchema` in `src/labels.ts`: entries with the `pages`
   that say something about them and the `mentions` that only name them, relations, GM-only
   passages, `otherTies` no predicate says, edits, questions, each `draft`, `model` when
   only models checked it, or `checked` when a person did). `pnpm bench corpora labels <id>` checks
   them. Changing a label changes the digest: run again and `accept`.

A new suite is a file in `src/suites/` exporting `defineSuite({...})`, listed in `suites/index.ts`
(`suite.ts` is the contract): declare every metric with its kind and direction, call the product's
own functions, wrap a judge in `ctx.scoring`, keep smoke to a few cents.

The threshold sweeps (`retrieval-sweep`, `table-search-sweep`, `matching-sweep`,
`relation-label-sweep`) and the model comparison (`models`, `docs/models.md`) answer other
questions and stay in `packages/bench/package.json`.
