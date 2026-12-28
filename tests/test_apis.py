"""Offline checks for public API adapters. Run this file directly for diagnostics."""
import asyncio
import json
from unittest.mock import patch

import httpx
import pytest

if __name__ == "__main__":
    # Preserve the standalone diagnostic command without duplicating live probes.
    import sys
    from pathlib import Path

    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
    from rarecure.diagnostic import main

    raise SystemExit(main(["--apis-only"]))


from rarecure import drug_match


def fetch_dgidb(handler):
    async def run():
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
            return await drug_match._dgidb_fetch_async(client, ["KIT"])

    return asyncio.run(run())


def test_dgidb_graphql():
    def handler(request):
        assert request.method == "POST"
        assert request.url.path == "/api/graphql"
        assert json.loads(request.content)["variables"] == {"names": ["KIT"]}
        node = {"name": "KIT", "interactions": [
            {"drug": {"name": " A "}, "interactionTypes": [{"type": "inhibitor"}]},
            {"drug": {"name": "B"}, "interactionTypes": None},
            {"drug": None},
        ]}
        return httpx.Response(200, json={"data": {"genes": {"nodes": [node]}}})

    assert fetch_dgidb(handler) == [
        {"gene": "KIT", "drug_name": "A", "interaction_types": ["inhibitor"], "source_db": "DGIdb"},
        {"gene": "KIT", "drug_name": "B", "interaction_types": [], "source_db": "DGIdb"},
    ]


def test_no_matches_is_a_valid_response():
    response = httpx.Response(200, json={"data": {"genes": {"nodes": []}}})
    assert fetch_dgidb(lambda request: response) == []


@pytest.mark.parametrize("response", [
    httpx.Response(200, text="<html>not an API</html>"),
    httpx.Response(200, json={"errors": [{"message": "unknown field"}], "data": None}),
    httpx.Response(200, json={"data": {}}),
    httpx.Response(200, json={"errors": [{"message": "partial"}], "data": {"genes": {"nodes": []}}}),
])
def test_invalid_response_is_distinct_from_no_matches(response):
    with pytest.raises(ValueError):
        fetch_dgidb(lambda request: response)


def test_repeated_batches_keep_all_results_across_event_loops():
    async def civic(client, gene):
        await asyncio.sleep(0)
        return [{"gene": gene}]

    genes = ["A", "B", "C"]
    with (
        patch.object(drug_match, "API_SEMAPHORE_LIMIT", 1),
        patch.object(drug_match, "_dgidb_fetch_async", side_effect=ValueError("offline")),
        patch.object(drug_match, "_civic_fetch_async", civic),
    ):
        for _ in range(2):
            rows = asyncio.run(drug_match._fetch_all_drugs_async(genes))
            assert [row["gene"] for row in rows] == genes
