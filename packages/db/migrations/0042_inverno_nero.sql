-- "Sable" is black, not sand.
UPDATE "narration_style_label" SET "example_sentence" = replace("example_sentence", 'Inverno Sabbia', 'Inverno Nero') WHERE "example_sentence" LIKE '%Inverno Sabbia%';
