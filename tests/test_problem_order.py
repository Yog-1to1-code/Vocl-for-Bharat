"""Catalog must be ordered Easy -> Medium -> Hard (title tie-breaker)."""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RANK = {"Easy": 0, "Medium": 1, "Hard": 2}


def _load(name: str):
    return json.loads((ROOT / name).read_text(encoding="utf-8"))


def test_problem_order_easy_medium_hard():
    problems = _load("shared/problems.json")
    ranks = [RANK[p["difficulty"]] for p in problems]
    assert ranks == sorted(ranks), "problems not ordered Easy -> Medium -> Hard"
    # All Easy before any Medium, all Medium before any Hard.
    last_easy = max(i for i, p in enumerate(problems) if p["difficulty"] == "Easy")
    first_medium = min(i for i, p in enumerate(problems) if p["difficulty"] == "Medium")
    last_medium = max(i for i, p in enumerate(problems) if p["difficulty"] == "Medium")
    first_hard = min(i for i, p in enumerate(problems) if p["difficulty"] == "Hard")
    assert last_easy < first_medium < last_medium < first_hard
    # Deterministic secondary order within each difficulty.
    for difficulty in RANK:
        titles = [p["title"].lower() for p in problems if p["difficulty"] == difficulty]
        assert titles == sorted(titles), f"{difficulty} titles not sorted"


def test_android_asset_matches_shared_catalog():
    assert _load("shared/problems.json") == _load(
        "android/app/src/main/assets/problems.json"
    )
