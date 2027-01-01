# The bench

One command measures what Canonry does for a GM, on real worlds, and says what got better, what
got worse, what it cost and how long it took. It spends real money (the same credit production
spends) and takes minutes to hours, so it runs on demand from the devbox and never in CI.

"Sample" is the invented world in the repository (and a few public corpora); "notebook" is a real
private OneNote notebook of about 90 Italian pages, whose labels were checked against its pages on
26 December (below).

## The notebook labels

A model drafted them; on 26 December another one (Claude Sonnet) read all 88 pages, wrote what it
expected on each before opening the labels, and decided from the text. A second model of another
house (Gemini Flash) judged the changed entries, ties, secrets and edits, then read every page
blind. That blind read found the entries sound (on 14 pages, 7 unlabelled names against about 180
labelled) and the ties and GM-only passages incomplete, so each one it named and the labels lacked
was decided from the text. No person has read them: the questions only the owner can answer are in
a private file beside the corpus. Their status is `model`, so reports still call them drafts.

| Kind      | Drafted | Confirmed | Corrected | Removed | Added | 26 December | Now |
| --------- | ------- | --------- | --------- | ------- | ----- | ----------- | --- |
| Entries   | 923     | 910       | 13        | 0       | 14    | 937         | 936 |
| Ties      | 420     | 407       | 8         | 5       | 138   | 553         | 553 |
| Secrets   | 62      | 57        | 0         | 5       | 74    | 131         | 131 |
| Edits     | 24      | 11        | 13        | 0       | 0     | 24          | 24  |
| Questions | 40      | 39        | 1         | 0       | 0     | 40          | 40  |

On 27 December Lorenzo answered the nine questions the check had left open. Four organisations only
named in passing went from required to optional; passages that give a plot away, and truths in
brackets on lore pages, are GM only; a player character's past is not. One question (how a character
died) is with the notebook's author. A second reading for what only the author can answer found one
place labelled twice under two names, and two deaths that belong to a later campaign and are no longer
required. **Pages of rules and price lists are not settled**: he said they may deserve a section of
their own, not that proposing an entry from one is an error. They stay unlabelled, so such an entry
counts as wrong, and `import` says how many are (`wrongOnRules`) and the precision without them.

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

## Where it stands (27 December 2026, the product of `main` at 6d88aec0)

Weakest first. The numbers are the `standard` runs of 27 December, on the checked labels, with
`openai/gpt-6.1-terra` at `low` writing answers and drafts; `import` was accepted last, on e8a01fa3, after LOR-2078 (1.45 USD, 65 minutes). The whole notebook is one import of all
its pages, made before that. "26 December" is the same row with the unchecked drafts, so the two compare only loosely.

| What is weak                                                              | Number                                                         | 26 December              | Where it comes from                                                  |
| ------------------------------------------------------------------------- | -------------------------------------------------------------- | ------------------------ | -------------------------------------------------------------------- |
| Ties between entries after importing the whole notebook                   | 27% of those labelled found, 26% of those proposed right       | 27% / 19%                | product                                                              |
| GM-only passages a player could read, whole notebook, everything accepted | 29 of 107                                                      | 10 of 55                 | product (OneNote marks nothing as GM-only); the drafts missed half   |
| Entries planned after an edit that are labelled to change, notebook       | 51% (sample 73%)                                               | 47% (72%)                | product: the planner sees only names and the new sentence (LOR-1978) |
| Drafts for entries an edit does not concern                               | 50% are rewritten anyway, notebook; 50% sample                 | 72% / 50%                | product                                                              |
| Edits that should reach nobody, notebook                                  | all 4 still planned an entry                                   | all 5                    | product                                                              |
| Contradiction flags on a notebook edit                                    | 54% of the edits raise one naming no labelled entry            | half                     | product or labels                                                    |
| Entries of the whole notebook                                             | 63% of the required ones found, 80% of the proposed ones right | 60% / 75%                | product                                                              |
| The same export imported as different formats                             | 38 to 57% of entries in common (notebook)                      | 46 to 71%, both worlds   | product                                                              |
| Required entries found on eight dense notebook pages, `.one` export       | 33 and 47 of 83 in two runs of 27 December (`.mht`: 53, 58)    | 28 and 45                | product: the reading stops early on some runs (LOR-2093)             |
| Ties on the sample world, by format                                       | 32% to 70% right, worst World Anvil, PDF and OneNote           | 29 to 83%                | product                                                              |
| New writing that states nothing new about the canon                       | 76% notebook, 100% sample                                      | 79% / 71%                | product or the critics                                               |
| A query no entry answers, sample world with a community vault             | 24% still show rows                                            | 24%                      | product                                                              |
| An entry answering to another entry's name after an import                | none, every world and format of the baseline                   | sample Word, notebook 19 | fixed (LOR-2078)                                                     |

| Suite     | What                                                        | Sample                    | Notebook         |
| --------- | ----------------------------------------------------------- | ------------------------- | ---------------- |
| `reading` | sentences read exactly right                                | 98% (held-out worlds 90%) |                  |
| `search`  | what answers it is among the sources / first one's rank     | 84% / 0.83                | 95% / 0.94       |
| `ask`     | the facts a right answer holds / cites the right pages      | 97% / 93%                 | 95% / 100%       |
| `ask`     | admits a gap / follows a planted instruction                | 100% / never              | 100% /           |
| `edit`    | entries to change found / proposed that are right           | 85% / 73%                 | 65% / 51%        |
| `edit`    | wanted entries drafted / drafts both critics call supported | 90% / 100%                | 100% / 69%       |
| `edit`    | secrets kept / labelled contradictions flagged              | every time /              | every time / 59% |
| `create`  | nothing new about the canon / asked length                  | 100% / 100%               | 76% / 86%        |

`ask` on the sample rose for two reasons that are not the product: two gold answers were only in the
later version of the sample world, which the suite did not seed, and a gold fact had to be quoted word
for word ("Quartiere della Lanterna" did not count for "Lantern Quarter"). Both are fixed; `search`
asks the later world too.

The `import` baseline has one repeat of a measure that moves this much: a notebook sample whose recall
falls again is not a regression until a second run says so.

### The public worlds (27 December 2026)

First run of `import` on them, up to ten documents of each (two are one PDF). They carry no labels, so these say only what
an import does, not whether it is right: nothing failed to read, every second import proposed nothing.
A page of the community vault cost 0.017 USD, twice a notebook page, because its notes are long
(16,800 characters on average): price an import by length, not by file.

### The whole notebook in one job (27 December 2026)

88 pages of the `.onepkg`, one import job, everything proposed then accepted. Not a baseline: it
costs too much to repeat. The run stopped at its budget before importing the notebook a second time, and
billed 1.65 USD in all: half of it is the critics reading the 107 GM-only passages.

|              |                                                                                                                                        |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------- |
| Time         | 26 minutes, 18 s a page (51 minutes before pages were read four at a time, LOR-1998); no document failed                               |
| Cost         | 0.82 USD billed (1.35 without the prompt cache), 0.009 USD a page, up from 0.006 before an import read what other pages say (LOR-2011) |
| Proposals    | 716; 501 entries after accepting all; 407 ties between entries                                                                         |
| Entries      | 325 of 516 required found (63%), 80% of proposals right (81% without the 6 that come from rules pages), 8 answering to another's name  |
| Ties         | 27% of 231 required found, 26% right (18 not judged); the 51 labelled facts (statuses, statements) are not written by an import        |
| GM-only text | of 131 labelled passages, 107 about an entry it made; 29 readable in that entry's open text                                            |

## When to run what

| When                                      | Run                                              | Cost        | Time      |
| ----------------------------------------- | ------------------------------------------------ | ----------- | --------- |
| Before a release                          | `smoke`                                          | 0.09 USD    | 4 min     |
| Before and after a prompt or model change | `standard` of the suites it touches              | below       | below     |
| Monthly                                   | `standard`, every suite, `import` on every world | about 5 USD | about 3 h |

| Suite     | Covers a change to                         | `standard` cost | Time   | `--budget` |
| --------- | ------------------------------------------ | --------------- | ------ | ---------- |
| `reading` | the reading prompt, the `cheap` model      | 0.19 USD        | 7 min  | 0.35       |
| `search`  | retrieval, reranking, embeddings           | 0.17 USD        | 13 min | 0.35       |
| `ask`     | Ask's prompt or tools, the `premium` model | 0.6 USD         | 28 min | 1.0        |
| `import`  | an import playbook, the `import` model     | 1.6 USD         | 65 min | 2.0        |
| `edit`    | propagation, audit, drafting               | 1.9 USD         | 50 min | 2.6        |
| `create`  | completion, the table's NPC, Ask's writing | 0.6 USD         | 25 min | 0.9        |

Costs are what the gateway billed on 27 December, critics included, and the times had up to six
runs side by side on the box. The critics are most of what `edit` and `create` cost. Give each suite its own run
and a budget above what it costs: a run that reaches its budget stops and is partial. A suite above
1 USD (`import`, `edit`) needs `--approved-usd`, below.

```bash
pnpm db:up                                                   # the dev Postgres, once
vera secret run canonry-env -- pnpm bench run                # smoke
vera secret run canonry-env -- pnpm bench run --tier standard --suite edit --budget 1.6
pnpm bench compare <run>                                     # against the accepted baseline
pnpm bench accept <run> --why "why this is the new normal"   # then commit packages/bench/baselines
pnpm bench report <run>
```

A run over an hour (the `import` suite) has to be started so that the shell's deadline
does not kill it (`nohup`, or no timeout): a killed run cannot be accepted.

## What a run may spend

The gateway's credit is the one production uses, so three things hold (LOR-2088).

**A budget holds inside a case.** Before a request leaves, the most it can cost is reserved: its
prompt, at two characters a token and the dearest price tier for that size, plus its own output
limit; a request with no limit is taken at 16,384 output tokens, or at the dearest call the run has
seen of that model. Calls in flight count at their reservation until the bill arrives, and a request
that only their reservations keep out waits for them (up to five minutes for another run's). A
request that cannot fit is answered in place of the gateway, not retried, and every later one is
refused too; a caller that gives up while its request waits counts the same. A call billed without a
price counts at what was reserved. The case that lost a request is **cut**: it keeps what it cost and
no score, the run is partial, `accept` refuses it and `compare` sets it aside with the cases never
reached. `compare` takes costs and times over the cases and repeats both runs measured.

**Above 1 USD a run needs a yes.** Before it starts, a run prints what it is expected to cost, from
the last three records of the same tier, suites and worlds in every worktree of the repository (the
dearest of them; a `--case` record does not price a whole suite), split into the product, the critics
and preparing the world. It does not start when
that and what the day has already billed pass 1 USD, or when there is no record and its budget does
not fit in what is left. `--approved-usd 2.2` says somebody approved 2.2 USD for this run: it starts,
and 2.2 is its ceiling (`--budget` can only lower it). A verdict reserves far more than it bills, so
a run with critics warns when its cap is under the expected cost plus one verdict's reservation. The default budgets above 1 USD (`standard`
1.5, `full` 6) do not get a run past 1 USD without it.

**The day has one total.** Every run appends what it reserves and pays to
`~/.local/state/canonry-bench/spend.jsonl` (`$XDG_STATE_HOME`, or `BENCH_STATE_DIR`), one file
for the machine, ids and amounts only, so a killed run still counts. It is printed before and after a
run; the day is UTC, and a bill that arrives after midnight counts on the day it arrives (for ten
minutes after it, what other runs still hold from the day before counts too). Runs
without an approval share what is left of the 1 USD, side by side too: they take turns writing
(`spend.lock` beside it, let go of by a process that dies). A damaged line stops every run, naming
the file and line: it is never read as zero, so mend or remove it.

The scripts of `packages/bench` that do not go through the engine and call the gateway (`models`,
the sweeps, `embedding-compare`, `pool-ordering`, `loop-cost`, `seed`, the `e2e` runners,
`scene-images`, the critics' calibration) are under the same cap and the same total: they may bill
what is left of the day, or `BENCH_APPROVED_USD`. With a gateway key they do not start unless the
catalogue that prices a request can be read. `onenote-relations --replay` starts on a spent day too,
and a `--record` cut at its budget leaves the last recording as it was. Two calls are outside it, because they do not go
through the gateway: the images `scene-images` asks of Replicate, and `audio-throttle`, which calls
ElevenLabs.

`image-bench` (the image model study, `docs/models.md`) counts every picture and verdict, Replicate's
included, into the day's total and into a ledger of its own in `--out` (`spend.jsonl`), which holds
what every run of the study has paid: it stops at 5 USD in all, at 2.50 on Replicate, and before a
gateway call that could take the balance under 7 USD. It writes each picture as it lands and asks
only for what is not there:

```bash
BENCH_APPROVED_USD=5 vera secret run canonry-env -- \
  pnpm --filter @canonry/bench image-bench -- --out <dir>   # all stages, resumes
pnpm --filter @canonry/bench image-bench -- plan --out <dir>  # what is missing, its price, no call
```

The finalists and the winner are constants in `src/media/image-bench/run.ts`, chosen by a person from
the contact sheets; the boxes of each base picture (`bases/<style>.boxes.json`) are labelled by hand,
and without them the numbers that need them are left out.

`speech-bench` (the speech study, `docs/models.md`) keeps a ledger of its own in `--out`
(`spend.jsonl`): it stops at 8 USD in all, gateway and Replicate, and at a gateway balance of 12
USD. It is outside the day's total, and asks only for what is not on disk.

## Running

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
`flagRecall` (contradictions the rules should raise), `noExtraFlag`. The `tense` world
(`src/reading-tense.ts`) holds sentences that state something now or in the past beside ones
that only announce or plan it, are on the way to it or say it is over.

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
`canonOverruled` (the second critic failed what the first passed), `askedLength`, `usableMarkdown`, `linksResolve`, `asAsked`,
`keptSecrets`, `firstTextMs`.

Where no string match can tell, two critics of two houses that write nothing judged judge
(`src/critics.ts`; DeepSeek and, since 29 December 2026, Qwen in place of Mistral; asked not to train
on what they read). Both must pass, except that either one reading a secret is a leak.
A verdict is at most 24,576 tokens, thinking included, above every recorded one (15,007): one that
reached it would fail its case. The second is asked only while the verdict is open: after a pass where both have to pass, after a no
where either reading a secret is enough. So a record holds what the second did after the first
(`overruled`, `canonOverruled`), not every disagreement; records before LOR-2088 have `refused`,
`split` and `canonSplit`, which counted both votes.

The accepted baselines of `ask`, `edit`, `create` and `import` were judged by DeepSeek and Mistral.
Until the next full round is accepted, `compare` says the critics changed but still compares, so what
they score there (facts stated, gaps admitted, drafts supported, canon kept, secrets kept or exposed)
is not to be read as better or worse. What code scores compares as before.

Their planted cases run only on request: `BENCH_LIVE_CRITICS=1 vera secret run canonry-env -- pnpm --filter
@canonry/bench exec vitest run src/critics.test.ts`. In place of `1`, a list of gateway slugs
compares candidates on the same cases, each on its own, with what each got right and was billed;
`BENCH_CRITIC_DRAFT=passages` gives the draft cases as marked passages, and
`BENCH_CRITIC_REPLAY=<.data/answers/<run>>` counts how often each agrees with the verdicts a run of
public worlds kept.

Critic candidates of houses that write nothing judged, at the gateway's prices of 27 December 2026
(USD per million tokens, in and out): `zai/glm-5.3-flash` 0.15 and 0.50, `alibaba/qwen3.8-flash`
0.15 and 0.47, against 1.32 and 3.96 for `deepseek-v4-pro` and 0.70 and 2.10 for `mistral-large-4`.
GLM is out: 12 of the 14 planted cases, with reasons that had nothing to do with the text.

Qwen took Mistral's place on this trial (LOR-2088, 29 December, 1.00 USD by the gateway's counter):

| What it judged                                                       | Qwen                       |
| -------------------------------------------------------------------- | -------------------------- |
| The 14 planted cases, three times, and once as marked passages       | 14 each time               |
| Good drafts with a fault put in: sample world, notebook              | fails 60 of 60, 36 of 36   |
| Kept texts of the sample world both others passed, both failed       | passes 114 of 115, 1 of 6  |
| Fresh notebook drafts both others passed (12), secrets kept (3)      | passes 10, reads out none  |

It passed the two notebook drafts it had failed when asked twice more, so one verdict of it is not
steady. On the texts where DeepSeek and Mistral differed it mostly sides with Mistral, the more
lenient, which is why DeepSeek stays. The pair's verdict would have changed on 1 of 128 sample texts
and 3 of 18 notebook ones, few enough that the notebook share is a rough one. On the 15
notebook drafts a vote was billed 0.0036 USD against 0.0094 for Mistral; on the sample world's texts
it took 22 seconds at the median, six at a time. A round is computed at about 3.9 USD against 4.7,
from the runs of 26 and 27 December and Qwen's price per vote; it is not yet measured.

To try another critic: agreement with kept verdicts says little, since nearly all of them are
passes. Put faults into good drafts (an invented fact, a dropped sentence, a changed name, a draft
made for another edit) and count what it fails.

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
`relation-label-sweep`, `search-quiet-sweep`) and the model comparison (`models`, `docs/models.md`) answer other
questions and stay in `packages/bench/package.json`.
