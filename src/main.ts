import {
  ItemView,
  Menu,
  Notice,
  Platform,
  Plugin,
  TFile,
  normalizePath,
} from "obsidian";
import {
  CARD_BLOCK_LANGUAGE,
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

const CARD_FOOTER_HEIGHT = 88;
const EMPTY_CANVAS_SIZER_HEIGHT = "0px";

export default class FreeformLinkCardsPlugin extends Plugin {
  settings: FreeformLinkCardsSettings = DEFAULT_SETTINGS;
  private pending = false;
  private decorationFrame: number | null = null;
  private cardResizeObserver: ResizeObserver | null = null;
  private readonly observedCardNodes = new Set<HTMLElement>();
  private readonly cardResizeFrames = new Map<HTMLElement, number>();
  private readonly activeResizeDirections = new Map<HTMLElement, string>();

  async onload(): Promise<void> {
    await this.loadSettings();
    this.addSettingTab(new FreeformLinkCardsSettingTab(this.app, this));
    this.registerMarkdownCodeBlockProcessor(CARD_BLOCK_LANGUAGE, (source, element) => this.renderCard(source, element));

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

    const canvasObserver = new MutationObserver(() => this.scheduleCanvasDecoration());
    canvasObserver.observe(document.body, { childList: true, subtree: true });
    this.register(() => canvasObserver.disconnect());
    this.register(() => {
      if (this.decorationFrame !== null) window.cancelAnimationFrame(this.decorationFrame);
    });
    this.cardResizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (entry.target.instanceOf(HTMLElement)) this.scheduleCardReconcile(entry.target);
      }
    });
    this.register(() => {
      this.cardResizeObserver?.disconnect();
      for (const [nodeElement, frame] of this.cardResizeFrames) nodeElement.win.cancelAnimationFrame(frame);
      for (const nodeElement of this.observedCardNodes) {
        const resolved = this.findCanvasNode(nodeElement);
        if (resolved) resolved.node.aspectRatio = 0;
      }
      this.cardResizeFrames.clear();
      this.observedCardNodes.clear();
    });

    const resizePointerDown = (event: PointerEvent): void => this.handleResizePointerDown(event);
    const resizePointerFinish = (): void => this.handleResizePointerFinish();
    document.addEventListener("pointerdown", resizePointerDown, true);
    document.addEventListener("pointerup", resizePointerFinish, true);
    document.addEventListener("pointercancel", resizePointerFinish, true);
    this.register(() => {
      document.removeEventListener("pointerdown", resizePointerDown, true);
      document.removeEventListener("pointerup", resizePointerFinish, true);
      document.removeEventListener("pointercancel", resizePointerFinish, true);
    });
    this.scheduleCanvasDecoration();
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

  private scheduleCanvasDecoration(): void {
    if (this.decorationFrame !== null) window.cancelAnimationFrame(this.decorationFrame);
    this.decorationFrame = window.requestAnimationFrame(() => {
      this.decorationFrame = null;
      for (const nodeElement of this.observedCardNodes) {
        if (nodeElement.isConnected) continue;
        this.cardResizeObserver?.unobserve(nodeElement);
        const frame = this.cardResizeFrames.get(nodeElement);
        if (frame !== undefined) nodeElement.win.cancelAnimationFrame(frame);
        this.cardResizeFrames.delete(nodeElement);
        this.activeResizeDirections.delete(nodeElement);
        this.observedCardNodes.delete(nodeElement);
      }
      const hosts: NodeListOf<Element> = document.querySelectorAll(".freeform-link-card-host");
      for (const candidate of Array.from(hosts)) {
        if (!candidate.instanceOf(HTMLElement)) continue;
        const host = candidate;
        const canvasNode = host.closest<HTMLElement>(".canvas-node");
        canvasNode?.addClass("freeform-link-card-node");
        canvasNode?.querySelector<HTMLElement>(".canvas-node-container")?.addClass("freeform-link-card-container");
        host.closest<HTMLElement>(".markdown-preview-view")?.addClass("freeform-link-card-preview");
        const sizer = host.closest<HTMLElement>(".markdown-preview-sizer");
        if (sizer && sizer.style.minHeight !== EMPTY_CANVAS_SIZER_HEIGHT) {
          sizer.style.minHeight = EMPTY_CANVAS_SIZER_HEIGHT;
        }
        if (canvasNode) {
          if (!this.observedCardNodes.has(canvasNode)) {
            this.observedCardNodes.add(canvasNode);
            this.cardResizeObserver?.observe(canvasNode);
          }
          this.scheduleCardReconcile(canvasNode);
        }
      }
    });
  }

  private handleResizePointerDown(event: PointerEvent): void {
    const target = event.target;
    const resizer = target instanceof Element ? target.closest(".canvas-node-resizer") : null;
    if (!resizer) return;
    const direction = resizer.getAttribute("data-resize") ?? "bottomright";
    for (const leaf of this.app.workspace.getLeavesOfType("canvas")) {
      const canvas = (leaf.view as CanvasViewInternal).canvas;
      for (const node of canvas.selection ?? []) {
        if (node.nodeEl.querySelector(".freeform-link-card")) {
          this.activeResizeDirections.set(node.nodeEl, direction);
        }
      }
    }
  }

  private handleResizePointerFinish(): void {
    for (const nodeElement of this.activeResizeDirections.keys()) {
      nodeElement.win.setTimeout(() => {
        this.reconcileCardSize(nodeElement);
        this.activeResizeDirections.delete(nodeElement);
      }, 0);
    }
  }

  private scheduleCardReconcile(nodeElement: HTMLElement): void {
    const current = this.cardResizeFrames.get(nodeElement);
    if (current !== undefined) nodeElement.win.cancelAnimationFrame(current);
    const frame = nodeElement.win.requestAnimationFrame(() => {
      this.cardResizeFrames.delete(nodeElement);
      this.reconcileCardSize(nodeElement);
    });
    this.cardResizeFrames.set(nodeElement, frame);
  }

  private reconcileCardSize(nodeElement: HTMLElement): void {
    const resolved = this.findCanvasNode(nodeElement);
    const card = nodeElement.querySelector<HTMLElement>(".freeform-link-card");
    const image = card?.querySelector<HTMLImageElement>(".freeform-link-card__image");
    if (!resolved || !card || !image) return;

    const sizer = card.closest<HTMLElement>(".markdown-preview-sizer");
    if (sizer && sizer.style.minHeight !== EMPTY_CANVAS_SIZER_HEIGHT) {
      sizer.style.minHeight = EMPTY_CANVAS_SIZER_HEIGHT;
    }
    const imageAspectRatio = Number(image.style.aspectRatio)
      || (image.naturalWidth && image.naturalHeight ? image.naturalWidth / image.naturalHeight : 0);
    if (!Number.isFinite(imageAspectRatio) || imageAspectRatio <= 0) return;

    const node = resolved.node;
    const footer = card.querySelector<HTMLElement>(".freeform-link-card__footer");
    const footerHeight = footer?.offsetHeight || CARD_FOOTER_HEIGHT;
    const direction = this.activeResizeDirections.get(nodeElement);
    const verticalResize = direction === "top" || direction === "bottom";
    const targetWidth = verticalResize
      ? Math.round(Math.max(1, node.height - footerHeight) * imageAspectRatio)
      : node.width;
    const targetHeight = verticalResize
      ? node.height
      : Math.round(node.width / imageAspectRatio + footerHeight);
    if (!targetWidth || !targetHeight) return;

    const widthChanged = Math.abs(node.width - targetWidth) > 1;
    const heightChanged = Math.abs(node.height - targetHeight) > 1;
    if (widthChanged || heightChanged) {
      const preserveRight = direction?.includes("left") ?? false;
      const preserveBottom = direction?.includes("top") ?? false;
      node.moveAndResize({
        x: preserveRight ? node.x + node.width - targetWidth : node.x,
        y: preserveBottom ? node.y + node.height - targetHeight : node.y,
        width: targetWidth,
        height: targetHeight,
      });
      node.render();
      resolved.canvas.requestSave();
    }
    node.aspectRatio = targetWidth / targetHeight;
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
      const height = imageHeight + CARD_FOOTER_HEIGHT;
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
      console.error("My Freeform Card: failed to create card", error);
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

  private renderCard(source: string, element: HTMLElement): void {
    const data = decodeCard(source);
    element.empty();
    element.addClass("freeform-link-card-host");
    const canvasNode = element.closest<HTMLElement>(".canvas-node");
    canvasNode?.addClass("freeform-link-card-node");
    canvasNode?.querySelector<HTMLElement>(".canvas-node-container")?.addClass("freeform-link-card-container");
    element.closest<HTMLElement>(".markdown-preview-view")?.addClass("freeform-link-card-preview");
    this.scheduleCanvasDecoration();
    if (!data) {
      element.createDiv({ cls: "freeform-link-card-error", text: "Invalid Freeform link card data" });
      return;
    }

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
      this.showOpenMenu(event, data.url);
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
        image.addEventListener("load", () => {
          this.applyImageColor(image, card);
          this.scheduleCanvasDecoration();
        }, { once: true });
      } else {
        card.addClass("freeform-link-card--no-image");
      }
    }

    const footer = card.createSpan({ cls: "freeform-link-card__footer" });
    footer.createSpan({ cls: "freeform-link-card__title", text: data.title });
    footer.createSpan({ cls: "freeform-link-card__domain", text: data.domain });
  }

  private showOpenMenu(event: MouseEvent, url: string): void {
    const shown = url.replace(/^https?:\/\//, "");
    const menu = new Menu();
    menu.addItem((item) => item
      .setTitle(shown.length > 60 ? `${shown.slice(0, 57)}…` : shown)
      .setIcon("link")
      .setDisabled(true));
    menu.addSeparator();
    menu.addItem((item) => item
      .setTitle("기본 브라우저로 열기")
      .setIcon("globe")
      .onClick(() => this.openInBrowser(url)));
    menu.addItem((item) => item
      .setTitle("웹뷰어로 열기 (Obsidian 탭)")
      .setIcon("app-window")
      .onClick(() => void this.openInWebviewer(url)));
    menu.showAtMouseEvent(event);
  }

  private openInBrowser(url: string): void {
    window.open(url, "_blank", "noopener,noreferrer");
  }

  private async openInWebviewer(url: string): Promise<void> {
    const internal = (this.app as unknown as {
      internalPlugins?: { getPluginById?: (id: string) => { enabled: boolean } | null };
    }).internalPlugins;
    const webviewer = internal?.getPluginById?.("webviewer");
    if (!Platform.isDesktopApp || !webviewer?.enabled) {
      new Notice("웹뷰어가 꺼져 있어서 기본 브라우저로 엽니다.");
      this.openInBrowser(url);
      return;
    }
    try {
      const leaf = this.app.workspace.getLeaf("tab");
      await leaf.setViewState({ type: "webviewer", state: { url, navigate: true }, active: true });
    } catch (error) {
      console.error("My Freeform Card: failed to open web viewer", error);
      this.openInBrowser(url);
    }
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
