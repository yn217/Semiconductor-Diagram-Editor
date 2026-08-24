import { Application, Container, Graphics, Text, type Renderer } from 'pixi.js';
import { CAD_SCENE_LAYER_ORDER, type CadScene, type CadSceneLayer, type CadSceneNode } from './scene';

export interface RenderReconcileMetrics {
  readonly created: number;
  readonly reused: number;
  readonly removed: number;
  readonly nodeCount: number;
}

export interface PixiCadRendererOptions { readonly resolution?: number }
type SceneDisplayObject = Graphics | Text;

export class PixiCadRenderer {
  readonly #app = new Application();
  readonly #host: HTMLElement;
  readonly #options: PixiCadRendererOptions;
  readonly #layers = new Map<CadSceneLayer, Container>();
  readonly #objects = new Map<string, SceneDisplayObject>();
  #initialized = false;

  public constructor(host: HTMLElement, options: PixiCadRendererOptions = {}) {
    this.#host = host;
    this.#options = options;
  }

  public async initialize(): Promise<void> {
    if (this.#initialized) return;
    await this.#app.init({
      preference: 'webgl', background: 0xf1f5f9, antialias: true, autoDensity: true,
      resolution: this.#options.resolution ?? window.devicePixelRatio, resizeTo: this.#host,
    });
    this.#app.canvas.dataset.cadRenderer = 'pixi-webgl';
    this.#host.replaceChildren(this.#app.canvas);
    for (const name of CAD_SCENE_LAYER_ORDER) {
      const layer = new Container({ label: `cad-layer:${name}` });
      this.#layers.set(name, layer);
      this.#app.stage.addChild(layer);
    }
    this.#initialized = true;
  }

  public render(scene: CadScene): RenderReconcileMetrics {
    if (!this.#initialized) throw new Error('PixiCadRenderer.initialize() must complete before render().');
    this.#app.renderer.background.color = scene.background;
    const live = new Set<string>(['__grid__']);
    let created = 0;
    let reused = 0;
    this.#renderGrid(scene);

    for (const node of scene.nodes) {
      live.add(node.id);
      const existing = this.#objects.get(node.id);
      const object = existing && this.#isCompatible(existing, node) ? existing : this.#replace(node, existing);
      existing === object ? reused += 1 : created += 1;
      this.#update(object, node);
      const layer = this.#layers.get(node.layer);
      if (!layer) throw new Error(`Unknown scene layer ${node.layer}.`);
      if (object.parent !== layer) layer.addChild(object);
    }

    let removed = 0;
    for (const [id, object] of this.#objects) {
      if (live.has(id)) continue;
      object.destroy();
      this.#objects.delete(id);
      removed += 1;
    }
    this.#app.renderer.render(this.#app.stage);
    return { created, reused, removed, nodeCount: this.#objects.size };
  }

  public get renderer(): Renderer { return this.#app.renderer }
  public getDisplayObject(nodeId: string): SceneDisplayObject | undefined { return this.#objects.get(nodeId) }

  public destroy(): void {
    if (!this.#initialized) return;
    this.#app.destroy(true, { children: true });
    this.#objects.clear();
    this.#layers.clear();
    this.#initialized = false;
  }

  #renderGrid(scene: CadScene): void {
    let grid = this.#objects.get('__grid__');
    if (!(grid instanceof Graphics)) {
      grid?.destroy();
      grid = new Graphics({ label: 'cad-grid' });
      this.#objects.set('__grid__', grid);
    }
    grid.clear();
    for (let x = 0; x <= scene.width; x += scene.gridSize) grid.moveTo(x, 0).lineTo(x, scene.height);
    for (let y = 0; y <= scene.height; y += scene.gridSize) grid.moveTo(0, y).lineTo(scene.width, y);
    grid.stroke({ color: 0xdbe3ed, width: 1, alpha: 0.7 });
    const layer = this.#layers.get('grid');
    if (layer && grid.parent !== layer) layer.addChild(grid);
  }

  #replace(node: CadSceneNode, existing?: SceneDisplayObject): SceneDisplayObject {
    existing?.destroy();
    const object = node.kind === 'text'
      ? new Text({ text: node.text, style: { fontFamily: 'Inter, Segoe UI, sans-serif' } })
      : new Graphics();
    object.label = node.id;
    object.eventMode = 'none';
    object.cullable = true;
    this.#objects.set(node.id, object);
    return object;
  }

  #isCompatible(object: SceneDisplayObject, node: CadSceneNode): boolean {
    return node.kind === 'text' ? object instanceof Text : object instanceof Graphics;
  }

  #update(object: SceneDisplayObject, node: CadSceneNode): void {
    if (node.kind === 'text') {
      if (!(object instanceof Text)) return;
      object.text = node.text;
      object.position.set(node.x, node.y);
      object.anchor.set(node.anchorX, node.anchorY);
      object.style.fill = node.color;
      object.style.fontSize = node.fontSize;
      return;
    }
    if (!(object instanceof Graphics)) return;
    object.clear();
    if (node.kind === 'rect') {
      object.roundRect(node.x, node.y, node.width, node.height, node.radius)
        .fill(node.fill).stroke({ color: node.stroke, width: node.strokeWidth });
    } else if (node.kind === 'circle') {
      object.circle(node.x, node.y, node.radius)
        .fill(node.fill).stroke({ color: node.stroke, width: node.strokeWidth });
    } else {
      const [first, ...remaining] = node.points;
      if (!first) return;
      object.moveTo(first.x, first.y);
      for (const point of remaining) object.lineTo(point.x, point.y);
      object.stroke({ color: node.stroke, width: node.strokeWidth });
    }
  }
}
