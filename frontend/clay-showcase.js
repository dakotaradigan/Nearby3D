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
  const poster = document.getElementById("home-clay-art");
  const gift = document.getElementById("home-clay-gift");
  const download = document.getElementById("home-clay-download");
  const copyPrompt = document.getElementById("home-clay-copy-prompt");
  const promptText = document.getElementById("home-clay-prompt");
  const promptDetails = document.getElementById("home-clay-prompt-details");
  const giftStatus = document.getElementById("home-clay-gift-status");
  const defaultPrompt = "Create a small, fully three-dimensional clay diorama of Seattle’s Space Needle. Preserve the slender tripod legs, saucer-shaped observation deck, dark window band and antenna. Add a few rounded evergreen trees, a little blue water, and a compact sandy island base. Use soft matte ivory clay, subtle fingerprints, gently imperfect handmade edges, muted greens and dusty turquoise. Keep the sculpture recognizable from all sides, with real geometric depth, no backdrop, no text, no frame and no animation. Produce a textured GLB with rough nonmetallic materials, suitable for a small interactive website keepsake. Make it feel like a little piece of home.\n\nThis is a reusable 3D art brief, not the recorded original generation request. The saved model was reconstructed from the Seattle clay reference image.";
  let stylePrompt = defaultPrompt;
  let currentLabel = "Seattle";
  let generated = false;
  const label = document.getElementById("home-clay-label");
  const stage = document.getElementById("home-clay-stage");
  const source = document.getElementById("home-clay-source");
  const giftIntro = document.getElementById("home-clay-gift-intro");
  const submit = document.getElementById("home-clay-submit");
  let busy = false;
  let closed = false;
  let defaultBytes = null;
  let available = false;
  let unavailableMessage = "New hometown sculptures aren’t switched on yet. You can still explore Seattle.";
  promptText.value = stylePrompt;
  let viewer = null;
  let modelBytes = null;
  let saving = false;
  place.addEventListener("toggle", () => { if (place.open) { gift.open = false; if (!available && !busy) say(unavailableMessage); } });
  gift.addEventListener("toggle", () => { if (gift.open) place.open = false; });
  form.addEventListener("submit", async event => {
    event.preventDefault();
    const query = field.value.trim().toLowerCase().replace(/[.,]/g, "").replace(/\s+/g, " ");
    if (busy || !viewer) return;
    if (["seattle", "seattle wa", "seattle washington", "space needle"].includes(query)) {
      setBusy(true);
      try {
        if (generated) await showModel({ label: "Seattle", prompt: defaultPrompt }, defaultBytes);
        else viewer.reset();
        status.hidden = true;
        place.open = false;
      } catch (_) { say("Seattle couldn’t be loaded. Your previous sculpture is still here."); }
      finally { setBusy(false); }
    } else if (!available) {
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
  async function showModel(job, bytes) {
    stage.classList.add("is-revealing");
    try {
      await new Promise(resolve => setTimeout(resolve, 200));
      await viewer.replace(bytes);
      modelBytes = bytes;
      generated = Boolean(job.place_id);
      currentLabel = job.label;
      stylePrompt = job.prompt;
      label.textContent = generated ? currentLabel : "Space Needle · Seattle";
      promptText.value = stylePrompt;
      giftIntro.textContent = `A little piece of ${currentLabel}, from Dakota.`;
      giftStatus.textContent = "";
      orbit.setAttribute("aria-label", `Explore ${currentLabel} in 3D. Drag or use arrow keys to rotate; Home resets the view.`);
      source.replaceChildren();
      source.hidden = !generated;
      if (generated) {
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
        { name: "read-me.txt", content: `A little piece of ${currentLabel}, from Nearby in 3D.\n\nA real textured GLB and clay style prompt. Open the GLB in a compatible 3D viewer to explore every side.\n\n${generated ? "Generated with Meshy from the included subject prompt and a handmade-clay texture brief." : "The original clay reference was AI-generated for this concept; Meshy through Higgsfield reconstructed the 3D mesh, then it was optimized for the web."} The sculpture is an artistic interpretation, not an architectural survey.\n\nNearby in 3D — standalone prototype\n` }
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
  // MODEL_BYTES_BEGIN
  async function loadModelBytes() {
    const response = await fetch("./clay/seattle.glb");
    if (!response.ok) throw new Error("3D model unavailable");
    return response.arrayBuffer();
  }
  // MODEL_BYTES_END
  function restoreView(state) {
    const view = state?.privateContent?.clayView;
    if (view && viewer) viewer.setView(view.yaw, view.elevation, false);
  }
  window.addEventListener("openai:set_globals", event => restoreView(event.detail?.globals?.widgetState));
  async function start() {
    try {
      modelBytes = await loadModelBytes();
      defaultBytes = modelBytes;
      gift.hidden = false;
      viewer = await window.ClayViewer.create({
        button: orbit, canvas, poster, bytes: modelBytes,
        onViewChange(view) {
          if (window.openai?.setWidgetState) window.openai.setWidgetState({
            modelContent: { place: currentLabel, showcase: "small rotatable clay model" },
            privateContent: { clayView: view }
          }).catch(() => {});
        }
      });
      hint.textContent = "Drag to explore";
      restoreView(window.openai?.widgetState);
      try {
        const capabilities = await api("/api/clay/capabilities");
        available = capabilities.generation_available;
        unavailableMessage = capabilities.message || unavailableMessage;
        let resumeId;
        try { resumeId = sessionStorage.getItem("clay-job"); } catch (_) {}
        if (available && /^[a-f0-9]{32}$/.test(resumeId || "")) generate("", resumeId);
      } catch (_) { /* The default model remains usable if generation is offline. */ }
    } catch (_) {
      hint.textContent = "3D view unavailable";
      orbit.hidden = true;
      poster.hidden = false;
    }
  }
  window.addEventListener("pagehide", event => { if (!event.persisted) { closed = true; viewer?.dispose(); } }, { once: true });
  start();
})();
