# RareCure research workspace walkthrough

Use this guide to run a fictional case, search two public databases, import a sample gene file and save a report. You can complete the first exercise without contacting either database. No API key, Docker installation or AI subscription is needed.

> [!IMPORTANT]
> **Research use only.** Use synthetic or public research data. Leave out patient identifiers and private genomic data. RareCure cannot determine trial eligibility, predict a response or recommend treatment.

[Open the workspace](#open-the-workspace) · [Offline exercise](#try-the-offline-demo) · [Live search](#run-a-live-search) · [File import](#import-csv-or-maf) · [Exports](#save-your-results) · [Troubleshooting](#troubleshooting) · [Automated tests](#run-the-automated-tests)

## Open the workspace

For optional **AI research reports** with your own OpenAI or Anthropic API key,
use the [private server walkthrough](byok-reports.md). The static app below
has no API key field.

| Your situation | Where to start |
| --- | --- |
| You have access to the private Space | Sign in to [RareCure on Hugging Face](https://huggingface.co/spaces/Arogyasami/RareCure). Once the app loads, [try the offline demo](#try-the-offline-demo). |
| You see an access error or prefer to run locally | Follow the setup below. You can run the same interface without a Hugging Face account. |
| You already built the workspace | Open `web/dist/index.html` in your browser. Rebuild after updating the source. |

### Get a local copy

Use Python 3.12 or newer and a browser with JavaScript enabled. You need internet access to download the project and install packages. Once built, the offline demo works without a connection.

1. Open the [RareCure repository](https://github.com/DanielMartin-Arogyasami/RareCure). Choose **Code → Download ZIP**, extract the ZIP and open a terminal in the extracted folder. If you prefer Git, use the commands below instead.
2. Check that the current folder contains `web`, `rarecure` and `README.md`. Run the setup commands for your operating system from this folder.

```sh
git clone https://github.com/DanielMartin-Arogyasami/RareCure.git
cd RareCure
```

### Windows PowerShell

```powershell
python --version
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r web/requirements.txt
.\.venv\Scripts\python.exe -m web.build
Start-Process .\web\dist\index.html
```

If Windows uses the `py` launcher, replace `python` in the first two lines with `py -3.12` for a Python 3.12 installation. The remaining lines use the virtual environment directly.

### macOS and Linux

```sh
python3 --version
python3 -m venv .venv
.venv/bin/python -m pip install -r web/requirements.txt
.venv/bin/python -m web.build
```

Double-click `web/dist/index.html` or run `open web/dist/index.html` on macOS or `xdg-open web/dist/index.html` on a Linux desktop.

**Check your setup.** The build prints the path to `index.html`. You should see **Explore trials and drug interactions** with **Live search** and **Offline demo** at the top. The page runs in your browser. You can close the terminal.

The build creates the page locally. You do not need to run `--create` or `--update`, which publish to Hugging Face. For the separate Python research pipeline, see [Run the research pipeline](../README.md#run-the-research-pipeline).

## Try the offline demo

Start here for a repeatable check. The cases, agents and studies in this mode are fictional.

1. Select **Offline demo**. Choose **Baseline** and **Balanced**.
2. Confirm that the page shows **6 options** and five weights of **20%** each. Expand **Agent A** to see the score components.
3. Change **Synthetic case** to **Prior therapy**. You should see five options. The example excludes Agent A after prior progression, and Agent C now ranks above Agent B within tier 2.
4. Switch back to **Baseline** and set **Scoring priority** to **Access first**. Study Orion appears above Study Lyra in tier 3.
5. Keep **Access first** and select **Location change**. Study Lyra now appears above Study Orion. The fictional case moved from the United States to Canada.
6. Select **Export JSON** to save `rarecure-synthetic-case.json` with the current case, weights and scores.

![Offline demo showing the Baseline case, five equal weights and six fictional options grouped by tier](images/offline-demo.png)

## Run a live search

Select **Live search**, then **Example** or **Load a synthetic example**. Loading the example fills the form. The app waits for you to start the search.

| Field | Example | How the workspace uses it |
| --- | --- | --- |
| Tumor type | Gastrointestinal stromal tumor | Searches ClinicalTrials.gov for recruiting and upcoming studies. |
| Gene symbols | `KIT, PDGFRA` | Queries DGIdb and flags mentions in trial titles or intervention names. Leave blank for a trials-only search. |
| Age in years | `54` | Screens against available structured minimum and maximum ages. Leave blank for any age. |
| Registry sex | Any | If specified, screens against the registry's sex field. Missing fields stay in the results. |
| Preferred trial country | `United States` | A matching listed country affects the score. Studies elsewhere remain visible. |
| Exclude prior drugs | Empty | Removes exact drug names from **Interactions**, ignoring case. Separate multiple names with commas. |

**Before searching**, review the tumor type and gene symbols. Your browser sends the tumor type to ClinicalTrials.gov and the selected symbols to DGIdb. The app applies the other filters locally. Both services receive direct web requests from your browser.

1. Select **Search public databases**. On a phone, scroll below the form if needed.
2. In **Trials**, check the search timestamp and the number of records screened. Results can change as the registry updates. Look for study IDs beginning with `NCT`.
3. Expand **Registry details** to review conditions, interventions, reported age limits, countries and the last registry update. Select the title to open the original record. A country listing alone cannot confirm that a specific site is enrolling.
4. In **Interactions**, type `KIT` into **Filter results**. Review the gene labels and interaction types. Associations can come from other diseases. The browser does not establish that an interaction applies to the selected tumor or a particular variant.
5. Clear the text filter. Change **Balanced** to **Evidence first**, **Access first** or **Cost first**. Expand **Sources, scoring and limits** to inspect the weights. Some rows may stay tied.
6. To test exclusions, copy a complete drug name from **Interactions**. Export first if you want to keep the current results. Enter the name in **Exclude prior drugs** and repeat the search. That name should disappear from the interaction list.

### Read the results correctly

- **Show more** displays another 20 already loaded rows. **Fetch next 100 trials** requests the next registry page when available. Check how many records were screened before exporting.
- **Filter results** narrows the current tab without another request. Changing the search criteria clears the previous results. Select **Search public databases** again to refresh them.
- **T3** identifies trial records and **T4** identifies DGIdb associations in live mode. The browser uses tables generated by the Python scorer. Trial scores depend on phase 3 and country match. Interaction scores depend on whether DGIdb reports an interaction type. Ties sort alphabetically.
- A score such as `0.6670` is a ranking value. It has no interpretation as a probability of benefit. The browser uses preset weights and does not run the full pipeline or call an LLM.

## Import CSV or MAF

Open **Live search** and choose a file under **Import CSV or MAF**. RareCure detects the format from the headers. Files up to 5 MB are read in the browser. Importing a file replaces the previous results, so save anything you want to keep first.

### Open a ClinicalTrials.gov export

1. Choose a CSV with one study per row. Include an **NCT Number**, **NCT ID** or **NCT** column with a unique identifier such as `NCT12345678`. The file can contain a single study.
2. **Imported trials** appears automatically. No gene list or search is required. Check the title, interventions, conditions and sponsor. The displayed status reflects the file. Click the study title to verify the current registry record.
3. Filter by identifier, title, condition, intervention or sponsor. A status selector appears when the file includes multiple statuses.
4. For multiple records, select **Compare** on two or three studies. Scroll the table sideways on a small screen. Selected studies stay selected across filters. Use **Clear selection** to start again.
5. **Export JSON** saves `rarecure-trials.json` with the selected studies, or all matching studies when there is no selection. **Print / PDF** prints the comparison table when at least two studies are selected. Otherwise it prints the visible records.
6. Select **Close file and return to search** when finished.

RareCure builds each registry link from the NCT number. The report includes supported study fields rather than every source column. Keep the original CSV. Imported records have no computed scores or eligibility assessment.

### Preview a synthetic profile

Select **Profile** under **Sample CSVs** and open the downloaded [example profile](examples/synthetic-profile.csv). Review the populated form before choosing **Search public databases**. No request is sent on import.

Use a single row with **Tumor Type** or **Cancer Type** matching a menu option and at least one additional field such as **Age**, **Registry Sex**, **Country**, **Genes** or **Exclude Prior Drugs**. Use a whole age from 0 to 120 and a registry sex of Female, Male or Any. Quote cells containing comma-separated lists. Exclude names, identifiers and private medical data.

### Select genes from a file

Start with the [synthetic CSV](examples/synthetic-genes.csv). You can download the same example directly in RareCure. The [tab-separated example](examples/synthetic-genes.tsv) produces the same two gene buttons.

1. Select **Live search → Example** to load the tumor type and other fields.
2. Under **Import CSV or MAF**, select **Genes** to download the example, then use the file picker to open `synthetic-genes.csv`. Importing clears the existing gene field so you can review the file's symbols.
3. Check for two buttons, **KIT** and **PDGFRA**. The input contains two coding rows for KIT, which count once. The TP53 row has the classification `Silent`, so the importer skips it.
4. Select both buttons. Confirm that **Gene symbols** contains `KIT, PDGFRA`. The file picker resets after reading the file. The gene buttons and text field show what was imported.
5. Select **Search public databases**. The file and barcode stay local. Only the gene symbols you leave in the field go to DGIdb.

![Live search form after selecting KIT and PDGFRA from the synthetic file, before sending the search](images/gene-import.png)

### Prepare your own file

Use one synthetic or public sample per file, up to 5 MB, uncompressed. For a simple gene list, save this as a UTF-8 file named `genes.csv`.

```csv
Gene
KIT
PDGFRA
```

- **CSV** accepts commas or semicolons between columns. Use one symbol per row under `Gene`, `Gene Symbol`, `Hugo_Symbol`, `HGNC Symbol` or `Symbol`. The first recognized gene column is used. If `Variant_Classification` is absent, the app displays **No variant filter**. If present, only rows with a recognized coding classification are included.
- **MAF, TSV or TXT** files use tabs between columns. Include `Hugo_Symbol` and `Variant_Classification`.
- **Sample identifiers** are optional. If present, keep `Tumor_Sample_Barcode`, `Sample ID`, `Sample` and `Patient ID` consistent across all rows. A batch summary without a gene column cannot be imported.

The selector shows the first 100 unique symbols alphabetically. You can also type symbols directly. Each search accepts up to 12 distinct symbols.

## Save your results

| Action | What you get |
| --- | --- |
| **Export JSON** in Live search | `rarecure-research.json` contains the search criteria, filters, retrieval time, warnings, scoring preset and all loaded matches from both sources. The text filter and visible row limit do not restrict this export. |
| **Print / PDF** | A print view of the visible results. Select the desired tab, use **Show more**, expand the details you want, then choose **Save as PDF** in the browser if available. |
| **Clear search** | Resets the live form and results. Files already saved on your device remain there. |

Open the JSON in a text editor. Check `query.genes`, `warnings`, `fetched`, `total` and `moreTrialsAvailable`. If a source failed, its results can be `null`. A successful search with zero matches returns an empty list. Review exported filters before sharing the file.

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| Hugging Face shows an access error | Sign in with an account that has access to the private Space or [run locally](#get-a-local-copy). |
| Python cannot find `web.build` | Open the repository root, check for `web/build.py`, then run the build with the virtual environment's Python. |
| A dependency is missing | Repeat the install command with the same Python executable used for the build. Use `web/requirements.txt` for this walkthrough. |
| The page is missing or looks outdated | Rebuild and reopen `web/dist/index.html`. The source file `web/template.html` contains placeholders. |
| **Interactions** is disabled | Supply at least one gene symbol and rerun the search. Check the warning banner if DGIdb is unavailable. |
| A database reports an outage | Results from the other source may still be usable. Check the warning, retry later or use **Offline demo**. |
| A search returns zero rows | Clear **Filter results**, check the active tab, try another registry page or remove optional filters. |
| No genes appear after import | Try **Sample CSVs → Genes**. Check the file size, separator, header spelling, coding classifications and single-sample requirement. |

## Run the automated tests

These optional checks use pytest and Node.js 22. They run offline after installation. Run them from the repository root after completing the local setup.

**Windows PowerShell**

```powershell
.\.venv\Scripts\python.exe -m pip install pytest
.\.venv\Scripts\python.exe -m pytest -q tests/test_space.py tests/test_scoring.py
node --test tests/research.test.js
```

**macOS and Linux**

```sh
.venv/bin/python -m pip install pytest
.venv/bin/python -m pytest -q tests/test_space.py tests/test_scoring.py
node --test tests/research.test.js
```

At the time of writing, these commands run 11 Python tests and 13 JavaScript tests. Look for zero failures. The tests cover scoring, build contents, account checks, file parsing, screening and request handling. To check current connectivity to the public databases, repeat the [live search](#run-a-live-search).
