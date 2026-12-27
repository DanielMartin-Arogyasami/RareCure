const {test} = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");

const ctx = {URLSearchParams};
vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../web/research.js"), "utf8"), ctx);

test("single-sample MAF extracts unique coding genes and rejects mixed samples", () => {
  const header = "#example\nHugo_Symbol\tVariant_Classification\tTumor_Sample_Barcode\n";
  const rows = "KIT\tMissense_Mutation\tPRIVATE\nKIT\tSilent\tPRIVATE\n";
  const types = ["Missense_Mutation"];
  assert.equal(ctx.readMaf(header + rows, types).join(), "KIT");
  assert.throws(() => ctx.readMaf(header + rows + "RET\tSilent\tSECOND", types), /single-sample/);
  assert.throws(() => ctx.readMaf(header + rows, []), /No coding/);
  assert.throws(() => ctx.readMaf("invalid", types), /tab-separated/);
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
