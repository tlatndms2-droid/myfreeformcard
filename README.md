# My Freeform Card

A personal fork of [Freeform Link Cards](https://github.com/netsvetaev/obsidian-freeform-link-cards) by [Artur Netsvetaev](https://netsvetaev.com), released under the same MIT License. It turns a URL pasted onto Canvas into a self-contained Apple Freeform-style card.

**What this fork changes:** double-clicking a card opens a small menu, so you choose each time whether the link opens in your default browser or in Obsidian's web viewer tab. If the web viewer core plugin is turned off, the link opens in the default browser.

Existing cards made with Freeform Link Cards keep working: the card format (`freeform-link-card` code block) is unchanged. Turn off the original Freeform Link Cards plugin before enabling this one, because both would try to draw the same cards.

<img width="1636" height="1138" alt="tg_image_2422665662" src="https://github.com/user-attachments/assets/488768c5-e7a4-4813-b5ce-1e14502c44b3" />


The card keeps the original web link, downloads the best large image into the vault, shows the page title and domain, and derives the caption color from the image. The `.canvas` file stores a small JSON payload inside a text node, so the preview remains portable and editable without a proprietary database.

## Install for development

1. Install dependencies with `pnpm install` (or `npm install`).
2. Run `pnpm build`.
3. Copy `main.js`, `manifest.json`, and `styles.css` into `<vault>/.obsidian/plugins/myfreeformcard/`.
4. Enable **My Freeform Card** under **Settings → Community plugins**.

With [BRAT](https://github.com/TfTHacker/obsidian42-brat), add `tlatndms2-droid/myfreeformcard` as a beta plugin.

For a manual install, create `<vault>/.obsidian/plugins/myfreeformcard/`, download `main.js`, `manifest.json`, and `styles.css` from the [latest GitHub Release](https://github.com/tlatndms2-droid/myfreeformcard/releases/latest) into that folder, then enable the plugin.

## Use

- Open a Canvas and paste one complete `http://` or `https://` URL onto empty canvas space.
- Wait for the confirmation. The image is stored in `Freeform Link Cards/assets` by default.
- Double-click the finished card and choose **기본 브라우저로 열기** (default browser) or **웹뷰어로 열기** (web viewer).
- Resize a card from any handle; its original aspect ratio is enforced and the image is never cropped.
- The caption panel keeps an automatic content-based height instead of scaling with the card.
- If automatic conversion is disabled, run **My Freeform Card: Create link card from clipboard** from the command palette.

The image folder, default card width, paste behavior, and number of images inspected are configurable in plugin settings.

## How image selection works

The plugin prioritizes Open Graph, Twitter Card, JSON-LD/schema.org, microdata, and `image_src` metadata. It uses the first valid structured preview image; only when no structured image can be downloaded does it fall back to responsive `srcset` and regular `<img>` candidates ordered by size. Icons and oversized files are rejected, and the chosen asset is stored locally.

## Known constraints

- Canvas does not currently expose node creation as a stable public plugin API. This plugin uses the same internal Canvas methods used by established Canvas extensions; a future Obsidian update may require a compatibility adjustment.
- Pages protected by authentication, bot challenges, or strict hotlink rules may produce a text-only card.
- Dynamic pages that do not include image metadata or image URLs in their initial HTML cannot be fully inspected without running a browser.

## Release files

Only these files are needed for installation:

- `main.js`
- `manifest.json`
- `styles.css`

Release files are built and cryptographically attested by GitHub Actions. Verify a downloaded file with `gh attestation verify <file> -R netsvetaev/obsidian-freeform-link-cards`.

## License

MIT
