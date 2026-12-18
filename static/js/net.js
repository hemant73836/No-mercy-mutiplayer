export class NetClient {
  constructor(handlers) {
    this.handlers = handlers || {};
    this.ws = null;
    this.connected = false;
    this.myId = null;
    this.rtt = 40;
    this.snapshots = []; // { recvTime, data }
    this.interpDelayMs = 85;
    this._pingTimer = null;
    this._seq = 0;
  }

  connect(roomCode, name, team = 'auto', tag = '') {
    this.disconnect();
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${proto}//${location.host}/ws/${encodeURIComponent(roomCode)}?name=${encodeURIComponent(name)}&team=${encodeURIComponent(team)}&tag=${encodeURIComponent(tag)}`;
    this.ws = new WebSocket(url);

    this.ws.onopen = () => {
      this.connected = true;
      this.send({ type: 'ping', t: performance.now() });
      this._pingTimer = setInterval(() => {
        if (this.connected) {
          this.send({ type: 'ping', t: performance.now() });
        }
      }, 2000);
    };

    this.ws.onmessage = (ev) => {
      let msg;
      try {
        msg = JSON.parse(ev.data);
      } catch {
        return;
      }
      const now = performance.now();

      if (msg.type === 'pong') {
        if (typeof msg.t === 'number') {
          const sample = Math.max(2, now - msg.t);
          this.rtt = Math.round(this.rtt * 0.6 + sample * 0.4);
          // Adapt interpolation buffer slightly for high-jitter connections
          this.interpDelayMs = Math.max(75, Math.min(145, 65 + this.rtt * 0.25));
          this.send({ type: 'rtt', ms: this.rtt });
          this.handlers.onPing?.(this.rtt);
        }
        return;
      }

      if (msg.type === 'welcome') {
        this.myId = msg.id;
        this.handlers.onWelcome?.(msg);
        return;
      }

      if (msg.type === 'snap') {
        const byId = new Map();
        for (const p of msg.pl) byId.set(p.id, p);
        this.snapshots.push({ recvTime: now, tl: msg.tl, sc: msg.sc, players: byId });
        if (this.snapshots.length > 24) this.snapshots.shift();
        this.handlers.onSnapMeta?.(msg);
        return;
      }

      this.handlers.onEvent?.(msg);
    };

    this.ws.onclose = (ev) => {
      this.connected = false;
      if (this._pingTimer) {
        clearInterval(this._pingTimer);
        this._pingTimer = null;
      }
      this.handlers.onClose?.(ev);
    };
  }

  disconnect() {
    if (this._pingTimer) {
      clearInterval(this._pingTimer);
      this._pingTimer = null;
    }
    const wasOpen = Boolean(this.ws);
    if (this.ws) {
      this.ws.onclose = null;
      this.ws.onmessage = null;
      try {
        this.ws.close();
      } catch {}
      this.ws = null;
    }
    this.connected = false;
    this.snapshots = [];
    if (wasOpen) {
      this.handlers.onClose?.({ code: 1000, reason: 'manual_leave' });
    }
  }

  send(obj) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(obj));
    }
  }

  sendState(state) {
    this._seq += 1;
    this.send({
      type: 'state',
      seq: this._seq,
      x: +state.x.toFixed(3),
      y: +state.y.toFixed(3),
      z: +state.z.toFixed(3),
      vx: +state.vx.toFixed(2),
      vz: +state.vz.toFixed(2),
      yw: +state.yaw.toFixed(4),
      pt: +state.pitch.toFixed(4),
      sl: state.sliding ? 1 : 0,
      cr: state.crouching ? 1 : 0,
      sc: state.scoped ? 1 : 0,
    });
  }

  getInterpolatedPlayers() {
    if (this.snapshots.length === 0) return null;
    const renderTime = performance.now() - this.interpDelayMs;
    const snaps = this.snapshots;

    if (renderTime <= snaps[0].recvTime) {
      return snaps[0].players;
    }
    if (renderTime >= snaps[snaps.length - 1].recvTime) {
      return snaps[snaps.length - 1].players;
    }

    for (let i = 0; i < snaps.length - 1; i++) {
      const s0 = snaps[i];
      const s1 = snaps[i + 1];
      if (renderTime >= s0.recvTime && renderTime <= s1.recvTime) {
        const span = s1.recvTime - s0.recvTime;
        const t = span > 0.01 ? (renderTime - s0.recvTime) / span : 0;
        const out = new Map();
        for (const [id, p1] of s1.players.entries()) {
          const p0 = s0.players.get(id);
          if (!p0 || p0.al === 0 || p1.al === 0) {
            out.set(id, p1);
            continue;
          }
          // Shortest angle interpolation for yaw
          let dyw = p1.yw - p0.yw;
          while (dyw > Math.PI) dyw -= Math.PI * 2;
          while (dyw < -Math.PI) dyw += Math.PI * 2;
          out.set(id, {
            ...p1,
            x: p0.x + (p1.x - p0.x) * t,
            y: p0.y + (p1.y - p0.y) * t,
            z: p0.z + (p1.z - p0.z) * t,
            yw: p0.yw + dyw * t,
            pt: p0.pt + (p1.pt - p0.pt) * t,
          });
        }
        return out;
      }
    }
    return snaps[snaps.length - 1].players;
  }
}
