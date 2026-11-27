import assert from "node:assert/strict";
import test from "node:test";

// Keep these contract tests dependency-free so they also work in release packaging.
test("manifest declares a mobile-compatible plugin", async () => {
  const manifest = JSON.parse(await (await import("node:fs/promises")).readFile(new URL("../manifest.json", import.meta.url), "utf8"));
  assert.equal(manifest.id, "myfreeformcard");
  assert.equal(manifest.isDesktopOnly, false);
  assert.equal(manifest.author, "tlatndms2-droid");
  assert.equal(manifest.authorUrl, "https://github.com/tlatndms2-droid");
  assert.match(manifest.description, /https:\/\/netsvetaev\.com/);
  assert.match(manifest.description, /[.!?]$/);
  assert.match(manifest.version, /^\d+\.\d+\.\d+$/);
});

test("styles contain the Freeform card and Canvas integration hooks", async () => {
  const css = await (await import("node:fs/promises")).readFile(new URL("../styles.css", import.meta.url), "utf8");
  assert.match(css, /\.freeform-link-card\s*\{/);
  assert.match(css, /\.canvas-node-container\.freeform-link-card-container/);
  assert.doesNotMatch(css, /:has\(/);
  assert.doesNotMatch(css, /!important/);
  assert.match(css, /\.markdown-preview-view\.freeform-link-card-preview::before/);
  assert.match(css, /\.markdown-preview-view\.freeform-link-card-preview::after/);
  assert.match(css, /content:\s*none/);
  assert.doesNotMatch(css, /freeform-link-card-node\.is-selected/);
  assert.match(css, /border-radius:\s*14px/);
  assert.match(css, /-webkit-user-drag:\s*none/);
  assert.match(css, /object-fit:\s*contain/);
  assert.match(css, /grid-template-rows:\s*minmax\(0, 1fr\) var\(--freeform-footer-height\)/);
  assert.match(css, /\.markdown-embed-content/);
  assert.match(css, /\.canvas-node \.canvas-node-container\.freeform-link-card-container/);
  assert.match(css, /\.markdown-preview-view\.freeform-link-card-preview/);
  assert.match(css, /\.freeform-link-card__footer[\s\S]*?height:\s*var\(--freeform-footer-height\)/);
  assert.match(css, /-webkit-line-clamp:\s*2/);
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
  assert.match(source, /reconcileCardSize/);
  assert.match(source, /imageAspectRatio/);
  assert.match(source, /new ResizeObserver/);
  assert.match(source, /node\.aspectRatio =/);
  assert.match(source, /addClass\("freeform-link-card-container"\)/);
  assert.match(source, /addClass\("freeform-link-card-preview"\)/);
  assert.match(source, /new MutationObserver/);
  assert.match(source, /querySelectorAll\("\.freeform-link-card-host"\)/);
  assert.doesNotMatch(source, /removeClass\("freeform-link-card-node"\)/);
  assert.match(source, /node\.moveAndResize/);
  assert.match(source, /node\.render/);
  assert.match(source, /\.canvas-node-resizer/);
  assert.match(source, /addEventListener\("pointerup"/);
  assert.match(source, /style\.minHeight = EMPTY_CANVAS_SIZER_HEIGHT/);
  assert.doesNotMatch(source, /private applying/);
  assert.doesNotMatch(source, /document\.createElement/);
});

test("settings support Obsidian's declarative settings search", async () => {
  const source = await (await import("node:fs/promises")).readFile(new URL("../src/settings.ts", import.meta.url), "utf8");
  assert.match(source, /getSettingDefinitions\(\)/);
});

test("structured image metadata takes priority over page image heuristics", async () => {
  const source = await (await import("node:fs/promises")).readFile(new URL("../src/metadata.ts", import.meta.url), "utf8");
  assert.match(source, /meta\[property="og:image"\]/);
  assert.match(source, /meta\[name="twitter:image"\]/);
  assert.match(source, /script\[type="application\/ld\+json"\]/);
  assert.match(source, /\[itemprop="image"\]/);
  assert.match(source, /downloaded\.find\(\(item\): item is DownloadedImage => item !== null\)/);
  assert.match(source, /headers: \{ Accept: accept \}/);
});
