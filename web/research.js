"use strict";

const GENE_SYMBOL = /^[A-Z][A-Z0-9-]{0,19}$/;
const MAX_GENES = 12;
const MAX_GENE_CHOICES = 100;

function geneList(text) {
  const genes = [...new Set(text.toUpperCase().split(/[\s,;]+/).filter(Boolean))];
  if (genes.some(g => !GENE_SYMBOL.test(g))) {
    throw Error("Use gene symbols only, separated by commas or spaces.");
  }
  if (genes.length > MAX_GENES) throw Error("Select at most " + MAX_GENES + " gene symbols for a search.");
  return genes;
}

// Read one logical record at a time. Quoted CSV cells can span physical lines.
function* delimitedRows(text, csv) {
  text = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  let separator = csv ? null : "\t";
  let row = [], start = 0, quoted = false, closed = false;
  for (let i = 0; i <= text.length; i++) {
    const ch = text[i];
    if (!row.length && i === start && ch === "#") {
      i = text.indexOf("\n", i);
      if (i < 0) return;
      start = i + 1;
      continue;
    }
    if (csv && ch === '"') {
      if (quoted && text[i+1] === '"') { i++; continue; }
      if (quoted) { quoted = false; closed = true; }
      else if (i === start) quoted = true;
      else throw Error("Unexpected quote in CSV. Check the file format.");
      continue;
    }
    if (quoted) continue;
    if (!separator && (ch === "," || ch === ";")) separator = ch;
    if (ch !== separator && ch !== "\n" && i !== text.length) {
      if (closed) throw Error("Unexpected text after a quoted CSV field.");
      continue;
    }
    const field = closed ? text.slice(start+1, i-1).replace(/""/g, '"') : text.slice(start,i);
    row.push(field.trim());
    closed = false;
    start = i + 1;
    if (ch === separator) continue;
    // Spreadsheets may export empty rows as a series of separators.
    if (row.some(Boolean)) {
      separator ??= ",";
      yield row;
    }
    row = [];
  }
  if (quoted) throw Error("Unclosed quoted field in CSV.");
}

function readWorkspaceFile(text, config, csv) {
  const rows = delimitedRows(text, csv);
  const header = (rows.next().value || []).map(h => h.toLowerCase().replace(/[\s_-]+/g, ""));
  const index = (...names) => header.findIndex(h => names.includes(h));
  function* records() {
    let number = 1;
    for (const fields of rows) {
      number++;
      if (fields.length !== header.length) throw Error("Malformed record " + number + ". Check the column count and separator.");
      yield fields;
    }
  }
  if (csv && index("nctnumber", "nctid", "nct") >= 0) {
    return {kind:"trials", trials:readTrialRecords(records(), index)};
  }
  if (csv && index("tumortype", "cancertype", "condition") >= 0 &&
      index("variantclassification") < 0 &&
      index("age", "ageinyears", "sex", "registrysex", "country", "geography", "genes", "genesymbols", "excludedrugs", "excludepriordrugs") >= 0) {
    return {kind:"profile", profile:readProfile(records(), index, config.conditions)};
  }
  return {kind:"genes", ...readGeneRecords(records(), header, config.coding, csv)};
}

function readTrialRecords(records, index) {
  const columns = {
    id:index("nctnumber","nctid","nct"), name:index("studytitle","brieftitle","title"),
    status:index("studystatus","overallstatus","status"), type:index("studytype"),
    sponsor:index("sponsor","leadsponsor"), collaborators:index("collaborators"),
    phases:index("phases","phase"), conditions:index("conditions","condition"),
    interventions:index("interventions","intervention"), locations:index("locations"),
    updated:index("lastupdateposted","lastupdatepostdate")
  };
  const trials = [];
  const ids = new Set();
  for (const fields of records) {
    const row = {};
    for (const [key, position] of Object.entries(columns)) row[key] = fields[position] || "";
    row.id = row.id.toUpperCase();
    if (!/^NCT\d{8}$/.test(row.id)) throw Error("Invalid NCT number in record " + (trials.length + 2) + ". Expected NCT followed by eight digits.");
    if (ids.has(row.id)) throw Error("Duplicate " + row.id + ". Use one row per trial.");
    ids.add(row.id);
    // Do not navigate to arbitrary URLs supplied by an imported spreadsheet.
    row.url = "https://clinicaltrials.gov/study/" + row.id;
    for (const key of ["conditions","interventions","phases","collaborators","locations"]) {
      row[key] = row[key].split("|").map(item => item.trim()).filter(Boolean);
    }
    trials.push(row);
  }
  if (!trials.length) throw Error("No trial records found below the CSV header.");
  return trials;
}

function readProfile(records, index, conditions) {
  const fields = records.next().value;
  if (!fields || !records.next().done) throw Error("Provide exactly one synthetic profile per CSV.");
  const get = (...names) => fields[index(...names)] || "";
  const tumor = get("tumortype","cancertype","condition").toLowerCase().replace(/_/g," ");
  const condition = conditions.find(c => c === (tumor === "gist" ? "gastrointestinal stromal tumor" : tumor));
  if (!condition) throw Error("Use a tumor type from the search menu.");
  const age = get("age","ageinyears");
  if (age && (!/^\d{1,3}$/.test(age) || Number(age) > 120)) throw Error("Age must be a whole number from 0 to 120.");
  const sex = get("sex","registrysex").toUpperCase();
  if (!["","ANY","ALL","F","M","FEMALE","MALE"].includes(sex)) throw Error("Use Female, Male or Any for registry sex.");
  const country = get("country","geography");
  const prior = get("excludepriordrugs","excludedrugs","priordrugs").replaceAll("|",",");
  if (country.length > 60 || prior.length > 300) throw Error("Country or prior-drug list exceeds the form limits.");
  const genes = geneList(get("genes","genesymbols","gene","genesymbol","hugosymbol","symbol","hgncsymbol").replaceAll("|",","));
  return {condition, age, sex:({M:"MALE", F:"FEMALE", ANY:"", ALL:""})[sex] ?? sex,
    country, prior, genes:genes.join(", ")};
}

function readGeneRecords(rows, header, coding, csv) {
  const gene = header.findIndex(h => ["hugosymbol", "genesymbol", "gene", "symbol", "hgncsymbol"].includes(h));
  const variant = header.indexOf("variantclassification");
  const samples = header.flatMap((h,i) =>
    ["tumorsamplebarcode", "sampleid", "patientid", "sample"].includes(h) ? [i] : []);
  if (csv && gene < 0) throw Error("Use NCT Number for trials, a gene column such as Hugo_Symbol or Gene, or Tumor Type and Age for a profile.");
  if (!csv && (gene < 0 || variant < 0)) throw Error("Expected tab-separated Hugo_Symbol and Variant_Classification columns.");
  const genes = new Set();
  let firstSample;
  for (const fields of rows) {
    firstSample ??= samples.map(i => fields[i]);
    if (samples.some((i,j) => fields[i] !== firstSample[j])) {
      throw Error("Use a single-sample file. Multiple sample identifiers detected.");
    }
    if (variant >= 0 && !coding.includes(fields[variant])) continue;
    const symbol = fields[gene].toUpperCase();
    if (GENE_SYMBOL.test(symbol) && symbol !== "UNKNOWN") genes.add(symbol);
  }
  if (!genes.size) throw Error(variant >= 0 ? "No coding rows with usable gene symbols found." : "No usable gene symbols found.");
  return {symbols:[...genes].sort(), codingOnly:variant >= 0};
}

function ageYears(value) {
  const m = /^(\d+(?:\.\d+)?)\s+(Years?|Months?|Weeks?|Days?|Hours?)$/i.exec(value || "");
  if (!m) return null;
  return Number(m[1]) / ({y:1, m:12, w:52, d:365, h:8760})[m[2][0].toLowerCase()];
}

function trialRows(studies, profile) {
  const rows = [];
  for (const study of studies) {
    const p = study.protocolSection;
    const {nctId, briefTitle} = p.identificationModule;
    if (!/^NCT\d{8}$/.test(nctId)) continue;
    const e = p.eligibilityModule || {};
    const min = ageYears(e.minimumAge), max = ageYears(e.maximumAge);
    if (profile.age !== null && ((min !== null && profile.age < min) || (max !== null && profile.age > max))) continue;
    if (profile.sex && ["MALE", "FEMALE"].includes(e.sex) && profile.sex !== e.sex) continue;
    const countries = [...new Set((p.contactsLocationsModule?.locations || []).map(l => l.country).filter(Boolean))];
    const local = countries.some(c => c.toLowerCase() === profile.country.toLowerCase());
    const phases = p.designModule?.phases || [];
    const stage = phases.includes("PHASE3") ? "3" : "other";
    const interventions = (p.armsInterventionsModule?.interventions || []).map(i => i.name).filter(Boolean);
    const words = new Set([briefTitle, ...interventions].join(" ").toUpperCase().split(/[^A-Z0-9-]+/));
    rows.push({
      name: briefTitle || nctId, id:nctId, url:"https://clinicaltrials.gov/study/" + nctId,
      tier:3, status:p.statusModule?.overallStatus, updated:p.statusModule?.lastUpdatePostDateStruct?.date,
      phases, countries, local, interventions, conditions:p.conditionsModule?.conditions || [],
      mentions:profile.genes.filter(g => words.has(g)), sex:e.sex, minimumAge:e.minimumAge, maximumAge:e.maximumAge,
      key:"trial-" + stage + (local ? "-local" : "-other")
    });
  }
  return rows;
}

function interactionRows(nodes, excluded) {
  const rows = new Map();
  for (const {name:gene, interactions} of nodes) {
    for (const ix of interactions || []) {
      const name = ix.drug?.name?.trim();
      if (!name || excluded.includes(name.toLowerCase())) continue;
      const types = (ix.interactionTypes || []).map(t => t.type).filter(Boolean);
      const key = name.toLowerCase();
      const row = rows.get(key) || {name, tier:4, links:[], key:"untyped"};
      row.links.push({gene, types, concept:ix.drug.conceptId, interactionScore:ix.interactionScore});
      if (types.length) row.key = "typed";
      rows.set(key, row);
    }
  }
  return [...rows.values()];
}

function rankRows(rows, scores) {
  return rows.map(({key,...row}) => ({...row,score:scores[key]}))
    .sort((a,b) => b.score - a.score || a.name.localeCompare(b.name) || (a.id || "").localeCompare(b.id));
}

async function getJSON(url, signal, options = {}) {
  const response = await fetch(url, {...options, signal, credentials:"omit", referrerPolicy:"no-referrer", cache:"no-store"});
  if (!response.ok) throw Error("HTTP " + response.status);
  return response.json();
}

async function searchTrials(condition, statuses, signal, pageToken) {
  const params = new URLSearchParams({
    "query.cond":condition, "filter.overallStatus":statuses.join(","),
    pageSize:"100", countTotal:"true",
    fields:"NCTId,BriefTitle,OverallStatus,Phase,MinimumAge,MaximumAge,Sex,LocationCountry,InterventionName,Condition,LastUpdatePostDate"
  });
  if (pageToken) params.set("pageToken", pageToken);
  const result = await getJSON("https://clinicaltrials.gov/api/v2/studies?" + params, signal);
  if (!Array.isArray(result.studies)) throw Error("Missing studies");
  return result;
}

async function searchDrugs(genes, signal) {
  const query = "query($names: [String!]!) { genes(names:$names) { nodes { name interactions { drug { name conceptId } interactionTypes { type } interactionScore } } } }";
  const result = await getJSON("https://dgidb.org/api/graphql", signal, {
    method:"POST", headers:{"Content-Type":"application/json"},
    body:JSON.stringify({query, variables:{names:genes}})
  });
  if (result.errors?.length || !Array.isArray(result.data?.genes?.nodes)) throw Error("Incomplete DGIdb response");
  return result.data.genes.nodes;
}
