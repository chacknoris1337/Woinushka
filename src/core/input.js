const PREVENT_DEFAULT = new Set([
  'Space',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Tab',
]);

/**
 * Keyboard + mouse state. Handles pointer lock with a drag-to-look fallback
 * for environments where pointer lock is blocked (e.g. sandboxed iframes).
 */
export class Input {
  constructor(canvas) {
    this.canvas = canvas;
    this.keys = new Set();
    this.pressed = new Set();
    this.released = new Set();

    this.left = false;
    this.right = false;
    this.leftPressed = false;
    this.leftReleased = false;
    this.rightPressed = false;

    this.lookX = 0;
    this.lookY = 0;

    this.locked = false;
    this.lockSupported = typeof canvas.requestPointerLock === 'function';
    this.fallback = false;
    this.active = false;
    this.sensitivityScale = 1;

    this.onLockLost = null;
    this.onFallback = null;
    this.onPauseRequest = null;

    this._bind();
  }

  _bind() {
    window.addEventListener('keydown', (e) => {
      if (!this.active) return;
      if (PREVENT_DEFAULT.has(e.code)) e.preventDefault();
      if (e.repeat) return;
      this.keys.add(e.code);
      this.pressed.add(e.code);
      if (e.code === 'Escape' && this.fallback && this.onPauseRequest) {
        this.onPauseRequest();
      }
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
      this.released.add(e.code);
    });

    window.addEventListener('blur', () => {
      this.keys.clear();
      this.left = false;
      this.right = false;
    });

    this.canvas.addEventListener('mousedown', (e) => {
      if (!this.active) return;
      if (e.button === 0) {
        this.left = true;
        this.leftPressed = true;
        if (!this.locked) this.requestLock();
      } else if (e.button === 2) {
        this.right = true;
        this.rightPressed = true;
      }
      this.canvas.focus?.();
    });

    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) {
        if (this.left) this.leftReleased = true;
        this.left = false;
      } else if (e.button === 2) {
        this.right = false;
      }
    });

    window.addEventListener('mousemove', (e) => {
      if (!this.active) return;
      if (this.locked) {
        this.lookX += e.movementX || 0;
        this.lookY += e.movementY || 0;
      } else if (this.fallback && this.right) {
        this.lookX += e.movementX || 0;
        this.lookY += e.movementY || 0;
      }
    });

    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    document.addEventListener('pointerlockchange', () => {
      const locked = document.pointerLockElement === this.canvas;
      const wasLocked = this.locked;
      this.locked = locked;
      if (!locked && wasLocked && this.active && this.onLockLost) this.onLockLost();
    });

    document.addEventListener('pointerlockerror', () => this._enableFallback());
  }

  _enableFallback() {
    if (this.fallback) return;
    this.fallback = true;
    if (this.onFallback) this.onFallback();
  }

  /** Try to capture the mouse; silently fall back to drag-look. */
  requestLock() {
    if (!this.lockSupported || this.locked) return;
    try {
      const result = this.canvas.requestPointerLock();
      if (result && typeof result.catch === 'function') {
        result.catch(() => this._enableFallback());
      }
    } catch {
      this._enableFallback();
      return;
    }
    setTimeout(() => {
      if (!this.locked && this.active) this._enableFallback();
    }, 900);
  }

  releaseLock() {
    if (document.pointerLockElement === this.canvas) document.exitPointerLock();
  }

  isDown(code) {
    return this.keys.has(code);
  }

  wasPressed(code) {
    return this.pressed.has(code);
  }

  takeLook() {
    const x = this.lookX;
    const y = this.lookY;
    this.lookX = 0;
    this.lookY = 0;
    return { x, y };
  }

  endFrame() {
    this.pressed.clear();
    this.released.clear();
    this.leftPressed = false;
    this.leftReleased = false;
    this.rightPressed = false;
    this.lookX = 0;
    this.lookY = 0;
  }

  reset() {
    this.keys.clear();
    this.pressed.clear();
    this.released.clear();
    this.left = false;
    this.right = false;
    this.leftPressed = false;
    this.leftReleased = false;
    this.rightPressed = false;
    this.lookX = 0;
    this.lookY = 0;
  }
}
