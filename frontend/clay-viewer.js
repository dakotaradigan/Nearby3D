/* Compatibility entry for the standalone demo. Apps can import lib/index.js. */
window.ClayViewer = Object.freeze({
  async create(options) {
    const { createClayViewer } = await import("./lib/viewer.js");
    return createClayViewer(options);
  }
});
