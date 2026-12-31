# The Loremaster's pictures

He is drawn frame by frame. `build.ts` turns the source frames into what ships in `../../art/`,
which is committed and, like the rest of this package, MIT.

```bash
node scripts/sage/build.ts <sources>              # every state, from packages/tokens
node scripts/sage/build.ts <sources> idle,table   # some of them
```

It takes about half an hour for all twelve. `<sources>` holds one folder per state (`idle`,
`greeting`, …) of `000.png`, `001.png`, …: 940 × 940 frames on pure green, 12 a second, the first
and the last the same rest pose.

## The sources

They are not in git: they are large, and the maintainer keeps them, with the scripts that made
them. The models and prompts are below; the approved figure they start from is kept by the
maintainer and some frames were retouched by hand, so a new run would not be identical.

A key pose of each state was drawn from the approved figure with
`openai/gpt-image-2.6/sunburst/edit`, and the frames between the poses come from the video model
`kling/v4/image-to-video` at 720p, each clip starting and ending on the rest pose (`done` starts on
the offered card) and cut to 12 frames a second. Some frames of the die on the table were then
retouched by hand.

<details>
<summary>The prompts of the key poses</summary>

Every one begins: This is one frame of a hand-drawn 2D animated film. Draw another key frame of the SAME shot. Same character, identical design, line, colours, scale and camera; the hat, head, table and body stay in the same place unless said otherwise; the background stays one solid uniform pure chroma green #00FF00 with no shadow. Professional animation drawing of arms and hands: correct anatomy, believable elbow, wrist and foreshortening, four fingers and a thumb on each hand, exactly two arms and two hands. Nothing is cut by the edges of the frame, no motion lines, no text besides what is asked. The pose:

- `drop`: he is just letting go of a die. The arm on the viewer's right reaches forward and low, the hand hovers a palm's height above the table, turned palm down, fingers half open and curved downward, and one golden twenty-sided die is right under the fingertips, touching the wooden table, just released. No part of the die is above the hand. He looks down at it, brows raised. his other hand (viewer's left) stays resting relaxed on the table.
- `fist`: he shakes a die inside his closed hand: the hand on the viewer's right is a loose closed fist at chest height beside the beard, back of the hand toward the viewer, the die is fully hidden inside it and nothing is visible outside the fist. He looks at the fist with a sly smile, one eyebrow up. his other hand (viewer's left) stays resting relaxed on the table.
- `greet`: he greets the viewer with a warm open smile, head tilted a little. The arm on the viewer's right is raised, elbow bent, forearm vertical, open palm facing the viewer beside the hat brim without covering the face, fingers spread naturally. his other hand (viewer's left) stays resting relaxed on the table.
- `die1`: he is about to roll a die. The hand on the viewer's right is lifted to chest height beside the beard, loosely closed around a golden twenty-sided die that shows between the fingers. He looks at that hand with a sly smile, one eyebrow up. his other hand (viewer's left) stays resting relaxed on the table.
- `die2`: he has just rolled a golden twenty-sided die. The arm on the viewer's right is stretched forward low over the table, hand open, palm down, fingers extended after the release. The die lies on the table in front of the beard, front face reading 20 clearly. His pupils look down at the die, brows raised in suspense. his other hand (viewer's left) stays resting relaxed on the table.
- `die3`: a golden twenty-sided die lies on the table in the centre in front of the beard, its front face reads 20 clearly. Both his hands rest on the table at the two sides of the die, palms down. He is quietly delighted: eyes closed as two smiling arcs behind the glasses, cheeks up, small open smile.
- `write`: he writes with a red feather quill held properly between thumb and two fingers of the hand on the viewer's right, nib on a sheet of cream paper lying flat on the table in perspective, with two short lines of ink squiggles. His other hand holds the sheet still. He looks down at the paper, concentrated.
- `read1`: he reads a thick open book with a dark brown leather cover, held upright in both hands standing on the table, pages facing him, the cover facing the viewer, fingers wrapped around the cover's edges, thumbs behind. The eyes look down into the book over its top edge. The book covers the lower beard, not the face.
- `read2`: he reads a thick open book lying on the table in perspective, cream pages with faint lines. One hand (viewer's left) keeps the page open, the hand on the viewer's right is turning a page, which is caught halfway, curved in the air between two fingers. He looks down at the page.
- `search`: he holds a round magnifying glass with a brass ring and wooden handle in the hand on the viewer's right, up in front of his eye on that side, so that the eye looks comically bigger through the lens. He is curious, the other eyebrow raised. his other hand (viewer's left) stays resting relaxed on the table.
- `think`: he is thinking: the hand on the viewer's right strokes his beard, thumb and fingers around it below the moustache, elbow on the table; pupils look up to the side, brows slightly raised, mouth closed. his other hand (viewer's left) stays resting relaxed on the table.
- `listen`: he listens closely: the hand on the viewer's right is cupped behind his ear on that side, elbow bent, head leaning a little toward it, eyes wide and attentive on the viewer, light smile. his other hand (viewer's left) stays resting relaxed on the table.
- `offer`: he offers the viewer a small amber yellow card with rounded corners held by its lower corner between thumb and fingers of the hand on the viewer's right, at chest height beside the beard, tilted toward the viewer. The card has a dashed dark outline inside and three short dark lines. Friendly questioning look, brows raised. his other hand (viewer's left) stays resting relaxed on the table.
- `done`: he holds a small amber yellow card with rounded corners by its lower corner in the hand on the viewer's right, at chest height beside the beard. The card has a solid dark outline inside and three short dark lines. He nods, content: eyes closed as two smiling arcs, small smile. his other hand (viewer's left) stays resting relaxed on the table.
- `sorry`: he is sorry something went wrong: the hand on the viewer's right lifts the hat a little by the brim on that side, showing some white hair, head tilted, brows slanted up in the middle, a small embarrassed crooked mouth, looking at the viewer. his other hand (viewer's left) stays resting relaxed on the table.
- `asleep`: he is asleep: arms folded on the table, the head sunk lower and leaning on the folded arms, the hat slipped forward down to the glasses, eyes closed as two gentle downward arcs, mouth relaxed.

</details>

<details>
<summary>The prompts of the clips</summary>

Every one begins: Traditional 2D hand-drawn character animation, clean flat colours, fixed camera, no zoom, no cut, no motion blur, background stays solid pure green. Natural acting with weight, anticipation, arcs and settle; hands keep correct anatomy with four fingers and a thumb. The head, hat and beard keep their exact design.

- `die` (9 s): He puts one hand under the table edge, brings it up as a closed fist with a die hidden inside and shakes the closed fist twice beside his beard; the hand never opens and nothing leaves it while he shakes. Then he lowers the fist to the table and opens the fingers downward, palm down: a single golden twenty-sided die comes out from under the fingers directly onto the wood and rolls a short way and stops in front of him on 20. There is only ever one die and it never goes up in the air. He watches it, holds his breath, then smiles delighted. At the end he covers the die with his hand, hides it under the table edge and rests one hand on the other again.
- `idle` (10 s): Almost still, quietly alive: he breathes, blinks twice, glances at one side and then at the other, taps two fingers of the upper hand twice, then calmly swaps which hand is on top, and comes back to the starting pose.
- `listen` (6 s): He lifts one hand and cups it behind his ear, leans a little and listens with interest, blinks and nods very slightly while he listens, then lowers the hand onto the other one.
- `read` (9 s): He takes a big old book from under the table edge, lays it open on the table and reads; his eyes run along the lines, he turns one page from right to left, the page bends in a natural arc and settles, then he closes the book, puts it away under the table edge and rests one hand on the other.
- `search` (8 s): He takes a brass magnifying glass from under the table edge, raises it to his eye, which looks big through the lens, looks left and right through it searching, then lowers it, puts it away under the table edge and rests one hand on the other.
- `think` (8 s): He brings one hand to his beard and strokes it slowly downward twice while he thinks, looking up to one side and then to the other, then lowers the hand onto the other one.
- `offer` (7 s): He takes a small amber card with a dashed outline from under the table edge and offers it to the viewer, holding it steady by a corner, tilting it once toward the viewer with a questioning look and waiting; then he puts it away under the table edge and rests one hand on the other. The card never changes.
- `sorry` (6 s): He raises one hand to the brim of his hat, lifts it a little and scratches the side of his head with an embarrassed look, then settles the hat back and lowers the hand onto the other one with a small apologetic smile that fades.
- `asleep` (10 s): He yawns, folds his arms on the table and sinks his head on them, the hat slips down over his forehead; he sleeps, breathing slowly, the back rising and falling; then he lifts his head, blinks awake and rests one hand on the other.
- `done` (4 s): He holds an amber card with a solid outline, nods once, content, with closed smiling eyes, then lowers the card under the table edge and rests one hand on the other.

</details>

## What `build.ts` does

It takes the green off, rounds the ends of the table, drains the amber from him as he falls asleep,
smooths the grain of the flat areas and drops the frames that do not differ from the one before.
For each state it writes, in a small set (224 px wide, at most 190 KB a state) and a large one (392 px,
at most 440 KB):

- `<state>-<part>.avif`: the distinct tiles of the frames of each part (`intro`, `loop`, `outro`,
  `acts`), so that only the part being played is decoded;
- `<state>.json`: which tiles make each frame, and the sequences with their times;
- `still/<state>.avif`: the still picture.

The marks in `CUTS` are source frame numbers. A loop closes on the closest pair of frames inside
its window, with two blended frames where they do not quite meet, or plays forwards and back.
Frames where the model cut a hand by the edge of the picture are left out.
