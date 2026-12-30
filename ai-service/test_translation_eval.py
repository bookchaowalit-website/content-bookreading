"""The meaning test itself: its passages are sound, and its score says what the marks say. No model is called."""

import json

import pytest

import translation_eval as ev

CASES = ev.load_cases()
POINTS = [pytest.param(case, point, id=f"{case.id}/{point.id}") for case in CASES for point in case.points]


def everything(met):
    async def judge(case, translation):
        return {point.id: met for point in case.points}

    return judge


async def exact_judge(case, translation):
    """Marks a point right when the reference's own words are there."""
    return {point.id: point.right_text in translation for point in case.points}


async def reference_translator(case):
    return {"literal": "x", "final": case.reference, "tokens": 1, "issues": []}


def test_case_and_point_ids_are_unique():
    assert len({case.id for case in CASES}) == len(CASES)
    for case in CASES:
        assert len({point.id for point in case.points}) == len(case.points) >= 4


@pytest.mark.parametrize("case, point", POINTS)
def test_every_point_has_a_mistake_that_changes_the_reference(case, point):
    assert point.kind in ev.KINDS
    assert point.right_text in case.reference
    assert point.right_text not in case.with_mistake(point)


@pytest.mark.parametrize("case", CASES, ids=lambda case: case.id)
def test_glossary_names_are_in_the_source_and_the_reference(case):
    for row in case.glossary:
        assert row["original"] in case.source
        assert row["translation"] in case.reference


@pytest.mark.parametrize("case", CASES, ids=lambda case: case.id)
def test_what_needs_the_chapter_before_has_one(case):
    assert bool(case.earlier) == bool(case.earlier_sources)
    assert case.earlier or not any(point.needs_earlier for point in case.points)


async def test_points_that_need_the_chapter_before_are_counted_apart():
    case = next(case for case in CASES if case.earlier)
    point = next(point for point in case.points if point.needs_earlier)

    async def guesses_wrong(case):
        return {"literal": case.reference, "final": case.with_mistake(point), "tokens": 1, "issues": []}

    text = ev.report(CASES, [await ev.run_once(case, exact_judge, guesses_wrong)])
    rest = len(case.points) - 1
    assert f"Told by the chapter itself: {rest}/{rest}" in text
    assert "Told only by the chapter before: 0/1" in text


def verdicts(case, **change):
    rows = [{"number": n, "quote": "", "met": True} for n in range(1, len(case.points) + 1)]
    rows[0].update(change)
    return rows


def test_verdicts_are_read_by_point():
    case = CASES[0]
    marks = ev.read_verdicts(json.dumps({"verdicts": verdicts(case, met=False)}), case)
    assert marks == {point.id: number > 0 for number, point in enumerate(case.points)}


@pytest.mark.parametrize("change", [{"number": 2}, {"number": 99}, {"met": "yes"}, {"met": None}])
def test_an_unclear_verdict_is_not_a_mark(change):
    with pytest.raises(ValueError):
        ev.read_verdicts(json.dumps({"verdicts": verdicts(CASES[0], **change)}), CASES[0])


def test_a_missing_verdict_is_not_a_mark():
    with pytest.raises(ValueError):
        ev.read_verdicts(json.dumps({"verdicts": verdicts(CASES[0])[1:]}), CASES[0])


async def test_a_judge_that_agrees_with_everything_or_nothing_is_found_out():
    points = sum(len(case.points) for case in CASES)
    yes, no = await ev.check_judge(CASES, everything(True)), await ev.check_judge(CASES, everything(False))
    assert (len(yes["false alarm"]), len(yes["overlooked"])) == (0, points)
    assert (len(no["false alarm"]), len(no["overlooked"])) == (points, 0)
    assert await ev.check_judge(CASES, exact_judge) == {"false alarm": [], "overlooked": [], "blamed too": []}


async def test_a_judge_that_fails_the_whole_passage_for_one_mistake_is_found_out():
    async def all_or_nothing(case, translation):
        return {point.id: translation == case.reference for point in case.points}

    found = await ev.check_judge(CASES, all_or_nothing)
    assert found["false alarm"] == found["overlooked"] == []
    beside = sum(len(ev._left_alone(case, point)) for case in CASES for point in case.points)
    assert len(found["blamed too"]) == beside > len(CASES)
    assert not ev.judge_passes(found, beside)
    assert ev.judge_passes(found | {"blamed too": ["one"]}, beside)
    assert ev.judge_passes(found | {"blamed too": ["one"]}, 10), "one case by itself"


async def test_the_score_counts_the_final_text_and_names_what_was_missed():
    case = CASES[0]
    wrong = case.points[1]

    async def translator(case):
        return {"literal": case.reference, "final": case.with_mistake(wrong), "tokens": 1, "issues": []}

    rows = [await ev.run_once(case, exact_judge, use) for use in (translator, reference_translator)]
    text = ev.report(CASES, rows)
    total = len(case.points)
    assert f"Meaning kept: {2 * total - 1}/{2 * total}" in text
    assert f"Meaning kept before polishing: {total}/{2 * total}" in text
    assert f"Missed 1 of 2: {case.id}/{wrong.id}: {wrong.claim}" in text


async def test_a_passage_that_failed_is_told_and_not_counted():
    async def broken(case):
        raise RuntimeError("the model did not finish")

    rows = [await ev.run_once(CASES[0], exact_judge, broken)]
    text = ev.report(CASES, rows)
    assert "Meaning kept: nothing measured" in text
    assert f"NOT MEASURED {CASES[0].id}: RuntimeError: the model did not finish" in text


def test_the_baseline_belongs_to_this_test():
    baseline = json.loads((ev.CASES_FILE.parent / "baseline.json").read_text(encoding="utf-8"))
    assert baseline["rubric"] == ev.rubric(), "the test changed: measure a new evals/baseline.json"
    assert not [row for row in baseline["rows"] if "error" in row]


def result(*runs, judge="j", rubric="r"):
    return {"judge": judge, "rubric": rubric, "rows": [{"case": "c", "marks": marks} for marks in runs] + [{"case": "d", "error": "x"}]}


def test_compare_tells_a_real_change_from_a_chance_one():
    before = result({"a": True, "b": False, "c": True, "d": True}, {"a": True, "b": False, "c": False, "d": True})
    after = result({"a": False, "b": True, "c": True, "d": True}, {"a": False, "b": True, "c": True, "d": True})
    text = ev.compare(before, after)
    assert "Before: 62%" in text and "After: 75%" in text
    assert "NOW WRONG: c/a" in text and "Now right: c/b" in text
    assert text.endswith("may be chance: c/c")


def test_one_good_run_among_failed_ones_is_not_told_as_a_change():
    after = result({"a": True})
    after["rows"] += [{"case": "c", "error": "timeout"}] * 2
    text = ev.compare(result({"a": False}, {"a": False}, {"a": False}), after)
    assert "Not measured in every run: c" in text and "Now right" not in text
    assert text.endswith("may be chance: c/a")


def test_compare_warns_about_what_does_not_compare():
    text = ev.compare(result({"a": True, "b": True}), result({"a": True}, judge="other"))
    other_test = ev.compare(result({"a": True}), result({"a": False}, rubric="new"))
    assert other_test.startswith("DIFFERENT TEST") and "NOW WRONG" not in other_test
    assert "DIFFERENT TEST" not in text and "DIFFERENT JUDGES" in text and "Only the 1 points" in text
    assert ev.compare(result(), result({"a": True})) == "No point was measured in both files"


def test_an_unknown_case_is_refused():
    with pytest.raises(SystemExit):
        ev.load_cases(["no-such-case"])


@pytest.mark.parametrize("story", [True, False])
async def test_the_notes_of_every_chapter_before_reach_the_translation(monkeypatch, story):
    case = next(case for case in CASES if len(case.earlier_sources) == 2)
    asked = []

    async def model(self, prompt, max_tokens=0, model=None, effort="none", as_json=False):
        asked.append(prompt)
        if "people" in prompt:
            chapter = sum("people" in seen for seen in asked)
            return json.dumps({"people": [{"name": "何大山", "who": f"พี่ชายของแม่ ครั้งที่ {chapter}"}], "so_far": ""}), 1
        if '"mistakes"' in prompt:
            return '{"mistakes": []}', 1
        return ("[]" if "คลังคำที่มีแล้ว" in prompt else case.reference), 1

    monkeypatch.setenv("OPENAI_API_KEY", "test-value")
    monkeypatch.setattr(ev.AgenticTranslator, "translate_with_openai", model)
    answer = await ev.translate(case, None, story=story)
    notes = [prompt for prompt in asked if "people" in prompt]
    assert len(notes) == (3 if story else 0)
    if story:
        assert "ครั้งที่ 1" in notes[1] and "ครั้งที่ 2" in notes[2]
    assert ("ครั้งที่ 3" in asked[-1]) is story is bool(answer["notes"])
