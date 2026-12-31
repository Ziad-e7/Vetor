import { screenPointToWorld } from './camera';
import type { PlayerInputFrame, Vec2 } from './types';

export interface ViewportTransform {
  offsetX: number;
  offsetY: number;
  scale: number;
  cssWidth: number;
  cssHeight: number;
}

const GAME_KEYS = new Set([
  'KeyA',
  'KeyD',
  'KeyW',
  'KeyS',
  'KeyR',
  'KeyE',
  'KeyF',
  'ArrowLeft',
  'ArrowRight',
  'ArrowUp',
  'ArrowDown',
  'Space',
  'ShiftLeft',
  'ShiftRight',
]);

/**
 * Unified keyboard & pointer input manager.
 * Controls:
 *  - A/D or Arrows: Move
 *  - W / Space / Up: Jump (variable height, coyote time, buffered)
 *  - Shift / Right-Click: Omnidirectional dash
 *  - Left-Click: Shoot
 *  - R: Reload
 *  - E: Pick up / swap weapon
 *  - Esc / P: Pause
 *  - M: Mute
 */
export class InputManager {
  private held = new Set<string>();
  private jumpPressedQueued = false;
  private jumpReleasedQueued = false;
  private dashPressedQueued = false;
  private blockPressedQueued = false;
  private shootPressedQueued = false;
  private reloadPressedQueued = false;
  private pickupPressedQueued = false;

  private leftMouseHeld = false;
  private rightMouseHeld = false;

  private mouseScreen: Vec2 = { x: 0, y: 0 };
  private mouseWorld: Vec2 = { x: 640, y: 360 };
  private hasMouseMoved = false;
  private isMouseInside = false;

  private transform: ViewportTransform = {
    offsetX: 0,
    offsetY: 0,
    scale: 1,
    cssWidth: 1280,
    cssHeight: 720,
  };

  private targetCanvas: HTMLCanvasElement | null = null;
  private isPlayingGetter: () => boolean;
  private onPauseToggle?: () => void;
  private onMuteToggle?: () => void;
  private onFirstInteraction?: () => void;

  constructor(options: {
    isPlaying: () => boolean;
    onPauseToggle?: () => void;
    onMuteToggle?: () => void;
    onFirstInteraction?: () => void;
  }) {
    this.isPlayingGetter = options.isPlaying;
    this.onPauseToggle = options.onPauseToggle;
    this.onMuteToggle = options.onMuteToggle;
    this.onFirstInteraction = options.onFirstInteraction;
  }

  public setTransform(transform: ViewportTransform): void {
    this.transform = transform;
    if (this.hasMouseMoved) {
      this.mouseWorld = this.screenToWorld(this.mouseScreen.x, this.mouseScreen.y);
    }
  }

  public screenToWorld(clientX: number, clientY: number): Vec2 {
    if (!this.targetCanvas) {
      return { x: this.mouseWorld.x, y: this.mouseWorld.y };
    }
    const rect = this.targetCanvas.getBoundingClientRect();
    return screenPointToWorld(clientX - rect.left, clientY - rect.top, this.transform);
  }

  public attach(canvas: HTMLCanvasElement): () => void {
    this.targetCanvas = canvas;

    const handleKeyDown = (e: KeyboardEvent) => {
      // Allow typing room codes inside lobby input fields without hijacking keys
      const activeTag = document.activeElement?.tagName;
      if (activeTag === 'INPUT' || activeTag === 'TEXTAREA') {
        return;
      }

      this.onFirstInteraction?.();

      if (e.code === 'KeyM' && !e.repeat) {
        this.onMuteToggle?.();
        return;
      }

      if ((e.code === 'Escape' || e.code === 'KeyP') && !e.repeat) {
        this.onPauseToggle?.();
        return;
      }

      if (!this.isPlayingGetter()) {
        return;
      }

      if (GAME_KEYS.has(e.code)) {
        e.preventDefault();
      }

      const wasHeld = this.held.has(e.code);
      this.held.add(e.code);

      if (!wasHeld) {
        if (e.code === 'Space' || e.code === 'KeyW' || e.code === 'ArrowUp') {
          this.jumpPressedQueued = true;
        }
        if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
          this.dashPressedQueued = true;
        }
        if (e.code === 'KeyR') {
          this.reloadPressedQueued = true;
        }
        if (e.code === 'KeyE') {
          this.pickupPressedQueued = true;
        }
        if (e.code === 'KeyF') {
          this.blockPressedQueued = true;
        }
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      const wasJump = this.isJumpCode(e.code);
      this.held.delete(e.code);
      if (wasJump && !this.isJumpHeld()) {
        this.jumpReleasedQueued = true;
      }
    };

    const handlePointerMove = (e: PointerEvent) => {
      this.mouseScreen.x = e.clientX;
      this.mouseScreen.y = e.clientY;
      this.mouseWorld = this.screenToWorld(e.clientX, e.clientY);
      this.hasMouseMoved = true;
      this.isMouseInside = true;
    };

    const handlePointerDown = (e: PointerEvent) => {
      this.onFirstInteraction?.();
      this.mouseScreen.x = e.clientX;
      this.mouseScreen.y = e.clientY;
      this.mouseWorld = this.screenToWorld(e.clientX, e.clientY);
      this.hasMouseMoved = true;
      this.isMouseInside = true;

      if (!this.isPlayingGetter()) return;

      if (e.button === 0) {
        if (!this.leftMouseHeld) {
          this.shootPressedQueued = true;
          this.leftMouseHeld = true;
        }
      } else if (e.button === 2) {
        e.preventDefault();
        if (!this.rightMouseHeld) {
          this.blockPressedQueued = true;
          this.rightMouseHeld = true;
        }
      }
    };

    const handlePointerUp = (e: PointerEvent) => {
      if (e.button === 0) this.leftMouseHeld = false;
      if (e.button === 2) this.rightMouseHeld = false;
    };

    const handlePointerLeave = () => {
      this.isMouseInside = false;
    };

    const handleContextMenu = (e: MouseEvent) => {
      e.preventDefault();
    };

    const handleBlurOrHide = () => {
      this.clearAll();
    };

    const handleVisibility = () => {
      if (document.hidden) this.clearAll();
    };

    window.addEventListener('keydown', handleKeyDown, { passive: false });
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('pointermove', handlePointerMove);
    canvas.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('pointerup', handlePointerUp);
    canvas.addEventListener('pointerleave', handlePointerLeave);
    canvas.addEventListener('contextmenu', handleContextMenu);
    window.addEventListener('blur', handleBlurOrHide);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('pointermove', handlePointerMove);
      canvas.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('pointerup', handlePointerUp);
      canvas.removeEventListener('pointerleave', handlePointerLeave);
      canvas.removeEventListener('contextmenu', handleContextMenu);
      window.removeEventListener('blur', handleBlurOrHide);
      document.removeEventListener('visibilitychange', handleVisibility);
      this.targetCanvas = null;
    };
  }

  public clearAll(): void {
    this.held.clear();
    this.leftMouseHeld = false;
    this.rightMouseHeld = false;
    this.jumpPressedQueued = false;
    this.jumpReleasedQueued = false;
    this.dashPressedQueued = false;
    this.blockPressedQueued = false;
    this.shootPressedQueued = false;
    this.reloadPressedQueued = false;
    this.pickupPressedQueued = false;
  }

  private isJumpCode(code: string): boolean {
    return code === 'Space' || code === 'KeyW' || code === 'ArrowUp';
  }

  private isJumpHeld(): boolean {
    return this.held.has('Space') || this.held.has('KeyW') || this.held.has('ArrowUp');
  }

  public getMouseWorld(): Vec2 {
    return this.mouseWorld;
  }

  public getHasMouseMoved(): boolean {
    return this.hasMouseMoved;
  }

  public getIsMouseInside(): boolean {
    return this.isMouseInside;
  }

  public consumeFrame(): PlayerInputFrame {
    const left = this.held.has('KeyA') || this.held.has('ArrowLeft');
    const right = this.held.has('KeyD') || this.held.has('ArrowRight');
    const up = this.held.has('KeyW') || this.held.has('ArrowUp');
    const down = this.held.has('KeyS') || this.held.has('ArrowDown');

    const frame: PlayerInputFrame = {
      moveX: (right ? 1 : 0) - (left ? 1 : 0),
      moveY: (down ? 1 : 0) - (up ? 1 : 0),
      jumpHeld: this.isJumpHeld(),
      jumpPressed: this.jumpPressedQueued,
      jumpReleased: this.jumpReleasedQueued,
      dashPressed: this.dashPressedQueued,
      blockPressed: this.blockPressedQueued,
      shootHeld: this.leftMouseHeld,
      shootPressed: this.shootPressedQueued,
      reloadPressed: this.reloadPressedQueued,
      pickupPressed: this.pickupPressedQueued,
      mouseWorld: { x: this.mouseWorld.x, y: this.mouseWorld.y },
      hasMouseMoved: this.hasMouseMoved,
    };

    this.jumpPressedQueued = false;
    this.jumpReleasedQueued = false;
    this.dashPressedQueued = false;
    this.blockPressedQueued = false;
    this.shootPressedQueued = false;
    this.reloadPressedQueued = false;
    this.pickupPressedQueued = false;

    return frame;
  }
}
