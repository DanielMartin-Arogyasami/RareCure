(() => {
  const form = el("searchForm");
  const tabs = {trials:"Trials", drugs:"Interactions"};
  let result, pending, nextToken, tab = "trials", limit = 10, fileVersion = 0;
  for (const value of config.conditions) {
    el("condition").add(new Option(value[0].toUpperCase() + value.slice(1), value));
  }
  for (const name of Object.keys(config.scores)) el("preset").add(new Option(name, name));

  function switchMode(live) {
    el("workspace").hidden = !live;
    el("demo").hidden = live;
    el("liveMode").setAttribute("aria-pressed", live);
    el("demoMode").setAttribute("aria-pressed", !live);
  }
  el("liveMode").onclick = () => switchMode(true);
  el("demoMode").onclick = () => switchMode(false);

  function status(message, error = false) {
    el("status").textContent = message;
    el("status").classList.toggle("error", error);
  }
  function resetResults() {
    pending?.abort();
    pending = null;
    result = null;
    nextToken = null;
    el("nextPage").disabled = false;
    el("pageMessage").textContent = "";
    limit = 10;
    el("inputs").disabled = false;
    el("records").replaceChildren();
    el("start").hidden = false;
    el("export").disabled = el("print").disabled = el("output").hidden = true;
    el("filter").value = "";
    status("");
  }
  function clear() {
    resetResults();
    fileVersion++;
    form.reset();
    el("import").open = false;
    el("fileStatus").textContent = "";
    el("geneChoices").replaceChildren();
    el("preset").selectedIndex = 0;
  }
  el("clear").onclick = clear;
  form.oninput = resetResults;
  el("example").onclick = el("loadExample").onclick = () => {
    clear();
    el("condition").value = "gastrointestinal stromal tumor";
    el("genes").value = "KIT, PDGFRA";
    el("age").value = 54;
    el("country").value = "United States";
    status("Synthetic example loaded. Review the criteria and select Search public databases.");
    el("condition").focus();
  };

  function fileMessage(message, error = false) {
    el("fileStatus").textContent = message;
    el("fileStatus").classList.toggle("error", error);
  }
  function syncChoices() {
    const selected = el("genes").value.toUpperCase().split(/[\s,;]+/);
    for (const b of el("geneChoices").children) b.setAttribute("aria-pressed", selected.includes(b.textContent));
  }
  el("genes").oninput = syncChoices;
  el("maf").onchange = async () => {
    const version = ++fileVersion;
    const file = el("maf").files[0];
    el("genes").value = "";
    el("geneChoices").replaceChildren();
    fileMessage("");
    if (!file) return;
    try {
      if (file.size > 5000000) throw Error("Use a file smaller than 5 MB.");
      const text = await file.text();
      if (version !== fileVersion) return;
      const symbols = readMaf(text, config.coding);
      fileMessage(symbols.length + " coding genes. Select up to 12. Showing the first 100.");
      for (const symbol of symbols.slice(0,100)) {
        const b = document.createElement("button");
        b.type = "button";
        b.textContent = symbol;
        b.onclick = () => {
          try {
            const genes = new Set(geneList(el("genes").value));
            if (!genes.delete(symbol)) genes.add(symbol);
            el("genes").value = geneList([...genes].join(",")).join(", ");
            fileMessage(genes.size + " selected. Review gene symbols before searching.");
            syncChoices();
            resetResults();
          } catch (err) { fileMessage(err.message, true); }
        };
        el("geneChoices").append(b);
      }
      syncChoices();
    } catch (err) { if (version === fileVersion) fileMessage(err.message, true); }
    finally { if (version === fileVersion) el("maf").value = ""; }
  };

  function profile() {
    return {
      condition:el("condition").value, genes:geneList(el("genes").value),
      age:el("age").value ? Number(el("age").value) : null, sex:el("sex").value,
      country:el("country").value.trim(),
      excluded:el("prior").value.toLowerCase().split(",").map(s => s.trim()).filter(Boolean)
    };
  }

  form.onsubmit = async event => {
    event.preventDefault();
    resetResults();
    let p;
    try { p = profile(); } catch (err) { status(err.message, true); return; }
    const controller = new AbortController();
    pending = controller;
    const timer = setTimeout(() => controller.abort(), 22000);
    el("inputs").disabled = el("start").hidden = true;
    status(p.genes.length ? "Searching ClinicalTrials.gov and DGIdb…" : "Searching ClinicalTrials.gov…");
    if (matchMedia("(max-width:780px)").matches) el("panel").scrollIntoView();
    const [trials, drugs] = await Promise.allSettled([
      searchTrials(p.condition, config.statuses, controller.signal).then(data => ({
        rows:trialRows(data.studies,p), fetched:data.studies.length, total:data.totalCount, next:data.nextPageToken
      })),
      p.genes.length ? searchDrugs(p.genes,controller.signal).then(nodes => interactionRows(nodes,p.excluded)) : null
    ]);
    clearTimeout(timer);
    if (controller !== pending) return;
    pending = null;
    el("inputs").disabled = false;
    const warnings = [];
    if (trials.status === "rejected") warnings.push("ClinicalTrials.gov unavailable. Trial search incomplete.");
    if (drugs.status === "rejected") warnings.push("DGIdb unavailable. Interaction search incomplete.");
    if (!trials.value && !drugs.value) {
      status(warnings.join(" ") + " Try again.", true);
      el("start").hidden = false;
      return;
    }
    nextToken = trials.value?.next;
    result = {
      query:p, retrieved:new Date().toISOString(), warnings,
      trials:trials.value?.rows ?? null, fetched:trials.value?.fetched, total:trials.value?.total,
      drugs:drugs.value ?? null
    };
    status([p.condition + " · " + new Date(result.retrieved).toLocaleString(), ...warnings].join("\n"), !!warnings.length);
    el("output").hidden = el("export").disabled = el("print").disabled = false;
    chooseTab(result.trials?.length || nextToken || !result.drugs ? "trials" : "drugs");
  };

  el("nextPage").onclick = async () => {
    if (!nextToken || pending) return;
    const controller = new AbortController();
    pending = controller;
    const timer = setTimeout(() => controller.abort(), 22000);
    el("nextPage").disabled = true;
    el("pageMessage").textContent = "Fetching additional records…";
    try {
      const page = await searchTrials(result.query.condition, config.statuses, controller.signal, nextToken);
      if (pending !== controller) return;
      const merged = new Map(result.trials.map(row => [row.id,row]));
      for (const row of trialRows(page.studies, result.query)) merged.set(row.id,row);
      result.trials = [...merged.values()];
      result.fetched += page.studies.length;
      result.total = page.totalCount ?? result.total;
      nextToken = page.nextPageToken;
      el("pageMessage").textContent = "";
      draw();
    } catch {
      if (pending === controller) el("pageMessage").textContent = "Could not fetch the next page. Previous results retained. Retry when ready.";
    } finally {
      clearTimeout(timer);
      if (pending === controller) {
        pending = null;
        el("nextPage").disabled = false;
      }
    }
  };

  function chooseTab(key) {
    tab = key;
    limit = 10;
    el("filter").value = "";
    draw();
  }
  for (const key of Object.keys(tabs)) el(key+"Tab").onclick = () => chooseTab(key);
  el("filter").oninput = el("preset").onchange = () => { limit = 10; draw(); };
  el("more").onclick = () => { limit += 20; draw(); };

  function append(parent, tag, text, className = "") {
    const node = document.createElement(tag);
    node.className = className;
    node.textContent = text;
    parent.append(node);
    return node;
  }
  function record(row) {
    const card = append(el("records"), "article", "");
    const top = append(card, "div", "", "between");
    const title = append(top, "h3", "");
    if (row.url) {
      const link = append(title, "a", row.name + " ↗");
      link.href = row.url;
      link.target = "_blank";
      link.rel = "noreferrer";
    } else title.textContent = row.name;
    append(top, "span", "T" + row.tier + " · " + row.score.toFixed(4), "tag");
    if (row.id) {
      append(card, "p", [row.id, row.status?.replaceAll("_"," "), row.phases.join(" / "),
        row.local && "Country listed", ...row.mentions].filter(Boolean).join(" · "), "metadata");
      const details = append(card, "details", "");
      append(details, "summary", "Registry details");
      append(details, "p", "Conditions · " + (row.conditions.join(", ") || "Unlisted"));
      append(details, "p", "Interventions · " + (row.interventions.join(", ") || "Unlisted"));
      append(details, "p", "Age · " + (row.minimumAge || "Unspecified") + " to " + (row.maximumAge || "unspecified") + " · Sex · " + (row.sex || "Unspecified"));
      append(details, "p", "Countries · " + (row.countries.join(", ") || "Unlisted"));
      append(details, "p", "Last registry update · " + (row.updated || "Unknown"));
    } else {
      for (const item of row.links) {
        append(card, "p", [item.gene, item.types.join(", ") || "Type unspecified", item.concept].filter(Boolean).join(" · "), "metadata");
      }
    }
  }
  function ranked(key) {
    return result[key] && rankRows(result[key], config.scores[el("preset").value]);
  }
  function draw() {
    if (!result) return;
    el("nextPage").hidden = !nextToken || tab !== "trials";
    el("pageMessage").hidden = tab !== "trials";
    for (const [key,label] of Object.entries(tabs)) {
      const button = el(key+"Tab");
      button.disabled = result[key] === null;
      button.textContent = label + (button.disabled ? " —" : " " + result[key].length);
      button.setAttribute("aria-pressed", key === tab);
    }
    const term = el("filter").value.trim().toLowerCase();
    const rows = ranked(tab).filter(r => [r.name,r.id,r.status,...(r.interventions || []),...(r.countries || []),
      ...(r.conditions || []),...(r.links || []).flatMap(l => [l.gene,...l.types])].join(" ").toLowerCase().includes(term));
    const note = tab === "trials" ?
      "ClinicalTrials.gov · Screened " + result.fetched + " of " + (result.total ?? "unknown") + " records. Verify all criteria in the registry." :
      "DGIdb · Gene associations across diseases. No variant or response inference.";
    el("sourceNote").textContent = note + " Showing " + Math.min(limit,rows.length) + " of " + rows.length + ".";
    el("weightsNote").textContent = "Weights · " + dimensions.map(([label,key]) =>
      label + " " + Math.round(data.presets[el("preset").value][key]*100) + "%").join(" · ");
    el("records").replaceChildren();
    rows.slice(0,limit).forEach(record);
    if (!rows.length) append(el("records"),"article",term ? "No results match this filter." : "No records matched this search. Try broader criteria.");
    el("more").hidden = rows.length <= limit;
  }
  el("print").onclick = () => window.print();
  el("export").onclick = () => {
    const preset = el("preset").value;
    const report = {...result, preset, weights:data.presets[preset], trials:ranked("trials"), drugs:ranked("drugs"),
      sources:["ClinicalTrials.gov", ...(result.query.genes.length ? ["DGIdb"] : [])],
      moreTrialsAvailable:!!nextToken,
      disclaimer:"Research only. Includes loaded records after screening. No clinical or eligibility conclusion."};
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([JSON.stringify(report,null,2)], {type:"application/json"}));
    link.download = "rarecure-research.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  };
})();
