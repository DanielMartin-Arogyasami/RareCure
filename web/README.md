---
title: RareCure
emoji: 🧬
colorFrom: green
colorTo: blue
sdk: static
app_file: index.html
license: mit
---

# RareCure · Research workspace

Use **Example** to load synthetic criteria, then **Search public databases**
to explore ClinicalTrials.gov studies and DGIdb drug–gene associations.
Open **Offline demo** to compare fictional cases without making requests.

Use only synthetic or public research data. The browser sends the tumor type
to ClinicalTrials.gov and selected symbols to DGIdb only when you search.
Use **Import CSV or MAF** to open a file up to 5 MB in the browser.

- A ClinicalTrials.gov CSV with an NCT Number column opens immediately. Filter
  records, compare up to three studies and export the selection or matches as JSON.
  Status comes from the file. Open the title to check the registry.
- A synthetic profile fills the search form for review. Choose **Profile** for
  an example. Leave out patient identifiers.
- A gene list or single-sample MAF lets you choose up to 12 gene symbols.

Files, age, sex, country and exclusions stay local. Live search JSON exports
include filters and all loaded matches.

Scores use [RareCure](https://github.com/DanielMartin-Arogyasami/RareCure)
presets computed at build time. The browser does not use an LLM, infer
variant sensitivity or establish trial eligibility. Research use only.
Do not use these results for medical decisions.
