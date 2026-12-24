# The lore index: Qdrant against Postgres (LOR-1262)

**Shipped in LOR-1766, as the exact scan with no graph.** Qdrant, its client and the
`vector-store` bench arm are gone; what follows is the record of the decision. The shipped read
(`retrieveForUniverse`, 48 candidates, the product's pool of 10, entries being saved meanwhile)
in a table of 522,535 points, 2026-12-24, on a loaded 8-core box, p95 in ms:

| Points in the universe | 1 in flight | 8 in flight | 32 in flight |
| ---------------------: | ----------: | ----------: | -----------: |
|                     15 |          11 |          25 |           62 |
|                  2,364 |          24 |          43 |          135 |
|                 23,640 |         106 |         176 |          933 |
|                 94,560 |         471 |       2,052 |        6,375 |

So the exact scan stops meeting 500 ms between 2,364 and 23,640 points at 32 searches at once,
and near 95,000 points for a single one.

SPEC.md §11.3 left open whether Qdrant stays. The rule: canon consolidates into Postgres alone if
MRR is within 0.02 and p95 stays inside table mode's 500 ms fast lane (§8). Measured on
2026-12-24.

**Outcome: consolidate, at the size of today's worlds (thousands of points).** With `pgvector` the
ranking is the one we have today, and at the size of the largest sample world the exact scan's p95
is well under 500 ms at every concurrency measured. A universe of tens of thousands of points needs
the HNSW graph, and **every graph figure below is a best case** (see "Why the graph figures are a
best case"): the large universe is not established.

## What was compared

`packages/bench/src/vector-store.ts` (in git history). Each text was
embedded once with `alibaba/qwen3-embedding-4b` (2560 dimensions) and the same vectors loaded
into both stores, so the difference is the store's. Cost: 0.004 EUR.

- **World:** Valdoria Reach (`worldV2`) indexed by the product's own path, plus the Valdris
  community vault, 2,364 points in one universe. Questions: the 18 `ASK_QUESTIONS` with an
  expected entry (8 in English, 10 in Italian).
- **Gold:** the retrieval gold corpus of `@canonry/eval`, 15 chunks in a universe of its own, with
  its 20 English and 20 Italian questions.
- **Other universes:** ten noisy copies of the world (cosine about 0.7 to the original), so that
  the tenancy filter has something to filter.
- **Big:** one universe of 23,640 points, the world and nine noisy copies of it. No sample world is
  this large. A pre-indexed wiki universe (SPEC.md §7), which derived worlds read, would be this
  large or larger.
- **Stores:** Qdrant 1.19.0 laid out as the product does it (a collection per universe,
  `universe_id` filter), and Postgres 18.7 with `pgvector` 1.0.0 (one table, `halfvec(2560)`,
  btree on `(universe_id, data_source_id, url)`, HNSW with `m = 16`, `ef_construction = 100`,
  `ef_search = 100`, `iterative_scan = relaxed_order`). Each in its own container with 1 GiB,
  on an 8-core box that other work was using.

**The tenancy filter** is `universe_id`, which is all `packages/vector` filters on (excluded URLs
are dropped by the caller afterwards). Lore points carry no visibility, so there was none to
filter.

`pg_textsearch` was not measured (LOR-1766 needs the answer without it). The keyword leg is
Postgres's own full-text search: `english` or `italian` by the chunk's language, the question's
words joined with OR in both, ranked by `ts_rank_cd`, fused with the dense leg by reciprocal rank
(k = 60).

## Why the graph figures are a best case

Every "graph" figure in this document, recall and latency, is one:

- **The plan was forced** (`universe_id::text` and `enable_seqscan = off`), which the product will
  not run. The plans of a prepared statement were not explained either: a cached generic plan may
  pick one plan for every universe, large or small.
- **The tenancy filter had little to do.** Each neighbouring universe's point sits at a cosine of
  about 0.7 to its original, so it scores about 0.7 times as high for any query: the other
  universes are farther by construction.
- **The big universe was 48% of the table** (23,640 of 49,659 rows).
- **The pool was 32 connections** for 32 queries. The product's `createDb` opens 10, shared with
  every other query of the application. The Qdrant client caps at 25, so Qdrant's p95 at 32
  includes some queueing on its side.
- **Only 58 query vectors repeat**, so the graph is likely warmer than it would be.

**A small universe in a large table is not established at all.** An iterative scan stops at
`hnsw.max_scan_tuples` (20,000 by default) or at its memory limit, and then returns fewer rows than
asked **with no error**. The 15-point gold universe did fine here, where the default covers 40% of
the table.

## Quality

MRR and recall at 12, the product's top-k, over the product's threshold of 0.35. "Today" is the
cosine plus the keyword boost, which the application computes and so is the same on either store.

| | English, n=28 | Italian, n=30 |
| --- | --- | --- |
| Qdrant, today | 0.787 / 0.929 | 0.778 / 0.761 |
| Postgres, today's ranking (scan or graph) | 0.787 / 0.929 | 0.778 / 0.761 |
| Either store, cosine alone | 0.813 / 0.929 | 0.817 / 0.761 |
| Postgres, cosine and full text | 0.854 / 1.000 | 0.841 / 0.900 |
| Postgres, today's ranking and full text | 0.830 / 1.000 | 0.819 / 0.900 |

By corpus, today against cosine and full text:

| | gold en (20) | gold it (20) | world en (8) | world it (10) |
| --- | --- | --- | --- | --- |
| today | 0.743 / 0.900 | 0.725 / 0.717 | 0.896 / 1.000 | 0.883 / 0.850 |
| cosine and full text | 0.854 / 1.000 | 0.762 / 0.900 | 0.854 / 1.000 | 1.000 / 0.900 |

The full-text leg is better on three of the four and 0.042 lower on the eight English world
questions, where one question moving a rank is worth that. The sets are small.

The approximate searches lose candidates and no measured quality: of the exact top 48 (Qdrant's,
on the full-precision vectors), the Postgres scan over `halfvec` returned 100%, the Postgres graph
96% in the world and 97% in the big universe, and Qdrant's graph 99.9% in the big universe.

## Latency

Store only: the query is already embedded. p50 is from the second of two runs, p95 from both (each
the median of three repeats). "Today" is `queryLore` as the product calls it. Qdrant builds no
graph for a collection of the world's size (0 of 2,364 points indexed), so today's search there is
a scan.

The "pg graph" rows are best cases, as above.

**World, 2,364 points.** A cell is milliseconds: p50; p95 of the first run, p95 of the second.

| | 1 query | 8 concurrent | 32 concurrent |
| --- | --- | --- | --- |
| Qdrant, today | 15; 29, 22 | 41; 59, 63 | 113; 251, 172 |
| pg scan | 12; 17, 15 | 15; 28, 28 | 40; 132, 78 |
| pg graph | 9; 19, 18 | 11; 21, 21 | 35; 97, 68 |
| pg scan and full text | 16; 29, 28 | 17; 41, 37 | 57; 174, 147 |
| pg graph and full text | 14; 25, 27 | 16; 37, 43 | 49; 180, 141 |

**One universe of 23,640 points:**

| | 1 query | 8 concurrent | 32 concurrent |
| --- | --- | --- | --- |
| Qdrant, today (graph) | 18; 59, 23 | 60; 100, 88 | 164; 341, 289 |
| Qdrant exact | 62; 83, 76 | 186; 335, 256 | 702; **1082, 953** |
| pg scan | 78; 113, 91 | 97; 251, 147 | 458; **942, 836** |
| pg graph | 6; 30, 12 | 8; 33, 17 | 28; 80, 56 |
| pg scan and full text | 104; 229, 196 | 112; 306, 227 | 531; **1293, 1134** |
| pg graph and full text | 30; 205, 141 | 36; 201, 164 | 151; **707, 662** |

## Build, write and size

| | Qdrant | Postgres |
| --- | --- | --- |
| Load and index the world (2,364) | 2.4 to 2.8 s | 1.7 to 3.3 s |
| Load and index the big universe (23,640) | 39 to 49 s | about 130 s for the whole table of 49,659 rows, 62 to 68 s of it the graph |
| One save (delete and insert, 2 points on average), p50 / p95 | 39 to 49 / 49 to 75 ms | 13 to 17 / 24 to 33 ms |
| On disk, all 49,659 points | 944 MB | 883 MB (table 494, graph 370, full text 13) |

## Four things the implementation must not rediscover

1. `pgvector` builds no HNSW index on a `vector` of more than 2000 dimensions. The column is
   `halfvec(2560)`; two bytes a dimension changed no ranking here.
2. Cast a parameter straight to its type, `$1::halfvec`. Written `$1::text::halfvec`, a prepared
   statement's generic plan parses the 2560 numbers on every row: 8.4 s against 160 ms over
   23,640 rows.
3. The graph returns at most `hnsw.ef_search` rows, 40 by default, and the product asks for 48.
   Set `ef_search` and `iterative_scan` wherever the graph can answer.
4. The planner chose the graph only for the universe that was half the table. A large universe in
   a large table may be scanned, which is the 836 to 942 ms row above. Check the plan on a large
   table, or give such a universe its own partial index (not measured).

## What the implementation card has to contain

**The store.** A lore table with `entity_id`, `universe_id` and `data_source_id` (each
`ON DELETE CASCADE`: a wiki page's points belong to no entry), `url`, the kind of point, the
embedding model, the payload fields and the `halfvec` column; the btree and the HNSW index; the
`pgvector` image in every compose file and on prod; `pgvector` 0.8 or later, for `iterative_scan`
(which version LOR-1766's target offers is not checked). The existing vectors can be copied over
from Qdrant, as the bench does, or paid for again by re-indexing.

**Tenancy.** Today there are two layers, a collection per universe and model, and a `universe_id`
filter. One table leaves only the filter, so no read may exist without both a universe and an
embedding model, and a test has to show that none can cross either.

**Operations.** A dump now carries the vectors, and a restore rebuilds the graph: time both. Count
the memory on prod too: the graph alone was 370 MB for 50,000 points. If LOR-1320 lands, its
`nearestLoreUrls` (grouped, searched by point id) is one more reader to port.

**Everything that reads or writes Qdrant:** indexing of entries and of wiki pages, retrieval, the
table's fast lane, the backfill's enumeration, entry and world deletion, chunk counts, and also
the two similarity caches of `packages/media`, which are not lore and would otherwise keep the
container alive. Then the Qdrant service, its secrets and its backup timers go.

**The dual write.** What `backfill-store.ts` lists. Points and a job's completion do **not** commit
in one transaction today, and they need not: a job completes only after its plan and audit. What is
needed is that an entry's points are committed **before** its job is marked done, and that the
backfill pass is one `INSERT ... SELECT` over `entity`.

| Defect | After | Why |
| --- | --- | --- |
| #746, #766, #770: a pass read the queue, then the index, then wrote, and a job moved between | **gone** | Missing and unclaimed are one `INSERT ... SELECT` over `entity`. Points commit before their job is done, so any snapshot sees the job in flight or its points. |
| #709's collection-creation conflict | **gone** | There is no collection to create. |
| Points left by a deleted entry or world, and LOR-1319's delete-again after indexing | **gone** | The foreign key cascades, and a write for a deleted entry fails. |
| #774: an entry deleted during a pass failed the whole fan-out | **gone** with `FOR KEY SHARE` on the selected entries | |
| #773: changing the embedding model left an empty index in silence | **smaller** | "No point for the active model" is a query. Something still has to run it, and a model with another width needs another column or table. |
| #709, #715: only points count, and the embedding call can fail or have no model | **stays** | The call is outside the database. So do the backfill and its verification, now one query. |
| #761, #762: retries, the attempt bound, the cooldown | **stays** | Same reason. |
| #767: a lease lost by a slow pass | **stays** | Passes are still leased workers around an external call. |
| #777: a second job after one that wrote nothing | **stays**, and is correct | |
| A point from an older revision of its entry | **stays** | A revision id on the point would now make it a query. |

**Not in the swap.** The full-text leg. It raises recall in both languages, and with it a large
universe goes over 500 ms at 32 concurrent queries. It deserves its own card, with a larger gold
set.

## Not measured, and what the implementation has to prove

Not measured: the managed Postgres of LOR-1766; a quiet machine; a table with many large universes;
reads while saves are being written; partial indexes and partitioning; more memory than 1 GiB for
either.

Before the swap ships with a graph index at all, because one table then holds every world and a
small one can lose results without a word:

1. A universe of about 15 points and one of about 2,000, inside at least 500,000 rows of unrelated
   vectors, some closer to the query than their own, return the same top 12 as an exact scan.
2. The application chooses the scan or the graph itself, from the universe's point count, and does
   not leave it to the planner. Tested with prepared statements.

The other choice is to ship the exact scan alone until those two hold. With or without a graph:

3. No read crosses a universe or an embedding model, held by a test.
4. The p95 is measured again with the product's own pool of 10 connections: the 32 used here serve
   the scan rows too.
5. The rankings and the points per universe and source match today's before Qdrant is removed.

Before a large universe can be called done, one that is 2 to 10% of the table meets 500 ms with
that pool while other queries run and saves are written.

## The keyword leg (LOR-1260, December 2026)

Built as a second leg of every search: `lore_point.fts`, a generated `tsvector` of title, breadcrumb
and text stemmed by the point's own language, searched for any word of the question and fused with
the dense leg by reciprocal rank (k = 60, equal weights), then cut to 12. **The words only add to
an answer the dense leg has started**: with no passage at its threshold the result is empty, so
Ask's two answers for no sources (#535, #439) fire exactly as on the vectors alone. The same vectors
and questions as above, `alibaba/qwen3-embedding-4b`, the vault's 2,330 chunks among them; MRR /
recall at 12:

| | gold en (20) | gold it (20) | world en (8) | world it (10) | en | it | sources to an off-topic question |
| --- | --- | --- | --- | --- | --- | --- | --- |
| before (cosine + 0.03 boost) | 0.743 / 0.900 | 0.725 / 0.717 | 0.896 / 1.000 | 0.883 / 0.850 | 0.787 / 0.929 | 0.778 / 0.761 | 1.9 |
| cosine alone | 0.771 / 0.900 | 0.750 / 0.717 | 0.917 / 1.000 | 0.950 / 0.850 | 0.812 / 0.929 | 0.817 / 0.761 | 1.7 |
| words whenever they match | 0.867 / 1.000 | 0.787 / 0.900 | 0.938 / 1.000 | 1.000 / 0.900 | 0.887 / 1.000 | 0.858 / 0.900 | 3.9 |
| **shipped** | 0.867 / 1.000 | 0.738 / 0.850 | 0.938 / 1.000 | 1.000 / 0.900 | 0.887 / 1.000 | 0.825 / 0.867 | 2.0 |

"Off-topic" is the mean number of sources returned to six questions neither corpus can answer, each
asked of both.

- **One gold question pays for the rule**: "Che tipo di città è Cairnmouth?" has no passage at 0.35,
  so its right one, found by the name, is not returned. The retriever before this change did not
  return it either.
- **The loss on the English world questions** of the first try (0.896 to 0.854) was the query, not
  the fusion: each language's `plainto_tsquery` kept the other's stopwords, so "who", "of" and "the"
  matched passages holding nothing else and pushed a right passage from rank 1 to 2. Words that are
  a stopword in either language are now dropped before any configuration sees them.
- **The 0.03 boost goes.** Under the rule above it would bring the Cairnmouth question back (Italian
  recall 0.900) and cost an English world one a rank (0.938 to 0.917): one question each way.
- **The floor of 0.2** for a passage only the words found was fitted on these questions (the lowest
  right answer is at 0.2010). Under the rule it moves little: from 0 to 0.25 recall and MRR are the
  same, and off-topic goes from 2.0 to 1.8 at 0.25.
- k did not matter beyond the noise of 58 questions (10, 30, 60, 100 within 0.004).
- **A bar of two shared words** for a passage only the words found, layer 1's
  `MIN_SHARED_CONTENT_WORDS` (all of them for a one-word question), was tried and is not shipped. The
  words counted as this leg reads them or as layer 1 does gave the same figures: off-topic 2.00 to
  1.83 (held out 5.38 to 3.63), English recall unchanged at 1.000, Italian recall 0.867 to 0.811 and
  MRR 0.825 to 0.808. Two Italian questions over English text lose passages that share only a name.

**Held out**: twelve questions and four off-topic ones written after the code was frozen, on the same
corpora, three to a cell:

| | en (6) | it (6) | recall at 12 | sources to an off-topic question |
| --- | --- | --- | --- | --- |
| before | 0.756 | 0.722 | 1.000 | 3.5 |
| cosine alone | 0.756 | 0.806 | 1.000 | 3.5 |
| shipped | 0.889 | 0.750 | 1.000 | 5.4 |

Six questions a language is too few to rank these: one rank move is 0.083. Recall was already full,
so the set says nothing about what the words find. It does show the cost the rule leaves: an
off-topic question that clears 0.35 on one passage gets more beside it (a question about the ferry
to Genoa went from 2 sources to 12 in the big world).

**Latency**, `retrieveForUniverse` with the pool of 10 and saves running, one table of 428,000
points; p95 in milliseconds, two runs on a loaded box, the dense leg alone beside both legs:

| points in the universe | 1 query | 8 concurrent | 32 concurrent |
| --- | --- | --- | --- |
| 15, dense / both | 8, 12 / 14, 23 | 28, 24 / 34, 43 | 68, 66 / 124, 123 |
| 2,364, dense / both | 24, 26 / 34, 43 | 48, 67 / 79, 96 | 107, 200 / 227, 472 |
| 23,640, dense / both | 136, 147 / 178, 188 | 208, 198 / 252, 265 | 856, 792 / 1,172, 1,163 |

The words leg costs about 40 ms at 23,640 points and grows with the passages a question matches
(2,270 there). Table mode's fast lane does not run it, so its 500 ms is as before. Three things make
it that cheap, and each was measured: both legs run in one statement (two statements in parallel
held two of the pool's connections and were up to 2x slower at 32 concurrent); `fts` is stored in the
row (`STORAGE MAIN`; out of line, each match read four more pages); and the GIN index starts at
`(universe_id, embedding_model)`, because without the model the planner read the dense leg through
it and fetched the model name, stored out of line, for every row (dense at 23,640: 200 to 315 ms
against 110 to 140).

## Re-running it

The script went with Qdrant in LOR-1766. It runs from the commit that added this file
(`git log --diff-filter=A --format=%H -- docs/retrieval-store.md`), with a `pgvector` Postgres
and a Qdrant container of its own; its header has the commands.
