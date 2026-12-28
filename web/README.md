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
to ClinicalTrials.gov and selected symbols to DGIdb. Open **Import genes from
CSV or MAF** to download a sample CSV or select a single-sample file up to
5 MB. A CSV can contain just a Gene column, one symbol per row. Review and
select up to 12 symbols before searching. Files, age, sex, country and exclusions
stay local. JSON exports include filters and all loaded matches.

Scores use [RareCure](https://github.com/DanielMartin-Arogyasami/RareCure)
presets computed at build time. The browser does not use an LLM, infer
variant sensitivity or establish trial eligibility. Research use only.
Do not use these results for medical decisions.
