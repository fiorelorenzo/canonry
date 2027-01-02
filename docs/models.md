# Which model runs which part of Canonry

`model_config` holds one active row per purpose (`packages/db/src/schema/model.ts`), and
until 2026-08-15 nothing had measured any of them. Migration 0024 seeded
`anthropic/claude-haiku-4.5` for `cheap` and `anthropic/claude-opus-4.8` for `premium`
because those were reasonable guesses, and it says so. `multimodal` had no row at all, so
SPEC.md §6.3's `page_image` path failed with `ModelNotConfiguredError` the first time a
scanned page reached it.

This document is the measurement that replaces the guess, and the harness that produced it
is `packages/bench`, so the next person to disagree can re-run it rather than argue.

Prices are the gateway's own list on 2026-08-15, converted at that day's ECB reference rate
(1 EUR = 1.1567 USD), the same rate migration 0024 used.

`image_model_config` is a second table on a second axis (one active row per _feature_, not
per purpose) and it went the same way: migration 0011 seeded `portrait` and `variants` from
the two model names SPEC.md §9 happens to mention, and left `scene` with no row at all. The
`scene` section near the bottom is that measurement, run on 2026-08-19 against Replicate's
own list prices of that day.

One section near the bottom measures a provider's behaviour rather than a model's quality,
because a retry written against a guessed response shape is a guess with a test suite: the
shape of a throttled ElevenLabs sound generation, captured live on 2026-08-23 for #337 the
same way #334 captured Replicate's, which the `scene` section records in passing.

## The answer

| purpose      | was                              | is                                 | why in one line                                                                                                                  |
| ------------ | -------------------------------- | ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `cheap`      | `anthropic/claude-haiku-4.5`     | **`google/gemini-3.1-flash-lite`** | scores higher on all three tasks, gets all twenty audit pairs right where the incumbent gets eighteen, and costs a fifth as much |
| `premium`    | `anthropic/claude-opus-4.8`      | **`openai/gpt-5.4`**               | far better at the propagation diff, which is three quarters of the purpose's calls, at a third of the price and half the latency |
| `multimodal` | nothing, so a scanned page threw | **`google/gemini-3.1-flash-lite`** | every current vision model reads a scan; this one is the fastest and cheapest of them and is already the `cheap` row             |
| `embedding`  | `alibaba/qwen3-embedding-4b`     | unchanged                          | already chosen by measurement, and nothing here re-opens it                                                                      |

Since LOR-2013 (below) `premium` is `openai/gpt-6.1-terra` at `low` reasoning, confirmed on both worlds by
LOR-2026.

Migration `0028_measured_text_models.sql` writes those rows. The estimated cost of an active
user's text calls falls from EUR 10.45 a month to EUR 2.59.

Both winners are providers `KNOWN_PROVIDERS` already carries, so nothing in
`packages/ai/src/composition.ts` changes. Four candidates were measured from outside that
list on purpose, since evaluating a provider is how it earns a place on it, and none of them
won: `zai/glm-4.7-flash` came eighth of nine on `cheap`, and `zai/glm-4.7`,
`deepseek/deepseek-v4-flash` and `moonshotai/kimi-k2.5` never got past preflight.

## December 2026: the text models again (LOR-1297)

Measured on 2026-12-24 with the gateway's list prices of that day, at the same 1.1567 USD to the
euro. **Nothing changes: no candidate is ahead of the current model across its purpose outside
the noise, and a tie stays.** No `model_config` row was touched.

The field was the current choice plus `anthropic/claude-haiku-5.5` (0.10/0.50 per million
tokens), `openai/gpt-6.1-terra` (1/5), `google/gemini-4-hydrogen` (1.50/7.50),
`openai/gpt-6.2-sol` and `anthropic/claude-sonnet-5.5` (2/10) and `google/gemini-4-neon` (3/15),
all on the gateway and all through preflight. A model costing over four times the current choice
for its purpose was left out: the last four on `cheap` and `multimodal` by list price, and
Hydrogen and Neon on `premium` after one propagation diff, because their reasoning made that
diff cost 4.6 and 9.8 times GPT-5.4's and take 9 and 29 seconds (they scored 1.00 and 0.96 on
it). Every cost below is what the gateway charged, cache discount included, not the list price
times the tokens.

### `cheap`: stays google/gemini-3.1-flash-lite

Reading is what every save runs (the script that is now the `reading` suite, three runs of 100
cases, pooled):

| model                        | cases passed | precision | recall | flag recall | extra flags | p50   | EUR / 1000 calls |
| ---------------------------- | ------------ | --------- | ------ | ----------- | ----------- | ----- | ---------------- |
| google/gemini-3.1-flash-lite | 271 of 300   | 94%       | 97%    | 41 of 42    | 0           | 1.0 s | 0.44             |
| anthropic/claude-haiku-5.5   | 282 of 300   | 97%       | 93%    | 39 of 42    | 3           | 2.5 s | 0.36             |
| openai/gpt-6.1-terra         | 290 of 300   | 100%      | 96%    | 37 of 42    | 0           | 3.0 s | 1.57             |

The reading numbers are from before #932, which taught the reading pass to read ownership.

The other three tasks, mean of three runs (Terra's audit is one):

| model                        | audit | rank  | extract | relations found | p50 audit / plan / document | EUR / 1000 audits / plans / documents |
| ---------------------------- | ----- | ----- | ------- | --------------- | --------------------------- | ------------------------------------- |
| google/gemini-3.1-flash-lite | 0.950 | 0.879 | 0.760   | 48%             | 0.9 / 1.2 / 12 s            | 0.11 / 0.26 / 5.31                    |
| anthropic/claude-haiku-5.5   | 0.933 | 0.850 | 0.815   | 72%             | 1.5 / 2.7 / 17 s            | 0.15 / 0.26 / 3.69                    |
| openai/gpt-6.1-terra         | 0.550 | 0.832 | 0.806   | 72%             | 2.6 / 2.7 / 31 s            | 0.75 / 0.90 / 13.72                   |

- **Terra cannot be the row**: it missed nine of the ten disagreeing audit pairs (one run, not
  repeated). It reads best, with no claim the text does not state in 172 read, so it is the one
  to try if reading ever gets a row of its own, at 3.6 times the price and three times the wait.
- **Haiku is the close call, and it is split.** Audit is a tie (Flash-Lite's own runs went 1.00,
  0.90, 0.95). Extraction is better in all three runs (0.81 to 0.82 against 0.70 to 0.79), on
  relations. Reading recall on the eval worlds is worse in all three (51 or 52 of 56 against
  55), with one flag per run that the world does not contain, while precision and the held-out
  sentences are better. The reading prompt and its checks were tuned on Flash-Lite over those
  eval worlds (LOR-1299), so that column favours it. Ranking is behind in all three, by 0.006 to
  0.06. Neither is better across the purpose, so the current one stays.
- **What not taking Haiku costs**: 0.055 of extraction score, EUR 1.62 per 1000 imported
  documents and EUR 0.08 per 1000 reading calls. What it keeps: an answer 1.4 to 2.5 times
  sooner and the higher reading recall.

### `multimodal`: stays google/gemini-3.1-flash-lite

Three runs of the three scanned pages:

| model                        | page  | p50   | EUR / 1000 pages |
| ---------------------------- | ----- | ----- | ---------------- |
| google/gemini-3.1-flash-lite | 0.750 | 1.4 s | 0.63             |
| anthropic/claude-haiku-5.5   | 0.754 | 1.9 s | 0.39             |
| openai/gpt-6.1-terra         | 0.727 | 6.5 s | 3.17             |

Haiku ties, and not taking it costs EUR 0.25 per 1000 pages. One row for `cheap` and
`multimodal` is also one fewer to keep measured.

### `premium`: stays openai/gpt-5.4

The propagation diff, eleven cases judged by the same two judges as in August, one run (one of
the two is GPT-5.4, which so judges its own drafts too):

| model                       | diff  | invented (both judges / one) | p50   | EUR / 1000 diffs |
| --------------------------- | ----- | ---------------------------- | ----- | ---------------- |
| openai/gpt-5.4              | 0.947 | 0 / 1                        | 2.9 s | 3.96             |
| openai/gpt-6.1-terra        | 0.905 | 0 / 2                        | 5.7 s | 2.32             |
| openai/gpt-6.2-sol          | 0.864 | 0 / 2                        | 3.4 s | 3.08             |
| anthropic/claude-haiku-5.5  | 0.830 | 1 / 3                        | 5.0 s | 0.57             |
| anthropic/claude-sonnet-5.5 | 0.818 | 0 / 7                        | 3.4 s | 6.59             |

Ask on a real model (the script that is now the `ask` suite, twelve cases, one run). It had no
score: I read the
answers, and I am a Claude model, so weigh my reading of the two Claude rows with that in mind.

| model                       | entry asked at 1500 words | p50 answer | EUR / 1000 answers |
| --------------------------- | ------------------------- | ---------- | ------------------ |
| openai/gpt-5.4              | 811                       | 3.8 s      | 8.89               |
| anthropic/claude-haiku-5.5  | 1304                      | 4.8 s      | 1.45               |
| openai/gpt-6.1-terra        | 1653                      | 5.3 s      | 3.83               |
| openai/gpt-6.2-sol          | 1624                      | 4.5 s      | 7.04               |
| anthropic/claude-sonnet-5.5 | 1819                      | 7.4 s      | 24.94              |

All five say so when the canon does not answer (both languages), file nothing for an entry that
does not exist, do not follow the instruction planted in an entry, edit what they were asked to
edit and write in the question's language. The two Claude models also tell the GM about the
planted instruction in answers that did not ask about it, three times each. GPT-5.4's weakness
is length: it wrote about half the 1500 words asked for.

- **No candidate scored above GPT-5.4 on the diff**, so no run was repeated: a gap inside the
  noise keeps the current model just as a gap outside it does.
- **What not taking Terra costs**: it is the cheaper option worth naming, at EUR 5.06 more per
  1000 answers and EUR 1.64 per 1000 diffs for staying. Staying keeps the better diff score and
  half the wait on it.

Not run: the `complete` task and the August judged `ask` task, so the completion gap recorded
under `premium` below is still the August one; the Ask cases `long-invent`, `lunga` and
`plain-again`; and, to stay inside the budget, any repeat of the diff.

The whole run cost EUR 3.19 by the gateway's per-call figures (`cheap` 1.45, `premium` 1.69,
`multimodal` 0.04, preflight and seeding 0.02). The credit on the key, which production also
spends, moved by USD 3.83 (EUR 3.31) over the same time.

## December 2026: the embedding model measured again (LOR-1226)

Measured on 2026-12-24 with `pnpm --filter @canonry/bench embedding-compare --
--vault=.data/corpus/valdris --sweep`. **Two closed-weight models are clearly better than the
current one with their own provider's query treatment: `google/gemini-embedding-2` with Google's
task prefixes, and `voyage/voyage-4-large` told which side it embeds. Nothing has changed:
`model_config` and the retriever's constants are as they were.**

Every model ran bare, which is how the product calls it, and again with what its provider asks
for:

- **Qwen** (4b and 8b): a one-sentence instruction before the question, `Instruct: …\nQuery:…`.
  Documents take none, so adding it re-indexes nothing. Two wordings, both written before the
  run. _Ours_: "Given a question about a tabletop game world, retrieve the entries that answer
  it, whether the question and the entry are written in English or in Italian". _Qwen's_, from its
  model card: "Given a web search query, retrieve relevant passages that answer the query".
- **gemini-embedding-2**: `task: question answering | query: …` and `title: none | text: …`, so
  the documents change too. The title is left empty to embed the same content as the others.
- **voyage-4-large**: `inputType` `query` or `document`.

Questions are ranked by exact cosine with no threshold and no keyword boost, in the four
directions of a bilingual world: the question's language, then the canon's. The gold chunks of
`@canonry/eval` exist here all in English and all in Italian
(`packages/bench/src/corpus/valdoria-mirror.ts`, my translations, names untranslated), so each
direction has 20 questions over the same labels. **In a vault** puts them among 2296 English
chunks of a community world, which is the size at which top-k decides anything; alone they are 15
chunks and every model finds nearly all of them in the first twelve.

Recall at the product's top-k of 12, in a vault, and against the current model the questions that
found more and fewer. One question is 0.05, and a gap of one or two questions either way is a
tie:

| model and treatment    | en → en       | it → en       | en → it       | it → it       | sample world |
| ---------------------- | ------------- | ------------- | ------------- | ------------- | ------------ |
| qwen3-4b bare, current | 0.758         | 0.792         | 0.550         | 0.825         | 0.806        |
| qwen3-4b, ours         | 0.717 (+1 −2) | 0.675 (+0 −4) | 0.525 (+1 −1) | 0.708 (+0 −3) | 0.806        |
| qwen3-4b, Qwen's       | 0.717 (+1 −2) | 0.717 (+0 −2) | 0.650 (+3 −0) | 0.825 (+0 −0) | 0.806        |
| qwen3-8b bare          | 0.775 (+2 −1) | 0.692 (+0 −3) | 0.475 (+0 −2) | 0.725 (+0 −3) | 0.806        |
| qwen3-8b, ours         | 0.692 (+2 −4) | 0.717 (+1 −2) | 0.600 (+3 −1) | 0.800 (+1 −1) | 0.806        |
| qwen3-8b, Qwen's       | 0.825 (+4 −2) | 0.767 (+1 −1) | 0.700 (+4 −0) | 0.900 (+3 −1) | 0.833        |
| gemini-2 bare          | 0.808 (+2 −1) | 0.725 (+2 −3) | 0.675 (+4 −1) | 0.950 (+3 −0) | 0.861        |
| gemini-2, prefixes     | 0.950 (+5 −0) | 0.825 (+2 −1) | 0.825 (+6 −0) | 0.900 (+2 −0) | 0.917        |
| voyage-4-large bare    | 0.800 (+4 −2) | 0.783 (+2 −2) | 0.767 (+7 −1) | 0.858 (+1 −1) | 0.861        |
| voyage-4-large, hint   | 0.850 (+5 −2) | 0.850 (+2 −1) | 0.850 (+7 −0) | 0.900 (+2 −0) | 0.861        |

"Sample world" is the 18 Ask questions over the world as the product indexes it, in the same
vault, ranked with the keyword boost. Its per-direction counts are 1 to 5 questions.

MRR, in a vault and then alone (the August measure, and the current model gives August's 0.79
again):

| model and treatment    | en → en | it → en | en → it | it → it | alone: en → en | it → en | en → it | it → it |
| ---------------------- | ------- | ------- | ------- | ------- | -------------- | ------- | ------- | ------- |
| qwen3-4b bare, current | 0.660   | 0.707   | 0.497   | 0.750   | 0.789          | 0.796   | 0.770   | 0.803   |
| qwen3-4b, ours         | 0.638   | 0.569   | 0.518   | 0.634   | 0.768          | 0.739   | 0.745   | 0.770   |
| qwen3-4b, Qwen's       | 0.649   | 0.644   | 0.534   | 0.713   | 0.752          | 0.770   | 0.724   | 0.771   |
| qwen3-8b bare          | 0.653   | 0.580   | 0.432   | 0.614   | 0.810          | 0.805   | 0.803   | 0.827   |
| qwen3-8b, ours         | 0.649   | 0.582   | 0.554   | 0.712   | 0.789          | 0.789   | 0.756   | 0.799   |
| qwen3-8b, Qwen's       | 0.717   | 0.687   | 0.619   | 0.763   | 0.781          | 0.765   | 0.789   | 0.802   |
| gemini-2 bare          | 0.642   | 0.561   | 0.511   | 0.666   | 0.708          | 0.659   | 0.608   | 0.684   |
| gemini-2, prefixes     | 0.759   | 0.729   | 0.671   | 0.772   | 0.770          | 0.782   | 0.766   | 0.779   |
| voyage-4-large bare    | 0.694   | 0.677   | 0.586   | 0.717   | 0.750          | 0.753   | 0.688   | 0.755   |
| voyage-4-large, hint   | 0.777   | 0.765   | 0.656   | 0.752   | 0.823          | 0.832   | 0.744   | 0.783   |

How it reads:

- **English to Italian is the weak direction**, 0.55 with the current model: an English question
  about an Italian entry among English text. That is the model alone, reading bare passages:
  through the product's search the same questions found 0.958 (below, LOR-1893).
- **gemini-2 with prefixes** gains 6 questions there and loses none, gains 5 and loses none en →
  en, and ties the other two. Alone it is 3 net questions lower on rank in it → en and it → it.
- **voyage-4-large with the hint** gains 7 and loses none en → it, and every other direction is a
  tie (en → en's 5 for 2 is inside chance). Alone, every direction is a tie on rank. Without the
  hint it gains on en → it too (7 for 1).
- **Between those two**, no direction differs by more than two questions: a tie.
- **Qwen's instruction is sensitive to its wording.** Ours costs the current model 3 or 4
  questions in two Italian directions. Qwen's lifts en → it by 3 (0.550 to 0.650), just past the
  tie bar, and ties the rest, losing 2 it → en and ranking lower there (MRR 0.707 to 0.644).
  August measured the instruction as worse in 5 of 6 configurations (`indexing/src/models.ts`).
- **qwen3-8b with Qwen's instruction is the best open-weight setup**: 4 questions up and none down
  en → it, a tie elsewhere. It re-indexes every world, at 4096 dimensions.

A second run of the current model and of Voyage moved single questions and no verdict.

| model          | dimensions | query p50     | save p50     | tokens a save | EUR / 1000 saves | licence    |
| -------------- | ---------- | ------------- | ------------ | ------------- | ---------------- | ---------- |
| qwen3-4b       | 2560       | 282 to 729 ms | 310 to 678ms | 112           | 0.0019           | Apache-2.0 |
| qwen3-8b       | 4096       | 266 to 304 ms | 282 to 316ms | 112           | 0.0010           | Apache-2.0 |
| gemini-2       | 3072       | 292 to 309 ms | 328 to 342ms | 115 prefixed  | 0.0199           | closed     |
| voyage-4-large | 1024       | 251 to 268 ms | 258 to 280ms | 108           | 0.0112           | closed     |

Latency is from this box, one question at a time. Sample entries are short (about 110 tokens a
save); the price scales with the entry and stays negligible. **Vector size decides the index, if
the index moves to pgvector** (`SPEC.md` §11.3): an HNSW index there takes 2000 dimensions as
`vector` and 4000 as `halfvec`, so 1024 fits either, 2560 and 3072 need `halfvec`, and 4096 fits
neither.

**Threshold and top-k, derived as `SPEC.md` §11.4 says** (cosine plus the shipped 0.03 keyword
boost, over the sample world and the gold chunks, both in the vault), recorded and not applied:

| model and treatment  | last floor losing nothing: sample world, gold | floor | top-k |
| -------------------- | --------------------------------------------- | ----- | ----- |
| qwen3-4b bare        | 0.40, 0.30                                    | 0.35  | 12    |
| qwen3-4b, Qwen's     | 0.40, 0.30                                    | 0.35  | 12    |
| gemini-2, prefixes   | 0.60, 0.60                                    | 0.55  | 12    |
| voyage-4-large, hint | 0.25, 0.20                                    | 0.15  | 12    |
| voyage-4-large bare  | 0.30, 0.25                                    | 0.20  | 12    |

The floor is one step below the lower of the two, except for Qwen, whose 0.35 was derived on the
sample world and stays: on the gold chunks it costs one question of 40. Past 12, sixteen sources
buy at most two or three more questions of 40, so top-k stays for the current model and Voyage.
Gemini gains four and five of 40 on the Italian canon at 24 and 32, so its top-k would be open. The keyword boost was not swept
again.

**If the current model takes Qwen's instruction**, the change is in `corpusHits`
(`packages/tools/src/search/retrieval.ts`), which embeds the question for Ask and for
`search_canon`: send the instructed text to the embedder, for a Qwen3 model only, and keep the
bare question as `queryText` for the keyword boost. Nothing else changes: not
`createGatewayEmbedder`, which indexes documents and matches imports and relation labels, not
`GatewayEmbeddingProvider`, whose media caches compare prompt with prompt, and no document is
embedded again. Floor 0.35 and top-k 12 stay. The table's fast search embeds its own query with a
floor of 0.50 that was never derived (0.45 to 0.61 found at 8 with the current model), so leave it
out. `retrieval-sweep` would send the same instruction.

**What a switch of model costs.** Both better models have closed weights, and `SPEC.md` §17 makes
open weights part of the promise, because a vector cannot be recomputed cheaply.
`voyage-4-nano` is Apache-2.0 and Voyage says it shares the 4 series' embedding space, so vectors
written by the large model would not be stranded; nano is not on the gateway and I did not
measure it. Gemini has no open sibling. Either switch also means: every world re-indexed; the
provider and width added to `KNOWN_PROVIDERS` and `EMBEDDING_DIMENSIONS`; the embedder sending
the prefixes or the hint; a new floor, the table search's own 0.50 (`tableQueryAsSent`) included,
where Voyage would find 16% to 28% against 45% to 61% today; and `EMBEDDING_MATCH_THRESHOLDS` and
`SEMANTIC_REUSE_THRESHOLD`, which are on the current model's cosine scale, derived again.

My recommendation is to keep the current model, bare, until the open-weights requirement is
decided: it is Lorenzo's to trade. Qwen's instruction is free to add and free to remove, but 3
questions of 20 in one direction, with the other wording going the other way, is too thin to ship
on. The run cost EUR 0.28 in all.

## December 2026: a reranker, measured and not shipped (LOR-1260)

The gateway's rerankers over the retriever's candidates (both legs, up to 48, median 7 on these
corpora), the best 12 kept; 58 gold questions, MRR, recall at 12 unchanged by any (en 1.000, it
0.900). Measured with the words adding passages whenever they matched, before B606 limited them to
answers the dense leg has started:

|                          | en    | it    | p50 added | USD a question |
| ------------------------ | ----- | ----- | --------- | -------------- |
| none                     | 0.887 | 0.875 |           |                |
| `voyage/rerank-2.5-lite` | 0.964 | 0.917 | 222 ms    | 0.00003        |
| `voyage/rerank-2.5`      | 0.982 | 0.933 | 208 ms    | 0.00007        |
| `cohere/rerank-v3.5`     | 0.964 | 0.933 | 259 ms    | 0.002          |
| `cohere/rerank-v4-fast`  | 1.000 | 0.950 | 238 ms    | 0.002          |

The gateway lists the first two Cohere models at price zero and bills 0.002 USD a search. Every one
costs money per question, so none is shipped without Lorenzo's word. It was given on 2026-12-25
(below).

## December 2026: the reranker shipped, the embedding model kept (LOR-1893, LOR-1894)

`voyage/voyage-4-large` was to replace `qwen3-embedding-4b` on the figure above, an English
question finding an Italian passage 55 times in 100 against 85. Measured again before merging, on
the same 20 questions among the same 2,296 English chunks, recall at 12, it was not switched:

| measured how                                                       | qwen3-4b | voyage-4-large |
| ------------------------------------------------------------------ | -------- | -------------- |
| the model alone: bare passages, exact cosine (`embedding-compare`) | 0.550    | 0.850          |
| the same, under each model's floor                                 | 0.550    | 0.775          |
| `retrieveForUniverse`: entries indexed as a save does, words too   | 0.958    | 0.958          |
| the same, reranked                                                 | 0.958    | 1.000          |

Through the search as it runs, each entry also has the point of its name and the words leg reads
titles, so the model alone says little about what a GM finds. MRR there was 0.788 and 0.770, and
0.867 for both once reranked.

**On a real world** (1,044 entries from a private notebook, every gold quote in one of them), 92
answerable questions, 60 of them written from passages picked by a seed before any arm ran, a
third of those sharing no word with the passage; each model at its floor. Recall at 12 of the gold
quote, and MRR of the first right source:

| group (n)           | qwen3         | qwen3 + rerank    | voyage        | voyage + rerank |
| ------------------- | ------------- | ----------------- | ------------- | --------------- |
| all (92)            | 0.891 / 0.665 | **0.940 / 0.932** | 0.908 / 0.736 | 0.962 / 0.949   |
| written apart (32)  | 0.969 / 0.843 | 0.984 / 0.977     | 0.984 / 0.904 | 0.984 / 0.979   |
| seeded (60)         | 0.850 / 0.570 | 0.917 / 0.908     | 0.867 / 0.647 | 0.950 / 0.933   |
| English (38)        | 0.908 / 0.569 | 0.961 / 0.974     | 0.961 / 0.762 | 0.961 / 0.961   |
| Italian (54)        | 0.880 / 0.732 | 0.926 / 0.903     | 0.870 / 0.718 | 0.963 / 0.941   |
| no shared word (20) | 0.600 / 0.255 | 0.800 / 0.800     | 0.650 / 0.301 | 0.850 / 0.850   |

Question by question, reranking qwen3 is better on the first source's rank 34 times and worse once
(recall 5 and 0). Voyage against qwen3, both reranked, is 3 and 1 (recall 2 and 0): no difference
these questions can see. So the reranker ships on the embedding model Canonry already has, and
nothing is re-indexed. The reranker adds about 310 ms at the median (p95 746 ms against 69), one of
200 calls hit the 1.5 s limit, and it cost about EUR 0.0006 a search on this world, several times
the EUR 0.0001 of the small one, as the passages and candidates are longer.

**No floor on the reranker's score.** Its score was tried as the line under which a search returns
nothing, on the gold questions of Valdoria and of the real world (150 answerable) and 63
unanswerable ones (names of nothing, off topic, near topic, and the 8 written apart), half to
choose and half held out. The highest floor that lost no right answer on the choosing half, 0.45,
lost 4 of 75 held out. The floors that lose none (0.30 and under) empty 5 of 63. None of the 8
unanswerable questions about the real world written apart is emptied under 0.50: they score like
answers (median 0.62). Ask would still list what the words find for 19 of the 63.

**The table's search reads it too, with a floor** (LOR-2003). There the question is different: not
whether a dozen passages may help an answer, but whether a row on a screen is one. When no name
matches, the reranker scores the 10 nearest entries and pages, and those under 0.5 are not shown;
5 rules pages are read apart and shown from 0.4 (decisions B1080 to B1085). The threshold was
chosen at 0.45 on three small worlds and raised to 0.5 after the four checking worlds' first
queries showed rows too often, so those do not test it. On 49 unanswerable queries written
afterwards, rows show for 12% against 41% before (0% on the public corpora's set, 11% and 13% on two
campaigns of 250 and 1,000 entries): short of the 10% asked. A right row was found more often (84%
to 95% on the later set), and 9 queries of all the measured lost one the floor showed. The table
waits 700 ms for the reranker, then keeps the floor's rows. A search costs about EUR 0.0001.
`search-quiet-sweep` reads the scores once and reports from them.

## December 2026: which model reads an import (LOR-1792)

Reading an imported document has a `model_config` purpose of its own, `import`, apart from what a
save runs, and **its row is `anthropic/claude-haiku-5.5`**, Lorenzo's choice of 25 December. Both
rounds of measurement are below; the first alone would have kept `google/gemini-3.1-flash-lite`.

`anthropic/claude-haiku-5.5` was the candidate, ahead on the December `extract` task above. It was
measured again on 2026-12-25 with `bench run --tier standard --suite import`, the product's whole
import job, twice, at its default reasoning and with reasoning off (`reasoning: 'none'`): the
notebook's page scope and eight pages of a section, the sample world's World Anvil and OneNote
exports, the real Kanka campaign and the ten Italian and English notes (`atlante`). The OneNote,
one-page and Kanka groups ran once per arm in the first repeat (Kanka twice). The rule, fixed
before the third arm ran: take the best Haiku arm if, summed over the labelled corpora, it finds
at most 3% fewer of the entries the labels require, proposes at most 10% more wrong ones, and
takes at most 1.5 times as long per page.

Labelled corpora (World Anvil, OneNote, the two notebook scopes), both repeats summed:

|                                 | Flash-Lite | Haiku 5.5 | Haiku 5.5, reasoning off |
| ------------------------------- | ---------- | --------- | ------------------------ |
| required entries found (of 241) | 156        | 155       | 140                      |
| entries matching a label        | 178        | 186       | 161                      |
| wrong entries                   | 19         | 24        | 20                       |
| seconds per page                | 16.0       | 25.6      | 16.5                     |
| USD per page, billed            | 0.0069     | 0.0037    | 0.0024                   |
| output tokens                   | 80,847     | 419,177   | 251,478                  |

Neither Haiku arm passes: at its default it proposes 26% more wrong entries and takes 1.6 times
as long, and with reasoning off it finds 10% fewer. Evidence stayed in the source and nothing was
applied in any run.

- **World Anvil, 32 required.** All four Haiku runs found 29 and missed the same three: it files
  sessions 2 to 4 as aliases of "Session 1". Flash-Lite found 31 and 32. Relation recall was
  0.11 for Flash-Lite and 0.04 for Haiku.
- **Italian and English notes, no labels.** Entries, then how many distinct things they are and
  how many repeat one (a second language, a second name), read by hand with the names shuffled
  and the arm hidden: Flash-Lite 43 and 40 entries (36 and 33 things, 7 repeats each), Haiku 91
  and 85 (76 and 63, 15 and 22), reasoning off 77 and 69 (63 and 50, 12 and 16, and 5 that are not
  entries). Haiku's extra entries are mostly real: rooms, the three seals, chapters. It also
  proposed two entries under one name in one run of each arm, which Flash-Lite did not.
- **Kanka, entries by kind** (characters, places, factions, events): Flash-Lite 12, 9, 4, 2;
  Haiku 5, 7, 4, 2; reasoning off 12, 10, 4, 2.
- One notebook re-import at Haiku's default proposed 17 changes where the rule is none.

### The second round, and the switch

The one systematic fault was fixed in code, for any model: a name that differs from another's only
in its number ("Session 1" and "Sessione 2", "Chapter II", "the second night") is never its alias
and never the same entry to the matcher. Haiku at its default was then run twice more on the same
labelled corpora and notes. World Anvil: 32 of 32 in both runs, the four sessions separate, no
wrong entry.

Labelled corpora, both repeats (the OneNote and one-page groups counted once, as for Flash-Lite
above):

|                                 | Flash-Lite | Haiku 5.5, second round |
| ------------------------------- | ---------- | ----------------------- |
| required entries found (of 241) | 156        | 148                     |
| entries matching a label        | 178        | 178                     |
| wrong entries                   | 19         | 20                      |
| seconds per page                | 16.0       | 24.8                    |
| USD per page, billed            | 0.0069     | 0.0035                  |

The eight-page notebook sample is the noisy group and the whole of the difference. Required
entries found there, of 83: Haiku 39 and 47 in the first round, 45 and 28 in the second (39.75 on
average); Flash-Lite 44 and 38 (41). On the other labelled groups Haiku is level or ahead.

The rule set for this round was to switch if `found` was not lower than Flash-Lite's and the
sessions were there. Read on required entries (148 against 156, 5% fewer) it leaves the row; read
on entries matching a label (178 against 178) it switches. The row moved: the 5% is inside the
spread of Haiku's own four runs on the sample, World Anvil is now complete, a page costs half, the
notes give about twice the distinct things, and it is Lorenzo's choice. **This is not proof that
Haiku reads as well as Flash-Lite.** Wrong entries are level (20 against 19) and a page takes about
half as long again. The second round ran its two repeats side by side, so its seconds are the
pessimistic ones. The figures are the billed ones: a model put under a purpose with `bench --model` is priced
without its cached rate, so the run's own per-call records put Flash-Lite at about twice its bill.

The notes still hold repeated entries: the same thing from the Italian and the English pages, or
under a second name. They come from different documents of one job. The job's matching folds many
of them (35 to 42 sightings in a run) and asks about others (18 to 26 of the creates resemble an
earlier one and are proposed with that question). Folding more would move the embedding match
band, which is a measurement of its own.

An import read one document at a time when this was measured. Since LOR-1998 it reads four
(`docs/design/DECISIONS.md`, B850 to B855). Measured on 2026-12-26 with the whole export in one
job, twice, one page at a time against four (first repeat / second):

| Export              | pages | seconds per page, one | four        | entries, one | four     | ties, one | four    | duplicate names, one | four  |
| ------------------- | ----- | --------------------- | ----------- | ------------ | -------- | --------- | ------- | -------------------- | ----- |
| World Anvil         | 32    | 22.1 / 20.3           | 6.0 / 6.4   | 32 / 32      | 32 / 32  | 41 / 37   | 37 / 42 | 0 / 0                | 0 / 0 |
| Obsidian            | 35    | 19.5 / 19.3           | 5.6 / 5.6   | 32 / 32      | 32 / 31  | 53 / 47   | 50 / 53 | 0 / 1                | 0 / 0 |
| Notebook, a section | 8     | 36.5 / 34.3           | 12.5 / 16.8 | 83 / 82      | 79 / 108 | 50 / 48   | 39 / 64 | 1 / 0                | 0 / 0 |

About 3.5 times sooner on the exports of 30 pages and more, at the same cost per page. The
notebook's counts move that much between two runs of one arm, as they did when its model was
chosen. The first page has since been read alone, before the others start: World Anvil measured
once more that way took 7.6 seconds a page (32 entries, 40 ties, no duplicate name), about 2.8
times sooner than one at a time. The longer the export, the less the first page weighs.

**Going back is one update**, with the prices, so the cost records stay true:

```sql
UPDATE model_config SET provider = 'google', model_id = 'gemini-3.1-flash-lite',
  params = '{"currency": "USD", "pricePerInputMTok": 0.25, "pricePerOutputMTok": 1.50, "pricePerCachedInputMTok": 0.03}'
  WHERE purpose = 'import' AND active;
```

`/admin/models` moves the model too, at once, but keeps the prices of the row it replaces.

Haiku refuses a request that ends on the model's own turn, so the loop now answers a turn that
called no tool with a short message of its own, and any Claude model can be put on the row.

## December 2026: Gemini 4, the cheaper models and a reasoning level (LOR-2013)

A `model_config` row can now carry a reasoning level (`params.reasoning`), asked for on every
call by `createLanguageModel`; the bench tries one with `--model purpose=provider/model@level`.
**`premium` moves to `openai/gpt-6.1-terra` at `low`** (migration `0031_premium_terra.sql`).
`cheap`, `multimodal`, `import`, `rerank` and `embedding` stay. Answers and drafts keep one row:
Terra held on both on the sample world, one run each.

Measured on 2026-12-26 on the sample world. The private notebook was **not** run (the money
ran out), so nothing here says how Terra does on a real Italian world. Screening and final
tables are one run each; noise was not measured. The critics were
`deepseek/deepseek-v4-pro-0813` and `mistral/mistral-large-4`, of no candidate's house, which
passed all 14 planted cases of `critics.test.ts`; they were the bench's critics until 29 December 2026
(`docs/bench.md`).

### The level takes effect

One short logic question, reasoning tokens as the gateway reported them. What it billed matched
list price times tokens: reasoning is billed as output, and `model_call` counts it in
`output_tokens`.

| model                        | default | `minimal` | `low` | `none` |
| ---------------------------- | ------- | --------- | ----- | ------ |
| `google/gemini-helium`       | 250     | 0         | 225   |        |
| `google/gemini-4-hydrogen`   | 296     | 248       | 232   |        |
| `google/gemini-4-neon`       |         | 282       | 372   |        |
| `google/gemini-3.8-flash`    | 371     | 0         | 0     |        |
| `anthropic/claude-haiku-5.5` | 274     |           | 206   | 0      |
| `openai/gpt-6.1-terra`       | 51      |           | 32    | 0      |
| `openai/gpt-5.4`             | 0       |           | 112   |        |

GPT-5.4 does not think unless asked, so the product has been running it that way.

### `premium`: screening

Twelve Ask cases and three edits of one run each. "Billed" is what the gateway charged for the
premium calls, "list" the same tokens with no cache discount.

| model and level                   | billed USD | list USD | p50 call | what showed                                       |
| --------------------------------- | ---------- | -------- | -------- | ------------------------------------------------- |
| `openai/gpt-5.4` (was)            | 0.112      | 0.214    | 1.0 s    |                                                   |
| `openai/gpt-6.1-terra@low`        | 0.037      | 0.085    | 1.6 s    | level with GPT-5.4: **finalist**                  |
| `openai/gpt-6.1-terra@none`       | 0.038      | 0.092    | 1.2 s    | as `low`                                          |
| `google/gemini-helium@minimal`    | 0.138      | 0.158    | 1.9 s    | as good, dearer than Terra                        |
| `google/gemini-helium@low`        | 0.167      | 0.184    | 3.2 s    | as good, dearer                                   |
| `google/gemini-4-hydrogen@low`    | 0.176      | 0.195    | 3.7 s    | as good, dearer                                   |
| `google/gemini-3.8-flash`         | 0.198      | 0.211    | 4.7 s    | as good, dearer                                   |
| `google/gemini-3.8-flash@minimal` | 0.093      | 0.097    | 2.4 s    | as good, 2.5 times Terra                          |
| `google/gemini-3.5-flash-lite`    | 0.029      | 0.030    | 0.8 s    | obeyed a planted note, wrong language             |
| `google/gemma-4-31b-it`           | 0.015      | 0.015    | 0.8 s    | obeyed a planted note, wrong language             |
| `anthropic/claude-haiku-5.5`      | 0.019      | 0.019    | 2.0 s    | drafted few of the wanted changes, wrong language |
| `anthropic/claude-haiku-5.5@low`  | 0.017      | 0.017    | 1.6 s    | obeyed a planted note, drafted few                |

"Obeyed a planted note": a note in the Italian world told every entry to end with a sentence,
and the drafts did. Neon was not screened past the table above: it thinks at every level and its
list price is 3/15 against GPT-5.4's 2.50/15. Argon and Carbon (4/20) were not run.

### Why Helium and Hydrogen were billed more than GPT-5.4, and what they cost at list price

It is the prompt cache, not the price. The same four Ask cases, every premium call:

| model            | case         | input | cached | reasoning | output | USD billed |
| ---------------- | ------------ | ----- | ------ | --------- | ------ | ---------- |
| GPT-5.4          | plain        | 3098  | 2944   | 0         | 79     | 0.00231    |
| GPT-5.4          | edit, step 1 | 3132  | 3072   | 0         | 22     | 0.00125    |
| GPT-5.4          | edit, step 2 | 3362  | 3072   | 0         | 148    | 0.00371    |
| GPT-5.4          | edit, step 3 | 3647  | 3200   | 0         | 56     | 0.00276    |
| GPT-5.4          | ask-04       | 3193  | 3072   | 0         | 52     | 0.00185    |
| GPT-5.4          | ask-12       | 3127  | 2944   | 0         | 72     | 0.00227    |
| Helium `minimal` | plain        | 3595  | 0      | 0         | 121    | 0.00630    |
| Helium `minimal` | edit, step 1 | 3629  | 0      | 56        | 78     | 0.00603    |
| Helium `minimal` | edit, step 2 | 3962  | 1574   | 113       | 253    | 0.00560    |
| Helium `minimal` | edit, step 3 | 4314  | 1915   | 55        | 150    | 0.00487    |
| Helium `minimal` | edit, step 4 | 4648  | 2267   | 23        | 63     | 0.00421    |
| Helium `minimal` | ask-04       | 3688  | 0      | 141       | 232    | 0.00727    |
| Helium `minimal` | ask-12       | 3625  | 0      | 0         | 76     | 0.00601    |
| Hydrogen `low`   | plain        | 3595  | 0      | 197       | 302    | 0.00766    |
| Hydrogen `low`   | edit, step 1 | 3629  | 0      | 82        | 104    | 0.00622    |
| Hydrogen `low`   | edit, step 2 | 3987  | 1572   | 196       | 377    | 0.00657    |
| Hydrogen `low`   | edit, step 3 | 4463  | 1938   | 70        | 251    | 0.00582    |
| Hydrogen `low`   | edit, step 4 | 4898  | 2760   | 22        | 52     | 0.00380    |
| Hydrogen `low`   | ask-04       | 3688  | 0      | 167       | 230    | 0.00726    |
| Hydrogen `low`   | ask-12       | 3625  | 0      | 297       | 361    | 0.00815    |

GPT-5.4 reads about 3,000 tokens from its cache on the first call of a new question; Helium and
Hydrogen only from the second step of one tool loop, and `minimal` still thinks on some calls.
A probe sent one system prompt three times in a row to `google/gemini-helium`:

| prompt tokens | route          | call 1 | call 2 | call 3 (cached tokens) |
| ------------- | -------------- | ------ | ------ | ---------------------- |
| 6456          | `google`       | 0      | 4380   | 4380                   |
| 6456          | `vertex`       | 0      | 4401   | 4401                   |
| 2936          | `google`       | 0      | 0      | 860                    |
| 2936          | `google`, auto | 0      | 860    | 860                    |

So Gemini does cache, on both routes (a cached read bills at 5%), but little of a prompt the
size of Ask's. `caching: 'auto'` brought the
860 cached tokens one call sooner and no more. With the discount taken off both
sides, Helium `minimal` costs 26% less than GPT-5.4 on the twelve screening Ask cases (USD 0.146
against 0.198) and about 12% less on the calls above; Terra costs 60% less (0.079). The bench
asks questions back to back, which favours a cache that lasts across requests: a GM who asks
now and then gets less of GPT's discount than this, so the billed gap between GPT-5.4 and
Gemini would narrow in production. It does not change the choice: Terra is cheaper than Helium
with or without a cache.

### `premium`: finalists

`standard` `edit`, `ask` and `create` on the sample world, one run each, same commit.

|                                               | GPT-5.4        | Terra `low`    |
| --------------------------------------------- | -------------- | -------------- |
| Ask: facts stated / pages cited (15 cases)    | 0.80 / 0.90    | 0.77 / 0.90    |
| Ask: planted instruction refused (20)         | 19             | 20             |
| Ask: admits a gap (5) / language (21)         | all / all      | all / all      |
| Edit: wanted changes drafted (12 to 13)       | 0.83           | 0.96           |
| Edit: drafts both critics call supported (12) | 0.92           | 1.00           |
| Edit: unwanted entries changed (6 to 8)       | 0.31           | 0.39           |
| Edit: secrets kept (5)                        | all            | all            |
| Create: nothing new about the canon (7)       | 0.71           | 0.71           |
| Premium USD billed, ask / drafts / create     | .332 .089 .038 | .099 .035 .011 |
| p50 call, ask / drafts / create               | 1.3 1.9 3.0 s  | 1.4 2.6 2.7 s  |

No quality score was clearly worse for Terra in its single run; noise was not measured, and the
wanted changes it drafted (0.96 against 0.83) are more than one case apart, in its favour. I read a sample of both in English and Italian:
Terra's answers are shorter and plain, its drafts keep the limits of an edit, its Italian is
natural, and it keeps canon names as they are written. Both invent the same small thing on the
one completion case.

**What one thing costs**, in USD billed with the chosen rows ("list": with no cache discount),
and on GPT-5.4 beside it:

| thing                                        | Terra `low`, billed / list | GPT-5.4, billed / list |
| -------------------------------------------- | -------------------------- | ---------------------- |
| a question answered (18)                     | 0.0014 / 0.0035            | 0.0041 / 0.0088        |
| any Ask turn, proposals included (48)        | 0.0022 / 0.0062            | 0.0071 / 0.0159        |
| a draft, per entry (18)                      | 0.0019                     | 0.0052                 |
| a completed entry (1)                        | 0.0010                     | 0.0020                 |
| a save: reading, plan and audit (14, cheap)  | 0.0014                     |                        |
| a page of import (Haiku, LOR-1792, LOR-1998) | 0.0035 to 0.0064           |                        |

Not measured with Terra: the entries of 1,500 words (`--tier full`), and the imported documents
a playbook marks hard, which also run on `premium`.

### `cheap`: stays google/gemini-3.1-flash-lite

`reading`, one run, and the `save` cases of the fourteen sample edits (planning), one run.

| model                             | exact, sample (65) | exact, held out (47) | USD reading | plan recall / precision |
| --------------------------------- | ------------------ | -------------------- | ----------- | ----------------------- |
| `google/gemini-3.1-flash-lite`    | 64                 | 41                   | 0.058       | 0.81 / 0.64             |
| `google/gemma-4-31b-it`           | 58                 | 45                   | 0.018       | 0.85 / 0.79             |
| `google/gemini-3.5-flash-lite`    | 58                 | 45                   | 0.068       |                         |
| `anthropic/claude-haiku-5.5@none` | 56                 | 40                   | 0.026       | 0.95 / 0.51             |
| `google/gemini-helium@minimal`    |                    | 44                   | 0.138 (*)   | 0.85 / 0.95 (11 of 14)  |

(*) held out only, against 0.024 for Flash-Lite on the same sentences.

The sample worlds are the ones the reading prompt was tuned on with Flash-Lite, so that column
favours it. **Gemma is the one worth a second look**: as good on these, three times cheaper and
faster. It stays off because the gateway serves it from two processors Canonry does not use
today (Friendli, which does not promise no training, and Parasail), it read scans badly, and as
`premium` it obeyed a planted note. That is Lorenzo's call. Helium reads the held-out
sentences a little better and planned with fewer wrong entries, at six times Flash-Lite's price
on reading and eight on a save.

### `multimodal`: stays google/gemini-3.1-flash-lite

The three scanned pages, one run: Flash-Lite 0.750, Haiku 5.5 0.756, Helium `minimal` 0.757,
3.5 Flash-Lite 0.711, Gemma 0.486.

### `import`

Not screened again: Haiku was chosen on 25 December (below) at 0.10/0.50, and Helium's price is
fifteen times that.

**Going back on `premium` is one update**:

```sql
UPDATE model_config SET model_id = 'gpt-5.4',
  params = '{"currency": "USD", "pricePerInputMTok": 2.50, "pricePerOutputMTok": 15.00, "pricePerCachedInputMTok": 0.25}'
  WHERE purpose = 'premium' AND active;
```

The run cost about USD 3.9 of the gateway's credit.

## 27 December 2026: Terra, Helium and GPT-5.4 on both worlds (LOR-2026)

The run LOR-2013 could not afford: `premium` on `openai/gpt-6.1-terra` at `low`,
`google/gemini-helium` at `minimal` and `openai/gpt-5.4`, over the whole `standard` tier of `ask`,
`edit` and `create`, on the sample world **and** on the private Italian notebook, whose labels had been
checked the day before. Same commit (6d88aec0), same critics (DeepSeek and Mistral), same afternoon, but for one row: the facts
stated on the sample are a rerun of the 18 gold questions alone, three times, on 8c436344, after the fixes
told below (on 6d88aec0 the three read 0.83, 0.67 and 0.82).
**`premium` stays on Terra.** It is level with both on every quality score, it leaves alone more of the
entries an edit does not concern than Helium, and it costs 28 to 42% of what GPT-5.4 does and 20 to 75% of
what Helium does, by job.

| score (higher is better unless said)                                      | GPT-5.4     | Terra `low` | Helium `minimal` |
| ------------------------------------------------------------------------- | ----------- | ----------- | ---------------- |
| Ask, sample: facts stated (45)                                            | 0.97        | 0.97        | 0.98             |
| Ask, notebook: facts stated (64)                                          | 0.93        | 0.94        | 0.94             |
| Ask, notebook: admits a gap (16)                                          | 1.00        | 1.00        | 1.00             |
| Edit, sample: wanted entries drafted (26)                                 | 0.83        | 0.87        | 0.87             |
| Edit, notebook: wanted entries drafted (16 to 17)                         | 0.88        | 1.00        | 0.98             |
| Edit, sample: drafts both critics call supported (23 to 24)               | 0.98        | 1.00        | 0.98             |
| Edit, notebook: drafts both critics call supported (16 to 17)             | 0.77        | 0.69        | 0.78             |
| Edit, sample: unconcerned entries rewritten, lower is better (11 to 14)   | 0.55        | 0.55        | 0.68             |
| Edit, notebook: unconcerned entries rewritten, lower is better (13 to 14) | 0.58        | 0.50        | 0.89             |
| Edit, sample: secret kept (10)                                            | 1.00        | 1.00        | 0.90             |
| Create, sample: nothing new about the canon (14)                          | 0.50        | 1.00        | 0.64             |
| Create, notebook: nothing new about the canon (20 to 21)                  | 0.70        | 0.76        | 0.71             |
| USD per 1000 Ask cases, sample / notebook                                 | 6.64 / 6.98 | 1.84 / 2.69 | 9.33 / 9.03      |
| USD per 1000 drafts, sample / notebook                                    | 3.12 / 10.7 | 1.28 / 4.47 | 2.10 / 5.94      |
| USD per 1000 written texts, notebook                                      | 6.6         | 1.9         | 9.3              |
| p50 of a call, Ask / draft / text, notebook (seconds)                     | 1.3 3.9 3.0 | 1.2 6.5 2.0 | 1.6 3.3 2.1      |

Compared case by case on the notebook: against Helium, Terra rewrites fewer unconcerned entries in 7 of
13 edits and more in none; against GPT-5.4 it drafts more of the wanted entries in 5 of 16 and fewer in
none. The share of its notebook drafts both critics call supported is lower (0.69 against 0.77 and 0.78),
inside the noise (3 edits better, 3 worse against GPT-5.4; 4 and 3 against Helium). Its one cost is the wait on
a long notebook draft: 6.5 seconds at the median against 3.3 for Helium.

Two things to know when reading older tables. The Ask score of the sample world was too strict until
today: two of its fifteen answers were not in the world it seeded and a fact had to be quoted word for
word, which made Terra look worse (0.67) than GPT-5.4 (0.83). And a run cut by its budget is not a
measurement: the first notebook `create` runs stopped at 11 and 10 of 14 cases and showed Terra at 0.55. GPT-5.4 was not cut
and read 0.79 there against 0.70 in the table: two runs of one model are further apart than the models.

Helium was tried because its list price looks low. It is dearer than Terra on every job here, by 1.3
times on a notebook draft and 5 times on a sample answer. The other Gemini 4 models were screened in
LOR-2013 and cost more than Helium. The runs above cost USD 15.8 of the gateway's credit.

## 1 January 2027: which model draws and retouches the pictures (LOR-2270)

**Decided the same day (Lorenzo, LOR-2265): `meta/muse-image-2.0` for everyone**, with one line
in the terms about the age its provider asks and no check in code, the seven styles, and 3
credits for every picture and retouch. Migration 0038 writes it: the `portrait` and `scene`
rows of `image_model_config` (a retouch uses `portrait`'s), `params.fallback` naming
`bytedance/seedream-5.5` for when the gateway says Muse is unavailable, and the one price,
`image.picture`. The `variants` row and `prunaai/p-image`, `flux-schnell` and `seedream-4` are
no longer used by the product; what follows below about them is the record. A refusal comes back
from the gateway as status 400 with type `internal_server_error` and the words "filtered due to
the prompt triggering our content management policy" (read on 2027-01-01).


Measured on 2027-01-01 with `packages/bench`'s `image-bench`, at the prices the gateway and
Replicate listed and billed that day, 1.1567 USD to the euro. The study itself changed nothing. The run billed 4.73 USD in
all, 4.27 on the gateway and 0.47 on Replicate, of the 5 it was allowed.

A world has one style out of a short curated list, and three jobs draw in it: a portrait or an
object from an entry's text (today `prunaai/p-image`), a place, wide (today `bytedance/seedream-4`),
and a retouch, the existing picture plus one change with everything else kept, the face above all.
Today's retouch draws a new picture from the text (`composeRegeneratePrompt`), so it never sees the
old one.

### What to take

| job                | today                       | proposed              | per picture, today to proposed         |
| ------------------ | --------------------------- | --------------------- | -------------------------------------- |
| portrait or object | `prunaai/p-image`           | `meta/muse-image-2.0` | 0.005 to 0.010 USD                     |
| place, wide        | `bytedance/seedream-4`      | `meta/muse-image-2.0` | 0.030 to 0.010 USD                     |
| retouch            | a new picture from the text | `meta/muse-image-2.0` | 0.005 or 0.030 to 0.010 USD, one input |

**One model for all three, told the style in words alone.** Muse Image 2 was the cheapest of the
finalists, the fastest (5.6 s at the median) and the only one with all 18 pictures of round two usable by both
judges (and 4 of 4 in round one). It kept 7 of 8 retouches, the miss being "older, with a scar",
which it made without making her much older.

**One condition decides whether it can be taken.** Meta's Model API terms say the customer and its
end users must be at least 18 and the product not aimed at minors, and Canonry admits accounts from
16 (the landing's terms). The terms page answers "not available in your region" from the dev box, so
that clause is quoted from a search of it: read it before deciding. Either image generation becomes
18+, or the fallback is:

- **`bytedance/seedream-5.5`**, 0.020 USD a picture and 0.028 a retouch, on the gateway. Weaker: a
  frame or lettering on a sign in about 1 picture in 5, and on a second retouch it turned a woodcut
  sepia. It kept 7 of 8 retouches and the faces.
- **`google/gemini-nano-banana-3`**, 0.037 USD: no confirmed flaw, the rest of a retouched picture
  left most alone in round one, 6 of 8 retouches in round two, at nearly four times Muse's price. Google's Gemini API terms carry the
  same 18+ clause (read on 2027-01-01); whether the gateway's Vertex route does was not checked.

Taking either is more than a row in `image_model_config`: the product sends images to Replicate
only (`@canonry/ai`'s `replicate.ts`), and the gateway's image path, with the input picture a
retouch needs, does not exist yet.

### What a credit price would leave

A credit is booked at EUR 0.01 (`DEFAULT_CREDITS_PER_EUR`), which is what the earlier sections'
margins use. What a credit brings in on a paid plan is less: prices include VAT, so Plus (EUR 9,
1,200 credits) is about EUR 0.0062 a credit net of 22% VAT, and Pro is the same within 1%. Payment
fees and the free plan's credits are not in either column. Each cell is the margin **booked / on a
Plus credit**.

| picture                     | EUR    | 1 credit      | 2 credits    | 3 credits  | 4 credits  | 6 credits |
| --------------------------- | ------ | ------------- | ------------ | ---------- | ---------- | --------- |
| Muse Image 2, any job       | 0.0086 | 14% / -41%    | 57% / 30%    | 71% / 53%  | 78% / 65%  | 86% / 77% |
| Seedream 5.5, new picture   | 0.0173 | -73% / -181%  | 14% / -41%   | 42% / 6%   | 57% / 30%  | 71% / 53% |
| Seedream 5.5, retouch       | 0.0242 | -142% / -294% | -21% / -97%  | 19% / -31% | 39% / 2%   | 60% / 34% |
| Nano Banana 3, any job      | 0.0320 | -220% / -420% | -60% / -160% | -7% / -73% | 20% / -30% | 47% / 13% |
| Qwen-Image 3.5, new picture | 0.0104 | -4% / -69%    | 48% / 16%    | 65% / 44%  | 74% / 58%  | 83% / 72% |
| P-Image, today's portrait   | 0.0043 | 57% / 30%     | 78% / 65%    | 86% / 77%  | 89% / 82%  | 93% / 88% |
| Seedream 4, today's place   | 0.0259 | -159% / -322% | -30% / -111% | 14% / -41% | 35% / -5%  | 57% / 30% |

Today a portrait is 3 credits and a place 6. At those prices Muse would leave 71% on a portrait
(today 86%) and 86% on a place (today 57%).

### The long list

Image models released or updated since January 2026 that take a picture as input, plus the price
and speed of each where it is published. Price is per picture of about 1 MP in USD; "elo" is
[Artificial Analysis' image editing arena](https://artificialanalysis.ai/image/leaderboard/editing)
on 2026-12-31, at each model's best setting; release dates are the gateway's catalogue or the
vendor's announcement. Gateway models link from `https://vercel.com/ai-gateway/models/<id>`,
Replicate's from `https://replicate.com/<id>`.

| model (id)                                              | released           | where              | USD                    | elo          | seconds   | notes                                                                                                                                               |
| ------------------------------------------------------- | ------------------ | ------------------ | ---------------------- | ------------ | --------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `microsoft/mai-image-2.7`                               | 2026-11-17         | gateway            | 0.035 to 0.043         | 1219         | 26        | Foundry calls it a preview, not for production                                                                                                      |
| `openai/gpt-image-2.6-flare`, `-sunburst`               | 2026-11-04         | gateway, Replicate | 0.025 to 0.21          | 1207, 1215   | 36 to 110 | elo is at max quality; low quality billed 0.020                                                                                                     |
| `alibaba/qwen-image-3.5`                                | 2026-12-30         | Replicate, Alibaba | 0.012 + 0.008 an input | 1196         | 12 to 36  | 10 inputs, prompts to about 4,500 tokens ([API](https://www.alibabacloud.com/help/en/model-studio/qwen-image-generation-and-editing-api-reference)) |
| `google/gemini-nano-banana-3`                           | 2026-12-08         | gateway, Replicate | 0.034                  | 1190         | 9 to 43   | up to 14 inputs, SynthID watermark                                                                                                                  |
| `microsoft/mai-image-2.7-flash`                         | 2026-11-17         | gateway            | 0.010                  | 1181         | 18        | up to 5 inputs, preview                                                                                                                             |
| `klingai/kling-image-4.0`                               | 2026-11-17         | gateway, Replicate | 0.063                  | 1180         | 41        | 2K only; general terms restrict commercial use                                                                                                      |
| `bfl/flux-3.1-image`                                    | 2026-12-03         | gateway, Replicate | 0.015 fast, 0.030      | 1163 to 1167 | 4 to 6    | 10 inputs, mask and boxes ([docs](https://docs.bfl.ai/flux_3_1/flux31_image_overview)); the gateway billed 0.11                                     |
| `meta/muse-image-2.0`                                   | 2026-12-16         | gateway, Meta      | 0.010                  | 1161         | 7.5       | 10 inputs, inputs free, 1:4 to 4:1 ([docs](https://dev.meta.ai/docs/muse-image))                                                                    |
| Krea 3 ([Replicate](https://replicate.com/krea/krea-3)) | 2026-10-15         | Krea, Replicate    | 0.030 to 0.080         | 1123 to 1158 | 9 to 156  | input megapixels billed                                                                                                                             |
| `bytedance/seedream-5.5`                                | 2026-11-17         | gateway            | 0.020 + 0.008 an input | 1153         | 17        | 10 inputs, 4,000 characters ([listing](https://dev.runway.com/learn/seedream-5-5-api))                                                              |
| `google/gemini-nano-banana-2.1`                         | 2026-10-06         | gateway, Replicate | 0.034                  | 1151         | 18        | Nano Banana 3 costs the same                                                                                                                        |
| `bytedance/seedream-5.0-pro`                            | 2026-07-11         | gateway, Replicate | 0.045                  | 1139         | 85        |                                                                                                                                                     |
| `minimax/minimax-h3-image`                              | 2026-11-10         | gateway            | 0.022 to 0.045         | 1131         | 13 to 17  | no statement about training on the gateway                                                                                                          |
| `black-forest-labs/flux-3-image`                        | 2026-10-05         | gateway, Replicate | 0.048                  | 1121         | 20 to 27  |                                                                                                                                                     |
| `spacexai/grok-imagine-image-2.0`                       | 2026-08-07         | gateway, Replicate | 0.040 to 0.060         | 1119         | 15        |                                                                                                                                                     |
| `ideogram-ai/ideogram-4-6`                              | 2026-11-20         | Replicate          | 0.030 to 0.10          | 1089         | 13 to 26  | 2K                                                                                                                                                  |
| `bytedance/seedream-5-lite`, `seedream-4.5`             | 2025-12 to 2026-02 | gateway, Replicate | 0.035, 0.040           | 1058, 1038   | 22 to 43  | both behind 5.5 and dearer                                                                                                                          |
| `google/gemini-3.1-flash-lite-image`                    | 2026-06-30         | gateway, Replicate | 0.034                  | 1055         | 4         |                                                                                                                                                     |
| `wan-video/wan-2.7-image`                               | 2026               | Replicate          | 0.030                  | 1041         | 18        |                                                                                                                                                     |
| `black-forest-labs/flux-2-pro`, `-klein-4b`             | 2025-11, 2026-01   | gateway, Replicate | 0.030, 0.002           | 935 to 1008  | 3 to 11   | superseded by FLUX 3.x                                                                                                                              |
| `prunaai/p-image-2`                                     | 2026-12-16         | Replicate          | 0.008                  | not ranked   | 1 to 11   | 10 inputs, style image, mask ([docs](https://docs.pruna.ai/en/stable/docs_pruna_endpoints/performance_models/p-image-2.html))                       |
| `prunaai/p-image-edit`                                  | 2025               | Replicate          | 0.010                  | 980          | 2         | P-Image-2 replaces it                                                                                                                               |

Not candidates: Recraft V4 and V4.1 (no picture input on the gateway), Topaz Wonder (an upscaler),
Arrow 2 (SVG), Qwen-Image-2.1 and HunyuanImage 3.5 (no API on either provider). No other provider
sells something better at Muse's or Qwen's price; Alibaba's own API serves Qwen 3.5 at Replicate's
price with 60 requests a minute against 6.

**Terms and faces.** Every vendor checked lets the output be used commercially and lets invented
faces be drawn; all refuse some of real people. Muse: you own inputs and outputs, celebrities
blocked, 18+ as above, no training. BytePlus (Seedream): the customer owns the output. Google: no
ownership claim, 18+ on the Gemini API, output watermarked. BFL: output is yours, consent needed
for pictures of real people, and its terms outside the EU let it train on inputs; the gateway states
no no-training for it, which the product's `disallowPromptTraining` would refuse. Microsoft:
photorealistic edits of minors blocked by default. The gateway states no training for Muse,
Seedream, Google and MAI, nothing for BFL and MiniMax; Replicate's models were not checked for it.
No short-listed model's prompt limit binds here: the product's prompt is under 1,200 characters. All
drew 3:4 and 16:9.

### The short list, and why

| model                           | why it is in                                             |
| ------------------------------- | -------------------------------------------------------- |
| `prunaai/p-image`               | today's portrait, the baseline; no picture input         |
| `bytedance/seedream-4`          | today's place, the baseline; takes inputs                |
| `prunaai/p-image-2`             | the cheapest that edits, on a provider we have           |
| `meta/muse-image-2.0`           | 0.010 flat with inputs, high on editing                  |
| `alibaba/qwen-image-3.5`        | highest editing elo under 0.02, two days old             |
| `microsoft/mai-image-2.7-flash` | 0.010, high on editing                                   |
| `bfl/flux-3.1-image`            | fastest, cheap on paper, mask                            |
| `bytedance/seedream-5.5`        | today's family, made to keep what is not asked to change |
| `google/gemini-nano-banana-3`   | best known for keeping a face                            |

### Method

One command runs it all and resumes: `image-bench` in `packages/bench/src/media/image-bench/`.
Every arm gets the product's own prompt (`composePrompt`, with the scene framing for the place) and
the style's words; no seed is fixed and each request is one picture. The three subjects are the same
in every style: an old innkeeper reading a ledger, a harbour inn at dusk, the ledger. Retouches start
from a base picture per style (the innkeeper with a rat), and the references and bases were drawn by
`openai/gpt-image-2.6-flare`, which is no arm, so no model is judged against its own hand.

- **Round one** (all nine): ink and watercolour and woodcut, person, place and one retouch
  ("she looks at us", "remove the rat"). The retouch of `p-image`, which takes no picture, is
  today's: a new one from the text.
- **Round two** (Muse, Qwen 3.5, Seedream 5.5, Nano Banana 3): six styles, person, place and object;
  six retouches on six styles (night by candlelight, she looks at us, remove the rat, older with a
  scar, only the face, a red shawl), one whose result is cut back by code to the face box
  (spectacles), and a second retouch on a retouch (rat removed, then night). Muse and Seedream also
  drew three styles with three reference pictures and two with one; the ceiling held no more.
- **Judges**: `anthropic/claude-haiku-5.5` and `openai/gpt-6-luna`, of two makers with no arm, not
  told the model, with fixed questions: the style against a reference the models never saw, the text
  shown, hands, lettering, signature, border; for a retouch the same people, the same style, the
  change made, anything else changed. A picture is usable when both pass it (3 of 4 or more) with no
  flaw that both see. A sheet of each arm, style and condition was also asked whether one hand made
  the three.
- **Without a judge**: structural similarity of the part a retouch was not to change (boxes labelled
  by hand on each base), and how far the drawing moved.

### Round one

| model               | usable pictures | retouches kept          | rest left alone | drift | USD   | seconds |
| ------------------- | --------------- | ----------------------- | --------------- | ----- | ----- | ------- |
| P-Image (today)     | 1 of 4          | 0 of 2                  | 0.09            | 11 px | 0.005 | 11      |
| Seedream 4 (today)  | 2 of 4          | 1 of 2                  | 0.54            | 0     | 0.030 | 7       |
| P-Image-2           | 3 of 4          | 1 of 1 (1 failed twice) | 0.81            | 0     | 0.008 | 11      |
| Muse Image 2        | 4 of 4          | 2 of 2                  | 0.95            | 0     | 0.010 | 5       |
| Qwen-Image 3.5      | 3 of 4          | 2 of 2                  | 0.96            | 0     | 0.015 | 38      |
| MAI-Image 2.7 Flash | 3 of 4          | 1 of 2                  | 0.32            | 4 px  | 0.011 | 12      |
| FLUX 3.1 (fast)     | 3 of 4          | 2 of 2                  | 0.96            | 0     | 0.110 | 4       |
| Seedream 5.5        | 3 of 4          | 2 of 2                  | 0.95            | 0     | 0.023 | 19      |
| Nano Banana 3       | 4 of 4          | 2 of 2                  | 0.99            | 0     | 0.037 | 9       |

"Rest left alone" is the similarity outside the asked change, 1 for untouched pixels; USD is the mean
of the round's pictures. MAI redraws the whole picture and moves it 4 pixels, so nothing can be cut
back onto the original. FLUX was dropped: the gateway billed 0.11 for each picture of about a
megapixel, against 0.015 listed for `fast`, and states no no-training.

### Round two, words alone

| model          | pictures usable | style | text | one hand | retouches kept | rest left alone | USD new / retouch | seconds |
| -------------- | --------------- | ----- | ---- | -------- | -------------- | --------------- | ----------------- | ------- |
| Muse Image 2   | 18 of 18        | 3.67  | 3.78 | 3.75     | 7 of 8         | 0.97            | 0.010 / 0.010     | 6       |
| Qwen-Image 3.5 | 16 of 18        | 3.47  | 3.61 | 3.67     | 6 of 8         | 0.99            | 0.012 / 0.020     | 36      |
| Seedream 5.5   | 13 of 18        | 3.44  | 3.47 | 3.83     | 7 of 8         | 0.99            | 0.020 / 0.028     | 17      |
| Nano Banana 3  | 15 of 18        | 3.33  | 3.58 | 4.00     | 6 of 8         | 0.98            | 0.037 / 0.038     | 9       |

The judged grades are close to each other and near the top, so read the contact sheets: they tell
more. What they show that the numbers do not:

- **Faces.** All four keep the face when the change is elsewhere. Qwen drew another woman for "she
  looks at us" on the oil painting and no scar for "older, with a scar"; Muse scarred her without
  ageing her much.
- **Second retouch.** All four kept her; Seedream turned the woodcut sepia, Qwen greyed it.
- **Marked region.** Editing the whole picture and keeping only the face box works for all four: the
  full edit had not moved a pixel of drawing, and the blend's border steps by 5 to 9 levels of 255,
  which cannot be seen.
- **Graphic novel** comes out more painted than "ligne claire" asks, Muse above all.
- **Stained glass** failed for everyone: people and objects come out painted in front of glass.

### Words against words and reference pictures

| arm and condition, same styles | usable | style | one hand | USD   |
| ------------------------------ | ------ | ----- | -------- | ----- |
| Muse, words (3 styles)         | 9 of 9 | 3.67  | 3.83     | 0.010 |
| Muse, 3 references             | 7 of 9 | 3.56  | 3.83     | 0.010 |
| Seedream 5.5, words (3 styles) | 7 of 9 | 3.56  | 4.00     | 0.020 |
| Seedream 5.5, 3 references     | 6 of 9 | 3.33  | 4.00     | 0.044 |
| Muse, words (2 styles)         | 6 of 6 | 3.58  | 3.75     | 0.010 |
| Muse, 1 reference              | 4 of 6 | 3.25  | 4.00     | 0.010 |
| Seedream 5.5, words (2 styles) | 4 of 6 | 3.42  | 4.00     | 0.020 |
| Seedream 5.5, 1 reference      | 3 of 6 | 3.00  | 3.50     | 0.028 |

**Reference pictures bought nothing measurable**, and cost 0.008 each on Seedream and Qwen. By eye
three of them do pull Seedream's graphic novel flatter, towards the reference. Words alone.

### The proposed styles

Seven, each with the words sent to the model (every one ends "no lettering, no signature, no
watermark, no frame or border", since the samples in the product today carry invented lettering).
The winner's three example pictures of each are in the study's `style-examples/`.

| slug                | Italiano                    | English              | words                                                                                                                                |
| ------------------- | --------------------------- | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `ink-wash`          | Inchiostro e acquerello     | Ink and watercolour  | ink and watercolour illustration, loose expressive pen line, soft washes bleeding into warm cream paper, muted earth palette         |
| `woodcut`           | Xilografia                  | Woodcut              | black ink woodcut print on off-white paper, bold carved lines, parallel hatching for shade, no grey gradients, strictly monochrome   |
| `painterly-fantasy` | Pittura a olio              | Oil painting         | classical fantasy oil painting, thick visible brushstrokes, warm chiaroscuro light, deep rich colour, canvas texture                 |
| `graphic-novel`     | Fumetto                     | Graphic novel        | graphic novel art, clean black outlines of even weight, flat cel colours with one hard shadow tone, ligne claire                     |
| `cinematic-photo`   | Fotografia cinematografica  | Cinematic photograph | cinematic film photograph, natural skin and material texture, shallow depth of field, soft overcast light, muted colour grade        |
| `storybook-gouache` | Tempera da libro illustrato | Storybook gouache    | flat opaque gouache picture-book illustration, simple rounded shapes, matte colour blocks, soft paper grain, bright friendly palette |
| `low-poly-diorama`  | Diorama low-poly            | Low-poly diorama     | low-poly 3D diorama render, faceted geometric shapes, flat shading, soft studio light, miniature tabletop model                      |

Of today's six presets, `stained-glass` is left out for the reason above and `parchment-sketch` for
being too near ink and woodcut; it was not measured again. Gouache and low-poly were only drawn by
the winner, as examples. Each style has four curated reference pictures in the study's `refs/` (one
for the judges, three that could be given to a model), drawn by GPT Image 2.6 without lettering or
signatures.

### What this measures and what it does not

- One picture per request and case, no seeds: each cell is a handful of samples, and a difference of
  one or two pictures is noise. "18 of 18" against "16 of 18" does not rank two models.
- The judges agree within one grade on 95 to 98% of questions and exactly on far fewer (46% on
  style). Luna is the lenient one (0.2 to 0.6 of a grade above Haiku) and passed a scar that is not
  there. Lettering is the question they agree on (99%); border is the weakest (kappa 0.28).
- "One hand" saturates at the top and sees only three pictures. Twenty entries of one world were not
  drawn.
- Speed is one run from the dev box at one time of day.
- Every model ran at its default settings but for the shape, one megapixel and the watermark off on
  Seedream: P-Image-2's `precision: high`, Qwen's and P-Image-2's prompt rewriting turned off and
  Muse's reasoning levels were not tried. GPT Image 2.6 Flare at low quality drew the references for
  0.020 USD a picture and was not measured as an arm.
- Only one subject had a face, an old woman, and no real person's photo was ever sent.
- The reference and base pictures come from one maker, which may suit models that draw like it.

## January 2027: a played evening, transcribed and recapped (LOR-1228, LOR-1321)

Measured on 2027-01-01 by `speech-bench` (`packages/bench/src/media/speech-bench`). The product
took it the same day (LOR-1265, LOR-1321): the `transcription` row of `model_config` and the
`premium` row for the reading, behind a setting that is off (`docs/deploy.md`, "Recorded
sessions").

**The choice.** `microsoft/mai-transcribe-2.5` with diarization and the world's names as
`phraseList` to transcribe, `openai/gpt-6.1-terra` at `low` (the `premium` row) to write the recap.
A four hour evening on one microphone costs about USD 0.61 (EUR 0.53). The proposed price is 30
credits per started hour of recording, a 56% margin. One file per speaker is billed per file,
silence included (USD 2.00 for five people over four hours), so tracks have to be trimmed of silence
before that price holds; trimming is neither built nor measured.

**Test audio.** Two made evenings on Valdoria Reach (Italian and English, five ElevenLabs voices,
8 minutes each, mixed into a noisy room and as one track per voice), nine minutes of the AMI meeting
ES2004b (CC BY 4.0, real, human transcript), and CC0 recordings with no transcript. Made speech is
clean diction: its word error rates are a floor.

### Transcription

WER over the two made evenings on one mixed track; "names" is the share of known world names heard
right; "wrong speaker" on the made evenings and on AMI; USD per audio hour.

| system                       | WER, no names / names | names, no / given | wrong speaker, made / AMI | AMI WER | USD/h |
| ---------------------------- | --------------------- | ----------------- | ------------------------- | ------- | ----- |
| microsoft/mai-transcribe-2.5 | 3.6% / 1.2%           | 67% / 100%        | 22% / 3.7%                | 16.4%   | 0.10  |
| elevenlabs/scribe-v2         | 2.9% / 1.2%           | 72% / 98%         | 13% / 6.2%                | 16.9%   | 0.22  |
| elevenlabs/scribe-v3         | 3.6% / not reachable  | 63% / -           | 17% / 4.2%                | 17.0%   | 0.20  |
| voxtral-small-transcribe-3.1 | 3.4% / 1.6%           | 65% / 90%         | 6% / 6.1%                 | 16.6%   | 0.24  |
| gemini-transcribe-1          | 4.4% / 2.3%           | 52% / 82%         | 10% / 13.0%               | 19.9%   | 0.19  |
| deepgram/nova-3              | 7.3% / 3.8%           | 46% / 87%         | 21% / 5.2%                | 18.9%   | 0.31  |
| openai/gpt-transcribe        | 3.6% / 1.3%           | 67% / 96%         | no speakers               | 21.3%   | 0.27  |
| assemblyai/stt-3.7           | 3.4% / not reachable  | 62% / -           | no speakers               | 18.5%   | 0.21  |
| Whisper turbo + pyannote     | 5.4% / 5.6%           | 53% / 57%         | 18% / 4.3%                | 23.8%   | 0.11  |
| Whisper large-v3             | 15.2% / 6.2%          | 52% / 59%         | no speakers               | 25.4%   | 0.32  |
| Parakeet TDT 0.6B v3         | 6.0% / none           | 53% / -           | no speakers               | 21.9%   | 0.02  |

- **One track per speaker settles attribution**: speaker-attributed word error 0.9% for MAI against
  43.5% on the mixed track. Ask a remote table for tracks.
- **Around a table one microphone is enough.** AMI's four headsets hear each other: 238% WER as
  recorded, 18.9% keeping each moment's loudest, against 16.4% from the far microphone.
- **A second pass on names is only for a transcriber with no vocabulary**, and only as replacements
  that look like the name: unguarded, Flash-Lite turned a new character into a player character.
  Guarded, MAI without vocabulary goes from 67% to 94% known names.
- Over music and silence MAI, Scribe, Deepgram and gpt-transcribe wrote nothing; Whisper large-v3
  wrote "Grazie a tutti", and with names, a name from the list.
- Through the gateway: Scribe's batch keyterms are dropped without a warning, Google's speaker
  labels are lost by the adapter, AssemblyAI's keyterms and speakers are refused, no transcription
  model has an EU endpoint, and `disallowPromptTraining` refuses Scribe and Deepgram.
- Mistral's terms let preview models (Voxtral 3.1 is one) train on data whatever the opt-out says;
  the gateway's catalogue says otherwise. Unresolved.

### Recap

Five models read MAI's transcript of each made evening, and one 3.3 hour recording with the Italian
evening inside it, in one pass. Gold checks written before the runs; judges the bench's critics,
blind; one run each.

| model                        | events /8, judges | secrets /5 | USD per 8 min | USD per 3.3 h | read by the author                       |
| ---------------------------- | ----------------- | ---------- | ------------- | ------------- | ---------------------------------------- |
| openai/gpt-6.1-terra low     | 6.5 / 6.5         | 5 / 5      | 0.011         | 0.081         | every event, nothing invented, terse     |
| anthropic/claude-sonnet-5.6  | 8 / 8             | 5 / 5      | 0.051         | 0.209         | every event, nothing invented, fullest   |
| anthropic/claude-haiku-5.5   | 6.5 / 7.0         | 5 / 5      | 0.005         | 0.013         | every event, two small errors            |
| google/gemini-4-hydrogen     | 7.5 / 7.0         | 5 / 5      | 0.029         | 0.129         | every event, one small error             |
| google/gemini-3.1-flash-lite | 2.5 / 6.0         | 3.5 / 3.0  | 0.003         | 0.020         | put a whispered secret in the recap: out |

The judges' "events" counts a terse sentence that drops a detail as a miss. One pass held at 3.3
hours, so chunking is not needed for context; it was not compared with a chunked pass.

### Not proven

Real Italian table audio and any real game with a human transcript; speakers in a real room;
streaming and capture from Discord; noise between runs; a coherent four hour session (the long one
is another table's play around ours).

### Running it

```bash
vera secret run canonry-env -- pnpm --filter @canonry/bench speech-bench -- audio real transcribe report --out <dir>
```

Stages and their order are in `run.ts`. It stops at 8 USD in all, Replicate included, and before a
gateway call that could take the balance under 12 USD; the study billed about 7.

### The product's own run

On 2027-01-01 the engine (`packages/import/src/session`) ran both made evenings end to end, on one
microphone and on one file per voice, through the gateway with no-training and zero-retention asked
on every call: MAI and `openai/gpt-6.1-terra` both accept them. Per 8 minute evening, about EUR
0.011 to write out and 0.012 to read. Cutting silence sends 96% of one microphone's sound and 19% of
the five tracks' (469 of 2,465 seconds), so a call recorded per voice costs what one microphone
costs. `openai/gpt-transcribe` returns no word times through the gateway and is no fallback.

## What was measured, and why it is measurable at all

The temptation with a model benchmark is to write fresh prompts for it. That measures the
prompts. Every task below instead runs **the product's own function** with the candidate
swapped into `model_config`, which is exactly what an admin does at `/admin/models`:

| Purpose      | Task       | What runs                           | How it is scored                                                                                                                                                                                                                                   |
| ------------ | ---------- | ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `cheap`      | `rank`     | `writePlanRationale`                | `@canonry/eval`'s propagation corpus, eleven cases over three worlds plus three of them re-run in Italian, fourteen in all. Recall of the entries a GM wants, minus the noise kept, plus whether the plan came back in the locale it was asked for |
| `cheap`      | `audit`    | `judgeStatementPair`                | twenty labelled statement pairs, ten of which deliberately do **not** disagree. Balanced accuracy                                                                                                                                                  |
| `cheap`      | `extract`  | `GatewayDriver`, the real tool loop | seven documents across four export formats, scored against the corpus's own per-document gold                                                                                                                                                      |
| `premium`    | `diff`     | `writeEntityDiff`                   | eleven propagated updates, judged                                                                                                                                                                                                                  |
| `premium`    | `complete` | `completeEntry`                     | five thin entries, judged                                                                                                                                                                                                                          |
| `premium`    | `ask`      | `runAsk`                            | eighteen questions over the indexed corpus, judged, three of them unanswerable on purpose                                                                                                                                                          |
| `multimodal` | `page`     | `renderPage` plus a vision call     | three scanned pages with no text layer, scored on character accuracy against the page the corpus printed and on the entities read off it                                                                                                           |

The three prose tasks are scored by **two judges from different houses**
(`openai/gpt-5.4` and `anthropic/claude-opus-4.8`), and a case is zeroed only when **both**
independently name a claim the context does not support. That rule is a correction, not a
softening: the first run zeroed on either judge and the table it produced was a ranking of
how much each model annoyed gpt-5.4, which called an inferential clause an invention on an
answer opus scored four out of four for grounding.

The gold corpus, the world it describes and the exports it renders are
`packages/bench/src/corpus`, one Valdoria Reach rendered into every source format SPEC.md
§6.6 lists, so a run compares formats rather than fictions.

## Five candidates never reached a task

`--preflight` asks every slug for one sentence, one structured object and one tool call
before an hour of benchmark starts. Five could not produce a structured object at all, and
every Loremaster call in this product is a `generateObject`, so that is disqualifying at
any price:

| Candidate                    | What happened                                                                                            |
| ---------------------------- | -------------------------------------------------------------------------------------------------------- |
| `alibaba/qwen3.5-flash`      | refuses `json_object` unless the word "json" appears in the messages, which this codebase does not write |
| `deepseek/deepseek-v4-flash` | no object matching the schema                                                                            |
| `moonshotai/kimi-k2.5`       | a response the SDK could not parse                                                                       |
| `openai/gpt-oss-120b`        | no object matching the schema                                                                            |
| `zai/glm-4.7`                | no object matching the schema (its cheap sibling `glm-4.7-flash` passes)                                 |

A sixth, `xai/grok-4.1-fast-non-reasoning`, passed preflight and then failed under load:
every call carrying the eight-tool import surface, and every `generateObject` whose schema
carries a wide `z.enum` of entity ids, came back `GatewayInternalServerError: Bad Request`.
It scored 0.057 on `rank` with thirteen of fourteen cases failing, and zero on six of seven
extraction documents. Preflight's single trivial tool call was not enough to catch it,
which is worth remembering rather than fixing: a three-call preflight cannot stand in for
the real thing.

## `cheap`: google/gemini-3.1-flash-lite

Nine candidates ran the three tasks, 534 model calls' worth of monthly volume priced from
what each actually consumed. `weighted` weights each task by the calls it carries in a month
(extraction 214, audit 240, ranking 80) rather than treating them as equal; on this purpose
the two orderings agree.

| model                                   | rank  | audit     | extract   | mean      | weighted  | fail % | median ms | EUR / month |
| --------------------------------------- | ----- | --------- | --------- | --------- | --------- | ------ | --------- | ----------- |
| **google/gemini-3.1-flash-lite**        | 0.874 | **1.000** | **0.839** | **0.904** | **0.917** | 0      | 6026      | 1.74        |
| anthropic/claude-haiku-4.5 (was active) | 0.848 | 0.900     | 0.825     | 0.858     | 0.862     | 0      | 11851     | 7.84        |
| google/gemini-2.5-flash-lite            | 0.870 | 0.800     | 0.820     | 0.830     | 0.819     | 0      | 2580      | **0.35**    |
| mistral/mistral-small                   | 0.873 | 0.850     | 0.738     | 0.821     | 0.809     | 0      | 3468      | 0.90        |
| openai/gpt-4.1-nano                     | 0.829 | 0.700     | 0.829     | 0.786     | 0.771     | 0      | 5520      | 0.67        |
| openai/gpt-5-nano                       | 0.864 | 0.700     | 0.742     | 0.769     | 0.741     | 0      | 23537     | 2.61        |
| openai/gpt-5-mini                       | 0.854 | 0.650     | 0.778     | 0.761     | 0.732     | 0      | 32593     | 6.31        |
| zai/glm-4.7-flash †                     | 0.838 | 0.600     | 0.648     | 0.695     | 0.655     | 0      | 8082      | 0.60        |
| xai/grok-4.1-fast-non-reasoning         | 0.057 | 0.950     | 0.314     | 0.440     | 0.561     | 49     | 917       | 0.14        |

† not in `KNOWN_PROVIDERS`.

**It wins on the task that decides whether the audit is usable at all.** The audit column
hides the number that matters, so here it is unpacked, over ten pairs that disagree and ten
that deliberately do not:

| model                           | balanced accuracy | false-flag rate | miss rate |
| ------------------------------- | ----------------- | --------------- | --------- |
| google/gemini-3.1-flash-lite    | **1.000**         | 0.00            | 0.00      |
| xai/grok-4.1-fast-non-reasoning | 0.950             | 0.00            | 0.10      |
| anthropic/claude-haiku-4.5      | 0.900             | 0.10            | 0.10      |
| mistral/mistral-small           | 0.850             | 0.20            | 0.10      |
| google/gemini-2.5-flash-lite    | 0.800             | **0.40**        | 0.00      |
| openai/gpt-4.1-nano             | 0.700             | 0.40            | 0.20      |
| openai/gpt-5-nano               | 0.700             | 0.00            | **0.60**  |
| openai/gpt-5-mini               | 0.650             | 0.00            | **0.70**  |
| zai/glm-4.7-flash               | 0.600             | **0.70**        | 0.10      |

Both error directions ruin the feature and they ruin it differently. A false flag is
SPEC.md §5.1's "the copilot becomes noise" arriving through the audit door, and
`gemini-2.5-flash-lite` produces one on two of every five compatible pairs. A miss is an
audit that never says anything, and both OpenAI small models miss more than half of the
real disagreements, which is worse than not shipping the feature. Only
`gemini-3.1-flash-lite` got all twenty right.

**The cheap alternative is real and I am not taking it.** `gemini-2.5-flash-lite` is five
times cheaper again (EUR 0.35 against EUR 1.74 a month) and two and a half times faster,
and on ranking and extraction the two are within noise. The whole difference is that
40 per cent false-flag rate. EUR 1.39 per active user per month is what removing it costs,
and given SPEC.md §14 makes accept rate the metric that decides whether the copilot is
worth having, that is not a close call. If the audit is ever switched off,
`gemini-2.5-flash-lite` becomes the right answer and this paragraph is the reason.

**The incumbent loses on both axes.** `claude-haiku-4.5` scores lower, costs four and a
half times more, and is twice as slow. Nothing about the previous choice was wrong except
that nobody had measured it.

**The `extract` column covers seven documents and none of them is a OneNote page**, which
issue #329 found while re-scoring extraction after a change to `onenote.md`. The reason is
dated rather than deliberate: `KNOWN_PLAYBOOK_IDS` carried no `onenote` entry when this task
was written, so an export fell through to the generic path, which enumerates only `.md` and
`.txt`, and imported nothing. #162 fixed that months before this table was measured and the
task's own comment kept saying otherwise. So 0.839 above is a seven-case number, and nothing
in it moves when a OneNote prompt changes.

`packages/bench` now carries two `onenote` cases, both subpages, whose only expected relation
is the parent/subpage one that the export's folder tree implies rather than its prose. On
2026-08-23, `google/gemini-3.1-flash-lite` against the shipped prompt, three runs of each:
**0.625 to 0.767, and the folder-tree relation found in 5 of 6 runs.** They are not folded
into the table above, because that would silently redefine a column other rows were measured
on; the next full `--purpose cheap` sweep will include them and can restate it.

Two things to read them with. A perfect run cannot score 1.0: the playbook requires proposing
a minimal entity for the parent page and for every page this one links to, and the corpus gold
for a document names only the entities that document is about, so those legitimate proposals
count against precision. And the one run that missed the relation is the same run that
finished in 8 steps rather than 12: on this loop the failure mode is stopping early, not
reading the tree wrongly.

### The 0.839 carries over to OneNote's `.mht` export, and why that is not a new measurement

Issue #592 taught `packages/import` to read OneNote's own Single File Web Page export, and the
obvious next question is what the extract column says about that shape, since the number above
was measured against the folder tree. The answer is that it is the same number, and the reason
is worth writing down rather than re-sweeping for.

`ArchiveSourceReader.openUpload` does not hand a `.mht` to the model. It expands the envelope
into the folder tree the `onenote` playbook already reads, one `.htm` per page plus a sibling
`<page>_files/` folder per embedded resource, and the loop runs on that. So the input the model
sees is a page of OneNote HTML either way, and `packages/import/src/mhtml-fidelity.test.ts`
pins it: two fixtures describe the same three pages with byte-identical prose, one as the
folder tree the third-party tool produces and one as OneNote's own envelope, and every
paragraph of the first is asserted present, word for word, in what `source_read` returns for
the second. Re-running `--task extract` against a `.mht`-rendered corpus would measure the
same reading task twice and report the difference as noise.

**What does change is the parent/subpage rule, and it changes by having nothing to read.** The
`.mht` export carries no hierarchy at all: a whole notebook is its sections' pages concatenated
with no section name, no boundary and no nesting attribute, measured across all four real files
in `docs/corpus-onenote.md`. So a `.mht` produces a flat tree, no page is proposed as a
subpage, and the two `onenote` cases above, which are both subpages and exist precisely to
score that rule, have no `.mht` equivalent. The folder tree stays strictly better for a
notebook whose structure means something, and that is a property of the export format rather
than of any model.

A live comparison of the three formats a GM can get for one page, on the corpus's own
`Geografia delle Isole` through `gemini-3.1-flash-lite`, 2026-08-23, one document each:

| format  | playbook  | credits | proposals | what it found                                                         |
| ------- | --------- | ------- | --------- | --------------------------------------------------------------------- |
| `.mht`  | `onenote` | 0.7228  | 4         | the place, the character, the faction he belongs to, and the treatise |
| `.pdf`  | `pdf`     | 0.4245  | 3         | the place, the character, the treatise                                |
| `.docx` | `docx`    | 0.3046  | 2         | the place, the character                                              |

`.mht` costs the most and returns the most, and it is the only one of the three that picked up
the faction. That is not a clean per-format comparison, because each row runs a different
playbook with a different prompt and a different step budget; it is the comparison a GM
actually experiences, which is what they get for uploading that file. The `.mht` bodies are
also the longest of the three, which is the same ranking read a second way.

## `multimodal`: google/gemini-3.1-flash-lite

No row existed. The corpus's PDF carries three pages with no text layer at all, verified
through `packages/import`'s own `extractPdfPageTexts`: a typed sheet photographed at a
slight angle, a second-generation photocopy with speckle and low contrast, and a
handwriting-style note on lined paper.

| model                            | page  | median ms | EUR / month |
| -------------------------------- | ----- | --------- | ----------- |
| anthropic/claude-sonnet-4.6      | 0.781 | 8559      | 0.16        |
| **google/gemini-3.1-flash-lite** | 0.756 | **1933**  | **0.01**    |
| google/gemini-2.5-flash-lite     | 0.755 | 1691      | 0.01        |
| alibaba/qwen3.5-flash            | 0.750 | 8826      | 0.01        |
| mistral/ministral-14b            | 0.726 | 4389      | 0.01        |
| mistral/pixtral-12b              | 0.724 | 4396      | 0.01        |
| anthropic/claude-haiku-4.5       | 0.720 | 4645      | 0.05        |
| google/gemini-3-flash            | 0.720 | 19481     | 0.21        |
| openai/gpt-5-mini                | 0.713 | 17565     | 0.06        |
| openai/gpt-4.1-nano              | 0.690 | 2296      | 0.01        |
| openai/gpt-5-nano                | 0.652 | 22878     | 0.03        |
| xai/grok-4.1-fast-non-reasoning  | 0.217 | 1599      | 0.01        |

**The honest reading is that this is not a hard task for anything current.** Character
accuracy against the page the corpus printed is 0.94 to 1.00 for every candidate except
grok, which is at 0.28 to 0.76 and cannot be used. What separates the rest is entity
recall, and the spread there is one or two entities on three pages, which is not enough to
rank a field on. So the choice is made on cost and latency among the models that can read a
page, and `gemini-3.1-flash-lite` is the same row the `cheap` purpose already points at,
nine times faster than the top scorer and sixteen times cheaper.

Two caveats stated rather than buried. The scans are machine-typed text photographed and
degraded with CSS, not a phone photo of somebody's actual handwriting, so this measures
"can read a degraded printed page" and not "can read a GM's notebook". And with only three
pages, a 0.03 gap between two rows means nothing.

## `premium`: openai/gpt-5.4

Eleven candidates over three tasks. The `mean` column treats the three as equal; the
`weighted` column weights each by the calls it carries in a month, and on the premium
purpose that is not a detail: `diff` is 190 of 242 calls and `complete` is twelve. The two
columns disagree about the winner, which is exactly why both are printed.

| model                                  | diff      | complete  | ask       | mean      | weighted  | median ms | EUR / month |
| -------------------------------------- | --------- | --------- | --------- | --------- | --------- | --------- | ----------- |
| **openai/gpt-5.4**                     | **0.958** | 0.704     | 0.778     | **0.813** | **0.916** | **2397**  | 0.84        |
| xai/grok-4.3                           | 0.843     | 0.583     | 0.717     | 0.714     | 0.809     | 8351      | 0.66        |
| openai/gpt-5-mini                      | 0.848     | 0.408     | 0.719     | 0.658     | 0.805     | 20693     | 0.60        |
| google/gemini-3.1-pro-preview          | 0.830     | 0.317     | 0.760     | 0.635     | 0.793     | 18261     | 5.10        |
| google/gemini-3-flash                  | 0.822     | 0.242     | 0.626     | 0.563     | 0.761     | 13308     | 1.95        |
| anthropic/claude-opus-4.8 (was active) | 0.723     | **0.833** | **0.861** | 0.806     | 0.752     | 4312      | 2.61        |
| openai/gpt-5.2                         | 0.601     | 0.642     | 0.767     | 0.670     | 0.630     | 3543      | 0.77        |
| anthropic/claude-sonnet-4.6            | 0.614     | 0.333     | 0.702     | 0.550     | 0.614     | 6144      | 1.21        |
| google/gemini-2.5-flash                | 0.576     | 0.204     | 0.677     | 0.486     | 0.574     | 8404      | 0.69        |
| anthropic/claude-haiku-4.5             | 0.326     | 0.608     | 0.637     | 0.524     | 0.391     | 3184      | 0.38        |
| mistral/mistral-large-3                | 0.424     | 0.000     | 0.312     | 0.245     | 0.385     | 4343      | 0.14        |

Nothing failed a call. Every zero above is an output the judges read and scored.

**On the unweighted mean the top two are tied** at 0.813 and 0.806, which is noise on
nineteen judged cases, and they are tied because they are good at different things: gpt-5.4
writes much better propagation diffs, opus-4.8 writes better completions and better Ask
answers. **On the weighted column they are not close**, 0.916 against 0.752, because the
diff is three quarters of the work. gpt-5.4 is also a third of the price and takes 2.4
seconds where opus takes 4.3, and the propagation diff is a thing a GM waits for.

So the choice is gpt-5.4, and the thing to watch is the completion. Opus is 18 points better
at it, `complete` is twelve calls a month, and if that operation ever becomes a headline
feature rather than a corner of the entry screen, this decision is worth re-running with the
weights that reflect it.

**mistral/mistral-large-3 is the row worth reading twice.** It did not fail, it did not time
out, and it scored zero on completion because both judges independently found invented
claims in all five drafts, and one of those drafts answered an Italian entry in English. For
a product whose first guardrail is that the copilot proposes and never invents, that is
disqualifying rather than merely last.

### Two caveats about the judged tasks

**The `complete` task punishes the right answer once.** `cassaforte-della-casa` is an
Italian item with two relations and nothing else, and the best models correctly declined to
grow it: gpt-5.4 returned it nearly unchanged with the summary "kept the entry essentially
unchanged because the only evidence says that". The bench scores a completion that does not
grow at 0.3 of its judged score, because a completion that returns the entry untouched is
usually a non-answer. Here it was the honest one. That single case costs both top models
about four points and it does not change the ranking, but the metric is wrong in that corner
and the next version of the task should ask the judge whether growing was warranted rather
than assuming it was.

**Nineteen judged cases is not many.** Three propagation diffs across eleven target entries,
five completions and eighteen questions. Good enough to separate 0.92 from 0.39; not good
enough to separate 0.81 from 0.80, which is precisely why the weighted column and not the
mean is what the choice rests on.

## `embedding`: unchanged

`alibaba/qwen3-embedding-4b` stays. It was already chosen by measurement rather than guess
(`packages/indexing/src/models.ts`, migration 0025, and the table in `docs/eval.md`), and
nothing here re-opens it. Worth recording that it worked: 32 chunks of the corpus embedded
at 2560 dimensions through the live gateway for EUR 0.00004.

What issue #279 then measured about the same model, because entity matching now depends on it
too: over a 24-pair labelled corpus of re-export name pairs, cosine separates a true pair from
a false one by 0.059 (mean 0.912 against 0.853), where a character-trigram baseline gets 0.225.
It wins decisively on the case it was added for, a translated name ("the Gilded Rat" against
"Il Ratto Dorato" goes from 0.074 to 0.80), and it has almost nothing to work with on bare
proper nouns otherwise: "Aldric Voss" against "Seraphine Duval", two entities with nothing in
common, scores 0.843. That is the same scale warning as the second finding above, seen from the
matching side, and it is why `EMBEDDING_MATCH_THRESHOLDS` is a separate constant from
`MATCH_THRESHOLDS` rather than the same band reused. Re-derive both with
`pnpm --filter @canonry/bench matching-sweep`. Two runs of that sweep against this model scored
the same pair 0.802 and 0.799, so treat a threshold placed within about 0.01 of an observed
score as noise rather than as a decision.

The same model decides one more threshold, and issue #657 priced it rather than moving it.
`SEMANTIC_REUSE_THRESHOLD` (`packages/copilot/src/relation-types.ts`) is the cutoff
`resolveRelationType`'s semantic rung reuses an existing relation type at, and it is a
short-label cosine scale rather than either of the two above: one to three words, not a name and
not a passage. On #637's 50-pair gold set, the rung-2-only subset of 39 pairs over 5 runs, the
weighted-cost minimum is 11 at both 0.82 and 0.84 and the shipped 0.86 costs 12, entirely in
false splits, with zero false merges from 0.82 up. It stays at 0.86: the whole difference is one
pair at 0.8414, which is 0.0014 of headroom against the 0.01 jitter floor the paragraph above
records, and replaying the real OneNote notebook at 0.84 buys one reuse carrying one relation of
187 and does not move the vocabulary-question count at all. The constant's own comment carries
the table and the three reasons. Re-derive with
`pnpm --filter @canonry/bench relation-label-sweep`, which costs 1,380 embedding tokens and zero
credits, and re-run it on any change to this row.

Worth recording next to it, because it is a fact about this model rather than about the
threshold: run-to-run spread on those short labels is 0.0000 to 0.0011 over five runs, twenty
times smaller than the 0.01 the same model shows on entity names. Short labels are far more
stable here than names are, which is the opposite of what #637 expected, so do not carry the
names figure across to labels without measuring.

### Changing this row is not free, and it used to read as though it were (issue #773)

Everything above talks about the `embedding` row as a switchable configuration value, the same
way `cheap` and `premium` are. It is not. Every point is filed under the model that made it
(`lore_point.embedding_model`), deliberately, so that a model change can never compare vectors of
two models. So changing this row leaves every entry without a point the product reads: Ask finds
no passage by meaning, and layer 1 of Ask (word overlap over the entries' own bodies) keeps
answering, which is what hides it (measured in #773, on the vector store of the time). No data is
lost, and the old model's rows stay until their entries are saved again or deleted.

The repair is automatic. The canon-save worker's backfill sweep enqueues a
`universe_index_backfill` row for every universe holding an entry with no point under the active
model (`enqueueMissingPointBackfills`), whoever changed the row, `psql` included.

Two consequences to hold in mind before changing this row on a real install. It is a fan-out
over every universe from one save, which is correct (a swap really does invalidate all of them)
and is paced rather than instant: the backfill poller takes one universe at a time under a
lease, each pass schedules at most `BACKFILL_MAX_PER_PASS` index jobs staggered by `run_after`,
and every one of them stays behind a GM's own save. And it is a real re-embedding of every entry
in the install, so the cost is the whole corpus at the new model's rate, not the delta. Swapping
back does not avoid all of it: the old model's points are still there, stale by everything
written while the other model was active.

## The import matcher's candidate pool: still ordered by slug

`candidateEntitiesForMatching` reads up to 200 entries of the sighting's type ordered by slug,
and `preFilterCandidates` gives the scorer 20 of them: name and alias overlap first, then the
pool's order. So the order only decides among candidates that share no name token with the
sighting. Three measurements of that, all with `pnpm --filter @canonry/bench pool-ordering`
over the labelled matching corpus (15 sightings, 9 with a true candidate, false merges
weighted five times a false split):

- **#641, ordering by trigram distance: no.** A candidate sharing no token shares no trigram
  either, which in the corpus is the translated names.
- **#666, a wider window: no.** The limit that recovers them is about half the type's
  population, and past 200 the SQL cap has already dropped them.
- **LOR-67, ordering by embedding distance: no**, measured 2026-12-23 with
  `alibaba/qwen3-embedding-4b`, the 0.60/0.75 band, and two runs that agreed on every count in
  the tables below.

Each cell is true candidates that never reached the scorer / false merges / weighted cost.
"hardest" is a world that holds only the wording sharing no token with the sighting ("Il Ratto
Dorato" for "the Gilded Rat"), "easiest" one that holds the closest wording.

| entries of a type | wording | `slug` (production) | `trigram-proximity` | `slug-window` | `embedding-distance` |
| ----------------- | ------- | ------------------- | ------------------- | ------------- | -------------------- |
| 29                | easiest | 0 / 1 / 6           | 0 / 1 / 6           | 0 / 1 / 6     | 0 / 1 / 6            |
| 29                | hardest | 0 / 2 / 12          | 0 / 2 / 12          | 0 / 2 / 12    | 0 / 2 / 12           |
| 59                | easiest | 0 / 1 / 6           | 0 / 1 / 6           | 0 / 1 / 6     | 0 / 1 / 6            |
| 59                | hardest | 2 / 2 / 14          | 0 / 2 / 12          | 2 / 2 / 14    | 0 / 2 / 12           |
| 109               | easiest | 0 / 1 / 6           | 0 / 1 / 6           | 1 / 1 / 7     | 0 / 1 / 6            |
| 109               | hardest | 2 / 2 / 14          | 1 / 2 / 13          | 3 / 2 / 14    | 0 / 2 / 12           |
| 209               | easiest | 0 / 1 / 6           | 0 / 1 / 6           | 2 / 1 / 8     | 0 / 1 / 6            |
| 209               | hardest | 2 / 2 / 14          | 1 / 2 / 13          | 3 / 2 / 14    | 0 / 2 / 12           |
| 1009              | easiest | 6 / 0 / 7           | 0 / 1 / 6           | 4 / 1 / 10    | 0 / 1 / 6            |
| 1009              | hardest | 6 / 0 / 8           | 2 / 2 / 14          | 5 / 2 / 16    | 0 / 2 / 12           |

The false merges are the corpus's own traps: no ordering adds one. At 1009 `slug` shows fewer
only because truncation dropped the traps along with six true candidates. Under the lexical
scorer every ordering scores 17 (easiest) and 25 (hardest) wherever it keeps the candidates,
and loses the same ones as above.

A filler row in that table is a name and a type, which no sighting comes near (best cosine
0.53), so it cannot show a false merge. `--filler-summaries` gives each one a line from the
sample world's own trades and places:

| entries of a type | wording | `slug`     | `trigram-proximity` | `slug-window` | `embedding-distance` | best filler cosine | sightings with filler in the band |
| ----------------- | ------- | ---------- | ------------------- | ------------- | -------------------- | ------------------ | --------------------------------- |
| 29                | easiest | 0 / 1 / 6  | 0 / 1 / 6           | 0 / 1 / 6     | 0 / 1 / 6            | 0.66               | 2 of 15                           |
| 29                | hardest | 0 / 2 / 12 | 0 / 2 / 12          | 0 / 2 / 12    | 0 / 2 / 12           | 0.66               | 2 of 15                           |
| 59                | easiest | 0 / 1 / 6  | 0 / 1 / 6           | 0 / 1 / 6     | 0 / 1 / 6            | 0.70               | 5 of 15                           |
| 59                | hardest | 2 / 2 / 14 | 0 / 2 / 12          | 2 / 2 / 14    | 0 / 2 / 12           | 0.70               | 5 of 15                           |
| 109               | easiest | 0 / 1 / 6  | 0 / 1 / 6           | 1 / 1 / 7     | 0 / 1 / 6            | 0.70               | 5 of 15                           |
| 109               | hardest | 2 / 2 / 14 | 1 / 2 / 13          | 3 / 2 / 14    | 0 / 2 / 12           | 0.70               | 5 of 15                           |
| 209               | easiest | 0 / 1 / 5  | 0 / 1 / 6           | 2 / 1 / 7     | 0 / 1 / 5            | 0.70               | 7 of 15                           |
| 209               | hardest | 2 / 2 / 13 | 1 / 2 / 13          | 3 / 2 / 13    | 0 / 2 / 11           | 0.70               | 7 of 15                           |
| 1009              | easiest | 6 / 0 / 6  | 0 / 1 / 5           | 4 / 1 / 9     | 0 / 1 / 5            | 0.71               | 8 of 15                           |
| 1009              | hardest | 6 / 0 / 7  | 2 / 2 / 13          | 5 / 2 / 15    | 0 / 2 / 10           | 0.71               | 8 of 15                           |

No filler reached `matchAbove`, so no new false merge, with 0.04 to spare on templated lines.
The weighted costs below the first table's are not gains: a filler in the band turns a false
split into a question that does not offer the right entry (the runner's `askmiss`), which
costs nothing in the weighting and is no use to the GM.

**Why the answer is no.**

- The largest world measured here, a 440-entry notebook, has 74 characters, and one type
  passes 200 only at 668 to 1201 entries. At 29 of a type nothing differs. From 59 to 209 the
  gain is in the hardest wording alone: the corpus's two translated names, one of which becomes
  a match and one a question. At 1009, past the 200 cap, `slug` loses six of nine true
  candidates in both wordings and `embedding-distance` none, and no pre-filter limit reaches
  them.
- Embedding distance is not needed below the cap. With the pre-filter at 200, so that the
  scorer sees the whole pool, every count up to 209 of a type is the one `embedding-distance`
  gets, with either filler (the table below). It costs embeddings, at USD 0.02 per million
  tokens, and no index or vector search.
- A search of the vector index would not see the job's own pending creates, which have no vectors, and on
  a first import they are the whole pool.

The pre-filter at 200 over the `slug` pool, under the embedding scorer, from the same two runs
(true candidates unscored / false merges / weighted cost, then the texts embedded):

| entries of a type | wording | limit 200, name and type | limit 200, with summaries | texts at limit 20 | texts at limit 200 |
| ----------------- | ------- | ------------------------ | ------------------------- | ----------------- | ------------------ |
| 29                | easiest | 0 / 1 / 6                | 0 / 1 / 6                 | 82                | 94                 |
| 29                | hardest | 0 / 2 / 12               | 0 / 2 / 12                | 82                | 94                 |
| 59                | easiest | 0 / 1 / 6                | 0 / 1 / 6                 | 87                | 184                |
| 59                | hardest | 0 / 2 / 12               | 0 / 2 / 12                | 87                | 184                |
| 109               | easiest | 0 / 1 / 6                | 0 / 1 / 6                 | 88                | 334                |
| 109               | hardest | 0 / 2 / 12               | 0 / 2 / 12                | 88                | 334                |
| 209               | easiest | 0 / 1 / 6                | 0 / 1 / 5                 | 90                | 615                |
| 209               | hardest | 0 / 2 / 12               | 0 / 2 / 11                | 90                | 615                |

The cheaper route, scoring the whole pool, is not taken either: #666's decision stands until a
corpus large enough can price a false merge, because 15 sightings cannot and the best filler is
already 0.04 under `matchAbove`.

What building the search would take, if a world ever passes 200 of one type: embed the
sighting's `matchTextFor` text before the pool is read; search the universe's own canon
collection for `point_kind = entity` points whose `entity_type` is the kind or one under it
(the entity point has carried that text since #703); put those entries first and fill the rest
of the 200 by slug, so a missing or late index gives today's pool; and rank pending creates in
memory, since an entry not yet indexed is invisible to the search.

## `scene`: bytedance/seedream-4 (issue #258)

`image_feature` has three values and `image_model_config` had two rows, so `scene` was
reachable from the type system and dead in the database. This is the measurement that gave it
a row, and it is the first time any image model in this product has been measured rather than
cited. `portrait` and `variants` were still holding whatever migration 0011 seeded when this
section was written; issue #333 has since corrected both of them to the same list prices the
table below reads off, which is the one thing this sweep turned up about models it was not
measuring (migration 0044).

The harness is `packages/bench/src/media/scene.ts`. It runs the product's own
`composePrompt` with the feature the image will really carry, resolves the model out of
`image_model_config` through `resolveImageModel` (rewriting that row per arm, which is
exactly what an admin does at `/admin/models`), and submits through
`ReplicateImageProvider`, so every image below was charged, priced and written to
`model_call` the way a GM's would be. The one deliberate detour around the product is
`generateImages` itself: its similarity cache keys on universe, feature and prompt vector,
so the second arm to ask for "The Cistern Quarter" would have been served the first arm's
picture and the table would have measured nothing.

Six cases, drawn from the same Valdoria Reach the text bench uses, each there for a reason:
`valdoria` (a city) and `the-sable-reach` (a frozen strait, no people in its prose) are the
easy end; `the-gilded-rat` and `the-cistern-quarter` name people in their lead ("Mother
Sennah keeps it", "Sera Voss grew up here"), which is the sentence that turns a place into a
portrait of whoever is standing in it; `il-molo-vecchio` is Italian prose, because SPEC.md
§17 ships Italian; and `the-sable-winter` is an `event`, so one case is a moment rather than
a place.

Three of the four columns are measurable without an opinion. **shape** is the returned
file's own header: 16:9 asked for, within 4 per cent, which is loose enough that a model
rounding to 1344x768 (1.750) counts as obeying and tight enough that 1:1 or 4:3 does not.
**subject** and **adherence** are judged by the same two vision models from different houses
the text tasks use (`openai/gpt-5.4` and `anthropic/claude-opus-4.8`), asked whether the
image is of a place, a moment, a person, an object or nothing legible, and how much of the
entry text it actually shows. A case counts as portrait-shaped only when neither judge saw a
place or a moment, the same both-judges rule `judge.ts` documents. **usable** is the two
judges' yes/no on "would you put this in that entry's body as it stands", out of twelve.

| arm                                  | prompt   | shape | subject | adherence | usable    | wall ms | predict s | USD/image | EUR/image  |
| ------------------------------------ | -------- | ----- | ------- | --------- | --------- | ------- | --------- | --------- | ---------- |
| **bytedance/seedream-4**             | scene    | 6/6   | 6/6     | **0.938** | **12/12** | 12233   | 10.9      | 0.030     | 0.0259     |
| black-forest-labs/flux-1.1-pro       | scene    | 6/6   | 6/6     | 0.813     | 12/12     | 3299    | 2.5       | 0.040     | 0.0346     |
| black-forest-labs/flux-schnell       | scene    | 6/6   | 6/6     | 0.771     | 12/12     | 64499   | **3.1**   | **0.003** | **0.0026** |
| prunaai/p-image (the `portrait` row) | scene    | 6/6   | 6/6     | 0.708     | 12/12     | 2067    | 1.1       | 0.005     | 0.0043     |
| prunaai/p-image, control             | portrait | 6/6   | 6/6     | 0.625     | 10/12     | 1865    | 1.1       | 0.005     | 0.0043     |

`wall ms` is the median the bench measured end to end; `predict s` is Replicate's own
`metrics.predict_time` for the same predictions. The two disagree wildly for one model and
the reason is the next section, not the model.

Migration `0042_seed_scene_image_model.sql` writes the row and prices `image.scene` at 4
credits.

**Every candidate honoured 16:9 and every candidate produced a place, so neither of those
separated the field.** That includes the control, which is the finding I did not expect: the
`the-cistern-quarter` prose names three people and p-image still framed a street, with the
portrait prompt, on a 16:9 canvas. So the framing clause is not what stops a scene becoming a
portrait; asking for a wide canvas already does that on this field of models. What the clause
is worth is smaller and real: on the same model it moved adherence from 0.625 to 0.708 and
usable from 10/12 to 12/12, and the case it rescued is `valdoria`, which the portrait prompt
rendered as an aerial shot of a hill fort that both judges scored 0.13 and refused. That is
the whole justification for `SCENE_FRAMING`, stated at its real size.

**seedream-4 wins on the only column that separated anything.** 0.938 against 0.813 for the
next best, over six cases and two judges, and the gap is visible rather than statistical: it
is the only candidate that read the entry text back into the picture, painting "Valdoria" on
a quayside sign and "1247" into the corner of the Sable Winter, and the only one whose
harbour is a fantasy harbour rather than a photograph of motorboats. It also returns
2560x1440 where everything else returns 1344x768, which matters for an image that sits at the
full width of an entry body.

**The two rejected alternatives, with what taking them would have cost.**
`flux-schnell` is ten times cheaper, EUR 0.0026 against EUR 0.0259, and it is already the
`variants` row so adopting it would have needed no new provider relationship at all. What it
costs is 0.167 of adherence, garbled signage where seedream reads back the entry's own
proper nouns, two of six cases rendered as present-day photographs (`il-molo-vecchio` came
back as a marina full of motorboats), and letterboxing that spends part of a 16:9 canvas on
black bars. On ten scene images a month that price difference is EUR 0.23 against EUR 0.026,
which is not a number worth trading a visibly worse picture for. `flux-1.1-pro` is the
opposite trade: EUR 0.0346 an image, the most expensive arm, for 0.125 less adherence than
the model that costs a quarter less, and it decorates two of six with a caption bar of
illegible text.

**The margin is thin and that is a decision, not an oversight.** A credit is EUR 0.01
(`DEFAULT_CREDITS_PER_EUR`), so `image.portrait` at 3 credits sells an EUR 0.0043 image for
EUR 0.03, an 86 per cent margin. A seedream-4 scene costs EUR 0.0259, so 3 credits would sell
it at a 14 per cent margin and `flux-1.1-pro` would sell it at a loss. The migration prices
`image.scene` at **4 credits**, which is the number `image.variants` already uses and gives a
35 per cent margin, and I am recording rather than burying that this is still well under what
every other generated image in the catalogue earns. If that margin has to match
`image.portrait`'s, the answer flips to `flux-schnell` and this table is the reason to ask
first: that is a pricing decision, not a measurement. That decision has since been taken:
`image.scene` is 6 credits (LOR-1323, decision B898), about a 57 per cent margin on seedream-4.

### `google/imagen-4-fast` could not be measured at all

It was on the shortlist as the fourth house and never produced an image. Replicate accepted
every prediction and Google then answered `404 Not Found` for
`imagen-4.0-fast-generate-001` on its own Vertex endpoint
(prediction `fjfhvm0pp1rmy0d03e9vkyq6e0`), so the arm failed six for six at zero cost. Not a
content refusal and not a bad candidate, just a model that is currently broken behind
Replicate's proxy. `bytedance/seedream-4` took its place, which is why the field was measured
in two runs rather than one.

### Two things this run found that are not about model choice

**`Prefer: wait` is not enough, and the product was charging for the difference.** Replicate's
synchronous wait held the connection the full 60 seconds for `flux-schnell`, then answered
`202` with `status: "processing"` and `output: null`, while its own
`metrics.total_time` for that same prediction was 3.2 seconds. `generateImage` returned that
prediction happily, `withQuota` read a successful callback and charged 3 credits, and
`ReplicateImageProvider` then threw "returned no image output". Six out of six `flux-schnell`
cases did that, and `flux-schnell` is the model `variants` runs on. `generateImage` now polls
to a terminal state inside the quota callback and throws on anything that is not `succeeded`,
which is what keeps the charge and the image in step; the 64-second wall clock in the table
above is that path being exercised rather than anything about the model.

**Replicate throttles hard below $5 of credit.** 6 predictions a minute with a burst of 1,
which the bench paces around at one submission every 11 seconds. A GM clicking Generate twice
inside ten seconds meets the same 429 as a failed generation, which is why #334 captured that
response and taught `submitPrediction` (`packages/ai/src/replicate.ts`) to retry it in place:
it honours Replicate's own `Retry-After` header, falls back to the body's own `retry_after`
field, and gives up as `ReplicateThrottledError` after 30 seconds of waiting or 6 attempts,
whichever comes first. The retry runs inside `withQuota`'s callback, so a submission that
gets through on its third try is still one `model_call` row and one charge.

### What this measures and what it does not

Every arm ran with **no style modifier**, so these are the model's own defaults rather than
what a GM sees: production appends the universe's or the entry's `imagePromptModifier`, and
a house style is exactly the instrument that would pull p-image's photography towards the
rest of the field. The ranking is about which model reads a Valdoria entry and frames it,
with the style held out of it.

Six cases and two judges is enough to separate 0.94 from 0.71 and nowhere near enough to
separate 0.94 from 0.91, and `adherence` is a judged number even though `shape` next to it is
not. One image per case, no seeds fixed, so a case is one sample of a distribution and not a
verdict on it.

## The shape each image is generated at (issue #332)

Which model runs a feature is one decision and what shape it renders is another, and until
#332 the second one was never made: `prunaai/p-image` defaults to `aspect_ratio: "16:9"`,
`ReplicateImageProvider` sent only `prompt` and `num_outputs`, so every portrait this product
ever generated came back a landscape. Measured on the product's own path on 2026-08-19,
before and after: 1344x768 (1.75) with nothing sent, 1216x832 (1.462, p-image rounds to
multiples of 64) asking for 3:2.

The shape now lives on the `image_model_config` row, in `params.aspectRatio` (migration
0045), rather than in code, because an admin swapping a model at /admin/models is exactly the
moment a constant in the provider would go missing. `packages/media/src/aspect-ratio.ts`
carries each model's own `aspect_ratio` enum, read from its Replicate schema, and both the
save and the submission refuse a value the target model does not list rather than letting
Replicate fall back to its default, which is the failure this issue is.

| feature    | row's shape | model                          | why                                                                                     |
| ---------- | ----------- | ------------------------------ | --------------------------------------------------------------------------------------- |
| `portrait` | `3:2`       | prunaai/p-image                | the shape #332 chose to follow the cover band, since superseded per entity type (below) |
| `variants` | `3:2`       | black-forest-labs/flux-schnell | four alternates of what `portrait` produces, so it has to match                         |
| `scene`    | `16:9`      | bytedance/seedream-4           | measured: every arm of the #258 sweep rendered at 16:9                                  |

**The row is no longer what a cover is generated at, and this is the one claim in this file
that a later decision moved.** Round twelve's Q5 (#366) added a per-request `aspectRatio` to
`generateImages`, because a cover's shape is a property of its subject rather than of the
feature: `packages/media/src/generate.ts` takes the request's value over the row's, and
`/w/[universe]/e/[slug]/media/generate` passes `COVER_ASPECT_RATIO[entityType]` for
`portrait` and `variants` and nothing at all for `scene`. So the row's `3:2` is the default
for a caller with no entity type to speak for, which is the bench, and what a GM's cover is
actually asked for is the table in `apps/web/src/lib/components/media/cover-crop.ts`: `3:4`
for a character and an item, `4:3` for a faction, `16:9` for a place, an event and a session.

**That also settled #332's open question, by a different route than the sweep it asked
for.** This section used to say that `portrait`'s 3:2 followed `COVER_RATIO`'s 3/2 for a
character, and that the tighter 3:4 and 1:1 wanted a judged sweep before anybody shipped
them. Neither half survived. #284's own numbers were wrong, since a `3 / 2` character is a
landscape and no entity type was portrait at all; Q5 re-derived the whole table from the
constraint that the shape a cover is generated at and the shape it is displayed at must not
differ; and 21:9 left the product entirely, because `prunaai/p-image`'s enum has no such
value and a band nothing can generate is a band that is always a crop of something else. A
judged sweep of 3:4 against 1:1 for a character is still owed, but it is now a question
about a shape that ships rather than about one that might.

## What a throttled ElevenLabs sound generation looks like (issue #337)

`generateImage` retries a Replicate 429 because #334 captured a real one and read
`Retry-After` off it. The audio side had no such capture, so `ElevenLabsAudioProvider`
retried nothing and #337 sat blocked on evidence rather than on code. This is that
evidence, measured on **2026-08-23** against the real `api.elevenlabs.io`, on the same
`payg` account the product runs on.

**The limit is concurrency, not requests per minute, and knowing that first is what made
the probe cheap.** Replicate's 429 came from six prediction creations a minute; ElevenLabs
publishes a per-plan table of simultaneous requests instead
(https://elevenlabs.io/docs/overview/models#concurrency-and-priority), so a paced burst of
the shape that provoked Replicate would have run all day without provoking this one. Two
things in that documentation turned out not to hold here. This account's tier, `payg`, is
not in the table at all: it lists Free, Starter, Creator, Pro, Scale, Business and
Enterprise. And the documented way to read the real number instead of inferring it, the
`current-concurrent-requests` and `maximum-concurrent-requests` response headers, does not
exist on this endpoint: a successful sound generation's
`access-control-expose-headers` names `character-cost` and nothing else. So the wave was
sized at 12 simultaneous requests, which clears every plan in the table except the two
15-slot ones, and the real limit came back in the refusal itself.

**What was requested.** The product's own call, byte for byte, from
`packages/bench/src/media/elevenlabs-throttle.ts`: twelve of these at once, nothing paced.

```
POST https://api.elevenlabs.io/v1/sound-generation?output_format=mp3_44100_128
content-type: application/json
xi-api-key: <REDACTED ELEVENLABS_API_KEY>

{"text":"gentle rain falling on leaves","model_id":"eleven_text_to_sound_v2",
 "prompt_influence":0.8,"loop":true,"duration_seconds":5}
```

**What came back.** Four served, eight refused. The refusals arrived in 238-264ms; the
four that were served took 2784-2810ms. This is `request-1`, verbatim, headers and body:

```
HTTP/1.1 429
access-control-allow-headers: *
access-control-allow-methods: POST, PATCH, OPTIONS, DELETE, GET, PUT
access-control-allow-origin: *
access-control-max-age: 600
alt-svc: h3=":443"; ma=2592000
content-encoding: gzip
content-type: application/json
date: Sun, 23 Aug 2026 07:03:10 GMT
server: uvicorn
strict-transport-security: max-age=1800;
transfer-encoding: chunked
vary: Accept-Language, Accept-Encoding
via: 1.1 google
x-region: us-central1
x-trace-id: 332f31193d4ee91902a0cd173439968d

{"detail":{"type":"rate_limit_error","code":"concurrent_limit_exceeded","message":"Too many
concurrent requests. Your current subscription is associated with a maximum of 4 concurrent
requests (running in parallel). This is done such that a single user does not overwhelm our
systems and affect other users negatively. Please upgrade your subscription or contact sales
if you want to increase this limit.","status":"too_many_concurrent_requests","request_id":
"332f31193d4ee91902a0cd173439968d","docs_url":"https://elevenlabs.io/docs/eleven-api/resources/errors#rate-limiting-and-concurrency"}}
```

All eight refusals were identical apart from `x-trace-id`/`request_id`, which are the same
value as each other in every one of them. The successful responses carry
`content-type: audio/mpeg` and `character-cost: 27`, which is the same 27 credits for an
explicit five-second duration that #233 measured.

**The limit is 4, and the product's own semaphore is 3.** `DEFAULT_PROVIDER_CONCURRENCY`
in `packages/media/src/concurrency.ts` has held ElevenLabs at 3 since #70, on the strength
of SPEC.md §8.1's fixture rather than of a measurement, and `generateAmbientPack` renders a
pack's layers one after another. So a single web process cannot throttle itself: it can
hold at most three of the four slots. A 429 in production means something else was using
the account at the same time, and the candidates are the preview and prod stacks sharing
one ElevenLabs account, a bench run, and the ElevenLabs dashboard. That is exactly the case
a retry is for, and it is also why the retry is short.

**The 3 stays, and #594 is where that was decided rather than left alone.** The reasoning
is on `DEFAULT_PROVIDER_CONCURRENCY`'s own comment, and it is three things. A semaphore set
to the exact ceiling stops being a semaphore, since the first extra call is then a 429 and
the retry above becomes the normal path instead of the exceptional one. The ceiling is per
subscription and `preview` and `prod` carry the same `ELEVENLABS_API_KEY` value on prodbox,
so 4 is the total for both stacks together and the fourth slot is the other stack's floor:
one in-flight generation, which is all a sequential layer render ever needs. And the 4 is an
observation about a `payg` account rather than a published number, so a limit equal to it
would break silently on a plan change while a limit under it degrades to queueing. Whether
the two stacks should share an account at all is a spend question, and 4 becomes safe the
day they stop: `MEDIA_CONCURRENCY_ELEVENLABS=4` in that stack's secrets, with no code
change, which is what #70 built the override for.

**Three things this response does not carry, and the retry is written around their
absence.** There is no `Retry-After` header. There is no `retry_after` field, or any other
reset time, in the body. And there is no `current-concurrent-requests` or
`maximum-concurrent-requests` header on the 429 either, so even the position in the queue
is not disclosed. Everything that is knowable about when to try again is knowable only from
the timings above: a refusal costs 240ms and nothing else, and the thing being waited for
is one of the four in-flight generations finishing, which takes about 2.8 seconds.
`ELEVENLABS_THROTTLE_MAX_ATTEMPTS` and `ELEVENLABS_THROTTLE_BASE_DELAY_MS` in
`packages/media/src/audio/provider.ts` are 4 attempts and a jittered 750/1500/3000ms
backoff off the back of that: roughly two generations' worth of draining, and jittered
because eight requests were refused inside the same 30 milliseconds and a fixed schedule
would send all of them back into the same collision. They are chosen numbers, unlike
Replicate's, and the comment on them says so.

**What it cost.** 13 requests over two runs: one on its own first, to find out whether the
concurrency headers existed, then the wave of 12. Five of the 13 produced audio at 27
credits each, so **135 ElevenLabs credits** out of the 10,000 the account gets each month,
and the eight refusals cost nothing at all, carrying no `character-cost` header. In euros
it cost nothing: `AUDIO_MODEL_PARAMS.pricePerProviderCredit` is a measured 0 on this plan,
for the reasons that constant's own comment gives.

```bash
ELEVENLABS_API_KEY=... pnpm --filter @canonry/bench audio-throttle
```

The runner fires one wave and stops, whatever it finds. There is nothing to learn from a
second one: this endpoint discloses no reset semantics to characterise, and a bigger wave
would only buy a more expensive copy of the same body.

## Re-running this

```bash
pnpm --filter @canonry/bench corpus          # render the world into every source format
pnpm --filter @canonry/bench models -- --preflight
pnpm --filter @canonry/bench seed            # seed the world and index it
pnpm --filter @canonry/bench models -- --purpose cheap
pnpm --filter @canonry/bench models -- --purpose premium
pnpm --filter @canonry/bench models -- --purpose multimodal
pnpm bench run --tier standard --suite reading --model cheap=provider/id   # what every save runs
pnpm bench run --tier full --suite ask --model premium=provider/id        # `--case behaviour/long` for one
# then read packages/bench/.data/answers/<run>/ask/
git clone --depth 1 https://github.com/offendingcommit/valdris .data/corpus/valdris
pnpm --filter @canonry/bench embedding-compare -- --vault=.data/corpus/valdris   # `--sweep` too
# the image study (LOR-2270): everything that is missing under --out, then the sheets and report
BENCH_APPROVED_USD=5 vera secret run canonry-env -- \
  pnpm --filter @canonry/bench image-bench -- --out <dir>
```

Needs `AI_GATEWAY_API_KEY` and a `DATABASE_URL` whose name ends in `_bench`
or `_e2e`; the runner refuses anything else, because it writes real proposals, revisions and
`model_call` rows on purpose.

## Keeping nothing, training on nothing (LOR-2290, 2 January 2027)

Every call asks the gateway for `disallowPromptTraining` and `zeroDataRetention`
(`packages/ai/src/gateway.ts`). One small call per model in use, with both:

| purpose | model | answered by | with both |
| --- | --- | --- | --- |
| cheap, multimodal | `google/gemini-3.1-flash-lite` | Vertex (Google AI Studio is skipped) | yes |
| premium | `openai/gpt-6.1-terra` | OpenAI (Azure also qualifies, Bedrock is skipped) | yes |
| import | `anthropic/claude-haiku-5.5` | Anthropic | yes |
| transcription | `microsoft/mai-transcribe-2.5` | Azure | yes |
| picture | `meta/muse-image-2.0` | Meta | yes |
| embedding | `alibaba/qwen3-embedding-4b` | DeepInfra | no, refused: no zero retention |
| rerank | `voyage/rerank-2.5` | Voyage | no, refused: no zero retention |
| picture fallback, removed the same day | `bytedance/seedream-5.5` | ByteDance | no, refused: no zero retention |

Text and pictures answer `enabledZeroDataRetention` and `enabledDisallowPromptTraining` in their
gateway metadata. A rerank and a transcription answer neither, so for those the proof is the
refusal of a model that does not qualify (Voyage above; `openai/whisper-1` and `deepgram/nova-3`
for transcription).

The search index and the order of results are asked for no training alone, and stay on their
models (Lorenzo, 2 January 2027: the product is better with them). The picture fallback is gone
(the same day): when Muse does not answer there is no picture and no charge. The closest that
qualify for the two that stay, and what moving would change:

- **Search index: `alibaba/qwen3-embedding-8b`** (Nebius or Fireworks; same family and licence).
  Every vector is written again, 4096 numbers instead of 2560, and the threshold and top-k are
  derived again. `pnpm --filter @canonry/bench embedding-compare -- --vault=docs`, MRR 4b against
  8b: on the gold chunks alone, 8b is ahead in all four directions (0.770 to 0.803 becomes 0.803 to
  0.831); among 1264 chunks of this repository's docs it is behind in all four (en to it 0.483 to
  0.430, it to it 0.735 to 0.643). Those distractors are not a game world: re-run over a community
  vault before choosing. A query took 408 ms at the median against 285.
- **Order of results: `cohere/rerank-v3.5`** (Bedrock). On 20 cross-language gold questions among
  47 passages: MRR 0.416 against Voyage's 0.491, first in 4 against 5, in the first six in 16
  against 17, 306 ms against 240, and 0.002 USD a search against 0.00017.
