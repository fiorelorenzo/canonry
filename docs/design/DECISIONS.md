# Design decisions

This table is the answer set for the first twenty-one rounds, one row per decision (round twenty-two, the redesign, has its own table at the end of this file, and wins wherever a row here points at it): `ID` links to the prose section that explains it where one exists, `Round` and `Question` are stated in the product's own words, and `Answer` is the letter and short name each decision took. `Rule it creates` is filled only where a decision produced something a component can violate; it is empty everywhere else. The prose below the table, starting at the heading, is the reasoning behind every answer, and it now also carries what the register in `docs/ux/assets/ux.js` held in each entry's `dnote`, absorbed here because that file and the 59 drawn artifacts under `docs/ux/` are gone as of 2026-08-23, readable forever in git history at `c84c8f8`. Nothing else about the prose changed: it is still what stops a settled question being reopened.

| ID                                                                                                       | Round     | Question                                                                                                                                                                                                                                                         | Answer                                                                                                                                                                                                                                                                                                                        | Rule it creates                                                                                                                                                                           |
| -------------------------------------------------------------------------------------------------------- | --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [A1](#foundations)                                                                                       | one       | Which skin does a wiki that runs at a table wear?                                                                                                                                                                                                                | B, Reading room (see RD1, round twenty-two)                                                                                                                                                                                                                                                                                   |                                                                                                                                                                                           |
| [A2](#foundations)                                                                                       | one       | What are the top-level places in the app, and how does the GM move between them?                                                                                                                                                                                 | A, Fixed sidebar, universe switcher on top (see RD7, round twenty-two)                                                                                                                                                                                                                                                        |                                                                                                                                                                                           |
| [A3](#foundations)                                                                                       | one       | One palette for search, navigation, actions and Ask, or separate surfaces?                                                                                                                                                                                       | C, One box, routes to the surface that fits                                                                                                                                                                                                                                                                                   |                                                                                                                                                                                           |
| [B1](#canon)                                                                                             | one       | Is an entry a document, a record, or a document with a spine of fields?                                                                                                                                                                                          | C, Document plus a switching right column                                                                                                                                                                                                                                                                                     |                                                                                                                                                                                           |
| [B2](#canon)                                                                                             | one       | What does writing feel like, and how does a mention become a relation?                                                                                                                                                                                           | C, Markdown with live decorations (see RD9, round twenty-two)                                                                                                                                                                                                                                                                 |                                                                                                                                                                                           |
| [B3](#canon)                                                                                             | one       | How is a typed relation created and confirmed without becoming a form to fill in?                                                                                                                                                                                | A, In the margin                                                                                                                                                                                                                                                                                                              |                                                                                                                                                                                           |
| [B4](#canon)                                                                                             | one       | How much of the extracted layer does the GM see, and how is authorship shown after accept?                                                                                                                                                                       | B, On demand                                                                                                                                                                                                                                                                                                                  |                                                                                                                                                                                           |
| [B5](#canon)                                                                                             | one       | How is a campaign edited next to the canon it draws on?                                                                                                                                                                                                          | A, Tree beside a scene editor                                                                                                                                                                                                                                                                                                 |                                                                                                                                                                                           |
| [C1](#the-copilot-loop)                                                                                  | one       | What makes AI text unmistakable without making the entry unreadable?                                                                                                                                                                                             | B, Underline and margin marker (see RD3, round twenty-two)                                                                                                                                                                                                                                                                    |                                                                                                                                                                                           |
| [C2](#the-copilot-loop)                                                                                  | one       | Inline in the entry, a side drawer, or a queue the GM visits?                                                                                                                                                                                                    | A, Inbox (see RD8, round twenty-two)                                                                                                                                                                                                                                                                                          |                                                                                                                                                                                           |
| [C3](#the-copilot-loop)                                                                                  | one       | How is "this change touches four entries, here is why" shown and edited?                                                                                                                                                                                         | A, Flat checklist (see RD9, round twenty-two)                                                                                                                                                                                                                                                                                 |                                                                                                                                                                                           |
| [C4](#the-copilot-loop)                                                                                  | one       | Split, unified, or prose with the change marked in place?                                                                                                                                                                                                        | C, In place, with a toggle                                                                                                                                                                                                                                                                                                    |                                                                                                                                                                                           |
| [C5](#the-copilot-loop)                                                                                  | one       | Where does the source sentence sit, and what replaces a confidence score?                                                                                                                                                                                        | B, Popover on the changed text                                                                                                                                                                                                                                                                                                |                                                                                                                                                                                           |
| [C6](#the-copilot-loop)                                                                                  | one       | How does a careful review of ten entries stay fast without an accept-all?                                                                                                                                                                                        | B, Keyboard queue                                                                                                                                                                                                                                                                                                             |                                                                                                                                                                                           |
| [C7](#the-copilot-loop)                                                                                  | one       | One word, and how is it asked for without becoming a survey?                                                                                                                                                                                                     | A, Chips with a free text escape                                                                                                                                                                                                                                                                                              |                                                                                                                                                                                           |
| [C8](#the-copilot-loop)                                                                                  | one       | Where does Ask live, and how are its sources and five detail levels presented?                                                                                                                                                                                   | B, Command palette                                                                                                                                                                                                                                                                                                            |                                                                                                                                                                                           |
| [C9](#the-copilot-loop)                                                                                  | one       | Where do flags surface, and what copy stays inside guardrail 7?                                                                                                                                                                                                  | B, A badge on the entry                                                                                                                                                                                                                                                                                                       |                                                                                                                                                                                           |
| [C10](#the-copilot-loop)                                                                                 | one       | What disappears, what stays, and at which scope is the switch?                                                                                                                                                                                                   | B, Per-universe switch                                                                                                                                                                                                                                                                                                        |                                                                                                                                                                                           |
| [D1](#import-and-onboarding)                                                                             | one       | One dropzone that detects the source, or a source chosen first?                                                                                                                                                                                                  | C, Detect, then confirm                                                                                                                                                                                                                                                                                                       |                                                                                                                                                                                           |
| [D2](#import-and-onboarding)                                                                             | one       | What does the GM watch for nine minutes, and how is consent to spend taken?                                                                                                                                                                                      | B, Live feed of proposals                                                                                                                                                                                                                                                                                                     |                                                                                                                                                                                           |
| [D3](#import-and-onboarding)                                                                             | one       | How is "142 unchanged, 19 to update, 4 conflicts, 31 new" made walkable?                                                                                                                                                                                         | A, Four buckets, one card each                                                                                                                                                                                                                                                                                                |                                                                                                                                                                                           |
| [D4](#import-and-onboarding)                                                                             | one       | Two hundred proposals, guardrail 1 intact, and a GM who will not spend an evening                                                                                                                                                                                | B, One queue, C6 vocabulary, filtered                                                                                                                                                                                                                                                                                         |                                                                                                                                                                                           |
| [D5](#import-and-onboarding)                                                                             | one       | Both versions side by side: which one, and what are the third and fourth choices?                                                                                                                                                                                | A, Two columns                                                                                                                                                                                                                                                                                                                |                                                                                                                                                                                           |
| [D6](#import-and-onboarding)                                                                             | one       | Same inn or new inn, asked once, with what shown?                                                                                                                                                                                                                | B, Collected, answered before the dry run                                                                                                                                                                                                                                                                                     | a similarity or confidence number shown to a GM is a violated rule                                                                                                                        |
| [D7](#import-and-onboarding)                                                                             | one       | What is the shortest honest path to the moment the product proves itself?                                                                                                                                                                                        | A, Import first                                                                                                                                                                                                                                                                                                               |                                                                                                                                                                                           |
| [E1](#table-and-players)                                                                                 | one       | A mode, a screen, or a layer over the wiki, and how is "they entered Valdoria" said?                                                                                                                                                                             | B, A mode the whole app switches into                                                                                                                                                                                                                                                                                         |                                                                                                                                                                                           |
| [E2](#table-and-players)                                                                                 | one       | What replaces a spinner when nothing at the table may wait on a model?                                                                                                                                                                                           | A, Progressive arrival, quiet marker                                                                                                                                                                                                                                                                                          |                                                                                                                                                                                           |
| [E3](#table-and-players)                                                                                 | one       | Which actions earn a place, and where do they sit?                                                                                                                                                                                                               | C, Two-tier dock                                                                                                                                                                                                                                                                                                              |                                                                                                                                                                                           |
| [E4](#table-and-players)                                                                                 | one       | One hand, a lit table, and a GM who cannot look down for long                                                                                                                                                                                                    | A, Bottom tabs                                                                                                                                                                                                                                                                                                                |                                                                                                                                                                                           |
| [E5](#table-and-players)                                                                                 | one       | Per entry, per fact, or per session log, and how much work is it during play?                                                                                                                                                                                    | C, Session log, confirmed afterwards (see RD11, round twenty-two)                                                                                                                                                                                                                                                             |                                                                                                                                                                                           |
| [E6](#table-and-players)                                                                                 | one       | How does the GM see what the party sees without a second copy of the entry?                                                                                                                                                                                      | A, Inline block, typed in place                                                                                                                                                                                                                                                                                               |                                                                                                                                                                                           |
| [E7](#table-and-players)                                                                                 | one       | Same skin or its own, and how is the undiscovered presented?                                                                                                                                                                                                     | C, Shown as a gap                                                                                                                                                                                                                                                                                                             |                                                                                                                                                                                           |
| [F1](#media-money-and-meta)                                                                              | one       | Where does generation start, how many variants, and what does the badge say?                                                                                                                                                                                     | C, One action, always confirm the spend                                                                                                                                                                                                                                                                                       |                                                                                                                                                                                           |
| [F2](#media-money-and-meta)                                                                              | one       | How is spend shown so it is honest without being a dashboard nobody wants?                                                                                                                                                                                       | A, A meter in the shell                                                                                                                                                                                                                                                                                                       |                                                                                                                                                                                           |
| [F3](#media-money-and-meta)                                                                              | one       | How is guardrail 5 said in plain words, and where does a key go?                                                                                                                                                                                                 | C, Contextual, at the moment content leaves                                                                                                                                                                                                                                                                                   |                                                                                                                                                                                           |
| [F4](#media-money-and-meta)                                                                              | one       | What does markdown export look like, and where is it advertised?                                                                                                                                                                                                 | A, Flat zip, in Settings, unadvertised                                                                                                                                                                                                                                                                                        |                                                                                                                                                                                           |
| [F5](#media-money-and-meta)                                                                              | one       | Accept rate and time to first value: internal only, or shown to the GM?                                                                                                                                                                                          | B, An admin surface inside the product                                                                                                                                                                                                                                                                                        |                                                                                                                                                                                           |
| [F6](#media-money-and-meta)                                                                              | one       | How is the loop shown on a page that must never overpromise?                                                                                                                                                                                                     | C, The demo as the hero, no copy above it (see RD12, round twenty-two)                                                                                                                                                                                                                                                        |                                                                                                                                                                                           |
| [G1](#round-two-decided-2026-08-13)                                                                      | two       | Does table mode get a warm dark palette, or does the reading room stay light everywhere?                                                                                                                                                                         | B, Dark as a whole-app preference                                                                                                                                                                                                                                                                                             |                                                                                                                                                                                           |
| [G2](#round-two-decided-2026-08-13)                                                                      | two       | Which surfaces keep the serif measure, and which go back to sans because they are dense?                                                                                                                                                                         | C, Serif everywhere, including tables (see RD2, round twenty-two)                                                                                                                                                                                                                                                             | a numeric column without tabular figures, or code/identifiers not in the mono face, is a violated rule                                                                                    |
| [G3](#round-two-decided-2026-08-13)                                                                      | two       | Which modifiers, which bare keys, and what happens where the browser already owns the combination?                                                                                                                                                               | B, Bare keys inside a review surface, modifiers everywhere else                                                                                                                                                                                                                                                               |                                                                                                                                                                                           |
| [G4](#round-two-decided-2026-08-13)                                                                      | two       | Toolbar, slash menu, selection bubble, or more than one of them?                                                                                                                                                                                                 | A, Always-visible toolbar                                                                                                                                                                                                                                                                                                     |                                                                                                                                                                                           |
| [G5](#round-two-decided-2026-08-13)                                                                      | two       | What is the dedicated page for, and does following a source leave the answer behind?                                                                                                                                                                             | A, Expand in place, sources in a side panel                                                                                                                                                                                                                                                                                   |                                                                                                                                                                                           |
| [G6](#round-two-decided-2026-08-13)                                                                      | two       | Nineteen fields the GM never touched: informational, bulk acceptable, or one accept each?                                                                                                                                                                        | A, Informational, no accept                                                                                                                                                                                                                                                                                                   | an accept-all control anywhere but the guardrail 1 re-import exception is a violated rule                                                                                                 |
| [G7](#round-two-decided-2026-08-13)                                                                      | two       | Reveals are confirmed after the table breaks, so what do players see in the meantime?                                                                                                                                                                            | C, Live for what is tapped, log for the rest (see RD11, round twenty-two)                                                                                                                                                                                                                                                     |                                                                                                                                                                                           |
| [G8](#round-two-decided-2026-08-13)                                                                      | two       | Does the inbox exist in table mode, and does propagation keep running while a session is open?                                                                                                                                                                   | B, Keeps running, silent, counted on the way out                                                                                                                                                                                                                                                                              |                                                                                                                                                                                           |
| [G9](#round-two-decided-2026-08-13)                                                                      | two       | Per-universe off plus a shell meter: what does the meter say, and does retrieval count as AI?                                                                                                                                                                    | A, Generation stops, retrieval keeps reading                                                                                                                                                                                                                                                                                  |                                                                                                                                                                                           |
| [G10](#round-two-decided-2026-08-13)                                                                     | two       | Export sits unadvertised in Settings, so who ever hears that it exists?                                                                                                                                                                                          | A, Landing, below the demo, plus a docs page                                                                                                                                                                                                                                                                                  |                                                                                                                                                                                           |
| [G11](#round-two-decided-2026-08-13)                                                                     | two       | Every paid action, above a threshold, or once and then a meter?                                                                                                                                                                                                  | A, Confirm every paid action                                                                                                                                                                                                                                                                                                  |                                                                                                                                                                                           |
| [H1](#round-three-decided-2026-08-14)                                                                    | three     | G9 keeps retrieval running with the AI off, so what is that switch named, what does the sentence beside it promise, and does reading count against the quota?                                                                                                    | B, Reading is free, and every price lives in a table                                                                                                                                                                                                                                                                          |                                                                                                                                                                                           |
| [H2](#round-three-decided-2026-08-14)                                                                    | three     | Both properties are public and wearing the browser's default icon: what is the mark, and what does it say?                                                                                                                                                       | C, The tie: two entries and the link between them (see RD4, round twenty-two)                                                                                                                                                                                                                                                 |                                                                                                                                                                                           |
| [I1](#round-four-decided-2026-08-15)                                                                     | four      | The landing page ships from another repository, so what does the application itself serve at / to somebody signed out?                                                                                                                                           | B, A door page                                                                                                                                                                                                                                                                                                                |                                                                                                                                                                                           |
| [I2](#round-four-decided-2026-08-15)                                                                     | four      | A left-aligned form with the language toggle louder than the product: what shape do the two auth pages take?                                                                                                                                                     | C, Title page for sign-in, split for sign-up (see RD12, round twenty-two)                                                                                                                                                                                                                                                     |                                                                                                                                                                                           |
| [I3](#round-four-decided-2026-08-15)                                                                     | four      | Signing in lands on a chrome-less page: does A2's sidebar frame the whole product or only a universe?                                                                                                                                                            | B, The shell reaches outside a universe                                                                                                                                                                                                                                                                                       |                                                                                                                                                                                           |
| [I4](#round-four-decided-2026-08-15)                                                                     | four      | Two rival creation routes exist and neither is linked: which one survives?                                                                                                                                                                                       | B, One creation surface, three starts                                                                                                                                                                                                                                                                                         |                                                                                                                                                                                           |
| [I5](#round-four-decided-2026-08-15)                                                                     | four      | The switcher exists only where there is no account to save it to: where does it go once there is one?                                                                                                                                                            | B, A row in the account menu, endonyms (see RD13, round twenty-two)                                                                                                                                                                                                                                                           |                                                                                                                                                                                           |
| [I6](#round-four-decided-2026-08-15)                                                                     | four      | There is no account page and four of the five settings leaves cannot be reached by clicking: what holds them?                                                                                                                                                    | B, An account menu plus one two-pane settings page (see RD13, round twenty-two)                                                                                                                                                                                                                                               |                                                                                                                                                                                           |
| [I7](#round-four-decided-2026-08-15)                                                                     | four      | 214 entries, no list, no filter, no search: is the home a dashboard, a browser, or both?                                                                                                                                                                         | C, One page, browser with a collapsible overview strip (superseded by O1)                                                                                                                                                                                                                                                     |                                                                                                                                                                                           |
| [I8](#round-four-decided-2026-08-15)                                                                     | four      | Ten hand-written sentences with no actions: one component, or nine deliberate one-offs?                                                                                                                                                                          | A, One component, three variants                                                                                                                                                                                                                                                                                              | a settled empty state that grows a button inviting work is a violated rule                                                                                                                |
| [I9](#round-four-decided-2026-08-15)                                                                     | four      | 73 distinct button-shaped class strings and no component layer: extract our own, or adopt the one the spec already named?                                                                                                                                        | C, shadcn-svelte as the control layer                                                                                                                                                                                                                                                                                         | a raw hex in a component is a violated rule                                                                                                                                               |
| [I10](#round-four-decided-2026-08-15)                                                                    | four      | Seventeen responsive utilities in the whole app, six of them in table mode: is the phone a client?                                                                                                                                                               | B, One responsive shell                                                                                                                                                                                                                                                                                                       |                                                                                                                                                                                           |
| [J1](#round-five-decided-2026-08-15)                                                                     | five      | User profiles are coming rather than hypothetical: what do the top-level URL segments mean, and does that answer #153's uniqueness question or just move it?                                                                                                     | D, A fourth way: /u/ a person, /w/ a world, /p/ stays the players' wiki                                                                                                                                                                                                                                                       |                                                                                                                                                                                           |
| [K1](#round-six-decided-2026-08-16)                                                                      | six       | Is the relation vocabulary between entities a fixed set the shipped catalogue closes, or can the Loremaster invent one and have it stick?                                                                                                                        | B, Free labels, reconciled: propose any label, resolve it against what exists, a human accepts the type                                                                                                                                                                                                                       |                                                                                                                                                                                           |
| [L1](#round-seven-decided-2026-08-16)                                                                    | seven     | A relation label reads as interface, so a language switch should change it. Which labels, and how, without making anybody wait?                                                                                                                                  | A, Identity moves off the label                                                                                                                                                                                                                                                                                               |                                                                                                                                                                                           |
| [M1](#round-eight-decided-2026-08-19)                                                                    | eight     | The product is built and canonry.io still says "coming". What is the landing page for now?                                                                                                                                                                       | A, A door, not a waiting list                                                                                                                                                                                                                                                                                                 |                                                                                                                                                                                           |
| [N1](#round-nine-decided-2026-08-19)                                                                     | nine      | SPEC 5.1's cap was a hardcoded ~10 with no arithmetic behind it - does it become a per-universe setting, and what happens at its edges: no limit, and a GM who already said a plan was "too much"?                                                               | A, A per-universe setting, 25 by default, with an explicit no-limit option                                                                                                                                                                                                                                                    |                                                                                                                                                                                           |
| [O1](#o1-amends-i7-and-this-is-where-that-is-written-down)                                               | ten       | The universe home is four small cells over a flat list. Is it big editorial sections, a browser that grows up, or two surfaces?                                                                                                                                  | C, Two surfaces, honestly split                                                                                                                                                                                                                                                                                               |                                                                                                                                                                                           |
| [O2](#o2-and-the-two-amendments-the-artifact-already-carried)                                            | ten       | An entry has no cover image and a five-tab aside that clips its own last label at 256px. Where does the cover live, and what carries the structured layer?                                                                                                       | A, Cover band, aside loses its tabs                                                                                                                                                                                                                                                                                           |                                                                                                                                                                                           |
| [O3](#o3-taken-with-four-amendments-from-the-recommendation-and-two-of-lorenzos-own)                     | ten       | Ask has three doors, all of which navigate away, and it remembers nothing. Does the copilot get a floating composer on every page, and what does the dedicated page become?                                                                                      | A, A floating pill that expands in place (see RD10, round twenty-two)                                                                                                                                                                                                                                                         |                                                                                                                                                                                           |
| [O4](#o4-and-the-rule-that-replaces-a-threshold)                                                         | ten       | Which control replaces a native select, and does one control fit both a two-option toggle and every entity in the world?                                                                                                                                         | B, Three controls, chosen by what the list is                                                                                                                                                                                                                                                                                 | a control chosen by list length rather than by what the list is (state, product vocabulary, or the GM's own data) is a violated rule                                                      |
| [P1](#p1-and-why-this-is-a1s-amendment-rather-than-c1s)                                                  | eleven    | The copilot's hue reads as a cold blue against warm paper. Does the marking keep violet?                                                                                                                                                                         | No. C1's mechanism stands, its hue is re-derived onto the palette's own warm axis                                                                                                                                                                                                                                             |                                                                                                                                                                                           |
| [P2](#p2-and-the-rule-o3-was-always-making)                                                              | eleven    | Nine surfaces wear the copilot's colour as furniture. Does O3's amendment reach them?                                                                                                                                                                            | Yes. O3 was applied to one component and it was always a rule, not a patch                                                                                                                                                                                                                                                    |                                                                                                                                                                                           |
| [P3](#p3-the-collision-nobody-chose)                                                                     | eleven    | C4 never named the diff's colours and the diff inherited the marking's. Same colour or two?                                                                                                                                                                      | Two. "This clause changed" and "nobody has accepted this wording" are different claims                                                                                                                                                                                                                                        |                                                                                                                                                                                           |
| [P4](#p4-p5-p6-and-p7-briefly-because-none-of-them-is-contested)                                         | eleven    | The floating panel is 352px wide. Is that the size?                                                                                                                                                                                                              | No. It grows, most of all horizontally, and the width is stated rather than inherited                                                                                                                                                                                                                                         |                                                                                                                                                                                           |
| [P5](#p4-p5-p6-and-p7-briefly-because-none-of-them-is-contested)                                         | eleven    | Where does a history of kept answers live, given A2's cap of seven?                                                                                                                                                                                              | In the account menu's own surface, not as a tenth thing shouting above the nav                                                                                                                                                                                                                                                |                                                                                                                                                                                           |
| [P6](#p4-p5-p6-and-p7-briefly-because-none-of-them-is-contested)                                         | eleven    | Does an entry with no cover show a placeholder?                                                                                                                                                                                                                  | Yes, for somebody who can write to that world, and it is the affordance that starts a generation. Amended next day by Q5                                                                                                                                                                                                      |                                                                                                                                                                                           |
| [P7](#p4-p5-p6-and-p7-briefly-because-none-of-them-is-contested)                                         | eleven    | The world home opens on three figures nobody needed. What goes there?                                                                                                                                                                                            | Nothing that is already in the shell. The masthead earns its space or loses it                                                                                                                                                                                                                                                |                                                                                                                                                                                           |
| [Q1](#q1-repeals-c4s-toggle-and-the-data-was-always-there)                                               | twelve    | The diff hides half of itself behind a toggle. One wording at a time, or every changed part at once?                                                                                                                                                             | Every changed part, with its context, and the toggle goes. C4's toggle is repealed                                                                                                                                                                                                                                            |                                                                                                                                                                                           |
| [Q2](#q2-and-why-this-is-not-a-new-decision-about-the-entry-page)                                        | twelve    | The entry's right column stops where its content stops. Does it run the page?                                                                                                                                                                                    | Full height. B1's switching column becomes a column, not a box                                                                                                                                                                                                                                                                |                                                                                                                                                                                           |
| [Q3](#q3-and-the-one-thing-that-makes-it-dangerous)                                                      | twelve    | A mention is a link and nothing else. Does it preview?                                                                                                                                                                                                           | Yes, on hover and on focus, through the same filter that decides whether it resolves at all                                                                                                                                                                                                                                   | a preview that does not resolve through the same visibility filter as the page it previews is a violated rule                                                                             |
| [Q4](#q4-and-the-rule-that-comes-with-it)                                                                | twelve    | The editor's controls are text buttons and there is no preview.                                                                                                                                                                                                  | Icon buttons with a tooltip each, and a preview. No control in this product ships an unlabelled icon                                                                                                                                                                                                                          | an icon-only control without both a tooltip and an aria-label is a violated rule                                                                                                          |
| [Q5](#q5-amends-p6-a-day-after-it-was-taken-and-fixes-a-ratio-table-that-never-matched-its-own-decision) | twelve    | The cover placeholder points at another panel, and no entity type is portrait.                                                                                                                                                                                   | The placeholder offers upload or generate where it stands, and the ratios gain portrait                                                                                                                                                                                                                                       |                                                                                                                                                                                           |
| [Q6](#q6-and-why-reduced-motion-is-in-the-decision-rather-than-in-a-review-comment)                      | twelve    | There is no motion system and prefers-reduced-motion is honoured in one place.                                                                                                                                                                                   | A motion system, with reduced motion as a first-class preference, the way G1 made dark one (see RD6, round twenty-two)                                                                                                                                                                                                        | an animation outside the two duration tokens, or any motion on a canon reading surface, delaying an action, or moving while a model is already making the reader wait, is a violated rule |
| [R1](#r1-and-why-the-band-was-right-and-still-is)                                                        | thirteen  | A portrait cover sits in a band above the title, where its own ratio makes it small. Where does a portrait go?                                                                                                                                                   | Beside the title, as a margin figure. The band stays for the wide ratios                                                                                                                                                                                                                                                      |                                                                                                                                                                                           |
| [R2](#r2-is-a-defect-and-its-cause-is-one-line-in-a-stylesheet-nobody-wrote)                             | thirteen  | The generate modal opens in the top-left corner of the window.                                                                                                                                                                                                   | The three native `<dialog>`s become the vendored Dialog. Tailwind's preflight zeroed the margin the browser centres a modal with                                                                                                                                                                                              | a native `<dialog>` is a violated rule; every modal is the vendored Dialog                                                                                                                |
| [R3](#r3-and-a-column-the-spec-has-always-had-and-nothing-has-ever-read)                                 | thirteen  | The generate modal says "style: none set" and there is nowhere to set one.                                                                                                                                                                                       | The universe's image style and the Loremaster's voice become settable, and the voice reaches the prompt it was written for                                                                                                                                                                                                    |                                                                                                                                                                                           |
| [R4](#r4-and-what-everywhere-is-allowed-to-mean)                                                         | thirteen  | A setting that changes what the product does is unset, and only one surface says so.                                                                                                                                                                             | One checklist, said twice: at the point of use, and once in the shell                                                                                                                                                                                                                                                         |                                                                                                                                                                                           |
| [R5](#r5-repeals-half-of-o3-and-i-am-the-one-who-asked-for-the-half-being-repealed)                      | thirteen  | The dock throws the conversation away on every navigation.                                                                                                                                                                                                       | It keeps it. Only the context changes. O3's "abandoned stays abandoned" is repealed for the panel                                                                                                                                                                                                                             |                                                                                                                                                                                           |
| [R6](#r6-and-why-the-corner-was-the-wrong-corner)                                                        | thirteen  | The pill sits in the bottom-right corner, small, and says nothing about what it can do.                                                                                                                                                                          | Bottom centre, bigger, with three suggestions drawn from where the GM is standing                                                                                                                                                                                                                                             |                                                                                                                                                                                           |
| [R7](#r7-and-the-state-that-has-never-made-sense)                                                        | thirteen  | A generated cover is still "private", and publishing it is a second click nobody asked for.                                                                                                                                                                      | An image's audience follows its entry. Attaching is the accept, and published_to_players becomes gm_only                                                                                                                                                                                                                      |                                                                                                                                                                                           |
| [R8](#r8-which-is-o4-arriving-where-it-already-applies)                                                  | thirteen  | The GM/player view is a label beside a button, and the language switch is a row of buttons that will not scale.                                                                                                                                                  | A switch for the view, a Select for both languages. O4 applied rather than reopened                                                                                                                                                                                                                                           |                                                                                                                                                                                           |
| [R9](#r9-and-where-a-width-is-allowed-to-live)                                                           | thirteen  | An inserted image has one size, and write and preview are two different heights.                                                                                                                                                                                 | The image carries a width, and the two modes share one box                                                                                                                                                                                                                                                                    |                                                                                                                                                                                           |
| [R10](#r10-and-the-three-headed-feature-underneath-the-complaint)                                        | thirteen  | The entry's images live in three places with three different rules, and the insert modal lists them in a 448px column.                                                                                                                                           | One media surface per entry, reached from the rail, the placeholder and the editor                                                                                                                                                                                                                                            |                                                                                                                                                                                           |
| [R11](#r11-and-the-two-pages-the-sidebar-promises)                                                       | thirteen  | Players and Import are in the sidebar and both 404.                                                                                                                                                                                                              | Both become real pages. A nav item that cannot be reached is not a nav item                                                                                                                                                                                                                                                   |                                                                                                                                                                                           |
| [R12](#r12-and-a-search-that-works-being-the-actual-finding)                                             | thirteen  | Search on the entries page looks broken.                                                                                                                                                                                                                         | It reads bodies too, and says what it did. It was never broken, which is the finding                                                                                                                                                                                                                                          |                                                                                                                                                                                           |
| [S1](#s1-and-what-is-actually-wrong-with-that-page)                                                      | fourteen  | The universe settings page is six stacked cards and I do not like any of it.                                                                                                                                                                                     | The two-pane shape the account settings already have, with named groups and one sentence per setting (the rail half amended by Y5, Round twenty-one: the universe page drops it and keeps the named groups as plain headings; the account pages keep the rail, since theirs is real route links) (see RD13, round twenty-two) |                                                                                                                                                                                           |
| [S2](#s2-and-borrowing-a-shape-that-already-works)                                                       | fourteen  | A universe's image style is a name and a prompt nobody can picture.                                                                                                                                                                                              | A catalogue of shipped styles with an example image each, plus one custom style per universe                                                                                                                                                                                                                                  |                                                                                                                                                                                           |
| [S3](#s3-and-a-refusal-rather-than-a-nudge)                                                              | fourteen  | With no style set, generation still runs and inherits nothing.                                                                                                                                                                                                   | No style, no generation. A refusal with the link that fixes it, not a warning beside the button                                                                                                                                                                                                                               |                                                                                                                                                                                           |
| [S4](#s4-amends-r8-for-one-control-and-the-reason-is-measurable)                                         | fourteen  | The GM/players switch changes the page's layout when you use it.                                                                                                                                                                                                 | A two-option control at the head of the article, the editor's own write/preview shape, fixed size in both states                                                                                                                                                                                                              |                                                                                                                                                                                           |
| [S5](#s5-repeals-r1-one-day-later-and-takes-o2s-band-with-it)                                            | fourteen  | A portrait cover stands beside the title and looks like it landed there by accident.                                                                                                                                                                             | Every cover goes to the top of the aside, whatever its ratio. R1's margin figure is repealed                                                                                                                                                                                                                                  |                                                                                                                                                                                           |
| [S6](#s6-and-the-one-thing-to-be-careful-about)                                                          | fourteen  | A mention popover names an entry and never shows its face.                                                                                                                                                                                                       | The cover rides along, through the same filter that decides whether the mention resolves                                                                                                                                                                                                                                      |                                                                                                                                                                                           |
| [S7](#s7-and-where-the-space-went)                                                                       | fourteen  | The editor gives the writing area 384px and the page 900.                                                                                                                                                                                                        | The writing area takes the page                                                                                                                                                                                                                                                                                               |                                                                                                                                                                                           |
| [S8](#s8-reverses-a-call-i-made-yesterday)                                                               | fourteen  | A suggestion chip fills the box and then asks for a second click.                                                                                                                                                                                                | The chip asks. Its own words are the confirmation G11 wants                                                                                                                                                                                                                                                                   |                                                                                                                                                                                           |
| [S9](#s9-and-applying-c1-to-the-wrong-thing)                                                             | fourteen  | The dock's answer wears a dashed underline and a numbered marker.                                                                                                                                                                                                | An answer is not proposed canon, so it stops wearing C1's mark. The Ask route already did this                                                                                                                                                                                                                                |                                                                                                                                                                                           |
| [S10](#s10-and-s11-the-two-smallest-and-the-two-most-obvious-in-use)                                     | fourteen  | Open in Ask navigates to a full page and leaves the panel floating over it.                                                                                                                                                                                      | It closes the panel                                                                                                                                                                                                                                                                                                           |                                                                                                                                                                                           |
| [S11](#s10-and-s11-the-two-smallest-and-the-two-most-obvious-in-use)                                     | fourteen  | The composer is a command palette wearing a chat's job.                                                                                                                                                                                                          | It becomes a composer: a send control, no palette furniture, entry rows only when there are any                                                                                                                                                                                                                               |                                                                                                                                                                                           |
| [T1](#t1-and-why-the-buttons-lose-their-words)                                                           | fifteen   | Two text buttons sit above the view control and neither says what it does.                                                                                                                                                                                       | The view control goes on top, and the two become icon buttons with a tooltip each                                                                                                                                                                                                                                             |                                                                                                                                                                                           |
| [T2](#t2-and-a-preview-that-follows-the-link)                                                            | fifteen   | A mention in prose previews; the same entry in the sidebar's recents does not.                                                                                                                                                                                   | The preview follows the link, not the prose. Any link naming an entry gets it                                                                                                                                                                                                                                                 |                                                                                                                                                                                           |
| [T3](#t3-amends-s3s-shape-and-keeps-its-answer)                                                          | fifteen   | With no style, the generate button is replaced by a sentence.                                                                                                                                                                                                    | The button stays and is disabled, with the warning beside it. S3's refusal survives; its shape does not                                                                                                                                                                                                                       |                                                                                                                                                                                           |
| [T4](#t4-and-the-second-surface-c1s-hue-has-landed-on-wrongly)                                           | fifteen   | The proposal card is violet and its diff does not read like a diff.                                                                                                                                                                                              | No copilot hue on the card, and the diff reads like git: removals struck through, additions bold                                                                                                                                                                                                                              | whatever marks unaccepted AI text must be unmissable and does not have to be a colour                                                                                                     |
| [T5](#t5-and-a-shape-for-a-keyboard-hint)                                                                | fifteen   | The shortcut hints are five bare letters in a row.                                                                                                                                                                                                               | A key-hint shape, one component, everywhere a shortcut is offered                                                                                                                                                                                                                                                             |                                                                                                                                                                                           |
| [T6](#t6-two-defects-in-the-editor)                                                                      | fifteen   | The Save button sits on top of the textarea, and the view control sits inside the editor.                                                                                                                                                                        | Save leaves the box and the view control leaves the editor                                                                                                                                                                                                                                                                    |                                                                                                                                                                                           |
| [T7](#t7-t8-and-t9-and-what-to-take-from-ai-game)                                                        | fifteen   | A violet "in arrivo" announces a streaming answer.                                                                                                                                                                                                               | A cursor in the theme's own colour, the shape ai-game already proved                                                                                                                                                                                                                                                          |                                                                                                                                                                                           |
| [T8](#t7-t8-and-t9-and-what-to-take-from-ai-game)                                                        | fifteen   | The composer still reads as a box dropped into the panel.                                                                                                                                                                                                        | Borderless, and part of the panel                                                                                                                                                                                                                                                                                             |                                                                                                                                                                                           |
| [T9](#t7-t8-and-t9-and-what-to-take-from-ai-game)                                                        | fifteen   | The question, the answer and the sources are three sizes of the same grey.                                                                                                                                                                                       | The shape ai-game proved: the question as a heading, the answer as prose, the sources as a footer                                                                                                                                                                                                                             |                                                                                                                                                                                           |
| [T10](#t10-repeals-keep-is-the-only-write-and-says-what-that-costs)                                      | fifteen   | Keep is a card with two buttons and a paragraph, on every turn.                                                                                                                                                                                                  | Every turn is kept, and the card goes. One icon button opens a turn on the Ask page                                                                                                                                                                                                                                           |                                                                                                                                                                                           |
| [T11](#t11-and-a-floating-panels-real-cost)                                                              | fifteen   | The dock covers content on the edit page.                                                                                                                                                                                                                        | It never covers content anywhere. The shell reserves its height                                                                                                                                                                                                                                                               |                                                                                                                                                                                           |
| [T12](#t12-and-verifying-the-thing-we-claim)                                                             | fifteen   | Is it actually a conversation, and can it answer about the world rather than an entry?                                                                                                                                                                           | Both, verified rather than assumed                                                                                                                                                                                                                                                                                            |                                                                                                                                                                                           |
| [U1](#u1-and-what-a-catalogue-page-is-for)                                                               | sixteen   | The relation catalogue page is unwatchable.                                                                                                                                                                                                                      | A page with a shape, inside the settings shell, with the ten shipped labels readable and the GM's own types the subject                                                                                                                                                                                                       |                                                                                                                                                                                           |
| [U2](#u2-and-the-pattern-that-already-worked)                                                            | sixteen   | The Loremaster's voice is a textarea, next to a style catalogue with pictures.                                                                                                                                                                                   | Narration presets on the image styles' own pattern, plus a custom voice                                                                                                                                                                                                                                                       |                                                                                                                                                                                           |
| [U3](#u3-and-a-default-that-was-arithmetic-rather-than-taste)                                            | sixteen   | A new universe caps propagation at 25.                                                                                                                                                                                                                           | No limit by default. A world that already chose a number keeps it                                                                                                                                                                                                                                                             |                                                                                                                                                                                           |
| [U4](#u4-u5-u6-u7-u8-u9-eight-defects-and-four-of-them-are-mine)                                         | sixteen   | The view control sits under the title's icon buttons, and its sentence is printed twice.                                                                                                                                                                         | Same row as the icon buttons, and the sentence is said once                                                                                                                                                                                                                                                                   |                                                                                                                                                                                           |
| [U5](#u4-u5-u6-u7-u8-u9-eight-defects-and-four-of-them-are-mine)                                         | sixteen   | The aside's entry links do not preview, and it has its own scrollbar.                                                                                                                                                                                            | They preview, and the page keeps the only scrollbar                                                                                                                                                                                                                                                                           |                                                                                                                                                                                           |
| [U6](#u4-u5-u6-u7-u8-u9-eight-defects-and-four-of-them-are-mine)                                         | sixteen   | A cover can be set from the gallery and never changed from where it is shown.                                                                                                                                                                                    | Changed where it is shown                                                                                                                                                                                                                                                                                                     |                                                                                                                                                                                           |
| [U7](#u4-u5-u6-u7-u8-u9-eight-defects-and-four-of-them-are-mine)                                         | sixteen   | The history is a list of rows nobody can read, and a settled proposal is unreachable.                                                                                                                                                                            | A readable list, and each revision links to the proposal behind it                                                                                                                                                                                                                                                            |                                                                                                                                                                                           |
| [U8](#u4-u5-u6-u7-u8-u9-eight-defects-and-four-of-them-are-mine)                                         | sixteen   | The editor shows a view control while you are writing.                                                                                                                                                                                                           | Only in preview                                                                                                                                                                                                                                                                                                               |                                                                                                                                                                                           |
| [U9](#u4-u5-u6-u7-u8-u9-eight-defects-and-four-of-them-are-mine)                                         | sixteen   | The evidence popover is violet and its trigger says "Prova".                                                                                                                                                                                                     | No hue, and a trigger that says what it opens                                                                                                                                                                                                                                                                                 |                                                                                                                                                                                           |
| [U10](#u10-and-taking-the-hue-out-rather-than-moving-it-again)                                           | sixteen   | The copilot's hue keeps turning up where it does not belong.                                                                                                                                                                                                     | The tokens are deleted. C1's mark keeps its dashed underline and its marker, hue-less (see RD3, round twenty-two)                                                                                                                                                                                                             | unaccepted AI text is marked by shape, never by hue                                                                                                                                       |
| [U11](#u11-and-the-page-the-dock-has-outgrown)                                                           | sixteen   | The Ask page is a question box with one answer under it.                                                                                                                                                                                                         | A conversation, the shape ai-game's loremaster page proved                                                                                                                                                                                                                                                                    |                                                                                                                                                                                           |
| [U12](#u12-and-a-search-box-with-three-controls)                                                         | sixteen   | The entries search needs Enter, and offers three controls for two jobs.                                                                                                                                                                                          | Filters as you type, with one clear                                                                                                                                                                                                                                                                                           |                                                                                                                                                                                           |
| [V1](#v1-and-what-a-page-is-allowed-to-decide-for-itself)                                                | seventeen | The title of a page lands in seven vertical and six horizontal positions. What holds a page?                                                                                                                                                                     | B, one header band and three declared widths. Every route opens with the same band; the body declares reading, working or wide                                                                                                                                                                                                | a page width outside the three declared values (reading, working, wide) is a violated rule                                                                                                |
| [V2](#v2-and-why-the-flagship-surface-gets-the-biggest-change-in-this-round)                             | seventeen | The proposal inbox is three rows saying almost nothing.                                                                                                                                                                                                          | A, the inbox is the queue. Every waiting proposal, its diff, accept in place                                                                                                                                                                                                                                                  |                                                                                                                                                                                           |
| [V3](#v3-and-the-floor-under-everything-else)                                                            | seventeen | Sixty-six arbitrary font sizes, no type or elevation tokens, Tailwind's grey shadows on warm paper.                                                                                                                                                              | B, one step up and flat. Every size up a notch, a 12px floor, cards become hairline-ruled rows (see RD2, round twenty-two)                                                                                                                                                                                                    | a size outside the five role tokens is a design question, not a CSS one                                                                                                                   |
| [V6](#v6-and-a-mark-that-says-the-opposite-of-what-is-true)                                              | seventeen | The GM's own accepted canon wears C1's "written by the AI, not accepted" mark.                                                                                                                                                                                   | A, a change bar in the margin. The mark goes back to being only for AI text                                                                                                                                                                                                                                                   |                                                                                                                                                                                           |
| [V7](#v7-and-a-wiki-that-says-something-false)                                                           | seventeen | The players' index publishes the name of every entry, revealed or not.                                                                                                                                                                                           | A, only what was revealed                                                                                                                                                                                                                                                                                                     |                                                                                                                                                                                           |
| [V9](#v9-and-going-one-step-further-than-i-recommended)                                                  | seventeen | The motion system exists and almost nothing uses it.                                                                                                                                                                                                             | C, the widest of the three: state changes, list arrival, navigation, and micro-interactions on controls                                                                                                                                                                                                                       |                                                                                                                                                                                           |
| [V10](#v10-and-shipping-the-face-we-chose)                                                               | seventeen | The reading room's serif is never downloaded, so it is a different face on every platform.                                                                                                                                                                       | C, Literata, shipped with the app (see RD2, round twenty-two)                                                                                                                                                                                                                                                                 |                                                                                                                                                                                           |
| [V11](#v11-and-the-cheapest-thing-in-this-round)                                                         | seventeen | No click that reloads from the server gives any signal.                                                                                                                                                                                                          | C, a progress bar plus a pending state on every form                                                                                                                                                                                                                                                                          |                                                                                                                                                                                           |
| [W1](#w1-and-the-finding-that-decided-it)                                                                | eighteen  | Table mode is unusable. What is on the screen while people are at the table?                                                                                                                                                                                     | A, the board. One screen: the place and its brief, the people present each with theirs, a persistent action bar. Nothing hidden behind a name                                                                                                                                                                                 |                                                                                                                                                                                           |
| [W2](#w2-and-the-data-that-was-being-thrown-away)                                                        | eighteen  | The players' wiki is an alphabetical list of three names. What does a player read?                                                                                                                                                                               | A, the campaign diary. The index is the sessions, newest first, each carrying the GM's own prose and what the party learned that night                                                                                                                                                                                        |                                                                                                                                                                                           |
| [W3](#w3-reverses-u11-three-days-after-it-was-taken-and-here-is-what-that-costs)                         | eighteen  | The Ask page and the dock are the same surface twice. Which one is which?                                                                                                                                                                                        | B, the notebook. The dock is where you ask; the page becomes the searchable record of what you asked and what it answered. U11 is reversed                                                                                                                                                                                    |                                                                                                                                                                                           |
| [X1](#x1-amends-v1-and-makes-one-number-zero-instead-of-smaller)                                         | twenty    | The band is flush against main's gutter and the body centres inside it, so a page title and the first line of its prose disagree by up to 336px. Does the band take the body's width, does the body go flush left, or is the band a full-width frame on purpose? | A, the band takes the body's width. It is a header over the column, not a full-width frame; the paper still spans the shell. V1 is amended                                                                                                                                                                                    | a page declares its width once, on `Page`; a route that spells a container width itself, or draws the band on its own, is a violated rule                                                 |

---

# Canonry UX decisions

The record of what was decided, when, and what each answer costs the issues that
depend on it. Through round eighteen, `docs/ux/index.html` was the audit and the
register, one artifact per question with the options drawn; that page and the 59
artifacts it indexed are gone as of 2026-08-23, and the surface inventory and review
rubric it also carried now live in `docs/ux/SURFACES.md` and `docs/ux/RUBRIC.md`. This
file is the answer set in prose, so it can be read in a diff and quoted in an issue.

## Decisions that changed the spec

**Guardrail 1's wording, tightened 2026-08-13.** G6 found that SPEC 3 could be read
as permitting a bulk accept, and D3's own mock had read it that way and grown an
"Accept all 19" button. Section 3 now names exactly one exception, a field a re-import
writes because the source changed and the user never touched it, on the grounds that
the merge engine and not a model made that write. Everything else a model produces
waits for a human, however it is grouped on screen. `AGENTS.md` carries the same
wording in short form. G6 itself was answered as informational, no accept (see its row below).

**Rounds one to ten, 70 answers.** Round one, 38, and round two, the 11
questions those answers opened, were both taken on 2026-08-13; round three's 2 on 2026-08-14;
round four's 10 and round five's 1, both on 2026-08-15; round six's 1 and round seven's 1 on
2026-08-16; round eight's 1 and round nine's 1, both on 2026-08-19. Rounds one to three answered
questions asked before there was code. Round four came out of the shipped UI and is recorded
further down in this file, with its audit in `product-pass.html`, gone from the tree as of 2026-08-23 and readable in git history at `c84c8f8`. Rounds
five to nine have no separate audit artifact: each is one question forced by something the
shipped product already did, not a page of drawn options, and all five are recorded at the
bottom of this file. Round ten is four questions with drawn options, O1 to O4, answered 2026-08-19 and recorded
in its own section further down. Later rounds are recorded after it.

To change a decision: edit this file's row and its prose section, and say so on the
issues it blocks. There is no `UX_REGISTER` to keep in step with it any more and no
artifact to hold a rejected option's own section; that reasoning lives in the prose
below, which is what stops a rejected option being reopened in six months.

## Round one

### Foundations

| Id  | Decision                    | Chosen                                                                                                                                                                                  |
| --- | --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A1  | Visual language and density | **B, reading room.** Warm paper, serif for canon prose and entry titles, burnt umber accent, a hue reserved for the copilot. Amended round eleven: that hue is no longer violet, see P1 |
| A2  | Information architecture    | **A, fixed sidebar** with the universe switcher on top, capped at seven items, the palette as overflow                                                                                  |
| A3  | Palette and keyboard        | **C, one box** that routes a typed question to Ask instead of answering inline. Amended: the shortcuts have to be cross platform                                                        |

### Canon

| Id  | Decision                | Chosen                                                                                                                                                                                                                                    |
| --- | ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| B1  | Entry page anatomy      | **C, document plus a switching right column**: relations, facts, images, history                                                                                                                                                          |
| B2  | Editor and mentions     | **C, markdown with live decorations.** Amended: a graphical menu for anyone who does not want to type markdown; round twelve's Q4 makes that menu icon buttons with a tooltip each, and adds a preview, since decoration is not a preview |
| B3  | Relations and inference | **A, in the margin**, with one-click confirm and retype                                                                                                                                                                                   |
| B4  | Facts and provenance    | **B, on demand.** Facts closed by default, a permanent non-violet human against ai-accepted badge in history                                                                                                                              |
| B5  | Works and scenes        | **A, tree beside a scene editor**, with the affected-scene signal read only                                                                                                                                                               |

### The copilot loop

| Id  | Decision          | Chosen                                                                                                                                                                                                                                                                                                                                                                     |
| --- | ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| C1  | AI text marking   | **B, underline and margin marker.** Unaccepted wording never enters the entry's own reading flow. The mechanism is unamended; only its hue moved, see P1                                                                                                                                                                                                                   |
| C2  | Proposal routing  | **A, an inbox**, with a quiet arrival signal and never a modal                                                                                                                                                                                                                                                                                                             |
| C3  | The plan          | **A, flat checklist** ordered by relevance, entries droppable before any diff is written                                                                                                                                                                                                                                                                                   |
| C4  | Diff layout       | **C, in place**, and the toggle is repealed by round twelve's Q1: every changed part shows at once with its context. Amended round eleven: the diff has its own colour, distinct from C1's marking, see P3                                                                                                                                                                 |
| C5  | Evidence          | **B, popover on the changed text**, forced open where nothing but weak evidence backs the candidate. Amended (#270): weak means embedding similarity, or the GM's own request for a proposal made from Ask, and the popover names which of the two, because a header that read only "embedding similarity" over a quote of the GM's own request would be its own small lie |
| C6  | Accept and reject | **B, keyboard queue**, `j k a r u`, buttons always visible                                                                                                                                                                                                                                                                                                                 |
| C7  | Reject reasons    | **A, chips with a free text escape**                                                                                                                                                                                                                                                                                                                                       |
| C8  | Ask mode          | **B, command palette.** Amended: the palette launches the flow, an answer can move into a dedicated page, a source click goes to that entry                                                                                                                                                                                                                                |
| C9  | Audit flags       | **B, a badge on the entry**, reading the same flag list an aside section shows                                                                                                                                                                                                                                                                                             |
| C10 | AI off            | **B, per universe**                                                                                                                                                                                                                                                                                                                                                        |

### Import and onboarding

| Id  | Decision              | Chosen                                                                                      |
| --- | --------------------- | ------------------------------------------------------------------------------------------- |
| D1  | Source selection      | **C, detect then confirm**                                                                  |
| D2  | Estimate and run      | **B, live feed of proposals**, so review starts before the import ends                      |
| D3  | The dry run           | **A, four bucket cards.** Conflicts never get a bulk control                                |
| D4  | Import review         | **B, one queue** in C6's vocabulary, with type filters                                      |
| D5  | Field conflicts       | **A, two columns**: keep mine, take theirs, keep both, edit now                             |
| D6  | The matching question | **B, collected** and asked as one batch before the dry run, with no similarity number shown |
| D7  | Onboarding            | **A, import first**, with the pre-indexed universe path as the fallback                     |

### Table and players

| Id  | Decision      | Chosen                                                                       |
| --- | ------------- | ---------------------------------------------------------------------------- |
| E1  | Table mode    | **B, a mode the whole app switches into**                                    |
| E2  | Lane latency  | **A, progressive arrival with a quiet marker.** No spinner, no promised time |
| E3  | Quick actions | **C, two-tier dock**                                                         |
| E4  | Phone         | **A, bottom tabs**                                                           |
| E5  | Reveal        | **C, session log confirmed after the table breaks**                          |
| E6  | Secrets       | **A, inline block typed in place**, with a preview toggle                    |
| E7  | Players wiki  | **C, undiscovered shown as a gap page**                                      |

### Media, money and meta

| Id  | Decision         | Chosen                                                                                  |
| --- | ---------------- | --------------------------------------------------------------------------------------- |
| F1  | Image generation | **C, one action** that always confirms the spend                                        |
| F2  | Quota and cost   | **A, a meter in the shell**, carrying the included quota and the warm budget separately |
| F3  | Privacy and keys | **C, contextual**, at the moment content leaves, linking to a settings panel            |
| F4  | Export           | **A, flat zip in Settings, unadvertised**                                               |
| F5  | Metrics          | **B, an admin surface** inside the product, per playbook rather than aggregate          |
| F6  | Landing          | **C, the demo as the hero**, no copy above it                                           |

## The three amendments

**A3, cross-platform shortcuts.** The single palette box stands, and the shortcut
vocabulary has to work on macOS, Windows and Linux rather than being invented per
component. The modifier map, whether bare keys are allowed inside review surfaces
(C6 uses `j k a r u`), and what happens on a layout where `[` and `/` need AltGr,
are G3.

**B2, a graphical menu next to the markdown.** Markdown stays the stored form, which
is what keeps F4's export lossless, and a graphical menu covers everyone who does
not want to type it. Not a beginner's crutch: on an Italian keyboard `[` needs
AltGr, so the `[[` mention trigger is awkward for the person who owns this product.
The menu's shape is G4.

**C8, the palette launches Ask.** Three parts: the palette starts the flow, an
answer can be moved into a dedicated page, and clicking a source goes to that entry.
What the page is for, and whether following a source abandons the answer you are
reading, is G5.

## Where the decision went against the artifact's recommendation

**A1: B rather than A.** This is the consequential one, because it repaints
everything. The reading room is the only one of the three options that shipped no
dark theme and no density suited to review queues, and the copilot's surfaces are
all queues and diffs. Both halves come back as decisions rather than assumptions:
the dark palette is G1, the serif boundary on dense surfaces is G2. The shared
stylesheet has already been cascaded, so every mock in the set now renders in the
reading room and the mocks in A1 keep their comparison by scoping the other two
skins locally.

**F4: A rather than C.** Flat zip, in Settings, unadvertised. That settles the shape
of export and leaves its purpose unserved: SPEC 13 ships markdown export on day one
to answer the lock-in objection Realm Works burned into this community, and a feature
nobody is told about answers nobody. G10 asks where, if anywhere, that gets said out
loud.

## Round two, decided 2026-08-13

| Id  | Question                                                      | Chosen                                                                                                                                             |
| --- | ------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| G1  | Does table mode go dark, or does the reading room stay light? | **B, dark as a whole-app preference.** A setting for the entire product, prep included, and table mode inherits whatever the preference already is |
| G2  | Where does serif stop?                                        | **C, serif everywhere**, down to the number columns, with no boundary rule to argue about                                                          |
| G3  | Which keys, on three platforms?                               | **B, bare keys inside a focused review surface** (`j k a r u`), modifiers everywhere else                                                          |
| G4  | Which shape does the formatting menu take?                    | **A, an always-visible toolbar**, which depends on no trigger character                                                                            |
| G5  | What is the Ask page, and what does a source click do?        | **A, expand in place, amended**: a source click opens a side panel holding that entry, no preview and no navigation                                |
| G6  | Do the 19 unchanged-field updates need an accept?             | **A, informational, no accept.** Already in the spec: guardrail 1 names this as its one exception                                                  |
| G7  | What do players see before the log is confirmed?              | **C, live for what the GM taps**, the log for everything else                                                                                      |
| G8  | Do proposals arrive during play?                              | **B, propagation keeps running**, the inbox stays silent in table mode, the count rides on the way out                                             |
| G9  | What does off cover?                                          | **A, generation stops, retrieval keeps reading.** Semantic search, mention suggestions and a derived universe's base-corpus read all continue      |
| G10 | Where is the lock-in answer said?                             | **A, one sentence below the landing demo**, plus a docs page                                                                                       |
| G11 | How often does the product ask before spending?               | **A, confirm every paid action**                                                                                                                   |

### The amendment

**G5.** Expand in place stands: "expand this answer" grows the streamed answer onto its
own route and nothing is saved. What changed is the source click. No popover preview,
no navigation away: it opens a side panel holding that entry with the answer still
readable beside it, which is A for the page and C for the click. #53 therefore needs a
two-pane answer route, and #60's source card needs a panel target rather than a link.

### Where round two went against the recommendation

**G1: B rather than A.** Dark is not a table-mode skin, it is half the design system.
Every surface now has to be checked in both palettes rather than only the ones a GM
sees at a table, C1's marking and C4's diff colours included, and the preference needs
a home in Settings. Table mode stops implying a repaint at all.

**G2: C rather than A.** No boundary rule survives, which removes a whole class of
per-component argument and buys one real obligation: serif figures are proportional, so
numeric columns need tabular figures or they will not align, and identifiers, hashes
and code keep the mono face. Both belong to #104's token work.

**G9: A rather than B.** Reading is most of what makes this a good wiki, so keeping
retrieval alive with the AI off is defensible. It carries two costs the artifact itself
named: the meter keeps moving for a universe whose badge says off, and that universe's
content still leaves for an embedding provider. That makes the switch's name and the
sentence beside it load-bearing, which is the whole of round three.

## Round three, decided 2026-08-14

| Id  | Question                                                                                      | Chosen                                                                                                              |
| --- | --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| H1  | What the switch is called when off still spends, and whether reading counts against the quota | **B's half, with a mechanism neither option had: reading is free, and every price lives in a table an admin edits** |
| H2  | The mark, the favicon, and what the brand may spend                                           | **C, the tie: two entries and the link between them, drawn so the link is also the C**                              |

H1 was answered by removing the problem rather than by wording around it, and the
answer is larger than the question:

- **Reading is free.** Embeddings, semantic search, mention suggestions and the
  retrieval behind an Ask never draw on the user's quota. Charging for retrieval would
  make searching your own canon feel expensive, and retrieval is what makes this a wiki
  rather than a folder. G9's one real cost, a meter that kept moving for a universe
  whose badge said off, is therefore gone rather than accepted.
- **Generation is charged**: drafted entries, propagation plans and diffs, Ask answers,
  images, ambient layers, warm drafts, and an import's extraction per document.
- **The switch is named for what it stops.** Writing, not "AI", because with reading
  still running the word "off" was overclaiming. Guardrail 4 in `SPEC.md` now says this
  in the spec rather than only in a settings string.
- **Every price lives in `operation_price`**, one row per operation, editable from an
  admin panel, in effect without a deploy. A price of zero is how an operation becomes
  free, and an operation nobody has priced fails loudly rather than silently charging
  nothing. The pattern is ai-game's `credit_costs`, minus four of its choices: integer
  prices, a missing price returning null, no audit trail on a change, and a cache long
  enough that an admin edit looks broken.
- **Free to the user is not free to us.** A zero-credit call still records its tokens
  and its euro cost, because the margin question is answered from those rows and
  nowhere else.

In the spec at guardrail 4 and section 15, and built as issue #113.

## What these answers unblock

Every surface in the inventory has its gate answered, and no decision is open. #107's
switch has both its scope (per universe) and its meaning (stops generation), #88's
meter counts what the price table says, and the admin surface F5 chose now has its
first room.

Ready to start, with the decisions that govern them: #104 app shell (A1, A2, G1, G2,
G3), #105 entry and editor (B1, B2, G4), #106 AI marking (C1, in both palettes now),
#16 relations (B3), #17 and #18 facts and revisions (B4), #47, #50, #51 the proposal
model, plan and diff (C2, C3, C4, C5, C6, G3), #53 and #60 Ask (C8, G5), #55 audit
flags (C9), #107 the switch (C10, G9, wording from H1), the import surfaces #26, #27,
#30, #36, #37, #41 to #44 (D1, D2, D3, D5, D6, G6), #42 review (D4, C6), #108
onboarding (D7), #72 to #81 table mode (E1 to E4, G1, G8), #82 to #85 reveals, secrets
and the players wiki (E5, E6, E7, G7), #66, #71, #65 media (F1, G11), #88, #89 quota
(F2, G11), #90, #109 privacy (F3), #21 export (F4, G10), #100 to #103 metrics (F5),
and #3, #4 the landing page (F6, G10).

H2 was decided once both properties were public and wearing the browser's default
document icon, which is the moment a mark stops being decoration:

- **The mark is the product, not a metaphor.** Two entries and the tie between them:
  change one and it touches the other, which is the one thing Canonry does that nothing
  else does. It happens to read as a C, which is why the wordmark can sit beside it
  without the two fighting.
- **Two options were rejected for reasons worth keeping.** A seal with a C in it renders
  as the copyright glyph, and no stroke weight argues a reader out of that; underneath
  that it also claims an authority guardrail 7 forbids. A check in a frame was drawn
  precisely so nobody proposes it later: a check means verified, and this product says
  what does not add up rather than certifying that anything adds up.
- **The brand spends the accent and nothing else.** C1 reserves the copilot's own hue for the
  copilot (violet when this was written, mulberry since round eleven's P1), so the mark never
  borrows it: a logo in the copilot's hue makes every marked proposal mean slightly less.
  Burnt umber on paper, amber on ink, and the favicon carries a
  `prefers-color-scheme` block so one file serves both tab strips.
- **The wordmark is the product's own serif.** G2 allowed no exceptions and a logo is not
  one, which also retires the landing header's uppercase-with-tracking treatment.
- **The favicon is an SVG first**, with a generated ICO and PNG set beside it for the
  browsers and platforms that still ask. Every raster was rendered from that one file
  rather than redrawn, so there is exactly one place the geometry lives.

## Round four, decided 2026-08-15

The first three rounds answered questions asked before there was any code. Round four is
the other direction: I signed into the deployed preview as a new user, could not create a
universe, and audited every route to find out why. That audit is
`docs/ux/product-pass.html`, deleted 2026-08-23 and readable in git history at `c84c8f8`, which was not a decision artifact but a
pass over the shipped UI, one section per surface, each with what ships today drawn
faithfully, its flaws with file and line, two or three options as working mock UI and a
recommendation.

**One diagnosis produced most of the ten.** The app shell exists only inside a universe:
`Sidebar.svelte` is mounted by `routes/u/[universe]/+layout.svelte` and nothing else, so
`/`, the auth pages, onboarding, `/u/new`, the five settings leaves, docs and privacy all
render as a bare column under a forty pixel bar. Eight routes have the frame and eighteen
do not, and the eighteen are every screen a new account meets before it has a universe.

| Id  | Question                                                                                | Chosen                                                                                                                                                                                                                                                                                                              |
| --- | --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| I1  | What the app serves at `/` to somebody signed out, now that the landing lives elsewhere | **B, a door page**: the spec's own sentence, sign in and create an account, and the links a visitor is owed                                                                                                                                                                                                         |
| I2  | Sign in and sign up                                                                     | **C for sign-in, B for sign-up**: one layout, the title page, with an optional right pane carrying the argument where somebody is deciding. The pane is drawn static, with no accept control of its own: the door stays quiet, and the argument belongs to the screen where a decision is actually being made       |
| I3  | The home page, signed in                                                                | **B, the shell reaches outside a universe**, with C's redirect as the zero-universe behaviour                                                                                                                                                                                                                       |
| I4  | Creating a universe                                                                     | **B, one creation surface**: `/onboarding` absorbs `/u/new` and offers three starts                                                                                                                                                                                                                                 |
| I5  | Where the language switch lives                                                         | **B, a row in the account menu**, endonyms, with the settings page behind it. Not flags: an entry's own canon language is a separate per-entry claim, so a flag in the chrome would read as "translate this page", which guardrail 1 forbids. If the top bar ever wants the control, it carries the endonym as text |
| I6  | The account, and five settings pages with no home                                       | **B, an account menu in the shell plus one two-pane settings page**, with a real Account pane                                                                                                                                                                                                                       |
| I7  | The universe home, and the entry browser that was never built                           | **C, one page two modes**: the browser, with a collapsible overview strip above it. **Superseded by O1 on 2026-08-19**: two surfaces, a home at `/w/<slug>` and the browser at `/w/<slug>/entries`                                                                                                                  |
| I8  | Nine empty states, nine hand-written sentences                                          | **A, one component, three variants**: cold start carries a primary action, a settled state stays a plain sentence that never grows a button inviting work, and a derived absence explains what it is waiting on                                                                                                     |
| I9  | Who owns the controls                                                                   | **C, shadcn-svelte as the control layer**, with components of our own only where it has no answer                                                                                                                                                                                                                   |
| I10 | The phone                                                                               | **B, one responsive shell**, E4's bottom tabs generalised past table mode                                                                                                                                                                                                                                           |

**I7 no longer holds.** It is the only answer in round four that the shipped version of itself
argued out of: one page in two modes was more than the zero the product had, and having used it,
the strip is too small to be a home and the list is too plain to be a browser. O1 in round ten
replaces it with two surfaces. The rest of round four stands as taken.

### Where round four went against the recommendation

**I1: B rather than A.** The landing page is not missing. It ships from `canonry-landing`
at `canonry.io`, in English and Italian, with F6's demo as the hero and G10's export
sentence under it, so I recommended the app redirect a signed-out visitor straight to
sign-in and keep exactly one copy of the pitch. B keeps a door page instead, which is
friendlier to a bookmarked app domain and accepts the cost A avoided: two copies of the
argument in two repositories, and the app's copy is the one nobody will remember to
update. That makes the door's sentence a guardrail 7 surface in this repository too, not
only in the landing one.

**I9: C rather than B.** I recommended extracting six components of our own and reserving
shadcn-svelte for the three primitives that are genuinely hard. C takes shadcn for
everything, and the argument that wins is the one its own costs understated: the six B
would extract are the easy six, and the hard three are exactly what B leaves hand-rolled.
Four consequences, checked against shadcn-svelte 1.5.0 rather than assumed, and none of
them optional:

- **It expects its own token vocabulary.** `--background`, `--foreground`, `--primary`,
  `--muted`, `--border`, `--input`, `--ring`, `--radius` and the rest, declared through a
  Tailwind 4 `@theme inline` block. The reading room's names are `--color-paper`,
  `--color-ink`, `--color-line` and so on, so the first task is one mapping block in
  `routes/layout.css` from our names into theirs. One place, or every component gets
  restyled on arrival and A1 dies by a thousand paste operations.
- **Its dark variant is a class, ours is an attribute.** It ships
  `@custom-variant dark (&:is(.dark *))` and this app themes on `[data-theme='dark']`
  (G1, set server side in `hooks.server.ts` so there is no flash). Redefine the custom
  variant against the attribute; do not add a second dark mechanism.
- **The CLI copies source, it does not add a runtime dependency.** Components land in
  `$lib/components/ui`, which is what makes restyling them into the reading room ours to
  do and ours to keep. What it does add is `bits-ui`, `clsx`, `tailwind-merge`,
  `tailwind-variants` and an icon set, all MIT, so nothing here conflicts with AGPL
  distribution.
- **An icon set arrives as a dependency and is a design decision.** The product has no
  icon language today, only the mark and a few glyphs. Either Lucide becomes that language
  deliberately, in both palettes, or every component that reaches for an icon gets it
  replaced as it lands. G2's serif is safe by accident here, since `--font-sans` is the
  same lever in both systems and already points at the serif stack.

### What round four costs the shell

I3 and I6 together are the structural piece: A2's sidebar stops being a universe frame and
becomes the product's frame, with an account-level mode when no universe is selected and a
footer carrying the user, the theme, the language and F2's meter. A2 itself is not amended,
its seven items still describe a universe, but the answer to "what holds the nav" is now
"the whole product" rather than "a universe". I5, I6 and half of I1 all resolve into that
one piece of work, and I10's responsive pass is the same shell seen at 390px, so it wants
to land with it rather than after it.

Two findings in the pass need no decision and are defects: the home page renders "Sign in"
twice (`routes/+page.svelte:23-26` against `i18n/en.ts:955`), and "Match system" renders the
light palette on a dark machine because the dark tokens are bound to `[data-theme='dark']`
with no `prefers-color-scheme` block behind them, which `lib/theme.ts` documents rather than
fixes.

### The board these answers land on

It was empty. Every issue that built a surface named in the pass is closed, #104 the app
shell, #86 auth, #108 onboarding, #107 the writing switch, #88 and #89 the quota, so the
board said Done for a shell that does not exist outside a universe. Round four is therefore
filed as new work under a new epic, [#135](https://github.com/fiorelorenzo/canonry/issues/135),
rather than as reopened tickets:

| Issue | What                                                             | Decision             |
| ----- | ---------------------------------------------------------------- | -------------------- |
| #136  | The home page renders "Sign in" twice                            | defect, no decision  |
| #137  | "Match system" renders light on a dark machine                   | defect, G1           |
| #138  | A door at the app root                                           | I1                   |
| #139  | The auth pages as a title page, with the argument beside sign-up | I2                   |
| #140  | A new account lands on onboarding instead of an empty page       | I3, the interim half |
| #141  | The shell reaches outside a universe                             | I3                   |
| #142  | One creation surface for a new universe                          | I4                   |
| #143  | An account menu and one settings page with a sub-nav             | I6                   |
| #144  | The language control in the account menu                         | I5                   |
| #145  | The entry browser, with the overview strip above it              | I7                   |
| #146  | One empty state component, three variants                        | I8                   |
| #147  | shadcn-svelte as the control layer                               | I9                   |
| #148  | One responsive shell, phone included                             | I10                  |
| #149  | The command palette                                              | A3, G3               |
| #150  | The quota meter in the shell                                     | F2                   |

The last two are not round four answers. They are decided-but-unbuilt work the pass found
while looking for something else, and #149 is worth recording on its own: **the command
palette has never had an issue at all.** A3 and G3 answered it, `lib/keys.ts` carries the
whole cross-platform shortcut vocabulary including mod+K, nothing listens for it, and #75,
which this file's own register names against A3, closed having shipped table mode's instant
search instead.

### Built, 2026-08-15

All fifteen landed the same day the answers were taken, in `1e7b2d8`, and are closed. The
shell is the change everything else hangs off: `AppShell.svelte` is mounted by the root
layout and switches `Sidebar.svelte` between a universe mode and an account mode on whether
`page.data.current` is present, so nothing in the product renders without a frame any more
and `AuthStatus.svelte` is gone.

Four things surfaced while building and were filed rather than folded in, because each is a
decision rather than a task:

- **[#151](https://github.com/fiorelorenzo/canonry/issues/151), password recovery.** There is
  no mail transport anywhere in the app, so I2 shipped without the "Forgotten password?" link
  the artifact drew rather than with a link that goes nowhere. The transport wants choosing
  for email verification and universe invitations at the same time.
- **[#154](https://github.com/fiorelorenzo/canonry/issues/154), account deletion.** I6's
  Account pane ships name, email, password and sign out everywhere; deletion is a sentence
  saying it is not enabled. `universe.owner_user_id` cascades, so deleting an account destroys
  every universe under it, and doing that irreversibly with no confirmation channel is not a
  thing to enable quietly.
- **[#155](https://github.com/fiorelorenzo/canonry/issues/155), the control layer's gaps.** No
  select, and three badge meanings the variant set does not carry, so a handful of call sites
  stayed hand-written after I9's migration.
- **[#153](https://github.com/fiorelorenzo/canonry/issues/153), `/u/<slug>` is ambiguous.** Not
  a round four surface at all: slug uniqueness is per owner by schema, and
  `universeAccessBySlug` resolves a slug with no owner filter and no ordering, so the same URL
  can resolve to a different universe between two requests. It cost an hour of phantom 404s
  during this work before anybody realised the bug was not in the new code.

## Round five, decided 2026-08-15

Round four filed #153 as a defect, not a decision: slug uniqueness was scoped per owner by
schema, `universeAccessBySlug` resolved a slug with no owner filter and no ordering, and the
same URL could resolve to a different universe between two requests. Answering it turned out
to require answering a question round four never asked.

| Id  | Question                                                                 | Chosen                                                                         |
| --- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------ |
| J1  | What the top-level URL segments mean, now that user profiles are certain | **`/u/<handle>` a person, `/w/<slug>` a world, `/p/<slug>` the players' wiki** |

**Answered by a fourth way, not by picking among three.** #153 was framed as a scoping
question: global uniqueness, or resolution scoped to the viewer, my own preference going in.
J1 answers neither by changing what the segment means instead. `/u/` reads as a person
everywhere else on the internet, and this product only had it pointing at a universe because
profiles were hypothetical when A2 named the sidebar's switcher. They are not hypothetical
any more, filed as #158, so the segment goes to the thing it already reads as, and the whole
GM-side app moves to `/w/<slug>`, filed as #157, under epic #156.

**What that forces.** A world's URL still carries no owner: `/w/<slug>` is exactly as
ambiguous as `/u/<slug>` was unless world slugs become globally unique, so the move does not
dodge #153, it answers it. The argument that settles it, over my own preferred scoped
resolution, is `/p/<slug>`: that is the one link a GM sends to people outside the product, so
a slug cannot mean different things to different readers depending on who is asking. A slug
that resolves per-viewer is not a shareable URL, and `/p/<slug>` is exactly the surface
guardrail 6 governs: nothing unreviewed reaches a stranger there, and an ambiguous slug is
another way for the wrong world's content to reach one. Guardrail 5 makes the same argument
from data transparency's side: a slug is part of a URL somebody may share, so what it resolves to
cannot be a private fact about which account's rows a scan happened to visit first. Two
places in the code already assumed a slug resolves to exactly one universe before any of this
was decided: `PRE_INDEXED_BASE_SLUG` in `lib/server/onboarding.ts` resolves one fixed slug for
the shared catalogue with no owner in the query, and `loadPublicUniverse` in
`lib/server/players.ts` looks a slug up the same unfiltered way `universeAccessBySlug` does.
Filed as #153, the schema change that makes global uniqueness real.

**What it costs, stated plainly.** The first GM to take `valdoria-reach` takes it, globally,
and every GM after them gets a suffix instead of the name they typed. That is not new code:
`createOnboardingUniverse` already retries on a unique violation and appends a number, so the
collision path is exercised today, just against a per-owner index rather than a global one.
The cost is a name somebody wanted, not a broken flow, and it is accepted rather than
engineered around, because a slug that means one thing to one reader and another thing to the
next is the actual bug #153 exists to close.

**What does not change.** The domain word stays universe: `universe.slug`,
`universeAccessBySlug`, `params.universe`, and the `universe` strings in the i18n catalogue.
J1 moves a URL segment, not the model, and #157's route parameter keeps its name, so no
server code changes shape. And no compatibility redirect from `/u/<slug>`: the product is not
launched, canonry.io serves a waiting list, and every link that exists today is ours to
update. A permanent redirect would also collide with `/u/<handle>` the day #158 ships, which
is the whole point of freeing the segment deliberately rather than leaving a trap in it.

## Round six, decided 2026-08-16

| Id  | Question                                                                | Chosen                                                                                                                                                  |
| --- | ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| K1  | Are relation types a fixed catalogue or can the Loremaster invent them? | **Free labels, reconciled**: the model may propose any label, a resolver matches it against what exists, and creating a type is a proposal a GM accepts |

**The product already answered this twice, and differently.** `relation_type` is a table,
not an enum, `label` and `inverse_label` are `text`, unique per universe rather than drawn
from a fixed list (`packages/db/src/schema/relation.ts:9-22`). The import tool agrees: its
relation-propose input takes `label: z.string().min(1).max(200)`
(`packages/import/src/tools.ts:61-74`), and `findOrCreateRelationType` inserts whatever the
model said, once per label per universe, no accept in between
(`packages/db/src/queries/import.ts:728-756`, called from
`packages/import/src/job-runner.ts:675-682`). That is free. Meanwhile the shipped catalogue
is ten labels seeded by migration (`packages/db/migrations/0001_seed_relation_type_catalogue.sql`,
extended by `0029_containment_and_protects_relations.sql`), #173 added an eleventh the same
way, and `RelationsPanel.svelte` renders confirmed relations read-only with no affordance to
see, create or manage a type at all. That is fixed, and invisible on top of it. K1 does not
split the difference. It picks free, and spends the rest of the decision on what makes free
safe to ship.

**Why free wins.** A world's vocabulary belongs to the GM running it, not to a migration
written before any campaign existed. Ten labels cannot say everything a real campaign
already wrote down, and the shortfall is not hypothetical: `session` entities can carry no
relation at all today, because no shipped label admits one on either end, a gap
`0029_containment_and_protects_relations.sql`'s own notes leave open for lack of real usage
to design against rather than close by guessing. A fixed catalogue answers a gap like that
with a migration; free answers it the day a GM's world needs the word.

**Why free needs a reconciliation pass.** Free without reconciliation is not freedom, it is
noise: relation labels feed the propagation evidence and the reject signal
(`packages/copilot/src/propagate.ts:131`, prior rejections read back by their relation
labels), so "employs", "employer of", "works for" and "hires" stored as four separate types
leave the graph worse off than storing one. The resolver (#189) is the reconciliation
mechanism, cheapest check first. Normalised exact match against the universe's own types and
the shipped catalogue: case, whitespace, the obvious morphology. Then a match against a
type's own `inverse_label`, which resolves to that type with the ends swapped rather than
minting a second type. Then semantic match through the embedder, above threshold
`reuse-proposed` and below it `new-proposed`, with no similarity number ever shown to a GM,
the same rule D6 already settled for entity matching. Then, only once a label has resolved
to a type, the allowed-type check against this pair of entities, which comes back
`widen-proposed` rather than a silent write or an outright rejection. That last rung is also
#191's answer: `allowed_from`/`allowed_to` stop being read by nothing but tests and the seed
that fills them, and become one real constraint enforced at the write, on the shipped
catalogue and a universe's own types alike.

**A human sits on the write, because a type is bigger than an edge.** Guardrail 1 already
says nothing a model produces lands without an explicit accept, and a relation type is
content, not configuration, so it counts. `findOrCreateRelationType` writing a type mid-import
is the one place that rule is quietly broken today; #189 replaces it with a resolver that
only ever proposes, and #190 turns `reuse-proposed`, `new-proposed` and `widen-proposed` into
something a GM accepts or rejects, in D4's own review queue rather than a new one. #192 gives
the same accept its other door: a GM reading the catalogue directly can rename, merge or
widen a universe's own types by hand, and the ten shipped labels stay a migration's to edit,
not a settings control's.

**What it costs, stated plainly.** An import can now stop to ask a question a fixed
catalogue never had to: is this word a synonym of something you already have, or a new
relation altogether? That is an interruption free labels alone would not have produced
either, since free-without-reconciliation would have just written the row and said nothing.
It is worth asking only because #190 asks it once per label rather than once per relation,
twelve relations that all wanted "works for" are one question about vocabulary, not twelve,
and because the alternative this decision refuses is worse: a GM's world stuck at ten words
forever, or a product that keeps inventing them with nobody reviewing it, which is the bug
K1 exists to close.

## Round seven, decided 2026-08-16

| Id  | Question                                                                                                                        | Chosen                                                                                                                                                                             |
| --- | ------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L1  | A relation label reads as interface, so a language switch should change it. Which labels, and how, without making anybody wait? | **Identity moves off the label.** A stable `key` carries identity, the ten shipped labels ship in the i18n bundle in every locale, and a universe's own labels display as authored |

K1 made relation types free. L1 answers what happens to them when the interface changes
language, and it starts by noticing that the label was doing three jobs and only one of them
was display.

**Why the naive fix is worse than the bug.** `relation_type.label` was the identity:
`unique (universe_id, label)` in Postgres, the value inside `proposal.evidence` paths
(`packages/copilot/src/candidates.ts`), what `reject-signal.ts` compares to decide a
candidate resembles something the GM already rejected, what `db-graph.ts` builds the
traversal on, and what the model reads in a prompt (`complete.ts`, `diffs.ts`). Translating
the display for the reader would have made all four vary by who was looking, which is
invisible and degrades the copilot's judgement rather than announcing itself. So the label
stopped being identity: a `key` column carries it, hand-picked for the ten shipped types
because they are API surface the day they ship, derived from the authored label for a
universe's own, and untouched by a rename. That last part fixed a bug nobody had filed:
renaming a type used to rewrite its identity and orphan it from its own history.

**Two kinds of type, opposite treatment, and that is the whole design.** The shipped ten are
product vocabulary: nobody wrote them, every world has them, and they belong in the i18n
bundle exactly like entity type names already are. Forty strings, written once by a person.
A universe's own types are the GM's words in the language their world is written in, so they
display as authored in every interface language, because SPEC 17 rule 3 keeps canon in its
own language and guardrail 1 forbids a model rewriting it.

**Nobody waits, because nothing is translated.** The constraint was that a language switch
must not make a GM wait for a translation, and the answer is not a faster translation, it is
no translation: the shipped labels repaint from the bundle with every other string on the
page, and a GM's own labels are already the right words. Where a bilingual GM wants their own
type in a second language, they write it themselves and it is stored, or the copilot proposes
one that waits for an accept like everything else. Nothing is computed in a request path, and
there is no place in the display path where a spinner could appear.

**What it buys beyond the language switch.** An Italian world could not use the shipped
catalogue at all: its first import proposed Italian labels, matched none of ten English
strings, and forked eleven duplicates of the catalogue every other world shares. Matching a
proposed label against every locale's strings fixes that, and it was only possible once the
labels lived somewhere with locales. Cross-language matching does lean on the embedding model
being multilingual, which this one is, and which the measurement behind #168 chose it for.

**What it costs.** Every non-display consumer had to move to the key at once, including 29
evidence rows already written, and the reject signal degrades to no match for a historical
label that maps to nothing rather than being guessed at. And the shipped keys are now frozen:
`located_in` cannot be renamed, only relabelled.

Built as epic #194 with #195, #196, #197 and #198.

## Round eight, decided 2026-08-19

| Id  | Question                                                                                     | Chosen                                                                                                                                                                        |
| --- | -------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| M1  | The product is built and `canonry.io` still says "coming". What is the landing page for now? | **A door, not a waiting list.** The page's job becomes getting a stranger into the product or into a world they can read, and the waiting list stops being the primary action |

**What changed is the product, not the page.** F6 chose the propagation demo as the hero and
G10 put the export sentence under it, and both still hold: nothing above the demo, one place
where the lock-in answer is said out loud. What has moved is everything behind them. When those
were decided there was no product to point at, so a waiting list was the only honest call to
action a page could carry. `app.canonry.io` now serves the whole thing, healthy, on a tagged
release, and a page that collects addresses in front of a working product is not cautious, it is
wrong: it asks people to wait for something they could be using.

**The order matters more than the page, and it is the part I want on the record.** Two things a
stranger needs on the day they can create an account, and neither exists yet: there is no
password recovery, so a forgotten password is a database query, and there is no account
deletion, so somebody who wants to leave cannot. Both were blocked on having no mail transport
at all, which is now bought and verified. So the sign-up call to action does not ship until
those do, and the page's first version can point at something a stranger can already read
without an account rather than at a form. That is available today: a published players' wiki is
a real public surface, and pointing at a real world is a better argument than a demo of one.

**The waiting list becomes a decision of its own rather than a leftover.** It has been
collecting real addresses into `waitlist_signup`, which records an address and a timestamp and
nothing about what the person agreed to. Either it becomes an explicitly named newsletter
opt-in, with the consent recorded at the moment it is given, or it is retired. What it cannot
do is quietly become a marketing list, because the people on it asked to be told when Canonry
launched, and reinterpreting that after the fact is exactly the kind of thing this file exists
to stop. The addresses already there keep the promise they were collected under, and if we want
more than that we ask them once.

**What this costs.** The landing repository and this one now both describe a launched product,
so I1's cost gets worse before it gets better: two copies of the argument in two repositories,
and the app's door page is still the one nobody will remember to update. And a page that
invites people in is a guardrail 7 surface in a way a waiting list never was, because copy that
promises a coherent canon is a defect and it is much easier to write that sentence when you are
selling than when you are explaining.

Tracked as `canonry-landing#9`, with `canonry-landing#8` for the consent record, and gated on
#151 and #154 in this repository.

## Round nine, decided 2026-08-19

| Id  | Question                                                                                                                                                                                                | Chosen                                                                                                                                                                                                        |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| N1  | The propagation cap was a hardcoded ~10 with no arithmetic behind it. Does it become a per-universe setting, and what happens at the edges - no limit, and a GM who already said a plan was "too much"? | **A per-universe setting, 25 by default, with an explicit no-limit option.** Null means no limit, a real value rather than a sentinel, and the reject signal's floor of 3 never applies once the limit is off |

**The old number was a guess, and I could tell because nobody could point at the
arithmetic behind it.** SPEC 5.1 has said "~10 entries per plan" since the first draft,
cited only to the suggestion-fatigue research (`07`), which argues for _some_ ceiling
and says nothing about which one. The right number depends on how connected a world is
and how much a GM wants to review in one sitting, which is what a setting is for rather
than a constant every universe inherits whether it fits or not.

**Nullable, not a sentinel.** `universe.propagation_cap` is a nullable integer: null
means no limit. I considered 0 and a very large number first, and both are worse. 0
collides with "cap the plan at nothing", a state `effectiveCap`'s own floor already
refuses to produce, so 0 could never safely mean two different things at once. A very
large number is a lie the moment somebody reads the column and asks what it means, and
it leaks into `planPropagation`'s `ranked.slice(0, cap)` as a real slice bound that
happens to never bind, rather than no slice at all - a distinction that matters the day
a candidate pool legitimately grows past whatever number was chosen as "basically
infinite". Null costs one extra branch everywhere the cap is read and buys a real value
for "no limit" that means the same thing in the column, in `effectiveCap`, in the
stored plan's own `candidate_cap`, and on screen.

**25, from what a plan actually costs.** `propagate.plan` is 1 credit, `propagate.diff`
is 1 credit per surviving candidate (migration 0004), so a plan is really a statement
about how many diffs the GM is agreeing to pay for if they generate all of them: a cap
of 25 bounds one save's worst case at 26 credits. Against the included tier's 5,000
credits per period (`packages/db/src/queries/subscriptions.ts`), that is 0.52% of a
period for the single largest plan one save could produce - generous enough that a
well-connected entity's real two-hop neighbourhood rarely gets truncated, and still a
real ceiling rather than a number nobody will ever hit. The old 10 bounded the same
worst case at 11 credits, 0.22% of a period: conservative enough that it was never
checked against anything, which is what made it a guess rather than a decision.

**The reject signal's floor stops applying when there is no cap.** `effectiveCap`
tightens the cap by one for each recent "too much", down to a floor of 3, so a plan
gets smaller as a GM says the copilot is too noisy but never disappears entirely. That
floor is a floor on tightening a real cap, not a minimum plan size the product owes
every GM regardless of what they asked for: a GM who explicitly turned the limit off
does not silently get three candidates back because they also rejected a few plans as
"too much" in the past. `effectiveCap(null, ...)` returns null, and `planPropagation`
reads that as no truncation at all, never a fallback number.

**What it costs.** The GM now sees a control that previously was not a control at all,
so a wrong number becomes a support conversation instead of a line in `SPEC.md`
somebody edits. `proposal_plan.candidate_cap` drops its `NOT NULL` for the same reason
`universe.propagation_cap` is nullable: it records the cap that was actually in effect
when a plan was written, and a plan written with no limit has to be able to say so
rather than lying with a number. `PlanChecklist.svelte`'s "3 of 3 kept, cap 10" becomes
"3 of 3 kept, no cap" rather than "cap null" when the setting is off.

Touches #50 and #56, and the migration is `packages/db/migrations/0038_special_enchantress.sql`.

## Round ten, decided 2026-08-19

Same direction as round four, from the shipped product back to the decisions rather than the
other way: I opened the preview, disliked four things, and drew the options instead of settling
any of them inside a component. Drawn in the morning, answered the same day, which is the whole
argument for drawing them.

| Id  | Question                                                                                                                                                                    | Chosen                                                                                                                                                                                |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| O1  | The world home is four small cells over a flat list. Is it big editorial sections, a browser that grows up, or two surfaces?                                                | **C, two surfaces, honestly split.** A world home at `/w/<slug>`, and the browser as a dense table at `/w/<slug>/entries`                                                             |
| O2  | An entry has no cover image and a five-tab aside that clips its own last label at 256px. Where does the cover live, and what carries the structured layer?                  | **A, a cover band above the title, and the aside loses its tabs** for stacked collapsible sections. Amended round eleven: there is a placeholder after all, for a writer only, see P6 |
| O3  | Ask has three doors, all of which navigate away, and it remembers nothing. Does the copilot get a floating composer on every page, and what does the dedicated page become? | **A, a floating pill that expands in place.** Amended: the theme's own colours rather than the copilot's violet, and an icon to close rather than the word                            |
| O4  | Which control replaces a native select, and does one control fit both a two-option toggle and every entity in the world?                                                    | **B, three controls, chosen by what the list is**                                                                                                                                     |

**Every one of the four took the recommendation**, which has not happened in any earlier round
and is worth reading as evidence about the questions rather than about the answers: these were
four surfaces I had already used and disliked, so the options were drawn knowing what was wrong
with what shipped, where rounds one to three were drawn before there was anything to be wrong.

### O1 amends I7, and this is where that is written down

I7 = C said the universe home is one page in two modes, the entry browser with a collapsible
overview strip above it. That is **no longer the decision.** `/w/<slug>` becomes a world home,
the browser moves to `/w/<slug>/entries`, and I7's row in round four now reads as superseded
rather than as taken. The reason is not that I7 was wrong on its own terms: it was answered
when there was no browser at all and one page was more than zero. Having used it, the strip is
too small to be a home and the list is too plain to be a browser, and the compromise landed as
neither.

Three things follow, and none of them is optional:

- **The sidebar and the world switcher have to pick a target.** Today's `Entries` item and the
  switcher both point at `/w/<slug>`, which now means the home. `Entries` points at
  `/w/<slug>/entries` and the switcher keeps the home, so a world switch lands on the home.
- **The table needs real pagination**, which the loader does not have: `+page.server.ts:76`
  takes up to 500 entries with no pages behind it. That is already a bug for a real world and it
  becomes a visible one the moment the page draws a footer that says "page 1 of 3".
- **The home's card thumbnails wait on O2.** They read `entity.cover_asset_id`, so the home
  ships its sections before its thumbnails if O2's migration has not landed yet, rather than
  inventing a second way to pick an image.

### O2, and the two amendments the artifact already carried

A as recommended, so the amendments in its own recommendation stand: the band is capped so it
never takes more than about a fifth of the first screenful, there is **no dashed placeholder**
for somebody who cannot write to that world, and the crop ratio follows the entity type the way
option B drew it, wide for a place, closer to square for a person, positioned rather than
stretched.

**The column is `entity.cover_asset_id`, nullable, `on delete set null`**, and not a `role`
column on `media_asset`. One cover per entity is a single fact about the entity, and a role
column invites two rows claiming it at once with nothing in the schema to stop them. The Images
panel grows a **use as cover** action, and that action is the accept: a generated image becomes
a cover because a person clicked something that says so, which is guardrail 1 holding without a
second mechanism. `published_to_players` still gates whether the cover appears on `/p/<slug>`,
because guardrail 6 has no exception for images and a cover is not a special case of one.

**The aside stops being a tab strip.** Five collapsible sections, each with its count in the
header, Relations open and Facts closed per B4, the column sticky with its own scroll. The
clipping at `EntryTabs.svelte:92-96` is fixed by there being no strip to clip, rather than by a
`truncate` that would still depend on how long a translated word happens to be. B1 = C is not
amended: the page is still a document plus a switching right column, and what changes is the
switch.

### O3, taken with four amendments from the recommendation and two of Lorenzo's own

The four the artifact recommended stand. **The pill mounts the palette's own input in a docked
placement**, so there is one input implementation with two positions rather than a second
composer beside A3 = C's one box; #149 grows that placement as a requirement and O3 is not built
by copying the palette's input into a new component. **It hides in table mode**, where E3 = C's
two-tier dock owns that corner. **It becomes a tab in the phone's bottom bar**, which E4 = A and
I10 = B already ship, rather than a circle drawn over the content. And **"keep" is the only
write**, which is what lets the dedicated page be called a history honestly: everything typed
and abandoned stays abandoned, exactly as closing the palette already loses it.

The two added on the pick are both about how it looks, and one of them cuts against a
convention, so it is written here rather than left to a component:

- **The pill and its panel wear the theme's own colours, not the copilot's violet.** The mock
  drew them in `--ai`, `--ai-bg` and `--ai-line`, and in the warm paper of the reading room that
  reads as a cold purple blob stuck to the corner. Warm paper, `--line`, `--ink`, umber accent,
  in both palettes per G1. **This does not repeal C1.** Violet stays reserved for AI text that
  nobody has accepted yet, and the answer streaming inside the panel keeps its violet marking:
  what loses the violet is the furniture, the button and the panel chrome, which was never AI
  text in the first place. The cost is real and accepted: the launcher no longer announces
  itself as the copilot by colour, so the name and the icon carry that job alone. Nobody should
  "fix" this back to violet later without reading this paragraph first.
  **Round eleven overtook the second half of this.** The furniture amendment above stands and was
  in fact under-applied, which P2 finished. What no longer holds is "violet stays reserved": P1
  re-derived that hue to `oklch(0.479 0.140 325)` because the marked text had the same problem as
  the pill, in the middle of the reading surface instead of in a corner. Read this paragraph for
  why the furniture lost the hue, and P1 for which hue it is now.
- **An icon closes the panel, not the word "Close".** The mock's text button is the only control
  in that corner competing with the answer for attention, and a close affordance is the one
  control a reader never needs a label for. It keeps an accessible name, so the label moves to
  `aria-label` rather than disappearing.

**What O3 still does not answer**, and what is therefore filed separately: what a kept answer is
stored in, how long it is kept, and what the guardrail 5 sentence beside it says. There is no
ask, answer or conversation table anywhere in `packages/db/src/schema` today, and
`ask/+server.ts:42-87` streams an answer and writes none of it, so "history" is new persistence
rather than a move. The word does not appear in any label until that issue lands.

### O4, and the rule that replaces a threshold

B, and the boundary is drawn by **what the list is rather than how long it is**, which is what
kills the argument before it starts: a binary or ternary state gets a segmented control, a
vocabulary the product itself ships gets a Select, and a list drawn from the GM's own data gets
a Combobox with search. No number to argue about at a review, and the unbounded case, the quick
note target and the precedence entry behind it, actually gets solved rather than surviving as
the worst call site under a nicer skin.

It is more code than one control everywhere, and the extra code is exactly where the pain is
today. Two obligations ride along: each of the ten call sites decides explicitly whether it
keeps working without JS or stops being progressive, since a native `<select>` posts and a
popover does not, and all three controls arrive with their dark pass (G1) rather than after it.
This closes #155's select half rather than opening a new direction, because I9 = C already made
shadcn-svelte the control layer.

### Where round ten lands

Epic [#282](https://github.com/fiorelorenzo/canonry/issues/282), with #283 (O1), #284 (O2),
#285 (O3), #286 (O4) rewritten from questions into tasks now that each has an answer, and #290
filed for the persistence O3 deliberately did not settle. The artifacts keep their options and
their rejected sections, as every artifact in this set does, because the reasoning behind an
option that lost is what stops it being reopened in six months.

## Round eleven, decided 2026-08-20

Round eleven has no artifacts, and that is the one thing to say about it before the
answers. Every earlier round drew two or three options per question and then picked one.
Here Lorenzo used the deployed preview, listed nine things he disliked, and said what he
wanted instead. Drawing options to justify answers already given would be theatre, so this
round is prose only and the register in `docs/ux/assets/ux.js` (deleted 2026-08-23, in
git history at `c84c8f8`) kept no rows for it: every row there was keyed to an artifact,
and inventing artifact-less rows would have made the register lie about how these were
decided. What the register did get was O2's amendment, because a
reversal has to be visible where the original is.

Two of the nine reverse a recorded decision, four are defects against one, and three were
never decided at all. Separating those was most of the work, because "I do not like it" and
"this contradicts what we wrote down" want different answers.

| Id  | Question                                                                                    | Chosen                                                                                                                                                                                                               |
| --- | ------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1  | The copilot's hue reads as a cold blue against warm paper. Does the marking keep violet?    | **No.** C1's mechanism stands, its hue is re-derived onto the palette's own warm axis                                                                                                                                |
| P2  | Nine surfaces wear the copilot's colour as furniture. Does O3's amendment reach them?       | **Yes.** O3 was applied to one component and it was always a rule, not a patch                                                                                                                                       |
| P3  | C4 never named the diff's colours and the diff inherited the marking's. Same colour or two? | **Two.** "This clause changed" and "nobody has accepted this wording" are different claims                                                                                                                           |
| P4  | The floating panel is 352px wide. Is that the size?                                         | **No.** It grows, most of all horizontally, and the width is stated rather than inherited                                                                                                                            |
| P5  | Where does a history of kept answers live, given A2's cap of seven?                         | **In the account menu's own surface**, not as a tenth thing shouting above the nav                                                                                                                                   |
| P6  | Does an entry with no cover show a placeholder?                                             | **Yes, for somebody who can write to that world**, and it is the affordance that starts a generation. Amended next day by Q5: it offers upload or generate where it stands, rather than pointing at the Images panel |
| P7  | The world home opens on three figures nobody needed. What goes there?                       | **Nothing that is already in the shell.** The masthead earns its space or loses it                                                                                                                                   |

### P1, and why this is A1's amendment rather than C1's

The complaint was "a blue that has nothing to do with the rest", and it is measurable rather
than a matter of taste. `--color-ai` is `#6b4ee6`, which is oklch hue **285.3°**. Every other
colour in the reading room sits on a warm axis: paper `#f4efe4` at **86.4°**, the burnt umber
accent `#7a4a1f` at **59.5°**, and eleven of the palette's twenty tokens between them. Paper
and accent are 27 degrees apart, and every neutral plus `warn` lies in that span, so the warm
axis is where the palette lives rather than a coincidence between two tokens. The copilot's
hue is 161 degrees from paper, most of a quarter turn across the wheel, at nearly double the
accent's chroma. It does not read as "the copilot's colour" in this palette, it reads as the
one element that came from a different design.

**Those three figures were wrong when this section was first written**, and the correction is
recorded rather than quietly applied: a read-only scout reported paper at 36°, the accent at
30° and `--color-ai` at 294°, which are HSL hues for the first two and not oklch at all, and
they went into #344 and into this file unchecked. #344's own implementation recomputed them
from the hex values before deriving anything. The chromas quoted (0.0156, 0.0867, 0.218) were
always right, and the argument survives the correction and gets stronger, since "six degrees
apart" understated how much of the wheel the warm axis actually owns.

O3 already found this and only half-fixed it. Its own amendment says the pill drawn in `--ai`
"reads as a cold purple blob stuck to the corner", and it moved the furniture off the hue
while explicitly keeping it on the marked text. That was the right call for the furniture and
the wrong stopping point: the text has the same problem, in the middle of the reading surface
rather than in a corner.

So **C1 is not repealed and is not even amended in substance**. Unaccepted AI wording still
gets a dashed underline and a margin marker, and still never enters the entry's own reading
flow. What changes is which hue does that, and that belongs to A1, which is the row that spent
violet on the copilot in the first place. The replacement has to satisfy three things at once,
which is why it is a measurement and not a swatch: it must be unmistakably not-canon at a
glance, it must not be confusable with the umber accent that means "interactive", and it must
hold at AA on paper and on ink both, since G1 made dark half the design system.

**What that derivation landed on (#344), so nobody re-picks a hue by eye.** `--color-ai` is
`oklch(0.479 0.140 325)`, `#833c88`, a mulberry, with the dark palette's counterpart at
`oklch(0.746 0.129 325)`. It passes four measured tests: 121.4 degrees from paper and 111 to
120 from every neutral, so it is unmistakably not canon; 94.5 degrees from the accent, 69.5
from `danger` and 116.9 from `warn`, so it collides with no other meaning; chroma 0.140, which
is 1.6 times the accent's rather than the old value's 2.51 times, so it no longer shouts; and
6.17:1 on paper with 7.69:1 on ink, so AA holds in both palettes at the sizes it is used. In
oklab the old value was blue-dominant (a +0.058, b −0.210) and this one is red-dominant
(a +0.115, b −0.080), which is the whole of "it stopped being a blue" as a number.

**Hue alone cannot carry this marking, and that is why C1's shape signals had to be
strengthened rather than the wash retinted.** At L 0.95, which is where `--color-ai-bg` has to
sit to hold ink text on paper, chroma is bounded to about 0.026 whatever hue is chosen, so the
tint measures **1.03:1** against paper: the old one was 1.01:1. The wash never marked anything
and no hue could have made it. What carries C1 is the dashed underline at full token strength
(6.17:1 on paper, 7.69:1 on ink, both clear of the 3:1 a non-text mark needs) and the numbered
margin marker, whose glyph was a hardcoded `#fff` measuring **2.18:1 at 9px bold** on the dark
palette until #344 moved it to `--color-paper`. Retinting a wash is not an answer to this
question, and a future round proposing one should read this paragraph first.

### P2, and the rule O3 was always making

O3 said the furniture loses the violet "because it was never AI text in the first place". That
is a rule about what the hue means, not an instruction about one component, and it was applied
to `QuickAsk` and nowhere else. Nine other sites still tint chrome with it: the pending-proposal
band on an entry, the import review status, the proposal inbox card, two chips on the Ask page,
one on the kept page, the settings AI toggle, table mode's proposal badge, and the derived-universe
badge in the switcher. None of them contains a word a model wrote. A count and a link are not
AI text.

The cost of leaving them is the thing worth naming: a hue that marks nine kinds of furniture and
one kind of text marks nothing. C1's marking only works if the colour appears exactly where a
human has not yet agreed to something.

### P3, the collision nobody chose

C4 picked "in place with a toggle" and never named a colour. G1 later refers to "C1's marking
and C4's diff colours" as though both had been decided, and the diff quietly ended up using
`--color-ai-bg`, the same tint as the marking and as all nine pieces of furniture above. The
result is that a reader cannot distinguish _this clause is what changed_ from _nobody has
accepted this wording_, which are two different claims about the same sentence and the whole
point of showing a diff before an accept.

The diff gets its own treatment, derived from the palette rather than borrowed. Guardrail 3 is
what makes this more than tidiness: a proposal has to show its evidence, and a reader who cannot
tell the two signals apart cannot read the evidence.

**How it was answered (#344): two channels, not two hues.** The diff moves only in
**lightness** and the marking only in **hue**, which is what makes them unconfusable when both
land on one sentence, the normal case. `--color-diff-bg` is paper's own hue and paper's own
chroma at 0.874 lightness instead of 0.953, the same paper in shadow, carrying no hue of its
own; `--color-diff-line` is the printers' change bar and does the work the wash cannot, at
4.05:1 against paper. C1's dashed underline sits on top of that wash at 4.84:1 in light and
5.43:1 in dark, 121 degrees away in hue. A changed clause therefore says "this is what changed"
and "nobody has accepted this wording" at the same time, and a reader can read either without
decoding the other.

### P4, P5, P6 and P7, briefly, because none of them is contested

**P4.** The panel is `md:w-88`, 352px, with a 70vh cap, inheriting its width from nothing in
particular. An answer with source chips in a 352px column wraps into a ribbon. It gets wider,
the width is written down with the reason, and it is checked at both ends of the range rather
than only at the desktop default, since E4 and I10 already put it in the phone's bottom bar.

**P5.** The kept-answers row currently sits between the universe switcher and the nav, outside
`NAV_ITEMS`, which is how it dodged A2's cap of seven while taking more visual weight than any
item that respected it. A2 is not amended: the answer is that a history of what the copilot said
is not navigation, it belongs with the account's own things, and the pill is how you reach the
copilot from anywhere anyway.

**P6 reverses O2, and reverses it narrowly.** O2 refused a placeholder because "an empty slot on
every entry is worse than no slot", and the reason given was a reader who cannot write to that
world being shown an invitation they cannot accept. That reason is sound and survives: the
placeholder appears **only for somebody who can write**, so a reader still sees no slot at all.
For a writer it is not decoration, it is the affordance that starts a generation, which is why it
is worth the space O2 denied it. Guardrail 1 is untouched, because starting a generation produces
a proposal and the accept is still the accept.

**P7.** The three figures are entries, pending proposals and credit. Credit is already a meter in
the shell footer, pending is already a count on the nav's Proposals row, and entries is already
the count on the Voci row. The masthead's whole content is a third copy of the sidebar. Whatever
replaces it has to say something the shell does not.

### What round eleven does not answer

Two things Lorenzo raised are defects rather than questions, and they are filed as defects so
nobody looks for a decision that was never needed. The language control on the entry page
contradicts **I5**, which put it in the account menu; it is on the reading surface by mistake.
And Ask's citations are what retrieval returned rather than what the answer used: the own-canon
layer takes its top six by lexical overlap with **no threshold at all**, so on a broad question
about a seventeen-entry world it returns six sentences of noise and the panel presents them as
sources. That is #270's rule, "an evidence field that is always populated is not evidence, it is
decoration", applied to proposals and never to answers.

## Round twelve, decided 2026-08-20

Six more from using the preview, the day after round eleven landed. Same shape as round
eleven and for the same reason: the answers came from working in the thing, so there are no
artifacts and the register keeps no rows. Two amend a decision, one amends a decision taken
**yesterday**, one is a defect against what a decision claimed, and two are new.

| Id  | Question                                                                                             | Chosen                                                                                                   |
| --- | ---------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Q1  | The diff hides half of itself behind a toggle. One wording at a time, or every changed part at once? | **Every changed part, with its context, and the toggle goes.** C4's toggle is repealed                   |
| Q2  | The entry's right column stops where its content stops. Does it run the page?                        | **Full height.** B1's switching column becomes a column, not a box                                       |
| Q3  | A mention is a link and nothing else. Does it preview?                                               | **Yes, on hover and on focus**, through the same filter that decides whether it resolves at all          |
| Q4  | The editor's controls are text buttons and there is no preview.                                      | **Icon buttons with a tooltip each, and a preview.** No control in this product ships an unlabelled icon |
| Q5  | The cover placeholder points at another panel, and no entity type is portrait.                       | **The placeholder offers upload or generate where it stands**, and the ratios gain portrait              |
| Q6  | There is no motion system and `prefers-reduced-motion` is honoured in one place.                     | **A motion system, with reduced motion as a first-class preference**, the way G1 made dark one           |

### Q1 repeals C4's toggle, and the data was always there

C4 chose "in place with a toggle" and `ProposalDiffCard.svelte:117` implements it as
`showOld`, a boolean that swaps the whole card between the old wording and the new. So half
the information is always hidden, and the reader has to remember what they just saw in order
to compare it. That is the wrong shape for the one decision this product exists to support.

**Every changed part is shown at once, with enough unchanged text around it to read**, which
is the arrangement anybody who has reviewed a pull request already knows. The toggle goes
rather than gaining a third state.

That this is a rendering change and not a schema one is worth writing down, because the first
instinct is that it needs new data: `proposal.patch` is `{ summary, before, after }` and has
been since migration 0005, so **both whole bodies are already persisted**. The per-clause list
the card renders today is derived at render time, not stored. A diff with context is derived
from the same two strings, exactly as a forge diffs two blobs. Nothing new is written and no
migration is needed.

P3 is untouched and is the constraint on how this looks: the diff moves in lightness and C1's
marking moves in hue, so a sentence that is both changed and unaccepted still reads as both. A
unified diff colouring removals red and additions green would throw that away and import a
palette from a different product; the change bar and the wash already say it.

### Q2, and why this is not a new decision about the entry page

`EntrySections.svelte:129` is `md:sticky md:top-0 md:max-h-[calc(100vh-4rem)] md:w-64`, so the
column is capped at the viewport and 256px wide, and with its five sections closed it is a
short box with a lot of paper underneath. B1 said "document plus a switching right column", and
a column that stops a third of the way down is not what that describes. It runs the height of
the page. #148's mobile sheet keeps its own 85vh, because a phone is not a second column, and
nothing here reaches it.

### Q3, and the one thing that makes it dangerous

A preview on a mention is worth it because following a link costs you your place, and half the
time you only wanted to remember who somebody was. On hover **and on focus**, so it is not a
pointer-only feature.

`MentionTarget` is `{ name, slug, aliases }` (`apps/web/src/lib/markdown.ts:24-28`), so the
renderer does not have enough to preview with and the data has to come from somewhere. That is
the easy half. The dangerous half is that **a preview is a second way to read an entry**, and
every rule about who may read what has to hold inside it exactly as it holds on the page:
`publicMentionTargets` already decides what resolves on `/p/**` and a preview goes through that
same filter rather than a new query, and `isPlayerVisibleSpan` from #322 applies to whatever
text a preview shows, or #355 recurs inside a tooltip. A preview that leaks is worse than no
preview, because nobody thinks to audit a hover.

### Q4, and the rule that comes with it

B2's graphical menu shipped as `FormattingToolbar.svelte` and it works; the request is about
what it looks like. Icons, and **a tooltip on every one of them**, which is the part that is a
rule rather than a restyle: an unlabelled icon is a guess, and this product already vendors a
tooltip primitive under `ui/tooltip/` that nothing uses. So the rule is that a control whose
label is an icon carries its name in a tooltip and in `aria-label`, everywhere, not only here.

The editor also gains a **preview**. Live decoration is not a preview: it shows styled markdown
while you type, and it cannot show a resolved mention, an inserted image at its real size, or a
heading in the reading room's own serif. Markdown stays the stored form, so F4's lossless
export is untouched.

### Q5 amends P6 a day after it was taken, and fixes a ratio table that never matched its own decision

**The placeholder.** P6 made it "the affordance that starts a generation", and #347 built it as
a pointer: it opens the Images section, from where a cover costs four clicks to generate or
three to upload. Pointing at another panel is not an affordance, it is a signpost, which is the
same mistake round eleven's P8 took out of the review flow. Clicking the placeholder now asks
the only question worth asking, upload or generate, and asks it where you clicked.

O2's "use as cover is the accept" survives and is why this is safe: a generated image still
becomes the cover because a person chose it. **Upload and generate are not the same act** and
the record has never said so out loud: an upload is a human handing over a file, which needs no
accept beyond the choosing, while a generation is a model producing something a human then
keeps. Guardrail 1 governs the second and has nothing to say about the first.

**The ratios.** O2 said "wide for a place, closer to square for a person", and `COVER_RATIO`
gives a character `3 / 2`, which is landscape and barely closer to square than a faction's
`16 / 9`. **No entity type is portrait today.** A person's portrait being landscape is a defect
against O2's own words rather than a change of taste, and it is why the request arrived as
"landscape or portrait depending on the type". The table is re-derived so a character and an
item read as portrait, a faction sits between, and a place, an event and a session stay wide.

That reaches further than a constant, and the part to get right is where the shape is decided.
#332 put `aspectRatio` on the `image_model_config` row, one per feature, because a model that
cannot honour a ratio must fail on save rather than silently return 16:9. A ratio that varies by
entity type cannot live on a per-feature row. However that is resolved, the two must not end up
disagreeing: the shape a cover is _generated_ at and the shape it is _displayed_ at being
different is how an image arrives pre-cropped wrong.

### Q6, and why reduced motion is in the decision rather than in a review comment

There is no motion system: `tw-animate-css` is a dependency, the vendored popover, dialog and
sheet animate their own open and close, and nothing else moves. Motion is worth adding where it
explains a change of state and worth refusing where it only decorates one.

`prefers-reduced-motion` appears **once in the whole application**, in `ModelRunning.svelte`'s
spinner, and the vendored components that animate do not honour it at all. So the decision is
not "add animations", it is: motion arrives with reduced motion honoured at the system level,
in the same breath, the way G1 made dark a whole-app preference rather than a table-mode skin.
A surface that animates without checking is an accessibility regression that ships looking like
polish.

What earns motion: a thing arriving or leaving, a panel expanding in place per O3 and G5, a
section opening per O2, a proposal being accepted or rejected, a state that changed where a
reader would otherwise wonder whether their click registered. What does not: text on load,
anything on a canon reading surface, anything that delays an action behind its own animation,
and anything that moves while a model is already making the reader wait.

### Where round twelve lands

Epic [#360](https://github.com/fiorelorenzo/canonry/issues/360), one issue per question. Q5
carries the only change that may need a migration, so it owns that slot.

## Round thirteen, decided 2026-08-20

Twelve more from the same preview, the same evening as round twelve. Same shape and the
same reason: these came out of using the thing, so there are no artifacts and the register
in `docs/ux/assets/ux.js` (deleted 2026-08-23, in git history at `c84c8f8`) kept no rows. What is different is how many of them are defects
rather than taste. Four are a page or a control doing something nobody chose (a modal in
the top-left corner, two navigation items pointing at a 404, a search that reads names and
not prose, a control that O4 already ruled on), one reverses a decision taken three days
ago, and the rest are the product's answer being incomplete rather than wrong.

I checked each of the four defects rather than trusting the screenshot, because a defect
and a dislike want different answers and because two of them turned out not to be what the
symptom said. The evidence is in each section.

| Id  | Question                                                                                                               | Chosen                                                                                                                               |
| --- | ---------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| R1  | A portrait cover sits in a band above the title, where its own ratio makes it small. Where does a portrait go?         | **Beside the title, as a margin figure.** The band stays for the wide ratios                                                         |
| R2  | The generate modal opens in the top-left corner of the window.                                                         | **The three native `<dialog>`s become the vendored Dialog.** Tailwind's preflight zeroed the margin the browser centres a modal with |
| R3  | The generate modal says "style: none set" and there is nowhere to set one.                                             | **The universe's image style and the Loremaster's voice become settable**, and the voice reaches the prompt it was written for       |
| R4  | A setting that changes what the product does is unset, and only one surface says so.                                   | **One checklist, said twice**: at the point of use, and once in the shell                                                            |
| R5  | The dock throws the conversation away on every navigation.                                                             | **It keeps it. Only the context changes.** O3's "abandoned stays abandoned" is repealed for the panel                                |
| R6  | The pill sits in the bottom-right corner, small, and says nothing about what it can do.                                | **Bottom centre, bigger, with three suggestions** drawn from where the GM is standing                                                |
| R7  | A generated cover is still "private", and publishing it is a second click nobody asked for.                            | **An image's audience follows its entry.** Attaching is the accept, and `published_to_players` becomes `gm_only`                     |
| R8  | The GM/player view is a label beside a button, and the language switch is a row of buttons that will not scale.        | **A switch for the view, a Select for both languages.** O4 applied rather than reopened                                              |
| R9  | An inserted image has one size, and write and preview are two different heights.                                       | **The image carries a width**, and the two modes share one box                                                                       |
| R10 | The entry's images live in three places with three different rules, and the insert modal lists them in a 448px column. | **One media surface per entry**, reached from the rail, the placeholder and the editor                                               |
| R11 | Players and Import are in the sidebar and both 404.                                                                    | **Both become real pages.** A nav item that cannot be reached is not a nav item                                                      |
| R12 | Search on the entries page looks broken.                                                                               | **It reads bodies too, and says what it did.** It was never broken, which is the finding                                             |

### R1, and why the band was right and still is

O2 = A put a cover band above the title and Q5 gave the ratio table a portrait, both of
which I still want. What Q5 did not think about is that a 3:4 image in a band whose height
is capped at 20vh is 135px wide on a 900px window, which is a thumbnail with a lot of
ceremony around it. The band is a band: it works for 16:9 and it cannot work for 3:4,
because the two shapes want opposite things from the same slot.

So the slot goes by ratio rather than by decision. A wide cover keeps the band. A portrait
cover becomes a figure in the margin beside the title, at the head of the article, about
200px wide, and the prose never wraps around it: the article stays a single column at
`--container-measure` and the figure sits outside it, which is the one shape that adds an
image without moving a line of the text. Below the breakpoint where that margin does not
exist, a portrait goes back to being a band, because a 200px figure floated into a 390px
screen is worse than either.

The reason to be careful here is that the entry page is a reading surface, and the thing I
keep refusing on it is text that moves. A figure the prose flows around reads better in a
magazine and worse in a wiki, where the same page is read twice and edited once.

### R2 is a defect, and its cause is one line in a stylesheet nobody wrote

The generate modal opens against the top-left corner of the window. So do the cover dialog
and the editor's image dialog, because all three are a native `<dialog>` and the cause is
shared: a modal `<dialog>` is centred by the user-agent stylesheet's `margin: auto`, and
Tailwind 4's preflight sets `margin: 0` on `*`, `::before`, `::after` and `::backdrop`.
Measured rather than reasoned: a bare `<dialog>` with the same classes, opened with
`showModal()` on the entry page, reports `margin: 0px` and a rect at `x: 0, y: 0`.

That makes the fix a choice rather than a patch. Adding `m-auto` three times fixes the
symptom and leaves three hand-rolled modals in a product whose control layer is
shadcn-svelte (I9 = C), each with its own scrim, its own escape handling and no focus trap
at all. All three move to the vendored Dialog, which is centred, traps focus, locks the
scroll, animates on the round twelve tokens and is already in `/dev/ui`. The native element
was the right first move when the alternative was writing a modal by hand; it stopped being
that the moment I9 landed.

### R3, and a column the spec has always had and nothing has ever read

The modal says `Stile: nessuno impostato` and offers a `modifica` link, and that link edits
the _entry's_ override (`entity.image_prompt_modifier`). The universe's own style,
`universe.image_style_id` and the `image_style` row behind it, has no interface anywhere in
the product. F1 said style is shared at the universe level and overridable per entry, and
only the override was ever built, so the shared half has been unreachable since #65. The
first thing every generated image in a new world inherits is nothing.

Next to it, `universe.loremaster_description` is in the schema, is in SPEC.md §4.1's own
table as "the voice the Loremaster uses for this world", is written by three fixtures, and
is read by no code at all. A field that exists, is documented, and does nothing is worse
than a missing one, because the seed makes it look done.

Both become sections on the universe settings page, and the voice reaches the two prompts
it was written for: `runAsk`'s system prompt and the completion path's. It is the GM's
description of how their Loremaster talks, so it goes where `speechInstruction` already
goes, and it changes no guardrail: a voice does not make the copilot write canon, it makes
the sentences it proposes sound like the world they are for.

### R4, and what "everywhere" is allowed to mean

"Tell me a bit everywhere that I have not set this" is right about the problem and dangerous
as an instruction, because the version of it that ships is a banner on every page that
everybody learns to ignore in a week. Two placements, and a rule for what earns a place on
the list.

A setting is on the checklist when it changes what the product does and has no sensible
default. Today that is exactly two, the image style and the Loremaster's voice, both of
which R3 makes settable, and the list is built to be read rather than counted: it is a
function in one place, so a third setting joins it by being added there instead of by
growing a third warning somewhere else. `ai_enabled` and `propagation_cap` are not on it:
they have real defaults, and a default is an answer.

Where it shows: at the point of use, which is the generate surface already saying "none
set" and now saying it with the link that fixes it, and once in the shell, as a quiet row
under the navigation with a count. Not a toast, not a modal, not a per-page banner, and
never on a canon reading surface, which is the same rule motion got in Q6. The settings
page itself grows the same list at the top, because that is where somebody who followed the
link arrives.

### R5 repeals half of O3, and I am the one who asked for the half being repealed

O3's fourth amendment reads "keep is the only write. Closing this loses everything, exactly
as closing the palette already does, which is what lets `ask/kept` be a history rather than
a transcript." `QuickAsk.svelte` implements it twice over: `close()` calls `reset()`, and an
effect watching `page.url.pathname` closes the panel on any navigation, with the comment
that a panel left open would be "talking about somewhere else".

Having used it, that argument is exactly backwards. The reason to ask the copilot from
inside the page is that the next thing you do is _go and look_, and going to look is a
navigation. Losing the answer at the moment it becomes useful is the worst possible time to
lose it. And the panel is not talking about somewhere else: it is talking about what I
asked, which does not stop being true because I clicked a source chip.

So: the panel stays open across a navigation, the turns stay, and the context line follows
the page. What does not change is the write. Keep is still the only thing that records
anything, `ask/kept` is still a history of kept answers and not a transcript, and closing
the panel still throws the conversation away, because the alternative is a copilot that
remembers something the GM never chose to keep. Nothing is persisted server-side and
nothing survives a reload. That is the whole of the reversal: from "dies on navigation" to
"dies when you close it".

It follows that the dock becomes a conversation rather than a question and an answer. The
turns are held in the same rune module the open flag lives in, the panel renders them in
order, and each new question carries the previous turns plus the page the GM is standing on
into the request. Both are capped, because a prompt that grows without bound is a bill that
grows without bound: the last few turns, and the entry's name and type rather than its body.

### R6, and why the corner was the wrong corner

E3 = C gave table mode a two-tier dock in the bottom-right and O3 put the pill in the same
corner for the same reason, that it is out of the way. Out of the way is right for a thing
you already know is there and wrong for the front door of the feature the product is named
after. Bottom centre, wider, with the shortcut visible on it and a line saying what it can
be asked, is the same affordance every command bar of the last five years has trained
people to look for.

The suggestions are the part I want to be careful about. Three, deterministic, drawn from
the route and the entity type, never from a model: they cost nothing, they arrive before the
panel finishes opening, and they cannot be wrong in the way a generated suggestion can. On
an entry they are about that entry, on the browser they are about the world, in the review
queue they are about what is pending. They are chips, they fill the composer rather than
sending it, and they disappear once there is a conversation, because a suggestion is for
somebody who does not know what to type and not for somebody mid-thought.

The animation is the one Q6 already specifies and does not need a new token: the panel is a
thing expanding in place, so it arrives on `duration-move` with `ease-arrive` and it leaves
at once.

### R7, and the state that has never made sense

Generate an image, use it as the cover, and the panel says `Privata.` with a `Pubblica`
button under a `COPERTINA` badge. Both things are true and together they are nonsense: the
cover of the entry is not shown to the people the entry is shown to, and the only way to
find that out is to notice a word in a narrow column.

The two-switch model came from guardrail 6, and it is worth saying precisely which part of
it is real. Guardrail 6 says nothing unreviewed is ever published to players. It does not
say every image needs its own publish click; it says a human has to have looked. And a
human has looked: generation puts an image in `media_asset` with `entity_id` null, and
nothing shows it anywhere until the GM picks it out of the candidate grid and attaches it.
That act is the review. Q5 already said this out loud for the cover, "use as cover is the
accept", and then left the second gate standing next to it.

So an image's audience follows the entry it is attached to. `published_to_players` becomes
`gm_only`, default false, and the player-side gate becomes: the entry is not `gm_only`, the
entry has been revealed, and the image is not marked `gm_only`. Three legs instead of four,
and the leg that goes is the one that was always redundant with attaching. The flag that
stays is a real product need pointed the other way: the villain's true face, illustrated on
an entry the party can read.

The migration writes `gm_only = not published_to_players` for every existing row, so
nothing that is invisible today becomes visible on deploy. New attachments are visible,
old private ones stay private, and the difference is legible in one line of SQL rather than
in a paragraph explaining what changed under people's feet. The leak test keeps its
unpublished-image needle and gains the case this creates: an attached, not-`gm_only` image
on an unrevealed entry stays out of the payload.

What the panel says changes with it. No `Pubblica` button, no `Privata.` on an image that
is in the entry, one `Solo GM` toggle for the exception, and one sentence saying that the
party sees an entry's images when the entry itself is revealed.

### R8, which is O4 arriving where it already applies

O4 = B drew the boundary by what the list is: a binary or ternary state gets a segmented
control, a vocabulary the product ships gets a Select, and the GM's own data gets a
Combobox. Two call sites never got the memo. The interface locale is a row of native
buttons in `LocaleSwitcher.svelte`, one per locale, which is a shipped vocabulary rendered
as neither of the three and which stops fitting the moment there is a third language. The
entry's own language control is a four-option segmented control, which is a shipped
vocabulary too, and grows by one every time a locale is added. Both become Selects, and
both keep posting a form, because I5 = B put the interface switch in the account menu and a
`<select>` in a form still works with no JavaScript.

The GM/player view is the different one, and it is not an O4 case at all: it is not choosing
a value out of a list, it is turning one lens on. That gets a switch, which the control
layer does not have yet and which is worth having once rather than five times. It replaces
the label-and-button pair on the entry page and in the editor's preview, and it reads the
same way in both: off is the GM's view, on is what the party sees.

### R9, and where a width is allowed to live

An inserted image is `![image](/w/.../media/<id>)` and renders at whatever width the prose
column gives it, which for a portrait means an image taller than the screen in the middle of
a paragraph. The width has to live in the body, because the body is the whole record of the
entry: anything kept beside it is a second source of truth about a document a model also
reads and writes.

So the markdown carries it, as a percentage of the measure appended to the URL in the shape
markdown-it's own size convention already uses: `![alt](/path =50%)`. Three widths offered,
a third, two thirds and full, rather than a number to type, because the measure is
responsive and a pixel value is a promise the layout cannot keep. Chosen when the image is
inserted, and changeable afterwards from the preview, where hovering an image shows the same
three.

The jump between write and preview is the other half of the same complaint and has a duller
cause: the two modes share their padding and their minimum height but not their content, so
one line of image markdown in write mode becomes 400px of image in preview and the box
resizes under the cursor. Both modes get the same floor, tall enough that a short entry does
not move at all, and an image in preview gets a maximum height so a portrait cannot blow the
box open. This is spacing, not a new surface: nothing about Q4's toolbar or the preview
toggle changes.

### R10, and the three-headed feature underneath the complaint

The insert modal lists the entry's images as a three-column grid of thumbnails inside a
448px box, under a heading, above an upload button, above a generate block. It is not that
the list is ugly. It is that it is the third place the same images are managed, and the
three disagree: the rail's Images section can publish and set a cover but not insert into
the body, the insert dialog can insert and generate but knows nothing about covers or
visibility, and the cover dialog does one image for one purpose. None of the three can
delete an image, which is why there is no delete endpoint: nobody had a place to put the
button.

One surface, then. An entry's images are a gallery wide enough to see them in, with every
action on the image it applies to: use as cover, insert into the body, hide from the party,
regenerate, delete. Two ways in at the top, upload and generate. The rail keeps a compact
preview, a count and a few thumbnails, and opens it. The placeholder opens it. The editor
opens it in a pick-one mode that returns a URL and a width to the caret, which is R9's other
end. Delete is a real delete, of the row and the stored file, refused while the image is the
cover or referenced in the body, because a body pointing at a missing image is worse than a
cover somebody has to remove first.

### R11, and the two pages the sidebar promises

`NAV_ITEMS` carries a `built` flag, and the two items where it is false, Players and Import,
render as ordinary links with a `title` attribute nobody reads and 404 when clicked.
Confirmed against the dev server on the seeded world: both return 404 while Table, Works and
Proposals return 200. A `built: false` flag that still draws a link is not a guard, it is a
comment.

The flag goes, because the answer is the pages. Import for an existing world is the one that
matters most: the import engine, the playbooks, the review surface and the job status route
all exist, and the only thing missing is a door for a world that already exists rather than
one being created, so `/w/<slug>/import` starts a job into this universe and lists the jobs
it has already run with their review links. Players is what the party can see: the wiki's
own address, what has been revealed and when, and what is still behind the screen. Neither
invents a product decision. E7 already settled what an unrevealed entry looks like to a
player, and this page is the GM's side of exactly that list. Invitations are not in it,
because there is no membership invitation anywhere in the product yet and inventing one on a
nav-fix is how a page ends up with a button that writes nothing.

### R12, and a search that works being the actual finding

"Search on the entries page does not seem to work" turned out to be three things, and the
one it sounds like is not among them. It works: typing a name and pressing Enter navigates
to `?q=` and the table narrows, which I checked in a browser rather than reading the code.

What is wrong is that nothing says so. The field has no button, no icon and no hint, so the
only way to discover that Enter is the trigger is to try it; there is no line saying how
many rows matched what, and no way to clear the search except emptying the field and
pressing Enter again. And the substance: it matches names and aliases only, so a word from
the prose finds nothing. `payroll` and `freeze` both appear in the seeded world's bodies and
both return an empty table under an empty-state sentence that says the filter matched
nothing, which is exactly what a GM reads as "search is broken".

So the field gets a visible submit and a clear, a result line naming the query and the
count, and the query reads bodies as well as names and aliases. It stays a filter and not a
ranking: O1's table is sorted by the column the reader chose, and a relevance order hiding
behind a caret that says "changed" would be a lie in the header. Ranked "who is this" search
is the palette's job and stays there.

### Where round thirteen lands

Epic [#375](https://github.com/fiorelorenzo/canonry/issues/375), one issue per decision, in
two waves because twelve is more than the eight an agent wave holds and because R10 needs
R7's column and R2's dialog to exist first. R7 owns the first wave's migration slot and R10
the second's.

## Round fourteen, decided 2026-08-20

Eleven, from using what round thirteen shipped, an hour after it deployed. That is the
shortest gap between a round and the round that corrects it so far, and the reason is worth
writing down: three of these are surfaces round thirteen touched and did not finish, two are
choices I made inside a component that Lorenzo has now looked at and rejected, and one is a
decision I applied to the wrong surface. A round that lands in the morning and is amended in
the evening is the process working, not failing, so long as the amendment says which line it
replaces.

| Id  | Question                                                                             | Chosen                                                                                                               |
| --- | ------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------- |
| S1  | The universe settings page is six stacked cards and I do not like any of it.         | **The two-pane shape the account settings already have**, with named groups and one sentence per setting             |
| S2  | A universe's image style is a name and a prompt nobody can picture.                  | **A catalogue of shipped styles with an example image each**, plus one custom style per universe                     |
| S3  | With no style set, generation still runs and inherits nothing.                       | **No style, no generation.** A refusal with the link that fixes it, not a warning beside the button                  |
| S4  | The GM/players switch changes the page's layout when you use it.                     | **A two-option control at the head of the article**, the editor's own write/preview shape, fixed size in both states |
| S5  | A portrait cover stands beside the title and looks like it landed there by accident. | **Every cover goes to the top of the aside**, whatever its ratio. R1's margin figure is repealed                     |
| S6  | A mention popover names an entry and never shows its face.                           | **The cover rides along**, through the same filter that decides whether the mention resolves                         |
| S7  | The editor gives the writing area 384px and the page 900.                            | **The writing area takes the page**                                                                                  |
| S8  | A suggestion chip fills the box and then asks for a second click.                    | **The chip asks.** Its own words are the confirmation G11 wants                                                      |
| S9  | The dock's answer wears a dashed underline and a numbered marker.                    | **An answer is not proposed canon, so it stops wearing C1's mark.** The Ask route already did this                   |
| S10 | Open in Ask navigates to a full page and leaves the panel floating over it.          | **It closes the panel**                                                                                              |
| S11 | The composer is a command palette wearing a chat's job.                              | **It becomes a composer**: a send control, no palette furniture, entry rows only when there are any                  |

### S1, and what is actually wrong with that page

It is not ugly, it is unstructured. Seven sections in source order, each a `rounded-lg border
p-4` card with a heading and a sentence: a setup checklist, an AI kill switch, a numeric
propagation cap, an image style, a Loremaster voice, a link to the relation catalogue, and a
precedence list that only exists for a derived world. Nothing groups them, nothing ranks
them, and the two most consequential controls in the product (turn the copilot off, cap what
a save may touch) sit in the same visual box as a link to another page. It grew by accretion,
one issue at a time, which is exactly what it looks like.

I6 = B already decided the shape for the account: "an account menu in the shell plus one
two-pane settings page, with a real Account pane." The universe's own settings never got that
decision and should have. So it takes the same shell: a left rail of named groups, a right
pane, one group open at a time, with the groups being **Images** (the style), **The
Loremaster** (voice, the generation switch, the propagation cap), and **Canon** (the relation
catalogue, and precedence where a world is derived). The setup checklist stops being a
seventh card and becomes a mark on the rail's own rows, which is where somebody looking for
what is unfinished will look.

Two consequences to hold on to. The first is that grouping is not decoration here: "stop
writing" and "cap a propagation" are both about how much the copilot is allowed to do, and a
GM who wants to turn the volume down should find them together rather than three cards apart.
The second is that this page and the account's pages are now the same component in two
places, so a change to the shell lands on both, which is the point.

### S2, and borrowing a shape that already works

"Style: none set" with a name field and a prompt textarea asks the GM to imagine what a
sentence of prompt will do to an image. Nobody can. ai-game solved this two products ago and
the shape is worth copying rather than reinventing: `image_styles` there carries a name, a
description, a `prompt_modifier`, an `example_images` array and a sort order, and the picker
shows the example, the name and the description, so choosing is looking rather than guessing.

Canonry's own `image_style` is most of the way there by accident: `universe_id` is already
**nullable**, which is exactly the split this needs. A shipped preset is a row with no
universe, a custom style is a row that belongs to one, and `universe.image_style_id` points
at whichever the GM chose. What the table lacks is a stable slug so a re-seed updates rather
than duplicates, a description, an example image and an order. The picker becomes a grid of
cards, and "Custom style" is the last card, with the prompt textarea behind it, so the escape
hatch is there without being the first thing anybody sees.

**The example images are generated once and committed**, as static files under
`apps/web/static`, through the product's own `variants` model. That is a paid action, about
three credits per image and six presets, and I am authorising it here rather than leaving a
placeholder in the interface: a style catalogue whose examples are grey boxes is worse than
the textarea it replaces. They are committed rather than generated per universe because every
world sees the same six presets, and paying six times per world for an identical picture is
the kind of spend G11 exists to prevent.

### S3, and a refusal rather than a nudge

R4 put "the image style is not set" on a checklist and R3 made the style settable. Generation
still runs regardless and silently inherits nothing, which means the first images a new world
produces are the ones least likely to match it, and the GM finds out after paying for four of
them.

So: with no style set, every generate control refuses, everywhere it appears, and says where
to set one. Not disabled-with-a-tooltip; a short sentence with the link, in the place the
button was. **Upload is unaffected**, and that distinction is the same one Q5 drew: an upload
is a human handing over a file, which needs no style, no model and no AI at all (guardrail 4).
A world with the copilot switched off keeps a working images feature, and a world with no
style keeps a working upload.

### S4 amends R8 for one control, and the reason is measurable

The switch works and the layout moves when you use it. The label beside it swaps between
`Vista GM` and `Anteprima giocatori, quello che vede il tavolo`, which is 4.5 times longer,
wraps to two lines at the article's width, and pushes the body down; the switch's own label
wraps too. Every state change in that row costs the reader their place in the text, on a
reading surface, which is the one place this product is supposed to hold still.

A binary state gets a segmented control (O4 = B) and the editor already ships the shape,
`Scrivi | Anteprima`, two fixed labels in a fixed box. The view control becomes that, with
`Vista GM | Vista giocatori`, at the head of the article, and the explanatory sentence stops
being a label that changes size: it moves to a single fixed line under the control, present in
both states. R8's Switch primitive stays in the layer and stays used, by the media gallery's
`Solo GM` toggle, which is a real on/off on one object rather than a choice between two views
of a page.

### S5 repeals R1, one day later, and takes O2's band with it

R1 moved a portrait cover out of the band and into the margin beside the title, #399 stopped
it pushing the body down, and the result is a picture floating in a gutter that belongs to
nothing: aligned with the title on one side, with the aside's own edge on the other, in a
column that exists only for it. "It looks like it was put there at random" is a fair reading
of a figure whose column has no other content.

The aside is where this belongs and it was there all along. It is the entry's structured
column, it already runs the full height of the page (Q2), it is 256px wide, and everything
else that describes the entry rather than narrating it already lives there: relations, facts,
images, history, audit. A cover at the top of that column is a wiki infobox, which is a shape
every reader of this kind of page already knows, and it touches the prose measure not at all.

So **every cover goes there, whatever its ratio**, at the aside's own width and its own
natural height: tall for a character, short for a place. That gives the two ratios one home
instead of two, which is the part R1 got wrong and O2 got wrong before it. Below `md`, where
the aside is a bottom sheet rather than a column, the cover stays a band above the title,
because a sheet the reader has to open is not where a page's own picture goes.

What this costs: the cover is smaller than the band was at the top of a wide page, and it is
no longer the first thing on the page. I am taking that trade because the entry page is a
reading surface first, and the picture has never been the reason anybody opens it.

### S6, and the one thing to be careful about

A mention popover already resolves a name, a type, a status and an excerpt through two
endpoints, a GM one and a public one, and the public one goes through `loadPublicEntity` so
that an unrevealed entry answers as a gap. The cover joins that payload as an optional field,
which means it must pass the same gate on the public side: the cover of an entry a player may
read, that is not `gm_only`, served by the public media route (R7's chain, #382). On the GM
side there is no such filter to satisfy because the GM may see everything in their own world.

### S7, and where the space went

The edit route is `max-w-3xl px-6 py-8`, and inside it a title, a breadcrumb, a toolbar, an
editor box with a 384px floor, a save row and a language row. At 900px of viewport the writing
area gets 384 of it and the rest is spent on furniture and empty paper below. Writing is the
main interaction on that page and it should have the page: the editor becomes a full-height
column, the box grows to fill what is left after the toolbar and the two rows, and the title
shrinks to the breadcrumb that is already there. #384's floor stays as a floor for a short
viewport, not as the height.

### S8 reverses a call I made yesterday

I built the chips to fill the composer without sending, and #401 then moved the caret so the
text was somewhere you could type. Both were wrong in the same way: the chip is already an
explicit act naming exactly what will be asked, so a second click adds a step and confirms
nothing. G11's "confirm every paid action" is about not spending silently, and a button whose
label is the question is not silent. The chip asks.

### S9, and applying C1 to the wrong thing

C1 gives AI text that nobody has accepted a dashed underline and a numbered margin marker,
and guardrail 2 requires exactly that. The dock renders its answer through it, with
`proposed: true`. The Ask route, rendering the same answer, does not.

The route is right. An Ask answer is not proposed canon: it is not in an entry, it cannot be
accepted, and nothing about it is waiting for a decision. What can become canon from the dock
is a proposal, and a proposal's own summary keeps its marking there and on the route. The
numbered marker is worse than redundant on an answer, because the number points at a sequence
that does not exist while the sources sit two lines below it, which is what "I do not
understand what that 1 is for" is telling us.

**The hue is not what changed.** Round eleven P1 measured mulberry against paper, ink, the
accent and danger specifically for this mark and wrote the numbers down; the complaint arrived
about a surface that should never have carried the mark at all. The mark stays as it is where
it belongs, which is a sentence of canon somebody has not accepted yet.

### S10 and S11, the two smallest and the two most obvious in use

Open in Ask hands the answer to the route and navigates there. R5 kept the panel open across
a navigation on purpose, and this is the one navigation that makes the panel redundant, since
the thing it holds is now the page. It closes.

And the composer is a command palette with a chat's job, which is visible the moment you type
a question into it: it offers a `Chiedi "..."` row for something Enter already does, and under
it a `Voci` section that says "no entry matches" about a sentence that was never a name. O3
mounted the palette here to get the "in case a name was meant" behaviour for free, and free is
the right price for the entry rows and the wrong one for the rest. In the docked placement:
the palette's ask row goes, the empty entry state goes, entry rows appear only when there is
at least one match, and the input becomes a composer with a send control on it, in the panel's
own paper rather than the palette's chrome.

### Where round fourteen lands

Epic [#405](https://github.com/fiorelorenzo/canonry/issues/405), one issue per decision, and
S2 owns the wave's migration slot because the style catalogue is the only schema change.

## Round fifteen, decided 2026-08-20

Twelve, from the same evening, and the pattern in them is worth naming before the table: the
copilot's own hue is now wrong in the second place it appears, the panel is close enough to
working that what is left is craft, and two of my own answers from earlier tonight need
reversing again. Round fourteen's S9 said an Ask answer is not proposed canon and should not
wear C1's mark. Round fifteen says the same thing about a proposal card, for a different
reason, and that is not a coincidence: C1 chose a hue and a shape for one job, marking
unaccepted AI text inside canon prose, and every surface that borrowed it for something else
has read wrong.

| Id  | Question                                                                                  | Chosen                                                                                                      |
| --- | ----------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| T1  | Two text buttons sit above the view control and neither says what it does.                | **The view control goes on top, and the two become icon buttons with a tooltip each**                       |
| T2  | A mention in prose previews; the same entry in the sidebar's recents does not.            | **The preview follows the link, not the prose.** Any link naming an entry gets it                           |
| T3  | With no style, the generate button is replaced by a sentence.                             | **The button stays and is disabled, with the warning beside it.** S3's refusal survives; its shape does not |
| T4  | The proposal card is violet and its diff does not read like a diff.                       | **No copilot hue on the card, and the diff reads like git**: removals struck through, additions bold        |
| T5  | The shortcut hints are five bare letters in a row.                                        | **A key-hint shape**, one component, everywhere a shortcut is offered                                       |
| T6  | The Save button sits on top of the textarea, and the view control sits inside the editor. | **Save leaves the box and the view control leaves the editor**                                              |
| T7  | A violet "in arrivo" announces a streaming answer.                                        | **A cursor in the theme's own colour**, the shape ai-game already proved                                    |
| T8  | The composer still reads as a box dropped into the panel.                                 | **Borderless, and part of the panel**                                                                       |
| T9  | The question, the answer and the sources are three sizes of the same grey.                | **The shape ai-game proved**: the question as a heading, the answer as prose, the sources as a footer       |
| T10 | Keep is a card with two buttons and a paragraph, on every turn.                           | **Every turn is kept, and the card goes.** One icon button opens a turn on the Ask page                     |
| T11 | The dock covers content on the edit page.                                                 | **It never covers content anywhere.** The shell reserves its height                                         |
| T12 | Is it actually a conversation, and can it answer about the world rather than an entry?    | **Both, verified rather than assumed**                                                                      |

### T1, and why the buttons lose their words

`Completa la voce` and `Modifica` are two text buttons in the top right, and the view control
is a segmented pair under the title, which puts the least consequential control above the two
that write. The order inverts: the view control goes directly under the title, because it
changes what you are reading and belongs to the reading, and the two writing controls become
icon buttons on the same line as the title.

Q4 said no control in this product ships an unlabelled icon, and that still holds: each gets a
tooltip through the same `Tooltip.Root` wrapper the editor toolbar already uses, and each keeps
an `aria-label`. `Completa la voce` is the one that spends credits, so its tooltip says what it
will do before it does it, which is G11's job on a control whose label has just become a glyph.

### T2, and a preview that follows the link

Q3 gave a mention in prose a preview on hover and on focus. `MentionPreview.svelte` finds its
anchors with `closest('a.mention')` inside a container, which is why the same entry in the
sidebar's Recents is a plain link with nothing behind it. The GM's most-used list of entries is
the one place the preview would earn the most.

So the preview stops being a property of prose and becomes a property of a **link that names an
entry**: the same component, the same two endpoints, keyed off a data attribute the sidebar's
links carry too. The rule to hold on to is the one Q3 already set: it previews through the same
filter that decides whether the link resolves at all, so the public surface keeps the public
resolver and nothing about guardrail 6 moves.

### T3 amends S3's shape and keeps its answer

S3 said "not a disabled button with a tooltip: a short sentence with the link, in the place the
button was", and having used it, the sentence in the button's place reads like the feature is
missing rather than waiting. A disabled control with the reason beside it says the same thing
and keeps the shape of the thing you came to press.

What does not change is the refusal itself, on either side: the control cannot be pressed, and
the endpoint still answers 409 for anyone who asks it directly. A disabled button is a courtesy
to the reader, never the enforcement.

### T4, and the second surface C1's hue has landed on wrongly

On the proposal card, added text wears a dashed underline in `--color-ai` and a vocabulary
question renders its relation label in `text-ai`. Removed text is already struck through in
`--color-diff-line`. So the card is two thirds of the way to a diff and paints the last third
in the copilot's mulberry, which is the same misapplication S9 found in the dock a few hours
ago: C1's mark is for unaccepted AI text **inside canon prose**, where nothing else says so.

A proposal card is not that. It is a card headed with a kind badge, holding a before and an
after, under an Accept and a Reject: everything about it already says "not accepted". So the
diff carries the difference on its own, in the shape every developer already reads: **removals
struck through, additions bold**, both on P3's hue-less `--color-diff-bg` and
`--color-diff-line`, with no mulberry anywhere on the card. Bold rather than underlined,
because prose in this product already underlines links and mentions, and a third underline in
the same paragraph is a puzzle.

Guardrail 2 keeps its carrier where it is actually needed: a pending sentence in the entry's
own body still wears C1's mark, because there the reader is looking at canon and the only cue
that some of it is proposed is the mark itself. Two surfaces, two carriers, one rule: whatever
says "nobody has accepted this" must be unmissable, and it does not have to be a colour.

### T5, and a shape for a keyboard hint

`j k a r u muovi, accetta, rifiuta, annulla` is five `kbd` glyphs and a comma-separated list of
four verbs, which asks the reader to zip two lists together. G3 gave this surface bare keys on
purpose and that stays; what it needs is a shape: one key beside one verb, as a row of pairs,
in one component that every surface offering a shortcut can use. There are three of those
already (the review region, the queue, the palette's own footer) and they draw it three ways.

### T6, two defects in the editor

The Save button is positioned over the bottom-right corner of the textarea, so it covers the
last line of what you are writing and sits on the resize handle. It moves out of the box, onto
its own row under the editor, where the language control already is.

And the view control is inside the editor box, above the text, which is the wrong container:
it belongs to the preview, not to the writing surface, and inside the box it competes with the
write/preview switch two centimetres above it. It moves out, onto the toolbar's own row.

### T7, T8 and T9, and what to take from ai-game

ai-game solves the same three problems and its answers are worth borrowing rather than
re-deriving. Its streaming indicator is a thin vertical bar after the last character,
`h-5 w-0.5`, pulsing on the theme's warm accent (`MessageBubble.svelte`), and its reasoning
block uses a dot of the same colour. Its sources sit under the answer behind a `border-t` with
a small heading and rounded badges. Its composer is borderless inside a `border-t` band, with
the input and the send control on one row.

Canonry's versions, in its own tokens:

- **T7**: the `in arrivo…` line goes. A streaming answer ends in a one-character-tall bar on
  the umber accent, pulsing on the fade token, which stops outright under reduced motion
  because `layout.css` already stops looping animations there (Q6). No copilot hue: this is
  the product telling you it is still writing, not marking what it wrote.
- **T8**: the composer loses its border and its own background and becomes the panel's bottom
  band, separated by a single `border-t`, with the send control inline. What made it read as
  pasted in was an opaque `bg-panel` box with its own outline inside a panel of the same paper.
- **T9**: the question becomes the turn's own heading rather than another line of small text,
  the answer gets the reading measure and the prose treatment it deserves, and the sources
  become a footer under a rule with a small label, so a turn reads as one block with three
  parts instead of five stacked paragraphs.

### T10 repeals "keep is the only write", and says what that costs

O3's fourth amendment said keeping is the only write, so that `ask/kept` is a history of
answers somebody chose rather than a transcript. Every turn therefore ends in a card with a
paragraph of disclosure and two buttons, which is a decision asked of the GM about every
sentence the copilot says. Used at any speed, that is noise, and the card is the loudest thing
in the panel.

So every turn is kept, automatically, and the card goes. In its place: one icon button per turn
that opens it on the Ask page, and the Ask page's history becomes the conversation list it was
always going to have to be. `kept_answer` gains a conversation id so turns group, because a
list of loose answers is not what a reader of a conversation wants.

**What this costs, stated plainly, because guardrail 5 is about exactly this:** the product now
stores every question a GM asks it and every answer it gives, rather than the ones they chose
to keep. The disclosure moves with the behaviour: the panel says it once, where it can be read
before anything is asked, rather than after every answer, and the settings and privacy copy
have to say it too. Deleting a conversation has to be possible for the same reason. Guardrail 1
is untouched: a kept answer is still not canon, and nothing here writes an entry.

### T11, and a floating panel's real cost

The dock is `fixed` at the bottom centre with `z-30`, and `main` reserves nothing for it, so on
the edit route it sits over the language control and on a short page it sits over the last
paragraph. A floating control that hides content is a control that makes you scroll to read
what it is covering.

The shell reserves the dock's height instead: the launcher and the open panel publish their
height, and `main` carries it as padding, so nothing is ever underneath either one. The phone
bar already does this, which is where the pattern comes from rather than being invented here.

### T12, and verifying the thing we claim

#380 added history and page context to the ask request and #381 sent them, and nobody has
demonstrated end to end that the panel holds a conversation: that turn three knows what turn
one said, that a question about the world rather than about an entry retrieves and answers,
and that the AI-off branch still degrades to a reading answer instead of pretending. This is
not a design decision, it is a verification I have not seen, so it gets an issue rather than a
paragraph, and it closes on evidence: a transcript of a real four-turn conversation with a
follow-up that only resolves if the history arrived.

### Where round fifteen lands

Epic [#427](https://github.com/fiorelorenzo/canonry/issues/427), one issue per decision. T10
owns the migration slot, and T7 to T12 land as one change because they are the same two files.

## Round sixteen, decided 2026-08-20

Twelve, and the one to read first is U10, because it ends an argument that has now cost three
rounds. S9 took C1's mark off an Ask answer. T4 took it off the proposal card. U10 takes the
hue out of the product: the tokens go, and the mark keeps the shape C1's own reasoning always
said was doing the work. Three rounds of "the violet does not belong here" is the product
telling us the hue was never the carrier.

The rest is one redesign, two settings, and eight defects, four of which are mine from
tonight.

| Id  | Question                                                                                 | Chosen                                                                                                                      |
| --- | ---------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| U1  | The relation catalogue page is unwatchable.                                              | **A page with a shape**, inside the settings shell, with the ten shipped labels readable and the GM's own types the subject |
| U2  | The Loremaster's voice is a textarea, next to a style catalogue with pictures.           | **Narration presets on the image styles' own pattern**, plus a custom voice                                                 |
| U3  | A new universe caps propagation at 25.                                                   | **No limit by default.** A world that already chose a number keeps it                                                       |
| U4  | The view control sits under the title's icon buttons, and its sentence is printed twice. | **Same row as the icon buttons, and the sentence is said once**                                                             |
| U5  | The aside's entry links do not preview, and it has its own scrollbar.                    | **They preview, and the page keeps the only scrollbar**                                                                     |
| U6  | A cover can be set from the gallery and never changed from where it is shown.            | **Changed where it is shown**                                                                                               |
| U7  | The history is a list of rows nobody can read, and a settled proposal is unreachable.    | **A readable list, and each revision links to the proposal behind it**                                                      |
| U8  | The editor shows a view control while you are writing.                                   | **Only in preview**                                                                                                         |
| U9  | The evidence popover is violet and its trigger says `Prova`.                             | **No hue, and a trigger that says what it opens**                                                                           |
| U10 | The copilot's hue keeps turning up where it does not belong.                             | **The tokens are deleted.** C1's mark keeps its dashed underline and its marker, hue-less                                   |
| U11 | The Ask page is a question box with one answer under it.                                 | **A conversation**, the shape ai-game's loremaster page proved                                                              |
| U12 | The entries search needs Enter, and offers three controls for two jobs.                  | **Filters as you type, with one clear**                                                                                     |

### U1, and what a catalogue page is for

The page is a back link, a header, and two tables: ten shipped rows with six columns each, then
the GM's own types with four action links per row. Every row of the shipped table carries a `DI
SERIE` badge saying what its own section already said, `cardinalità` reads `molti a molti` in a
column of its own, and the two entity-type columns wrap into two lines each. It is a schema
dump, and the GM's own types, the only part they can act on, are below the fold under it.

What that page is for: seeing what a relation between two entries can be called, and renaming
the ones this world made up. So the GM's own types come first and get the room, each row
carrying its label, its inverse and what it connects in one line of prose rather than four
columns. The ten shipped labels stay, below, as reference rather than as the subject: one line
each, no badge repeating the heading, and the cardinality said in words where it matters rather
than in a column that is `molti a molti` nine times out of ten.

It also moves inside the settings shell (#421) as the Canon group's own page, because a page
reached from Settings that does not look like Settings is a page you have to find twice.

### U2, and the pattern that already worked

S2 replaced a name and a prompt with six pictures, and the difference in how usable that
setting became is the argument for doing the same to the voice. A voice is harder to show than
a style, but it is not harder to name: a preset carries a name, a sentence describing how it
reads, and the prompt clause behind it, and instead of an example image it can carry an example
**sentence** rendered in that voice, which is exactly as informative and costs nothing to ship.

So `narration_style` follows `image_style`'s shape: shipped presets with a slug, a description
and an example line, a nullable universe id for the one custom row a world can write, and a
pointer from the universe. `loremaster_description` stops being the setting and becomes what
the custom row holds, so nothing already written is lost.

### U3, and a default that was arithmetic rather than taste

25 came from real arithmetic (`schema/universe.ts` has it: one plan is 1 credit plus 1 per
surviving candidate, so 25 bounds a save's worst case at 26 credits, 0.52% of an included
period). The arithmetic is still right and the default is still wrong, because it silently
truncates the propagation of a well-connected entry in the world's most interesting moment, and
the GM never learns what was dropped. Guardrail 7 is the reason this matters: a product that
says "here is what does not add up" must not quietly stop looking at 25.

New universes get no limit. **A universe that already carries 25 keeps it**, because that
number may have been chosen, and a migration cannot tell a default from a decision. The
settings copy has to say what no limit means for spend, since G11 says the product confirms
before it spends and this is the setting that decides how much one save can cost.

### U4, U5, U6, U7, U8, U9: eight defects, and four of them are mine

**U4.** The view control is on its own row under two icon buttons that now sit beside the
title, which wastes a row and puts the least consequential control in the most prominent
position again. It joins them on the title's row. And the sentence under it is printed twice,
which is my fault precisely: resolving the conflict between #444 (which lifted the control onto
the page) and #445 (which lifted it onto the editor's toolbar) I kept #445's `{:else}` branch,
which prints the sentence when the component does not own the control, while #444's page prints
it too. Whoever renders the control renders the sentence, once.

**U5.** #442 made the mention preview follow any link carrying `data-entry-slug` and wired the
sidebar's Recents. The aside's own relation links name entries too and never got the attribute.
They get it. And the aside has `overflow-y-auto` with its own `max-h`, so a long page has two
scrollbars side by side and the wheel does different things depending on which column the
pointer is over. The page keeps the only scrollbar; the aside scrolls with it.

**U6.** A cover can be set in the gallery and, once set, the only way to change it is to find
the gallery again. It gets an affordance where it is: hovering or focusing the cover offers
replace and remove, which is the same shape the placeholder already uses to offer upload or
generate.

**U7.** The history section lists revisions with no hierarchy, and a proposal that has been
accepted or rejected cannot be read anywhere afterwards. Guardrail 3 is about a proposal showing
its evidence, and a proposal nobody can find again shows nothing: each revision that came from
a proposal links to it, and a settled proposal is readable rather than gone.

**U8.** The editor shows the view control while you are writing, where there is nothing to
preview. It appears in preview mode only.

**U9.** The evidence popover, the thing guardrail 3 exists for, is drawn in the copilot's hue
behind a trigger that says `Prova`. `Prova` is what the word means in the code, not what the
reader needs: the trigger says what it opens, which is why the model thinks this sentence
belongs, and the popover reads as evidence rather than as a debug panel.

### U10, and taking the hue out rather than moving it again

Round eleven P1 measured this mulberry carefully and it has been rejected on three surfaces in
three rounds. The measurement was not wrong; the premise was. C1 = B's own entry says it: "C1's
shape signals, the dashed underline and the numbered marker, stay the primary carrier and the
wash is only ever support." A support that keeps drawing attention to itself in the wrong places
is not support.

So `--color-ai`, `--color-ai-bg` and `--color-ai-line` are deleted from `layout.css`, and every
site that used them takes the hue-less treatment: the mark keeps its dashed underline and its
numbered marker in the diff's own `--color-diff-line`, which is a value signal rather than a
hue, exactly as P3 chose for the diff. **Guardrail 2 is unaffected in substance**: AI text
nobody has accepted is still unmissable inside canon prose, by shape, and the deletion is
checkable rather than a matter of taste, because a `grep` for the tokens must come back empty.

The thirteen call sites are not all C1's mark: some are chrome around AI output (the quota
meter, the world pulse, the argument pane, a badge in the media gallery). Those simply stop
being tinted. Only the mark itself needs a replacement, and it already had one.

### U11, and the page the dock has outgrown

The Ask page is still a question box with five detail levels, one answer, and a keep card that
T10 already deleted from the dock. Meanwhile the dock holds a real conversation and every turn
is kept with a conversation id. The page is now the smaller surface, which is backwards: it is
the one with room.

It becomes a conversation, on the shape ai-game's own loremaster page proved: the turns as a
message list, the GM's question right-aligned and the answer as prose with its sources under
it, the composer at the bottom, the empty state offering questions rather than an empty box.
Opening a turn from the dock lands in the conversation it belongs to rather than in a page
showing one answer, and `ask/kept` stops being a second list of the same thing.

The detail levels stay, because C8 chose five and the page is where they live; they belong
beside the composer rather than under the answer.

### U12, and a search box with three controls

`type="search"` gives the field the browser's own clear cross, #398 added a magnifier submit
and a `Cancella ricerca` link beside it, so there are three affordances for two jobs and the
cross is drawn by Chrome in a style nothing else on the page uses. The field filters as you
type, debounced, updating the URL so the result stays linkable and the back button still works;
the submit goes, since there is nothing left to submit; and the clear is one control in the
product's own shape.

What must not change is that it still works with no JavaScript, which is why #398 built it as a
form: the form stays, with the debounce as an enhancement over it rather than a replacement.

### Where round sixteen lands

Epic [#449](https://github.com/fiorelorenzo/canonry/issues/449), one issue per decision. U2 and
U3 land together because they are one migration.

## Round seventeen, decided 2026-08-21

Sixteen rounds of this file were written the same way: I used the preview, disliked some things,
and wrote down what to do about them. Round seventeen is the first one that started from an
audit instead. I set up a world the way a real one looks (a save that produced a real
propagation plan, a finished Obsidian import, three covers, a two-turn conversation, one
accepted proposal and one rejected one) and rendered every surface of the app at 390, 768 and
1440, in both palettes and both locales, then read the sheets.

The reason is the beta. Somebody who is not me has to be able to sit down with this, and the
audit found the shape of the problem: the product is mostly right in the small and incoherent in
the large. Sixteen rounds of local fixes have left the title of a page landing in seven
different vertical positions, sixty-six arbitrary font sizes in thirty-four files, the flagship
inbox showing three empty rows, and the primary onboarding path crashing in the browser.

Four of the eight were decided from drawn options, the first time in this set that the options
were rendered as working UI on a URL rather than as a file, because Lorenzo answered them from a
phone. The other four had no drawing worth making: they are a defect with three plausible
answers, and the argument is in the prose.

| Id  | Question                                                                                            | Chosen                                                                                                                             |
| --- | --------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| V1  | The title of a page lands in seven vertical and six horizontal positions. What holds a page?        | **B, one header band and three declared widths.** Every route opens with the same band; the body declares reading, working or wide |
| V2  | The proposal inbox is three rows saying almost nothing.                                             | **A, the inbox is the queue.** Every waiting proposal, its diff, accept in place                                                   |
| V3  | Sixty-six arbitrary font sizes, no type or elevation tokens, Tailwind's grey shadows on warm paper. | **B, one step up and flat.** Every size up a notch, a 12px floor, cards become hairline-ruled rows                                 |
| V6  | The GM's own accepted canon wears C1's "written by the AI, not accepted" mark.                      | **A, a change bar in the margin.** The mark goes back to being only for AI text                                                    |
| V7  | The players' index publishes the name of every entry, revealed or not.                              | **A, only what was revealed**                                                                                                      |
| V9  | The motion system exists and almost nothing uses it.                                                | **C, the widest of the three**: state changes, list arrival, navigation, and micro-interactions on controls                        |
| V10 | The reading room's serif is never downloaded, so it is a different face on every platform.          | **C, Literata, shipped with the app**                                                                                              |
| V11 | No click that reloads from the server gives any signal.                                             | **C, a progress bar plus a pending state on every form**                                                                           |

### V1, and what a page is allowed to decide for itself

The measurement is the argument. At 1440, across thirteen routes, the `h1` of a page sits at 32,
48, 52, 60, 64, 72 or 116 pixels from the top and at 288, 320, 464, 496, 520 or 608 from the
left; the widths are `max-w-3xl`, `4xl`, `2xl`, `xl` and `sm` with no rule behind which is which;
nineteen pages use `PageHeader` and seventeen write their own `h1`, one of them at 12px. Going
from Voci to Proposte moves the title 84 pixels down and 320 to the right. Nothing about that was
decided; it accreted, one issue at a time, which is exactly what it looks like.

B costs about seventy pixels of every screen and buys the thing that cannot be bought any other
way: the title cannot land anywhere else, because no page draws it. What each page still decides
is its width, from three named values rather than from Tailwind's ten: **reading** (44rem, an
entry, the docs, the privacy page), **working** (62rem, the inbox, the plan, the settings panes)
and **wide** (the entries table, table mode, the admin surfaces). A page picking one of three is a
decision somebody can review; a page picking `max-w-2xl` is a decision nobody made.

I rejected C, the title moving into the shell's own top bar, and it was the close one. It is the
only option where the content of every route starts at the same y by construction rather than by
convention, and the reason it lost is the actions: the band has to hold "Browse every entry", a
GM/players switch, two icon buttons, a type filter and a search field depending on the route, and
a 48px bar beside a sidebar cannot do that without becoming a second toolbar. A band that belongs
to the page can grow a second row; a bar that belongs to the shell cannot.

### V2, and why the flagship surface gets the biggest change in this round

The inbox is where this product either works or does not, and today it is three rows reading
`From: an edit to Corvin Ashe`, twice, identically, for two different plans, one of which is not
an edit at all but the audit's contradiction list. Two of the three rows carry a badge that is not
a button; the third carries a button. Nothing on the page says what is being proposed. On a
900-pixel window that is 240 pixels of content and 660 of paper.

A puts the proposals themselves on that page: each one a card carrying the entry it touches, the
reason in the copilot's own words, its diff, and Accept and Reject in place, grouped under the
plan that produced it, with C6's `j k a r u` queue running down the whole list. It is the shape
that makes SPEC 14's two metrics measurable, because the time from arrival to a decision stops
including a navigation.

Three things ride along and none is optional. A plan candidate whose diff has not been generated
has no diff to show, so it says so and offers the price rather than rendering an empty card, which
is the same thing #468 just fixed on the single-proposal route. The page has to survive forty
pending proposals, so the settled ones collapse and the groups are collapsible. And the import
review queue is the same surface with a type filter (D4 = B said so), so it stops being a pager
and becomes this: two screens that do the same job in the same shape, which is #480.

### V3, and the floor under everything else

Three measurements: `text-[10px]` appears 34 times, `text-[11px]` 27 times and `text-[9px]` three
times, across 34 files; `text-sm` appears 364 times and `text-xs` 278 against 21 of `text-2xl`;
and there is no type token and no elevation token anywhere in `layout.css`'s `@theme`, so a
component that wants a size reaches for an arbitrary value and a component that wants separation
reaches for Tailwind's default grey shadow on warm paper.

B is the answer that matches A1. The reading room separates with paper, rule and space, not with
floating cards: a card is a piece of paper lying on another piece of paper, and eleven of them on
one screen is a dashboard, which is what the proposal inbox and the settings pages currently look
like. So the sizes go up a step, 9px and 10px stop existing, 12px becomes the floor, and a card
becomes a row with a rule above it. The cost is real and accepted: a dense list fits fewer rows
per screen, and every page has to be looked at again.

The tokens are named by role, not by size, because that is the only thing that stops the next
arbitrary value: a label, a meta line, a body, a card title, a page title. Anything that needs a
size that is not one of those is a design question, not a CSS one.

#509 shipped the five tokens and migrated the sixty-six bracket values, which is the part it
verified. It never touched Tailwind's default scale, so a year later the tokens existed and 694
sites across 145 files still drew type off `text-xs` through `text-2xl`, and `--text-page-title`,
the one token #509's own table said it was replacing a component with, had zero uses. #621
finished it: 675 of those sites onto a role token, and the band's `h1` onto the page-title token
at last, which after X1 = A (#598) is the one place in the app a page title is rendered.

Sixteen sites kept their default utility, and they are three findings rather than sixteen awkward
cases: markdown prose needs a second heading level under the page title and the scale names one,
a display figure is not a text role, and a wordmark is drawn to its lockup. All three are design
questions in this decision's own terms, `routes/type-scale.test.ts` carries them in an allowlist
with a reason each, and #649 carries the question. That test is also why the default `--text-*`
namespace stays declared: clearing it would make the next default size a build error, which is
the only version of this that needs no test, and it cannot be cleared while sixteen sites still
need those utilities to resolve.

The other thing #621 found is worth more than the migration, because it means #509 had been
partly inert for a year without anybody being able to see it. `tailwind-merge` reads a `text-*`
suffix it does not recognise as a colour, so `text-label` and `text-muted` on one element are one
conflict and the token loses. Every `text-label` that reached the DOM through `cn` or through
`tailwind-variants` was being deleted: the entries table's own `<th>` measured 16px against a
token that says 12px, and so did every `Badge` in the app. It hid because those elements used to
ask for `text-xs`, which `tailwind-merge` does know is a font size, so the pixels were right for
the wrong reason. A token layer needs its merge function told what the tokens are, or the layer
is decoration.

A fourth group looked like it belonged on that list and did not, and the thing that settled it was
a screenshot rather than an argument. Three chrome surfaces draw a section heading with card
headings inside it, so when the section heading took `--text-title` the card heading under it had
nowhere to go, which is exactly the collapse #509 predicted. Leaving those nine on `text-sm` was
the first answer and it was wrong: once the body around them was 16px, a 14px card heading was
visibly smaller than the paragraph it headed, where on `main` the two had been the same 14px and
told apart by weight. They take `--text-body` with their `font-semibold` intact, which is the
run-in heading `AskAnswerRow.svelte` already shipped, and the ladder reads 18 / 16-bold / 16. A
role token is not a size, and a heading is allowed to be body-sized; what it is not allowed to be
is smaller than its own paragraph.

### V6, and a mark that says the opposite of what is true

`entryMarking.ts` marks the sentences of an entry that a pending proposal would change, with C1's
dashed underline and its numbered margin marker. C1's mark means, in the spec's own words, AI
wording that nobody has accepted. The sentence wearing it is the GM's own canon, already
accepted, and the proposed wording is somewhere else entirely, in the diff. So the one signal
this product cannot afford to get wrong is pointed at the wrong text.

There is a second cost nobody filed: a marked paragraph is rendered through the marking's own
escaper, which strips mentions to bare names, so an entry with a pending proposal silently loses
its links until the proposal is settled.

A change bar in the margin, on `--color-diff-line`, says what is actually true: something is
waiting here. It carries no claim about who wrote the sentence, it leaves the prose untouched, and
it is the same value signal P3 already chose for the diff, which is where the proposed wording
lives. Guardrail 2 is not weakened, because the text guardrail 2 is about is not on this page: it
is in the diff, and it keeps its mark there.

### V7, and a wiki that says something false

`/p/<slug>` lists every entry that is not `gm_only`, under the sentence "If it came up at the
table, it is here. A name in grey has been heard but not yet explored." On the seeded world that
is seventeen names over three revelations, so fourteen of them never came up at any table and the
page says they did.

E7 = C chose a gap page for an undiscovered entry, and a gap page is what a player reaches by
following a link they were given. Turning that into an index of every name is a different
decision, taken in code (`players.ts:47`) rather than here, and it publishes the shape of the
world: the party learns that a thing called The Smugglers' Ledger exists before they have heard of
it. For a GM that is the one thing a players' wiki must not do.

So the index lists what has been revealed. A gap page stays reachable by URL, because a player
following a link from a session log should get "you have heard of this and not explored it" rather
than a 404, and that is exactly what E7 built it for. The cost is accepted: at the start of a
campaign the players' wiki is nearly empty, which is true, and a wiki that is honestly empty is
better than one that is dishonestly full.

### V9, and going one step further than I recommended

I recommended B. Lorenzo took C, which adds micro-interactions on controls to the list: a button
that responds to being pressed, a card that lifts under the pointer, the accept mark drawing
itself, the streaming cursor pulsing. The risk with C is the one its own option said out loud, that
a wiki starts to feel like a consumer app, and the answer is that Q6's rule 4 is unchanged and
still decides every individual case: **nothing on a canon reading surface, nothing that delays an
action behind its own animation, and nothing that moves while a model is already making the reader
wait.** C widens where motion is allowed to appear; it does not widen what motion is allowed to
interrupt.

Two specific limits, so this does not have to be re-argued per component. A list arrives in
cascade only on a working surface (the inbox, the entries table, the review queue), never on an
entry or on the players' wiki, because Q6 calls that "text on load" and refuses it. And every one
of these runs on the two existing duration tokens: C is not a licence to add a third.

### V10, and shipping the face we chose

`--font-sans` is `Iowan Old Style, Palatino Linotype, Palatino, Book Antiqua, Georgia, serif` and
nothing is downloaded, so A1's reading room is drawn in Palatino on a Mac, Georgia on Windows,
DejaVu on Linux and Noto on Android. Measured on this box: all three of the named faces resolve to
the same generic fallback, so the product Lorenzo designed is not the product most of its readers
see.

Literata, self-hosted, variable, OFL, around 45 KB. It was drawn for long-form reading, which is
what this product is, and it is warmer on paper than Source Serif 4, which was the other
candidate. The mono face stays as it is: G2 already exempted identifiers and code, and a
downloaded mono buys nothing.

Two obligations. It is self-hosted, not loaded from Google's CDN, because guardrail 5 is about
which company sees a request from a page holding campaign content and a font CDN is exactly that.
And it ships with `font-display: swap` plus a preload, with the current stack as the fallback, so
the first paint is the old face rather than no text at all.

### V11, and the cheapest thing in this round

`navigating` is not read anywhere in the app. Every server-loaded click, which is most of them,
gives no feedback at all while a loader talks to Postgres and Qdrant. And nineteen of the forty
forms do not use `use:enhance`, so a submit is a full page post with a button that looks idle
until the page changes under it.

A progress bar is one place in the code and covers every route that exists or will exist. The
pending state on forms is the half that matters more, because a form in this product often has a
model behind it, and the difference between "nothing happened" and "it is working" is where a
beta tester decides the product is broken. Both are in Q6's rule 4 already: a state that changed
where a reader would otherwise wonder whether their click registered.

### The nine defects this round found that needed no decision

Filed and fixed in the same day as this file's own entry, under epic #466: the import review page
crashing in the browser with `Buffer is not defined` on both of its routes, which is the whole of
D7's onboarding path (#467); a proposal with no diff rendering as a deletion of the entry's own
canon, with no accept and no reject (#468); `--color-muted` at 4.13:1 and prose links at 1.31:1,
both under AA and both systemic (#469); table mode shipping `stream: 0 events received` to the GM
next to an empty state naming an action with no control (#470); the app having no error page at
all, so a mistyped URL drops the reader into account mode with no way back (#471); the forced-open
evidence popover covering the diff it exists to explain (#472); six labels that say something
untrue or say it twice (#473); and the accessibility floor, six pages with no `h1`, two `main`
landmarks on the dev galleries, an unlabelled column and an unreachable scroll region (#474).

### Where round seventeen lands

Epic [#466](https://github.com/fiorelorenzo/canonry/issues/466). The nine defects landed first,
because two of them were P0 and one of them was the front door. The eight decisions land in two
waves after them: V1, V3, V10 and V11 first, since they are the floor everything else stands on,
then V2, V6, V7 and V9 on top of it.

## Round eighteen, decided 2026-08-22

Round seventeen shipped in one day and Lorenzo used the deployed preview the same evening. What
came back was three defects and three surfaces, and the split matters: the defects were mine, two
of them regressions from that day's own work, and the surfaces were the ones round seventeen never
touched. "Bruttissime e inutili... rivediamo completamente i flussi, il design, tutto. ripartiamo
da zero praticamente."

The three defects are fixed in #527 and needed no decision. They are recorded here because two of
them are the cost of a decision taken carelessly, and that is worth keeping: T11's reserve, which
#488 moved from the scrollable content into `main`'s own box, was right for the launcher and wrong
for a panel that grows to 70vh, so opening the dock cut the page instead of covering it; and V1's
sticky band sat 32px below the scrollport's edge because `main` owned the top gutter and a sticky
offset resolves against the padding box, so content scrolled through the strip above it. The third
was older and worse: the sidebar counted a pending proposal the inbox structurally could not show,
because both of its queries start from a plan and `packages/warm` writes one without.

The three surfaces were decided from an interactive artifact rather than from drawn stills, which
is new in this set and is the right shape for what was being asked: two of the three questions are
about a _flow_, and a still image cannot show one. The options were built as working HTML with real
controls and served over the tailnet, so the mocks could be used rather than looked at.

| Id  | Question                                                                           | Chosen                                                                                                                                             |
| --- | ---------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| W1  | Table mode is unusable. What is on the screen while people are at the table?       | **A, the board.** One screen: the place and its brief, the people present each with theirs, a persistent action bar. Nothing hidden behind a name  |
| W2  | The players' wiki is an alphabetical list of three names. What does a player read? | **A, the campaign diary.** The index is the sessions, newest first, each carrying the GM's own prose and what the party learned that night         |
| W3  | The Ask page and the dock are the same surface twice. Which one is which?          | **B, the notebook.** The dock is where you ask; the page becomes the searchable record of what you asked and what it answered. **U11 is reversed** |

### W1, and the finding that decided it

The complaint was that table mode is ugly and useless. The measurement is that it is _empty of
what it already owns_. `packages/warm` pre-computes and pays for, before a session starts: a
two-line `brief` per place, a `context_pack` over its neighbourhood, three `npc_draft` proposals,
an `ambient_pack` of audio layers, and a `portrait` per pinned NPC. The two-hop neighbour query
answers in under 100ms on a warmed place. And what a pinned character's card shows is the
initials, the name, the type, and the line "warm brief as of 40 seconds ago": it tells the GM a
brief exists and does not show it to them. `AmbientPlayer` is in the page and wired to nothing.

So the rebuild is not a layout exercise. **The card is the brief.** The place carries its own,
each person present carries theirs, the ambient pack has a control, and everything the copilot
already wrote is on the screen without a tap.

**This rejects E3, and says why.** E3 = C chose a two-tier quick-action dock and it was never
built; the artifact drew it faithfully as direction C. It loses on the one constraint that governs
this surface: at a table an extra tap is not friction, it is the moment a GM stops using the
product and goes back to their notes. Three actions do not need a dock, and a dock hides the
proposals that arrive during play behind a name (G8 wanted them quiet, not invisible). If the
action repertoire ever reaches eight, C is the answer and this entry is where to find it.

**The phone gets B's shape rather than A's.** Below 640px the board becomes the deck: one card at
a time, large enough to read from a metre, with the rest as a thumbnail strip. That is not a
compromise, it is the same content at the size a phone beside a screen can actually be glanced at,
and it is what E4 = A's bottom tabs were reaching for.

What does not change: E2's progressive arrival with no spinner and no promised time, G7's live
reveal for what the GM taps, G8's silent inbox with the count riding on the way out.

### W2, and the data that was being thrown away

Every `revelation` row carries the **session** it happened in and a timestamp, and every session is
an entity with a body the GM wrote: "The party arrived in the Lantern Quarter and started asking
questions about Aldric Vane." So the wiki can tell the party what happened, session by session, in
the GM's own words, with no model call and no new column. What it does instead is sort the revealed
names alphabetically, which is what V7 left behind yesterday when it stopped the index publishing
every name in the world: honest, and not a place anybody wants to spend time.

The diary is the index. Sessions newest first, each with its own prose and the entries, facts and
relations revealed in it, and an entry's own page says which session it was learned in.

**Guardrail 6 gets harder here, not easier, and that is the part to get right.** A session's body
is canon prose like any other, so it can carry `:::secret` and `:::gmnote` fences, and publishing
it means passing it through the same player-visible filter every entry body already goes through
(`isPlayerVisibleSpan`, #322) rather than a new one. A session that has not been revealed does not
appear at all: it is an entity, and E7's rule about unrevealed entities does not stop applying
because the surface changed shape. The leak test gains a needle per case.

E7 keeps the gap page: a player following a link out of a session log to something they have heard
of and not explored still gets "you have heard of this", not a 404.

### W3 reverses U11, three days after it was taken, and here is what that costs

U11 made the Ask page a conversation on the shape ai-game's loremaster page proved. R5 had already
kept the dock's conversation across a navigation, and T10 had made every turn kept automatically.
The three together produced what Lorenzo was looking at: two conversation surfaces over one data
model, with the page being the one that has more room and less to do.

The visible symptoms are real and measured: on the seeded two-turn conversation at 1440x900, 145px
of pinned disclosure, about 550px of source cards, and the answer above the fold, because the list
is scrolled to the bottom of the last turn and the bottom of a turn is its sources. But polishing
those leaves the duplication in place, and the page would go on being the worse copy of a panel
already under the GM's thumb.

So each surface gets one job. **The dock asks**: it keeps R5's conversation, T10's automatic keep,
S11's composer, all of it. **The page remembers**: a searchable record of what was asked and what
came back, one row per answer, expandable, with its sources under the one you opened. `ask/kept`
stops being a second list of the same thing because the page _is_ that list.

What this costs, plainly. U11's own argument was that the page is the surface with room and the
dock had outgrown it, and that argument was right about the room and wrong about the job: room is
what a record wants, not what a chat wants. Somebody who wants to type a long question now types it
in a 400px panel, which is the real loss and is accepted, because the alternative is two places to
have the same conversation and no way to find either one afterwards. C8's five detail levels stay
with the composer, in the dock. G5's source panel stays what a source click opens.

The one thing this decision does not answer is search quality: `kept_answer` holds the question and
the answer as text, so a substring search is free and a ranked one is not. Free is what ships;
if a GM with three hundred answers finds it thin, that is a measurement for later, not a guess now.

### Where round eighteen lands

Epic [#528](https://github.com/fiorelorenzo/canonry/issues/528), with #529 (W1), #530 (W2) and
#531 (W3). The defects landed first, in #527, because two of them were mine from the day before.

## Round nineteen, decided 2026-08-22

No new questions were put to Lorenzo this round. Round eighteen's three rebuilds landed and the
work left was the list of things already filed against them, so this is a record of what was
fixed and of the two findings that came out of walking the product rather than reading it.

**The product was walked as a brand new account, and the first screen was the weakest one.**
Signing up on an empty database and looking at what the app shows first found onboarding rendering
three starts as a `sm:grid-cols-3` grid of bordered cards with `text-sm` headings, so at 1440 the
whole decision sat in the top third of the viewport in three narrow columns while the same markup
read well on a phone because it stacked. V3 = B had already decided against that shape and this
surface never got the pass, so the starts are rows now (#548, #549). The lesson worth keeping is
the method: a decision that is applied surface by surface leaves the surfaces nobody re-opened,
and the ones nobody re-opens are the first-run ones, because a developer with a seeded world never
sees them.

**One horizontal gutter, four shells that did not know it.** Round eighteen moved the page's top
gutter into `PageHeader`'s band and had the band bleed the horizontal one back out, which cancels
against the `px-4 md:px-8` `AppShell` supplies. Measuring `scrollWidth` against `clientWidth` on
every route at three widths found four shells that supply a different gutter or none: the error
page, `/docs`, the signed-out settings panes, and the players' wiki on `px-6`. Every one of them
scrolled sideways at desktop width and nobody had noticed, because nobody scrolls a page sideways
on purpose. Fixed in #547 by making the shells agree with the band rather than softening the band,
so there is still one contract. `ErrorPage.svelte` also had no `main` landmark at all when signed
out, which the same wrapper fixed.

**The mention-and-fence family is closed, and it was five surfaces rather than one.** #523 named
the Ask source chip. #544 put `stripMentionSyntax` on every surface that quotes a stored statement
as prose, and missed one chip sitting between two it fixed. #555 then found the real cause upstream
of all of them: `searchOwnCanon` picked its sentence with `splitIntoSentences`, which knows nothing
about a `:::secret` fence, so a marker could join whichever sentence sat beside it. Two more gaps
turned up on the way, the G5 side panel endpoint printing an entire body as raw text and
`FactsPanel`'s source excerpt having no strip while the line above it did. #556 carries the same
cause in `audit.ts`. The durable point: a display bug whose fix is one function call at one call
site is almost never one call site, and the grep for the rest of the family is the actual work.

**A rule enforced by grepping comes back.** #506 was the fourth issue to fix the same three
classes on an inline link by hand, and the count of remaining sites was sixteen across twelve
files. That is what #551 is for: one component, so the next one cannot drift silently.

### Where round nineteen lands

#547, #549, #550, #552, #553, #554, #555 on `main`, closing #355, #506, #524, #525, #526, #537,
#545 and #548. Open behind it: #551 (one inline link), #556 (the audit path's own fences), #543 (a
place's context pack, with a loader behind it) and #537's sibling findings. #479 stays deliberately
untouched, because an import proposing a duplicate is prompt and matching work to measure with
`packages/bench`, not a UI correction.

## Round twenty, decided 2026-08-23

One question, and it is the first one in this set that amends a decision from a round that
already shipped rather than answering something new. It was drawn rather than argued, in
`docs/ux/x1-band-and-body-alignment.html`, deleted 2026-08-23 and readable in git history at `c84c8f8`, because it is a geometry and a paragraph cannot
show one.

| Id  | Question                                                                                                                                              | Chosen                                                                                                                          |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| X1  | V1's band is flush against `main`'s gutter and the body centres inside it, so a page's title and the first line of its prose disagree by up to 336px. | **A, the band takes the body's width.** It is a header over the column, not a full-width frame. The paper still spans the shell |

### X1 amends V1, and makes one number zero instead of smaller

V1 = B settled two things in one answer and never said how they relate. The band is rendered
as the first thing a route draws, with no wrapper around it, so it sits against `main`'s own
gutter; the body is wrapped in `mx-auto max-w-reading` or `max-w-working`, so it centres
inside that same gutter. Both halves do exactly what V1 says. What nothing said is where the
title of a page is in relation to the first line of its prose, and the answer the code gave
was "it depends".

The measurement is the argument, and the first thing it corrects is the issue that filed it.
That issue measured three `reading` routes and found 336 on all three, which reads as a
constant and is not one. The offset is `max(0, (available - cap) / 2)`, so it varies with the
width a page declared, with whether the route sits inside the app shell, and with the
viewport. Measured on the branch, over thirty-five URLs covering all thirty-one call sites at
four widths, signed in and signed out, it took six distinct values:

| Shell                                            | Declared | Cap | 1440 | 1280 | 768 | 390 |
| ------------------------------------------------ | -------- | --- | ---- | ---- | --- | --- |
| no sidebar (`/p/`, `/u/`, `/privacy` signed out) | reading  | 704 | 336  | 256  | 0   | 0   |
| no sidebar (`/settings`, account mode)           | working  | 992 | 192  | 112  | 0   | 0   |
| app shell (`/privacy` signed in)                 | reading  | 704 | 208  | 128  | 0   | 0   |
| app shell (the inbox, an entry, Ask, settings)   | working  | 992 | 64   | 0    | 0   | 0   |
| app shell (the table, table mode, admin)         | wide     | -   | 0    | 0    | 0   | 0   |

Three things read straight off that, and each one changed an option's argument rather than
decorating it. Every `wide` route already agreed, at every width, because a body with no cap
starts where the band starts: seven of the thirty-one call sites were already the thing A
makes universal. Nothing disagreed at 768 or below on any route, because the cap stops biting
before the gutter does. And of the nineteen `working` call sites, seventeen disagreed by 64 at
1440 and by nothing at 1280, `/settings` by 192 and 112 because account mode draws no sidebar,
and `works/[work]` by nothing at any width because it renders inside its own tree pane. That
is what made B, flush left on `reading` pages, the wrong shape: it closes five call sites and
leaves nineteen misaligned at desktop width, and it gives up A1's centred measure on exactly
the surfaces the reading room is for.

One cell of the artifact's own table is wrong, and it is worth saying so rather than leaving
two documents to disagree quietly: it put `working` with no sidebar at 0 for 1280, and the
measured value is 112. Available at 1280 with no sidebar is 1216 and the cap is 992, so the
offset is 112. Nothing in the argument turns on it; the option ordering is the same either way.

So A, and the band is from now on a header over the column. It keeps its full-width paper and
its rule, because that paper is what round eighteen's #527 needed: the band bleeds `main`'s
gutter and re-adds it precisely so a sticky band's own paper reaches the scrollport's edge and
content cannot scroll through a strip above it. What moves is the band's content, onto the
same cap the page declared for its body. It also finishes a rule the band was already half
following, since its `description` was capped at `--container-measure` while its `h1` was
flush, by an earlier decision nobody wrote down as one.

C was the honest alternative and it lost on its own sentence. Writing down "the band is a
full-width frame that belongs to the route" means writing down that the frame sits 0, 64, 112,
128, 192, 208, 256 or 336 pixels from its content depending on where you are standing, and a
frame at a varying distance from its content is not a frame. It would also have left
`/u/<handle>` looking like a defect to everybody who has not read this file, which is where
the question came from in the first place: `/privacy` is 3986px of ink and `/u/lorenzo` is
104px in a 900px viewport, so the profile did not get this wrong, it is the only page with too
little ink to hide it.

**What this costs in code, and the part of V1 it really repeals.** The band needs the width
and the body owned it, so `PageHeader` and `PageBody` are now one `Page` taking `width` once,
with the band as an internal component. The other shape was the same prop on both halves at
the same thirty-one call sites, and it was refused for one reason: it lets a route give its
band one width and its body another, and nothing but a reviewer would catch it. That is a real
loss of independence between the two components and it is the right loss, because the
independence is what produced the 336 in the first place. What V1's structural guarantee was
actually about survives untouched, because it was never that the band ignores the width: it
was that no page draws its own title, and none does.

Two routes had already declined `PageBody` and applied the width token to their own element,
the entry editor because `MarkdownEditor`'s `fill` needs an unbroken `h-full` chain and an
auto-height wrapper breaks it, and a work node because its body is a flex row beside a
fixed-width aside. Both now take a `bodyClass` for the layout and no width at all, so the two
places a width used to be spelled twice are down to one. `page-width.ts` is the only file in
`apps/web` that spells `max-w-reading` or `max-w-working`, and
`page-header-offset.test.ts` fails if a second one appears or if any route but the component
gallery draws the band on its own.

**And one correction to the artifact's own cost list.** It said two bands' actions move inward
by 64px at 1440, the entry page's and `/dev/ui`'s. Measured, it is one: the entry page's write
controls and audit badge move from a right edge of 1408 to 1344, and `/dev/ui`'s own band
carries no actions at all. The gallery's _demo_ band does, and it does not move either, because
it is drawn inside a 972px box that never reaches the 992px cap. Every other cost the artifact
listed held: the seven `wide` routes are pixel-identical before and after at 1440 and 1280 in
both palettes, and every existing screenshot in `docs/ux` showing a `reading` or `working`
route is out of date as of today.

### Where round twenty lands

[#598](https://github.com/fiorelorenzo/canonry/issues/598), one commit across the layout shell
and its thirty-one call sites. [#621](https://github.com/fiorelorenzo/canonry/issues/621), the
role-named type scale, was held until this landed because it touches the same two components.

## Round twenty-one, decided 2026-08-25

Ten findings from one pass over preview, filed as #788 to #797 under the epic #787. These were
not drawn: every one either amends a decision whose replacement Lorenzo specified himself in
the session that filed them, or fixes a surface against decisions that already exist. Rows are
added here by the wave that implements them; the prose stays short on purpose.

| Id  | Question                                                                                                                                                                                                                                                                            | Chosen                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Y1  | The world home is reachable only through the switcher and the entries page's back link.                                                                                                                                                                                             | **A pinned home row in the sidebar, above the seven** (#788). A2's cap counts the seven places, not this row, the way it never counted the switcher. O1's back link on the entries page is removed rather than kept as a second convention. The nav order becomes Entries, Proposals, Table, Players, Works, Import, Settings, the order of actual use rather than the order the artifact drew                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Y2  | The entries table loses its column headers to the scroll, and sort lives in those headers.                                                                                                                                                                                          | **The header sticks under the band** (#789). `Page` republishes the band's measured height as `--page-band-h`; the entries table leaves `TableScroll` (a scroll container would capture the sticky) for an `overflow-clip` wrapper                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Y3  | The Ask answer panel's guardrail 5 disclosure stood as a full paragraph on every render, in both the dock and the record page, and each citation was a bordered, rounded-full pill under its quote.                                                                                 | **An info button opening a popover, and a plain-link citation list** (#797). `QuickAsk.svelte`'s standing paragraph and the Ask record page's own copy both become an info button (`disclosureLabel`/`noteLabel`) that opens a `Popover` carrying the same text and the same privacy link - guardrail 5 stays satisfied, the full text is one click away, it no longer takes a permanent row. Each citation drops its bordered pill for the app's own quote treatment plus a plain inline link (#551) under it, own canon or indexed said in text rather than a badge. `sourcesEmpty` drops its call-to-action sentence and keeps only the one fact guardrail 2/3 need it to carry: general knowledge, not your canon                                                                                                                                                                                                                                                                                                                                                              |
| Y4  | The relation catalogue lived at `/w/[universe]/settings/relations`, one level under a page nobody would guess to look, felt from nowhere a relation is actually read, and its list read like a debug table.                                                                         | **A first-class route, `/w/[universe]/relations`, restyled to the product's own table conventions** (#795, amends U1's "inside the settings shell" clause). Linked from both the Settings page's Canon group and the Entries surface now, not from Settings alone; the old path 308-redirects. `RelationTypeTable` trades U1's `<ul>`/`<li>` list for a real `<table>` per section (own types, the shipped ten), with a `Uses` column replacing the old `usageCount` sentence - the rest of U1 holds: own types keep the room and every action, the shipped ten stay a compact read-only reference below with no badge repeating the heading The redesign (LOR-1231) will change what the catalogue holds, not where it lives.                                                                                                                                                                                                                                                                                                                                                     |
| Y5  | The universe settings page's own nested rail (S1's own shape) never earned the column next to the sidebar's nav for three groups on one page, and the page scrolled roughly 650px past where its content actually ended.                                                            | **The rail goes, the three groups become plain `h2` sections carrying S1's own unset mark, and the scroll is fixed at its source** (#794, amends S1's rail half). `UniverseSettingsRail`/`SettingsShell`'s two-pane layout drop from `w/[universe]/settings/+page.svelte`; `SettingsShell` stays for the six account panes, whose rail is real route links (`SettingsNav`), not anchors. The scroll was never page-specific: `AppShell.svelte`'s `<main>` (`overflow-y-auto`) was `position: static`, so it was never a containing block for its `position: absolute` sr-only descendants (every hidden legend, radio, checkbox a form anywhere hides visually) - the same defect #652 already named for a horizontal scroller. Their CSS static position fell back to the document root, and the outer window inherited however far down the last one fell in the fully unclipped flow. `relative` on `main` fixes it for every route. Measured on this page: `documentElement.scrollHeight` 1555 to 900, an 812px scrollport holding 2422px of real, correctly-scrolling content |
| Y6  | Each narration style card's example sentence (issue #451, decision U2) sat small and italic, always English regardless of the reader's own interface locale.                                                                                                                        | **Body-size, non-italic text, coalesced through `narration_style_label`'s own per-locale table the same way the preset's name and description already are** (#796). `narration_style_label` gains an `example_sentence` column (migration 0056, Italian seeded for the five shipped presets); `listNarrationStylePresets` coalesces it against the shipped English row exactly the way it already coalesces name/description, falling back to English rather than showing nothing for a locale with no translation yet. The presets are DB rows with locale-keyed translations already (U2), so a DB column follows that model rather than growing a parallel i18n catalogue keyed by preset id. The universe itself carries no language of its own; the picker already threaded the signed-in reader's own interface locale into this same query for name/description, so the example sentence now reads that same signal                                                                                                                                                         |
| Y7  | `/w/[universe]/import`'s empty state was a bare "start an import" button leading to the same small file input, and the flow asked which playbook before it had ever seen the file: upload, then confirm the detected playbook, then a separate estimate screen, each its own click. | **File-first: the empty state is the drop zone itself, and confirm/estimate collapse into one preview screen behind a single "Start import" button** (#790). The drop zone (drag-and-drop plus click-to-browse, no-JS form fallback kept) posts straight to the existing `upload` action, which now runs detection and computes the estimate in the same round trip rather than waiting for a separate confirm click; overriding the detected playbook re-submits the same preview rather than opening a second screen. `packages/import` gained one narrow read, `importJobDocumentsSettled` (`estimate.ts`, alongside its existing unexported `checkpointedDocuments`), so the job review page can show a real per-document progress bar next to its proposal count; the poll that keeps it live tightened from 4s to 1.5s. `/onboarding/import`'s own upload -> confirm -> estimate steps are unchanged, out of #790's scope.                                                                                                                                                   |
| Y8  | The players page carried 64px of body padding and a boxed wiki card around one link.                                                                                                                                                                                                | **A compact row** (#791): copyable `/p/<slug>` pill, one Open action, the share hint as one quiet line; the revealed feed's rhythm is untouched.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Y9  | Table mode's opening had no honest not-started state, two ways to set the place, and an exit shown before any session existed.                                                                                                                                                      | **One sentence and one way to begin, a single mechanism to declare or change the place, and an exit that appears only once a session exists, stating its real consequence** (#792).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Y10 | Ambient sound and NPC drafts did not appear to work on preview.                                                                                                                                                                                                                     | **Rewired through the shared seam** (#793); it now writes a draft proposal and warm artifact rows. Ambient generation, unwired product-wide, is split out as #798.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |

## Builder's call (LOR-1230), December 2026, confirmed by Lorenzo on 2026-12-17

Decided by the agent that built LOR-1230 where the design was silent. Confirmed by Lorenzo on 2026-12-17; moving it means editing this row and saying so on LOR-1230. LOR-1231's calls follow, under their own heading.

| ID  | Question                                                                                                                   | Answer                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| --- | -------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| B1  | The entity type was a fixed six-value enum, so a GM had no way to say a tavern is a kind of place, and nowhere to add one. | **A first-class route, `/w/[universe]/kinds`, built like the relation catalogue it sits beside** (LOR-1230, same placement as Y4: linked from the Settings page's Canon group and the Entries surface). A GM adds a kind under an existing one, renames it, words it per language and deletes it while nothing depends on it; the shipped six are read-only. An entry of such a kind renders, files and filters as the kind above it: its chip counts only itself, the parent's chip counts it too, and covers, suggestions and the players' wiki use the parent's shape. Kinds are not proposals: a GM-initiated write, like the relation catalogue's. |

## Builder's call (LOR-1231), December 2026, confirmed by Lorenzo on 2026-12-17

Decided by the agent that built LOR-1231 where the card and the design were silent. Confirmed by Lorenzo on 2026-12-17; moving a row means editing it and saying so on LOR-1231.

| ID  | Question                                                                                                               | Answer                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| --- | ---------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| B2  | Does `relation_type` become `predicate`, or grow in place?                                                             | **It grows in place and keeps its name.** Every reader of the table (the resolver, Ask, propagation, the players' wiki, the activity feed, the import) stays where it is, and the rename would have moved all of them for a word. `allowed_from` is the predicate's domain and `allowed_to` its range, already kind keys that admit their descendants. The new columns are `inverse_of`, `symmetric`, `transitive`, `functional`, `temporal`, `object_kind` and `value_type`; a row from before reads as an entity predicate with none of them, which is what it meant. SPEC's `predicate` row says so.                                                                                                                                                                                                                                                                                                      |
| B3  | A GM's predicate: a direct write like rename and widen, or a proposal?                                                 | **A proposal, as the card says, with the author's reason as its evidence.** The relations page gains "New predicate", which writes a pending `relation_type_new` proposal (trigger `manual`, author `human`, patch `origin: 'gm'`) in a plan of its own, and it joins the catalogue when the GM accepts it in their proposals. A reason is required and the card shows it under "Your reason", with who wrote it; there is no sentence to quote, so the author's own words are the evidence (guardrail 3). It stays out of the accept rate, which measures what a model proposed. The import resolver's `relation_type_new` never carries a characteristic: what it creates is the plain entity predicate it always created, so no model sets one (guardrail 1).                                                                                                                                             |
| B4  | Which characteristics does the shipped catalogue carry, and does it gain attribute predicates?                         | **The ten keep their meaning and gain only what is true of them in any world.** Temporal: every one but `parent_of` (a birth does not end). `located in` and `part of` are functional. `part of` is transitive (containment). `ally of` is symmetric, its own inverse. No shipped inverse pairs (an inverse is a label on one row today) and no `enemy_of`: the mirror is LOR-69. No attribute predicate ships yet: a shipped key is permanent API, and the readings that would decide which ones are LOR-1233's. A GM can propose a literal predicate meanwhile.                                                                                                                                                                                                                                                                                                                                            |
| B5  | The design's `status: dead` is functional: one value per subject at any moment. Can a literal predicate be functional? | **Yes, with `many_to_one`.** The card's list of what only means something between two entries was `symmetric`, `transitive` and an inverse; `functional` is not one of them, since "one value per subject" is exactly what a status is. A literal predicate may be functional and temporal; it carries no `symmetric`, `transitive` or `inverse_of`, refused in the database and the form. A functional literal with several values per subject (`many_to_many`) is refused by the functional cardinality rule like any other.                                                                                                                                                                                                                                                                                                                                                                               |
| B6  | Which other combinations are contradictory?                                                                            | **Five, each a CHECK or trigger and a sentence in the form.** A symmetric predicate has one cardinality that reads the same backwards (`one_to_one`, `many_to_many`) and the same kinds at both ends; a functional one has a cardinality that takes one at the subject end (`one_to_one`, `many_to_one`); a transitive one has a kind in both its domain and its range, by hierarchy (a domain of `tavern` and a range of `place` chains); a literal one is `many_to_one` or `many_to_many` and has no range; **an inverse pair swaps domain and range and reverses the cardinality** (`one_to_many` and `many_to_one` mirror, the other two are their own mirror), so widening one half widens the other. Every domain and range key must name a kind the universe can see. Functional and transitive together are allowed: functional constrains the claims written, and a derived one is not one of them. |
| B7  | How are inverse pairs written, and can a characteristic be edited later?                                               | **A pair is two rows pointing at each other, written in one transaction.** The form offers the universe's own entity predicates that have no inverse yet, and accepting writes the new row and points the chosen one back; the mutuality is judged once, at commit. A shipped predicate is never paired. Symmetric is the pair of one: `inverse_of` is the row's own id. **Characteristics are set when the predicate is created and not edited afterwards**: claims will rest on them, so changing one later is a new predicate and a merge. Widening a symmetric predicate widens both ends, and a fork of a shipped one carries its characteristics.                                                                                                                                                                                                                                                      |
| B8  | What does the form do with a combination that cannot be right?                                                         | **It refuses it where the choice is made, and says why, in the GM's language.** What only means something between two entries (symmetric, transitive, functional, an inverse, a range) is disabled and cleared when the predicate holds a value. What depends on how choices combine is listed beside the control as soon as it exists. What is merely unfinished (no domain yet) is said only after a submit attempt. The same function (`validatePredicate`) runs in the form, the action and the accept, and the database is under all three.                                                                                                                                                                                                                                                                                                                                                             |

## Builder's call (LOR-1246), December 2026, not yet confirmed by Lorenzo

Decided by the agent that built LOR-1246 where the design was silent. Not a decision of Lorenzo's until he says so; moving a row means editing it and saying so on LOR-1246. The page is `/auth/consent`, where an MCP client's authorization request lands after sign-in; its screenshots are in the PR.

| ID  | Question                                                              | Answer                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| --- | --------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Z1  | Which frame does the consent page wear, for a GM who is signed in?    | **The title page of sign-in and sign-up (I2), not the app shell.** One column in `AuthShell`, no sidebar and no dock: it is a step of connecting another application, reached from that application's window, and the chrome would offer a dozen ways to leave the decision half made. `AppShell` passes through on this one route for a signed-in account, and the page stays in the account's own language (it is not a public surface).                                                                                                                                                                                    |
| Z2  | How is the client shown, when anyone can publish a metadata document? | **As a claim, never a verification.** "NAME asks to connect to Canonry", then one line that it says it is a client served from HOST (the host of its metadata document, the one part of its identity it could not choose freely) and that Canonry cannot check who runs it beyond that address, and the host the browser returns to at the foot. No logo is fetched or shown, so the client cannot learn that the page was opened, and no "verified" mark exists: there is no allow list to back one.                                                                                                                         |
| Z3  | What is ticked when the page opens?                                   | **Every scope the client asked for, and no universe.** The scopes are what was asked, and the GM narrows them (a client that asks for `session:submit` and is not given it gets a token without it). The universes are what the GM hands over, so none is assumed: at least one has to be ticked, and Allow with none says so. One set of scopes applies to every ticked universe; the storage is one row per user, client and universe with its own scopes, so a later screen can narrow one without touching the others, but the page does not ask per universe.                                                            |
| Z4  | Who can connect an assistant to a universe?                           | **Its owner only**, the recorded owner or a member with the owner role, checked when the grant is written and again on every request. What an assistant reads goes to its provider under the owner's own terms (design, guardrail 5), and an editor or a viewer cannot give that consent for somebody else's world. The design's per-universe "connected assistants" switch, off by default, is not built here; until it is, ownership plus the GM ticking the universe is the whole gate.                                                                                                                                    |
| Z5  | What does the page offer besides Allow?                               | **Deny, and nothing else.** Two plain buttons in one form, no "allow all", no "remember". Deny returns `access_denied` to the client and records nothing. It is a plain POST with no script: the answer is a redirect to the client's own address (a loopback port, an `https://` callback, sometimes a custom scheme), which a full navigation reaches in every case, and the page works with JavaScript off like the credential forms beside it. The refresh token (`offline_access`) is not a choice; it follows the client's request. Access tokens last 15 minutes, refresh tokens rotate and a replayed one is refused. |
| Z6  | A signed-out GM opens the client's link: sign-in first, or an error?  | **Sign in or sign up, then straight on to the consent page.** The signed authorization request rides through `/auth/sign-in` and `/auth/sign-up` as a hidden field and in the link between them, and Better Auth resumes it once the session exists. The social buttons carry it through the Better Auth client plugin. A request whose signature does not match is not rendered at all: the page says it has expired and to connect again from the assistant.                                                                                                                                                                |

## Builder's call (LOR-1233), December 2026, confirmed by Lorenzo on 2026-12-17

Decided by the agent that built LOR-1233 where the card and the design were silent. Confirmed by Lorenzo on 2026-12-17; moving a row means editing it and saying so on LOR-1233.

| ID  | Question                                                                                      | Answer                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| --- | --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| B9  | What does a fact become, when a claim needs a predicate and a fact never had one?             | **A shipped `statement` predicate that takes a text value.** Key `statement`, labelled _statement_ and _affermazione_, a subject of any shipped kind, many values per subject, not temporal and not functional. It is the only attribute predicate that ships: which others the readings need is LOR-1299's to decide (B4 stands), and a shipped key is permanent API. A fact's sentence is the claim's value (tagged with the entry's language when it has one) and its span stays the claim's span.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| B10 | Do the migrated rows keep their ids?                                                          | **Yes: a claim takes the id of the relation or fact it replaces.** Every revelation, and anything else that remembered an id, keeps pointing at the same thing, and the migration needs no id map. `revelation.fact_id` and `relation_id` fold into `claim_id`, and `revelation.kind` is `entity` or `claim`. A revelation of a fact is still shown as a fact and one of a relation as a relation: the claim's object decides (a value or an entry), so no string and no surface moved.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| B11 | What are the sources of a claim?                                                              | **The design's five plus `proposal`.** `gm`, `reading`, `import`, `session`, `derived` are the design's; the card names an accepted AI proposal too, and an accept that is not an import (Ask, propagation, a tool) is neither a GM assertion nor an import, so it is `proposal`. `import` is a proposal whose trigger is an import job. `gm` is always `human` and those two always `ai_accepted`, both CHECKs. `session` and `derived` are in the type so LOR-1234 and LOR-1236 add rows and not a type; nothing writes them. A migrated relation is `gm` when a human wrote it and otherwise the source of the newest accepted proposal that matches its type and ends (`import` or `proposal`, linked through `proposal_id`); a migrated fact is a `reading`, since a fact was always an atomic statement with the span of its source text.                                                                                                                                                                                       |
| B12 | What is one claim, for uniqueness, before sources have their own references?                  | **One active claim per subject, predicate and object per `source_kind`; a value is also per revision and span.** The design says per source; with no source-reference columns yet, the kind is the grain, which is what "said in two places" needs (a GM assertion and an accepted proposal for the same edge are two rows) and keeps what the old `relation_type_from_to_key` refused (the same source writing the same edge twice). A retracted or superseded claim can be said again. Readers collapse an edge several sources say into one relationship: the relations panel, the players' wiki, the graph propagation scores and the entry counts (once per predicate, direction and other entry). The activity feed and the weekly pulse count events and not edges, so two sources of one edge are two lines and two changes: each is a thing that happened, at its own time. A merge keys the same way: only a claim the surviving type already holds from the same source is dropped, and a claim from another source moves. |
| B13 | Do the validity columns land here?                                                            | **No.** `valid_from`, `valid_to` and the in-world label arrive with the session ordinal (LOR-1234), which gives them a meaning, and the active-claim uniqueness gains them then. Adding nullable columns nothing reads would be a promise the schema cannot keep.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| B14 | When is a claim checked against its predicate, and what about the rows that predate the rule? | **On insert and on any update of what it says, by a trigger, and never retroactively.** The subject's kind in the domain, an entry object's kind in the range (both by the kind hierarchy), a value of the value type, the object the predicate takes, and both entries in the claim's universe. The rows the migration copies are copied before the trigger exists, so a relation the old rules let in (they were enforced at accept, not in the database) comes through unchanged and can still be retracted; a deployment may have some. `mergeRelationTypes` repoints claims, which re-checks them, so it asks first and refuses with a typed error naming how many would not fit; a value predicate that has claims cannot be merged onto an entry predicate. `functional`, `symmetric` and `transitive` are stored and not reasoned over (LOR-1236, LOR-1306): a second value of a functional predicate is stored.                                                                                                              |
| B15 | Does `proposal.kind = 'relation'` become `claim`?                                             | **No, not here.** A `relation` proposal is a proposal to assert a claim between two entries, and accepting it writes one (`source_kind` `import` or `proposal`, `proposal_id` set, `author_kind` `ai_accepted`). Undoing it removes the claim that names the proposal, and for a claim that migrated without its proposal, an AI-accepted one on the same triple that no proposal owns. A proposal kind for value claims arrives with the shared tools (LOR-1311), where `propose_claim` needs it.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| B16 | What reaches players, now that a value is a claim too?                                        | **What reached them before, and nothing new.** A revealed claim shows as a fact on the players' wiki only when its object is a value and it has a span that sits wholly in player-visible text (#306's `isPlayerVisibleSpan`, unchanged); a value claim without a span is not published yet, because there is no source sentence to check against a fence, and the reading cards decide how those are shown. `publishWorld` reveals claims between published entries, as it revealed relations, and still never a fact. A claim reaches a player only through a `revelation` row, as before.                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| B17 | Does a re-import, an export or Qdrant read relations or facts?                                | **No, and nothing moved there.** The merge engine of SPEC §6.4 writes entry fields, aliases and entity source refs, and an import's relations reach canon only through their own accepted proposals; an export is one file per entry; the vector payloads carry an entry's chunks. The guardrail 1 exceptions are unchanged: this card adds no writer that bypasses an accept, and a reading (the second exception) has no writer until LOR-1299.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |

## Builder's call (LOR-1234), December 2026, confirmed by Lorenzo on 2026-12-17

Decided by the agent that built LOR-1234 where the card and the design were silent. Confirmed by Lorenzo on 2026-12-17; moving a row means editing it and saying so on LOR-1234.

| ID  | Question                                                         | Answer                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| --- | ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| B18 | Where does a session's ordinal live, and who gives it?           | **A column on the entry, given by a trigger.** `entity.session_ordinal` is set for an entry whose kind is `session` or under it and null for every other, so a GM's own kind of session numbers like the shipped one. A session created without one gets the next number in its universe (`entity_session_ordinal_trigger`), which is past every ordinal a session has and every session number a claim's interval names, so the number of a session that was deleted is never handed to a new one that the claims it ended would then mean. Because it is a trigger every writer gets one (the import, an accepted draft, the fixture, a test); a unique index per universe refuses a repeat, a session cannot lose its number and nothing else can have one. A table of its own was rejected: the number is one attribute of one entry, and every reader of sessions would join to it.                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| B19 | What is a claim's interval, and what is one claim now?           | **Two inclusive session ordinals, either open, and a label that nothing reads.** A claim holds at session N when `valid_from` is null or at most N and `valid_to` is null or at least N, so one that ended at session 5 holds at 5 and not at 6; null on both is every claim written before time existed. `valid_label` is the in-world date as the GM writes it (at most 200 characters, blank is none), free text that nothing orders or compares: in-world chronology stays out with the calendars. B12's key gains the interval (an open end counts as the widest it could be), so "king until session 5, king again from session 8" is two rows of one source and two open-ended claims of one source are still one. Two overlapping intervals of one edge from one source are not refused: that is a contradiction to flag (LOR-1306), not a constraint to enforce here. The database holds the shape (a positive ordinal, `valid_from` no later than `valid_to`); `setClaimInterval`, which the relations panel and later the tools write through, also refuses an end that names no session of the universe, because the form offers the universe's own and a number nothing has is a mistake. The database does not check it, since a session that is deleted later leaves its number to the claims that name it (B18). |
| B20 | Editing an ordinal: renumber, carry the claims along, or refuse? | **Refuse. Never renumber, never carry along.** The number must be free (the refusal names the session that has it), and the move must not take the session across a number an active claim's interval starts or ends at, the two ends of the move included: the refusal says how many claims stand in the way, in the trigger (so every writer) and as a typed error (so the editor can say it). A move where no claim looks is always allowed. Ordinals are what claims name, so shifting the sessions in between would rewrite what every claim that names one of them says, and carrying the bounds along would still change which sessions an interval covers; the only moves that leave every claim meaning what it meant are the ones no claim's end lies in. Retracted and superseded claims do not stand in the way. This narrows the design's "reordering renumbers" (and SPEC §4's sentence, edited here): a GM reorders by moving a session to a free number, after editing the intervals that are in the way. The cost is real (making room between sessions 5 and 6 means moving 6 and what follows first, and a claim that ends at 6 has to be edited first), and it is the price of never changing a claim's meaning behind the GM's back.                                                                        |
| B21 | In what order do the sessions that exist get their numbers?      | **The order the world already implies, which is the order the table first confirmed them.** A session is ordered by the earliest confirmed revelation that is its own or was written in it (what `publishWorld` writes in plan order and what the diary calls "revealed at"); sessions nothing has revealed yet follow, by creation time; a tie goes to the number a slug ends in (`session-2` before `session-10`), then the slug, then the id. Each universe is numbered from 1 without gaps, and every claim stays open-ended. Proved on the migration test pattern with sessions revealed out of the order they were created in, ties on the creation time and a GM's own kind of session, and against the real writer: a world seeded by `seedFixture` and published by `publishWorld` in an order that is neither slug nor creation order has its numbers taken away, and the migration's own `UPDATE`, read from the migration file, puts back exactly the order the revelations carry. Mutating the order clause, or the slug tie-break, fails both.                                                                                                                                                                                                                                                                     |
| B22 | What is "the current session", and what when nothing says?       | **It comes from the data, and with no data there is none.** For the players' wiki it is the highest ordinal among the sessions a confirmed revelation was written in, or that were themselves revealed (the diary's "met", without its visibility filter: a session the GM kept to themselves still moved the table on, and only the number is used, never the session). A queued revelation does not count. For table mode it is the ordinal of the session the running `session_context` names, on the declare route, the layout's reload and the warm triggers alike. The GM's own surfaces use none: they show every interval as stored. When there is no session (nothing revealed in one, the table declared none, or between sessions) no interval is applied and every active claim is read, exactly as before: a latest-created session or the clock would be a guess, and a guess here shows or hides canon.                                                                                                                                                                                                                                                                                                                                                                                                           |
| B23 | How is a claim outside its interval shown?                       | **To players, not at all: neither as current nor as history.** A claim that ended before the current session, and one that has not begun, are left out of the entry page's relations and facts. The reason is guardrail 6: the revelation row reveals the claim, and its end is something the GM has not necessarily said at the table, so "until session 5" would publish a timeline and a session count the revelation rules never released, while leaving the claim out publishes nothing. The diary keeps listing it under the session it was learned in, because that is a log of what was learned and not of what holds, and the in-world label never reaches players. In table mode the instant lane and the warm rings walk only the claims that hold at the running session, so a neighbour whose only edge ended is not pinned. The GM sees all of it: the relations panel lists every relationship with its interval. Counts, propagation, audit and the activity feed read every active claim, because they ask what the canon says anywhere, not what holds now. `claimsHoldingAt` is the read `world_at_session` (LOR-1240) is built on, and applies no revelation rule: it is for the GM.                                                                                                                         |
| B24 | Where does the GM edit time?                                     | **Where they read it, in the existing components.** A session's number is a field beside the language control on the editor of an entry that is a session (`?/setOrdinal`, its own action, so changing it never submits an unsaved body), and the control only exists for a session. The relations panel shows a relationship's interval beside its link when it has one and nothing when it is open-ended, and a "When" button for a GM who can write opens a form (from session, until session, over the universe's own sessions with a "no limit" option, and the in-world date) that posts `?/setInterval` for every claim behind the row, because several sources can say one edge over one interval and the GM edits the relationship; two intervals of one edge are two rows. A refusal is said in the form, in the GM's language, with nothing changed, and a viewer is refused whole. Facts are not edited here: they are readings of a sentence and the card names the relations panel. The table's declare control lists the sessions newest first by number and shows it. Tokens only, English and Italian, no new component library.                                                                                                                                                                                |

## Builder's call (LOR-1311), December 2026, confirmed by Lorenzo on 2026-12-17

Decided by the agent that built LOR-1311 where the card and the design were silent. Confirmed by Lorenzo on 2026-12-17; moving a row means editing it and saying so on LOR-1311. The tools are `packages/tools`; "table" below is any caller outside the GM side.

| ID  | Question                                                                        | Answer                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| --- | ------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| B25 | Who is the GM to a read tool, and who is not?                                   | **Owner and editor are the GM; a viewer is the table.** The GM sees the whole canon (GM-only entries, `:::secret` and `:::gmnote` blocks, every active claim, the review queue). The table sees what the players' wiki shows and nothing else: an entry that is not `gm_only`, in full only once a confirmed revelation exists (an undiscovered one is a name and a shipped kind), its body with secrets stripped by `@canonry/lang`'s parser, a claim only when it is itself revealed, neither end is `gm_only`, its evidence is outside a fence and its source entry is not `gm_only`. The web app lets a viewer read the GM's wiki; this layer deliberately does not, because it also serves assistants that send what they read to a third party, and read-only is not the promise that secrets stay secret. Relaxing it is the one function `audienceOf`. **Confirmed by Lorenzo on 2026-12-17, before LOR-1314 moves Ask onto the registry:** Ask is GM-only today, so nothing depends on it yet, but the rule decides what a viewer's assistant may ever read. |
| B26 | What does a table caller get for what it may not see?                           | **`not_found` for a `gm_only` entry, an undiscovered entry's claims and a missing one alike; `forbidden` for the review queue.** A probe cannot learn a GM-only entry exists (the message is identical). `open_flags` and `pending_proposals` are the GM's queue and say so, because an empty list would be a lie about what is waiting. An undiscovered entry is still reachable as a name through `get_entry` (status `gap`) and `list_entries`, as on the players' index.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| B27 | What does `world_at_session` return, now that claims have intervals (LOR-1234)? | **The active claims whose interval holds at the session's ordinal, each with its interval and evidence, and the ordinal itself.** An open end holds for ever, as `claimHoldsAtSql` says. It is the GM's: for anyone else it is `forbidden`, because a past state of the world would tell the players a timeline the table has not revealed (B23). Before LOR-1234 landed it returned every active claim with `timeline: "not_recorded"`; that field is gone with the reason for it.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| B28 | What does `open_flags` return before constraint flags exist (LOR-1306)?         | **The pending audit flags (`proposal.kind = 'flag'`), `source: "model_audit"`, with both sentences, their entries and spans.** Its description says an empty list means no question has been raised, never that the canon is consistent (guardrail 7), and that rule-based flags do not exist yet. `pending_proposals` lists every other pending kind and never a flag.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| B29 | What does `search_canon` search, with Ask not yet on the registry (LOR-1314)?   | **Two legs and an honest `coverage`.** First the entries' own text by content-word overlap (Ask's own-canon idea, kept small and Unicode-aware, with a span into the stored body), then the embedding index through `retrieveForUniverse` at its measured top-k and threshold, one passage per entry. `coverage.semantic` is `searched`, `not_indexed` or `unavailable`, so fewer results are never mistaken for an empty world. No score is returned (guardrail 3, D6). A table caller gets only the revealed, unfenced text lexically and only outside sources semantically, because an own-canon chunk holds the raw body and cannot be checked against a fence. The tokenizer, the sentence splitter, the overlap measures and `quotedSentenceFromChunk` moved from `packages/copilot` into `@canonry/lang` and both Ask and the tool import them, so the two cut a sentence and count a word the same way (`3.5` stays whole, `dell'archivio` is one word); a dependency on `@canonry/copilot` is refused so LOR-1314 can depend on this package.                |
| B30 | Which claims do the tools return, and what is their evidence?                   | **Active claims only, each with its source kind and, where there is one, the sentence, its entry, its revision and its span.** A GM-asserted claim has no sentence and says so (`span: null`); an accepted proposal's evidence is on the proposal, so the claim carries `proposalId`. The excerpt is the span's text with `[[mention]]` syntax removed. The span, and the revision it indexes, are returned to the GM only (B35). `neighbours` marks an edge derived only when every claim behind it is, which is never true until LOR-1236.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| B31 | What is a tool's contract, and who enforces it?                                 | **Four annotations, all required, and `invokeTool` parses the output.** MCP's own defaults (`destructiveHint` and `openWorldHint` true) are the opposite of a read tool's, so none is left to a default. Every adapter runs `invokeTool`: input parsed by the schema, result parsed by the output schema, which fails a tool that returns what it did not declare and strips a field it did not name. `ToolError` has four codes (`invalid_input`, `not_found`, `forbidden`, `internal`) and its message is written for a model.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| B32 | How is "no AI SDK or MCP type inside a tool" enforced?                          | **A test, not a lint rule.** The repository has no ESLint configuration to extend, so `boundary.test.ts` reads every source file outside `src/adapters/` and fails on an import of `ai`, `@ai-sdk/*`, `@modelcontextprotocol/*`, Better Auth or an adapter, however it is spelled, and proves on samples that it would. It also refuses `@canonry/copilot` and the package's own `@canonry/tools/ai-sdk`. The AI SDK adapter is the subpath `@canonry/tools/ai-sdk`, so the tools and the registry do not import a transport themselves; importing the registry still loads the AI SDK transitively through `@canonry/ai` and `@canonry/indexing`, which is not what the test promises.                                                                                                                                                                                                                                                                                                                                                                               |
| B33 | What does a tool's context carry?                                               | **The database, the universe, the caller, the locale, the origin and optional retrieval deps.** The design lists a budget too; nothing reads one yet, so it is not here. Retrieval (a Qdrant client and an embedder) is infrastructure like the database, not a transport, and is absent when a deployment has none, which `search_canon` reports. The caller is a user id and a role; the adapter authenticates, resolves the universe and checks the scope (`toolsForScopes`) before a tool is offered.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| B34 | What does `revealed` mean, and what picks what a caller sees?                   | **`revealed` is "the players have discovered it" for every caller, the GM included; the audience only picks what to show.** The GM reads an undiscovered entry in full and the result says `revealed: false`. A non-GM gets its name and shipped kind only. `mayRead` is the one test of what a caller may read, and `findEntry` empties a non-GM's undiscovered entry before any tool sees it.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| B35 | Does a non-GM get character spans?                                              | **No: the excerpt, never the offsets.** A span indexes the stored body, which a non-GM cannot read (their `get_entry` body has its secrets stripped, so every offset after a fence is off). Returning one would invite slicing the wrong text, so `span` and `revisionId` are null for them and the quoted sentence is the evidence. Search hits follow the same rule.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| B36 | What does a non-GM learn from how they ask?                                     | **Nothing the entry does not show.** `nameContains` matches an undiscovered entry by its name only, never by a hidden alias, and `kind` filters it by its shipped root kind only, as the players' index shows it. A kind or predicate key the caller cannot see is `invalid_input` listing the keys they can: for a non-GM the shipped ones plus the kind of a discovered entry and a predicate with a revealed claim, because a GM's own vocabulary can say something about the plot. A claim a non-GM reads also needs its source entry discovered and, for a value, a sentence behind it (B16).                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| B37 | Where does the audience SQL live?                                               | **`@canonry/db`, beside `players.ts`.** `publiclyVisible`, `entityRevealedExists` and `claimRevealedExists` are exported from the file that owns `GM_ONLY_VISIBILITY`, and the players' queries and the tools use the same ones, so a third reader cannot restate the literal and drift.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| B38 | What does a non-GM's claim read say about time?                                 | **Nothing, and it leaves out what does not hold now.** For a non-GM every read of claims applies `claimHoldsAtSql` at the players' current session (`latestRevealedSession`, as the players' wiki does) and returns `validFrom`, `validTo` and `validLabel` as null, so an end the GM has not said at the table is never published (B23). The GM sees every claim with its interval as stored, and `neighbours` carries the interval on each claim behind an edge.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |

## Builder's call (LOR-1313), December 2026, confirmed by Lorenzo on 2026-12-17

Decided by the agent that built LOR-1313 where the card and the design were silent. Confirmed by Lorenzo on 2026-12-17; moving a row means editing it and saying so on LOR-1313. The tools are `packages/tools`; "table" below is any caller outside the GM side (B25).

| ID  | Question                                                                   | Answer                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| --- | -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| B39 | What counts as evidence on a propose call?                                 | **A sentence of an entry, or a passage of a source, each a quote that has to exist.** `evidence` is required (one to five items) on `propose_entry`, `propose_edit` and `propose_claim`, and the schema says so to a model (`minItems: 1`), so a call without it never reaches the tool. An `entry` item names an entry and quotes it; the quote must be in the text the caller can read, ten to six hundred characters. Matching is exact except for what no reader sees: runs of whitespace match any run, and `[[mention]]` brackets match with or without. What is stored is the sentence as the text has it, not as the model typed it (`entry_quote`: entry id, name, quote), so a reviewer reads a sentence that exists. A quote that is not there is refused with the entry's name and how to copy one (`get_entry`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| B40 | What is a `source` quote, when Canonry holds no copy of the source?        | **Checked when the caller was handed its sources, stored as not checked when it was not.** A context may carry `sources` (the import loop, the session pipeline: id, title, text); then a `source` item must name one of them and quote it, or it is refused. For a caller Canonry holds nothing of (the chat, an assistant over MCP, which quotes what its user gave it) there is nothing to check against, so the quote is stored as `source_quote` with `verified: false`, and the card opens its evidence by saying it is a quote Canonry cannot check and not a sentence of the canon (a forced-open caveat, like embedding-only). The alternative, refusing every source quote from MCP, would leave an assistant that was given a transcript no way to cite it; the alternative of trusting it silently would make "evidence" a free text field.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| B41 | How does `propose_edit` say what changes?                                  | **Exact replacements and appended paragraphs, applied to the stored body, not a whole new body.** Ask's tool takes a full rewrite. Here each `replace` quotes a passage that occurs once and each `append` adds text after the last paragraph; the proposal's patch is still `{ summary, before, after }`, so the diff card and the accept are the existing ones. The reasons are the table's: a non-GM sees a body with its secret blocks stripped, so a full rewrite from it would silently delete the GM's secrets on accept, and a model that has to restate a whole entry to change a sentence is the one that changes sentences it did not mean to. A passage is located in the stored body, and for a non-GM only in its `body` segments (`splitSecretBlocks`), each searched on its own: a passage that is in a secret, only across the join where a block was removed, or in two visible places all answer with one message, and a copy inside a secret is never counted beside a visible one, so the answer cannot say a secret is there. Text appended to a body that ends inside an unclosed secret is refused for the same reason. A change that leaves the body as it was is refused.                                                                                                                                                                                                                                                                                                                                              |
| B42 | Where is the origin stored, and who is `gm`?                               | **`proposal.origin`, a text column that is never null, with a CHECK that is the database's twin of `isProposalOrigin`.** Values: `loremaster`, `import`, `session`, `gm` and `mcp:<client name>` (one to a hundred characters, one line, trimmed). Migration `0007` backfills `import` where the trigger was `import` and `gm` where it was `manual` (a predicate the GM typed on the relations page, no model anywhere: calling it `loremaster` would credit a model with a person's work), and `loremaster` for every other row, which is what every writer before this was. `createProposalPlan` takes an `origin` and otherwise derives it from the trigger, so Ask, propagation, complete, audit and table mode are unchanged and record `loremaster`. The card shows it beside the kind for every origin but `gm` ("From the Loremaster", "From Claude (MCP)"), on the pending card and on the settled one, and `pending_proposals` returns it. The client name is the assistant's own word, shown as given; `mcpOrigin` removes format characters (a bidi override, a zero-width mark), turns control characters (C0, DEL, C1) into a space, folds the rest to one line and cuts it, and the CHECK refuses the same set, so a name that gets past the helper is never refused late.                                                                                                                                                                                                                                                       |
| B43 | Is a propose tool's trigger `ask`?                                         | **No: a new trigger, `tool`.** The trigger says which mode of the product wrote a proposal and `proposal_trigger`'s own comment says why `ask` and `table` are separate (borrowing one tells the GM about a mode they were never in). A call from an assistant over MCP is not a question in Ask, and when LOR-1314 moves Ask onto this registry its calls become `tool` with origin `loremaster`, so the accept rate can still be cut by either. It is priced at nothing (the text was drafted in the caller's own model, outside Canonry), reads as no credits line, and its plan heading says "a tool call" ("about Aldric Vane" when it has an entry), never an edit the GM made.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| B44 | Which proposal kind does `propose_claim` write?                            | **`relation` for an entry object, a new `value_claim` for a value, one claim writer for both.** B15 said a kind for values arrives here. A claim between two entries is what `relation` has always meant, with its card, its admission check at accept and its undo, so it stays. A value claim is the same act with no second entry: subject in `target_entity_id`, predicate in `relation_type_id`, `{ value, lang }` in the patch. Both accept branches end in one function (`writeProposedClaim`) that writes a claim naming the proposal, `proposal` or `import` by trigger, `ai_accepted`. `value_claim` is checked again at accept with `validateClaim` (the subject's kind may have left the domain since), and a refusal is a `ProposalClaimRefusedError` that names the rule, writes nothing and answers 409 like a missing proposal. Undo deletes the claim that names the proposal.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| B45 | Can a proposed claim carry an interval?                                    | **Yes, from the GM's assistant, and it is checked as the GM's own is.** `validFrom`, `validTo` (session ordinals) and `validLabel` go in the patch of a `relation` or `value_claim` and are written onto the claim on accept; both ends must be sessions the universe has (the refusal lists the numbers it does have), in order, and `proposal.patch = {}` still means open. A table caller may not date a claim at all (`forbidden`): the existence of a session number is itself something the players may not have been told, and the card would show the GM a date its author could not have checked. The accept re-checks the interval and refuses with `ProposalClaimRefusedError` if a session was deleted meanwhile.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| B46 | What may a caller who is not the GM propose against?                       | **Only what it can read, and a hidden entry answers like a missing one.** The subject, the object, the edit target and every cited entry go through the read tools' own lookup: a `gm_only` entry is `not_found` with the same words as a slug that is nowhere, and an undiscovered one is `forbidden` by name (the table can already see it exists, and `get_entry` says `gap`). A secret block cannot be quoted as evidence, targeted by an edit or counted by one. A predicate the table cannot see is "unknown" and the message lists only what it may name; a domain or range message names only kinds it may see. A name that already belongs to an entry is a clash only against one the caller could name (never a `gm_only` entry, never a hidden alias of an undiscovered one), the slug a new entry gets is made unique against every entry but never returned, and "the world already says this" is told to the GM's assistant only. So a proposal cannot be used to probe what the caller may not read.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| B47 | What does `propose_entry` do when the name is taken?                       | **Refuses, and points at `propose_edit`.** Ask redirects to an edit (guardrail 6) because the GM asked in a sentence and a person is reading. A model calling a tool with a name is better served by a clear refusal that names the existing entry than by a different proposal than the one it made; the alias is checked the same way.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| B48 | What changed in the shared writer, and in the tools' context?              | **`createProposalPlan` takes the diff, the origin and the plan's status; the context takes `sources` and the origin is wider.** A candidate can arrive with its `patch` so a tool-filed proposal is one transaction and is never visible as "awaiting a diff" (Ask writes the plan, then the diff, in two); the plan is written `spent` for the same reason. `ToolOrigin` is now every origin but `gm`: `loremaster`, `import`, `session`, `mcp:<client>`, so the import loop and the session pipeline can use the same tools. `uniqueEntitySlug` moved out of `createEntity` so both writers number a slug the same way; Ask's own copy goes when Ask moves onto the registry (LOR-1314).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| B49 | What happens with a duplicate proposal, a stale edit, and the accept rate? | **A retry lands on what is waiting, an edit written against an old body is refused at accept, and an external assistant stays out of the Loremaster's rate.** A `propose_entry` or `propose_claim` identical to one this origin already has pending returns that proposal's id and says nothing new was filed (only the caller's own origin is looked at, so an answer never says what else is in the GM's queue); a different entry under a name this origin already has pending is refused until the first is decided. A draft's slug is made unique against pending drafts too, because the accept fold (a second create on a taken slug is applied to the first entry) would otherwise overwrite it. Two callers filing one claim both stay pending, and the second accept answers `ProposalClaimRefusedError` (`alreadyStated`, a 409) instead of a unique violation; an import's relation that duplicates an accepted one is a 409 now too. An `update` a tool filed (trigger `tool`) carries the whole body it was written against (`before`) and its accept refuses with `ProposalStaleError` (a 409) when the entry's body is no longer that, so a GM's later edits are never reverted; the pending card says so and withholds Accept. Updates of every other writer (Ask included) are unchanged. `proposalOutcomesForMetrics` leaves out `mcp:*` origins unless `includeExternal` is passed, and returns `trigger` and `origin` so a panel can cut by either; the Loremaster's own tool calls and an import's or a session's stay in. |

## Builder's call (LOR-1232), December 2026, confirmed by Lorenzo on 2026-12-17

Decided by the agent that built LOR-1232 where the card and the design were silent. Confirmed by Lorenzo on 2026-12-17; moving a row means editing it and saying so on LOR-1232.

| ID  | Question                                                                     | Answer                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| --- | ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| B50 | Where do aliases live, what is an alias's language, and may one be untagged? | **One jsonb column, `entity.aliases` (and `revision.aliases`): an array of `{ text, language }` in the order the GM put them, `language` a lower-case BCP-47 primary subtag or null, and an untagged alias is allowed.** Not a table: an alias has no identity of its own, a revision snapshot and a proposal's patch hold the same shape, and a reader gets an entry's aliases with the row. The subtag is `^[a-z]{2,3}$`, the shape `entity.language` already uses, enforced by the `entity_aliases_valid` check (a plain name, a missing key, an upper-case tag, a region or an extra key are refused). Null is a real answer, as for `entity.language`: it matches and links like any alias, it just cannot be told apart by language, and nothing guesses one from three words. The editor offers `en` and `it` only (the interface locales, a third is a one-line change); the schema and the importer accept any primary subtag. The `entity_aliases_gin_idx` index went with the array: nothing used it (every alias read is `ilike`).                                                                                                                                        |
| B51 | How does the mention linker use the language?                                | **Any alias links, in whichever language the text is; the language only breaks a tie.** `resolveMentionName(name, targets, language?)` returns a canonical name first, then an alias, and when two entries both go by the text as an alias it prefers the one whose alias is in the language of the entry the mention is written in, else the first listed, as before. Before, the first entry that matched by name or alias won, so an alias could beat another entry's own name by list order. The save-time normaliser and the renderer take the same argument, so the editor, the saved body and the page agree. The mention menu ranks an alias that starts with the query with the names that do and prints each alias with its token (`Il Ratto Dorato (it)`).                                                                                                                                                                                                                                                                                                                                                                                                                 |
| B52 | How does the import resolver use an alias's language?                        | **A new rung between the slug-and-name collision and the scorer: a name the entry already goes by, as an alias tagged with the sighting's own language, is that entry.** `entitiesByAliasIdentity` returns committed entries of the same kind (or one under it) whose alias in the document's language equals the sighting's name; `resolveMatch` answers `identity` with `via: 'alias'`. Only a tagged alias in that language counts, and only when exactly one entry has it (two or more go to the scorer, which asks) (an untagged one or another language only narrows, as before) and a document with no known language gets none, which costs a question and never a false merge. It is the reverse of #479's third defect (a create _carrying_ another entry's name as its alias, which `pruneForeignAliases` still strips). The update it proposes keeps the entry's own name and every alias it has, because the patch is the entry's next list. Aliases a model proposes stay plain texts: a model's list says which names, never which language, so an accepted proposal keeps the tag of an alias the entry already has (`mergeAliasTexts`) and takes a new one untagged. |
| B53 | How do an export and a re-import carry the languages?                        | **`aliases` stays the plain list every Obsidian reader knows, and `alias_languages: {"Il Ratto Dorato":"it"}` sits beside it.** Only tagged aliases are in it. The import reads it back from the source file's own frontmatter, by exact text, and not through the model (`aliasLanguagesFromFrontmatter`): the model proposes which names the entry has, the file says which are in which language, and a source that is not a Canonry export has no such line and gets none. A patch writes a tagged alias as `{ text, language }` and an untagged one as the plain string it always was.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| B54 | Who sets an alias's language, where, and what does it write?                 | **The GM, on the entry page, next to the aliases line.** A write is a human revision of the entry (guardrail 2: the history keeps what the entry said, and undoing a later proposal restores these aliases) and re-embeds the entry's own point, because it embeds name and aliases. It is the GM's own words, so it is not a proposal. A viewer is refused (403). The whole list posts as one JSON field and a malformed list or a language that is not a primary subtag is refused whole, in the GM's language, writing nothing. The editor offers `en` and `it`, but keeps a valid subtag it does not offer (one that arrived through `alias_languages`) as it is, and a save that changes nothing writes no revision.                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| B55 | What does the players' wiki carry of an alias?                               | **An alias only of an entry the players have discovered.** `publicMentionTargets` used to carry every alias of every entry that is not GM-only, an undiscovered one's included, in the page data of every player. Its name is a mention target (E7) and its aliases are not: they come back empty until a confirmed revelation exists. A GM-only entry is not in the list at all, as before. `/p/leak.test.ts` has an alias of an undiscovered entry in both languages among its banned needles.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| B56 | What does the migration do to the aliases that exist?                        | **Nothing is tagged: every existing alias keeps its text and its order and becomes untagged, and a blank one is dropped** (it was never a name, and the check refuses it). An alias's language is not its entry's: the sample world's inn is English and "Il Ratto Dorato" is one of its aliases, and the import resolver trusts a tag (B52), so a wrong tag would settle a sighting on the wrong entry. The GM tags them in the editor; the fixture's own aliases are written fresh and tagged correctly. A revision's aliases are converted the same way. `migration-alias-languages.test.ts` replays the first six migrations into a scratch database, fills it with English, Italian, mixed, odd-language, empty and blank cases and compares.                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| B57 | What do the read tools and the search return?                                | **`get_entry` returns each alias with its language; `list_entries` `nameContains` is the same match on the text and the non-GM rule is unchanged.** A non-GM still matches an undiscovered entry by its name only (B36). The instant search returns the aliases tagged and the language of the alias that matched, so a hit can say `aka Il Ratto Dorato (it)`. Embeddings, the candidate graph and Ask's own-canon ranking read the texts and ignore the language.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |

## Builder's call (LOR-1236), December 2026, confirmed by Lorenzo on 2026-12-17

Decided by the agent that built LOR-1236 where the card and the design were silent. Confirmed by Lorenzo on 2026-12-17; moving a row means editing it and saying so on LOR-1236. The rule library is `packages/canon`, its writer is `refreshDerivedClaims`.

| ID  | Question                                                                               | Answer                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| --- | -------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| B70 | Where does the rule library live, and what does it know?                               | **`packages/canon`, pure: no database, no clock, no model; `@canonry/db` depends on it and never the other way.** It holds `derive` (inverse, symmetric, transitive over the active claims of a universe, with kind admission), `planChanges` (stored against derived, by what a claim says) and `chainOrder` (a chain in reading order), over types it defines itself (`RulePredicate`, `StatedClaim`, a `KindLookup` that `EntityKindIndex` satisfies), because a rule package that imported the database types could not be imported by the database. The writer, `refreshDerivedClaims` (`packages/db/src/queries/derived-claims.ts`), reads a universe into those types, runs `derive`, and writes the difference. The design left TypeScript against recursive CTEs to the builder: TypeScript, because the chain, the interval intersection and the kind admission are three things a CTE would have to re-implement beside the database's own checks, and because the rules then run in a unit test without Postgres.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| B71 | Where are a derived claim's premises stored, and what else does a derived claim carry? | **A table, `claim_premise (claim_id, premise_id, position)`, and one column, `claim.rule`; migration `0008_derived_claims`.** Both keys are foreign keys on `claim` that cascade, which an array column could not be, and `premise_id` is indexed so the dependents of a claim are one index scan (the trigger of B73 and the chain read both use it). A premise is any claim, a derived one included, so a chain is read by walking the rows down to claims somebody wrote (`derivationChains`, one recursive read for any number of claims, ordered by `chainOrder`). `rule` is `inverse`, `symmetric` or `transitive`, null for every other source, and a CHECK ties it to `source_kind = 'derived'`. The migration changes no row: the claims, revelations and proposals that exist are carried over as they were (`migration-derived-claims.test.ts` replays the first eight migrations, fills the schema, applies this one, and then drives every new rule in raw SQL).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| B72 | Who authored a derived claim, and what is it not?                                      | **`author_kind = 'human'`, `source_kind = 'derived'`, and the source kind is what every reader keys on.** The enum has two values and a third would mean adding one to a type that `revision`, `entity_kind_label` and others share, which `0008` could not then use in the same transaction. `human` here means only that a model did not write it (guardrail 1: it needs no accept); `claim_derived_shape` forbids `ai_accepted`, a span, a source revision, a proposal and a literal object on a derived claim, so it cannot pass for any of those. It is not canon anybody wrote: B76 and B77 are where that is held.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| B73 | What does "retracted when a premise goes" mean, and who does it?                       | **Deleted, by the database, whoever writes the change; and what is still derivable another way is written again by `refreshDerivedClaims`.** A derived claim has no history of its own: it is a function of the claims it stands on and the predicates' rules, and a `retracted` row of one would be a statement nobody made. `claim_drop_derived_dependents_trigger` (after delete of a premise row whose premise claim no longer exists: an AFTER trigger on the child row, because a BEFORE trigger on `claim` that deletes other claims fails when a universe's cascade is deleting them in the same statement) and `claim_derived_follows_premises_trigger` (after an update of status, interval, predicate or ends) delete every derived claim standing on a claim that is deleted, retracted, superseded or says something else, and their dependents the same way; a derived claim that stops being active is itself deleted; a deferred constraint refuses a derived claim with no premises at commit. So a writer that never heard of rules (the cascade of an entry's deletion, a future retraction of a reading, a hand-written `update`) leaves the graph late, never wrong. The writers that matter call the refresh in their own transaction (B80).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| B74 | How is it incremental, and how is it exact?                                            | **By region, per predicate family, and a save judges only what can reach it.** A family is a predicate and its inverse partner: rules join only claims of one predicate and an inverse crosses only to its partner, so a save to one predicate does not touch another's claims. The connected part of a family's claim graph that touches an entry the save changed is derived again from its stated claims, in a fixed order (sorted by id, breadth first), which makes the closure exact for it; then only what a change at those entries can have changed is compared with what is stored: a derived claim (x, y) has x reaching y, so the claims a changed claim took part in have x among the entries that reach the changed ones (an inverse of one has an end there), and a claim with no end in that scope stands on claims the save did not touch (`covers`). The claims a judged claim stands on are returned too, so every premise can be found. A run over a region gives what a run over the whole universe gives for it (`derive.test.ts` and `derived-claims.test.ts` hold both ways, including the removal of a premise that another path still carries). Only what differs is written: a claim that is derived again keeps its id and, when its chain changed (a stated claim now says what a derived one used to), has its premises rewritten before the premise it left is removed (the trigger of B73 would delete it first). One advisory lock per universe (`canonry:derive:<id>`, held to the end of the outermost transaction) orders concurrent saves.                                                                                                                                                                                                                                |
| B75 | What bounds the closure?                                                               | **Three bounds, each reported and none silent.** A claim identical to, or inside the interval of, one already known is not derived again, which is what ends a cycle (and a claim of an entry on itself is never derived: `claim_subject_ne_object`). A chain is at most 8 rule applications deep (`MAX_DERIVATION_DEPTH`, so a path of nine `part of` edges is closed), and a run derives at most 20,000 claims (`MAX_DERIVED_CLAIMS`); a run a limit stopped says so in `truncated` (`depth` or `size`) and what it did derive is right. Transitivity is evaluated linearly (a claim known, then one base edge), so a chain reads left to right and its depth is the number of edges minus one. Functional predicates, and every constraint, are LOR-1306's flags and are not reasoned over here.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| B76 | What does a derived claim not count as?                                                | **Anything the GM said.** Excluded from: the entries browser's relation and fact counts, the entry page's Relations count, the recent-activity feed and the weekly change counts (nothing happened in the world when a rule wrote it), the catalogue's usage count of a predicate (so a merge's moved-plus-deduped still equals it), the list of claims that block a session move (a derived claim's bounds are its premises', so a move that crosses one crosses a claim somebody wrote), the table's pinned-neighbour walk, and the propagation candidate graph (`loadCandidateGraph`: a derived edge repeats or shortcuts a path the stated ones already make, and the graph is scored by edges between two entries; weighting derived edges is a later choice). The accept rate is of proposals and a derived claim has none. It is listed, marked and explained wherever claims are listed for the GM: the relations panel, `entity_claims`, `neighbours` and `world_at_session`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| B77 | How is guardrail 6 held for a derived claim?                                           | **It can never be a revelation: `revelation_claim_not_derived_trigger` refuses one, queued or live, for every writer.** `publishWorld` already restricts to `gm`, `proposal` and `import` and is unchanged; the trigger is what makes that a fact about the table and not about one caller. A player therefore reads exactly what the claims it stands on reveal and nothing more (`derived-claims.test.ts` publishes a chain and reads the players' page), and a table caller of the read tools is given no derived claim and no chain, because a chain names entries. Deliberately revealing a derived claim is refused rather than allowed: it would show the conclusion without the premises the GM may not have shown.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| B78 | Which interval does a derived claim hold over, and when is one not written?            | **The intersection of its premises' intervals (a null end is open), and none when they never overlap; and not at all when another claim of the same predicate and pair already holds over every session it would.** A pair can be connected over several intervals and gets one claim for each that no other covers (`covers`): king until session 5 and from session 8 stay two. A stated claim that covers a derived one makes it redundant, so it is not written and is withdrawn when the stated one arrives (the claims that stood on it then stand on the stated one and keep their ids). Editing a derived claim's interval is refused (`ClaimDerivedError`): it holds where its premises do.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| B79 | What is kind inheritance here?                                                         | **How a derived claim is admitted, not another thing derived.** Its subject must be of a kind the predicate's domain admits and its object of one the range admits, a kind admitting its descendants (a tavern under a building under a place is a place), which is `entity_kind_is_under` and `claim_check_trigger`'s own rule; a derivation whose ends are not admitted is not made, so the database is never asked to refuse one. `KindLookup.ancestry` is the whole interface the rules need.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| B80 | Which writers call it, and with what scope?                                            | **Every writer of claims between entries, in its own transaction.** An accept of a `relation` proposal (the two ends); an undo of one (the two ends; the claim's dependents have gone by B73); an undo that deletes an entry (the entries its claims joined, read before the delete); `setClaimInterval` (the ends of the claims it moved); `widenWithPartner` (a wider domain admits what it did not: the whole universe); `mergeRelationTypes` (the derived claims of both predicates are dropped before anything moves and the whole universe is derived again, so none is repointed); and the sample seed. A value claim has no entry object and calls nothing. Every one of them takes `lockDerivation` before its first write, not inside the refresh: a writer that holds a claim's row lock and then waits for the advisory lock deadlocks against one that holds it and inserts a premise on that claim (reproduced in `derived-claims-writers.test.ts`). The lock order is the derivation lock, then LOR-1234's session-ordinal lock, everywhere. Accepting a predicate that is paired with an existing one (`acceptRelationTypeProposal`) derives the inverse of the claims already there. A change to a predicate's characteristics, or a kind's place in the hierarchy, has no list of ends: omit `entityIds`. The first reading writer (LOR-1235) calls it the same way.                                                                                                                                                                                                                                                                                                                                                                                                                         |
| B81 | How does a GM see it?                                                                  | **Marked by words and shape, never by colour, with its chain on demand.** In the relations panel a derived row wears a dashed "derived" pill (`data-derived-marker`), offers no "When" (B78) and opens a native `<details>` (so it works without scripting) that reads the chain in order, each claim saying where it came from (written, read, accepted) or which rule produced it from which steps above it. The read tools give every claim `derived` and `chain` (the chain only to the GM) and a `neighbours` edge made only of derived claims is `derived`. `uishot` of the panel on the sample world with a `part of` chain is in the card.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| B82 | What does it cost, and where does it stop?                                             | **On the largest sample world a save derives in about 20 ms; on one hierarchy of a thousand entries in about 100; and on one of three thousand in about 450.** `pnpm --filter @canonry/bench derived-claims` seeds Valdoria Reach `worldV2` (34 entries, 30 claims, the largest sample world: `seed-fixture.ts`'s own is its first fourteen entries) and makes 600 saves of one claim each (a `part of` or an `ally of` between two random entries the predicate admits, a rolling window of 25 alive, the oldest removed through the same path), the claim write and the refresh in one transaction, on the shared dev Postgres with a load average of about 7 (the same run at a load of about 12 is 82 ms p50 and 161 ms p95 for a save, and the commit before this one measured the same under that load, so the figures follow the box and not the code): p50 21.6 ms, p95 43.2 ms, max 69.3 ms for a save; p50 18.5 ms, p95 39.1 ms for an undo. The same script grows a synthetic world (a forest of `part of` and clusters of `ally of`, about three claims per entry; the saves add random edges, which is harder than a leaf): 1000 entries, 1315 claims, 3742 derived: p50 106 ms, p95 172 ms; 3000 entries, 3956 claims, 12708 derived: p50 452 ms, p95 689 ms, first derivation of the whole world 5.6 s. The limit is named: the closure is exact over a whole connected part and the stated claims of the family are read in full, so one tree of thousands pays for the tree even when the save touches a leaf; only the comparison with what is stored is narrowed (B74). Narrowing the closure itself to the entries that reach the save needs the premises of a derived claim outside the narrowed part to be found by what they touch, and was not built because no sample world needs it. |

## Builder's call (LOR-1306), December 2026, not yet confirmed by Lorenzo

Decided by the agent that built LOR-1306 where the card and the design were silent. Not a decision of Lorenzo's until he says so; moving a row means editing it and saying so on LOR-1306. The rules are `packages/canon/src/constraints`, their writer is `refreshConstraintFlags` (`packages/db/src/queries/constraint-flags.ts`), the vocabulary check is `forbiddenFlagVocabulary`.

| ID   | Question                                                              | Answer                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ---- | --------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| B90  | What do the rules judge, and what do they read without judging?       | **Stated claims only, and derived ones only to know whether one place is part of another.** `part of` is both one-valued and transitive, so a chain derives a second `part of` for every entry whose parent is itself part of something, and judging derived claims would raise a flag for every link (the card's comment, and `flags.test.ts` holds it with a derived claim no stated one explains). Containment is read from claims of any source and any depth, and it counts only where its interval meets the sessions the two values overlap in. No rule has a model, a clock or a database in it (`findConstraintFlags` is pure), so it gives the same flags in the same order for the same claims.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| B91  | What do "overlap", "two places" and "one value" mean?                 | **Overlap is the claims' own inclusive intervals, an open end counts, and the same value is never two values.** A claim that ended at session 5 holds at 5 (B19), so one that ends at 5 and one that starts at 5 overlap at 5 and one that starts at 6 does not; two claims with no interval overlap, and an open-ended one overlaps every later one. Two values are the same when they are the same entry or, for text, the same after trimming, lower-casing and dropping trailing full stops and exclamation marks, so "Captain", " captain " and "Captain." are one; and for `status` a value that says the entry is over is the ending it says (B92's groups), so "dead" and "morto" are one value, the same ending in two languages, while "dead" and "destroyed" are two. Only `status` is read that way: a `title` of "dead" and one of "morto" are two. A place and the place it is part of are one answer given twice, not two. `two_places` is the one-valued rule for `located in` (found by its key), written apart because the question to the GM is a different one ("is in two places"). One pair of claims is one flag, so three claims with two values raise two flags, each quoting its two.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| B92  | What are "end" and "acting"?                                          | **An end is a `status` claim whose text is one of a closed list of words in either language, from its session; acting is being an end of a claim of a predicate that holds over time and is not one-valued, that begins after it.** The data has no death and no ordinal on an event: a session has an ordinal and an event does not (B18), and no predicate said what an entry is, so migration 0010 ships `status` (text, one-valued, holds over time, any shipped kind) and `ENDING_GROUPS` is four groups of one ending said in different words (dead: dead, deceased, killed, slain, morto, deceduto, defunto, ucciso; destroyed: destroyed, distrutto; disbanded: disbanded, dissolved, defunct, sciolto; extinct: extinct, estinto, in their forms), compared after trimming, lower-casing and dropping a trailing stop ("Morto." ends an entry), matched whichever language the claim is tagged with because a mixed world writes "morto" in an English entry. A claim is judged only when it says when it starts (`valid_from`) and the ending says when it happens: without a session nothing is ordered. It must start after the end's session, and no later than its last one if the ending stops (a status that stops says the entry is back). "Holds over time and is not one-valued" is `temporal` and not `functional`, which is employs, commands, owns, protects, member of, appointed, ally of and not `located in` or `part of`: a body, a wreck and a ruin are still somewhere, so where an entry is and what it is part of say what it is and not what it does. Both ends of the claim count (a dead man cannot be hired either). A role that ends (dismissed, resigned) is not an end of existence and is not in the list.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| B93  | What is a domain or range violation, and what are its two claims?     | **`subjectNotInDomain`, `objectNotInRange` and `valueTypeMismatch` of a stated claim, quoted with the predicate's own rule as its second line.** They are the three `validateClaim` codes a claim can break after it was written; the other two (`objectKindMismatch`, `selfClaim`) are CHECK constraints no row escapes. The claim trigger refuses a new one (B14), so these are the rows that migrated in before it, and a test writes one past the trigger for one transaction with `set local session_replication_role = replica`. A violation has one claim and no second: the second thing the flag quotes is what the predicate takes (kinds as written), which `RuleFlagEvidence.constraint` keeps and the card words.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| B94  | Where is a flag kept, and what happens to it when the claims change?  | **A `flag` proposal of trigger `rules` (migration 0010), planless, with a key.** The audit's flags are the existing surface, so a GM dismisses one the same way (`rejectProposal`) and the badge, the aside and `open_flags` already read them; a new trigger and a new origin (`rules`, never `loremaster` or `gm`: no model wrote it and nobody typed it) keep the two producers apart in every count (the accept rate already excludes it, authored `human`; `auditFlagOutcomes` now filters `trigger = 'audit'`). `proposal.flag_key` (the rule, the claims, the sessions at stake) is unique while a flag is pending or dismissed, so the same flag is never raised twice and a dismissed one stays dismissed while the same claims raise it, and `ON CONFLICT DO NOTHING` is what a lost race meets. A flag the rules stop raising is `superseded` (neither dismissed nor accepted: a claim changed, which is not the GM deciding), and a pending one that is still raised keeps its id and its place and is written again only if what it quotes changed. An interval that changes is a different key and so a different question; the GM may have answered the first in another form, and that is on purpose. The evidence is data (`RuleFlagEvidence`: the claims with names, predicate, object, sessions, who wrote each, and the sentence it was read from with its span), and the words are written when it is read (B96), so `rationale` holds the English rendering for what reads the table without knowing flags.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| B95  | Which writers recompute flags, in which order, and what is late?      | **Every writer that calls `refreshDerivedClaims`, because that now ends by calling `refreshConstraintFlags` over the entries it read, and the value-claim accept and its undo call it themselves.** A value claim derives nothing and is exactly what `status` is, so B80's "a value claim calls nothing" no longer holds: its accept takes the derivation lock (it already did) and flags over its subject, and its undo now takes the lock too (`value_claim` was missing from the list) and flags over it. The lock order is unchanged (the derivation lock, then the ordinal lock, taken before the writer's first write); the flags run in the writer's own transaction after the derived claims, so containment is what derivation just found. The entries judged are the ones the write touched and the ones whose claims point at them (a change to who is part of whom reaches the entry whose claims name those places); a change to a predicate's characteristics, a merge or the first run omits the scope and judges the universe. **What is not guaranteed:** a derived claim is never wrong because a trigger deletes it with its premise (B73); a flag has no such trigger, so a writer that forgets to refresh leaves a flag quoting a claim that is gone until the next write in that universe, and a deleted entry takes its flags with it (the foreign keys cascade), but a claim retracted by hand in SQL does not. That is the accepted cost of an evidence column over a table of premises.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| B96  | How does a GM see one, dismiss one, and what does it say?             | **On the entries it names, in the audit aside and under its badge, in words and not colour, with both claims and the sentence behind each; dismissed with the same button; and not in the inbox.** The card says "From a rule" and "Raised by a rule over the claims, with no model involved" (guardrail 2: a rule's flag is never drawn as a model's, or the other way), the question in the reader's language (`renderFlagReason`, English and Italian, written from the stored data), then one block per claim: the claim as a line ("Aldric Vane "located in" Valdoria from session 1"), who said it (the GM, an accepted proposal or import, a reading of the text, a session), and when it was read from a sentence, that sentence and its entry. Predicate labels and names are quoted as the GM wrote them (§17), and an entry's name is its name now: the loader and `open_flags` replace the names the evidence stored (`withLiveNames`) with the entries' current ones, so a rename needs no write to the flag (an entry the reader cannot see keeps the stored name; a predicate's label is the one stored). A refusal of "the reading is wrong" is a 409 whose message the panel shows under the claim, and the button leaves "Correcting..." either way (`readingRefusal`). One column, because the aside is narrow. The inbox and its sidebar count do not include a rule flag: it is a question with no change to decide, it has no plan, and the inbox's rule is that its count and its cards agree; the constraint panel across the whole world is phase 7 (design, "New surfaces"), drawn as an artifact first. `open_flags` returns both producers, each flag with `source` (`rules` or `model_audit`) and for a rule's flag the `rule`, a reason in the caller's language, and per claim the line, who said it and the quote with its span; its description keeps saying that an empty list is not a statement about the canon, and now also that neither producer looks at everything.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| B97  | What does "the reading is wrong" do, with no readings yet?            | **It works on any claim whose source is `reading`, and writes a `reading_correction`.** `markReadingWrong` (one transaction, under the derivation lock) refuses a flag that is not open, a claim that is not one of the flag's and one that was not read, then writes the correction keyed to the entry whose text was read (the revision's entry) and the triple (subject, predicate, object or value) with the md5 of the sentence for display, answers the flag `rejected` with reason `reading_wrong` first (so the run that settles flags finds it decided), retracts the claim and refreshes derived claims and flags over its ends. The only claims with that source today are the sentences that migrated into `statement` claims and what a test writes, which is all it needs. **The seam for LOR-1299:** `isReadingCorrected(db, triple)` and `correctedTriples(db, entityId)`; the reading pass must not write a claim whose entry and triple are there, and the correction lapses by itself when the sentence yields another triple, as the design says, because nothing matches. The table is this card's and not LOR-1299's because "writes a correction" needs somewhere to write it.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| B98  | What is the guardrail 7 vocabulary check, and what does it not cover? | **`forbiddenFlagVocabulary`: consistent, coherent, verified, validated, valid canon, no or without contradictions, conflicts, errors, issues or problems, all clear, passes, certified, guaranteed and a percentage, in English, and the Italian ones (coerente, verificato, validato, canone valido, nessuna contraddizione, tutto a posto, superato, certificato, garantito), each applied to text in either language.** Two tests scan: every template string of both languages and every flag rendered from a sample of each rule (`text.test.ts`), and every string of the entry's flag panel in both locales, formatters called (`flag-vocabulary.test.ts`). The same test shows the check catches the sentences it is there for, so a pass means something. Not covered: a name or a label a GM wrote ("The Coherent Order" is theirs), and the tool's own description, which has to say the words to deny them. The check is a test and not a runtime filter: at runtime every sentence is a template over data, so there is nothing a filter could catch that the test does not, and one that rewrote a GM's own entry name would be wrong.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| B99  | What do the eval worlds' planted contradictions come to?              | **Of the ten the labelled audit pairs plant (`AUDIT_PAIRS`), one is claims a rule sees, two are claims no rule looks at, and seven are prose with no claim form.** `packages/eval` has no planted contradiction of its own (its worlds are propagation and retrieval cases); the only labelled ones are the audit pairs of `packages/bench`, and `AUDIT_GOLD_CLAIM_FORMS` says for each what the rules can see of it. Seen: audit-04, Sera Voss working the Cistern Quarter in the first version of Valdoria Reach and posted to the Bell Quarter in the second, `located in` twice (`two_places`, case `sera-voss-in-two-quarters`). Claims, not seen: audit-07 and audit-08, who owns the harbour seal and the Brackish Hand: `owns` twice with two owners, but `owns` is not one-valued per subject and nothing reads the object end of a cardinality, so a GM who wanted those caught would have to say it is; the rules were not bent to fit it. Prose, no claim form: audit-01, 02, 03, 05, 06, 09, 10 (a role that ends against one that goes on, the absence of a captain, a secret that is live or displaced, present or absent during an event, a timeline and a mechanism, an amount and an act, how fast ice melts). The other three rules have no planted case, so three synthetic ones are written for them on the same world and marked so, with four cases that must raise nothing. The corpus runs against the pure rules (`packages/eval`) and through Postgres, claim by claim as a writer writes them (`constraint-eval.test.ts`): 1 of 1 planted, 3 of 3 synthetic, 0 cases with a flag nothing expected, both ways; the second also holds the eval's copy of the shipped predicates to the migrations. Mutating the engine (not skipping derived claims, not treating a repeated value as one, off by one at the end of an ending) each fails the test that names it.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| B100 | What does it cost?                                                    | **On the sample world nothing a save notices; on a 3000-entry world with one 1700-entry `part of` tree about a third of a save, after the first version cost about half.** The first version read every active claim of the universe on each refresh, the 12708 derived ones of the 3000-entry bench world included, and a review measured the save p50 going from 450 to 894 ms. Two changes, in `refreshConstraintFlags`: a derived claim is read only if its predicate is containment (nothing else derived is looked at by any rule), and a run with a scope reads only what the rules will look at for the entries judged (the touched ones and the subjects of stated claims pointing at them): their stated claims at either end, and, only of the values a one-valued predicate gives one entry twice, the claims of containment of any source. A derived claim between places no entry compares is never read, and `reads only what the touched entries need and still agrees with a run over the whole universe` runs every scope and the whole universe over one world and asks that nothing is raised, settled or rewritten (dropping the containment read fails it). Measured with `pnpm --filter @canonry/bench derived-claims -- --saves 60` on the shared dev Postgres at a load of 14 to 17, the time `refreshConstraintFlags` took inside the same run: sample world (Valdoria Reach `worldV2`, 34 entries) p50 70 ms for a save, which is within the noise of the derivation (taken back to back at a load of about 12, with only the first change in: 113 ms p50 for a save with the flags and 116 ms without); 3000 entries, 3956 claims, 12708 derived, widest region 1707 entries: flags p50 244 ms, p95 323 ms inside a save p50 of 676 ms, so the derivation is about 430 ms, B82's figure. The same run before the second change put the flags at 470 to 590 ms inside a save of about 1300 at a worse load, the reads of 14659 claims being most of it (a read of 400 ms against 30 for the rules themselves). **What it does not do:** it does not make flags free on a world whose containment is one tree of thousands, where the entries judged are the whole tree and every claim that points into it is read; a run over the entries a derivation actually changed would be smaller but cannot be enumerated for a derived claim a trigger deleted with its premise, which is why the scope is the derivation's region and not its writes. The numbers follow the load of a shared box: the saves of the three runs of one session ranged 676 to 1275 ms on the same code between a load of 14 and 32. |

## Builder's call (LOR-1315), December 2026, confirmed by Lorenzo on 2026-12-17

Decided by the agent that built LOR-1315 where the card and the design were silent. Confirmed by Lorenzo on 2026-12-17; moving a row means editing it and saying so on LOR-1315.

| ID  | Question                                                               | Answer                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| --- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| B58 | How does a client name the universe a call is about?                   | **An argument on every tool call, `universe`, the world's slug (its id works too), optional when the connection reaches exactly one.** The protocol revision 2026-07-28 has no session (no header, no state kept between requests), so "choose a world once" would need a session of our own, and a second replica would not know it. The adapter adds the argument to each tool's input schema and takes it out before the tool runs: the registry's own schemas do not change and no tool knows about it. A connection that reaches several worlds and names none is told which slugs it has. A new tool, `list_universes` (adapter-side, not in the registry, because it is about the grants and reads no canon), returns the worlds the connection reaches with the scopes it holds in each; it is counted and recorded like any call.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| B59 | Which tools does a connection see, and where is the scope checked?     | **Offered: `toolsForScopes` over every scope some universe granted it. Checked: per call, in the universe the call names (`requireUniverseScope`).** A tool whose scope was never granted anywhere is not in `tools/list` and is unknown to a call that names it (no step-up `403`: a client cannot learn what it was not given). A tool in a world where the scope was not granted is refused with the scope's name. A world that was not handed over, belongs to somebody else or does not exist is refused with one and the same message, so naming slugs probes nothing. The grants are read on every request (`resolveMcpPrincipal`), so narrowing or removing one in settings (LOR-1250) takes effect on the next call.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| B60 | What does `/mcp` speak, and what is in front of it?                    | **`routes/mcp/+server.ts` over the SDK's `createMcpHandler` (`@modelcontextprotocol/server` 2.5.0), revision 2026-07-28, stateless, with the SDK's stateless fallback for 2025-era clients left on.** A fresh `McpServer` is built per request for that request's principal (the principal travels in `AuthInfo.extra`); nothing outlives the request. The fallback costs nothing, serves the same tools from the same factory, and is what lets a connector that has not moved to the new revision reach Canonry; it is not a promise to keep it (it goes with one `legacy: 'reject'`). In front of the handler: an `Origin` check (the spec's MUST: a request with an `Origin` that is not this deployment's is `403`; assistants call from a server and send none, so there is no CORS and `/mcp` is not for browser pages), then `withMcpAuth`. Any method answers `401` with the challenge when there is no token; with a token only `POST` is served, `GET` and `DELETE` are `405`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| B61 | Where does the adapter end and the app begin?                          | **`packages/tools/src/adapters/mcp.ts` (`@canonry/tools/mcp`) knows MCP and nothing else; the app owns the token, the grants, the limit and the usage row.** The adapter registers each definition on an `McpServer`: the extended input, the output schema and annotations as the registry declares them, the result as both JSON text and `structuredContent`, a tool's own refusal as `isError` in its own words. Everything about the caller arrives as one function, `McpCallGate(definition, universe) => { ctx, done }`, which throws `McpRefusal` to turn a call away. `boundary.test.ts` now reads: every file outside `src/adapters/` is free of a transport, and each adapter imports its own SDK and the other's never.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| B62 | How is a connection rate-limited?                                      | **Per connection (the user and the client they connected), not per token; admitted atomically against the usage table, not from memory; 60 calls and 20 proposals in any 60 seconds.** A token lives 15 minutes and a refresh mints another, so a limit keyed on the token would reset every quarter of an hour for a client that refreshes. Admission is one transaction: `pg_advisory_xact_lock` on the connection, count the rows of the window, and insert the call's row as `in_flight` (`admitMcpCall`). A count read first and a row written later let 100 parallel proposals file 100 proposals (the reviewer reproduced it), so the decision and the record cannot be two steps; with the lock the second call of a burst waits for the first's row and counts it, exactly, across replicas too, and one connection's burst never queues another's. In-flight calls count from the moment they are admitted. Proposals have the lower figure because their cost is the GM's attention (each is a card in the review queue, guardrail 1), not compute. A call the limit turns away writes no row, only a log line, so a flood the limiter refuses cannot grow the table it scans (the table's retention is not decided here). The answer is a tool error saying how many seconds to wait, not an HTTP `429`: the model reads it and backs off, and a `429` would need the body parsed ahead of the SDK. If admission fails (the database is down) the call fails with the generic error. The numbers are constants (`MCP_RATE_LIMITS`), not settings, until somebody has a reason. |
| B63 | What is recorded of a call, and where?                                 | **One `mcp_call` row per tool call the limit let through: user, client id and name, tool, universe, outcome, error code, duration, time. No argument, result, entry name or message, ever.** The row is written when the call is admitted (`in_flight`) and finished when it ends. Not `model_call`: there is no provider, model or price here (the generation happens in the GM's assistant, design "Cost"). Outcomes: `ok`, `tool_error` (code: `not_found`, `forbidden`, `invalid_input`), `refused` (`universe_required`, `universe_not_granted`, `scope_not_granted`), `error`, and `in_flight`, which is what a row stays at only if the process died under the call or the write that finishes it failed. An `in_flight` row older than a few minutes is therefore a crashed call, and a reader of the table must treat it as one; there is no sweep job that settles it. A call the rate limit turned away has no row (B62). `user_id` and `universe_id` are `set null` on delete, as `model_call`'s are, so deleting an account or a world unlinks the history and does not rewrite it. A call the SDK answers before a tool is chosen (malformed JSON-RPC, a tool name that is not offered, arguments that fail the schema) never reaches the gate, does no database work, and is not recorded. A failure to finish the row is logged and never turns a finished call, a proposal already filed, into an error the client would retry. Migration 0009, purely additive; `migration-mcp-call.test.ts` replays 0000 to 0008 with a connected assistant in the database.            |
| B64 | What context does a tool run in?                                       | **The caller is the user with their real role in that universe (read from `universe_member`/owner), the locale is the account's preference, the origin is `mcp:<the client's registered name>`, and retrieval is the process's.** Only an owner can connect an assistant (Z4), so the role is `owner` in practice, but it is read and not assumed, so the tools' audience logic (`audienceOf`) is what decides what is shown and a change to who may connect needs no change here. An assistant sends no `Accept-Language` worth using and its user has an account, so the account's locale picks the predicate labels and the stop words. `search_canon` gets the shared Qdrant and the gateway embedder, which records its embedding cost on the asking user's `model_call` exactly as Ask's does (retrieval is free to the GM under §15, not free to Canonry).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| B65 | What does the model see when something goes wrong?                     | **A tool's own refusal in its own words; anything else as one fixed sentence, with the detail in the server log.** `ToolError`s are written for a model (`not_found`, `forbidden`, `invalid_input`) and are shown as they are. An exception nobody planned for can carry a connection string or a line of canon, so the model is told only that Canonry could not complete the call, and the usage row says `error`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| B66 | What did the privacy page and the server's `instructions` have to say? | **The page now says what an assistant's provider sees (and that a search it runs sends its query text, not the canon, to Canonry's embedding provider), that it can only propose, and what Canonry records of its calls; the `instructions` say the same three things to the assistant.** The old sentence ("sees only the universes and permissions you tick") stays and is still true. New: what it reads goes to its own provider under the GM's own terms (guardrail 5), anything it files waits in the review queue under its name until accepted (guardrails 1 and 2), and the record of its calls holds which tool, which world, when, how long and how it ended, never the text (B63). The page still says that disconnecting is not yet possible from the app: that screen is LOR-1250.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |

## Builder's call (LOR-1316), December 2026, not yet confirmed by Lorenzo

Decided by the agent that built LOR-1316 where the card and the design were silent. Not a decision of Lorenzo's until he says so; moving a row means editing it and saying so on LOR-1316.

| ID   | Question                                                           | Answer                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ---- | ------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| B110 | Where does the contract suite live, and what does it boot?         | **In `apps/web` (`src/lib/server/mcp/contract.test.ts`), against the real `/mcp` handler on a Node HTTP server on a loopback port, with a token signed by Better Auth's own key and real `mcp_grant` rows.** The handler (`createMcpEndpoint`, which the route is one line over) is in the web app, so a suite in `packages/tools` could not import it and would have tested the MCP adapter behind a gate written for the test. Through the real handler the suite also holds the host's half of the contract (the `universe` argument, the usage row that carries a refusal's code, `list_universes`). The client is the official `@modelcontextprotocol/client` over a real socket, not a `fetch` that calls the handler. The suite's cases are in `contract-cases.ts` beside it, and the fixture world is `seedWorld` of the tools package, exported as `@canonry/tools/testing` (a package that already holds it for its own tests; the boundary test still passes because it contains no transport).                                                                                                                                                                  |
| B111 | How is the audience that is not the GM reached?                    | **Through the MCP adapter itself (`registerMcpTools`) on a second in-process Streamable HTTP server whose gate hands the tools a viewer's context.** `/mcp` cannot produce one: a grant exists only for a world its user owns (`liveMcpGrants`, `ownedBy`), so the gate always resolves the owner. What that audience checks is what the adapter has to leave alone (a refusal, an empty answer, a gap page pass through unchanged), and a viewer's context is the one thing the host decides, so serving it from a test gate is faithful. When a non-owner can hold a grant, the second server goes and the real handler takes both audiences.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| B112 | What may differ between the adapters?                              | **Seven things, each asserted in the suite and named in its header.** (1) The `universe` argument on every MCP tool. (2) `list_universes`, which only the host adds. (3) A call the tool's schema rejects: the MCP SDK checks arguments before the adapter runs and answers in its own words ("Input validation error: Invalid arguments for tool X: field: reason") where the AI SDK path gives the tool's `invalid_input`; both name the field. (4) A failure nobody planned: raw in process, one fixed sentence over MCP (B65). (5) The origin on a proposal and the locale are the host's: the contexts of the suite carry the origin `/mcp` computes, so a proposal reads the same both ways. (6) The code of a refusal travels as `ToolError.code` in process and as the code recorded for the call over MCP, because the wire carries the words only. (7) The JSON Schema dialect: draft-07 with closed input objects on one side, 2020-12 with open ones and a `type: "object"` root on the other. Everything else (the payload, the refusal's code and words, the description, the title, the annotations, the output schema, the proposal written) must be equal. |
| B113 | What stops a tool from shipping unchecked?                         | **The cases are keyed by tool name and the suite fails when the set of names is not `ALL_TOOLS`'s.** Each tool needs a success, an input its schema rejects (naming the field), a refusal the tool decides (or a written reason it has none) and a call as somebody who is not the GM. Every case declares the outcome it expects, so a tool that stops refusing fails on the declaration even if both adapters still agree. A call that files proposals is run on each adapter from the same world, what it filed is compared and then deleted, and a case marked `twice` also compares the answer to a retry.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| B114 | Where does it run?                                                 | **A `mcp-contract` check in `.github/preflight.json` (a path scope of `packages/tools/**` and the MCP server files, Postgres only, under the `postgres` lock), and in CI by widening the tools filter to `...@canonry/tools`, so a change to a tool or an adapter runs the web app's tests as well.** The suite is also part of `pnpm test` of `web`, so a full run covers it.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| B115 | What did the suite find that it does not fix?                      | **A call the MCP SDK rejects for its arguments never reaches the host's gate, so it is not counted by the rate limit and leaves no `mcp_call` row.** The same holds for `initialize`, `tools/list` and an unknown tool: the limit and the usage row (B63: one row per tool call the limit let through) cover only calls that pass the SDK's own validation. Such a call runs no tool and reads nothing beyond the token and its grants, and its message names only the field and the schema's reason. Left as it is; the host could count a `tools/call` before handing the request to the SDK, or wrap the SDK's `tools/call` handler, and keep the schema visible to clients. Filed as LOR-1394.                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| B116 | Builder's call (LOR-1394): which calls are counted, and as what?   | **Every `tools/call` request is admitted by the host before the SDK sees it, so one the SDK rejects is limited and recorded like any other. It ends as `tool_error` / `invalid_input`, or `refused` / `unknown_tool` when the connection is not offered the tool; a name Canonry does not have is recorded as `unknown`, never as the client sent it. A JSON-RPC batch holding a tool call is refused (400). `initialize` and `tools/list` are still neither counted nor recorded. Not yet confirmed.** Supersedes B115 and the sentence of B63 about calls the SDK answers itself. Admission in front of the SDK, not a wrapper around its `tools/call` handler, because arguments that are not an object are rejected before that handler; the refusal over the limit is therefore written by the host. Batching left the protocol in 2025-06-18.                                                                                                                                                                                                                                                                                                                         | One request is one admission. A tool call that reaches the server is counted whatever the SDK thinks of it.     |
| B117 | Builder's call (LOR-71): how far is a failed vector write retried? | **The delete and upsert of `indexEntity` run up to three times, 250 ms then 1 s apart, on a 5xx or a request that got no answer, and no attempt starts once the write has spent 30 s. A 4xx, a client timeout and a width mismatch fail at once. Not yet confirmed.**                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | A vector already bought is written before it is bought again, and the job's lease is never what ends the retry. |

## Builder's call (LOR-1299), December 2026, not yet confirmed by Lorenzo

Decided by the agent that built LOR-1299 where the card and the design were silent. Not a decision of Lorenzo's until he says so; moving a row means editing it and saying so on LOR-1299. The pass is `packages/copilot/src/reading.ts` (`readEntry`), its writer `packages/db/src/queries/readings.ts` (`applyReading`), its eval `packages/eval/src/reading`.

| ID   | Question                                                                         | Answer                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ---- | -------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| B120 | Which sentences does a save read?                                                | **The ones nothing has read yet, kept per entry in `entry_reading` (migration 0011), not the job's old body.** An entry never read is read whole. A sentence that states nothing leaves no claim, so without the list a retry or an untouched sentence would be sent again and could come back different; a failed or switched-off reading stays unread and the next save reads it. A call carries 40 sentences with the entry's first three and two on each side of each as context, and what earlier calls read is kept when a later one fails. Headings are not read.                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| B121 | Which predicates can a reading produce?                                          | **The shipped and the universe's own entry predicates, and value predicates that take text or a number.** Not `statement` (it would be the sentence itself) and not yes or no (never words of the sentence). No new attribute predicate ships: `status` is the one the rules read.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| B122 | What does code hold a model's answer to?                                         | **The quote is located in a sentence the model was given and the claim's span is that whole sentence.** A subject or object is the entry itself or a name written in the sentence, so a pronoun that means another entry is not read; a value is cut from the sentence, so it is never a translation or a synonym; a claim its predicate does not admit is dropped.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| B123 | How is a name resolved?                                                          | **By name or alias, then without a leading article, and only when exactly one entry matches.** Two entries mean no claim and no draft: asking which one is the chip's question. The sentence is read again once the name names one entry, at the entry's next save.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| B124 | What is filed for a name nothing goes by?                                        | **One `draft_entity` proposal, trigger `save`, with no plan: the kind the model said (or the first one the predicate admits), the sentence as its body, fenced as the sentence was, and as its evidence.** Not filed again while one waits or after the GM turned it down, whoever filed it. Only a name with a capital, or in a script with none. Accepting it has the entry that named it read again. If an entry goes by the name by then, the accept writes nothing into canon and the proposal stands for that entry.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| B125 | What happens to claims when a sentence stays, changes or goes?                   | **It keeps its claims and ids and they follow it; a removed one has them retracted.** An edited sentence is a new one: an edge between two entries takes over the old row (with its interval and any revelation, since a player sees none of its words), a value claim is a new row with the old interval and no revelation, since a player sees the sentence behind it. A `statement` claim follows its sentence and is never retracted by the pass, which could not write it again. Undoing an accept moves the entry's claims back onto the restored text before the accepted revision goes, and brings back what a reading of that text retracted.                                                                                                                                                                                                                                                                                                                                                                                        |
| B126 | Two sentences that say one edge, and what a correction covers                    | **Two claims: for a reading the source in `claim_entity_active_key` is the sentence (migration 0011), and a merge of predicates keeps both and moves the corrections with them.** A correction covers every sentence of the entry that says the triple, ignoring case and a trailing stop in a value, and reading a symmetric or inverse predicate either way.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| B127 | What runs with generation off?                                                   | **No model, and the claims still follow their sentences.** A removed sentence takes its claims with it, since keeping them would leave a graph that disagrees with the text. An edited one, here and after a failed call, keeps its claims as they were: active, on the revision and sentence they were read from, with their interval and revelations, until something reads the new sentence and takes the row over or retracts it. Edited means a new sentence shares at least half the words and still says the names, or the value, the old one said. A sentence an accepted proposal rewrote is never read (B133), so its claim is retracted unless the old sentence still stands whole inside the new one. Meanwhile `/p` and a table caller of the read tools are not given a claim, fact or edge, whose sentence the entry no longer says (`statement` claims excepted). The hiding is interim: RD11 says players keep what was revealed until the GM reveals it again, and LOR-1583 replaces this filter with the revealed version. |
| B128 | Which model, and what does it cost?                                              | **The `cheap` purpose, with no new `model_config` row; operation `reading.extract` at 0 credits, recorded in `model_call` as `indexing`.** A save must not cost credits for the GM's own text to be read.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| B129 | When does it run, and what does it write on a claim?                             | **In the canon-save job beside the other engines, only for a job a human save scheduled (an accept, an import and a backfill read nothing).** `author_kind` is `human`; a claim read from a session's own entry over a predicate that holds over time starts at that session. A save made while the model reads makes the run `stale`, which writes nothing and reads again, three times at most.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| B130 | Where is a reading marked (guardrail 2)?                                         | **Wherever a claim nobody asserted is shown: the word "read" in the relations and Facts panels (the dashed pill of a derived row, with its sentences on demand), the activity feed, table pins, the path of a proposal's evidence and the claims that block a session move.** A row the GM also asserted or accepted is theirs and looks as before. The read tools already give `evidence.sourceKind: "reading"`, Ask cites sentences and never claims, and `/p` shows a claim only once it is revealed, which no screen does for a reading. A fact read in another entry's text names that entry and highlights nothing in this body.                                                                                                                                                                                                                                                                                                                                                                                                        |
| B131 | Does a create ever write over an entry a person made or wrote in? (refines #160) | **No.** The slug fold applies only to an entry whose every revision is an accepted proposal's; otherwise the new entry gets a free slug beside it. Undoing an accept that landed on an existing entry restores it (a fold) or changes nothing (a reading's draft), and never deletes it.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| B132 | Can a session with read claims be renumbered? (refines B20)                      | **Yes, unconfirmed by Lorenzo.** A start a reading took from its own session entry is not a number somebody set: it follows its session, so in one transaction (the derivation lock, then the ordinal lock) those starts are lifted, the move is checked against every other bound, and each is put back at its session's number. This holds for every session the move passes, so passing another read session is not refused. A `validTo`, or a start anybody else set, still refuses it.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| B133 | Is accepted AI or import text read? (SPEC §3)                                    | **No, until the GM edits it.** A reading is made only from the GM's own text, decided per sentence from the revision history: a sentence belongs to the author of the revision that brought it in, so one an accepted proposal introduced is not read however often the GM saves around it. In that comparison a `[[link]]` counts as the entry it names, so a save that rewrites an alias to the entry's name changes nobody's authorship and a proposal that points the link elsewhere does. Where a target names no entry or several (an entry renamed with its old name kept nowhere, say), a sentence that was not the GM's stays so, and an accepted proposal's change is never the GM's.                                                                                                                                                                                                                                                                                                                                               |

## Round twenty-two, December 2026: the redesign

Decided by Lorenzo on 2026-12-21, on five artifacts in Vera, after he asked for a redesign of everything from the landing to the last page, flows included. The chosen version stays open there as `canonry-prodotto`, `canonry-porta` and `canonry-design-system` until it is built: they are drawings, these rows are the decision, and the values live in `packages/tokens` once LOR-1589 lands. Where a row here disagrees with an earlier one, this one wins.

The walk that shaped RD7 to RD12, clicks and pages counted on the app that day against the drawing: sign-up to a first entry 5 clicks over 4 pages, now 4 over 3; sign-up to an imported world 8 over 5, now 5 over 4; changing an entry and deciding ten proposals 15 over 4, now 13 over 1; revealing something and seeing it as a player 3 over 2, now 2 over 1.

| ID   | Question                                      | Answer                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | Rule it creates                                                                                                                                 |
| ---- | --------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| RD1  | What does Canonry look like?                  | **The manuscript.** The warm ground stays, lighter (`#fffdf8` page, `#f5eddf` frame), and the ink is near black (`#2a1f16`) instead of brown. Three other directions were drawn and refused first: a sea chart, a two-ink fanzine, a neutral grey notebook. Two warm ones were refused beside this one: a game box and a candle-lit room.                                                                                                                                                                         | A primary action is ink. Brown is never a text or button colour of its own.                                                                     |
| RD2  | Which faces, and where does the serif stop?   | **Literata where a person reads (entry names, titles, the text of an entry, quoted sentences, diffs), Inter wherever a person presses, fills in or scans.** Page titles 34/40, sections 22/28, entry text 17/29, controls 15/23, detail 13/19, the landing's title 60/62.                                                                                                                                                                                                                                         | A control, a label or a table cell in the serif, or a size outside the scale, is a violated rule.                                               |
| RD3  | How is what the Loremaster adds told apart?   | **By a colour and by a line, always both.** Amber (`#8a5200` text, `#d2952e` line, `#fdeabf` fill in light; `#ffc85c`, `#a87a2a`, `#3f2d0b` in dark) belongs to the Loremaster and to nothing else. Lines are a legend used everywhere, in text and between entries: solid is canon, dashed is proposed, dotted is derived by a rule. Accepting draws the dashed line solid. Because amber is taken, "you are here" and selection are leather (`#f3e6cd`, `#d9bd93`), a warning is burnt orange and an error red. | Amber on a button, a link, a warning or a selection is a violated rule. So is a proposal that shows only the colour or only the line.           |
| RD4  | What is the mark?                             | **The circle to complete.** A C drawn as one finished line, its opening closed by three amber dots: what you wrote, and what is proposed. Under 24px the dots become one short stroke. As the loader, the line is drawn and then the dots light up.                                                                                                                                                                                                                                                               | The mark never wears the Loremaster's face: the product has to stand with the AI off.                                                           |
| RD5  | Does the Loremaster have a mascot?            | **Yes, "il legame": two entries and the line between them, which together make a face.** Nine expressions, each tied to something that is really happening: ready, listening (the GM is writing), reading, drafting, waiting for the GM, accepted (once), error, asleep (AI off), at the table. The line follows RD3's legend. An octopus and a book that is a mimic were drawn and not taken.                                                                                                                    | It always sits beside a sentence that says the state. It never appears in an entry's text, in the players' wiki, in payments, or as decoration. |
| RD6  | What moves?                                   | **Only what changed, because somebody acted or something happened.** Press 120ms, change 200ms, panel 320ms, a line being traced 640ms, a 460ms spring for the mascot and milestones only. The mascot at work and the loader are the only loops. Reduced motion keeps every state change and lets nothing travel, as Q6 set.                                                                                                                                                                                      | An animation outside those five, a loop anywhere else, or motion on page load beyond one entrance is a violated rule.                           |
| RD7  | What are the places of the app?               | **One to decide, one to write, one to play.** `Da decidere` first, then Mondo (Panoramica, Voci, Mappa dei legami) and Al tavolo (Campagna, Gioca, Giocatori), with the world's settings and the account at the foot. On a phone: Decidi, Voci, a centre plus, Campagna, Altro. The rail closes to icons alone, with each name on hover and focus; it starts closed while writing, and once the GM opens or closes it, that choice holds everywhere.                                                              | A new page belongs to one of these places. A job is never offered in two.                                                                       |
| RD8  | Where is a proposal decided?                  | **In one queue, and beside the entry that caused it.** Edits, imports, sentences that do not add up and connected assistants are one list with the change in context, decided one at a time with A and S. The plan, review and import review pages go away.                                                                                                                                                                                                                                                       | No accept-all, as guardrail 1 says. A decision control anywhere else is a violated rule, except under an answer in Ask.                         |
| RD9  | What happens after a save?                    | **The GM stays on the page.** Writing happens where reading does. After a save the pane lists what the change touches, each droppable, and drafting starts only from a button that carries its price. New names and what was read sit in the margin beside their line, and under the text on a phone.                                                                                                                                                                                                             | Nothing in the editor moves the caret or writes into the text. No credit is spent without its price on the button.                              |
| RD10 | Where does the Loremaster live?               | **In a pane beside every page, with the same conversation at full width at `/ask`.** An entry it proposes is decided under the answer.                                                                                                                                                                                                                                                                                                                                                                            |                                                                                                                                                 |
| RD11 | How do players come to know something?        | **The GM reveals from the entry, sentence by sentence and link by link, with what they will read beside it. An edit to an entry the players already know reaches them only when the GM reveals it again** (LOR-1583). The table keeps its one-tap reveal.                                                                                                                                                                                                                                                         | `/p` never renders text the GM has not revealed in that form.                                                                                   |
| RD12 | What are the landing and the door?            | **The landing opens on the product's own gesture**: change a sentence, see what it touches, decide one proposal, with no model running. Sign-in and sign-up are one split page. After sign-up a person writes one sentence about their world or brings notes; the world gets a working name they can change.                                                                                                                                                                                                      | The landing claims only what the released app does.                                                                                             |
| RD13 | How are settings arranged?                    | **Two names and one shape.** `Impostazioni` is the world's, `Account` is the person's, each a rail of sections (this takes back Y5's rail-less world page). Kinds, links and connected assistants live in the world's. The language selector shows drawn flags beside the language's own name, which takes back I5's refusal: the control says plainly that it changes the interface.                                                                                                                             |                                                                                                                                                 |
| RD14 | The map of links, and the world at a session? | **The whole world in one map, opened centred on the entry the GM came from, with a session cursor on it.** The list of an entry's links stays beside the entry. What changed at each session is listed in Campagna.                                                                                                                                                                                                                                                                                               | Every line of the map can show the sentence it comes from.                                                                                      |
| RD15 | Two sentences that do not add up?             | **Side by side in `Da decidere`, both quoted**, and a quiet mark on the sentence inside the entry that leads there.                                                                                                                                                                                                                                                                                                                                                                                               | Never which one is right, never that the rest is fine (guardrail 7).                                                                            |

## Builder's call (LOR-1590), December 2026, not yet confirmed by Lorenzo

Decided by the agent that built LOR-1590 where the card and RD4 and RD6 were silent. Not a decision of Lorenzo's until he says so; moving a row means editing it and saying so on LOR-1590.

| ID   | Question                        | Answer                                                                                                                                                                                                                                                                                                                         |
| ---- | ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| B140 | Which waits take the loader?    | **The next page (in place of the thin bar, after the same 150ms), the entry panel on Ask and a running import.** A line of text that waits inside a list (the palette, the table's search) stays a line of text, and a pending button is the controls' own (LOR-1592), with the small mark in the button's ink, never amber.   |
| B141 | Which cut does each asset take? | **The SVG favicon and the 16px image take the small cut, everything from 32px up the three dots.** The app's manifest gets a separate maskable 512 with the mark inside the safe zone, the landing's has none. The PNG and ICO files were rendered once from the same geometry with headless Chrome; no script for it is kept. |

## Builder's call (LOR-1591), December 2026, not yet confirmed by Lorenzo

Decided by the agent that built LOR-1591 where the card and RD5 and RD6 were silent. Not a decision of Lorenzo's until he says so; moving a row means editing it and saying so on LOR-1591.

| ID   | Question                                   | Answer                                                                                                                                                                                                                                                                                             |
| ---- | ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| B142 | Which state wins when several are true?    | **Asleep, then at the table, then reading or drafting, then accepted (2 seconds), listening, error, a save being read, waiting, ready.** Each face stays at least 600ms. Only reading and drafting loop; accepted and waiting move once.                                                           |
| B143 | Where does the face appear?                | **The Ask launcher and panel, `/ask`, the proposal inbox (large over an empty queue), the two generation-off notices (world settings, entry page), a model running, the table only while it drafts an NPC, and the phone's top bar (B153).** The palette, the players' wiki and billing have none. |
| B144 | How does a page know a save is being read? | **A queued or claimed save job touched in the last ten minutes.** While one runs, the page reads that and the pending count every two seconds from `/w/[universe]/loremaster`, and reads the count again after a decision.                                                                         |

## Builder's call (LOR-1593), December 2026, not yet confirmed by Lorenzo

Decided by the agent that built LOR-1593 where the card, RD7 and RD13 were silent. Not a decision of Lorenzo's until he says so; moving a row means editing it and saying so on LOR-1593.

| ID   | Question                                                              | Answer                                                                                                                                                                                                                                                                               |
| ---- | --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| B150 | How is the rail's state remembered, and which pages count as writing? | **A cookie, `canonry_rail`, read by the server so nothing flashes; `Ctrl` or `Cmd` with `.` toggles it.** It is per browser, not per account: following the account needs a column beside `user.locale`, which is a migration. Writing pages are the entry editor and a work's node. |
| B151 | Where did what the sidebar held go?                                   | **Recent entries are Panoramica's Continue row; the unfinished settings are a count on Impostazioni, listed on that page; the two quota meters are on the plan page, and the shell warns at a tenth or less left.** The account menu stays under the person's name at the foot.      |
| B152 | Which doors move with the pages that left the rail?                   | **Import is offered on Voci, in the world's settings, in "Altro" and the palette; the relation and kind catalogues only in the world's settings, so Voci's header loses its two links.** On a phone the centre plus is the one way to start an entry there.                          |
| B153 | What does the phone hold besides the five places?                     | **The top bar has the mark, the world, search and the Loremaster's face with its sentence, in place of the "✦" tab. "Altro" is a bottom sheet: the world switcher, the other places, the world's settings, past conversations, the account, the guides, privacy and sign out.**      |
| B154 | What do the places open until their pages move?                       | **Da decidere opens `/proposals`, Campagna `/works`, Gioca `/table`, and those pages keep their titles.** Mappa dei legami is not listed until it has a page (LOR-1273).                                                                                                             |
| B155 | RD3 makes "you are here" leather. Why is the current place ink?       | **Because the drawing Lorenzo approved paints it ink, in the rail and in the phone's "Altro" sheet, and that is kept.** Leather stays RD3's for selection inside a page and for the current world in the switcher.                                                                   |
