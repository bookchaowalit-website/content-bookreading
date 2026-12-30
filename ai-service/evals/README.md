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
point. Trust a score only when it finds (nearly) all of them; look there first after a change to a case, the judge's
model or its prompt.

## Results of 2026-12-30

`gpt-6-luna` translates, `gpt-6.2-sol` judges, 3 runs. `baseline.json` is the first row.

| | Whole | Told by the chapter itself | Told only by the chapter before |
|---|---|---|---|
| As the app does it | 241/249 (97%) | 229/231 (99%) | 12/18 (67%) |
| With the chapter before sent along (`--earlier`) | 237/249 (95%) | 224/231 (97%) | 13/18 (72%) |

- The judge marked 83 of 83 right translations right and found 83 of 83 mistakes, twice.
- Sending the text of the chapter before made no difference beyond chance. 姑姑 stayed อา in every run although that
  text says she is the elder sister. Family relations have to be told to the model in so many words.
- Two results of the same translator differ by about 2 points in 100. Look at the points `compare` lists as changed in
  every run, not at the total alone.

## What it does not tell

- The passages are short. A long chapter, cut into parts, can go wrong in ways that these cannot show.
- Whether the Thai reads well is not scored.
- Both models are OpenAI's and may share a blind spot. No native reader of Chinese has checked the passages.

## Adding a case

Write the passage yourself: this repository is public, so no text from a novel that is under copyright. Every point
needs a `claim` and `wrong`: words of the `reference`, and what to put in their place to get that point wrong. A point that
only the chapter before tells gets `"needs_earlier": true`, and the case an `earlier` text of at most 200 characters. Then
run `check-judge --case <id>`, and make a new baseline.
