const {test} = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");

const ctx = {URLSearchParams};
vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../web/research.js"), "utf8"), ctx);

const config = {conditions:["gastrointestinal stromal tumor","synovial sarcoma"], coding:[]};
const readCSV = text => ctx.readWorkspaceFile(text, config, true);
const readGenes = (text, coding, csv = false) => ctx.readWorkspaceFile(text, {coding}, csv);

test("registry CSV retains trial fields, splits interventions and uses a canonical URL", () => {
  const result = readCSV('\uFEFFNCT Number,Study Title,Study URL,Study Status,Conditions,Interventions,Sponsor,Collaborators,Study Type\n' +
    'NCT00000001,"Example, one",https://example.invalid,RECRUITING,GIST,A|B,"Lab, LLC",,INTERVENTIONAL\n' +
    'NCT00000002,Example two,,COMPLETED,Other,C,Lab,One|Two,OBSERVATIONAL');
  assert.equal(result.kind, "trials");
  assert.equal(result.trials.length, 2);
  const [a,b] = result.trials;
  assert.equal(a.url, "https://clinicaltrials.gov/study/NCT00000001");
  assert.equal(a.interventions.join(), "A,B");
  assert.equal(a.sponsor, "Lab, LLC");
  assert.equal(a.name, "Example, one");
  assert.equal(b.collaborators.join(), "One,Two");
});

test("trial IDs take precedence over profile or gene columns and must be valid and unique", () => {
  assert.equal(readCSV("NCT ID,Condition,Age,Gene\nNCT00000001,GIST,55,KIT").kind,"trials");
  assert.throws(() => readCSV("NCT Number\n"), /No trial/);
  assert.throws(() => readCSV("NCT Number\nNCT123"), /Invalid NCT/);
  assert.throws(() => readCSV("NCT Number\nNCT00000001\nnct00000001"), /Duplicate/);
  assert.throws(() => readCSV("NCT Number,Title\nNCT00000001"), /column count/);
});

test("profile CSV only returns supported form fields", () => {
  const sample = fs.readFileSync(path.join(__dirname, "../docs/examples/synthetic-profile.csv"),"utf8");
  const result = readCSV(sample);
  assert.equal(result.kind,"profile");
  assert.equal(result.profile.genes,"KIT, PDGFRA");
  const p = readCSV("Patient ID,cancer_type,age,sex,geography,genes,Exclude Prior Drugs\nPRIVATE,synovial_sarcoma,22,F,Canada,kit|RET,A|B");
  assert.deepEqual({...p.profile}, {condition:"synovial sarcoma",age:"22",sex:"FEMALE",country:"Canada",genes:"KIT, RET",prior:"A,B"});
  assert.equal(readCSV("Tumor Type,Age\nGIST,23").profile.condition,config.conditions[0]);
});

test("profile import refuses multiple samples and invalid form values", () => {
  const header = "Tumor Type,Age,Sex\n";
  assert.throws(() => readCSV(header+"GIST,1,F\nGIST,2,M"),/exactly one/);
  assert.throws(() => readCSV(header+"GIST,121,F"),/Age/);
  assert.throws(() => readCSV(header+"GIST,54,Other"),/registry sex/);
  assert.throws(() => readCSV(header+"Missing,20,F"),/tumor type/);
  assert.equal(readGenes("Cancer Type,Age,Gene,Variant_Classification\nGIST,54,KIT,Missense_Mutation",["Missense_Mutation"],true).kind,"genes");
});

test("single-sample MAF extracts unique coding genes and rejects mixed samples", () => {
  const header = "#example\nHugo_Symbol\tVariant_Classification\tTumor_Sample_Barcode\n";
  const rows = "KIT\tMissense_Mutation\tPRIVATE\nKIT\tSilent\tPRIVATE\n";
  const types = ["Missense_Mutation"];
  assert.equal(readGenes(header + rows, types).symbols.join(), "KIT");
  assert.throws(() => readGenes(header + rows + "RET\tSilent\tSECOND", types), /single-sample/);
  assert.throws(() => readGenes(header + rows, []), /No coding/);
  assert.throws(() => readGenes("invalid", types), /tab-separated/);
});

test("browser samples give the same coding genes from CSV and TSV", () => {
  for (const ext of ["csv", "tsv"]) {
    const text = fs.readFileSync(path.join(__dirname, "../docs/examples/synthetic-genes."+ext), "utf8");
    const result = readGenes(text, ["Missense_Mutation","In_Frame_Del","Nonsense_Mutation"], ext === "csv");
    assert.equal(result.symbols.join(), "KIT,PDGFRA");
    assert.equal(result.codingOnly, true);
  }
});

test("quoted CSV handles Excel BOM, CRLF, embedded commas, newlines and double quotes", () => {
  const text = '\uFEFF"Gene Symbol","Notes","Sample ID"\r\n"Kit","a, ""b""\r\nc","A"\r\n,,\r\nPDGFRA,,A';
  const result = readGenes(text, [], true);
  assert.equal(result.symbols.join(), "KIT,PDGFRA");
  assert.equal(result.codingOnly, false);
});

test("CSV accepts one symbol per line and semicolon-separated columns", () => {
  assert.equal(readGenes("Gene\nKIT\nkit\n\nRET", [], true).symbols.join(), "KIT,RET");
  const text = 'Value;SYMBOL;Variant Classification\n"a;b";KIT;Missense_Mutation\n0;RET;Silent\n';
  assert.equal(readGenes(text, ["Missense_Mutation"], true).symbols.join(), "KIT");
});

test("CSV refuses malformed records, ambiguous patient data and missing gene headers", () => {
  const read = text => readGenes(text, [], true);
  assert.throws(() => read("Gene,Sample ID\nKIT,A\nKIT,B"), /single-sample/);
  assert.throws(() => read("patient_id,cancer_type\nA,example"), /gene column/);
  assert.throws(() => read('Gene,Note\nKIT,"bad'), /Unclosed/);
  assert.throws(() => read('Gene,Note\nKIT,"bad"more'), /Unexpected/);
  assert.throws(() => read("Symbol,Note\nKIT"), /column count/);
  assert.throws(() => read("Gene\n=BAD()"), /No usable/);
});

test("gene field enforces the search limit and rejects variant strings", () => {
  assert.equal(ctx.geneList("kit, KIT; PDGFRA").join(), "KIT,PDGFRA");
  assert.throws(() => ctx.geneList("KIT:p.A100"), /gene symbols/);
  assert.throws(() => ctx.geneList(Array.from({length:13}, (_,i) => "X"+i).join()), /12/);
});

test("trial screening retains missing fields and checks registry age, country and sex", () => {
  const study = {protocolSection:{
    identificationModule:{nctId:"NCT12345678", briefTitle:"KIT trial"},
    contactsLocationsModule:{locations:[{country:"Canada"}]},
    designModule:{phases:["PHASE2","PHASE3"]}
  }};
  const profile = {country:"canada", genes:["KIT"], age:20, sex:"MALE"};
  const row = ctx.trialRows([study], profile)[0];
  assert.equal(row.key, "trial-3-local");
  assert.equal(row.mentions.join(), "KIT");
  for (const exclusion of [{sex:"FEMALE"},{minimumAge:"21 Years"},{maximumAge:"24 Months"}]) {
    study.protocolSection.eligibilityModule = exclusion;
    assert.equal(ctx.trialRows([study], profile).length, 0);
  }
});

test("DGIdb duplicates retain both gene links and respect prior exclusions", () => {
  const genes = ["KIT", "PDGFRA"].map(name => ({name, interactions:[
    {drug:{name:"A"}, interactionTypes:[{type:"inhibitor"}]}, {drug:{name:"B"}}
  ]}));
  const rows = ctx.interactionRows(genes, ["b"]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].links.length, 2);
  assert.equal(ctx.rankRows(rows, {typed:0.5})[0].score, 0.5);
});

test("requests use separate source inputs, omit credentials and handle failures", async () => {
  ctx.fetch = async (url, options) => {
    assert.equal(options.credentials, "omit");
    assert.equal(options.referrerPolicy, "no-referrer");
    if (options.method === "POST") {
      assert.deepEqual(JSON.parse(options.body).variables, {names:["KIT"]});
      return {ok:true,json:async () => ({errors:[{}]})};
    }
    const params = new URL(url).searchParams;
    assert.equal(params.get("query.cond"), "sarcoma");
    assert.equal(params.get("pageToken"), "second");
    assert.ok(!url.includes("KIT"));
    return {ok:true,json:async () => ({studies:[]})};
  };
  await ctx.searchTrials("sarcoma", ["RECRUITING"], undefined, "second");
  await assert.rejects(ctx.searchDrugs(["KIT"]), /Incomplete/);
});
