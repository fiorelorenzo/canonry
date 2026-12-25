# The bench

One command measures what Canonry does for a GM, on real worlds, and says what got better,
what got worse, what it cost and how long it took. It spends money and takes minutes, so it
runs on demand from the devbox and never in CI. The unit tests of its comparison, budget,
record and corpora do run in CI and call no model.

## Running it

```bash
pnpm db:up                                                     # the dev Postgres, once
vera secret run canonry-env -- pnpm bench run                  # a smoke run
vera secret run canonry-env -- pnpm bench run --tier standard --suite ask,search
pnpm bench compare <run>                                       # against the accepted baseline
pnpm bench compare <run> <other run>
pnpm bench accept <run> --why "why this is the new normal"     # then commit packages/bench/baselines
pnpm bench report <run>
vera secret run canonry-env -- pnpm bench run --suite ask --case behaviour/long
pnpm bench corpora check
pnpm bench corpora fetch
```

`pnpm bench <command> --help` lists the flags. A run needs `AI_GATEWAY_API_KEY`, which is the
same credit production spends. It creates, migrates and drops its own database
(`canonry_r<pid>_<random>_bench`), so two runs never share a row; `BENCH_DATABASE_URL` names one
to keep instead, and its name has to end in `_bench`. `--keep-db` keeps the run's own
(`canonry_kept_...`) and prints its name. `DATABASE_URL` is never read.

| Tier       | What runs                                  | Repeats | Budget   |
| ---------- | ------------------------------------------ | ------- | -------- |
| `smoke`    | each suite on its first world, a few cases | 1       | 0.10 USD |
| `standard` | every suite on every world it has          | 2       | 1.50 USD |
| `full`     | every case, the long ones included         | 3       | 6.00 USD |

The budget is what the gateway says it billed, checked before each case. A run that reaches it
stops, says it is partial, and cannot be accepted. A run prints ids and numbers and is written
whole to `packages/bench/.data/runs/<id>.json`, which is gitignored. What a public world's cases
produced (answers, drafts, readings, rows) is beside it, in
`.data/answers/<run>/<suite>/<world>/`, to be read: a score does not say what a model wrote.
`--case` picks cases by id out of all of them, whatever the tier takes.

`accept` refuses a partial run, a failed case and a false invariant. A run that covered only part
of its tier (`--case`, or `--world` leaving one out) is merged into the baseline only when both
were measured on the same committed code, models and digests, and refused otherwise.

## Reading a comparison

`compare` exits 0 when nothing regressed, 1 when something did and 2 when the two cannot be
compared (another tier, or a corpus or label digest that differs). The rule is applied per
suite and world over the cases both runs have:

- An **invariant** that is false anywhere in the run is a regression (a proposal is never
  applied, a reading's evidence is in the source).
- A **quality** score is paired case by case. Its mean has regressed when it fell by more than
  the largest of: the gap between the means of the baseline's own repeats, one case's worth
  (1/n), and 0.02. So one case alone never fails a run; it is listed under "Flipped cases".
  Where only one case has a metric the report says `too few`.
- **Cost** has regressed above 30% and 0.001 USD over the dearest baseline repeat
  (`--cost-limit`). The prompt cache's discount is added back first (`uncachedCostUsd`), since a
  warm cache says nothing about the code. `costUsd` is what was billed.
- **Latency** (the median case) has regressed above 75% and 1 s (`--latency-limit`). The box is
  shared, so read a lone latency regression by running again.
- A case the baseline has and the run lacks, or one that fails to run only now, is a
  regression.

Token counts sit next to the cost, and a changed model is named above the table, so a price
change is told apart from a longer prompt. A smoke run has one repeat: it catches a broken
feature, not a slightly worse one. Use `--tier standard` before and after a prompt change.

**Findings.** `unrecorded` means the gateway served more tokens for a model than `model_call`
gained in that case: the product ran a call it did not record, which is a bug to file.
`unpriced` means the gateway answered without a cost, so the budget did not see it.

## The suites

| Suite     | Runs                                               | Worlds                        |
| --------- | -------------------------------------------------- | ----------------------------- |
| `reading` | the reading pass over the labelled sentences       | `valdoria`, `holdout`         |
| `search`  | Ask's retriever and the table's search, as shipped | `valdoria`, `valdris`, `luca` |
| `ask`     | `runAsk` on requests and on questions with answers | `valdoria`, `luca`            |
| `import`  | the import job on real exports                     | all of them (below)           |
| `edit`    | one edit through a save, and the drafts it asks    | `valdoria`, `luca`            |
| `create`  | a new entry, a read-aloud, a completion, an NPC    | `valdoria`, `luca`            |

`import` runs the product's job, one group per export, and scores the canon a GM would have
after accepting everything it proposed. Above `smoke` it also imports a few notes of the sample
world's vault with a GM note added to each (`obsidian-hidden`): `hiddenStaysHidden` says no
word of a note reached open text, `openArrivesOpen` how many new entries arrived with text
players can read, `notesKept` how many notes are still in some proposal. Its worlds: `valdoria` (the sample world in every
format), `luca` (a real OneNote notebook as `.one`, `.onepkg`, `.mht`, `.pdf` and `.docx`, at
page, section and notebook scope), `valdris` (an Obsidian vault), `atlante` (plain notes, one
campaign in Italian and English), `bassa` and `tavern` (two PDFs) and `kanka` (a real Kanka
export, imported with the Kanka playbook and as what an upload of it is detected as). There is
no real World Anvil export with a usable licence, so World Anvil is measured on the sample
world alone. A smoke run takes three documents of the sample world's Obsidian export; a
standard one every format of it, the notebook's page scope and eight pages of one section, and
ten documents of each public world; a full one everything, each export in one job. Its groups
run once, whatever `--repeat` says, and a group's `score`, `again` and `changed` cases need its
`import` cases in the same run.

Where the sample world has a month-later export (Obsidian, OneNote, Kanka), `changed` imports it
and reviews the result: what it marks as gone from the source, one proposal turned down, the
others accepted and one new entry undone.

Read `recall` and `precision` against the labels, `agreement` (what the formats of one
notebook at one scope found in common) without any, and `reimportQuiet` as SPEC.md §6.4's
"a second identical import proposes nothing". `readable` false means an upload of that export
with that playbook enumerates no document at all.

What the suite does that an upload does not: below `full` it gives one job its documents five at
a time (each time with what is left of the job's budget), so the job is settled after the first
five and its closing note and missing-from-source marks speak of those alone; it waits half an
hour for a document set, whatever its size; and it accepts proposals as they were made, with
nothing edited.

`edit`, `create`, and `ask` and `search` on `luca` read a world seeded from its own source and
never from an import, so a bad import cannot hide a bad answer: the sample world from the
propagation corpus, the notebook from its labels and page texts (`src/labelled-world.ts`; every
passage of every page is in some entry, and what no label holds is a note named after its page).

`edit` saves a labelled edit with `saveEntityBody` and the save job's four engines, imported from
`apps/web`, in the job's order, then asks for the drafts of the first planned entries (one on a
smoke run, three on a standard one, all on a full one). `touchPrecision`, `touchRecall` and
`firstRank` read the plan against the labelled entries, `spared` and `quiet` the ones it should
leave alone, `contradictionsFound` the audit's and the rules' flags; a flag that names no
labelled entry counts against `noInventedFlag`, which on draft labels can be a real one.
`secretKept` puts each secret the edit wrote to the critics against the text a player would see
of every draft.

While a defect with a card keeps an invariant false, a baseline is taken with
`accept <run> --why "..." --known edit:secretKept=LOR-1979`, and `compare` reports it as known
rather than as a regression.
`waitMs` is what the GM waits for on save, the rest of the case's latency runs behind.

Where no string match can tell (does a draft say only what the edit supports, does new writing
state something the canon does not say, is a fact stated in other words, is a gap admitted), two
critics of two other houses judge and both have to pass it (`src/critics.ts`; a secret either
one reads is a leak). They are calibrated on planted cases, which call the models and so run only on request:
`BENCH_LIVE_CRITICS=1 vera secret run canonry-env -- npx vitest run src/critics.test.ts`.

The sweeps that derive a threshold (`retrieval-sweep`, `table-search-sweep`, `matching-sweep`,
`relation-label-sweep`) and the other one-off scripts stay as they are in
`packages/bench/package.json`: they answer another question.

## Adding a suite

1. A file in `packages/bench/src/suites/` exporting `defineSuite({...})`, listed in
   `suites/index.ts`. `suites/reading.ts` is the short example, `src/suite.ts` the contract.
2. Declare every metric once, with its kind and direction. A `quality` metric is 0 to 1 or a
   boolean; an `invariant` is a boolean. Cost, latency, tokens and calls are the engine's.
3. `cases(tier, world)`: ids stable across runs, a smaller tier a subset of a larger one. The
   first world of `worlds` is the smoke one, so keep its smoke cases to a few cents.
4. `prepare` seeds a universe of the suite's own (`suites/seeding.ts`); `run` must give the
   same answer when called again. Call the product's functions, never a copy of a prompt, and
   wrap a judge in `ctx.scoring` so it is not counted as the product's cost.
5. `digest(world)`: everything the scores are read against.

## Adding a corpus

An entry in `packages/bench/corpora.json`: id, format, url (https, or null when it is put there
by hand), where it comes from, licence, allowed use, `public` or `private`, path under the
corpora directory (`~/corpora`, or `CANONRY_CORPORA`) and a sha256. `digest: "bytes"` is of the
file; `"contents"` is over the archive's sorted files, for a source archive built on request
that may be compressed differently one day. `include` names the files a suite reads when not
all of them. Nothing private or share-alike is ever committed. A suite reads it with
`ctx.corpusDir(id)`, verified first and unpacked under `.data/`; a new world in
`src/worlds.ts` names the corpora it is read from.

A **private** world (`luca`, or any world over a private corpus) is marked `private: true`: its
case ids are hashed, its errors keep only their name, nothing it produces is kept on the side,
and while it runs only the bench's own lines reach the terminal (`output.ts`). Never put its
text in a metric name. A baseline is built by `toBaseline`, whose schema admits no string with a space
apart from the `--why` sentence.

## Adding a label

Labels for the repository's own worlds live next to the suite that reads them
(`packages/eval/src/reading/corpus`, `packages/bench/src/corpus/gold.ts`, `table-queries.ts`).

Labels for a real world are one file, `<corpora>/<id>/labels.json`, outside the repository for
every corpus (a CC BY-SA text cannot go into an AGPL one). `pnpm bench corpora pages <id>`
writes the corpus's pages as text, with `index.json` naming each: that name is the page's id
(a OneNote page's title from the `.onepkg`, `#2` for a repeated one; a note's or record's path
without its extension; `p1`, `p2` for a PDF), the same whatever format is imported, and quotes
are copied from that text. `pnpm bench corpora labels <id>` checks that names resolve, that
predicates are shipped ones, that ends are of kinds they admit and that every quote is on its
page, and prints counts. A problem quotes a name or a title, so for a private corpus only their
number is printed and the lines go to `<corpora>/<id>/label-problems.txt`. The shape is `labelsSchema` in `packages/bench/src/labels.ts`:
entries (name, aliases, kinds, `pages`, `mentions`, `must`, `may` or `must_not`), relations
(subject, predicate, object, page, quote), GM-only passages, edits and questions.

An entry's `pages` are those that say something about it an importer should propose; its
`mentions` only name it. A `must` entry is required of an import only on its `pages`: proposing it
from a mention is fine, and missing it there is no miss. `status` and `statement` relations are
values the import does not write: they are counted apart (`factsLabelled`, `factsFound`) and are
not part of relation recall.

Every label says who drafted it and whether it is `draft` or `checked`; a report over labels
not all checked says they are draft labels. Changing a label changes the digest, so the old
baseline is refused: run again and `accept`.
