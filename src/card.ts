export interface LinkCardData {
  version: 1;
  url: string;
  title: string;
  domain: string;
  image?: string;
  imageWidth?: number;
  imageHeight?: number;
  imageAspectRatio?: number;
  aspectRatio?: number;
}

export interface CardSize {
  width: number;
  height: number;
}

export const CARD_BLOCK_LANGUAGE = "freeform-link-card";

export function encodeCard(data: LinkCardData): string {
  return `\`\`\`${CARD_BLOCK_LANGUAGE}\n${JSON.stringify(data)}\n\`\`\``;
}

export function decodeCard(source: string): LinkCardData | null {
  try {
    const value = JSON.parse(source) as Partial<LinkCardData>;
    if (value.version !== 1 || typeof value.url !== "string" || !isHttpUrl(value.url)) return null;
    if (typeof value.title !== "string" || typeof value.domain !== "string") return null;
    return value as LinkCardData;
  } catch {
    return null;
  }
}

export function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value.trim());
    return (url.protocol === "http:" || url.protocol === "https:") && value.trim() === value;
  } catch {
    return false;
  }
}

export function stableHash(value: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

export function cardSizeFromWidth(width: number, imageAspectRatio: number, footerHeight: number): CardSize {
  return {
    width,
    height: width / imageAspectRatio + footerHeight,
  };
}

export function cardSizeFromHeight(height: number, imageAspectRatio: number, footerHeight: number): CardSize {
  return {
    width: Math.max(height - footerHeight, 1) * imageAspectRatio,
    height,
  };
}
