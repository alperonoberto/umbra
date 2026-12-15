import Phaser from 'phaser';
import {
  ActorRef,
  Enemy,
  EnemyKind,
  GameEvent,
  GameState,
  HazardKind,
  isBoss,
  isDiscovered,
  PlayerClass,
  Position,
  tileAt,
  visibleCells
} from './game-rules';
import {
  FloorVariant,
  PIXEL,
  renderArrow,
  renderBolt,
  renderDanger,
  renderDoorClosed,
  renderDoorOpen,
  renderFloor,
  renderFog,
  renderGlow,
  renderHero,
  renderHighlight,
  renderNote,
  renderPillar,
  renderShadow,
  renderSlash,
  renderSprite,
  renderSquare,
  renderStairs,
  renderWall,
  TILE_H,
  TILE_W
} from './pixel-art';
import { sound } from './sound';

const ENEMY_SPRITE: Record<EnemyKind, string> = {
  rata: 'rat', murcielago: 'bat', esqueleto: 'skeleton', espectro: 'wraith', necrofago: 'ghoul',
  arquero: 'archer', hinchado: 'bloated', acolito: 'acolyte', caido: 'fallen', gargola: 'gargoyle',
  nigromante: 'necromancer', sombra: 'shade', guardian: 'guardian', reina: 'queen', rey: 'king'
};
const PROJECTILE: Partial<Record<EnemyKind, string>> = {
  arquero: 'arrow', acolito: 'bolt-necro', nigromante: 'bolt-necro', reina: 'bolt-ghost', rey: 'bolt-blood', espectro: 'bolt-ghost'
};
const HAZARD_COLOR: Record<HazardKind, string> = { slam: '#ff6a3a', wail: '#b18cff', bones: '#f2e6c4', blast: '#8fe060' };
const FLOOR_VARIANTS: { key: string; variant: FloorVariant; seed: number; weight: number }[] = [
  { key: 'floor-0', variant: 'stone', seed: 1, weight: 22 },
  { key: 'floor-1', variant: 'stone', seed: 2, weight: 22 },
  { key: 'floor-2', variant: 'stone', seed: 3, weight: 22 },
  { key: 'floor-3', variant: 'moss', seed: 4, weight: 9 },
  { key: 'floor-4', variant: 'moss', seed: 5, weight: 6 },
  { key: 'floor-5', variant: 'crack', seed: 6, weight: 8 },
  { key: 'floor-6', variant: 'bones', seed: 7, weight: 4 },
  { key: 'floor-7', variant: 'rune', seed: 8, weight: 2 }
];
const TEXT_FONT = '"IBM Plex Mono", "Courier New", monospace';

interface UnitView {
  container: Phaser.GameObjects.Container;
  sprite: Phaser.GameObjects.Image;
  flash: Phaser.GameObjects.Image;
  bar?: Phaser.GameObjects.Graphics;
  stun?: Phaser.GameObjects.Text;
  aura?: Phaser.GameObjects.Image;
  hp: number;
  maxHp: number;
  position: Position;
}

export interface SceneCallbacks {
  onCell: (x: number, y: number) => void;
  /** Deslizar el dedo (o arrastrar el ratón): un paso en esa dirección de la cuadrícula. */
  onSwipe?: (dx: number, dy: number) => void;
}

/** Distancia mínima (en píxeles del juego) para que un gesto cuente como deslizamiento. */
const SWIPE_THRESHOLD = 26;
/** Al mantener el dedo tras deslizar, se sigue caminando en esa dirección. */
const SWIPE_REPEAT_DELAY = 380;
const SWIPE_REPEAT_EVERY = 230;

/**
 * En la vista isométrica, cada dirección de la cuadrícula se ve en diagonal:
 * abajo-derecha = x+1, abajo-izquierda = y+1, arriba-izquierda = x-1, arriba-derecha = y-1.
 */
export function swipeToGrid(dx: number, dy: number): { x: number; y: number } {
  if (dx >= 0 && dy >= 0) return { x: 1, y: 0 };
  if (dx < 0 && dy >= 0) return { x: 0, y: 1 };
  if (dx < 0 && dy < 0) return { x: -1, y: 0 };
  return { x: 0, y: -1 };
}

export class IsometricScene extends Phaser.Scene {
  private state?: GameState;
  private builtFor = '';
  private floorLayer!: Phaser.GameObjects.Container;
  private cellViews = new Map<string, Phaser.GameObjects.Image[]>();
  private fogViews = new Map<string, Phaser.GameObjects.Image>();
  private walls: { image: Phaser.GameObjects.Image; x: number; y: number }[] = [];
  private propViews = new Map<number, Phaser.GameObjects.Image>();
  private pickupViews = new Map<number, Phaser.GameObjects.Image>();
  private torchViews: { torch: Phaser.GameObjects.Image; glow: Phaser.GameObjects.Image; x: number; y: number }[] = [];
  private enemyViews = new Map<number, UnitView>();
  private player?: UnitView;
  private playerLight?: Phaser.GameObjects.Image;
  private stairsGlow?: Phaser.GameObjects.Image;
  private hover?: Phaser.GameObjects.Image;
  private targetMarker?: Phaser.GameObjects.Image;
  private hazardViews = new Map<string, Phaser.GameObjects.Image>();
  private heroKey = '';
  private targetId: number | null = null;
  private busy = false;
  private press: { x: number; y: number; cell: Position | null; swiped: boolean } | null = null;
  private repeat?: Phaser.Time.TimerEvent;
  private vignette?: Phaser.GameObjects.Image;

  constructor(private readonly callbacks: SceneCallbacks) {
    super({ key: 'IsometricScene' });
  }

  // ------------------------------------------------------------ ciclo de vida

  create(): void {
    this.createTextures();
    this.floorLayer = this.add.container().setDepth(-100000);
    this.hover = this.add.image(0, 0, 'hl-hover').setOrigin(0.5, 1).setDepth(-50000).setVisible(false).setAlpha(0.8);
    this.targetMarker = this.add.image(0, 0, 'hl-target').setOrigin(0.5, 1).setDepth(-49999).setVisible(false);
    this.tweens.add({ targets: this.targetMarker, alpha: 0.35, duration: 520, yoyo: true, repeat: -1 });

    this.drawVignette();
    this.scale.on(Phaser.Scale.Events.RESIZE, () => this.drawVignette());

    // Toque = caminar/atacar en esa casilla. Deslizar = un paso; si se mantiene el dedo, sigue andando.
    this.input.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      this.press = { x: pointer.x, y: pointer.y, cell: this.pointerToCell(pointer.worldX, pointer.worldY), swiped: false };
    });
    this.input.on('pointerup', () => this.endPress(true));
    this.input.on('gameout', () => this.endPress(false));
    this.input.on('pointermove', (pointer: Phaser.Input.Pointer) => {
      const press = this.press;
      if (press && pointer.isDown && !press.swiped && this.callbacks.onSwipe) {
        const dx = pointer.x - press.x, dy = pointer.y - press.y;
        if (Math.hypot(dx, dy) >= SWIPE_THRESHOLD) {
          press.swiped = true;
          const dir = swipeToGrid(dx, dy);
          this.callbacks.onSwipe(dir.x, dir.y);
          this.repeat = this.time.delayedCall(SWIPE_REPEAT_DELAY, () => {
            if (this.press !== press) return;
            this.repeat = this.time.addEvent({ delay: SWIPE_REPEAT_EVERY, loop: true, callback: () => this.callbacks.onSwipe?.(dir.x, dir.y) });
            this.callbacks.onSwipe?.(dir.x, dir.y);
          });
        }
      }
      if (pointer.wasTouch) return; // en pantallas táctiles no hay cursor que resaltar
      const cell = this.pointerToCell(pointer.worldX, pointer.worldY);
      if (!cell || !this.state || tileAt(this.state, cell.x, cell.y) !== '.' || !isDiscovered(this.state, cell)) {
        this.hover?.setVisible(false);
        return;
      }
      const p = this.project(cell.x, cell.y);
      this.hover?.setPosition(p.x, p.y + TILE_H / 2).setVisible(true);
    });
    this.input.on('gameout', () => this.hover?.setVisible(false));

    if (this.state) this.sync(this.state);
  }

  private endPress(tap: boolean): void {
    const press = this.press;
    this.press = null;
    this.repeat?.remove();
    this.repeat = undefined;
    if (tap && press && !press.swiped && press.cell) this.callbacks.onCell(press.cell.x, press.cell.y);
  }

  /** Oscurece los bordes de la vista; se redibuja si cambia el tamaño (por ejemplo, al girar el móvil). */
  private drawVignette(): void {
    const w = this.scale.width, h = this.scale.height;
    if (this.textures.exists('vignette')) this.textures.remove('vignette');
    const texture = this.textures.createCanvas('vignette', w, h);
    if (!texture) return;
    const ctx = texture.getContext();
    const r = Math.max(w, h);
    const gradient = ctx.createRadialGradient(w / 2, h / 2, r * 0.18, w / 2, h / 2, r * 0.68);
    gradient.addColorStop(0, 'rgba(0,0,0,0)');
    gradient.addColorStop(1, 'rgba(3,5,4,0.92)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, w, h);
    texture.refresh();
    this.vignette?.destroy();
    this.vignette = this.add.image(0, 0, 'vignette').setOrigin(0).setScrollFactor(0).setDepth(900000);
  }

  private createTextures(): void {
    const add = (key: string, canvas: HTMLCanvasElement) => {
      if (!this.textures.exists(key)) this.textures.addCanvas(key, canvas);
    };
    for (const f of FLOOR_VARIANTS) add(f.key, renderFloor(f.variant, f.seed));
    for (let i = 0; i < 3; i++) add(`wall-${i}`, renderWall(i + 10));
    add('fog', renderFog());
    add('door-closed', renderDoorClosed());
    add('door-open', renderDoorOpen());
    add('stairs', renderStairs());
    add('pillar', renderPillar());
    add('shadow', renderShadow());
    add('hl-hover', renderHighlight('#d9cf9f'));
    add('hl-target', renderHighlight('#ff5a4a'));
    add('glow-warm', renderGlow('rgba(255,170,90,0.55)'));
    add('glow-cold', renderGlow('rgba(110,230,215,0.5)'));
    add('glow-red', renderGlow('rgba(255,60,50,0.55)'));
    add('glow-gold', renderGlow('rgba(255,220,120,0.8)'));
    add('slash', renderSlash());
    add('bolt-arcane', renderBolt('#63e0d4', '#2c8f9a'));
    add('bolt-ghost', renderBolt('#b8a2ff', '#5c44b0'));
    add('note', renderNote());
    add('bolt-necro', renderBolt('#7dff8a', '#2e8f4a'));
    add('bolt-blood', renderBolt('#ff5a5a', '#7a1f2a'));
    add('arrow', renderArrow());
    add('glow-purple', renderGlow('rgba(160,120,255,0.5)'));
    add('glow-green', renderGlow('rgba(120,255,140,0.5)'));
    for (const [kind, color] of Object.entries(HAZARD_COLOR)) add(`hz-${kind}`, renderDanger(color));
    for (const [key, color] of Object.entries({ white: '#ffffff', gold: '#f0c75a', bone: '#ece2c8', wood: '#8f5e38', red: '#c0392b', cyan: '#63e0d4', dust: '#7d847f', green: '#8fd47a', purple: '#a98cff' })) {
      add(`px-${key}`, renderSquare(color, PIXEL));
    }
    for (const name of ['chest', 'chest_open', 'barrel', 'potion', 'coins', 'torch', 'merchant']) add(`spr-${name}`, renderSprite(name));
    for (const [kind, sprite] of Object.entries(ENEMY_SPRITE)) {
      add(`enemy-${kind}`, renderSprite(sprite));
      add(`enemy-${kind}-flash`, renderSprite(sprite, { silhouette: '#ffffff' }));
    }
  }

  // ------------------------------------------------------------ API pública

  setTarget(id: number | null): void {
    this.targetId = id;
    this.updateTargetMarker();
  }

  /** Sincroniza la vista con el estado sin animaciones. */
  sync(state: GameState | undefined): void {
    this.state = state;
    if (!this.floorLayer) return;
    if (!state) {
      this.clearWorld();
      return;
    }
    const buildKey = `${state.floor}:${state.width}:${state.tiles.length}:${state.player.name}:${state.version}:${state.tiles.slice(0, 40)}`;
    if (buildKey !== this.builtFor) {
      this.buildWorld(state);
      this.builtFor = buildKey;
      const p = this.project(state.player.position.x, state.player.position.y);
      this.cameras.main.centerOn(p.x, p.y);
    }
    this.ensureHero(state);
    this.syncProps(state);
    this.syncPickups(state);
    this.syncEnemies(state);
    this.placeUnit(this.player!, state.player.position);
    this.player!.position = { ...state.player.position };
    this.syncHazards(state);
    this.updateVisibility(state);
    this.updateTargetMarker();
  }

  private syncHazards(state: GameState): void {
    const wanted = new Set((state.hazards ?? []).map((h) => `${h.x},${h.y},${h.kind}`));
    for (const [k, view] of this.hazardViews) {
      if (!wanted.has(k)) { this.tweens.killTweensOf(view); view.destroy(); this.hazardViews.delete(k); }
    }
    for (const h of state.hazards ?? []) this.addHazardMarker(h, h.kind);
  }

  private addHazardMarker(cell: Position, kind: HazardKind): void {
    const k = `${cell.x},${cell.y},${kind}`;
    if (this.hazardViews.has(k)) return;
    const p = this.project(cell.x, cell.y);
    const marker = this.add.image(p.x, p.y + TILE_H / 2, `hz-${kind}`).setOrigin(0.5, 1).setDepth(-39000).setAlpha(0).setScale(0.6);
    this.tweens.add({ targets: marker, alpha: 0.85, scale: 1, duration: 160, ease: 'Back.easeOut' });
    this.tweens.add({ targets: marker, alpha: { from: 0.85, to: 0.4 }, duration: 380, yoyo: true, repeat: -1, delay: 170 });
    this.hazardViews.set(k, marker);
  }

  private clearHazardMarkers(tiles: Position[], kind: HazardKind): void {
    for (const t of tiles) {
      const k = `${t.x},${t.y},${kind}`;
      const view = this.hazardViews.get(k);
      if (view) { this.tweens.killTweensOf(view); view.destroy(); this.hazardViews.delete(k); }
    }
  }

  /** Reproduce los eventos de un turno y después sincroniza con el estado final. */
  async play(events: GameEvent[], final: GameState): Promise<void> {
    if (!this.player || !events.length) {
      this.sync(final);
      return;
    }
    this.busy = true;
    try {
      for (let i = 0; i < events.length; i++) {
        const event = events[i];
        if (event.type === 'move' && event.actor !== 'player') {
          const batch: Promise<void>[] = [];
          while (i < events.length && events[i].type === 'move' && (events[i] as { actor: ActorRef }).actor !== 'player') {
            batch.push(this.animateMove(events[i] as Extract<GameEvent, { type: 'move' }>));
            i++;
          }
          i--;
          await Promise.all(batch);
          continue;
        }
        await this.playEvent(event, events[i + 1]);
      }
    } finally {
      this.busy = false;
    }
    this.sync(final);
  }

  isBusy(): boolean {
    return this.busy;
  }

  // ------------------------------------------------------------ construcción del mundo

  private clearWorld(): void {
    this.floorLayer.removeAll(true);
    for (const imgs of this.cellViews.values()) imgs.forEach((i) => i.destroy());
    for (const fog of this.fogViews.values()) fog.destroy();
    this.walls.forEach((w) => w.image.destroy());
    this.propViews.forEach((p) => p.destroy());
    this.pickupViews.forEach((p) => p.destroy());
    this.torchViews.forEach((t) => { t.torch.destroy(); t.glow.destroy(); });
    this.enemyViews.forEach((e) => e.container.destroy());
    this.hazardViews.forEach((h) => h.destroy());
    this.hazardViews.clear();
    this.player?.container.destroy();
    this.playerLight?.destroy();
    this.stairsGlow?.destroy();
    this.cellViews.clear();
    this.fogViews.clear();
    this.walls = [];
    this.propViews.clear();
    this.pickupViews.clear();
    this.torchViews = [];
    this.enemyViews.clear();
    this.player = undefined;
    this.playerLight = undefined;
    this.stairsGlow = undefined;
    this.heroKey = '';
    this.builtFor = '';
  }

  private buildWorld(state: GameState): void {
    this.clearWorld();
    const totalWeight = FLOOR_VARIANTS.reduce((s, f) => s + f.weight, 0);
    for (let y = 0; y < state.height; y++) {
      for (let x = 0; x < state.width; x++) {
        const tile = tileAt(state, x, y);
        if (tile === ' ') continue;
        const p = this.project(x, y);
        const k = `${x},${y}`;
        if (tile === '.') {
          let roll = cellHash(x, y, state.floor) * totalWeight;
          let variant = FLOOR_VARIANTS[0];
          for (const f of FLOOR_VARIANTS) { roll -= f.weight; if (roll <= 0) { variant = f; break; } }
          const floor = this.add.image(p.x, p.y + TILE_H / 2, variant.key).setOrigin(0.5, 1);
          this.floorLayer.add(floor);
          this.cellViews.set(k, [floor]);
          const fog = this.add.image(p.x, p.y + TILE_H / 2, 'fog').setOrigin(0.5, 1).setDepth(-40000);
          this.fogViews.set(k, fog);
        } else {
          const wall = this.add.image(p.x, p.y + TILE_H / 2, `wall-${Math.floor(cellHash(x, y, 3) * 3)}`).setOrigin(0.5, 1).setDepth(p.y + TILE_H / 2);
          this.walls.push({ image: wall, x, y });
          this.cellViews.set(k, [wall]);
        }
      }
    }
    for (const t of state.torches) {
      const p = this.project(t.x, t.y);
      const torch = this.add.image(p.x + 10, p.y - 18, 'spr-torch').setOrigin(0.5, 1).setDepth(p.y + TILE_H / 2 + 1);
      const glow = this.add.image(p.x + 6, p.y - 40, 'glow-warm').setBlendMode(Phaser.BlendModes.ADD).setDepth(p.y + TILE_H / 2 + 2).setScale(1.3);
      this.tweens.add({ targets: glow, alpha: { from: 0.75, to: 1 }, scale: { from: 1.22, to: 1.38 }, duration: 160 + Math.random() * 140, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
      this.torchViews.push({ torch, glow, x: t.x, y: t.y });
    }
    this.playerLight = this.add.image(0, 0, 'glow-warm').setBlendMode(Phaser.BlendModes.ADD).setScale(2.6).setAlpha(0.32).setDepth(-30000);
    this.tweens.add({ targets: this.playerLight, alpha: 0.4, duration: 900, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
  }

  private ensureHero(state: GameState): void {
    const { class: cls, outfit, trait } = state.player;
    const key = `hero-${cls}-${outfit}-${trait}`;
    if (!this.textures.exists(key)) {
      this.textures.addCanvas(key, renderHero(cls, outfit, trait));
      this.textures.addCanvas(`${key}-flash`, renderHero(cls, outfit, trait, PIXEL, '#ffffff'));
    }
    if (!this.player) {
      this.player = this.createUnit(key, false);
      this.cameras.main.startFollow(this.player.container, true, 0.14, 0.14, 0, 20);
    } else if (this.heroKey !== key) {
      this.player.sprite.setTexture(key);
      this.player.flash.setTexture(`${key}-flash`);
    }
    this.heroKey = key;
    this.player.hp = state.player.hp;
    this.player.maxHp = state.player.maxHp;
  }

  private createUnit(texture: string, withBar: boolean, elite = false, boss = false, glow?: string): UnitView {
    const shadow = this.add.image(0, 2, 'shadow').setAlpha(0.45).setScale(boss ? 1.6 : 1);
    const sprite = this.add.image(0, 6, texture).setOrigin(0.5, 1);
    const flash = this.add.image(0, 6, `${texture}-flash`).setOrigin(0.5, 1).setAlpha(0);
    const children: Phaser.GameObjects.GameObject[] = [shadow];
    let aura: Phaser.GameObjects.Image | undefined;
    if (elite || boss || glow) {
      aura = this.add.image(0, -20, glow ?? 'glow-red').setBlendMode(Phaser.BlendModes.ADD).setScale(boss ? 1.3 : 0.75).setAlpha(0.7);
      this.tweens.add({ targets: aura, alpha: 0.35, duration: 700, yoyo: true, repeat: -1 });
      children.push(aura);
    }
    children.push(sprite, flash);
    const scale = boss ? 1.5 : elite ? 1.12 : 1;
    sprite.setScale(scale);
    flash.setScale(scale);
    let bar: Phaser.GameObjects.Graphics | undefined;
    if (withBar) {
      bar = this.add.graphics();
      children.push(bar);
    }
    const container = this.add.container(0, 0, children);
    // Respiración: un leve estiramiento vertical da vida a los personajes quietos.
    this.tweens.add({ targets: [sprite, flash], scaleY: scale * 1.045, duration: 620 + Math.random() * 240, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
    return { container, sprite, flash, bar, aura, hp: 1, maxHp: 1, position: { x: 0, y: 0 } };
  }

  private syncEnemies(state: GameState): void {
    const alive = new Set(state.enemies.map((e) => e.id));
    for (const [id, view] of this.enemyViews) {
      if (!alive.has(id)) { view.container.destroy(); this.enemyViews.delete(id); }
    }
    for (const enemy of state.enemies) {
      let view = this.enemyViews.get(enemy.id);
      if (!view) {
        view = this.createUnit(`enemy-${enemy.kind}`, true, enemy.elite, isBoss(enemy), enemy.kind === 'sombra' ? 'glow-purple' : undefined);
        this.enemyViews.set(enemy.id, view);
      }
      view.hp = enemy.hp;
      view.maxHp = enemy.maxHp;
      view.position = { ...enemy.position };
      this.placeUnit(view, enemy.position);
      this.drawBar(view, enemy);
      this.setStun(view, enemy.stunned > 0);
    }
  }

  private drawBar(view: UnitView, enemy?: Enemy): void {
    if (!view.bar) return;
    view.bar.clear();
    // Los jefes muestran su barra grande en la interfaz, no sobre la cabeza.
    if (enemy && isBoss(enemy)) return;
    const width = 30;
    const top = -66;
    const ratio = Math.max(0, view.hp / view.maxHp);
    if (ratio >= 1) return;
    view.bar.fillStyle(0x0b0d0c, 0.9).fillRect(-width / 2 - 2, top - 2, width + 4, 8);
    view.bar.fillStyle(0x3a1f22, 1).fillRect(-width / 2, top, width, 4);
    view.bar.fillStyle(ratio > 0.5 ? 0xd65a4a : ratio > 0.25 ? 0xe08a3a : 0xffcf4a, 1).fillRect(-width / 2, top, Math.round(width * ratio), 4);
  }

  private setStun(view: UnitView, stunned: boolean): void {
    if (stunned && !view.stun) {
      view.stun = this.add.text(0, -74, '✶ ✶', { fontFamily: TEXT_FONT, fontSize: '12px', color: '#f0c75a', stroke: '#17121a', strokeThickness: 3 }).setOrigin(0.5);
      view.container.add(view.stun);
      this.tweens.add({ targets: view.stun, angle: { from: -8, to: 8 }, duration: 300, yoyo: true, repeat: -1 });
    } else if (!stunned && view.stun) {
      view.stun.destroy();
      view.stun = undefined;
    }
  }

  private syncProps(state: GameState): void {
    const present = new Set(state.props.map((p) => p.id));
    for (const [id, view] of this.propViews) {
      if (!present.has(id)) { view.destroy(); this.propViews.delete(id); }
    }
    for (const prop of state.props) {
      const p = this.project(prop.x, prop.y);
      const base = p.y + TILE_H / 2;
      let view = this.propViews.get(prop.id);
      const texture = prop.kind === 'door' ? (prop.open ? 'door-open' : 'door-closed')
        : prop.kind === 'chest' ? (prop.open ? 'spr-chest_open' : 'spr-chest')
        : prop.kind === 'barrel' ? 'spr-barrel'
        : prop.kind === 'pillar' ? 'pillar'
        : prop.kind === 'merchant' ? 'spr-merchant'
        : 'stairs';
      if (!view) {
        view = this.add.image(p.x, base, texture);
        if (prop.kind === 'stairs') {
          view.setOrigin(0.5, 1).setDepth(-45000);
          this.stairsGlow = this.add.image(p.x, p.y, 'glow-cold').setBlendMode(Phaser.BlendModes.ADD).setDepth(-44000).setScale(0.9);
          this.tweens.add({ targets: this.stairsGlow, alpha: 0.4, scale: 1.1, duration: 1100, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
        } else if (prop.kind === 'door') {
          view.setOrigin(0.5, 1).setDepth(base);
        } else {
          view.setOrigin(0.5, 1).setPosition(p.x, p.y + (prop.kind === 'pillar' ? 14 : 10)).setDepth(base);
        }
        this.propViews.set(prop.id, view);
      }
      if (view.texture.key !== texture) view.setTexture(texture);
      if (prop.kind === 'door') view.setDepth(prop.open ? -44500 : base);
    }
  }

  private syncPickups(state: GameState): void {
    const present = new Set(state.pickups.map((p) => p.id));
    for (const [id, view] of this.pickupViews) {
      if (!present.has(id)) { this.tweens.killTweensOf(view); view.destroy(); this.pickupViews.delete(id); }
    }
    for (const pickup of state.pickups) {
      if (this.pickupViews.has(pickup.id)) continue;
      const p = this.project(pickup.x, pickup.y);
      const view = this.add.image(p.x, p.y + 6, pickup.kind === 'gold' ? 'spr-coins' : 'spr-potion').setOrigin(0.5, 1).setDepth(p.y + TILE_H / 2 - 1);
      this.tweens.add({ targets: view, y: p.y + 1, duration: 700, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
      this.pickupViews.set(pickup.id, view);
    }
  }

  private placeUnit(view: UnitView, cell: Position): void {
    const p = this.project(cell.x, cell.y);
    view.container.setPosition(p.x, p.y).setDepth(p.y + TILE_H / 2 + 2);
    if (view === this.player) this.playerLight?.setPosition(p.x, p.y - 10);
  }

  private updateVisibility(state: GameState): void {
    const visible = visibleCells(state);
    const p = state.player.position;
    for (const [k, images] of this.cellViews) {
      const [x, y] = k.split(',').map(Number);
      const seen = visible.has(k);
      const known = isDiscovered(state, { x, y }) || seen || this.wallKnown(state, x, y);
      for (const img of images) img.setVisible(known);
      const fog = this.fogViews.get(k);
      if (fog) fog.setVisible(known && !seen).setAlpha(0.6);
    }
    for (const w of this.walls) {
      const lit = visible.has(`${w.x},${w.y}`) || this.wallLit(visible, w.x, w.y);
      const inFront = w.x + w.y > p.x + p.y && w.x + w.y - (p.x + p.y) <= 3 && Math.abs((w.x - w.y) - (p.x - p.y)) <= 2;
      w.image.setAlpha(inFront ? 0.32 : lit ? 1 : 0.42);
    }
    for (const [id, view] of this.propViews) {
      const prop = state.props.find((item) => item.id === id);
      if (!prop) continue;
      const k = `${prop.x},${prop.y}`;
      const seen = visible.has(k);
      view.setVisible(isDiscovered(state, prop) || seen).setAlpha(seen ? 1 : 0.45);
    }
    if (this.stairsGlow) {
      const stairs = state.props.find((item) => item.kind === 'stairs');
      this.stairsGlow.setVisible(!!stairs && isDiscovered(state, stairs));
    }
    for (const [id, view] of this.pickupViews) {
      const pickup = state.pickups.find((item) => item.id === id);
      view.setVisible(!!pickup && visible.has(`${pickup.x},${pickup.y}`));
    }
    for (const t of this.torchViews) {
      const known = this.wallKnown(state, t.x, t.y);
      t.torch.setVisible(known);
      t.glow.setVisible(known);
    }
    for (const [id, view] of this.enemyViews) {
      const enemy = state.enemies.find((e) => e.id === id);
      view.container.setVisible(!!enemy && visible.has(`${enemy.position.x},${enemy.position.y}`));
    }
  }

  private wallKnown(state: GameState, x: number, y: number): boolean {
    if (tileAt(state, x, y) !== '#') return false;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const n = { x: x + dx, y: y + dy };
      if (tileAt(state, n.x, n.y) === '.' && isDiscovered(state, n)) return true;
    }
    return false;
  }

  private wallLit(visible: Set<string>, x: number, y: number): boolean {
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (visible.has(`${x + dx},${y + dy}`)) return true;
    return false;
  }

  private updateTargetMarker(): void {
    if (!this.targetMarker) return;
    const view = this.targetId !== null ? this.enemyViews.get(this.targetId) : undefined;
    if (!view || !view.container.visible) {
      this.targetMarker.setVisible(false);
      return;
    }
    const p = this.project(view.position.x, view.position.y);
    this.targetMarker.setPosition(p.x, p.y + TILE_H / 2).setVisible(true);
  }

  // ------------------------------------------------------------ animación de eventos

  private viewOf(actor: ActorRef): UnitView | undefined {
    return actor === 'player' ? this.player : this.enemyViews.get(actor);
  }

  private async playEvent(event: GameEvent, next?: GameEvent): Promise<void> {
    switch (event.type) {
      case 'move': return this.animateMove(event);
      case 'attack': return this.animateAttack(event, next);
      case 'damage': return this.animateDamage(event);
      case 'heal':
        this.floatText(event.at, `+${event.amount}`, '#8fd47a', 16);
        this.burst(event.at, 'px-green', 6, -30);
        return;
      case 'death': return this.animateDeath(event);
      case 'open': {
        sound.play(event.kind === 'chest' ? 'chest' : 'door');
        const view = this.propViews.get(event.prop);
        if (view) view.setTexture(event.kind === 'chest' ? 'spr-chest_open' : 'door-open');
        if (event.kind === 'door' && view) view.setDepth(-44500);
        if (event.kind === 'chest') {
          this.burst(event.at, 'px-gold', 16, -24, 60);
          const p = this.project(event.at.x, event.at.y);
          const glow = this.add.image(p.x, p.y - 10, 'glow-gold').setBlendMode(Phaser.BlendModes.ADD).setDepth(p.y + 9999).setScale(0.4);
          this.tweens.add({ targets: glow, scale: 1.4, alpha: 0, duration: 600, onComplete: () => glow.destroy() });
          await this.wait(260);
        }
        return;
      }
      case 'break': {
        sound.play('break');
        const view = this.propViews.get(event.prop);
        view?.destroy();
        this.propViews.delete(event.prop);
        this.burst(event.at, 'px-wood', 14, -16, 50);
        await this.wait(90);
        return;
      }
      case 'pickup': {
        sound.play(event.kind === 'gold' ? 'coin' : 'potion');
        this.floatText(event.at, event.kind === 'gold' ? `+${event.amount} ◈` : '+1 POCIÓN', event.kind === 'gold' ? '#f0c75a' : '#ff8a8a', 13, -50);
        const pickupView = [...this.pickupViews.entries()].find(([, v]) => {
          const p = this.project(event.at.x, event.at.y);
          return Math.abs(v.x - p.x) < 2 && Math.abs(v.y - (p.y + 6)) < 12;
        });
        if (pickupView) {
          this.tweens.killTweensOf(pickupView[1]);
          this.tweens.add({ targets: pickupView[1], y: pickupView[1].y - 30, alpha: 0, duration: 300 });
        }
        return;
      }
      case 'stun': {
        sound.play('note');
        const view = this.enemyViews.get(event.target);
        if (view) this.setStun(view, true);
        this.floatText(event.at, 'ATURDIDO', '#f0c75a', 11, -84);
        return;
      }
      case 'spawn': {
        sound.play('magic');
        this.burst(event.at, 'px-bone', 14, -20, 40);
        return;
      }
      case 'levelup': {
        sound.play('levelup');
        const at = this.player!.position;
        const p = this.project(at.x, at.y);
        const ring = this.add.image(p.x, p.y - 20, 'glow-gold').setBlendMode(Phaser.BlendModes.ADD).setDepth(p.y + 9999).setScale(0.3);
        this.tweens.add({ targets: ring, scale: 2.2, alpha: 0, duration: 800, onComplete: () => ring.destroy() });
        this.burst(at, 'px-gold', 24, -40, 70);
        this.floatText(at, `¡NIVEL ${event.level}!`, '#ffe08a', 18, -92, 1300);
        await this.wait(220);
        return;
      }
      case 'laststand': {
        sound.play('levelup');
        this.cameras.main.flash(300, 255, 220, 140);
        this.floatText(event.at, 'ÚLTIMO ALIENTO', '#ffe08a', 16, -96, 1400);
        await this.wait(250);
        return;
      }
      case 'bump': {
        sound.play('click');
        if (!this.player) return;
        const from = this.project(this.player.position.x, this.player.position.y);
        const to = this.project(event.at.x, event.at.y);
        await this.tween({ targets: this.player.container, x: from.x + (to.x - from.x) * 0.12, y: from.y + (to.y - from.y) * 0.12, duration: 60, yoyo: true });
        return;
      }
      case 'shop': return;
      case 'telegraph': {
        sound.play('warn');
        for (const t of event.tiles) this.addHazardMarker(t, event.kind);
        const src = this.enemyViews.get(event.source);
        if (src) {
          await this.tween({ targets: src.container, scaleX: 1.12, scaleY: 0.9, duration: 90, yoyo: true });
        }
        await this.wait(120);
        return;
      }
      case 'hazard': {
        sound.play('explosion');
        this.clearHazardMarkers(event.tiles, event.kind);
        const color = event.kind === 'blast' ? 'px-green' : event.kind === 'wail' ? 'px-purple' : event.kind === 'bones' ? 'px-bone' : 'px-gold';
        for (const t of event.tiles) {
          const p = this.project(t.x, t.y);
          const flash = this.add.image(p.x, p.y + TILE_H / 2, `hz-${event.kind}`).setOrigin(0.5, 1).setDepth(800000 - 2).setBlendMode(Phaser.BlendModes.ADD);
          this.tweens.add({ targets: flash, alpha: 0, scale: 1.3, duration: 380, onComplete: () => flash.destroy() });
          this.burst(t, color, 5, -10, 30);
        }
        this.cameras.main.shake(220, 0.01);
        await this.wait(160);
        return;
      }
      case 'phase': {
        sound.play('roar');
        this.cameras.main.flash(350, 200, 40, 30);
        this.cameras.main.shake(600, 0.014);
        this.floatText(event.at, '¡FURIA!', '#ff6a4a', 22, -110, 1400);
        const view = this.enemyViews.get(event.target);
        if (view) {
          view.aura?.setTexture('glow-red').setScale(1.8);
          await this.tween({ targets: view.container, scaleX: 1.15, scaleY: 1.15, duration: 200, yoyo: true, repeat: 1 });
        }
        return;
      }
      case 'teleport': {
        sound.play('teleport');
        const view = this.enemyViews.get(event.actor);
        if (!view) return;
        this.burst(event.from, 'px-purple', 14, -30, 40);
        await this.tween({ targets: view.container, alpha: 0, duration: 200 });
        const to = this.project(event.to.x, event.to.y);
        view.position = { ...event.to };
        view.container.setPosition(to.x, to.y).setDepth(to.y + TILE_H / 2 + 2).setVisible(true);
        this.burst(event.to, 'px-purple', 14, -30, 40);
        await this.tween({ targets: view.container, alpha: 1, duration: 220 });
        return;
      }
      case 'enemyheal': {
        sound.play('heal');
        const view = this.enemyViews.get(event.target);
        if (view) {
          view.hp = Math.min(view.maxHp, view.hp + event.amount);
          this.drawBar(view, this.state?.enemies.find((e) => e.id === event.target));
        }
        this.floatText(event.at, `+${event.amount}`, '#8fe060', 15);
        this.burst(event.at, 'px-green', 8, -34, 26);
        await this.wait(120);
        return;
      }
      case 'bosswake': {
        sound.play('boss');
        this.cameras.main.shake(700, 0.008);
        const view = this.enemyViews.get(event.target);
        if (view) await this.tween({ targets: view.container, scaleX: 1.1, scaleY: 1.1, duration: 260, yoyo: true });
        return;
      }
    }
  }

  private async animateMove(event: Extract<GameEvent, { type: 'move' }>): Promise<void> {
    const view = this.viewOf(event.actor);
    if (!view) return;
    const to = this.project(event.to.x, event.to.y);
    view.position = { ...event.to };
    const isPlayer = event.actor === 'player';
    if (isPlayer) {
      sound.play('step');
      this.dust(event.from);
      if (this.state) this.updateVisibility({ ...this.state, player: { ...this.state.player, position: event.to } });
      this.tweens.add({ targets: this.playerLight, x: to.x, y: to.y - 10, duration: 120 });
    } else if (this.state) {
      const visible = visibleCells({ ...this.state, player: { ...this.state.player, position: this.player?.position ?? this.state.player.position } });
      const seen = visible.has(`${event.to.x},${event.to.y}`) || visible.has(`${event.from.x},${event.from.y}`);
      view.container.setVisible(seen);
      if (!seen) {
        view.container.setPosition(to.x, to.y).setDepth(to.y + TILE_H / 2 + 2);
        return;
      }
    }
    view.container.setDepth(Math.max(view.container.depth, to.y + TILE_H / 2 + 2));
    const hop = this.tween({ targets: view.sprite, y: 0, duration: 60, yoyo: true, ease: 'Quad.easeOut' });
    await Promise.all([
      this.tween({ targets: view.container, x: to.x, y: to.y, duration: isPlayer ? 120 : 110, ease: 'Sine.easeInOut' }),
      hop
    ]);
    view.sprite.y = 6;
    view.container.setDepth(to.y + TILE_H / 2 + 2);
    if (event.actor === this.targetId) this.updateTargetMarker();
  }

  private async animateAttack(event: Extract<GameEvent, { type: 'attack' }>, next?: GameEvent): Promise<void> {
    const attacker = this.viewOf(event.actor);
    if (!attacker) return;
    const from = this.project(event.from.x, event.from.y);
    const to = this.project(event.to.x, event.to.y);
    const isPlayer = event.actor === 'player';
    const crit = next?.type === 'damage' && next.crit;

    if (event.style === 'melee') {
      if (event.ability) {
        // Carga previa: el héroe se agacha antes del golpe fuerte.
        await this.tween({ targets: attacker.container, x: from.x - (to.x - from.x) * 0.1, y: from.y - (to.y - from.y) * 0.1, duration: 110, ease: 'Quad.easeOut' });
      }
      await this.tween({ targets: attacker.container, x: from.x + (to.x - from.x) * 0.38, y: from.y + (to.y - from.y) * 0.38 - 4, duration: 70, ease: 'Quad.easeIn' });
      if (isPlayer || attacker.container.visible) {
        const slash = this.add.image(to.x, to.y - 28, 'slash').setDepth(to.y + 99999).setScale(event.ability || crit ? 1.5 : 1.1)
          .setFlipX(to.x < from.x).setAngle(Phaser.Math.Between(-15, 15));
        this.tweens.add({ targets: slash, alpha: 0, scale: slash.scale * 1.3, duration: 180, onComplete: () => slash.destroy() });
      }
      this.tweens.add({ targets: attacker.container, x: from.x, y: from.y, duration: 120, ease: 'Quad.easeOut' });
      return;
    }

    // Ataque a distancia
    const playerClass = this.state?.player.class as PlayerClass | undefined;
    const enemyKind = isPlayer ? undefined : this.enemyKind(event.actor);
    const texture = isPlayer ? (playerClass === 'bardo' ? 'note' : 'bolt-arcane') : PROJECTILE[enemyKind!] ?? 'bolt-ghost';
    sound.play(isPlayer ? (playerClass === 'bardo' ? 'note' : 'magic') : texture === 'arrow' ? 'arrow' : 'magic');
    await this.tween({ targets: attacker.container, y: from.y - 6, duration: 70, yoyo: true });
    const bolt = this.add.image(from.x, from.y - 34, texture).setDepth(Math.max(from.y, to.y) + 99999).setScale(event.ability ? 1.6 : 1.1);
    const glowKey = isPlayer ? (playerClass !== 'bardo' ? 'glow-cold' : 'glow-gold') : texture === 'bolt-necro' ? 'glow-green' : texture === 'bolt-ghost' ? 'glow-purple' : 'glow-red';
    const glow = this.add.image(from.x, from.y - 34, glowKey)
      .setBlendMode(Phaser.BlendModes.ADD).setScale(event.ability ? 0.6 : 0.35).setDepth(bolt.depth - 1);
    const trail = this.time.addEvent({
      delay: 25, repeat: 8, callback: () => {
        const p = this.add.image(bolt.x, bolt.y, isPlayer ? (playerClass === 'bardo' ? 'px-gold' : 'px-cyan') : 'px-purple').setDepth(bolt.depth - 2);
        this.tweens.add({ targets: p, alpha: 0, y: p.y + 6, duration: 220, onComplete: () => p.destroy() });
      }
    });
    const distance = Phaser.Math.Distance.Between(from.x, from.y, to.x, to.y);
    if (texture === 'arrow') bolt.setRotation(Math.atan2(to.y - from.y, to.x - from.x)).setScale(1);
    await this.tween({ targets: [bolt, glow], x: to.x, y: to.y - 30, duration: Math.min(260, 90 + distance * 0.5), ease: texture === 'arrow' ? 'Linear' : 'Quad.easeIn', angle: texture === 'note' ? 360 : bolt.angle });
    trail.remove();
    bolt.destroy();
    this.tweens.add({ targets: glow, scale: event.ability ? 1.6 : 0.9, alpha: 0, duration: 200, onComplete: () => glow.destroy() });
    if (event.ability && playerClass === 'mago') {
      this.burst(event.to, 'px-cyan', 22, -28, 80);
      this.cameras.main.shake(120, 0.006);
    }
  }

  private async animateDamage(event: Extract<GameEvent, { type: 'damage' }>): Promise<void> {
    const view = this.viewOf(event.target);
    const isPlayer = event.target === 'player';
    if (event.dodged) {
      sound.play('dodge');
      this.floatText(event.at, isPlayer ? 'ESQUIVA' : 'FALLO', isPlayer ? '#a9dcee' : '#c9c2b0', 13);
      if (view) {
        const x = view.container.x;
        await this.tween({ targets: view.container, x: x + 12, duration: 70, yoyo: true });
      }
      return;
    }
    if (view) {
      view.hp = Math.max(0, view.hp - event.amount);
      const enemy = this.state?.enemies.find((e) => e.id === event.target);
      this.drawBar(view, enemy);
      view.flash.setAlpha(1);
      this.tweens.add({ targets: view.flash, alpha: 0, duration: 160, delay: 50 });
      const origin = this.project(view.position.x, view.position.y);
      const push = isPlayer ? -5 : 5;
      this.tweens.add({ targets: view.container, x: origin.x + push, duration: 50, yoyo: true, onComplete: () => view.container.setX(origin.x) });
    }
    if (isPlayer) vibrate(event.crit ? [40, 30, 60] : 35);
    if (event.blocked) {
      sound.play('block');
      this.floatText(event.at, `BLOQUEO -${event.amount}`, '#cfd8dc', 13);
    } else {
      sound.play(event.crit ? 'crit' : isPlayer ? 'hurt' : 'hit');
      const color = isPlayer ? '#ff6b5b' : event.crit ? '#ffd24a' : '#ffffff';
      this.floatText(event.at, event.crit ? `¡${event.amount}!` : `${event.amount}`, color, event.crit ? 22 : 16);
    }
    const bony = ['esqueleto', 'arquero', 'guardian', 'rey', 'gargola'].includes(this.enemyKind(event.target) ?? '');
    this.burst(event.at, isPlayer ? 'px-red' : bony ? 'px-bone' : 'px-red', event.crit ? 12 : 6, -30);
    if (event.crit) {
      this.cameras.main.shake(140, 0.008);
      await this.wait(70); // pausa de impacto
    } else if (isPlayer) {
      this.cameras.main.shake(90, 0.004);
    }
    await this.wait(isPlayer ? 90 : 60);
  }

  private enemyKind(target: ActorRef): EnemyKind | undefined {
    return target === 'player' ? undefined : this.state?.enemies.find((e) => e.id === target)?.kind;
  }

  private async animateDeath(event: Extract<GameEvent, { type: 'death' }>): Promise<void> {
    const view = this.enemyViews.get(event.target);
    sound.play(event.boss ? 'boss' : 'death');
    if (!view) return;
    this.enemyViews.delete(event.target);
    view.bar?.clear();
    view.flash.setAlpha(1);
    this.burst(event.at, 'px-bone', event.boss ? 40 : 14, -26, event.boss ? 110 : 50);
    if (event.boss) {
      this.cameras.main.shake(500, 0.012);
      this.cameras.main.flash(400, 255, 240, 200);
    }
    await this.tween({ targets: view.container, alpha: 0, y: view.container.y + 8, scaleX: 1.25, scaleY: 0.2, duration: event.boss ? 700 : 260, ease: 'Quad.easeIn' });
    view.container.destroy();
    if (this.targetId === event.target) this.setTarget(null);
  }

  // ------------------------------------------------------------ efectos

  private floatText(at: Position, text: string, color: string, size: number, offsetY = -62, duration = 800): void {
    const p = this.project(at.x, at.y);
    const label = this.add.text(p.x + Phaser.Math.Between(-6, 6), p.y + offsetY, text, {
      fontFamily: TEXT_FONT, fontSize: `${size}px`, fontStyle: 'bold', color, stroke: '#120e14', strokeThickness: 4
    }).setOrigin(0.5).setDepth(800000).setScale(0.6);
    this.tweens.add({ targets: label, scale: 1, duration: 120, ease: 'Back.easeOut' });
    this.tweens.add({ targets: label, y: label.y - 28, alpha: 0, duration, delay: 200, ease: 'Quad.easeIn', onComplete: () => label.destroy() });
  }

  private burst(at: Position, texture: string, count: number, offsetY = -24, spread = 40): void {
    const p = this.project(at.x, at.y);
    for (let i = 0; i < count; i++) {
      const particle = this.add.image(p.x, p.y + offsetY, texture).setDepth(800000 - 1);
      const angle = Math.random() * Math.PI * 2;
      const distance = spread * (0.4 + Math.random() * 0.6);
      this.tweens.add({ targets: particle, x: p.x + Math.cos(angle) * distance, duration: 420 + Math.random() * 200, ease: 'Quad.easeOut' });
      this.tweens.add({
        targets: particle,
        y: { value: p.y + offsetY + Math.sin(angle) * distance * 0.5 + 26, ease: 'Quad.easeIn' },
        alpha: { value: 0, ease: 'Quad.easeIn' },
        duration: 480 + Math.random() * 220,
        onComplete: () => particle.destroy()
      });
    }
  }

  private dust(at: Position): void {
    const p = this.project(at.x, at.y);
    for (let i = 0; i < 4; i++) {
      const puff = this.add.image(p.x + Phaser.Math.Between(-10, 10), p.y + 4, 'px-dust').setDepth(p.y + 1).setAlpha(0.7);
      this.tweens.add({ targets: puff, y: puff.y - 8, alpha: 0, duration: 300 + Math.random() * 150, onComplete: () => puff.destroy() });
    }
  }

  private tween(config: Phaser.Types.Tweens.TweenBuilderConfig): Promise<void> {
    return new Promise((resolve) => {
      this.tweens.add({ ...config, onComplete: () => resolve() });
    });
  }

  private wait(ms: number): Promise<void> {
    return new Promise((resolve) => this.time.delayedCall(ms, () => resolve()));
  }

  // ------------------------------------------------------------ proyección

  private project(x: number, y: number): Position {
    return { x: (x - y) * (TILE_W / 2), y: (x + y) * (TILE_H / 2) + TILE_H / 2 };
  }

  private pointerToCell(wx: number, wy: number): Position | null {
    if (!this.state) return null;
    const dx = wx / (TILE_W / 2);
    const dy = (wy - TILE_H / 2) / (TILE_H / 2);
    const x = Math.round((dx + dy) / 2);
    const y = Math.round((dy - dx) / 2);
    if (x < 0 || y < 0 || x >= this.state.width || y >= this.state.height) return null;
    return { x, y };
  }
}

function cellHash(x: number, y: number, seed: number): number {
  let h = (x * 73856093) ^ (y * 19349663) ^ (seed * 83492791);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Vibración corta en móviles que la admiten (Android); en el resto no hace nada. */
function vibrate(pattern: number | number[]): void {
  try { navigator.vibrate?.(pattern); } catch { /* sin vibración */ }
}
