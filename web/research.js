"use strict";

// No profile, sample ID, variant string or raw file enters either request.
function geneList(text) {
  const genes = [...new Set(text.toUpperCase().split(/[\s,;]+/).filter(Boolean))];
  if (genes.some(g => !/^[A-Z][A-Z0-9-]{0,19}$/.test(g))) {
    throw Error("Use gene symbols only, separated by commas or spaces.");
  }
  if (genes.length > 12) throw Error("Select at most 12 gene symbols for a search.");
  return genes;
}

function readMaf(text, coding) {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/).filter(line => line.trim() && !line.startsWith("#"));
  const header = (lines.shift() || "").split("\t").map(s => s.trim());
  const gene = header.indexOf("Hugo_Symbol");
  const variant = header.indexOf("Variant_Classification");
  const sample = header.indexOf("Tumor_Sample_Barcode");
  if (gene < 0 || variant < 0) throw Error("Expected tab-separated Hugo_Symbol and Variant_Classification columns.");
  let barcode;
  const genes = new Set();
  for (const line of lines) {
    const fields = line.split("\t");
    if (fields.length !== header.length) throw Error("Malformed MAF row. Check the column count.");
    if (sample >= 0) {
      barcode ??= fields[sample];
      if (barcode !== fields[sample]) throw Error("Use a single-sample file. Multiple barcodes detected.");
    }
    if (!coding.includes(fields[variant].trim())) continue;
    const symbol = fields[gene].trim().toUpperCase();
    if (/^[A-Z][A-Z0-9-]{0,19}$/.test(symbol) && symbol !== "UNKNOWN") genes.add(symbol);
  }
  if (!genes.size) throw Error("No coding rows with usable gene symbols found.");
  return [...genes].sort();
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
