import * as THREE from '../vendor/three.module.min.js';
import { buildMapScene } from './map3d.js';
import { getGroundHeight, rayMapDistanceClient, resolveCollisions } from './physics.js';
import { buildFirstPersonRig, buildThirdPersonPlayer, renderWeaponThumbnails } from './weapons3d.js';
import { NetClient } from './net.js';
import { InputController } from './controls.js';
import { sound } from './audio.js';

const WEAPON_SVGS = {
  sniper: `<svg viewBox="0 0 120 36" fill="#f3f4f6"><rect x="4" y="16" width="54" height="7" rx="1"/><rect x="58" y="17" width="54" height="3"/><rect x="34" y="9" width="28" height="5" rx="2"/><rect x="26" y="23" width="8" height="9" transform="rotate(12 26 23)"/><polygon points="4,16 18,16 14,27 2,27"/></svg>`,
  ar: `<svg viewBox="0 0 120 36" fill="#f3f4f6"><rect x="18" y="14" width="66" height="8" rx="1"/><rect x="84" y="16" width="26" height="3"/><rect x="4" y="15" width="16" height="10" rx="1"/><rect x="50" y="22" width="9" height="12" transform="rotate(-12 50 22)"/><rect x="34" y="22" width="7" height="10" transform="rotate(15 34 22)"/><rect x="42" y="9" width="14" height="5" rx="1"/></svg>`,
  shotgun: `<svg viewBox="0 0 120 36" fill="#f3f4f6"><rect x="48" y="12" width="62" height="5"/><rect x="48" y="16" width="62" height="4"/><rect x="28" y="14" width="24" height="8"/><polygon points="6,23 30,15 32,22 10,30"/></svg>`,
  smg: `<svg viewBox="0 0 120 36" fill="#f3f4f6"><rect x="28" y="11" width="54" height="10" rx="2"/><rect x="82" y="14" width="20" height="3"/><rect x="58" y="21" width="7" height="13" transform="rotate(-14 58 21)"/><rect x="34" y="21" width="8" height="11" transform="rotate(16 34 21)"/><rect x="12" y="13" width="16" height="3"/><rect x="10" y="13" width="4" height="10"/></svg>`,
};

const WEAPON_ORDER = ['smg', 'ar', 'sniper', 'shotgun'];

class GameApp {
  constructor() {
    this.config = null;
    this.thumbs = {};
    this.selectedLobbyMode = 'ffa';
    this.selectedBotDifficulty = 'medium';
    this.selectedLobbyTeam = 'auto';
    this.roomFormat = { teamA: 3, teamB: 3 };

    this.roomInfo = null;
    this.myTeam = 'ffa';
    this.myWeapon = 'ar';
    this.alive = false;
    this.hp = 100;
    this.ammo = 30;
    this.reloadingUntil = 0;
    this.reloadDuration = 1.5;
    this.nextFireAt = 0;
    this.matchOver = false;
    this.lastSnapPlayers = new Map();

    // Local player kinematics
    this.pos = new THREE.Vector3(0, 0, 0);
    this.vel = new THREE.Vector3(0, 0, 0);
    this.yaw = 0;
    this.pitch = 0;
    this.grounded = true;
    this.slidingUntil = 0;
    this.slideCooldownUntil = 0;
    this.slideDir = new THREE.Vector3();
    this.eyeHeight = 1.58;
    this.recoilOffset = 0;
    this.bobPhase = 0;
    this.stepTimer = 0;
    this.muzzleFlashUntil = 0;
    this.lastNetSend = 0;
    this.deathRespawnTimer = null;
    this.canRespawnAt = 0;
    this.pendingWeapon = 'ar';
    this.localDyingUntil = 0;
    this.deathCamPos = new THREE.Vector3();
    this.deathCamYaw = 0;
    this.matchKills = 0;
    this.matchStreak = 0;
    this.matchHeadshots = 0;
    this.achievements = this._loadAchievements();

    // 3D Scene objects
    this.canvas = document.getElementById('game-canvas');
    this.renderer = null;
    this.scene = null;
    this.camera = null;
    this.viewRig = null;
    this.viewMuzzleFlash = null;
    this.muzzleLight = null;
    this.remoteMeshes = new Map();
    this.tracers = [];
    this.particles = [];

    this.controls = null;
    this.net = null;
    this.lastFrameTime = performance.now();
  }

  async init() {
    const res = await fetch('/api/config');
    this.config = await res.json();

    const isTouch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
    this._initRenderer(isTouch);
    buildMapScene(this.scene, this.config.map, isTouch);
    this.thumbs = renderWeaponThumbnails(WEAPON_ORDER);
    this._buildClassCards();
    this._initControls();
    this._initNet();
    this._bindLobbyUI();
    this._bindPauseUI();
    this._refreshRooms();
    setInterval(() => {
      if (!document.getElementById('lobby-screen').classList.contains('hidden')) {
        this._refreshRooms();
      }
    }, 4000);

    // Support direct ?room=CODE links
    const params = new URLSearchParams(location.search);
    const roomParam = params.get('room');
    if (roomParam) {
      document.getElementById('input-code').value = roomParam.toUpperCase();
    }

    requestAnimationFrame((t) => this._loop(t));
  }

  _initRenderer(isTouch) {
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: !isTouch, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isTouch ? 1.5 : 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(74, window.innerWidth / window.innerHeight, 0.08, 280);
    this.camera.rotation.order = 'YXZ';
    this.muzzleLight = new THREE.PointLight('#ffcf75', 0, 8, 2);
    this.muzzleLight.position.set(0.15, -0.1, -0.7);
    this.camera.add(this.muzzleLight);
    this.scene.add(this.camera);

    window.addEventListener('resize', () => {
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(window.innerWidth, window.innerHeight);
    });
  }

  _initControls() {
    this.controls = new InputController({
      canvas: this.canvas,
      isAliveCheck: () => this.alive,
      onShoot: () => {
        sound.unlock();
        this._tryShoot(true);
      },
      onReload: () => this._tryReload(),
      onToggleScope: (ads) => this._updateScopeUI(ads),
      onPauseToggle: (unlocked) => {
        if (!this.roomInfo) return;
        const inClass = !document.getElementById('class-screen').classList.contains('hidden');
        const inOver = !document.getElementById('match-over-screen').classList.contains('hidden');
        if (unlocked && this.alive && !inClass && !inOver && !this.controls.touchEnabled) {
          this._showPause(true);
        }
      },
      onTabScore: (show) => {
        if (!this.roomInfo || !this.alive) return;
        if (show) {
          this._renderScoreboard('score-tbody');
          document.getElementById('pause-screen').classList.remove('hidden');
        } else {
          document.getElementById('pause-screen').classList.add('hidden');
        }
      },
      onEscape: () => {
        if (!this.roomInfo) return;
        if (this.controls.editMode) {
          this.controls.setEditMode(false);
          return;
        }
        const pauseEl = document.getElementById('pause-screen');
        const isHidden = pauseEl.classList.contains('hidden');
        if (isHidden && this.alive) {
          this.controls.unlockPointer();
          this._showPause(true);
        } else if (!isHidden) {
          this._showPause(false);
          this.controls.lockPointer();
        }
      },
    });

    document.getElementById('btn-touch-toggle').addEventListener('click', () => {
      this.controls.setTouchUI(!this.controls.touchEnabled);
    });

    document.getElementById('btn-menu').addEventListener('click', () => {
      this.controls.unlockPointer();
      this._showPause(true);
    });

    document.getElementById('btn-hud-leave').addEventListener('click', () => {
      this.leaveRoom();
    });

    document.getElementById('hud-room').addEventListener('click', () => {
      if (!this.roomInfo?.room) return;
      const code = this.roomInfo.room;
      navigator.clipboard?.writeText(code).catch(() => {});
      const el = document.getElementById('hud-room');
      el.textContent = 'COPIED';
      setTimeout(() => {
        if (this.roomInfo?.room === code) el.textContent = code;
      }, 1200);
    });

    this.canvas.addEventListener('click', () => {
      if (this.alive && !this.controls.touchEnabled && !this.controls.pointerLocked) {
        const pauseHidden = document.getElementById('pause-screen').classList.contains('hidden');
        const classHidden = document.getElementById('class-screen').classList.contains('hidden');
        if (pauseHidden && classHidden) {
          sound.unlock();
          this.controls.lockPointer();
        }
      }
    });
  }

  _initNet() {
    this.net = new NetClient({
      onPing: (ms) => {
        document.getElementById('hud-ping').textContent = `${ms} ms`;
      },
      onWelcome: (msg) => {
        this.roomInfo = msg;
        this.myTeam = msg.team;
        this.alive = false;
        this.matchOver = false;
        this.matchKills = 0;
        this.matchStreak = 0;
        this.matchHeadshots = 0;

        document.getElementById('lobby-screen').classList.add('hidden');
        document.getElementById('hud').classList.remove('hidden');
        const isOffline = msg.mode === 'bots';
        document.getElementById('hud-room').classList.toggle('hidden', isOffline);
        document.getElementById('hud-ping').classList.toggle('hidden', isOffline);
        document.getElementById('hud-room').textContent = msg.room;
        const modeText = isOffline
          ? `OFFLINE · ${(msg.difficulty || 'medium').toUpperCase()}`
          : 'ONLINE';
        document.getElementById('hud-mode').textContent = modeText;
        document.getElementById('hud-tdm-score').classList.add('hidden');
        document.getElementById('hud-bots-lead').classList.toggle('hidden', !isOffline);
        document.getElementById('pause-room-title').textContent = isOffline ? 'OFFLINE' : `ROOM ${msg.room}`;
        document.getElementById('pause-format').textContent = modeText;
        document.getElementById('btn-switch-team').classList.add('hidden');

        this.controls.setTouchUI(this.controls.isTouchDevice);

        if (!isOffline && msg.started === false) {
          this._renderWaitRoom(msg.room, msg.hostId, msg.players || []);
          document.getElementById('wait-screen').classList.remove('hidden');
        } else {
          this._openClassSelect();
        }

        if (!isOffline) {
          const u = new URL(location.href);
          u.searchParams.set('room', msg.room);
          history.replaceState({}, '', u);
        }
      },
      onSnapMeta: (snap) => {
        const mins = Math.floor(snap.tl / 60);
        const secs = String(snap.tl % 60).padStart(2, '0');
        document.getElementById('hud-timer').textContent = `${mins}:${secs}`;
        if (snap.sc) {
          document.querySelector('.sc-blue').textContent = snap.sc.blue;
          document.querySelector('.sc-red').textContent = snap.sc.red;
        }
        const m = new Map();
        let topKills = 0;
        for (const p of snap.pl) {
          m.set(p.id, p);
          if (p.k > topKills) topKills = p.k;
        }
        this.lastSnapPlayers = m;
        if (this.roomInfo?.mode === 'bots') {
          document.getElementById('bots-lead-val').textContent = `${topKills} / ${this.roomInfo.scoreLimit || 40}`;
        }
        if (!document.getElementById('pause-screen').classList.contains('hidden')) {
          this._renderScoreboard('score-tbody');
        }
      },
      onEvent: (msg) => this._handleServerEvent(msg),
      onClose: (ev) => {
        this._resetToLobby(ev);
      },
    });
  }

  leaveRoom() {
    if (this.net.connected || this.net.ws) {
      this.net.disconnect();
    } else {
      this._resetToLobby({ code: 1000 });
    }
  }

  _resetToLobby(ev) {
    this.alive = false;
    this.matchOver = false;
    clearInterval(this.deathRespawnTimer);
    this.controls?.setEditMode(false);
    this.controls?.unlockPointer();
    this._clearRemotes();
    document.getElementById('hud').classList.add('hidden');
    document.getElementById('hud-center').classList.add('hidden');
    document.getElementById('wait-screen').classList.add('hidden');
    document.getElementById('class-screen').classList.add('hidden');
    document.getElementById('death-dock').classList.add('hidden');
    document.getElementById('pause-screen').classList.add('hidden');
    document.getElementById('match-over-screen').classList.add('hidden');
    document.getElementById('scope-overlay').classList.add('hidden');
    document.getElementById('red-dot-overlay').classList.add('hidden');
    document.getElementById('mobile-controls').classList.add('hidden');
    document.getElementById('lobby-screen').classList.remove('hidden');
    if (ev?.code === 4003) document.getElementById('lobby-error').textContent = 'Room is full';
    else if (ev?.code === 4004) document.getElementById('lobby-error').textContent = 'Room not found';
    this.roomInfo = null;
    const u = new URL(location.href);
    u.searchParams.delete('room');
    history.replaceState({}, '', u);
    this._refreshRooms();
  }

  _handleServerEvent(msg) {
    if (msg.type === 'error') {
      document.getElementById('lobby-error').textContent = msg.msg || 'Connection error';
      return;
    }

    if (msg.type === 'spawned') {
      this.alive = true;
      this.matchOver = false;
      this.pos.set(msg.x, msg.y, msg.z);
      this.vel.set(0, 0, 0);
      this.yaw = msg.yaw;
      this.pitch = 0;
      this.hp = msg.hp;
      this.myWeapon = msg.weapon;
      this.ammo = msg.ammo;
      this.reloadingUntil = 0;
      this.controls.adsHeld = false;
      this.controls.setCrouch(false);
      this._updateScopeUI(false);

      this._equipViewmodel(this.myWeapon);
      this._updateHudHealth(this.hp);
      this._updateHudAmmo();

      document.getElementById('class-screen').classList.add('hidden');
      document.getElementById('death-dock').classList.add('hidden');
      document.getElementById('pause-screen').classList.add('hidden');
      document.getElementById('match-over-screen').classList.add('hidden');
      document.getElementById('hud-center').classList.remove('hidden');
      clearInterval(this.deathRespawnTimer);
      this.controls.lockPointer();
      return;
    }

    if (msg.type === 'ammo') {
      this.ammo = msg.ammo;
      if (msg.reloaded) {
        this.reloadingUntil = 0;
        document.getElementById('reload-bar-wrap').classList.add('hidden');
      }
      this._updateHudAmmo();
      return;
    }

    if (msg.type === 'reload_start') {
      this.reloadDuration = msg.duration;
      this.reloadingUntil = performance.now() + msg.duration * 1000;
      this.controls.adsHeld = false;
      this._updateScopeUI(false);
      sound.playReload(this.myWeapon);
      document.getElementById('reload-bar-wrap').classList.remove('hidden');
      return;
    }

    if (msg.type === 'hit') {
      sound.playHit(msg.hs);
      const hm = document.getElementById('hitmarker');
      hm.classList.remove('hidden');
      hm.classList.toggle('head', Boolean(msg.hs || msg.kill));
      clearTimeout(this._hmTimer);
      this._hmTimer = setTimeout(() => hm.classList.add('hidden'), 130);
      return;
    }

    if (msg.type === 'damaged') {
      this.hp = msg.hp;
      this._updateHudHealth(this.hp);
      const vig = document.getElementById('damage-vignette');
      vig.classList.add('flash');
      clearTimeout(this._vigTimer);
      this._vigTimer = setTimeout(() => vig.classList.remove('flash'), 160);
      return;
    }

    if (msg.type === 'shot_fx') {
      const origin = new THREE.Vector3(msg.o[0], msg.o[1], msg.o[2]);
      const dist = origin.distanceTo(this.pos);
      sound.playShot(msg.w, dist);
      for (const pt of msg.pts || []) {
        const hitPt = new THREE.Vector3(pt[0], pt[1], pt[2]);
        this._spawnTracer(origin, hitPt, msg.w === 'sniper');
        this._spawnImpactSparks(hitPt, false);
      }
      return;
    }

    if (msg.type === 'kill') {
      this._pushKillFeed(msg);
      if (msg.killerId === this.net.myId) {
        this.matchKills += 1;
        this.matchStreak += 1;
        if (msg.hs) this.matchHeadshots += 1;
        this._unlockAchievement('FIRST BLOOD');
        if (this.matchHeadshots >= 3) this._unlockAchievement('HEADHUNTER');
        if (this.matchStreak >= 5) this._unlockAchievement('STREAK 5');
        if (this.matchKills >= 10) this._unlockAchievement('TEN KILLS');
      }
      if (msg.victimId === this.net.myId) {
        this.alive = false;
        this.matchStreak = 0;
        this.hp = 0;
        this._updateHudHealth(0);
        this.controls.firing = false;
        this.controls.adsHeld = false;
        this.controls.setCrouch(false);
        this._updateScopeUI(false);
        this.controls.unlockPointer();
        document.getElementById('hud-center').classList.add('hidden');
        this._openDeathDock(msg);
      } else {
        const rm = this.remoteMeshes.get(msg.victimId);
        if (rm) {
          rm.dyingUntil = performance.now() + 500;
          rm.sprite.visible = false;
        }
      }
      return;
    }

    if (msg.type === 'team_changed') {
      this.myTeam = msg.team;
      this.alive = false;
      this.controls.unlockPointer();
      document.getElementById('pause-screen').classList.add('hidden');
      this._syncClassTeamBar();
      this._openClassSelect();
      return;
    }

    if (msg.type === 'match_over') {
      this.matchOver = true;
      this.alive = false;
      this.controls.firing = false;
      this.controls.adsHeld = false;
      this._updateScopeUI(false);
      this.controls.unlockPointer();
      document.getElementById('class-screen').classList.add('hidden');
      document.getElementById('death-dock').classList.add('hidden');
      document.getElementById('hud-center').classList.add('hidden');
      document.getElementById('over-winner').textContent = msg.winner;
      const topId = msg.standings?.[0]?.id;
      if (topId === this.net.myId || (this.roomInfo?.mode === 'tdm' && msg.winner?.startsWith(this.myTeam.toUpperCase()))) {
        this._unlockAchievement('VICTOR');
      }
      const tbody = document.getElementById('over-tbody');
      tbody.innerHTML = '';
      for (const s of msg.standings || []) {
        const tr = document.createElement('tr');
        tr.innerHTML = `<td>${this._esc(s.n)}</td><td>${s.tm.toUpperCase()}</td><td>${s.k}</td><td>${s.d}</td>`;
        tbody.appendChild(tr);
      }
      document.getElementById('match-over-screen').classList.remove('hidden');
      return;
    }

    if (msg.type === 'match_reset') {
      this.matchOver = false;
      this.matchKills = 0;
      this.matchStreak = 0;
      this.matchHeadshots = 0;
      document.getElementById('match-over-screen').classList.add('hidden');
      this._openClassSelect();
      return;
    }

    if (msg.type === 'room_lobby') {
      this._renderWaitRoom(msg.code, msg.hostId, msg.players || []);
      return;
    }

    if (msg.type === 'match_started') {
      document.getElementById('wait-screen').classList.add('hidden');
      this._openClassSelect();
      return;
    }

    if (msg.type === 'player_left') {
      const m = this.remoteMeshes.get(msg.id);
      if (m) {
        this.scene.remove(m.root);
        this.remoteMeshes.delete(msg.id);
      }
    }
  }

  _loadAchievements() {
    try {
      return new Set(JSON.parse(localStorage.getItem('deadshot_achievements_v1') || '[]'));
    } catch {
      return new Set();
    }
  }

  _unlockAchievement(title) {
    if (this.achievements.has(title)) return;
    this.achievements.add(title);
    try {
      localStorage.setItem('deadshot_achievements_v1', JSON.stringify(Array.from(this.achievements)));
    } catch {}
    this._renderLobbyBadges();
    const toast = document.getElementById('achieve-toast');
    if (toast) {
      toast.textContent = `★ ${title}`;
      toast.classList.remove('hidden');
      clearTimeout(this._achTimer);
      this._achTimer = setTimeout(() => toast.classList.add('hidden'), 3000);
    }
  }

  _renderLobbyBadges() {
    const el = document.getElementById('lobby-badges');
    if (!el) return;
    el.innerHTML = '';
    for (const ach of Array.from(this.achievements).slice(0, 4)) {
      const span = document.createElement('span');
      span.className = 'ach-pill';
      span.textContent = `★ ${ach}`;
      el.appendChild(span);
    }
  }

  _getValidIdentity() {
    const input = document.getElementById('input-name');
    const name = input.value.trim();
    if (!name) {
      document.getElementById('lobby-error').textContent = 'Enter a nickname before joining';
      input.focus();
      return null;
    }
    const tag = document.getElementById('sel-tag')?.value || '';
    try {
      localStorage.setItem('deadshot_nickname', name);
      localStorage.setItem('deadshot_tag', tag);
    } catch {}
    return { name, tag };
  }

  _bindLobbyUI() {
    const nameInput = document.getElementById('input-name');
    const tagSel = document.getElementById('sel-tag');
    try {
      const savedName = localStorage.getItem('deadshot_nickname');
      if (savedName) nameInput.value = savedName;
      const savedTag = localStorage.getItem('deadshot_tag');
      if (savedTag !== null && tagSel) tagSel.value = savedTag;
    } catch {}
    this._renderLobbyBadges();

    // Two modes only: ONLINE vs OFFLINE
    document.querySelectorAll('.tab-btn').forEach((tb) => {
      tb.addEventListener('click', () => {
        document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
        tb.classList.add('active');
        const isOffline = tb.dataset.playtab === 'offline';
        document.getElementById('panel-online').classList.toggle('hidden', isOffline);
        document.getElementById('panel-offline').classList.toggle('hidden', !isOffline);
      });
    });

    document.querySelectorAll('#panel-offline .pill').forEach((pill) => {
      pill.addEventListener('click', () => {
        document.querySelectorAll('#panel-offline .pill').forEach((p) => p.classList.remove('active'));
        pill.classList.add('active');
        this.selectedBotDifficulty = pill.dataset.diff;
      });
    });

    document.getElementById('btn-create-play').addEventListener('click', async () => {
      sound.unlock();
      const ident = this._getValidIdentity();
      if (!ident) return;
      document.getElementById('lobby-error').textContent = '';
      const res = await fetch('/api/rooms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'online', wait: true, teamA: 6, teamB: 6 }),
      });
      const data = await res.json();
      if (data.code) {
        this._joinRoom(data.code);
      }
    });

    document.getElementById('btn-play-bots').addEventListener('click', async () => {
      sound.unlock();
      const ident = this._getValidIdentity();
      if (!ident) return;
      document.getElementById('lobby-error').textContent = '';
      const res = await fetch('/api/rooms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'bots', difficulty: this.selectedBotDifficulty, wait: false }),
      });
      const data = await res.json();
      if (data.code) {
        this._joinRoom(data.code);
      }
    });

    document.getElementById('btn-join-code').addEventListener('click', () => {
      sound.unlock();
      const code = document.getElementById('input-code').value.trim().toUpperCase();
      if (!code) {
        document.getElementById('lobby-error').textContent = 'Enter room code';
        return;
      }
      this._joinRoom(code);
    });

    document.getElementById('btn-start-match').addEventListener('click', () => {
      sound.unlock();
      this.net.send({ type: 'start_match' });
    });

    document.getElementById('btn-wait-leave').addEventListener('click', () => {
      this.leaveRoom();
    });

    document.getElementById('btn-copy-code').addEventListener('click', () => {
      const code = document.getElementById('wait-code').textContent;
      navigator.clipboard?.writeText(code).catch(() => {});
      const btn = document.getElementById('btn-copy-code');
      btn.textContent = 'COPIED';
      setTimeout(() => {
        btn.textContent = 'COPY';
      }, 1200);
    });

    document.getElementById('btn-pick-blue').addEventListener('click', () => {
      if (this.myTeam !== 'blue') this.net.send({ type: 'switch_team', team: 'blue' });
    });
    document.getElementById('btn-pick-red').addEventListener('click', () => {
      if (this.myTeam !== 'red') this.net.send({ type: 'switch_team', team: 'red' });
    });
  }

  _renderWaitRoom(code, hostId, players) {
    document.getElementById('wait-code').textContent = code;
    document.getElementById('wait-count').textContent = `${players.length} / ${this.roomInfo?.maxPlayers || 6} PLAYERS`;
    const list = document.getElementById('wait-players');
    list.innerHTML = '';
    for (const p of players) {
      const row = document.createElement('div');
      row.className = 'wait-p-row';
      const tg = p.tg ? `<span class="p-tag">[${this._esc(p.tg)}]</span>` : '';
      const hostBadge = p.isHost ? '<span class="wait-host">HOST</span>' : '';
      row.innerHTML = `<span>${tg}${this._esc(p.n)}${p.id === this.net.myId ? ' *' : ''}</span>${hostBadge}`;
      list.appendChild(row);
    }
    const isHost = !hostId || hostId === this.net.myId;
    const btnStart = document.getElementById('btn-start-match');
    btnStart.disabled = !isHost;
    btnStart.textContent = isHost ? 'START MATCH' : 'WAITING FOR HOST...';
  }

  _joinRoom(code) {
    const ident = this._getValidIdentity();
    if (!ident) return;
    document.getElementById('lobby-error').textContent = '';
    this.net.connect(code, ident.name, 'auto', ident.tag);
  }

  async _refreshRooms() {
    try {
      const res = await fetch('/api/rooms');
      const data = await res.json();
      const list = document.getElementById('rooms-list');
      list.innerHTML = '';
      for (const r of (data.rooms || []).filter((rm) => rm.mode !== 'bots')) {
        const div = document.createElement('div');
        div.className = 'room-item';
        div.innerHTML = `<span>${r.code} &middot; ${r.format}</span><span class="room-meta">${r.players}/${r.maxPlayers}</span>`;
        div.addEventListener('click', () => {
          sound.unlock();
          this._joinRoom(r.code);
        });
        list.appendChild(div);
      }
    } catch {}
  }

  _buildClassCards() {
    const container = document.getElementById('class-cards');
    const deathRow = document.getElementById('death-weapons');
    container.innerHTML = '';
    deathRow.innerHTML = '';
    for (const wid of WEAPON_ORDER) {
      const w = this.config.weapons[wid];
      const card = document.createElement('div');
      card.className = 'class-card';
      card.dataset.weapon = wid;
      card.innerHTML = `
        <img src="${this.thumbs[wid]}" alt="${w.name}" />
        <div class="class-card-title">${w.name}</div>
        <div class="class-stat">Range: ${w.rangeLabel}</div>
        <div class="class-stat">Ammo: ${w.magSize}</div>
        <div class="class-stat">Health: 100</div>
        <div class="class-stat">Reload Time: ${w.reloadTime}s</div>
      `;
      card.addEventListener('click', () => {
        sound.unlock();
        this.pendingWeapon = wid;
        document.querySelectorAll('.class-card').forEach((c) => c.classList.remove('selected'));
        card.classList.add('selected');
        this.net.send({ type: 'select_weapon', weapon: wid });
      });
      container.appendChild(card);

      // Compact Death Dock weapon chip (after death, does not cover whole screen!)
      const chip = document.createElement('button');
      chip.className = 'death-w-chip';
      chip.dataset.weapon = wid;
      chip.innerHTML = `<img src="${this.thumbs[wid]}" alt="${w.shortName}" /><span>${w.shortName}</span>`;
      chip.addEventListener('click', () => {
        sound.unlock();
        this.pendingWeapon = wid;
        document.querySelectorAll('.death-w-chip').forEach((c) => c.classList.remove('active'));
        chip.classList.add('active');
        if (performance.now() >= this.canRespawnAt) {
          this.net.send({ type: 'select_weapon', weapon: wid });
        }
      });
      deathRow.appendChild(chip);
    }
  }

  _openDeathDock(msg) {
    if (this.viewRig) {
      this.camera.remove(this.viewRig);
      this.viewRig = null;
    }
    this.pendingWeapon = this.myWeapon;
    document.getElementById('death-by').textContent = `by ${msg.killer} · ${this.config.weapons[msg.weapon]?.shortName || msg.weapon}`;
    document.querySelectorAll('.death-w-chip').forEach((c) => {
      c.classList.toggle('active', c.dataset.weapon === this.pendingWeapon);
    });
    const btnResp = document.getElementById('btn-respawn');
    this.canRespawnAt = performance.now() + 2000;
    btnResp.disabled = true;
    btnResp.textContent = '2.0s';

    clearInterval(this.deathRespawnTimer);
    this.deathRespawnTimer = setInterval(() => {
      const rem = (this.canRespawnAt - performance.now()) / 1000;
      if (rem <= 0) {
        clearInterval(this.deathRespawnTimer);
        btnResp.disabled = false;
        btnResp.textContent = 'RESPAWN';
      } else {
        btnResp.textContent = `${rem.toFixed(1)}s`;
      }
    }, 100);

    document.getElementById('death-dock').classList.remove('hidden');
  }

  _syncClassTeamBar() {
    const isTdm = this.roomInfo?.mode === 'tdm';
    const bar = document.getElementById('class-team-bar');
    bar.classList.toggle('hidden', !isTdm);
    if (isTdm) {
      document.getElementById('btn-pick-blue').classList.toggle('active', this.myTeam === 'blue');
      document.getElementById('btn-pick-red').classList.toggle('active', this.myTeam === 'red');
    }
  }

  _openClassSelect() {
    if (this.viewRig) {
      this.camera.remove(this.viewRig);
      this.viewRig = null;
    }
    this._syncClassTeamBar();
    document.getElementById('class-screen').classList.remove('hidden');
  }

  _bindPauseUI() {
    document.getElementById('btn-resume').addEventListener('click', () => {
      this._showPause(false);
      this.controls.lockPointer();
    });
    document.getElementById('btn-leave').addEventListener('click', () => {
      this.leaveRoom();
    });
    document.getElementById('btn-class-leave').addEventListener('click', () => {
      this.leaveRoom();
    });
    document.getElementById('btn-death-leave').addEventListener('click', () => {
      this.leaveRoom();
    });
    document.getElementById('btn-over-leave').addEventListener('click', () => {
      this.leaveRoom();
    });
    document.getElementById('btn-respawn').addEventListener('click', () => {
      if (performance.now() >= this.canRespawnAt && !this.matchOver) {
        this.net.send({ type: 'select_weapon', weapon: this.pendingWeapon || this.myWeapon });
      }
    });
    document.getElementById('btn-customize-mobile').addEventListener('click', () => {
      this._showPause(false);
      this.controls.setEditMode(true);
    });
    document.getElementById('btn-switch-team').addEventListener('click', () => {
      const next = this.myTeam === 'blue' ? 'red' : 'blue';
      this.net.send({ type: 'switch_team', team: next });
    });
    document.getElementById('sens-slider').addEventListener('input', (e) => {
      const mult = Number(e.target.value);
      this.controls.sensitivity = 0.002 * mult;
      this.controls.touchSensitivity = 0.0038 * mult;
    });
  }

  _showPause(show) {
    if (show) {
      this._renderScoreboard('score-tbody');
      document.getElementById('pause-screen').classList.remove('hidden');
    } else {
      document.getElementById('pause-screen').classList.add('hidden');
    }
  }

  _renderScoreboard(tbodyId) {
    const tbody = document.getElementById(tbodyId);
    tbody.innerHTML = '';
    const rows = Array.from(this.lastSnapPlayers.values()).sort((a, b) => b.k - a.k || a.d - b.d);
    for (const p of rows) {
      const tr = document.createElement('tr');
      const tm = p.tm === 'ffa' ? '-' : p.tm.toUpperCase();
      const tg = p.tg ? `<span class="p-tag">[${this._esc(p.tg)}]</span>` : '';
      tr.innerHTML = `<td>${tg}${this._esc(p.n)}${p.id === this.net.myId ? ' *' : ''}</td><td>${tm}</td><td>${p.k}</td><td>${p.d}</td>`;
      tbody.appendChild(tr);
    }
  }

  _equipViewmodel(weaponId) {
    if (this.viewRig) {
      this.camera.remove(this.viewRig);
    }
    const { root, flash } = buildFirstPersonRig(weaponId);
    root.position.set(0.24, -0.22, -0.44);
    this.camera.add(root);
    this.viewRig = root;
    this.viewMuzzleFlash = flash;

    const w = this.config.weapons[weaponId];
    document.getElementById('hud-weapon-name').textContent = w.name;
    document.getElementById('hud-weapon-svg').innerHTML = WEAPON_SVGS[weaponId] || '';
    document.getElementById('hud-ammo-max').textContent = w.magSize;
    document.getElementById('reload-bar-wrap').classList.add('hidden');
  }

  _updateHudHealth(hp) {
    document.getElementById('hud-hp-num').textContent = Math.max(0, hp);
    const fill = document.getElementById('hud-hp-fill');
    fill.style.width = `${Math.max(0, Math.min(100, hp))}%`;
    fill.style.backgroundColor = hp <= 30 ? '#ef4444' : '#ffffff';
  }

  _updateHudAmmo() {
    document.getElementById('hud-ammo').textContent = this.ammo;
  }

  _updateScopeUI(ads) {
    const w = this.config?.weapons[this.myWeapon];
    const activeAds = Boolean(ads && this.alive && this.reloadingUntil <= performance.now());
    const showScope = activeAds && Boolean(w?.hasScope);
    const showRedDot = activeAds && Boolean(w?.hasRedDot);
    document.getElementById('scope-overlay').classList.toggle('hidden', !showScope);
    document.getElementById('red-dot-overlay').classList.toggle('hidden', !showRedDot);
    document.getElementById('crosshair').classList.toggle('hidden', showScope || showRedDot);
    if (!ads) {
      document.getElementById('btn-ads')?.classList.remove('active');
    }
    if (this.viewRig) {
      this.viewRig.visible = !showScope;
    }
  }

  _tryReload() {
    if (!this.alive || this.reloadingUntil > performance.now()) return;
    const w = this.config.weapons[this.myWeapon];
    if (this.ammo >= w.magSize) return;
    this.net.send({ type: 'reload' });
  }

  _tryShoot(isInitialClick = false) {
    if (!this.alive || this.matchOver) return;
    const now = performance.now();
    const w = this.config.weapons[this.myWeapon];
    if (!w) return;
    if (!isInitialClick && !w.auto) return;
    if (this.reloadingUntil > now) return;
    if (this.ammo <= 0) {
      this._tryReload();
      return;
    }
    if (now < this.nextFireAt) return;

    this.nextFireAt = now + w.fireInterval * 1000;
    this.ammo = Math.max(0, this.ammo - 1);
    this._updateHudAmmo();

    // Compute camera world origin & forward rays
    const ox = this.pos.x;
    const oy = this.pos.y + this.eyeHeight;
    const oz = this.pos.z;

    const fwd = new THREE.Vector3(0, 0, -1).applyEuler(new THREE.Euler(this.pitch, this.yaw, 0, 'YXZ')).normalize();
    const right = new THREE.Vector3(1, 0, 0).applyEuler(new THREE.Euler(this.pitch, this.yaw, 0, 'YXZ')).normalize();
    const up = new THREE.Vector3().crossVectors(right, fwd).normalize();

    const baseSpread = this.controls.adsHeld ? w.spreadAds : w.spreadHip;
    const spread = baseSpread * (this.controls.crouching ? 0.72 : 1.0);
    const rays = [];
    for (let i = 0; i < w.pellets; i++) {
      const rx = (Math.random() - 0.5) * 2 * spread;
      const ry = (Math.random() - 0.5) * 2 * spread;
      const dir = fwd.clone().addScaledVector(right, rx).addScaledVector(up, ry).normalize();
      rays.push([+dir.x.toFixed(5), +dir.y.toFixed(5), +dir.z.toFixed(5)]);

      // Local client tracer + wall impact spark
      const dist = rayMapDistanceClient(this.config.map, ox, oy, oz, dir.x, dir.y, dir.z, w.range);
      const startPt = new THREE.Vector3(ox, oy - 0.12, oz).addScaledVector(right, 0.14).addScaledVector(fwd, 0.5);
      const endPt = new THREE.Vector3(ox, oy, oz).addScaledVector(dir, dist);
      this._spawnTracer(startPt, endPt, this.myWeapon === 'sniper');
      if (dist < w.range - 0.5) {
        this._spawnImpactSparks(endPt, false);
      }
    }

    this.net.send({
      type: 'shoot',
      ox: +ox.toFixed(3),
      oy: +oy.toFixed(3),
      oz: +oz.toFixed(3),
      rays,
    });

    // Local FX: sound, muzzle flash + light, shell casing, recoil
    sound.playShot(this.myWeapon, 0);
    this.muzzleFlashUntil = now + 55;
    this._spawnShellCasing(right, up, fwd);
    this.recoilOffset = Math.min(0.11, this.recoilOffset + 0.045);
    this.pitch = Math.min(1.54, this.pitch + w.recoilPitch * (this.controls.adsHeld ? 0.65 : 1.0));
    this.yaw += (Math.random() - 0.5) * w.recoilYaw;
  }

  _spawnTracer(start, end, heavy) {
    const geo = new THREE.BufferGeometry().setFromPoints([start, end]);
    const mat = new THREE.LineBasicMaterial({
      color: heavy ? '#ffe28a' : '#ffcf70',
      transparent: true,
      opacity: heavy ? 0.85 : 0.55,
    });
    const line = new THREE.Line(geo, mat);
    this.scene.add(line);
    this.tracers.push({ line, mat, life: heavy ? 0.16 : 0.07 });
  }

  _spawnImpactSparks(point, isBlood) {
    const count = this.controls?.isTouchDevice ? 3 : 5;
    const color = isBlood ? '#ef4444' : '#ffcf75';
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.95 });
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.055, 0.055), mat);
      mesh.position.copy(point);
      this.scene.add(mesh);
      this.particles.push({
        mesh,
        mat,
        vel: new THREE.Vector3((Math.random() - 0.5) * 5, 1.5 + Math.random() * 3.2, (Math.random() - 0.5) * 5),
        life: 0.24,
        maxLife: 0.24,
        gravity: 14,
      });
    }
  }

  _spawnShellCasing(right, up, fwd) {
    if (this.myWeapon === 'shotgun') return;
    const mat = new THREE.MeshStandardMaterial({ color: '#d4a644', roughness: 0.35, metalness: 0.85, transparent: true, opacity: 1 });
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.032, 6), mat);
    mesh.position
      .set(this.pos.x, this.pos.y + this.eyeHeight - 0.12, this.pos.z)
      .addScaledVector(right, 0.26)
      .addScaledVector(fwd, 0.32);
    this.scene.add(mesh);
    const vel = right.clone().multiplyScalar(2.2 + Math.random() * 1.1)
      .addScaledVector(up, 1.8 + Math.random() * 0.8)
      .addScaledVector(fwd, (Math.random() - 0.5) * 0.8);
    this.particles.push({
      mesh,
      mat,
      vel,
      spin: new THREE.Vector3(12, 16, 10),
      life: 0.48,
      maxLife: 0.48,
      gravity: 14,
    });
  }

  _spawnSlideDust() {
    if (this.particles.length > 45) return;
    const mat = new THREE.MeshBasicMaterial({ color: '#d9b58f', transparent: true, opacity: 0.45 });
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.14, 0.18), mat);
    mesh.position.set(this.pos.x + (Math.random() - 0.5) * 0.4, this.pos.y + 0.12, this.pos.z + (Math.random() - 0.5) * 0.4);
    this.scene.add(mesh);
    this.particles.push({
      mesh,
      mat,
      vel: new THREE.Vector3((Math.random() - 0.5) * 1.2, 0.8 + Math.random() * 0.7, (Math.random() - 0.5) * 1.2),
      life: 0.32,
      maxLife: 0.32,
      gravity: 0.5,
    });
  }

  _pushKillFeed(msg) {
    const feed = document.getElementById('kill-feed');
    const div = document.createElement('div');
    div.className = 'kf-item';
    const wShort = this.config.weapons[msg.weapon]?.shortName || msg.weapon.toUpperCase();
    const kCol = msg.killerTeam === 'blue' ? '#60a5fa' : msg.killerTeam === 'red' ? '#f87171' : '#ffffff';
    const vCol = msg.victimTeam === 'blue' ? '#60a5fa' : msg.victimTeam === 'red' ? '#f87171' : '#ffffff';
    div.innerHTML = `<span style="color:${kCol}">${this._esc(msg.killer)}</span><span class="kf-w">[${wShort}${msg.hs ? ' HS' : ''}]</span><span style="color:${vCol}">${this._esc(msg.victim)}</span>`;
    feed.prepend(div);
    while (feed.children.length > 4) feed.lastChild.remove();
    setTimeout(() => div.remove(), 5500);
  }

  _clearRemotes() {
    for (const m of this.remoteMeshes.values()) {
      this.scene.remove(m.root);
    }
    this.remoteMeshes.clear();
  }

  _stepLocalPlayer(dt, nowMs) {
    const cfg = this.config.player;
    const w = this.config.weapons[this.myWeapon];

    // Look
    const { dy, dp } = this.controls.consumeLook();
    const scopeSensScale = this.controls.adsHeld && w?.hasScope ? 0.42 : 1.0;
    this.yaw += dy * scopeSensScale;
    this.pitch = Math.max(-1.54, Math.min(1.54, this.pitch + dp * scopeSensScale));

    // Slide check
    const wantSlide = this.controls.consumeSlide();
    if (wantSlide && this.grounded && nowMs > this.slideCooldownUntil) {
      const { strafe, forward } = this.controls.getMoveInput();
      const sinY = Math.sin(this.yaw);
      const cosY = Math.cos(this.yaw);
      const dirX = -sinY * forward + cosY * strafe;
      const dirZ = -cosY * forward - sinY * strafe;
      if (Math.hypot(dirX, dirZ) > 0.1) {
        this.slideDir.set(dirX, 0, dirZ).normalize();
      } else {
        this.slideDir.set(-sinY, 0, -cosY).normalize();
      }
      this.slidingUntil = nowMs + cfg.slideDuration * 1000;
      this.slideCooldownUntil = nowMs + (cfg.slideDuration + cfg.slideCooldown) * 1000;
      this.controls.setCrouch(false);
    }

    const isSliding = nowMs < this.slidingUntil;
    const isCrouching = !isSliding && this.controls.crouching;
    document.getElementById('slide-indicator').classList.toggle('sliding', isSliding);
    if (isSliding && Math.random() < 0.35) {
      this._spawnSlideDust();
    }

    const { strafe, forward } = this.controls.getMoveInput();
    const sinY = Math.sin(this.yaw);
    const cosY = Math.cos(this.yaw);
    const moveDirX = -sinY * forward + cosY * strafe;
    const moveDirZ = -cosY * forward - sinY * strafe;

    const baseMult = this.controls.adsHeld ? w.adsMoveMult : w.moveMult;
    const speedMult = baseMult * (isCrouching ? 0.62 : 1.0);
    if (isSliding) {
      this.vel.x = this.slideDir.x * cfg.slideSpeed;
      this.vel.z = this.slideDir.z * cfg.slideSpeed;
    } else {
      const targetVx = moveDirX * cfg.walkSpeed * speedMult;
      const targetVz = moveDirZ * cfg.walkSpeed * speedMult;
      const accel = this.grounded ? 16 : 6;
      const blend = Math.min(1, accel * dt);
      this.vel.x += (targetVx - this.vel.x) * blend;
      this.vel.z += (targetVz - this.vel.z) * blend;
    }

    if (this.controls.consumeJump() && this.grounded) {
      this.vel.y = cfg.jumpVel;
      this.grounded = false;
      this.slidingUntil = 0;
      this.controls.setCrouch(false);
    }

    this.vel.y -= cfg.gravity * dt;

    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.z * dt;
    this.pos.y += this.vel.y * dt;

    const pHeight = (isSliding || isCrouching) ? cfg.slideHeight : cfg.height;
    resolveCollisions(this.config.map, this.pos, cfg.radius, pHeight);

    const groundY = getGroundHeight(this.config.map, this.pos.x, this.pos.y, this.pos.z, cfg.radius);
    if (this.vel.y <= 0 && this.pos.y <= groundY + 0.01) {
      this.pos.y = groundY;
      this.vel.y = 0;
      this.grounded = true;
    } else {
      this.grounded = false;
    }

    // Smooth camera eye height
    const targetEye = (isSliding || isCrouching) ? cfg.slideEyeHeight : cfg.eyeHeight;
    this.eyeHeight += (targetEye - this.eyeHeight) * Math.min(1, 14 * dt);

    // Subtle movement bob & footstep audio
    const horizSpeed = Math.hypot(this.vel.x, this.vel.z);
    if (this.grounded && horizSpeed > 1.2 && !isSliding) {
      this.bobPhase += dt * horizSpeed * 1.35;
      this.stepTimer -= dt;
      if (this.stepTimer <= 0) {
        sound.playStep();
        this.stepTimer = 0.36;
      }
    }

    // Camera FOV interpolation (ADS / Scope)
    const targetFov = this.controls.adsHeld && this.reloadingUntil <= nowMs ? w.adsFov : 74;
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, 15 * dt);
      this.camera.updateProjectionMatrix();
    }

    // Sync local HP from authoritative snapshot
    const meSnap = this.lastSnapPlayers.get(this.net.myId);
    if (meSnap && meSnap.al === 1 && meSnap.hp !== this.hp) {
      this.hp = meSnap.hp;
      this._updateHudHealth(this.hp);
    }

    // Continuous auto-fire
    if (this.controls.firing) {
      this._tryShoot(false);
    }

    // Reload bar animation
    if (this.reloadingUntil > nowMs) {
      const left = (this.reloadingUntil - nowMs) / (this.reloadDuration * 1000);
      document.getElementById('reload-bar-fill').style.width = `${Math.round((1 - left) * 100)}%`;
    }

    // Viewmodel animation (ADS centering, bob, recoil, reload tilt)
    if (this.viewRig) {
      this.recoilOffset *= Math.max(0, 1 - 16 * dt);
      const bobX = Math.cos(this.bobPhase * 0.5) * 0.008 * Math.min(1, horizSpeed / 6);
      const bobY = Math.abs(Math.sin(this.bobPhase)) * 0.01 * Math.min(1, horizSpeed / 6);
      const isReload = this.reloadingUntil > nowMs;
      const targetX = this.controls.adsHeld && !w.hasScope && !isReload ? 0.0 : 0.24;
      const targetY = isReload ? -0.38 : this.controls.adsHeld && !w.hasScope ? (w.hasRedDot ? -0.19 : -0.17) : -0.22;
      const targetZ = -0.44 + this.recoilOffset;
      this.viewRig.position.x += (targetX + bobX - this.viewRig.position.x) * Math.min(1, 16 * dt);
      this.viewRig.position.y += (targetY - bobY - this.viewRig.position.y) * Math.min(1, 16 * dt);
      this.viewRig.position.z += (targetZ - this.viewRig.position.z) * Math.min(1, 22 * dt);
      this.viewRig.rotation.x = isReload ? -0.45 : this.recoilOffset * 2.2;
      this.viewRig.rotation.z = isSliding ? 0.16 : 0;

      if (this.viewMuzzleFlash) {
        const flashOn = nowMs < this.muzzleFlashUntil;
        this.viewMuzzleFlash.userData.mat.opacity = flashOn ? 0.92 : 0;
        this.viewMuzzleFlash.rotation.z = Math.random() * Math.PI;
        this.viewMuzzleFlash.scale.setScalar(0.85 + Math.random() * 0.5);
        if (this.muzzleLight) {
          this.muzzleLight.intensity = flashOn ? 3.5 : 0;
        }
      }
    }

    // Dynamic crosshair spread feedback
    const ch = document.getElementById('crosshair');
    if (ch) {
      const spreadScale = this.controls.adsHeld ? 0.72 : 1.0 + Math.min(0.55, horizSpeed * 0.05) + this.recoilOffset * 4.5;
      ch.style.transform = `scale(${spreadScale.toFixed(2)})`;
    }

    // Apply camera transform
    this.camera.position.set(this.pos.x, this.pos.y + this.eyeHeight, this.pos.z);
    this.camera.rotation.y = this.yaw;
    this.camera.rotation.x = this.pitch;
    this.camera.rotation.z = 0;

    // Network state send at 20 Hz
    if (nowMs - this.lastNetSend >= 48) {
      this.lastNetSend = nowMs;
      this.net.sendState({
        x: this.pos.x,
        y: this.pos.y,
        z: this.pos.z,
        vx: this.vel.x,
        vz: this.vel.z,
        yaw: this.yaw,
        pitch: this.pitch,
        sliding: isSliding,
        crouching: isCrouching,
        scoped: this.controls.adsHeld,
      });
    }
  }

  _updateRemotePlayers(dt, nowSec, nowMs) {
    const interp = this.net.getInterpolatedPlayers();
    if (!interp) return;

    for (const [id, p] of interp.entries()) {
      if (id === this.net.myId) continue;
      let rm = this.remoteMeshes.get(id);
      if (!rm) {
        rm = buildThirdPersonPlayer(p.tm, p.w, p.n, p.sk || 'default', p.tg || '');
        this.scene.add(rm.root);
        this.remoteMeshes.set(id, rm);
      }

      if (p.al !== 1) {
        if (rm.dyingUntil > nowMs) {
          const frac = 1 - (rm.dyingUntil - nowMs) / 500;
          rm.root.visible = true;
          rm.bodyGroup.scale.y = 1.0;
          rm.bodyGroup.rotation.x = -frac * (Math.PI * 0.48);
          rm.bodyGroup.position.y = -frac * 0.18;
        } else {
          rm.root.visible = false;
        }
        continue;
      }

      rm.dyingUntil = 0;
      rm.root.visible = true;
      rm.sprite.visible = true;
      rm.bodyGroup.position.y = 0;
      rm.root.position.set(p.x, p.y, p.z);
      rm.root.rotation.y = p.yw;
      rm.aimGroup.rotation.x = p.pt;
      rm.setWeapon(p.w);
      rm.updateLabel(p.n, p.hp, p.tm, p.tg || '');

      // Slide / Crouch / Leg walk cycle
      if (p.sl) {
        rm.bodyGroup.scale.y = 0.65;
        rm.bodyGroup.rotation.x = 0.25;
      } else if (p.cr) {
        rm.bodyGroup.scale.y = 0.68;
        rm.bodyGroup.rotation.x = 0.08;
      } else {
        rm.bodyGroup.scale.y = 1.0;
        rm.bodyGroup.rotation.x = 0;
        const speed = Math.hypot(p.vx, p.vz);
        const swing = speed > 0.6 ? Math.sin(nowSec * 11) * 0.55 * Math.min(1, speed / 7) : 0;
        rm.legL.rotation.x = swing;
        rm.legR.rotation.x = -swing;
      }
    }

    for (const [id, rm] of this.remoteMeshes.entries()) {
      if (!interp.has(id)) {
        this.scene.remove(rm.root);
        this.remoteMeshes.delete(id);
      }
    }
  }

  _loop(nowMs) {
    const dt = Math.min(0.05, Math.max(0.001, (nowMs - this.lastFrameTime) / 1000));
    this.lastFrameTime = nowMs;

    if (this.alive) {
      this._stepLocalPlayer(dt, nowMs);
    } else {
      // Gentle scenic flyover orbit for Lobby / Select Class / Death Cam
      const t = nowMs * 0.00018;
      this.camera.fov = 70;
      this.camera.rotation.z = 0;
      this.camera.position.set(Math.sin(t) * 18, 9.5, Math.cos(t) * 24);
      this.camera.lookAt(2, 2.2, 0);
    }

    if (this.roomInfo) {
      this._updateRemotePlayers(dt, nowMs / 1000, nowMs);
    }

    // Update bullet tracers
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const tr = this.tracers[i];
      tr.life -= dt;
      if (tr.life <= 0) {
        this.scene.remove(tr.line);
        tr.line.geometry.dispose();
        tr.mat.dispose();
        this.tracers.splice(i, 1);
      } else {
        tr.mat.opacity = Math.min(1, tr.life * 8);
      }
    }

    // Update particles (sparks, shell casings, slide dust)
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.scene.remove(p.mesh);
        p.mesh.geometry.dispose();
        p.mat.dispose();
        this.particles.splice(i, 1);
      } else {
        p.vel.y -= p.gravity * dt;
        p.mesh.position.addScaledVector(p.vel, dt);
        if (p.spin) {
          p.mesh.rotation.x += p.spin.x * dt;
          p.mesh.rotation.y += p.spin.y * dt;
        }
        p.mat.opacity = Math.max(0, (p.life / p.maxLife) * 0.9);
      }
    }

    this.renderer.render(this.scene, this.camera);
    requestAnimationFrame((t) => this._loop(t));
  }

  _esc(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
}

const app = new GameApp();
app.init();
