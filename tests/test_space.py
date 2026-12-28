import math
from unittest.mock import Mock, patch

import pytest

from web.build import FILES, build, build_data, deploy, research_config


def test_deployment_checks_account_before_writing():
    hub = Mock()
    api = hub.HfApi.return_value
    with patch.dict("sys.modules", {"huggingface_hub": hub}):
        api.whoami.return_value = {"name": "another-user"}
        with pytest.raises(SystemExit, match="expected Arogyasami"):
            deploy()
        api.create_repo.assert_not_called()
        api.upload_folder.assert_not_called()
        api.whoami.return_value = {"name": "Arogyasami"}
        deploy()
        api.create_repo.assert_called_once_with(
            "Arogyasami/RareCure", repo_type="space", private=True, space_sdk="static"
        )
        assert api.upload_folder.call_args.kwargs["repo_id"] == "Arogyasami/RareCure"
        assert api.upload_folder.call_args.kwargs["allow_patterns"] == FILES


def test_only_space_files_are_built(tmp_path):
    build(tmp_path)
    assert set(FILES) == {p.name for p in tmp_path.iterdir()} == {
        "index.html", "LICENSE", "README.md",
    }
    page = (tmp_path / "index.html").read_text(encoding="utf-8")
    assert 'download="synthetic-genes.csv"' in page and 'accept=".csv,' in page
    assert 'download="synthetic-profile.csv"' in page and "__PROFILE_CSV__" not in page
    for excluded in ("__DEMO_DATA__", "__RESEARCH_", "__WORKSPACE_", "__SAMPLE_CSV__", "TCGA-", "action_item", "patient_id"):
        assert excluded not in page
    assert "searchTrials(" in page and "searchDrugs(" in page


def test_live_scoring_table_matches_python_demo():
    baseline = build_data()["cases"][0]
    for preset, table in research_config()["scores"].items():
        scores = {row["treatment_name"]: row["composite_score"]
                  for row in baseline["options"][preset]}
        assert table["typed"] == scores["Agent D"]
        assert table["trial-other-local"] == scores["Study Orion"]
        assert table["trial-3-other"] == scores["Study Lyra"]
        assert table["typed"] > table["untyped"]
        assert table["trial-3-local"] > table["trial-other-other"]


def test_all_presets_and_rankings():
    data = build_data()
    for case in data["cases"]:
        for preset, weights in data["presets"].items():
            assert math.isclose(sum(weights.values()), 1)
            scores = case["options"][preset]
            order = [(s["evidence_tier"], -s["composite_score"]) for s in scores]
            assert order == sorted(order)
            assert all(0 <= s["composite_score"] <= 1 for s in scores)


def test_history_location_and_weights_change_results():
    baseline, prior, moved = build_data()["cases"]

    def names(case, preset, kind):
        return [s["treatment_name"] for s in case["options"][preset]
                if s["treatment_type"] == kind]

    assert names(baseline, "Balanced", "drug")[:3] == ["Agent A", "Agent B", "Agent C"]
    assert names(prior, "Balanced", "drug") == ["Agent C", "Agent B", "Agent D"]
    assert names(baseline, "Access first", "trial")[0] == "Study Orion"
    assert names(moved, "Access first", "trial")[0] == "Study Lyra"
    assert names(baseline, "Evidence first", "trial")[0] == "Study Lyra"
