import assert from "node:assert/strict";
import test from "node:test";

// Keep these contract tests dependency-free so they also work in release packaging.
test("manifest declares a mobile-compatible plugin", async () => {
  const manifest = JSON.parse(await (await import("node:fs/promises")).readFile(new URL("../manifest.json", import.meta.url), "utf8"));
  assert.equal(manifest.id, "freeform-link-cards");
  assert.equal(manifest.isDesktopOnly, false);
  assert.equal(manifest.author, "Artur Netsvetaev");
  assert.equal(manifest.authorUrl, "https://netsvetaev.com");
  assert.match(manifest.description, /https:\/\/netsvetaev\.com/);
  assert.match(manifest.description, /[.!?]$/);
  assert.match(manifest.version, /^\d+\.\d+\.\d+$/);
});

test("styles contain the Freeform card and Canvas integration hooks", async () => {
  const css = await (await import("node:fs/promises")).readFile(new URL("../styles.css", import.meta.url), "utf8");
  assert.match(css, /\.freeform-link-card\s*\{/);
  assert.match(css, /\.canvas-node\.freeform-link-card-node/);
  assert.doesNotMatch(css, /:has\(/);
  assert.doesNotMatch(css, /!important/);
  assert.match(css, /\.markdown-preview-view::before/);
  assert.match(css, /\.markdown-preview-view::after/);
  assert.match(css, /content:\s*none/);
  assert.doesNotMatch(css, /freeform-link-card-node\.is-selected/);
  assert.match(css, /border-radius:\s*14px/);
  assert.match(css, /-webkit-user-drag:\s*none/);
  assert.match(css, /object-fit:\s*contain/);
  assert.match(css, /height:\s*auto/);
  assert.match(css, /flex:\s*0 0 auto/);
  assert.match(css, /\.markdown-embed-content/);
  assert.match(css, /\.canvas-wrapper \.canvas-node\.freeform-link-card-node \.canvas-node-container/);
  assert.match(css, /\.freeform-link-card__footer[\s\S]*?flex:\s*0 0 auto/);
  assert.doesNotMatch(css, /--freeform-footer-height/);
});

test("rendered links and images explicitly disable native dragging", async () => {
  const source = await (await import("node:fs/promises")).readFile(new URL("../src/main.ts", import.meta.url), "utf8");
  assert.match(source, /card\.draggable = false/);
  assert.match(source, /image\.draggable = false/);
  assert.match(source, /addEventListener\("dragstart"/);
  assert.match(source, /addEventListener\("dblclick"/);
  assert.match(source, /card\.addEventListener\("click", \(event\) => \{\n\s+event\.preventDefault\(\);\n\s+\}\);/);
});

test("cards enforce the image ratio from every Canvas resize handle", async () => {
  const source = await (await import("node:fs/promises")).readFile(new URL("../src/main.ts", import.meta.url), "utf8");
  assert.match(source, /class CardAspectRatioController/);
  assert.match(source, /imageAspectRatio/);
  assert.match(source, /new ResizeObserver/);
  assert.match(source, /watchPointerInteraction/);
  assert.match(source, /addEventListener\("pointermove"/);
  assert.match(source, /interactionAxis/);
  assert.match(source, /\.canvas-node-resizer/);
  assert.match(source, /delete nextData\.ratio/);
  assert.match(source, /cardSizeFromWidth/);
  assert.match(source, /cardSizeFromHeight/);
  assert.doesNotMatch(source, /private applying/);
  assert.doesNotMatch(source, /document\.createElement/);
});

test("settings support Obsidian's declarative settings search", async () => {
  const source = await (await import("node:fs/promises")).readFile(new URL("../src/settings.ts", import.meta.url), "utf8");
  assert.match(source, /getSettingDefinitions\(\)/);
});
