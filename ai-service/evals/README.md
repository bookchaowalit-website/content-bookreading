# Does the translator keep the meaning?

`../quality_checks.py` finds text that got lost. This finds a sentence that is there and says something else.

`cases.json` holds 33 short Chinese passages, written for this test, with 148 points that a right Thai translation
must make: who did it, numbers, negation, idioms, family words, tone. A second model (the judge) says which points a
translation makes. Twenty points are told only by a chapter before, for example whether 姑姑 is ป้า or อา.

Run it by hand from `ai-service/`, before and after a change to a prompt, a model or what is sent along. It calls
OpenAI with the key in `OPENAI_API_KEY`, so it costs money, and it is not part of CI (CI tests the scoring only).

```bash
python translation_eval.py check-judge                                  # under a minute
python translation_eval.py run --runs 3 --out after.json                # about a minute
python translation_eval.py compare evals/baseline.json after.json
```

`check-judge` gives the judge a right translation of every passage, and the same with one mistake put in for each
point. It must pass every point of the first, find the mistake in the second, and still pass the points beside it
(up to 1 in 20 may fall with the mistake).
Trust a score only when it does; look there first after a change to a case, the judge's model or its prompt.

## Results of 2026-12-30

`gpt-6-luna` translates, `gpt-6.2-sol` judges, 3 runs. `baseline.json` is the first row.

| | Whole | Told by the chapter itself | Told only by a chapter before |
|---|---|---|---|
| As the app does it, with story notes | 439/444 (98%) | 381/384 (99%) | 58/60 (96%) |
| Without them (`--no-story`) | 415/444 (93%) | 377/384 (98%) | 38/60 (63%) |

- An earlier run of the same day, before a last small fix, gave 433/444 with notes and 57/60 in the last column.
- Story notes (`../story_notes.py`) say who is who and what happened, and go from chapter to chapter. They cost one more
  call and about a third more tokens.
- **Expect less than 96% on a new novel.** The notes were improved while looking at most of these passages. The two written last
  and not looked at first (`uncle-the-carpenter`, `aunt-in-the-city`) went from 0 to about 6 in 10 right on the word for the
  relative (16 of 24 in four measurements). When it fails, the model wrote the relation into the notes wrongly or not at all.
- Where Chinese gives a hint, or the likely guess is right (`ship-name`, `younger-maternal-aunt`), the notes change little.
- The judge passed 148 of 148 points in the right translations and found 148 of 148 mistakes. Most points it failed
  beside a mistake are wrong because of that mistake.
- The same translator does not score the same twice: runs of the same day differ by 2 to 3 points in 100. Look at the
  points `compare` lists as changed in every run, not at the total alone.
- Sending the text of the chapter before, in place of notes, did not help in an earlier measurement.

## What it does not tell

- The passages are short. A long chapter, cut into parts, can go wrong in ways that these cannot show.
- Whether the Thai reads well is not scored.
- Both models are OpenAI's and may share a blind spot. No native reader of Chinese has checked the passages.
- At most two earlier chapters are tried. How the notes hold after a hundred chapters is not measured.
- Chapters translated out of order: notes are not made again for the later ones, so what a skipped chapter tells reaches
  them only when they are translated again.

## Adding a case

Write the passage yourself: this repository is public, so no text from a novel that is under copyright. Every point
needs a `claim` and `wrong`: words of the `reference`, and what to put in their place to get that point wrong. A point that
only a chapter before tells gets `"needs_earlier": true`. The case then needs `earlier_sources`, those chapters in Chinese
for the translator, and `earlier`, what they tell in Thai for the judge. Then run `check-judge --case <id>`, and make a new
baseline: a test fails until it belongs to the changed cases. Write a few passages last, and measure them before you
look at what goes wrong: only those tell how well a change works on text it was not made for.
