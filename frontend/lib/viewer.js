/* Real geometry, rendered only when the view changes. */
export async function createClayViewer({ button, canvas, poster, bytes, onViewChange }) {
    const [THREE, { GLTFLoader }] = await Promise.all([
      import("../vendor/three/three.module.js"),
      import("../vendor/three/GLTFLoader.js")
    ]);
    // Embedded data-image textures use <img>, preserving the site's existing
    // img-src data: policy without blob fetches or external texture requests.
    const manager = new THREE.LoadingManager();
    manager.addHandler(/^data:image\//, new THREE.TextureLoader(manager));
    const gltf = await new GLTFLoader(manager).parseAsync(bytes, "");
    const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.2;
    renderer.setClearColor(0x000000, 0);
    const scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight(0xfff8e9, 0x6a7760, 2.5));
    const key = new THREE.DirectionalLight(0xfff6e3, 2.5);
    key.position.set(-3, 5, 4);
    scene.add(key);
    const fill = new THREE.DirectionalLight(0xe2edff, 1.1);
    fill.position.set(3, 2, -4);
    scene.add(fill);
    let object = gltf.scene;
    function prepare(object) {
      const bounds = new THREE.Box3().setFromObject(object);
      const center = bounds.getCenter(new THREE.Vector3());
      const size = bounds.getSize(new THREE.Vector3());
      // Fit the full rotational envelope, not just the longest axis. A square
      // footprint is wider on its diagonal and must stay visible while turning.
      const longest = size.length();
      if (!Number.isFinite(longest) || longest <= 0) throw new Error("Empty 3D model");
      object.position.sub(center);
      object.traverse(node => {
        if (!node.isMesh) return;
        const materials = Array.isArray(node.material) ? node.material : [node.material];
        for (const material of materials) {
          if ('roughness' in material) material.roughness = 0.93;
          if ('metalness' in material) material.metalness = 0;
        }
      });
      return longest;
    }
    function release(object) {
      object.traverse(node => {
        node.geometry?.dispose();
        const materials = node.material ? (Array.isArray(node.material) ? node.material : [node.material]) : [];
        for (const material of materials) {
          for (const value of Object.values(material)) if (value?.isTexture) value.dispose();
          material.dispose();
        }
      });
    }
    let longest;
    try { longest = prepare(object); }
    catch (error) { release(object); renderer.dispose(); throw error; }
    const sculpture = new THREE.Group();
    sculpture.scale.setScalar(2 / longest);
    sculpture.add(object);
    scene.add(sculpture);
    const camera = new THREE.OrthographicCamera(-1.3, 1.3, 1.3, -1.3, 0.1, 100);
    let yaw = 0;
    let elevation = 0.12;
    let frame = 0;
    let disposed = false;
    function draw() {
      frame = 0;
      if (disposed) return;
      sculpture.rotation.set(elevation, yaw, 0);
      renderer.render(scene, camera);
    }
    function render() { if (!frame && !disposed) frame = requestAnimationFrame(draw); }
    function resize() {
      const rect = button.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      renderer.setSize(rect.width, rect.height, false);
      const aspect = rect.width / rect.height;
      camera.left = -1.22 * aspect;
      camera.right = 1.22 * aspect;
      camera.top = 1.22;
      camera.bottom = -1.22;
      camera.position.set(0, 0.5, 5);
      camera.lookAt(0, 0, 0);
      camera.updateProjectionMatrix();
      render();
    }
    function setView(nextYaw, nextElevation, notify = true) {
      yaw = Number.isFinite(nextYaw) ? nextYaw % (Math.PI * 2) : 0;
      elevation = Math.max(-0.4, Math.min(0.65, Number.isFinite(nextElevation) ? nextElevation : 0.12));
      render();
      if (notify) onViewChange?.({ yaw, elevation });
    }
    const listeners = new AbortController();
    const on = (type, listener) => button.addEventListener(type, listener, { signal: listeners.signal });
    let pointer = null;
    let dragged = false;
    on("pointerdown", event => {
      if (event.button !== 0 || pointer) return;
      pointer = { id: event.pointerId, x: event.clientX, y: event.clientY, yaw, elevation, touch: event.pointerType === "touch" };
      dragged = false;
      button.setPointerCapture(event.pointerId);
    });
    on("pointermove", event => {
      if (!pointer || pointer.id !== event.pointerId) return;
      const dx = event.clientX - pointer.x;
      const dy = event.clientY - pointer.y;
      if (Math.abs(dx) + Math.abs(dy) > 4) dragged = true;
      if (!dragged) return;
      button.classList.add("is-dragging");
      // Horizontal touch drags rotate; vertical touch gestures can scroll the page.
      setView(pointer.yaw + dx * 0.014, pointer.elevation + (pointer.touch ? 0 : dy * 0.009), false);
    });
    function endDrag(event) {
      if (!pointer || pointer.id !== event.pointerId) return;
      if (button.hasPointerCapture(event.pointerId)) button.releasePointerCapture(event.pointerId);
      pointer = null;
      button.classList.remove("is-dragging");
      if (dragged) onViewChange?.({ yaw, elevation });
    }
    on("pointerup", endDrag);
    on("pointercancel", endDrag);
    on("click", () => {
      if (!dragged) setView(yaw + Math.PI / 6, elevation);
      dragged = false;
    });
    on("keydown", event => {
      const keys = { ArrowLeft: [-0.22, 0], ArrowRight: [0.22, 0], ArrowUp: [0, -0.1], ArrowDown: [0, 0.1] };
      if (event.key === "Home") { event.preventDefault(); setView(0, 0.12); }
      else if (keys[event.key]) { event.preventDefault(); const step = keys[event.key]; setView(yaw + step[0], elevation + step[1]); }
    });
    button.hidden = false;
    poster.hidden = true;
    const observer = new ResizeObserver(resize);
    observer.observe(button);
    resize();
    return {
      setView,
      reset: () => setView(0, 0.12),
      async replace(bytes, { signal } = {}) {
        signal?.throwIfAborted();
        const next = (await new GLTFLoader(manager).parseAsync(bytes, "")).scene;
        let longest;
        try { signal?.throwIfAborted(); longest = prepare(next); }
        catch (error) { release(next); throw error; }
        if (disposed) { release(next); throw new Error("Viewer closed"); }
        sculpture.remove(object);
        release(object);
        object = next;
        sculpture.scale.setScalar(2 / longest);
        sculpture.add(object);
        setView(0, 0.12);
      },
      dispose() {
        if (disposed) return;
        disposed = true;
        listeners.abort();
        cancelAnimationFrame(frame);
        observer.disconnect();
        release(object);
        renderer.dispose();
      }
    };
  }
