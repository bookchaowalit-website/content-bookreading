# Does the translator keep the meaning?

`../quality_checks.py` finds text that got lost. This finds a sentence that is there and says something else.

`cases.json` holds 17 short Chinese passages, written for this test, with 83 points that a right Thai translation
must make: who did it, numbers, negation, idioms, family words, tone. A second model (the judge) says which points a
translation makes. Six points are told only by the chapter before, for example whether 姑姑 is ป้า or อา.

Run it by hand from `ai-service/`, before and after a change to a prompt, a model or what is sent along. It calls
OpenAI with the key in `OPENAI_API_KEY`, so it costs money, and it is not part of CI (CI tests the scoring only).

```bash
python translation_eval.py check-judge                                  # under a minute
python translation_eval.py run --runs 3 --out after.json                # under a minute
python translation_eval.py compare evals/baseline.json after.json
```

`check-judge` gives the judge a right translation of every passage, and the same with one mistake put in for each
point. It must pass every point of the first, find the mistake in the second, and still pass the points beside it
(up to 1 in 20 may fall with the mistake).
Trust a score only when it does; look there first after a change to a case, the judge's model or its prompt.

## Results of 2026-12-30

`gpt-6-luna` translates, `gpt-6.2-sol` judges, 3 runs. `baseline.json` is the first row.

| | Whole | Told by the chapter itself | Told only by the chapter before |
|---|---|---|---|
| As the app does it | 242/249 (97%) | 228/231 (98%) | 14/18 (77%) |
| With the chapter before sent along (`--earlier`) | 244/249 (97%) | 231/231 (100%) | 13/18 (72%) |

- The judge, twice: 83 of 83 points passed in the right translations, 83 of 83 mistakes found, and 318 of 321 points
  beside a mistake still passed. The other three are wrong because of that mistake (when the one who punches changes, so does
  the one whose wrist is held).
- Short passages are close to the top of what this can measure. It shows what gets worse; to show that something got
  better it needs harder cases.
- Sending the text of the chapter before did not help in these runs. 姑姑 was อา in all six, also when that text said that
  she is the elder sister (ป้า).
- The same translator does not score the same twice: earlier runs of the same day differed by 2 to 3 points in 100. Look
  at the points `compare` lists as changed in every run, not at the total alone.

## What it does not tell

- The passages are short. A long chapter, cut into parts, can go wrong in ways that these cannot show.
- Whether the Thai reads well is not scored.
- Both models are OpenAI's and may share a blind spot. No native reader of Chinese has checked the passages.

## Adding a case

Write the passage yourself: this repository is public, so no text from a novel that is under copyright. Every point
needs a `claim` and `wrong`: words of the `reference`, and what to put in their place to get that point wrong. A point that
only the chapter before tells gets `"needs_earlier": true`, and the case an `earlier` text of at most 200 characters. Then
run `check-judge --case <id>`, and make a new baseline: a test fails until it belongs to the changed cases.
