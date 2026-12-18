const MOBILE_CFG_KEY = 'deadshot_mobile_cfg_v1';

export class InputController {
  constructor({ canvas, isAliveCheck, onShoot, onReload, onToggleScope, onPauseToggle, onTabScore, onEscape }) {
    this.canvas = canvas;
    this.isAliveCheck = isAliveCheck || (() => false);
    this.onShoot = onShoot;
    this.onReload = onReload;
    this.onToggleScope = onToggleScope;
    this.onPauseToggle = onPauseToggle;
    this.onTabScore = onTabScore;
    this.onEscape = onEscape;

    this.keys = new Set();
    this.isTouchDevice =
      'ontouchstart' in window || navigator.maxTouchPoints > 0 || window.matchMedia('(pointer: coarse)').matches;
    this.touchEnabled = this.isTouchDevice;
    this.editMode = false;

    this.sensitivity = 0.0022;
    this.touchSensitivity = 0.0042;
    this.pointerLocked = false;
    this._wasLocked = false;

    this.yawDelta = 0;
    this.pitchDelta = 0;

    this.firing = false;
    this.adsHeld = false;
    this.crouching = false;
    this.jumpPressed = false;
    this.slidePressed = false;

    this._dragPointerId = null;
    this._dragLast = { x: 0, y: 0 };

    this.moveX = 0;
    this.moveZ = 0;
    this._joyPointerId = null;
    this._joyOrigin = { x: 0, y: 0 };
    this._lookPointerId = null;
    this._lookLast = { x: 0, y: 0 };
    this._firePointerId = null;
    this._fireLast = { x: 0, y: 0 };

    this.mobileCfg = this._loadMobileCfg();

    this._bindKeyboardMouse();
    this._bindPointerTouchUI();
    this._bindMobileEditor();
    this.applyMobileConfig();
  }

  _loadMobileCfg() {
    try {
      const raw = localStorage.getItem(MOBILE_CFG_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        return {
          scale: parsed.scale || 1,
          mirror: Boolean(parsed.mirror),
          offsets: parsed.offsets || {},
        };
      }
    } catch {}
    return { scale: 1, mirror: false, offsets: {} };
  }

  _saveMobileCfg() {
    try {
      localStorage.setItem(MOBILE_CFG_KEY, JSON.stringify(this.mobileCfg));
    } catch {}
  }

  applyMobileConfig() {
    const cfg = this.mobileCfg;
    document.body.classList.toggle('mirror-mobile', Boolean(cfg.mirror));
    const scaleSlider = document.getElementById('me-scale');
    if (scaleSlider) scaleSlider.value = String(cfg.scale || 1);

    document.querySelectorAll('#mobile-controls [data-mctrl]').forEach((el) => {
      const key = el.dataset.mctrl;
      const off = cfg.offsets[key] || { x: 0, y: 0 };
      const sc = cfg.scale || 1;
      el.style.transform = `translate(${off.x}px, ${off.y}px) scale(${sc})`;
    });
  }

  setEditMode(enabled) {
    this.editMode = enabled;
    if (enabled) {
      this.setTouchUI(true);
    }
    document.body.classList.toggle('editing-mobile', enabled);
    document.getElementById('mobile-editor-bar')?.classList.toggle('hidden', !enabled);
    if (!enabled) {
      this._saveMobileCfg();
    }
  }

  focusCanvas() {
    const active = document.activeElement;
    if (active && active !== this.canvas && active.tagName !== 'INPUT' && active.tagName !== 'TEXTAREA') {
      active.blur();
    }
    this.canvas.focus({ preventScroll: true });
  }

  setTouchUI(enabled) {
    this.touchEnabled = enabled;
    document.body.classList.toggle('touch-mode', enabled);
    const el = document.getElementById('mobile-controls');
    if (el) el.classList.toggle('hidden', !enabled);
    if (enabled) {
      this.unlockPointer();
    }
  }

  lockPointer() {
    this.focusCanvas();
    if (this.touchEnabled) return;
    if (document.pointerLockElement !== this.canvas && this.canvas.requestPointerLock) {
      try {
        const res = this.canvas.requestPointerLock();
        if (res && typeof res.catch === 'function') res.catch(() => {});
      } catch {}
    }
  }

  unlockPointer() {
    this._wasLocked = false;
    if (document.pointerLockElement && document.exitPointerLock) {
      document.exitPointerLock();
    }
  }

  _bindKeyboardMouse() {
    document.addEventListener('pointerlockchange', () => {
      const locked = document.pointerLockElement === this.canvas;
      if (locked) {
        this._wasLocked = true;
      } else if (this._wasLocked) {
        this._wasLocked = false;
        this.firing = false;
        this.adsHeld = false;
        this.onPauseToggle?.(true);
      }
      this.pointerLocked = locked;
    });

    document.addEventListener('pointerlockerror', () => {
      this.pointerLocked = false;
      this._wasLocked = false;
    });

    window.addEventListener('keydown', (e) => {
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;

      if (e.code === 'Escape') {
        this.onEscape?.();
        return;
      }

      if (e.code === 'Tab') {
        e.preventDefault();
        this.onTabScore?.(true);
        return;
      }

      if (this.isAliveCheck()) {
        if (e.code === 'Space' || e.code.startsWith('Arrow')) {
          e.preventDefault();
        }
      }

      this.keys.add(e.code);
      if (e.repeat) return;
      if (e.code === 'Space') this.jumpPressed = true;
      if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') this.slidePressed = true;
      if (e.code === 'KeyC' || e.code === 'ControlLeft') {
        this.setCrouch(!this.crouching);
      }
      if (e.code === 'KeyR') this.onReload?.();
      if (e.code === 'KeyQ') {
        this.adsHeld = !this.adsHeld;
        this.onToggleScope?.(this.adsHeld);
      }
      if (e.code === 'KeyF') {
        this.firing = true;
        this.onShoot?.(true);
      }
    });

    window.addEventListener('keyup', (e) => {
      if (e.code === 'Tab') {
        e.preventDefault();
        this.onTabScore?.(false);
        return;
      }
      this.keys.delete(e.code);
      if (e.code === 'KeyF') {
        this.firing = false;
      }
    });

    window.addEventListener('blur', () => {
      this.keys.clear();
      this.firing = false;
      this._dragPointerId = null;
    });

    window.addEventListener('mousemove', (e) => {
      if (this.pointerLocked) {
        this.yawDelta -= e.movementX * this.sensitivity;
        this.pitchDelta -= e.movementY * this.sensitivity;
      }
    });

    window.addEventListener('mousedown', (e) => {
      if (this.touchEnabled || !this.pointerLocked) return;
      if (e.button === 0) {
        this.firing = true;
        this.onShoot?.(true);
      } else if (e.button === 2) {
        this.adsHeld = true;
        this.onToggleScope?.(true);
      }
    });

    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.firing = false;
      if (e.button === 2) {
        this.adsHeld = false;
        this.onToggleScope?.(false);
      }
    });

    this.canvas.addEventListener('pointerdown', (e) => {
      if (this.touchEnabled || this.pointerLocked || !this.isAliveCheck()) return;
      this.focusCanvas();
      this._dragPointerId = e.pointerId;
      this._dragButton = e.button;
      this._dragStart = { x: e.clientX, y: e.clientY };
      this._dragLast = { x: e.clientX, y: e.clientY };
      this._dragMoved = false;
      if (e.button === 0) {
        this.firing = true;
        this.onShoot?.(true);
      }
    });

    window.addEventListener('pointermove', (e) => {
      if (this.touchEnabled || this.pointerLocked) return;
      if (e.pointerId === this._dragPointerId && this.isAliveCheck()) {
        const dx = e.clientX - this._dragLast.x;
        const dy = e.clientY - this._dragLast.y;
        this._dragLast = { x: e.clientX, y: e.clientY };
        if (Math.hypot(e.clientX - this._dragStart.x, e.clientY - this._dragStart.y) > 5) {
          this._dragMoved = true;
        }
        this.yawDelta -= dx * this.sensitivity * 1.4;
        this.pitchDelta -= dy * this.sensitivity * 1.4;
      }
    });

    const endDrag = (e) => {
      if (e.pointerId === this._dragPointerId) {
        if (this._dragButton === 2 && !this._dragMoved && this.isAliveCheck()) {
          this.adsHeld = !this.adsHeld;
          this.onToggleScope?.(this.adsHeld);
        }
        this._dragPointerId = null;
        this.firing = false;
      }
    };
    window.addEventListener('pointerup', endDrag);
    window.addEventListener('pointercancel', endDrag);

    window.addEventListener('contextmenu', (e) => {
      if (this.pointerLocked || (this.isAliveCheck() && e.target === this.canvas)) {
        e.preventDefault();
      }
    });
  }

  _bindMobileEditor() {
    let editTarget = null;
    let editPtr = null;
    let startPos = { x: 0, y: 0 };
    let startOff = { x: 0, y: 0 };

    document.querySelectorAll('#mobile-controls [data-mctrl]').forEach((el) => {
      el.addEventListener('pointerdown', (e) => {
        if (!this.editMode) return;
        e.preventDefault();
        e.stopPropagation();
        editTarget = el;
        editPtr = e.pointerId;
        el.setPointerCapture?.(e.pointerId);
        startPos = { x: e.clientX, y: e.clientY };
        const key = el.dataset.mctrl;
        startOff = { ...(this.mobileCfg.offsets[key] || { x: 0, y: 0 }) };
      });
    });

    window.addEventListener('pointermove', (e) => {
      if (!this.editMode || !editTarget || e.pointerId !== editPtr) return;
      const dx = e.clientX - startPos.x;
      const dy = e.clientY - startPos.y;
      const key = editTarget.dataset.mctrl;
      this.mobileCfg.offsets[key] = {
        x: Math.round(Math.max(-220, Math.min(220, startOff.x + dx))),
        y: Math.round(Math.max(-220, Math.min(220, startOff.y + dy))),
      };
      this.applyMobileConfig();
    });

    const endEditDrag = (e) => {
      if (e.pointerId === editPtr) {
        editTarget = null;
        editPtr = null;
        this._saveMobileCfg();
      }
    };
    window.addEventListener('pointerup', endEditDrag);
    window.addEventListener('pointercancel', endEditDrag);

    document.getElementById('me-scale')?.addEventListener('input', (e) => {
      this.mobileCfg.scale = Number(e.target.value);
      this.applyMobileConfig();
      this._saveMobileCfg();
    });

    document.getElementById('me-mirror')?.addEventListener('click', () => {
      this.mobileCfg.mirror = !this.mobileCfg.mirror;
      this.applyMobileConfig();
      this._saveMobileCfg();
    });

    document.getElementById('me-reset')?.addEventListener('click', () => {
      this.mobileCfg = { scale: 1, mirror: false, offsets: {} };
      this.applyMobileConfig();
      this._saveMobileCfg();
    });

    document.getElementById('me-done')?.addEventListener('click', () => {
      this.setEditMode(false);
    });
  }

  _bindPointerTouchUI() {
    const joyZone = document.getElementById('joy-zone');
    const joyKnob = document.getElementById('joy-knob');
    const lookZone = document.getElementById('look-zone');
    const btnFire = document.getElementById('btn-fire');
    const btnAds = document.getElementById('btn-ads');
    const btnJump = document.getElementById('btn-jump');
    const btnSlide = document.getElementById('btn-slide');
    const btnCrouch = document.getElementById('btn-crouch');
    const btnReload = document.getElementById('btn-reload');

    if (joyZone && joyKnob) {
      const maxR = 44;
      joyZone.addEventListener('pointerdown', (e) => {
        if (this.editMode) return;
        e.preventDefault();
        if (this._joyPointerId !== null) return;
        this._joyPointerId = e.pointerId;
        joyZone.setPointerCapture?.(e.pointerId);
        const rect = joyZone.getBoundingClientRect();
        this._joyOrigin = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
      });

      joyZone.addEventListener('pointermove', (e) => {
        if (this.editMode || e.pointerId !== this._joyPointerId) return;
        e.preventDefault();
        let dx = e.clientX - this._joyOrigin.x;
        let dy = e.clientY - this._joyOrigin.y;
        const dist = Math.hypot(dx, dy);
        if (dist > maxR) {
          dx = (dx / dist) * maxR;
          dy = (dy / dist) * maxR;
        }
        joyKnob.style.transform = `translate(${dx}px, ${dy}px)`;
        this.moveX = dx / maxR;
        this.moveZ = dy / maxR;
      });

      const endJoy = (e) => {
        if (e.pointerId === this._joyPointerId) {
          this._joyPointerId = null;
          this.moveX = 0;
          this.moveZ = 0;
          joyKnob.style.transform = 'translate(0px, 0px)';
        }
      };
      joyZone.addEventListener('pointerup', endJoy);
      joyZone.addEventListener('pointercancel', endJoy);
    }

    if (lookZone) {
      lookZone.addEventListener('pointerdown', (e) => {
        if (this.editMode) return;
        e.preventDefault();
        if (this._lookPointerId !== null) return;
        this._lookPointerId = e.pointerId;
        lookZone.setPointerCapture?.(e.pointerId);
        this._lookLast = { x: e.clientX, y: e.clientY };
      });

      lookZone.addEventListener('pointermove', (e) => {
        if (this.editMode || e.pointerId !== this._lookPointerId) return;
        e.preventDefault();
        const dx = e.clientX - this._lookLast.x;
        const dy = e.clientY - this._lookLast.y;
        this._lookLast = { x: e.clientX, y: e.clientY };
        this.yawDelta -= dx * this.touchSensitivity;
        this.pitchDelta -= dy * this.touchSensitivity;
      });

      const endLook = (e) => {
        if (e.pointerId === this._lookPointerId) this._lookPointerId = null;
      };
      lookZone.addEventListener('pointerup', endLook);
      lookZone.addEventListener('pointercancel', endLook);
    }

    if (btnFire) {
      btnFire.addEventListener('pointerdown', (e) => {
        if (this.editMode) return;
        e.preventDefault();
        this._firePointerId = e.pointerId;
        btnFire.setPointerCapture?.(e.pointerId);
        this._fireLast = { x: e.clientX, y: e.clientY };
        this.firing = true;
        this.onShoot?.(true);
      });

      btnFire.addEventListener('pointermove', (e) => {
        if (this.editMode || e.pointerId !== this._firePointerId) return;
        e.preventDefault();
        const dx = e.clientX - this._fireLast.x;
        const dy = e.clientY - this._fireLast.y;
        this._fireLast = { x: e.clientX, y: e.clientY };
        this.yawDelta -= dx * this.touchSensitivity * 0.85;
        this.pitchDelta -= dy * this.touchSensitivity * 0.85;
      });

      const endFire = (e) => {
        if (e.pointerId === this._firePointerId) {
          this._firePointerId = null;
          this.firing = false;
        }
      };
      btnFire.addEventListener('pointerup', endFire);
      btnFire.addEventListener('pointercancel', endFire);
    }

    if (btnAds) {
      btnAds.addEventListener('pointerdown', (e) => {
        if (this.editMode) return;
        e.preventDefault();
        this.adsHeld = !this.adsHeld;
        btnAds.classList.toggle('active', this.adsHeld);
        this.onToggleScope?.(this.adsHeld);
      });
    }

    if (btnJump) {
      btnJump.addEventListener('pointerdown', (e) => {
        if (this.editMode) return;
        e.preventDefault();
        this.jumpPressed = true;
      });
    }

    if (btnSlide) {
      btnSlide.addEventListener('pointerdown', (e) => {
        if (this.editMode) return;
        e.preventDefault();
        this.slidePressed = true;
      });
    }

    if (btnCrouch) {
      btnCrouch.addEventListener('pointerdown', (e) => {
        if (this.editMode) return;
        e.preventDefault();
        this.setCrouch(!this.crouching);
      });
    }

    if (btnReload) {
      btnReload.addEventListener('pointerdown', (e) => {
        if (this.editMode) return;
        e.preventDefault();
        this.onReload?.();
      });
    }
  }

  setCrouch(val) {
    this.crouching = Boolean(val);
    document.getElementById('btn-crouch')?.classList.toggle('active', this.crouching);
    document.getElementById('crouch-pill')?.classList.toggle('active', this.crouching);
  }

  getMoveInput() {
    let strafe = this.moveX;
    let forward = -this.moveZ;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) forward += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) forward -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) strafe += 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) strafe -= 1;

    const len = Math.hypot(strafe, forward);
    if (len > 1) {
      strafe /= len;
      forward /= len;
    }
    return { strafe, forward };
  }

  consumeLook() {
    const dy = this.yawDelta;
    const dp = this.pitchDelta;
    this.yawDelta = 0;
    this.pitchDelta = 0;
    return { dy, dp };
  }

  consumeJump() {
    const j = this.jumpPressed;
    this.jumpPressed = false;
    return j;
  }

  consumeSlide() {
    const s = this.slidePressed;
    this.slidePressed = false;
    return s;
  }
}
