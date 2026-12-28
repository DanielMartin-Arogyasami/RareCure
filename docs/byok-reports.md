# RareCure AI research reports

Use this optional web app to investigate hypotheses and compare public trials
with synthetic search criteria. You can inspect source material without an AI
key. Generating a report requires an API account with access to the selected
model. Each request uses the current user's key and billing account.

**Research use only.** Do not enter real patient information, identifiers or
private genomic data. Do not use a report to select treatment, establish trial
eligibility or change care. Check every interpretation against the cited record.

## Start the private server

Use Python 3.12 or newer from the repository root. Skip the first line if
you already have a project virtual environment.

**Windows PowerShell**

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r web/ai-requirements.txt
.\.venv\Scripts\python.exe -m web.ai_server
```

**macOS or Linux**

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r web/ai-requirements.txt
.venv/bin/python -m web.ai_server
```

Open [the local workspace](http://127.0.0.1:7860) in the browser on the same
computer. Use that exact address. Stop the process with Ctrl+C in its terminal.
The static Space and `web/dist/index.html` do not serve the AI endpoints.

## Prepare a report

1. Choose **Example** and **Search public databases**, or open a
   ClinicalTrials.gov CSV under **Import CSV or MAF**. The
   [workspace guide](research-workspace-walkthrough.md) covers input formats.
2. For an imported study, open **AI research report**. Only NCT numbers are
   used from the file. Select **Compare** on up to three rows to choose
   particular studies. Otherwise the first three matching trials are used.
   Optionally check **Compare registry criteria with a synthetic profile**
   and enter age, registry sex and gene symbols.
3. After a live search, the AI panel uses the current profile, up to three
   trials and five drug names in preset order. Filtering affects the active
   tab. Check the list in the panel before proceeding.
4. Choose **Prepare evidence preview**. This sends the displayed criteria to
   the backend. No model request is made. The server fetches registry records,
   up to five PubMed-indexed abstracts from Europe PMC, and relevant DGIdb
   interactions when both genes and drug names are supplied. The server sends
   study IDs, tumor terms, intervention names or gene symbols to public
   services as needed. Check retrieval warnings and open the linked sources.
5. Expand **Review the data sent to the model**. This includes synthetic
   criteria, exclusions, selected records and excerpts. Only proceed if you
   agree to share these with the selected provider. Previews expire after 15
   minutes or when the server restarts.
6. Choose **OpenAI** (GPT-4.1 mini) or **Anthropic** (Claude Sonnet 4.6).
   Use your own [OpenAI API key](https://platform.openai.com/api-keys) or
   [Anthropic API key](https://platform.claude.com/settings/keys).
   Paste it only into the masked field on a server you trust. Never paste it
   into chat, a CSV or a Git-tracked file.
7. Check the consent box and select **Generate report**. The app makes one
   provider request, capped at 3,000 output tokens. Input tokens also incur
   charges. Canceling the display does not cancel billing. No automatic retry
   is attempted. Check provider usage before repeating a failed request.
8. Read each finding, quoted passage, limitation and open question. Use
   **Download AI report** to save a JSON file with the sources, provider,
   model and reported token counts. The regular **Export JSON** saves the
   workspace results separately. Keep the AI panel open for **Print / PDF**.
   Save before changing filters, tabs or selections, which reset the report.

## What the checks establish

The app checks the response structure, source IDs and exact quoted excerpts
against the preview. It blocks unknown references and unmatched quotations.
These checks cannot establish that the model's reasoning is correct or that
the literature search is comprehensive. Source excerpts can omit important
details. The AI does not change the preset scores. Variant-level sensitivity,
neoantigen prediction and clinical treatment recommendations are outside this
workflow.

## Privacy and hosting

The browser sends the key to the same-origin backend for one request. The
backend forwards it only to the selected provider over HTTPS. The app has
no saved key, shared provider client, local storage or key in its exports.
The service operator and TLS proxy can see requests. Provider retention
policies apply. Keep request-body logging, tracing and browser recording
off. Prefer running on your own computer.

For a separate private Docker Space, run the following command from the
repository root with an unused destination folder.

```sh
python -m web.build --package-ai ../RareCure-AI
```

The command stages only the required files. Review that directory before
uploading it to a **private** Docker Space. Set `RARECURE_ORIGIN` to the
exact HTTPS application origin, for example `https://owner-space.hf.space`,
without a trailing slash. Use the app hostname, not the Hub repository URL.
The Dockerfile listens on port 7860 with a single process. Use a trusted
HTTPS gateway with access controls and rate limits. The app's host and
origin checks do not authenticate users. Do not expose it directly on the
public internet or configure a shared provider key. See
[Hugging Face hosting options](https://huggingface.co/docs/hub/spaces-overview)
before selecting a plan. This command neither creates a Space nor changes
the existing static app.

Run `python -m pytest tests/test_byok.py -q` with pytest installed for
offline provider and privacy checks. These tests use fake keys and mock
responses. A live model response requires an authorized billable call.
