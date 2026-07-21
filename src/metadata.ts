import { requestUrl } from "obsidian";

export interface PageMetadata {
  title: string;
  domain: string;
  candidates: ImageCandidate[];
}

export interface ImageCandidate {
  url: string;
  score: number;
}

export interface DownloadedImage {
  url: string;
  bytes: ArrayBuffer;
  contentType: string;
  width: number;
  height: number;
}

function content(doc: Document, selector: string): string | null {
  return doc.querySelector<HTMLMetaElement>(selector)?.content?.trim() || null;
}

function absoluteUrl(value: string | null, baseUrl: string): string | null {
  if (!value || value.startsWith("data:") || value.startsWith("blob:")) return null;
  try {
    const url = new URL(value, baseUrl);
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}

function largestSrcsetUrl(srcset: string, baseUrl: string): string | null {
  const entries = srcset.split(",").map((entry) => {
    const [url, descriptor = ""] = entry.trim().split(/\s+/, 2);
    const numeric = Number.parseFloat(descriptor);
    const weight = Number.isFinite(numeric) ? numeric : 1;
    return { url: absoluteUrl(url, baseUrl), weight };
  });
  return entries.filter((entry) => entry.url).sort((a, b) => b.weight - a.weight)[0]?.url ?? null;
}

function addCandidate(map: Map<string, number>, url: string | null, score: number): void {
  if (!url) return;
  map.set(url, Math.max(score, map.get(url) ?? 0));
}

export function parsePageMetadata(html: string, pageUrl: string): PageMetadata {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const baseUrl = absoluteUrl(doc.querySelector<HTMLBaseElement>("base[href]")?.getAttribute("href") ?? null, pageUrl) ?? pageUrl;
  const domain = new URL(pageUrl).hostname.replace(/^www\./, "");
  const title = content(doc, 'meta[property="og:title"]')
    ?? content(doc, 'meta[name="twitter:title"]')
    ?? doc.title.trim()
    ?? domain;

  const candidates = new Map<string, number>();
  const ogWidth = Number.parseInt(content(doc, 'meta[property="og:image:width"]') ?? "", 10);
  const ogHeight = Number.parseInt(content(doc, 'meta[property="og:image:height"]') ?? "", 10);
  const ogArea = ogWidth > 0 && ogHeight > 0 ? ogWidth * ogHeight : 2_000_000;

  addCandidate(candidates, absoluteUrl(content(doc, 'meta[property="og:image"]'), baseUrl), ogArea);
  addCandidate(candidates, absoluteUrl(content(doc, 'meta[property="og:image:secure_url"]'), baseUrl), ogArea);
  addCandidate(candidates, absoluteUrl(content(doc, 'meta[name="twitter:image"]'), baseUrl), 1_800_000);
  addCandidate(candidates, absoluteUrl(doc.querySelector<HTMLLinkElement>('link[rel="image_src"]')?.getAttribute("href") ?? null, baseUrl), 1_600_000);

  for (const image of Array.from(doc.images)) {
    const width = Number.parseInt(image.getAttribute("width") ?? image.getAttribute("data-width") ?? "", 10);
    const height = Number.parseInt(image.getAttribute("height") ?? image.getAttribute("data-height") ?? "", 10);
    const area = width > 0 && height > 0 ? width * height : 1;
    const srcset = image.getAttribute("srcset") ?? image.getAttribute("data-srcset");
    addCandidate(candidates, srcset ? largestSrcsetUrl(srcset, baseUrl) : null, area + 1);
    const source = image.getAttribute("data-src")
      ?? image.getAttribute("data-original")
      ?? image.getAttribute("data-lazy-src")
      ?? image.getAttribute("src");
    addCandidate(candidates, absoluteUrl(source, baseUrl), area);
  }

  return {
    title: title.replace(/\s+/g, " ").trim().slice(0, 240) || domain,
    domain,
    candidates: Array.from(candidates, ([url, score]) => ({ url, score }))
      .sort((a, b) => b.score - a.score),
  };
}

function responseHeader(headers: Record<string, string>, name: string): string {
  const entry = Object.entries(headers).find(([key]) => key.toLowerCase() === name.toLowerCase());
  return entry?.[1] ?? "";
}

async function dimensions(bytes: ArrayBuffer, contentType: string): Promise<{ width: number; height: number }> {
  const blob = new Blob([bytes], { type: contentType });
  if (typeof createImageBitmap === "function") {
    const bitmap = await createImageBitmap(blob);
    const result = { width: bitmap.width, height: bitmap.height };
    bitmap.close();
    return result;
  }
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(blob);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve({ width: image.naturalWidth, height: image.naturalHeight });
    };
    image.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("Unsupported image"));
    };
    image.src = objectUrl;
  });
}

async function downloadCandidate(candidate: ImageCandidate, pageUrl: string): Promise<DownloadedImage | null> {
  try {
    const response = await requestUrl({
      url: candidate.url,
      headers: {
        Accept: "image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8",
        Referer: pageUrl,
      },
    });
    const contentType = responseHeader(response.headers, "content-type").split(";", 1)[0].trim().toLowerCase();
    if (!contentType.startsWith("image/") || response.arrayBuffer.byteLength > 20 * 1024 * 1024) return null;
    const size = await dimensions(response.arrayBuffer, contentType);
    if (size.width < 180 || size.height < 120) return null;
    return { url: candidate.url, bytes: response.arrayBuffer, contentType, ...size };
  } catch {
    return null;
  }
}

export async function loadPage(url: string, maxCandidates: number): Promise<{
  metadata: PageMetadata;
  image: DownloadedImage | null;
}> {
  const response = await requestUrl({
    url,
    headers: { Accept: "text/html,application/xhtml+xml" },
  });
  if (response.status >= 400) throw new Error(`Page returned HTTP ${response.status}`);
  const metadata = parsePageMetadata(response.text, url);
  const downloaded = await Promise.all(
    metadata.candidates.slice(0, maxCandidates).map((candidate) => downloadCandidate(candidate, url)),
  );
  const image = downloaded
    .filter((item): item is DownloadedImage => item !== null)
    .sort((a, b) => b.width * b.height - a.width * a.height)[0] ?? null;
  return { metadata, image };
}

export function extensionFor(contentType: string, url: string): string {
  const byType: Record<string, string> = {
    "image/avif": "avif",
    "image/gif": "gif",
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/svg+xml": "svg",
    "image/webp": "webp",
  };
  if (byType[contentType]) return byType[contentType];
  const match = new URL(url).pathname.match(/\.([a-zA-Z0-9]{2,5})$/);
  return match?.[1]?.toLowerCase() ?? "img";
}
