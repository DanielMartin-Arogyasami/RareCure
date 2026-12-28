"""Build the private browser research workspace and offline scoring demo."""
import argparse
import json
import shutil
from pathlib import Path
from urllib.parse import quote

from rarecure.config import CANCER_ONTOLOGY, CODING_VARIANT_TYPES, DRUG, SCORING, TRIAL
from rarecure.models import (
    DrugMatch, PatientProfile, PriorTreatment, ScoringWeights, TrialMatch,
)
from rarecure.scoring import filter_failed, score_drug, score_trial

WEB = Path(__file__).resolve().parent
DIST = WEB / "dist"
FILES = ["README.md", "LICENSE", "index.html"]
PRESETS = {
    "Balanced": (.20, .20, .20, .20, .20),
    "Evidence first": (.55, .15, .10, .10, .10),
    "Access first": (.10, .40, .15, .15, .20),
    "Cost first": (.10, .15, .25, .15, .35),
}


def example_cases():
    base = PatientProfile(
        patient_id="S01", input_mode="clinical", age=54, sex="F",
        cancer_type="Sarcoma", geography="United States",
    )
    previous = PriorTreatment(
        drug_name="Agent A", mechanism="Pathway X", outcome="progressive_disease",
    )
    return [
        ("Baseline", "No prior therapy. Study Orion is local.", base),
        ("Prior therapy", "Progression on Agent A excludes it. Agent B shares its mechanism and loses its novelty bonus.",
         base.model_copy(update={"patient_id": "S02", "prior_treatments": [previous], "lines_exhausted": 1})),
        ("Location change", "The same baseline case in Canada. Study Lyra is now local and Orion requires travel.",
         base.model_copy(update={"patient_id": "S03", "geography": "Canada"})),
    ]


def score_options(patient, weights):
    drugs = [
        DrugMatch(drug_name=name, mechanism_of_action=mechanism, gene="DEMO",
                  source_databases=["fictional"], evidence_tier=tier, evidence_score=score)
        for name, mechanism, tier, score in [
            ("Agent A", "Pathway X", 1, .95),
            ("Agent B", "Pathway X", 2, .82),
            ("Agent C", "Pathway Y", 2, .70),
            ("Agent D", "Pathway Z", 4, .25),
        ]
    ]
    trials = [
        TrialMatch(nct_id=name, title=name, phase=phase, locations=[country],
                   status="Simulated", conditions=["Sarcoma"], interventions=[],
                   eligibility_met=True, relevance_score=0)
        for name, phase, country in [
            ("Study Orion", "Phase 2", "United States"),
            ("Study Lyra", "Phase 3", "Canada"),
        ]
    ]
    scores = [score_drug(d, weights, patient) for d in filter_failed(drugs, patient)]
    scores.extend(score_trial(t, weights, patient) for t in trials)
    # Export only the fields displayed in the lab, excluding clinical action text.
    fields = {"treatment_name", "treatment_type", "evidence_tier", "composite_score",
              "novelty_bonus", "evidence_score", "access_score", "response_score",
              "safety_score", "cost_score"}
    return [s.model_dump(mode="json", include=fields) for s in sorted(
        scores, key=lambda s: (s.evidence_tier.value, -s.composite_score))]


def build_data():
    presets = {}
    cases = []
    for title, note, patient in example_cases():
        options = {}
        for name, values in PRESETS.items():
            presets[name] = dict(zip(SCORING.WEIGHT_DIMENSIONS, values, strict=True))
            weights = ScoringWeights(**presets[name], rationale="Demo preset")
            options[name] = score_options(patient, weights)
        cases.append(dict(title=title, note=note, country=patient.geography, options=options))
    return {"cases": cases, "presets": presets}


def research_config():
    """Tabulate every discrete input used by score_trial and score_drug.

    DGIdb interactions are always tier 4. With no prior mechanisms supplied,
    drug scores vary only by the presence of an interaction type. Trial scores
    depend on phase 3 and a country match. Never serialize the action text.
    """
    patient = example_cases()[0][2]
    scores = {}
    for name, values in PRESETS.items():
        weights = ScoringWeights(**dict(zip(SCORING.WEIGHT_DIMENSIONS, values, strict=True)),
                                 rationale="Research preset")
        table = {}
        for phase in ("3", "other"):
            for local in (True, False):
                trial = TrialMatch(
                    nct_id="example", title="example", phase=phase, status="",
                    conditions=[], interventions=[], eligibility_met=True, relevance_score=0,
                    locations=[patient.geography] if local else [],
                )
                key = f"trial-{phase}-{'local' if local else 'other'}"
                table[key] = score_trial(trial, weights, patient).composite_score
        for mechanism in ("typed", None):
            drug = DrugMatch(
                drug_name="example", gene="example", mechanism_of_action=mechanism,
                evidence_tier=4, evidence_score=DRUG.EVIDENCE_SCORES["tier_4"],
                source_databases=["DGIdb"],
            )
            table[mechanism or "untyped"] = score_drug(drug, weights, patient).composite_score
        scores[name] = table
    return {
        "scores": scores,
        "conditions": [k.replace("_", " ") for k in CANCER_ONTOLOGY if k != "default"],
        "coding": sorted(CODING_VARIANT_TYPES),
        "statuses": TRIAL.STATUS_FILTER,
    }


def render_page(*, ai=False):
    template = (WEB / "template.html").read_text(encoding="utf-8")
    if ai:
        panel = (WEB / "ai.html").read_text(encoding="utf-8")
        script = (WEB / "ai.js").read_text(encoding="utf-8")
        template = template.replace("__RESEARCH_CSS__", "__RESEARCH_CSS__\n" + (WEB / "ai.css").read_text(encoding="utf-8"))
    else:
        panel = script = ""
    for key, file in [("RESEARCH_HTML", "research.html"), ("RESEARCH_CSS", "research.css"),
                      ("RESEARCH_JS", "research.js"), ("WORKSPACE_JS", "workspace.js")]:
        template = template.replace(f"__{key}__", (WEB / file).read_text(encoding="utf-8"))
    for key, data in [("DEMO_DATA", build_data()), ("RESEARCH_CONFIG", research_config())]:
        template = template.replace(f"__{key}__", json.dumps(data).replace("<", "\\u003c"))
    for key, name in [("SAMPLE", "genes"), ("PROFILE", "profile")]:
        example = WEB.parent / "docs" / "examples" / f"synthetic-{name}.csv"
        template = template.replace(f"__{key}_CSV__", quote(example.read_text(encoding="utf-8")))
    return template.replace("<!--AI_PANEL-->", panel).replace("/*AI_SCRIPT*/", script)


def build(dest=DIST):
    dest.mkdir(parents=True, exist_ok=True)
    (dest / "index.html").write_text(render_page(), encoding="utf-8")
    shutil.copyfile(WEB / "README.md", dest / "README.md")
    shutil.copyfile(WEB.parent / "LICENSE", dest / "LICENSE")


def package_ai(dest):
    """Stage a fresh, allowlisted private Docker Space without uploading anything."""
    dest.mkdir(parents=True, exist_ok=False)
    files = [
        "LICENSE", "docs/examples/synthetic-genes.csv", "docs/examples/synthetic-profile.csv",
        "web/build.py", "web/template.html", "web/requirements.txt", "web/ai-requirements.txt",
        "web/ai_server.py", "web/ai.html", "web/ai.css", "web/ai.js",
        "web/research.html", "web/research.css", "web/research.js", "web/workspace.js",
        "rarecure/__init__.py", "rarecure/config.py", "rarecure/models.py",
        "rarecure/llm_client.py", "rarecure/scoring.py", "rarecure/research_report.py",
    ]
    for relative in files:
        path = dest / relative
        path.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(WEB.parent / relative, path)
    shutil.copyfile(WEB / "ai.Dockerfile", dest / "Dockerfile")
    shutil.copyfile(WEB / "ai-space.md", dest / "README.md")


def deploy(update=False, owner="Arogyasami"):
    from huggingface_hub import HfApi, get_token

    if not get_token():
        raise SystemExit("Sign in first with hf auth login or configure HF_TOKEN.")
    api = HfApi()
    username = api.whoami()["name"]
    if username.casefold() != owner.casefold():
        raise SystemExit(f"Signed in as {username}, expected {owner}. No changes made.")
    repo_id = f"{username}/RareCure"
    if update:
        info = api.space_info(repo_id)
        if not info.private or info.sdk != "static":
            raise SystemExit("Only a private static Space can be updated.")
    else:
        api.create_repo(repo_id, repo_type="space", private=True, space_sdk="static")
    api.upload_folder(repo_id=repo_id, repo_type="space", folder_path=DIST,
                      allow_patterns=FILES, commit_message="Deploy RareCure research workspace")
    print(f"https://huggingface.co/spaces/{repo_id}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--owner", default="Arogyasami", help="Expected Hugging Face username")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--package-ai", type=Path, metavar="NEW_FOLDER",
                      help="Prepare the optional private AI Docker Space without uploading")
    mode.add_argument("--create", action="store_true", help="Create a private RareCure Space")
    mode.add_argument("--update", action="store_true", help="Update an existing private Space")
    args = parser.parse_args()
    if args.package_ai:
        package_ai(args.package_ai)
        print(args.package_ai.resolve())
        raise SystemExit(0)
    build()
    print(DIST / "index.html")
    if args.create or args.update:
        deploy(update=args.update, owner=args.owner)
