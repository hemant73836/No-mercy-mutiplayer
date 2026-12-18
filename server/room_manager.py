import asyncio
import math
import random
import string
import time
from collections import deque
from dataclasses import dataclass, field
from typing import Dict, List, Optional

from fastapi import WebSocket

from .physics import (
    PLAYER_CFG,
    SPAWNS,
    WEAPONS,
    clamp_position,
    ray_map_distance,
    ray_player_hit,
    resolve_bot_move,
)

TICK_RATE = 20
TICK_DT = 1.0 / TICK_RATE
MATCH_DURATION = 300.0  # 5:00
RESPAWN_DELAY = 2.0

BOT_NAMES = ["Bot_Alpha", "Bot_Viper", "Bot_Ghost", "Bot_Titan", "Bot_Nova"]
BOT_ARCHETYPES = [
    {"skin": "recon", "tag": "RCN", "weapons": ("ar", "smg")},
    {"skin": "heavy", "tag": "HVY", "weapons": ("shotgun", "ar")},
    {"skin": "ghost", "tag": "SNPR", "weapons": ("sniper", "smg")},
]
BOT_DIFFICULTY = {
    "easy": {"speed": 0.45, "reaction": 0.70, "aim_err": 0.14, "hs_prob": 0.05, "fire_slow": 1.75},
    "medium": {"speed": 0.62, "reaction": 0.36, "aim_err": 0.068, "hs_prob": 0.14, "fire_slow": 1.30},
    "hard": {"speed": 0.80, "reaction": 0.18, "aim_err": 0.028, "hs_prob": 0.26, "fire_slow": 1.05},
}
BOT_WAYPOINTS = [
    (-14.0, 0.0, -24.0),
    (-11.5, 0.0, -10.0),
    (-11.5, 0.0, 10.0),
    (-14.0, 0.0, 24.0),
    (-2.5, 0.0, -24.0),
    (-2.5, 0.0, -6.0),
    (2.5, 0.0, -3.0),
    (2.5, 0.0, 3.0),
    (-2.5, 0.0, 6.0),
    (-2.5, 0.0, 24.0),
    (11.5, 0.0, -15.0),
    (11.5, 0.0, -3.0),
    (16.5, 0.0, -15.0),
    (16.5, 0.0, 0.0),
    (16.5, 0.0, 15.0),
    (11.5, 0.0, 15.0),
    (2.0, 0.0, -32.0),
    (2.0, 0.0, 32.0),
]


@dataclass
class PlayerState:
    id: str
    name: str
    ws: Optional[WebSocket]
    team: str = "ffa"  # "ffa", "blue", "red"
    weapon: str = "ar"
    is_bot: bool = False
    skin: str = "default"
    tag: str = ""
    x: float = 0.0
    y: float = 0.0
    z: float = 0.0
    vx: float = 0.0
    vy: float = 0.0
    vz: float = 0.0
    yaw: float = 0.0
    pitch: float = 0.0
    hp: int = 100
    alive: bool = False
    sliding: bool = False
    crouching: bool = False
    scoped: bool = False
    ammo: int = 30
    reloading_until: float = 0.0
    next_fire_at: float = 0.0
    death_at: float = 0.0
    last_damage_at: float = 0.0
    spawn_protect_until: float = 0.0
    kills: int = 0
    deaths: int = 0
    rtt: float = 0.04
    last_input_seq: int = 0
    history: deque = field(default_factory=lambda: deque(maxlen=30))
    # Bot AI state
    bot_wp: Optional[tuple] = None
    bot_wp_until: float = 0.0
    bot_strafe: float = 1.0
    bot_strafe_flip: float = 0.0
    bot_target_id: Optional[str] = None
    bot_spotted_at: float = 0.0
    bot_archetype_idx: int = 0

    def to_net(self) -> dict:
        return {
            "id": self.id,
            "n": self.name,
            "tm": self.team,
            "sk": self.skin,
            "tg": self.tag,
            "w": self.weapon,
            "x": round(self.x, 3),
            "y": round(self.y, 3),
            "z": round(self.z, 3),
            "vx": round(self.vx, 2),
            "vz": round(self.vz, 2),
            "yw": round(self.yaw, 3),
            "pt": round(self.pitch, 3),
            "hp": self.hp,
            "al": 1 if self.alive else 0,
            "sl": 1 if self.sliding else 0,
            "cr": 1 if self.crouching else 0,
            "sc": 1 if self.scoped else 0,
            "am": self.ammo,
            "rl": 1 if self.reloading_until > time.monotonic() else 0,
            "k": self.kills,
            "d": self.deaths,
        }


class GameRoom:
    def __init__(self, code: str, mode: str = "ffa", team_a: int = 6, team_b: int = 6, difficulty: str = "medium", wait_for_players: bool = False):
        self.code = code
        self.mode = mode if mode in ("ffa", "tdm", "bots") else "ffa"
        self.difficulty = difficulty if difficulty in BOT_DIFFICULTY else "medium"
        self.team_a = max(1, min(6, int(team_a)))
        self.team_b = max(1, min(6, int(team_b)))
        self.max_players = 1 if self.mode == "bots" else (6 if self.mode == "ffa" else (self.team_a + self.team_b))
        self.players: Dict[str, PlayerState] = {}
        self.scores = {"blue": 0, "red": 0}
        self.score_limit = 40 if self.mode == "bots" else (25 if self.mode == "ffa" else max(15, 10 * max(self.team_a, self.team_b)))
        self.started = True if self.mode == "bots" else (not wait_for_players)
        self.host_id: Optional[str] = None
        self.match_start = time.monotonic()
        self.match_over_until = 0.0
        self.winner_text = ""
        self._task: Optional[asyncio.Task] = None
        self._last_empty_at = time.monotonic()

        if self.mode == "bots" or (self.mode == "tdm" and self.team_a >= 2 and self.team_b >= 2):
            self._rebalance_bots_sync()

    def lobby_roster(self) -> List[dict]:
        return [
            {"id": p.id, "n": p.name, "tg": p.tag, "isHost": p.id == self.host_id}
            for p in self.players.values()
            if not p.is_bot
        ]

    async def broadcast_lobby(self):
        await self.broadcast({
            "type": "room_lobby",
            "code": self.code,
            "hostId": self.host_id,
            "started": self.started,
            "players": self.lobby_roster(),
        })

    def _rebalance_bots_sync(self):
        removed = []
        if self.mode == "bots":
            humans = self.human_count
            target_bots = max(0, min(5, 6 - max(1, humans))) if humans > 0 else 5
            current_bots = [pid for pid, p in self.players.items() if p.is_bot]
            while len(current_bots) > target_bots:
                bid = current_bots.pop()
                self.players.pop(bid, None)
                removed.append(bid)
            idx = 1
            while len(current_bots) < target_bots:
                bid = f"bot_{idx}"
                if bid not in self.players:
                    bname = BOT_NAMES[(idx - 1) % len(BOT_NAMES)]
                    arch = BOT_ARCHETYPES[(idx - 1) % len(BOT_ARCHETYPES)]
                    bot = PlayerState(
                        id=bid, name=bname, ws=None, team="ffa", is_bot=True,
                        skin=arch["skin"], tag=arch["tag"],
                        bot_archetype_idx=(idx - 1) % len(BOT_ARCHETYPES), rtt=0.0,
                    )
                    self.players[bid] = bot
                    self.spawn_player(bot, random.choice(arch["weapons"]))
                    current_bots.append(bid)
                idx += 1
            return removed

        if self.mode == "tdm" and self.team_a >= 2 and self.team_b >= 2:
            for team_key, prefix, b_names in (("blue", "bot_b", ("Bot_Blue1", "Bot_Blue2")), ("red", "bot_r", ("Bot_Red1", "Bot_Red2"))):
                h_cnt = sum(1 for p in self.players.values() if p.team == team_key and not p.is_bot)
                want_bots = max(0, 2 - h_cnt)
                cur = [pid for pid, p in self.players.items() if p.is_bot and p.team == team_key]
                while len(cur) > want_bots:
                    bid = cur.pop()
                    self.players.pop(bid, None)
                    removed.append(bid)
                idx = 1
                while len(cur) < want_bots:
                    bid = f"{prefix}_{idx}"
                    if bid not in self.players:
                        arch = BOT_ARCHETYPES[(idx - 1) % len(BOT_ARCHETYPES)]
                        bot = PlayerState(
                            id=bid, name=b_names[(idx - 1) % len(b_names)], ws=None, team=team_key,
                            is_bot=True, skin=arch["skin"], tag=arch["tag"],
                            bot_archetype_idx=(idx - 1) % len(BOT_ARCHETYPES), rtt=0.0,
                        )
                        self.players[bid] = bot
                        self.spawn_player(bot, random.choice(arch["weapons"]))
                        cur.append(bid)
                    idx += 1
        return removed

    async def rebalance_bots(self):
        removed = self._rebalance_bots_sync()
        for bid in removed:
            await self.broadcast({"type": "player_left", "id": bid})

    @property
    def human_count(self) -> int:
        return sum(1 for p in self.players.values() if not p.is_bot)

    @property
    def format_label(self) -> str:
        if self.mode == "bots":
            return f"OFFLINE · {self.difficulty.upper()}"
        return "ONLINE"

    def start_loop(self):
        try:
            asyncio.get_running_loop()
        except RuntimeError:
            return
        if self._task is None or self._task.done():
            self._task = asyncio.create_task(self._run_loop())

    def stop_loop(self):
        if self._task and not self._task.done():
            self._task.cancel()

    def can_join_team(self, desired_team: str) -> Optional[str]:
        if self.mode in ("ffa", "bots"):
            if self.human_count >= self.max_players:
                return None
            return "ffa"

        blue_cnt = sum(1 for p in self.players.values() if p.team == "blue" and not p.is_bot)
        red_cnt = sum(1 for p in self.players.values() if p.team == "red" and not p.is_bot)
        if desired_team == "blue" and blue_cnt < self.team_a:
            return "blue"
        if desired_team == "red" and red_cnt < self.team_b:
            return "red"
        blue_open = self.team_a - blue_cnt
        red_open = self.team_b - red_cnt
        if blue_open <= 0 and red_open <= 0:
            return None
        if blue_open > 0 and red_open > 0:
            return "blue" if (blue_cnt / self.team_a) <= (red_cnt / self.team_b) else "red"
        return "blue" if blue_open > 0 else "red"

    def pick_spawn(self, team: str, exclude_id: str) -> dict:
        pool = SPAWNS["ffa"] if self.mode in ("ffa", "bots") else SPAWNS.get(team, SPAWNS["ffa"])
        enemies = [
            p for p in self.players.values()
            if p.id != exclude_id and p.alive and (self.mode in ("ffa", "bots") or p.team != team)
        ]
        if not enemies:
            return random.choice(pool)

        best_sp = pool[0]
        best_score = -1.0
        for sp in pool:
            min_d2 = min((sp["x"] - e.x) ** 2 + (sp["z"] - e.z) ** 2 for e in enemies)
            score = min_d2 + random.uniform(0.0, 9.0)
            if score > best_score:
                best_score = score
                best_sp = sp
        return best_sp

    def spawn_player(self, p: PlayerState, weapon_id: str):
        if weapon_id not in WEAPONS:
            weapon_id = "ar"
        now = time.monotonic()
        sp = self.pick_spawn(p.team, p.id)
        p.weapon = weapon_id
        p.x = sp["x"]
        p.y = sp["y"]
        p.z = sp["z"]
        p.vx = 0.0
        p.vy = 0.0
        p.vz = 0.0
        p.yaw = sp["yaw"]
        p.pitch = 0.0
        p.hp = PLAYER_CFG["maxHp"]
        p.alive = True
        p.sliding = False
        p.crouching = False
        p.scoped = False
        p.ammo = WEAPONS[weapon_id]["magSize"]
        p.reloading_until = 0.0
        p.next_fire_at = now + 0.15
        p.last_damage_at = now
        p.spawn_protect_until = now + 1.2
        p.bot_wp = None
        p.bot_target_id = None
        p.history.clear()
        p.history.append((now, p.x, p.y, p.z, False))

    def get_rewound_pose(self, target: PlayerState, target_ts: float) -> tuple[float, float, float, bool]:
        if not target.history:
            return target.x, target.y, target.z, target.sliding
        hist = list(target.history)
        if target_ts <= hist[0][0]:
            _, x, y, z, sl = hist[0]
            return x, y, z, sl
        if target_ts >= hist[-1][0]:
            _, x, y, z, sl = hist[-1]
            return x, y, z, sl
        for i in range(len(hist) - 1):
            t0, x0, y0, z0, sl0 = hist[i]
            t1, x1, y1, z1, sl1 = hist[i + 1]
            if t0 <= target_ts <= t1:
                span = t1 - t0
                alpha = (target_ts - t0) / span if span > 1e-5 else 0.0
                return (
                    x0 + (x1 - x0) * alpha,
                    y0 + (y1 - y0) * alpha,
                    z0 + (z1 - z0) * alpha,
                    sl0 if alpha < 0.5 else sl1,
                )
        return target.x, target.y, target.z, target.sliding

    async def broadcast(self, payload: dict, exclude: Optional[str] = None):
        dead: List[str] = []
        for pid, p in list(self.players.items()):
            if pid == exclude or p.is_bot or p.ws is None:
                continue
            try:
                await p.ws.send_json(payload)
            except Exception:
                dead.append(pid)
        for pid in dead:
            await self.remove_player(pid)

    async def send_to(self, pid: str, payload: dict):
        p = self.players.get(pid)
        if not p or p.is_bot or p.ws is None:
            return
        try:
            await p.ws.send_json(payload)
        except Exception:
            await self.remove_player(pid)

    async def remove_player(self, pid: str):
        p = self.players.pop(pid, None)
        if p:
            self._last_empty_at = time.monotonic()
            if self.host_id == pid:
                next_human = next((pl.id for pl in self.players.values() if not pl.is_bot), None)
                self.host_id = next_human
            await self.broadcast({"type": "player_left", "id": pid})
            if not self.started:
                await self.broadcast_lobby()
            if not p.is_bot and (self.mode == "bots" or self.mode == "tdm"):
                await self.rebalance_bots()

    async def _process_shot(self, p: PlayerState, ox: float, oy: float, oz: float, rays: list, now: float, rewind_ts: float):
        w = WEAPONS[p.weapon]
        damage_by_target: Dict[str, int] = {}
        headshot_targets: Dict[str, bool] = {}
        fx_rays = []

        for ray in rays:
            dx = float(ray[0])
            dy = float(ray[1])
            dz = float(ray[2])
            mag = math.sqrt(dx * dx + dy * dy + dz * dz)
            if mag < 1e-6:
                continue
            dx, dy, dz = dx / mag, dy / mag, dz / mag

            wall_dist = ray_map_distance(ox, oy, oz, dx, dy, dz, w["range"])
            best_t = wall_dist
            best_target: Optional[PlayerState] = None
            best_head = False

            for other in self.players.values():
                if other.id == p.id or not other.alive:
                    continue
                if self.mode == "tdm" and other.team == p.team:
                    continue
                if other.spawn_protect_until > now:
                    continue
                tx, ty, tz, tsl = self.get_rewound_pose(other, rewind_ts)
                hit = ray_player_hit(ox, oy, oz, dx, dy, dz, tx, ty, tz, tsl, best_t)
                if hit is not None:
                    ht, is_head = hit
                    if ht < best_t:
                        best_t = ht
                        best_target = other
                        best_head = is_head

            fx_rays.append([
                round(ox + dx * best_t, 2),
                round(oy + dy * best_t, 2),
                round(oz + dz * best_t, 2),
            ])

            if best_target is not None:
                dmg = w["damageHead"] if best_head else w["damageBody"]
                damage_by_target[best_target.id] = damage_by_target.get(best_target.id, 0) + dmg
                if best_head:
                    headshot_targets[best_target.id] = True

        await self.broadcast({
            "type": "shot_fx",
            "id": p.id,
            "w": p.weapon,
            "o": [round(ox, 2), round(oy, 2), round(oz, 2)],
            "pts": fx_rays,
        }, exclude=p.id)

        any_kill = False
        any_head = False
        any_hit = False

        for tid, total_dmg in damage_by_target.items():
            victim = self.players.get(tid)
            if not victim or not victim.alive:
                continue
            any_hit = True
            is_hs = headshot_targets.get(tid, False)
            if is_hs:
                any_head = True
            victim.hp -= total_dmg
            victim.last_damage_at = now
            await self.send_to(tid, {
                "type": "damaged",
                "hp": max(0, victim.hp),
                "from": [round(p.x, 2), round(p.z, 2)],
            })
            if victim.hp <= 0:
                victim.hp = 0
                victim.alive = False
                victim.death_at = now
                victim.deaths += 1
                p.kills += 1
                any_kill = True
                if self.mode == "tdm":
                    self.scores[p.team] = self.scores.get(p.team, 0) + 1
                await self.broadcast({
                    "type": "kill",
                    "killerId": p.id,
                    "killer": p.name,
                    "killerTeam": p.team,
                    "victimId": victim.id,
                    "victim": victim.name,
                    "victimTeam": victim.team,
                    "weapon": p.weapon,
                    "hs": is_hs,
                })

        if any_hit:
            await self.send_to(p.id, {
                "type": "hit",
                "hs": any_head,
                "kill": any_kill,
            })

        await self.send_to(p.id, {"type": "ammo", "ammo": p.ammo})

        if any_kill:
            await self._check_win_condition()

    async def handle_message(self, pid: str, data: dict):
        p = self.players.get(pid)
        if not p or p.is_bot:
            return
        mtype = data.get("type")
        now = time.monotonic()

        if mtype == "ping":
            await self.send_to(pid, {"type": "pong", "t": data.get("t"), "st": round(now, 4)})
            return

        if mtype == "rtt":
            rtt_ms = float(data.get("ms", 40.0))
            p.rtt = max(0.0, min(0.6, rtt_ms / 1000.0))
            return

        if mtype == "start_match":
            if not self.started and (pid == self.host_id or self.host_id is None):
                self.started = True
                self.match_start = now
                await self.broadcast({"type": "match_started"})
            return

        if mtype == "select_weapon":
            if not self.started or self.match_over_until > now:
                return
            wid = data.get("weapon", "ar")
            if wid not in WEAPONS:
                return
            if not p.alive and (p.death_at == 0.0 or now - p.death_at >= RESPAWN_DELAY - 0.15):
                self.spawn_player(p, wid)
                await self.send_to(pid, {
                    "type": "spawned",
                    "x": p.x, "y": p.y, "z": p.z, "yaw": p.yaw,
                    "weapon": p.weapon, "ammo": p.ammo, "hp": p.hp,
                })
            return

        if mtype == "switch_team" and self.mode == "tdm":
            want = data.get("team")
            if want in ("blue", "red") and want != p.team:
                cnt = sum(1 for other in self.players.values() if other.team == want and not other.is_bot)
                cap = self.team_a if want == "blue" else self.team_b
                if cnt < cap:
                    p.team = want
                    p.alive = False
                    p.death_at = 0.0
                    await self.rebalance_bots()
                    await self.send_to(pid, {"type": "team_changed", "team": want})
            return

        if mtype == "state":
            if not p.alive:
                return
            nx = float(data.get("x", p.x))
            ny = float(data.get("y", p.y))
            nz = float(data.get("z", p.z))
            nx, ny, nz = clamp_position(nx, ny, nz)
            dist_sq = (nx - p.x) ** 2 + (nz - p.z) ** 2
            if dist_sq < 256.0:
                p.x, p.y, p.z = nx, ny, nz
            p.vx = float(data.get("vx", 0.0))
            p.vy = float(data.get("vy", 0.0))
            p.vz = float(data.get("vz", 0.0))
            p.yaw = float(data.get("yw", p.yaw))
            p.pitch = max(-1.56, min(1.56, float(data.get("pt", p.pitch))))
            p.sliding = bool(data.get("sl", False))
            p.crouching = bool(data.get("cr", False))
            p.scoped = bool(data.get("sc", False))
            p.last_input_seq = int(data.get("seq", p.last_input_seq))
            p.history.append((now, p.x, p.y, p.z, p.sliding or p.crouching))
            return

        if mtype == "reload":
            if not p.alive or p.reloading_until > now:
                return
            w = WEAPONS[p.weapon]
            if p.ammo < w["magSize"]:
                p.reloading_until = now + w["reloadTime"]
                p.scoped = False
                await self.send_to(pid, {"type": "reload_start", "duration": w["reloadTime"]})
            return

        if mtype == "shoot":
            if not p.alive or self.match_over_until > now:
                return
            w = WEAPONS[p.weapon]
            if p.reloading_until > now:
                return
            if p.ammo <= 0:
                p.reloading_until = now + w["reloadTime"]
                await self.send_to(pid, {"type": "reload_start", "duration": w["reloadTime"]})
                return
            if now + 0.035 < p.next_fire_at:
                return

            p.ammo -= 1
            p.next_fire_at = now + w["fireInterval"]
            if p.ammo == 0:
                p.reloading_until = now + w["reloadTime"]
                await self.send_to(pid, {"type": "reload_start", "duration": w["reloadTime"]})

            ox = float(data.get("ox", p.x))
            oy = float(data.get("oy", p.y + PLAYER_CFG["eyeHeight"]))
            oz = float(data.get("oz", p.z))
            if (ox - p.x) ** 2 + (oz - p.z) ** 2 > 4.5 or abs(oy - (p.y + PLAYER_CFG["eyeHeight"])) > 2.2:
                ox, oy, oz = p.x, p.y + (PLAYER_CFG["slideEyeHeight"] if p.sliding else PLAYER_CFG["eyeHeight"]), p.z

            rays = data.get("rays", [])[:8]
            if not rays:
                return

            rewind_delay = min(0.35, max(0.0, p.rtt * 0.5 + 0.04))
            await self._process_shot(p, ox, oy, oz, rays, now, now - rewind_delay)

    async def _step_bots(self, now: float, dt: float):
        if self.mode not in ("bots", "tdm") or self.match_over_until > now:
            return
        # Only tick active AI when at least 1 human is in the room (saves CPU when idle)
        if self.human_count == 0:
            return

        diff = BOT_DIFFICULTY[self.difficulty]
        for bot in list(self.players.values()):
            if not bot.is_bot:
                continue
            if not bot.alive:
                if now - bot.death_at >= RESPAWN_DELAY:
                    arch = BOT_ARCHETYPES[bot.bot_archetype_idx % len(BOT_ARCHETYPES)]
                    self.spawn_player(bot, random.choice(arch["weapons"]))
                continue

            w = WEAPONS[bot.weapon]
            eye_y = bot.y + PLAYER_CFG["eyeHeight"]

            # Scan for nearest visible target within weapon range
            best_target: Optional[PlayerState] = None
            best_dist = w["range"]
            for other in self.players.values():
                if other.id == bot.id or not other.alive or other.spawn_protect_until > now:
                    continue
                if self.mode == "tdm" and other.team == bot.team:
                    continue
                dx = other.x - bot.x
                dy = (other.y + 1.15) - eye_y
                dz = other.z - bot.z
                dist = math.sqrt(dx * dx + dy * dy + dz * dz)
                if dist < 0.5 or dist >= best_dist:
                    continue
                wall_d = ray_map_distance(bot.x, eye_y, bot.z, dx / dist, dy / dist, dz / dist, dist)
                if wall_d >= dist - 0.4:
                    best_dist = dist
                    best_target = other

            # Movement: strafe while fighting or patrol waypoints
            if now >= bot.bot_strafe_flip:
                bot.bot_strafe = random.choice((-1.0, 1.0))
                bot.bot_strafe_flip = now + random.uniform(0.7, 1.6)

            speed = PLAYER_CFG["walkSpeed"] * w["moveMult"] * diff["speed"]
            tvx, tvz = 0.0, 0.0
            if best_target is not None:
                tx, tz = best_target.x - bot.x, best_target.z - bot.z
                horiz = max(0.1, math.hypot(tx, tz))
                fx, fz = tx / horiz, tz / horiz
                rx, rz = -fz, fx
                approach = 0.65 if best_dist > 14.0 else (-0.4 if best_dist < 4.5 else 0.0)
                mx = fx * approach + rx * bot.bot_strafe * 0.72
                mz = fz * approach + rz * bot.bot_strafe * 0.72
                mlen = max(0.01, math.hypot(mx, mz))
                tvx = (mx / mlen) * speed
                tvz = (mz / mlen) * speed
            else:
                if bot.bot_wp is None or now >= bot.bot_wp_until:
                    bot.bot_wp = random.choice(BOT_WAYPOINTS)
                    bot.bot_wp_until = now + random.uniform(3.0, 5.5)
                wx, _, wz = bot.bot_wp
                dx, dz = wx - bot.x, wz - bot.z
                d = math.hypot(dx, dz)
                if d < 1.6:
                    bot.bot_wp = random.choice(BOT_WAYPOINTS)
                    bot.bot_wp_until = now + random.uniform(3.0, 5.5)
                else:
                    tvx = (dx / d) * speed
                    tvz = (dz / d) * speed

            bot.vx = bot.vx * 0.62 + tvx * 0.38
            bot.vz = bot.vz * 0.62 + tvz * 0.38

            nx, ny, nz = resolve_bot_move(bot.x + bot.vx * dt, bot.y, bot.z + bot.vz * dt)
            bot.x, bot.y, bot.z = nx, ny, nz
            bot.history.append((now, bot.x, bot.y, bot.z, False))

            # Aim & Shoot
            if best_target is not None:
                if bot.bot_target_id != best_target.id:
                    bot.bot_target_id = best_target.id
                    bot.bot_spotted_at = now

                aim_head = random.random() < diff["hs_prob"]
                ty = best_target.y + (1.56 if aim_head else 1.1)
                dx = best_target.x - bot.x
                dy = ty - eye_y
                dz = best_target.z - bot.z
                dist = max(0.1, math.sqrt(dx * dx + dy * dy + dz * dz))

                # Three.js YXZ yaw: forward = (-sin(yaw), 0, -cos(yaw))
                bot.yaw = math.atan2(-dx, -dz)
                bot.pitch = max(-1.2, min(1.2, math.asin(max(-0.99, min(0.99, dy / dist)))))

                if now - bot.bot_spotted_at >= diff["reaction"] and bot.reloading_until <= now and now >= bot.next_fire_at:
                    if bot.ammo <= 0:
                        bot.reloading_until = now + w["reloadTime"]
                    else:
                        bot.ammo -= 1
                        bot.next_fire_at = now + w["fireInterval"] * diff["fire_slow"]
                        if bot.ammo == 0:
                            bot.reloading_until = now + w["reloadTime"]

                        ux, uy, uz = dx / dist, dy / dist, dz / dist
                        err = diff["aim_err"] + (w["spreadAds"] if bot.weapon != "shotgun" else w["spreadHip"])
                        rays = []
                        for _ in range(w["pellets"]):
                            rx = ux + random.uniform(-err, err)
                            ry = uy + random.uniform(-err, err)
                            rz = uz + random.uniform(-err, err)
                            rays.append([rx, ry, rz])
                        await self._process_shot(bot, bot.x, eye_y, bot.z, rays, now, now)
            else:
                bot.bot_target_id = None
                if abs(bot.vx) + abs(bot.vz) > 0.2:
                    bot.yaw = math.atan2(-bot.vx, -bot.vz)
                bot.pitch = 0.0

    async def _check_win_condition(self):
        if self.match_over_until > time.monotonic():
            return
        if self.mode in ("ffa", "bots"):
            top = max(self.players.values(), key=lambda pl: pl.kills, default=None)
            if top and top.kills >= self.score_limit:
                await self._end_match(f"{top.name} WINS")
        else:
            if self.scores["blue"] >= self.score_limit:
                await self._end_match("BLUE TEAM WINS")
            elif self.scores["red"] >= self.score_limit:
                await self._end_match("RED TEAM WINS")

    async def _end_match(self, winner_text: str):
        now = time.monotonic()
        self.match_over_until = now + 6.0
        self.winner_text = winner_text
        standings = sorted(
            [
                {"id": pl.id, "n": pl.name, "tm": pl.team, "k": pl.kills, "d": pl.deaths}
                for pl in self.players.values()
            ],
            key=lambda item: (-item["k"], item["d"]),
        )
        await self.broadcast({
            "type": "match_over",
            "winner": winner_text,
            "scores": self.scores,
            "standings": standings,
        })

    async def _reset_match(self):
        now = time.monotonic()
        self.scores = {"blue": 0, "red": 0}
        self.match_start = now
        self.match_over_until = 0.0
        self.winner_text = ""
        for pl in self.players.values():
            pl.kills = 0
            pl.deaths = 0
            pl.alive = False
            pl.death_at = 0.0
            if pl.is_bot:
                self.spawn_player(pl, random.choice(list(WEAPONS.keys())))
        await self.broadcast({"type": "match_reset"})

    async def _run_loop(self):
        try:
            while True:
                t0 = time.monotonic()
                now = t0

                if not self.started:
                    await asyncio.sleep(TICK_DT)
                    continue

                if self.match_over_until > 0.0:
                    if now >= self.match_over_until:
                        await self._reset_match()
                else:
                    elapsed = now - self.match_start
                    if elapsed >= MATCH_DURATION and self.human_count > 0:
                        if self.mode in ("ffa", "bots"):
                            top = max(self.players.values(), key=lambda pl: pl.kills, default=None)
                            wtext = f"{top.name} WINS" if top else "DRAW"
                        else:
                            if self.scores["blue"] > self.scores["red"]:
                                wtext = "BLUE TEAM WINS"
                            elif self.scores["red"] > self.scores["blue"]:
                                wtext = "RED TEAM WINS"
                            else:
                                wtext = "DRAW"
                        await self._end_match(wtext)

                for pl in list(self.players.values()):
                    if pl.alive:
                        if pl.reloading_until > 0.0 and now >= pl.reloading_until:
                            pl.reloading_until = 0.0
                            pl.ammo = WEAPONS[pl.weapon]["magSize"]
                            await self.send_to(pl.id, {"type": "ammo", "ammo": pl.ammo, "reloaded": True})
                        if pl.hp < PLAYER_CFG["maxHp"] and now - pl.last_damage_at >= 5.0:
                            pl.hp = min(PLAYER_CFG["maxHp"], pl.hp + 1)

                await self._step_bots(now, TICK_DT)

                if self.human_count > 0:
                    time_left = max(0, int(MATCH_DURATION - (now - self.match_start)))
                    snapshot = {
                        "type": "snap",
                        "st": round(now, 4),
                        "tl": time_left,
                        "sc": self.scores if self.mode == "tdm" else None,
                        "pl": [pl.to_net() for pl in self.players.values()],
                    }
                    await self.broadcast(snapshot)

                dt = time.monotonic() - t0
                await asyncio.sleep(max(0.005, TICK_DT - dt))
        except asyncio.CancelledError:
            return


class RoomManager:
    def __init__(self):
        self.rooms: Dict[str, GameRoom] = {}
        self.create_room("ARENA1", "ffa", 6, 6)

    def _gen_code(self) -> str:
        chars = string.ascii_uppercase + string.digits
        for _ in range(30):
            code = "".join(random.choice(chars) for _ in range(4))
            if code not in self.rooms:
                return code
        return "".join(random.choice(chars) for _ in range(6))

    def create_room(
        self,
        code: Optional[str] = None,
        mode: str = "ffa",
        team_a: int = 6,
        team_b: int = 6,
        difficulty: str = "medium",
        wait_for_players: bool = False,
    ) -> GameRoom:
        if not code:
            code = self._gen_code()
        code = code.upper()[:8]
        room = GameRoom(code=code, mode=mode, team_a=team_a, team_b=team_b, difficulty=difficulty, wait_for_players=wait_for_players)
        self.rooms[code] = room
        room.start_loop()
        return room

    def get_room(self, code: str) -> Optional[GameRoom]:
        return self.rooms.get(code.upper())

    def list_rooms(self) -> List[dict]:
        now = time.monotonic()
        for code in list(self.rooms.keys()):
            if code == "ARENA1":
                continue
            r = self.rooms[code]
            if r.human_count == 0 and now - r._last_empty_at > 120.0:
                r.stop_loop()
                del self.rooms[code]

        out = []
        for r in self.rooms.values():
            if r.mode == "bots":
                continue
            out.append({
                "code": r.code,
                "mode": r.mode,
                "difficulty": r.difficulty,
                "teamA": r.team_a,
                "teamB": r.team_b,
                "format": r.format_label,
                "started": r.started,
                "players": r.human_count,
                "maxPlayers": r.max_players,
            })
        return out
