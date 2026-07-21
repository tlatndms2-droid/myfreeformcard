import type { ItemView } from "obsidian";

export interface Point {
  x: number;
  y: number;
}

export interface Size {
  width: number;
  height: number;
}

export interface Rect extends Point, Size {}

export interface CanvasNode {
  nodeEl: HTMLElement;
  x: number;
  y: number;
  width: number;
  height: number;
  aspectRatio: number;
  isEditing?: boolean;
  getData(): Record<string, unknown>;
  setData(data: Record<string, unknown>, addHistory?: boolean): void;
  resize(size: Size): void;
  moveAndResize(rect: Rect): void;
  render(): void;
}

export interface CanvasInternal {
  nodes?: Map<string, CanvasNode>;
  pointer?: Point;
  readonly?: boolean;
  selection?: Set<CanvasNode>;
  posCenter(): Point;
  createTextNode(options: {
    pos: Point;
    position?: "center";
    size: Size;
    text: string;
    focus?: boolean;
  }): CanvasNode;
  selectOnly(node: CanvasNode): void;
  requestSave(): void;
}

export interface CanvasViewInternal extends ItemView {
  canvas: CanvasInternal;
}
