import { App, PluginSettingTab, Setting } from "obsidian";
import type FreeformLinkCardsPlugin from "./main";

export interface FreeformLinkCardsSettings {
  autoConvertPaste: boolean;
  assetsFolder: string;
  cardWidth: number;
  maxImageCandidates: number;
}

export const DEFAULT_SETTINGS: FreeformLinkCardsSettings = {
  autoConvertPaste: true,
  assetsFolder: "Freeform Link Cards/assets",
  cardWidth: 340,
  maxImageCandidates: 8,
};

export class FreeformLinkCardsSettingTab extends PluginSettingTab {
  constructor(app: App, private readonly plugin: FreeformLinkCardsPlugin) {
    super(app, plugin);
  }

  display(): void {
    this.containerEl.empty();

    new Setting(this.containerEl)
      .setName("Convert pasted URLs")
      .setDesc("When a single web URL is pasted on Canvas, replace it with a preview card.")
      .addToggle((toggle) => toggle
        .setValue(this.plugin.settings.autoConvertPaste)
        .onChange(async (value) => {
          this.plugin.settings.autoConvertPaste = value;
          await this.plugin.saveSettings();
        }));

    new Setting(this.containerEl)
      .setName("Assets folder")
      .setDesc("Downloaded preview images are stored here, relative to the vault root.")
      .addText((text) => text
        .setPlaceholder(DEFAULT_SETTINGS.assetsFolder)
        .setValue(this.plugin.settings.assetsFolder)
        .onChange(async (value) => {
          this.plugin.settings.assetsFolder = value.trim() || DEFAULT_SETTINGS.assetsFolder;
          await this.plugin.saveSettings();
        }));

    new Setting(this.containerEl)
      .setName("Card width")
      .setDesc("Default Canvas card width in pixels (240–720).")
      .addText((text) => text
        .setValue(String(this.plugin.settings.cardWidth))
        .onChange(async (value) => {
          const width = Number.parseInt(value, 10);
          if (!Number.isFinite(width)) return;
          this.plugin.settings.cardWidth = Math.max(240, Math.min(720, width));
          await this.plugin.saveSettings();
        }));

    new Setting(this.containerEl)
      .setName("Images to inspect")
      .setDesc("How many likely page images to download and compare by pixel area (1–16).")
      .addText((text) => text
        .setValue(String(this.plugin.settings.maxImageCandidates))
        .onChange(async (value) => {
          const count = Number.parseInt(value, 10);
          if (!Number.isFinite(count)) return;
          this.plugin.settings.maxImageCandidates = Math.max(1, Math.min(16, count));
          await this.plugin.saveSettings();
        }));
  }
}
