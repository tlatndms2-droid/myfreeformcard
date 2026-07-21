import {
  ItemView,
  MarkdownRenderChild,
  Notice,
  Plugin,
  TFile,
  normalizePath,
} from "obsidian";
import {
  CARD_BLOCK_LANGUAGE,
  cardSizeFromHeight,
  cardSizeFromWidth,
  decodeCard,
  encodeCard,
  isHttpUrl,
  stableHash,
  type LinkCardData,
} from "./card";
import type { CanvasInternal, CanvasViewInternal, Point } from "./canvas";
import { extensionFor, loadPage, type DownloadedImage } from "./metadata";
import {
  DEFAULT_SETTINGS,
  FreeformLinkCardsSettingTab,
  type FreeformLinkCardsSettings,
} from "./settings";

export default class FreeformLinkCardsPlugin extends Plugin {
  settings: FreeformLinkCardsSettings = DEFAULT_SETTINGS;
  private pending = false;

  async onload(): Promise<void> {
    await this.loadSettings();
    this.addSettingTab(new FreeformLinkCardsSettingTab(this.app, this));
    this.registerMarkdownCodeBlockProcessor(CARD_BLOCK_LANGUAGE, (source, element, context) => {
      const layout = this.renderCard(source, element);
      if (layout) context.addChild(new CardAspectRatioController(
        element,
        layout,
        (nodeElement) => this.findCanvasNode(nodeElement),
      ));
    });

    this.addCommand({
      id: "create-card-from-clipboard",
      name: "Create link card from clipboard",
      checkCallback: (checking) => {
        const canvas = this.currentCanvas();
        if (!canvas || canvas.readonly) return false;
        if (!checking) void this.createFromClipboard(canvas);
        return true;
      },
    });

    const pasteHandler = (event: ClipboardEvent): void => this.handlePaste(event);
    document.addEventListener("paste", pasteHandler, true);
    this.register(() => document.removeEventListener("paste", pasteHandler, true));
  }

  async loadSettings(): Promise<void> {
    this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData() as Partial<FreeformLinkCardsSettings>);
  }

  async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
  }

  private currentCanvas(): CanvasInternal | null {
    const view = this.app.workspace.getActiveViewOfType(ItemView);
    if (!view || view.getViewType() !== "canvas") return null;
    return (view as CanvasViewInternal).canvas ?? null;
  }

  private handlePaste(event: ClipboardEvent): void {
    if (!this.settings.autoConvertPaste || this.pending || event.defaultPrevented) return;
    const canvas = this.currentCanvas();
    if (!canvas || canvas.readonly) return;
    if (Array.from(canvas.selection ?? []).some((node) => node.isEditing)) return;
    const target = event.target;
    if (!(target instanceof Element) || !target.closest(".canvas-wrapper")) return;
    if (target.closest("input, textarea, [contenteditable=true], .cm-editor")) return;

    const text = event.clipboardData?.getData("text/plain").trim() ?? "";
    if (!isHttpUrl(text)) return;

    event.preventDefault();
    event.stopImmediatePropagation();
    void this.createCard(text, canvas, canvas.pointer ?? canvas.posCenter());
  }

  private async createFromClipboard(canvas: CanvasInternal): Promise<void> {
    try {
      const text = (await navigator.clipboard.readText()).trim();
      if (!isHttpUrl(text)) {
        new Notice("Clipboard does not contain a single web URL.");
        return;
      }
      await this.createCard(text, canvas, canvas.posCenter());
    } catch {
      new Notice("Could not read the clipboard.");
    }
  }

  private async createCard(url: string, canvas: CanvasInternal, position: Point): Promise<void> {
    if (this.pending) return;
    this.pending = true;
    const notice = new Notice("Creating Freeform link card…", 0);
    try {
      const { metadata, image } = await loadPage(url, this.settings.maxImageCandidates);
      const imagePath = image ? await this.saveImage(url, metadata.domain, image) : undefined;
      const card: LinkCardData = {
        version: 1,
        url,
        title: metadata.title,
        domain: metadata.domain,
        image: imagePath,
        imageWidth: image?.width,
        imageHeight: image?.height,
        imageAspectRatio: image ? image.width / image.height : undefined,
      };
      const width = this.settings.cardWidth;
      const imageHeight = image
        ? Math.round(width * image.height / image.width)
        : 120;
      const height = imageHeight + 88;
      const aspectRatio = width / height;
      const node = canvas.createTextNode({
        pos: position,
        position: "center",
        size: { width, height },
        text: encodeCard({
          ...card,
          aspectRatio,
        }),
        focus: false,
      });
      canvas.selectOnly(node);
      canvas.requestSave();
      notice.setMessage("Link card created.");
      window.setTimeout(() => notice.hide(), 1200);
    } catch (error) {
      console.error("Freeform Link Cards: failed to create card", error);
      notice.setMessage("Could not create a preview for this URL.");
      window.setTimeout(() => notice.hide(), 3500);
    } finally {
      this.pending = false;
    }
  }

  private async ensureFolder(path: string): Promise<void> {
    const parts = normalizePath(path).split("/").filter(Boolean);
    let current = "";
    for (const part of parts) {
      current = current ? `${current}/${part}` : part;
      if (!this.app.vault.getAbstractFileByPath(current)) await this.app.vault.createFolder(current);
    }
  }

  private async saveImage(pageUrl: string, domain: string, image: DownloadedImage): Promise<string> {
    const folder = normalizePath(this.settings.assetsFolder);
    await this.ensureFolder(folder);
    const safeDomain = domain.replace(/[^a-zA-Z0-9.-]+/g, "-").replace(/^-+|-+$/g, "") || "link";
    const extension = extensionFor(image.contentType, image.url);
    const path = normalizePath(`${folder}/${safeDomain}-${stableHash(pageUrl)}.${extension}`);
    const existing = this.app.vault.getAbstractFileByPath(path);
    if (existing instanceof TFile) await this.app.vault.modifyBinary(existing, image.bytes);
    else await this.app.vault.createBinary(path, image.bytes);
    return path;
  }

  private renderCard(source: string, element: HTMLElement): CardLayout | null {
    const data = decodeCard(source);
    element.empty();
    element.addClass("freeform-link-card-host");
    if (!data) {
      element.createDiv({ cls: "freeform-link-card-error", text: "Invalid Freeform link card data" });
      return null;
    }

    const defaultImageHeight = data.imageWidth && data.imageHeight
      ? Math.round(this.settings.cardWidth * data.imageHeight / data.imageWidth)
      : 120;
    const defaultHeight = defaultImageHeight + 88;
    const aspectRatio = data.aspectRatio ?? this.settings.cardWidth / defaultHeight;
    const imageAspectRatio = data.imageAspectRatio
      ?? (data.imageWidth && data.imageHeight ? data.imageWidth / data.imageHeight : null);

    const card = createEl("a", {
      cls: `freeform-link-card${data.image ? "" : " freeform-link-card--no-image"}`,
      attr: { href: data.url, "aria-label": `Open ${data.title}`, draggable: "false" },
      parent: element,
    });
    card.draggable = false;
    card.addEventListener("dragstart", (event) => {
      event.preventDefault();
      event.stopImmediatePropagation();
    }, true);
    card.addEventListener("click", (event) => {
      event.preventDefault();
    });
    card.addEventListener("dblclick", (event) => {
      event.preventDefault();
      event.stopPropagation();
      card.win.open(data.url, "_blank", "noopener,noreferrer");
    });

    if (data.image) {
      const file = this.app.vault.getAbstractFileByPath(data.image);
      if (file instanceof TFile) {
        const image = createEl("img", {
          cls: "freeform-link-card__image",
          attr: { src: this.app.vault.getResourcePath(file), alt: "", draggable: "false" },
          parent: card,
        });
        image.draggable = false;
        if (imageAspectRatio) image.style.aspectRatio = String(imageAspectRatio);
        image.addEventListener("load", () => this.applyImageColor(image, card), { once: true });
      } else {
        card.addClass("freeform-link-card--no-image");
      }
    }

    const footer = card.createSpan({ cls: "freeform-link-card__footer" });
    footer.createSpan({ cls: "freeform-link-card__title", text: data.title });
    footer.createSpan({ cls: "freeform-link-card__domain", text: data.domain });
    return {
      imageAspectRatio: card.hasClass("freeform-link-card--no-image") ? null : imageAspectRatio,
      fallbackAspectRatio: aspectRatio,
    };
  }

  private findCanvasNode(nodeElement: HTMLElement): { node: import("./canvas").CanvasNode; canvas: CanvasInternal } | null {
    for (const leaf of this.app.workspace.getLeavesOfType("canvas")) {
      const canvas = (leaf.view as CanvasViewInternal).canvas;
      for (const node of canvas?.nodes?.values() ?? []) {
        if (node.nodeEl === nodeElement) return { node, canvas };
      }
    }
    return null;
  }

  private applyImageColor(image: HTMLImageElement, card: HTMLElement): void {
    try {
      const canvas = createEl("canvas");
      canvas.width = 32;
      canvas.height = 16;
      const context = canvas.getContext("2d", { willReadFrequently: true });
      if (!context) return;
      context.drawImage(image, 0, image.naturalHeight * 0.55, image.naturalWidth, image.naturalHeight * 0.45, 0, 0, 32, 16);
      const pixels = context.getImageData(0, 0, 32, 16).data;
      let red = 0;
      let green = 0;
      let blue = 0;
      let count = 0;
      for (let index = 0; index < pixels.length; index += 16) {
        if (pixels[index + 3] < 128) continue;
        red += pixels[index];
        green += pixels[index + 1];
        blue += pixels[index + 2];
        count += 1;
      }
      if (!count) return;
      red = Math.round(red / count);
      green = Math.round(green / count);
      blue = Math.round(blue / count);
      const luminance = (0.2126 * red + 0.7152 * green + 0.0722 * blue) / 255;
      const factor = luminance > 0.72 ? 0.78 : luminance < 0.22 ? 1.35 : 0.92;
      red = Math.max(0, Math.min(255, Math.round(red * factor)));
      green = Math.max(0, Math.min(255, Math.round(green * factor)));
      blue = Math.max(0, Math.min(255, Math.round(blue * factor)));
      card.style.setProperty("--freeform-card-color", `rgb(${red} ${green} ${blue})`);
      const adjustedLuminance = (0.2126 * red + 0.7152 * green + 0.0722 * blue) / 255;
      card.style.setProperty("--freeform-card-text", adjustedLuminance > 0.62 ? "#171717" : "#fff");
      card.style.setProperty("--freeform-card-muted", adjustedLuminance > 0.62 ? "rgb(23 23 23 / 0.62)" : "rgb(255 255 255 / 0.68)");
    } catch {
      // The neutral fallback remains readable if a platform disallows canvas sampling.
    }
  }
}

interface CardLayout {
  imageAspectRatio: number | null;
  fallbackAspectRatio: number;
}

class CardAspectRatioController extends MarkdownRenderChild {
  private observer: ResizeObserver | null = null;
  private frame: number | null = null;
  private settleTimer: number | null = null;
  private previousSize: { width: number; height: number } | null = null;
  private nodeElement: HTMLElement | null = null;
  private footerElement: HTMLElement | null = null;
  private stopPointerInteraction: (() => void) | null = null;
  private interactionAxis: "width" | "height" | null = null;

  constructor(
    containerEl: HTMLElement,
    private readonly layout: CardLayout,
    private readonly resolveNode: (element: HTMLElement) => { node: import("./canvas").CanvasNode; canvas: CanvasInternal } | null,
  ) {
    super(containerEl);
  }

  onload(): void {
    const nodeElement = this.containerEl.closest<HTMLElement>(".canvas-node");
    const ratio = this.layout.imageAspectRatio ?? this.layout.fallbackAspectRatio;
    if (!nodeElement || !Number.isFinite(ratio) || ratio <= 0) return;

    this.nodeElement = nodeElement;
    this.footerElement = this.containerEl.querySelector<HTMLElement>(".freeform-link-card__footer");
    nodeElement.addClass("freeform-link-card-node");
    this.previousSize = { width: nodeElement.offsetWidth, height: nodeElement.offsetHeight };
    const ResizeObserverClass = (nodeElement.win as unknown as { ResizeObserver: typeof ResizeObserver }).ResizeObserver;
    const observer = new ResizeObserverClass(() => {
      this.scheduleEnforcement(nodeElement, this.interactionAxis ?? undefined);
    });
    this.observer = observer;
    observer.observe(nodeElement);
    if (this.footerElement) observer.observe(this.footerElement);
    this.registerDomEvent(nodeElement, "pointerdown", (event) => this.watchPointerInteraction(nodeElement, event), { capture: true });
    this.scheduleEnforcement(nodeElement, "width");
  }

  onunload(): void {
    this.observer?.disconnect();
    this.stopPointerInteraction?.();
    this.nodeElement?.removeClass("freeform-link-card-node");
    if (this.settleTimer !== null && this.nodeElement) this.nodeElement.win.clearTimeout(this.settleTimer);
    if (this.frame !== null && this.nodeElement) this.nodeElement.win.cancelAnimationFrame(this.frame);
  }

  private watchPointerInteraction(nodeElement: HTMLElement, startEvent: PointerEvent): void {
    const target = startEvent.target;
    const resizer = target instanceof Element ? target.closest<HTMLElement>(".canvas-node-resizer") : null;
    if (!resizer) return;

    this.stopPointerInteraction?.();
    const startSize = { width: nodeElement.offsetWidth, height: nodeElement.offsetHeight };
    const handle = resizer.dataset.resize ?? "";
    this.interactionAxis = handle === "left" || handle === "right"
      ? "width"
      : handle === "top" || handle === "bottom"
        ? "height"
        : null;

    const move = (event: PointerEvent): void => {
      const widthChange = Math.abs(event.clientX - startEvent.clientX) / Math.max(startSize.width, 1);
      const heightChange = Math.abs(event.clientY - startEvent.clientY) / Math.max(startSize.height, 1);
      if (!this.interactionAxis && widthChange + heightChange > 0.002) {
        this.interactionAxis = widthChange >= heightChange ? "width" : "height";
      }
      if (this.interactionAxis) this.scheduleEnforcement(nodeElement, this.interactionAxis);
    };
    const cleanup = (): void => {
      nodeElement.win.removeEventListener("pointermove", move);
      nodeElement.win.removeEventListener("pointerup", finish, true);
      nodeElement.win.removeEventListener("pointercancel", finish, true);
      this.stopPointerInteraction = null;
    };
    const finish = (): void => {
      const finalAxis = this.interactionAxis ?? undefined;
      cleanup();
      if (this.settleTimer !== null) nodeElement.win.clearTimeout(this.settleTimer);
      this.settleTimer = nodeElement.win.setTimeout(() => {
        this.settleTimer = null;
        this.scheduleEnforcement(nodeElement, finalAxis);
        this.interactionAxis = null;
      }, 0);
    };
    this.stopPointerInteraction = cleanup;
    nodeElement.win.addEventListener("pointermove", move);
    nodeElement.win.addEventListener("pointerup", finish, { capture: true, once: true });
    nodeElement.win.addEventListener("pointercancel", finish, { capture: true, once: true });
  }

  private scheduleEnforcement(nodeElement: HTMLElement, axis?: "width" | "height"): void {
    if (this.frame !== null) nodeElement.win.cancelAnimationFrame(this.frame);
    this.frame = nodeElement.win.requestAnimationFrame(() => this.enforceRatio(nodeElement, axis));
  }

  private enforceRatio(nodeElement: HTMLElement, axis?: "width" | "height"): void {
    this.frame = null;
    const width = nodeElement.offsetWidth;
    const height = nodeElement.offsetHeight;
    if (!width || !height) return;

    const previous = this.previousSize ?? { width, height };
    this.previousSize = { width, height };
    const resolved = this.resolveNode(nodeElement);
    if (!resolved) return;
    const widthDelta = Math.abs(width - previous.width) / Math.max(previous.width, 1);
    const heightDelta = Math.abs(height - previous.height) / Math.max(previous.height, 1);
    const resizeAxis = axis ?? (widthDelta >= heightDelta ? "width" : "height");
    const footerHeight = this.footerElement?.offsetHeight ?? 0;
    const imageAspectRatio = this.layout.imageAspectRatio;
    const target = imageAspectRatio
      ? resizeAxis === "width"
        ? cardSizeFromWidth(width, imageAspectRatio, footerHeight)
        : cardSizeFromHeight(height, imageAspectRatio, footerHeight)
      : resizeAxis === "width"
        ? { width, height: width / this.layout.fallbackAspectRatio }
        : { width: height * this.layout.fallbackAspectRatio, height };
    const targetWidth = Math.round(target.width);
    const targetHeight = Math.round(target.height);
    const currentData = resolved.node.getData();
    const nextData = { ...currentData };
    delete nextData.ratio;
    if (
      Math.abs(width - targetWidth) <= 1
      && Math.abs(height - targetHeight) <= 1
      && !("ratio" in currentData)
    ) return;

    this.previousSize = { width: targetWidth, height: targetHeight };
    resolved.node.setData({
      ...nextData,
      width: Math.round(targetWidth),
      height: Math.round(targetHeight),
    }, false);
    resolved.canvas.requestSave();
  }
}
