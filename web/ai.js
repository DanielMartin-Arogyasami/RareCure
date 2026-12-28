(() => {
  const panel = el("aiPanel");
  const key = el("aiKey");
  const consent = el("aiConsent");
  const provider = el("aiProvider");
  let preview, report, active, version = 0;

  function clearKey() {
    key.value = "";
    consent.checked = false;
    el("generate").disabled = true;
  }
  function clear() {
    version++;
    active?.abort();
    active = preview = report = null;
    clearKey();
    for (const id of ["aiSources","aiReport","aiPacket","aiCriteria","aiStatus"]) el(id).replaceChildren();
    el("aiPreview").hidden = el("saveReport").hidden = true;
    el("prepare").disabled = false;
    provider.disabled = key.disabled = consent.disabled = false;
  }
  function criteria() {
    if (result.imported) {
      const rows = selectedTrials.size ? [...selectedTrials.values()] : filteredTrials();
      const payload = {trials:rows.slice(0,3).map(row => row.id)};
      if (el("useCase").checked) {
        if (!el("caseAge").validity.valid) throw Error("Enter a whole age from 0 to 120.");
        payload.age = el("caseAge").value ? Number(el("caseAge").value) : null;
        payload.sex = el("caseSex").value;
        payload.genes = geneList(el("caseGenes").value);
      }
      return payload;
    }
    const p = result.query;
    const filter = el("filter").value.trim().toLowerCase();
    const trials = ranked("trials") || [];
    const drugs = ranked("drugs") || [];
    return {...p,
      trials:trials.filter(t => tab !== "trials" || matchesFilter(t,filter)).slice(0,3).map(t => t.id),
      drugs:drugs.filter(d => tab !== "drugs" || matchesFilter(d,filter)).slice(0,5).map(d => d.name)
    };
  }
  function describe() {
    if (!panel.open || !result) return;
    el("aiCase").hidden = !result.imported;
    el("aiCaseFields").hidden = !el("useCase").checked;
    let payload;
    try { payload = criteria(); }
    catch (err) {
      el("aiStatus").textContent = err.message;
      el("prepare").disabled = true;
      return;
    }
    el("aiScope").textContent = result.imported ?
      "Review up to three selected studies or the first three matching studies. Only registry IDs and optional synthetic criteria are sent. The server looks up current records." :
      "Review the synthetic profile, up to three trials and five interactions in preset order. The text filter applies to the active tab.";
    el("aiCriteria").textContent = JSON.stringify(payload,null,2);
    el("prepare").disabled = !payload.condition && !payload.trials.length;
  }
  invalidateReport = () => {
    clear();
    panel.open = false;
    el("useCase").checked = false;
    for (const id of ["caseAge","caseSex","caseGenes"]) el(id).value = "";
  };
  el("aiCase").oninput = () => { clear(); describe(); };
  panel.ontoggle = () => { if (panel.open) describe(); else clearKey(); };
  window.addEventListener("pagehide", clearKey);
  el("discard").onclick = () => { clear(); describe(); };
  provider.onchange = clearKey;
  key.oninput = consent.onchange = () => {
    el("generate").disabled = !consent.checked || !key.value.trim() || !preview || !!active;
  };

  async function request(path, data, onSuccess) {
    if (active) return;
    const current = ++version;
    active = new AbortController();
    el("prepare").disabled = provider.disabled = key.disabled = consent.disabled = true;
    try {
      const response = await fetch("/api/" + path, {
        method:"POST", credentials:"same-origin", redirect:"error", cache:"no-store",
        headers:{"Content-Type":"application/json"}, body:JSON.stringify(data), signal:active.signal
      });
      data.key = "";
      const output = await response.json();
      if (current !== version) return;
      if (!response.ok) el("aiStatus").textContent = output.error || "Request failed.";
      else onSuccess(output);
    } catch {
      if (current === version) el("aiStatus").textContent = "Connection failed. Check provider usage before retrying.";
    } finally {
      data.key = "";
      if (current === version) {
        active = null;
        el("prepare").disabled = provider.disabled = key.disabled = consent.disabled = false;
      }
    }
  }
  function sourceLink(parent, source) {
    const link = append(parent,"a",source.id + " · " + source.title);
    link.href = source.url;
    link.target = "_blank";
    link.rel = "noreferrer";
  }
  el("prepare").onclick = () => {
    clear();
    describe();
    el("aiStatus").textContent = "Retrieving public evidence…";
    request("preview",criteria(),output => {
      preview = output;
      const packet = preview.packet;
      el("aiStatus").textContent = packet.sources.length + " sources · Review within 15 minutes. " + packet.warnings.join(" ");
      el("aiPacket").textContent = JSON.stringify(packet,null,2);
      const list = append(el("aiSources"),"ol","");
      for (const source of packet.sources) sourceLink(append(list,"li",""),source);
      el("aiPreview").hidden = false;
    });
  };
  el("generate").onclick = () => {
    if (active || !preview || !consent.checked || !key.value.trim()) return;
    const data = {...preview,provider:provider.value,key:key.value.trim(),consent:true};
    clearKey();
    report = null;
    el("aiReport").replaceChildren();
    el("saveReport").hidden = true;
    el("aiStatus").textContent = "Generating a research report. Changing results may cancel display but cannot undo provider charges.";
    request("report",data,output => {
      const packet = preview.packet;
      const disclaimer = "AI-generated research hypotheses. Verify all interpretations against original sources. No clinical decisions.";
      report = {disclaimer, ...output, evidence:packet};
      el("aiStatus").textContent = output.model + " · " + disclaimer + " " + packet.warnings.join(" ");
      const container = el("aiReport");
      append(container,"h2","Research findings");
      for (const finding of output.report.findings) {
        const article = append(container,"article","");
        append(article,"small",finding.topic);
        append(article,"p",finding.observation);
        append(article,"blockquote",finding.quote);
        sourceLink(article, packet.sources.find(s => s.id === finding.source));
        append(article,"p","Limitation · " + finding.limitation);
      }
      append(container,"h3","Questions for expert review");
      const list = append(container,"ul","");
      for (const q of output.report.questions) append(list,"li",q);
      el("saveReport").hidden = false;
      container.scrollIntoView({block:"start"});
    });
  };
  el("saveReport").onclick = () => {
    if (!report) return;
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:"application/json"}));
    link.download = "rarecure-ai-research.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href),1000);
  };
})();
