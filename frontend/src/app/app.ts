import { UpperCasePipe } from '@angular/common';
import { AfterViewInit, Component, computed, effect, ElementRef, HostListener, inject, NgZone, OnDestroy, OnInit, signal, ViewChild } from '@angular/core';
import { AccountService, chooseSave } from './account';
import type { CloudSave } from './cloud';
import { GOOGLE_CLIENT_ID } from './firebase-config';
import { renderGoogleButton } from './google-identity';
import type Phaser from 'phaser';
import {
  attack,
  BOSS_EVERY,
  buyOffer,
  canTarget,
  choosePerk,
  CLASS_INFO,
  closeShop,
  createGame,
  defaultTarget,
  descend,
  describeItem,
  discardLoot,
  drinkPotion,
  ENEMY_INFO,
  Enemy,
  equipItem,
  equippedIn,
  Equipment,
  EquipmentSlot,
  GameState,
  interact,
  isBoss,
  isEquipmentUpgrade,
  isVisible,
  itemPower,
  manhattan,
  onStairs,
  OutfitId,
  PerkId,
  PERKS,
  PlayerClass,
  runScore,
  TraitId,
  TurnResult,
  useAbility,
  waitTurn,
  xpToNext
} from './game-rules';
import {
  clearSavedGame,
  GUEST_PROFILE,
  loadRecord,
  loadSavedGame,
  mergeRecords,
  migrateLegacyStorage,
  readLocalFlag,
  readSessionFlag,
  RunRecord,
  saveGame,
  saveRecord,
  StoredGame,
  TabGuard,
  writeLocalFlag,
  writeSessionFlag
} from './game-storage';

const MOBILE_QUERY = '(max-width: 760px), (pointer: coarse) and (max-width: 1100px)';

function isMobileViewport(): boolean {
  try { return window.matchMedia(MOBILE_QUERY).matches; } catch { return false; }
}
import type { IsometricScene } from './isometric-scene';
import { CLASS_SPRITE, OUTFIT_PALETTES, renderHero, renderSprite } from './pixel-art';
import { sound } from './sound';

const REGIONS = ['Criptas de Aldren', 'Osario hundido', 'Catedral ahogada', 'Abismo del sol negro'];
const SLOT_LABEL: Record<EquipmentSlot, string> = { weapon: 'ARMA', armor: 'ARMADURA', charm: 'AMULETO' };
const ENEMY_SPRITE_NAME = {
  rata: 'rat', murcielago: 'bat', esqueleto: 'skeleton', espectro: 'wraith', necrofago: 'ghoul',
  arquero: 'archer', hinchado: 'bloated', acolito: 'acolyte', caido: 'fallen', gargola: 'gargoyle',
  nigromante: 'necromancer', sombra: 'shade', guardian: 'guardian', reina: 'queen', rey: 'king'
} as const;
const REGION_TRANSPOSE = [0, -2, -4, -5];
const QUOTES = [
  '«La piedra recuerda cada nombre que la sangre olvida.»',
  '«Ninguna vigilia termina: solo cambia de guardián.»',
  '«Baja. Siempre baja. La luz está en el fondo.»',
  '«Los huesos no mienten; solo esperan.»'
];

@Component({
  selector: 'app-root',
  imports: [UpperCasePipe],
  templateUrl: './game.html',
  styleUrl: './app.scss'
})
export class App implements OnInit, AfterViewInit, OnDestroy {
  @ViewChild('gameViewport') private gameViewport?: ElementRef<HTMLDivElement>;

  protected readonly classInfo = CLASS_INFO;
  protected readonly perkInfo = PERKS;
  protected readonly slotLabel = SLOT_LABEL;
  protected readonly slots: EquipmentSlot[] = ['weapon', 'armor', 'charm'];
  protected readonly classes: PlayerClass[] = ['caballero', 'mago', 'bardo'];
  protected readonly outfits = [
    { id: 'acero' as const, name: 'Acero' },
    { id: 'musgo' as const, name: 'Musgo' },
    { id: 'granate' as const, name: 'Granate' }
  ];
  protected readonly traits = [
    { id: 'cicatriz' as const, name: 'Cicatriz' },
    { id: 'trenza' as const, name: 'Trenza' },
    { id: 'diadema' as const, name: 'Diadema' }
  ];
  protected readonly quote = QUOTES[Math.floor(Math.random() * QUOTES.length)];

  protected readonly selectedClass = signal<PlayerClass>('caballero');
  protected readonly selectedOutfit = signal<OutfitId>('acero');
  protected readonly selectedTrait = signal<TraitId>('cicatriz');
  protected readonly heroName = signal('Aldren');
  protected readonly gameState = signal<GameState | null>(null);
  protected readonly busy = signal(false);
  protected readonly targetId = signal<number | null>(null);
  protected readonly banner = signal<{ title: string; subtitle: string; danger: boolean } | null>(null);
  protected readonly account = inject(AccountService);
  protected readonly record = signal<RunRecord>(loadRecord(GUEST_PROFILE));
  protected readonly showSignIn = signal(false);
  protected readonly showAccount = signal(false);
  protected readonly rememberMe = signal(true);
  protected readonly connecting = signal(false);
  protected readonly saveConflict = signal<{ local: StoredGame; cloud: CloudSave } | null>(null);
  protected readonly otherTab = signal(false);
  protected readonly tabPaused = signal(false);
  protected readonly toast = signal<string | null>(null);
  /** Interfaz táctil: pantallas estrechas o táctiles de tamaño móvil/tableta. */
  protected readonly mobile = signal(isMobileViewport());
  /** Estado del botón oficial de Google: si no carga, se ofrece la ventana emergente de Firebase. */
  protected readonly gisState = signal<'off' | 'loading' | 'ready' | 'failed'>(GOOGLE_CLIENT_ID ? 'loading' : 'off');
  protected readonly drawer = signal<'hero' | 'log' | 'menu' | null>(null);
  protected readonly swipeHint = signal(readLocalFlag('umbra.swipe.seen') !== '1');
  protected readonly userInitial = computed(() => (this.account.user()?.name ?? '?').trim().charAt(0).toUpperCase());
  protected readonly newRecord = signal(false);
  protected readonly muted = signal(sound.muted);
  protected readonly musicOn = signal(sound.musicOn);
  protected readonly showHelp = signal(false);
  protected readonly confirmAbandon = signal(false);

  protected readonly player = computed(() => this.gameState()?.player ?? null);
  protected readonly floor = computed(() => this.gameState()?.floor ?? 1);
  protected readonly region = computed(() => REGIONS[Math.min(REGIONS.length - 1, Math.floor((this.floor() - 1) / BOSS_EVERY))]);
  protected readonly regionIndex = computed(() => ['I', 'II', 'III', 'IV'][Math.min(3, Math.floor((this.floor() - 1) / BOSS_EVERY))]);
  protected readonly isBossFloor = computed(() => this.floor() % BOSS_EVERY === 0);
  protected readonly xpNeeded = computed(() => xpToNext(this.player()?.level ?? 1));
  protected readonly xpPercent = computed(() => this.percent(this.player()?.xp ?? 0, this.xpNeeded()));
  protected readonly playerHealth = computed(() => this.percent(this.player()?.hp ?? 0, this.player()?.maxHp ?? 1));
  protected readonly lowHealth = computed(() => this.playerHealth() <= 30 && !!this.player());
  protected readonly manaPips = computed(() => Array.from({ length: this.player()?.maxMana ?? 0 }, (_, index) => index + 1));
  protected readonly abilityCost = computed(() => CLASS_INFO[this.player()?.class ?? 'caballero'].abilityCost);
  protected readonly status = computed(() => this.gameState()?.status ?? 'active');
  protected readonly gameLog = computed(() => [...(this.gameState()?.log ?? [])].reverse());
  protected readonly onStairs = computed(() => { const s = this.gameState(); return !!s && onStairs(s); });
  protected readonly perkChoices = computed(() => (this.busy() ? null : this.gameState()?.perkChoices ?? null));
  protected readonly pendingLoot = computed(() => (this.busy() || this.perkChoices() ? null : this.gameState()?.loot ?? null));
  protected readonly shopOpen = computed(() => !this.busy() && !!this.gameState()?.shopOpen);
  protected readonly visibleEnemies = computed(() => {
    const s = this.gameState();
    if (!s) return [];
    return s.enemies.filter((e) => isVisible(s, e.position))
      .sort((a, b) => manhattan(a.position, s.player.position) - manhattan(b.position, s.player.position));
  });
  protected readonly focusEnemy = computed<Enemy | null>(() => {
    const s = this.gameState();
    if (!s) return null;
    const chosen = this.visibleEnemies().find((e) => e.id === this.targetId());
    return chosen ?? defaultTarget(s, this.targetId()) ?? this.visibleEnemies()[0] ?? null;
  });
  protected readonly focusInRange = computed(() => {
    const s = this.gameState();
    const e = this.focusEnemy();
    return !!s && !!e && canTarget(s, e);
  });
  protected readonly enemyHealth = computed(() => this.percent(this.focusEnemy()?.hp ?? 0, this.focusEnemy()?.maxHp ?? 1));
  protected readonly canAttack = computed(() => {
    const s = this.gameState();
    return !!s && !this.busy() && s.status === 'active' && !!defaultTarget(s, this.targetId());
  });
  protected readonly score = computed(() => { const s = this.gameState(); return s ? runScore(s) : 0; });
  protected readonly heroSprite = computed(() => {
    const p = this.player();
    return p ? this.spriteUrl(`hero-${p.class}-${p.outfit}-${p.trait}`, () => renderHero(p.class, p.outfit, p.trait, 4)) : '';
  });
  protected readonly previewSprite = computed(() => {
    const cls = this.selectedClass(), outfit = this.selectedOutfit(), trait = this.selectedTrait();
    return this.spriteUrl(`hero-${cls}-${outfit}-${trait}`, () => renderHero(cls, outfit, trait, 4));
  });
  protected readonly focusSprite = computed(() => {
    const e = this.focusEnemy();
    return e ? this.spriteUrl(`enemy-${e.kind}`, () => renderSprite(ENEMY_SPRITE_NAME[e.kind], { scale: 3 })) : '';
  });
  protected readonly activeBoss = computed<Enemy | null>(() => this.gameState()?.enemies.find((e) => isBoss(e) && e.awake) ?? null);
  protected readonly bossHealth = computed(() => this.percent(this.activeBoss()?.hp ?? 0, this.activeBoss()?.maxHp ?? 1));
  protected readonly bossTitle = computed(() => { const b = this.activeBoss(); return b ? ENEMY_INFO[b.kind].title ?? '' : ''; });
  protected readonly hazardWarning = computed(() => {
    const s = this.gameState();
    return !!s && (s.hazards ?? []).some((h) => h.x === s.player.position.x && h.y === s.player.position.y);
  });
  private readonly desiredMusic = computed(() => {
    const s = this.gameState();
    if (!s || s.status === 'defeat') return null;
    if (this.activeBoss()) return 'boss:0';
    return `explore:${REGION_TRANSPOSE[Math.min(3, Math.floor((s.floor - 1) / BOSS_EVERY))]}`;
  });
  private audioUnlocked = false;
  protected readonly merchantSprite = computed(() => this.shopOpen() ? this.spriteUrl('merchant', () => renderSprite('merchant', { scale: 4 })) : '');

  private game?: Phaser.Game;
  private tabGuard?: TabGuard;
  private lastSavedAt = 0;
  private toastTimer?: ReturnType<typeof setTimeout>;
  private walkTarget: { x: number; y: number } | null = null;
  private bannerTimer?: ReturnType<typeof setTimeout>;
  private spriteCache = new Map<string, string>();

  constructor(private readonly zone: NgZone) {
    // La música sigue a la partida: tema de exploración por región y tema de jefe en combate.
    effect(() => {
      const wanted = this.desiredMusic();
      const on = this.musicOn();
      if (!this.audioUnlocked) return;
      if (!wanted || !on) { sound.stopMusic(); return; }
      const [track, transpose] = wanted.split(':');
      sound.playMusic(track as 'explore' | 'boss', Number(transpose));
    });
  }

  /**
   * Los navegadores solo dejan sonar audio tras una interacción del usuario. En iOS solo
   * cuentan touchend, click y keydown, y el audio puede volver a pararse al cambiar de app,
   * así que se reintenta en cada gesto hasta que suena.
   */
  @HostListener('window:touchend')
  @HostListener('window:click')
  @HostListener('window:keydown')
  protected unlockAudio(): void {
    if (this.audioUnlocked && sound.ready) return;
    sound.unlock();
    this.audioUnlocked = true;
    const wanted = this.desiredMusic();
    if (wanted && this.musicOn()) {
      const [track, transpose] = wanted.split(':');
      sound.playMusic(track as 'explore' | 'boss', Number(transpose));
    }
  }

  /** Al volver a la pestaña, iOS deja el audio «interrumpido»: se intenta reanudar. */
  @HostListener('document:visibilitychange')
  protected resumeAudio(): void {
    if (document.visibilityState === 'visible' && this.audioUnlocked) sound.unlock();
  }

  ngOnInit(): void {
    migrateLegacyStorage();
    this.tabGuard = new TabGuard(
      () => this.account.profile(),
      () => this.zone.run(() => this.otherTab.set(true)),
      () => this.zone.run(() => this.pauseThisTab())
    );
    void this.startSession();
  }

  /** Carga la partida del perfil correcto: si había sesión de Google, primero la recupera. */
  private async startSession(): Promise<void> {
    if (this.account.hadSession()) this.connecting.set(true);
    const user = await this.account.restore(() => this.zone.run(() => this.afterSignedOut('La sesión se ha cerrado en otra pestaña.')));
    const profile = this.account.profile();
    const local = loadSavedGame(profile);
    this.record.set(loadRecord(profile));
    if (local) this.applyLoaded(local.state, local.savedAt, false);
    this.tabGuard?.announce();
    if (user) await this.reconcileWithCloud(local);
    this.connecting.set(false);
  }

  ngAfterViewInit(): void {
    void this.initializeGame();
  }

  ngOnDestroy(): void {
    clearTimeout(this.bannerTimer);
    clearTimeout(this.toastTimer);
    this.tabGuard?.close();
    this.game?.destroy(true);
  }

  private async initializeGame(): Promise<void> {
    if (!this.gameViewport) return;
    const [{ default: Phaser }, { IsometricScene }] = await Promise.all([import('phaser'), import('./isometric-scene')]);
    const size = this.viewSize();
    this.game = new Phaser.Game({
      type: Phaser.CANVAS,
      // El sonido lo gestiona sound.ts; un segundo contexto de audio de Phaser da problemas en iOS.
      audio: { noAudio: true },
      parent: this.gameViewport.nativeElement,
      width: size.w,
      height: size.h,
      backgroundColor: '#090c0a',
      pixelArt: true,
      antialias: false,
      scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
      input: { activePointers: 1 },
      scene: [new IsometricScene({
        onCell: (x, y) => this.zone.run(() => this.clickCell(x, y)),
        onSwipe: (dx, dy) => this.zone.run(() => this.swipe(dx, dy))
      })]
    });
    this.game.events.once(Phaser.Core.Events.READY, () => this.scene()?.sync(this.gameState() ?? undefined));
  }

  /**
   * Tamaño lógico del tablero. En ordenador es apaisado; en el móvil se ajusta a la forma
   * de la pantalla para aprovechar el alto, con unas 5 casillas de ancho en vertical.
   */
  private viewSize(): { w: number; h: number } {
    if (!this.mobile() || !this.gameViewport) return { w: 800, h: 520 };
    const el = this.gameViewport.nativeElement;
    const cw = el.clientWidth || window.innerWidth;
    const ch = el.clientHeight || window.innerHeight;
    const w = cw > ch ? 760 : 520;
    return { w, h: Math.round(Math.min(1300, Math.max(360, (w * ch) / cw))) };
  }

  @HostListener('window:resize')
  @HostListener('window:orientationchange')
  protected onResize(): void {
    const mobile = isMobileViewport();
    if (mobile !== this.mobile()) {
      this.mobile.set(mobile);
      if (!mobile) this.drawer.set(null);
    }
    // Espera a que el navegador recoloque la interfaz antes de medir el hueco del tablero.
    requestAnimationFrame(() => {
      const { w, h } = this.viewSize();
      if (this.game && (this.game.scale.width !== w || this.game.scale.height !== h)) this.game.scale.setGameSize(w, h);
      this.game?.scale.refresh();
    });
  }

  // ------------------------------------------------------------ táctil

  private swipe(dx: number, dy: number): void {
    if (this.tabPaused() || this.saveConflict() || this.showSignIn() || this.showAccount() || this.drawer()) return;
    if (this.swipeHint()) {
      this.swipeHint.set(false);
      writeLocalFlag('umbra.swipe.seen', '1');
    }
    this.walkTarget = null;
    void this.runTurn((state) => interact(state, { x: state.player.position.x + dx, y: state.player.position.y + dy }, this.targetId()));
  }

  protected openDrawer(tab: 'hero' | 'log' | 'menu'): void {
    sound.play('click');
    this.drawer.set(this.drawer() === tab ? null : tab);
  }

  // ------------------------------------------------------------ teclado

  @HostListener('window:keydown', ['$event'])
  protected onKey(event: KeyboardEvent): void {
    this.unlockAudio();
    const target = event.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
      if (event.key === 'Enter' && !this.player()) this.beginJourney();
      return;
    }
    const key = event.key.toLowerCase();
    const s = this.gameState();
    if (!s || this.tabPaused() || this.saveConflict() || this.showSignIn() || this.showAccount()) return;
    if (s.status === 'defeat') {
      if (key === 'enter' || key === 'r') this.retrySameClass();
      return;
    }
    if (this.perkChoices()) {
      const index = ['1', '2', '3'].indexOf(key);
      if (index >= 0 && this.perkChoices()![index]) this.pickPerk(this.perkChoices()![index]);
      return;
    }
    if (this.pendingLoot()) {
      if (key === 'enter' || key === 'e') { if (this.lootIsUpgrade()) this.equipLoot(); else this.discardLoot(); }
      if (key === 'escape' || key === 'x') this.discardLoot();
      return;
    }
    if (this.shopOpen()) {
      if (key === 'escape' || key === 'enter') this.leaveShop();
      return;
    }
    const moves: Record<string, [number, number]> = {
      arrowup: [0, -1], w: [0, -1], arrowdown: [0, 1], s: [0, 1],
      arrowleft: [-1, 0], a: [-1, 0], arrowright: [1, 0], d: [1, 0]
    };
    if (moves[key]) {
      event.preventDefault();
      this.walkTarget = null;
      const [dx, dy] = moves[key];
      void this.runTurn((state) => interact(state, { x: state.player.position.x + dx, y: state.player.position.y + dy }, this.targetId()));
      return;
    }
    if (key === '1' || key === 'f') { event.preventDefault(); this.doAttack(); }
    else if (key === '2' || key === 'q') { event.preventDefault(); this.doAbility(); }
    else if (key === '3' || key === 'p') { event.preventDefault(); this.doPotion(); }
    else if (key === ' ' || key === '.') { event.preventDefault(); if (!event.repeat) this.doWait(); }
    else if (key === 'e' || key === 'enter') { event.preventDefault(); this.doDescend(); }
    else if (key === 'tab') { event.preventDefault(); this.cycleTarget(); }
    else if (key === '?' || key === 'h') this.showHelp.update((v) => !v);
  }

  // ------------------------------------------------------------ acciones

  protected chooseClass(playerClass: PlayerClass): void { sound.play('click'); this.selectedClass.set(playerClass); }
  protected chooseOutfit(outfit: OutfitId): void { sound.play('click'); this.selectedOutfit.set(outfit); }
  protected chooseTrait(trait: TraitId): void { sound.play('click'); this.selectedTrait.set(trait); }
  protected updateName(event: Event): void { this.heroName.set((event.target as HTMLInputElement).value); }
  protected outfitColor(outfit: OutfitId): string { return OUTFIT_PALETTES[outfit]['c']; }
  protected classSprite(cls: PlayerClass): string {
    return this.spriteUrl(`class-${cls}-${this.selectedOutfit()}`, () => renderSprite(CLASS_SPRITE[cls], { scale: 2, palette: OUTFIT_PALETTES[this.selectedOutfit()] }));
  }

  protected beginJourney(): void {
    this.unlockAudio();
    sound.play('descend');
    const state = createGame(this.heroName().trim() || 'Aldren', this.selectedClass(), { outfit: this.selectedOutfit(), trait: this.selectedTrait() });
    this.newRecord.set(false);
    this.targetId.set(null);
    this.setState(state);
    this.scene()?.sync(state);
    this.showBanner('Profundidad 1', REGIONS[0], false);
    // Los primeros viajes muestran la ayuda una vez por sesión del navegador.
    if (this.record().runs < 3 && !readSessionFlag('umbra.help.seen')) {
      writeSessionFlag('umbra.help.seen', '1');
      setTimeout(() => this.showHelp.set(true), 2400);
    }
  }

  protected retrySameClass(): void {
    const p = this.player();
    if (!p) return;
    this.selectedClass.set(p.class);
    this.selectedOutfit.set(p.outfit);
    this.selectedTrait.set(p.trait);
    this.heroName.set(p.name);
    this.beginJourney();
  }

  protected requestNewCharacter(): void {
    const s = this.gameState();
    if (s && s.status === 'active' && (s.floor > 1 || s.player.level > 1)) {
      this.confirmAbandon.set(true);
      return;
    }
    this.startNewCharacter();
  }

  protected startNewCharacter(): void {
    this.confirmAbandon.set(false);
    this.walkTarget = null;
    this.gameState.set(null);
    this.targetId.set(null);
    clearSavedGame(this.account.profile());
    this.scene()?.sync(undefined);
  }

  protected toggleMusic(): void {
    this.unlockAudio();
    sound.setMusic(!this.musicOn());
    this.musicOn.set(sound.musicOn);
    this.pushProfile();
  }

  protected enemyDescription(enemy: Enemy): string {
    return ENEMY_INFO[enemy.kind].description;
  }

  protected toggleMute(): void {
    sound.setMuted(!this.muted());
    this.muted.set(sound.muted);
    sound.play('click');
    this.pushProfile();
  }

  // ------------------------------------------------------------ cuenta y nube

  protected openSignIn(): void {
    this.account.preload();
    this.account.error.set(null);
    this.showSignIn.set(true);
  }

  /** Hueco del diálogo donde Google dibuja su botón oficial; se rellena cada vez que aparece. */
  @ViewChild('gisSlot') protected set gisSlot(ref: ElementRef<HTMLDivElement> | undefined) {
    if (!ref || !GOOGLE_CLIENT_ID) return;
    this.gisState.set('loading');
    renderGoogleButton(ref.nativeElement, GOOGLE_CLIENT_ID, (idToken) => this.zone.run(() => void this.confirmSignIn(idToken)))
      .then(() => this.zone.run(() => this.gisState.set('ready')))
      .catch(() => this.zone.run(() => this.gisState.set('failed')));
  }

  protected async confirmSignIn(idToken?: string): Promise<void> {
    const current = this.gameState();
    const currentSave: StoredGame | null = current ? { savedAt: this.lastSavedAt || Date.now(), state: current } : null;
    try {
      await this.account.signIn(this.rememberMe(), idToken);
    } catch {
      return; // el mensaje de error se muestra en el diálogo
    }
    this.showSignIn.set(false);
    this.connecting.set(true);
    const profile = this.account.profile();
    // Si no se está jugando, se usa la copia de esta cuenta guardada en este navegador.
    const local = currentSave ?? loadSavedGame(profile);
    this.record.set(mergeRecords(this.record(), loadRecord(profile)));
    saveRecord(this.record(), profile);
    this.tabGuard?.announce();
    await this.reconcileWithCloud(local);
    this.connecting.set(false);
    this.showToast(`Sesión iniciada como ${this.account.user()?.name}.`);
  }

  protected async signOut(): Promise<void> {
    this.showAccount.set(false);
    await this.account.signOut();
    this.afterSignedOut('Sesión cerrada. Tu partida sigue guardada en este navegador.');
  }

  protected async syncNow(): Promise<void> {
    const state = this.gameState();
    if (state) this.account.queueSave({ savedAt: this.lastSavedAt || Date.now(), state }, true);
    await this.account.flush();
    this.pushProfile();
  }

  protected resolveConflict(choice: 'local' | 'cloud'): void {
    const conflict = this.saveConflict();
    if (!conflict) return;
    this.saveConflict.set(null);
    const chosen = choice === 'local' ? conflict.local : conflict.cloud;
    this.applyLoaded(chosen.state, choice === 'local' ? Date.now() : chosen.savedAt, true);
    this.showToast(choice === 'local' ? 'Has conservado la partida de este dispositivo.' : 'Has cargado la partida de la nube.');
  }

  protected takeOverTab(): void {
    // Antes de seguir, recoge lo último que guardó la otra pestaña.
    const latest = loadSavedGame(this.account.profile());
    if (latest) this.applyLoaded(latest.state, latest.savedAt, false);
    this.record.set(loadRecord(this.account.profile()));
    this.tabPaused.set(false);
    this.otherTab.set(false);
    this.tabGuard?.takeOver();
  }

  protected describeSave(save: StoredGame | CloudSave): string {
    const s = save.state;
    const when = save.savedAt ? new Date(save.savedAt).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' }) : 'fecha desconocida';
    const status = s.status === 'defeat' ? 'caído' : `turno ${s.turn}`;
    return `${s.player.name}, ${CLASS_INFO[s.player.class].name.toLowerCase()} de nivel ${s.player.level} · profundidad ${s.floor} · ${status} · ${when}`;
  }

  protected syncLabel(): string {
    switch (this.account.syncState()) {
      case 'saving': return 'Guardando en la nube…';
      case 'pending': return 'Cambios pendientes de subir';
      case 'error': return this.account.error() ?? 'Error al guardar en la nube';
      case 'saved': {
        const at = this.account.lastSyncedAt();
        return at ? `Guardado en la nube a las ${new Date(at).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}` : 'Conectado a la nube';
      }
      default: return 'Sin conexión a la nube';
    }
  }

  @HostListener('document:visibilitychange')
  protected onVisibility(): void {
    if (document.visibilityState === 'hidden') void this.account.flush();
  }

  @HostListener('window:pagehide')
  protected onPageHide(): void {
    void this.account.flush();
  }

  private async reconcileWithCloud(local: StoredGame | null): Promise<void> {
    let cloud: CloudSave | null = null;
    try {
      const [save, profile] = await Promise.all([this.account.loadSave(), this.account.loadProfile()]);
      cloud = save;
      const merged = mergeRecords(this.record(), profile.record);
      this.record.set(merged);
      saveRecord(merged, this.account.profile());
      if (profile.settings) {
        sound.setMusic(profile.settings.music);
        sound.setMuted(!profile.settings.sfx);
        this.musicOn.set(sound.musicOn);
        this.muted.set(sound.muted);
      }
      this.pushProfile();
    } catch {
      // Sin nube de momento: se sigue en local y se reintentará al guardar.
      if (local) this.applyLoaded(local.state, local.savedAt, false);
      return;
    }
    const choice = chooseSave(local, cloud);
    if (choice === 'cloud') this.applyLoaded(cloud!.state, cloud!.savedAt, false);
    else if (choice === 'local') this.applyLoaded(local!.state, local!.savedAt, true);
    else if (choice === 'ask') this.saveConflict.set({ local: local!, cloud: cloud! });
  }

  /** Muestra una partida cargada, la guarda en el perfil actual y, si se pide, la sube. */
  private applyLoaded(state: GameState, savedAt: number, upload: boolean): void {
    this.walkTarget = null;
    this.targetId.set(null);
    this.gameState.set(state);
    const stored = saveGame(state, this.account.profile(), savedAt);
    this.lastSavedAt = stored.savedAt;
    if (upload) this.account.queueSave(stored, true);
    this.scene()?.sync(state);
  }

  private afterSignedOut(message: string): void {
    this.showAccount.set(false);
    this.saveConflict.set(null);
    this.record.set(loadRecord(GUEST_PROFILE));
    const state = this.gameState();
    if (state) this.lastSavedAt = saveGame(state, GUEST_PROFILE).savedAt;
    this.tabGuard?.announce();
    this.showToast(message);
  }

  private pushProfile(): void {
    if (!this.account.user()) return;
    void this.account.saveProfile(this.record(), { music: this.musicOn(), sfx: !this.muted() });
  }

  private pauseThisTab(): void {
    void this.account.flush();
    this.walkTarget = null;
    this.tabPaused.set(true);
  }

  private showToast(message: string): void {
    clearTimeout(this.toastTimer);
    this.toast.set(message);
    this.toastTimer = setTimeout(() => this.toast.set(null), 4000);
  }

  protected doAttack(): void { this.walkTarget = null; void this.runTurn((s) => attack(s, this.targetId())); }
  protected doAbility(): void { this.walkTarget = null; void this.runTurn((s) => useAbility(s, this.targetId())); }
  protected doPotion(): void { this.walkTarget = null; void this.runTurn((s) => drinkPotion(s)); }
  protected doWait(): void { this.walkTarget = null; void this.runTurn((s) => waitTurn(s)); }
  protected doDescend(): void { this.walkTarget = null; void this.runTurn((s) => descend(s)); }

  protected selectTarget(enemy: Enemy): void {
    this.targetId.set(enemy.id);
    this.scene()?.setTarget(enemy.id);
  }

  protected cycleTarget(): void {
    const list = this.visibleEnemies();
    if (!list.length) return;
    const index = list.findIndex((e) => e.id === this.focusEnemy()?.id);
    this.selectTarget(list[(index + 1) % list.length]);
  }

  protected pickPerk(perk: PerkId): void {
    const s = this.gameState();
    if (!s) return;
    sound.play('levelup');
    this.setState(choosePerk(s, perk));
  }

  protected lootIsUpgrade(): boolean {
    const item = this.pendingLoot();
    const p = this.player();
    return !!item && !!p && isEquipmentUpgrade(p, item);
  }

  protected equipLoot(): void {
    const s = this.gameState();
    if (!s?.loot) return;
    sound.play('chest');
    this.setState(equipItem(s, s.loot));
  }

  protected discardLoot(): void {
    const s = this.gameState();
    if (!s?.loot) return;
    sound.play('coin');
    this.setState(discardLoot(s));
  }

  protected buy(offerId: string): void {
    const s = this.gameState();
    if (!s) return;
    const next = buyOffer(s, offerId);
    if (next !== s) sound.play('coin');
    this.setState(next);
  }

  protected leaveShop(): void {
    const s = this.gameState();
    if (s) this.setState(closeShop(s));
  }

  protected equipped(slot: EquipmentSlot): Equipment | undefined {
    const p = this.player();
    return p ? equippedIn(p, slot) : undefined;
  }

  protected describe(item: Equipment | undefined): string {
    return item ? describeItem(item) : 'Vacío';
  }

  protected powerDelta(item: Equipment): number {
    return Math.round(itemPower(item) - itemPower(this.equipped(item.slot)));
  }

  protected enemyEpithet(enemy: Enemy): string {
    return (enemy.elite ? 'ÉLITE · ' : '') + ENEMY_INFO[enemy.kind].epithet;
  }

  protected percentOf(value: number): string {
    return `${Math.round(value * 100)} %`;
  }

  protected perkCount(perk: PerkId): number {
    return this.player()?.perks.filter((p) => p === perk).length ?? 0;
  }

  protected uniquePerks(): PerkId[] {
    return [...new Set(this.player()?.perks ?? [])];
  }

  private clickCell(x: number, y: number): void {
    const s = this.gameState();
    if (!s || this.busy() || this.tabPaused() || this.saveConflict()) return;
    const enemy = s.enemies.find((e) => e.position.x === x && e.position.y === y && isVisible(s, e.position));
    if (enemy) this.selectTarget(enemy);
    const distance = manhattan(s.player.position, { x, y });
    this.walkTarget = !enemy && distance > 1 ? { x, y } : null;
    void this.runTurn((state) => interact(state, { x, y }, this.targetId()));
  }

  /** Ejecuta un turno: calcula el resultado, lo anima y guarda. */
  private async runTurn(action: (state: GameState) => TurnResult): Promise<void> {
    const current = this.gameState();
    if (!current || this.busy() || current.status !== 'active' || this.tabPaused()) return;
    const result = action(current);
    const next = result.state;
    if (!result.tookTurn) {
      this.setState(next);
      if (result.events.length) await this.scene()?.play(result.events, next);
      if (next.shopOpen && !current.shopOpen) sound.play('coin');
      this.walkTarget = null;
      return;
    }

    const scene = this.scene();
    const floorChanged = next.floor !== current.floor;
    this.busy.set(true);
    if (floorChanged) {
      sound.play('descend');
      this.setState(next);
      this.targetId.set(null);
      if (scene) {
        scene.cameras.main.fadeOut(260, 0, 0, 0);
        await new Promise((r) => setTimeout(r, 280));
        scene.sync(next);
        scene.cameras.main.fadeIn(420, 0, 0, 0);
      }
      const boss = next.floor % BOSS_EVERY === 0;
      this.showBanner(`Profundidad ${next.floor}`, boss ? '¡Guarida del Guardián hueco!' : REGIONS[Math.min(3, Math.floor((next.floor - 1) / BOSS_EVERY))], boss);
      if (boss) setTimeout(() => sound.play('boss'), 300);
      this.busy.set(false);
      return;
    }

    this.gameState.set(next); // la interfaz se actualiza mientras se anima el tablero
    const wake = result.events.find((e) => e.type === 'bosswake');
    if (wake && wake.type === 'bosswake') this.showBanner(wake.name, wake.title, true);
    await scene?.play(result.events, next);
    const bossDeath = result.events.find((e) => e.type === 'death' && e.boss);
    if (bossDeath) {
      sound.play('victory');
      this.showBanner('Jefe derrotado', 'La escalera se ha abierto', false);
    }
    if (!scene) this.scene()?.sync(next);
    this.setState(next);
    this.busy.set(false);
    if (this.targetId() !== null && !next.enemies.some((e) => e.id === this.targetId())) this.targetId.set(null);
    this.scene()?.setTarget(this.focusEnemy()?.id ?? null);

    if (next.status === 'defeat') {
      this.walkTarget = null;
      sound.stopMusic();
      this.finishRun(next);
      return;
    }
    this.continueWalk(next, result);
  }

  private continueWalk(state: GameState, result: TurnResult): void {
    const goal = this.walkTarget;
    if (!goal) return;
    const reached = state.player.position.x === goal.x && state.player.position.y === goal.y;
    const interrupted = state.perkChoices || state.loot || state.shopOpen || this.visibleEnemies().some((e) => e.awake)
      || result.events.some((e) => e.type === 'pickup' || e.type === 'damage' || e.type === 'open');
    if (reached || interrupted) {
      this.walkTarget = null;
      return;
    }
    setTimeout(() => this.zone.run(() => {
      if (this.walkTarget === goal) void this.runTurn((s) => interact(s, goal, this.targetId()));
    }), 20);
  }

  private finishRun(state: GameState): void {
    sound.play('defeat');
    const previous = this.record();
    const score = runScore(state);
    const updated: RunRecord = {
      bestFloor: Math.max(previous.bestFloor, state.floor),
      bestScore: Math.max(previous.bestScore, score),
      runs: previous.runs + 1,
      totalKills: previous.totalKills + state.stats.kills
    };
    this.newRecord.set(score > previous.bestScore);
    this.record.set(updated);
    saveRecord(updated, this.account.profile());
    this.pushProfile();
  }

  private showBanner(title: string, subtitle: string, danger: boolean): void {
    clearTimeout(this.bannerTimer);
    this.banner.set({ title, subtitle, danger });
    this.bannerTimer = setTimeout(() => this.banner.set(null), 2300);
  }

  private setState(state: GameState): void {
    this.gameState.set(state);
    // Una pestaña en pausa no guarda: así no pisa la partida de la pestaña activa.
    if (!this.tabPaused()) {
      const stored = saveGame(state, this.account.profile());
      this.lastSavedAt = stored.savedAt;
      this.account.queueSave(stored);
    }
    const scene = this.scene();
    if (scene && !scene.isBusy()) scene.sync(state);
  }

  private scene(): IsometricScene | undefined {
    const scene = this.game?.scene.getScene('IsometricScene') as IsometricScene | undefined;
    return scene?.scene.isActive() ? scene : undefined;
  }

  private spriteUrl(key: string, render: () => HTMLCanvasElement): string {
    if (typeof document === 'undefined') return '';
    let url = this.spriteCache.get(key);
    if (!url) {
      url = render().toDataURL();
      this.spriteCache.set(key, url);
    }
    return url;
  }

  private percent(value: number, maximum: number): number {
    return Math.max(0, Math.min(100, Math.round((value / maximum) * 100)));
  }
}
