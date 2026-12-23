(() => {
  "use strict";
  const form = document.getElementById("home-clay-form");
  if (!form) return;
  const field = document.getElementById("home-clay-input");
  const place = document.getElementById("home-clay-place");
  const status = document.getElementById("home-clay-status");
  const hint = document.getElementById("home-clay-hint");
  const orbit = document.getElementById("home-clay-orbit");
  const canvas = document.getElementById("home-clay-canvas");
  const gift = document.getElementById("home-clay-gift");
  const download = document.getElementById("home-clay-download");
  const copyPrompt = document.getElementById("home-clay-copy-prompt");
  const promptText = document.getElementById("home-clay-prompt");
  const promptDetails = document.getElementById("home-clay-prompt-details");
  const giftStatus = document.getElementById("home-clay-gift-status");
  let stylePrompt = "";
  let currentLabel = "";
  const label = document.getElementById("home-clay-label");
  const stage = document.getElementById("home-clay-stage");
  const source = document.getElementById("home-clay-source");
  const giftIntro = document.getElementById("home-clay-gift-intro");
  const submit = document.getElementById("home-clay-submit");
  let busy = false;
  let closed = false;
  let available = false;
  let unavailableMessage = "New sculptures aren’t switched on yet.";
  let viewer = null;
  let modelBytes = null;
  let saving = false;
  place.addEventListener("toggle", () => { if (place.open) { gift.open = false; if (!available && !busy) say(unavailableMessage); } });
  gift.addEventListener("toggle", () => { if (gift.open) place.open = false; });
  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (busy) return;
    if (!available) {
      say(unavailableMessage);
    } else {
      await generate(field.value.trim());
    }
  });
  function say(message) { status.hidden = false; status.textContent = message; }
  function setBusy(value) {
    busy = value;
    submit.disabled = value;
    field.disabled = value;
    form.setAttribute("aria-busy", String(value));
  }
  // GENERATION_API_BEGIN
  async function api(path, body) {
    const response = await fetch(path, {
      method: body ? "POST" : "GET", headers: body ? { "Content-Type": "application/json" } : {},
      body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(45000)
    });
    const result = await response.json();
    if (!response.ok) throw new Error(typeof result.detail === "string" ? result.detail : "The clay studio is unavailable. Please try again later.");
    return result;
  }
  async function modelFor(job) {
    if (!/^\/api\/clay\/jobs\/[a-f0-9]{32}\/model$/.test(job.model_url)) throw new Error("The sculpture couldn’t be loaded.");
    const response = await fetch(job.model_url, { signal: AbortSignal.timeout(60000) });
    if (!response.ok) throw new Error("The sculpture couldn’t be loaded. Please try again later.");
    return response.arrayBuffer();
  }
  // GENERATION_API_END
  function rememberJob(id) {
    try { if (id) sessionStorage.setItem("clay-job", id); else sessionStorage.removeItem("clay-job"); } catch (_) {}
  }
  async function openViewer(bytes) {
    const opened = await window.ClayViewer.create({
      button: orbit, canvas, bytes,
      onViewChange(view) {
        if (window.openai?.setWidgetState) window.openai.setWidgetState({
          modelContent: { place: currentLabel, showcase: "small rotatable clay model" },
          privateContent: { clayView: view }
        }).catch(() => {});
      }
    });
    if (closed) { opened.dispose(); return; }
    viewer = opened;
    hint.textContent = "Drag to explore";
    restoreView(window.openai?.widgetState);
  }
  async function showModel(job, bytes) {
    stage.hidden = false;
    stage.classList.add("is-revealing");
    try {
      await new Promise(resolve => setTimeout(resolve, 200));
      if (viewer) await viewer.replace(bytes);
      else await openViewer(bytes);
      modelBytes = bytes;
      gift.hidden = false;
      currentLabel = job.label;
      stylePrompt = job.prompt;
      label.textContent = currentLabel;
      promptText.value = stylePrompt;
      giftIntro.textContent = `A little piece of ${currentLabel}, from Dakota.`;
      giftStatus.textContent = "";
      orbit.setAttribute("aria-label", `Explore ${currentLabel} in 3D. Drag or use arrow keys to rotate; Home resets the view.`);
      source.replaceChildren();
      source.hidden = !job.place_id;
      if (job.place_id) {
        const link = document.createElement("a");
        link.textContent = "Place found with Google Maps";
        link.href = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(currentLabel)}&query_place_id=${encodeURIComponent(job.place_id)}`;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        source.appendChild(link);
        for (const attribution of job.attributions || []) {
          if (typeof attribution.provider !== "string") continue;
          const credit = document.createElement("span");
          credit.textContent = ` · ${attribution.provider}`;
          source.appendChild(credit);
        }
      }
    } finally {
      stage.hidden = !viewer;
      requestAnimationFrame(() => stage.classList.remove("is-revealing"));
    }
  }
  async function generate(query, resumeId) {
    setBusy(true);
    place.open = true;
    say(resumeId ? "Checking your sculpture…" : "Finding a little piece of home…");
    try {
      let job = resumeId ? await api(`/api/clay/jobs/${resumeId}`) : await api("/api/clay/jobs", { location: query });
      rememberJob(job.id);
      for (let attempt = 0; attempt < 180 && !closed; attempt++) {
        if (job.state === "failed") { rememberJob(null); throw new Error(job.message); }
        if (job.state === "ready") {
          const bytes = await modelFor(job);
          if (closed) return;
          await showModel(job, bytes);
          rememberJob(null);
          say(`A little ${currentLabel}, made for you. Drag to explore it.`);
          return;
        }
        const messages = {
          queued: "Finding a little piece of home…", finding: "Looking for a nearby landmark or park…",
          shaping: `Shaping ${job.label} in clay. A new sculpture can take several minutes.`,
          texturing: `Adding the clay finish to ${job.label}…`, finishing: "Getting your sculpture ready…"
        };
        say(messages[job.state] || "Your sculpture is being made…");
        await new Promise(resolve => setTimeout(resolve, 10000));
        if (!closed) job = await api(`/api/clay/jobs/${job.id}`);
      }
      if (!closed) say("Your sculpture is still being made. Refresh this page to check on it later.");
    } catch (error) {
      if (!closed) say(error.name === "TimeoutError" ? "The connection timed out. Refresh to check your sculpture; your previous one is still here." : error.message);
    } finally {
      setBusy(false);
    }
  }
  copyPrompt.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(stylePrompt);
      giftStatus.textContent = "Style prompt copied. Make it your own.";
    } catch (_) {
      promptDetails.open = true;
      promptText.focus();
      promptText.select();
      giftStatus.textContent = "Select and copy the prompt below.";
    }
  });
  download.addEventListener("click", () => {
    if (!modelBytes || saving) return;
    saving = true;
    download.disabled = true;
    try {
      const zip = window.ClayGift.makeZip([
        { name: "a-little-piece-of-home.glb", content: new Uint8Array(modelBytes) },
        { name: "style-prompt.txt", content: stylePrompt },
        { name: "read-me.txt", content: `A little piece of ${currentLabel}, from Nearby3D.\n\nA real textured GLB and clay style prompt. Open the GLB in a compatible 3D viewer to explore every side.\n\nGenerated with Meshy from the included subject prompt and a handmade-clay texture brief. The sculpture is an artistic interpretation, not an architectural survey.\n\nNearby3D — standalone prototype\n` }
      ]);
      const url = URL.createObjectURL(new Blob([zip], { type: "application/zip" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = "a-little-piece-of-home.zip";
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      giftStatus.textContent = `Your little ${currentLabel} is ready to save.`;
    } catch (_) {
      giftStatus.textContent = "The download couldn’t be prepared. Please try again.";
    } finally {
      saving = false;
      download.disabled = false;
    }
  });
  function restoreView(state) {
    const view = state?.privateContent?.clayView;
    if (view && viewer) viewer.setView(view.yaw, view.elevation, false);
  }
  window.addEventListener("openai:set_globals", event => restoreView(event.detail?.globals?.widgetState));
  async function start() {
    try {
      const capabilities = await api("/api/clay/capabilities");
      available = capabilities.generation_available;
      unavailableMessage = capabilities.message || unavailableMessage;
      let resumeId;
      try { resumeId = sessionStorage.getItem("clay-job"); } catch (_) {}
      if (available && /^[a-f0-9]{32}$/.test(resumeId || "")) generate("", resumeId);
    } catch (_) { /* The page then says that new sculptures are not switched on. */ }
    if (!available) say(unavailableMessage);
  }
  window.addEventListener("pagehide", event => { if (!event.persisted) { closed = true; viewer?.dispose(); } }, { once: true });
  start();
})();
